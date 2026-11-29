// 首页「幺然」的书写动效：按笔顺一段段淡入行楷，最后收成清晰字形。
// 路径数据来自 scripts/make-signature.py 生成的 assets/js/signature-path.js。
(function () {
  var data = window.SIG_PATH;
  var host = document.querySelector(".sign");
  if (!data || !data.pts || !host) return;

  var canvas = host.querySelector(".sig-canvas");
  var still = host.querySelector(".sig-fallback");
  var ctx = canvas && canvas.getContext ? canvas.getContext("2d") : null;
  if (!ctx || !still) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var W = data.w, H = data.h;
  var DUR = 1500;      // 整段写完的时间
  canvas.width = W;
  canvas.height = H;

  // 按笔段分组，出现时刻按长度分配
  var groups = [], cur = null;
  for (var i = 0; i < data.pts.length; i++) {
    var p = data.pts[i];
    if (!cur || cur.s !== p[3]) { cur = { s: p[3], pts: [], len: 0 }; groups.push(cur); }
    if (cur.pts.length) {
      var q = cur.pts[cur.pts.length - 1];
      cur.len += Math.hypot(p[0] - q[0], p[1] - q[1]);
    }
    cur.pts.push(p);
  }
  var total = 0;
  groups.forEach(function (g) { total += g.len; });
  var acc = 0;
  groups.forEach(function (g) {
    g.t0 = acc / total;
    acc += g.len;
    g.t1 = acc / total;
    // 每笔几乎瞬间落笔：窗口一宽就会拖出灰色半透明笔画，看着像没写完的字
    g.win = Math.max(0.020, (g.t1 - g.t0) * 0.55);
  });
  var endAll = 0;
  groups.forEach(function (g) { endAll = Math.max(endAll, g.t0 + g.win); });

  function makeLayer(w, h) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  }

  // 每一笔切成一张「字形 ∩ 笔迹」的贴片，之后只调透明度
  function buildPatch(g) {
    var m = makeLayer(W, H), mc = m.getContext("2d");
    mc.fillStyle = "#fff";
    for (var i = 0; i < g.pts.length; i++) {
      var q = g.pts[i];
      mc.beginPath();
      mc.arc(q[0], q[1], q[2], 0, 6.28318);
      mc.fill();
    }
    var c = makeLayer(W, H), cc = c.getContext("2d");
    cc.drawImage(glyph, 0, 0, W, H);
    cc.globalCompositeOperation = "destination-in";
    cc.drawImage(m, 0, 0);
    cc.globalCompositeOperation = "source-over";
    g.patch = c;
  }

  function draw(p) {
    ctx.clearRect(0, 0, W, H);
    var lit = -1;
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      var k = ((p * endAll - g.t0) / g.win) * 1.5;
      if (k <= 0) continue;
      if (k > 1) k = 1;
      if (k > 0) lit = i;
      ctx.globalAlpha = k;
      ctx.drawImage(g.patch, 0, 0);
    }
    ctx.globalAlpha = 1;

    // 笔尖的一小团柔光：让眼睛知道这一笔写到哪儿了，别让字形自己一颗颗蹦出来
    if (lit >= 0 && lit < groups.length - 1) {
      var tipPoint = groups[lit].pts[groups[lit].pts.length - 1];
      var rg = ctx.createRadialGradient(tipPoint[0], tipPoint[1], 0, tipPoint[0], tipPoint[1], 30);
      rg.addColorStop(0, "rgba(226,238,255,0.20)");
      rg.addColorStop(1, "rgba(226,238,255,0)");
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(tipPoint[0], tipPoint[1], 30, 0, 6.28318);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    }
  }

  var glyph = new Image();
  glyph.decoding = "async";
  glyph.onload = boot;
  glyph.src = still.currentSrc || still.src;

  function boot() {
    groups.forEach(buildPatch);
    var m = /(?:^|[?&])sigp=([0-9.]+)/.exec(location.search);
    if (m) {                       // 手检用：定格在某一帧
      host.classList.add("sig-anim");
      draw(Math.max(0, Math.min(1, parseFloat(m[1]))));
      return;
    }
    start();
  }

  function start() {
    host.classList.add("sig-anim");
    var t0 = 0;

    function frame(now) {
      if (!t0) t0 = now;
      var raw = Math.min(1, (now - t0) / DUR);
      draw(raw);
      if (raw < 1) requestAnimationFrame(frame);
      else finish();
    }

    function finish() {
      draw(1);
      var f0 = 0;
      function cross(now) {
        if (!f0) f0 = now;
        var k = Math.min(1, (now - f0) / 300);
        draw(1);
        ctx.globalAlpha = k;
        ctx.drawImage(glyph, 0, 0, W, H);
        ctx.globalAlpha = 1;
        if (k < 1) requestAnimationFrame(cross);
        else {
          ctx.clearRect(0, 0, W, H);
          host.classList.remove("sig-anim");
        }
      }
      requestAnimationFrame(cross);
    }

    requestAnimationFrame(frame);
  }
})();
