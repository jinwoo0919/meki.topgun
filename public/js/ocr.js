// 스크린샷 판독. 전부 사용자의 브라우저 안에서 실행되며 이미지는 어디로도 전송되지 않습니다.
import { LOCKED } from './data.js';
import { emptyPanel, guessSlot, matchGrade, matchOption, similarity, slotFromName } from './parse.js';

const base = new URL('../vendor/', import.meta.url).href;
const workers = {};

function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => fail(new Error('판독 엔진을 불러오지 못했어요.'));
    document.head.append(s);
  });
}

function getWorker(lang) {
  workers[lang] ??= (async () => {
    if (!window.Tesseract) await loadScript(`${base}tesseract/tesseract.min.js`);
    const worker = await window.Tesseract.createWorker(lang, 1, {
      workerPath: `${base}tesseract/worker.min.js`,
      corePath: `${base}tesseract`,
      langPath: `${base}lang`,
      workerBlobURL: false,
    });
    await worker.setParameters({ user_defined_dpi: '150' });
    return worker;
  })().catch((e) => { delete workers[lang]; throw e; });
  return workers[lang];
}

const SEARCH_WIDTH = 1700; // 1차 탐색 때 맞출 화면 너비
const UNIT = 420; // 2차 판독 때 두 제목(잠재 옵션 ↔ 에디셔널 옵션) 사이 거리

function draw(bitmap, crop, scale) {
  const c = document.createElement('canvas');
  c.width = Math.round(crop.w * scale);
  c.height = Math.round(crop.h * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
  return ctx.getImageData(0, 0, c.width, c.height);
}

/** 색 글자(노랑·분홍·파랑)도 흰 글자처럼 진하게 보이도록 가장 밝은 채널만 남겨 반전합니다. */
function toInk(img) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const out = new ImageData(img.width, img.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.max(img.data[i], img.data[i + 1], img.data[i + 2]);
    const ink = 255 - Math.min(255, Math.max(0, (v - 70) * 1.7));
    out.data[i] = out.data[i + 1] = out.data[i + 2] = ink;
    out.data[i + 3] = 255;
  }
  c.getContext('2d').putImageData(out, 0, 0);
  return c;
}

/** 글자에서 가장 밝은 픽셀들이 대부분 노란색이면 이탈 옵션입니다. 작은 사진은 흐려서 밝기 기준을 상대값으로 잡습니다. */
function isYellow(img, box) {
  const [x0, y0, x1, y1] = [box.x0, box.y0, box.x1, box.y1].map(Math.round);
  const pixels = [];
  let peak = 0;
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) {
      const i = (y * img.width + x) * 4;
      const [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]];
      const max = Math.max(r, g, b);
      peak = Math.max(peak, max);
      if (max > 100) pixels.push([max, r > b && (r - b) / max > 0.25 && g - b > 15]);
    }
  }
  const bright = pixels.filter(([max]) => max > peak * 0.75);
  return bright.length > 0 && bright.filter(([, yellow]) => yellow).length / bright.length > 0.5;
}

/** 단어 상자를 같은 높이끼리 묶어 위→아래, 왼쪽→오른쪽 순서의 줄로 만듭니다. */
function toRows(words) {
  const rows = [];
  for (const w of [...words].sort((a, b) => a.bbox.y0 + a.bbox.y1 - b.bbox.y0 - b.bbox.y1)) {
    const cy = (w.bbox.y0 + w.bbox.y1) / 2;
    const h = w.bbox.y1 - w.bbox.y0;
    const row = rows.find((r) => Math.abs(r.cy - cy) < Math.max(r.h, h) * 0.45);
    if (row) row.words.push(w);
    else rows.push({ cy, h, words: [w] });
  }
  for (const r of rows) r.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
  return rows;
}

const union = (words) => words.reduce((b, w) => ({
  x0: Math.min(b.x0, w.bbox.x0), y0: Math.min(b.y0, w.bbox.y0),
  x1: Math.max(b.x1, w.bbox.x1), y1: Math.max(b.y1, w.bbox.y1),
}), { x0: Infinity, y0: Infinity, x1: 0, y1: 0 });

