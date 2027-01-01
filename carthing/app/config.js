/*
 * Default settings for the Car Thing screens.
 *
 * THIS FILE IS PUBLIC (the repo is public). Only put things here that are
 * already public or harmless. Anything personal -- your home bike dock, your
 * station, notification topic names, Spotify client id -- goes in
 * `config.local.js` (copy `config.local.example.js`), which is git-ignored and
 * only ever lives on your computer / the device.
 */
window.CT_CONFIG = {
  // Which set of screens this device shows.
  //   "home" -> commute board, clock, Chelsea, Spotify, focus timer
  //   "desk" -> Claude buddy first, then clock and focus timer
  profile: "home",

  // Where the PC hub lives (only needed for the Claude buddy, and for the
  // browser preview on your PC). Empty string = same place the page came from.
  hubUrl: "",

  // Route outside-world requests through the hub's /proxy (needed in a normal
  // browser because of CORS; not needed on the device, where the kiosk browser
  // is started with web security off for our own local page only).
  useProxy: false,

  // The dock-alerter's station -- already public in this repo.
  workDock: { id: "BikePoints_278", label: "Tooley St" },
  // Your end of the ride. Set in config.local.js (it says where you live).
  homeDock: null,
  // Where you go when the work dock is full. Set in config.local.js.
  backupDock: null,

  // Weather point: Tooley Street, the same one the rain-alerter uses.
  weatherPoint: { lat: 51.5045, lon: -0.0805, label: "Tooley St" },

  // Commute windows, same as rain-alerter/rain_check.py.
  commute: {
    days: [1, 2, 3, 4], // Mon..Thu (JS: Sun=0)
    morning: ["07:45", "09:00"],
    evening: ["17:00", "18:30"],
    // When the commute board jumps to the front by itself.
    autoFocus: [["06:45", "09:00"], ["16:30", "18:30"]],
  },

  // Northern line status is always shown. Departures need a station id
  // (e.g. "940GZZLUBOR" style NaPTAN id) -- set it in config.local.js.
  tube: { line: "northern", stationId: null, stationLabel: null, direction: null },

  // Chelsea corner. ESPN's public (unofficial, undocumented) site API.
  // Checked live 20 Dec 2026: team 363 = Chelsea; league "all" = every
  // competition (cups too), "eng.1" = Premier League only.
  chelsea: { espnTeamId: "363", league: "all" },

  // Claude buddy: how long "done" stays green before fading to idle.
  claude: { doneFadeMinutes: 15, pollSeconds: 2 },

  // Spotify: needs a Spotify developer app. Fill clientId in config.local.js.
  spotify: { clientId: null },

  // How often each thing refreshes (seconds).
  refresh: { weather: 600, bikes: 60, tube: 60, chelsea: 120, chelseaLive: 30 },

  // The fox-and-coffee buddy drawn behind every screen. The art is pre-drawn
  // into small PNG sheets (app/buddy/, made by tools/render-buddy.js) so the
  // device only copies pictures. enabled:false = plain data screens, no art.
  buddy: { enabled: true, frameMs: 130 },

  // Small surprises (party hats, Santa, boops, quips). enabled:false = none.
  // `birthday: "MM-DD"` goes in config.local.js, not here (public file).
  fun: { enabled: true },
  birthday: null,

  // Turn the screen dim at night (24h clock, London time).
  night: { from: "23:00", to: "06:30", dim: 0.25 },

  // Raw-key -> action map. The real codes the Car Thing sends are NOT known
  // until it's plugged in: open the Key Tester screen (hold Back, or add
  // ?screen=keys to the URL) and read them off the screen, then fix here.
  keys: {
    next: ["ArrowRight", "ArrowDown", "PageDown"],
    prev: ["ArrowLeft", "ArrowUp", "PageUp"],
    select: ["Enter", " "],
    back: ["Escape", "Backspace", "BrowserBack"],
    preset1: ["1"],
    preset2: ["2"],
    preset3: ["3"],
    preset4: ["4"],
    menu: ["m", "M", "ContextMenu"],
  },
  // Wheel events (the dial is expected to arrive as these) -- how many pixels
  // of scroll count as one "click" of the dial.
  wheelStep: 40,
};
