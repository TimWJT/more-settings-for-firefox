# Store listing: More Settings for Firefox

Copy these into the fields on addons.mozilla.org when you submit.

## Name
More Settings for Firefox

## Summary (max 250 characters)
Privacy extras Firefox and uBlock Origin don't have: clean links (and see when it happens), remove pop-ups per site, pretend to be Chrome, hidden privacy settings and Alt+Shift+D duplicate tab.

## Description
(AMO joins plain lines into one paragraph, so the list uses Markdown "- " bullets with blank lines around it.)

The Firefox settings you wish it had, in one small add-on. Made to sit next to uBlock Origin, not replace it.

- **Clean links**: removes utm_, fbclid, gclid and other tracking, skips Google and Facebook redirect links, opens real pages instead of AMP
- **Remove pop-ups** on the sites you choose: cookie walls, sign-up boxes, scroll lock
- **Pretend to be Chrome** on sites that say Firefox isn't supported
- **See what it changed on each page**: a number on the icon for cleaned links, the pop-up remover and Chrome mode, one-click undo and a pause switch per site
- **Hidden privacy settings**: hide your local IP, block click pings, stop background preloading, strong fingerprint protection
- **Duplicate tab** with Alt+Shift+D
- **Tab bar colour** (off until you turn it on): Firefox's tabs and toolbar take each website's colour, so the browser and the page look like one
- **Check-up** of Firefox's own privacy settings

On install it hides your local IP from WebRTC, blocks click pings, and stops background preloading. All three are switches you can turn off.

No data collected. Nothing is sent anywhere. Not affiliated with Mozilla.

## Notes for reviewers
- All code is unminified and written for this add-on.
- `<all_urls>` + `webRequestBlocking`: removes tracking parameters, phishing userinfo (`user:pass@host`), and redirect wrappers from top-level navigations only.
- `declarativeNetRequestWithHostAccess`: changes the User-Agent only on sites the user switches "Pretend to be Chrome" on for.
- `scripting`: injects the per-site pop-up remover and the "Copy clean link" toast notification.
- `menus` + `clipboardWrite`: provides the "Copy clean link" link context-menu item.
- `theme` + `tabs.captureVisibleTab` (only when the user turns on "Match the tab bar to the page"): looks at a 16-pixel strip at the top of the visible tab, scaled down, to find its colour, then colours that window's toolbar with `theme.update(windowId)`. The picture is read in memory and thrown away; nothing is stored or sent. `content/tab-colour.js` only reports when the page may have changed (load, scroll, dark-mode switch) and the site's `<meta name="theme-color">`.
- `privacy`: on install it turns on three settings, all shown as switches in the popup and undone when switched off or when the add-on is removed: WebRTC only uses the public network interface, `<a ping>` is off, and speculative network preloading (`networkPredictionEnabled`) is off.

## Categories
Privacy & Security, Tabs

## Tags
privacy, tracking, clean urls, user agent, popup blocker, duplicate tab, tab bar colour, theme

## License
Mozilla Public License 2.0 (matches the LICENSE file).

## Support website
https://github.com/TimWJT/more-settings-for-firefox

## Privacy policy
Leave "This add-on has a Privacy Policy" unticked. It collects nothing.