const textOf = (words) => words.map((w) => w.text).join(' ');

/**
 * 왼쪽 제목 '잠재 옵션'과 '에디셔널 옵션'을 찾습니다.
 * 게임 화면은 해상도가 달라도 이 둘 사이 거리에 비례해 배치되므로, 나머지 위치는 전부 여기서 계산합니다.
 */
function findTitles(rows) {
  const spans = (label) => rows.flatMap(({ words }) => {
    const hits = [];
    for (let i = 0; i < words.length; i++) {
      for (let j = i + 1; j <= Math.min(words.length, i + 6); j++) {
        const score = similarity(textOf(words.slice(i, j)), label);
        if (score < 0.7) continue;
        const b = union(words.slice(i, j));
        hits.push({ score, x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: b.x1 - b.x0 });
      }
    }
    return hits;
  }).sort((a, b) => b.score - a.score);

  const add = spans('에디셔널옵션')[0];
  if (!add) return null;
  const estimate = add.w / 0.52;
  const pot = spans('잠재옵션').find((p) => Math.abs(p.x - add.x) < estimate * 0.15
    && add.y - p.y > estimate * 0.75 && add.y - p.y < estimate * 1.3);
  const unit = pot ? add.y - pot.y : estimate;
  return { x: add.x, y: add.y - unit, unit };
}

/** canvas.toBlob은 브라우저에 따라 호출마다 1초씩 밀려서, 흑백 원본(PGM)을 직접 만들어 넘깁니다. */
function toPgm(canvas) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) gray[i] = data[i * 4];
  return new Blob([`P5\n${width} ${height}\n255\n`, gray]);
}

async function recognize(worker, canvas, psm, whitelist = '') {
  await worker.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: whitelist });
  const { data } = await worker.recognize(toPgm(canvas), {}, { text: false, blocks: true });
  return (data.blocks ?? [])
    .flatMap((b) => b.paragraphs).flatMap((p) => p.lines).flatMap((l) => l.words)
    .filter((w) => w.text.trim());
}

/** 어두운 색 글자(미스틱·레어)도 보이도록 구역 안의 최소~최대 밝기를 넓혀 확대합니다. */
function cropInk(img, { x0, y0, x1, y1 }, zoom, pad = 16) {
  const w = Math.max(1, Math.round(x1 - x0));
  const h = Math.max(1, Math.round(y1 - y0));
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const ctx = src.getContext('2d');
  ctx.putImageData(img, -Math.round(x0), -Math.round(y0));
  const px = ctx.getImageData(0, 0, w, h);
  const v = [];
  for (let i = 0; i < px.data.length; i += 4) v.push(Math.max(px.data[i], px.data[i + 1], px.data[i + 2]));
  const sorted = [...v].sort((a, b) => a - b);
  const lo = sorted[Math.floor(v.length * 0.5)] + 10;
  const hi = Math.max(lo + 30, sorted[Math.floor(v.length * 0.985)]);
  v.forEach((x, n) => {
    const ink = 255 - Math.min(1, Math.max(0, (x - lo) / (hi - lo))) * 255;
    px.data.set([ink, ink, ink, 255], n * 4);
  });
  ctx.putImageData(px, 0, 0);
  const out = document.createElement('canvas');
  out.width = w * zoom + pad * 2;
  out.height = h * zoom + pad * 2;
  const o = out.getContext('2d', { willReadFrequently: true });
  o.fillStyle = '#fff';
  o.fillRect(0, 0, out.width, out.height);
  o.imageSmoothingQuality = 'high';
  o.drawImage(src, pad, pad, w * zoom, h * zoom);
  return out;
}

const HUES = [['미스틱', 325, 365], ['유니크', 28, 58], ['레전드리', 75, 165], ['레어', 195, 235], ['에픽', 250, 300]];

