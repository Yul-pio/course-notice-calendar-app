import { extractDocument } from './file-extractor.js';
import { parseWordListFile, parseWordListText, looksLikeEnglishVocabulary } from './wordlist.mjs?v=20261217-6';
import { cardsForMode, gradeCard, normalizeSchedule, modeCounts, dateKey, addDays } from './review-scheduler.mjs';
import { buildAnkiPackageZip } from './anki-export.mjs';
import { loadCurrentDeck, saveCurrentDeck, clearCurrentDeck, createBackup, parseBackup } from './storage.mjs';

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
  studyMode: 'due',
  resultMessage: '问题和答案都可以直接改；数字、否定词和专业名词请重点核对。',
  pendingImport: null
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
  filterCountVocab: document.querySelector('#filter-count-vocab'),
  filterCountQa: document.querySelector('#filter-count-qa'),
  filterCountDefinition: document.querySelector('#filter-count-definition'),
  filterCountCloze: document.querySelector('#filter-count-cloze'),
  filterCountKnown: document.querySelector('#filter-count-known'),
  filterTabs: [...document.querySelectorAll('.filter-tab')],
  studyMode: document.querySelector('#study-mode'),
  addCard: document.querySelector('#add-card'),
  emptyAddCard: document.querySelector('#empty-add-card'),
  startStudy: document.querySelector('#start-study'),
  cardGrid: document.querySelector('#card-grid'),
  emptyCards: document.querySelector('#empty-cards'),
  exportNote: document.querySelector('#export-note'),
  copyText: document.querySelector('#copy-text'),
  downloadCsv: document.querySelector('#download-csv'),
  exportBackup: document.querySelector('#export-backup'),
  importBackup: document.querySelector('#import-backup'),
  backupFile: document.querySelector('#backup-file'),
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
  studySpeak: document.querySelector('#study-speak'),
  studyQuestion: document.querySelector('#study-question'),
  studySwipeHint: document.querySelector('#study-swipe-hint'),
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
  importPreviewOverlay: document.querySelector('#import-preview-overlay'),
  importPreviewMeta: document.querySelector('#import-preview-meta'),
  importPreviewText: document.querySelector('#import-preview-text'),
  importPreviewConfirm: document.querySelector('#import-preview-confirm'),
  importPreviewCancel: document.querySelector('#import-preview-cancel'),
  importPreviewCancelX: document.querySelector('#import-preview-cancel-x'),
  importPreviewCopy: document.querySelector('#import-preview-copy'),
  toast: document.querySelector('#toast')
};

let toastTimer = null;
let saveTimer = null;

const TYPE_LABELS = { vocab: '单词卡', definition: '定义卡', qa: '问答卡', cloze: '填空卡' };

function cardTypeLabel(type) {
  return TYPE_LABELS[type] || '问答卡';
}

function currentDeckSnapshot() {
  return {
    name: '当前卡组',
    sourceText: elements.sourceText.value,
    cards: state.cards,
    filter: state.filter,
    studyMode: state.studyMode
  };
}

async function persistDeckNow() {
  window.clearTimeout(saveTimer);
  saveTimer = null;
  try { await saveCurrentDeck(currentDeckSnapshot()); } catch {}
}

function requestSave() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => { persistDeckNow(); }, 180);
}

async function hydrateDeck() {
  try {
    const deck = await loadCurrentDeck();
    if (!deck) return;
    state.cards = normalizeCardsForState(deck.cards);
    state.filter = deck.filter || 'all';
    state.studyMode = deck.studyMode || 'due';
    elements.sourceText.value = deck.sourceText || '';
    if (elements.studyMode) elements.studyMode.value = state.studyMode;
    state.resultOpen = state.cards.length > 0;
    state.resultMessage = state.cards.length
      ? '已从本机恢复上次卡组（' + state.cards.length + ' 张）。'
      : '问题和答案都可以直接改；数字、否定词和专业名词请重点核对。';
    updateCharCount();
    renderResults();
    if (state.cards.length) showToast('已恢复上次卡组（' + state.cards.length + ' 张）');
  } catch {}
}

function makeId(prefix) {
  if (globalThis.crypto?.randomUUID) return prefix + '-' + globalThis.crypto.randomUUID();
  return prefix + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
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
  clearCurrentDeck().catch(() => {});
  if (showMessage) showToast('已清空当前资料、卡片和本机保存');
}



function fillSample(autoGenerate) {
  elements.sourceText.value = SAMPLE_NOTES;
  updateCharCount();
  setError('');
  elements.fileStatus.hidden = true;
  elements.fileStatus.classList.remove('is-error');
  requestSave();
  if (autoGenerate) {
    generateLocalCards();
    return;
  }
  showToast('示例笔记已填入，点“生成复习卡片”试试');
  elements.sourceText.focus();
  elements.sourceText.scrollIntoView({ behavior: 'smooth', block: 'center' });
}



