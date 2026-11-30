/* 全站播放引擎：一个 <audio> + 顶部灵动岛 + 首页卡片。
   软导航（pjax.js）只替换 <main>，这个实例跨页面存活，所以翻页不断歌。 */
(function () {
  "use strict";

  if (window.NowPlayer) return;

  var script = document.querySelector('script[src*="assets/js/player.js"]');
  var BASE = script ? script.src.replace(/assets\/js\/player\.js(\?.*)?$/, "") : "/";
  var API = BASE + "api/music?";
  var KEY = "music-now";
  var MODE_KEY = "music-mode";
  var MODES = ["list", "one", "shuffle"];

  var audio = document.createElement("audio");
  audio.id = "np-audio";
  audio.preload = "none";
  audio.hidden = true;
  document.body.appendChild(audio);

  var S = { tracks: null, index: -1, track: readTrack(), mode: readMode(), lrc: [], line: "" };
  var subs = [];
  var lyricTimer = null;
  var busy = false;

  audio.volume = readVol();

  function readTrack() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && v.id ? v : null; } catch (e) { return null; }
  }
  function saveTrack(t) {
    S.track = t;
    try {
      localStorage.setItem(KEY, JSON.stringify(t));
      localStorage.setItem("music-last", String(t.id));
    } catch (e) {}
  }
  function readMode() {
    try { var m = localStorage.getItem(MODE_KEY); return MODES.indexOf(m) >= 0 ? m : "list"; } catch (e) { return "list"; }
  }
  function readVol() {
    try { var v = Number(localStorage.getItem("music-vol")); return v > 0 && v <= 1 ? v : 0.7; } catch (e) { return 0.7; }
  }
  function get(params) {
    return fetch(API + new URLSearchParams(params).toString(), { credentials: "same-origin" }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || d.ok === false) throw new Error(d.error || "HTTP " + r.status);
        return d;
      });
    });
  }
  function label(t) { return t ? t.name + (t.artist ? " · " + t.artist : "") : ""; }

  /* ---------- 订阅 ---------- */
  function snapshot() {
    return {
      tracks: S.tracks || [],
      index: S.index,
      track: S.track,
      mode: S.mode,
      playing: !!audio.src && !audio.paused,
      armed: !!audio.src,
      currentTime: audio.currentTime || 0,
      duration: audio.duration || (S.track && S.track.duration ? S.track.duration / 1000 : 0),
      volume: audio.volume,
      muted: audio.muted,
      lyric: S.line
    };
  }
  function emit() {
    var s = snapshot();
    for (var i = 0; i < subs.length; i++) { try { subs[i](s); } catch (e) {} }
    paintIsland(s);
    paintCard(s);
  }
  function on(fn) { subs.push(fn); fn(snapshot()); return function () { off(fn); }; }
  function off(fn) { var i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }

  /* ---------- 歌词 ---------- */
  function parseLrc(text) {
    var out = [];
    String(text || "").split(/\r?\n/).forEach(function (line) {
      var m;
      var re = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
      var times = [];
      while ((m = re.exec(line))) {
        var f = m[3] || "";
        var ms = f ? parseInt(f.length === 2 ? f + "0" : f, 10) : 0;
        times.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + ms / 1000);
      }
      var word = line.replace(/\[[^\]]*\]/g, "").trim();
      if (!word) return;
      times.forEach(function (t) { out.push({ t: t, s: word }); });
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }
  function lineAt(seconds) {
    var cur = "";
    for (var i = 0; i < S.lrc.length; i++) { if (S.lrc[i].t <= seconds + 0.15) cur = S.lrc[i].s; else break; }
    return cur;
  }
  function tickLyric() {
    if (!S.lrc.length) { if (S.line !== "") { S.line = ""; emit(); } return; }
    var next = lineAt(audio.currentTime);
    if (next && next !== S.line) { S.line = next; emit(); }
  }
  function startLyric() {
    stopLyric();
    tickLyric();
    lyricTimer = setInterval(tickLyric, 250);
  }
  function stopLyric() { if (lyricTimer) { clearInterval(lyricTimer); lyricTimer = null; } }

  function loadLyric(track) {
    S.lrc = [];
    S.line = "";
    get({ action: "lyric", id: track.id }).then(function (d) {
      S.lrc = parseLrc(d.lrc);
      tickLyric();
      emit();
    }).catch(function () { emit(); });
  }

  /* ---------- 歌单与播放 ---------- */
  function loadPlaylist() {
    if (S.tracks) return Promise.resolve(S.tracks);
    return get({ action: "playlist" }).then(function (d) {
      S.tracks = (d.tracks || []).map(function (t) {
        return { id: t.id, name: t.name, artist: t.artist, album: t.album, cover: t.cover, duration: t.duration };
      });
      var last = null;
      try { last = localStorage.getItem("music-last"); } catch (e) {}
      for (var i = 0; i < S.tracks.length; i++) { if (String(S.tracks[i].id) === String(last)) { S.index = i; break; } }
      emit();
      return S.tracks;
    });
  }

  function playAt(i) {
    return loadPlaylist().then(function (list) {
      if (!list.length) throw new Error("歌单是空的");
      var t = list[(i + list.length) % list.length];
      return playTrack(t, (i + list.length) % list.length);
    }).catch(function (err) { fail(err); });
  }

  function playTrack(track, index) {
    if (!track || busy) return Promise.resolve();
    busy = true;
    openIsland(true);
    S.track = track;
    if (typeof index === "number") S.index = index;
    S.line = "连接音乐云端…";
    emit();
    return get({ action: "url", id: track.id }).then(function (d) {
      if (!d.url) throw new Error("这首歌暂时拿不到音源");
      saveTrack(track);
      audio.src = d.url;
      return audio.play();
    }).then(function () {
      loadLyric(track);
    }).catch(function (err) {
      S.line = (err && err.message) || "播放失败";
      emit();
    }).then(function () {
      busy = false;
      maybeMediaSession();
      paintIsland(snapshot());
      paintCard(snapshot());
    });
  }

  function fail(err) {
    openIsland(true);
    S.line = (err && err.message) || "拿不到歌单";
    emit();
  }

  function step(delta) {
    return loadPlaylist().then(function (list) {
      if (!list.length) throw new Error("歌单是空的");
      var j;
      if (S.mode === "shuffle" && list.length > 1) {
        do { j = Math.floor(Math.random() * list.length); } while (j === S.index);
      } else {
        var base = S.index < 0 ? (delta > 0 ? -1 : 0) : S.index;
        j = (base + delta + list.length) % list.length;
      }
      return playTrack(list[j], j);
    }).catch(fail);
  }

  function toggle() {
    if (!audio.src) {
      if (S.index >= 0) return playAt(S.index);
      if (S.track) {
        var i = -1;
        var list = S.tracks || [];
        for (var k = 0; k < list.length; k++) { if (list[k].id === S.track.id) { i = k; break; } }
        return i >= 0 ? playTrack(list[i], i) : playTrack(S.track, -1);
      }
      return loadPlaylist().then(function (list) { return list.length ? playTrack(list[0], 0) : null; }).catch(fail);
    }
    if (audio.paused) return audio.play().catch(function () {});
    audio.pause();
    return Promise.resolve();
  }

  function setMode(m) {
    if (MODES.indexOf(m) < 0) return;
    S.mode = m;
    try { localStorage.setItem(MODE_KEY, m); } catch (e) {}
    emit();
  }
  function cycleMode() { setMode(MODES[(MODES.indexOf(S.mode) + 1) % MODES.length]); }

  function seek(seconds) {
    if (!audio.duration) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration - 0.2, seconds));
    emit();
  }
  function setVolume(v) {
    var n = Math.max(0, Math.min(1, Number(v)));
    audio.volume = n;
    audio.muted = n === 0 ? audio.muted : false;
    try { localStorage.setItem("music-vol", String(n)); } catch (e) {}
    emit();
  }
  function toggleMute() { audio.muted = !audio.muted; emit(); }
  function stop() {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    S.lrc = [];
    S.line = "";
    stopLyric();
    openIsland(false);
    emit();
  }

  /* ---------- 灵动岛 ---------- */
  function island() { return document.getElementById("np-island"); }

  function openIsland(on) {
    var el = island();
    document.documentElement.classList.toggle("island-on", !!on);
    if (!el) return;
    el.classList.toggle("is-on", !!on);
    el.setAttribute("aria-hidden", on ? "false" : "true");
  }

  function paintIsland(s) {
    var el = island();
    if (!el) return;
    var cover = document.getElementById("nb-cover");
    var img = cover ? cover.querySelector("img") : null;
    var lyric = document.getElementById("nb-lyric");
    var track = document.getElementById("nb-track");
    var fill = document.getElementById("nb-progress");
    var btn = document.getElementById("nb-play");

    if (s.track) {
      if (img && s.track.cover && img.getAttribute("src") !== s.track.cover) img.src = s.track.cover;
      if (img) img.hidden = !s.track.cover;
      if (track) track.textContent = label(s.track);
    }
    if (lyric) lyric.textContent = s.lyric || (s.track ? label(s.track) : "在听什么");
    if (fill) fill.style.width = s.duration ? Math.min(100, (s.currentTime / s.duration) * 100).toFixed(2) + "%" : "0%";
    el.classList.toggle("is-playing", !!s.playing);
    if (btn) {
      btn.setAttribute("aria-label", s.playing ? "暂停" : "播放");
      btn.setAttribute("aria-pressed", s.playing ? "true" : "false");
    }
    if (s.armed && !el.classList.contains("is-on")) openIsland(true);
    if (!s.armed && !s.playing && !S.track) openIsland(false);
  }

  function bindIsland() {
    var el = island();
    if (!el || el.dataset.bound === "1") return;
    el.dataset.bound = "1";
    var b = function (id) { return document.getElementById(id); };
    if (b("nb-play")) b("nb-play").addEventListener("click", function () { toggle(); });
    if (b("nb-prev")) b("nb-prev").addEventListener("click", function () { step(-1); });
    if (b("nb-next")) b("nb-next").addEventListener("click", function () { step(1); });
    if (b("nb-close")) b("nb-close").addEventListener("click", function () { stop(); });
  }

  /* ---------- 首页卡片 ---------- */
  function paintCard(s) {
    var btn = document.getElementById("mc-play");
    if (!btn) return;
    btn.textContent = s.playing ? "暂停" : "播放";
    if (!s.track) return;
    var title = document.getElementById("mc-title");
    var sub = document.getElementById("mc-sub");
    var cover = document.getElementById("mc-cover");
    if (title) title.textContent = s.track.name;
    if (sub) sub.textContent = (s.track.artist || "我的歌单") + (s.playing ? " · 正在播放" : " · 点播放继续");
    if (cover && s.track.cover && cover.getAttribute("src") !== s.track.cover) {
      cover.src = s.track.cover;
      cover.hidden = false;
    }
  }
  function bindCard() {
    var btn = document.getElementById("mc-play");
    if (!btn || btn.dataset.bound === "1") return;
    btn.dataset.bound = "1";
    btn.disabled = false;
    btn.addEventListener("click", function () { toggle(); });
  }

  /* ---------- 系统媒体控制 ---------- */
  function maybeMediaSession() {
    if (!("mediaSession" in navigator) || !S.track) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: S.track.name || "",
        artist: S.track.artist || "",
        album: S.track.album || "",
        artwork: S.track.cover ? [{ src: S.track.cover, sizes: "300x300" }] : []
      });
    } catch (e) {}
  }
  if ("mediaSession" in navigator) {
    var ms = function (action, fn) { try { navigator.mediaSession.setActionHandler(action, fn); } catch (e) {} };
    ms("play", function () { audio.play().catch(function () {}); });
    ms("pause", function () { audio.pause(); });
    ms("nexttrack", function () { step(1); });
    ms("previoustrack", function () { step(-1); });
  }

  /* ---------- audio 事件 ---------- */
  audio.addEventListener("play", function () { openIsland(true); startLyric(); emit(); });
  audio.addEventListener("pause", function () { stopLyric(); emit(); });
  audio.addEventListener("timeupdate", emit);
  audio.addEventListener("loadedmetadata", emit);
  audio.addEventListener("ended", function () {
    if (S.mode === "one") { audio.currentTime = 0; audio.play().catch(function () {}); return; }
    step(1);
  });

  /* 软导航后重新认领新 DOM */
  function refresh() { bindIsland(); bindCard(); emit(); }
  document.addEventListener("pjax:load", refresh);
  window.addEventListener("popstate", refresh);

  window.NowPlayer = {
    on: on, off: off, get: snapshot,
    loadPlaylist: loadPlaylist, playAt: playAt, play: playTrack,
    toggle: toggle, step: step, next: function () { return step(1); }, prev: function () { return step(-1); },
    setMode: setMode, cycleMode: cycleMode, seek: seek,
    setVolume: setVolume, toggleMute: toggleMute, stop: stop,
    audio: audio
  };

  bindIsland();
  bindCard();
  if (S.track) { openIsland(false); }
  emit();
})();
