#!/usr/bin/env python3
"""DSG layout & text-formatting check.

Serves the repo with a static server, opens pages in headless Chromium at several
viewports, scrolls each page like a visitor, then runs layout checks (checks.js).

Examples
  python .github/layout-check/layout_check.py                      # core pages
  python .github/layout-check/layout_check.py --pages /blog/x/ /led-walls/
  python .github/layout-check/layout_check.py --base origin/main   # pages touched vs main
  python .github/layout-check/layout_check.py --all                # every sitemap URL
"""
import argparse, concurrent.futures as cf, functools, http.server, json, multiprocessing as mp
import base64, os, re, socket, struct, subprocess, sys, threading, time, zlib
from pathlib import Path
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
CHECK_JS = (HERE / "checks.js").read_text()
SKIP_DIRS = {".git", ".github", "node_modules", "qa", "docs", "layout-report"}
BT = chr(96)

# ---------------------------------------------------------------- config
def load_config(path):
    cfg = json.loads(Path(path).read_text())
    t = {"centerPx": 8, "centerPct": 2, "overflowPx": 1, "minFontPx": 12, "maxLineChars": 110,
         "oversizeMediaVh": 1.5, "overlapRatio": 0.25, "minLabelFontPx": 11, "blankInkRatio": 0.004, "blankScale": 0.25}
    t.update(cfg.get("tolerances", {}))
    cfg["tolerances"] = t
    cfg.setdefault("viewports", ["1280x720", "1366x768", "1440x900", "1536x864", "1920x1080", "768x1024", "390x844"])
    cfg.setdefault("screenshotViewports", ["1366x768", "390x844"])
    cfg.setdefault("corePages", ["/"])
    cfg.setdefault("ignoreSelectors", [])
    cfg.setdefault("ignoreByCheck", {})
    cfg.setdefault("ignorePages", [])
    cfg.setdefault("ignore", [])
    cfg.setdefault("warnOnly", [])
    cfg.setdefault("consoleIgnore", [])
    cfg.setdefault("allowedThirdPartyHosts", ["fonts.googleapis.com", "fonts.gstatic.com"])
    cfg.setdefault("containerSelectors", ["main", "main article", ".wrap"])
    cfg.setdefault("maxPagesForSharedAssetChange", 30)
    return cfg

# ---------------------------------------------------------------- page selection
def html_files():
    for p in ROOT.rglob("*.html"):
        rel = p.relative_to(ROOT)
        if rel.parts[0] in SKIP_DIRS or any(part.startswith(".") for part in rel.parts):
            continue
        yield rel

def file_to_page(rel):
    rel = Path(rel).as_posix()
    if rel == "index.html":
        return "/"
    if rel.endswith("/index.html"):
        return "/" + rel[: -len("index.html")]
    return "/" + rel

def sitemap_pages():
    xml = (ROOT / "sitemap.xml").read_text()
    pages = []
    for loc in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", xml):
        path = urlparse(loc).path or "/"
        local = ROOT / path.lstrip("/")
        if path.endswith("/"):
            local = local / "index.html"
        if local.exists() and path not in pages:
            pages.append(path)
    return pages

def changed_files(base):
    out = subprocess.run(["git", "diff", "--name-only", "--diff-filter=d", base + "...HEAD"], cwd=ROOT,
                         capture_output=True, text=True)
    if out.returncode != 0:
        out = subprocess.run(["git", "diff", "--name-only", "--diff-filter=d", base, "HEAD"], cwd=ROOT,
                             capture_output=True, text=True, check=True)
    return [l.strip() for l in out.stdout.splitlines() if l.strip()]

