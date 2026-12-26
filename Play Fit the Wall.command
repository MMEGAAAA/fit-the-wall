#!/bin/bash
# Double-click this file to play Fit the Wall. Close this window to stop the game server.
cd "$(dirname "$0")" || exit 1
PORT=8777
if ! curl -s "http://localhost:$PORT/" | grep -q "Fit the wall"; then
  python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
  SERVER_PID=$!
  trap 'kill $SERVER_PID 2>/dev/null' EXIT
  trap 'exit' HUP INT TERM
  sleep 1
fi
open "http://localhost:$PORT"
echo "Fit the Wall is open at http://localhost:$PORT"
echo "Close this window when you are done playing."
[ -n "$SERVER_PID" ] && wait "$SERVER_PID"
