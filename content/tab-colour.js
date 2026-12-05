'use strict';
// Tab bar colour: tells the add-on when the top of the page may have changed colour, so it takes a fresh look.
// It never reads the page's colours itself (the add-on looks at the pixels at the top of the tab). It only passes
// on the site's own theme colour (<meta name="theme-color">), used when "Use the site's own colour" is ticked.
(() => {
  if (window.msfTabColour) { window.msfTabColour(0); return; }  // injected twice: just send again

  let timer = 0;
  let raf = 0;
  let shown = false;  // this tab just came to the front: the add-on shows its last colour at once
  const off = new AbortController();
  const on = { signal: off.signal };
  const themeColour = () => {
    for (const m of document.querySelectorAll('meta[name="theme-color" i]')) {
      const media = m.getAttribute('media');
      if (media && !matchMedia(media).matches) continue;
      const c = (m.getAttribute('content') || '').trim();
      if (c) return c.slice(0, 64);
    }
    return null;
  };
  // Turned off (the feature, the add-on or this site): stop listening until it's added again.
  const stop = () => {
    off.abort(); mo.disconnect(); metaMo.disconnect(); metaAttrMo.disconnect(); clearTimeout(timer); cancelAnimationFrame(raf);
    delete window.msfTabColour;
  };
  const post = (msg) => browser.runtime.sendMessage({ type: 'tabColour', ...msg })
    .then((r) => { if (r?.stop) stop(); }, () => {});
  const send = () => {
    timer = 0;
    raf = 0;
    if (document.hidden) return;
    // The add-on's picture is measured from the top of the document, so it needs to know how far down you are.
    post({ meta: themeColour(), x: scrollX, y: scrollY, shown });
    shown = false;
  };
  // Waits for a quiet moment and the next painted frame, so a burst of changes sends once.
  const soon = (ms = 150) => {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    timer = setTimeout(() => { raf = requestAnimationFrame(send); }, ms);
  };
  window.msfTabColour = soon;
  soon(0);

  addEventListener('load', () => soon(), { once: true, signal: off.signal });
  addEventListener('pageshow', (e) => { if (e.persisted) soon(); }, on);  // back/forward cache
  // Capture phase catches scrolling inside page parts too (apps that scroll a <div>, not the page).
  document.addEventListener('scroll', () => soon(200), { capture: true, passive: true, signal: off.signal });
  // Tab switches: the add-on has no tab-switch listener (it would wake it for every user on every switch).
  // Leaving says so too, in case the next tab is one of Firefox's own pages, where no script runs.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(timer); cancelAnimationFrame(raf); post({ hidden: true }); } else { shown = true; soon(0); }
  }, on);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => soon(), on);

  // A site's own dark-mode switch usually flips a class or attribute on <html> or <body>. Not `style`: many
  // sites change it all the time (scroll effects, open menus), which would mean a new picture every moment.
  const attrs = { attributes: true, attributeFilter: ['class', 'data-theme', 'data-color-mode', 'data-mode', 'data-bs-theme'] };
  const mo = new MutationObserver(() => soon(300));
  mo.observe(document.documentElement, attrs);
  if (document.body) mo.observe(document.body, attrs);
  // In <head>, only theme-color changes matter (sites add and remove scripts and styles there all the time):
  // <meta> tags added or removed directly in <head>, and changes to a <meta>'s colour.
  // (Two observers: observing the same node twice with one observer replaces the first options.)
  const onMeta = (list) => {
    if (list.some((m) => m.target.nodeName === 'META'
      || [...m.addedNodes, ...m.removedNodes].some((n) => n.nodeName === 'META'))) soon(300);
  };
  const metaMo = new MutationObserver(onMeta);
  const metaAttrMo = new MutationObserver(onMeta);
  if (document.head) {
    metaMo.observe(document.head, { childList: true });
    metaAttrMo.observe(document.head, { attributes: true, attributeFilter: ['content', 'media'], subtree: true });
  }
})();
