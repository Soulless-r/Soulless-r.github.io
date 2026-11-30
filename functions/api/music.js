// /api/music
//   把自建的网易云 API（NeteaseCloudMusicApi）收在 Worker 后面：前端只跟本站同源说话，
//   API 地址和 cookie 都不进浏览器，顺带加上边缘缓存。
//   GET ?action=playlist&id=<歌单 id>   → { ok, playlist, tracks[] }
//   GET ?action=url&id=<歌曲 id>        → { ok, url, br }
//   GET ?action=lyric&id=<歌曲 id>      → { ok, lrc }
// 需要环境变量：MUSIC_API（必填，形如 https://music-api.example.com）
//              MUSIC_COOKIE（可选，网易云登录 cookie，影响能拿到多高码率 / 部分版权曲）
//              MUSIC_PLAYLIST（可选，默认歌单 id，前端不传时用它）
import { json, bad, clean } from "../_lib/util.js";

const ACTIONS = { playlist: 1, url: 1, lyric: 1 };
const TTL = { playlist: 300, url: 60, lyric: 3600 };

function base(env) {
  return String(env.MUSIC_API || "").replace(/\/+$/, "");
}

async function upstream(env, path, params, ttl) {
  const url = new URL(base(env) + path);
  Object.keys(params).forEach(function (k) {
    if (params[k] !== undefined && params[k] !== null && params[k] !== "") url.searchParams.set(k, params[k]);
  });

  const cache = caches.default;
  const key = new Request(url.toString(), { method: "GET", headers: { "x-music-key": "1" } });
  const hit = await cache.match(key);
  if (hit) return hit;

  const headers = { accept: "application/json", "user-agent": "yaoran-site" };
  if (env.MUSIC_COOKIE) headers.cookie = env.MUSIC_COOKIE;
  const res = await fetch(url.toString(), { headers: headers });
  if (!res.ok) throw new Error("上游 " + res.status);
  const out = new Response(await res.text(), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=" + (ttl || 60) },
  });
  try {
    await cache.put(key, out.clone());
  } catch (e) {}
  return out;
}

function cover(url) {
  if (!url) return "";
  return String(url).replace(/^http:\/\//, "https://") + "?param=300y300";
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const action = clean(url.searchParams.get("action"), 16);
  if (!ACTIONS[action]) return bad("action 只能是 playlist / url / lyric");

  if (!base(env)) {
    return bad("还没配 MUSIC_API：在 Cloudflare 给 yaoran-api 加环境变量 MUSIC_API（自建网易云 API 的地址）后就能用了", 503);
  }

  const id = clean(url.searchParams.get("id"), 32) || (action === "playlist" ? clean(env.MUSIC_PLAYLIST, 32) : "");
  if (!/^\d{1,20}$/.test(id)) return bad("id 不对");

  try {
    if (action === "playlist") {
      const detail = await (await upstream(env, "/playlist/detail", { id: id }, TTL.playlist)).json();
      const p = (detail && detail.playlist) || null;
      if (!p) return bad("这个歌单读不出来，可能是 id 不对或歌单不公开", 404);
      let songs = (p.tracks || []).slice();
      if (!songs.length) {
        try {
          const all = await (await upstream(env, "/playlist/track/all", { id: id, limit: 500 }, TTL.playlist)).json();
          songs = (all && all.songs) || [];
        } catch (e) { songs = []; }
      }
      return json({
        ok: true,
        playlist: {
          id: String(p.id),
          name: p.name || "未命名歌单",
          cover: cover(p.coverImgUrl),
          desc: p.description || "",
          count: p.trackCount || songs.length,
          creator: (p.creator && p.creator.nickname) || "",
        },
        tracks: songs.map(function (s) {
          const ar = (s.ar || s.artists || []).map(function (a) { return a.name; }).filter(Boolean).join(" / ");
          const al = s.al || s.album || {};
          return {
            id: String(s.id),
            name: s.name || "未命名",
            artist: ar || "未知艺人",
            album: al.name || "",
            cover: cover(al.picUrl || (s.al && s.al.picUrl) || ""),
            duration: s.dt || s.duration || 0,
          };
        }),
      });
    }

    if (action === "url") {
      let data = null;
      try {
        const r1 = await (await upstream(env, "/song/url/v1", { id: id, level: "standard" }, TTL.url)).json();
        data = r1 && r1.data && r1.data[0];
      } catch (e) { data = null; }
      if (!data || !data.url) {
        const r2 = await (await upstream(env, "/song/url", { id: id }, TTL.url)).json();
        data = (r2 && r2.data && r2.data[0]) || {};
      }
      if (!data.url) return bad("这首歌拿不到播放地址（可能要会员或已下架）", 404);
      return json({ ok: true, url: String(data.url).replace(/^http:\/\//, "https://"), br: data.br || 0 });
    }

    const lyr = await (await upstream(env, "/lyric", { id: id }, TTL.lyric)).json();
    const lrc = (lyr && ((lyr.lrc && lyr.lrc.lyric) || (lyr.klyric && lyr.klyric.lyric))) || "";
    return json({ ok: true, lrc: lrc });
  } catch (e) {
    return bad("连不上音乐 API：" + (e && e.message ? e.message : "未知错误"), 502);
  }
}
