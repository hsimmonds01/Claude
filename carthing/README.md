# Car Thing: home dashboard and Claude buddy

Turns old Spotify Car Things into two desk gadgets:

- **Home:** commute board, clock, Chelsea, Spotify and a focus timer. Turn the
  dial to flick between them. It jumps to the commute board by itself on
  commute mornings and evenings, and to Chelsea when a match is live.
- **Desk:** a Claude buddy. The whole room turns **red = needs you** (the fox
  holds up a "!" sign), the fox **types = working**, **celebrates = done**,
  and **rests = all quiet** (asleep in a nightcap at night). Press the dial
  to say "seen it".

## The buddy

A fox with a mug of coffee lives behind every screen and reacts to what is
going on:

| Screen | What the fox does |
|---|---|
| Commute | Holds an umbrella (with rain falling) only if rain is due in a commute window that hasn't finished yet. Otherwise it just sits. |
| Chelsea | Scarf on and arms up while a match is live. Calm otherwise. |
| Spotify | Headphones on only while music is playing. |
| Focus | Writes while a focus timer runs. When it ends, "Time for a coffee break": turn the dial for 1-30 minutes, press to start, Back to skip. |
| Clock | Says hello by day, sleeps at night. |
| Claude | Red room, typing, party, rest or sleep (see above). |

The art is drawn in code (`avatar-lab/studio.js`) but **pre-drawn into small
picture sheets** (`app/buddy/*.png`), because the Car Thing is far too weak to
draw it live. If you change the art, re-make the sheets:

1. Install Node.js, then in a terminal in the repo folder:
   `npm install playwright-core` (outside the repo is fine).
2. `node tools/render-buddy.js` (set `PW_CHANNEL=chrome` to use your own Chrome).
3. Commit the changed PNGs.

Open `avatar-lab/index.html` to browse the art. In `app/config.js`,
`buddy: { enabled: false }` turns the art off; the screens still work.

The design record and what's still unverified are in `PLAN.md`. The
technical plug-in-day steps are in `device/BRINGUP.md`.

![commute](docs/screens/commute.png)
![claude](docs/screens/claude-needs-you.png)

(Previews use made-up data. More in `docs/screens/`.)

## Fun extras

- **Chelsea score:** blue and white streamers, a big GOAL! and a very happy fox.
  Only for Chelsea's own goals. During a match the score is checked every 30s.
- **Boop:** press the dial (or tap) on the clock, or on the Claude screen when
  all is quiet. At night the fox just opens one eye.
- **Hats:** Santa hats and snow 1-26 December; party hats from 6pm on New Year's
  Eve, with fireworks at midnight. For your birthday, add `birthday: "MM-DD"` to
  `config.local.js` (never uploaded).
- **Also:** a hello to Friday at 5pm, a secret button code (1, 2, 3, 4 quickly),
  and dry remarks when Claude is quiet.

They never cover your information or interrupt "needs you". To switch the hats,
boops, code and remarks off, put `fun: { enabled: false }` in `config.local.js`.

![goal](docs/screens/chelsea-goal.png)

## Try it on your PC today (no Car Thing needed)

1. Install **Python 3** from the Microsoft Store (search "Python 3.12" or newer).
2. Download this repo. On GitHub: green **Code** button → **Download ZIP**.
   Unzip it somewhere.
