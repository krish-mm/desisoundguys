// Shared autoplay helper. Muted in-view loops call dsgPlay(video, stillWanted).
// When the browser refuses (iOS Low Power Mode, data saver) the clip is remembered
// and retried on the first tap, key press or return to the tab, so no loop stays frozen.
(function () {
  var blocked = [];
  function retry() {
    var list = blocked; blocked = [];
    list.forEach(function (b) { if (b.want() && b.v.paused) window.dsgPlay(b.v, b.want); });
  }
  window.dsgPlay = function (v, want) {
    var p;
    try { p = v.play(); } catch (err) { return; }
    if (p && p.catch) p.catch(function (err) {
      if (err && err.name === 'AbortError') return; // interrupted by pause()/src change on purpose
      if (!blocked.some(function (b) { return b.v === v; })) blocked.push({ v: v, want: want || function () { return true; } });
    });
  };
  ['touchend', 'pointerup', 'click', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, function () { if (blocked.length) retry(); }, { passive: true });
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && blocked.length) retry(); });
})();

(function () {
  document.documentElement.classList.add("js");
  const toggle = document.querySelector(".nav-toggle");
  const nav = document.querySelector("#site-nav");
  const year = document.querySelector("#year");
  if (year) year.textContent = String(new Date().getFullYear());

  if (toggle && nav) {
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    });
    nav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        nav.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-label", "Open menu");
      });
    });
  }

  const form = document.querySelector("#quote-form");

  // Event date: today or later only. min = today's local date keeps past days greyed out in the picker.
  const dateInput = form ? form.querySelector('input[name="date"]') : null;
  const todayLocal = () => {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };
  const checkDate = () => {
    if (!dateInput) return true;
    const min = todayLocal();
    dateInput.min = min;
    const past = dateInput.value && dateInput.value < min;
    dateInput.setCustomValidity(past ? "Pick today or a later date. Past dates can’t be booked." : "");
    return !past;
  };
  if (dateInput) {
    checkDate();
    dateInput.addEventListener("focus", checkDate);
    dateInput.addEventListener("input", checkDate);
    dateInput.addEventListener("change", checkDate);
    dateInput.addEventListener("click", () => {
      checkDate();
      if (typeof dateInput.showPicker === "function") {
        try { dateInput.showPicker(); } catch (err) { /* not allowed here; native control still works */ }
      }
    });
  }

  // Guest count: under 50 gets a friendly heads-up, never a hard block.
  const GUEST_MIN = 50;
  const guestInput = form ? form.querySelector('input[name="guests"]') : null;
  const guestDialog = document.getElementById("guest-dialog");
  let guestAcked = null; // the under-50 value the visitor already chose to keep
  let guestMode = "field";
  const guestsLow = () => {
    if (!guestInput || guestInput.value === "") return false;
    const n = Number(guestInput.value);
    return Number.isFinite(n) && n > 0 && n < GUEST_MIN;
  };
  const openGuestDialog = (mode) => {
    if (!guestDialog || typeof guestDialog.showModal !== "function") return false;
    guestMode = mode;
    guestDialog.querySelector('[data-guest="go"]').textContent = mode === "submit" ? "Send anyway" : "Keep it";
    if (!guestDialog.open) guestDialog.showModal();
    guestDialog.querySelector('[data-guest="change"]').focus();
    return true;
  };
  if (guestDialog && guestInput) {
    guestDialog.addEventListener("click", (e) => {
      const b = e.target.closest("[data-guest]");
      if (!b) return;
      if (b.dataset.guest === "change") {
        guestDialog.close("change");
      } else {
        guestAcked = guestInput.value;
        guestDialog.close("go");
      }
    });
    guestDialog.addEventListener("close", () => {
      if (guestDialog.returnValue === "go" && guestMode === "submit") {
        guestDialog.returnValue = "";
        if (typeof form.requestSubmit === "function") form.requestSubmit();
        else form.dispatchEvent(new Event("submit", { cancelable: true }));
        return;
      }
      guestDialog.returnValue = "";
      guestInput.focus();
      if (guestInput.select) guestInput.select();
    });
    guestInput.addEventListener("change", () => {
      if (guestsLow() && guestInput.value !== guestAcked) openGuestDialog("field");
    });
  }

  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const note = form.querySelector(".form-note");
      const btn = form.querySelector('button[type="submit"]');
      const show = (msg) => { if (note) { note.hidden = false; note.textContent = msg; } };
      if (!checkDate()) show(dateInput.validationMessage);
      if (!form.checkValidity()) { form.reportValidity(); return; }
      if (guestsLow() && guestInput.value !== guestAcked && openGuestDialog("submit")) return;
      btn.disabled = true;
      show("Sending…");
      try {
        const res = await fetch("https://formsubmit.co/ajax/desisoundguys@gmail.com", {
          method: "POST",
          headers: { Accept: "application/json" },
          body: new FormData(form),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || String(data.success) === "false") throw new Error(data.message || "failed");
        form.reset();
        guestAcked = null;
        window.location.assign("/thank-you/");
        return;
      } catch (err) {
        show("Couldn’t send right now. Email desisoundguys@gmail.com or call (206) 388-8696.");
      } finally {
        btn.disabled = false;
      }
    });
  }

  const reveals = document.querySelectorAll(".reveal");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion || !("IntersectionObserver" in window)) {
    reveals.forEach((el) => el.classList.add("in"));
  } else {
    const io = new IntersectionObserver((entries, obs) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          obs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -8% 0px" });
    reveals.forEach((el) => io.observe(el));
    const hero = document.querySelector(".hero-copy");
    if (hero) hero.classList.add("in");
  }

  async function urlExists(url) {
    try {
      const res = await fetch(url, { method: "HEAD" });
      return res.ok;
    } catch (err) {
      return false;
    }
  }

  async function firstExisting(urls) {
    for (const url of urls) {
      if (await urlExists(url)) return url;
    }
    return "";
  }


  // Hero backdrop: Ashna + Tony highlight loop (hero-mobile.mp4 on small screens), poster underneath.
  // Plays even with Reduce Motion on (it's the main visual, muted, no flashing), and retries on the
  // first tap/click when the browser blocks autoplay (iOS Low Power Mode, data saver).
  const heroEl = document.querySelector(".hero");
  const heroVideo = heroEl && heroEl.querySelector(".hero-video");
  if (heroEl && heroVideo) {
    const poster = "media/videos/hero.jpg";
    heroVideo.setAttribute("poster", poster);
    heroEl.classList.add("has-poster");
    heroEl.querySelector(".hero-stage").style.backgroundImage = "url(\"" + poster + "\")";
    const mobile = window.matchMedia("(max-width: 799px)").matches;
    heroVideo.muted = true;
    heroVideo.defaultMuted = true;
    heroVideo.setAttribute("autoplay", "");
    heroVideo.setAttribute("src", mobile ? "media/videos/hero-mobile.mp4" : "media/videos/hero.mp4");
    heroVideo.preload = "auto";
    heroEl.classList.add("has-video");
    const playHero = function () {
      if (!heroVideo.paused) return;
      const play = heroVideo.play();
      if (play && play.catch) play.catch(function () {});
    };
    playHero();
    heroVideo.addEventListener("canplay", playHero, { once: true });
    ["touchend", "click", "keydown"].forEach(function (ev) {
      document.addEventListener(ev, playHero, { once: true, passive: true });
    });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) playHero(); });
  }

  // Effect tile clips: loaded and played only when visible and motion is OK; poster otherwise
  const reduceClips = window.matchMedia("(prefers-reduced-motion: reduce)");
  document.querySelectorAll("video.fx-clip[data-src]").forEach((clip) => {
    let inView = false;
    const sync = () => {
      if (reduceClips.matches || !inView) { clip.pause(); return; }
      if (!clip.getAttribute("src")) clip.src = clip.dataset.src;
      window.dsgPlay(clip, function () { return inView && !reduceClips.matches; });
    };
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((entries) => { inView = entries[0].isIntersecting; sync(); }, { rootMargin: "200px" }).observe(clip);
    } else { inView = true; sync(); }
    if (reduceClips.addEventListener) reduceClips.addEventListener("change", sync);
  });

  // Featured loop clips (video[data-loop-clip]): play only in view; with Reduce Motion they stay on the
  // poster and get native controls so a visitor can still press play.
  document.querySelectorAll("video[data-loop-clip]").forEach((clip) => {
    let inView = false;
    clip.muted = true;
    const sync = () => {
      if (reduceClips.matches) { clip.pause(); clip.controls = true; return; }
      clip.controls = false;
      if (!inView) { clip.pause(); return; }
      window.dsgPlay(clip, function () { return inView && !reduceClips.matches; });
    };
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((entries) => { inView = entries[0].isIntersecting; sync(); }, { threshold: 0.25 }).observe(clip);
    } else { inView = true; sync(); }
    if (reduceClips.addEventListener) reduceClips.addEventListener("change", sync);
  });

  // Photos + lightbox. Gallery tiles ship with real src values so every photo
  // is visible without waiting on IntersectionObserver, lazy-load, or a HEAD probe.
  const shots = Array.from(document.querySelectorAll(".gallery-grid .shot"));
  const lightbox = document.querySelector("#lightbox");
  const lbImg = lightbox ? lightbox.querySelector("img") : null;
  const lbCap = lightbox ? lightbox.querySelector(".lightbox-cap") : null;
  let lbIndex = 0;

  shots.forEach((shot) => {
    const img = shot.querySelector("img");
    if (img && img.getAttribute("src")) {
      img.hidden = false;
      img.loading = "eager";
      shot.classList.add("has-photo");
      return;
    }
    const base = shot.getAttribute("data-photo");
    if (!base) return;
    firstExisting([base + ".webp", base + ".jpg", base + ".jpeg"]).then((url) => {
      if (!url || !img) return;
      img.src = url;
      img.hidden = false;
      shot.classList.add("has-photo");
    });
  });

  function openLightbox(index) {
    if (!lightbox || !lbImg || !shots.length) return;
    lbIndex = (index + shots.length) % shots.length;
    const shot = shots[lbIndex];
    const img = shot.querySelector("img");
    const cap = shot.querySelector("figcaption");
    const name = cap ? cap.querySelector("span") : null;
    if (img && img.getAttribute("src") && !img.hidden) {
      lbImg.src = img.currentSrc || img.src;
      lbImg.alt = img.alt || "";
    } else {
      lbImg.removeAttribute("src");
      lbImg.alt = "";
    }
    if (lbCap) {
      lbCap.textContent = name ? name.textContent : (cap ? cap.textContent.trim() : "");
    }
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
    const closeBtn = lightbox.querySelector(".lightbox-close");
    if (closeBtn) closeBtn.focus();
  }

  function closeLightbox() {
    if (!lightbox) return;
    lightbox.hidden = true;
    document.body.style.overflow = "";
  }

  shots.forEach((shot, index) => {
    const btn = shot.querySelector(".shot-open");
    if (btn) btn.addEventListener("click", () => openLightbox(index));
  });

  if (lightbox) {
    const closeBtn = lightbox.querySelector(".lightbox-close");
    const prevBtn = lightbox.querySelector(".lightbox-prev");
    const nextBtn = lightbox.querySelector(".lightbox-next");
    if (closeBtn) closeBtn.addEventListener("click", closeLightbox);
    if (prevBtn) prevBtn.addEventListener("click", () => openLightbox(lbIndex - 1));
    if (nextBtn) nextBtn.addEventListener("click", () => openLightbox(lbIndex + 1));
    lightbox.addEventListener("click", (event) => {
      if (event.target === lightbox) closeLightbox();
    });
    document.addEventListener("keydown", (event) => {
      if (lightbox.hidden) return;
      if (event.key === "Escape") closeLightbox();
      if (event.key === "ArrowLeft") openLightbox(lbIndex - 1);
      if (event.key === "ArrowRight") openLightbox(lbIndex + 1);
    });
  }
})();

