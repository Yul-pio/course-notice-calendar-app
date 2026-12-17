const TYPE_LABELS = { vocab: '单词卡', qa: '问答卡', cloze: '填空卡', definition: '定义卡' };
const encoder = new TextEncoder();

function clean(value) {
  return String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim();
}

function escapeHtml(value) {
  return clean(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '<br>');
}

function tabCell(value) {
  return clean(value).replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
}

function tagsFor(card) {
  return `知卡 ${TYPE_LABELS[card.type] || '问答卡'}`;
}

function basicFront(card) {
  if (card.type === 'vocab') {
    const phonetic = clean(card.phonetic);
    return `${escapeHtml(card.question)}${phonetic ? `<br><span style="color:#666">${escapeHtml(phonetic)}</span>` : ''}`;
  }
  return escapeHtml(card.question);
}

function basicBack(card) {
  if (card.type === 'vocab') {
    const example = clean(card.example);
    return `${escapeHtml(card.answer)}${example ? `<br><br><span style="color:#666">例：${escapeHtml(example)}</span>` : ''}`;
  }
  const source = clean(card.source);
  return `${escapeHtml(card.answer)}${source ? `<br><br><span style="color:#777">原文依据：${escapeHtml(source)}</span>` : ''}`;
}

function clozeText(card) {
  const question = clean(card.question);
  const answer = clean(card.answer) || '答案';
  if (/_{2,}/.test(question)) return question.replace(/_{2,}/, `{{c1::${answer}}}`);
  if (/（\s*）|\(\s*\)/.test(question)) return question.replace(/（\s*）|\(\s*\)/, `{{c1::${answer}}}`);
  return `${question} {{c1::${answer}}}`;
}

