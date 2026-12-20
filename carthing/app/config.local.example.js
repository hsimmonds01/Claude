/*
 * Private settings. Copy this file to `config.local.js` (same folder) and
 * fill it in. `config.local.js` is git-ignored: it never goes to GitHub.
 *
 * Anything set here overrides config.js.
 */
window.CT_LOCAL = {
  // "home" for the dashboard device, "desk" for the Claude buddy.
  // profile: "desk",

  // Your home-end bike dock (TfL id + a short label). Find the id on
  // https://api.tfl.gov.uk/BikePoint?query=<street name>
  // homeDock: { id: "BikePoints_XXX", label: "Home" },

  // Northern line departures from your station.
  // tube: { line: "northern", stationId: "940GZZLUXXX", stationLabel: "My stn", direction: "outbound" },

  // Spotify developer app client id (see PLAN.md, "Spotify").
  // spotify: { clientId: "..." },

  // Where the PC hub is, as seen from the device over USB.
  // hubUrl: "http://172.16.42.1:8765",
};
