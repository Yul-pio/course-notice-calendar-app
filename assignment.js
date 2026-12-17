import * as pdfjsLib from './vendor/pdfjs/pdf.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.mjs', import.meta.url).href;

import { categoriesFor, splitRequirements, toneForCategory, categoryOrder } from './assignment-classifier.mjs';

const assignmentInput = document.querySelector('#assignment-input');
const checklistPanel = document.querySelector('#checklist-panel');
const checklist = document.querySelector('#checklist');
const progressCount = document.querySelector('#progress-count');
const progressFill = document.querySelector('#progress-fill');
const copyStatus = document.querySelector('#copy-status');
const analysisStatus = document.querySelector('#analysis-status');
const documentResults = document.querySelector('#document-results');
const summaryTotal = document.querySelector('#summary-total');
const summaryMatched = document.querySelector('#summary-matched');
const summaryAttention = document.querySelector('#summary-attention');
const summaryManual = document.querySelector('#summary-manual');
const selectedFilesList = document.querySelector('#selected-files');
const selectedFilesSummary = document.querySelector('#submission-file-summary');
const requirementFileInput = document.querySelector('#requirement-file');
const submissionFileInput = document.querySelector('#submission-files');
const submissionFolderInput = document.querySelector('#submission-folder');
const analyzeButton = document.querySelector('#analyze-button');
const categoryFilters = document.querySelector('#category-filters');
const filterSummary = document.querySelector('#filter-summary');

const MAX_FILE_SIZE = 30 * 1024 * 1024;
const MAX_DOCX_XML_SIZE = 20 * 1024 * 1024;
const MAX_FILES = 30;
const MAX_PDF_PAGES = 300;
let items = [];
let submissionFiles = [];
let extractedDocuments = [];
let activeCategory = '全部';

const sampleAssignment = `实验报告需在6月18日23:59前提交到学习通。
报告不少于2500字，PDF格式，文件名为“课程名-学号-姓名”。
报告需包含实验目的、实验步骤、结果分析和结论。
请独立完成，引用他人观点需注明出处。
评分重点：数据分析占40%，讨论与误差分析占30%，格式规范占20%，按时提交占10%。
另外需上传原始数据表（Excel）和实验截图。`;

function extensionOf(name) {
  return name.toLowerCase().split('.').pop() ?? '';
}

async function extractPdf(file) {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: new URL('./vendor/pdfjs/cmaps/', import.meta.url).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('./vendor/pdfjs/standard_fonts/', import.meta.url).href
  });
  try {
    const pdfDocument = await loadingTask.promise;
    const pageCount = pdfDocument.numPages;
    if (pageCount > MAX_PDF_PAGES) {
      throw new Error(`PDF 超过 ${MAX_PDF_PAGES} 页，请拆分后重试。`);
    }
    const pages = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await pdfDocument.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(content.items.map((item) => item.str).filter(Boolean).join(' '));
      page.cleanup();
    }
    return { text: pages.join('\n'), pageCount };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('当前浏览器不支持 DOCX 解压，请更新浏览器或另存为 PDF。');
  }
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_DOCX_XML_SIZE) {
        await reader.cancel();
        throw new Error('DOCX 正文解压后超过 20 MB，已停止读取。');
      }
      chunks.push(value);
    }
    const output = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return output;
  } catch (error) {
    throw new Error(`DOCX 解压失败：${error.message}`);
  }
}

