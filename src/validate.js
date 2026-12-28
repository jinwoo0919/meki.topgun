import { GRADES, LOCKED, STATS, optionById, slotById } from '../public/js/data.js';

const has = (obj, key) => typeof key === 'string' && Object.hasOwn(obj, key);

function panel(p) {
  if (!p || !Array.isArray(p.lines) || p.lines.length !== 3) return null;
  return {
    grade: [...GRADES, LOCKED].includes(p.grade) ? p.grade : null,
    lines: p.lines.map((l) => ({ option: has(optionById, l?.option) ? l.option : null, off: l?.off === true })),
  };
}

/** 아는 필드와 값만 골라 저장용으로 다시 만듭니다. 형식이 아예 다르면 null. */
export function validateData(body) {
  if (!Array.isArray(body?.items) || body.items.length > 60) return null;
  const items = [];
  for (const it of body.items) {
    const pot = panel(it?.pot);
    const add = panel(it?.add);
    if (!pot || !add) return null;
    items.push({ slot: has(slotById, it.slot) ? it.slot : null, memo: String(it.memo ?? '').slice(0, 30), pot, add });
  }
  return { stat: STATS.some((s) => s.id === body.stat) ? body.stat : null, items };
}