// YouTube: load the player only when a card is clicked
function bindYt(card) {
  if (card.tagName === 'A') return; // Videos section cards are plain links to youtube.com
  if (!card.dataset.yt) return; // local preview clips (figure.clip-card) are not YouTube facades
  card.addEventListener('click', function () {
    if (card.querySelector('iframe')) return;
    var f = document.createElement('iframe');
    f.src = 'https://www.youtube-nocookie.com/embed/' + card.dataset.yt + '?autoplay=1&rel=0&playsinline=1';
    f.title = card.getAttribute('aria-label');
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    card.innerHTML = '';
    card.appendChild(f);
  });
}
document.querySelectorAll('.yt-card').forEach(bindYt);

// Tap-to-play fix for iPhone/iPad (and Safari on Mac, which also blocks autoplay in a freshly created iframe).
// iOS Safari ignores autoplay=1 inside an iframe that was created after the tap, so the first tap on a
// YouTube card only swapped the thumbnail for YouTube's own paused player and visitors had to tap again.
// The player is loaded ahead of time underneath the thumbnail. The thumbnail lets the tap
// pass through (pointer-events: none), so the tap lands on YouTube's own play button and starts playback.
// The thumbnail fades out once the player reports that it is playing or buffering.
(function () {
  var cards = [].slice.call(document.querySelectorAll('button.yt-card[data-yt]'));
  if (!cards.length) return;
  var origin = encodeURIComponent(location.origin);
  function arm(card) {
    if (card.classList.contains('yt-armed') || card.querySelector('iframe')) return;
    var cover = document.createElement('span');
    cover.className = 'yt-cover';
    cover.setAttribute('aria-hidden', 'true');
    while (card.firstChild) cover.appendChild(card.firstChild);
    var f = document.createElement('iframe');
    f.className = 'yt-frame-pre';
    f.src = 'https://www.youtube-nocookie.com/embed/' + card.dataset.yt + '?playsinline=1&rel=0&enablejsapi=1&origin=' + origin;
    f.title = card.getAttribute('aria-label') || 'YouTube video';
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    f.addEventListener('load', function () {
      try { f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: card.dataset.yt }), '*'); } catch (e) {}
    });
    card.appendChild(f);
    card.appendChild(cover);
    card.classList.add('yt-armed');
  }
  window.addEventListener('message', function (ev) {
    var host = '';
    try { host = new URL(ev.origin).hostname; } catch (e) { return; }
    if (!/(^|\.)youtube(-nocookie)?\.com$/.test(host)) return;
    var d = ev.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return; } }
    if (!d || !d.info || typeof d.info !== 'object') return;
    var st = d.info.playerState;
    if (st !== 1 && st !== 3) return; // 1 playing, 3 buffering
    cards.forEach(function (card) {
      var f = card.querySelector('iframe.yt-frame-pre');
      if (f && f.contentWindow === ev.source) card.classList.add('is-playing');
    });
  });
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { arm(e.target); io.unobserve(e.target); }
      });
    }, { rootMargin: '600px 0px' });
    cards.forEach(function (c) { io.observe(c); });
  } else {
    cards.forEach(arm);
  }
})();

