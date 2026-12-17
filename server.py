# server.py - a small local web server between the p5 sketch and fetch.py.
#
# Why it exists: p5 runs in the browser, and the browser can't call the Steam API (the API key
# would be visible to anyone, and Steam blocks requests from web pages). So p5 asks THIS server,
# and the server does the work with the functions in fetch.py.
#
# Sections, one job each:
#   1) SETUP   - the Flask app and the address it runs on
#   2) FILES   - which files the browser may open
#   3) DATA    - the network and match answers p5 asks for
#   4) START   - starting the server and opening the browser
#
# Start it from the project folder with:  .venv/bin/python server.py
# (the launchers in "Launcher for mac" / "Launcher for windows" do this for you)

import os
import re
import threading
import webbrowser
from flask import Flask, jsonify, redirect, request, send_from_directory

import fetch


# ======================================================================
# 1) SETUP
# ======================================================================

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = 8080
URL = f"http://localhost:{PORT}/visualisation/"

# static_folder=None turns off Flask's automatic file serving. Otherwise any file in the project
# could be opened from the browser, including .env with the API key. Section 2 decides instead.
app = Flask(__name__, static_folder=None)


# ======================================================================
# 2) FILES - what the browser may open
# ======================================================================
# Only the visualisation folder is served, so private files (.env, network.json as a raw file,
# tag_cache.json) can never be downloaded through the browser.
# @app.route(...) means: when the browser asks for this address, run the function below.

# http://localhost:8080/ has nothing on it, so send people on to the sketch instead of an error page
@app.route("/")
def home():
    return redirect("/visualisation/")


@app.route("/visualisation/")
@app.route("/visualisation/<path:filename>")
def visualisation(filename="index.html"):
    # send_from_directory refuses paths like "../.env" that try to climb out of the folder
    return send_from_directory(os.path.join(ROOT, "visualisation"), filename)


# ======================================================================
# 3) DATA - answers for p5
# ======================================================================
# Each route checks the input and hands the real work to fetch.py. Wrong input gets status 400
# ("bad request") with an error text, which p5 shows to the user instead of failing silently.

# The network with every player's colour genre, worked out with the newest tag_rules.py.
# So: edit tag_rules.py, refresh the page, and the colours change, without restarting anything.
@app.route("/network.json")
def network_file():
    response = jsonify(fetch.network_with_genres())
    # Without this the browser may reuse an old copy, and a scan would never seem to grow the network
    response.headers["Cache-Control"] = "no-store"
    return response


# /scan?steamid=7656... adds the player and their friends, and answers when the scan is done.
@app.route("/scan")
def scan():
    steam_id = request.args.get("steamid", "").strip()

    # Scanning is the only thing that needs Steam. Say what's missing instead of crashing,
    # because the network and the matchmaker still work without a key.
    if not fetch.STEAM_API_KEY:
        return jsonify(error="Scanning needs a Steam API key: put one in .env (see .env.example)"), 400

    # A Steam ID is always 17 digits. Checking it here means we never waste API calls on a typo.
    if not re.fullmatch(r"\d{17}", steam_id):
        return jsonify(error="A Steam ID must be 17 digits"), 400

    network = fetch.scan(steam_id)
    return jsonify(players=len(network["nodes"]), friendships=len(network["edges"]),
                   tags_waiting=fetch.tags_waiting())


# /match?player1=orb&player2=someone gives the pair's match score (0-100) and the genres they share most.
# Without player2 it first finds player1's dream duo, then scores that pair like any other match,
# so p5 gets the same kind of answer either way.
@app.route("/match")
def match():
    name1 = request.args.get("player1", "")
    name2 = request.args.get("player2", "")
    if name2 == "":
        name2 = fetch.find_dream_duo(name1)
        if name2 is None:
            return jsonify(error=f"Nobody called '{name1}' in the network"), 400
    result = fetch.match_players(name1, name2)
    if "error" in result:
        return jsonify(result), 400
    return jsonify(result)


# ======================================================================
# 4) START
# ======================================================================
# Only runs when server.py is started directly, not when another file imports it.
if __name__ == "__main__":
    # Fetch game tags in the background, so a scan doesn't wait 1 second per new game
    fetch.start_tag_worker()
    # Wait 1 second before opening the browser, so the server below is already answering
    threading.Timer(1, lambda: webbrowser.open_new_tab(URL)).start()
    print("The sketch is at", URL, "- close this window (or press Ctrl+C) to stop the server")
    # threaded=True: p5 can load network.json WHILE a scan is running, so you see the network grow
    app.run(port=PORT, threaded=True)
