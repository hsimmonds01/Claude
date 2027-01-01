#!/bin/sh
# Runs inside Claude sessions in the cloud (phone/web), called by the hooks in
# .claude/settings.json. Tells the Car Thing "working", "needs you" or "done".
#
# PRIVACY: this goes through ntfy.sh, which other people run. So it sends only a
# state word and a scrambled session number. Never add a project name, message,
# prompt or file name here.
#
# Does nothing on your own PC (the hub's own hooks cover that) or when
# CARTHING_TOPIC isn't set. Always exits 0: it must never hold Claude up.
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
topic="${CARTHING_TOPIC:-}"
case "$topic" in "" | *[!A-Za-z0-9_-]*) exit 0 ;; esac

input=$(cat 2>/dev/null)
state="$1"
if [ "$state" = "notification" ]; then
  # Same list as hub.py: only these mean Claude is stuck until you answer.
  kind=$(printf '%s' "$input" | sed -n 's/.*"notification_type"[ ]*:[ ]*"\([a-z_]*\)".*/\1/p' | head -n 1)
  case "$kind" in
    permission_prompt | elicitation_dialog | elicitation_url_dialog | agent_needs_input | quota_auto_resume_stale) state=needs_you ;;
    *) exit 0 ;;
  esac
fi
case "$state" in working | needs_you | done | end) ;; *) exit 0 ;; esac

session="${CLAUDE_CODE_REMOTE_SESSION_ID:-$(printf '%s' "$input" | sed -n 's/.*"session_id"[ ]*:[ ]*"\([^"]*\)".*/\1/p' | head -n 1)}"
# Mixed with the topic so the relay cannot link the number to a real session.
id=$(printf '%s' "$topic$session" | sha256sum 2>/dev/null | cut -c1-8)
[ "${#id}" = 8 ] || exit 0

# Only send changes (plus a sign of life every 10 minutes): tools run hundreds
# of times a day and the free relay allows about 250 messages.
mark="${TMPDIR:-/tmp}/carthing-$id"
now=$(date +%s)
last_state=""; last_time=0
[ -r "$mark" ] && read -r last_state last_time < "$mark"
case "$last_time" in "" | *[!0-9]*) last_time=0 ;; esac
if [ "$state" = "$last_state" ] && [ $((now - last_time)) -lt 600 ]; then exit 0; fi

# "Firebase: no" keeps ntfy from also passing it to Google.
if curl -fsS -m 5 -o /dev/null -H "Firebase: no" -H "Priority: min" \
  --data "{\"s\":\"$state\",\"id\":\"$id\"}" "${CARTHING_SERVER:-https://ntfy.sh}/$topic" 2>/dev/null; then
  printf '%s %s\n' "$state" "$now" > "$mark" 2>/dev/null
fi
exit 0