// Effects explained: one detail dialog at a time, built from the matching panel
(function () {
  var dialog = document.getElementById('fx-dialog');
  if (!dialog || typeof dialog.showModal !== 'function') {
    document.documentElement.classList.remove('js');
    return;
  }
  var body = dialog.querySelector('.fx-dialog-body');
  var closeBtn = dialog.querySelector('.fx-close');
  var lastBtn = null;
  function open(btn) {
    var panel = document.getElementById('fx-' + btn.dataset.fx);
    if (!panel) return;
    if (lastBtn && lastBtn !== btn) lastBtn.setAttribute('aria-expanded', 'false');
    var copy = panel.cloneNode(true);
    copy.removeAttribute('id');
    var h = copy.querySelector('h3');
    if (h) h.id = 'fx-dialog-title';
    var img = copy.querySelector('img');
    if (img) img.loading = 'eager';
    // Stacked layout: title + text first, then the tile's own clip at full width.
    // No photos in pop-ups: tiles without a clip get a video placeholder.
    copy.querySelectorAll('.fx-photo').forEach(function (el) { el.remove(); });
    var tileClip = btn.querySelector('video.fx-clip[data-src]');
    var media;
    if (tileClip) {
      media = document.createElement('video');
      media.className = 'fx-photo fx-pop-clip';
      media.muted = true; media.loop = true; media.playsInline = true;
      media.setAttribute('muted', ''); media.setAttribute('playsinline', '');
      media.preload = 'auto';
      media.poster = tileClip.getAttribute('poster') || '';
      media.setAttribute('aria-label', tileClip.getAttribute('aria-label') || '');
      media.width = tileClip.width; media.height = tileClip.height;
      media.src = tileClip.dataset.src;
    } else {
      media = document.createElement('span');
      media.className = 'fx-photo fx-ph';
      media.innerHTML = '<span class="need">[Add: video]</span>';
    }
    copy.appendChild(media);
    var slot = copy.querySelector('.fx-video');
    if (slot && !(panel.dataset.yt || '').trim()) { slot.remove(); slot = null; }
    var yt = (panel.dataset.yt || '').trim();
    var name = h ? h.textContent : 'Effect';
    if (slot) {
      if (yt) {
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'yt-card';
        card.dataset.yt = yt;
        card.setAttribute('aria-label', 'Play: ' + name);
        card.innerHTML = '<img src="https://i.ytimg.com/vi/' + encodeURIComponent(yt) + '/hqdefault.jpg" alt="" width="480" height="360"><span class="yt-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" focusable="false"><path d="M8 5v14l11-7z" fill="currentColor"/></svg></span>';
        slot.appendChild(card);
        bindYt(card);
      } else {
        slot.innerHTML = '<div class="fx-video-ph"><span class="need">[Add: video]</span></div>';
      }
    }
    body.innerHTML = '';
    body.appendChild(copy);
    lastBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    if (!dialog.open) dialog.showModal();
    closeBtn.focus();
    var popClip = body.querySelector('video.fx-pop-clip');
    if (popClip && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      var pp = popClip.play();
      if (pp && pp.catch) pp.catch(function () {});
    }
  }
  document.querySelectorAll('.fx-btn').forEach(function (btn) {
    btn.addEventListener('click', function () { open(btn); });
  });
  function cleanup() {
    var popClip = body.querySelector('video.fx-pop-clip');
    if (popClip) { popClip.pause(); popClip.removeAttribute('src'); popClip.load(); }
    body.innerHTML = '';
    if (lastBtn) {
      lastBtn.setAttribute('aria-expanded', 'false');
      lastBtn.focus();
      lastBtn = null;
    }
  }
  function closeFx() {
    if (dialog.open) dialog.close();
    cleanup();
  }
  closeBtn.addEventListener('click', closeFx);
  dialog.addEventListener('click', function (e) { if (e.target === dialog) closeFx(); });
  dialog.addEventListener('cancel', function (e) { e.preventDefault(); closeFx(); });
  dialog.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); closeFx(); } });
  dialog.addEventListener('close', cleanup);
})();