function normalizeCardsForState(cards) {
  return (Array.isArray(cards) ? cards : []).map((card) => {
    const type = ZhikaCards.normalizeCardType ? ZhikaCards.normalizeCardType(card?.type) : (['vocab', 'qa', 'cloze', 'definition'].includes(card?.type) ? card.type : 'qa');
    const question = String(card?.question || '').trim();
    const answer = String(card?.answer || '').trim();
    const base = {
      id: card?.id || makeId(type),
      type,
      question,
      answer,
      source: String(card?.source || '手动添加').trim(),
      known: Boolean(card?.known),
      word: String(card?.word || (type === 'vocab' ? question : '')).trim(),
      meaning: String(card?.meaning || (type === 'vocab' ? answer : '')).trim(),
      phonetic: String(card?.phonetic || '').trim(),
      example: String(card?.example || '').trim(),
      reviews: Array.isArray(card?.reviews) ? card.reviews.slice(-200) : []
    };
    base.schedule = normalizeSchedule(card?.schedule, base, new Date());
    return base;
  }).filter((card) => card.question && card.answer);
}

function replaceCards(cards, message, options = {}) {
  state.cards = normalizeCardsForState(cards);
  state.filter = options.filter || 'all';
  state.resultOpen = true;
  state.resultMessage = message;
  renderResults();
  requestSave();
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
  const vocabulary = parseWordListText(text, '原文词表');
  if (vocabulary.cards.length) {
    const cards = vocabulary.cards.slice(0, requested);
    const truncated = vocabulary.cards.length > cards.length
      ? `资料共识别出 ${vocabulary.cards.length} 个词条，先保留前 ${cards.length} 张；可提高卡片数量上限后重新生成。`
      : '';
    replaceCards(cards, `已识别为英语词表，并按原文生成了 ${cards.length} 张单词卡。请重点核对单词、音标和释义。${truncated}`);
    elements.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }
  if (looksLikeEnglishVocabulary(text)) {
    setError('这份资料看起来是英语词表，但没有稳定识别出完整词条。请检查每个词条是否包含“单词 + [音标] + 词性 + 中文释义”；可以改按每行一个词条粘贴，或使用下方 AI 精制整理。');
    elements.sourceText.focus();
    return false;
  }
  const cards = ZhikaCards.generateLocalCards(text, { maxCards: requested });
  if (!cards.length) {
    setError('这段资料里没有找到足够明确的句式，本地规则为避免出错没有硬拆。可以补充完整的陈述句，或展开下方“AI 精制”生成。');
    elements.aiPanel.open = true;
    elements.aiPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  }

  const extraHint = cards.length < Math.min(requested, 6)
    ? ' 当前资料较短，所以先出这么多。'
    : '';
  replaceCards(cards, `已按明确句式或考点提纲生成 ${cards.length} 张草稿，只覆盖能从原文直接确定的知识点。请先逐条核对；需要补全更多内容或更自然的问法，可使用下方 AI 精制。${extraHint}`);
  elements.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return true;
}

