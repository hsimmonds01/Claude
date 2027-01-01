/*
 * Shared plumbing: settings, time helpers, fetching, small DOM helpers.
 * Plain scripts (no modules, no build step) so the page also works when it is
 * opened straight from disk and on whatever browser the device ends up with.
 */
(function () {
  "use strict";

  const params = new URLSearchParams(location.search);

  function deepMerge(base, extra) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    for (const [k, v] of Object.entries(extra || {})) {
      if (v && typeof v === "object" && !Array.isArray(v) && base && typeof base[k] === "object" && base[k] !== null && !Array.isArray(base[k])) {
        out[k] = deepMerge(base[k], v);
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  const config = deepMerge(window.CT_CONFIG || {}, window.CT_LOCAL || {});
  if (params.get("profile")) config.profile = params.get("profile");
  // No ?hub= override on purpose: a crafted link could point the page at
  // someone else's server. hubUrl comes only from config files.
  if (params.get("proxy") === "1") config.useProxy = true;

  const CT = (window.CT = {
    config,
    params,
    mock: params.get("mock") === "1",
    screens: {},          // registered screen definitions, by id
    sources: {},          // registered data sources, by id
  });

  // ---- time ---------------------------------------------------------------

  // Everything is shown in London time, whatever the device clock zone is.
  const TZ = "Europe/London";
  const partsFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, hour12: false, weekday: "short", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  // Fake clock for previews: ?now=2026-12-21T08:10
  let clockOffset = 0;
  if (params.get("now")) {
    const want = new Date(params.get("now"));
    if (!isNaN(want)) clockOffset = want.getTime() - Date.now();
  }
  CT.now = () => new Date(Date.now() + clockOffset);

  CT.london = function (date) {
    const p = {};
    for (const { type, value } of partsFmt.formatToParts(date || CT.now())) p[type] = value;
    const hour = Number(p.hour) % 24;
    return {
      year: Number(p.year), month: Number(p.month), day: Number(p.day),
      hour, minute: Number(p.minute), second: Number(p.second),
      weekday: WEEKDAYS[p.weekday], minutes: hour * 60 + Number(p.minute),
      ymd: `${p.year}-${p.month}-${p.day}`,
    };
  };

  CT.toMinutes = (hhmm) => {
    const [h, m] = String(hhmm).split(":").map(Number);
    return h * 60 + (m || 0);
  };

  // Is London-time minute-of-day `mins` inside ["HH:MM","HH:MM"]? Handles
  // ranges that wrap past midnight.
  CT.inRange = (mins, range) => {
    const a = CT.toMinutes(range[0]), b = CT.toMinutes(range[1]);
    return a <= b ? mins >= a && mins < b : mins >= a || mins < b;
  };

  // Night = inside cfg.night (also used for the dimmer and the sleeping buddy,
  // so the three can never disagree).
  CT.isNight = (date) => CT.inRange(CT.london(date || CT.now()).minutes, [config.night.from, config.night.to]);

  CT.fmtTime = (date) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(date);

  CT.fmtDay = (date, opts) =>
    new Intl.DateTimeFormat("en-GB", Object.assign({ timeZone: TZ, weekday: "short", day: "numeric", month: "short" }, opts || {})).format(date);

  CT.ago = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return `${s}s`;
    if (s < 3600) return `${Math.round(s / 60)}m`;
    return `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`;
  };

  // ---- fetching -----------------------------------------------------------

  CT.hub = (path) => (config.hubUrl || "").replace(/\/$/, "") + path;

  // GET JSON with a timeout. With useProxy on, outside URLs go through the
  // hub's /proxy endpoint (the hub only forwards to an allowlist of hosts).
  CT.fetchJSON = async function (url, opts) {
    opts = opts || {};
    const outside = /^https?:\/\//.test(url) && !(config.hubUrl && url.startsWith(config.hubUrl));
    const target = outside && config.useProxy ? CT.hub("/proxy?url=" + encodeURIComponent(url)) : url;
    // The hub token goes ONLY to the hub, never to TfL/ESPN/etc.
    const toHub = !outside || config.useProxy;
    const headers = Object.assign({}, opts.headers, toHub && config.hubToken ? { "X-CT-Token": config.hubToken } : {});
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeout || 12000);
    try {
      const res = await fetch(target, {
        method: opts.method || "GET",
        headers,
        body: opts.body,
        signal: ctrl.signal,
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      return text ? JSON.parse(text) : null;
    } finally {
      clearTimeout(timer);
    }
  };

  // ---- data sources -------------------------------------------------------
  //
  // A source fetches something on a timer and keeps the last good value, so a
  // dropped connection shows slightly stale data (with its age) instead of a
  // blank screen.

  CT.defineSource = function (id, { every, load, mock }) {
    const src = { id, every, load, mock, value: null, error: null, updated: 0, timer: null, listeners: [] };
    src.refresh = async function () {
      try {
        const before = src.value;
        src.value = CT.mock && mock ? await mock() : await load();
        src.error = null;
        if (src.value !== before) src.updated = Date.now(); // same object back = nothing new was fetched
      } catch (err) {
        src.error = String(err && err.message ? err.message : err);
        console.warn(`[${id}]`, src.error);
      }
      src.listeners.forEach((fn) => fn(src));
    };
    src.start = function () {
      if (src.timer) return;
      src.refresh();
      const secs = typeof every === "function" ? every() : every;
      src.timer = setInterval(src.refresh, Math.max(1, secs) * 1000);
    };
    src.stop = function () { clearInterval(src.timer); src.timer = null; };
    src.on = (fn) => src.listeners.push(fn);
    CT.sources[id] = src;
    return src;
  };

  // ---- DOM helpers --------------------------------------------------------

  CT.h = function (tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") el.className = v;
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  };

  // Text-only setter so data from outside never becomes HTML.
  CT.setText = (el, text) => { if (el.textContent !== String(text)) el.textContent = String(text); };

  CT.defineScreen = function (def) {
    CT.screens[def.id] = def;
    return def;
  };
})();
