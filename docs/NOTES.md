# Developer notes: More Settings for Firefox

Things learned while building this that aren't obvious from the code. For what the add-on does, see README.md.
For the plain-English explanation for Tim, see EXPLAINED.md. Tests and speed benchmarks: `tools/README.md`.

## Why it exists and what it's for

- Tim installed ~19 popular privacy add-ons only so they could be studied, then removed them. This add-on keeps
  only what **Firefox (Enhanced Tracking Protection set to Strict) and uBlock Origin don't already do**.
- Tim's main worry: **a site breaks and he can't tell which add-on did it.** So every change must be visible (the
  number on the toolbar icon), undoable ("Open original link", "Bring them back") and switchable off per site
  (the big site On/Off switch) or everywhere (the "On everywhere" pill).
- Maintained for Tim's own use. The public AMO release is a give-away, not a product to support.

## Decisions and why

| Kept / dropped | Why |
|---|---|
| Link cleaning (params, redirects, AMP), with the icon number + undo | Firefox only strips a few params and never `utm_`. Undo exists because a cleaned link is the one feature on by default that could break a site |
| Pop-up remover: **per site, off by default** | It guesses, so it can hide real content. Tim isn't bothered by cookie banners |
| Pretend to be Chrome: per site | Rarely needed, but nothing else fixes "Firefox not supported" |
| Hide local IP (WebRTC), block click pings, stop background preloading: on | Fixes real leaks and speculative connections, no visible downside |
| Strong fingerprinting (resistFingerprinting): off | Wrong time zone, no dark mode on sites, breakage. ETP Strict already has the lighter version |
| Duplicate tab: Alt+Shift+D, **only a shortcut recorder** in the popup, stays on the current tab | Tim's choice: no buttons, no other tab commands |
| Dropped: server country flag | Rarely useful (CDNs show the nearest copy), 5 MB database, extra permissions |
| Dropped: forget this site | Firefox has it: padlock › Clear cookies and site data |
| Dropped: strict WebRTC (VPN/proxy only) | Breaks video calls without a VPN |
| Dropped: local-network guard (Port Authority) | Firefox 153+ asks before sites reach the local network |
| Dropped: tracker lists, malware lists, NoScript, CanvasBlocker, Decentraleyes, UA switcher, FoxyProxy | Covered by uBlock / ETP Strict, or not privacy features. See README "What was left out" |
| Not added: Outlook/Teams safe-link skipping | Tim wants to keep Microsoft's phishing check |
| Not added: click-to-load videos | Tim wants to keep thumbnails |
| Google Docs dark mode (DocsAfterDark) | Belongs in the separate "More Settings for Google Apps" add-on |

Check-up tab: HTTPS-Only "never" is **not** a problem. Firefox has upgraded sites to HTTPS by default
(HTTPS-First) for a while, so that row always shows a tick and calls HTTPS-Only an optional stricter extra.

## Firefox facts checked (late 2026, Firefox 159)

Checked against the real code of popular add-ons or with web-checked lookups. Crouton (the free second-opinion
model) claimed several of these were impossible; it was wrong.

- `webRequest` blocking listeners still work in **MV3 on Firefox** (unlike Chrome). They need an event page
  (`background.scripts`), and listeners must be added at the top level.
- `details.ip` is available in `webRequest` events (Flagfox uses it). It can be missing for cached pages.
- `browser.privacy` **can set**: `network.webRTCIPHandlingPolicy`, `network.networkPredictionEnabled`,
  `websites.hyperlinkAuditingEnabled`, `websites.resistFingerprinting`. It **can only read**: `network.httpsOnlyMode`,
  `network.globalPrivacyControl`, `websites.trackingProtectionMode`, `websites.cookieConfig`.
- `page_action` works in MV3 on Firefox. The `dns` API exists (unused now).
- `scripting.registerContentScripts` supports `world: 'MAIN'`, `persistAcrossSessions`, `excludeMatches` and
  `matchOriginAsFallback` (Firefox 128+).
- DNR `modifyHeaders` can set `User-Agent`. `requestDomains` / `initiatorDomains` also match subdomains, so
  content-script patterns must be `*://host/*` **and** `*://*.host/*` to line up. Use `excludedRequestDomains` /
  `excludedInitiatorDomains` for paused sites.
- `declarativeNetRequestWithHostAccess` passes AMO lint and avoids the extra "block content" warning.
- When `webRequest` changes the User-Agent header, `navigator.userAgent` in the page follows. But
  `navigator.vendor`, `userAgentData` and `window.chrome` need a MAIN-world script.
- A MAIN-world content script **can't use `browser.*`** (no storage), so anything it needs (the Chrome version)
  is computed inside it. Keep that formula in sync with `chromeVersion()` in background.js.
- **Content scripts don't run in Firefox's JSON viewer.** Test JS-side spoofing on an HTML page, not a JSON URL.
- Firefox 153+ prompts before public sites reach localhost or the LAN (Local Network Access).
- Real Chrome has **no `chrome.runtime`** on a normal page. A fake one makes sites think an extension is installed.

## Gotchas found in review (all fixed; don't reintroduce)

- **Don't rebuild the query string** with `URLSearchParams` when removing params. It changes `%20` to `+` and `~`
  to `%7E`, which breaks signed links and payment returns. Remove matching `key=value` parts from the raw text.
- Google `/url`: the address can be in `url=` or `q=` (`q=` can be search text). Take whichever is a real http(s) URL.
- AMP: only `www.google.<tld>/amp/...` and `*.cdn.ampproject.org`, the first part must look like a domain, and
  always open over https.
