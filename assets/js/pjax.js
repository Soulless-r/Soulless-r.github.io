/* 软导航：站内链接改成 fetch + 替换 <main>。
   这样全站唯一的 <audio>（player.js 里的）不会被重建，音乐翻页不断。
   任何异常都退化成普通整页跳转。 */
(function () {
  "use strict";

  if (!window.fetch || !window.DOMParser || !history.pushState) return;

  var MAIN = "#main";
  var CORE = /assets\/js\/(main|search|theme|player|pjax)\.js/;
  var cache = {};

  function isLink(a) {
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return false;
    var href = a.getAttribute("href");
    if (!href || href.charAt(0) === "#") return false;
    if (/^(mailto:|tel:|javascript:)/i.test(href)) return false;
    var url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return false;
    if (/^\/(admin|api)\b/.test(url.pathname)) return false;
    if (!/\.html?$/.test(url.pathname) && url.pathname !== "/" && !/\/$/.test(url.pathname)) return false;
    if (url.pathname === location.pathname && url.search === location.search) return false;
    return true;
  }

  function fetchPage(url) {
    if (cache[url]) return Promise.resolve(cache[url]);
    return fetch(url, { credentials: "same-origin", headers: { "X-PJAX": "1" } }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      var ct = r.headers.get("content-type") || "";
      if (ct.indexOf("text/html") < 0) throw new Error("not html");
      return r.text().then(function (html) { cache[url] = html; return html; });
    });
  }

  function syncHead(doc) {
    if (doc.title) document.title = doc.title;
    ["description"].forEach(function (name) {
      var next = doc.querySelector('meta[name="' + name + '"]');
      var cur = document.querySelector('meta[name="' + name + '"]');
      if (next && cur) cur.setAttribute("content", next.getAttribute("content") || "");
    });
    var canon = doc.querySelector('link[rel="canonical"]');
    var curCanon = document.querySelector('link[rel="canonical"]');
    if (canon && curCanon) curCanon.setAttribute("href", canon.getAttribute("href") || "");
  }

  function syncNav(url) {
    var here = url.pathname.replace(/\/$/, "/index.html");
    var links = document.querySelectorAll(".nav [data-nav], .nav a[href]");
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var p = new URL(a.href, location.href).pathname.replace(/\/$/, "/index.html");
      if (p === here) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
  }

  function loadScripts(doc, main) {
    var nodes = doc.querySelectorAll("script[src]");
    var current = {};
    var existing = document.querySelectorAll("script[data-pjax]");
    for (var e = 0; e < existing.length; e++) existing[e].parentNode.removeChild(existing[e]);
    var live = document.querySelectorAll("script[src]");
    for (var l = 0; l < live.length; l++) current[live[l].getAttribute("src")] = true;

    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var src = node.getAttribute("src");
      if (CORE.test(src)) continue;
      var s = document.createElement("script");
      s.src = src;
      s.defer = true;
      s.setAttribute("data-pjax", "1");
      document.body.appendChild(s);
    }
  }

  function apply(html, url, push) {
    var doc = new DOMParser().parseFromString(html, "text/html");
    var nextMain = doc.querySelector(MAIN);
    var curMain = document.querySelector(MAIN);
    if (!nextMain || !curMain) throw new Error("no main");

    if (push) {
      history.replaceState({ pjax: 1, scroll: window.scrollY }, "");
      history.pushState({ pjax: 1, scroll: 0 }, "", url);
    }
    curMain.innerHTML = nextMain.innerHTML;
    var cls = doc.body.className;
    document.body.className = cls;
    syncHead(doc);
    syncNav(new URL(url, location.href));
    loadScripts(doc, curMain);

    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    document.dispatchEvent(new CustomEvent("pjax:load", { detail: { url: url } }));
  }

  function go(url, push) {
    fetchPage(url).then(function (html) {
      apply(html, url, push);
    }).catch(function () { location.href = url; });
  }

  document.addEventListener("click", function (ev) {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    var a = ev.target.closest ? ev.target.closest("a") : null;
    if (!isLink(a)) return;
    ev.preventDefault();
    go(a.href, true);
  });

  window.addEventListener("popstate", function (ev) {
    var state = ev.state;
    if (!state || !state.pjax) return;
    fetchPage(location.href).then(function (html) {
      var doc = new DOMParser().parseFromString(html, "text/html");
      var nextMain = doc.querySelector(MAIN);
      var curMain = document.querySelector(MAIN);
      if (!nextMain || !curMain) { location.reload(); return; }
      curMain.innerHTML = nextMain.innerHTML;
      document.body.className = doc.body.className;
      syncHead(doc);
      syncNav(new URL(location.href));
      loadScripts(doc, curMain);
      window.scrollTo({ top: state.scroll || 0, behavior: "instant" in window ? "instant" : "auto" });
      document.dispatchEvent(new CustomEvent("pjax:load", { detail: { url: location.href } }));
    }).catch(function () { location.reload(); });
  });
})();
