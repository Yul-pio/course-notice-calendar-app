import { extractDocument } from './file-extractor.js';

const ZhikaCards = globalThis.ZhikaCards;
if (!ZhikaCards) throw new Error('卡片生成组件未加载，请刷新页面重试。');

const SAMPLE_NOTES = `认知负荷是指学习者在完成学习任务时占用的有限心理资源。
认知负荷理论将认知负荷分为内在认知负荷、外在认知负荷和相关认知负荷。
内在认知负荷由学习材料本身的复杂程度和学习者已有知识决定。
外在认知负荷是指由教学设计不当带来的额外负担。
相关认知负荷是指用于构建图式和自动化加工的心理资源投入。
减少外在认知负荷的方法包括拆分复杂内容、删除无关装饰和提供清晰示例。
间隔练习是指把同一内容的练习分散到不同时间段。
间隔练习有助于提高长期记忆保持率。
提取练习是指不看书主动回忆所学内容。
提取练习比重复阅读更能提升长期记忆。
交错练习是指把不同类型的问题混合安排。
交错练习能够提高学习者区分不同题型的能力。
反馈的作用是帮助学习者及时纠正错误理解。
有效反馈的特点是具体、及时并且指向下一步行动。
“双编码理论”由佩维奥提出。`;

const state = {
  cards: [],
  filter: 'all',
  resultOpen: false,
  study: null,
  resultMessage: '问题和答案都可以直接改；数字、否定词和专业名词请重点核对。'
};

const elements = {
  top: document.querySelector('#top'),
  heroSampleButton: document.querySelector('#hero-sample-button'),
  sampleButton: document.querySelector('#sample-button'),
  clearSourceButton: document.querySelector('#clear-source-button'),
  sourceText: document.querySelector('#source-text'),
  charCount: document.querySelector('#char-count'),
  maxCards: document.querySelector('#max-cards'),
  generateButton: document.querySelector('#generate-button'),
  sourceError: document.querySelector('#source-error'),
  dropZone: document.querySelector('#drop-zone'),
  sourceFile: document.querySelector('#source-file'),
  fileStatus: document.querySelector('#file-status'),
  resultPanel: document.querySelector('#result-panel'),
  resultStatus: document.querySelector('#result-status'),
  cardCountLabel: document.querySelector('#card-count-label'),
  statTotal: document.querySelector('#stat-total'),
  statQa: document.querySelector('#stat-qa'),
  statCloze: document.querySelector('#stat-cloze'),
  statKnown: document.querySelector('#stat-known'),
  filterCountAll: document.querySelector('#filter-count-all'),
  filterCountQa: document.querySelector('#filter-count-qa'),
  filterCountCloze: document.querySelector('#filter-count-cloze'),
  filterCountKnown: document.querySelector('#filter-count-known'),
  filterTabs: [...document.querySelectorAll('.filter-tab')],
  onlyUnmastered: document.querySelector('#only-unmastered'),
  addCard: document.querySelector('#add-card'),
  emptyAddCard: document.querySelector('#empty-add-card'),
  startStudy: document.querySelector('#start-study'),
  cardGrid: document.querySelector('#card-grid'),
  emptyCards: document.querySelector('#empty-cards'),
  exportNote: document.querySelector('#export-note'),
  copyText: document.querySelector('#copy-text'),
  downloadCsv: document.querySelector('#download-csv'),
  aiPanel: document.querySelector('#ai-panel'),
  copyAiPrompt: document.querySelector('#copy-ai-prompt'),
  aiJsonInput: document.querySelector('#ai-json-input'),
  importAiJson: document.querySelector('#import-ai-json'),
  manualAiStatus: document.querySelector('#manual-ai-status'),
  apiBase: document.querySelector('#api-base'),
  apiModel: document.querySelector('#api-model'),
  apiKey: document.querySelector('#api-key'),
  apiGenerate: document.querySelector('#api-generate'),
  apiAiStatus: document.querySelector('#api-ai-status'),
  studyOverlay: document.querySelector('#study-overlay'),
  studyDialog: document.querySelector('.study-dialog'),
  studyProgress: document.querySelector('#study-progress'),
  studyProgressFill: document.querySelector('#study-progress-fill'),
  studyStage: document.querySelector('#study-stage'),
  studyType: document.querySelector('#study-type'),
  studySource: document.querySelector('#study-source'),
  studyQuestion: document.querySelector('#study-question'),
  studyReveal: document.querySelector('#study-reveal'),
  studyAnswerWrap: document.querySelector('#study-answer-wrap'),
  studyAnswer: document.querySelector('#study-answer'),
  studySourceFull: document.querySelector('#study-source-full'),
  studyAgain: document.querySelector('#study-again'),
  studyKnown: document.querySelector('#study-known'),
  studyComplete: document.querySelector('#study-complete'),
  studySummary: document.querySelector('#study-summary'),
  studyAgainUnmastered: document.querySelector('#study-again-unmastered'),
  studyFinish: document.querySelector('#study-finish'),
  studyClose: document.querySelector('#study-close'),
  toast: document.querySelector('#toast')
};

