import { GRADES, OPTIONS, SLOTS, TIER_POINTS, optionById, slotById } from './data.js';

const resolve = (id, stat) => (id === 'main%' ? `${stat}%` : id);

/** 옵션 한 줄의 순위(1~5). 0이면 버리는 옵션. */
export function lineTier(slotId, grade, optionId, stat) {
  const slot = slotById[slotId];
  if (!slot || !optionId) return 0;
  if (optionId === resolve(slot.first, stat)) {
    const ok = !slot.minGrade || GRADES.indexOf(grade) >= GRADES.indexOf(slot.minGrade);
    return ok ? 1 : 0;
  }
  if (optionId === resolve(slot.second, stat)) return 2;
  return optionById[optionId]?.tier ?? 0;
}

/** panel = { grade, lines: [{ option, off }] }, off = 이탈(노란색) */
export function scorePanel(slotId, panel, stat) {
  const lines = panel.lines.map(({ option, off }) => {
    const tier = lineTier(slotId, panel.grade, option, stat);
    return { option, off, tier, points: tier ? TIER_POINTS[tier][off ? 1 : 0] : 0 };
  });
  return { lines, total: lines.reduce((sum, l) => sum + l.points, 0) };
}

export const isPanelReady = (panel) => Boolean(panel.grade) && panel.lines.every((l) => l.option);

/** 점수가 낮은 부위부터. 입력이 덜 된 장비는 순위에서 뺍니다. */
export function rank(items, kind, stat) {
  const order = (id) => SLOTS.findIndex((s) => s.id === id);
  return items
    .filter((it) => it.slot && isPanelReady(it[kind]))
    .map((it) => ({ item: it, panel: it[kind], ...scorePanel(it.slot, it[kind], stat) }))
    .sort((a, b) => a.total - b.total || order(a.item.slot) - order(b.item.slot));
}

export const targetOption = (slotId, stat) => resolve(slotById[slotId].first, stat);
export const isKnownOption = (id) => OPTIONS.some((o) => o.id === id);
