import test from 'node:test';
import assert from 'node:assert/strict';
import { rank, scorePanel } from '../public/js/score.js';
import { guessSlot, matchGrade, matchOption, slotFromName } from '../public/js/parse.js';
import { validateData } from '../src/validate.js';

const panel = (grade, ...lines) => ({
  grade, lines: lines.map((l) => (Array.isArray(l) ? { option: l[0], off: true } : { option: l, off: false })),
});
const total = (slot, p, stat = 'DEX') => scorePanel(slot, p, stat).total;

// 기존 사이트의 예시 장비 3개가 보여주는 점수와 같아야 합니다.
test('예시 장비 점수', () => {
  assert.equal(total('귀걸이', panel('미스틱', 'def', 'flatStat', 'maxMp')), 25);
  assert.equal(total('귀걸이', panel('에픽', 'maxMp', 'skillDmg', 'DEX%')), 195);
  assert.equal(total('성배', panel('레전드리', 'DEX%', 'statPer4Lv', 'def')), 170);
  assert.equal(total('성배', panel('미스틱', ['statPer4Lv'], 'INT%', 'maxMp')), 165);
  assert.equal(total('견장', panel('미스틱', ['defPen'], 'minDmg', 'atkSpeed')), 210);
  assert.equal(total('견장', panel('레전드리', 'DEX%', 'DEX%', 'defPen')), 240);
});

test('등급 조건에 못 미치면 1순위 옵션은 0점', () => {
  assert.equal(total('모자', panel('유니크', 'cooldown', 'etc', 'etc')), 0);
  assert.equal(total('모자', panel('레전드리', 'cooldown', 'etc', 'etc')), 100);
  assert.equal(total('벨트', panel('레전드리', 'buffTime', 'etc', 'etc')), 0);
  assert.equal(total('상의', panel('유니크', 'targets', 'etc', 'etc')), 100);
});

test('반지2는 주 스탯 %가 1순위, 기본 공격 데미지가 2순위', () => {
  assert.equal(total('반지2', panel('에픽', 'DEX%', 'basicDmg', 'etc')), 170);
});

test('낮은 점수부터, 입력이 덜 됐거나 미개방이면 제외', () => {
  const full = panel('에픽', 'dmg', 'etc', 'etc');
  const items = [
    { slot: '망토', pot: panel('에픽', 'finalDmg', 'etc', 'etc') },
    { slot: '하의', pot: full },
    { slot: '장갑', pot: panel('에픽', 'dmg', null, 'etc') },
    { slot: null, pot: full },
    { slot: '신발', pot: panel('미개방', null, null, null) },
  ];
  assert.deepEqual(rank(items, 'pot', 'STR').map((r) => r.item.slot), ['하의', '망토']);
});

test('옵션 이름 인식', () => {
  assert.equal(matchOption('INT', '600'), 'flatStat');
  assert.equal(matchOption('INT', '12%'), 'INT%');
  assert.equal(matchOption('INT', ''), null);
  assert.equal(matchOption('스킬 재사용 대 기 시간 감소', '1.5초'), 'cooldown');
  assert.equal(matchOption('최소 대미지 배율', '8%'), 'minDmg');
  assert.equal(matchOption('최대 데미지 배율', '8%'), 'maxDmg');
  assert.equal(matchOption('크리티컬 데미지', '10%'), 'critDmg');
  assert.equal(matchOption('데미지', '8%'), 'dmg');
  assert.equal(matchOption('4레벨당 INT', '1%'), 'statPer4Lv');
  assert.equal(matchOption('장비 슬롯 강화', ''), null);
});

test('등급 인식', () => {
  assert.equal(matchGrade('@ 레 전 드 리'), '레전드리');
  assert.equal(matchGrade('방어력'), null);
});

test('부위 전용 옵션이면 부위를 추정하고, 후보가 여럿이면 비워 둔다', () => {
  assert.equal(guessSlot(panel('유니크', 'atkSpeed', 'critDmg', 'dmg')), '장갑');
  assert.equal(guessSlot(panel('유니크', 'finalDmg', 'atkSpeed', 'dmg')), null);
});

test('저장 데이터는 아는 값만 남긴다', () => {
  const item = { slot: '__proto__', memo: 'x'.repeat(99), evil: 1, pot: panel('에픽', 'dmg', 'constructor', 'etc'), add: panel('?', 'etc', 'etc', 'etc') };
  const [out] = validateData({ stat: 'WIS', items: [item] }).items;
  assert.equal(out.slot, null);
  assert.equal(out.memo.length, 30);
  assert.equal(out.evil, undefined);
  assert.equal(out.pot.lines[1].option, null);
  assert.equal(out.add.grade, null);
  assert.equal(validateData({ items: 'no' }), null);
});

test('장비 이름으로 부위 인식', () => {
  assert.equal(slotFromName('카오스 자 국 의 투구'), '모자');
  assert.equal(slotFromName('네크로 매 지 션 슈트'), '상의');
  assert.equal(slotFromName('데아 시 두스 이어링'), '귀걸이');
  assert.equal(slotFromName('아 쿠 아 틱 레터'), '눈장식');
  assert.equal(slotFromName('실버블라썸 링', 2), '반지2');
  assert.equal(slotFromName('도미네이터 펜던트', 1), '목걸이1');
  assert.equal(slotFromName('도미네이터 펜던트'), null);
  assert.equal(slotFromName(''), null);
});