/** 등급 글자를 못 읽었을 때 등급 색으로 추정합니다. */
function gradeByColor(img, { x0, y0, x1, y1 }) {
  const votes = {};
  let vivid = 0;
  for (let y = Math.max(0, Math.round(y0)); y < Math.min(img.height, y1); y++) {
    for (let x = Math.max(0, Math.round(x0)); x < Math.min(img.width, x1); x++) {
      const i = (y * img.width + x) * 4;
      const [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]];
      const max = Math.max(r, g, b);
      const d = max - Math.min(r, g, b);
      if (max < 120 || d / max < 0.4) continue;
      vivid++;
      let hue = max === r ? ((g - b) / d) * 60 : max === g ? 120 + ((b - r) / d) * 60 : 240 + ((r - g) / d) * 60;
      if (hue < 0) hue += 360;
      if (hue <= 5) hue += 360;
      const hit = HUES.find(([, a, z]) => hue >= a && hue <= z);
      if (hit) votes[hit[0]] = (votes[hit[0]] ?? 0) + 1;
    }
  }
  const [name, n] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return n > 40 && n / vivid > 0.6 ? name : null;
}

// 위치 값은 모두 제목 사이 거리를 1로 둔 비율입니다. 기준점은 각 제목의 가운데.
const NAME_X = [0.35, 1.75];
const VALUE_X = [1.75, 2.8];
const LINE_Y = [-0.082, 0.115, 0.309];
const GRADE_BOX = { x0: 0.35, x1: 1.3, y0: -0.4, y1: -0.255 };
const ITEM_BOX = { x0: -1.99, x1: -0.44, y0: -0.64, y1: -0.42 };
const GRID_X = [-3.68, -3.165, -2.65]; // 장착 장비 목록의 왼쪽 열, 가운데, 오른쪽 열
const GRID_Y = [-0.7, 2.75];

const boxAt = (o, { x0, x1, y0, y1 }) => ({ x0: o.x + x0 * UNIT, x1: o.x + x1 * UNIT, y0: o.y + y0 * UNIT, y1: o.y + y1 * UNIT });

async function readText(img, box, lang, letters) {
  const words = await recognize(await getWorker(lang), cropInk(img, box, 1), '7', letters);
  return textOf(words);
}

async function readGrade(img, origin) {
  const box = boxAt(origin, GRADE_BOX);
  const words = await recognize(await getWorker('kor'), cropInk(img, box, 1.4), '7');
  return [textOf(words), ...words.map((w) => w.text)].map(matchGrade).find(Boolean) ?? gradeByColor(img, box);
}

async function readLine(img, origin, rows, y) {
  const cy = origin.y + y * UNIT;
  const words = rows.filter((r) => Math.abs(r.cy - cy) < UNIT * 0.06).flatMap((r) => r.words);
  const within = ([x0, x1]) => words
    .filter((w) => { const x = (w.bbox.x0 + w.bbox.x1) / 2; return x > origin.x + x0 * UNIT && x < origin.x + x1 * UNIT; })
    .sort((a, b) => a.bbox.x0 - b.bbox.x0);
  const band = { y0: y - 0.075, y1: y + 0.075 };
  let name = textOf(within(NAME_X));
  let value = textOf(within(VALUE_X));
  if (!/\d/.test(value)) value = await readText(img, boxAt(origin, { x0: VALUE_X[0], x1: VALUE_X[1], ...band }), 'eng', '0123456789.%');

  const nameBox = { x0: NAME_X[0], x1: NAME_X[1], ...band };
  if (/^최대[^가-힣]*$/.test(name.replace(/\s/g, ''))) {
    // '최대 MP'와 '최대 HP'의 영문은 한국어 모델이 읽지 못합니다.
    const tail = await readText(img, boxAt(origin, { ...nameBox, x0: 0.555, x1: 0.85 }), 'eng', 'MHP');
    name = /M/.test(tail) ? '최대 MP' : /H/.test(tail) ? '최대 HP' : '';
  } else if (!matchOption(name, value) && !/[가-힣]{2}/.test(name)) {
    name = await readText(img, boxAt(origin, { ...nameBox, x1: 0.75 }), 'eng', 'STRDEXINLUK');
  }
  if (!matchOption(name, value)) name = await readText(img, boxAt(origin, nameBox), 'kor');
  const option = matchOption(name, value);
  return { option, off: Boolean(option) && isYellow(img, boxAt(origin, nameBox)) };
}