async function extractDocx(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const searchStart = Math.max(0, bytes.length - 65557);
  let endOffset = -1;
  for (let offset = bytes.length - 22; offset >= searchStart; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) throw new Error('不是有效的 DOCX 文件或文件已损坏。');

  const entryCount = view.getUint16(endOffset + 10, true);
  let cursor = view.getUint32(endOffset + 16, true);
  const decoder = new TextDecoder();
  let documentEntry;

  for (let index = 0; index < entryCount; index += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error('DOCX 文件目录损坏。');
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const entryName = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (entryName === 'word/document.xml') {
      documentEntry = { method, compressedSize, localHeaderOffset };
      break;
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  if (!documentEntry) throw new Error('DOCX 中找不到正文内容。');
  const localOffset = documentEntry.localHeaderOffset;
  if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('DOCX 正文数据损坏。');
  const localNameLength = view.getUint16(localOffset + 26, true);
  const localExtraLength = view.getUint16(localOffset + 28, true);
  const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
  const compressed = bytes.subarray(dataOffset, dataOffset + documentEntry.compressedSize);
  let xmlBytes;

  if (documentEntry.method === 0) xmlBytes = compressed;
  else if (documentEntry.method === 8) xmlBytes = await inflateRaw(compressed);
  else throw new Error(`不支持此 DOCX 压缩方式：${documentEntry.method}`);

  const xml = new DOMParser().parseFromString(decoder.decode(xmlBytes), 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('DOCX 正文 XML 无法读取。');

  const parts = [];
  function walk(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.localName === 't') {
      parts.push(node.textContent);
      return;
    }
    if (node.localName === 'tab') {
      parts.push('\t');
      return;
    }
    if (node.localName === 'br' || node.localName === 'cr') {
      parts.push('\n');
      return;
    }
    for (const child of node.children) walk(child);
    if (node.localName === 'p' || node.localName === 'tr') parts.push('\n');
    if (node.localName === 'tc') parts.push('\t');
  }
  walk(xml.documentElement);
  return { text: parts.join('').replace(/[ \t]+\n/g, '\n').trim(), pageCount: null };
}

async function extractDocument(file) {
  if (file.size > MAX_FILE_SIZE) throw new Error('单个文件超过 30 MB，请先压缩或拆分。');
  const extension = extensionOf(file.name);
  if (extension === 'pdf') return { ...await extractPdf(file), kind: 'PDF' };
  if (extension === 'docx') return { ...await extractDocx(file), kind: 'Word' };
  throw new Error('暂不支持此格式，请选择 PDF 或 DOCX。');
}

function normalizedText(text) {
  return text.toLowerCase().replace(/\s+/g, '').replace(/[“”‘’"'`]/g, '');
}

function countMainText(text) {
  const source = String(text || '');
  const body = source.split(/\n?\s*(?:参考文献|references)\s*[:：]?\s*\n?/i)[0] || source;
  const cjk = (body.match(/[\u3400-\u9fff]/g) || []).length;
  const latin = (body.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || []).length;
  return { count: cjk + latin, cjk, latin, bodyLength: body.replace(/\s/g, '').length };
}

function findEvidence(usable, term, maxLength = 70) {
  for (const document of usable) {
    const index = document.text.toLowerCase().indexOf(term.toLowerCase());
    if (index >= 0) {
      const excerpt = document.text.slice(Math.max(0, index - 24), index + term.length + 36).replace(/\s+/g, ' ').trim();
      return `${document.name}：“${excerpt}”`;
    }
  }
  return '';
}

function analyzeRequirement(text, documents) {
  const allDocuments = Array.isArray(documents) ? documents : [];
  const usable = allDocuments.filter((document) => !document.error);
  const combinedText = usable.map((document) => document.text).join('\n');
  const normalizedBody = normalizedText(combinedText);
  const files = allDocuments.map((document) => document.name).filter(Boolean);
  const lowerNames = files.map((name) => name.toLowerCase());
  const checks = [];
  const addCheck = (status, message) => checks.push({ status, message });
  const hasFiles = files.length > 0;

  const expectedFormats = [];
  if (/\.pdf\b|pdf格式|pdf文件|提交pdf/i.test(text)) expectedFormats.push({ label: 'PDF', extensions: ['.pdf'] });
  if (/\.docx?\b|word格式|word文档|提交word/i.test(text)) expectedFormats.push({ label: 'DOCX', extensions: ['.docx', '.doc'] });
  if (/excel|xlsx|xls格式|电子表格/i.test(text)) expectedFormats.push({ label: 'Excel', extensions: ['.xlsx', '.xls', '.csv'] });
  if (/ppt|pptx|演示文稿/i.test(text)) expectedFormats.push({ label: 'PPT', extensions: ['.ppt', '.pptx'] });
  if (/压缩包|\.zip\b|\.rar\b/i.test(text)) expectedFormats.push({ label: '压缩包', extensions: ['.zip', '.rar', '.7z'] });

  if (expectedFormats.length) {
    if (!hasFiles) {
      addCheck('manual', `要求 ${expectedFormats.map((item) => item.label).join('、')} 格式，但还没有选择提交文件。`);
    } else {
      const missing = expectedFormats.filter((item) => !lowerNames.some((name) => item.extensions.some((ext) => name.endsWith(ext))));
      const found = expectedFormats.filter((item) => !missing.includes(item));
      if (missing.length) addCheck('attention', `格式线索：未在已选文件中找到 ${missing.map((item) => item.label).join('、')}；已选：${files.join('、')}。`);
      else addCheck('matched', `格式线索：找到 ${found.map((item) => item.label).join('、')} 文件（${files.join('、')}）。`);
    }
  }

  const minWords = text.match(/(?:不少于|至少|不低于|不得少于|不能少于)\s*(\d{2,6})\s*字/) ?? text.match(/(\d{2,6})\s*字以上/);
  const maxWords = text.match(/(?:不超过|最多|至多|不得多于)\s*(\d{2,6})\s*字/);
  if (minWords || maxWords) {
    if (!usable.length) {
      addCheck('manual', '还没有读取到可统计的正文，无法估算字数。');
    } else {
      const stats = countMainText(combinedText);
      if (minWords && stats.count < Number(minWords[1])) {
        addCheck('attention', `正文约 ${stats.count.toLocaleString('zh-CN')} 字，低于要求的 ${minWords[1]} 字（已尽量排除参考文献部分）。`);
      } else if (maxWords && stats.count > Number(maxWords[1])) {
        addCheck('attention', `正文约 ${stats.count.toLocaleString('zh-CN')} 字，超过要求的 ${maxWords[1]} 字（统计包含标题等，请确认口径）。`);
      } else {
        addCheck('matched', `正文约 ${stats.count.toLocaleString('zh-CN')} 字，符合字数范围线索；统计口径为中文按字、英文按词，并尽量排除参考文献。`);
      }
    }
  }

  const includes = text.match(/(?:需包含|应包含|须包含|需有|必须有|应有|包括|包含)\s*([^。；;\n]+)/);
  if (includes) {
    const terms = includes[1]
      .split(/[、，,]/)
      .flatMap((part) => part.split(/以及|和|及|与/))
      .map((term) => term.replace(/[：:。.!！?？\s]/g, '').trim())
      .filter((term) => term.length >= 2 && !/^(?:如下|以下|这些|以上|内容|要求|部分)$/.test(term));
    if (terms.length) {
      if (!usable.length) {
        addCheck('manual', `要求包含 ${terms.join('、')}，但还没有读取到提交文件正文。`);
      } else {
        const missing = terms.filter((term) => !normalizedBody.includes(normalizedText(term)));
        const found = terms.filter((term) => !missing.includes(term));
        const evidence = found.slice(0, 3).map((term) => findEvidence(usable, term)).filter(Boolean);
        const parts = [];
        if (found.length) parts.push(`找到原词：${found.join('、')}`);
        if (missing.length) parts.push(`未检测到：${missing.join('、')}（可能用了同义表达，请人工确认）`);
        if (evidence.length) parts.push(`证据：${evidence.join('；')}`);
        addCheck(missing.length ? 'attention' : 'matched', `${parts.join('。')}。`);
      }
    }
  }

  const nameTemplateMatch = text.match(/文件名为?\s*[“"'「]?([^”"'」，,。；;\n]+)[”"'」]?/) || text.match(/命名(?:格式)?(?:为|是)?\s*[“"'「]?([^”"'」，,。；;\n]+)[”"'」]?/);
  if (/文件名|命名/.test(text)) {
    if (!nameTemplateMatch) {
      addCheck('manual', hasFiles ? `请人工核对文件名要求。已选：${files.join('、')}。` : '请人工核对文件名要求。');
    } else {
      const template = nameTemplateMatch[1].replace(/[“”"'「」\s]/g, '').replace(/[。；;，,].*$/, '');
      const expectedParts = template.split(/[-_—–]/).filter(Boolean).length;
      if (!hasFiles) {
        addCheck('manual', `要求文件名格式为“${template}”，但还没有选择提交文件。`);
      } else {
        const basenames = files.map((name) => name.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''));
        const matching = basenames.filter((base) => base.split(/[-_—–]/).filter(Boolean).length === expectedParts);
        if (matching.length) addCheck('matched', `文件名结构匹配：模板“${template}”要求 ${expectedParts} 段，已找到 ${matching.map((name) => name + '（可核对其中的学号、姓名内容）').join('、')}。`);
        else addCheck('attention', `文件名结构可能不一致：模板“${template}”要求 ${expectedParts} 段，已选为 ${basenames.join('、')}。`);
      }
    }
  }

  const deadlineMatch = text.match(/(?:20(\d{2})年)?(\d{1,2})月(\d{1,2})日(?:\s*(\d{1,2})[:：点时](\d{1,2})?分?)?/) || text.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?:\s*(\d{1,2})[:：点时](\d{1,2})?分?)?/);
  if (/截止|截至|最晚|之前|前提交|前完成|提交时间/.test(text)) {
    if (deadlineMatch) {
      const year = deadlineMatch[1] ? (deadlineMatch[1].length === 2 ? 2000 + Number(deadlineMatch[1]) : Number(deadlineMatch[1])) : new Date().getFullYear();
      const month = Number(deadlineMatch[2]);
      const day = Number(deadlineMatch[3]);
      const hour = deadlineMatch[4] ? Number(deadlineMatch[4]) : 23;
      const minute = deadlineMatch[5] ? Number(deadlineMatch[5]) : 59;
      let deadline = new Date(year, month - 1, day, hour, minute, 0);
      if (deadline.getTime() < Date.now() && !deadlineMatch[1] && (Date.now() - deadline.getTime()) > 90 * 86400000) deadline = new Date(year + 1, month - 1, day, hour, minute, 0);
      if (Number.isNaN(deadline.getTime())) addCheck('manual', '截止时间格式无法可靠解析，请对照原文确认。');
      else if (deadline.getTime() < Date.now()) addCheck('attention', `截止时间可能已过：${deadline.toLocaleString('zh-CN', { hour12: false })}，请立即确认是否还能提交。`);
      else {
        const daysLeft = Math.ceil((deadline.getTime() - Date.now()) / 86400000);
        addCheck('manual', `截止时间：${deadline.toLocaleString('zh-CN', { hour12: false })}（约剩 ${daysLeft} 天）。工具无法确认是否已提交，请提交后保留成功凭证。`);
      }
    } else {
      addCheck('manual', '截止时间无法从提交文件验证，请对照原通知确认。');
    }
  }

  const referenceRequirement = text.match(/(?:参考文献|引用文献)\s*(?:不少于|至少|不低于|不得少于)\s*(\d{1,2})\s*篇/);
  if (referenceRequirement) {
    const minRefs = Number(referenceRequirement[1]);
    if (!usable.length) {
      addCheck('manual', `要求参考文献不少于 ${minRefs} 篇，但还没有读取到正文。`);
    } else {
      const refSection = combinedText.split(/(?:参考文献|references)\s*[:：]?/i).slice(1).join('\n');
      const refEntries = refSection.match(/(?:^|\n)\s*(?:\[\d+\]|\d+[.、])\s*\S+/g) || [];
      const bracketCount = new Set((refSection.match(/\[\d+\]/g) || [])).size;
      const refCount = Math.max(refEntries.length, bracketCount);
      if (refCount < minRefs) addCheck('attention', `检测到参考文献约 ${refCount} 篇，低于要求的 ${minRefs} 篇；请确认是否漏写或格式不是编号列表。`);
      else addCheck('matched', `检测到参考文献约 ${refCount} 篇，满足不少于 ${minRefs} 篇的数量线索；格式和真实性仍需人工确认。`);
    }
  }

  const duplicateRate = text.match(/(?:查重率|重复率)[^\d]{0,8}(\d{1,2})\s*%/);
  if (duplicateRate) addCheck('manual', `要求查重率 / 重复率不超过 ${duplicateRate[1]}%。工具无法联网查重，请在提交前用学校指定系统检测。`);

  if (/原始数据|数据表|Excel|电子表格|截图|源代码|源码|演示文稿|PPT|视频|音频|图片|照片|附件/i.test(text)) {
    if (!hasFiles) {
      addCheck('manual', '要求包含附件或材料，但还没有选择提交文件。');
    } else {
      const required = [];
      if (/原始数据|数据表|Excel|电子表格/i.test(text)) required.push({ label: '数据表 / Excel', extensions: ['.xlsx', '.xls', '.csv'] });
      if (/截图|图片|照片/i.test(text)) required.push({ label: '图片 / 截图', extensions: ['.png', '.jpg', '.jpeg', '.webp', '.gif'] });
      if (/演示文稿|PPT/i.test(text)) required.push({ label: 'PPT / 演示文稿', extensions: ['.ppt', '.pptx'] });
      if (/源代码|源码/i.test(text)) required.push({ label: '源代码 / 压缩包', extensions: ['.zip', '.rar', '.7z', '.py', '.js', '.ts', '.java', '.c', '.cpp', '.cs', '.html', '.css', '.sql'] });
      if (/视频|音频/i.test(text)) required.push({ label: '音视频', extensions: ['.mp4', '.mov', '.avi', '.mp3', '.wav', '.m4a'] });
      if (!required.length) addCheck('manual', '请逐个核对附件或截图是否齐全；当前版本只读取 PDF / DOCX 正文。');
      else {
        const missing = required.filter((item) => !lowerNames.some((name) => item.extensions.some((ext) => name.endsWith(ext))));
        if (missing.length) addCheck('attention', `未在已选文件中发现：${missing.map((item) => item.label).join('、')}；已选：${files.join('、')}。`);
        else addCheck('matched', `附件类型线索：已找到 ${required.map((item) => item.label).join('、')}；内容是否正确仍需人工核对。`);
      }
    }
  }

  if (/原创|独立完成|不得抄袭|禁止抄袭|学术诚信/.test(text)) addCheck('manual', '请确认是否为独立完成、是否存在未注明出处的内容。当前工具无法验证原创性。');
  if (/小组|组队|团队|成员|分工|每组|组长|合作完成/.test(text)) addCheck('manual', '请核对小组人数、成员信息、分工和贡献说明是否齐全。');
  if (/答辩|汇报|展示|演讲|讲解|路演/.test(text)) addCheck('manual', '请核对汇报时长、展示文件、场地或线上安排以及答辩顺序。');
  if (/学习通|超星|雨课堂|智慧树|邮箱|邮件|发送至|发送到|提交到|上传到|上传至|提交平台|平台提交|群文件|钉钉|企业微信/.test(text)) addCheck('manual', '请确认提交平台或收件人无误，并在提交后保留成功凭证。');
  if (/迟交|逾期|补交|晚交|每天扣|扣\s*\d+\s*%|取消资格|不予接收/.test(text)) addCheck('manual', '请留意迟交扣分或不予接收规则，提交前再次确认时间与文件版本。');
  if (!checks.length) addCheck('manual', '这项要求暂时无法自动判断，请对照原文确认是否完成。');

  const status = checks.some((check) => check.status === 'attention')
    ? 'attention'
    : checks.some((check) => check.status === 'manual') ? 'manual' : 'matched';
  return { status, message: checks.map((check) => check.message).join(' ') };
}

function getVisibleItems() {
  if (activeCategory === '全部') return items;
  return items.filter((item) => item.categories.includes(activeCategory));
}

function renderCategoryFilters() {
  categoryFilters.replaceChildren();
  const counts = new Map();
  items.forEach((item) => {
    [...new Set(item.categories)].forEach((category) => {
      counts.set(category, (counts.get(category) || 0) + 1);
    });
  });
  const categories = [...counts.keys()].sort((a, b) => categoryOrder(a) - categoryOrder(b));
  if (activeCategory !== '全部' && !counts.has(activeCategory)) activeCategory = '全部';

  const createChip = (name, count, toneClass) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `filter-chip ${toneClass}${activeCategory === name ? ' is-active' : ''}`;
    button.setAttribute('aria-pressed', String(activeCategory === name));
    const dot = document.createElement('span');
    dot.className = 'filter-dot';
    dot.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = name;
    const badge = document.createElement('span');
    badge.className = 'filter-count';
    badge.textContent = count;
    button.append(dot, text, badge);
    button.addEventListener('click', () => {
      activeCategory = name;
      renderChecklist();
    });
    return button;
  };

  categoryFilters.append(createChip('全部', items.length, 'is-all'));
  categories.forEach((category) => {
    categoryFilters.append(createChip(category, counts.get(category), `tone-${toneForCategory(category)}`));
  });
  const visibleCount = activeCategory === '全部' ? items.length : items.filter((item) => item.categories.includes(activeCategory)).length;
  filterSummary.textContent = activeCategory === '全部'
    ? `共 ${items.length} 项，点击类别可快速筛选`
    : `${activeCategory} · 显示 ${visibleCount} 项`;
}

function renderChecklist() {
  renderCategoryFilters();
  checklist.replaceChildren();
  const visibleItems = getVisibleItems();
  if (!visibleItems.length) {
    const empty = document.createElement('div');
    empty.className = 'check-empty';
    empty.textContent = '这个类别下暂时没有事项。';
    checklist.append(empty);
  }

  items.forEach((item, index) => {
    if (activeCategory !== '全部' && !item.categories.includes(activeCategory)) return;
    const primaryTone = toneForCategory(item.categories[0]);
    const row = document.createElement('div');
    row.className = `check-item tone-${primaryTone}${item.done ? ' is-done' : ''}`;
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = item.done;
    checkbox.id = `check-${index}`;
    checkbox.setAttribute('aria-label', `完成：${item.text}`);
    checkbox.addEventListener('change', () => {
      item.done = checkbox.checked;
      renderChecklist();
    });

    const label = document.createElement('label');
    label.htmlFor = checkbox.id;
    label.textContent = item.text;

    const meta = document.createElement('div');
    meta.className = 'check-meta';
    const tags = document.createElement('div');
    tags.className = 'check-tags';
    item.categories.forEach((category) => {
      const tag = document.createElement('span');
      tag.className = `check-tag tone-${toneForCategory(category)}`;
      tag.textContent = category;
      tags.append(tag);
    });
    meta.append(tags);
    if (item.status) {
      const status = document.createElement('span');
      status.className = `match-status is-${item.status}`;
      status.textContent = { matched: '找到线索', attention: '需留意', manual: '人工确认' }[item.status];
      meta.append(status);
    }
    row.append(checkbox, label, meta);

    if (item.analysis) {
      const note = document.createElement('small');
      const noteStatus = item.status || 'manual';
      note.className = `match-note is-${noteStatus}`;
      note.textContent = item.analysis;
      row.append(note);
    }

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'item-delete';
    remove.textContent = '删除';
    remove.setAttribute('aria-label', `删除事项：${item.text}`);
    remove.addEventListener('click', () => {
      items.splice(index, 1);
      renderChecklist();
    });
    row.append(remove);
    checklist.append(row);
  });

  const done = items.filter((item) => item.done).length;
  progressCount.textContent = `${done} / ${items.length} 项完成`;
  progressFill.style.width = items.length ? `${(done / items.length) * 100}%` : '0%';
  summaryTotal.textContent = items.length;
  summaryMatched.textContent = items.filter((item) => item.status === 'matched').length;
  summaryAttention.textContent = items.filter((item) => item.status === 'attention').length;
  summaryManual.textContent = items.filter((item) => !item.status || item.status === 'manual').length;
}
function renderSelectedFiles() {
  selectedFilesList.replaceChildren();
  selectedFilesList.hidden = submissionFiles.length === 0;
  document.querySelector('#clear-files-button').hidden = submissionFiles.length === 0;
  submissionFiles.forEach((file) => {
    const item = document.createElement('li');
    item.textContent = file.webkitRelativePath || file.name;
    selectedFilesList.append(item);
  });
  selectedFilesSummary.textContent = submissionFiles.length
    ? `已选择 ${submissionFiles.length} 个 PDF / DOCX 文件`
    : '也可以只粘贴作业要求生成清单。文件夹内只读取 PDF 和 DOCX。';
}

function addSubmissionFiles(fileList) {
  const supported = [];
  let ignored = 0;
  for (const file of fileList) {
    if (['pdf', 'docx'].includes(extensionOf(file.name))) supported.push(file);
    else ignored += 1;
  }
  const unique = new Map(submissionFiles.map((file) => [`${file.name}:${file.size}:${file.lastModified}`, file]));
  supported.forEach((file) => unique.set(`${file.name}:${file.size}:${file.lastModified}`, file));
  submissionFiles = [...unique.values()];
  renderSelectedFiles();
  analysisStatus.textContent = ignored ? `已忽略 ${ignored} 个非 PDF / DOCX 文件。` : '';
}

function renderDocumentResults(documents) {
  documentResults.replaceChildren();
  documentResults.hidden = documents.length === 0;
  if (!documents.length) return;

  const heading = document.createElement('h3');
  heading.textContent = `文件内容提取（${documents.length} 个）`;
  documentResults.append(heading);
  documents.forEach((result) => {
    const card = document.createElement('article');
    card.className = 'document-card';
    const name = document.createElement('strong');
    name.textContent = result.name;
    card.append(name);

    const meta = document.createElement('p');
    meta.className = `document-meta${result.error ? ' document-error' : ''}`;
    if (result.error) {
      meta.textContent = `读取失败：${result.error}`;
    } else {
      const characters = result.text.replace(/\s/g, '').length;
      meta.textContent = `${result.kind}${result.pageCount ? ` · ${result.pageCount} 页` : ''} · 提取约 ${characters} 字`;
    }
    card.append(meta);

    if (!result.error) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = result.text ? '展开文本预览' : '未提取到文字（可能是扫描版 PDF）';
      details.append(summary);
      if (result.text) {
        const preview = document.createElement('pre');
        preview.className = 'document-preview';
        preview.textContent = result.text.slice(0, 4000);
        details.append(preview);
      }
      card.append(details);
    }
    documentResults.append(card);
  });
}

async function analyzeFiles() {
  const requirementText = assignmentInput.value.trim();
  if (!requirementText && submissionFiles.length === 0) {
    analysisStatus.textContent = '先粘贴作业要求，或选择待检查文件。';
    assignmentInput.focus();
    return;
  }
  if (submissionFiles.length > MAX_FILES) {
    analysisStatus.textContent = `一次最多分析 ${MAX_FILES} 个文件，请分批选择。`;
    return;
  }

  analyzeButton.disabled = true;
  analysisStatus.textContent = '正在本地读取文件，请稍候……';
  try {
    extractedDocuments = await Promise.all(submissionFiles.map(async (file) => {
      try {
        return { ...await extractDocument(file), name: file.webkitRelativePath || file.name };
      } catch (error) {
        return { name: file.webkitRelativePath || file.name, error: error.message };
      }
    }));
    const requirements = splitRequirements(assignmentInput.value);
    const usable = extractedDocuments.filter((document) => !document.error);
    items = requirements.map((text) => {
      const categories = categoriesFor(text);
      const comparison = analyzeRequirement(text, extractedDocuments);
      return {
        text,
        categories,
        done: false,
        status: comparison.status,
        analysis: comparison?.message,
      };
    });
    activeCategory = '全部';
    renderChecklist();
    renderDocumentResults(extractedDocuments);
    copyStatus.textContent = '';
    checklistPanel.hidden = false;
    analysisStatus.textContent = extractedDocuments.some((document) => document.error)
      ? '部分文件读取失败，详情见下方；其余文件已处理。'
      : `完成：读取 ${usable.length} 个文件。所有结论都需要人工复核。`;
    checklistPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    analysisStatus.textContent = `分析失败：${error.message}`;
    console.error('Assignment file analysis failed:', error);
  } finally {
    analyzeButton.disabled = false;
  }
}

document.querySelector('#sample-button').addEventListener('click', async () => {
  assignmentInput.value = sampleAssignment;
  await analyzeFiles();
});

document.querySelector('#requirement-file-button').addEventListener('click', () => requirementFileInput.click());
requirementFileInput.addEventListener('change', async () => {
  const file = requirementFileInput.files?.[0];
  if (!file) return;
  analysisStatus.textContent = `正在本地读取 ${file.name}……`;
  try {
    const extracted = await extractDocument(file);
    assignmentInput.value = extracted.text;
    document.querySelector('#requirement-file-name').textContent = extracted.text
      ? `${file.name} · 已提取约 ${extracted.text.replace(/\s/g, '').length} 字`
      : `${file.name} · 未提取到文字，可能是扫描版 PDF`;
    analysisStatus.textContent = '要求文件已读取到文本框，请检查识别内容。';
  } catch (error) {
    document.querySelector('#requirement-file-name').textContent = `读取失败：${error.message}`;
    analysisStatus.textContent = '要求文件读取失败，请粘贴文字或另存为 PDF / DOCX 后重试。';
  } finally {
    requirementFileInput.value = '';
  }
});

document.querySelector('#files-button').addEventListener('click', () => submissionFileInput.click());
document.querySelector('#folder-button').addEventListener('click', () => submissionFolderInput.click());
document.querySelector('#clear-files-button').addEventListener('click', () => {
  submissionFiles = [];
  submissionFileInput.value = '';
  submissionFolderInput.value = '';
  renderSelectedFiles();
  analysisStatus.textContent = '';
});
submissionFileInput.addEventListener('change', () => {
  addSubmissionFiles(submissionFileInput.files);
  submissionFileInput.value = '';
});
submissionFolderInput.addEventListener('change', () => {
  addSubmissionFiles(submissionFolderInput.files);
  submissionFolderInput.value = '';
});
analyzeButton.addEventListener('click', analyzeFiles);

if (new URLSearchParams(window.location.search).get('demo') === '1') {
  assignmentInput.value = sampleAssignment;
  analyzeFiles();
}

function addItem() {
  const field = document.querySelector('#manual-item');
  const text = field.value.trim();
  if (!text) {
    field.focus();
    return;
  }
  items.push({ text, categories: categoriesFor(text), done: false, status: 'manual' });
  field.value = '';
  activeCategory = '全部';
  renderChecklist();
  field.focus();
}

document.querySelector('#add-item-button').addEventListener('click', addItem);
document.querySelector('#manual-item').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') addItem();
});

document.querySelector('#copy-button').addEventListener('click', async () => {
  const remaining = items.filter((item) => !item.done).map((item) => `□ [${item.categories[0]}] ${item.text}`).join('\n');
  if (!remaining) {
    copyStatus.textContent = '清单已全部完成。';
    return;
  }
  try {
    await navigator.clipboard.writeText(remaining);
    copyStatus.textContent = '未完成事项已复制。';
  } catch (error) {
    copyStatus.textContent = '复制失败，请检查浏览器剪贴板权限。';
    console.error('Unable to copy checklist:', error);
  }
});

document.querySelector('#reset-button').addEventListener('click', () => {
  checklistPanel.hidden = true;
  assignmentInput.focus();
});