let toastTimer = null;

function makeId(prefix) {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function compactLength(text) {
  return String(text || '').replace(/\s/g, '').length;
}

function validCards() {
  return state.cards.filter((card) => String(card.question || '').trim() && String(card.answer || '').trim());
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  toastTimer = window.setTimeout(() => {
    elements.toast.hidden = true;
  }, 2400);
}

function setError(message) {
  elements.sourceError.textContent = message || '';
  elements.sourceError.hidden = !message;
  elements.sourceText.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function setAiStatus(element, message, isError) {
  element.textContent = message || '';
  element.classList.toggle('is-error', Boolean(isError));
}

function updateCharCount() {
  const count = compactLength(elements.sourceText.value);
  elements.charCount.textContent = `${count.toLocaleString('zh-CN')} 字`;
}

function fallbackCopy(value) {
  const field = document.createElement('textarea');
  field.value = value;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.left = '-9999px';
  field.style.opacity = '0';
  document.body.append(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('copy failed');
}

async function copyText(value) {
  if (!value) throw new Error('nothing to copy');
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {}
  }
  fallbackCopy(value);
}

function resetAiStatuses() {
  setAiStatus(elements.manualAiStatus, '', false);
  setAiStatus(elements.apiAiStatus, '', false);
}

function clearSourceAndCards(showMessage) {
  elements.sourceText.value = '';
  elements.fileStatus.hidden = true;
  elements.fileStatus.classList.remove('is-error');
  elements.fileStatus.textContent = '';
  elements.sourceFile.value = '';
  setError('');
  updateCharCount();
  state.cards = [];
  state.filter = 'all';
  state.resultOpen = false;
  state.study = null;
  state.resultMessage = '问题和答案都可以直接改；数字、否定词和专业名词请重点核对。';
  resetAiStatuses();
  renderResults();
  if (showMessage) showToast('已清空当前资料和卡片');
}

function fillSample(autoGenerate) {
  elements.sourceText.value = SAMPLE_NOTES;
  updateCharCount();
  setError('');
  elements.fileStatus.hidden = true;
  elements.fileStatus.classList.remove('is-error');
  if (autoGenerate) {
    generateLocalCards();
    return;
  }
  showToast('示例笔记已填入，点“生成复习卡片”试试');
  elements.sourceText.focus();
  elements.sourceText.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function normalizeCardsForState(cards) {
  return (Array.isArray(cards) ? cards : []).map((card) => ({
    id: card.id || makeId('card'),
    type: card.type === 'cloze' ? 'cloze' : 'qa',
    question: String(card.question || '').trim(),
    answer: String(card.answer || '').trim(),
    source: String(card.source || '手动添加').trim(),
    known: Boolean(card.known)
  })).filter((card) => card.question && card.answer);
}

function replaceCards(cards, message) {
  state.cards = normalizeCardsForState(cards);
  state.filter = 'all';
  state.resultOpen = true;
  state.resultMessage = message;
  renderResults();
}
function generateLocalCards(options) {
  const settings = options || {};
  const text = elements.sourceText.value.trim();
  if (compactLength(text) < 20) {
    setError('至少粘贴 20 个字的笔记或课件文字，才能拆出完整卡片。');
    elements.sourceText.focus();
    return false;
  }
  if (!settings.skipConfirm && state.cards.length && !window.confirm('重新生成会替换当前卡片，继续吗？')) return false;

  setError('');
  const requested = Number(elements.maxCards.value) || 24;
  const cards = ZhikaCards.generateLocalCards(text, { maxCards: requested });
  if (!cards.length) {
    setError('这段资料里暂时没有拆出合适句子。可以补充完整的陈述句，或展开下方“AI 增强”生成。');
    elements.aiPanel.open = true;
    elements.aiPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  }

  const extraHint = cards.length < Math.min(requested, 6)
    ? ' 当前资料较短，所以先出这么多。'
    : '';
  replaceCards(cards, `已用本地规则生成 ${cards.length} 张卡片。先逐条校对；需要更自然的问法，可用下方 AI 增强。${extraHint}`);
  elements.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return true;
}

function autoSizeField(field) {
  if (!(field instanceof HTMLTextAreaElement)) return;
  field.style.height = 'auto';
  const minimum = field.classList.contains('card-answer') ? 52 : 58;
  const height = Math.max(minimum, Math.min(field.scrollHeight, 190));
  field.style.height = `${height}px`;
  field.style.overflowY = field.scrollHeight > 190 ? 'auto' : 'hidden';
}

function updateFilterTabs() {
  elements.filterTabs.forEach((tab) => {
    const active = tab.dataset.filter === state.filter;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}

function filteredCards() {
  if (state.filter === 'qa') return state.cards.filter((card) => card.type === 'qa');
  if (state.filter === 'cloze') return state.cards.filter((card) => card.type === 'cloze');
  if (state.filter === 'known') return state.cards.filter((card) => card.known);
  return state.cards;
}

function renderCard(card, index) {
  const cardElement = document.createElement('article');
  cardElement.className = `flashcard is-${card.type}${card.known ? ' is-known' : ''}`;
  cardElement.dataset.cardId = card.id;

  const head = document.createElement('div');
  head.className = 'flashcard-head';
  const title = document.createElement('div');
  title.className = 'flashcard-title';
  const cardIndex = document.createElement('span');
  cardIndex.className = 'card-index';
  cardIndex.textContent = `#${index + 1}`;
  const typeBadge = document.createElement('span');
  typeBadge.className = 'type-badge';
  typeBadge.textContent = card.type === 'cloze' ? '填空卡' : '问答卡';
  title.append(cardIndex, typeBadge);

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  const knownButton = document.createElement('button');
  knownButton.className = 'card-known-button';
  knownButton.type = 'button';
  knownButton.dataset.action = 'toggle-known';
  knownButton.setAttribute('aria-pressed', card.known ? 'true' : 'false');
  knownButton.textContent = card.known ? '✓ 已掌握' : '标记已掌握';
  const deleteButton = document.createElement('button');
  deleteButton.className = 'card-delete';
  deleteButton.type = 'button';
  deleteButton.dataset.action = 'delete';
  deleteButton.textContent = '删除';
  actions.append(knownButton, deleteButton);
  head.append(title, actions);

  const questionField = document.createElement('label');
  questionField.className = 'card-field';
  const questionLabel = document.createElement('span');
  questionLabel.textContent = card.type === 'cloze' ? '正面 · 挖空句（用 ____ 表示空格）' : '正面 · 问题';
  const questionInput = document.createElement('textarea');
  questionInput.className = 'card-question';
  questionInput.value = card.question;
  questionInput.rows = 2;
  questionInput.spellcheck = false;
  questionInput.setAttribute('aria-label', `第 ${index + 1} 张卡片的问题`);
  questionField.append(questionLabel, questionInput);

  const answerField = document.createElement('label');
  answerField.className = 'card-field';
  const answerLabel = document.createElement('span');
  answerLabel.textContent = card.type === 'cloze' ? '背面 · 被挖空的关键词' : '背面 · 答案';
  const answerInput = document.createElement('textarea');
  answerInput.className = 'card-answer';
  answerInput.value = card.answer;
  answerInput.rows = 2;
  answerInput.spellcheck = false;
  answerInput.setAttribute('aria-label', `第 ${index + 1} 张卡片的答案`);
  answerField.append(answerLabel, answerInput);

  const foot = document.createElement('div');
  foot.className = 'card-foot';
  const typeField = document.createElement('label');
  typeField.className = 'card-type-field';
  typeField.textContent = '类型 ';
  const typeSelect = document.createElement('select');
  typeSelect.className = 'card-type';
  typeSelect.setAttribute('aria-label', `第 ${index + 1} 张卡片的类型`);
  [['qa', '问答卡'], ['cloze', '填空卡']].forEach(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    option.selected = card.type === value;
    typeSelect.append(option);
  });
  typeField.append(typeSelect);
  const source = document.createElement('p');
  source.className = 'card-source';
  source.title = card.source;
  const sourceLabel = document.createElement('span');
  sourceLabel.textContent = '原文依据：';
  source.append(sourceLabel, document.createTextNode(card.source));
  foot.append(typeField, source);

  cardElement.append(head, questionField, answerField, foot);
  window.requestAnimationFrame(() => {
    autoSizeField(questionInput);
    autoSizeField(answerInput);
  });
  return cardElement;
}

function renderResults() {
  const total = state.cards.length;
  const qa = state.cards.filter((card) => card.type === 'qa').length;
  const cloze = state.cards.filter((card) => card.type === 'cloze').length;
  const known = state.cards.filter((card) => card.known).length;

  elements.statTotal.textContent = total;
  elements.statQa.textContent = qa;
  elements.statCloze.textContent = cloze;
  elements.statKnown.textContent = known;
  elements.filterCountAll.textContent = total;
  elements.filterCountQa.textContent = qa;
  elements.filterCountCloze.textContent = cloze;
  elements.filterCountKnown.textContent = known;
  elements.cardCountLabel.textContent = `${total} 张`;
  elements.resultStatus.textContent = state.resultMessage;

  elements.resultPanel.hidden = !state.resultOpen;
  updateFilterTabs();

  const visible = filteredCards();
  elements.cardGrid.replaceChildren();
  visible.forEach((card, index) => {
    elements.cardGrid.append(renderCard(card, index));
  });

  elements.emptyCards.hidden = visible.length > 0;
  elements.cardGrid.hidden = visible.length === 0;

  elements.addCard.disabled = false;
  updateExportControls();
}

function updateExportControls() {
  const total = state.cards.length;
  const exportable = validCards();
  const unmasteredCount = exportable.filter((card) => !card.known).length;
  const scopeCount = elements.onlyUnmastered.checked ? unmasteredCount : exportable.length;
  elements.startStudy.disabled = scopeCount === 0;
  elements.copyText.disabled = exportable.length === 0;
  elements.downloadCsv.disabled = exportable.length === 0;
  if (!total) {
    elements.exportNote.textContent = '还没有卡片，可以先手动添加一张。';
  } else if (exportable.length < total) {
    elements.exportNote.textContent = `共 ${total} 张卡片，有 ${total - exportable.length} 张还没填完整；导出和复习时会跳过空白卡片。`;
  } else {
    elements.exportNote.textContent = `共 ${total} 张卡片，可直接导出 Anki CSV，或复制成纯文字问答清单。`;
  }
  elements.downloadCsv.textContent = exportable.length ? `导出 Anki CSV（${exportable.length} 张）↓` : '导出 Anki CSV ↓';
}

function addManualCard() {
  const card = {
    id: makeId('manual'),
    type: 'qa',
    question: '',
    answer: '',
    source: '手动添加',
    known: false
  };
  state.cards.push(card);
  state.filter = 'all';
  state.resultOpen = true;
  state.resultMessage = '已添加一张空白卡片，请填写正面问题和背面答案。';
  renderResults();
  window.requestAnimationFrame(() => {
    const field = elements.cardGrid.querySelector(`[data-card-id="${card.id}"] .card-question`);
    if (field) {
      field.scrollIntoView({ behavior: 'smooth', block: 'center' });
      field.focus();
    }
  });
}

function handleCardInput(event) {
  const cardElement = event.target.closest('.flashcard');
  if (!cardElement) return;
  const card = state.cards.find((item) => item.id === cardElement.dataset.cardId);
  if (!card) return;
  if (event.target.classList.contains('card-question')) {
    card.question = event.target.value;
    autoSizeField(event.target);
  } else if (event.target.classList.contains('card-answer')) {
    card.answer = event.target.value;
    autoSizeField(event.target);
  }
  updateExportControls();
}

function handleCardChange(event) {
  const cardElement = event.target.closest('.flashcard');
  if (!cardElement) return;
  const card = state.cards.find((item) => item.id === cardElement.dataset.cardId);
  if (!card) return;
  if (event.target.classList.contains('card-type')) {
    card.type = event.target.value === 'cloze' ? 'cloze' : 'qa';
    if (card.type === 'cloze' && !/_{2,}|（\s*）|\(\s*\)/.test(card.question)) {
      showToast('已切换为填空卡，请在正面用 ____ 标出要挖空的词');
    }
    renderResults();
  }
}

function handleCardClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const cardElement = button.closest('.flashcard');
  if (!cardElement) return;
  const index = state.cards.findIndex((item) => item.id === cardElement.dataset.cardId);
  if (index < 0) return;
  const card = state.cards[index];
  if (button.dataset.action === 'toggle-known') {
    card.known = !card.known;
    renderResults();
    showToast(card.known ? '已标记为掌握' : '已改为未掌握');
  } else if (button.dataset.action === 'delete') {
    state.cards.splice(index, 1);
    state.resultMessage = '卡片已删除，剩余内容仍可继续修改和导出。';
    renderResults();
    showToast('已删除这张卡片');
  }
}
async function handleFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  if (elements.sourceText.value.trim() && !window.confirm('读取文件会替换文本框里的现有内容，继续吗？')) {
    elements.sourceFile.value = '';
    return;
  }

  const accepted = files.slice(0, 3);
  const skipped = files.length > 3;
  elements.fileStatus.hidden = false;
  elements.fileStatus.classList.remove('is-error');
  elements.fileStatus.textContent = `正在本机读取 ${accepted.length} 个文件，请稍候……`;
  elements.dropZone.setAttribute('aria-busy', 'true');

  const texts = [];
  const loaded = [];
  const errors = [];
  for (const file of accepted) {
    try {
      const result = await extractDocument(file);
      texts.push(result.text);
      const pageInfo = result.pageCount ? `，${result.pageCount} 页` : '';
      loaded.push(`${file.name}（${result.kind}${pageInfo}，约 ${compactLength(result.text).toLocaleString('zh-CN')} 字）`);
    } catch (error) {
      errors.push(`${file.name}：${error.message}`);
    }
  }

  elements.dropZone.removeAttribute('aria-busy');
  elements.sourceFile.value = '';

  if (texts.length) {
    elements.sourceText.value = texts.join('\n\n');
    updateCharCount();
    setError('');
    const skippedText = skipped ? ' 一次最多读取 3 个文件，其余已忽略。' : '';
    elements.fileStatus.classList.toggle('is-error', errors.length > 0);
    elements.fileStatus.textContent = `已读取：${loaded.join('；')}。${skippedText}${errors.length ? ` 失败：${errors.join('；')}` : ''}`;
    showToast(`已读取 ${texts.length} 个文件，文字已放进文本框`);
  } else {
    elements.fileStatus.classList.add('is-error');
    elements.fileStatus.textContent = `没有读取成功：${errors.join('；')}`;
    showToast('文件没有读取成功');
  }
}

function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function renderStudyQuestion(card) {
  elements.studyQuestion.replaceChildren();
  if (card.type === 'cloze' && card.question.includes('____')) {
    const parts = card.question.split('____');
    parts.forEach((part, index) => {
      if (part) elements.studyQuestion.append(document.createTextNode(part));
      if (index < parts.length - 1) {
        const blank = document.createElement('span');
        blank.className = 'cloze-blank';
        blank.textContent = '　';
        blank.setAttribute('aria-label', '空格');
        elements.studyQuestion.append(blank);
      }
    });
    return;
  }
  elements.studyQuestion.textContent = card.question;
}

function openStudyWithPool(pool) {
  const queue = shuffle(pool);
  if (!queue.length) {
    showToast('没有可复习的卡片。可以先取消勾选“只复习未掌握”，或添加新卡片');
    return;
  }
  state.study = { queue, index: 0, revealed: false, results: [] };
  elements.studyOverlay.hidden = false;
  document.body.style.overflow = 'hidden';
  elements.studyStage.hidden = false;
  elements.studyComplete.hidden = true;
  renderStudy();
}

function startStudy() {
  const available = validCards();
  const pool = elements.onlyUnmastered.checked
    ? available.filter((card) => !card.known)
    : available;
  openStudyWithPool(pool);
}

function renderStudy() {
  if (!state.study) return;
  const { queue, index } = state.study;
  if (index >= queue.length) {
    const remembered = state.study.results.filter(Boolean).length;
    const total = state.study.results.length;
    elements.studyProgress.textContent = `${total} / ${total}`;
    elements.studyProgressFill.style.width = '100%';
    elements.studyStage.hidden = true;
    elements.studyComplete.hidden = false;
    elements.studySummary.textContent = `本轮复习 ${total} 张，记住了 ${remembered} 张，还需巩固 ${total - remembered} 张。`;
    const unmastered = state.cards.filter((card) => !card.known).length;
    elements.studyAgainUnmastered.disabled = unmastered === 0;
    elements.studyAgainUnmastered.textContent = unmastered ? `再复习未掌握（${unmastered}）` : '没有未掌握卡片';
    elements.studyFinish.focus({ preventScroll: true });
    return;
  }

  const card = queue[index];
  elements.studyStage.hidden = false;
  elements.studyComplete.hidden = true;
  elements.studyProgress.textContent = `${index + 1} / ${queue.length}`;
  elements.studyProgressFill.style.width = `${(index / queue.length) * 100}%`;
  elements.studyStage.classList.toggle('is-cloze', card.type === 'cloze');
  elements.studyType.textContent = card.type === 'cloze' ? '填空卡' : '问答卡';
  elements.studySource.textContent = card.source.length > 46 ? `${card.source.slice(0, 46)}…` : card.source;
  elements.studyAnswer.textContent = card.answer;
  elements.studySourceFull.textContent = `原文依据：${card.source}`;
  elements.studyAnswerWrap.hidden = true;
  elements.studyReveal.hidden = false;
  renderStudyQuestion(card);
  state.study.revealed = false;
  elements.studyReveal.focus({ preventScroll: true });
}

function revealStudyAnswer() {
  if (!state.study || state.study.revealed || state.study.index >= state.study.queue.length) return;
  state.study.revealed = true;
  elements.studyAnswerWrap.hidden = false;
  elements.studyReveal.hidden = true;
  elements.studyKnown.focus({ preventScroll: true });
}

function rateStudyCard(remembered) {
  if (!state.study || !state.study.revealed) return;
  const card = state.study.queue[state.study.index];
  card.known = Boolean(remembered);
  state.study.results.push(Boolean(remembered));
  state.study.index += 1;
  state.study.revealed = false;
  renderResults();
  renderStudy();
}

function closeStudy() {
  elements.studyOverlay.hidden = true;
  document.body.style.overflow = '';
  state.study = null;
  renderResults();
  if (!elements.startStudy.disabled) elements.startStudy.focus({ preventScroll: true });
}

function retryUnmastered() {
  const pool = validCards().filter((card) => !card.known);
  if (!pool.length) {
    showToast('所有卡片都已经掌握，没有需要重刷的卡片了');
    return;
  }
  openStudyWithPool(pool);
}
function dateStamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
}

function downloadCsv() {
  const exportable = validCards();
  if (!exportable.length) {
    showToast('还没有填完整的卡片可以导出');
    return;
  }
  const csv = ZhikaCards.exportAnkiCsv(exportable);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `知卡_Anki卡片_${dateStamp()}.csv`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  state.resultMessage = `已下载 Anki CSV（${exportable.length} 张）。导入步骤可以点下方“导出后怎么导入 Anki？”查看。`;
  renderResults();
  showToast(`已导出 ${exportable.length} 张卡片`);
}

async function copyQaText() {
  const exportable = validCards();
  if (!exportable.length) {
    showToast('还没有填完整的卡片可以复制');
    return;
  }
  try {
    await copyText(ZhikaCards.formatQaText(exportable));
    showToast(`已复制 ${exportable.length} 张卡片的问答文本`);
    const original = elements.copyText.textContent;
    elements.copyText.textContent = '已复制 ✓';
    window.setTimeout(() => { elements.copyText.textContent = original; }, 1800);
  } catch {
    showToast('浏览器没有允许复制，请检查权限后重试');
  }
}

async function copyAiPrompt() {
  const text = elements.sourceText.value.trim();
  if (compactLength(text) < 20) {
    setError('先放入至少 20 个字的资料，再复制 AI 提示词。');
    elements.sourceText.focus();
    return;
  }
  const prompt = ZhikaCards.buildAiCardPrompt(text, Number(elements.maxCards.value) || 24);
  try {
    await copyText(prompt);
    setAiStatus(elements.manualAiStatus, '提示词已复制。发给任意 AI，等它返回 JSON 后粘贴到下面。', false);
    elements.aiJsonInput.focus();
  } catch {
    setAiStatus(elements.manualAiStatus, '浏览器没有允许复制，请再点一次或手动选中。', true);
  }
}

function confirmReplaceForAi(label) {
  if (!state.cards.length) return true;
  return window.confirm(`${label}会替换当前 ${state.cards.length} 张卡片，继续吗？`);
}

function importAiJson() {
  const raw = elements.aiJsonInput.value.trim();
  if (!raw) {
    setAiStatus(elements.manualAiStatus, '请先把 AI 返回的 JSON 粘贴到文本框里。', true);
    elements.aiJsonInput.focus();
    return;
  }
  const cards = ZhikaCards.parseAiCardsResponse(raw, Number(elements.maxCards.value) || 48);
  if (!cards.length) {
    setAiStatus(elements.manualAiStatus, '没有解析到有效卡片。请确认 AI 返回的是包含 question 和 answer 的 JSON 数组。', true);
    return;
  }
  if (!confirmReplaceForAi('导入 AI 结果')) return;
  replaceCards(cards, `已导入 ${cards.length} 张 AI 增强卡片。AI 也可能出错，数字、否定词和专有名词请逐条核对。`);
  elements.aiPanel.open = false;
  setAiStatus(elements.manualAiStatus, `已导入 ${cards.length} 张卡片。`, false);
  elements.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showToast(`已导入 ${cards.length} 张 AI 卡片`);
}

function chatCompletionsUrl(base) {
  const trimmed = base.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  return `${trimmed}/chat/completions`;
}

function extractApiMessage(data, fallback) {
  if (typeof data === 'string') return data.trim().slice(0, 220) || fallback;
  if (!data || typeof data !== 'object') return fallback;
  const value = data.error?.message || data.message || data.detail || fallback;
  return typeof value === 'string' ? value.slice(0, 220) : fallback;
}

function responseContent(data) {
  const content = data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text ?? '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => typeof part === 'string' ? part : part?.text || '').join('');
  }
  return '';
}

