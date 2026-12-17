import { decodeTextBytes } from './encoding.mjs';

const HEADER_ALIASES = {
  word: ['单词', '词汇', '英文', '英语', '词组', '术语', 'word', 'words', 'term', 'vocabulary', 'vocab', 'front'],
  meaning: ['释义', '中文', '含义', '意思', '翻译', '解释', '定义', 'meaning', 'definition', 'translation', 'back'],
  phonetic: ['音标', '读音', '发音', 'pronunciation', 'phonetic', 'ipa'],
  example: ['例句', '示例', '例子', '用法', '短语', '搭配', 'example', 'sentence']
};

function stableHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < String(value || '').length; index += 1) {
    hash ^= String(value).charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function normalizeHeader(value) {
  return String(value || '').toLowerCase().replace(/[\s_\-—–/\\()[\]（）【】:：,，.。]+/g, '');
}

function normalizeCell(value) {
  return String(value == null ? '' : value).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

const DECORATIVE_BOUNDARY = /[\u25a0-\u25ff\u2600-\u27bf\u2b00-\u2bff\ue000-\uf8ff\ufffd\ufe0f\u20e3\p{Extended_Pictographic}]/gu;
const CONTROL_CHARACTER_BOUNDARY = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
const CJK_RADICAL_EQUIVALENTS = {
  '\u2ea0': '民', '\u2ec5': '见', '\u2ec9': '贝', '\u2ecb': '车', '\u2ed3': '长', '\u2ed4': '门',
  '\u2ed8': '青', '\u2eda': '页', '\u2edb': '风', '\u2edc': '飞', '\u2ee2': '马', '\u2ee5': '鱼',
  '\u2ee6': '鸟', '\u2ee8': '麦', '\u2ee9': '黄', '\u2eec': '齐', '\u2eee': '齿', '\u2ef0': '龙', '\u2ef3': '龟'
};
const ENGLISH_PART_OF_SPEECH = String.raw`(?:interj|abbr|adj|adv|prep|conj|pron|modal|aux|art|int|num|pl|vt|vi|n|v|a|ad)\.`;
const VOCAB_ENTRY_PATTERN = new RegExp(
  String.raw`(?:(\d{1,3})\s*[.、)．]\s*)?` +
    String.raw`([A-Za-z][A-Za-z'’\-]*(?:\s+[A-Za-z][A-Za-z'’\-]*){0,4})\s*` +
    String.raw`(?:(\[[^\]\n]{1,60}\]|\/[^\/\n]{1,60}\/))?\s*` +
    String.raw`(${ENGLISH_PART_OF_SPEECH}(?:\s*(?:&|\/|,|，|and)?\s*${ENGLISH_PART_OF_SPEECH})*)\s*` +
    String.raw`([\u3400-\u9fff][\u3400-\u9fff\u3000-\u303f\uff00-\uffef·—…（）()“”‘’"、,，；;：:!?！？ ]*)`,
  'gu'
);

function normalizeVocabText(value) {
  let text = String(value == null ? '' : value);
  if (typeof text.normalize === 'function') {
    try {
      text = text.normalize('NFKC');
    } catch {
      // Continue with the remaining cleanup when NFKC is unavailable.
    }
  }
  return text
    .replace(CONTROL_CHARACTER_BOUNDARY, '\n')
    .replace(/[\u2e80-\u2eff]/g, (character) => CJK_RADICAL_EQUIVALENTS[character] || character)
    .replace(/\r\n?/g, '\n')
    .replace(DECORATIVE_BOUNDARY, '\n')
    .replace(/[\u00a0\u3000]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function polishChinesePunctuation(value) {
  return String(value || '')
    .replace(/,/g, '，')
    .replace(/;/g, '；')
    .replace(/:/g, '：')
    .replace(/\(/g, '（')
    .replace(/\)/g, '）');
}

export function parseWordListText(text, sourceLabel = '原文词表') {
  const normalized = normalizeVocabText(text);
  const empty = { cards: [], columns: null, headerFound: false, preview: [], totalRows: 0, matchedEntries: 0, coverage: 0 };
  if (!normalized) return empty;

  const cards = [];
  const preview = [];
  const seen = new Set();
  let matchedChars = 0;
  for (const match of normalized.matchAll(VOCAB_ENTRY_PATTERN)) {
    const word = normalizeCell(match[2]);
    const phonetic = normalizeCell(match[3] || '');
    const partOfSpeech = normalizeCell(match[4] || '');
    const definition = normalizeCell(polishChinesePunctuation(match[5] || ''));
    if (!word || !definition) continue;
    matchedChars += match[0].replace(/\s/g, '').length;
    const meaning = `${partOfSpeech} ${definition}`.trim();
    const signature = `${word.toLowerCase()}|${meaning}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    const card = {
      id: `vocab-text-${cards.length + 1}-${stableHash(`${word}|${meaning}`)}`,
      type: 'vocab',
      question: word,
      answer: meaning,
      word,
      meaning,
      phonetic,
      example: '',
      source: sourceLabel,
      known: false
    };
    cards.push(card);
    if (preview.length < 6) preview.push({ word, meaning, phonetic, example: '' });
  }

  const totalChars = Math.max(1, normalized.replace(/\s/g, '').length);
  const coverage = matchedChars / totalChars;
  if (cards.length < 2 || coverage < 0.45) return { ...empty, matchedEntries: cards.length, coverage };
  return { cards, columns: { word: 0, meaning: 1, phonetic: 2, example: null }, headerFound: false, preview, totalRows: cards.length, matchedEntries: cards.length, coverage };
}

export function looksLikeEnglishVocabulary(text) {
  const normalized = normalizeVocabText(text);
  if (normalized.length < 12) return false;
  const phoneticCount = (normalized.match(/\[[^\]\n]{1,60}\]|\/[^\/\n]{1,60}\//g) || []).length;
  const partOfSpeech = new RegExp(ENGLISH_PART_OF_SPEECH, 'g');
  const partOfSpeechCount = (normalized.match(partOfSpeech) || []).length;
  return phoneticCount >= 2 && partOfSpeechCount >= 2;
}

function trimRows(rows) {
  return rows
    .map((row) => row.map(normalizeCell))
    .filter((row) => row.some(Boolean));
}

export function detectDelimiter(text) {
  const sample = String(text || '').split(/\r?\n/).slice(0, 8).join('\n');
  const candidates = ['\t', ',', ';', '|', '，'];
  const counts = new Map(candidates.map((item) => [item, 0]));
  let quoted = false;
  for (let index = 0; index < sample.length; index += 1) {
    const char = sample[index];
    if (char === '"') {
      if (quoted && sample[index + 1] === '"') index += 1;
      else quoted = !quoted;
      continue;
    }
    if (!quoted && counts.has(char)) counts.set(char, counts.get(char) + 1);
  }
  for (const candidate of ['\t', ',', ';', '|', '，']) {
    if (counts.get(candidate) > 0) return candidate;
  }
  return ',';
}

export function parseDelimitedRows(text, delimiter) {
  const source = String(text || '').replace(/^\ufeff/, '');
  const splitter = delimiter || detectDelimiter(source);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') { cell += '"'; index += 1; }
        else quoted = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"' && cell.length === 0) { quoted = true; continue; }
    if (char === splitter) { row.push(cell); cell = ''; continue; }
    if (char === '\r' || char === '\n') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(cell); cell = '';
      if (row.some((item) => item.trim())) rows.push(row);
      row = [];
      continue;
    }
    cell += char;
  }
  row.push(cell);
  if (row.some((item) => item.trim())) rows.push(row);
  return rows;
}

function headerRole(cell) {
  const normalized = normalizeHeader(cell);
  if (!normalized) return null;
  const exact = [];
  for (const role of Object.keys(HEADER_ALIASES)) {
    for (const alias of HEADER_ALIASES[role]) {
      const target = normalizeHeader(alias);
      if (normalized === target) exact.push({ role, weight: 10 + target.length });
      else if (target.length >= 2 && normalized.includes(target)) exact.push({ role, weight: target.length });
    }
  }
  if (!exact.length) return null;
  const meaningFirst = exact.filter((item) => item.role === 'meaning');
  const phoneticFirst = exact.filter((item) => item.role === 'phonetic');
  const exampleFirst = exact.filter((item) => item.role === 'example');
  const pool = meaningFirst.length ? meaningFirst : phoneticFirst.length ? phoneticFirst : exampleFirst.length ? exampleFirst : exact;
  return pool.sort((a, b) => b.weight - a.weight)[0].role;
}

export function findHeaderMapping(row) {
  const mapping = { word: null, meaning: null, phonetic: null, example: null };
  (row || []).forEach((cell, index) => {
    const role = headerRole(cell);
    if (role && mapping[role] == null) mapping[role] = index;
  });
  return mapping;
}

function columnMetrics(rows, index) {
  const values = rows.map((row) => normalizeCell(row[index])).filter(Boolean);
  const count = Math.max(1, values.length);
  const chineseCount = values.filter((value) => /[\u3400-\u9fff]/.test(value)).length;
  const latinCount = values.filter((value) => /[A-Za-z]/.test(value)).length;
  const ipaCount = values.filter((value) => /[\/\[\]ːəɪʊæɑɔʌɜθðʃʒŋ]/.test(value)).length;
  const shortCount = values.filter((value) => value.length <= 24).length;
  const longCount = values.filter((value) => value.length >= 8).length;
  const averageLength = values.reduce((sum, value) => sum + value.length, 0) / count;
  return {
    index,
    count: values.length,
    chineseRatio: chineseCount / count,
    latinRatio: latinCount / count,
    ipaRatio: ipaCount / count,
    shortRatio: shortCount / count,
    longRatio: longCount / count,
    averageLength
  };
}

export function detectWordListColumns(inputRows) {
  const rows = trimRows(inputRows || []);
  if (rows.length < 2) return null;
  const width = Math.max(...rows.map((row) => row.length));
  const header = findHeaderMapping(rows[0]);
  if (header.word != null && header.meaning != null) {
    return {
      columns: { ...header },
      headerFound: true,
      dataRows: rows.slice(1),
      headerRow: rows[0],
      width
    };
  }

  const dataRows = rows;
  const metrics = Array.from({ length: width }, (_, index) => columnMetrics(dataRows, index));
  const used = new Set();
  const pick = (scoreFn, exclude = new Set()) => {
    let best = null;
    for (const item of metrics) {
      if (used.has(item.index) || exclude.has(item.index)) continue;
      const score = scoreFn(item);
      if (!best || score > best.score) best = { ...item, score };
    }
    return best && best.score > 0 ? best : null;
  };

  const phonetic = pick((item) => item.ipaRatio * 10 + (item.index === 2 ? 0.1 : 0));
  if (phonetic) used.add(phonetic.index);
  const word = pick((item) => item.latinRatio * 5 + item.shortRatio * 2 - item.chineseRatio * 1.5 - item.averageLength * 0.02);
  if (word) used.add(word.index);
  const meaning = pick((item) => item.chineseRatio * 6 + item.shortRatio * 1.5 + item.longRatio * 0.5);
  if (meaning) used.add(meaning.index);
  const example = pick((item) => item.longRatio * 5 + item.averageLength * 0.12 - item.chineseRatio * 0.3);
  if (example) used.add(example.index);

  const columns = {
    word: word ? word.index : (width > 0 ? 0 : null),
    meaning: meaning ? meaning.index : (width > 1 ? 1 : null),
    phonetic: phonetic ? phonetic.index : header.phonetic,
    example: example ? example.index : header.example
  };
  if (columns.word === columns.meaning) columns.meaning = width > 1 ? (columns.word === 0 ? 1 : 0) : null;
  if (columns.word == null || columns.meaning == null) return null;
  return { columns, headerFound: false, dataRows, headerRow: null, width };
}

export function rowsToVocabCards(inputRows, sourceLabel = '词表导入') {
  const detected = detectWordListColumns(inputRows);
  if (!detected) return { cards: [], columns: null, headerFound: false, preview: [], totalRows: 0 };
  const { columns, dataRows, headerFound } = detected;
  const cards = [];
  const preview = [];
  dataRows.forEach((row) => {
    const word = normalizeCell(row[columns.word]);
    const meaning = normalizeCell(row[columns.meaning]);
    if (!word || !meaning) return;
    const phonetic = columns.phonetic != null ? normalizeCell(row[columns.phonetic]) : '';
    const example = columns.example != null ? normalizeCell(row[columns.example]) : '';
    const card = {
      id: `vocab-${cards.length + 1}-${stableHash(`${word}|${meaning}`)}`,
      type: 'vocab',
      question: word,
      answer: meaning,
      word,
      meaning,
      phonetic,
      example,
      source: sourceLabel,
      known: false
    };
    cards.push(card);
    if (preview.length < 6) preview.push({ word, meaning, phonetic, example });
  });
  return { cards, columns, headerFound, preview, totalRows: dataRows.length, headerRow: detected.headerRow };
}

export function parseWordListCsvText(text) {
  const rows = parseDelimitedRows(text);
  const result = rowsToVocabCards(rows);
  return { ...result, rows, delimiter: detectDelimiter(text) };
}

function decodeXml(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') throw new Error('当前浏览器不支持 XLSX 解压，请改用 CSV 或更新浏览器。');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 40 * 1024 * 1024) { await reader.cancel(); throw new Error('XLSX 解压后体积过大，已停止读取。'); }
    chunks.push(value);
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return output;
}

export async function readZipEntries(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const searchStart = Math.max(0, bytes.length - 65557);
  let endOffset = -1;
  for (let offset = bytes.length - 22; offset >= searchStart; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) { endOffset = offset; break; }
  }
  if (endOffset < 0) throw new Error('不是有效的 XLSX 文件。');
  const count = view.getUint16(endOffset + 10, true);
  let cursor = view.getUint32(endOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map();
  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error('XLSX 文件目录损坏。');
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue;
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('XLSX 文件条目损坏。');
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.subarray(dataOffset, dataOffset + compressedSize);
    let data;
    if (method === 0) data = compressed;
    else if (method === 8) data = await inflateRaw(compressed);
    else throw new Error(`不支持此 XLSX 压缩方式（${method}）。`);
    entries.set(name, data);
  }
  return entries;
}

function parseSharedStrings(xml) {
  const values = [];
  const itemPattern = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let item;
  while ((item = itemPattern.exec(xml))) {
    const parts = [];
    const textPattern = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let textMatch;
    while ((textMatch = textPattern.exec(item[1]))) parts.push(decodeXml(textMatch[1]));
    values.push(parts.join(''));
  }
  return values;
}

function columnIndexFromRef(ref) {
  const letters = String(ref || '').match(/^[A-Z]+/i)?.[0]?.toUpperCase() || 'A';
  let index = 0;
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64);
  return Math.max(0, index - 1);
}

function parseSheetXml(xml, sharedStrings) {
  const rows = [];
  const rowPattern = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;
  while ((rowMatch = rowPattern.exec(xml))) {
    const row = [];
    const cellPattern = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cellMatch;
    while ((cellMatch = cellPattern.exec(rowMatch[1]))) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2];
      const ref = attrs.match(/\br="([A-Z]+\d+)"/i)?.[1] || 'A1';
      const type = attrs.match(/\bt="([^"]+)"/i)?.[1] || '';
      const column = columnIndexFromRef(ref);
      let value = '';
      if (type === 'inlineStr') {
        const matches = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1]));
        value = matches.join('');
      } else {
        const raw = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1] || '';
        if (type === 's') value = sharedStrings[Number(raw)] ?? '';
        else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
        else value = decodeXml(raw);
      }
      row[column] = normalizeCell(value);
    }
    if (row.some(Boolean)) rows.push(Array.from(row, (value) => value ?? ''));
  }
  return rows;
}

export async function parseXlsxArrayBuffer(input) {
  const entries = await readZipEntries(input);
  const decoder = new TextDecoder('utf-8');
  const sharedXml = entries.get('xl/sharedStrings.xml');
  const sharedStrings = sharedXml ? parseSharedStrings(decoder.decode(sharedXml)) : [];
  const sheetNames = [...entries.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)).sort((a, b) => {
    const ai = Number(a.match(/sheet(\d+)/i)?.[1] || 0);
    const bi = Number(b.match(/sheet(\d+)/i)?.[1] || 0);
    return ai - bi;
  });
  if (!sheetNames.length) throw new Error('XLSX 中没有找到工作表。');
  const sheetName = sheetNames[0];
  const rows = parseSheetXml(decoder.decode(entries.get(sheetName)), sharedStrings);
  return { rows, sheetName, sharedStringsCount: sharedStrings.length };
}

export async function parseWordListFile(file) {
  const name = String(file?.name || '');
  const extension = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  if (extension === 'xlsx') {
    const parsed = await parseXlsxArrayBuffer(await file.arrayBuffer());
    const result = rowsToVocabCards(parsed.rows, `词表导入 · ${name}`);
    return { ...result, encoding: 'XLSX / XML', kind: 'Excel 词表', fileName: name, rows: parsed.rows };
  }
  if (extension === 'csv' || extension === 'tsv') {
    const decoded = decodeTextBytes(new Uint8Array(await file.arrayBuffer()));
    const result = parseWordListCsvText(decoded.text);
    return { ...result, encoding: decoded.encoding, kind: 'CSV 词表', fileName: name };
  }
  if (extension === 'xls') throw new Error('暂不支持旧版 .xls，请在 Excel 中另存为 .xlsx 或 CSV。');
  throw new Error('这个文件不是支持的词表格式，请选择 CSV 或 XLSX。');
}
