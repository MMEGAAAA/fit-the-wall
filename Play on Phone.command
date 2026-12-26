#!/bin/bash
# Double-click this file, then scan the code with your phone. Close this window to stop.
cd "$(dirname "$0")" || exit 1
exec python3 phone-server.py
