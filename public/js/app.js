import { GRADES, LOCKED, OPTIONS, SLOTS, STATS, TIER_POINTS, optionById, slotById } from './data.js';
import { isPanelReady, rank, scorePanel, targetOption } from './score.js';
import { emptyPanel } from './parse.js';
import * as account from './account.js';

const $ = (id) => document.getElementById(id);
const KINDS = { pot: '잠재', add: '에디셔널' };
const TABS = [['pot', '잠재'], ['add', '에디셔널'], ['guild', '길드원 비교'], ['history', '이전 기록'], ['rules', '점수 기준표']];
const GUEST_KEY = 'topgun-cube:guest';

const state = { stat: null, items: [], tab: 'pot', chart: 'pot', user: null, shared: false, records: [], save: '' };
const guild = { slot: SLOTS[0].id, kind: 'pot', members: null, error: '' };
let editing = null; // 수정 창에 열린 장비
let nextUid = 1;

/** 문자열은 항상 텍스트로 넣어 메모·아이디에 태그가 있어도 안전합니다. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const gradeTag = (grade) => (grade ? h('span', { className: `grade g-${grade}` }, grade) : null);
const optionName = (id) => optionById[id]?.name ?? '미입력';

/* ---------- 데이터 ---------- */

const makeItem = (data = {}) => ({
  uid: nextUid++, slot: data.slot ?? null, memo: data.memo ?? '', image: data.image ?? null,
  pot: data.pot ?? emptyPanel(), add: data.add ?? emptyPanel(),
});

const pack = () => ({
  stat: state.stat,
  items: state.items.map(({ slot, memo, pot, add }) => ({ slot, memo, pot, add })),
});

function load(data) {
  for (const it of state.items) if (it.image) URL.revokeObjectURL(it.image);
  editing = null;
  state.stat = data?.stat ?? null;
  state.items = structuredClone(data?.items ?? []).map(makeItem);
}

const readGuest = () => {
  try { return JSON.parse(localStorage.getItem(GUEST_KEY)); } catch { return null; }
};

let saveTimer = null;
function changed() {
  render();
  if (!state.user) {
    try { localStorage.setItem(GUEST_KEY, JSON.stringify(pack())); } catch { /* 저장 공간이 막힌 브라우저 */ }
    return;
  }
  setSave('저장 중');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 700);
}

let saving = Promise.resolve();
function flush(extra) {
  if (!saveTimer) return saving;
  clearTimeout(saveTimer);
  saveTimer = null;
  const data = pack();
  const run = async () => {
    try {
      const { day, updatedAt } = await account.saveRecord(data, extra);
      state.records = [{ day, updatedAt, ...data }, ...state.records.filter((r) => r.day !== day)];
      setSave('저장됨');
    } catch (e) {
      setSave(e.status === 401 ? '로그인이 풀렸어요. 다시 로그인해 주세요.' : '저장 실패. 고치면 다시 저장해요.');
    }
  };
  // 저장 순서가 뒤바뀌지 않도록 앞선 저장이 끝난 다음에 보냅니다. 페이지를 닫을 때는 기다릴 수 없습니다.
  saving = extra?.keepalive ? run() : saving.then(run);
  return saving;
}
addEventListener('pagehide', () => flush({ keepalive: true }));

function setSave(text) {
  state.save = text;
  renderAccount();
}

/* ---------- 확인할 것 ---------- */

function todos(item) {
  const list = [];
  if (!item.slot) list.push('부위');
  for (const [kind, label] of Object.entries(KINDS)) {
    if (item[kind].grade !== LOCKED && !isPanelReady(item[kind])) list.push(label);
  }
  if (item.slot && state.items.some((o) => o !== item && o.slot === item.slot)) list.push('같은 부위 중복');
  return list;
}

/* ---------- 화면 ---------- */

function renderAccount() {
  for (const box of document.querySelectorAll('.account')) {
    box.replaceChildren(...(state.user
      ? [h('span', { className: 'save', role: 'status' }, state.save), h('strong', {}, state.user),
        h('button', { type: 'button', className: 'btn', onclick: doLogout }, '로그아웃')]
      : [h('button', { type: 'button', className: 'btn', onclick: () => openAuth('login') }, '로그인'),
        h('button', { type: 'button', className: 'btn', onclick: () => openAuth('signup') }, '가입')]));
  }
}

