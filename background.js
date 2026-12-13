'use strict';
// More Settings for Firefox - background (event page).
// Listeners are added at the top level so Firefox can wake this page for them.

let settings = null;
// If storage can't be read, run on the defaults rather than failing every page load.
const settingsReady = browser.storage.local.get(MSF_DEFAULTS).then((s) => (settings = s), () => (settings = { ...MSF_DEFAULTS }));

// ---------- Site helpers ----------
// True when host is one of the sites in the list, or a subdomain of one.
// Storage updates replace whole lists. Cache by identity so a new list never uses a stale index.
const siteIndexes = new WeakMap();
function onSite(sites, host) {
  if (!host) return false;
  let index = siteIndexes.get(sites);
  if (!index) {
    const names = Array.isArray(sites) ? sites : Object.keys(sites);
    index = names.length >= 64 ? new Set(names) : names;
    siteIndexes.set(sites, index);
  }
  if (Array.isArray(index)) return index.some((s) => host === s || host.endsWith('.' + s));
  for (;;) {
    if (index.has(host)) return true;
    const dot = host.indexOf('.');
    if (dot < 0) return false;
    host = host.slice(dot + 1);
  }
}
const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
// True when two URLs are on the same site (allowing www. or subdomain redirects on the same host).
const sameSite = (a, b) => {
  const ha = hostOf(a).replace(/^www\./, ''), hb = hostOf(b).replace(/^www\./, '');
  return !!ha && (ha === hb || ha.endsWith('.' + hb) || hb.endsWith('.' + ha));
};
// Off everywhere (the popup's power button) counts as paused on every site.
const isPaused = (host) => !settings.enabled || onSite(settings.pausedSites, host);

// ---------- Links: clean tracking out of every page you open ----------
// What was cleaned is kept per tab (storage.session "act<tabId>") so the badge and the popup can show it.
const ACT_KEY = (tabId) => `act${tabId}`;
// "Open original link" (and the loop guard) stop cleaning in a tab for a few seconds.
// Kept in storage.session so it survives this page being unloaded in between.
const BYPASS_KEY = (tabId) => `bypass${tabId}`;
// Hidden logins with no query (https://bank.com@evil.example/login) are removed by a DNR rule (rule 3 in
// applySites), not by cleanNavigation, so Firefox doesn't hold every plain page load for this page (see
// CLEAN_URLS). The bypass also stops that rule in the tab: a session "allow" rule (id = tab + 1) until it ends.
const HIDDEN_LOGIN = '^https?://[^/?#]*@[^?]*$';
const allowRuleId = (tabId) => tabId + 1;
const allowTimers = new Map();  // tabId -> timer that removes its allow rule
const setBypass = (tabId, ms) => Promise.all([
  browser.storage.session.set({ [BYPASS_KEY(tabId)]: Date.now() + ms, bypassRules: true }),
  browser.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [allowRuleId(tabId)],
    addRules: [{ id: allowRuleId(tabId), priority: 2, action: { type: 'allow' },
      condition: { regexFilter: HIDDEN_LOGIN, resourceTypes: ['main_frame'], tabIds: [tabId] } }],
  }).then(() => {
    clearTimeout(allowTimers.get(tabId));
    allowTimers.set(tabId, setTimeout(() => {
      allowTimers.delete(tabId);
      browser.declarativeNetRequest.updateSessionRules({ removeRuleIds: [allowRuleId(tabId)] }).catch(() => {});
    }, ms));
  }, (e) => console.warn(e)),
]);
// Allow rules whose bypass ended while this page was asleep (their timer was lost): removed at the next wake.
async function dropOldAllowRules() {
  const rules = await browser.declarativeNetRequest.getSessionRules();
  const stored = await browser.storage.session.get(rules.map((r) => BYPASS_KEY(r.id - 1)));
  const old = rules.filter((r) => !((stored[BYPASS_KEY(r.id - 1)] || 0) > Date.now())).map((r) => r.id);
  if (old.length) await browser.declarativeNetRequest.updateSessionRules({ removeRuleIds: old });
  if (old.length === rules.length) await browser.storage.session.remove('bypassRules');
}
// tabId -> the address a cleaned link is on its way to, followed through the site's own server redirects
// (google.com/url?q=bit.ly/x -> bit.ly -> news.com), so the page it ends up on keeps its badge and undo even
// when that's another site. Memory only: it lasts one navigation (a second or two). If this page was unloaded
// in between, the same-site check in tabs.onUpdated still works as before.
const cleanedHop = new Map();
// Which tabs have a cleaned-link record, so the badge doesn't read storage on every page change in every tab
// (almost none have one). Read once per wake; only recordCleaning adds records. Entries are only dropped
// when the tab closes: a stale one just costs the read it always cost. null when storage couldn't be read: then
// every tab is read as before.
// The same read also says which badge was set for all tabs this browser session (see setGlobalBadge).
let sessionIndex = null;
const readSession = () => (sessionIndex ??= browser.storage.session.get(null).then(
  (all) => ({ act: new Set(Object.keys(all).filter((k) => /^act\d+$/.test(k)).map((k) => Number(k.slice(3)))), badge: all.globalBadge }),
  () => ({ act: null, badge: null })));
const actTabs = async () => (await readSession()).act;
const readAct = async (tabId) => {
  const tabs = await actTabs();
  if (tabs && !tabs.has(tabId)) return null;
  return (await browser.storage.session.get(ACT_KEY(tabId)))[ACT_KEY(tabId)] || null;
};

