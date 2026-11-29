/* 留言板：读取已审核留言 + 提交新留言（无依赖） */
(function () {
  "use strict";
  var form = document.getElementById("gb-form");
  var list = document.getElementById("gb-list");
  var empty = document.getElementById("gb-empty");
  var more = document.getElementById("gb-more");
  var totalEl = document.getElementById("gb-total");
  var msg = document.getElementById("gb-msg");
  var body = document.getElementById("gb-body");
  var count = document.getElementById("gb-count");
  if (!form || !list) return;

  var PAGE_SIZE = 10;
  var offset = 0;
  var loaded = 0;

  function fmt(iso) {
    var d = new Date((iso || "").replace(" ", "T") + "Z");
    if (isNaN(d.getTime())) return iso || "";
    var p = function (n) { return n < 10 ? "0" + n : String(n); };
    return d.getFullYear() + "." + p(d.getMonth() + 1) + "." + p(d.getDate());
  }

  function render(items) {
    items.forEach(function (c) {
      var li = document.createElement("li");
      li.className = "gb-item";

      var head = document.createElement("div");
      head.className = "gb-item-head";

      var who = document.createElement("span");
      who.className = "gb-name";
      if (c.site) {
        var a = document.createElement("a");
        a.href = c.site;
        a.target = "_blank";
        a.rel = "noopener nofollow ugc";
        a.textContent = c.name;
        who.appendChild(a);
      } else {
        who.textContent = c.name;
      }
      head.appendChild(who);

      var time = document.createElement("time");
      time.className = "gb-time mono";
      time.textContent = fmt(c.created_at);
      head.appendChild(time);

      var p = document.createElement("p");
      p.className = "gb-text";
      p.textContent = c.body;

      li.appendChild(head);
      li.appendChild(p);
      list.appendChild(li);
    });
    loaded += items.length;
    if (empty) empty.hidden = loaded > 0;
  }

  // 纯静态托管（GitHub Pages）时后端在另一个源上；本地 pages dev 仍走同源 /api。
  var isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  var API = isLocal ? "" : String(window.SITE_API_BASE || "").replace(/\/$/, "");

  // 跨域后端可能只是「挂着不响应」，2 分钟才超时会让读者一直盯着空列表。
  var TIMEOUT_MS = 8000;
  function timed(url, opts) {
    opts = opts || {};
    if (typeof AbortController === "function") {
      var ctl = new AbortController();
      opts.signal = ctl.signal;
      setTimeout(function () { ctl.abort(); }, TIMEOUT_MS);
    }
    return fetch(url, opts);
  }

  var staticOnly = false;

  function degrade() {
    staticOnly = true;
    if (empty) { empty.hidden = false; empty.textContent = "留言板还在接线，暂时只能看不能写。想说话，直接写信给幺然就行。"; }
    if (totalEl) totalEl.textContent = "—";
    if (more) more.hidden = true;
    var submit = document.getElementById("gb-send");
    if (submit) { submit.disabled = true; submit.textContent = "留言暂未开放"; }
    form.querySelectorAll("input, textarea").forEach(function (el) { el.disabled = true; });
    if (msg) msg.textContent = "";
  }

  function load() {
    if (staticOnly) return;
    more.disabled = true;
    timed(API + "/api/comments?page=board&limit=" + PAGE_SIZE + "&offset=" + offset, { headers: { accept: "application/json" } })
      .then(function (r) {
        var ct = r.headers.get("content-type") || "";
        if (!r.ok || ct.indexOf("json") < 0) { degrade(); throw new Error("STATIC_ONLY"); }
        return r.json();
      })
      .then(function (data) {
        if (!data || !data.ok) throw new Error((data && data.error) || "读取失败");
        render(data.items || []);
        offset += PAGE_SIZE;
        if (totalEl) totalEl.textContent = String(data.total || 0);
        more.hidden = loaded >= (data.total || 0);
        more.disabled = false;
      })
      .catch(function (err) {
        if (err && err.message === "STATIC_ONLY") return;
        if (totalEl) totalEl.textContent = "—";
        // 跨域后端拿不到（DNS/网络），不要甩英文报错给读者
        var unreachable = err && (err.name === "TypeError" || err.name === "AbortError" || /fetch|network/i.test(err.message || ""));
        if (empty) {
          empty.hidden = false;
          empty.textContent = unreachable
            ? "留言板这会儿连不上后台，先给幺然写信吧。"
            : "留言暂时读不出来：" + err.message;
        }
      });
  }

  if (body && count) {
    body.addEventListener("input", function () { count.textContent = String(body.value.length); });
  }
  if (more) more.addEventListener("click", load);

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    msg.className = "form-msg";
    msg.textContent = "";
    var fd = new FormData(form);
    var payload = {
      name: (fd.get("name") || "").toString().trim(),
      site: (fd.get("site") || "").toString().trim(),
      body: (fd.get("body") || "").toString().trim(),
      page: "board"
    };
    if (!payload.name || payload.body.length < 4) {
      msg.className = "form-msg is-bad";
      msg.textContent = "称呼和 4 个字以上的留言都需要填。";
      return;
    }
    if (window.turnstile && document.querySelector(".cf-turnstile")) {
      payload.token = window.turnstile.getResponse();
      if (!payload.token) {
        msg.className = "form-msg is-bad";
        msg.textContent = "先过一下人机校验。";
        return;
      }
    }
    var btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    msg.textContent = "发送中…";

    timed(API + "/api/comments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: "服务器没有响应" }; }); })
      .then(function (data) {
        if (!data || !data.ok) throw new Error((data && data.error) || "发送失败");
        form.reset();
        if (count) count.textContent = "0";
        if (window.turnstile) window.turnstile.reset();
        msg.className = "form-msg is-good";
        msg.textContent = data.message || "收到，等我审核后显示";
      })
      .catch(function (err) {
        msg.className = "form-msg is-bad";
        var unreachable = err && (err.name === "TypeError" || err.name === "AbortError" || /fetch|network/i.test(err.message || ""));
        msg.textContent = unreachable ? "发不出去：后台这会儿连不上。稍后再试，或直接写信。" : err.message;
      })
      .then(function () { btn.disabled = false; });
  });

  load();
})();
