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

test('装饰符号作为分界，不会进入卡片；截图中的错题不再出现', () => {
  const notes = [
    '核心内容\u2612活的灵魂：实事求是、群众路线、独立自主',
    '\u2612核心道路：农村包围城市、武装夺取政权',
    '\u2612确立会议\u26121945年\u2612中共七大：确立为党的指导思想、写入党章',
    '\u2612二、邓小平理论\u2612发展过程\u26121978\u2612十一届三中全会开启改革开放。'
  ].join('');
  const cards = zhika.generateLocalCards(notes, { maxCards: 30 });

  assert.deepEqual(cards.slice(0, 3).map((card) => card.type), ['qa', 'qa', 'qa']);
  assert.equal(cards[0].question, '“活的灵魂”包括哪些内容？');
  assert.equal(cards[0].answer, '实事求是、群众路线、独立自主');
  assert.equal(cards[1].question, '“核心道路”包括哪些内容？');
  for (const card of cards) {
    assert.doesNotMatch(`${card.question}\n${card.answer}\n${card.source}`, /[\u25a0-\u25ff\u2600-\u27bf\u2612]/);
    assert.ok(!card.question.includes('实事求”是什么'));
    assert.ok(!card.answer.startsWith('、'));
  }
});

test('“实事求是”等固定词中的“是”不会被当成定义系词', () => {
  const cards = zhika.generateLocalCards('实事求是是党的思想路线的核心。', { maxCards: 10 });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].type, 'definition');
  assert.equal(cards[0].question, '“实事求是”是什么？');
  assert.equal(cards[0].answer, '党的思想路线的核心');

  const broken = zhika.generateLocalCards('实事求是是核心，群众路线是根本。', { maxCards: 10 });
  assert.ok(broken.every((card) => !card.answer.includes('群众路线')));
});

test('填空只挖完整关键词，不把“理论成熟”挖成“理论成”', () => {
  const cards = zhika.generateLocalCards('1992年南方谈话理论成熟。马克思主义中国化的理论成果。', { maxCards: 10 });
  assert.ok(cards.some((card) => card.type === 'cloze' && card.answer === '1992年'));
  assert.ok(cards.every((card) => card.answer !== '理论成'));

  const screenshot = zhika.generateLocalCards('1992\u25a1南方谈话理论成熟。马克思主义中国化的理论成果。', { maxCards: 10 });
  assert.ok(screenshot.every((card) => !card.question.includes('理论成') && card.answer !== '理论成'));
  assert.ok(screenshot.every((card) => !card.answer.includes('熟')));
});

test('缺失分句标点的粘连长段不会生成超长填空题', () => {
  const runOn = '核心内容活的灵魂：实事求是、群众路线、独立自主核心道路：农村包围城市、武装夺取政权确立会议1945年中共七大：确立为党的指导思想、写入党章二、邓小平理论发展过程1978十一届三中全会开启改革开放。';
  const cards = zhika.generateLocalCards(runOn, { maxCards: 30 });
  assert.ok(cards.every((card) => card.type !== 'cloze'));
});

test('“最本质的特征是”保留完整主语，不再切成“最本质有什么特点”', () => {
  const cards = zhika.generateLocalCards('中国特色社会主义最本质的特征是中国共产党领导。', { maxCards: 10 });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].type, 'definition');
  assert.equal(cards[0].question, '“中国特色社会主义最本质的特征”是什么？');
  assert.equal(cards[0].answer, '中国共产党领导');
});

test('AI 卡片必须通过原文出处、答案和填空还原校验', () => {
  const source = '间隔练习有助于提高长期记忆保持率。细胞膜具有选择透过性。';
  const cards = [
    { type: 'qa', question: '间隔练习有什么作用？', answer: '提高长期记忆保持率', source: '间隔练习有助于提高长期记忆保持率。' },
    { type: 'cloze', question: '细胞膜具有____。', answer: '选择透过性', source: '细胞膜具有选择透过性。' },
    { type: 'qa', question: '光合作用的产物是什么？', answer: '氧气', source: '光合作用产生氧气。' },
    { type: 'qa', question: '细胞膜的功能是什么？', answer: '控制物质进出', source: '细胞膜具有选择透过性。' },
    { type: 'cloze', question: '细胞膜具有____性。', answer: '选择透', source: '细胞膜具有选择透过性。' },
    { type: 'cloze', question: '____具有____。', answer: '细胞膜', source: '细胞膜具有选择透过性。' }
  ];
  const result = zhika.validateAiCards(cards, source);
  assert.equal(result.cards.length, 2);
  assert.deepEqual(result.cards.map((card) => card.type), ['qa', 'cloze']);
  assert.equal(result.rejected.length, 4);
  assert.deepEqual(result.rejected.map((card) => card.reason), [
    '原文依据未在资料中找到',
    '答案未在原文中找到',
    '答案填回后与原文不一致',
    '填空题必须且只能有一个空格'
  ]);
});

