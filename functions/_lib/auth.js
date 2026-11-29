// 后台会话：HMAC 签名的过期时间戳放在 HttpOnly Cookie 里，无状态、不需要 KV
const COOKIE = "yr_admin";
const enc = new TextEncoder();

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function secretOf(env) {
  return env.ADMIN_SECRET || "";
}

export async function issueToken(env, hours = 12) {
  if (!secretOf(env)) throw new Error("ADMIN_SECRET 未配置");
  const exp = String(Date.now() + hours * 3600 * 1000);
  return exp + "." + (await hmac(secretOf(env), exp));
}

export async function verifyToken(env, token) {
  if (!token || !secretOf(env)) return false;
  const dot = token.indexOf(".");
  if (dot < 1) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d+$/.test(payload) || Number(payload) < Date.now()) return false;
  return safeEqual(sig, await hmac(secretOf(env), payload));
}

export function readCookie(request, name = COOKIE) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}

// sameSite：同源部署用 Lax；后台在另一个域（GitHub Pages + Worker）时必须 None 且带 Secure。
export function cookieHeader(token, { maxAgeSec = 43200, secure = true, sameSite = "Lax" } = {}) {
  return (
    COOKIE + "=" + encodeURIComponent(token) +
    "; Path=/; HttpOnly; SameSite=" + sameSite + "; Max-Age=" + maxAgeSec +
    (secure ? "; Secure" : "")
  );
}

export const clearCookieHeader = (secure = true, sameSite = "Lax") =>
  COOKIE + "=; Path=/; HttpOnly; SameSite=" + sameSite + "; Max-Age=0" + (secure ? "; Secure" : "");

export async function verifyPassword(env, given) {
  const want = env.ADMIN_PASSWORD || "";
  if (!want || typeof given !== "string" || !given) return false;
  return safeEqual(await sha256(given), await sha256(want));
}

export async function isAdmin(request, env) {
  return verifyToken(env, readCookie(request));
}