export function buildAnkiQaText(cards) {
  const usable = (Array.isArray(cards) ? cards : []).filter((card) => card && card.type !== 'cloze' && clean(card.question) && clean(card.answer));
  if (!usable.length) return '';
  const lines = [
    '#separator:Tab',
    '#html:true',
    '#notetype:Basic',
    '#deck:知卡',
    '#tags:知卡',
    '#columns:Front\tBack\tTags',
    ...usable.map((card) => [basicFront(card), basicBack(card), tagsFor(card)].join('\t'))
  ];
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

export function buildAnkiClozeText(cards) {
  const usable = (Array.isArray(cards) ? cards : []).filter((card) => card && card.type === 'cloze' && clean(card.question) && clean(card.answer));
  if (!usable.length) return '';
  const lines = [
    '#separator:Tab',
    '#html:true',
    '#notetype:Cloze',
    '#deck:知卡',
    '#tags:知卡',
    '#columns:Text\tBack Extra\tTags',
    ...usable.map((card) => [tabCell(escapeHtml(clozeText(card))), tabCell(escapeHtml(card.source ? `原文依据：${card.source}` : '')), tagsFor(card)].join('\t'))
  ];
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

export function buildAnkiGuide(cards) {
  const basic = (Array.isArray(cards) ? cards : []).filter((card) => card && card.type !== 'cloze' && clean(card.question) && clean(card.answer)).length;
  const cloze = (Array.isArray(cards) ? cards : []).filter((card) => card && card.type === 'cloze' && clean(card.question) && clean(card.answer)).length;
  return [
    '知卡 · Anki 导入说明',
    '==================',
    '',
    '普通用户建议直接在知卡网页里点“开始复习”，不需要安装 Anki。',
    `本包包含 ${basic} 张问答/单词/定义卡、${cloze} 张填空卡。`,
    '',
    '一、导入文件',
    '1. 解压本 ZIP，会看到：问答卡.txt、填空卡.txt（如果对应卡片为 0 则不会生成）和本说明。',
    '2. 打开 Anki 电脑版，选择“文件 → 导入”。',
    '',
    '二、问答 / 单词 / 定义卡（问答卡.txt）',
    '- 笔记类型：Basic',
    '- 字段映射：Front → Front，Back → Back，Tags → Tags',
    '- 分隔符：Tab（制表符）；勾选“允许 HTML”',
    '- 文件头已写入：#notetype:Basic、#columns:Front\\tBack\\tTags',
    '- 如果 Anki 没有自动识别文件头：手动选择 Basic、Tab，再按上面三列映射即可。',
    '',
    '三、填空卡（填空卡.txt）',
    '- 笔记类型：Cloze',
    '- 字段映射：Text → Text，Back Extra → Back Extra，Tags → Tags',
    '- 分隔符：Tab；勾选“允许 HTML”',
    '- 填空内容已经转换为 {{c1::答案}} 语法。',
    '- 如果 Anki 没有自动识别文件头：手动选择 Cloze，再按 Text / Back Extra / Tags 三列映射。',
    '',
    '四、常见问题',
    '- 导入后没有看到卡片：检查牌组是否选对，以及笔记类型是不是 Basic / Cloze。',
    '- 中文乱码：请直接使用本包内的 UTF-8 BOM 文本文件，不要先用 Excel 重新另存。',
    '- 想修改内容：建议先在知卡网页里修改，再重新导出本包。',
    ''
  ].join('\r\n');
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function createStoredZip(entries) {
  const normalized = (entries || []).map((entry) => {
    const name = typeof entry === 'string' ? entry : entry.name;
    const content = typeof entry === 'string' ? '' : entry.content;
    return { name: String(name || 'file.txt'), nameBytes: encoder.encode(String(name || 'file.txt')), data: encoder.encode(String(content == null ? '' : content)) };
  });
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const writeU16 = (view, pos, value) => view.setUint16(pos, value, true);
  const writeU32 = (view, pos, value) => view.setUint32(pos, value, true);

  for (const entry of normalized) {
    const crc = crc32(entry.data);
    const local = new Uint8Array(30 + entry.nameBytes.length);
    const lv = new DataView(local.buffer);
    writeU32(lv, 0, 0x04034b50);
    writeU16(lv, 4, 20);
    writeU16(lv, 6, 0x0800);
    writeU16(lv, 8, 0);
    writeU16(lv, 10, 0);
    writeU16(lv, 12, 0);
    writeU32(lv, 14, crc);
    writeU32(lv, 18, entry.data.length);
    writeU32(lv, 22, entry.data.length);
    writeU16(lv, 26, entry.nameBytes.length);
    writeU16(lv, 28, 0);
    local.set(entry.nameBytes, 30);
    localParts.push(local, entry.data);

    const central = new Uint8Array(46 + entry.nameBytes.length);
    const cv = new DataView(central.buffer);
    writeU32(cv, 0, 0x02014b50);
    writeU16(cv, 4, 20);
    writeU16(cv, 6, 20);
    writeU16(cv, 8, 0x0800);
    writeU16(cv, 10, 0);
    writeU16(cv, 12, 0);
    writeU16(cv, 14, 0);
    writeU32(cv, 16, crc);
    writeU32(cv, 20, entry.data.length);
    writeU32(cv, 24, entry.data.length);
    writeU16(cv, 28, entry.nameBytes.length);
    writeU16(cv, 30, 0);
    writeU16(cv, 32, 0);
    writeU16(cv, 34, 0);
    writeU16(cv, 36, 0);
    writeU32(cv, 38, 0);
    writeU32(cv, 42, offset);
    central.set(entry.nameBytes, 46);
    centralParts.push(central);
    offset += local.length + entry.data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  writeU32(ev, 0, 0x06054b50);
  writeU16(ev, 4, 0);
  writeU16(ev, 6, 0);
  writeU16(ev, 8, normalized.length);
  writeU16(ev, 10, normalized.length);
  writeU32(ev, 12, centralSize);
  writeU32(ev, 16, offset);
  writeU16(ev, 20, 0);

  const total = offset + centralSize + eocd.length;
  const output = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) { output.set(part, cursor); cursor += part.length; }
  return output;
}

export function buildAnkiPackageEntries(cards) {
  const list = Array.isArray(cards) ? cards : [];
  const entries = [];
  const qaText = buildAnkiQaText(list);
  const clozeText = buildAnkiClozeText(list);
  if (qaText) entries.push({ name: '问答卡.txt', content: qaText });
  if (clozeText) entries.push({ name: '填空卡.txt', content: clozeText });
  entries.push({ name: '导入说明.txt', content: buildAnkiGuide(list) });
  return entries;
}

export function buildAnkiPackageZip(cards) {
  return createStoredZip(buildAnkiPackageEntries(cards));
}
