import test from 'node:test';
import assert from 'node:assert/strict';
import { categoriesFor, splitRequirements, toneForCategory } from '../assignment-classifier.mjs';

test('classifies each sample requirement with specific categories', () => {
  assert.deepEqual(categoriesFor('实验报告需在6月18日23:59前提交到学习通。'), ['时间节点', '提交方式']);
  assert.deepEqual(categoriesFor('报告不少于2500字，PDF格式，文件名为“课程名-学号-姓名”。'), ['格式与字数', '文件格式', '文件命名']);
  assert.deepEqual(categoriesFor('报告需包含实验目的、实验步骤、结果分析和结论。'), ['内容结构']);
  assert.deepEqual(categoriesFor('评分重点：数据分析占40%，讨论与误差分析占30%，格式规范占20%，按时提交占10%。'), ['评分标准']);
  assert.deepEqual(categoriesFor('另外需上传原始数据表（Excel）和实验截图。'), ['文件格式', '附件材料']);
  assert.deepEqual(categoriesFor('请独立完成，引用他人观点需注明出处。'), ['原创与引用']);
});

test('recognizes practical categories beyond the original four groups', () => {
  assert.deepEqual(categoriesFor('请以小组为单位完成，并在报告中注明成员分工。'), ['小组协作']);
  assert.deepEqual(categoriesFor('请准备5分钟PPT汇报并参加课堂答辩。'), ['文件格式', '展示答辩']);
  assert.deepEqual(categoriesFor('迟交每天扣10%，逾期不予接收。'), ['迟交规则']);
  assert.deepEqual(categoriesFor('扫描件请发送到老师邮箱。'), ['提交方式']);
  assert.equal(toneForCategory('评分标准'), 'rose');
});

test('never falls back to the vague label 其他要求', () => {
  assert.deepEqual(categoriesFor('请按老师上课讲的细节执行。'), ['补充说明']);
  assert.ok(!categoriesFor('完全陌生的一段要求').includes('其他要求'));
});

test('splits requirements into balanced clauses and removes trailing punctuation', () => {
  const parts = splitRequirements('报告不少于2500字，PDF格式，文件名为课程名-学号-姓名。\n请独立完成，引用他人观点需注明出处。\n评分重点：数据分析占40%，格式规范占20%。');
  assert.deepEqual(parts, [
    '报告不少于2500字',
    'PDF格式',
    '文件名为课程名-学号-姓名',
    '请独立完成',
    '引用他人观点需注明出处',
    '评分重点：数据分析占40%，格式规范占20%'
  ]);
});

test('长段落会拆成逐条可检查的要求', () => {
  const parts = splitRequirements('课程论文需提交PDF，正文不少于3000字，封面注明姓名学号，参考文献不少于10篇，查重率不超过20%，6月20日前通过学习通提交，迟交每天扣10%。');
  assert.deepEqual(parts, [
    '课程论文需提交PDF',
    '正文不少于3000字',
    '封面注明姓名学号',
    '参考文献不少于10篇',
    '查重率不超过20%',
    '6月20日前通过学习通提交',
    '迟交每天扣10%'
  ]);
});
