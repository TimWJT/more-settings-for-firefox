// Runs in the page (MAIN world) on sites where "Pretend to be Chrome" is on.
// The request headers are changed by a declarativeNetRequest rule; this makes the JavaScript side match.
(() => {
  const weeks = (Date.now() - Date.UTC(2025, 5, 24)) / (7 * 864e5);
  const v = String(138 + Math.max(0, Math.floor(weeks / 5) - 1));  // same formula as chromeVersion() in background.js
  // Chrome on the same kind of device: Mac, Android, Linux, else Windows (same choice as chromeHeaders() in background.js).
  const android = /Android/.test(navigator.userAgent);
  const mac = !android && /Mac/.test(navigator.platform);
  const linux = !android && !mac && /Linux/.test(navigator.platform);
  const system = mac ? 'Macintosh; Intel Mac OS X 10_15_7'
    : android ? 'Linux; Android 10; K'
    : linux ? 'X11; Linux x86_64'
    : 'Windows NT 10.0; Win64; x64';
  const ua = android
    ? `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Mobile Safari/537.36`
    : `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`;
  const platform = mac ? 'macOS' : android ? 'Android' : linux ? 'Linux' : 'Windows';
  const brands = [
    { brand: 'Chromium', version: v },
    { brand: 'Google Chrome', version: v },
    { brand: 'Not/A)Brand', version: '99' },
  ];

  const getter = (obj, name, value) => {
    try {
      Object.defineProperty(obj, name, { get: () => value, configurable: true, enumerable: true });
    } catch { /* already locked */ }
  };
  const nav = Navigator.prototype;
  getter(nav, 'userAgent', ua);
  getter(nav, 'appVersion', ua.replace('Mozilla/', ''));
  getter(nav, 'vendor', 'Google Inc.');
  getter(nav, 'platform', mac ? 'MacIntel' : android ? 'Linux armv81' : linux ? 'Linux x86_64' : 'Win32');
  // Firefox-only properties: Chrome doesn't have them at all.
  for (const name of ['oscpu', 'buildID']) {
    try { delete nav[name]; } catch { /* locked */ }
  }
  getter(nav, 'productSub', '20030107');

  const uaData = {
    brands,
    mobile: android,
    platform,
    getHighEntropyValues: async (hints) => {
      const all = {
        brands, mobile: android, platform,
        platformVersion: mac ? '15.0.0' : android ? '14.0.0' : linux ? '6.8.0' : '15.0.0',
        architecture: android ? 'arm' : 'x86', bitness: '64', model: '', wow64: false,
        uaFullVersion: `${v}.0.0.0`,
        fullVersionList: brands.map((b) => ({ brand: b.brand, version: b.brand === 'Not/A)Brand' ? '99.0.0.0' : `${v}.0.0.0` })),
      };
      const out = { brands, mobile: android, platform };
      for (const h of hints || []) if (Object.hasOwn(all, h)) out[h] = all[h];
      return out;
    },
    toJSON: () => ({ brands, mobile: android, platform }),
  };
  getter(nav, 'userAgentData', uaData);

  // What a normal Chrome page has. No chrome.runtime: on a normal page in Chrome it's missing too,
  // and a fake one makes sites think a Chrome extension is installed.
  if (!window.chrome) {
    window.chrome = { app: { isInstalled: false }, csi() {}, loadTimes() {} };
  }
})();