/** 장착 장비 목록에서 고른 칸(하늘색 테두리)이 왼쪽 열이면 1, 오른쪽 열이면 2. 반지·목걸이 구분에 씁니다. */
function selectedColumn(img, origin) {
  const [x0, mid, x1] = GRID_X.map((x) => Math.round(origin.x + x * UNIT));
  if (x0 < -UNIT * 0.1) return null;
  const count = [0, 0];
  const bottom = Math.min(img.height, origin.y + GRID_Y[1] * UNIT);
  for (let y = Math.max(0, Math.round(origin.y + GRID_Y[0] * UNIT)); y < bottom; y++) {
    for (let x = Math.max(0, x0); x < x1; x++) {
      const i = (y * img.width + x) * 4;
      const [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]];
      if (r < 150 && g > 195 && b > 205 && b >= g - 5) count[x < mid ? 0 : 1]++;
    }
  }
  const [less, more] = [...count].sort((a, b) => a - b);
  return more > UNIT * 0.5 && more > less * 2 ? count.indexOf(more) + 1 : null;
}

/** 돌려주는 값: { found, slot: 부위|null, pot, add } */
export async function readScreenshot(file) {
  const worker = await getWorker('kor');
  const bitmap = await createImageBitmap(file);

  // 1차: 화면 전체에서 기준이 되는 제목 두 개를 찾습니다.
  let titles = null;
  let scale;
  for (const width of [SEARCH_WIDTH, SEARCH_WIDTH * 1.5]) {
    scale = Math.min(5, width / bitmap.width);
    const full = draw(bitmap, { x: 0, y: 0, w: bitmap.width, h: bitmap.height }, scale);
    titles = findTitles(toRows(await recognize(worker, toInk(full), '11')));
    if (titles) break;
  }
  if (!titles) return { found: false };

  // 2차: 글자 크기를 맞춰 다시 그린 뒤, 옵션 구역만 읽습니다.
  const zoom = UNIT / titles.unit;
  const img = draw(bitmap, { x: 0, y: 0, w: bitmap.width, h: bitmap.height }, scale * zoom);
  const pot = { x: titles.x * zoom, y: titles.y * zoom };
  const add = { x: pot.x, y: pot.y + UNIT };
  const area = boxAt(pot, { x0: NAME_X[0], x1: VALUE_X[1], y0: -0.42, y1: 1.42 });
  const rows = toRows((await recognize(worker, cropInk(img, area, 1, 0), '6')).map((w) => ({
    ...w,
    bbox: { x0: w.bbox.x0 + area.x0, x1: w.bbox.x1 + area.x0, y0: w.bbox.y0 + area.y0, y1: w.bbox.y1 + area.y0 },
  })));

  const readPanel = async (origin) => {
    const panel = emptyPanel();
    if (rows.some((r) => Math.abs(r.cy - origin.y) < UNIT * 0.45 && /달성|개방/.test(textOf(r.words).replace(/\s/g, '')))) {
      panel.grade = LOCKED;
      return panel;
    }
    panel.grade = await readGrade(img, origin);
    for (const [i, y] of LINE_Y.entries()) panel.lines[i] = await readLine(img, origin, rows, y);
    return panel;
  };
  const panels = { pot: await readPanel(pot), add: await readPanel(add) };

  const itemName = pot.x + ITEM_BOX.x0 * UNIT > -UNIT * 0.2
    ? await readText(img, boxAt(pot, ITEM_BOX), 'kor') : '';
  const slot = slotFromName(itemName, selectedColumn(img, pot)) ?? guessSlot(panels.pot, panels.add);
  return { found: true, slot, ...panels };
}
