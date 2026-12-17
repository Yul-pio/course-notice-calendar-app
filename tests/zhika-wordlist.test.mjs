import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWordListCsvText, parseXlsxArrayBuffer, rowsToVocabCards, detectDelimiter } from '../zhika/wordlist.mjs';
import { createStoredZip } from '../zhika/anki-export.mjs';

test('CSV 词表自动识别单词、释义、音标和例句列', () => {
  const csv = '\ufeff单词,释义,音标,例句\r\napple,苹果,/ˈæpəl/,"I eat an apple, every day."\r\nbanana,香蕉,,\r\n';
  const result = parseWordListCsvText(csv);
  assert.equal(detectDelimiter(csv), ',');
  assert.equal(result.headerFound, true);
  assert.deepEqual(result.columns, { word: 0, meaning: 1, phonetic: 2, example: 3 });
  assert.equal(result.cards.length, 2);
  assert.equal(result.cards[0].type, 'vocab');
  assert.equal(result.cards[0].question, 'apple');
  assert.equal(result.cards[0].answer, '苹果');
  assert.equal(result.cards[0].phonetic, '/ˈæpəl/');
  assert.equal(result.cards[0].example, 'I eat an apple, every day.');
});

test('CSV 支持制表符和无表头两列词表', () => {
  const tsv = 'apple\t苹果\nbanana\t香蕉\n';
  const result = parseWordListCsvText(tsv);
  assert.equal(result.cards.length, 2);
  assert.equal(result.cards[1].question, 'banana');
  assert.equal(result.cards[1].answer, '香蕉');
});

test('XLSX 中使用 inlineStr 的词表也能解析', async () => {
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>单词</t></is></c><c r="B1" t="inlineStr"><is><t>释义</t></is></c><c r="C1" t="inlineStr"><is><t>例句</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>focus</t></is></c><c r="B2" t="inlineStr"><is><t>专注</t></is></c><c r="C2" t="inlineStr"><is><t>Focus on your study.</t></is></c></row>
  </sheetData></worksheet>`;
  const zip = createStoredZip([{ name: 'xl/worksheets/sheet1.xml', content: sheet }]);
  const parsed = await parseXlsxArrayBuffer(zip.buffer);
  const result = rowsToVocabCards(parsed.rows);
  assert.equal(result.cards.length, 1);
  assert.equal(result.cards[0].question, 'focus');
  assert.equal(result.cards[0].answer, '专注');
  assert.equal(result.cards[0].example, 'Focus on your study.');
});
