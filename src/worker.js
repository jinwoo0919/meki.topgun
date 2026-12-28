import { slotById } from '../public/js/data.js';
import { validateData } from './validate.js';

const SESSION_DAYS = 30;
const MAX_RECORDS = 60;
const COOKIE = 'session';
const enc = new TextEncoder();

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));

async function sameText(a, b) {
  const [x, y] = await Promise.all([a, b].map((t) => crypto.subtle.digest('SHA-256', enc.encode(t))));
  return crypto.subtle.timingSafeEqual(x, y);
}

const koreaDay = (now) => new Date(now + 9 * 3600e3).toISOString().slice(0, 10);

function parseId(value) {
  const name = String(value ?? '').normalize('NFC').trim();
  if (!/^[0-9A-Za-z가-힣_]{2,20}$/.test(name)) throw new ApiError(400, '아이디는 한글·영문·숫자 2~20자로 입력해 주세요.');
  return { name, nameKey: name.toLowerCase() };
}

// 비밀번호 원문은 서버로 오지 않습니다. 브라우저가 PBKDF2로 늘린 256비트 값만 받습니다. (public/js/account.js)
function parseKey(value) {
  if (!/^[0-9a-f]{64}$/.test(value ?? '')) throw new ApiError(400, '잘못된 요청이에요.');
  return value;
}

/** windowMs 안에 limit번을 넘으면 막습니다. 시도 자체를 원자적으로 세므로 동시 요청으로 우회할 수 없습니다. */
async function throttle(env, key, limit, windowMs, now) {
  const row = await env.DB.prepare(
    `INSERT INTO attempts (key, count, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN reset_at <= ?3 THEN 1 ELSE count + 1 END,
       reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END
     RETURNING count`,
  ).bind(key, now + windowMs, now).first();
  if (row.count > limit) throw new ApiError(429, '시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.');
}

const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

async function startSession(env, user, now) {
  const token = randomHex(32);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    env.DB.prepare('DELETE FROM attempts WHERE reset_at <= ?').bind(now),
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(await sha256(token), user.id, now + SESSION_DAYS * 864e5),
  ]);
  return json(await profile(env, user), 200, { 'set-cookie': cookie(token, SESSION_DAYS * 86400) });
}

const readToken = (request) => (request.headers.get('cookie') ?? '').match(/(?:^|;\s*)session=([0-9a-f]{64})/)?.[1];

async function currentUser(request, env, now) {
  const token = readToken(request);
  if (!token) return null;
  return env.DB.prepare(
    'SELECT u.id, u.name, u.shared FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
  ).bind(await sha256(token), now).first();
}

async function requireUser(request, env, now) {
  const user = await currentUser(request, env, now);
  if (!user) throw new ApiError(401, '다시 로그인해 주세요.');
  return user;
}

async function profile(env, user) {
  const { results } = await env.DB.prepare(
    'SELECT day, data, updated_at FROM records WHERE user_id = ? ORDER BY day DESC LIMIT ?',
  ).bind(user.id, MAX_RECORDS).all();
  return {
    user: user.name,
    shared: user.shared === 1,
    records: results.map((r) => ({ day: r.day, updatedAt: r.updated_at, ...JSON.parse(r.data) })),
  };
}

async function signup(body, request, env, now) {
  const { name, nameKey } = parseId(body.id);
  const key = parseKey(body.key);
  if (!env.GUILD_CODE) throw new ApiError(503, '길드 가입 코드가 아직 설정되지 않았어요.');
  await throttle(env, `signup:${request.headers.get('cf-connecting-ip')}`, 20, 3600e3, now);
  if (!(await sameText(String(body.code ?? '').trim(), env.GUILD_CODE))) throw new ApiError(403, '길드 가입 코드가 맞지 않아요.');

  const salt = randomHex(16);
  const user = await env.DB.prepare(
    `INSERT INTO users (name, name_key, salt, pw_hash, created_at, shared) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(name_key) DO UPDATE SET salt = excluded.salt, pw_hash = excluded.pw_hash, shared = excluded.shared WHERE users.pw_hash IS NULL
     RETURNING id, name, shared`,
  ).bind(name, nameKey, salt, await sha256(salt + key), now, body.share === false ? 0 : 1).first();
  if (!user) throw new ApiError(409, '이미 있는 아이디예요.');
  return startSession(env, user, now);
}