def pages_for_changes(files, cfg, notes):
    pages, shared = [], []
    asset_re = re.compile(r"\.(css|js|mjs|png|jpe?g|webp|avif|gif|svg|mp4|webm|mov|woff2?)$", re.I)
    htmls = None
    for f in files:
        parts = Path(f).parts
        if not parts or parts[0] in SKIP_DIRS or parts[0].startswith("."):
            continue
        if f.endswith(".html"):
            if (ROOT / f).exists():
                pages.append(file_to_page(f))
        elif asset_re.search(f):
            if htmls is None:
                htmls = {rel: (ROOT / rel).read_text(errors="ignore") for rel in html_files()}
            users = []
            for rel, txt in htmls.items():
                rel_dir = rel.parent.as_posix()
                rel_ref = os.path.relpath(f, rel_dir)
                if ("/" + f) in txt or re.search(r"""(src|href|srcset|poster)=["']""" + re.escape(rel_ref), txt):
                    users.append(file_to_page(rel))
            if len(users) > cfg["maxPagesForSharedAssetChange"]:
                shared.append((f, users))
            else:
                pages.extend(users)
    for f, users in shared:
        k = max(1, len(users) // cfg["maxPagesForSharedAssetChange"])
        sample = sorted(users)[::k][: cfg["maxPagesForSharedAssetChange"]]
        notes.append("%s is used by %d pages; testing a sample of %d (run the workflow with all=true for every page)." % (f, len(users), len(sample)))
        pages.extend(sample)
    return pages

def select_pages(args, cfg):
    notes = []
    if args.all:
        pages = sitemap_pages()
        notes.append("Full run: every URL in sitemap.xml (%d pages)." % len(pages))
    elif args.pages:
        pages = list(args.pages)
    else:
        pages = list(cfg["corePages"])
        if args.base:
            files = changed_files(args.base)
            changed = pages_for_changes(files, cfg, notes)
            notes.insert(0, "%d changed file(s) vs %s -> %d page(s) touched, plus %d core page(s)." % (len(files), args.base, len(set(changed)), len(cfg["corePages"])))
            pages = changed + pages
    seen, final = set(), []
    for p in pages:
        if not p.startswith("/"):
            p = "/" + p
        if p in seen or p in cfg["ignorePages"]:
            continue
        seen.add(p)
        final.append(p)
    return final, notes

# ---------------------------------------------------------------- server
class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

def start_server(port):
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p

# ---------------------------------------------------------------- blank-screen detection
def decode_png(data):
    """Minimal PNG decoder (8-bit RGB/RGBA, non-interlaced) -> (w, h, channels, rows)."""
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos, idat, w = 8, b"", None
    while pos < len(data):
        n = struct.unpack(">I", data[pos:pos + 4])[0]
        typ = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + n]
        if typ == b"IHDR":
            w, h, depth, ctype, _, _, inter = struct.unpack(">IIBBBBB", body)
            if depth != 8 or ctype not in (2, 6) or inter:
                raise ValueError("unsupported png")
            ch = 3 if ctype == 2 else 4
        elif typ == b"IDAT":
            idat += body
        pos += 12 + n
    raw = zlib.decompress(idat)
    stride = w * ch
    rows, prev, i = [], bytearray(stride), 0
    for _ in range(h):
        f = raw[i]; line = bytearray(raw[i + 1:i + 1 + stride]); i += 1 + stride
        if f == 1:
            for x in range(ch, stride): line[x] = (line[x] + line[x - ch]) & 255
        elif f == 2:
            for x in range(stride): line[x] = (line[x] + prev[x]) & 255
        elif f == 3:
            for x in range(stride): line[x] = (line[x] + ((line[x - ch] if x >= ch else 0) + prev[x]) // 2) & 255
        elif f == 4:
            for x in range(stride):
                a = line[x - ch] if x >= ch else 0; b = prev[x]; c = prev[x - ch] if x >= ch else 0
                p = a + b - c; pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else (b if pb <= pc else c))) & 255
        rows.append(line); prev = line
    return w, h, ch, rows

def ink_ratio(png):
    """Share of pixels that differ clearly from the most common (background) colour."""
    w, h, ch, rows = decode_png(png)
    counts = {}
    for row in rows:
        for x in range(0, w * ch, ch):
            k = (row[x] >> 3, row[x + 1] >> 3, row[x + 2] >> 3)
            counts[k] = counts.get(k, 0) + 1
    bg = max(counts, key=counts.get)
    bg = (bg[0] * 8 + 4, bg[1] * 8 + 4, bg[2] * 8 + 4)
    ink = 0
    for row in rows:
        for x in range(0, w * ch, ch):
            if abs(row[x] - bg[0]) + abs(row[x + 1] - bg[1]) + abs(row[x + 2] - bg[2]) > 40:
                ink += 1
    return ink / float(w * h)