// Deep links to an effect explainer: /#fx-<name> (e.g. /#fx-led-video-wall) scrolls to
// "Effects decoded" and opens that tile's dialog exactly as a click on the tile would.
// Works on page load and on hashchange. Closing and focus handling are unchanged.
(function () {
  var dialog = document.getElementById('fx-dialog');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  function tileFromHash() {
    var m = /^#fx-([a-z0-9-]+)$/i.exec(window.location.hash || '');
    if (!m) return null;
    var name = m[1];
    if (!document.getElementById('fx-' + name)) return null;
    var btn = null;
    document.querySelectorAll('.fx-btn[data-fx]').forEach(function (b) { if (!btn && b.dataset.fx === name) btn = b; });
    return btn;
  }
  function openFromHash() {
    var btn = tileFromHash();
    if (!btn) return;
    var section = document.getElementById('effects') || btn;
    // Put the section in view instantly (no long smooth scroll), then open like a click.
    try { section.scrollIntoView({ behavior: 'instant', block: 'start' }); }
    catch (err) { section.scrollIntoView(); }
    btn.click();
  }
  function settle() {
    // Layout above can still shift while images/video posters load; keep the section in view.
    if (!tileFromHash() || !dialog.open) return;
    var section = document.getElementById('effects');
    if (!section) return;
    [60, 400, 1200].forEach(function (ms) {
      setTimeout(function () {
        if (!dialog.open || !tileFromHash()) return;
        if (Math.abs(section.getBoundingClientRect().top - 80) < 4) return;
        try { section.scrollIntoView({ behavior: 'instant', block: 'start' }); }
        catch (err) { section.scrollIntoView(); }
      }, ms);
    });
  }
  function onLoad() {
    openFromHash();
    if (!tileFromHash()) return;
    if (document.readyState === 'complete') settle();
    else window.addEventListener('load', settle);
    // Keyboard users: land on Close like a click does (the browser's own load-time focus reset can drop it).
    window.addEventListener('load', function () {
      setTimeout(function () {
        var closeBtn2 = dialog.querySelector('.fx-close');
        if (dialog.open && closeBtn2 && !dialog.contains(document.activeElement)) closeBtn2.focus({ preventScroll: true });
      }, 0);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onLoad);
  else onLoad();
  window.addEventListener('hashchange', openFromHash);
})();

// ===== Alive 1: index children so they cascade =====
document.querySelectorAll(".svc-grid, .fx-grid, .steps, .review-grid, .reviews-grid").forEach(function (g) {
  Array.prototype.forEach.call(g.children, function (c, i) { c.style.setProperty("--i", i); });
});

// ===== Alive 3: count-up on trust row =====
(function () {
  var row = document.querySelector(".trust-row");
  if (!row) return;
  var targets = [];
  row.querySelectorAll("strong").forEach(function (s) {
    var t = s.firstChild;
    if (!t || t.nodeType !== 3) return;
    var m = t.nodeValue.match(/^(\d+(?:\.\d)?)(.*)$/);
    if (!m) return;
    s.setAttribute("data-count", "");
    targets.push({ node: t, end: parseFloat(m[1]), dec: m[1].indexOf(".") > -1 ? 1 : 0, rest: m[2] });
  });
  if (!targets.length || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
  targets.forEach(function (o) { o.node.nodeValue = (0).toFixed(o.dec) + o.rest; });
  new IntersectionObserver(function (entries, obs) {
    if (!entries[0].isIntersecting) return;
    obs.disconnect();
    var t0 = performance.now(), dur = 1400;
    (function tick(now) {
      var p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      targets.forEach(function (o) { o.node.nodeValue = (o.end * e).toFixed(o.dec) + o.rest; });
      if (p < 1) requestAnimationFrame(tick);
    })(t0);
  }, { threshold: 0.4 }).observe(row);
})();

// ===== Alive 5: cursor spotlight on dark sections (mouse/trackpad only, off for reduced motion) =====
(function () {
  if (!window.matchMedia("(pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.documentElement.classList.add("spot-on");
  var secs = document.querySelectorAll(".services, .book, .hero-strip, .lighting-section, .team, .about");
  var raf = 0, last = null, active = null;
  function paint() {
    raf = 0;
    if (!last) return;
    var r = last.sec.getBoundingClientRect();
    last.sec.style.setProperty("--mx", (last.x - r.left) + "px");
    last.sec.style.setProperty("--my", (last.y - r.top) + "px");
  }
  secs.forEach(function (sec) {
    sec.addEventListener("pointermove", function (e) {
      if (active !== sec) { if (active) active.style.setProperty("--spot", "0"); active = sec; sec.style.setProperty("--spot", "1"); }
      last = { sec: sec, x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(paint);
    }, { passive: true });
    sec.addEventListener("pointerleave", function () { sec.style.setProperty("--spot", "0"); if (active === sec) active = null; });
  });
})();

// ===== Alive 6: header state on scroll =====
(function () {
  var header = document.querySelector(".site-header");
  if (!header) return;
  var ticking = false;
  function update() { ticking = false; header.classList.toggle("is-scrolled", window.scrollY > 40); }
  window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
})();


// YT 4: silent in-view preview loops. A card plays its clip only if it has
// data-preview="media/videos/<clip>.mp4" (his own footage from that event).
// Cards without it keep the YouTube thumbnail. Off for reduced motion.
// Also covers .blog-card on /blog/. Clips are lazy-loaded: src is set only
// when the card nears the viewport, unloaded when it leaves, and at most
// three play at once on small screens so a phone doesn't start all of them.
(function () {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var cards = document.querySelectorAll('.yt-grid .yt-card[data-preview], .blog-card[data-preview], .post-ig-hero[data-preview]');
  if (!cards.length || !('IntersectionObserver' in window)) return;
  var narrow = window.matchMedia('(max-width: 699px)');
  var visible = [];            // cards currently near the viewport (IntersectionObserver)
  var timer = 0;
  // Phones: up to 3 at once (a screen fits about 3 stacked cards), desktop: 12.
  function cap() { return narrow.matches ? 3 : 12; }
  function hasPlayer(card) { return !!card.querySelector('iframe'); } // YouTube player replaced the preview
  function ensure(card) {
    var v = card.querySelector('.yt-preview');
    if (!v) {
      v = document.createElement('video');
      v.className = 'yt-preview';
      v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true;
      v.preload = 'none';
      v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', '');
      v.setAttribute('aria-hidden', 'true');
      var hook = card.querySelector('.yt-play') || card.querySelector('.card-body');
      if (hook) card.insertBefore(v, hook); else card.appendChild(v);
    }
    if (!v.getAttribute('src')) v.src = card.dataset.preview;
    return v;
  }
  function distance(card) {
    var r = card.getBoundingClientRect();
    var dy = (r.top + r.bottom) / 2 - window.innerHeight / 2;
    var dx = (r.left + r.right) / 2 - window.innerWidth / 2;
    return Math.abs(dy) + Math.abs(dx);
  }
  function stop(card, unload) {
    var v = card.querySelector('.yt-preview');
    if (!v) return;
    try { v.pause(); } catch (err) {}
    if (unload && v.getAttribute('src')) { v.removeAttribute('src'); v.load(); }
  }
  // Single source of truth: the cards nearest the middle of the screen play (up to cap),
  // everything else pauses. Runs on every visibility change, so a card that was bumped
  // by the cap starts again as soon as there is room, instead of staying frozen.
  function reconcile() {
    var list = visible.filter(function (c) { return !hasPlayer(c); });
    list.sort(function (a, b) { return distance(a) - distance(b); });
    list.forEach(function (card, i) {
      if (i < cap()) {
        var v = ensure(card);
        if (v.paused) window.dsgPlay(v, function () { return visible.indexOf(card) !== -1; });
      } else {
        stop(card, false);
      }
    });
  }
  function soon() { clearTimeout(timer); timer = setTimeout(reconcile, 120); }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      var card = e.target, i = visible.indexOf(card);
      if (e.isIntersecting) { if (i === -1) visible.push(card); }
      else { if (i !== -1) visible.splice(i, 1); stop(card, true); }
    });
    reconcile();
  }, { threshold: 0.35, rootMargin: '80px 0px' });
  cards.forEach(function (c) { io.observe(c); });
  window.addEventListener('scroll', soon, { passive: true });
  window.addEventListener('resize', soon);
})();

// YT 5: category filters (from the video titles). Chips with no videos hide.
(function () {
  var bar = document.querySelector('.yt-filters');
  var grid = document.querySelector('.yt-grid');
  if (!bar || !grid) return;
  var cards = [].slice.call(grid.querySelectorAll('.yt-card'));
  var chips = [].slice.call(bar.querySelectorAll('.yt-chip'));
  chips.forEach(function (chip) {
    var f = chip.dataset.filter;
    if (f !== 'all' && !cards.some(function (c) { return c.dataset.cat === f; })) chip.hidden = true;
    chip.addEventListener('click', function () {
      chips.forEach(function (c) { c.setAttribute('aria-pressed', String(c === chip)); });
      var shown = 0;
      cards.forEach(function (c) {
        var on = f === 'all' || c.dataset.cat === f;
        c.hidden = !on; c.classList.remove('yt-solo');
        if (on) shown++;
      });
      if (shown === 1) cards.filter(function (c) { return !c.hidden; })[0].classList.add('yt-solo');
      grid.classList.toggle('is-filtered', f !== 'all');
      grid.scrollLeft = 0;
      grid.dispatchEvent(new CustomEvent('yt:filter'));
    });
  });
})();

// YT 6: phone carousel arrows + progress dots (hidden on wider screens by CSS)
(function () {
  var grid = document.querySelector('.yt-grid');
  var nav = document.querySelector('.yt-nav');
  if (!grid || !nav) return;
  var dotsEl = nav.querySelector('.yt-dots');
  var prev = nav.querySelector('.yt-prev'), next = nav.querySelector('.yt-next');
  var smooth = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  function visible() { return [].slice.call(grid.querySelectorAll('.yt-card')).filter(function (c) { return !c.hidden; }); }
  function current() {
    var v = visible(), x = grid.scrollLeft, best = 0, d = Infinity;
    v.forEach(function (c, i) { var dd = Math.abs(c.offsetLeft - grid.offsetLeft - x - parseFloat(getComputedStyle(grid).paddingLeft || 0)); if (dd < d) { d = dd; best = i; } });
    if (grid.scrollLeft + grid.clientWidth >= grid.scrollWidth - 4) best = v.length - 1;
    return best;
  }
  function go(i) {
    var v = visible(); if (!v[i]) return;
    grid.scrollTo({ left: v[i].offsetLeft - v[0].offsetLeft, behavior: smooth });
  }
  function build() {
    dotsEl.innerHTML = '';
    var v = visible();
    nav.hidden = v.length < 2;
    v.forEach(function (c, i) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'yt-dot';
      b.setAttribute('aria-label', 'Go to video ' + (i + 1) + ' of ' + v.length);
      b.addEventListener('click', function () { go(i); });
      dotsEl.appendChild(b);
    });
    sync();
  }
  var ticking = false;
  function sync() {
    ticking = false;
    var i = current(), n = visible().length;
    [].forEach.call(dotsEl.children, function (d, k) { d.classList.toggle('is-on', k === i); d.setAttribute('aria-current', k === i ? 'true' : 'false'); });
    prev.disabled = i <= 0; next.disabled = i >= n - 1;
  }
  grid.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(sync); } }, { passive: true });
  prev.addEventListener('click', function () { go(Math.max(0, current() - 1)); });
  next.addEventListener('click', function () { go(Math.min(visible().length - 1, current() + 1)); });
  grid.addEventListener('yt:filter', build);
  window.addEventListener('resize', sync);
  build();
})();

