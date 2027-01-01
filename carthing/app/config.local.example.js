/*
 * Private settings. Copy this file to `config.local.js` (same folder) and
 * fill it in. `config.local.js` is git-ignored: it never goes to GitHub.
 *
 * Anything set here overrides config.js.
 */
window.CT_LOCAL = {
  // "home" for the dashboard device, "desk" for the Claude buddy.
  // profile: "desk",

  // Your birthday as "MM-DD" (e.g. "03-14"): party hats and confetti that day.
  // birthday: "MM-DD",

  // Your home-end bike dock (TfL id + a short label). Find the id on
  // https://api.tfl.gov.uk/BikePoint?query=<street name>
  // homeDock: { id: "BikePoints_XXX", label: "Home" },

  // Where you go when the work dock is full (or has no bikes).
  // backupDock: { id: "BikePoints_XXX", label: "Backup" },

  // Northern line: one or more stations, next three trains each.
  // On the Northern line, outbound = northbound, inbound = southbound.
  // tube: { stations: [{ id: "940GZZLUXXX", label: "My stn" }], direction: "outbound" },
  // Or a single station, which also shows where each train is going:
  // tube: { line: "northern", stationId: "940GZZLUXXX", stationLabel: "My stn", direction: "outbound" },

  // Spotify developer app client id (see PLAN.md, "Spotify").
  // spotify: { clientId: "..." },

  // Where the PC hub is, as seen from the device over USB.
  // hubUrl: "http://172.16.42.1:8765",

  // Shared secret for the hub. Only needed on the device (the PC browser
  // preview doesn't use one). Must match CARTHING_TOKEN / hub/hub-token.txt on
  // the PC. Make one with:  python -c "import secrets; print(secrets.token_urlsafe(32))"
  // hubToken: "...",
};