GEOM_JS = """() => {
  const main = document.querySelector('main') || document.body;
  const r = main.getBoundingClientRect();
  let hb = 0;
  for (const h of document.querySelectorAll('header, .site-header')) {
    const s = getComputedStyle(h);
    if ((s.position === 'fixed' || s.position === 'sticky') && h.getBoundingClientRect().top <= 1) hb = Math.max(hb, h.getBoundingClientRect().bottom);
  }
  return { top: r.top + scrollY, bottom: r.bottom + scrollY, hb: hb, vh: innerHeight, vw: document.documentElement.clientWidth };
}"""

def blank_screens(page, cfg):
    """Scroll screen by screen through <main> (between header and footer) and flag screens with
    essentially nothing drawn on them. Purely visual, so it also catches hidden content that the
    DOM checks can't explain."""
    t = cfg["tolerances"]
    g = page.evaluate(GEOM_JS)
    vh, hb = g["vh"], g["hb"]
    step = max(200, vh - hb)
    s = max(0, g["top"] - hb)
    found, cdp, n = [], page.context.new_cdp_session(page), 0
    while s + vh <= g["bottom"] + 1 and n < 30:
        page.evaluate("y => window.scrollTo({ top: y, left: 0, behavior: 'instant' })", s)
        page.wait_for_timeout(120)
        sy = page.evaluate("() => window.scrollY")
        shot = cdp.send("Page.captureScreenshot", {"format": "png", "clip": {"x": 0, "y": sy + hb, "width": g["vw"], "height": vh - hb, "scale": t["blankScale"]}})
        ratio = ink_ratio(base64.b64decode(shot["data"]))
        if ratio < t["blankInkRatio"]:
            found.append(issue("blank-screen", "", "a full screen of the main content is blank (only %.2f%% of pixels drawn) at scroll y=%d..%d. Content is missing or invisible here." % (ratio * 100, sy + hb, sy + vh), selector="main @ y=%d" % (sy + hb)))
        s += step; n += 1
    cdp.detach()
    page.evaluate("() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' })")
    if len(found) > 3:
        first = found[0]
        first["detail"] = "%d screens of the main content are blank, starting at %s (e.g. %s)" % (len(found), first["selector"], first["detail"].split(" at ")[0])
        found = [first]
    return found

# ---------------------------------------------------------------- worker
_W = {}

def _init_worker(chrome):
    from playwright.sync_api import sync_playwright
    pw = sync_playwright().start()
    kw = {"headless": True}
    if chrome:
        kw["executable_path"] = chrome
    _W["pw"] = pw
    _W["browser"] = pw.chromium.launch(**kw)

SCROLL_JS = """async (pause) => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const step = Math.max(200, Math.floor(window.innerHeight * 0.6));
  let y = 0;
  for (let i = 0; i < 400; i++) {
    const h = document.documentElement.scrollHeight;
    if (y > h) break;
    window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    await sleep(pause);
    y += step;
  }
  window.scrollTo({ top: document.documentElement.scrollHeight, left: 0, behavior: 'instant' });
  await sleep(pause * 5);
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  await sleep(150);
  return document.documentElement.scrollHeight;
}"""

def issue(check, text, detail, level="fail", selector=""):
    return {"level": level, "check": check, "selector": selector, "text": text, "detail": detail}

