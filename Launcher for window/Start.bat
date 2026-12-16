@echo off
rem One-click start on Windows: double-click this file.
rem It sets up Python the first time, starts server.py, and server.py opens the sketch in a new browser tab.
rem Close this window (or press Ctrl+C) to stop the server.

rem Work from the project folder (the folder above "Launcher for window"), wherever it was double-clicked from
cd /d "%~dp0.."

rem The Steam API key lives in .env (never in git). Without it everything works except scanning new players.
if not exist .env (
  echo No .env file: the network and matchmaker work, but scanning new players is turned off.
  echo To scan, copy .env.example to .env and put your Steam API key in it ^(https://steamcommunity.com/dev/apikey^).
)

rem First time only: make the project's own Python environment (.venv)
if not exist .venv\Scripts\python.exe (
  echo Setting up Python for the first time...
  python -m venv .venv || (echo Python 3 is not installed. Get it from https://www.python.org/downloads/ & pause & exit /b 1)
)

rem Install flask, requests and python-dotenv (does nothing if they are already installed)
.venv\Scripts\python -m pip install -q -r requirements.txt || (pause & exit /b 1)

rem Start the server. It opens the sketch in a new browser tab by itself.
.venv\Scripts\python server.py
pause
