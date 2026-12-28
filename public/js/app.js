import { GRADES, LOCKED, OPTIONS, SLOTS, STATS, TIER_POINTS, optionById, slotById } from './data.js';
import { isPanelReady, rank, scorePanel, targetOption } from './score.js';
import { emptyPanel } from './parse.js';
import * as account from './account.js';

const $ = (id) => document.getElementById(id);
const KINDS = { pot: '잠재', add: '에디셔널' };
const TABS = [['pot', '잠재 옵션 1~3위'], ['add', '에디셔널 1~3위'], ['all', '전체 부위 비교'], ['rules', '기준표·점수표'], ['history', '이전 기록']];
const GUEST_KEY = 'topgun-cube:guest';

const state = { stat: null, items: [], tab: 'pot', user: null, records: [], save: '' };
const open = new Set();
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
  open.clear();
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
        h('button', { type: 'button', className: 'btn small', onclick: doLogout }, '로그아웃')]
      : [h('button', { type: 'button', className: 'btn small', onclick: () => openAuth('login') }, '로그인'),
        h('button', { type: 'button', className: 'btn small', onclick: () => openAuth('signup') }, '가입')]));
  }
}

/** 주소 끝이 #cube면 큐브 화면, 아니면 첫 화면. 뒤로 가기도 그대로 동작합니다. */
function route() {
  const cube = location.hash === '#cube';
  $('home').hidden = cube;
  $('cube').hidden = !cube;
  document.title = cube ? '큐브 추천 - TOPGUN 메키' : 'TOPGUN 메키';
  scrollTo(0, 0);
}
addEventListener('hashchange', route);

function renderStats() {
  $('stats').replaceChildren(...STATS.map((s) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(state.stat === s.id),
    onclick: () => { state.stat = s.id; changed(); },
  }, s.id, h('small', {}, s.job))));
}

const RANK_LABELS = ['1순위 · 가장 먼저!', '2순위 · 다음 추천', '3순위 · 그 다음'];

function pick(entry, index) {
  const { item, panel, lines, total } = entry;
  const slot = slotById[item.slot];
  const goal = optionName(targetOption(item.slot, state.stat));
  const below = slot.minGrade && GRADES.indexOf(panel.grade) < GRADES.indexOf(slot.minGrade);
  const useful = lines.filter((l) => l.points).length;
  const off = lines.filter((l) => l.points && l.off).length;
  return h('article', { className: `pick rank${index + 1}` },
    h('div', { className: 'row' },
      h('span', { className: 'pill' }, RANK_LABELS[index]),
      h('div', { className: 'score' }, `${total}점`, h('small', {}, '낮을수록 시급'))),
    h('h3', {}, item.slot, gradeTag(panel.grade), item.memo && h('small', {}, item.memo)),
    h('p', { className: 'sum' }, useful ? `유효 옵션 ${useful}줄${off ? `, 이탈 ${off}줄` : ''}` : '유효 옵션 0줄 (전부 버리는 옵션)'),
    h('ul', { className: 'lines' }, lines.map((l) => h('li', { className: l.points ? '' : 'zero' },
      h('span', { className: l.off ? 'off' : '' }, l.off ? '★ ' : '', optionName(l.option)),
      h('b', {}, `+${l.points}`)))),
    h('p', { className: 'goal' }, h('span', {}, '노릴 옵션'), h('strong', {}, goal), below && h('small', {}, `${slot.minGrade} 등급부터 점수 인정`)));
}

function resultList(kind) {
  if (!state.stat) return [h('p', { className: 'empty' }, '주 스탯을 고르면 추천을 보여드려요.')];
  const ranked = rank(state.items, kind, state.stat);
  const waiting = state.items.filter((it) => it[kind].grade !== LOCKED && (!it.slot || !isPanelReady(it[kind]))).length;
  const out = [];
  if (waiting) out.push(h('p', { className: 'notice' }, `${waiting}개 장비는 확인이 덜 돼서 순위에서 빠졌어요. 아래 장비 목록에서 채워 주세요.`));
  if (!ranked.length) out.push(h('p', { className: 'empty' }, '장비를 올리면 점수가 낮은 부위부터 3개를 골라 드려요.'));
  if (ranked.length) out.push(h('div', { className: 'picks' }, ranked.slice(0, 3).map(pick)));
  return out;
}

function compareTable() {
  if (!state.stat || !state.items.length) return [h('p', { className: 'empty' }, '주 스탯을 고르고 장비를 올려 주세요.')];
  const cell = (item, kind) => {
    const p = item[kind];
    if (p.grade === LOCKED) return h('td', {}, gradeTag(LOCKED));
    if (!item.slot || !isPanelReady(p)) return h('td', { className: 'todo' }, '확인 필요');
    return h('td', { className: 'num' }, `${scorePanel(item.slot, p, state.stat).total}점`, gradeTag(p.grade));
  };
  const order = (it) => (it.slot ? SLOTS.findIndex((s) => s.id === it.slot) : 99);
  return [h('div', { className: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, ['부위', '잠재', '에디셔널'].map((t) => h('th', {}, t)))),
    h('tbody', {}, [...state.items].sort((a, b) => order(a) - order(b)).map((it) => h('tr', {},
      h('td', {}, it.slot ?? '부위 미선택'), cell(it, 'pot'), cell(it, 'add'))))))];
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
        type: 'button', className: 'btn small',
        onclick: async () => {
          if (!(await ask(`${r.day} 기록을 불러올까요? 지금 화면의 내용은 이 기록으로 바뀌고 오늘 기록으로 저장돼요.`, '불러오기'))) return;
          load(r);
          state.tab = 'pot';
          changed();
        },
      }, '불러오기'));
  });
}

