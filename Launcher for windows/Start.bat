@echo off
rem One-click start on Windows: double-click this file.
rem It sets up Python the first time, starts server.py, and server.py opens the sketch in a new browser tab.
rem If Python isn't installed, it offers to install it (for your user only, no admin rights needed).
rem Close this window (or press Ctrl+C) to stop the server.

rem Work from the project folder (the folder above "Launcher for windows"), wherever it was double-clicked from
cd /d "%~dp0.."

rem The Steam API key lives in .env (never in git). Without it everything works except scanning new players.
if not exist .env (
  echo No .env file: the network and matchmaker work, but scanning new players is turned off.
  echo To scan, copy .env.example to .env and put your Steam API key in it ^(https://steamcommunity.com/dev/apikey^).
)

rem First time only: make the project's own Python environment (.venv). Already there? Skip ahead.
if exist .venv\Scripts\python.exe goto have_venv

rem Find Python on this computer. If there is none, offer to install it.
call :find_python
if not defined PY call :install_python
if not defined PY (
  echo.
  echo Python 3 is needed but could not be found or installed.
  echo Install it from https://www.python.org/downloads/ and tick "Add python.exe to PATH", then start this file again.
  pause
  exit /b 1
)

echo Setting up Python for the first time...
"%PY%" %PYARG% -m venv .venv || (echo Could not create .venv & pause & exit /b 1)

:have_venv
rem Install flask, requests and python-dotenv (does nothing if they are already installed)
.venv\Scripts\python -m pip install -q -r requirements.txt || (echo Could not install the requirements - is the internet on? & pause & exit /b 1)

rem Start the server. It opens the sketch in a new browser tab by itself.
.venv\Scripts\python server.py
pause
exit /b


rem ---- Helpers (called with "call :name") ----

rem Sets PY (the program) and PYARG (extra argument) to a working Python 3, or leaves PY empty.
rem We RUN each candidate instead of only checking it exists: on Windows, "python" can be a fake
rem shortcut that opens the Microsoft Store instead of running Python.
:find_python
set "PY="
set "PYARG="
py -3 -c "import sys" >nul 2>&1 && (set "PY=py" & set "PYARG=-3" & exit /b)
python -c "import sys" >nul 2>&1 && (set "PY=python" & exit /b)
rem Just installed? Then it isn't on the PATH of this window yet, so look where a per-user install puts it
for %%V in (313 314 312 311 310) do (
  if exist "%LOCALAPPDATA%\Programs\Python\Python%%V\python.exe" (
    set "PY=%LOCALAPPDATA%\Programs\Python\Python%%V\python.exe"
    exit /b
  )
)
exit /b

rem Asks first, then installs Python 3.13 for this user: with winget (built into Windows 10/11) if it is there,
rem otherwise with the official installer from python.org.
:install_python
echo.
echo Python 3 is not installed on this computer, and this program needs it.
choice /c YN /m "Install Python 3.13 now (for your user only; this accepts Python's license)"
if errorlevel 2 exit /b

where winget >nul 2>&1
if not errorlevel 1 (
  echo Installing Python with winget...
  winget install -e --id Python.Python.3.13 --scope user --accept-package-agreements --accept-source-agreements
  call :find_python
  if defined PY exit /b
)

echo Downloading the Python installer from python.org...
curl -L -o "%TEMP%\python-3.13-installer.exe" https://www.python.org/ftp/python/3.13.9/python-3.13.9-amd64.exe || exit /b
echo Installing Python (this takes a minute)...
"%TEMP%\python-3.13-installer.exe" /quiet InstallAllUsers=0 PrependPath=1 Include_launcher=1
del "%TEMP%\python-3.13-installer.exe" >nul 2>&1
call :find_python
exit /b
