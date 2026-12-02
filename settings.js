// Default settings, shared by background.js, popup.js and the content scripts.
const MSF_DEFAULTS = {
  enabled: true,  // the "On everywhere" button: false turns the whole add-on off
  // Links
  cleanParams: true,
  unwrapRedirects: true,
  unwrapAmp: true,
  cleanLinkMenu: true,
  // Privacy (Firefox settings changed through browser.privacy)
  webrtcProtect: true,
  blockPing: true,
  blockPrefetch: true,
  resistFingerprinting: false,
  // Tabs
  dupBackground: true,  // stay on the current tab after duplicating
  tabColour: false,            // Firefox's tab bar and toolbar take the colour of the page
  tabColourSiteColour: false,  // ...or the site's own theme colour (<meta name="theme-color">) when it has one
  // Per site
  popupSites: {},   // { "example.com": "popups" | "all" }
  chromeSites: [],  // ["example.com"]
  pausedSites: [],  // ["example.com"]: this add-on does nothing there
  tabColourOffSites: [],  // ["example.com"]: Firefox's normal tab bar colours there
};