const recording = new Map();  // tabId -> its hidden-login record being saved (see onBeforeRedirect)
// Saves what was cleaned in the tab (`from` -> next.url), for the badge and "Open original link".
// false: don't clean (the tab's bypass is on, or the loop guard just turned it on).
async function recordCleaning(tabId, from, next) {
  await recording.get(tabId);  // a hidden-login record still being saved comes first (see onBeforeRedirect)
  const key = ACT_KEY(tabId), bkey = BYPASS_KEY(tabId);
  const stored = await browser.storage.session.get([key, bkey]);
  if ((stored[bkey] || 0) > Date.now()) return false;
  const prev = stored[key];
  const now = Date.now();
  // A redirect that was skipped and then had tracking removed counts as one change.
  const chained = prev && prev.page === null && now - prev.time < 10000;
  // The page loaded and then sent you straight back to the same tracked address, or re-added a changing token on the same target.
  const again = prev && (prev.from === from || prev.url === next.url) && now - prev.time < 10000;
  const count = chained || again ? (prev.count || 1) + 1 : 1;
  // Loop guard: if the site keeps adding the parameter back, stop cleaning this tab for a bit,
  // and forget the last cleaning so the page that loads now isn't shown as cleaned.
  if (count > 4) {
    cleanedHop.delete(tabId);
    await setBypass(tabId, 15000);
    await browser.storage.session.remove(key);
    return false;
  }
  cleanedHop.set(tabId, next.url);
  (await actTabs())?.add(tabId);  // before the write, so a read that follows it is never skipped
  await browser.storage.session.set({
    [key]: {
      from: chained ? prev.from : from,
      url: next.url,
      notes: chained ? [...new Set([...prev.notes, next.note])] : [next.note],
      time: now,
      page: null,
      count,
    },
  });
  return true;
}
const finishCleanNavigation = async (details, next) => ((await recordCleaning(details.tabId, details.url, next)) ? { redirectUrl: next.url } : {});

// Every cleaner on: when even this finds nothing, no setting can (each cleaner only ever adds changes).
const ALL_CLEANERS = { unwrapRedirects: true, unwrapAmp: true, cleanParams: true };
function cleanNavigation(details) {
  if (details.method !== 'GET') return {};
  // Woken up by this page load: answer the (nearly all) addresses with nothing to clean at once, instead of
  // holding the page until the settings have loaded from disk.
  if (!settings && !msfCleanOnce(details.url, ALL_CLEANERS)) return {};
  if (settings) {
    // Cheap checks first: most pages need no change and never allocate a Promise or touch storage.
    if (isPaused(hostOf(details.url))) return {};
    const next = msfCleanOnce(details.url, settings);
    if (!next) return {};
    if (details.tabId < 0) return { redirectUrl: next.url };
    return finishCleanNavigation(details, next);
  }
  return settingsReady.then(() => {
    if (isPaused(hostOf(details.url))) return {};
    const next = msfCleanOnce(details.url, settings);
    if (!next) return {};
    if (details.tabId < 0) return { redirectUrl: next.url };
    return finishCleanNavigation(details, next);
  });
}
// Only addresses that can have something to clean: a query (tracking parameters, redirect links) or an AMP
// address. Firefox holds every page load that matches until this answers, and wakes this page for it when it
// was asleep (measured: +5.5 ms per page load, +46 ms after sleeping), so plain addresses never come here.
// Hidden logins without a query are the one thing left out: the HIDDEN_LOGIN rule removes them.
const CLEAN_URLS = ['*://*/*?*', '*://*/amp/*', '*://*.cdn.ampproject.org/*'];
browser.webRequest.onBeforeRequest.addListener(cleanNavigation, { urls: CLEAN_URLS, types: ['main_frame'] }, ['blocking']);
// If a cleaned navigation is aborted or fails before committing, clear its pending badge/undo record.
// Only tabs with a cleaned link in flight (cleanedHop) can have a pending record, so every other failed or
// stopped load (downloads, Esc, a click before the page finished) skips storage.
browser.webRequest.onErrorOccurred.addListener(async (details) => {
  if (details.tabId < 0 || !cleanedHop.has(details.tabId)) return;
  const hop = cleanedHop.get(details.tabId);
  const key = ACT_KEY(details.tabId);
  const act = (await browser.storage.session.get(key))[key];
  if (act && act.page === null && (details.url === act.url || details.url === act.from || (hop && details.url === hop))) {
    cleanedHop.delete(details.tabId);
    await browser.storage.session.remove(key);
  }
}, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] });
// The HIDDEN_LOGIN rule removed a hidden login: save it like any other cleaned link, so the badge and
// "Open original link" show it.
const hiddenLoginRe = new RegExp(HIDDEN_LOGIN);
// The cleaned address redirected on (a link shortener, http -> https): follow it. Only the exact address the
// cleaned link is heading to counts, so a later, unrelated page in the tab never inherits the record.
// No storage here unless the rule acted: a Map lookup, and only for tabs with a cleaned link in flight.
browser.webRequest.onBeforeRedirect.addListener((details) => {
  const tabId = details.tabId;
  if (tabId < 0) return;
  if (hiddenLoginRe.test(details.url)) {
    const next = msfStripUserinfo(details.url);
    if (next?.url === details.redirectUrl) {
      cleanedHop.set(tabId, next.url);  // at once, so the page it lands on is never missed
      const p = recordCleaning(tabId, details.url, next)
        .then((ok) => { if (!ok && cleanedHop.get(tabId) === next.url) cleanedHop.delete(tabId); }, () => {})
        .finally(() => { if (recording.get(tabId) === p) recording.delete(tabId); });
      recording.set(tabId, p);
      return;
    }
  }
  if (cleanedHop.get(tabId) === details.url) cleanedHop.set(tabId, details.redirectUrl);
}, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] });

browser.menus?.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'copy-clean-link' || !info.linkUrl) return;
  if (!settings) await settingsReady;
  if (!settings.enabled) return;
  const { url, notes } = msfCleanFullyWithNotes(info.linkUrl, settings);
  let ok = true;
  try { await navigator.clipboard.writeText(url); } catch { ok = false; }
  // Always say what happened, so a link that works differently once shared isn't a mystery.
  // All three link cleaners switched off: say so, rather than claiming the link had no tracking.
  const cleaningOff = !settings.cleanParams && !settings.unwrapRedirects && !settings.unwrapAmp;
  const title = !ok ? "Couldn't copy the link" : notes.length ? 'Copied clean link' : 'Copied link';
  const detail = !ok ? 'Try again.' : notes.length ? notes.join('. ') + '.'
    : cleaningOff ? 'Link cleaning is off (Links tab), so nothing was removed.' : 'It had no tracking to remove.';
  if (tab?.id >= 0) browser.scripting.executeScript({ target: { tabId: tab.id }, func: showCopyToast, args: [title, detail] }).catch(() => {});
});