async function login(body, request, env, now) {
  const { nameKey } = parseId(body.id);
  const key = parseKey(body.key);
  const ip = request.headers.get('cf-connecting-ip');
  await throttle(env, `login-ip:${ip}`, 60, 15 * 60e3, now);
  await throttle(env, `login:${nameKey}:${ip}`, 10, 15 * 60e3, now);
  const user = await env.DB.prepare('SELECT id, name, shared, salt, pw_hash FROM users WHERE name_key = ?').bind(nameKey).first();
  const ok = await sameText(await sha256((user?.salt ?? 'none') + key), user?.pw_hash ?? 'none');
  if (!ok) throw new ApiError(401, '아이디 또는 비밀번호가 맞지 않아요.');
  return startSession(env, user, now);
}

async function logout(request, env) {
  const token = readToken(request);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
}

async function saveRecord(body, env, user, now) {
  const data = validateData(body);
  if (!data) throw new ApiError(400, '저장할 수 없는 데이터예요.');
  const day = koreaDay(now);
  await env.DB.prepare(
    `INSERT INTO records (user_id, day, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, day) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).bind(user.id, day, JSON.stringify(data), now).run();
  return json({ day, updatedAt: now });
}

/** 공개한 길드원들의 최근 기록에서 한 부위만 꺼냅니다. 메모는 보내지 않습니다. */
async function guildSlot(slot, env, user) {
  if (!Object.hasOwn(slotById, slot ?? '')) throw new ApiError(400, '없는 부위예요.');
  const { results } = await env.DB.prepare(
    `SELECT u.name, r.day, json_extract(r.data, '$.stat') AS stat,
            json_extract(i.value, '$.pot') AS pot, json_extract(i.value, '$.add') AS addi
     FROM users u
     JOIN records r ON r.user_id = u.id AND r.day = (SELECT MAX(day) FROM records WHERE user_id = u.id)
     JOIN json_each(r.data, '$.items') i
     WHERE u.shared = 1 AND u.id <> ? AND json_extract(i.value, '$.slot') = ?
     LIMIT 300`,
  ).bind(user.id, slot).all();
  return json({
    members: results.map((r) => ({ name: r.name, day: r.day, stat: r.stat, pot: JSON.parse(r.pot), add: JSON.parse(r.addi) })),
  });
}

async function setShared(body, env, user) {
  if (typeof body.shared !== 'boolean') throw new ApiError(400, '잘못된 요청이에요.');
  await env.DB.prepare('UPDATE users SET shared = ? WHERE id = ?').bind(body.shared ? 1 : 0, user.id).run();
  return json({ shared: body.shared });
}

async function readBody(request) {
  // JSON 요청만 받으면 다른 사이트의 폼으로는 요청을 위조할 수 없습니다.
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new ApiError(415, '잘못된 요청이에요.');
  const text = await request.text();
  if (text.length > 40_000) throw new ApiError(413, '데이터가 너무 커요.');
  try {
    const body = JSON.parse(text);
    if (body && typeof body === 'object') return body;
  } catch { /* 아래에서 처리 */ }
  throw new ApiError(400, '잘못된 요청이에요.');
}

async function handle(request, env) {
  const { pathname, searchParams } = new URL(request.url);
  const route = `${request.method} ${pathname}`;
  const now = Date.now();

  if (route === 'GET /api/me') {
    const user = await currentUser(request, env, now);
    return json(user ? await profile(env, user) : { user: null, records: [] });
  }
  if (route === 'POST /api/signup') return signup(await readBody(request), request, env, now);
  if (route === 'POST /api/login') return login(await readBody(request), request, env, now);
  if (route === 'POST /api/logout') { await readBody(request); return logout(request, env); }
  if (route === 'PUT /api/record') {
    const body = await readBody(request);
    return saveRecord(body, env, await requireUser(request, env, now), now);
  }
  if (route === 'GET /api/guild') return guildSlot(searchParams.get('slot'), env, await requireUser(request, env, now));
  if (route === 'PUT /api/share') {
    const body = await readBody(request);
    return setShared(body, env, await requireUser(request, env, now));
  }
  throw new ApiError(404, '없는 주소예요.');
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (e) {
      if (e instanceof ApiError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: '서버에 문제가 생겼어요. 잠시 뒤에 다시 해 주세요.' }, 500);
    }
  },
};
