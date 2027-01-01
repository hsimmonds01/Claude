# Device bring-up (plug-in day)

Engineering checklist for getting our screens onto real Car Things. The
plain-language version is in `../README.md`. **Everything here is written
before the hardware arrived. Treat each step as a hypothesis to check.**

## 0. Before you start

- Use a **USB-C cable that carries data**. Many cheap ones only charge.
  Community guides say flashing works most reliably on a **USB-A to C cable
  in a USB 2.0 port** (often the rear ports on a desktop) and **not through a
  hub**. Use the original cable for flashing both devices.
- Windows needs a USB driver for the chip's flashing mode. The common route
  is Terbium's driver script (`irm https://driver.terbium.app/get | iex`,
  run in PowerShell). That runs someone else's script on your PC: read it
  first, or let Claude read it with you.

## 1. Pick the base OS (the "foundations")

We write the screens. The low-level Linux underneath is reused, because
rebuilding the boot chain gains nothing you'd see and risks the device.

| Option | Good | Bad | Verdict |
|---|---|---|---|
| **yocto-superbird** kiosk image (JoeyEamigh, MIT) | Modern mainline kernel with Bluetooth, dial and touch patches. USB-CDC-NCM networking works on Windows without extra drivers. A "kiosk" template made to be forked. The web app lives on a swappable partition | Has to be **built** (Docker + kas on Linux/WSL2, multi-GB download). I found no prebuilt kiosk image, but check the Releases page on the day | **First choice** |
| **nixos-superbird** (JoeyEamigh) | Lists Bluetooth PAN ("tetherless") and on-device web app hosting as features. Could build on GitHub's free arm64 runners (this repo is public) | The author now recommends yocto instead. Needs a credit screen (their licence asks for one) | Fallback |
| **superbird-debian-kiosk** (bishopdynamics) | Prebuilt download, flashes as-is | Old stock kernel, Debian 11. Its scripts now *require* a Raspberry Pi Zero 2 W host for networking. Bluetooth is "available, not used" | Only if the two above fail |

Not used: Nocturne (a finished product with its own UI; the iPhone route
needs their paid companion app) and DeskThing (needs the PC running all the
time).

## 2. Flash

1. Unplug the Car Thing. **Hold buttons 1 and 4** (top row, the two ends)
   and plug it in while still holding them. The screen stays black: that's
   burn mode (USB id `1b8e:c003`).
2. Flash the image zip with `flashthing-cli <zip>` or the Terbium web
   flasher. It takes about 5–10 minutes. If it fails, try another port
   first. (The older `superbird-tool` has `--slow_burn` / `--slower_burn`
   for flaky ports. I haven't confirmed whether flashthing has an equivalent.)
3. Unplug and plug back in normally. It should boot to the base image.

## 3. Get in

- yocto/nixos images: the device appears as a USB network adapter. Reach it
  with `ssh root@superbird-kiosk.local` (yocto dev image: empty root
  password) or `ssh root@172.16.42.2` (nixos).
- Note the **PC's** address on that link (`ipconfig` on Windows). That's
  the `hubUrl` for the desk device, e.g. `http://172.16.42.1:8765`.
- **Lock it down straight away** (the yocto dev image has an empty root
  password): add your SSH public key to `/root/.ssh/authorized_keys`, confirm
  you can log in with it, then disable password login (`PermitRootLogin
  prohibit-password` and `PasswordAuthentication no` in `sshd_config`) or set
  a strong root password. Do **not** turn on Windows Internet Connection
  Sharing for that USB link while the password is empty.

## 4. Put our screens on

1. Copy `carthing/app/` to the device's web app folder (yocto:
   `/opt/<vendor>/`, the bandaid bind-mount; nixos: `superbird.gui.webapp`).
2. Create `config.local.js` on the device with the private settings (see
   `config.local.example.js`).
3. Chromium kiosk flags we want: `--kiosk --disable-web-security
   --user-data-dir=/data/chromium`. Web security is off **only** because the
   page is our own local file and has to fetch TfL, ESPN and so on directly
   without a proxy.

## 5. Map the buttons

Open the Key Tester screen: hold Back for 1.5s, or load `?screen=keys`.
Press every button and turn the dial. Copy what it shows into `keys` in
`app/config.js`. Expected (unconfirmed): presets send `1`–`4`, the dial
sends wheel events, and the dial press sends `Enter`.

## 6. Bluetooth to the iPhone (home device)

`bt-tether.sh pair`, then `bt-tether.sh connect <MAC>`, then run
`bt-tether.sh keep` as a boot service. Unknowns to check, in order:

1. Does the kernel have `bnep` (Bluetooth networking)? Run `modprobe bnep`
   or check `/proc/config.gz`.
2. Does the iPhone offer NAP to a Linux client? Linux machines and Pis
   reportedly can join an iPhone hotspot over Bluetooth, but it's untested here.
3. Does the link come back by itself after the iPhone sleeps the hotspot?
   If not, the fallback is the Raspberry Pi Zero 2 W (see PLAN.md).

## 7. Desk device (Claude buddy)

USB to the PC, `profile: "desk"`, `hubUrl` and `hubToken` in
`config.local.js`. On the PC:

1. Make a token and save it in `hub/hub-token.txt` (see `../README.md`).
2. Start the hub on this PC **and** the USB link, never every network:
   `py -3 hub.py --host 127.0.0.1 --host 172.16.42.1` (use the address from
   §3). Both share one scoreboard: the PC's hooks use `127.0.0.1`, the Car
   Thing uses `172.16.42.1`. It refuses to start without the token. It also
   fails to start if the USB link isn't up yet, so plug the device in first.
3. Windows Firewall will ask about Python. Allow **Private** networks only,
   and check the USB link isn't classed as Public.
