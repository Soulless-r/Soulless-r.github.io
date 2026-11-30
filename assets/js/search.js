/* 站内搜索：读 /search.json（构建时生成），纯前端过滤；⌘K / Ctrl+K / 斜杠 打开 */
(function () {
  "use strict";
  var INDEX_URL = "/search.json";
  var SPECIAL = "\\^$.*+?()[]{}|";
  var data = null;
  var loading = false;
  var overlay = null;
  var input = null;
  var list = null;
  var items = [];
  var active = -1;

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function escapeRe(t) {
    var out = "";
    for (var i = 0; i < t.length; i++) {
      out += SPECIAL.indexOf(t.charAt(i)) >= 0 ? "\\" + t.charAt(i) : t.charAt(i);
    }
    return out;
  }

  function mark(text, tokens) {
    var out = esc(text);
    tokens.forEach(function (t) {
      if (!t) return;
      out = out.replace(new RegExp("(" + escapeRe(t) + ")", "gi"), "<mark>$1</mark>");
    });
    return out;
  }

  function build() {
    overlay = document.createElement("div");
    overlay.className = "search";
    overlay.id = "search";
    overlay.hidden = true;
    overlay.innerHTML =
      '<div class="search-panel" role="dialog" aria-modal="true" aria-label="站内搜索">' +
      '<div class="search-bar"><input class="search-input" type="search" placeholder="搜文章、说说…" aria-label="搜索关键词" autocomplete="off" spellcheck="false"><button class="search-esc" type="button" aria-label="关闭搜索">Esc</button></div>' +
      '<ul class="search-list" role="listbox" aria-label="搜索结果"></ul>' +
      '<p class="search-hint">↑↓ 选择 · Enter 打开 · Esc 关闭</p>' +
      "</div>";
    document.body.appendChild(overlay);
    input = overlay.querySelector(".search-input");
    list = overlay.querySelector(".search-list");
    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) close();
    });
    overlay.querySelector(".search-esc").addEventListener("click", close);
    input.addEventListener("input", function () {
      render(input.value);
    });
    input.addEventListener("keydown", onKey);
  }

  function load(cb) {
    if (data || loading) {
      cb();
      return;
    }
    loading = true;
    fetch(INDEX_URL + "?v=" + Date.now())
      .then(function (r) {
        return r.ok ? r.json() : [];
      })
      .then(function (json) {
        data = Array.isArray(json) ? json : [];
      })
      .catch(function () {
        data = [];
      })
      .then(function () {
        loading = false;
        cb();
      });
  }

  function search(q) {
    var tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    return (data || [])
      .map(function (it) {
        var hay = (it.t + " " + (it.g || "") + " " + (it.s || "")).toLowerCase();
        var score = 0;
        for (var i = 0; i < tokens.length; i++) {
          if (hay.indexOf(tokens[i]) < 0) return null;
          score += String(it.t).toLowerCase().indexOf(tokens[i]) >= 0 ? 6 : 1;
        }
        if (it.k === "文章") score += 1;
        return { it: it, score: score };
      })
      .filter(Boolean)
      .sort(function (a, b) {
        return b.score - a.score;
      })
      .slice(0, 12)
      .map(function (x) {
        return x.it;
      });
  }

  function render(q) {
    var tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      items = [];
      active = -1;
      list.innerHTML = "";
      return;
    }
    if (!data) {
      items = [];
      active = -1;
      list.innerHTML = '<li class="search-item is-loading"><span class="si-sub">正在载入索引…</span></li>';
      return;
    }
    items = search(q);
    active = items.length ? 0 : -1;
    list.innerHTML = items
      .map(function (it, i) {
        return (
          '<li class="search-item' + (i === 0 ? " is-active" : "") + '" role="option">' +
          '<a href="' + esc(it.u) + '"><span class="si-top"><span class="si-kind">' + esc(it.k) + "</span>" +
          '<span class="si-title">' + mark(it.t, tokens) + "</span></span>" +
          '<span class="si-sub">' + mark(it.s || "", tokens) + "</span></a></li>"
        );
      })
      .join("");
  }

  function highlight(i) {
    var nodes = list.querySelectorAll(".search-item");
    for (var n = 0; n < nodes.length; n++) nodes[n].classList.toggle("is-active", n === i);
    if (nodes[i]) nodes[i].scrollIntoView({ block: "nearest" });
  }

  function onKey(e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!items.length) return;
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      highlight(active);
    } else if (e.key === "Enter") {
      if (items[active]) {
        e.preventDefault();
        location.href = items[active].u;
      }
    } else if (e.key === "Escape") {
      close();
    }
  }

  function open() {
    if (!overlay) build();
    overlay.hidden = false;
    document.documentElement.style.overflow = "hidden";
    input.value = "";
    list.innerHTML = "";
    input.focus();
    load(function () {
      if (input.value.trim()) render(input.value);
    });
  }

  function close() {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    document.documentElement.style.overflow = "";
    var btn = document.getElementById("search-open");
    if (btn) btn.focus();
  }

  function isOpen() {
    return overlay && !overlay.hidden;
  }

  function isTyping(el) {
    if (!el) return false;
    var tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }

  document.addEventListener("keydown", function (e) {
    if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      if (isOpen()) close();
      else open();
      return;
    }
    if (e.key === "/" && !isOpen() && !isTyping(document.activeElement)) {
      e.preventDefault();
      open();
      return;
    }
    if (e.key === "Escape" && isOpen()) close();
  });

  document.addEventListener("click", function (e) {
    var btn = e.target.closest ? e.target.closest("#search-open") : null;
    if (btn) {
      e.preventDefault();
      open();
    }
  });
})();
