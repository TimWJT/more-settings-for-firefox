"""Tab bar colour: real add-on in headless Firefox, local pages on colour.test.
Checks the toolbar colour Firefox actually draws (read from the browser window), and saves screenshots of the
whole window to OUT. Run from the add-on folder: python tools/test_tab_colour.py"""
import json, os, sys, tempfile, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service

EXT = str(__import__("pathlib").Path(__file__).resolve().parent.parent)
OUT = os.environ.get("MSF_OUT", tempfile.gettempdir())
UUID = "4b6a3f1e-6d2c-4a77-9a3e-1f0c2b7d9e11"
ID = "more-settings-for-firefox@timwjt"

def page(body, head="", style=""):
    return f"""<!doctype html><html><head><meta charset=utf-8>{head}<style>body{{margin:0;font:16px system-ui}}{style}</style>
</head><body>{body}<div style="height:3000px"></div></body></html>"""

PAGES = {
    "/red": page('<header style="background:#c0392b;color:#fff;height:70px;padding:20px">Red header <b>logo</b></header>'),
    "/white": page("<p style='padding:20px'>Plain white page</p>"),
    "/dark": page("<p style='padding:20px;color:#ddd'>Dark page</p>", style="body{background:#202124}"),
    "/black": page("<p style='padding:20px;color:#ddd'>Black page</p>", style="body{background:#000}"),
    "/stripe": page('<div style="height:3px;background:#ff0"></div><header style="background:#1565c0;height:60px"></header>'),
    "/gradient": page('<header style="height:80px;background:linear-gradient(90deg,#6a1b9a,#8e24aa)"></header>'),
    "/meta": page('<header style="background:#fff;height:60px"></header>', head='<meta name="theme-color" content="#00897b">'),
    "/toggle": page('<header id=h style="background:#eeeeee;height:60px"></header>',
                    style="html.dark #h{background:#121212 !important}"),
    "/cream": page('<div style="padding:40px">Cream game page</div>', style="body{background:#f7efe2}"),
    "/yt": page('<div style="padding:20px;color:#fff">Video site</div>', style="body{background:#0f0f0f}"),
    "/fixed": page('<header style="position:fixed;top:0;left:0;right:0;background:#ad1457;height:60px"></header>'
                    '<div style="background:#e0f7fa;height:4000px"></div>'),
    "/scroll": page('<header style="background:#2e7d32;height:200px"></header><div style="background:#f9a825;height:4000px"></div>'),
}

class H(BaseHTTPRequestHandler):
    def do_GET(self):
        b = PAGES.get(self.path, "nope").encode()
        self.send_response(200); self.send_header("Content-Type", "text/html"); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): pass

srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://colour.test:{srv.server_address[1]}"

o = Options()
if "--show" not in sys.argv: o.add_argument("-headless")
o.set_preference("extensions.webextensions.uuids", json.dumps({ID: UUID}))
o.set_preference("network.dns.localDomains", "colour.test")
d = webdriver.Firefox(options=o, service=Service(service_args=["--allow-system-access"]))
d.set_window_size(1200, 800)
results = []
def check(name, ok, info=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name, info)

def toolbar():
    with d.context(d.CONTEXT_CHROME):
        return d.execute_script("""const g=(id)=>getComputedStyle(document.getElementById(id)).backgroundColor;
          return [g('nav-bar'), getComputedStyle(document.getElementById('navigator-toolbox')).backgroundColor,
                  getComputedStyle(document.getElementById('nav-bar')).color]""")

def themed():
    with d.context(d.CONTEXT_CHROME):
        return d.execute_script("return document.documentElement.hasAttribute('lwtheme')")

def rgb(s):
    import re
    return tuple(int(x) for x in re.findall(r"\d+", s)[:3])

def near(a, b, tol=6):
    return all(abs(x - y) <= tol for x, y in zip(a, b))

def bar_when(want, timeout=4):
    """Toolbar colour once it is near `want`, or the last reading after `timeout` s (Firefox repaints late)."""
    end = time.time() + timeout
    while True:
        bar = rgb(toolbar()[0])
        if near(bar, want) or time.time() > end: return bar
        time.sleep(0.2)