// About section loop: muted autoplay when in view; poster only if reduced motion.
(function () {
  var fig = document.querySelector(".about-photo");
  var video = fig && fig.querySelector(".about-video");
  if (!fig || !video) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var mobile = window.matchMedia("(max-width: 799px)").matches;
  video.muted = true;
  video.defaultMuted = true;
  video.loop = true;
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  video.setAttribute("src", mobile ? "/media/videos/about-dsg-640.mp4" : "/media/videos/about-dsg.mp4");
  video.preload = "metadata";
  var playAbout = function () {
    if (!video.paused) return;
    var p = video.play();
    if (p && p.catch) p.catch(function () {});
  };
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) playAbout();
        else video.pause();
      });
    }, { threshold: 0.25 });
    io.observe(fig);
  } else {
    playAbout();
  }
  ["touchend", "click", "keydown"].forEach(function (ev) {
    document.addEventListener(ev, playAbout, { once: true, passive: true });
  });
})();


// IG recap covers and clips: set a blurred --cover backdrop and, on post heroes,
// let portrait media use a taller frame at its natural aspect ratio.
(function () {
  function apply(el, img) {
    var src = img.getAttribute("src") || "";
    if (src.indexOf("/media/ig/") === -1) return;
    el.style.setProperty("--cover", 'url("' + src + '")');
    el.classList.add("ig-uncrop");
    if (!el.querySelector(":scope > .ig-uncrop-bg")) {
      var bg = document.createElement("span");
      bg.className = "ig-uncrop-bg";
      bg.setAttribute("aria-hidden", "true");
      el.insertBefore(bg, el.firstChild);
    }
    if (!el.classList.contains("post-ig-hero")) return;
    function setAr() {
      if (!img.naturalWidth || !img.naturalHeight) return;
      if (img.naturalHeight >= img.naturalWidth * 1.05) {
        el.style.setProperty("--media-ar", img.naturalWidth + " / " + img.naturalHeight);
        el.classList.add("ig-portrait");
      }
    }
    if (img.complete) setAr();
    else img.addEventListener("load", setAr);
  }
  document.querySelectorAll(".blog-card > img[src*='/media/ig/']").forEach(function (img) {
    apply(img.parentElement, img);
  });
  document.querySelectorAll(".post-ig-hero > img").forEach(function (img) {
    apply(img.parentElement, img);
  });
})();

