/* 音乐页：歌单 + 播放器 + 歌词。数据全部经 /api/music 由 Worker 代理到自建网易云 API。 */
(function () {
  var AUDIO = document.getElementById("mu-audio");
  if (!AUDIO) return;

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    cover: $("mu-cover"), playlist: $("mu-playlist"), title: $("mu-title"), artist: $("mu-artist"),
    cur: $("mu-cur"), dur: $("mu-dur"), seek: $("mu-seek"), play: $("mu-play"), prev: $("mu-prev"),
    next: $("mu-next"), mode: $("mu-mode"), mute: $("mu-mute"), vol: $("mu-vol"), list: $("mu-list"),
    listToggle: $("mu-list-toggle"), tracks: $("mu-tracks"), listTitle: $("mu-list-title"),
    listCount: $("mu-list-count"), lyric: $("mu-lyric"), lyricLine: $("mu-lyric-line"),
    setup: $("mu-setup"), setupMsg: $("mu-setup-msg"), stage: $("music")
  };

  var state = { tracks: [], index: -1, mode: "list", playing: false, lrc: [], lyricTimer: 0, dragging: false };
  var MODES = ["list", "one", "shuffle"];
  var MODE_TEXT = { list: "列表循环", one: "单曲循环", shuffle: "随机播放" };

  function fmt(s) {
    s = Math.max(0, Math.floor(s || 0));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  function request(params) {
    var q = Object.keys(params).map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&");
    return fetch("api/music?" + q, { credentials: "same-origin" }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; })
        .then(function (d) { if (!r.ok || d.ok === false) throw new Error(d.error || ("HTTP " + r.status)); return d; });
    });
  }

  function showSetup(msg) {
    el.setup.hidden = false;
    el.stage.hidden = true;
    el.list.hidden = true;
    if (msg) el.setupMsg.textContent = msg;
    el.playlist.textContent = "还没连上";
    el.title.textContent = "—";
    el.artist.textContent = "按下面的步骤配一下就能听了";
  }

  function setMode(m) {
    state.mode = m;
    el.mode.textContent = MODE_TEXT[m];
    el.mode.setAttribute("aria-label", MODE_TEXT[m]);
    try { localStorage.setItem("music-mode", m); } catch (e) {}
  }

  function renderList() {
    el.tracks.textContent = "";
    state.tracks.forEach(function (t, i) {
      var li = document.createElement("li");
      li.className = "mu-track" + (i === state.index ? " is-on" : "");
      li.innerHTML = '<span class="mt-idx mono">' + String(i + 1).padStart(2, "0") + "</span>" +
        '<span class="mt-name">' + t.name + "</span>" +
        '<span class="mt-artist">' + t.artist + "</span>" +
        '<span class="mt-dur mono">' + fmt((t.duration || 0) / 1000) + "</span>";
      li.addEventListener("click", function () { play(i); });
      el.tracks.appendChild(li);
    });
    el.listCount.textContent = state.tracks.length + " 首";
  }

  function highlight() {
    Array.prototype.forEach.call(el.tracks.children, function (li, i) {
      li.classList.toggle("is-on", i === state.index);
    });
  }

  function parseLrc(text) {
    var out = [];
    String(text || "").split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\](.*)$/);
      if (!m) return;
      var t = parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + (m[3] ? parseInt(m[3], 10) / 1000 : 0);
      var s = m[4].trim();
      if (s) out.push({ t: t, s: s });
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }

  function tickLyric() {
    if (!state.lrc.length) return;
    var now = AUDIO.currentTime;
    var idx = -1;
    for (var i = 0; i < state.lrc.length; i++) { if (state.lrc[i].t <= now) idx = i; else break; }
    if (idx < 0) return;
    if (el.lyricLine.dataset.i === String(idx)) return;
    el.lyricLine.dataset.i = String(idx);
    el.lyricLine.textContent = state.lrc[idx].s;
    el.lyricLine.classList.remove("is-active");
    void el.lyricLine.offsetWidth;
    el.lyricLine.classList.add("is-active");
  }

  function loadLyric(track) {
    state.lrc = [];
    el.lyricLine.dataset.i = "";
    el.lyricLine.textContent = "暂无歌词";
    request({ action: "lyric", id: track.id }).then(function (d) {
      state.lrc = parseLrc(d.lrc);
      if (!state.lrc.length) { el.lyricLine.textContent = "纯音乐，没有歌词"; return; }
      el.lyricLine.textContent = state.lrc[0].s;
    }).catch(function () { el.lyricLine.textContent = "歌词读取失败"; });
    clearInterval(state.lyricTimer);
    state.lyricTimer = setInterval(tickLyric, 250);
  }

  function play(i) {
    var t = state.tracks[i];
    if (!t) return;
    state.index = i;
    highlight();
    el.title.textContent = t.name;
    el.artist.textContent = t.artist + (t.album ? " · " + t.album : "");
    if (t.cover) el.cover.src = t.cover;
    el.dur.textContent = fmt((t.duration || 0) / 1000);
    loadLyric(t);
    el.play.disabled = true;
    request({ action: "url", id: t.id }).then(function (d) {
      AUDIO.src = d.url;
      AUDIO.play().catch(function () {});
      el.play.disabled = false;
      try {
        localStorage.setItem("music-last", t.id);
        localStorage.setItem("music-now", JSON.stringify({ id: t.id, name: t.name, artist: t.artist, cover: t.cover || "" }));
      } catch (e) {}
    }).catch(function (e) {
      el.artist.textContent = "放不了：" + e.message;
      el.play.disabled = false;
    });
  }

  function next(step) {
    if (!state.tracks.length) return;
    var i;
    if (state.mode === "shuffle") {
      do { i = Math.floor(Math.random() * state.tracks.length); }
      while (state.tracks.length > 1 && i === state.index);
    } else {
      i = (state.index + step + state.tracks.length) % state.tracks.length;
    }
    play(i);
  }

  function setPlaying(on) {
    state.playing = on;
    el.stage.classList.toggle("is-playing", on);
    el.play.setAttribute("aria-label", on ? "暂停" : "播放");
  }

  el.play.addEventListener("click", function () {
    if (!AUDIO.src) { next(1); return; }
    if (AUDIO.paused) AUDIO.play().catch(function () {}); else AUDIO.pause();
  });
  el.prev.addEventListener("click", function () { next(-1); });
  el.next.addEventListener("click", function () { next(1); });
  el.mode.addEventListener("click", function () {
    setMode(MODES[(MODES.indexOf(state.mode) + 1) % MODES.length]);
  });
  el.listToggle.addEventListener("click", function () {
    var open = el.list.hidden;
    el.list.hidden = !open;
    el.listToggle.setAttribute("aria-expanded", String(open));
    if (open) el.list.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  el.seek.addEventListener("input", function () { state.dragging = true; });
  el.seek.addEventListener("change", function () {
    state.dragging = false;
    if (AUDIO.duration) AUDIO.currentTime = (Number(el.seek.value) / 1000) * AUDIO.duration;
  });
  el.vol.addEventListener("input", function () { AUDIO.volume = Number(el.vol.value) / 100; });
  el.mute.addEventListener("click", function () {
    AUDIO.muted = !AUDIO.muted;
    el.mute.classList.toggle("is-off", AUDIO.muted);
  });

  AUDIO.addEventListener("timeupdate", function () {
    if (!state.dragging && AUDIO.duration) {
      el.seek.value = String(Math.round((AUDIO.currentTime / AUDIO.duration) * 1000));
    }
    el.cur.textContent = fmt(AUDIO.currentTime);
  });
  AUDIO.addEventListener("loadedmetadata", function () { el.dur.textContent = fmt(AUDIO.duration); });
  AUDIO.addEventListener("play", function () { setPlaying(true); });
  AUDIO.addEventListener("pause", function () { setPlaying(false); });
  AUDIO.addEventListener("ended", function () {
    if (state.mode === "one") { AUDIO.currentTime = 0; AUDIO.play().catch(function () {}); return; }
    next(1);
  });

  AUDIO.volume = Number(el.vol.value) / 100;

  var savedMode = null;
  try { savedMode = localStorage.getItem("music-mode"); } catch (e) {}
  setMode(MODES.indexOf(savedMode) >= 0 ? savedMode : "list");

  request({ action: "playlist" }).then(function (d) {
    state.tracks = d.tracks || [];
    el.playlist.textContent = d.playlist.name + (d.playlist.creator ? " · " + d.playlist.creator : "");
    el.listTitle.textContent = d.playlist.name;
    if (d.playlist.cover) el.cover.src = d.playlist.cover;
    if (!state.tracks.length) { showSetup(null); return; }
    renderList();
    var lastId = null;
    try { lastId = localStorage.getItem("music-last"); } catch (e) {}
    var start = 0;
    for (var i = 0; i < state.tracks.length; i++) { if (state.tracks[i].id === lastId) { start = i; break; } }
    state.index = start;
    var t = state.tracks[start];
    el.title.textContent = t.name;
    el.artist.textContent = t.artist + (t.album ? " · " + t.album : "");
    el.dur.textContent = fmt((t.duration || 0) / 1000);
    if (t.cover) el.cover.src = t.cover;
    loadLyric(t);
    highlight();
  }).catch(function (e) {
    showSetup(null);
    var note = document.createElement("p");
    note.className = "muted";
    note.textContent = "（" + e.message + "）";
    el.setup.appendChild(note);
  });
})();
