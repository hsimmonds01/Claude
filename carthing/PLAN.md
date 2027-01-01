# Car Thing reuse: plan and design record

Two retired Spotify Car Things (hardware codename "superbird"), turned into:

1. **Home dashboard:** a commute board (bikes/docks, rain, Northern line) with
   a Chelsea corner, a desk clock, Chelsea, Spotify and a focus timer. It
   should run **without the PC**, ideally getting internet through the
   iPhone's Bluetooth hotspot.
2. **Desk "Claude buddy":** plugged into the PC. It shows when Claude Code is
   working, needs you, or is done.

Parked: a work version (Copilot, Teams, Outlook). It depends on what the
employer allows; revisit later.

## Hardware facts (research, 20 Dec 2026)

- Amlogic S905D2 chip, about 512MB RAM, 4GB storage (one source for the RAM
  figure). 4" 800×480 touchscreen. A dial (turn and press), 4 preset buttons
  on top, a back button.
- **No usable Wi-Fi.** The Debian-kiosk author says the hardware may support
  it, but the stock bootloader and kernel disable it. The original got its
  internet from the phone. Network options are USB (to a PC or a Pi) or
  Bluetooth (to a phone).
- Burn mode: hold buttons 1 and 4 while plugging in USB (`1b8e:c003`).
- Spotify switched the service off on 9 Dec 2024. The device itself is fine.

## Key decisions

| Decision | Why |
|---|---|
| Reuse the community **flasher and base OS**, write **everything visible** ourselves | The boot chain and kernel patches are months of specialist work. Redoing them risks bricking and changes nothing you'd see. The user asked for "our own one", which is the screens, behaviour and data |
| Screens are a **plain web page** (no framework, no build step) | Runs on any kiosk base OS, opens straight from disk, previews in a normal browser, easy to edit from a phone session |
| **The device fetches its own data** (TfL, Open-Meteo, ESPN) | So it runs standalone. The kiosk browser runs with web security off for our local page only. The PC hub's `/proxy` exists only for the browser preview |
| **PC hub** (`hub/hub.py`, Python stdlib) for Claude | Claude Code hooks can only talk to something on the PC. The buddy screen polls the hub over the USB network link |
| **Private settings in `config.local.js`** (git-ignored) | Public repo. Home dock, station and phone MAC say where the user lives |
| The buddy art is **pre-rendered into PNG sprite sheets** (`app/buddy/`) | Drawing a frame live in `studio.js` costs 20-45 ms on a fast PC and the Car Thing is much weaker. Sheets (16 frames each, 267x2560) turn every tick into one image copy, need no art code on the device, and are about 1.6 MB in total. Cost: re-run `tools/render-buddy.js` after any art change. At most 3 sheets stay decoded (about 2.7 MB each) to respect the ~512 MB RAM |
| Same app, two **profiles** (`home`, `desk`) | One codebase. Each device just has a different `config.local.js` |
| iPhone Bluetooth first, **Pi Zero 2 W fallback** | The user's preference: free, no new hardware. The Pi is the proven route if Bluetooth is flaky |

### Note on the Raspberry Pi the user found (20 Dec)

The Amazon listing was a **Raspberry Pi Pico 2 W**. That is a
*microcontroller*, not the same thing as the **Raspberry Pi Zero 2 W**. A
Pico can't run Linux, so it can't easily act as the Car Thing's internet
bridge (it would need custom USB-host networking firmware). If the Pi route
is ever needed, the right part is a **Zero 2 W** (plus a micro-USB to USB-C
data cable and a microSD card). Nothing needs buying yet.

## What's verified and what isn't

| Thing | Status |
|---|---|
| Screens render at 800×480, dial/keys/presets/focus logic | Tested: Playwright checks in `tools/screenshots.js` |
| Hub event handling, notification filtering, ack, staleness, static serving, proxy allowlist | Tested: `hub/test_hub.py` (42 tests) |
| Open-Meteo request and rain thresholds | Same API and thresholds as rain-alerter (production) |
| TfL BikePoint fields | Same fields as dock-alerter (production) |
| TfL BikePoint (incl. `NbStandardBikes`), `/Line/northern/Status`, `/Line/northern/Arrivals/{stop}?direction=` | **Checked live 20 Dec 2026** |
| ESPN schedule (results + `?fixture=true`), team id `363` = Chelsea, league `all` includes cups | **Checked live 20 Dec 2026.** Unofficial and undocumented, so it could change without notice |
| Claude Code hook payload fields (`session_id`, `cwd`, `hook_event_name`, `message`, `notification_type`, `tool_name`) | Confirmed from the current hooks docs. Only `permission_prompt`, `elicitation_dialog`, `elicitation_url_dialog`, `agent_needs_input` and `quota_auto_resume_stale` notifications mean needs-you; `AskUserQuestion` and `ExitPlanMode` are caught from `PreToolUse`. Tested in `hub/test_hub.py`. Still to check on the real machine: that the Claude desktop app's Code sessions read `~/.claude/settings.json` |
| Buddy scenes, umbrella rule, focus/break flow, layout (no text off screen or over the fox), art missing = screens still work | Tested: `tools/screenshots.js` (run on a PC with Chrome, not on the device) |
| Buddy speed on the real device | **Unknown.** Expected fine (one image copy per 130 ms) but nothing has run on hardware |
| Car Thing key codes, wheel axis | **Unknown until plugged in.** The Key Tester screen exists for this |
| Bluetooth PAN to iPhone | **Unknown.** See `device/BRINGUP.md` §6 |

## Phase plan

1. **Done now:** screens and mock data, PC hub and tests, hooks snippet,
   device bring-up notes, Bluetooth script draft.
2. **Plug-in day:** flash a base image, map the keys, copy the app across,
   Bluetooth tethering, desk device and hub.
3. **Cloud Claude sessions -> buddy. Built 1 Jan 2027.** Hooks in the repo's
   `.claude/settings.json` run `cloud/notify.sh`, which posts a state word and a
   scrambled id to a secret ntfy topic; `hub/cloud.py` listens. ntfy.sh is a public
   relay, so nothing meaningful is ever sent. Sent only when the state changes
   (free limit is about 250 messages a day). Not yet seen from a real phone session.
4. **Spotify. Built 1 Jan 2027.** `hub/spotify.py`: PKCE (no secret), one read-only
   scope, login kept in `~/.carthing` on the PC. So the song needs the PC hub: the
   home device cannot show it on its own yet. Needs Premium; login lasts 180 days.
   Playback control was left out on purpose (it needs a wider permission).
5. **Ideas backlog:**
   - an "are my alerters OK?" board (GitHub Actions status per workflow)
   - Daily Discovery headline
   - countdowns (next IMAX release, next match)
   - ticket-window alert takeover (from chelsea_tickets)
   - a night mode that's just the clock

## Credits

The bring-up relies on community work: bishopdynamics (superbird-tool,
debian kiosk), Thing Labs, JoeyEamigh (flashthing, yocto-superbird,
nixos-superbird), frederic (original Car Thing research). If we ship a
nixos-superbird based image, its licence asks for visible credit in the UI.
That's an About line on the Key Tester screen.