/** 주소 끝이 #cube면 큐브 화면, 아니면 첫 화면. #guild는 큐브 화면의 길드원 비교 탭을 엽니다. 뒤로 가기도 그대로 동작합니다. */
function route() {
  const cube = ['#cube', '#guild'].includes(location.hash);
  $('home').hidden = cube;
  $('cube').hidden = !cube;
  document.title = cube ? '큐브 추천 - TOPGUN 메키' : 'TOPGUN 메키';
  scrollTo(0, 0);
  if (cube) openTab(location.hash === '#guild' ? 'guild' : 'pot');
}
addEventListener('hashchange', route);

function renderStats() {
  $('stats').replaceChildren(...STATS.map((s) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(state.stat === s.id),
    onclick: () => { state.stat = s.id; changed(); },
  }, s.id, h('small', {}, s.job))));
}

function pick(entry, index) {
  const { item, panel, lines, total } = entry;
  const slot = slotById[item.slot];
  const goal = optionName(targetOption(item.slot, state.stat));
  const below = slot.minGrade && GRADES.indexOf(panel.grade) < GRADES.indexOf(slot.minGrade);
  return h('article', { className: `pick n${index + 1}` },
    h('div', { className: 'who' },
      h('span', { className: 'no' }, String(index + 1), h('small', {}, '순위')),
      h('div', {}, h('h3', {}, item.slot), gradeTag(panel.grade), item.memo && h('small', {}, ` ${item.memo}`)),
      h('strong', { className: 'score' }, String(total), h('small', {}, '점'))),
    h('ul', { className: 'lines' }, lines.map((l) => h('li', { className: l.points ? '' : 'zero' },
      h('span', {}, optionName(l.option), l.off && h('em', {}, '이탈')),
      h('b', {}, l.points ? `+${l.points}` : '0')))),
    h('p', { className: 'goal' }, '고유옵션 ', h('strong', {}, goal), below && ` (${slot.minGrade}부터 인정)`),
    h('button', { type: 'button', className: 'link compare', onclick: () => { guild.slot = item.slot; guild.kind = state.tab; openTab('guild'); $('tabs').scrollIntoView(); } }, `길드원 ${item.slot} 비교`));
}

function resultList(kind) {
  if (!state.stat) return [h('p', { className: 'empty' }, '주 스탯을 고르면 추천을 보여드려요.')];
  const ranked = rank(state.items, kind, state.stat);
  const waiting = state.items.filter((it) => it[kind].grade !== LOCKED && (!it.slot || !isPanelReady(it[kind]))).length;
  const out = [];
  if (waiting) out.push(h('p', { className: 'notice' }, `${waiting}개 장비는 확인이 덜 돼서 순위에서 빠졌어요. 아래 '확인이 필요한 장비'에서 채워 주세요.`));
  if (!ranked.length) out.push(h('p', { className: 'empty' }, '장비를 올리면 점수가 낮은 부위부터 3개를 골라 드려요.'));
  if (ranked.length) out.push(h('div', { className: 'picks' }, ranked.slice(0, 3).map(pick)));
  return out;
}

/* ---------- 길드원 비교 ---------- */

async function loadGuild() {
  if (state.tab !== 'guild') return;
  const { slot } = guild;
  const owner = state.user;
  Object.assign(guild, { members: null, error: '' });
  renderGuild();
  if (!owner) return;
  const result = await account.guildSlot(slot).catch((e) => ({ error: e.message }));
  // 기다리는 사이에 다른 부위를 눌렀거나 로그아웃했으면 늦게 온 답은 버립니다.
  if (slot !== guild.slot || owner !== state.user) return;
  Object.assign(guild, { members: result.members ?? null, error: result.error ?? '' });
  renderGuild();
}

function guildRow(row, place) {
  const fill = h('u');
  fill.style.width = `${Math.min(100, (row.total / MAX_SCORE) * 100)}%`;
  return h('li', { className: row.mine ? 'mine' : '' },
    h('span', { className: 'no' }, String(place)),
    h('div', {},
      h('p', {}, h('strong', {}, row.name), row.mine && h('em', {}, '나'), gradeTag(row.panel.grade), h('small', {}, row.day ? `${row.stat}, ${row.day} 기록` : row.stat)),
      h('p', { className: 'opts' }, row.lines.map((l) => h('span', { className: l.points ? '' : 'zero' }, optionName(l.option), l.off && h('em', {}, '이탈')))),
      h('i', {}, fill)),
    h('strong', { className: 'score' }, String(row.total), h('small', {}, '점')));
}

