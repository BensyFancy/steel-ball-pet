// Settings shared by the content script (src/content/pet.js) and the settings page
// (src/settings/settings.js). Loaded as a classic script before either of them; it
// exposes everything on one global, `SteelBallConfig`.
(() => {
  "use strict";

  /** Default value of every stored setting (browser.storage.local). */
  const DEFAULTS = Object.freeze({
    enabled: true,
    size: 30,              // ball radius in CSS px
    energy: 1,             // how lively it is (idle time / speed)
    bounce: 0.75,          // restitution: 0 = dead, 0.95 = super bouncy
    interact: true,        // land on / bump page elements
    effect: 1,             // spin ring strength (0 = off)
    shotFreq: 1,           // how often the charge-up power shot happens (0 = never)
    goldenFreq: 1,         // how often the rare golden spin happens (0 = never)
    goldenForever: false,  // during the golden spin, things it hits keep spinning until reload
    spinImages: true,      // things the ball hits spin around
    spinLength: 4,         // how long a hit image keeps spinning (seconds)
    hideFullscreen: true,  // hide while the page shows something fullscreen
    heavyMetal: false,     // hits break page elements apart and impact cracks stay (visual only)
    pocketSide: "right",   // which window edge the leather pocket hangs on
    startInPocket: true,   // ball waits in the pocket until you click it
    autoLaunch: false,     // launch the ball out of the pocket when a page loads
    soundVolume: 0.5,      // volume of all sounds (0 = muted)
    siteMode: "block",     // "block": everywhere except disabledSites; "allow": only on allowedSites
    disabledSites: "",     // one hostname per line
    allowedSites: "",      // one hostname per line
  });

  /** Splits a stored site list into normalised hostnames ("*.example.com" -> "example.com"). */
  function parseSiteList(text) {
    return String(text || "")
      .split(/[\s,]+/)
      .map((s) => s.trim().toLowerCase().replace(/^\*\./, ""))
      .filter(Boolean);
  }

  /** True if host is one of the listed domains or a subdomain of one. */
  function hostMatches(list, host) {
    return list.some((d) => host === d || host.endsWith("." + d));
  }

  /** The settings key holding the site list that the current site mode uses. */
  function siteListKey(settings) {
    return settings.siteMode === "allow" ? "allowedSites" : "disabledSites";
  }

  /** Whether the pet may be shown on host under the given settings (ignores `enabled`). */
  function shownOnHost(settings, host) {
    const listed = hostMatches(parseSiteList(settings[siteListKey(settings)]), host);
    return settings.siteMode === "allow" ? listed : !listed;
  }

  globalThis.SteelBallConfig = Object.freeze({ DEFAULTS, parseSiteList, hostMatches, siteListKey, shownOnHost });
})();