// A small note in the corner of the page for 4 seconds. Runs inside the page, in its own shadow root so the
// site's styles can't change it.
function showCopyToast(title, detail) {
  document.getElementById('msf-copy-toast')?.remove();
  const host = document.createElement('div');
  host.id = 'msf-copy-toast';
  const root = host.attachShadow({ mode: 'closed' });
  const box = document.createElement('div');
  box.setAttribute('role', 'status');
  box.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:340px;padding:12px 16px;'
    + 'border-radius:14px;background:#1f1f1f;color:#ececec;box-shadow:0 6px 24px #0008;font:14px/1.35 system-ui,sans-serif;'
    + 'transition:opacity .2s ease-out';
  const b = document.createElement('b');
  b.textContent = '✓ ' + title;
  b.style.cssText = 'display:block;color:#8dd28d;font-weight:700';
  const p = document.createElement('div');
  p.textContent = detail;
  p.style.cssText = 'margin-top:2px;color:#a8a8a8;font-size:12.5px';
  box.append(b, p);
  root.append(box);
  document.documentElement.append(host);
  setTimeout(() => { box.style.opacity = '0'; setTimeout(() => host.remove(), 200); }, 4000);
}

function updateMenu() {
  if (!browser.menus) return;
  return browser.menus.remove('copy-clean-link').catch(() => {}).finally(() => {
    if (!settings.enabled || !settings.cleanLinkMenu) return;
    browser.menus.create({ id: 'copy-clean-link', title: 'Copy clean link', contexts: ['link'] }, () => void browser.runtime.lastError);
  });
}

// ---------- Badge: how many things this add-on is doing on the page ----------
// The number on the toolbar icon. Hover it for the list; open the popup for details and undo.
// `act`: the tab's cleaned-link record when the caller has just read it (null = none), so it isn't read twice.
async function pageActivity(tabId, url, act) {
  await settingsReady;
  const host = hostOf(url);
  const items = [];
  if (isPaused(host)) return { paused: true, items };
  if (act === undefined) act = await readAct(tabId);
  if (act?.page && act.page === url && Array.isArray(act.notes)) items.push(`Link cleaned: ${act.notes.join('; ')}`);
  if (onSite(settings.popupSites, host)) items.push('Pop-up remover is on');
  if (onSite(settings.chromeSites, host)) items.push('Pretending to be Chrome');
  return { paused: false, items };
}

const OFF_TITLE = 'More Settings for Firefox: off everywhere';
const NOTHING_TITLE = 'More Settings for Firefox: nothing changed on this page';
// The badge every tab shows unless it has its own: "nothing changed" when on, "off" when off everywhere. Set
// once per browser session (Firefox keeps it while the add-on runs; storage.session says it's done), so the
// pages it fits (nearly all) need no badge calls of their own. Firefox clears a tab's own badge when it loads a
// new page.
let globalBadgeWant = null, globalBadgeJob = Promise.resolve();
function setGlobalBadge(want) {
  if (globalBadgeWant === want) return globalBadgeJob;
  const first = globalBadgeWant === null;
  globalBadgeWant = want;
  globalBadgeJob = globalBadgeJob.then(async () => {
    if (first && (await readSession()).badge === want) return;  // already set this browser session
    const off = want === 'off';
    await Promise.all([
      browser.action.setBadgeText({ text: off ? 'off' : '' }),
      browser.action.setBadgeBackgroundColor({ color: '#5b5b66' }),
      browser.action.setBadgeTextColor({ color: '#ffffff' }),
      browser.action.setTitle({ title: off ? OFF_TITLE : NOTHING_TITLE }),
    ]);
    await browser.storage.session.set({ globalBadge: want });
  }).catch(() => {});
  return globalBadgeJob;
}
// tabId -> false when the tab is known to show the badge above (true or missing: it may have its own).
const tabOwnBadge = new Map();

async function updateBadge(tabId, url, act) {
  const { paused, items } = await pageActivity(tabId, url, act);
  const title = !settings.enabled
    ? OFF_TITLE
    : paused
    ? 'More Settings for Firefox: paused on this site'
    : items.length ? `More Settings for Firefox:\n• ${items.join('\n• ')}` : NOTHING_TITLE;
  const text = paused ? 'off' : items.length ? String(items.length) : '';
  await setGlobalBadge(settings.enabled ? 'on' : 'off');
  if (title === NOTHING_TITLE || title === OFF_TITLE) {
    // The all-tabs badge says the same: drop this tab's own one, unless it's known to have none.
    if (tabOwnBadge.get(tabId) === false) return;
    tabOwnBadge.set(tabId, false);
    await Promise.all([
      browser.action.setBadgeText({ tabId, text: null }),
      browser.action.setBadgeBackgroundColor({ tabId, color: null }),
      browser.action.setBadgeTextColor({ tabId, color: null }),
      browser.action.setTitle({ tabId, title: null }),
    ]).catch(() => {});  // tab closed
    return;
  }
  tabOwnBadge.set(tabId, true);
  // All at once (they don't depend on each other). An empty badge has no colours to show.
  await Promise.all([
    browser.action.setBadgeText({ tabId, text }),
    text && browser.action.setBadgeBackgroundColor({ tabId, color: paused ? '#5b5b66' : '#8dd28d' }),
    text && browser.action.setBadgeTextColor({ tabId, color: paused ? '#ffffff' : '#102010' }),
    browser.action.setTitle({ tabId, title }),
  ]).catch(() => {});  // tab closed
}

// One tab's badge work runs in order, so a quick page's "complete" can't read the cleaned-link record before
// the address change before it has saved it, and draw the badge without the link (or an older badge win).
const badgeQueue = new Map();  // tabId -> its newest queued job
function inOrder(tabId, job) {
  const p = (badgeQueue.get(tabId) || Promise.resolve()).then(job).catch(() => {});
  badgeQueue.set(tabId, p);
  p.then(() => { if (badgeQueue.get(tabId) === p) badgeQueue.delete(tabId); });
  return p;
}

// `hop`: where a cleaned link in this tab was heading (taken when the event came, see cleanedHop).
async function badgeForChange(tabId, change, tab, hop) {
  let act;  // undefined: not read here, so updateBadge reads it
  await recording.get(tabId);
  if (change.url) {
    const key = ACT_KEY(tabId);
    act = await readAct(tabId);
    if (act) {
      // Where the cleaned link ended up: the same site, or wherever its server redirects led (see cleanedHop).
      if (act.page === null && Date.now() - act.time < 30000 && (sameSite(change.url, act.url) || (hop && sameSite(change.url, hop)))) {
        act.page = change.url;  // the page the cleaned link ended up on
        await browser.storage.session.set({ [key]: act });
      } else if (act.page !== change.url) {
        await browser.storage.session.remove(key);  // you've moved on to another page
        act = null;
      }
    }
  }
  await updateBadge(tabId, tab.url, act);
}

