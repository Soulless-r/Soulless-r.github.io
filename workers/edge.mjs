// yaoran-edge：站点与 API 跨域时统一收口 CORS 的边缘层。
// 前端域名换了只改这里，不用重新打包 functions/。
const ALLOW = new Set([
  "https://wyr.de5.net",
  "https://www.wyr.de5.net",
  "https://soulless-r.github.io"
]);

const CORS = {
  "access-control-allow-origin": "",
  "access-control-allow-credentials": "true",
  "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
  "access-control-allow-headers": "content-type,accept",
  "access-control-max-age": "86400",
  "vary": "Origin"
};

const CORS_KEYS = Object.keys(CORS);

export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin") || "";
    const ok = ALLOW.has(origin);

    if (request.method === "OPTIONS") {
      const headers = ok ? { ...CORS, "access-control-allow-origin": origin } : { vary: "Origin" };
      return new Response(null, { status: ok ? 204 : 403, headers });
    }

    const res = await env.API.fetch(request);
    const headers = new Headers(res.headers);
    const cookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const k of CORS_KEYS) headers.delete(k);
    headers.delete("set-cookie");
    for (const c of cookies) headers.append("set-cookie", c);
    if (ok) {
      headers.set("access-control-allow-origin", origin);
      headers.set("access-control-allow-credentials", CORS["access-control-allow-credentials"]);
      headers.set("access-control-allow-methods", CORS["access-control-allow-methods"]);
      headers.set("access-control-allow-headers", CORS["access-control-allow-headers"]);
      headers.set("access-control-max-age", CORS["access-control-max-age"]);
    }
    headers.set("vary", "Origin");
    return new Response(res.body, { status: res.status, headers });
  }
};
