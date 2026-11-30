/* R — 交互层：无依赖，渐进增强。
   软导航（pjax.js）只替换 <main>，所以页面内的初始化要能在 pjax:load 后重跑；
   全局只绑一次的（导航、指针光斑、滚动监听）用标记位守住。 */
(function () {
  "use strict";

  var doc = document.documentElement;
  doc.classList.add("js");

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var revealIO = null;
  var tocIO = null;
  var progressBound = false;

  /* ---------- 导航 ---------- */
  function bindNav() {
    var nav = document.getElementById("nav");
    if (!nav || nav.getAttribute("data-bound") === "1") return;
    nav.setAttribute("data-bound", "1");

    var toggle = nav.querySelector(".nav-toggle");
    var onScroll = function () {
      nav.classList.toggle("is-scrolled", window.scrollY > 24);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    var close = function () {
      nav.classList.remove("is-open");
      if (toggle) toggle.setAttribute("aria-expanded", "false");
    };

    if (toggle) {
      toggle.addEventListener("click", function () {
        var open = nav.classList.toggle("is-open");
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
      });
      nav.addEventListener("click", function (e) {
        if (e.target.closest(".nav-links a")) close();
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && nav.classList.contains("is-open")) close();
      });
      document.addEventListener("click", function (e) {
        if (!nav.contains(e.target)) close();
      });
    }
  }

  /* ---------- 指针光斑 ---------- */
  function bindGlow() {
    var glow = document.querySelector(".cursor-glow");
    if (!glow || glow.getAttribute("data-bound") === "1") return;
    glow.setAttribute("data-bound", "1");
    if (reduce || !window.matchMedia("(pointer: fine)").matches) return;

    var gx = window.innerWidth / 2, gy = window.innerHeight / 2, tx = gx, ty = gy, raf = null;
    var loop = function () {
      gx += (tx - gx) * 0.12;
      gy += (ty - gy) * 0.12;
      glow.style.transform = "translate3d(" + gx + "px," + gy + "px,0)";
      if (Math.abs(tx - gx) > 0.4 || Math.abs(ty - gy) > 0.4) raf = requestAnimationFrame(loop);
      else raf = null;
    };
    window.addEventListener("mousemove", function (e) {
      tx = e.clientX;
      ty = e.clientY;
      document.body.classList.add("has-pointer");
      if (!raf) raf = requestAnimationFrame(loop);
    }, { passive: true });
  }

  /* ---------- 主视觉视差（只在首页有） ---------- */
  function bindParallax() {
    var frame = document.querySelector(".visual-frame");
    if (!frame || reduce || frame.getAttribute("data-bound") === "1") return;
    frame.setAttribute("data-bound", "1");
    var vp = frame.closest(".hero-visual") || frame;
    vp.addEventListener("mousemove", function (e) {
      var r = frame.getBoundingClientRect();
      var mx = (e.clientX - r.left) / r.width - 0.5;
      var my = (e.clientY - r.top) / r.height - 0.5;
      frame.style.setProperty("--mx", mx.toFixed(3));
      frame.style.setProperty("--my", my.toFixed(3));
    });
    vp.addEventListener("mouseleave", function () {
      frame.style.setProperty("--mx", 0);
      frame.style.setProperty("--my", 0);
    });
  }

  /* ---------- 阅读进度 ---------- */
  function updateProgress() {
    var bar = document.querySelector(".reading-progress");
    if (!bar) return;
    var h = document.body.scrollHeight - window.innerHeight;
    var p = h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0;
    bar.style.width = (p * 100).toFixed(2) + "%";
  }

  function bindProgress() {
    if (progressBound) return;
    progressBound = true;
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress);
  }

  /* ---------- 滚动揭示 ---------- */
  function bindReveal() {
    var items = document.querySelectorAll("[data-reveal]");
    if (!items.length) return;
    if (reduce || !("IntersectionObserver" in window)) {
      Array.prototype.forEach.call(items, function (el) { el.classList.add("is-in"); });
      return;
    }
    if (!revealIO) {
      revealIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            revealIO.unobserve(entry.target);
          }
        });
      }, { rootMargin: "0px 0px -12% 0px", threshold: 0.08 });
    }
    Array.prototype.forEach.call(items, function (el) {
      if (!el.classList.contains("is-in")) revealIO.observe(el);
    });
  }

  /* ---------- 目录高亮 ---------- */
  function bindToc() {
    if (tocIO) {
      tocIO.disconnect();
      tocIO = null;
    }
    var links = Array.prototype.slice.call(document.querySelectorAll(".toc a[href^='#']"));
    if (!links.length || !("IntersectionObserver" in window)) return;

    var map = {};
    links.forEach(function (a) {
      var id = decodeURIComponent(a.getAttribute("href").slice(1));
      var target = document.getElementById(id);
      if (target) map[id] = a;
    });

    var headings = Object.keys(map).map(function (id) { return document.getElementById(id); });
    var current = null;
    tocIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var link = map[entry.target.id];
        if (!link || link === current) return;
        if (current) current.classList.remove("is-visible");
        link.classList.add("is-visible");
        current = link;
      });
    }, { rootMargin: "-96px 0px -68% 0px", threshold: 0 });
    headings.forEach(function (h) { tocIO.observe(h); });
  }

  /* ---------- 代码复制 ---------- */
  function bindCopy() {
    Array.prototype.forEach.call(document.querySelectorAll(".code-block .copy"), function (btn) {
      if (btn.getAttribute("data-bound") === "1") return;
      btn.setAttribute("data-bound", "1");
      btn.addEventListener("click", function () {
        var block = btn.closest(".code-block");
        var code = block ? block.querySelector("pre") : null;
        if (!code) return;
        var text = code.innerText;
        var done = function () {
          var old = btn.textContent;
          btn.textContent = "已复制";
          setTimeout(function () { btn.textContent = old; }, 1600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, done);
        } else {
          var ta = document.createElement("textarea");
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand("copy"); } catch (err) {}
          document.body.removeChild(ta);
          done();
        }
      });
    });
  }

  /* ---------- 标签筛选 ---------- */
  function bindFilters() {
    var filters = Array.prototype.slice.call(document.querySelectorAll(".filter"));
    if (!filters.length) return;
    var rows = Array.prototype.slice.call(document.querySelectorAll("[data-post-row]"));
    var groups = Array.prototype.slice.call(document.querySelectorAll("[data-year-group]"));
    var empty = document.querySelector(".empty");

    var apply = function (tag) {
      var shown = 0;
      rows.forEach(function (row) {
        var tags = (row.getAttribute("data-tags") || "").split("|");
        var match = tag === "*" || tags.indexOf(tag) !== -1;
        row.hidden = !match;
        if (match) shown++;
      });
      groups.forEach(function (group) {
        var visible = Array.prototype.slice.call(group.querySelectorAll("[data-post-row]")).some(function (r) {
          return !r.hidden;
        });
        group.hidden = !visible;
      });
      if (empty) empty.hidden = shown > 0;
    };

    filters.forEach(function (btn) {
      if (btn.getAttribute("data-bound") === "1") return;
      btn.setAttribute("data-bound", "1");
      btn.addEventListener("click", function () {
        filters.forEach(function (b) { b.setAttribute("aria-pressed", "false"); });
        btn.setAttribute("aria-pressed", "true");
        apply(btn.getAttribute("data-tag"));
      });
    });
  }

  /* ---------- 一页一次 ---------- */
  function boot() {
    bindReveal();
    bindToc();
    bindCopy();
    bindFilters();
    bindParallax();
    updateProgress();
  }

  bindGlow();
  bindNav();
  bindProgress();
  boot();

  document.addEventListener("pjax:load", boot);
})();