browser.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (tab.discarded) return;
  if (change.url || change.status === 'complete') {
    const hop = change.url ? cleanedHop.get(tabId) : undefined;
    if (change.url) cleanedHop.delete(tabId);
    inOrder(tabId, () => badgeForChange(tabId, change, tab, hop));
  }
  // Tab bar colour. (Settings may still be loading when this event woke the page; waiting costs nothing then.)
  const tcLook = tab.active && (change.status === 'complete' || (change.url && tab.status === 'complete'));
  if (!tcLook && change.status !== 'loading') return;
  await settingsReady;
  if (!settings.enabled || !settings.tabColour) return;
  // Look again once the page has loaded, or after a single-page site changed its address.
  if (tcLook) tcSoon(tab.windowId, change.url ? 300 : 0);
  // A new page in the tab: its script has to say hello again before it counts as there, and the old page's
  // colour no longer applies.
  if (change.status === 'loading') browser.storage.session.get(TC_KEY(tabId)).then((s) => {
    const v = s[TC_KEY(tabId)];
    if (v) browser.storage.session.set({ [TC_KEY(tabId)]: { ...v, script: false, meta: null, x: 0, y: 0, rgb: null } });
  });
}, { properties: ['url', 'status'] });
browser.tabs.onRemoved.addListener((tabId, info) => {
  cleanedHop.delete(tabId);
  sessionIndex?.then((s) => s.act?.delete(tabId));
  tabOwnBadge.delete(tabId);
  browser.storage.session.remove([ACT_KEY(tabId), BYPASS_KEY(tabId), TC_KEY(tabId)]);
  // A closing window's tab bar colour bookkeeping goes with it. (No windows.onRemoved listener: it would wake
  // this page for every user; the window's tabs being removed tells us anyway.)
  if (info.isWindowClosing) tcForgetWindow(info.windowId);
  else settingsReady.then(() => { if (settings.enabled && settings.tabColour) tcSoon(info.windowId, 60); });
});

const updateAllBadges = () => browser.tabs.query({ discarded: false }).then((tabs) => tabs.forEach((t) => inOrder(t.id, () => updateBadge(t.id, t.url))));

// ---------- Firefox privacy settings ----------
async function applyPrivacy() {
  const p = browser.privacy;
  // Off everywhere: hand every setting back to Firefox.
  const set = (setting, on, value) => (on && settings.enabled ? setting.set({ value }) : setting.clear({})).catch((e) => console.warn(e));
  await Promise.all([
    set(p.network.webRTCIPHandlingPolicy, settings.webrtcProtect, 'default_public_interface_only'),
    set(p.websites.hyperlinkAuditingEnabled, settings.blockPing, false),
    set(p.network.networkPredictionEnabled, settings.blockPrefetch, false),
    set(p.websites.resistFingerprinting, settings.resistFingerprinting, true),
  ]);
}

// ---------- Per-site: pop-up remover and Chrome mask ----------
const ALL_TYPES = ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest',
  'ping', 'media', 'websocket', 'other'];

function chromeVersion() {
  // Chrome 138 shipped 2025-06-24. Releases are 4-6 weeks apart, so count one per 5 weeks and stay one behind:
  // a slightly old version is normal, an unreleased one looks fake. Same formula in content/chrome-mask.js.
  const weeks = (Date.now() - Date.UTC(2025, 5, 24)) / (7 * 864e5);
  return 138 + Math.max(0, Math.floor(weeks / 5) - 1);
}

async function chromeHeaders() {
  const v = chromeVersion();
  // Chrome on the same kind of device: Mac, Android, Linux, else Windows. Same choice in content/chrome-mask.js.
  const os = (await browser.runtime.getPlatformInfo()).os;
  const android = os === 'android';
  const system = os === 'mac' ? 'Macintosh; Intel Mac OS X 10_15_7'
    : android ? 'Linux; Android 10; K'
    : os === 'linux' ? 'X11; Linux x86_64'
    : 'Windows NT 10.0; Win64; x64';
  const ua = android
    ? `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Mobile Safari/537.36`
    : `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`;
  return [
    { header: 'User-Agent', operation: 'set', value: ua },
    { header: 'Sec-CH-UA', operation: 'set', value: `"Chromium";v="${v}", "Google Chrome";v="${v}", "Not/A)Brand";v="99"` },
    { header: 'Sec-CH-UA-Mobile', operation: 'set', value: android ? '?1' : '?0' },
    { header: 'Sec-CH-UA-Platform', operation: 'set', value: os === 'mac' ? '"macOS"' : android ? '"Android"' : os === 'linux' ? '"Linux"' : '"Windows"' },
  ];
}

// Only plain domain names (no IP addresses or ports) are used for per-site rules.
const validHost = (h) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(h) && !/^\d+(\.\d+){3}$/.test(h);
// The host and its subdomains, to match the DNR rules (requestDomains also covers subdomains).
const matchesFor = (hosts) => hosts.flatMap((h) => [`*://${h}/*`, `*://*.${h}/*`]);

// Registers (or removes) a content script, but only touches Firefox when something actually changed,
// so a page loading at the same moment never sees a gap.
// `matches` is a list of URL patterns; empty removes the script.
async function registerScript(id, matches, paused, options) {
  const existing = (await browser.scripting.getRegisteredContentScripts({ ids: [id] }))[0];
  const wanted = matches.length
    ? { id, matches, excludeMatches: paused.length ? matchesFor(paused) : undefined, persistAcrossSessions: true, ...options }
    : null;
  const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
  // Unset options are compared as Firefox's defaults.
  const opts = (o) => [o.runAt || 'document_idle', !!o.allFrames, o.world || 'ISOLATED', !!o.matchOriginAsFallback].join();
  if (existing && wanted && same(existing.matches, wanted.matches) && same(existing.excludeMatches, wanted.excludeMatches)
    && same(existing.js, wanted.js) && opts(existing) === opts(wanted)) return;
  if (existing) await browser.scripting.unregisterContentScripts({ ids: [id] });
  if (wanted) await browser.scripting.registerContentScripts([wanted]);
}

