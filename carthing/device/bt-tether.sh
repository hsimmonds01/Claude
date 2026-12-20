#!/bin/sh
# Connect the Car Thing to the internet through an iPhone's Personal Hotspot,
# over Bluetooth (the "PAN"/"NAP" profile). Runs ON THE DEVICE.
#
# STATUS: UNTESTED DRAFT. Written before the hardware arrived. It needs a base
# OS with BlueZ (bluetoothd + bluetoothctl), busctl (systemd) and a DHCP client
# (udhcpc or dhclient). Expect to adjust it on plug-in day -- see BRINGUP.md.
#
#   bt-tether.sh pair           one-off: pair with the phone (follow prompts)
#   bt-tether.sh connect MAC    connect once and get an IP address
#   bt-tether.sh keep MAC       loop forever, reconnecting when it drops
#                               (what the boot service runs)
#
# The phone's Bluetooth address (MAC) is private -- it lives in
# /data/thing/phone.mac on the device, never in the repo.

set -eu

pair() {
  echo "On the iPhone: Settings > Personal Hotspot > turn on 'Allow Others to Join',"
  echo "and keep that screen open. Then, in the prompt below, type:"
  echo "  power on / agent on / default-agent / scan on"
  echo "wait for your iPhone's name, then:  pair <MAC>   trust <MAC>   quit"
  echo "Confirm the code on the phone when asked."
  bluetoothctl
}

dev_path() {
  # 11:22:33:44:55:66 -> /org/bluez/hci0/dev_11_22_33_44_55_66
  echo "/org/bluez/hci0/dev_$(echo "$1" | tr ':' '_' | tr 'a-f' 'A-F')"
}

connect() {
  mac="$1"
  bluetoothctl power on >/dev/null
  # Ask BlueZ to open a network link using the phone as the access point.
  # Returns the new interface name (normally bnep0).
  iface=$(busctl call org.bluez "$(dev_path "$mac")" org.bluez.Network1 Connect s nap | awk -F'"' '{print $2}')
  [ -n "$iface" ] || { echo "no interface came up"; return 1; }
  echo "link up on $iface, asking the phone for an address..."
  if command -v udhcpc >/dev/null; then
    udhcpc -i "$iface" -q -n -t 5
  elif command -v dhclient >/dev/null; then
    dhclient -1 "$iface"
  else
    echo "no DHCP client found (need udhcpc or dhclient)"; return 1
  fi
}

online() {
  # Any interface named bnep* with an IPv4 address counts.
  ip -4 -o addr show 2>/dev/null | grep -q ' bnep'
}

keep() {
  mac="$1"
  while true; do
    if ! online; then
      # iPhones are reported to switch the hotspot off when it sits unused,
      # and it's unclear (until tested) whether a paired device asking again
      # is enough to wake it. Retrying every 30s covers the case where it is.
      connect "$mac" || true
    fi
    sleep 30
  done
}

case "${1:-}" in
  pair) pair ;;
  connect) connect "${2:?give the phone MAC}" ;;
  keep) keep "${2:-$(cat /data/thing/phone.mac 2>/dev/null)}" ;;
  *) sed -n '2,16p' "$0"; exit 1 ;;
esac
