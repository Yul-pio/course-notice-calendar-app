import * as pdfjsLib from './vendor/pdfjs/pdf.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.mjs', import.meta.url).href;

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
const deadlinePanel = document.querySelector('#deadline-panel');
const deadlineList = document.querySelector('#deadline-list');
const deadlineExportButton = document.querySelector('#deadline-export');
const deadlineSummary = document.querySelector('#deadline-summary');
const exportMarkdownButton = document.querySelector('#export-markdown');
const exportStatus = document.querySelector('#export-status');
const termStartField = document.querySelector('#assignment-term-start');

const MAX_FILE_SIZE = 30 * 1024 * 1024;
const MAX_DOCX_XML_SIZE = 20 * 1024 * 1024;
const MAX_FILES = 30;
const MAX_PDF_PAGES = 300;
let items = [];
let submissionFiles = [];
let extractedDocuments = [];

const sampleAssignment = `实验报告需在本周五 23:59 前提交到学习通。
报告不少于2500字，PDF格式，文件名为“课程名-学号-姓名”。
报告需包含实验目的、实验步骤、结果分析和结论。
评分重点：数据分析占40%，讨论与误差分析占30%，格式规范占20%，按时提交占10%。
另外需上传原始数据表（Excel）和实验截图。`;

const labels = [
  { name: '时间要求', pattern: /截止|截至|最晚|之前|前提交|前完成|于.{0,12}(提交|上传|交)|\d{1,2}月\d{1,2}日|20\d{2}[-./年]/ },
  { name: '评分重点', pattern: /评分|分值|占\s*\d+%|占比|评分标准|评价标准|考察重点|评分重点/ },
  { name: '格式要求', pattern: /格式|字数|不少于|不超过|页数|字体|行距|文件名|命名|pdf|word|docx|pptx|xlsx|a4|参考文献|引用/i },
  { name: '提交材料', pattern: /提交|上传|交作业|附件|需交|需提交|需上传|报告|论文|截图|原始数据|源代码|源码|视频|演示文稿/ }
];

function categoriesFor(text) {
  const found = labels.filter((label) => label.pattern.test(text)).map((label) => label.name);
  return found.length ? found : ['其他要求'];
}

function splitRequirements(text) {
  return text
    .split(/\n+|(?<=[。！？；;])\s*|(?<=[，,])(?=(?:必须|需|应|不|至少|最多|不少于|不超过|PDF|Word|文件名|命名|提交|上传|截止|格式|评分|字数))/i)
    .map((part) => part.replace(/^\s*(?:[-*•·]|\d+[.)、])\s*/, '').trim())
    .filter(Boolean);
}

function extensionOf(name) {
  return name.toLowerCase().split('.').pop() ?? '';
}

async function extractPdf(file) {
  const document = await pdfjsLib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: new URL('./vendor/pdfjs/cmaps/', import.meta.url).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('./vendor/pdfjs/standard_fonts/', import.meta.url).href
  }).promise;
  if (document.numPages > MAX_PDF_PAGES) {
    await document.destroy();
    throw new Error(`PDF 超过 ${MAX_PDF_PAGES} 页，请拆分后重试。`);
  }
  const pages = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => item.str).filter(Boolean).join(' '));
  }
  return { text: pages.join('\n'), pageCount: document.numPages };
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

