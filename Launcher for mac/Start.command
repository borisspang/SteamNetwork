#!/bin/bash
# One-click start on macOS: double-click this file in Finder.
# It sets up Python the first time, starts server.py, and server.py opens the sketch in a new browser tab.
# Close the Terminal window (or press Ctrl+C) to stop the server.

# Work from the project folder (the folder above "Launcher for mac"), wherever it was double-clicked from
cd "$(dirname "$0")/.." || exit 1
URL="http://localhost:8080/visualisation/"

# Already running? Then just open a new tab instead of starting a second server
if curl -s -o /dev/null "$URL"; then
  echo "The server is already running - opening the sketch."
  open "$URL"
  exit 0
fi

# The Steam API key lives in .env (never in git). Without it everything works except scanning new players.
if [ ! -f .env ]; then
  echo "No .env file: the network and matchmaker work, but scanning new players is turned off."
  echo "To scan, copy .env.example to .env and put your Steam API key in it (https://steamcommunity.com/dev/apikey)."
fi

# Is Python 3 really installed? Every Mac has a "python3" placeholder: if Python is missing, running it
# makes macOS open its own window to install the Command Line Developer Tools (which include Python).
# Only needed the first time, before .venv exists.
if [ ! -x .venv/bin/python ] && ! python3 -c "import sys" >/dev/null 2>&1; then
  echo "Python 3 is not installed yet."
  echo "If macOS opened a window to install the \"Command Line Developer Tools\", click Install,"
  echo "wait until it has finished, and then double-click Start.command again."
  echo "(No window? Install Python from https://www.python.org/downloads/ instead.)"
  read -r -p "Press Enter to close..."
  exit 1
fi

# First time only: make the project's own Python environment (.venv)
if [ ! -x .venv/bin/python ]; then
  echo "Setting up Python for the first time..."
  python3 -m venv .venv || { read -r -p "Could not create .venv. Press Enter to close..."; exit 1; }
fi

# Install flask, requests and python-dotenv (does nothing if they are already installed)
.venv/bin/python -m pip install -q -r requirements.txt || { read -r -p "Could not install the requirements. Press Enter to close..."; exit 1; }

# Start the server. It opens the sketch in a new browser tab by itself.
.venv/bin/python server.py
read -r -p "The server stopped. Press Enter to close..."
