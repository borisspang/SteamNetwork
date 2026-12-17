# Steam Network Recommender

A friend network of Steam players, drawn in p5.js. Each player is a dot coloured by the game genre they stand out in, and each line is a friendship. The **Matchmaker** gives two players a match score based on the genres they share. Type only your own name and it finds your **dream duo**: the player in the network you match best with.

## Before you start: two things you need

### 1. `network.json` (required)

The network is **not** included in this repository, because it contains real Steam players' data. Get the `network.json` file separately and put it in the **main project folder**, the one with `server.py` in it:

```
SteamNetworkRecommender/
├── network.json      ← put it here
├── server.py
├── fetch.py
├── ...
```

**Without `network.json` the network will not show up** and the matchmaker has nobody to compare.

### 2. A Steam API key (optional, only for scanning)

Viewing the network and using the matchmaker work **without** a key. Only **scanning new players** needs one. Without a key, the scan field shows a message and nothing is scanned.

To turn scanning on:
1. Get a free key at https://steamcommunity.com/dev/apikey
2. Copy `.env.example` to a new file called `.env` in the main project folder.
3. Replace `your_steam_api_key_here` with your key.

`.env` is never uploaded to git, so your key stays private.

## Start the program (one click)

| | |
|---|---|
| **Mac** | Double-click `Launcher for mac/Start.command` |
| **Windows** | Double-click `Launcher for windows/Start.bat` |

The launcher starts the server and opens the sketch in a **new browser tab** (http://localhost:8080/visualisation/). The first start takes a little longer, because it sets up Python and installs what the project needs (Flask, requests, python-dotenv).

### No Python? It gets installed

- **Windows:** if Python 3 isn't installed, the launcher asks *"Install Python 3.13 now?"*. Press **Y** and it installs Python for your user only (no admin rights needed), using **winget** (built into Windows 10/11), or the official installer from python.org if winget isn't available.
- **Mac:** if Python 3 isn't installed, macOS opens its own window to install the **Command Line Developer Tools**, which include Python. Click **Install**, wait until it's finished, then double-click `Start.command` again.

### Mac: "Start.command" can't be opened / "unidentified developer"

If you downloaded the project as a ZIP, macOS marks every file as "downloaded from the internet" and blocks `Start.command`, because it isn't signed by an Apple-registered developer. Use **one** of these fixes. You only need to do it once.

**A. Clone with git instead of downloading the ZIP.** Files from `git clone` aren't marked, so there's no warning:

```
git clone https://github.com/borisspang/SteamNetwork.git
```

**B. Allow it in System Settings** (macOS 15 Sequoia and newer):
1. Double-click `Start.command` and close the warning.
2. Open **System Settings → Privacy & Security** and scroll down.
3. Click **Open Anyway** next to "Start.command was blocked", enter your password, then click **Open**.

On macOS 14 and older you can instead **right-click** `Start.command` → **Open** → **Open**. (This shortcut no longer works on macOS 15 and newer.)

**C. Remove the mark with Terminal.** Open Terminal in the main project folder and run:

```
xattr -dr com.apple.quarantine .
```

Double-clicking works after that.

**D. Start it with `bash` if the mark can't be removed.** If none of the fixes above work (for example, `xattr` gives an error or you aren't allowed to change the settings), let Terminal run the launcher instead of double-clicking it. `bash` reads the file as a list of commands instead of opening it as an app, so macOS doesn't block it. Open Terminal and run:

```
bash "filepath"
```

Replace `filepath` with the path to `Start.command`. The easiest way to get it: type `bash ` (with a space), then drag `Start.command` from Finder into the Terminal window, and press Enter. If Terminal is already open in the main project folder, this works too:

```
bash "Launcher for mac/Start.command"
```

Keep the quotes: the folder name has spaces in it, and without quotes Terminal would read it as three separate words. You need to start it this way every time, because the file stays marked.

## Stop the program

Closing the browser tab does **not** stop the server. To stop it, click the Terminal window (Mac) or the black command window (Windows) that the launcher opened, and press **Ctrl+C** or just close the window. Then close the browser tab.

Stopping during a scan is safe: every player and every game's tags are saved as soon as they are fetched.

## Using it

- **Network:** players move into place by themselves, and friends pull together. The legend in the top right shows which colour is which genre. Press **R** to reload the network.
- **Scan** (needs an API key): type a 17-digit Steam ID in the top left and press **Scan**. The player and their friends are added, and they appear in the network as their game tags arrive (about one game per second).
- **Matchmaker:** click **Matchmaker** at the top, type two user names and press **get steamy**. Leave the second name empty to find your dream duo.

## Needs an internet connection

The sketch loads p5.js and its fonts from the internet. Scanning uses the Steam and SteamSpy APIs.

## Project files

| File | What it does |
|---|---|
| `fetch.py` | Collects data from Steam and SteamSpy, turns games into genres, and works out the match score |
| `tag_rules.py` | Which tags are ignored or merged. You can edit it while the server runs: refresh the page to see the result. |
| `server.py` | A small local web server between the browser and Python |
| `visualisation/sketch.js` | The p5.js network |
| `visualisation/matchmaker.js` | The matchmaker screen and the Network / Matchmaker toggle |
| `tag_cache.json` | Tags already fetched from SteamSpy, so no game is fetched twice |
| `network.json` | The players and friendships (not in git, see above) |

## Start it by hand (optional)

From the main project folder:

```
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt     # Windows: .venv\Scripts\python ...
.venv/bin/python server.py                               # Windows: .venv\Scripts\python server.py
```

## Use of AI

AI (Claude Code) has been used to support the development of code throughout the project. All decisions have always been made independently by us: what to build, how genres and match scores are worked out, which tag rules to use, and which suggestions to keep or reject.
