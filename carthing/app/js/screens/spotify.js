/*
 * Spotify now-playing. The song comes from the PC hub, which keeps the login
 * (hub/spotify.py); this screen never sees it.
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
        if (!v) return CT.sources.spotify.error ? idle("Spotify", "Hub offline", "Start the hub on your PC") : idle("Spotify", "…", "");
        if (!v.setup) return idle("Spotify", "Not set up yet", "Run spotify-login on your PC");
        if (v.relogin) return idle("Spotify", "Log in again", "Run spotify-login on your PC");
        if (v.waiting) return idle("Spotify", "Can't reach Spotify", "Trying again shortly");
        if (!v.title) return idle("Spotify", "Nothing playing", "");
        art.style.display = v.art ? "" : "none";
        // Only ever put an http(s) address in a CSS url(): the picture link comes from outside.
        art.style.backgroundImage = v.art && /^https?:\/\//.test(v.art) ? `url("${encodeURI(v.art)}")` : "";
        state.className = "sp-state" + (v.playing ? "" : " off");
        setText(state, v.playing ? "Playing on Spotify" : "Paused");
        setText(title, v.title);
        setText(artist, v.artist);
        paintProgress();
      }

      // Runs every second, so the bar glides between the 5 s updates.
      function paintProgress() {
        const v = CT.sources.spotify.value;
        if (!v || !v.title) return;
        const at = Math.min(v.duration, v.progress + (v.playing ? Date.now() - CT.sources.spotify.updated : 0));
        barFill.style.width = v.duration ? `${(100 * at) / v.duration}%` : "0";
        setText(times, v.duration ? `${mmss(at)} / ${mmss(v.duration)}` : "");
      }

      return {
        render,
        tick: paintProgress,
        scene: () => {
          const v = CT.sources.spotify.value;
          return v && v.setup && v.title && v.playing ? "music-on" : "music-off";
        },
      };
    },
  });
})();
