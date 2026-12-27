#!/bin/bash
# IntiMed demo launcher (macOS). Double-click it. The first time, macOS blocks it because it came from the internet:
#   macOS 15+: System Settings → Privacy & Security → "Open Anyway"; macOS 13/14: right-click → Open.
# Ctrl-C, closing the window, or "Stop IntiMed Demo.command" stops it.
# Written for the bash 3.2 that ships with macOS: no associative arrays, mapfile, ${var,,} or [[ =~ ]].
set -u

pause_and_exit() { echo "$1"; read -r -p "Press Enter to close" _; exit "${2:-1}"; }

PACK="$(cd "$(dirname "$0")" && pwd)" || pause_and_exit "Cannot open the pack folder. If it is in Downloads or Desktop, allow Terminal to access it (System Settings → Privacy & Security → Files and Folders) or move the pack to your home folder."
cd "$PACK" || pause_and_exit "Cannot open $PACK."
[ -f "$PACK/app/intimed-platform.jar" ] || pause_and_exit "app/intimed-platform.jar is missing. Unzip the whole pack and start this launcher from inside the unzipped folder."

export INTIMED_HOME="${INTIMED_HOME:-$HOME/IntiMed-Demo-Data}"
{ mkdir -p "$INTIMED_HOME" && chmod 700 "$INTIMED_HOME"; } || pause_and_exit "Cannot create $INTIMED_HOME."
echo "IntiMed demo pack – data in $INTIMED_HOME"

# The pack was downloaded: clear the quarantine flag on the pack's own files so the bundled (Eclipse-signed) runtime and the
# other launchers start without further Gatekeeper prompts. com.apple.provenance (macOS 13+) cannot be removed and is harmless.
xattr -dr com.apple.quarantine "$PACK" 2>/dev/null || true

# Universal pack: one bundled JRE per architecture. uname -m reports x86_64 when Terminal runs under Rosetta on Apple silicon,
# so ask the hardware instead (hw.optional.arm64 is 1 on Apple silicon, missing on Intel).
if [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = "1" ]; then ARCH=aarch64; else ARCH=x64; fi
JAVA=""
for j in "$PACK/runtime/$ARCH"/*/Contents/Home/bin/java "$PACK"/runtime/*/Contents/Home/bin/java; do
  if [ -x "$j" ]; then JAVA="$j"; break; fi
done
if [ -z "$JAVA" ]; then
  # /usr/bin/java is a stub that opens an "install Java" dialog when no JDK exists: ask java_home for a real Java 21+.
  if JH="$(/usr/libexec/java_home -v 21+ 2>/dev/null)" && [ -x "$JH/bin/java" ]; then JAVA="$JH/bin/java"
  else pause_and_exit "No bundled runtime for this Mac ($ARCH) and no Java 21 installed. Use the pack for your Mac or install Temurin 21 (brew install --cask temurin@21)."; fi
fi
echo "Java runtime: $JAVA"

for p in 9443 8443 2575; do
  if lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then pause_and_exit "Port $p is in use – is the demo already running? (Stop IntiMed Demo.command)"; fi
done

# Master key in the login Keychain – never written to a file (SC-05)
if ! security find-generic-password -s intimed-demo -a master-key >/dev/null 2>&1; then
  KEY="$(openssl rand -base64 32)" || pause_and_exit "openssl failed to generate a master key."
  security add-generic-password -s intimed-demo -a master-key -w "$KEY" >/dev/null \
    || pause_and_exit "Could not store the master key in your login Keychain (is it locked? Open Keychain Access and unlock 'login')."
  unset KEY
  echo "Created a master key in your login Keychain (service intimed-demo)."
fi
INTIMED_MASTER_KEY="$(security find-generic-password -s intimed-demo -a master-key -w 2>/dev/null)"
[ -n "$INTIMED_MASTER_KEY" ] || pause_and_exit "Could not read the master key from your login Keychain (locked, or access denied)."
export INTIMED_MASTER_KEY

LOG="$INTIMED_HOME/intimed-demo.log"
PIDFILE="$INTIMED_HOME/intimed-demo.pid"
"$JAVA" -Xmx1g -jar "$PACK/app/intimed-platform.jar" --spring.profiles.active=demo > "$LOG" 2>&1 &
PID=$!; echo "$PID" > "$PIDFILE"
# A background job of a non-interactive shell ignores SIGINT, so Ctrl-C reaches Java only through this trap.
# HUP covers closing the Terminal window.
stop_demo() { echo; echo "Stopping IntiMed…"; kill "$PID" 2>/dev/null; wait "$PID" 2>/dev/null; rm -f "$PIDFILE"; exit 0; }
trap stop_demo INT TERM HUP

printf "Starting"
ready=0
for _ in $(seq 1 180); do
  if [ -f "$INTIMED_HOME/pki/root-ca.pem" ] && curl -s --max-time 2 --cacert "$INTIMED_HOME/pki/root-ca.pem" https://localhost:9443/api/public/info >/dev/null 2>&1; then ready=1; break; fi
  if ! kill -0 "$PID" 2>/dev/null; then echo; echo "IntiMed stopped unexpectedly – see $LOG"; tail -20 "$LOG"; rm -f "$PIDFILE"; pause_and_exit ""; fi
  printf "."; sleep 1
done
echo
if [ "$ready" != 1 ]; then
  echo "IntiMed did not answer on https://localhost:9443 within 3 minutes. It is still starting in the background – see $LOG."
  echo "Keep this window open and refresh the browser in a minute. Ctrl-C to stop."
  wait "$PID"; rm -f "$PIDFILE"; exit 0
fi
echo "IntiMed is running: https://localhost:9443   (device ingress mTLS :8443 · MLLP-TLS :2575)"

if ! security find-certificate -c "IntiMed Local Root CA" >/dev/null 2>&1; then
  read -r -t 30 -p "Trust the IntiMed demo root CA in your login keychain to avoid browser warnings? [y/N] " a || a=n
  case "${a:-n}" in
    [yY]*) security add-trusted-cert -r trustRoot -k "$HOME/Library/Keychains/login.keychain-db" "$INTIMED_HOME/pki/root-ca.pem" \
             && echo "Trusted (remove later in Keychain Access → 'IntiMed Local Root CA')." ;;
  esac
fi
open "https://localhost:9443"
echo "Sign in as admin.device / IntiMed-Demo-2026!  (demo authenticator shows the TOTP code). Guide: docs/IntiMed-Demo-Guide.html"
echo "The first start auto-provisions 20 template scenarios in the background (Demo control shows progress)."
echo "Keep this window open. Ctrl-C to stop."
wait "$PID"
rm -f "$PIDFILE"