function renderResult() {
  $('tabs').replaceChildren(...TABS.map(([id, label]) => h('button', {
    type: 'button', role: 'tab', 'aria-selected': String(state.tab === id),
    onclick: () => { state.tab = id; renderResult(); },
  }, label)));
  const view = { pot: () => resultList('pot'), add: () => resultList('add'), all: compareTable, rules: rulesTable, history }[state.tab];
  $('result').replaceChildren(...view());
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

function card(item) {
  const todo = todos(item);
  const points = (kind) => (item[kind].grade === LOCKED ? LOCKED : `${scorePanel(item.slot, item[kind], state.stat).total}점`);
  const el = h('details', { className: 'card', open: open.has(item.uid) },
    h('summary', {}, h('strong', {}, item.slot ?? '부위를 골라 주세요'),
      todo.length ? h('span', { className: 'todo' }, `확인: ${todo.join(', ')}`)
        : state.stat && h('span', { className: 'pts' }, `잠재 ${points('pot')} / 에디 ${points('add')}`)),
    h('div', { className: 'edit' },
      item.image && h('img', { src: item.image, alt: '올린 스크린샷' }),
      h('div', { className: 'fields' },
        h('label', {}, '부위', select(item.slot, SLOTS.map((s) => [s.id, s.id]), '부위 선택', (v) => { item.slot = v; changed(); }, '부위')),
        h('label', {}, '메모', h('input', { value: item.memo, maxLength: 30, placeholder: '장비 이름 등', onchange: (e) => { item.memo = e.target.value; changed(); } }))),
      panelEditor(item, 'pot'), panelEditor(item, 'add'),
      h('button', {
        type: 'button', className: 'btn small quiet remove',
        onclick: () => {
          if (item.image) URL.revokeObjectURL(item.image);
          state.items = state.items.filter((o) => o !== item);
          changed();
        },
      }, '이 장비 지우기')));
  el.addEventListener('toggle', () => (el.open ? open.add(item.uid) : open.delete(item.uid)));
  return el;
}

function render() {
  // 다시 그려도 키보드 초점이 같은 칸에 남도록 위치를 기억합니다.
  const controls = () => [...document.querySelectorAll('main button, main input, main select, main summary')];
  const at = controls().indexOf(document.activeElement);
  renderAccount();
  renderStats();
  renderResult();
  $('count').textContent = `${state.items.length}개 등록됨`;
  $('stat-now').textContent = state.stat ? `주 스탯 · ${state.stat}%` : '주 스탯 미선택';
  $('step1').classList.toggle('done', Boolean(state.stat));
  $('step2').classList.toggle('done', state.items.length > 0);
  $('step3').classList.toggle('done', Boolean(state.stat) && state.items.some((it) => !todos(it).length));
  $('clear').hidden = !state.items.length;
  $('cards').replaceChildren(...(state.items.length ? state.items.map(card)
    : [h('p', { className: 'empty' }, '스크린샷을 올리거나 부위를 직접 추가해 주세요.')]));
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
    if (todos(item).length) open.add(item.uid);
    changed();
  }
  if (!pending) {
    const need = state.items.filter((it) => todos(it).length).length;
    $('status').textContent = failed.length
      ? `${failed.length}장은 옵션을 읽지 못했어요. 잠재 옵션 화면이 맞는지 확인하고 직접 골라 주세요.`
      : need ? `다 읽었어요. ${need}개 장비를 확인해 주세요.` : '다 읽었어요.';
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

$('add').addEventListener('click', () => {
  const item = makeItem();
  state.items.push(item);
  open.add(item.uid);
  changed();
  $('cards').lastElementChild.scrollIntoView({ block: 'nearest' });
});

$('clear').addEventListener('click', async () => {
  if (!(await ask('올린 장비를 모두 지울까요?', '모두 지우기'))) return;
  load({ stat: state.stat });
  changed();
});

$('copy').addEventListener('click', async () => {
  const lines = Object.entries(KINDS).flatMap(([kind, label]) => [
    `[${label}]`,
    ...(state.stat ? rank(state.items, kind, state.stat).slice(0, 3) : [])
      .map((r, i) => `${i + 1}. ${r.item.slot} ${r.panel.grade} ${r.total}점, 노릴 옵션 ${optionName(targetOption(r.item.slot, state.stat))}`),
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
  $('auth-hint').textContent = join ? '비밀번호는 8자 이상이에요. 게임이나 다른 곳에서 쓰는 비밀번호는 쓰지 마세요.' : '';
  $('auth-error').textContent = '';
  $('code-field').hidden = !join;
  form.id.placeholder = join ? '인게임 닉네임 추천' : '';
  form.code.required = join;
  form.pw.autocomplete = join ? 'new-password' : 'current-password';
  if (!$('auth').open) $('auth').showModal();
}

$('auth-switch').addEventListener('click', () => openAuth(authMode === 'login' ? 'signup' : 'login'));
$('auth-close').addEventListener('click', () => $('auth').close());
$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { id, pw, code } = e.target;
  $('auth-submit').disabled = true;
  $('auth-error').textContent = '';
  try {
    const result = authMode === 'signup'
      ? await account.signup(id.value, pw.value, code.value)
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

function signedIn({ user, records }) {
  state.user = user;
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
}

async function doLogout() {
  await flush();
  try { await account.logout(); } catch (e) { setSave(e.message); return; }
  Object.assign(state, { user: null, records: [], save: '' });
  load(readGuest());
  render();
}

route();
load(readGuest());
render();
account.me().then((r) => { if (r.user) signedIn(r); }).catch(() => { /* 서버가 없어도 추천 기능은 동작합니다. */ });