async function generateWithApi() {
  const text = elements.sourceText.value.trim();
  if (compactLength(text) < 20) {
    setAiStatus(elements.apiAiStatus, '先放入至少 20 个字的资料，再调用 API。', true);
    elements.sourceText.focus();
    return;
  }
  const key = elements.apiKey.value.trim();
  const base = elements.apiBase.value.trim();
  const model = elements.apiModel.value.trim();
  if (!key) {
    setAiStatus(elements.apiAiStatus, '请填写 API Key。Key 只保存在当前页面内存。', true);
    elements.apiKey.focus();
    return;
  }
  if (!base || !model) {
    setAiStatus(elements.apiAiStatus, '请填写 API Base URL 和模型名称。', true);
    return;
  }

  let endpoint;
  try {
    const parsed = new URL(chatCompletionsUrl(base));
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('unsupported protocol');
    if (window.location.protocol === 'https:' && parsed.protocol === 'http:') {
      setAiStatus(elements.apiAiStatus, '当前网页是 HTTPS，浏览器通常会拦截 HTTP 接口。请填写 HTTPS 地址，或改用左侧复制提示词方式。', true);
      return;
    }
    endpoint = parsed.href;
  } catch {
    setAiStatus(elements.apiAiStatus, 'API Base URL 格式不正确，例如 https://api.openai.com/v1。', true);
    return;
  }

  const originalText = elements.apiGenerate.textContent;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 75000);
  elements.apiGenerate.disabled = true;
  elements.apiGenerate.textContent = '正在请求 AI，请稍候……';
  setAiStatus(elements.apiAiStatus, '正在把提示词直接发送到下方填写的服务地址，途中不经过作者服务器……', false);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: '你是一位严谨的大学课程助教。只输出符合用户格式要求的 JSON，不编造资料中没有的事实。' },
          { role: 'user', content: ZhikaCards.buildAiCardPrompt(text, Number(elements.maxCards.value) || 24) }
        ]
      }),
      signal: controller.signal
    });

    const rawResponse = await response.text();
    let data;
    try { data = rawResponse ? JSON.parse(rawResponse) : null; } catch { data = rawResponse; }
    if (!response.ok) {
      throw new Error(`接口返回 ${response.status}：${extractApiMessage(data, response.statusText || '请求失败')}`);
    }
    const content = responseContent(data);
    const cards = ZhikaCards.parseAiCardsResponse(content, Number(elements.maxCards.value) || 48);
    if (!cards.length) {
      throw new Error('AI 有返回内容，但没有解析到有效卡片。请检查模型是否按 JSON 数组输出，或改用左侧手动粘贴方式。');
    }
    if (!confirmReplaceForAi('使用 API 结果')) {
      setAiStatus(elements.apiAiStatus, `AI 已生成 ${cards.length} 张卡片，但你没有替换当前内容。`, false);
      return;
    }
    replaceCards(cards, `已用 AI 生成 ${cards.length} 张卡片。AI 也可能出错，数字、否定词和专有名词请逐条核对。`);
    elements.aiPanel.open = false;
    setAiStatus(elements.apiAiStatus, `已生成并导入 ${cards.length} 张卡片。`, false);
    elements.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(`已导入 ${cards.length} 张 AI 卡片`);
  } catch (error) {
    const message = error.name === 'AbortError'
      ? '请求超过 75 秒还没有返回，已停止等待。可以稍后重试，或改用左侧复制提示词。'
      : /^接口返回|^AI 有返回|^AI 已生成/.test(error.message)
        ? error.message
        : '无法连接这个 API：请检查地址、Key、余额，或服务商是否允许浏览器跨域。此时可改用左侧“复制提示词”。';
    setAiStatus(elements.apiAiStatus, message, true);
  } finally {
    window.clearTimeout(timeout);
    elements.apiGenerate.disabled = false;
    elements.apiGenerate.textContent = originalText;
  }
}

