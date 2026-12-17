function pad(value) { return String(value).padStart(2, '0'); }

export function startOfDay(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

export function dateKey(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

export function addDays(date, days) {
  const result = startOfDay(date);
  result.setDate(result.getDate() + Number(days || 0));
  return result;
}

export function createSchedule(now = new Date()) {
  return {
    due: dateKey(now),
    interval: 0,
    ease: 2.5,
    repetitions: 0,
    lapses: 0,
    lastReviewed: null,
    lastResult: null
  };
}

export function normalizeSchedule(schedule, card, now = new Date()) {
  const base = createSchedule(now);
  if (!schedule || typeof schedule !== 'object') {
    if (card?.known && card?.lastReviewed) return { ...base, due: dateKey(addDays(card.lastReviewed, 3)), interval: 3, repetitions: 2, ease: 2.5 };
    return base;
  }
  return {
    due: /^\d{4}-\d{2}-\d{2}$/.test(schedule.due || '') ? schedule.due : base.due,
    interval: Math.max(0, Number(schedule.interval) || 0),
    ease: Math.min(3.2, Math.max(1.3, Number(schedule.ease) || 2.5)),
    repetitions: Math.max(0, Number(schedule.repetitions) || 0),
    lapses: Math.max(0, Number(schedule.lapses) || 0),
    lastReviewed: schedule.lastReviewed || null,
    lastResult: schedule.lastResult === 'again' || schedule.lastResult === 'good' ? schedule.lastResult : null
  };
}

export function gradeCard(card, remembered, now = new Date(), options = {}) {
  const current = normalizeSchedule(card?.schedule, card, now);
  let interval;
  let ease;
  let repetitions;
  let lapses;
  if (remembered) {
    repetitions = current.repetitions + 1;
    if (repetitions === 1) interval = 1;
    else if (repetitions === 2) interval = 3;
    else interval = Math.max(4, Math.round(Math.max(1, current.interval) * current.ease));
    ease = Math.min(3.2, Math.max(1.3, current.ease + 0.08));
    lapses = current.lapses;
  } else {
    repetitions = 0;
    interval = 0;
    ease = Math.min(3.2, Math.max(1.3, current.ease - 0.2));
    lapses = current.lapses + 1;
  }
  const dueDate = remembered ? addDays(now, interval) : startOfDay(now);
  const review = {
    at: new Date(now).toISOString(),
    remembered: Boolean(remembered),
    mode: options.mode || 'due'
  };
  const reviews = [...(Array.isArray(card?.reviews) ? card.reviews : []), review].slice(-200);
  const schedule = {
    due: dateKey(dueDate),
    interval,
    ease: Number(ease.toFixed(2)),
    repetitions,
    lapses,
    lastReviewed: review.at,
    lastResult: remembered ? 'good' : 'again'
  };
  return { schedule, reviews };
}

export function isDue(card, now = new Date()) {
  const schedule = normalizeSchedule(card?.schedule, card, now);
  return schedule.due <= dateKey(now);
}

export function isWrong(card) {
  return card?.schedule?.lastResult === 'again';
}

export function cardsForMode(cards, mode, now = new Date()) {
  const valid = (Array.isArray(cards) ? cards : []).filter((card) => card && String(card.question || '').trim() && String(card.answer || '').trim());
  if (mode === 'wrong') return valid.filter(isWrong);
  if (mode === 'cram') return valid;
  if (mode === 'unmastered') return valid.filter((card) => !card.known);
  return valid.filter((card) => isDue(card, now));
}

export function modeCounts(cards, now = new Date()) {
  return {
    due: cardsForMode(cards, 'due', now).length,
    wrong: cardsForMode(cards, 'wrong', now).length,
    cram: cardsForMode(cards, 'cram', now).length,
    unmastered: cardsForMode(cards, 'unmastered', now).length
  };
}