// Homepage reviews: one visible card at a time, auto-advance (Krish t30u)
(function () {
  var root = document.querySelector("#reviews .review-rotator");
  if (!root) return;
  var cards = root.querySelectorAll(".review-card");
  var dotsWrap = root.querySelector(".review-dots");
  var prevBtn = root.querySelector(".review-prev");
  var nextBtn = root.querySelector(".review-next");
  if (!cards.length) return;

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var i = 0;
  var timer = null;
  var paused = false;
  var tapPaused = false;
  // Flat 2s per review (Krish t34u). Pause on hover/focus/tap and
  // no auto-advance under prefers-reduced-motion are unchanged.
  var DWELL_MS = 2000;

  function go(n, user) {
    i = (n + cards.length) % cards.length;
    cards.forEach(function (c, idx) {
      var on = idx === i;
      c.classList.toggle("is-active", on);
      c.setAttribute("aria-hidden", on ? "false" : "true");
    });
    if (dotsWrap) {
      Array.prototype.forEach.call(dotsWrap.children, function (d, idx) {
        var on = idx === i;
        d.classList.toggle("is-on", on);
        d.setAttribute("aria-selected", on ? "true" : "false");
        d.tabIndex = on ? 0 : -1;
      });
    }
    if (user) {
      paused = false;
      tapPaused = false;
      restart();
    } else {
      schedule();
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (reduce || paused) return;
    timer = setTimeout(function () { go(i + 1, false); }, DWELL_MS);
  }
  function stop() {
    clearTimeout(timer);
    timer = null;
  }
  function restart() {
    stop();
    schedule();
  }

  cards.forEach(function (c, idx) {
    if (!c.id) c.id = "review-" + (idx + 1);
    c.setAttribute("role", "group");
    c.setAttribute("aria-roledescription", "slide");
    c.setAttribute("aria-label", (idx + 1) + " of " + cards.length);
  });

  if (dotsWrap) {
    cards.forEach(function (c, idx) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "review-dot";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-label", "Review " + (idx + 1) + " of " + cards.length);
      b.setAttribute("aria-controls", c.id);
      b.addEventListener("click", function () { go(idx, true); });
      dotsWrap.appendChild(b);
    });
  }
  if (prevBtn) prevBtn.addEventListener("click", function () { go(i - 1, true); });
  if (nextBtn) nextBtn.addEventListener("click", function () { go(i + 1, true); });

  root.addEventListener("mouseenter", function () { paused = true; stop(); });
  root.addEventListener("mouseleave", function () {
    if (tapPaused || root.contains(document.activeElement)) { paused = true; return; }
    paused = false;
    schedule();
  });
  root.addEventListener("focusin", function () { paused = true; stop(); });
  root.addEventListener("focusout", function (e) {
    if (root.contains(e.relatedTarget)) return;
    paused = tapPaused;
    if (!paused) schedule();
  });

  root.addEventListener("click", function (e) {
    if (e.target.closest(".review-rotator-nav, .review-arrow, .review-dot")) return;
    if (!e.target.closest(".review-card")) return;
    tapPaused = !tapPaused;
    paused = tapPaused;
    if (paused) stop();
    else schedule();
  });

  var x0 = null, y0 = null;
  root.addEventListener("touchstart", function (e) {
    if (!e.changedTouches[0]) return;
    x0 = e.changedTouches[0].clientX;
    y0 = e.changedTouches[0].clientY;
    paused = true;
    stop();
  }, { passive: true });
  root.addEventListener("touchend", function (e) {
    if (x0 == null || !e.changedTouches[0]) {
      paused = tapPaused;
      if (!paused) schedule();
      return;
    }
    var dx = e.changedTouches[0].clientX - x0;
    var dy = e.changedTouches[0].clientY - y0;
    x0 = y0 = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      go(i + (dx < 0 ? 1 : -1), true);
    } else {
      paused = tapPaused;
      if (!paused) schedule();
    }
  }, { passive: true });

  root.addEventListener("keydown", function (e) {
    if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1, true); }
    if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1, true); }
  });

  go(0, false);
})();

