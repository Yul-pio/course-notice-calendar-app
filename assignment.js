const assignmentInput = document.querySelector('#assignment-input');
const checklistPanel = document.querySelector('#checklist-panel');
const checklist = document.querySelector('#checklist');
const progressCount = document.querySelector('#progress-count');
const progressFill = document.querySelector('#progress-fill');
const copyStatus = document.querySelector('#copy-status');
let items = [];

const sampleAssignment = `实验报告需在6月18日23:59前提交到学习通。
报告不少于2500字，PDF格式，文件名为“课程名-学号-姓名”。
报告需包含实验目的、实验步骤、结果分析和结论。
评分重点：数据分析占40%，讨论与误差分析占30%，格式规范占20%，按时提交占10%。
另外需上传原始数据表（Excel）和实验截图。`;

const labels = [
  { name: '时间要求', pattern: /截止|截至|最晚|之前|前提交|前完成|于.{0,12}(提交|上传|交)|\d{1,2}月\d{1,2}日|20\d{2}[-./年]/ },
  { name: '评分重点', pattern: /评分|分值|占\s*\d+%|占比|评分标准|评价标准|考察重点|评分重点/ },
  { name: '格式要求', pattern: /格式|字数|不少于|不超过|页数|字体|行距|命名|pdf|word|docx|pptx|xlsx|a4|参考文献|引用/i },
  { name: '提交材料', pattern: /提交|上传|交作业|附件|需交|需提交|需上传|报告|论文|截图|原始数据|源代码|源码|视频|演示文稿/ }
];

function categoryFor(text) {
  return labels.find((label) => label.pattern.test(text))?.name ?? '其他要求';
}

function splitRequirements(text) {
  return text
    .split(/\n+|(?<=[。！？；;])\s*/)
    .map((part) => part.replace(/^\s*(?:[-*•·]|\d+[.)、])\s*/, '').trim())
    .filter(Boolean);
}

function renderChecklist() {
  checklist.replaceChildren();
  items.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = `check-item${item.done ? ' is-done' : ''}`;
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = item.done;
    checkbox.id = `check-${index}`;
    checkbox.setAttribute('aria-label', `完成：${item.text}`);
    checkbox.addEventListener('change', () => {
      item.done = checkbox.checked;
      renderChecklist();
    });

    const label = document.createElement('label');
    label.htmlFor = checkbox.id;
    label.textContent = item.text;

    const tag = document.createElement('span');
    tag.className = `check-tag${item.category === '时间要求' ? ' is-key' : ''}`;
    tag.textContent = item.category;

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'item-delete';
    remove.textContent = '删除';
    remove.setAttribute('aria-label', `删除事项：${item.text}`);
    remove.addEventListener('click', () => {
      items.splice(index, 1);
      renderChecklist();
    });

    row.append(checkbox, label, tag, remove);
    checklist.append(row);
  });

  const done = items.filter((item) => item.done).length;
  progressCount.textContent = `${done} / ${items.length} 项完成`;
  progressFill.style.width = items.length ? `${(done / items.length) * 100}%` : '0%';
}

document.querySelector('#sample-button').addEventListener('click', () => {
  assignmentInput.value = sampleAssignment;
  assignmentInput.focus();
});

document.querySelector('#build-button').addEventListener('click', () => {
  const requirements = splitRequirements(assignmentInput.value);
  if (!requirements.length) {
    assignmentInput.focus();
    return;
  }
  items = requirements.map((text) => ({ text, category: categoryFor(text), done: false }));
  renderChecklist();
  copyStatus.textContent = '';
  checklistPanel.hidden = false;
  checklistPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

function addItem() {
  const field = document.querySelector('#manual-item');
  const text = field.value.trim();
  if (!text) {
    field.focus();
    return;
  }
  items.push({ text, category: categoryFor(text), done: false });
  field.value = '';
  renderChecklist();
  field.focus();
}

document.querySelector('#add-item-button').addEventListener('click', addItem);
document.querySelector('#manual-item').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') addItem();
});

document.querySelector('#copy-button').addEventListener('click', async () => {
  const remaining = items.filter((item) => !item.done).map((item) => `□ ${item.text}`).join('\n');
  if (!remaining) {
    copyStatus.textContent = '清单已全部完成。';
    return;
  }
  try {
    await navigator.clipboard.writeText(remaining);
    copyStatus.textContent = '未完成事项已复制。';
  } catch (error) {
    copyStatus.textContent = '复制失败，请检查浏览器剪贴板权限。';
    console.error('Unable to copy checklist:', error);
  }
});

document.querySelector('#reset-button').addEventListener('click', () => {
  checklistPanel.hidden = true;
  assignmentInput.focus();
});