function guildList() {
  const { slot, kind } = guild;
  if (guild.error) return [h('div', { className: 'empty' }, h('p', {}, guild.error), h('button', { type: 'button', className: 'link', onclick: loadGuild }, '다시 불러오기'))];
  if (!guild.members) return [h('p', { className: 'empty' }, '불러오는 중이에요.')];
  // 직업이 달라도 견줄 수 있게, 점수는 각자의 주 스탯으로 매깁니다.
  const rows = [
    ...guild.members.map((m) => ({ ...m, mine: false, panel: m[kind] })),
    ...state.items.filter((it) => it.slot === slot).slice(0, 1).map((it) => ({ name: state.user, mine: true, stat: state.stat, panel: it[kind] })),
  ].filter((r) => r.stat && isPanelReady(r.panel))
    .map((r) => ({ ...r, ...scorePanel(slot, r.panel, r.stat) }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ko'));
  const place = (r) => rows.findIndex((o) => o.total === r.total) + 1; // 점수가 같으면 같은 등수
  const mine = rows.find((r) => r.mine);
  const others = rows.some((r) => !r.mine);
  return [
    h('p', { className: 'place' }, mine
      ? (others ? [`내 ${slot}: ${rows.length}명 중 `, h('strong', {}, `${place(mine)}위`)] : `아직 ${slot} 잠재를 공개한 다른 길드원이 없어요.`)
      : `내 ${slot}의 ${KINDS[kind]} 옵션을 큐브 추천 화면에 넣으면 내 등수도 보여요.`),
    rows.length > 0 && h('ol', { className: 'members' }, rows.map((r) => guildRow(r, place(r)))),
    !mine && !others && h('p', { className: 'empty' }, `아직 ${slot} 기록이 없어요.`),
  ].filter(Boolean);
}

function renderGuild() {
  if (state.tab !== 'guild') return;
  if (!state.user) {
    $('guild-body').replaceChildren(h('div', { className: 'empty' }, h('p', {}, '로그인한 길드원만 볼 수 있어요.'),
      h('button', { type: 'button', className: 'btn primary', onclick: () => openAuth('login') }, '로그인')));
    return;
  }
  const keep = document.activeElement?.closest?.('#guild-body') && document.activeElement.dataset.key;
  const button = (key, label, on, onclick) => {
    const el = h('button', { type: 'button', 'aria-pressed': String(on), onclick }, label);
    el.dataset.key = key;
    return el;
  };
  $('guild-body').replaceChildren(
    h('label', { className: 'share' }, h('input', { type: 'checkbox', checked: state.shared, onchange: toggleShare }),
      h('span', {}, h('strong', {}, '내 장비 잠재를 길드원에게 보여주기'),
        h('small', {}, state.shared ? '길드원이 내 아이디, 주 스탯, 최근 잠재 옵션을 볼 수 있어요. 메모는 보이지 않아요.' : '지금은 꺼져 있어서 길드원에게 내 장비가 보이지 않아요.'))),
    h('div', { className: 'chips', role: 'group', 'aria-label': '부위' }, SLOTS.map((s) => button(s.id, s.id, s.id === guild.slot, () => { guild.slot = s.id; loadGuild(); }))),
    h('div', { className: 'kinds', role: 'group', 'aria-label': '옵션 종류' }, Object.entries(KINDS).map(([id, label]) => button(id, label, id === guild.kind, () => { guild.kind = id; renderGuild(); }))),
    ...guildList());
  if (keep) $('guild-body').querySelector(`[data-key="${keep}"]`)?.focus({ preventScroll: true });
}

async function toggleShare(e) {
  const box = e.target;
  box.disabled = true;
  try {
    state.shared = (await account.setShared(box.checked)).shared;
    renderGuild();
  } catch (err) {
    guild.error = err.message;
    renderGuild();
  }
}

function rulesTable() {
  const main = `${state.stat ?? '주 스탯'} %`;
  const name = (id) => (id === 'main%' ? main : optionName(id));
  const common = (tier) => OPTIONS.filter((o) => o.tier === tier).map((o) => o.name).join(', ');
  return [
    h('p', { className: 'hint' }, '세 줄의 점수를 더해 낮은 부위부터 추천해요. 스탯 고정 수치, 방어력, 다른 직업 스탯은 0점이에요.'),
    h('div', { className: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['순위', '일반', '이탈', '옵션'].map((t) => h('th', {}, t)))),
      h('tbody', {}, Object.entries(TIER_POINTS).map(([t, [a, b]]) => h('tr', {},
        h('td', {}, `${t}순위`), h('td', { className: 'num' }, `${a}점`), h('td', { className: 'num off' }, `${b}점`),
        h('td', {}, common(+t) || '부위마다 달라요 (아래 표)')))))),
    h('div', { className: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['부위', '1순위', '2순위', '1순위 인정 등급'].map((t) => h('th', {}, t)))),
      h('tbody', {}, SLOTS.map((s) => h('tr', {},
        h('td', {}, s.id), h('td', {}, name(s.first)), h('td', {}, name(s.second)),
        h('td', {}, s.minGrade ? `${s.minGrade} 이상` : '모두')))))),
  ];
}

