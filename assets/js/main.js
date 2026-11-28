/* R — 交互层：无依赖，渐进增强 */
(function () {
  "use strict";

  var doc = document.documentElement;
  doc.classList.add("js");

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- 导航 ---------- */
  var nav = document.getElementById("nav");
  if (nav) {
    var toggle = nav.querySelector(".nav-toggle");
    var onScroll = function () {
      nav.classList.toggle("is-scrolled", window.scrollY > 24);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    if (toggle) {
      toggle.addEventListener("click", function () {
        var open = nav.classList.toggle("is-open");
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
      });
      nav.addEventListener("click", function (e) {
        if (e.target.closest(".nav-links a")) {
          nav.classList.remove("is-open");
          toggle.setAttribute("aria-expanded", "false");
        }
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && nav.classList.contains("is-open")) {
          nav.classList.remove("is-open");
          toggle.setAttribute("aria-expanded", "false");
        }
      });
      document.addEventListener("click", function (e) {
        if (!nav.contains(e.target)) {
          nav.classList.remove("is-open");
          toggle.setAttribute("aria-expanded", "false");
        }
      });
    }
  }

  /* ---------- 滚动揭示 ---------- */
  var revealables = document.querySelectorAll("[data-reveal]");
  if (revealables.length) {
    if (reduce || !("IntersectionObserver" in window)) {
      revealables.forEach(function (el) { el.classList.add("is-in"); });
    } else {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            io.unobserve(entry.target);
          }
        });
      }, { rootMargin: "0px 0px -12% 0px", threshold: 0.08 });
      revealables.forEach(function (el) { io.observe(el); });
    }
  }

  /* ---------- 指针光斑 ---------- */
  var glow = document.querySelector(".cursor-glow");
  if (glow && !reduce && window.matchMedia("(pointer: fine)").matches) {
    var gx = window.innerWidth / 2, gy = window.innerHeight / 2;
    var tx = gx, ty = gy, raf = null;

    var loop = function () {
      gx += (tx - gx) * 0.12;
      gy += (ty - gy) * 0.12;
      glow.style.transform = "translate3d(" + gx + "px," + gy + "px,0)";
      if (Math.abs(tx - gx) > 0.4 || Math.abs(ty - gy) > 0.4) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = null;
      }
    };

    window.addEventListener("mousemove", function (e) {
      tx = e.clientX;
      ty = e.clientY;
      document.body.classList.add("has-pointer");
      if (!raf) raf = requestAnimationFrame(loop);
    }, { passive: true });
  }

  /* ---------- 主视觉视差 ---------- */
  var frame = document.querySelector(".visual-frame");
  if (frame && !reduce) {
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
  var bar = document.querySelector(".reading-progress");
  if (bar) {
    var updateBar = function () {
      var h = document.body.scrollHeight - window.innerHeight;
      var p = h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0;
      bar.style.width = (p * 100).toFixed(2) + "%";
    };
    updateBar();
    window.addEventListener("scroll", updateBar, { passive: true });
    window.addEventListener("resize", updateBar);
  }

  /* ---------- 目录高亮 ---------- */
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".toc a[href^='#']"));
  if (tocLinks.length && "IntersectionObserver" in window) {
    var map = {};
    tocLinks.forEach(function (a) {
      var id = decodeURIComponent(a.getAttribute("href").slice(1));
      var target = document.getElementById(id);
      if (target) map[id] = a;
    });
    var headings = Object.keys(map).map(function (id) { return document.getElementById(id); });
    var current = null;
    var tio = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var link = map[entry.target.id];
        if (!link || link === current) return;
        if (current) current.classList.remove("is-visible");
        link.classList.add("is-visible");
        current = link;
      });
    }, { rootMargin: "-96px 0px -68% 0px", threshold: 0 });
    headings.forEach(function (h) { tio.observe(h); });
  }

  /* ---------- 代码复制 ---------- */
  document.querySelectorAll(".code-block .copy").forEach(function (btn) {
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

  /* ---------- 标签筛选 ---------- */
  var filters = document.querySelectorAll(".filter");
  if (filters.length) {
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
      btn.addEventListener("click", function () {
        filters.forEach(function (b) { b.setAttribute("aria-pressed", "false"); });
        btn.setAttribute("aria-pressed", "true");
        apply(btn.getAttribute("data-tag"));
      });
    });
  }
})();
