/*
 * Spotify now-playing. Phase 2: the live hookup needs a Spotify developer app
 * (see PLAN.md). Until then this shows "not set up yet" (live) or the mock.
 * Dial turn while on this screen = still changes screens; volume control is a
 * phase-2 idea (dial press toggles "volume mode").
 * The fox wears headphones only while music is actually playing.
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
      const art = h("div", { class: "sp-art" });
      const state = h("div", { class: "sp-state" });
      const title = h("div", { class: "sp-title clamp2" });
      const artist = h("div", { class: "sp-artist ell" });
      const barFill = h("div", { class: "sp-fill" });
      const times = h("div", { class: "sp-times" });
      const head = h("div", { class: "sp-head" }, art, state);
      root.append(h("div", { class: "col" }, h("div", { class: "sp" }, head, title, artist, h("div", { class: "sp-bar" }, barFill), times)));

      const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

      function idle(stateText, titleText, artistText) {
        art.style.display = "none";
        setText(state, stateText);
        state.className = "sp-state off";
        setText(title, titleText);
        setText(artist, artistText);
        barFill.style.width = "0";
        setText(times, "");
      }

      function render() {
        const v = CT.sources.spotify.value;
        if (!v) return idle("Spotify", "…", "");
        if (!v.setup) return idle("Spotify", "Not set up yet", "A phase-2 job, see carthing/PLAN.md");
        if (!v.title) return idle("Spotify", "Nothing playing", "");
        art.style.display = v.art ? "" : "none";
        // Only ever put an http(s) address in a CSS url(): the picture link comes from outside.
        art.style.backgroundImage = v.art && /^https?:\/\//.test(v.art) ? `url("${encodeURI(v.art)}")` : "";
        state.className = "sp-state" + (v.playing ? "" : " off");
        setText(state, v.playing ? "Playing on Spotify" : "Paused");
        setText(title, v.title);
        setText(artist, v.artist);
        barFill.style.width = `${Math.min(100, (100 * v.progress) / v.duration)}%`;
        setText(times, `${mmss(v.progress)} / ${mmss(v.duration)}`);
      }

      return {
        render,
        scene: () => {
          const v = CT.sources.spotify.value;
          return v && v.setup && v.title && v.playing ? "music-on" : "music-off";
        },
      };
    },
  });
})();
