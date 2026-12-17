export const CATEGORY_META = {
  '时间节点': { tone: 'amber', order: 10 },
  '迟交规则': { tone: 'red', order: 15 },
  '评分标准': { tone: 'rose', order: 20 },
  '内容结构': { tone: 'blue', order: 30 },
  '格式与字数': { tone: 'violet', order: 40 },
  '文件格式': { tone: 'cyan', order: 50 },
  '文件命名': { tone: 'indigo', order: 60 },
  '提交方式': { tone: 'green', order: 70 },
  '附件材料': { tone: 'orange', order: 80 },
  '原创与引用': { tone: 'red', order: 90 },
  '小组协作': { tone: 'teal', order: 100 },
  '展示答辩': { tone: 'pink', order: 110 },
  '注意事项': { tone: 'slate', order: 120 },
  '补充说明': { tone: 'slate', order: 999 }
};

const CATEGORY_RULES = [
  {
    name: '时间节点',
    pattern: /截止|截至|最晚|之前|前提交|前完成|提交时间|考试时间|答辩时间|\d{1,2}\s*月\s*\d{1,2}\s*[日号]|20\d{2}[-./年]|(?:周|星期)[一二三四五六日天]|明天|后天/
  },
  {
    name: '迟交规则',
    pattern: /迟交|逾期|补交|晚交|每天扣|扣\s*\d+\s*%|取消资格|不予接收/
  },
  {
    name: '评分标准',
    pattern: /评分|分值|占\s*\d+\s*%|占比|权重|评分标准|评价标准|考察重点|评分重点/
  },
  {
    name: '内容结构',
    pattern: /需包含|应包含|须包含|需有|必须有|应有|包括|包含|内容要求|报告结构|章节结构|摘要|引言|正文|结论部分|讨论部分|实验目的|实验步骤/
  },
  {
    name: '格式与字数',
    pattern: /字数|(?:不少于|至少|不低于|不得少于|不能少于)\s*\d+\s*字|(?:不超过|最多|至多)\s*\d+\s*字|\d+\s*字以上|页数|字体|字号|宋体|黑体|楷体|行距|页边距|A4|排版|封面|目录|标题层级/i
  },
  {
    name: '文件格式',
    pattern: /\.(pdf|docx?|pptx?|xlsx?|zip|rar)\b|\b(pdf|word|docx?|pptx?|excel|xlsx)\b|pdf格式|word格式|excel格式|压缩包|文件格式|文件大小|不超过\s*\d+\s*(?:mb|kb|g)\b/i
  },
  {
    name: '文件命名',
    pattern: /文件名|命名|命名为|命名格式/
  },
  {
    name: '提交方式',
    pattern: /学习通|超星|雨课堂|智慧树|邮箱|邮件|发送至|发送到|提交到|上传到|上传至|提交平台|平台提交|群文件|钉钉|企业微信/
  },
  {
    name: '附件材料',
    pattern: /附件|原始数据|数据表|截图|源代码|源码|电子表格|演示文稿|视频|音频|图片|照片/
  },
  {
    name: '原创与引用',
    pattern: /原创|独立完成|不得抄袭|禁止抄袭|查重|重复率|引用|参考文献|注明出处|学术诚信/
  },
  {
    name: '小组协作',
    pattern: /小组|组队|团队|成员|分工|每组|组长|合作完成/
  },
  {
    name: '展示答辩',
    pattern: /答辩|汇报|展示|演讲|讲解|路演/
  },
  {
    name: '注意事项',
    pattern: /请注意|注意事项|须知|特别提醒|安全|设备|材料准备|请勿|禁止|务必/
  }
];

export function categoriesFor(text) {
  const source = String(text || '');
  const found = CATEGORY_RULES
    .filter((rule) => rule.pattern.test(source))
    .map((rule) => rule.name);

  if (found.length) return [...new Set(found)].slice(0, 4);
  if (/备注|补充|其他|另外|说明/.test(source)) return ['补充说明'];
  if (/请|需|应|必须|不得|不要/.test(source)) return ['补充说明'];
  return ['补充说明'];
}

export function splitRequirements(text) {
  return String(text || '')
    .split(/\n+|(?<=[。！？；;])\s*|(?<=[，,])(?=(?:必须|需|应|不|至少|最多|不少于|不超过|不得少于|正文|封面|摘要|关键词|引言|绪论|参考文献|引用|查重|重复率|迟交|逾期|补交|小组|独立完成|原创|附件|原始数据|数据表|截图|源代码|源码|演示文稿|视频|音频|图片|页数|字体|字号|行距|页边距|版式|排版|PDF|Word|Excel|PPT|文件名|命名|提交|上传|发送|截止|评分|分值|权重|占\s*\d+\s*%|字数|内容|报告|论文|(?:\d{1,2}\s*月\s*\d{1,2})|(?:20\d{2}[-./年])))/i)
    .map((part) => part
      .replace(/^\s*(?:[-*•·]|\d+[.)、])\s*/, '')
      .replace(/[，,；;。]+$/g, '')
      .trim())
    .filter(Boolean);
}
export function toneForCategory(category) {
  return CATEGORY_META[category]?.tone || 'slate';
}

export function categoryOrder(category) {
  return CATEGORY_META[category]?.order ?? 500;
}