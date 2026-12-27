#!/bin/bash
# Runs the security test kit against the running demo and opens the report.
PACK="$(cd "$(dirname "$0")" && pwd)" || { echo "Cannot open the pack folder."; read -r -p "Press Enter to close" _; exit 1; }
export INTIMED_HOME="${INTIMED_HOME:-$HOME/IntiMed-Demo-Data}"
# /usr/bin/python3 on a fresh Mac is a stub that pops the Command Line Tools installer: check before the kit calls it.
if [ "$(command -v python3)" = "/usr/bin/python3" ] && ! xcode-select -p >/dev/null 2>&1; then
  echo "The security test kit needs Python 3. Install the Command Line Tools (xcode-select --install) or Python from python.org, then run this again."
  read -r -p "Press Enter to close" _; exit 1
fi
command -v python3 >/dev/null 2>&1 || { echo "The security test kit needs Python 3 (python.org or brew install python)."; read -r -p "Press Enter to close" _; exit 1; }
cd "$PACK/security-test-kit" || { echo "security-test-kit folder missing."; read -r -p "Press Enter to close" _; exit 1; }
bash ./run-kit.sh
echo; echo "Report: $PACK/security-test-kit/results/REPORT.md"
[ -f results/REPORT.md ] && open "$PACK/security-test-kit/results/REPORT.md" 2>/dev/null
read -r -p "Press Enter to close" _
