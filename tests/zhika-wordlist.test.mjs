import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWordListCsvText, parseWordListText, looksLikeEnglishVocabulary, parseXlsxArrayBuffer, rowsToVocabCards, detectDelimiter } from '../zhika/wordlist.mjs';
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

test('Word 提取出的连排英语词表会识别成单词卡，不再拆成填空或问答', () => {
  const text = "List 1 1. peril ['perəl] n. 严重危险☞2. experienced [ɪk'spɪəriənst] a. 有经验的☞3. confess [kən'fes] v. 承认；坦白☞4. murder [ˈmɜːdə(r)] n. & v. 谋杀☞5. mortgage [ˈmɔːɡɪdʒ] n. 按揭贷款☞6. cite [saɪt] v. 引用☞7. account [ə'kaʊnt] n. 账户";
  const result = parseWordListText(text);

  assert.equal(result.cards.length, 7);
  assert.ok(result.cards.every((card) => card.type === 'vocab'));
  assert.deepEqual(
    result.cards.map((card) => [card.word, card.phonetic, card.answer]),
    [
      ['peril', "['perəl]", 'n. 严重危险'],
      ['experienced', "[ɪk'spɪəriənst]", 'a. 有经验的'],
      ['confess', "[kən'fes]", 'v. 承认；坦白'],
      ['murder', '[ˈmɜːdə(r)]', 'n. & v. 谋杀'],
      ['mortgage', '[ˈmɔːɡɪdʒ]', 'n. 按揭贷款'],
      ['cite', '[saɪt]', 'v. 引用'],
      ['account', "[ə'kaʊnt]", 'n. 账户']
    ]
  );
  assert.ok(result.cards.every((card) => !card.question.includes('List')));
  assert.ok(result.cards.every((card) => !card.answer.includes('mortgage')));
});

test('没有音标的词组词条和不同词性写法也能识别', () => {
  const text = '1. describe [dɪˈskraɪb] v. 描述，认为\n2. accountable /əˈkaʊntəbl/ adj. 负有责任的\n3. take off v. 起飞；脱下\n4. well-known adj. 著名的';
  const result = parseWordListText(text);
  assert.equal(result.cards.length, 4);
  assert.equal(result.cards[2].word, 'take off');
  assert.equal(result.cards[2].phonetic, '');
  assert.equal(result.cards[2].answer, 'v. 起飞；脱下');
  assert.equal(result.cards[1].phonetic, '/əˈkaʊntəbl/');
  assert.equal(result.cards[3].word, 'well-known');
});

test('普通文章和中文笔记不会被误判为英语词表', () => {
  assert.equal(parseWordListText('马克思主义中国化是指将马克思主义基本原理同中国具体实际相结合。').cards.length, 0);
  assert.equal(parseWordListText('This is a normal English paragraph. It explains something without vocabulary entries.').cards.length, 0);
});

test('词表识别覆盖率和疑似词表保护能拦截格式不完整的资料', () => {
  const valid = "List 1 1. peril ['perəl] n. 严重危险☞2. experienced [ɪk'spɪəriənst] a. 有经验的☞3. confess [kən'fes] v. 承认；坦白";
  const parsed = parseWordListText(valid);
  assert.ok(parsed.coverage > 0.65);
  assert.equal(looksLikeEnglishVocabulary(valid), true);
  assert.equal(looksLikeEnglishVocabulary('This is a normal English paragraph. It explains something.'), false);

  const damaged = "peril ['perəl] n. 严重危险☞experienced [ɪk'spɪəriənst] a. 有经验的☞confess [kən'fes] v. 承认";
  assert.equal(parseWordListText(damaged).cards.length, 3);
  assert.equal(looksLikeEnglishVocabulary(damaged), true);
});

test('PDF 中的控制分隔符和兼容字符不会打断英语词表识别', () => {
  const pdfText = 'List 1 1. peril [\'perəl] n. 严重危险\u00012. experienced [ɪk\'spɪəriənst] a. 有经验的\u00013. confess [kən\'fes] v. 承认；坦白';
  const result = parseWordListText(pdfText);
  assert.equal(result.cards.length, 3);
  assert.deepEqual(result.cards.map((card) => card.word), ['peril', 'experienced', 'confess']);
});
