import * as pdfjsLib from '../vendor/pdfjs/pdf.mjs';
import { decodeTextBytes } from './encoding.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.mjs', import.meta.url).href;

export const MAX_FILE_SIZE = 15 * 1024 * 1024;
export const MAX_PDF_PAGES = 120;
export const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'txt', 'md', 'markdown'];

const MAX_DOCX_XML_SIZE = 20 * 1024 * 1024;

function extensionOf(name) {
  const match = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return match ? match[1] : '';
}

function tidyExtractedText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u3000]/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function appendPdfItem(buffer, value, hasEol) {
  if (!value) return buffer;
  let next = buffer;
  if (next && /[A-Za-z0-9]$/.test(next) && /^[A-Za-z0-9]/.test(value)) next += ' ';
  next += value;
  if (hasEol) next += '\n';
  return next;
}

async function extractPdf(file) {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: new URL('../vendor/pdfjs/cmaps/', import.meta.url).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href
  });

  try {
    const pdfDocument = await loadingTask.promise;
    const pageCount = pdfDocument.numPages;
    if (pageCount > MAX_PDF_PAGES) {
      throw new Error(`PDF 有 ${pageCount} 页，超过 ${MAX_PDF_PAGES} 页上限，请拆分后再试。`);
    }

    const pages = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await pdfDocument.getPage(pageNumber);
      const content = await page.getTextContent();
      let pageText = '';
      for (const item of content.items) {
        if (typeof item.str === 'string') pageText = appendPdfItem(pageText, item.str, Boolean(item.hasEOL));
      }
      pages.push(pageText.trim());
      page.cleanup();
    }

    const text = tidyExtractedText(pages.filter(Boolean).join('\n\n'));
    if (!text) {
      throw new Error('这份 PDF 没有提取到可选文字，可能是扫描图片；请先转成可复制文字的 PDF，或直接粘贴笔记。');
    }
    return { text, kind: 'PDF', encoding: 'PDF 文本层', pageCount };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('当前浏览器不支持 DOCX 解压，请更新浏览器，或把内容另存为 PDF / TXT。');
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
  if (endOffset < 0) throw new Error('不是有效的 DOCX 文件，或文件已经损坏。');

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
  else throw new Error(`不支持此 DOCX 压缩方式（${documentEntry.method}）。`);

  const xml = new DOMParser().parseFromString(decoder.decode(xmlBytes), 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('DOCX 正文 XML 无法读取。');

  const parts = [];
  function walk(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.localName === 't') {
      parts.push(node.textContent || '');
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

  const text = tidyExtractedText(parts.join(''));
  if (!text) throw new Error('DOCX 中没有可读取的正文。');
  return { text, kind: 'Word', encoding: 'DOCX XML', pageCount: null };
}

async function extractPlainText(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const decoded = decodeTextBytes(bytes);
  const text = tidyExtractedText(decoded.text);
  if (!text) throw new Error('这个文件里没有可读取的文字。');
  const replacementCount = (text.match(/\ufffd/g) || []).length;
  if (replacementCount > Math.max(3, text.length * 0.03)) {
    throw new Error('这个文本文件的编码无法可靠识别。请另存为 UTF-8 或 GB18030 后再试，也可以直接粘贴文字。');
  }
  return {
    text,
    kind: extensionOf(file.name) === 'markdown' || extensionOf(file.name) === 'md' ? 'Markdown' : '文本',
    encoding: decoded.encoding,
    confidence: decoded.confidence,
    pageCount: null
  };
}

export async function extractDocument(file) {
  if (!file) throw new Error('没有选择文件。');
  if (file.size > MAX_FILE_SIZE) throw new Error(`“${file.name}”超过 15 MB，请先压缩或拆分。`);
  const extension = extensionOf(file.name);
  if (extension === 'pdf') return extractPdf(file);
  if (extension === 'docx') return extractDocx(file);
  if (extension === 'txt' || extension === 'md' || extension === 'markdown') return extractPlainText(file);
  if (extension === 'doc') throw new Error('暂不支持旧版 .doc，请在 Word 中另存为 .docx 或 PDF。');
  throw new Error('暂不支持这个格式，请选择 PDF、DOCX、TXT 或 Markdown。');
}

export function fileAcceptList() {
  return '.pdf,.docx,.txt,.md,.markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown';
}