function analyzeRequirement(text, documents) {
  const usable = documents.filter((document) => !document.error);
  const combinedText = usable.map((document) => document.text).join('\n');
  const normalizedBody = normalizedText(combinedText);
  const names = usable.map((document) => document.name.toLowerCase());
  const pdfRequired = /\.pdf\b|pdf格式|pdf文件/i.test(text);
  const docxRequired = /\.docx\b|word格式|word文档/i.test(text);
  const checks = [];
  const addCheck = (status, message) => checks.push({ status, message });

  if (pdfRequired || docxRequired) {
    const expected = [
      ...(pdfRequired ? ['PDF'] : []),
      ...(docxRequired ? ['DOCX'] : [])
    ];
    const found = expected.filter((format) => names.some((name) => name.endsWith(`.${format.toLowerCase()}`)));
    if (!usable.length) {
      addCheck('manual', `要求格式为 ${expected.join('、')}，但还没有读取提交文件。`);
    } else if (found.length === expected.length) {
      const evidence = usable.filter((document) => expected.some((format) => document.name.toLowerCase().endsWith(`.${format.toLowerCase()}`))).map((document) => document.name);
      addCheck('matched', `格式线索：找到 ${found.join('、')} 文件（${evidence.join('、')}）。`);
    } else {
      addCheck('attention', `格式线索：未找到 ${expected.filter((format) => !found.includes(format)).join('、')} 文件，可能漏选或格式不符。`);
    }
  }

  const minWords = text.match(/(?:不少于|至少|不低于)\s*(\d{2,6})\s*字/) ?? text.match(/(\d{2,6})\s*字以上/);
  const maxWords = text.match(/(?:不超过|至多|最多)\s*(\d{2,6})\s*字/);
  if (minWords || maxWords) {
    const count = combinedText.replace(/\s/g, '').length;
    if (!usable.length) {
      addCheck('manual', '还没有可读取的正文，无法估算字数。');
    } else if (minWords && count < Number(minWords[1])) {
      addCheck('attention', `已读文件合计约 ${count} 字，低于 ${minWords[1]} 字；请确认是否漏选文件。`);
    } else if (maxWords && count > Number(maxWords[1])) {
      addCheck('attention', `已读文件合计约 ${count} 字，超过 ${maxWords[1]} 字；请确认统计口径。`);
    } else {
      addCheck('matched', `已读文件合计约 ${count} 字，符合字数线索；统计可能包含标题等内容。`);
    }
  }

  const includes = text.match(/(?:包含|包括|需有|必须有|应有|需包含|应包含)\s*([^。；;\n]+)/);
  if (includes) {
    const terms = includes[1]
      .split(/[、，,]/)
      .flatMap((part) => part.split(/以及|和|及|与/))
      .map((term) => normalizedText(term).replace(/[：:。.!！?？]/g, ''))
      .filter((term) => term.length >= 2);
    if (terms.length) {
      if (!usable.length) {
        addCheck('manual', `要求包含 ${terms.join('、')}，但还没有可读取的正文。`);
      } else {
        const missing = terms.filter((term) => !normalizedBody.includes(term));
        const found = terms.filter((term) => !missing.includes(term));
        const evidence = found.slice(0, 3).map((term) => {
          const source = usable.find((document) => normalizedText(document.text).includes(term));
          if (!source) return '';
          const index = source.text.toLowerCase().indexOf(term.toLowerCase());
          const excerpt = index < 0
            ? '找到原词（可能因换行无法显示片段）'
            : `“${source.text.slice(Math.max(0, index - 24), index + term.length + 36).replace(/\s+/g, ' ')}”`;
          return `${term} → ${source.name} ${excerpt}`;
        }).filter(Boolean);
        const message = [
          found.length ? `找到原词：${found.join('、')}` : '',
          missing.length ? `未找到：${missing.join('、')}（可能是措辞不同）` : '',
          evidence.length ? `证据：${evidence.join('；')}` : ''
        ].filter(Boolean).join('。');
        addCheck(missing.length ? 'attention' : 'matched', `${message}。`);
      }
    }
  }

  if (/文件名|命名/.test(text)) {
    const fileNames = usable.map((document) => document.name);
    addCheck('manual', fileNames.length
      ? `请人工核对文件名模板。已读取：${fileNames.join('、')}。`
      : '请人工核对文件名模板。');
  }
  if (/截止|截至|最晚|之前|前提交|前完成|提交时间/.test(text)) {
    addCheck('manual', '截止时间无法从提交文件验证，请对照原通知确认。');
  }
  if (/评分|分值|占比|占\s*\d+%|评分标准|评价标准/.test(text)) {
    addCheck('manual', '评分质量无法自动判断，请逐条对照评分标准。');
  }
  if (/原始数据|截图|附件|源代码|源码|演示文稿|视频|电子表格/.test(text)) {
    addCheck('manual', '请逐个核对附件或截图；当前版本只读取 PDF / DOCX 正文，不能确认嵌入图片或独立附件是否齐全。');
  }
  if (!checks.length) addCheck('manual', '当前规则无法可靠判断，请人工核对。');
  const status = checks.some((check) => check.status === 'attention')
    ? 'attention'
    : checks.some((check) => check.status === 'manual') ? 'manual' : 'matched';
  return {
    status,
    message: checks.map((check) => check.message).join(' ')
  };
}

