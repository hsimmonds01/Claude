/*
 * Key Tester -- the plug-in-day screen. Press every button and turn the dial;
 * this lists exactly what the browser received and which action it mapped to.
 * Anything showing "(unmapped)" needs adding to `keys` in config.js.
 * Open it by holding Back for 1.5s, or with ?screen=keys. Back leaves.
 */
(function () {
  "use strict";
  const CT = window.CT;
  const { h } = CT;

  CT.defineScreen({
    id: "keys",
    title: "Key tester",
    sources: [],
    mount(root) {
      const list = h("div", { class: "keys-list" });
      root.append(
        h("div", { class: "keys" },
          h("div", { class: "keys-help" }, "Press each button, turn and press the dial, tap and swipe. Hold Back to leave."),
          list),
      );
      const map = {};
      for (const [action, keys] of Object.entries(CT.config.keys)) keys.forEach((k) => (map[k] = action));

      function render() {
        list.replaceChildren(...CT.rawLog.map((r) => {
          let desc, action;
          if (r.kind === "wheel") { desc = `wheel dx=${r.dx} dy=${r.dy} mode=${r.mode}`; action = "next/prev"; }
          else if (r.kind === "touch") { desc = `touch dx=${r.dx} dy=${r.dy}`; action = "swipe/tap"; }
          else { desc = `${r.kind} key="${r.key}" code="${r.code}" keyCode=${r.keyCode}`; action = map[r.key] || map[r.code] || "(unmapped)"; }
          return h("div", { class: "keys-row" + (action === "(unmapped)" ? " unmapped" : "") }, h("span", {}, desc), h("b", {}, action));
        }));
      }
      return {
        render,
        // Swallow everything (so testing a button never navigates away),
        // except the long-press of Back, which main.js turns into "leave".
        action(a) { return a !== "keytester"; },
      };
    },
  });
})();
