/* 音乐页：只是全站播放引擎（player.js）的一块界面。
   音频、歌单、播放进度、歌词都归 NowPlayer，所以离开这一页音乐也不会停。 */
(function () {
  var NP = window.NowPlayer;
  var stage = document.getElementById("music");
  if (!NP || !stage) return;

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    cover: $("mu-cover"), playlist: $("mu-playlist"), title: $("mu-title"), artist: $("mu-artist"),
    cur: $("mu-cur"), dur: $("mu-dur"), seek: $("mu-seek"), play: $("mu-play"), prev: $("mu-prev"),
    next: $("mu-next"), mode: $("mu-mode"), mute: $("mu-mute"), vol: $("mu-vol"), list: $("mu-list"),
    listToggle: $("mu-list-toggle"), tracks: $("mu-tracks"), listTitle: $("mu-list-title"),
    listCount: $("mu-list-count"), lyricLine: $("mu-lyric-line"),
    setup: $("mu-setup"), setupMsg: $("mu-setup-msg")
  };

  var MODE_TEXT = { list: "列表循环", one: "单曲循环", shuffle: "随机播放" };
  var ui = { rendered: false, dragging: false, lastLine: "" };

  function fmt(s) {
    s = Math.max(0, Math.floor(s || 0));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  function showSetup(msg) {
    if (!el.setup) return;
    el.setup.hidden = false;
    stage.hidden = true;
    if (el.list) el.list.hidden = true;
    if (msg && el.setupMsg) el.setupMsg.textContent = msg;
    if (el.playlist) el.playlist.textContent = "还没连上";
    if (el.title) el.title.textContent = "—";
    if (el.artist) el.artist.textContent = "按下面的步骤配一下就能听了";
  }

  function renderList(items, index) {
    el.tracks.textContent = "";
    items.forEach(function (t, i) {
      var li = document.createElement("li");
      li.className = "mu-track" + (i === index ? " is-on" : "");
      li.innerHTML = '<span class="mt-idx mono">' + String(i + 1).padStart(2, "0") + "</span>" +
        '<span class="mt-name">' + t.name + "</span>" +
        '<span class="mt-artist">' + (t.artist || "") + "</span>" +
        '<span class="mt-dur mono">' + fmt((t.duration || 0) / 1000) + "</span>";
      li.addEventListener("click", function () { NP.playAt(i); });
      el.tracks.appendChild(li);
    });
    el.listCount.textContent = items.length + " 首";
    ui.rendered = true;
  }

  function highlight(index) {
    Array.prototype.forEach.call(el.tracks.children, function (li, i) {
      li.classList.toggle("is-on", i === index);
    });
  }

  function paint(s) {
    var t = s.track;
    if (t) {
      el.title.textContent = t.name;
      el.artist.textContent = (t.artist || "") + (t.album ? " · " + t.album : "");
      if (t.cover && el.cover.getAttribute("src") !== t.cover) el.cover.src = t.cover;
          if (ui.rendered) highlight(s.index);
    }
    if (!ui.dragging && s.duration) el.seek.value = String(Math.round((s.currentTime / s.duration) * 1000));
    el.cur.textContent = fmt(s.currentTime);
    if (s.duration) el.dur.textContent = fmt(s.duration);

    stage.classList.toggle("is-playing", !!s.playing);
    el.play.setAttribute("aria-label", s.playing ? "暂停" : "播放");

    el.mode.textContent = MODE_TEXT[s.mode] || "列表循环";
    el.mode.setAttribute("aria-label", MODE_TEXT[s.mode] || "列表循环");

    if (Math.round(s.volume * 100) !== Number(el.vol.value)) el.vol.value = String(Math.round(s.volume * 100));
    el.mute.classList.toggle("is-off", !!s.muted);

    var line = s.lyric || (t ? t.name : "暂无歌词");
    if (line !== ui.lastLine) {
      ui.lastLine = line;
      el.lyricLine.textContent = line;
      el.lyricLine.classList.remove("is-active");
      void el.lyricLine.offsetWidth;
      el.lyricLine.classList.add("is-active");
    }
  }

  NP.on(paint);

  NP.loadPlaylist().then(function (items) {
    if (!items || !items.length) { showSetup(null); return; }
    renderList(items, NP.get().index);
    return fetch("api/music?action=playlist", { credentials: "same-origin" }).then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.playlist) {
          el.playlist.textContent = d.playlist.name + (d.playlist.creator ? " · " + d.playlist.creator : "");
          el.listTitle.textContent = d.playlist.name;
          if (d.playlist.cover && !el.cover.getAttribute("src")) el.cover.src = d.playlist.cover;
        }
      });
  }).catch(function (e) {
    showSetup(null);
    if (el.setup) {
      var note = document.createElement("p");
      note.className = "muted";
      note.textContent = "（" + e.message + "）";
      el.setup.appendChild(note);
    }
  });

  el.play.addEventListener("click", function () { NP.toggle(); });
  el.prev.addEventListener("click", function () { NP.prev(); });
  el.next.addEventListener("click", function () { NP.next(); });
  el.mode.addEventListener("click", function () { NP.cycleMode(); });
  el.listToggle.addEventListener("click", function () {
    var open = el.list.hidden;
    el.list.hidden = !open;
    el.listToggle.setAttribute("aria-expanded", String(open));
    if (open) el.list.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  el.seek.addEventListener("input", function () { ui.dragging = true; });
  el.seek.addEventListener("change", function () {
    ui.dragging = false;
    var s = NP.get();
    if (s.duration) NP.seek((Number(el.seek.value) / 1000) * s.duration);
  });
  el.vol.addEventListener("input", function () { NP.setVolume(Number(el.vol.value) / 100); });
  el.mute.addEventListener("click", function () { NP.toggleMute(); });
})();