function autoSizeField(field) {
  if (!(field instanceof HTMLTextAreaElement)) return;
  field.style.height = 'auto';
  const minimum = field.classList.contains('card-example') ? 40 : field.classList.contains('card-answer') ? 52 : 58;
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
  if (state.filter === 'vocab') return state.cards.filter((card) => card.type === 'vocab');
  if (state.filter === 'qa') return state.cards.filter((card) => card.type === 'qa');
  if (state.filter === 'definition') return state.cards.filter((card) => card.type === 'definition');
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
  typeBadge.textContent = cardTypeLabel(card.type);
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

  const labels = {
    vocab: ['正面 · 单词', '背面 · 释义'],
    definition: ['正面 · 术语', '背面 · 定义'],
    cloze: ['正面 · 挖空句（用 ____ 表示空格）', '背面 · 被挖空的关键词'],
    qa: ['正面 · 问题', '背面 · 答案']
  }[card.type] || ['正面 · 问题', '背面 · 答案'];

  const questionField = document.createElement('label');
  questionField.className = 'card-field';
  const questionLabel = document.createElement('span');
  questionLabel.textContent = labels[0];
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
  answerLabel.textContent = labels[1];
  const answerInput = document.createElement('textarea');
  answerInput.className = 'card-answer';
  answerInput.value = card.answer;
  answerInput.rows = 2;
  answerInput.spellcheck = false;
  answerInput.setAttribute('aria-label', `第 ${index + 1} 张卡片的答案`);
  answerField.append(answerLabel, answerInput);

  let extraFields = null;
  let exampleInput = null;
  if (card.type === 'vocab') {
    extraFields = document.createElement('div');
    extraFields.className = 'card-extra-fields';
    const phoneticField = document.createElement('label');
    phoneticField.className = 'card-extra-field';
    const phoneticLabel = document.createElement('span');
    phoneticLabel.textContent = '音标 / 读音';
    const phoneticInput = document.createElement('input');
    phoneticInput.className = 'card-phonetic';
    phoneticInput.type = 'text';
    phoneticInput.value = card.phonetic || '';
    phoneticInput.placeholder = '/ˈvəʊkæb/';
    phoneticInput.setAttribute('aria-label', `第 ${index + 1} 张单词卡的音标`);
    phoneticField.append(phoneticLabel, phoneticInput);

    const exampleField = document.createElement('label');
    exampleField.className = 'card-extra-field';
    const exampleLabel = document.createElement('span');
    exampleLabel.textContent = '例句';
    exampleInput = document.createElement('textarea');
    exampleInput.className = 'card-example';
    exampleInput.rows = 1;
    exampleInput.value = card.example || '';
    exampleInput.placeholder = '可选，例如：We reviewed the vocabulary every day.';
    exampleInput.setAttribute('aria-label', `第 ${index + 1} 张单词卡的例句`);
    exampleField.append(exampleLabel, exampleInput);
    extraFields.append(phoneticField, exampleField);
  }

  const foot = document.createElement('div');
  foot.className = 'card-foot';
  const typeField = document.createElement('label');
  typeField.className = 'card-type-field';
  typeField.textContent = '类型 ';
  const typeSelect = document.createElement('select');
  typeSelect.className = 'card-type';
  typeSelect.setAttribute('aria-label', `第 ${index + 1} 张卡片的类型`);
  [['vocab', '单词卡'], ['qa', '问答卡'], ['definition', '定义卡'], ['cloze', '填空卡']].forEach(([value, label]) => {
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

  cardElement.append(head, questionField, answerField);
  if (extraFields) cardElement.append(extraFields);
  cardElement.append(foot);
  window.requestAnimationFrame(() => {
    autoSizeField(questionInput);
    autoSizeField(answerInput);
    if (exampleInput) autoSizeField(exampleInput);
  });
  return cardElement;
}

function renderResults() {
  const total = state.cards.length;
  const vocab = state.cards.filter((card) => card.type === 'vocab').length;
  const qa = state.cards.filter((card) => card.type === 'qa').length;
  const definition = state.cards.filter((card) => card.type === 'definition').length;
  const cloze = state.cards.filter((card) => card.type === 'cloze').length;
  const known = state.cards.filter((card) => card.known).length;

  elements.statTotal.textContent = total;
  elements.statQa.textContent = qa;
  elements.statCloze.textContent = cloze;
  elements.statKnown.textContent = known;
  elements.filterCountAll.textContent = total;
  if (elements.filterCountVocab) elements.filterCountVocab.textContent = vocab;
  elements.filterCountQa.textContent = qa;
  if (elements.filterCountDefinition) elements.filterCountDefinition.textContent = definition;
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
  const counts = modeCounts(exportable, new Date());
  const mode = elements.studyMode?.value || state.studyMode || 'due';
  state.studyMode = mode;

  if (elements.studyMode) {
    const labels = {
      due: `今日到期（${counts.due}）`,
      wrong: `只复习错题（${counts.wrong}）`,
      cram: `考试突击（${counts.cram}）`,
      unmastered: `只复习未掌握（${counts.unmastered}）`
    };
    [...elements.studyMode.options].forEach((option) => {
      if (labels[option.value]) option.textContent = labels[option.value];
    });
    elements.studyMode.value = mode;
  }

  const scopeCount = counts[mode] ?? exportable.length;
  elements.startStudy.disabled = scopeCount === 0;
  elements.copyText.disabled = exportable.length === 0;
  elements.downloadCsv.disabled = exportable.length === 0;
  if (!total) {
    elements.exportNote.textContent = '还没有卡片，可以先手动添加一张。';
  } else if (exportable.length < total) {
    elements.exportNote.textContent = `共 ${total} 张卡片，有 ${total - exportable.length} 张还没填完整；导出和复习时会跳过空白卡片。`;
  } else {
    elements.exportNote.textContent = '卡组会自动保存在当前浏览器；可以直接站内复习，也可以导出 Anki 导入包。';
  }
  elements.downloadCsv.textContent = exportable.length ? `导出 Anki 导入包（${exportable.length} 张）↓` : '导出 Anki 导入包 ↓';
}

function addManualCard() {
  const card = {
    id: makeId('manual'),
    type: 'qa',
    question: '',
    answer: '',
    source: '手动添加',
    known: false,
    word: '',
    meaning: '',
    phonetic: '',
    example: '',
    reviews: [],
    schedule: normalizeSchedule(null, { known: false }, new Date())
  };
  state.cards.push(card);
  state.filter = 'all';
  state.resultOpen = true;
  state.resultMessage = '已添加一张空白卡片，请填写正面问题和背面答案。';
  renderResults();
  requestSave();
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
    if (card.type === 'vocab') card.word = event.target.value;
    autoSizeField(event.target);
  } else if (event.target.classList.contains('card-answer')) {
    card.answer = event.target.value;
    if (card.type === 'vocab') card.meaning = event.target.value;
    autoSizeField(event.target);
  } else if (event.target.classList.contains('card-phonetic')) {
    card.phonetic = event.target.value;
  } else if (event.target.classList.contains('card-example')) {
    card.example = event.target.value;
    autoSizeField(event.target);
  }
  updateExportControls();
  requestSave();
}

function handleCardChange(event) {
  const cardElement = event.target.closest('.flashcard');
  if (!cardElement) return;
  const card = state.cards.find((item) => item.id === cardElement.dataset.cardId);
  if (!card) return;
  if (event.target.classList.contains('card-type')) {
    card.type = ZhikaCards.normalizeCardType ? ZhikaCards.normalizeCardType(event.target.value) : (event.target.value === 'cloze' ? 'cloze' : 'qa');
    if (card.type === 'vocab') {
      card.word = card.word || card.question;
      card.meaning = card.meaning || card.answer;
    }
    if (card.type === 'cloze' && !/_{2,}|（\s*）|\(\s*\)/.test(card.question)) {
      showToast('已切换为填空卡，请在正面用 ____ 标出要挖空的词');
    }
    renderResults();
    requestSave();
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
    const schedule = normalizeSchedule(card.schedule, card, new Date());
    schedule.lastReviewed = new Date().toISOString();
    if (card.known) {
      schedule.lastResult = 'good';
      schedule.interval = Math.max(3, schedule.interval || 0);
      schedule.repetitions = Math.max(2, schedule.repetitions || 0);
      schedule.due = dateKey(addDays(new Date(), schedule.interval));
      schedule.ease = Math.max(2.5, schedule.ease || 2.5);
    } else {
      schedule.lastResult = 'again';
      schedule.interval = 0;
      schedule.repetitions = 0;
      schedule.due = dateKey(new Date());
    }
    card.schedule = schedule;
    renderResults();
    requestSave();
    showToast(card.known ? '已标记为掌握，并安排到 3 天后复习' : '已改为未掌握，今天会再次出现');
  } else if (button.dataset.action === 'delete') {
    state.cards.splice(index, 1);
    state.resultMessage = '卡片已删除，剩余内容仍可继续修改和导出。';
    renderResults();
    requestSave();
    showToast('已删除这张卡片');
  }
}

function isWordListFile(file) {
  const extension = String(file?.name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  return ['csv', 'tsv', 'xlsx', 'xls'].includes(extension);
}

function formatColumnMap(columns) {
  if (!columns) return '未识别';
  const names = { word: '单词', meaning: '释义', phonetic: '音标', example: '例句' };
  const parts = [];
  Object.entries(names).forEach(([key, label]) => {
    if (columns[key] != null) parts.push(`${label}=第${columns[key] + 1}列`);
  });
  return parts.join('，') || '未识别';
}

function openImportPreview(pending) {
  state.pendingImport = pending;
  elements.importPreviewMeta.textContent = pending.meta;
  elements.importPreviewText.textContent = pending.previewText || '（没有可预览的文本）';
  elements.importPreviewConfirm.textContent = pending.cards.length
    ? (pending.text ? '导入单词卡并放入文字' : `导入 ${pending.cards.length} 张单词卡`)
    : '确认放入文本框';
  elements.importPreviewOverlay.hidden = false;
  document.body.style.overflow = 'hidden';
  elements.importPreviewConfirm.focus({ preventScroll: true });
}

function closeImportPreview() {
  elements.importPreviewOverlay.hidden = true;
  document.body.style.overflow = '';
  state.pendingImport = null;
}

function confirmImportPreview() {
  const pending = state.pendingImport;
  if (!pending) return;
  if (pending.cards.length) {
    if (pending.text) elements.sourceText.value = pending.text;
    else elements.sourceText.value = '';
    updateCharCount();
    setError('');
    replaceCards(pending.cards, `已导入 ${pending.cards.length} 张单词卡${pending.text ? '，并放入 ' + pending.textFiles + ' 份文字资料' : ''}。请检查单词、释义、音标和例句。`);
    elements.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(`已导入 ${pending.cards.length} 张单词卡`);
  } else if (pending.text) {
    elements.sourceText.value = pending.text;
    updateCharCount();
    setError('');
    requestSave();
    showToast('文字已放入文本框，确认无误后点“生成复习卡片”');
    elements.sourceText.focus();
    elements.sourceText.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  closeImportPreview();
}

async function handleFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  const accepted = files.slice(0, 3);
  const skipped = files.length > 3;
  elements.fileStatus.hidden = false;
  elements.fileStatus.classList.remove('is-error');
  elements.fileStatus.textContent = `正在本机读取并识别编码，请稍候……`;
  elements.dropZone.setAttribute('aria-busy', 'true');

  const wordCards = [];
  const textParts = [];
  const metaParts = [];
  const previewBlocks = [];
  const errors = [];
  let textFiles = 0;
  let wordFiles = 0;

  for (const file of accepted) {
    try {
      if (isWordListFile(file)) {
        const parsed = await parseWordListFile(file);
        if (!parsed.cards.length) throw new Error('没有识别出“单词 + 释义”两列。请保留表头，或保证第 1 列是单词、第 2 列是释义。');
        wordFiles += 1;
        wordCards.push(...parsed.cards);
        metaParts.push(`${file.name}：${parsed.kind}，${parsed.encoding}，识别 ${parsed.cards.length} 条`);
        const previewLines = parsed.preview.map((row) => `${row.word} | ${row.meaning}${row.phonetic ? ' | ' + row.phonetic : ''}${row.example ? ' | ' + row.example : ''}`);
        previewBlocks.push(`[词表] ${file.name}\n列映射：${formatColumnMap(parsed.columns)}\n${previewLines.join('\n')}`);
      } else {
        const result = await extractDocument(file);
        const encoding = result.encoding || (result.kind === 'PDF' ? 'PDF 文本层' : '已提取文字');
        const vocabulary = parseWordListText(result.text, `文本词表 · ${file.name}`);
        if (vocabulary.cards.length && vocabulary.coverage >= 0.65) {
          wordFiles += 1;
          wordCards.push(...vocabulary.cards);
          metaParts.push(`${file.name}：${result.kind}，${encoding}，识别为英语词表，共 ${vocabulary.cards.length} 条 → 单词卡`);
          const previewLines = vocabulary.preview.map((row) => `${row.word} | ${row.meaning}${row.phonetic ? ' | ' + row.phonetic : ''}`);
          previewBlocks.push(`[词表] ${file.name}\n识别方式：英语词条（单词 / 音标 / 词性 / 释义）\n${previewLines.join('\n')}`);
          continue;
        }
        textFiles += 1;
        textParts.push(result.text);
        const localPreview = ZhikaCards.generateLocalCards(result.text, { maxCards: 60 });
        const previewHint = localPreview.length ? `，可生成本地草稿约 ${localPreview.length} 张` : '，需要补充完整句子或使用 AI 精制';
        metaParts.push(`${file.name}：${result.kind}${result.pageCount ? '，' + result.pageCount + ' 页' : ''}，${encoding}，约 ${compactLength(result.text).toLocaleString('zh-CN')} 字${previewHint}`);
        const preview = result.text.slice(0, 1800) + (result.text.length > 1800 ? '\n…' : '');
        previewBlocks.push(`[文本] ${file.name}\n${preview}`);
      }
    } catch (error) {
      errors.push(`${file.name}：${error.message}`);
    }
  }

  elements.dropZone.removeAttribute('aria-busy');
  elements.sourceFile.value = '';

  if (!wordCards.length && !textParts.length) {
    elements.fileStatus.classList.add('is-error');
    elements.fileStatus.textContent = `没有读取成功：${errors.join('；')}`;
    showToast('文件没有读取成功');
    return;
  }

  const text = textParts.join('\n\n');
  const meta = `${metaParts.join('；')}${skipped ? '；一次最多读取 3 个文件，其余已忽略' : ''}${errors.length ? '；失败：' + errors.join('；') : ''}`;
  const previewText = previewBlocks.join('\n\n────────────────\n\n') + (errors.length ? '\n\n[读取失败]\n' + errors.join('\n') : '');
  elements.fileStatus.classList.toggle('is-error', errors.length > 0);
  elements.fileStatus.textContent = `预览待确认：${meta}`;
  openImportPreview({ cards: wordCards, text, previewText, meta, textFiles, wordFiles });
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
  if (card.type === 'vocab') {
    const word = document.createElement('span');
    word.textContent = card.word || card.question;
    elements.studyQuestion.append(word);
    if (card.phonetic) {
      const phonetic = document.createElement('small');
      phonetic.className = 'study-phonetic';
      phonetic.textContent = card.phonetic;
      elements.studyQuestion.append(phonetic);
    }
    return;
  }
  elements.studyQuestion.textContent = card.question;
}

function openStudyWithPool(pool, mode) {
  const queue = shuffle(pool);
  if (!queue.length) {
    showToast('没有可复习的卡片。可以切换“复习范围”或添加新卡片');
    return;
  }
  state.study = { queue, index: 0, revealed: false, results: [], mode: mode || state.studyMode || 'due' };
  elements.studyOverlay.hidden = false;
  document.body.style.overflow = 'hidden';
  elements.studyStage.hidden = false;
  elements.studyComplete.hidden = true;
  renderStudy();
}

function startStudy() {
  const mode = elements.studyMode?.value || state.studyMode || 'due';
  state.studyMode = mode;
  const pool = cardsForMode(validCards(), mode, new Date());
  if (!pool.length) {
    const messages = {
      due: '今天没有到期卡片。可以切换为“考试突击”或“只复习未掌握”。',
      wrong: '目前没有标记为“还没记住”的错题。',
      cram: '还没有可复习的完整卡片。',
      unmastered: '所有卡片都已经掌握，没有未掌握卡片。'
    };
    showToast(messages[mode] || '没有可复习的卡片');
    return;
  }
  openStudyWithPool(pool, mode);
}

function renderStudy() {
  if (!state.study) return;
  const { queue, index, mode } = state.study;
  if (index >= queue.length) {
    const remembered = state.study.results.filter(Boolean).length;
    const total = state.study.results.length;
    elements.studyProgress.textContent = `${total} / ${total}`;
    elements.studyProgressFill.style.width = '100%';
    elements.studyStage.hidden = true;
    elements.studyComplete.hidden = false;
    const modeLabel = { due: '今日到期', wrong: '错题复习', cram: '考试突击', unmastered: '未掌握复习' }[mode] || '复习';
    elements.studySummary.textContent = `${modeLabel}完成：本轮 ${total} 张，记住了 ${remembered} 张，还需巩固 ${total - remembered} 张。`;
    const unmastered = state.cards.filter((card) => !card.known).length;
    elements.studyAgainUnmastered.disabled = unmastered === 0;
    elements.studyAgainUnmastered.textContent = unmastered ? `再复习未掌握（${unmastered}）` : '没有未掌握卡片';
    persistDeckNow();
    elements.studyFinish.focus({ preventScroll: true });
    return;
  }

  const card = queue[index];
  elements.studyStage.hidden = false;
  elements.studyComplete.hidden = true;
  elements.studyProgress.textContent = `${index + 1} / ${queue.length}`;
  elements.studyProgressFill.style.width = `${(index / queue.length) * 100}%`;
  elements.studyStage.classList.toggle('is-cloze', card.type === 'cloze');
  elements.studyStage.classList.toggle('is-vocab', card.type === 'vocab');
  elements.studyStage.classList.toggle('is-definition', card.type === 'definition');
  elements.studyType.textContent = cardTypeLabel(card.type);
  const sourceText = card.type === 'vocab' && card.phonetic ? `${card.phonetic} · ${card.source}` : card.source;
  elements.studySource.textContent = sourceText.length > 52 ? `${sourceText.slice(0, 52)}…` : sourceText;
  const shouldShowSpeak = card.type === 'vocab' || /^[A-Za-z][A-Za-z\s'-]*$/.test(String(card.word || card.question).trim());
  elements.studySpeak.hidden = !shouldShowSpeak;
  elements.studyAnswer.textContent = card.type === 'vocab' && card.example ? `${card.answer}\n例：${card.example}` : card.answer;
  elements.studySourceFull.textContent = `原文依据：${card.source}`;
  elements.studyAnswerWrap.hidden = true;
  elements.studyReveal.hidden = false;
  elements.studySwipeHint.hidden = false;
  elements.studySwipeHint.textContent = '点卡片翻面 · 会了右滑，不会左滑';
  renderStudyQuestion(card);
  state.study.revealed = false;
  elements.studyReveal.focus({ preventScroll: true });
}

function revealStudyAnswer() {
  if (!state.study || state.study.revealed || state.study.index >= state.study.queue.length) return;
  state.study.revealed = true;
  elements.studyAnswerWrap.hidden = false;
  elements.studyReveal.hidden = true;
  elements.studySwipeHint.textContent = '左滑：还没记住 · 右滑：记住了 · 也可以点下方按钮';
  elements.studyKnown.focus({ preventScroll: true });
}

function rateStudyCard(remembered) {
  if (!state.study || !state.study.revealed) return;
  const card = state.study.queue[state.study.index];
  const graded = gradeCard(card, remembered, new Date(), { mode: state.study.mode });
  card.schedule = graded.schedule;
  card.reviews = graded.reviews;
  card.known = Boolean(remembered);
  state.study.results.push(Boolean(remembered));
  state.study.index += 1;
  state.study.revealed = false;
  renderResults();
  renderStudy();
  requestSave();
}

function closeStudy() {
  elements.studyOverlay.hidden = true;
  document.body.style.overflow = '';
  state.study = null;
  persistDeckNow();
  renderResults();
  if (!elements.startStudy.disabled) elements.startStudy.focus({ preventScroll: true });
}

function retryUnmastered() {
  const pool = validCards().filter((card) => !card.known);
  if (!pool.length) {
    showToast('所有卡片都已经掌握，没有需要重刷的卡片了');
    return;
  }
  openStudyWithPool(pool, 'unmastered');
}

function speakStudyCard() {
  if (!state.study) return;
  const card = state.study.queue[state.study.index];
  const text = String(card?.word || card?.question || '').trim();
  if (!text) return;
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    showToast('当前浏览器不支持朗读，请换用 Chrome、Edge 或 Safari 试试');
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = /[A-Za-z]/.test(text) ? 'en-US' : 'zh-CN';
  utterance.rate = 0.9;
  window.speechSynthesis.speak(utterance);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function downloadCsv() {
  const exportable = validCards();
  if (!exportable.length) {
    showToast('还没有填完整的卡片可以导出');
    return;
  }
  const bytes = buildAnkiPackageZip(exportable);
  const blob = new Blob([bytes], { type: 'application/zip' });
  downloadBlob(blob, `知卡_Anki导入包_${dateStamp()}.zip`);
  state.resultMessage = `已导出 Anki 导入包（${exportable.length} 张）。解压后按“导入说明.txt”操作；普通复习直接留在站内即可。`;
  renderResults();
  showToast(`已导出 Anki 导入包（${exportable.length} 张）`);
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

function exportBackupFile() {
  if (!state.cards.length && !elements.sourceText.value.trim()) {
    showToast('当前没有可备份的卡组内容');
    return;
  }
  const json = createBackup(currentDeckSnapshot());
  downloadBlob(new Blob([json], { type: 'application/json;charset=utf-8' }), `知卡_卡组备份_${dateStamp()}.json`);
  showToast(`已导出备份（${state.cards.length} 张卡片）`);
}

async function handleBackupFile(file) {
  if (!file) return;
  try {
    const deck = parseBackup(await file.text());
    state.cards = normalizeCardsForState(deck.cards);
    state.filter = deck.filter || 'all';
    state.studyMode = deck.studyMode || 'due';
    elements.sourceText.value = deck.sourceText || '';
    if (elements.studyMode) elements.studyMode.value = state.studyMode;
    state.resultOpen = state.cards.length > 0;
    state.resultMessage = state.cards.length
      ? `已从备份恢复 ${state.cards.length} 张卡片，复习记录也已恢复。`
      : '备份里没有卡片，已恢复文字内容。';
    updateCharCount();
    renderResults();
    await persistDeckNow();
    showToast(`已恢复备份（${state.cards.length} 张卡片）`);
    if (state.cards.length) elements.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    showToast(`备份导入失败：${error.message}`);
  } finally {
    elements.backupFile.value = '';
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
  const rawCards = ZhikaCards.parseAiCardsResponse(raw, Number(elements.maxCards.value) || 48);
  if (!rawCards.length) {
    setAiStatus(elements.manualAiStatus, '没有解析到有效卡片。请确认 AI 返回的是包含 question 和 answer 的 JSON 数组。', true);
    return;
  }
  const verification = ZhikaCards.validateAiCards(rawCards, elements.sourceText.value.trim());
  const cards = verification.cards;
  if (!cards.length) {
    const reasons = [...new Set(verification.rejected.map((item) => item.reason))].slice(0, 2).join('、');
    setAiStatus(elements.manualAiStatus, `AI 返回了 ${rawCards.length} 张卡，但原文核对都没有通过${reasons ? '（' + reasons + '）' : ''}。请让 AI 只摘录原文原句、不要改写出处后重试。`, true);
    return;
  }
  if (!confirmReplaceForAi('导入 AI 结果')) return;
  const intercepted = verification.rejected.length
    ? `另有 ${verification.rejected.length} 张因答案或出处无法在原文中核对、或填空格式不合规，已自动拦截。`
    : '';
  replaceCards(cards, `已导入 ${cards.length} 张通过原文核对规则的 AI 草稿。${intercepted}机器核对不能代替理解，数字、否定词和专有名词仍请逐条确认。`);
  elements.aiPanel.open = false;
  setAiStatus(elements.manualAiStatus, `已导入 ${cards.length} 张通过原文核对的卡片。`, false);
  elements.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showToast(`已通过原文核对并导入 ${cards.length} 张卡片`);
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
    const rawCards = ZhikaCards.parseAiCardsResponse(content, Number(elements.maxCards.value) || 48);
    if (!rawCards.length) {
      throw new Error('AI 有返回内容，但没有解析到有效卡片。请检查模型是否按 JSON 数组输出，或改用左侧手动粘贴方式。');
    }
    const verification = ZhikaCards.validateAiCards(rawCards, text);
    const cards = verification.cards;
    if (!cards.length) {
      const reasons = [...new Set(verification.rejected.map((item) => item.reason))].slice(0, 2).join('、');
      throw new Error(`AI 返回了 ${rawCards.length} 张卡，但原文核对都没有通过${reasons ? '（' + reasons + '）' : ''}。请换用更严格的模型重试，或改用左侧复制提示词方式。`);
    }
    if (!confirmReplaceForAi('使用 API 结果')) {
      setAiStatus(elements.apiAiStatus, `AI 已生成并通过原文核对 ${cards.length} 张卡片，但你没有替换当前内容。`, false);
      return;
    }
    const intercepted = verification.rejected.length
      ? `另有 ${verification.rejected.length} 张因答案或出处无法在原文中核对、或填空格式不合规，已自动拦截。`
      : '';
    replaceCards(cards, `已用 AI 生成 ${cards.length} 张通过原文核对规则的草稿。${intercepted}机器核对不能代替理解，数字、否定词和专有名词仍请逐条确认。`);
    elements.aiPanel.open = false;
    setAiStatus(elements.apiAiStatus, `已生成并通过原文核对，导入 ${cards.length} 张卡片。`, false);
    elements.resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(`已通过原文核对并导入 ${cards.length} 张卡片`);
  } catch (error) {
    const message = error.name === 'AbortError'
      ? '请求超过 75 秒还没有返回，已停止等待。可以稍后重试，或改用左侧复制提示词。'
      : /^接口返回|^AI 有返回|^AI 已生成|^AI 返回了/.test(error.message)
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
  requestSave();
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
if (elements.studyMode) {
  elements.studyMode.value = state.studyMode;
  elements.studyMode.addEventListener('change', () => {
    state.studyMode = elements.studyMode.value;
    renderResults();
    requestSave();
  });
}
elements.addCard.addEventListener('click', addManualCard);
elements.emptyAddCard.addEventListener('click', addManualCard);
elements.cardGrid.addEventListener('input', handleCardInput);
elements.cardGrid.addEventListener('change', handleCardChange);
elements.cardGrid.addEventListener('click', handleCardClick);
elements.startStudy.addEventListener('click', startStudy);
elements.copyText.addEventListener('click', copyQaText);
elements.downloadCsv.addEventListener('click', downloadCsv);
elements.exportBackup.addEventListener('click', exportBackupFile);
elements.importBackup.addEventListener('click', () => elements.backupFile.click());
elements.backupFile.addEventListener('change', (event) => handleBackupFile(event.target.files?.[0]));
elements.importPreviewConfirm.addEventListener('click', confirmImportPreview);
elements.importPreviewCancel.addEventListener('click', closeImportPreview);
elements.importPreviewCancelX.addEventListener('click', closeImportPreview);
elements.importPreviewCopy.addEventListener('click', async () => {
  const pending = state.pendingImport;
  if (!pending) return;
  try {
    await copyText(pending.previewText || pending.text || '');
    showToast('预览原文已复制，可用于反馈识别问题');
  } catch {
    showToast('浏览器没有允许复制，请手动选中预览文字');
  }
});
elements.importPreviewOverlay.addEventListener('click', (event) => {
  if (event.target === elements.importPreviewOverlay) closeImportPreview();
});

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
elements.studySpeak.addEventListener('click', speakStudyCard);
elements.studyStage.addEventListener('click', (event) => {
  if (!state.study || state.study.revealed) return;
  if (event.target.closest('button, a, input, textarea, select')) return;
  revealStudyAnswer();
});
let studySwipeStart = null;
elements.studyStage.addEventListener('pointerdown', (event) => {
  if (event.target.closest('button, a, input, textarea, select')) return;
  studySwipeStart = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
});
elements.studyStage.addEventListener('pointerup', (event) => {
  if (!studySwipeStart || event.pointerId !== studySwipeStart.pointerId) return;
  const dx = event.clientX - studySwipeStart.x;
  const dy = event.clientY - studySwipeStart.y;
  studySwipeStart = null;
  if (!state.study || !state.study.revealed) return;
  if (Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.15) {
    rateStudyCard(dx > 0);
  }
});
elements.studyStage.addEventListener('pointercancel', () => { studySwipeStart = null; });

document.addEventListener('keydown', (event) => {
  if (!elements.importPreviewOverlay.hidden) {
    if (event.key === 'Escape') { event.preventDefault(); closeImportPreview(); }
    return;
  }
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

if (elements.studyMode) elements.studyMode.value = state.studyMode;
updateCharCount();
renderResults();
hydrateDeck();