// Guide pages: the top clip loops silently; retry on first tap if the browser blocked autoplay (iOS Low Power Mode).
(function () {
  document.querySelectorAll("video.post-loop").forEach(function (v) {
    v.muted = true; v.defaultMuted = true;
    if (window.dsgPlay) window.dsgPlay(v, function () { return true; });
  });
})();

// Homepage #gallery: horizontal scroll-snap slider, auto-advances every 2s (mockup)
(function () {
  var slider = document.querySelector("#gallery .gallery-slider");
  if (!slider) return;
  var track = slider.querySelector(".gallery-grid");
  var shots = Array.prototype.slice.call(track.querySelectorAll(":scope > .shot"));
  var dotsWrap = slider.querySelector(".gallery-dots");
  var prevBtn = slider.querySelector(".gallery-prev");
  var nextBtn = slider.querySelector(".gallery-next");
  var n = shots.length;
  if (n < 2) return;

  var reduceMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
  var DWELL_MS = 2000;
  var RESUME_MS = 2500;
  var lightbox = document.querySelector("#lightbox");

  // Seamless loop: clone of the last photo before slide 1, clone of the first after slide n.
  function makeClone(shot) {
    var c = shot.cloneNode(true);
    c.classList.remove("shot", "has-photo");
    c.classList.add("gallery-clone");
    c.removeAttribute("data-index");
    c.setAttribute("aria-hidden", "true");
    var b = c.querySelector("button");
    if (b) { b.removeAttribute("aria-label"); b.tabIndex = -1; b.disabled = true; }
    var img = c.querySelector("img");
    if (img) { img.loading = "eager"; img.alt = ""; }
    return c;
  }
  var headClone = makeClone(shots[n - 1]);
  var tailClone = makeClone(shots[0]);
  track.insertBefore(headClone, shots[0]);
  track.appendChild(tailClone);

  shots.forEach(function (s, idx) {
    if (!s.id) s.id = "gallery-slide-" + (idx + 1);
    s.setAttribute("role", "group");
    s.setAttribute("aria-roledescription", "slide");
    s.setAttribute("aria-label", (idx + 1) + " of " + n);
    var img = s.querySelector("img");
    if (img) img.loading = "eager";
  });

  var dots = [];
  if (dotsWrap) {
    shots.forEach(function (s, idx) {
      var d = document.createElement("button");
      d.type = "button";
      d.className = "gallery-dot";
      d.setAttribute("role", "tab");
      d.setAttribute("aria-label", "Photo " + (idx + 1) + " of " + n);
      d.setAttribute("aria-controls", s.id);
      d.addEventListener("click", function () { goReal(idx); userActed(); });
      dotsWrap.appendChild(d);
      dots.push(d);
    });
  }

  // pos = index among track children (0 = head clone, 1..n = real slides, n+1 = tail clone)
  var pos = 1;
  function slideW() { return track.clientWidth; }
  function jumpTo(p) {
    pos = p;
    var prev = track.style.scrollBehavior;
    track.style.scrollBehavior = "auto";
    track.style.scrollSnapType = "none";
    track.scrollLeft = p * slideW();
    track.style.scrollSnapType = "";
    track.style.scrollBehavior = prev;
  }
  function scrollToPos(p, smooth) {
    pos = p;
    track.scrollTo({ left: p * slideW(), behavior: smooth && !reduceMQ.matches ? "smooth" : "auto" });
  }
  function realIndex() {
    if (pos <= 0) return n - 1;
    if (pos >= n + 1) return 0;
    return pos - 1;
  }
  function paint() {
    var r = realIndex();
    dots.forEach(function (d, idx) {
      var on = idx === r;
      d.classList.toggle("is-on", on);
      d.setAttribute("aria-selected", on ? "true" : "false");
      d.tabIndex = on ? 0 : -1;
    });
    slider.setAttribute("data-active", String(r));
  }
  function settle() {
    // After any scroll ends, snap the bookkeeping to the nearest slide and unwrap clones.
    var p = Math.round(track.scrollLeft / slideW());
    pos = p;
    if (p <= 0) jumpTo(n);
    else if (p >= n + 1) jumpTo(1);
    paint();
  }
  var settleTimer = null;
  function scheduleSettle() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 140);
  }
  if ("onscrollend" in track) track.addEventListener("scrollend", function () { clearTimeout(settleTimer); settle(); });
  track.addEventListener("scroll", scheduleSettle, { passive: true });

  function next() { scrollToPos(Math.min(pos + 1, n + 1), true); paintNext(pos); }
  function prev() { scrollToPos(Math.max(pos - 1, 0), true); }
  function paintNext() {}
  function goReal(idx) {
    // If sitting on a clone, unwrap first so the jump distance stays short.
    if (pos <= 0) jumpTo(n);
    else if (pos >= n + 1) jumpTo(1);
    scrollToPos(idx + 1, true);
  }

  jumpTo(1);
  paint();
  window.addEventListener("resize", function () { jumpTo(realIndex() + 1); });
  window.addEventListener("load", function () { jumpTo(realIndex() + 1); });

  // Auto-advance
  var timer = null;
  var hovering = false, touching = false, focused = false, inView = false;
  var resumeTimer = null;
  function lbOpen() { return lightbox && !lightbox.hidden; }
  function canRun() {
    return !reduceMQ.matches && !hovering && !touching && !focused && inView && !document.hidden && !lbOpen();
  }
  function stop() { clearTimeout(timer); timer = null; }
  function schedule() {
    stop();
    if (!canRun()) return;
    timer = setTimeout(function () {
      timer = null;
      if (pos <= 0) jumpTo(n);
      else if (pos >= n + 1) jumpTo(1);
      next();
      schedule();
    }, DWELL_MS);
  }
  function userActed() {
    stop();
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(schedule, RESUME_MS);
  }

  if (prevBtn) prevBtn.addEventListener("click", function () { if (pos <= 0) jumpTo(n); else if (pos >= n + 1) jumpTo(1); prev(); userActed(); });
  if (nextBtn) nextBtn.addEventListener("click", function () { if (pos <= 0) jumpTo(n); else if (pos >= n + 1) jumpTo(1); next(); userActed(); });

  slider.addEventListener("mouseenter", function () { hovering = true; stop(); });
  slider.addEventListener("mouseleave", function () { hovering = false; schedule(); });
  slider.addEventListener("focusin", function () { focused = true; stop(); });
  slider.addEventListener("focusout", function (e) { if (slider.contains(e.relatedTarget)) return; focused = false; schedule(); });
  function touchStart() { touching = true; stop(); clearTimeout(resumeTimer); }
  function touchEnd() { touching = false; clearTimeout(resumeTimer); resumeTimer = setTimeout(schedule, RESUME_MS); }
  track.addEventListener("touchstart", touchStart, { passive: true });
  track.addEventListener("touchend", touchEnd, { passive: true });
  track.addEventListener("touchcancel", touchEnd, { passive: true });
  track.addEventListener("pointerdown", function (e) { if (e.pointerType === "mouse") touchStart(); });
  window.addEventListener("pointerup", function (e) { if (e.pointerType === "mouse" && touching) touchEnd(); });
  track.addEventListener("wheel", function (e) { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) userActed(); }, { passive: true });
  track.addEventListener("keydown", function (e) {
    if (e.key === "ArrowRight") { e.preventDefault(); nextBtn && nextBtn.click(); }
    if (e.key === "ArrowLeft") { e.preventDefault(); prevBtn && prevBtn.click(); }
  });
  document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); else schedule(); });
  if (lightbox) new MutationObserver(function () { if (lbOpen()) stop(); else schedule(); }).observe(lightbox, { attributes: true, attributeFilter: ["hidden"] });
  if (reduceMQ.addEventListener) reduceMQ.addEventListener("change", schedule);

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      inView = entries[0].isIntersecting && entries[0].intersectionRatio >= 0.35;
      if (inView) schedule(); else stop();
    }, { threshold: [0, 0.35, 0.6] }).observe(slider);
  } else { inView = true; schedule(); }
})();
