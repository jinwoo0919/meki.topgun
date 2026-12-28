// OCR이 읽은 글자 줄을 잠재/에디셔널 옵션으로 바꿉니다. (DOM을 쓰지 않아 Node에서 테스트 가능)
import { GRADES, SLOTS } from './data.js';

const clean = (s) => s.replace(/[^가-힣A-Za-z0-9%.]/g, '');

// 한글을 자모로 풀어 비교하면 '데미지/대미지', '공격/공겨' 같은 한 획 오독에 강합니다.
function jamo(s) {
  let out = '';
  for (const ch of s.toUpperCase()) {
    const c = ch.charCodeAt(0) - 0xac00;
    if (c < 0 || c > 11171) { out += ch; continue; }
    out += String.fromCharCode(0x1100 + Math.floor(c / 588), 0x1161 + Math.floor((c % 588) / 28));
    if (c % 28) out += String.fromCharCode(0x11a7 + (c % 28));
  }
  return out;
}

function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function similarity(a, b) {
  const x = jamo(clean(a));
  const y = jamo(clean(b));
  return x && y ? 1 - distance(x, y) / Math.max(x.length, y.length) : 0;
}

const LABELS = [
  ['공격 속도', 'atkSpeed'], ['최대 데미지 배율', 'maxDmg'], ['최소 데미지 배율', 'minDmg'],
  ['크리티컬 확률', 'critRate'], ['크리티컬 데미지', 'critDmg'], ['최대 MP', 'maxMp'], ['데미지', 'dmg'],
  ['스킬 재사용 대기시간 감소', 'cooldown'], ['스킬 재사용 대기시간', 'cooldown'],
  ['최종 데미지', 'finalDmg'], ['기본 공격 대상 수 증가', 'targets'], ['기본 공격 대상 수', 'targets'],
  ['방어 관통력', 'defPen'], ['방어력', 'def'], ['버프 지속시간 증가', 'buffTime'], ['버프 지속시간', 'buffTime'],
  ['동료 소환 지속시간 증가', 'summonTime'], ['동료 소환 지속시간', 'summonTime'],
  ['모든 스킬 레벨', 'skillLv'], ['스킬 데미지', 'skillDmg'], ['기본 공격 데미지', 'basicDmg'], ['최대 HP', 'etc'],
  ['STR', 'STR'], ['DEX', 'DEX'], ['INT', 'INT'], ['LUK', 'LUK'], ['주 스탯', 'main'],
];

const PER_LEVEL = /([14])?레벨당/;

/** 옵션 이름과 값을 옵션 id로. 확신이 없으면 null. */
export function matchOption(nameText, valueText = '') {
  const name = clean(nameText);
  const percent = /%/.test(nameText + valueText);
  const per = name.match(PER_LEVEL);
  if (per) return (per[1] ? per[1] === '4' : percent) ? 'statPer4Lv' : 'statPerLv';

  let best = [0, null];
  for (const [label, id] of LABELS) {
    const s = similarity(name, label);
    if (s > best[0]) best = [s, id];
  }
  const [score, id] = best;
  if (score < (name.length <= 3 ? 0.6 : 0.7)) return null;
  if (id === 'main') return percent ? null : 'flatStat';
  if (/^(STR|DEX|INT|LUK)$/.test(id)) {
    // 값을 못 읽었으면 %인지 고정 수치인지 알 수 없으므로 사람이 고르게 둡니다.
    if (!/\d/.test(valueText)) return null;
    return percent ? `${id}%` : 'flatStat';
  }
  return id;
}

export function matchGrade(text) {
  const t = clean(text).replace(/[A-Za-z0-9%.]/g, '');
  if (t.length < 2 || t.length > 6) return null;
  let best = [0, null];
  for (const g of GRADES) {
    const s = similarity(t, g);
    if (s > best[0]) best = [s, g];
  }
  return best[0] >= 0.65 ? best[1] : null;
}

export const emptyPanel = () => ({ grade: null, lines: [0, 1, 2].map(() => ({ option: null, off: false })) });

/** 부위 전용 옵션이 보이면 부위를 추정합니다. 후보가 하나일 때만 돌려줍니다. */
export function guessSlot(...panels) {
  for (const { option } of panels.flatMap((p) => p.lines)) {
    if (!option) continue;
    const hits = SLOTS.filter((s) => s.first === option || s.second === option);
    if (hits.length === 1) return hits[0].id;
  }
  return null;
}

// 장비 이름에 들어가는 말 → 부위. 이름 끝부분과 비교하며, 비슷하면 더 긴 말이 이깁니다. ('링'보다 '이어링')
const ITEM_WORDS = {
  모자: '투구 모자 헬름 헬멧 햇 캡 후드 베레 서클렛 크라운 두건',
  망토: '망토 케이프 클록 클로크',
  상의: '상의 슈트 로브 아머 메일 튜닉 코트 셔츠 자켓 재킷 가운 갑옷',
  견장: '숄더 견장 견갑',
  하의: '하의 바지 팬츠 스커트 치마 트라우저',
  벨트: '벨트',
  장갑: '장갑 글러브 글로브 건틀렛',
  신발: '신발 슈즈 부츠',
  반지: '반지 링',
  목걸이: '목걸이 펜던트 네크리스',
  눈장식: '눈장식 아쿠아틱레터 안경',
  얼굴장식: '얼굴장식 응축된힘의결정석',
  귀걸이: '이어링 귀걸이 귀고리',
  성배: '성배',
};

/** 장비 이름으로 부위를 알아냅니다. 반지·목걸이는 목록에서 고른 열(1·2)까지 알아야 정해집니다. */
export function slotFromName(itemName, column = null) {
  const name = clean(itemName);
  let best = [0.74, 0, null];
  for (const [slot, words] of Object.entries(ITEM_WORDS)) {
    for (const word of words.split(' ')) {
      // OCR 오독을 감안해 이름 끝부분을 비교합니다. 한 글자 단어는 정확히 같아야 합니다.
      const score = word.length === 1 ? Number(name.endsWith(word)) : similarity(name.slice(-word.length), word);
      if (score > best[0] || (score === best[0] && word.length > best[1])) best = [score, word.length, slot];
    }
  }
  const slot = best[2];
  if (slot !== '반지' && slot !== '목걸이') return slot;
  return column ? `${slot}${column}` : null;
}
