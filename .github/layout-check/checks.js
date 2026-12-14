async (cfg) => {
  const T = cfg.tolerances;
  const out = [];
  const de = document.documentElement;
  const vw = de.clientWidth, vh = window.innerHeight;
  const tol = (w) => Math.max(T.centerPx, (w * T.centerPct) / 100);
  const csCache = new Map();
  const cs = (el) => { let s = csCache.get(el); if (!s) { s = getComputedStyle(el); csCache.set(el, s); } return s; };
  const ignored = (el, check) => {
    const sels = [...(cfg.ignoreSelectors || []), ...(((cfg.ignoreByCheck || {})[check]) || [])];
    for (const s of sels) { try { if (el.closest(s)) return true; } catch (e) {} }
    return false;
  };
  const cssPath = (el) => {
    const parts = [];
    let e = el;
    for (let i = 0; e && e.nodeType === 1 && i < 4; i++, e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      if (e.id) { parts.unshift(s + '#' + e.id); break; }
      const cls = [...e.classList].filter((c) => !/^(in|js|is-.*|open|active)$/.test(c)).slice(0, 2);
      if (cls.length) s += '.' + cls.join('.');
      parts.unshift(s);
      if (e.tagName === 'MAIN' || e.tagName === 'BODY') break;
    }
    return parts.join(' > ');
  };
  const snip = (el) => ((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const r1 = (n) => Math.round(n * 10) / 10;
  const add = (level, check, el, detail, extra) => out.push(Object.assign({ level, check, selector: el ? cssPath(el) : '', text: el ? snip(el) : '', detail }, extra || {}));

  const visibleBox = (el) => {
    const s = cs(el);
    if (s.visibility === 'hidden' || s.visibility === 'collapse' || s.display === 'none') return null;
    if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: false })) return null;
    const closedDetails = el.closest('details:not([open])');
    if (closedDetails && !el.closest('summary')) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    return r;
  };
  const isSrOnly = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const s = cs(e);
      const r = e.getBoundingClientRect();
      if ((r.width <= 2 || r.height <= 2) && (s.overflow === 'hidden' || s.position === 'absolute')) return true;
      if (s.clip && s.clip !== 'auto' && s.position === 'absolute') return true;
      if (s.clipPath && /inset\(50%|inset\(100%/.test(s.clipPath)) return true;
      if (e.getAttribute('aria-hidden') === 'true') return true;
    }
    return false;
  };
  const effOpacity = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= parseFloat(cs(e).opacity); return o; };
  const opacityRoot = (el) => { let root = null; for (let e = el; e && e.nodeType === 1; e = e.parentElement) if (parseFloat(cs(e).opacity) < 0.1) root = e; return root; };
  const directText = (el) => { for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim().length > 0) return true; return false; };
  const lineRects = (el) => {
    const rects = [];
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      for (const q of rg.getClientRects()) if (q.width >= 1 && q.height >= 1) rects.push({ left: q.left, top: q.top, right: q.right, bottom: q.bottom });
    }
    return rects;
  };
  const unionRect = (rs) => {
    if (!rs.length) return null;
    const u = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const q of rs) { u.left = Math.min(u.left, q.left); u.top = Math.min(u.top, q.top); u.right = Math.max(u.right, q.right); u.bottom = Math.max(u.bottom, q.bottom); }
    u.width = u.right - u.left; u.height = u.bottom - u.top;
    return u;
  };
  const xScrollAncestor = (el) => {
    for (let e = el.parentElement; e && e !== document.body && e !== de; e = e.parentElement) {
      const ox = cs(e).overflowX;
      if ((ox === 'auto' || ox === 'scroll') ) return e;
    }
    return null;
  };
  const clipAncestor = (el) => {
    for (let e = el.parentElement; e && e !== document.body && e !== de; e = e.parentElement) {
      const s = cs(e);
      if (s.overflowX === 'hidden' || s.overflowX === 'clip' || s.overflowY === 'hidden' || s.overflowY === 'clip') return e;
      if (s.overflowX === 'auto' || s.overflowX === 'scroll') return null;
    }
    return null;
  };
  const outOfFlow = (el, stopAt) => {
    for (let e = el; e && e !== stopAt && e !== document.body; e = e.parentElement) {
      const s = cs(e);
      if (s.position === 'absolute' || s.position === 'fixed' || s.position === 'sticky') return true;
      if (s.float !== 'none') return true;
      if (s.transform && s.transform !== 'none' && !/^matrix\(1, 0, 0, 1, 0, 0\)$/.test(s.transform)) return true;
    }
    return false;
  };
  // the part of a rect that is actually painted, after overflow clipping by el (optional) and its ancestors
  const clipRect = (rect, el, includeSelf) => {
    let r = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    for (let e = includeSelf ? el : el.parentElement; e && e !== document.body && e !== de; e = e.parentElement) {
      const s = cs(e);
      const cx = s.overflowX !== 'visible', cy = s.overflowY !== 'visible';
      if (!cx && !cy) continue;
      const b = e.getBoundingClientRect();
      if (cx) { r.left = Math.max(r.left, b.left); r.right = Math.min(r.right, b.right); }
      if (cy) { r.top = Math.max(r.top, b.top); r.bottom = Math.min(r.bottom, b.bottom); }
    }
    r.width = Math.max(0, r.right - r.left); r.height = Math.max(0, r.bottom - r.top);
    return r;
  };
  const inter = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

  // ---------- 1. horizontal page overflow ----------
  const sw = Math.max(de.scrollWidth, document.body ? document.body.scrollWidth : 0);
  if (sw > de.clientWidth + T.overflowPx) {
    const offenders = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = visibleBox(el); if (!r) continue;
      if (r.right <= vw + T.overflowPx) continue;
      const pr = el.parentElement && el.parentElement.getBoundingClientRect();
      if (pr && pr.right > vw + T.overflowPx) continue; // report the outermost offender only
      if (clipAncestor(el) || xScrollAncestor(el)) continue;
      if (ignored(el, 'page-overflow')) continue;
      offenders.push([el, r]);
    }
    if (offenders.length) offenders.slice(0, 3).forEach(([el, r]) => add('fail', 'page-overflow', el, 'page scrolls sideways: scrollWidth ' + sw + 'px > viewport ' + vw + 'px; this element reaches x=' + Math.round(r.right)));
    else if (!ignored(document.body, 'page-overflow')) add('fail', 'page-overflow', document.body, 'page scrolls sideways: scrollWidth ' + sw + 'px > viewport ' + vw + 'px');
  }

  // ---------- 2. text checks ----------
  const TEXT_SEL = 'h1,h2,h3,h4,h5,h6,p,li,a,button,td,th,figcaption,span,label,dt,dd,blockquote,strong,em,small,b,i,summary,div,cite,time';
  const texts = [];
  const invisibleGroups = new Map();
  for (const el of document.body.querySelectorAll(TEXT_SEL)) {
    if (!directText(el)) continue;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName)) continue;
    // 2a'. text hidden with visibility:hidden inside main content (reveal patterns that use visibility)
    const vs = cs(el);
    if ((vs.visibility === 'hidden' || vs.visibility === 'collapse') && vs.display !== 'none' && el.closest('main, article') && !el.closest('nav, dialog, details:not([open]), [aria-hidden="true"], [hidden]') && !ignored(el, 'invisible-text')) {
      const hr = el.getBoundingClientRect();
      if (hr.width >= 1 && hr.height >= 1 && hr.right > 0 && hr.left < vw && !isSrOnly(el)) {
        let root = el;
        for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const v = cs(e).visibility; if (v === 'hidden' || v === 'collapse') root = e; else break; }
        const g = invisibleGroups.get(root) || { n: 0, first: el, why: 'visibility:hidden' };
        g.n++; invisibleGroups.set(root, g);
      }
    }
    const box = visibleBox(el); if (!box) continue;
    if (isSrOnly(el)) continue;
    const lines = lineRects(el); if (!lines.length) continue;
    const tb = unionRect(lines);
    const s = cs(el);
    // entirely off-screen elements (off-canvas menus, skip links) are intentional
    if (tb.right <= 0 || tb.left >= vw) continue;
    const clamp = (q) => ({ left: Math.max(q.left, box.left), right: Math.min(q.right, box.right), top: Math.max(q.top, box.top), bottom: Math.min(q.bottom, box.bottom) });
    const olines = lines.map(clamp).filter((q) => q.right > q.left && q.bottom > q.top);
    texts.push({ el, box, lines, tb, olines, otb: unionRect(olines) });

    // 2a. invisible text (e.g. a scroll-reveal that never fires)
    if (!ignored(el, 'invisible-text') && effOpacity(el) < 0.1) {
      const root = opacityRoot(el) || el;
      const g = invisibleGroups.get(root) || { n: 0, first: el, why: 'opacity' };
      g.n++; invisibleGroups.set(root, g);
    }
    // 2b. font-size floor
    const fs = parseFloat(s.fontSize);
    const body = /^(P|LI|TD|TH|DD|BLOCKQUOTE|FIGCAPTION|SUMMARY)$/.test(el.tagName);
    if (fs < (body ? T.minFontPx : T.minLabelFontPx) - 0.2 && el.textContent.trim().length > 2 && !ignored(el, 'font-size')) {
      add(body ? 'fail' : 'warn', 'font-size', el, (body ? 'body text ' : 'small label text ') + 'is ' + r1(fs) + 'px, below the ' + (body ? T.minFontPx : T.minLabelFontPx) + 'px floor');
    }
    // 2c. text running off the viewport
    const scroller = xScrollAncestor(el);
    const vtb = clipRect(tb, el, true);
    if (!scroller && vtb.width > 0 && (vtb.right > vw + T.overflowPx || vtb.left < -T.overflowPx) && !ignored(el, 'text-offscreen'))
      add('fail', 'text-offscreen', el, 'text runs off the viewport (text spans x=' + Math.round(vtb.left) + '..' + Math.round(vtb.right) + ', viewport ' + vw + 'px)');
    // 2d. text clipped by its own box or an overflow:hidden ancestor
    const ellipsis = s.textOverflow === 'ellipsis' || (s.webkitLineClamp && s.webkitLineClamp !== 'none');
    if (!ellipsis && !ignored(el, 'text-clipped')) {
      const ownClip = (s.overflowX === 'hidden' || s.overflowX === 'clip') && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + T.overflowPx;
      const ca = clipAncestor(el);
      let ancClip = false, ar = null;
      if (ca) {
        const as = cs(ca);
        const caEllipsis = as.textOverflow === 'ellipsis' || (as.webkitLineClamp && as.webkitLineClamp !== 'none');
        ar = ca.getBoundingClientRect();
        const pad = 2;
        const clipsX = as.overflowX === 'hidden' || as.overflowX === 'clip';
        const clipsY = as.overflowY === 'hidden' || as.overflowY === 'clip';
        const outX = clipsX && (tb.left < ar.left - pad || tb.right > ar.right + pad);
        // vertical: use the element's line boxes, not glyph boxes (tall display fonts poke above tight line-heights without being clipped)
        const yb = { top: Math.max(tb.top, box.top), bottom: Math.min(tb.bottom, box.bottom) };
        const outY = clipsY && (yb.top < ar.top - pad || yb.bottom > ar.bottom + pad);
        const partlyIn = inter(tb, ar) > 0;
        ancClip = !caEllipsis && partlyIn && (outX || outY);
      }
      if (ownClip) add('fail', 'text-clipped', el, 'text is cut off: content ' + el.scrollWidth + 'px wide in a ' + el.clientWidth + 'px box with overflow hidden');
      else if (ancClip) add('fail', 'text-clipped', el, 'text is cut off by overflow:hidden container ' + cssPath(ca) + ' (text ' + Math.round(tb.left) + ',' + Math.round(tb.top) + '..' + Math.round(tb.right) + ',' + Math.round(tb.bottom) + ' vs box ' + Math.round(ar.left) + ',' + Math.round(ar.top) + '..' + Math.round(ar.right) + ',' + Math.round(ar.bottom) + ')');
    }
    // 2e. text spilling out of its own block box (long words, fixed widths)
    if (s.display !== 'inline' && s.overflowX === 'visible' && el.clientWidth > 0 && !ignored(el, 'text-overflow')) {
      const spill = Math.max(tb.right - box.right, box.left - tb.left);
      if (spill > Math.max(4, T.overflowPx) && el.scrollWidth > el.clientWidth + T.overflowPx)
        add('fail', 'text-overflow', el, 'text sticks out of its box by ' + Math.round(spill) + 'px');
    }
    // 2f. centered text that is not actually centered
    const ta = s.textAlign;
    if ((ta === 'center' || ta === '-webkit-center') && /^(H1|H2|H3|H4|H5|H6|P|FIGCAPTION|BLOCKQUOTE)$/.test(el.tagName) && !ignored(el, 'off-center')
        && (s.position === 'static' || s.position === 'relative') && s.float === 'none') {
      const p = el.parentElement;
      const ps = cs(p);
      const pr = p.getBoundingClientRect();
      const pl = pr.left + parseFloat(ps.paddingLeft) + parseFloat(ps.borderLeftWidth);
      const prr = pr.right - parseFloat(ps.paddingRight) - parseFloat(ps.borderRightWidth);
      const pw = prr - pl;
      let alone = true;
      for (const sib of p.children) {
        if (sib === el) continue;
        const sr = visibleBox(sib); if (!sr) continue;
        const ss = cs(sib); if (ss.position === 'absolute' || ss.position === 'fixed') continue;
        if (sr.top < box.bottom - 1 && sr.bottom > box.top + 1) { alone = false; break; }
      }
      if (alone && pw > 0 && box.width < pw - 1) {
        const lg = box.left - pl, rg = prr - box.right;
        if (Math.abs(lg - rg) > tol(pw)) add('fail', 'off-center', el, 'centered text box is off-center in its container: left gap ' + Math.round(lg) + 'px vs right gap ' + Math.round(rg) + 'px');
      }
      // and the centered block itself vs the viewport when its container spans the page
      const tc = (tb.left + tb.right) / 2, bc = (box.left + box.right) / 2;
      if (Math.abs(tc - bc) > tol(box.width) && lines.length === 1 && !el.querySelector('*'))
        add('fail', 'off-center', el, 'text-align:center but the text sits ' + Math.round(tc - bc) + 'px off the middle of its box');
    }
    // 2g. line length (warning)
    if (vw >= 1280 && el.tagName === 'P' && lines.length >= 2 && !ignored(el, 'line-length')) {
      const c = document.createElement('canvas').getContext('2d');
      c.font = s.fontStyle + ' ' + s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily;
      const sample = 'The quick brown fox jumps over the lazy dog, then dances at the sangeet. ';
      const cw = c.measureText(sample).width / sample.length;
      const maxW = Math.max(...lines.map((q) => q.right - q.left));
      const chars = Math.round(maxW / cw);
      if (chars > T.maxLineChars) add('warn', 'line-length', el, 'about ' + chars + ' characters per line (aim for <= ' + T.maxLineChars + ')');
    }
  }
  for (const [root, g] of invisibleGroups) {
    const why = g.why === 'opacity' ? 'opacity ' + r1(parseFloat(cs(root).opacity)) : 'visibility:hidden';
    add('fail', 'invisible-text', g.first, g.n + ' text element(s) stay invisible after scrolling the whole page (' + why + ' on ' + cssPath(root) + ', a ' + Math.round(root.getBoundingClientRect().height) + 'px tall block). Usually a scroll-reveal that never fires.', { selector: cssPath(root) });
  }

  // ---------- 3. main column / containers centered in the viewport ----------
  const seen = new Set();
  for (const sel of cfg.containerSelectors || []) {
    let list = [];
    try { list = document.querySelectorAll(sel); } catch (e) { continue; }
    for (const el of list) {
      if (seen.has(el)) continue; seen.add(el);
      const r = visibleBox(el); if (!r) continue;
      if (ignored(el, 'column-center')) continue;
      let nested = false;
      for (let e = el.parentElement; e; e = e.parentElement) if (seen.has(e) && e !== el) { nested = true; break; }
      if (nested) continue;
      if (outOfFlow(el, null)) continue;
      if (r.width >= vw - 1) continue;
      const lg = r.left, rg = vw - r.right;
      if (Math.abs(lg - rg) > tol(vw)) add('fail', 'column-center', el, 'content column is off-center: left gap ' + Math.round(lg) + 'px vs right gap ' + Math.round(rg) + 'px (viewport ' + vw + 'px)');
    }
  }

  // ---------- 4. overlaps ----------
  const flowTexts = texts.filter((t) => effOpacity(t.el) >= 0.1 && !outOfFlow(t.el, null) && !ignored(t.el, 'overlap'));
  const media = [];
  for (const m of document.body.querySelectorAll('img,video,iframe')) {
    const r = visibleBox(m); if (!r) continue;
    if (outOfFlow(m, null) || ignored(m, 'overlap')) continue;
    const vr = clipRect(r, m, false);
    if (vr.width < 1 || vr.height < 1) continue;
    media.push({ el: m, r: vr });
  }
  let overlaps = 0;
  const ratio = T.overlapRatio;
  for (let i = 0; i < flowTexts.length && overlaps < 5; i++) {
    const a = flowTexts[i];
    for (const m of media) {
      if (m.el.contains(a.el) || a.el.contains(m.el)) continue;
      for (const q of a.olines) {
        const ar = (q.right - q.left) * (q.bottom - q.top);
        if (ar > 0 && inter(q, m.r) / ar > ratio) { add('fail', 'overlap', a.el, 'text overlaps ' + m.el.tagName.toLowerCase() + ' ' + cssPath(m.el)); overlaps++; break; }
      }
    }
    for (let j = i + 1; j < flowTexts.length && overlaps < 5; j++) {
      const b = flowTexts[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (!a.otb || !b.otb || inter(a.otb, b.otb) === 0) continue;
      let hit = false;
      for (const q of a.olines) { for (const w of b.olines) { const mn = Math.min((q.right - q.left) * (q.bottom - q.top), (w.right - w.left) * (w.bottom - w.top)); if (mn > 0 && inter(q, w) / mn > ratio) { hit = true; break; } } if (hit) break; }
      if (hit) { add('fail', 'overlap', a.el, 'text collides with other text: ' + cssPath(b.el) + ' "' + snip(b.el).slice(0, 40) + '"'); overlaps++; }
    }
  }

  // ---------- 5. media size ----------
  for (const m of document.body.querySelectorAll('img,video,iframe')) {
    const s = cs(m);
    if (s.display === 'none' || s.visibility === 'hidden' || ignored(m, 'media-size')) continue;
    if (!m.getClientRects().length) continue; // inside display:none
    const r = m.getBoundingClientRect();
    const name = (m.currentSrc || m.src || m.getAttribute('src') || '').split('/').pop().slice(0, 60);
    if (isSrOnly(m)) continue;
    if (r.width < 1 || r.height < 1) { add('fail', 'media-size', m, 'zero-size ' + m.tagName.toLowerCase() + ' (' + Math.round(r.width) + 'x' + Math.round(r.height) + ') ' + name); continue; }
    if (m.tagName === 'IMG' && m.complete && m.naturalWidth === 0 && (m.currentSrc || m.src)) {
      const own = new URL(m.currentSrc || m.src, location.href).origin === location.origin;
      add(own ? 'fail' : 'warn', 'media-broken', m, (own ? '' : 'third-party ') + 'image failed to load: ' + name);
    }
    if (vw >= 1024 && r.height > T.oversizeMediaVh * vh) add('warn', 'media-oversized', m, m.tagName.toLowerCase() + ' is ' + Math.round(r.height) + 'px tall, ' + r1(r.height / vh) + 'x the viewport height: ' + name);
  }
  return out;
}
