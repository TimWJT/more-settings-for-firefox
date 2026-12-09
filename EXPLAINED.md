# How it all works, in plain English

## 1. How websites track you

There are five main tricks. Every privacy extension fights one or more of them.

| Trick | How it works | Example |
|---|---|---|
| **Third-party trackers** | A news site loads a small script from Google, Facebook or an ad company. That company's script runs on thousands of sites, so it sees you on all of them. | You read about shoes on one site, and shoe ads follow you everywhere |
| **Cookies** | Small files a site saves in your browser to recognise you next time. A tracker's cookie, seen on many sites, links your visits together. | The tracker's cookie says "this is user #8812" on every site |
| **Fingerprinting** | No cookie needed. The site measures your screen size, fonts, graphics card, time zone and so on. The combination is often unique, like a fingerprint. | Works even in private windows or after clearing cookies |
| **Link tracking** | Extra bits added to links (`?utm_source=newsletter&fbclid=...`) or links that go through a middleman first (`google.com/url?q=...`). | Google logs which result you clicked before sending you on |
| **Your IP address** | Every site sees the internet address you connect from. It shows your rough location and your home network. | Only a VPN hides this |

## 2. Why those extensions were popular, and why most aren't needed now

Most of them came out between 2010 and 2018. Back then browsers had almost no tracking protection, so extensions were the only defence. Millions installed them, they got recommended everywhere, and people still recommend them out of habit.

Since then Firefox has built most of it in:

| Year | Firefox added | Which extension it replaced |
|---|---|---|
| 2019 | **Enhanced Tracking Protection**, which blocks known trackers using Disconnect's own list | Disconnect, most of Privacy Badger |
| 2020 | **HTTPS-Only mode** | DuckDuckGo's HTTPS upgrade, HTTPS Everywhere |
| 2021 | **Separate cache per site** | Decentraleyes |
| 2022 | **Total Cookie Protection**: every site gets its own cookie jar, so a tracker's cookie can't link sites. **Query stripping** in Strict mode (removes `fbclid`, `gclid`, etc.) | Most cookie blockers, part of ClearURLs |
| 2023 | **Global Privacy Control** ("don't sell my data" signal) | Part of DuckDuckGo |
| 2024 | **Fingerprinting protection** in Strict mode, **SmartBlock** click-to-load embeds | Part of CanvasBlocker and Privacy Badger |
| 2026 (v153) | **Asks before sites reach your home network** | Port Authority |

**uBlock Origin** covers most of the rest. It blocks ads, trackers and malware sites from big shared lists that update daily, and it can turn off JavaScript per site.

### Why too many extensions is actually bad

- **Speed:** each one runs its own code on every page and every request. Ten blockers each check the same request ten times.
- **Security:** each one can see every page you visit, including your bank. If an extension gets sold or hacked (this happens a lot, especially to free VPNs), the new owner gets that access.
- **Breakage:** blockers fight each other. When a site breaks, you can't tell which one caused it.
- **Uniqueness:** an unusual mix of extensions can make your browser *more* recognisable to fingerprinting, not less.

## 3. Each extension you installed