function history() {
  if (!state.user) {
    return [h('div', { className: 'empty' }, h('p', {}, '로그인하면 날짜별 기록이 자동으로 쌓이고, 다른 기기에서도 이어서 볼 수 있어요.'),
      h('button', { type: 'button', className: 'link', onclick: () => openAuth('login') }, '로그인'))];
  }
  const records = state.records.filter((r) => r.items.length);
  if (!records.length) return [h('p', { className: 'empty' }, '아직 기록이 없어요. 장비를 올리면 자동으로 저장돼요.')];
  return records.map((r) => {
    const top = (kind) => (r.stat && rank(r.items, kind, r.stat)[0]?.item.slot) || '없음';
    return h('div', { className: 'record' },
      h('div', {}, h('strong', {}, r.day),
        h('p', {}, `${r.stat ?? '스탯 미선택'}, 장비 ${r.items.length}개, 1순위 잠재 ${top('pot')} / 에디셔널 ${top('add')}`)),
      h('button', {
        type: 'button', className: 'btn',
        onclick: async () => {
          if (!(await ask(`${r.day} 기록을 불러올까요? 지금 화면의 내용은 이 기록으로 바뀌고 오늘 기록으로 저장돼요.`, '불러오기'))) return;
          load(r);
          state.tab = 'pot';
          changed();
        },
      }, '불러오기'));
  });
}

function openTab(id) {
  state.tab = id;
  if (id in KINDS) state.chart = id;
  renderResult();
  renderChart();
  loadGuild();
}

function renderResult() {
  $('tabs').replaceChildren(...TABS.map(([id, label]) => h('button', {
    type: 'button', role: 'tab', 'aria-selected': String(state.tab === id),
    onclick: () => openTab(id),
  }, label)));
  const view = { pot: () => resultList('pot'), add: () => resultList('add'), rules: rulesTable, history, guild: () => [h('div', { id: 'guild-body' })] }[state.tab];
  $('result').replaceChildren(...view());
  renderGuild();
  $('copy').hidden = !(state.tab in KINDS);
}

