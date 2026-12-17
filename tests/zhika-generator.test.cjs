const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const zhika = require(path.join(__dirname, '..', 'zhika', 'card-generator.js'));

test('normalizeText 和 splitSentences 会整理换行、项目符号和中文间距', () => {
  assert.equal(zhika.normalizeText('deep  learning'), 'deep learning');
  assert.equal(zhika.normalizeText('认 知\r\n\r\n\r\n负荷\u3000测试'), '认知\n\n负荷测试');
  const sentences = zhika.splitSentences('1. 认知负荷是指学习者在完成任务时占用的有限心理资源。\n- 间隔练习有助于提高长期记忆保持率。');
  assert.equal(sentences.length, 2);
  assert.match(sentences[0], /^认知负荷是指/);
  assert.match(sentences[1], /^间隔练习/);
});

test('本地规则能拆出定义、枚举、作用和填空卡', () => {
  const notes = [
    '认知负荷是指学习者在完成任务时占用的有限心理资源。',
    '有效学习方法包括间隔练习、提取练习和交错练习。',
    '间隔练习有助于提高长期记忆保持率。',
    '细胞膜具有选择透过性。'
  ].join('\n');
  const cards = zhika.generateLocalCards(notes, { maxCards: 12 });

  assert.equal(cards.length, 4);
  assert.equal(cards[0].type, 'definition');
  assert.equal(cards[0].question, '“认知负荷”是什么？');
  assert.equal(cards[0].answer, '学习者在完成任务时占用的有限心理资源');
  assert.equal(cards[1].question, '“有效学习方法”包括哪些内容？');
  assert.match(cards[2].question, /间隔练习.*作用/);
  assert.equal(cards[3].type, 'cloze');
  assert.match(cards[3].question, /____/);
  assert.equal(cards[3].answer, '选择透过性');
  assert.ok(cards.every((card) => card.source && card.id && card.known === false));
});

test('本地规则会执行去重和数量上限，非法输入返回空数组', () => {
  const repeated = [
    '认知负荷是指学习者在完成任务时占用的有限心理资源。',
    '认知负荷是指学习者在完成任务时占用的有限心理资源。',
    '间隔练习是指把同一内容的练习分散到不同时间段。',
    '提取练习是指不看书主动回忆所学内容。'
  ].join('\n');
  const cards = zhika.generateLocalCards(repeated, { maxCards: 2 });
  assert.equal(cards.length, 2);
  assert.equal(new Set(cards.map((card) => `${card.question}|${card.answer}`)).size, 2);
  assert.deepEqual(zhika.generateLocalCards('', { maxCards: 10 }), []);
  assert.deepEqual(zhika.generateLocalCards(null, { maxCards: 10 }), []);
});

test('parseAiCardsResponse 支持代码块、对象包装和类型修正', () => {
  const raw = '```json\n' + JSON.stringify([
    { type: 'qa', question: '提示词工程是什么？', answer: '设计和优化提示词的方法', source: '原文' },
    { type: 'cloze', question: '间隔练习有助于（ ）', answer: '提高长期记忆', source: '原文' },
    { type: 'cloze', question: '没有空格的填空卡', answer: '关键词', source: '原文' },
    { question: '', answer: '无效卡片' }
  ]) + '\n```';
  const cards = zhika.parseAiCardsResponse(raw, 10);
  assert.equal(cards.length, 3);
  assert.equal(cards[0].type, 'qa');
  assert.equal(cards[1].type, 'cloze');
  assert.match(cards[1].question, /____/);
  assert.equal(cards[2].type, 'qa');
});

test('parseAiCardsResponse 支持带解释文字的对象包装，并拒绝非法 JSON', () => {
  const raw = 'AI 返回如下：\n{"cards":[{"question":"问题一是什么？","answer":"答案一","source":"依据一"},{"question":"问题二是什么？","answer":"答案二"}]}\n希望有帮助';
  const cards = zhika.parseAiCardsResponse(raw, 1);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].question, '问题一是什么？');
  assert.equal(cards[0].source, '依据一');
  assert.deepEqual(zhika.parseAiCardsResponse('not json at all', 10), []);
  assert.deepEqual(zhika.parseAiCardsResponse('', 10), []);
});

test('exportAnkiCsv 带 BOM、表头、标签并正确转义引号和逗号', () => {
  const csv = zhika.exportAnkiCsv([
    { type: 'qa', question: '什么是"A,B"？', answer: '第一行\n第二行' },
    { type: 'cloze', question: '这是____', answer: '答案' }
  ]);
  assert.ok(csv.startsWith('\ufeffFront,Back,Tags\r\n'));
  assert.ok(csv.includes('"什么是""A,B""？"'));
  assert.ok(csv.includes('"第一行\n第二行"'));
  assert.ok(csv.includes('知卡 AI闪卡 填空'));
  assert.equal((csv.match(/\r\n/g) || []).length >= 3, true);
});

test('buildAiCardPrompt 包含资料、数量、防编造规则和填空要求', () => {
  const source = '间隔练习是指把同一内容的练习分散到不同时间段。';
  const prompt = zhika.buildAiCardPrompt(source, 18);
  assert.ok(prompt.includes(source));
  assert.ok(prompt.includes('18 张'));
  assert.ok(prompt.includes('不得补充资料中没有的事实'));
  assert.ok(prompt.includes('JSON 数组'));
  assert.ok(prompt.includes('____'));
});

test('formatQaText 输出可复制的编号问答清单', () => {
  const output = zhika.formatQaText([
    { type: 'qa', question: '什么是间隔练习？', answer: '分散练习时间' },
    { type: 'cloze', question: '间隔练习有助于____', answer: '长期记忆' }
  ]);
  assert.match(output, /知卡复习清单（共 2 张）/);
  assert.match(output, /1\. 【问答】 什么是间隔练习？/);
  assert.match(output, /答：长期记忆/);
});
test('AI 返回和类型归一化支持单词卡与定义卡', () => {
  const raw = JSON.stringify([
    { type: 'definition', question: '认知负荷是什么？', answer: '有限心理资源' },
    { type: 'vocab', question: 'focus', answer: '专注', phonetic: '/ˈfəʊkəs/', example: 'Focus on study.' }
  ]);
  const cards = zhika.parseAiCardsResponse(raw, 10);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].type, 'definition');
  assert.equal(cards[1].type, 'vocab');
  assert.equal(cards[1].phonetic, '/ˈfəʊkəs/');
  assert.equal(cards[1].example, 'Focus on study.');
  assert.equal(zhika.normalizeCardType('单词'), 'vocab');
  assert.equal(zhika.normalizeCardType('填空'), 'cloze');
});
