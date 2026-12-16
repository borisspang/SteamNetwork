# A small local web server, so the p5 sketch can ask Python to scan a Steam player.
#
# Why do we need it? p5 runs in the browser, and the browser can't call the Steam API
# (the API key would be visible, and Steam blocks requests from web pages).
# So p5 asks THIS server, and the server uses the functions in fetch.py.
#
# Start it from the project folder with:   .venv/bin/python server.py
# Then open:                              http://localhost:8080/visualisation/

import os
import re
import threading    # used to open the browser a moment after the server starts
import webbrowser   # opens a page in the user's default browser
from flask import Flask, jsonify, redirect, request, send_from_directory

import fetch   # our own fetch.py: scan(), load_network() etc.

ROOT = os.path.dirname(os.path.abspath(__file__))   # the project folder (where server.py is)
PORT = 8080
URL = f"http://localhost:{PORT}/visualisation/"     # the address of the sketch
# static_folder=None turns off Flask's automatic file serving, so we decide exactly which files can be opened
app = Flask(__name__, static_folder=None)


# http://localhost:8080/ -> send the browser on to the visualisation
# @app.route(...) tells Flask: when the browser asks for this address, run the function below it
@app.route("/")
def home():
    return redirect("/visualisation/")


# The p5 files (index.html, sketch.js, style.css).
# We only serve files from the visualisation folder and network.json, so files
# like .env (with the API key) can never be opened from the browser.
@app.route("/visualisation/")
@app.route("/visualisation/<path:filename>")
def visualisation(filename="index.html"):
    # send_from_directory refuses paths like "../.env" that try to leave the folder
    return send_from_directory(os.path.join(ROOT, "visualisation"), filename)


# p5 loads the network from here. We don't send the raw file: we add each player's top_genre,
# worked out with the newest tag_rules.py. So edit tag_rules.py, refresh the page, and the colours change.
@app.route("/network.json")
def network_file():
    response = jsonify(fetch.network_with_genres())   # jsonify turns the Python dictionary into JSON for the browser
    response.headers["Cache-Control"] = "no-store"   # always send the newest version
    return response


# p5 calls this with /scan?steamid=7656...
# It scans the player and their friends, and answers when the scan is done.
@app.route("/scan")
def scan():
    # request.args = the part of the URL after "?". "" is used if steamid is missing.
    steam_id = request.args.get("steamid", "").strip()

    # Scanning asks Steam for friend lists and games, and Steam needs an API key. Without one we say so,
    # instead of crashing. (The network and the matchmaker still work: they use the saved files.)
    if not fetch.STEAM_API_KEY:
        return jsonify(error="Scanning needs a Steam API key: put one in .env (see .env.example)"), 400

    # A numeric Steam ID is always 17 digits. Check it, so we don't send nonsense to Steam.
    if not re.fullmatch(r"\d{17}", steam_id):
        return jsonify(error="A Steam ID must be 17 digits"), 400   # 400 = "bad request": the input was wrong

    network = fetch.scan(steam_id)
    # Send back a short summary; p5 shows it next to the Scan button
    return jsonify(players=len(network["nodes"]), friendships=len(network["edges"]),
                   tags_waiting=fetch.tags_waiting())


# The matchmaker in p5 calls this with /match?player1=orb&player2=someone
# It answers with the two players' match score (0-100) and the genres they share most.
# Without player2 (/match?player1=orb) it finds player1's dream duo: the best match in the network.
@app.route("/match")
def match():
    name1 = request.args.get("player1", "")
    name2 = request.args.get("player2", "")
    if name2 == "":
        # No partner typed: find the best match first, then score the pair like any other match
        name2 = fetch.find_dream_duo(name1)
        if name2 is None:
            return jsonify(error=f"Nobody called '{name1}' in the network"), 400
    result = fetch.match_players(name1, name2)
    if "error" in result:
        return jsonify(result), 400
    return jsonify(result)


# Only runs when server.py is started directly (.venv/bin/python server.py)
if __name__ == "__main__":
    # Fetch game tags in the background, so scans don't wait 1 second per new game
    fetch.start_tag_worker()
    # Open the sketch in a new browser tab. We wait 1 second first (Timer), so the server
    # below has started and can answer when the browser asks for the page.
    threading.Timer(1, lambda: webbrowser.open_new_tab(URL)).start()
    print("The sketch is at", URL, "- close this window (or press Ctrl+C) to stop the server")
    # threaded=True: the server can send network.json to p5 WHILE a scan is running,
    # so the sketch can show the network growing.
    app.run(port=PORT, threaded=True)
