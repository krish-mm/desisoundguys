// LED walls compare: the three-wall clip loads and plays only while it is on screen.
// No JS -> controls stay on so a visitor can still press play. Reduce Motion -> controls, no autoplay.
(function () {
  var clips = document.querySelectorAll("video[data-wc-clip]");
  if (!clips.length) return;
  var reduce = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  clips.forEach(function (v) {
    v.muted = true; v.defaultMuted = true;
    var inView = false;
    function sync() {
      if (reduce.matches) { v.pause(); v.controls = true; return; }
      v.controls = false;
      if (!inView) { v.pause(); return; }
      if (window.dsgPlay) window.dsgPlay(v, function () { return inView && !reduce.matches; });
      else { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
    }
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { inView = es[0].isIntersecting; if (inView && v.preload === "none") v.preload = "auto"; sync(); }, { threshold: 0.25 }).observe(v);
    } else { inView = true; sync(); }
    if (reduce.addEventListener) reduce.addEventListener("change", sync);
  });
})();
