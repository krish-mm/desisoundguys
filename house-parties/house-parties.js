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

/* "See it live" Instagram cards: play the reel on this page instead of only linking out to Instagram.
   The official Instagram embed (/p/<code>/embed/) is loaded underneath the card thumbnail. The thumbnail
   lets the tap pass through (pointer-events: none), so one tap on the play badge starts the reel in
   Instagram's player. When the tap lands in the embed, focus moves into it, the page fires blur, and the
   thumbnail fades out. Without JavaScript the cards stay plain links to Instagram. */
(function () {
  var links = Array.prototype.slice.call(document.querySelectorAll("#see-it-live a.hp-ig"));
  if (!links.length) return;
  var cards = [];
  links.forEach(function (a) {
    var m = (a.getAttribute("href") || "").match(/instagram\.com\/(?:p|reel)\/([\w-]+)/);
    if (!m) return;
    var card = document.createElement("div");
    card.className = a.className + " ig-armed";
    card.setAttribute("data-ig", m[1]);
    var cover = document.createElement("span");
    cover.className = "yt-cover";
    cover.setAttribute("aria-hidden", "true");
    while (a.firstChild) cover.appendChild(a.firstChild);
    var f = document.createElement("iframe");
    f.className = "ig-frame";
    f.src = "https://www.instagram.com/p/" + m[1] + "/embed/";
    f.title = "Instagram video: " + ((a.querySelector(".yt-title") || {}).textContent || "house party").replace(/\s+/g, " ").trim();
    f.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
    f.setAttribute("allowfullscreen", "");
    f.setAttribute("scrolling", "no");
    f.referrerPolicy = "strict-origin-when-cross-origin";
    f.loading = "lazy";
    card.appendChild(f);
    card.appendChild(cover);
    // Visible "open on Instagram" link for visitors, kept outside the tap-through thumbnail.
    var out = document.createElement("a");
    out.className = "ig-open";
    out.href = a.href;
    out.target = "_blank";
    out.rel = "noopener noreferrer";
    out.innerHTML = '<span aria-hidden="true">&#8599;</span> Instagram';
    out.setAttribute("aria-label", "Open this video on Instagram (opens in a new tab)");
    card.appendChild(out);
    var wasIn = a.classList.contains("in");
    a.parentNode.replaceChild(card, a);
    // The site's reveal observer watched the old link; watch the new card the same way so it fades in on scroll.
    if (!wasIn && !card.classList.contains("in")) {
      var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduce || !("IntersectionObserver" in window)) {
        card.classList.add("in");
      } else {
        (function (c) {
          var rio = new IntersectionObserver(function (entries, obs) {
            entries.forEach(function (entry) {
              if (entry.isIntersecting) { entry.target.classList.add("in"); obs.unobserve(entry.target); }
            });
          }, { threshold: 0.12, rootMargin: "0px 0px -8% 0px" });
          rio.observe(c);
        })(card);
      }
    }
    cards.push(card);
  });
  function revealActive() {
    var act = document.activeElement;
    cards.forEach(function (card) {
      var f = card.querySelector("iframe.ig-frame");
      if (f && act === f) card.classList.add("is-playing");
    });
  }
  window.addEventListener("blur", function () { setTimeout(revealActive, 0); });
  document.addEventListener("focusin", function () { setTimeout(revealActive, 0); });
  // Fallback: some taps move focus into the embed without a blur event, so check the focused element.
  setInterval(revealActive, 400);
})();
