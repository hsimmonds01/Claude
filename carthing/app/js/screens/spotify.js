/*
 * Spotify now-playing. Phase 2: the live hookup needs a Spotify developer app
 * (see PLAN.md). Until then this shows "not set up yet" (live) or the mock.
 * Dial turn while on this screen = still changes screens; volume control is a
 * phase-2 idea (dial press toggles "volume mode").
 */
(function () {
  "use strict";
  const CT = window.CT;
  const { h, setText } = CT;

  CT.defineScreen({
    id: "spotify",
    title: "Spotify",
    sources: ["spotify"],
    mount(root) {
      const art = h("div", { class: "sp-art" }, "♫");
      const title = h("div", { class: "sp-title" });
      const artist = h("div", { class: "sp-artist" });
      const barFill = h("div", { class: "sp-fill" });
      const times = h("div", { class: "sp-times muted" });
      root.append(h("div", { class: "spotify" }, art, h("div", { class: "sp-info" }, title, artist, h("div", { class: "sp-bar" }, barFill), times)));

      const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

      function render() {
        const v = CT.sources.spotify.value;
        if (!v) return;
        if (!v.setup) {
          setText(title, "Not set up yet");
          setText(artist, "Spotify is a phase-2 job — see carthing/PLAN.md");
          barFill.style.width = "0";
          setText(times, "");
          return;
        }
        if (!v.title) { setText(title, "Nothing playing"); setText(artist, ""); return; }
        setText(title, v.title);
        setText(artist, v.artist);
        art.style.backgroundImage = v.art ? `url("${v.art}")` : "";
        barFill.style.width = `${(100 * v.progress) / v.duration}%`;
        setText(times, `${mmss(v.progress)} / ${mmss(v.duration)}${v.playing ? "" : "  · paused"}`);
      }
      return { render };
    },
  });
})();