def shot(name):
    with d.context(d.CONTEXT_CHROME):
        d.save_screenshot(os.path.join(OUT, f"tabcolour-{name}.png"))

try:
    d.install_addon(EXT, temporary=True)
    time.sleep(2)
    print("Firefox", d.capabilities.get("browserVersion"))
    web = d.current_window_handle
    before = set(d.window_handles)
    with d.context(d.CONTEXT_CHROME):
        d.execute_script("gBrowser.addTab(arguments[0], {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})",
                         f"moz-extension://{UUID}/popup.html")
    time.sleep(1.5)
    ext = (set(d.window_handles) - before).pop()
    d.switch_to.window(web)

    def ext_js(script):
        d.switch_to.window(ext)
        r = d.execute_async_script("const done=arguments[arguments.length-1];(async()=>{" + script + "})().then(done,e=>done('ERR '+e))")
        d.switch_to.window(web)
        return r

    def select_web():
        with d.context(d.CONTEXT_CHROME):
            d.execute_script("gBrowser.selectedTab = gBrowser.tabs[0]")

    def load(path, wait=1.2):
        d.get(BASE + path); select_web(); time.sleep(wait)
        return rgb(toolbar()[0])

    default_bar = load("/red")
    check("off by default: red page leaves the bar alone", not themed(), str(default_bar))
    scheme_before = d.execute_script("return matchMedia('(prefers-color-scheme: dark)').matches")

    ext_js("await browser.storage.local.set({tabColour:true}); return 1")
    time.sleep(1.5)
    select_web(); time.sleep(1)
    check("turning on colours the open tab at once", near(rgb(toolbar()[0]), (192, 57, 43)), str(toolbar()))
    shot("red")
    nav = toolbar()
    check("light text on a red bar", rgb(nav[2])[0] > 200, nav[2])

    check("white page -> white bar", near(load("/white"), (255, 255, 255)))
    shot("white")
    bar = load("/dark"); check("dark page -> dark bar", near(bar, (32, 33, 36)), str(bar)); shot("dark")
    bar = load("/black"); check("black page -> black bar", near(bar, (0, 0, 0)), str(bar))
    bar = load("/stripe"); check("thin stripe at the top is ignored", near(bar, (21, 101, 192), 8), str(bar)); shot("stripe")
    bar = load("/gradient"); check("gradient header -> its colour", 106 <= bar[0] <= 142 and bar[2] > 150, str(bar))
    bar = load("/meta"); check("site colour ignored unless ticked", near(bar, (255, 255, 255)), str(bar))
    ext_js("await browser.storage.local.set({tabColourSiteColour:true}); return 1"); time.sleep(1.2)
    select_web(); time.sleep(0.8)
    bar = bar_when((0, 137, 123)); check("site's own colour when ticked", near(bar, (0, 137, 123)), str(bar))
    ext_js("await browser.storage.local.set({tabColourSiteColour:false}); return 1"); time.sleep(1)

    bar = load("/toggle"); check("toggle page starts light", near(bar, (238, 238, 238)), str(bar))
    d.execute_script("document.documentElement.classList.add('dark')"); time.sleep(1)
    bar = rgb(toolbar()[0]); check("site's dark-mode switch is followed", near(bar, (18, 18, 18)), str(bar))

    bar = load("/scroll"); check("scroll page starts green", near(bar, (46, 125, 50)), str(bar))
    d.execute_script("window.scrollTo(0, 800)"); time.sleep(1)
    bar = rgb(toolbar()[0]); check("follows the page when scrolling", near(bar, (249, 168, 37)), str(bar))

    bar = load("/fixed"); d.execute_script("window.scrollTo(0, 900)"); time.sleep(1)
    bar = rgb(toolbar()[0]); check("fixed header stays when scrolling", near(bar, (173, 20, 87)), str(bar))
    bar = load("/cream"); check("cream page -> cream bar", near(bar, (247, 239, 226)), str(bar)); shot("cream")
    bar = load("/yt"); check("near-black video site -> its colour", near(bar, (15, 15, 15)), str(bar)); shot("yt")
    with d.context(d.CONTEXT_CHROME):
        strip = d.execute_script("return getComputedStyle(document.getElementById('navigator-toolbox')).getPropertyValue('--lwt-accent-color')")
    check("tab strip is the page colour too", "15, 15, 15" in strip, strip)
    scheme_after = d.execute_script("return matchMedia('(prefers-color-scheme: dark)').matches")
    load("/white")
    scheme_white = d.execute_script("return matchMedia('(prefers-color-scheme: dark)').matches")
    check("websites' light/dark mode isn't changed by the bar", scheme_before == scheme_after == scheme_white,
          f"{scheme_before} {scheme_after} {scheme_white}")

    # Switching tabs: the bar follows the selected tab.
    load("/red")
    with d.context(d.CONTEXT_CHROME):
        d.execute_script("gBrowser.selectedTab = gBrowser.addTab(arguments[0], {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})", BASE + "/dark")
    time.sleep(1.5)
    bar = rgb(toolbar()[0]); check("new tab with dark page -> dark bar", near(bar, (32, 33, 36)), str(bar))
    select_web(); time.sleep(0.5)
    bar = rgb(toolbar()[0]); check("back to the red tab -> red bar", near(bar, (192, 57, 43)), str(bar))
    with d.context(d.CONTEXT_CHROME):
        d.execute_script("gBrowser.selectedTab = gBrowser.addTab('about:blank', {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})")
        d.execute_script("gBrowser.selectedBrowser.loadURI(Services.io.newURI('about:preferences'), {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})")
    time.sleep(1.5)
    bar = rgb(toolbar()[0]); check("Firefox's own page -> normal colours", not themed(), f"{bar} vs {default_bar}")
    shot("firefox-page")
    with d.context(d.CONTEXT_CHROME):
        d.execute_script("gBrowser.removeTab(gBrowser.selectedTab); gBrowser.removeTab(gBrowser.tabs.at(-1)); gBrowser.selectedTab = gBrowser.tabs[0]")
    time.sleep(1)

    # Per site off, and paused site.
    load("/red")
    # (An extension page opened as a tab can't use the popup's saveSites message, so write the setting directly.)
    ext_js("await browser.storage.local.set({tabColourOffSites:['colour.test']}); return 1"); time.sleep(1)
    select_web(); time.sleep(0.5)
    bar = rgb(toolbar()[0]); check("turned off for this site -> normal colours", not themed(), str(bar))
    ext_js("await browser.storage.local.set({tabColourOffSites:[]}); return 1"); time.sleep(1)
    select_web(); time.sleep(0.5)
    check("back on for this site", near(rgb(toolbar()[0]), (192, 57, 43)))
    ext_js("await browser.storage.local.set({enabled:false}); return 1"); time.sleep(1)
    bar = rgb(toolbar()[0]); check("add-on off everywhere -> normal colours", not themed(), str(bar))
    ext_js("await browser.storage.local.set({enabled:true}); return 1"); time.sleep(1.2)
    select_web(); time.sleep(0.5)
    check("add-on on again -> red", near(rgb(toolbar()[0]), (192, 57, 43)))
    ext_js("await browser.storage.local.set({tabColour:false}); return 1"); time.sleep(1)
    bar = rgb(toolbar()[0]); check("feature off -> normal colours", not themed(), str(bar))
    reg = ext_js("return JSON.stringify((await browser.scripting.getRegisteredContentScripts()).map(s=>s.id))")
    check("page script removed when off", "tab-colour" not in reg, reg)

    # Speed: how long one look takes (capture + colour), median of 15.
    ext_js("await browser.storage.local.set({tabColour:true}); return 1"); time.sleep(1)
    load("/red")
    ms = ext_js("""const [t]=await browser.tabs.query({url:'*://colour.test/*'}); const bg=await browser.runtime.getBackgroundPage();
      const r=[]; for(let i=0;i<15;i++){const s=performance.now(); await bg.tcCapture(t); r.push(performance.now()-s);}
      r.sort((a,b)=>a-b); return r[7].toFixed(1)+' ms (min '+r[0].toFixed(1)+', max '+r[14].toFixed(1)+')';""")
    print("one look at the page:", ms)
finally:
    passed = sum(ok for _, ok in results)
    print(f"\n{passed}/{len(results)} passed. Screenshots in {OUT}")
    d.quit(); srv.shutdown()