function select(value, options, placeholder, onchange, label) {
  return h('select', { className: value ? '' : 'miss', 'aria-label': label, onchange: (e) => onchange(e.target.value || null) },
    h('option', { value: '', selected: !value }, placeholder),
    options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
}

function panelEditor(item, kind) {
  const panel = item[kind];
  const locked = panel.grade === LOCKED;
  return h('fieldset', {},
    h('legend', {}, `${KINDS[kind]} 옵션`),
    select(panel.grade, [...GRADES, LOCKED].map((g) => [g, g]), '등급 선택', (v) => { panel.grade = v; changed(); }, `${KINDS[kind]} 등급`),
    !locked && panel.lines.map((line, i) => h('div', { className: 'line' },
      select(line.option, OPTIONS.map((o) => [o.id, o.name]), '옵션 선택', (v) => { line.option = v; changed(); }, `${KINDS[kind]} ${i + 1}번째 줄`),
      h('label', {}, h('input', { type: 'checkbox', checked: line.off, onchange: (e) => { line.off = e.target.checked; changed(); } }), '이탈'))));
}

const MAX_SCORE = 420; // 세 줄 모두 1순위 이탈

/** 막대 하나. 넓은 화면에서는 세로, 좁은 화면에서는 가로로 눕습니다. (style.css) */
function bar(slot, item, max) {
  if (!item) {
    return h('button', { type: 'button', className: 'col none', 'aria-label': `${slot.id} 직접 넣기`, onclick: () => edit(null, slot.id) },
      h('span', { className: 'name' }, slot.id), h('span', { className: 'track' }, h('b', {}, '+')));
  }
  const kind = state.chart;
  const panel = item[kind];
  const ready = isPanelReady(panel);
  const total = ready && state.stat ? scorePanel(slot.id, panel, state.stat).total : null;
  const text = total ?? (panel.grade === LOCKED ? LOCKED : ready ? '-' : '확인');
  const place = total === null ? -1 : rank(state.items, kind, state.stat).slice(0, 3).findIndex((r) => r.item === item);
  const el = h('button', { type: 'button', className: `col${place >= 0 ? ' hot' : ''}`, 'aria-label': `${slot.id} ${KINDS[kind]} ${text}${total === null ? '' : '점'}, 고치기`, onclick: () => edit(item) },
    h('span', { className: 'name' }, slot.id),
    h('span', { className: 'track' }, h('i'), h('b', { className: ready || panel.grade === LOCKED ? '' : 'todo' }, String(text))),
    ready && h('span', { className: 'tip' }, h('strong', {}, `${slot.id} ${panel.grade}`), panel.lines.map((l) => h('span', {}, `${optionName(l.option)}${l.off ? ' (이탈)' : ''}`))));
  el.style.setProperty('--v', `${((total ?? 0) / max) * 100}%`);
  return el;
}

function chart() {
  const kind = state.chart;
  const scores = state.stat ? rank(state.items, kind, state.stat).map((r) => r.total) : [];
  const max = Math.max(300, Math.ceil(Math.max(0, ...scores) / 100) * 100);
  const axis = h('div', { className: 'axis', 'aria-hidden': 'true' });
  for (let at = 0; at <= max; at += 100) {
    const tick = h('span', {}, String(at));
    tick.style.setProperty('--v', `${(at / max) * 100}%`);
    axis.append(tick);
  }
  return [axis, ...SLOTS.flatMap((slot) => {
    const items = state.items.filter((it) => it.slot === slot.id);
    return (items.length ? items : [null]).map((item) => bar(slot, item, max));
  })];
}

function renderChart() {
  $('chart-title').textContent = `장비별 ${KINDS[state.chart]} 수치`;
  $('kinds').replaceChildren(...Object.entries(KINDS).map(([id, label]) => h('button', {
    type: 'button', 'aria-pressed': String(state.chart === id), onclick: () => { state.chart = id; render(); },
  }, label)));
  $('chart').replaceChildren(...chart());
}

function attention() {
  const list = state.items.filter((it) => todos(it).length);
  if (!list.length) return [];
  return [h('div', { className: 'attention' },
    h('h3', {}, `확인이 필요한 장비 ${list.length}개`),
    list.map((it) => h('button', { type: 'button', className: 'fix', onclick: () => edit(it) },
      it.image && h('img', { src: it.image, alt: '' }),
      h('span', {}, h('strong', {}, it.slot ?? '부위를 골라 주세요'), h('small', {}, `확인할 것: ${todos(it).join(', ')}`)))))];
}

const isBlank = (it) => !it.image && !it.memo && Object.keys(KINDS).every((k) => !it[k].grade && it[k].lines.every((l) => !l.option));

function edit(item, slot) {
  editing = item ?? makeItem({ slot });
  if (!item) state.items.push(editing);
  render();
  $('editor').showModal();
}

$('editor').addEventListener('close', () => {
  // 빈 칸을 눌렀다가 아무것도 넣지 않고 닫으면 없던 일로 합니다.
  if (editing && isBlank(editing)) state.items = state.items.filter((it) => it !== editing);
  editing = null;
  render();
});

function editorBody(item) {
  const todo = todos(item);
  return [
    h('div', { className: 'row' }, h('h2', {}, item.slot ?? '장비 수정'),
      h('button', { type: 'button', className: 'btn primary', onclick: () => $('editor').close() }, '완료')),
    todo.length > 0 && h('p', { className: 'todo' }, `확인할 것: ${todo.join(', ')}`),
    item.image && h('img', { src: item.image, alt: '올린 스크린샷' }),
    h('div', { className: 'fields' },
      h('label', {}, '부위', select(item.slot, SLOTS.map((s) => [s.id, s.id]), '부위 선택', (v) => { item.slot = v; changed(); }, '부위')),
      h('label', {}, '메모', h('input', { value: item.memo, maxLength: 30, placeholder: '장비 이름 등', onchange: (e) => { item.memo = e.target.value; changed(); } }))),
    panelEditor(item, 'pot'), panelEditor(item, 'add'),
    h('button', {
      type: 'button', className: 'btn danger remove',
      onclick: () => {
        if (item.image) URL.revokeObjectURL(item.image);
        state.items = state.items.filter((o) => o !== item);
        editing = null;
        $('editor').close();
        changed();
      },
    }, '이 장비 지우기'),
  ].filter(Boolean);
}

/** 첫 화면에서 바로 보이는 내 1순위 */
function glance() {
  const best = (kind) => (state.stat ? rank(state.items, kind, state.stat)[0] : null);
  const rows = Object.entries(KINDS).map(([kind, label]) => [label, best(kind)]);
  if (!rows.some(([, r]) => r)) {
    return [h('ol', {}, ['주 스탯을 골라요', '잠재 옵션 화면을 여러 장 올려요', '점수가 낮은 부위부터 큐브를 돌려요'].map((t) => h('li', {}, t)))];
  }
  return [h('p', {}, '지금 내 1순위'), h('dl', {}, rows.map(([label, r]) => h('div', {},
    h('dt', {}, label), h('dd', {}, r ? r.item.slot : '없음', r && h('small', {}, `${r.total}점`)))))];
}

function render() {
  // 다시 그려도 키보드 초점이 같은 칸에 남도록 위치를 기억합니다.
  const scope = $('editor').open ? '#editor' : 'main';
  const controls = () => [...document.querySelectorAll(`${scope} :is(button, input, select)`)];
  const at = controls().indexOf(document.activeElement);
  renderAccount();
  renderStats();
  renderResult();
  $('glance').replaceChildren(...glance());
  $('count').textContent = state.items.length ? `${state.items.length}개 등록` : '';
  $('clear').hidden = !state.items.length;
  $('attention').replaceChildren(...attention());
  renderChart();
  $('editor').replaceChildren(...(editing ? editorBody(editing) : []));
  if (at >= 0) controls()[at]?.focus({ preventScroll: true });
}

/* ---------- 스크린샷 ---------- */

let queue = Promise.resolve();
let pending = 0;

function addFiles(files) {
  const images = [...files].filter((f) => f.type.startsWith('image/'));
  if (!images.length) return;
  location.hash = '#cube';
  pending += images.length;
  for (const file of images) queue = queue.then(() => readOne(file));
}

const failed = [];
async function readOne(file) {
  $('status').textContent = `스크린샷 읽는 중 (${pending}장 남음). 첫 장은 조금 더 걸려요.`;
  const owner = state.user;
  let read = null;
  try {
    const { readScreenshot } = await import('./ocr.js');
    read = await readScreenshot(file);
  } catch (e) {
    console.error(e);
  }
  pending--;
  // 읽는 사이에 로그인·로그아웃했다면 다른 사람 기록에 섞이지 않게 버립니다.
  if (owner === state.user) {
    const item = makeItem({ ...read, image: URL.createObjectURL(file) });
    if (!read?.found) failed.push(file.name);
    state.items.push(item);
    changed();
  }
  if (!pending) {
    const need = state.items.filter((it) => todos(it).length).length;
    $('status').textContent = failed.length
      ? `${failed.length}장은 옵션을 읽지 못했어요. 잠재 옵션 화면이 맞는지 확인하고 직접 골라 주세요.`
      : need ? `다 읽었어요. 아래에서 ${need}개 장비를 확인해 주세요.` : '다 읽었어요.';
    failed.length = 0;
  }
}

$('files').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
addEventListener('paste', (e) => addFiles(e.clipboardData.files));
for (const type of ['dragover', 'drop', 'dragleave']) {
  addEventListener(type, (e) => {
    e.preventDefault();
    $('drop').classList.toggle('over', type === 'dragover');
    if (type === 'drop') addFiles(e.dataTransfer.files);
  });
}

/* ---------- 버튼 ---------- */

$('clear').addEventListener('click', async () => {
  if (!(await ask('올린 장비를 모두 지울까요?', '모두 지우기'))) return;
  load({ stat: state.stat });
  changed();
});

$('copy').addEventListener('click', async () => {
  const lines = Object.entries(KINDS).flatMap(([kind, label]) => [
    `[${label}]`,
    ...(state.stat ? rank(state.items, kind, state.stat).slice(0, 3) : [])
      .map((r, i) => `${i + 1}. ${r.item.slot} ${r.panel.grade} ${r.total}점, 고유옵션 ${optionName(targetOption(r.item.slot, state.stat))}`),
  ]);
  try {
    await navigator.clipboard.writeText([`큐브 추천 (${state.stat ?? '스탯 미선택'})`, ...lines].join('\n'));
    $('copy').textContent = '복사했어요';
  } catch {
    $('copy').textContent = '복사하지 못했어요';
  }
  setTimeout(() => { $('copy').textContent = '결과 복사'; }, 1500);
});

function ask(text, yes) {
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  $('confirm').returnValue = 'no';
  $('confirm').showModal();
  return new Promise((ok) => {
    $('confirm').addEventListener('close', () => ok($('confirm').returnValue === 'yes'), { once: true });
  });
}

/* ---------- 로그인 ---------- */

let authMode = 'login';
function openAuth(mode) {
  authMode = mode;
  const join = mode === 'signup';
  const form = $('auth-form');
  $('auth-title').textContent = join ? '가입' : '로그인';
  $('auth-submit').textContent = join ? '가입하기' : '로그인';
  $('auth-switch').textContent = join ? '이미 계정이 있어요' : '처음이에요, 가입할래요';
  $('auth-hint').textContent = join ? '비밀번호는 4자 이상이에요. 게임이나 다른 곳에서 쓰는 비밀번호는 쓰지 마세요.' : '';
  $('auth-error').textContent = '';
  $('code-field').hidden = !join;
  $('share-field').hidden = !join;
  form.id.placeholder = join ? '인게임 닉네임 추천' : '';
  form.code.required = join;
  form.pw.autocomplete = join ? 'new-password' : 'current-password';
  if (!$('auth').open) $('auth').showModal();
}

$('auth-switch').addEventListener('click', () => openAuth(authMode === 'login' ? 'signup' : 'login'));
$('auth-close').addEventListener('click', () => $('auth').close());
$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { id, pw, code, share } = e.target;
  $('auth-submit').disabled = true;
  $('auth-error').textContent = '';
  try {
    const result = authMode === 'signup'
      ? await account.signup(id.value, pw.value, code.value, share.checked)
      : await account.login(id.value, pw.value);
    pw.value = '';
    $('auth').close();
    signedIn(result);
  } catch (err) {
    $('auth-error').textContent = err.message;
  } finally {
    $('auth-submit').disabled = false;
  }
});

function signedIn({ user, shared, records }) {
  state.user = user;
  state.shared = shared;
  state.records = records;
  state.save = '';
  if (records.length) {
    load(records[0]);
    render();
  } else {
    // 첫 로그인이면 로그인 전에 입력하던 내용을 그대로 계정에 저장합니다.
    localStorage.removeItem(GUEST_KEY);
    if (state.items.length || state.stat) changed();
    else render();
  }
  loadGuild();
}

async function doLogout() {
  await flush();
  try { await account.logout(); } catch (e) { setSave(e.message); return; }
  Object.assign(state, { user: null, shared: false, records: [], save: '' });
  load(readGuest());
  render();
  loadGuild();
}

route();
load(readGuest());
render();
account.me().then((r) => { if (r.user) signedIn(r); }).catch(() => { /* 서버가 없어도 추천 기능은 동작합니다. */ });
