const ITERATIONS = 600_000;

/** 비밀번호 원문 대신 보낼 값. 무거운 계산을 브라우저가 맡아 무료 서버의 CPU 제한(10ms)에 걸리지 않습니다. */
async function deriveKey(id, password) {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const salt = enc.encode(`topgun-cube:${id.normalize('NFC').trim().toLowerCase()}`);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, material, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function call(method, path, body, extra = {}) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body && JSON.stringify(body),
      ...extra,
    });
  } catch {
    throw new Error('서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw Object.assign(new Error(data?.error ?? '서버에 연결하지 못했어요.'), { status: res.status });
  return data;
}

export const me = () => call('GET', 'me');
export const signup = async (id, pw, code, share) => call('POST', 'signup', { id, key: await deriveKey(id, pw), code, share });
export const login = async (id, pw) => call('POST', 'login', { id, key: await deriveKey(id, pw) });
export const logout = () => call('POST', 'logout', {});
export const setShared = (shared) => call('PUT', 'share', { shared });
export const guildSlot = (slot) => call('GET', `guild?slot=${encodeURIComponent(slot)}`);
export const saveRecord = (data, extra) => call('PUT', 'record', data, extra);
