const UTF8_BOM = [0xef, 0xbb, 0xbf];
const UTF16LE_BOM = [0xff, 0xfe];
const UTF16BE_BOM = [0xfe, 0xff];

function hasBytes(bytes, pattern) {
  return pattern.every((value, index) => bytes[index] === value);
}

function countMatches(text, pattern) {
  return (text.match(pattern) || []).length;
}

export function scoreDecodedText(text) {
  if (!text) return -10000;
  const length = text.length;
  const replacement = countMatches(text, /\ufffd/g);
  const controls = countMatches(text, /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g);
  const chinese = countMatches(text, /[\u3400-\u9fff]/g);
  const punctuation = countMatches(text, /[，。；：！？、（）《》“”‘’]/g);
  const mojibake = countMatches(text, /(?:锟斤拷|ï¿½|Ã.|Â.|â€|æ[\u0080-\u00ff]|å[\u0080-\u00ff]|ç[\u0080-\u00ff])/g);
  const printable = countMatches(text, /[^\u0000-\u001f\u007f\ufffd]/g);
  return printable * 1.2 + Math.min(chinese, 120) * 0.08 + Math.min(punctuation, 30) * 0.25
    - replacement * 18 - controls * 8 - mojibake * 7 - Math.max(0, length - printable) * 0.5;
}

export function decodeTextBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  if (!bytes.length) return { text: '', encoding: 'UTF-8', confidence: 'high' };

  if (hasBytes(bytes, UTF16LE_BOM)) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'UTF-16 LE BOM', confidence: 'high' };
  }
  if (hasBytes(bytes, UTF16BE_BOM)) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'UTF-16 BE BOM', confidence: 'high' };
  }
  if (hasBytes(bytes, UTF8_BOM)) {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)).replace(/^\ufeff/, ''), encoding: 'UTF-8 BOM', confidence: 'high' };
  }

  try {
    const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\ufeff/, '');
    const utf8Score = scoreDecodedText(utf8Text);
    if (!utf8Text.includes('\ufffd') && utf8Score > 0) {
      return { text: utf8Text, encoding: 'UTF-8', confidence: 'high' };
    }
  } catch {}

  const candidates = [];
  for (const [encoding, label, bonus] of [
    ['utf-8', 'UTF-8', 1.5],
    ['gb18030', 'GB18030', 0],
    ['gbk', 'GBK', 0],
    ['big5', 'Big5', -0.5]
  ]) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/^\ufeff/, '');
      candidates.push({ text, encoding: label, score: scoreDecodedText(text) + bonus + (label === 'GB18030' ? 0.2 : 0) });
    } catch {}
  }

  if (candidates.length) {
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    const text = best.encoding === 'UTF-8' ? best.text : best.text;
    return {
      text,
      encoding: best.encoding,
      confidence: best.score > 20 ? 'high' : best.score > 5 ? 'medium' : 'low'
    };
  }

  return {
    text: new TextDecoder('utf-8').decode(bytes).replace(/^\ufeff/, ''),
    encoding: 'UTF-8（含替换字符）',
    confidence: 'low'
  };
}