- Per-site lists cover subdomains everywhere: the popup, background, content scripts and badge all use the same
  "host or parent domain" rule. Pausing a subdomain must beat a setting turned on for its parent.
- Pause, or Open original link, must reload the **original** link, not the cleaned one.
- Loop guard: if a site keeps adding a stripped param back, stop cleaning that tab for 15 s after 4 rounds.
- State that must survive the event page sleeping (the undo bypass) goes in `storage.session`, not memory.
- A cleaned link that server-redirects to another site (`google.com/url?q=bit.ly/x` -> bit.ly -> news.com) keeps
  its badge and undo: `webRequest.onBeforeRedirect` follows the exact address in flight (`cleanedHop`, memory only,
  one navigation long). A cross-site page reached any other way still drops the record.
- Re-enabling in about:addons fires neither `onStartup` nor `onInstalled`, and the menu is gone: the once-per-session
  check re-applies `sites` and `menu`.
- Only re-register scripts and rules when they actually changed, so a page loading at that moment never sees a gap.
- `elementsFromPoint` skips `pointer-events: none` elements. Fine for pop-ups (they take clicks), but keep in mind.

## Tab bar colour (1.1.0, 2026-12-03)

Off by default. Written from scratch; Tim used Adaptive Tab Bar Colour (MIT) as the demo of the look he wants,
but none of its code was read or copied, so none of its MIT code is in this add-on (MPL-2.0 since 2026-12-05).

- **Look (Tim's pick, from his screenshots of that add-on):** tab strip, toolbar and bookmarks bar are all exactly
  the page colour; the open tab and the address bar are a gentle step darker (light pages) or lighter (dark pages).
  Text is white or near-black, whichever has more contrast.
- **How it sees the colour:** `tabs.captureVisibleTab` with `rect` (16 px tall) and `scale: 0.25`, then the biggest
  group of near-identical colours (5 bits per channel). A thin coloured line along the top, text and logos lose the
  vote; a busy picture (<20% for any one colour) gets its average. 1-2 ms per look, in the background page only.
  Reading CSS instead can't see gradients, images or videos.
- **Gotcha:** `rect` is measured from the top of the **document**, not the screen. The content script sends
  `scrollX/scrollY` with each message and the capture adds them (a fixed header still shows up correctly).
- `content_color_scheme: 'system'` in the theme. Otherwise a white page would make Firefox tell every website to
  use light mode (Firefox's "website appearance" follows the theme by default).
- Firefox's own pages (`about:`, other add-ons' pages) always get `theme.reset(windowId)`.
- Per window (`theme.update(windowId)`), from that window's active tab. Tab switches show the last colour that tab
  had at once (`storage.session` `tc<tabId>`), then take a fresh look.
- **Zero cost when off:** no `tabs.onActivated` or `windows.onRemoved` listener. Top-level listeners wake the event
  page for every user, so they'd cost a wake-up on every tab switch with the feature off. The page script reports
  switches instead: `shown` when its tab comes to the front, `hidden` when you leave (covers switching to
  `about:` pages, where no script runs). Browser start and add-on updates do nothing unless it's on.
- `content/tab-colour.js` is registered on all http(s) pages only while the feature is on, minus paused sites and
  `tabColourOffSites`. It never reads colours; it says when to look again: load, scroll end (capture phase, catches
  scrolling `<div>`s), back/forward cache, light/dark change, class/data-theme on `<html>`/`<body>` (not `style`:
  sites change it constantly), and theme-color `<meta>` changes. Turning it on gives every open page the script.
  When it's turned off (or the site is), the background replies `{stop: true}` and the script removes its listeners.
- **Speed limits:** at most one picture per window every 400 ms (`TC_GAP`). Each look has a number (`tcGen`); a slower,
  older look, or one that finishes after you switched tab or turned it off, is thrown away.
- `theme` permission shows no install warning, so updating users aren't asked again.

## Speed (measured 2026-11-10 with `tools/bench2.py`)

Medians from two headless Firefox instances taking turns on local pages:

| Case | Extra time |
|---|---|
| Normal page load | +1 to 4 ms |
| Link with tracking (cleaned and redirected) | +4 to 5 ms |
| First load after the add-on was idle | +3 to 20 ms (Firefox starting the event page) |
| Pop-up remover, one scan of a 24,000-element page | 2 to 6 ms |
| Animated page | no dropped frames |

What made the difference:
- Pop-up remover **samples a grid of points on screen** (`elementsFromPoint`, 9 columns, 9 rows plus 3 rows hugging
  the top and bottom edges for thin bars) instead of walking every element. ~250 ms -> ~3 ms. "Unstick headers" mode
  re-scans on scroll (throttled 400 ms) to catch sticky bars further down.
- Mutation re-checks: new elements are checked with their children (max 400), attribute changes only check
  that element, and `<html>`/`<body>` changes (often our own) are ignored.
- Per-site script and rule check runs **once per browser session** (flag in `storage.session`, 1.5 s after start),
  not on every event-page wake. Re-checking on every wake cost ~25 ms on the first page load after idle.
- Link cleaner: synchronous checks first. Storage is only touched when a URL actually changes.

Measuring tips: run both browsers at the same time and alternate loads, otherwise warm-up makes whichever runs
second look faster. Map a fake host with `network.dns.localDomains` (e.g. `bench.test`), because per-site features
reject `localhost` and IPs. Shorten `extensions.background.idle.timeout` to test wake-up cost quickly.

## Release status

- Local repo, public GitHub `TimWJT/more-settings-for-firefox`. Listed on AMO (see README for the link). Store text in STORE-LISTING.md.
- Before uploading: `npx web-ext lint`, run `tools/test_msf.py`, bump the manifest version.
