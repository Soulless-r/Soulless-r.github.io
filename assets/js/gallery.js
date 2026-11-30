(function () {
  var gallery = document.querySelector("[data-gallery]");
  var box = document.getElementById("lightbox");
  if (!gallery || !box) return;

  var items = Array.prototype.slice.call(gallery.querySelectorAll(".gal-item"));
  if (!items.length) return;

  var img = box.querySelector(".lb-stage img");
  var video = box.querySelector(".lb-stage video");
  var cap = box.querySelector(".lb-stage figcaption");
  var filters = Array.prototype.slice.call(document.querySelectorAll(".gallery-filters [data-cat]"));
  var shown = items.slice();
  var current = 0;
  var lastFocus = null;

  function refreshShown() {
    shown = items.filter(function (el) { return !el.hidden; });
  }

  function show(i) {
    if (!shown.length) return;
    current = (i + shown.length) % shown.length;
    var el = shown[current];
    var src = el.getAttribute("data-full");
    var isVideo = el.getAttribute("data-kind") === "video";
    cap.textContent = el.getAttribute("data-caption") || "";
    cap.hidden = !cap.textContent;
    if (isVideo && video) {
      img.hidden = true;
      img.removeAttribute("src");
      video.hidden = false;
      video.src = src;
      var played = video.play();
      if (played && played.catch) played.catch(function () {});
    } else {
      stopVideo();
      img.hidden = false;
      img.src = src;
      img.alt = el.getAttribute("data-caption") || "";
    }
  }

  function stopVideo() {
    if (!video || video.hidden) return;
    video.pause();
    video.hidden = true;
    video.removeAttribute("src");
    video.load();
  }

  function open(i) {
    lastFocus = document.activeElement;
    refreshShown();
    show(i);
    box.hidden = false;
    document.documentElement.style.overflow = "hidden";
    box.querySelector(".lb-close").focus();
  }

  function close() {
    box.hidden = true;
    stopVideo();
    img.hidden = false;
    img.removeAttribute("src");
    document.documentElement.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  // 动图：第一次点先把 GIF 装进卡片（自己播），再点才开灯箱
  function playGif(el) {
    var card = el.querySelector(".gal-gifcard");
    var im = document.createElement("img");
    im.src = el.getAttribute("data-full");
    im.alt = el.getAttribute("data-caption") || "";
    im.decoding = "async";
    if (card) card.parentNode.replaceChild(im, card);
    else el.insertBefore(im, el.firstChild);
    el.classList.add("is-playing");
  }

  items.forEach(function (el) {
    el.addEventListener("click", function () {
      if (el.getAttribute("data-kind") === "gif" && !el.querySelector("img")) {
        playGif(el);
        return;
      }
      refreshShown();
      open(shown.indexOf(el));
    });
  });

  filters.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var want = btn.getAttribute("data-cat");
      filters.forEach(function (b) { b.setAttribute("aria-pressed", String(b === btn)); });
      items.forEach(function (el) {
        el.hidden = want !== "*" && el.getAttribute("data-cat") !== want;
      });
      refreshShown();
      if (!box.hidden) close();
    });
  });

  box.addEventListener("click", function (e) {
    var t = e.target;
    if (t === box || t.classList.contains("lb-close")) close();
    else if (t.classList.contains("lb-prev")) show(current - 1);
    else if (t.classList.contains("lb-next")) show(current + 1);
  });

  document.addEventListener("keydown", function (e) {
    if (box.hidden) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") show(current - 1);
    else if (e.key === "ArrowRight") show(current + 1);
  });

  var sx = null;
  box.addEventListener("touchstart", function (e) { sx = e.touches[0].clientX; }, { passive: true });
  box.addEventListener("touchend", function (e) {
    if (sx === null) return;
    var dx = e.changedTouches[0].clientX - sx;
    if (Math.abs(dx) > 48) show(current + (dx < 0 ? 1 : -1));
    sx = null;
  });
})();