def check_page(page_path, base_url, cfg, outdir, shots_all):
    browser = _W["browser"]
    results = []
    allowed = set(cfg["allowedThirdPartyHosts"])
    console_ignore = [re.compile(p) for p in cfg["consoleIgnore"]]
    for vp in cfg["viewports"]:
        w, h = [int(x) for x in vp.split("x")]
        mobile = w < 600
        t0 = time.time()
        issues = []
        ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1,
                                  is_mobile=mobile, has_touch=mobile, reduced_motion="no-preference")
        blocked = set()

        def route(r):
            url = r.request.url
            host = urlparse(url).hostname or ""
            if url.startswith(base_url) or url.startswith("data:") or url.startswith("blob:") or host in allowed:
                r.continue_()
            else:
                blocked.add(url)
                r.abort()
        ctx.route("**/*", route)
        page = ctx.new_page()
        bad = []

        def on_console(msg):
            if msg.type != "error":
                return
            loc = (msg.location or {}).get("url", "") or ""
            text = msg.text
            if loc in blocked or any(b in text for b in blocked):
                return
            if "net::ERR_FAILED" in text or "ERR_BLOCKED" in text or "Failed to load resource" in text:
                return  # missing files are reported precisely by on_response
            if loc and not loc.startswith(base_url):
                return
            if any(p.search(text) for p in console_ignore):
                return
            bad.append(issue("console-error", text[:160], "console error" + (" at " + loc.replace(base_url, "") if loc else "")))

        def on_pageerror(err):
            msg = str(err)
            if not any(p.search(msg) for p in console_ignore):
                bad.append(issue("console-error", msg[:160], "uncaught JavaScript error"))

        def on_response(resp):
            if resp.status < 400:
                return
            rtype = resp.request.resource_type
            if rtype == "document" and resp.url.rstrip("/") == (base_url + page_path).rstrip("/"):
                return
            if rtype in ("stylesheet", "script") or resp.url.startswith(base_url):
                bad.append(issue("asset-404", resp.url.replace(base_url, ""), "%s failed to load (HTTP %d)" % (rtype, resp.status)))

        def on_failed(req):
            if req.url in blocked or req.resource_type == "media":
                return  # Chrome cancels video range requests on purpose
            if req.resource_type in ("stylesheet", "script") or req.url.startswith(base_url):
                bad.append(issue("asset-404", req.url.replace(base_url, ""), "%s request failed (%s)" % (req.resource_type, req.failure)))

        page.on("console", on_console)
        page.on("pageerror", on_pageerror)
        page.on("response", on_response)
        page.on("requestfailed", on_failed)
        try:
            resp = page.goto(base_url + page_path, wait_until="load", timeout=45000)
            if resp and resp.status >= 400:
                issues.append(issue("page-404", page_path, "page returned HTTP %d" % resp.status))
            try:
                page.wait_for_load_state("networkidle", timeout=4000)
            except Exception:
                pass
            page.evaluate("document.fonts.ready.then(() => true)")
            page.evaluate(SCROLL_JS, 90)
            page.wait_for_timeout(1300)  # let reveal transitions finish
            found = page.evaluate(CHECK_JS, cfg) + blank_screens(page, cfg)
            if any(i["check"] in ("invisible-text", "blank-screen") for i in found):
                # second, slower natural scroll before calling content invisible (rules out a busy CI box)
                page.evaluate(SCROLL_JS, 300)
                page.wait_for_timeout(2000)
                found = page.evaluate(CHECK_JS, cfg) + blank_screens(page, cfg)
            issues.extend(found)
        except Exception as e:
            issues.append(issue("runner-error", "", str(e).splitlines()[0][:200]))
        issues.extend(bad)
        issues = apply_allowlist(issues, page_path, vp, cfg)
        fails = [i for i in issues if i["level"] == "fail"]
        shot = None
        if (vp in cfg["screenshotViewports"] and shots_all) or fails:
            name = (page_path.strip("/").replace("/", "__") or "home") + "@" + vp + ("-FAIL" if fails else "") + ".jpg"
            shot = str(Path(outdir) / "screenshots" / name)
            try:
                page.screenshot(path=shot, full_page=True, type="jpeg", quality=60, timeout=30000)
            except Exception:
                try:
                    page.screenshot(path=shot, type="jpeg", quality=60)
                except Exception:
                    shot = None
        ctx.close()
        results.append({"page": page_path, "viewport": vp, "issues": issues, "screenshot": shot,
                        "seconds": round(time.time() - t0, 1)})
    return results