3. Open `carthing\hub` and double-click **start-hub.bat**. A black window
   opens. Leave it open. It only listens on your own PC, so Windows should
   not ask about the firewall. If it does, click **Cancel** (don't allow).
4. In your browser, go to **http://localhost:8765/**. That's the real screen
   with live data.
   - Click on the page, then use the **← →** arrow keys as the dial,
     **Enter** as the dial press, and **1–4** as the preset buttons.
   - Add `&mock=1` to the end of the address to see made-up data instead.

## Make the Claude buddy react to Claude on your PC

Claude Code can run a small command when things happen: you send a prompt,
it uses a tool, it needs permission, it finishes. These are called "hooks".
We use them to tell the hub.

1. Open the file `%USERPROFILE%\.claude\settings.json` in Notepad. Paste
   `%USERPROFILE%\.claude` into File Explorer's address bar to find it.
   If the file doesn't exist, create it.
2. Copy the `"hooks": { ... }` part of `carthing\hub\claude-hooks.json` into
   it. If the file already has `"hooks"`, ask Claude to merge them rather
   than pasting twice.
3. Start a Claude Code session on the PC. With the hub running, open
   http://localhost:8765/app/index.html?proxy=1&profile=desk and watch it
   change as Claude works.

If the hub isn't running, the hooks just fail quietly and Claude carries on
as normal.

### Claude on your phone or the web

Those sessions run on Anthropic's computers and can't reach your PC directly, so
they leave a note on a relay service (ntfy.sh) and the hub picks it up. The note
holds **only** "working", "needs you", "done" or "ended", and a scrambled number.
No project names, messages or code. The channel name is long and random: treat it
like a password.

1. On your PC, double-click `hub\phone-setup.bat`. It copies one line.
2. Go to **claude.ai/code**, open the environment menu under the message box, and
   click the settings icon beside your environment.
3. Under **Environment variables**, paste the line.
4. Under **Network access**, keep **Limited** and add `ntfy.sh` to **Allowed domains**.
5. Save, then start a new session.

This works for sessions on this repo, because the hooks are in its
`.claude/settings.json`. Another repo needs that file and `carthing/cloud/notify.sh`.

## Connect Spotify

Needs Spotify Premium. The only permission it asks for is seeing what is playing
now. The login stays on your PC in `%USERPROFILE%\.carthing`, outside this repo.

1. Go to **developer.spotify.com/dashboard**, log in and click **Create app**.
2. Any name and description. For **Redirect URI** enter
   `http://127.0.0.1:8766/callback`. Tick **Web API**. Save.
3. Copy the **Client ID** from the app's page. (Never needed: the client secret.)
4. Double-click `hub\spotify-login.bat`, paste the Client ID, press Enter, then
   click **Agree** in the browser.

Spotify logs you out every 6 months: when the screen says "Log in again", repeat
step 4. To disconnect, remove the app at spotify.com/account/apps.

The hub only turns the buddy red for things that really wait for you:
permission prompts, questions, plans to approve. Other notifications (login
succeeded, "still waiting" nudges, background agent finished) are ignored.

What the hub learns from the hooks: only the session id, the **name of the
folder** Claude is working in, and Claude's permission-prompt text. It keeps
them in memory (nothing is saved to disk) and only your own PC can ask for
them. If you work in folders whose names are sensitive (client names, say),
turn the hooks off for those sessions or remove them from `settings.json`.

## How the hub is locked down

- Listens on `127.0.0.1` only. It refuses to listen on every network.
- No CORS headers, a Host-header check and JSON-only POSTs, so a website you
  visit can't read or poke it.
- Anything that isn't your own PC (the Car Thing) must send a secret token,
  and the hub won't start for a non-local address without one. Make a token
  with `python -c "import secrets; print(secrets.token_urlsafe(32))"`, put it
  in `hub/hub-token.txt` (git-ignored) and as `hubToken` in the device's
  `config.local.js`.
- Your private settings file can't be loaded by other websites, and the Spotify
  login is never sent to any screen.
- `/proxy` only reaches three listed hosts over https, ignores redirects, and
  caps cache and reply size.

## Your private settings

Copy `app/config.local.example.js` to `app/config.local.js` and fill in your
home bike dock, backup dock and tube stations. That file is **never uploaded** (it's
git-ignored), because this repo is public and those say where you live.

## Plug-in day (when you have the Car Things)

Bring: both Car Things, the **original cable**, and ideally a USB-A to USB-C
cable. Then start a Claude session and say "Car Thing plug-in day". Claude
follows `device/BRINGUP.md`. Roughly:

1. Hold **buttons 1 and 4** while plugging in. That puts it in flashing mode.
2. Flash the base system (about 10 minutes).
3. Press every button on the **Key Tester** screen so we learn its codes.
4. Copy the screens across, pair with your iPhone hotspot (home device), or
   point it at the hub (desk device).

## Files

| Path | What |
|---|---|
| `app/` | The screens (HTML/CSS/JS). `config.js` = public defaults |
| `hub/` | PC hub (`hub.py`), its tests, `start-hub.bat`, `claude-hooks.json` |
| `device/` | Plug-in day checklist and the Bluetooth tethering script (draft) |
| `app/buddy/` | The pre-drawn buddy picture sheets (made by `tools/render-buddy.js`) |
| `avatar-lab/` | The buddy's art code and a preview page |
| `tools/render-buddy.js` | Redraws the picture sheets |
| `tools/screenshots.js` | Renders every screen and checks layout, scenes and the dial/buttons logic |
| `docs/screens/` | Preview images (made-up data) |

Tests: `cd hub && python -m unittest test_hub test_connections`. Screens: start the hub,
then run `node tools/screenshots.js` (needs Playwright; see PLAN.md).
