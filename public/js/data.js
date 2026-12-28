// 게임 규칙 데이터. 추천 기준을 바꾸고 싶으면 이 파일만 고치면 됩니다.

export const STATS = [
  { id: 'STR', job: '전사 계열' },
  { id: 'DEX', job: '궁수·해적' },
  { id: 'INT', job: '마법사 계열' },
  { id: 'LUK', job: '도적 계열' },
];

export const GRADES = ['노말', '레어', '에픽', '유니크', '레전드리', '미스틱'];
// 스타포스 단계가 모자라 아직 열리지 않은 칸. 추천 순위에서 제외됩니다.
export const LOCKED = '미개방';

// [일반 점수, 이탈(노란색) 점수]
export const TIER_POINTS = {
  1: [100, 140],
  2: [70, 100],
  3: [45, 65],
  4: [25, 36],
  5: [12, 18],
};

// tier: 모든 부위에서 같은 공통 옵션의 순위. 없으면 부위별 순위(SLOTS)에서만 점수를 받습니다.
export const OPTIONS = [
  { id: 'STR%', name: 'STR %' },
  { id: 'DEX%', name: 'DEX %' },
  { id: 'INT%', name: 'INT %' },
  { id: 'LUK%', name: 'LUK %' },
  { id: 'atkSpeed', name: '공격 속도', tier: 3 },
  { id: 'maxDmg', name: '최대 데미지 배율', tier: 3 },
  { id: 'critRate', name: '크리티컬 확률', tier: 4 },
  { id: 'minDmg', name: '최소 데미지 배율', tier: 4 },
  { id: 'maxMp', name: '최대 MP', tier: 4 },
  { id: 'dmg', name: '데미지', tier: 5 },
  { id: 'cooldown', name: '스킬 재사용 대기시간 감소' },
  { id: 'finalDmg', name: '최종 데미지' },
  { id: 'targets', name: '기본 공격 대상 수 증가' },
  { id: 'defPen', name: '방어 관통력' },
  { id: 'buffTime', name: '버프 지속시간 증가' },
  { id: 'critDmg', name: '크리티컬 데미지' },
  { id: 'summonTime', name: '동료 소환 지속시간 증가' },
  { id: 'skillLv', name: '모든 스킬 레벨' },
  { id: 'statPerLv', name: '1레벨당 주 스탯' },
  { id: 'statPer4Lv', name: '4레벨당 주 스탯 %' },
  { id: 'skillDmg', name: '스킬 데미지' },
  { id: 'basicDmg', name: '기본 공격 데미지' },
  { id: 'flatStat', name: '스탯 고정 수치 (버림)' },
  { id: 'def', name: '방어력 (버림)' },
  { id: 'etc', name: '그 외 옵션 (버림)' },
];

// first / second: 1·2순위 옵션. 'main%'는 선택한 주 스탯 %.
// minGrade: 이 등급 이상일 때만 1순위 옵션이 점수를 받습니다.
export const SLOTS = [
  { id: '모자', first: 'cooldown', second: 'main%', minGrade: '레전드리' },
  { id: '망토', first: 'finalDmg', second: 'main%' },
  { id: '상의', first: 'targets', second: 'main%', minGrade: '유니크' },
  { id: '견장', first: 'defPen', second: 'main%', minGrade: '유니크' },
  { id: '하의', first: 'finalDmg', second: 'main%' },
  { id: '벨트', first: 'buffTime', second: 'main%', minGrade: '미스틱' },
  { id: '장갑', first: 'critDmg', second: 'main%' },
  { id: '신발', first: 'summonTime', second: 'main%', minGrade: '미스틱' },
  { id: '반지1', first: 'skillLv', second: 'main%' },
  { id: '반지2', first: 'main%', second: 'basicDmg' },
  { id: '목걸이1', first: 'skillLv', second: 'main%' },
  { id: '목걸이2', first: 'finalDmg', second: 'main%' },
  { id: '눈장식', first: 'statPerLv', second: 'main%' },
  { id: '얼굴장식', first: 'finalDmg', second: 'main%' },
  { id: '귀걸이', first: 'skillDmg', second: 'main%' },
  { id: '성배', first: 'statPer4Lv', second: 'main%' },
];

export const optionById = Object.fromEntries(OPTIONS.map((o) => [o.id, o]));
export const slotById = Object.fromEntries(SLOTS.map((s) => [s.id, s]));