def apply_allowlist(issues, page_path, vp, cfg):
    out = []
    for i in issues:
        drop = False
        for rule in cfg["ignore"]:
            if rule.get("page") and not re.fullmatch(rule["page"], page_path):
                continue
            if rule.get("viewport") and rule["viewport"] != vp:
                continue
            if rule.get("check") and rule["check"] != i["check"]:
                continue
            if rule.get("selector") and rule["selector"] not in i.get("selector", ""):
                continue
            if rule.get("text") and not re.search(rule["text"], i.get("text", "") + " " + i.get("detail", "")):
                continue
            drop = True
            break
        if drop:
            continue
        if i["check"] in cfg["warnOnly"] and i["level"] == "fail":
            i = dict(i, level="warn")
        out.append(i)
    return out

# ---------------------------------------------------------------- report
def md(s):
    return (s or "").replace("|", "\\|").replace("\n", " ").replace("<", "&lt;").replace(BT, "'")

def code(s):
    return BT + s + BT

def build_report(results, pages, cfg, notes, elapsed, run_url):
    vps = cfg["viewports"]
    by_page = {p: {} for p in pages}
    for r in results:
        by_page.setdefault(r["page"], {})[r["viewport"]] = r
    nf = sum(1 for r in results for i in r["issues"] if i["level"] == "fail")
    nw = sum(1 for r in results for i in r["issues"] if i["level"] == "warn")
    bad_pages = sum(1 for p in by_page if any(i["level"] == "fail" for r in by_page[p].values() for i in r["issues"]))
    L = ["<!-- dsg-layout-check -->", "## %s Layout & text check" % ("❌" if nf else "✅"), ""]
    L.append("**%d page(s) x %d viewport(s)** in %ds. **%d failure(s)** on %d page(s), **%d warning(s)**." % (len(pages), len(vps), elapsed, nf, bad_pages, nw))
    L.append("")
    for n in notes:
        L.append("- " + n)
    if run_url:
        L.append("- Screenshots (every page at 1366x768 and 390x844, plus every failing combo): artifact **layout-check-report** on [this run](%s)." % run_url)
    L += ["", "| Page | " + " | ".join(vps) + " |", "|---|" + "---|" * len(vps)]
    for p, row in by_page.items():
        cells = []
        for vp in vps:
            r = row.get(vp)
            if not r:
                cells.append("–"); continue
            f = sum(1 for i in r["issues"] if i["level"] == "fail")
            w = sum(1 for i in r["issues"] if i["level"] == "warn")
            cells.append(("❌ %d" % f if f else "✅") + (" ⚠️ %d" % w if w else ""))
        L.append("| %s | %s |" % (code(p), " | ".join(cells)))
    groups = {}
    for r in results:
        for i in r["issues"]:
            k = (i["level"], r["page"], i["check"], i.get("selector", ""), i.get("text", "")[:80])
            g = groups.setdefault(k, {"issue": i, "vps": []})
            g["vps"].append(r["viewport"])
    for level, title in (("fail", "Failures"), ("warn", "Warnings")):
        items = [(k, g) for k, g in groups.items() if k[0] == level]
        if not items:
            continue
        L += ["", "### %s (%d)" % (title, len(items)), "", "| Page | Viewports | Check | Element | Text | Detail |", "|---|---|---|---|---|---|"]
        for k, g in items[:150]:
            i = g["issue"]
            v = "all" if len(g["vps"]) == len(vps) else ", ".join(g["vps"])
            L.append("| %s | %s | %s | %s | %s | %s |" % (code(k[1]), v, i["check"], code(md(i.get("selector", ""))[:90]) if i.get("selector") else "", md(i.get("text", ""))[:70], md(i.get("detail", ""))[:240]))
        if len(items) > 150:
            L.append("| … | | | | | %d more in results.json |" % (len(items) - 150))
    L += ["", "<sub>Allowlist and tolerances: .github/layout-check/qa-layout.config.json · how-to: .github/layout-check/README.md</sub>"]
    return "\n".join(L), nf, nw

def print_console(results):
    for r in results:
        for i in r["issues"]:
            tag = "FAIL" if i["level"] == "fail" else "warn"
            print("%s  %-40s %-9s %-15s %s | %s | %s" % (tag, r["page"], r["viewport"], i["check"], i.get("selector", ""), i.get("text", "")[:60], i.get("detail", "")))

