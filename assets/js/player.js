/* 全局迷你播放器：首页卡片 + 顶部歌词条
   音乐页自己有完整播放器，所以 player.js 在那一页直接退出。 */
(function () {
  "use strict";

  if (document.getElementById("mu-audio")) return;

  var bar = document.getElementById("nowbar");
  if (!bar) return;

  var script = document.querySelector('script[src*="assets/js/player.js"]');
  var BASE = script ? script.src.replace(/assets\/js\/player\.js(\?.*)?$/, "") : "/";
  var API = BASE + "api/music?";
  var KEY = "music-now";

  var elLyric = document.getElementById("nb-lyric");
  var elTrack = document.getElementById("nb-track");
  var btnPlay = document.getElementById("nb-play");
  var btnPrev = document.getElementById("nb-prev");
  var btnNext = document.getElementById("nb-next");
  var btnClose = document.getElementById("nb-close");

  var audio = document.createElement("audio");
  audio.preload = "none";
  audio.hidden = true;
  document.body.appendChild(audio);

  var state = read();
  var tracks = null;
  var lrc = [];
  var timer = null;
  var busy = false;

  function read() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || "null");
      return v && v.id ? v : null;
    } catch (e) {
      return null;
    }
  }
  function write(v) {
    try {
      localStorage.setItem(KEY, JSON.stringify(v));
      localStorage.setItem("music-last", String(v.id));
    } catch (e) {}
  }
  function get(params) {
    return fetch(API + new URLSearchParams(params).toString(), { credentials: "same-origin" }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || d.ok === false) throw new Error(d.error || "HTTP " + r.status);
        return d;
      });
    });
  }
  function label(t) {
    return t.name + (t.artist ? " · " + t.artist : "");
  }

  function showBar(on) {
    bar.hidden = !on;
    document.documentElement.classList.toggle("bar-on", on);
  }

  function setPlaying(on) {
    bar.classList.toggle("is-playing", on);
    btnPlay.setAttribute("aria-label", on ? "暂停" : "播放");
    btnPlay.setAttribute("aria-pressed", on ? "true" : "false");
  }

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
      times.forEach(function (t) { out.push({ t: t, text: word }); });
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }

  function tick() {
    if (!lrc.length) return;
    var t = audio.currentTime + 0.15;
    var cur = lrc[0];
    for (var i = 0; i < lrc.length; i++) {
      if (lrc[i].t <= t) cur = lrc[i];
      else break;
    }
    if (elLyric.textContent !== cur.text) elLyric.textContent = cur.text;
  }
  function startTimer() {
    stopTimer();
    tick();
    timer = setInterval(tick, 250);
  }
  function stopTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  function loadLyric(id) {
    lrc = [];
    elLyric.textContent = "……";
    get({ action: "lyric", id: id }).then(function (d) {
      lrc = parseLrc(d.lrc);
      if (lrc.length) tick();
      else elLyric.textContent = state ? label(state) : "正在播放";
    }).catch(function () {
      elLyric.textContent = state ? label(state) : "正在播放";
    });
  }

  function loadPlaylist() {
    if (tracks) return Promise.resolve(tracks);
    return get({ action: "playlist" }).then(function (d) {
      tracks = (d.tracks || []).map(function (t) {
        return { id: t.id, name: t.name, artist: t.artist, cover: t.cover };
      });
      return tracks;
    });
  }

  function play(track) {
    if (!track || busy) return Promise.resolve();
    busy = true;
    showBar(true);
    elTrack.textContent = label(track);
    elLyric.textContent = "连接音乐云端…";
    return get({ action: "url", id: track.id }).then(function (d) {
      if (!d.url) throw new Error("这首歌暂时拿不到音源");
      state = track;
      write(track);
      audio.src = d.url;
      return audio.play();
    }).then(function () {
      loadLyric(track.id);
    }).catch(function (err) {
      elLyric.textContent = (err && err.message) || "播放失败";
    }).then(function () {
      busy = false;
      paintCard();
    });
  }

  function step(delta) {
    return loadPlaylist().then(function (list) {
      if (!list.length) throw new Error("歌单是空的");
      var i = -1;
      for (var k = 0; k < list.length; k++) {
        if (state && list[k].id === state.id) { i = k; break; }
      }
      var j = i < 0 ? (delta > 0 ? 0 : list.length - 1) : (i + delta + list.length) % list.length;
      return play(list[j]);
    }).catch(function (err) {
      showBar(true);
      elLyric.textContent = (err && err.message) || "拿不到歌单";
    });
  }

  function toggle() {
    if (!audio.src) {
      if (state) return play(state);
      return loadPlaylist().then(function (list) { return play(list[0]); }).catch(function (err) {
        showBar(true);
        elLyric.textContent = (err && err.message) || "拿不到歌单";
      });
    }
    if (audio.paused) return audio.play().catch(function () {});
    audio.pause();
    return Promise.resolve();
  }

  audio.addEventListener("play", function () {
    showBar(true);
    setPlaying(true);
    startTimer();
    paintCard();
  });
  audio.addEventListener("pause", function () {
    setPlaying(false);
    stopTimer();
    paintCard();
  });
  audio.addEventListener("ended", function () { step(1); });

  btnPlay.addEventListener("click", function () { toggle(); });
  btnPrev.addEventListener("click", function () { step(-1); });
  btnNext.addEventListener("click", function () { step(1); });
  btnClose.addEventListener("click", function () {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    showBar(false);
    stopTimer();
    lrc = [];
  });

  /* 首页的音乐卡片 */
  var cardPlay = document.getElementById("mc-play");
  function paintCard() {
    if (!cardPlay) return;
    var title = document.getElementById("mc-title");
    var sub = document.getElementById("mc-sub");
    var cover = document.getElementById("mc-cover");
    if (!state) return;
    if (title) title.textContent = state.name;
    if (sub) {
      sub.textContent = (state.artist || "我的歌单") + (audio.paused ? " · 上次听到这里" : " · 正在播放");
    }
    if (cover && state.cover && cover.getAttribute("src") !== state.cover) {
      cover.src = state.cover;
      cover.hidden = false;
    }
    cardPlay.textContent = audio.paused ? "播放" : "暂停";
  }
  if (cardPlay) {
    cardPlay.disabled = false;
    cardPlay.addEventListener("click", function () { toggle(); });
  }

  if (state) {
    elTrack.textContent = label(state);
    setPlaying(false);
    paintCard();
  }

  window.NowPlayer = { toggle: toggle, play: play, step: step };
})();
