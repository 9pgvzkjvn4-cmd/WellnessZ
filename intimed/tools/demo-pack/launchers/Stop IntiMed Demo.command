#!/bin/bash
# Stops the IntiMed demo started by "Start IntiMed Demo.command".
H="${INTIMED_HOME:-$HOME/IntiMed-Demo-Data}"
PIDFILE="$H/intimed-demo.pid"
PID="$(cat "$PIDFILE" 2>/dev/null)"
# Only signal the process if it is still the IntiMed JVM: a stale pid file may point at a reused pid.
if [ -n "$PID" ] && ps -p "$PID" -o command= 2>/dev/null | grep -q 'intimed-platform\.jar'; then
  kill "$PID"
  for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$PID" 2>/dev/null || break; sleep 1; done
  rm -f "$PIDFILE"; echo "IntiMed demo stopped."
else
  rm -f "$PIDFILE"; echo "IntiMed demo is not running."
fi
sleep 2