elements.heroSampleButton.addEventListener('click', () => fillSample(true));
elements.sampleButton.addEventListener('click', () => fillSample(false));
elements.clearSourceButton.addEventListener('click', () => {
  if ((elements.sourceText.value.trim() || state.cards.length) && !window.confirm('确定清空当前资料和卡片吗？')) return;
  clearSourceAndCards(true);
});
elements.sourceText.addEventListener('input', () => {
  updateCharCount();
  if (!elements.sourceError.hidden) setError('');
});
elements.sourceText.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    generateLocalCards();
  }
});
elements.generateButton.addEventListener('click', () => generateLocalCards());
elements.maxCards.addEventListener('change', () => {
  if (elements.sourceText.value.trim().length) showToast('目标卡片数已更新，重新生成后生效');
});

elements.dropZone.addEventListener('click', () => elements.sourceFile.click());
elements.dropZone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    elements.sourceFile.click();
  }
});
elements.sourceFile.addEventListener('click', (event) => event.stopPropagation());
elements.sourceFile.addEventListener('change', (event) => handleFiles(event.target.files));
['dragenter', 'dragover'].forEach((type) => {
  elements.dropZone.addEventListener(type, (event) => {
    event.preventDefault();
    elements.dropZone.classList.add('is-dragging');
  });
});
['dragleave', 'drop'].forEach((type) => {
  elements.dropZone.addEventListener(type, (event) => {
    event.preventDefault();
    elements.dropZone.classList.remove('is-dragging');
  });
});
elements.dropZone.addEventListener('drop', (event) => {
  if (event.dataTransfer?.files?.length) handleFiles(event.dataTransfer.files);
});

