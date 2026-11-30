/* 主题切换：暗色为默认，亮色写进 html[data-theme="light"] */
(function () {
  var root = document.documentElement;
  var btn = document.getElementById("theme-toggle");
  if (!btn) return;

  function apply(mode) {
    root.dataset.theme = mode;
    var light = mode === "light";
    btn.setAttribute("aria-pressed", light ? "true" : "false");
    btn.setAttribute("aria-label", light ? "切换到暗色主题" : "切换到亮色主题");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", light ? "#f7f8fc" : "#07080B");
  }

  apply(root.dataset.theme === "light" ? "light" : "dark");

  btn.addEventListener("click", function () {
    var next = root.dataset.theme === "light" ? "dark" : "light";
    apply(next);
    try { localStorage.setItem("theme", next); } catch (e) {}
  });

})();