async function applySites() {
  // Off everywhere: no scripts, no header rules.
  const popupHosts = settings.enabled ? Object.keys(settings.popupSites).filter(validHost) : [];
  const chromeHosts = settings.enabled ? settings.chromeSites.filter(validHost) : [];
  // Paused sites get nothing, even when the setting is on for their parent domain (pause shop.example.com, keep example.com).
  const paused = settings.pausedSites.filter(validHost);
  const steps = [
    () => registerScript('popups', matchesFor(popupHosts), paused, { js: ['content/popups.js'], runAt: 'document_idle' }),
    // Tab bar colour: every website except paused sites and the ones it's turned off for.
    () => registerScript('tab-colour', settings.enabled && settings.tabColour ? ['http://*/*', 'https://*/*'] : [],
      [...paused, ...settings.tabColourOffSites.filter(validHost)], { js: ['content/tab-colour.js'], runAt: 'document_end' }),
    () => registerScript('chrome-mask', matchesFor(chromeHosts), paused, {
      js: ['content/chrome-mask.js'], runAt: 'document_start', allFrames: true, matchOriginAsFallback: true, world: 'MAIN',
    }),
    async () => {
      const old = await browser.declarativeNetRequest.getDynamicRules();
      const rules = [];
      if (chromeHosts.length) {
        const action = { type: 'modifyHeaders', requestHeaders: await chromeHeaders() };
        const skip = paused.length ? { excludedRequestDomains: paused, excludedInitiatorDomains: paused } : {};
        rules.push({ id: 1, priority: 1, action, condition: { requestDomains: chromeHosts, resourceTypes: ALL_TYPES, ...skip } });
        // Requests the site makes to other servers, but not pages you open from it.
        const sub = ALL_TYPES.filter((t) => t !== 'main_frame' && t !== 'sub_frame');
        rules.push({ id: 2, priority: 1, action, condition: { initiatorDomains: chromeHosts, resourceTypes: sub, ...skip } });
      }
      // Hidden logins in addresses with no query (the rest go through cleanNavigation), when the cleaner
      // that removes them is on (see msfCleanOnce). onBeforeRedirect saves each one for the badge and undo.
      if (settings.enabled && (settings.unwrapRedirects || settings.cleanParams)) {
        rules.push({ id: 3, priority: 1, action: { type: 'redirect', redirect: { transform: { username: '', password: '' } } },
          condition: { regexFilter: HIDDEN_LOGIN, resourceTypes: ['main_frame'], ...(paused.length ? { excludedRequestDomains: paused } : {}) } });
      }
      const key = (list) => JSON.stringify([...list].sort((a, b) => a.id - b.id).map((r) => [r.id, r.priority, r.condition, r.action]));
      if (key(old) === key(rules)) return;
      await browser.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: rules });
    },
  ];
  // Each step on its own, so one failure doesn't leave the others half done.
  for (const step of steps) {
    try { await step(); } catch (e) { console.error('More Settings for Firefox:', e); }
  }
}

// Turned back on: open tabs on pop-up sites that never loaded the remover (opened while it was off) get it now.
// Tabs that already have it update themselves (content/popups.js listens for the change).
async function wakePopupTabs() {
  if (!settings.enabled) return;
  const sites = Object.keys(settings.popupSites).filter(validHost);
  if (!sites.length) return;
  const tabs = await browser.tabs.query({ url: matchesFor(sites), discarded: false });
  for (const t of tabs) {
    if (isPaused(hostOf(t.url))) continue;
    browser.scripting.executeScript({ target: { tabId: t.id }, files: ['content/popups.js'] }).catch(() => {});
  }
}

// ---------- Tab bar colour: Firefox's tabs and toolbar take the colour of the page ----------
// How it sees the colour: a tiny picture of the top 16 px of the tab you're looking at (captureVisibleTab with a
// rect, scaled to a quarter), and the most common colour in it. That's exact for pictures, gradients and videos
// too, which reading the page's CSS can't be, and it costs a few ms in the background, never in the page.
// The picture is only read here and thrown away. content/tab-colour.js only says *when* to look again.
// Each window gets its own colours (theme.update with a windowId), from its active tab.
const TC_KEYS = ['enabled', 'tabColour', 'tabColourSiteColour'];
const TC_KEY = (tabId) => `tc${tabId}`;  // { rgb, meta } per tab, so switching tabs recolours at once
const tcApplied = new Map();  // windowId -> colour last set there ('reset' = Firefox's own), to skip repeats
const tcTimers = new Map();   // windowId -> pending look
const tcGen = new Map();      // windowId -> number of the newest look, so an older, slower look never wins
const tcLast = new Map();     // windowId -> when the last picture was taken (at most one per TC_GAP ms)
const TC_GAP = 400;

// Off for this tab: feature off, add-on off, site paused, or tab colour turned off for the site.
// Firefox's own pages (new tab, settings, add-ons) always keep Firefox's normal colours, which they're made for.
function tcOnFor(url) {
  if (!settings.enabled || !settings.tabColour || !/^https?:/.test(url || '')) return false;
  const host = hostOf(url);
  return !(onSite(settings.pausedSites, host) || onSite(settings.tabColourOffSites, host));
}

let tcCtx = null;
// Any CSS colour text -> [r, g, b], or null when it isn't a solid colour.
function tcParse(text) {
  tcCtx ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  tcCtx.clearRect(0, 0, 1, 1);
  tcCtx.fillStyle = '#00000000';
  tcCtx.fillStyle = text;
  tcCtx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = tcCtx.getImageData(0, 0, 1, 1).data;
  return a === 255 ? [r, g, b] : null;
}