elements.filterTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    state.filter = tab.dataset.filter || 'all';
    renderResults();
  });
});
elements.onlyUnmastered.addEventListener('change', renderResults);
elements.addCard.addEventListener('click', addManualCard);
elements.emptyAddCard.addEventListener('click', addManualCard);
elements.cardGrid.addEventListener('input', handleCardInput);
elements.cardGrid.addEventListener('change', handleCardChange);
elements.cardGrid.addEventListener('click', handleCardClick);
elements.startStudy.addEventListener('click', startStudy);
elements.copyText.addEventListener('click', copyQaText);
elements.downloadCsv.addEventListener('click', downloadCsv);

elements.copyAiPrompt.addEventListener('click', copyAiPrompt);
elements.importAiJson.addEventListener('click', importAiJson);
elements.apiGenerate.addEventListener('click', generateWithApi);
elements.apiKey.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    generateWithApi();
  }
});

elements.studyReveal.addEventListener('click', revealStudyAnswer);
elements.studyAgain.addEventListener('click', () => rateStudyCard(false));
elements.studyKnown.addEventListener('click', () => rateStudyCard(true));
elements.studyClose.addEventListener('click', closeStudy);
elements.studyFinish.addEventListener('click', closeStudy);
elements.studyAgainUnmastered.addEventListener('click', retryUnmastered);
elements.studyOverlay.addEventListener('click', (event) => {
  if (event.target === elements.studyOverlay) closeStudy();
});

document.addEventListener('keydown', (event) => {
  if (elements.studyOverlay.hidden || !state.study) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeStudy();
    return;
  }
  if (!elements.studyComplete.hidden) return;
  const interactive = event.target.closest('button, input, textarea, select, a');
  if (!state.study.revealed) {
    if ((event.key === ' ' || event.key === 'Enter') && !interactive) {
      event.preventDefault();
      revealStudyAnswer();
    }
    return;
  }
  if (event.key === '1') {
    event.preventDefault();
    rateStudyCard(false);
  } else if (event.key === '2') {
    event.preventDefault();
    rateStudyCard(true);
  }
});

updateCharCount();
renderResults();