| Extension | What it does | Why people liked it | Downsides | Verdict |
|---|---|---|---|---|
| **uBlock Origin** | Blocks ads, trackers and malware sites with filter lists | Fast, free, open source, no "acceptable ads" deals | Some sites detect it and complain | **Keep** |
| **Disconnect** | Blocks ~1,200 tracker domains, shows a graph | Simple, early pioneer | Firefox Strict uses the same list, and its list is older | Remove |
| **Privacy Badger** (EFF) | Learns trackers by watching who follows you across 3+ sites | Made by a trusted non-profit, no list needed | Learns slowly, sometimes breaks logins; uBlock + Strict already cover it | Remove. Its 2 useful settings are in our add-on |
| **DuckDuckGo Essentials** | Tracker blocking, HTTPS, link cleaning, Fire button | One-click, well-known brand | Mostly duplicates Firefox Strict; pushes DuckDuckGo search | Remove. Link cleaning is in ours; Firefox's padlock menu clears a site |
| **Malwarebytes Browser Guard** | Blocks scam, phishing and malware sites | Big security brand | Closed source, heavy (34 MB), Firefox Safe Browsing + uBlock cover most of it | Remove |
| **Port Authority** | Stops sites (eBay was caught doing it) scanning your home network | Exposed a real abuse | Firefox 153+ now asks you instead | Remove |
| **Chrome Mask** | Makes a site think you use Chrome | Some sites wrongly block Firefox | Only needed on a few sites | In ours, per site |
| **Don't Track Me Google** | Makes Google results link straight to the site | Google logs every click | Small job | In ours |
| **Flagfox** | Flag of the country the site's server is in | Fun, spots dodgy sites hosted somewhere odd | Not really privacy; big sites use servers everywhere (CDNs) | Remove, left out |
| **PopUpOFF** | Hides cookie banners and "subscribe!" pop-ups | Pop-ups are annoying | Can hide real parts of a page | In ours, per site |
| **ClearURLs** | Removes tracking bits from links | Clean links to share | Firefox Strict strips some; can break the odd link | In ours |
| **NoScript** | Blocks all JavaScript until you allow a site | Very strong security | Breaks almost every site until you set it up; hard work | Remove; uBlock has a per-site JavaScript switch |
| **CanvasBlocker** | Adds noise to fingerprinting tricks | Fights fingerprinting | Can break sites; the noise itself can stand out | Remove; Strict mode or our strong switch |
| **Decentraleyes** | Serves common code libraries from your PC instead of Google's CDN | Stopped CDNs tracking you | Pointless since Firefox separated caches per site | Remove |
| **User-Agent Switcher** | Pretends to be any browser | Testing websites, getting around blocks | Changing it all the time makes you *more* unique | Remove; our Chrome mode covers the real need |
| **FoxyProxy** | Switches between proxy servers | Handy if you use proxies | Does nothing by itself without a proxy | Remove unless you use proxies |
| **Duplicate Tab Shortcut** | Alt+Shift+D duplicates a tab | Firefox has no shortcut for it | Its own add-on just for one key | In ours, same key |

## 4. Your setup now (three layers)

1. **Firefox Strict mode**: blocks known trackers, gives each site its own cookie jar, strips some link tracking, fights fingerprinting.
2. **uBlock Origin**: blocks ads, more trackers and malware sites. The heavy lifting.
3. **More Settings for Firefox**: small extras the first two don't do.

## 5. How each part of More Settings for Firefox works

### Clean links
- **How:** when you open a page, Firefox lets the add-on look at the address first. If it has tracking bits (`utm_source`, `fbclid` and ~60 others), it removes them and opens the clean address instead. If it's a redirect link like `google.com/url?q=real-site`, it jumps straight to the real site. Only the page you open is checked, not every image or script, so it's fast.
- **Why:** those bits tell the site (and Google/Facebook) exactly where you came from. Firefox Strict only strips a few, and never `utm_`.
- **Pros:** cleaner, shorter links to share; less tracking. "Copy clean link" in the right-click menu for sharing.
- **Cons:** very rarely a site needs one of those bits (for example, some discount links).
- **You'll always know:** when a link is cleaned, the add-on's icon shows a **1**. Hover it to see what was removed, or open the popup and press **Open original link** to load it exactly as it was.

### Copy clean link
- **How:** right-click a link › **Copy clean link**. A small note appears in the corner saying what was removed ("Removed utm_source"), or that the link had nothing to remove.
- **Why the note:** a shared link that behaves differently (say, a discount code that was in a tracking bit) is less confusing when you saw what was taken out.

### Outlook and Teams "safe links" (left alone on purpose)
- Links in uni or work email go through Microsoft first (`safelinks.protection.outlook.com`). That stop re-checks the link for phishing at the moment you click, can block scams aimed at your uni, and lets IT help if you click a bad one. The add-on doesn't skip it, because that protection is worth more than the second it costs.

### Remove pop-ups (per site)
- **How:** on sites you turn it on for, it looks for boxes that float over the page (cookie walls, "sign up!" boxes, dark see-through backdrops), hides them, and lets the page scroll again. It skips anything you opened yourself in the last few seconds, and anything that holds the page's main content.
- **Why:** some sites block the whole page until you click a banner.
- **Pros:** cleaner reading. **Cons:** it guesses, so it can hide something you wanted. That's why it's off until you choose a site, and reloading brings everything back.
- **Note:** hiding a cookie banner isn't the same as saying "no". Your Strict mode's separate cookie jars are what actually protect you.