function renderChecklist() {
  checklist.replaceChildren();
  items.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = `check-item${item.done ? ' is-done' : ''}`;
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
      tag.className = `check-tag${category === '时间要求' ? ' is-key' : ''}`;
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
      note.className = `match-note${item.status === 'attention' ? ' is-warning' : ''}`;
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
    renderChecklist();
    renderDocumentResults(extractedDocuments);
    renderDeadlinePanel();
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

function renderDeadlinePanel() {
  const text = assignmentInput.value;
  const result = Keli.parseNotice(text, { termStart: Keli.parseDateInput(termStartField.value) });
  const deadlines = result.events.filter((event) => event.type !== '其他' || event.deadline);
  deadlinePanel.hidden = deadlines.length === 0;
  deadlineList.replaceChildren();
  if (!deadlines.length) return;

  deadlines.forEach((event) => {
    const item = document.createElement('li');
    const date = document.createElement('strong');
    date.textContent = `${event.date}${event.startTime ? ` ${event.startTime}` : ' 全天'}`;
    const title = document.createElement('span');
    title.textContent = `${event.type}${event.title ? ` · ${event.title}` : ''}`;
    item.append(date, title);
    if (event.past) {
      const past = document.createElement('em');
      past.textContent = '已过期';
      item.append(past);
    }
    deadlineList.append(item);
  });
  deadlineSummary.textContent = `从要求里提取到 ${deadlines.length} 个时间点${result.unmatched.length ? `，另有 ${result.unmatched.length} 句没识别出日期` : ''}。导出前请对照原通知核对。`;
  deadlineExportButton.disabled = false;
}

deadlineExportButton.addEventListener('click', () => {
  const result = Keli.parseNotice(assignmentInput.value, { termStart: Keli.parseDateInput(termStartField.value) });
  const events = result.events.filter((event) => event.type !== '其他' || event.deadline);
  if (!events.length) return;
  const ics = Keli.buildEventCalendar(events, {
    calendarName: '课历 · 作业截止',
    reminderMinutes: [1440, 120]
  });
  Keli.downloadIcs(ics, 'assignment-deadlines.ics');
  deadlineSummary.textContent = `已下载 ${Keli.countEvents(ics)} 个截止时间。打开文件即可导入日历。`;
});

exportMarkdownButton.addEventListener('click', () => {
  if (!items.length) return;
  const lines = ['# 作业检查清单', '', `> 生成时间：${new Date().toLocaleString('zh-CN')}`, ''];
  items.forEach((item) => {
    lines.push(`- [${item.done ? 'x' : ' '}] ${item.text}`);
    if (item.analysis) lines.push(`  - ${item.analysis}`);
  });
  const done = items.filter((item) => item.done).length;
  lines.push('', `进度：${done} / ${items.length}`);
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = '作业检查清单.md';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  exportStatus.textContent = '已导出 Markdown 清单，可粘贴到 Notion / 备忘录。';
});

termStartField.addEventListener('input', renderDeadlinePanel);
assignmentInput.addEventListener('input', renderDeadlinePanel);

document.querySelector('#sample-button').addEventListener('click', () => {
  assignmentInput.value = sampleAssignment;
  renderDeadlinePanel();
  assignmentInput.focus();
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

function addItem() {
  const field = document.querySelector('#manual-item');
  const text = field.value.trim();
  if (!text) {
    field.focus();
    return;
  }
  items.push({ text, categories: categoriesFor(text), done: false, status: 'manual' });
  field.value = '';
  renderChecklist();
  field.focus();
}

document.querySelector('#add-item-button').addEventListener('click', addItem);
document.querySelector('#manual-item').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') addItem();
});

document.querySelector('#copy-button').addEventListener('click', async () => {
  const remaining = items.filter((item) => !item.done).map((item) => `□ ${item.text}`).join('\n');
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
