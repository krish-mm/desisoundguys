# Layout & text check

A GitHub Action (`.github/workflows/layout-check.yml`) that opens pages in headless Chromium,
scrolls them like a visitor, and fails when text or layout looks off. It runs on:

- **every pull request to `main`**: the pages whose HTML changed, pages that use any changed CSS/JS/image
  (sampled if a sitewide file like `style.css` changed), plus a core set (home, LED walls, wedding lighting,
  blog index, Nashville, one recap post);
- **every push to `main`** (post-deploy sanity run, same selection for the pushed commits);
- **manually** (Actions → Layout check → Run workflow): tick `all` to test every URL in `sitemap.xml`, or list pages.

Viewports: 1280x720, 1366x768, 1440x900, 1536x864, 1920x1080 (laptops/desktops), 768x1024 (tablet), 390x844 (phone).

## What fails vs. warns

| Check | Level | Meaning |
|---|---|---|
| `page-overflow` | fail | page scrolls sideways (names the element that sticks out) |
| `text-offscreen` | fail | text runs past the left/right edge of the screen |
| `text-clipped` | fail | text cut off by its own box or an `overflow:hidden` container (ellipsis/line-clamp is allowed) |
| `text-overflow` | fail | text sticks out of its own box (long words, fixed widths) |
| `invisible-text` | fail | text still at opacity 0 (or `visibility:hidden` inside main/article) after naturally scrolling the whole page twice; nothing is forced visible, so a scroll-reveal that never fires is caught |
| `blank-screen` | fail | a screen-sized slice of `<main>` between the header and footer is visually blank (pixel check on a screenshot of each screen) |
| `off-center` | fail | centered heading/paragraph whose box is off-center in its container (gap difference > 8px or 2%) |
| `column-center` | fail | `main`, `main article` or a `.wrap` column not centered in the viewport |
| `overlap` | fail | in-flow text colliding with other text or an image/video |
| `asset-404` / `console-error` | fail | a stylesheet, script or local file fails to load, or a JS error |
| `media-size` / `media-broken` | fail | image/video with zero size, or a local image that fails to load |
| `font-size` | fail / warn | body text (p, li, td…) under 12px fails; small labels under 11px warn |
| `media-oversized` | warn | one image/video taller than 1.5x the screen on desktop |
| `line-length` | warn | paragraph lines over ~110 characters on desktop |

Results: the job summary and a single PR comment show a page x viewport table plus every issue with its
selector and text. Screenshots (every tested page at 1366x768 and 390x844, plus every failing combo) and
`results.json` are in the **layout-check-report** artifact on the run.

## Run it locally (one command)

```bash
pip install playwright==1.65.3 && python -m playwright install chromium   # once
python .github/layout-check/layout_check.py --pages /blog/1-led-wall-vs-3-led-walls/
```

Other modes: no flags = core pages, `--base origin/main` = what a PR would test, `--all` = whole sitemap,
`--viewports 1366x768 390x844` to narrow, `--root ../other-worktree` to test another checkout, `--chrome /usr/bin/google-chrome` to use an installed Chrome.
Output goes to `layout-report/` (git-ignored): `summary.md`, `results.json`, `screenshots/`.

## Allowlisting (keep it rare, always add a reason)

Edit `.github/layout-check/qa-layout.config.json`:

- `ignoreSelectors`: elements skipped by every check (e.g. `.sr-only`).
- `ignoreByCheck`: `{ "text-clipped": [".marquee"] }` skips a selector for one check only.
- `ignore`: precise rules, all fields optional and ANDed:
  `{ "page": "/blog/.*", "viewport": "390x844", "check": "overlap", "selector": "yt-card", "text": "regex", "reason": "why" }`
  (`page` is a regex matched against the whole path; `selector` is a substring of the reported selector).
- `ignorePages`: page paths never tested.
- `warnOnly`: checks demoted from fail to warning, e.g. `["overlap"]`.
- `tolerances`: `centerPx`, `centerPct`, `overflowPx`, `minFontPx`, `minLabelFontPx`, `maxLineChars`,
  `oversizeMediaVh`, `overlapRatio`, `blankInkRatio` (share of drawn pixels below which a screen counts as blank), `blankScale`.
- `corePages`, `viewports`, `containerSelectors`, `consoleIgnore` (regexes),
  `allowedThirdPartyHosts` (everything else third-party, like YouTube iframes, is blocked for speed),
  `maxPagesForSharedAssetChange`.