### Pretend to be Chrome (per site)
- **How:** every request tells sites which browser you use (the "user agent"). On sites you choose, the add-on swaps it to say Chrome, and also changes the JavaScript checks sites use, so both match.
- **Why:** some sites (some banks, Teams-style apps, ticket sites) say "Firefox not supported" even though Firefox works fine.
- **Cons:** occasionally a site sends Chrome-only code that doesn't work in Firefox. Turn it off for that site. Only use it where you need it.

### Hide your local IP (WebRTC)
- **How:** WebRTC is the tech behind video calls in the browser. By default it can reveal your home network address, and sometimes your real IP even when using a VPN. This setting makes it use only your normal public connection.
- **Pros:** fixes a known leak, especially with a VPN. **Cons:** none for normal use. "Strict" mode can break video calls unless you're on a VPN, so it's off.

### Block click pings
- **How:** links can carry a hidden "ping" that reports each click to a tracking address. This turns that off in Firefox.
- **Pros:** less click tracking. **Cons:** none noticeable.

### Stop background preloading
- **How:** Firefox normally guesses which links you'll click next and connects to those sites (or looks up their addresses) before you click. This turns that off.
- **Pros:** sites you never visit don't learn your IP address from a guessed connection. **Cons:** a page you do click can start a few milliseconds later.

### Block fingerprinting (strong) (off by default)
- **How:** turns on Firefox's strongest anti-fingerprinting mode (the one Tor Browser uses). Sites see UTC time, light mode and a standard window size, so you look like everyone else using it.
- **Cons:** clocks on sites show the wrong time zone, dark mode stops working on sites, some sites break. Strict mode already has a lighter version, which is enough for most people.

### Tabs
- **Alt+Shift+D** duplicates the tab (or all selected tabs) and keeps you on the tab you were on. Change the keys in the popup (Tabs › Shortcut).

### Tab bar colour (off by default)
- **How:** Firefox's tabs, toolbar and bookmarks bar take the colour of the page you're looking at, so the browser and the website look like one surface. The add-on takes a tiny picture of the top strip of the visible tab, finds its most common colour and colours that window's bar. The picture is read and thrown away straight away. Optionally it uses the site's own theme colour instead, when the site has one.
- **Firefox's own pages** (new tab, settings) keep Firefox's normal colours. You can turn it off for one site from the popup's This site tab.
- **Costs nothing when off:** nothing runs on pages or tab switches until you turn it on.

### Seeing what it did, and turning it off
- **The number on the icon** counts what the add-on changed on the current page (a cleaned link, pop-up remover, Chrome mode). No number means it did none of those there. It doesn't count the Firefox-wide privacy settings or the tab bar colour, which apply everywhere and are listed in the popup.
- **Pause on this site** (the big On/Off switch at the top of the popup) turns link cleaning, pop-up removal and Chrome mode off for that site. The icon then says **off**. The Privacy tab settings (local IP, click pings, background preloading, strong fingerprinting) are Firefox-wide, so they stay on; switch them off there if a site needs it.
- **On everywhere** (the pill right of the title) turns the whole add-on off on every site, and hands the privacy settings back to Firefox. Click it again to turn everything back on.
- **Something broken?** at the bottom of the popup lists the three things to check, in order: this add-on, uBlock Origin's power button, Firefox's shield icon.

### Left out on purpose
- **Server country flag** (Flagfox): big sites use servers all over the world, so it mostly shows the nearest copy. Rarely useful.
- **Forget this site**: Firefox already has it. Click the **padlock** left of the address › **Clear cookies and site data**.

### Check-up
- Reads Firefox's own settings and shows a tick or a fix for each: Strict tracking protection, cookie protection, HTTPS-Only, and "Tell websites not to sell or share my data". Firefox doesn't let add-ons change these, so it tells you where to click.

## 6. Does it make Firefox faster?

- **Removing the ~15 extensions is the biggest speed-up.** Most of them ran code on every request on every page.
- **uBlock Origin makes pages faster**, because ads and trackers never download.
- **Our add-on** only runs a tiny check when you open a page. The Chrome swap is done by Firefox itself, not by code, and the pop-up remover only loads on sites you chose. So it shouldn't slow you down noticeably.