// `x`, `y`: how far the page is scrolled (the picture's position is measured from the top of the document).
async function tcCapture(tab, x = 0, y = 0) {
  // Leave out the right edge, where a classic scrollbar can sit.
  const width = Math.max(16, Math.min(tab.width || 1200, 5000) - 20);
  const url = await browser.tabs.captureVisibleTab(tab.windowId, { format: 'png', rect: { x, y, width, height: 16 }, scale: 0.25 });
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d', { willReadFrequently: true });
  c.drawImage(bmp, 0, 0);
  const px = c.getImageData(0, 0, bmp.width, bmp.height).data;
  bmp.close();
  // Group near-identical colours (5 bits per channel) and take the biggest group, so text, logos and a thin
  // coloured line along the top don't count. A busy picture with no clear winner gets its average colour.
  const groups = new Map();
  const all = [0, 0, 0, 0];
  for (let i = 0; i < px.length; i += 4) {
    const k = ((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3);
    const g = groups.get(k) || [0, 0, 0, 0];
    g[0] += px[i]; g[1] += px[i + 1]; g[2] += px[i + 2]; g[3]++;
    groups.set(k, g);
    all[0] += px[i]; all[1] += px[i + 1]; all[2] += px[i + 2]; all[3]++;
  }
  if (!all[3]) return null;
  let best = all;
  for (const g of groups.values()) if (g[3] > (best === all ? 0 : best[3])) best = g;
  if (best[3] < all[3] * 0.2) best = all;
  return [0, 1, 2].map((i) => Math.round(best[i] / best[3]));
}

// ----- Colours for the whole bar, worked out from the one page colour -----
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = ([r, g, b], alpha = 1) => (alpha === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`);
const WHITE = [255, 255, 255], BLACK = [0, 0, 0];
const LIGHT_TEXT = [251, 251, 254], DARK_TEXT = [21, 20, 26];
// White or black text, whichever reads better on that colour (WCAG contrast).
const isDark = (c) => (1.05 / (luminance(c) + 0.05)) > ((luminance(c) + 0.05) / 0.05);
const textOn = (c) => (isDark(c) ? LIGHT_TEXT : DARK_TEXT);

function tcTheme(page) {
  const dark = isDark(page);
  const text = textOn(page);
  // Tab strip, toolbar and bookmarks bar are all the page's own colour, so Firefox and the page look like one
  // surface. The open tab and the address bar are a gentle step darker (light pages) or lighter (dark pages).
  const step = (t) => (dark ? mix(page, WHITE, t) : mix(page, BLACK, t));
  const tab = step(dark ? 0.14 : 0.09);
  const field = step(dark ? 0.1 : 0.06);
  const focus = dark ? mix(page, WHITE, 0.17) : mix(page, WHITE, 0.75);
  const tabText = textOn(tab), fieldText = textOn(field), focusText = textOn(focus);
  return {
    colors: {
      frame: css(page),
      frame_inactive: css(page),
      tab_background_text: css(text),
      tab_background_separator: css(text, 0.25),
      tab_selected: css(tab),
      tab_text: css(tabText),
      tab_line: 'transparent',
      tab_loading: css(text, 0.7),
      toolbar: css(page),
      toolbar_text: css(text),
      icons: css(text),
      toolbar_top_separator: 'transparent',
      toolbar_bottom_separator: css(page),  // no line between the toolbar and the page
      toolbar_vertical_separator: css(text, 0.2),
      toolbar_field: css(field),
      toolbar_field_text: css(fieldText),
      toolbar_field_border: 'transparent',
      toolbar_field_focus: css(focus),
      toolbar_field_text_focus: css(focusText),
      popup: css(focus),
      popup_text: css(focusText),
      popup_border: css(focusText, 0.15),
      popup_highlight: css(mix(focus, focusText, 0.12)),
      popup_highlight_text: css(focusText),
      sidebar: css(page),
      sidebar_text: css(text),
      sidebar_border: css(text, 0.15),
      button_background_hover: css(text, 0.1),
      button_background_active: css(text, 0.2),
    },
    // Menus follow the bar. Websites keep following your system's light/dark setting, so a white page can't
    // make every other site switch to light mode.
    properties: { color_scheme: dark ? 'dark' : 'light', content_color_scheme: 'system' },
  };
}

async function tcApply(windowId, rgb) {
  const key = rgb ? rgb.join() : 'reset';
  if (tcApplied.get(windowId) === key) return;
  tcApplied.set(windowId, key);
  try {
    if (rgb) await browser.theme.update(windowId, tcTheme(rgb));
    else await browser.theme.reset(windowId);
  } catch { tcForgetWindow(windowId); }  // window closed
}

// A window closed: drop everything kept for it, so these maps don't grow over a long session.
function tcForgetWindow(windowId) {
  clearTimeout(tcTimers.get(windowId));
  tcTimers.delete(windowId);
  tcApplied.delete(windowId);
  tcGen.delete(windowId);
  tcLast.delete(windowId);
}

// Looks at the active tab of a window again and colours the bar.
async function tcRefresh(windowId) {
  await settingsReady;
  const gen = (tcGen.get(windowId) || 0) + 1;
  tcGen.set(windowId, gen);
  const [tab] = await browser.tabs.query({ windowId, active: true }).catch(() => []);
  if (!tab) return;
  if (!tcOnFor(tab.url)) return tcApply(windowId, null);
  const key = TC_KEY(tab.id);
  const saved = (await browser.storage.session.get(key))[key] || {};
  let rgb = settings.tabColourSiteColour && saved.meta ? tcParse(saved.meta) : null;
  if (!rgb) {
    tcLast.set(windowId, Date.now());
    rgb = await tcCapture(tab, saved.x, saved.y).catch(() => null);
  }
  if (!rgb) return;  // couldn't look just now (window minimised): keep what it has
  // While it was looking: a newer look started, you switched tab or page, or it was turned off. Then this
  // picture is out of date and must not win.
  const stale = (now) => tcGen.get(windowId) !== gen || now?.id !== tab.id || now.url !== tab.url || !tcOnFor(now.url);
  const [now] = await browser.tabs.query({ windowId, active: true }).catch(() => []);
  if (stale(now)) return;
  // Same colour as last time (most looks, e.g. after scrolling): nothing to save. Otherwise read again just
  // before writing, so what the page sent meanwhile (scroll position, theme-color) is kept.
  if (saved.rgb?.join() !== rgb.join()) {
    const fresh = (await browser.storage.session.get(key))[key] || {};
    await browser.storage.session.set({ [key]: { ...fresh, rgb } });
  }
  if (stale(now)) return;
  await tcApply(windowId, rgb);
}

function tcSoon(windowId, ms = 120) {
  if (settings && (!settings.enabled || !settings.tabColour)) return;
  clearTimeout(tcTimers.get(windowId));
  // At most one picture every TC_GAP ms per window, however often a page says it changed.
  const wait = Math.max(ms, (tcLast.get(windowId) || 0) + TC_GAP - Date.now());
  tcTimers.set(windowId, setTimeout(() => { tcTimers.delete(windowId); tcRefresh(windowId); }, wait));
}

// Every window: after a setting changed, the browser started, or the add-on was updated.
// Only sites removed from an exclusion list can need a new script. A global enable or
// update checks all pages (null). A colour preference change just repaints windows ([]).
function tcReenabled(before, changes) {
  return ['pausedSites', 'tabColourOffSites'].flatMap((key) => {
    if (!(key in changes)) return [];
    const next = new Set(changes[key] || []);
    return before[key].filter((host) => validHost(host) && !next.has(host));
  });
}
async function tcAll(hosts = null) {
  await settingsReady;
  if (!browser.theme) return;
  const tabs = await browser.tabs.query({ active: true }).catch(() => []);
  for (const t of tabs) {
    if (!tcOnFor(t.url)) { tcApply(t.windowId, null); continue; }
    tcRefresh(t.windowId);
  }
  if (!settings.enabled || !settings.tabColour) {
    // Turned off: also undo windows whose active tab isn't a normal page.
    if (browser.windows) for (const w of await browser.windows.getAll().catch(() => [])) tcApply(w.id, null);
    return;
  }
  if (hosts?.length === 0) return;
  const url = hosts ? matchesFor(hosts) : ['http://*/*', 'https://*/*'];
  const pages = await browser.tabs.query({ url, discarded: false }).catch(() => []);
  await tcEnsureScripts(pages.filter((t) => tcOnFor(t.url)));
}
// Browser start and add-on updates: nothing to do (not even a reset) unless the feature is on.
const tcAllIfOn = (everyTab) => settingsReady.then(() => settings.enabled && settings.tabColour && tcAll(everyTab ? null : []));

async function tcEnsureScripts(pages) {
  if (!pages.length) return;
  const saved = await browser.storage.session.get(pages.map((t) => TC_KEY(t.id))).catch(() => ({}));
  const missing = pages.filter((t) => !saved[TC_KEY(t.id)]?.script);
  // Limit simultaneous injections on session restore. A tab may close while waiting.
  await Promise.all(Array.from({ length: Math.min(4, missing.length) }, async () => {
    while (missing.length) {
      const tab = missing.pop();
      if (!tcOnFor(tab.url)) continue;
      await browser.scripting.executeScript({ target: { tabId: tab.id }, files: ['content/tab-colour.js'] }).catch(() => {});
    }
  }));
}

// From the page: something may look different at the top. There's no tabs.onActivated listener on purpose:
// it would wake this page on every tab switch for everyone, feature on or off. The page script reports
// switches instead (`shown` when its tab comes to the front, `hidden` when you leave it, which covers
// switching to Firefox's own pages, where no script runs). Replies { stop: true } when it's off for this
// page, so the script stops listening.
async function tcFromPage(tab, { meta, x, y, shown, hidden }) {
  await settingsReady;
  const key = TC_KEY(tab.id);
  if (!tcOnFor(tab.url)) {
    browser.storage.session.remove(key);  // turned back on later: the script is added again
    return { stop: true };
  }
  if (hidden) { tcSoon(tab.windowId, 60); return; }
  const saved = (await browser.storage.session.get(key))[key] || {};
  if (saved.meta !== meta || !saved.script || saved.x !== x || saved.y !== y) {
    await browser.storage.session.set({ [key]: { ...saved, meta, x, y, script: true } });
  }
  if (!tab.active) return;
  // Switched to this tab: show the colour it had last time straight away, then take a fresh look.
  if (shown) {
    const c = (settings.tabColourSiteColour && meta ? tcParse(meta) : null) || saved.rgb;
    if (c) tcApply(tab.windowId, c);
  }
  tcSoon(tab.windowId, 0);
}

// ---------- Tabs: duplicate with a keyboard shortcut (Alt+Shift+D unless changed in the popup) ----------
async function selectedTabs() {
  return browser.tabs.query({ currentWindow: true, highlighted: true });
}

async function duplicateTabs() {
  await settingsReady;
  if (!settings.enabled) return;
  const tabs = await selectedTabs();
  // Unpinned copies go after the last selected tab, in order. Pinned copies stay with the pinned tabs.
  let anchor = tabs.filter((t) => !t.pinned).at(-1)?.id;
  let firstCopy = null, activeCopy = null;
  for (const tab of tabs) {
    // One tab that can't be copied (closed meanwhile, a special page) doesn't stop the others.
    try {
      let copy;
      if (tab.pinned) {
        copy = await browser.tabs.duplicate(tab.id, { active: false });
        await browser.tabs.update(copy.id, { pinned: true });
      } else {
        const index = (await browser.tabs.get(anchor)).index + 1;
        copy = await browser.tabs.duplicate(tab.id, { index, active: false });
        anchor = copy.id;
      }
      firstCopy ??= copy;
      if (tab.active) activeCopy = copy;
    } catch (e) { console.warn('More Settings for Firefox: could not duplicate a tab', e); }
  }
  const target = activeCopy || firstCopy;
  if (!settings.dupBackground && target) await browser.tabs.update(target.id, { active: true });
}

browser.commands?.onCommand.addListener((command) => {
  if (command === 'duplicate-tab') duplicateTabs().catch((e) => console.warn(e));
});

const SITE_KEYS = ['popupSites', 'chromeSites', 'pausedSites', 'tabColourOffSites'];
const isStringArray = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isPopupMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => x === 'popups' || x === 'all');
// Tracks writes started by saveSites so storage.onChanged doesn't run applyAll(['sites']) + updateAllBadges() a second time.
let pendingSiteSaves = 0;

browser.runtime.onMessage.addListener((msg, sender) => {
  // From content/tab-colour.js: the top of the page may look different now.
  if (msg?.type === 'tabColour' && sender?.tab) {
    const num = (v) => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
    return tcFromPage(sender.tab, {
      meta: typeof msg.meta === 'string' ? msg.meta.slice(0, 64) : null,
      x: num(msg.x), y: num(msg.y), shown: msg.shown === true, hidden: msg.hidden === true,
    });
  }
  // Only this add-on's own pages (the popup, or popup.html opened in a tab) may send privileged messages.
  // Content scripts report the web page's address here, so they never pass.
  if (sender?.id !== browser.runtime.id || !sender.url?.startsWith(browser.runtime.getURL(''))) return;
  // Popup: save per-site lists and wait until the rules are in place (so a reload uses them).
  if (msg?.type === 'saveSites') {
    // Only the per-site lists with valid shapes can be saved this way.
    const raw = Object.fromEntries(Object.entries(msg.changes || {})
      .filter(([k, v]) => (k === 'popupSites' && isPopupMap(v))
        || (['chromeSites', 'pausedSites', 'tabColourOffSites'].includes(k) && isStringArray(v))));
    return settingsReady.then(async () => {
      const changes = Object.fromEntries(Object.entries(raw).filter(([k, v]) => JSON.stringify(settings[k]) !== JSON.stringify(v)));
      if (!Object.keys(changes).length) return true;
      const reenabled = tcReenabled(settings, changes);
      pendingSiteSaves++;
      try {
        await browser.storage.local.set(changes);
      } catch (e) {
        pendingSiteSaves = Math.max(0, pendingSiteSaves - 1);
        throw e;
      }
      Object.assign(settings, changes);
      await applyAll(['sites']);
      if (BADGE_KEYS.some((k) => k in changes)) await updateAllBadges();
      if ('pausedSites' in changes) wakePopupTabs();
      if (('pausedSites' in changes || 'tabColourOffSites' in changes) && settings.enabled && settings.tabColour) tcAll(reenabled);
      return true;
    });
  }
  // Popup: after turning the add-on off or on here, can this page catch up without a reload?
  // Chrome mode (the browser name was already sent) and link cleaning (the address already loaded) can't.
  if (msg?.type === 'reloadNeeded') {
    if (typeof msg.url !== 'string' || !Number.isInteger(msg.tabId) || msg.tabId < 0) return Promise.resolve(false);
    return settingsReady.then(async () => {
      const host = hostOf(msg.url);
      if (validHost(host) && onSite(settings.chromeSites, host)) return true;
      if (msg.active) return !!msfCleanOnce(msg.url, settings);
      const act = (await browser.storage.session.get(ACT_KEY(msg.tabId)))[ACT_KEY(msg.tabId)];
      return act?.page === msg.url;
    });
  }
  // Popup: "Open original link" loads the address as it was, without cleaning, in that tab only.
  if (msg?.type === 'openOriginal') {
    if (!Number.isInteger(msg.tabId) || msg.tabId < 0) return Promise.resolve(false);
    return (async () => {
      const key = ACT_KEY(msg.tabId);
      const act = (await browser.storage.session.get(key))[key];
      if (!act) return false;
      await setBypass(msg.tabId, 10000);
      await browser.storage.session.remove(key);
      await browser.tabs.update(msg.tabId, { url: act.from });
      return true;
    })();
  }
});

// ---------- Apply everything ----------
let applying = Promise.resolve();
function applyAll(parts = ['privacy', 'sites', 'menu']) {
  applying = applying.then(async () => {
    await settingsReady;
    if (parts.includes('privacy')) await applyPrivacy();
    if (parts.includes('sites')) await applySites();
    if (parts.includes('menu')) await updateMenu();
  }).catch((e) => console.error('More Settings for Firefox:', e));
  return applying;
}

const PRIVACY_KEYS = ['webrtcProtect', 'blockPing', 'blockPrefetch', 'resistFingerprinting'];
// What the badge depends on (see pageActivity). Other settings never change it, so they don't redraw every tab's badge.
const BADGE_KEYS = ['enabled', 'popupSites', 'chromeSites', 'pausedSites'];
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  settingsReady.then(() => {
    const before = { pausedSites: settings.pausedSites, tabColourOffSites: settings.tabColourOffSites };
    for (const [k, { newValue }] of Object.entries(changes)) settings[k] = newValue ?? MSF_DEFAULTS[k];
    const keys = Object.keys(changes);
    if (pendingSiteSaves > 0 && keys.length && keys.every((k) => SITE_KEYS.includes(k))) {
      pendingSiteSaves--;
      return;
    }
    const parts = 'enabled' in changes ? ['privacy', 'sites', 'menu'] : [];
    if (PRIVACY_KEYS.some((k) => k in changes)) parts.push('privacy');
    if (SITE_KEYS.some((k) => k in changes)) parts.push('sites');
    if ('cleanLinkMenu' in changes) parts.push('menu');
    if ('cleanParams' in changes || 'unwrapRedirects' in changes) parts.push('sites');  // the hidden-login rule
    if ('tabColour' in changes) parts.push('sites');
    const badges = BADGE_KEYS.some((k) => k in changes);
    if (parts.length) applyAll(parts).then(() => badges && updateAllBadges());
    if ('enabled' in changes || 'pausedSites' in changes) wakePopupTabs();
    // (The popup's own site-list saves return above and run tcAll from saveSites.)
    // Tab colour off and staying off: nothing to recolour or reset, so no work on every window.
    const tcOn = 'tabColour' in changes || (settings.tabColour && (settings.enabled || 'enabled' in changes));
    if (tcOn && [...TC_KEYS, 'pausedSites', 'tabColourOffSites'].some((k) => k in changes)) {
      tcAll('enabled' in changes || 'tabColour' in changes ? null : tcReenabled(before, settings));
    }
  });
});

// Install and update set everything up, so the once-per-session check below has nothing left to do.
let setUpThisWake = false;
browser.runtime.onInstalled.addListener(() => {
  setUpThisWake = true;
  applyAll().then(() => { browser.storage.session.set({ sitesChecked: true }); tcAllIfOn(true); });
});
// Check the per-site scripts, rules and the "Copy clean link" menu are in place once per browser session
// (browser start, add-on re-enabled in about:addons, or updated), not on every wake-up: storage.session is
// empty again after each of those. Re-enabling fires neither onStartup nor onInstalled, and Firefox drops the
// menu while the add-on is disabled, so this check puts the menu back too.
// Measured: re-checking on every wake added ~25 ms to the first page load after the add-on had been idle.
// It also waits a moment so it never competes with the page load that woke this page up.
let menuThisWake = false;
browser.runtime.onStartup.addListener(() => { menuThisWake = true; applyAll(['menu']); tcAllIfOn(false); });
setTimeout(async () => {
  const done = await browser.storage.session.get(['sitesChecked', 'bypassRules']);
  if (done.bypassRules) dropOldAllowRules().catch(() => {});
  if (setUpThisWake || done.sitesChecked) return;
  await applyAll(menuThisWake ? ['sites'] : ['sites', 'menu']);
  await browser.storage.session.set({ sitesChecked: true });
}, 1500);
// Website access granted later (from the popup's Allow button): set everything up now.
browser.permissions.onAdded.addListener(() => applyAll());
