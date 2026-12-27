#!/bin/bash
# Deletes the IntiMed demo data folder and the Keychain master key. Stop the demo first.
H="${INTIMED_HOME:-$HOME/IntiMed-Demo-Data}"
case "$H" in
  ""|"/"|"$HOME"|"$HOME/") echo "Refusing to delete '$H' (INTIMED_HOME must point at the demo data folder)."; read -r -p "Press Enter to close" _; exit 1 ;;
esac
if [ -f "$H/intimed-demo.pid" ] && kill -0 "$(cat "$H/intimed-demo.pid")" 2>/dev/null; then
  echo "The demo is still running. Stop it first (Stop IntiMed Demo.command)."; read -r -p "Press Enter to close" _; exit 1
fi
read -r -p "Delete all IntiMed demo data in $H (database, PKI, evidence)? [y/N] " a
case "$a" in
  [yY]*)
    rm -rf "$H"
    security delete-generic-password -s intimed-demo -a master-key >/dev/null 2>&1
    echo "Demo data and Keychain master key removed."
    if security find-certificate -c "IntiMed Local Root CA" >/dev/null 2>&1; then
      echo "The trusted 'IntiMed Local Root CA' is still in your login keychain; remove it in Keychain Access if you no longer need it."
    fi ;;
  *) echo "Nothing deleted." ;;
esac
sleep 2
