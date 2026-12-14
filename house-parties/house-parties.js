/* House parties: looping background clips (hero, build card, outside shot).
   - data-loop-clip lets the site's script.js pause clips that are offscreen.
   - With Reduce Motion the clips stay hidden (or are removed) so only the still poster shows, with no controls.
   - If a browser blocks autoplay, the still underneath stays visible. */
(function () {
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  var clips = Array.prototype.slice.call(document.querySelectorAll("video.hp-bg-video"));
  function apply() {
    clips.forEach(function (v) {
      if (reduce.matches) {
        v.pause();
        v.controls = false;
        v.hidden = true;
      } else {
        v.hidden = false;
        v.muted = true;
        var p = v.play();
        if (p && p.catch) p.catch(function () {});
      }
    });
  }
  // script.js sets controls = true on paused loop clips when Reduce Motion is on; keep them off.
  clips.forEach(function (v) {
    new MutationObserver(function () { if (reduce.matches && v.controls) v.controls = false; }).observe(v, { attributes: true, attributeFilter: ["controls"] });
  });
  apply();
  if (reduce.addEventListener) reduce.addEventListener("change", apply);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) apply(); });
})();