# ---------------------------------------------------------------- main
def main():
    global ROOT
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--pages", nargs="*", help="explicit page paths, e.g. /led-walls/")
    ap.add_argument("--base", help="git ref to diff against (tests touched pages + core pages)")
    ap.add_argument("--all", action="store_true", help="every URL in sitemap.xml")
    ap.add_argument("--viewports", nargs="*", help="override, e.g. 1366x768 390x844")
    ap.add_argument("--config", default=str(HERE / "qa-layout.config.json"))
    ap.add_argument("--root", help="site folder to serve (default: this repo)")
    ap.add_argument("--out", default=str(ROOT / "layout-report"))
    ap.add_argument("--workers", type=int, default=min(4, os.cpu_count() or 2))
    ap.add_argument("--chrome", default=os.environ.get("LAYOUT_CHECK_CHROME"), help="path to a Chrome binary (default: Playwright's Chromium)")
    ap.add_argument("--no-screenshots", action="store_true", help="only screenshot failing combos")
    ap.add_argument("--no-fail", action="store_true", help="exit 0 even with failures")
    ap.add_argument("--summary", default=os.environ.get("GITHUB_STEP_SUMMARY"))
    ap.add_argument("--run-url", default=os.environ.get("LAYOUT_CHECK_RUN_URL"))
    args = ap.parse_args()

    cfg = load_config(args.config)
    if args.root:
        ROOT = Path(args.root).resolve()
    if args.viewports:
        cfg["viewports"] = args.viewports
    pages, notes = select_pages(args, cfg)
    out = Path(args.out)
    (out / "screenshots").mkdir(parents=True, exist_ok=True)
    print("Testing %d page(s) at %d viewport(s): %s" % (len(pages), len(cfg["viewports"]), " ".join(pages[:20]) + (" ..." if len(pages) > 20 else "")))
    for n in notes:
        print("  " + n)
    port = free_port()
    srv = start_server(port)
    base_url = "http://127.0.0.1:%d" % port
    t0 = time.time()
    results = []
    with cf.ProcessPoolExecutor(max_workers=max(1, min(args.workers, len(pages) or 1)), mp_context=mp.get_context("spawn"),
                                initializer=_init_worker, initargs=(args.chrome,)) as ex:
        futs = {ex.submit(check_page, p, base_url, cfg, str(out), not args.no_screenshots): p for p in pages}
        for fu in cf.as_completed(futs):
            p = futs[fu]
            try:
                rs = fu.result()
            except Exception as e:
                rs = [{"page": p, "viewport": "all", "issues": [issue("runner-error", "", str(e)[:200])], "screenshot": None, "seconds": 0}]
            results.extend(rs)
            f = sum(1 for r in rs for i in r["issues"] if i["level"] == "fail")
            w = sum(1 for r in rs for i in r["issues"] if i["level"] == "warn")
            print("  %-55s %s" % (p, ("FAIL x%d" % f if f else "ok") + (" warn x%d" % w if w else "")), flush=True)
    srv.shutdown()
    order = {p: i for i, p in enumerate(pages)}
    vorder = {v: i for i, v in enumerate(cfg["viewports"])}
    results.sort(key=lambda r: (order.get(r["page"], 9999), vorder.get(r["viewport"], 99)))
    elapsed = time.time() - t0
    md_text, nf, nw = build_report(results, pages, cfg, notes, elapsed, args.run_url)
    (out / "results.json").write_text(json.dumps({"pages": pages, "viewports": cfg["viewports"], "notes": notes, "seconds": round(elapsed), "results": results}, indent=1))
    (out / "summary.md").write_text(md_text)
    if args.summary:
        with open(args.summary, "a") as fh:
            fh.write(md_text[:900000] + "\n")
    print()
    print_console(results)
    print("\n%d failure(s), %d warning(s) across %d page(s) x %d viewport(s) in %ds. Report: %s" % (nf, nw, len(pages), len(cfg["viewports"]), elapsed, out))
    sys.exit(1 if nf and not args.no_fail else 0)

if __name__ == "__main__":
    main()
