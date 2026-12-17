const DB_NAME = 'zhika-local';
const DB_VERSION = 1;
const STORE_NAME = 'decks';
const CURRENT_DECK_ID = 'current';
const FALLBACK_KEY = 'zhika-current-deck-v1';

function hasIndexedDb() {
  return typeof indexedDB !== 'undefined';
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) { reject(new Error('IndexedDB 不可用')); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB 打开失败'));
  });
}

async function idbGet(id) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('读取本地卡组失败'));
    });
  } finally {
    db.close();
  }
}

async function idbPut(value) {
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('保存本地卡组失败'));
      tx.onabort = () => reject(tx.error || new Error('保存本地卡组被中止'));
    });
  } finally {
    db.close();
  }
}

async function idbDelete(id) {
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('清除本地卡组失败'));
    });
  } finally {
    db.close();
  }
}

function fallbackLoad() {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function fallbackSave(value) {
  try { localStorage.setItem(FALLBACK_KEY, JSON.stringify(value)); } catch {}
}

export function normalizeDeck(input) {
  const source = input && typeof input === 'object' ? input : {};
  return {
    id: CURRENT_DECK_ID,
    format: 'zhika-current-deck',
    version: 1,
    name: typeof source.name === 'string' && source.name.trim() ? source.name.trim().slice(0, 80) : '未命名卡组',
    sourceText: typeof source.sourceText === 'string' ? source.sourceText : '',
    cards: Array.isArray(source.cards) ? source.cards : [],
    filter: typeof source.filter === 'string' ? source.filter : 'all',
    studyMode: typeof source.studyMode === 'string' ? source.studyMode : 'due',
    createdAt: source.createdAt || new Date().toISOString(),
    updatedAt: source.updatedAt || new Date().toISOString()
  };
}

export async function loadCurrentDeck() {
  let deck = null;
  try { deck = await idbGet(CURRENT_DECK_ID); } catch { deck = null; }
  if (!deck) deck = fallbackLoad();
  if (!deck) return null;
  return normalizeDeck(deck);
}

export async function saveCurrentDeck(deck) {
  const normalized = normalizeDeck({ ...deck, id: CURRENT_DECK_ID, updatedAt: new Date().toISOString() });
  fallbackSave(normalized);
  try { await idbPut(normalized); } catch {}
  return normalized;
}

export async function clearCurrentDeck() {
  try { localStorage.removeItem(FALLBACK_KEY); } catch {}
  try { await idbDelete(CURRENT_DECK_ID); } catch {}
}

export function createBackup(deck) {
  return JSON.stringify({
    format: 'zhika-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    deck: normalizeDeck(deck)
  }, null, 2);
}

export function parseBackup(raw) {
  let parsed;
  try { parsed = JSON.parse(String(raw || '')); } catch { throw new Error('备份文件不是有效的 JSON。'); }
  const deckSource = parsed?.format === 'zhika-backup' ? parsed.deck : parsed?.deck || parsed;
  if (!deckSource || !Array.isArray(deckSource.cards)) throw new Error('备份文件里没有找到卡组数据。');
  return normalizeDeck(deckSource);
}