test('PDF 提取的部首兼容字符和控制分隔符能还原成可读中文', () => {
  const raw = '四⼤理论成果\u0001极简考点汇总\u0001核⼼内容\u0001活的灵魂：实事求是、群众路线、独⽴⾃主';
  const normalized = zhika.normalizeText(raw);
  assert.match(normalized, /四大理论成果/);
  assert.match(normalized, /核心内容/);
  assert.match(normalized, /独立自主/);
  assert.ok(!/[\u0001\u2f00-\u2fdf]/.test(normalized));
});

test('真实考点提纲格式：按理论、小节和属性生成原子问答，并忽略脚注与速记口号', () => {
  const raw = [
    '四⼤理论成果\u0001极简考点汇总\u0001四⼤理论成果\u0001极简考点汇总',
    '⼀、⽑泽东思想\u0001发展过程\u0001萌芽：⼤⾰命时期；形成：⼟地⾰命（农村包围城市道路）；成熟：遵义会议后⾄抗战时期；建国后\n继续发展。',
    '核⼼内容\u0001活的灵魂：实事求是、群众路线、独⽴⾃主\u0001核⼼道路：农村包围城市、武装夺取政权',
    '确⽴会议\u00011945\u0001年\u0001中共七⼤：确⽴为党的指导思想、写⼊党章',
    '三、三个代表重要思想\u0001（注：部分内容可能由\u0001AI\u0001⽣成）发展过程\u00012000\u0001年⾸次提出；2002\u0001年正式确⽴为指导思想。',
    '核⼼内容\u0001解决问题：建设什么样的党、怎样建设党\u0001确⽴会议\u00012002\u0001年\u0001中共⼗六⼤：确⽴为指导思想、写⼊党章\u0001终极速记时间线\u0001七⼤⽑思想、⼗五⼤邓理论'
  ].join('\u0001');
  const cards = zhika.generateLocalCards(raw, { maxCards: 36 });
  assert.equal(cards.length, 13);
  assert.ok(cards.every((card) => card.type === 'qa'));
  assert.ok(cards.every((card) => !card.question.includes('部分内容可能由') && !card.question.includes('速记')));
  assert.ok(cards.every((card) => !/[\u0001\u2ed3\u2ea0-\u2eff]/.test(`${card.question}${card.answer}${card.source}`)));
  assert.deepEqual(cards.slice(0, 4).map((card) => [card.question, card.answer]), [
    ['毛泽东思想在“萌芽”阶段对应什么？', '大革命时期'],
    ['毛泽东思想在“形成”阶段对应什么？', '土地革命（农村包围城市道路）'],
    ['毛泽东思想在“成熟”阶段对应什么？', '遵义会议后至抗战时期'],
    ['毛泽东思想建国后的发展情况是什么？', '继续发展']
  ]);
  assert.equal(cards[4].question, '毛泽东思想的活的灵魂包括哪些内容？');
  assert.equal(cards[4].answer, '实事求是、群众路线、独立自主');
  assert.equal(cards[6].question, '毛泽东思想的确立会议是什么？');
  assert.equal(cards[6].answer, '1945年中共七大');
  assert.equal(cards[7].question, '毛泽东思想在1945年中共七大上被如何确立？');
  assert.equal(cards[7].answer, '确立为党的指导思想、写入党章');
  assert.equal(cards[8].question, '三个代表重要思想于哪一年首次提出？');
  assert.equal(cards[8].answer, '2000年');
  assert.equal(cards[9].question, '三个代表重要思想于哪一年正式确立为指导思想？');
  assert.equal(cards[9].answer, '2002年');
  assert.equal(cards[10].question, '三个代表重要思想要解决的问题是什么？');
  assert.equal(cards[11].question, '三个代表重要思想的确立会议是什么？');
  assert.equal(cards[11].answer, '2002年中共十六大');
});

test('发展过程里的年份事件会反问你对应哪一年，而不是只答“提出”', () => {
  const outline = '二、邓小平理论\n发展过程\n1978十一届三中全会开启改革开放；1992南方谈话理论成熟。\n核心内容\n精髓：解放思想、实事求是\n确立会议\n1997年中共十五大：命名邓小平理论，确立为指导思想、写入党章';
  const cards = zhika.generateLocalCards(outline, { maxCards: 36 });
  assert.ok(cards.some((card) => card.question === '邓小平理论发展过程中，“十一届三中全会开启改革开放”对应哪一年？' && card.answer === '1978年'));
  assert.ok(cards.some((card) => card.question === '邓小平理论的精髓是什么？' && card.answer === '解放思想、实事求是'));
  assert.ok(cards.some((card) => card.question === '邓小平理论的确立会议是什么？' && card.answer === '1997年中共十五大'));
});
