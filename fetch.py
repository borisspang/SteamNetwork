# fetch.py - everything Python does with Steam data.
#
# The browser can't talk to Steam itself (it would expose our API key, and Steam blocks web pages),
# so all data work happens here and server.py passes the results on to p5.
#
# Use of AI: AI (Claude Code) has been used to support the development of code throughout the
# project. All decisions, such as what to build, how genres and match scores are worked out, and
# which suggestions to keep, have always been made independently by us.
#
# The file is split into sections that each do one job. A section only calls the sections above it,
# so you can read the file from the top and always know the pieces that are being used:
#
#   1) SETTINGS        - the numbers and file paths you might want to change
#   2) STEAM API       - asking Steam about players (games, names, friends)
#   3) STEAMSPY        - asking SteamSpy for a game's tags
#   4) TAG CACHE       - remembering tags on disk so no game is ever fetched twice
#   5) TAG FETCHING    - getting missing tags, now or in the background
#   6) PLAYER GAMES    - turning Steam's game list into our own small format
#   7) GENRES          - turning a player's games into genres, using tag_rules.py
#   8) STANDOUT GENRE  - picking the one genre a player is coloured by
#   9) NETWORK FILE    - reading and writing network.json
#  10) SCANNING        - growing the network with a player and their friends
#  11) NETWORK FOR P5  - the network as p5 receives it, with each player's colour genre
#  12) MATCHING        - the match score between players, and the dream duo
#  13) RUN             - what happens when you start this file yourself

import importlib     # to re-read tag_rules.py while the server runs
import json
import os
import queue         # the waiting line of games for the background tag fetcher
import threading     # the background tag fetcher, and the lock that keeps it safe
import time

import requests                 # makes the web requests to Steam and SteamSpy
from dotenv import load_dotenv  # reads the API key from the .env file

import tag_rules


# ======================================================================
# 1) SETTINGS
# ======================================================================
# Kept together at the top so changing how the program behaves never means hunting through the code.

# The key lives in .env (see .env.example) and not in the code, so it never ends up on GitHub.
# .get(..., "") instead of [...] so the program still starts without a key: viewing the network and
# the matchmaker only use files we already have, so only scanning needs Steam. server.py checks
# for an empty key and turns scanning off instead of crashing.
load_dotenv()
STEAM_API_KEY = os.environ.get("STEAM_API_KEY", "")
STEAM_API_URL = "https://api.steampowered.com"
STEAMSPY_URL = "https://steamspy.com/api.php"

# Games played less than this are left out of a player's library. A game someone tried for an hour
# says little about their taste, and skipping it saves a SteamSpy request (1 second) per game.
LIBRARY_MIN_HOURS = 10

# The most friends one scan adds. Every friend costs several API calls, so this keeps a scan of
# someone with 500 friends from running for an hour.
MAX_FRIENDS = 100

# Paths are built from this file's own folder, so the files are found no matter which folder
# the program is started from (the launchers and the terminal start it from different places).
PROJECT_FOLDER = os.path.dirname(os.path.abspath(__file__))
CACHE_FILE = os.path.join(PROJECT_FOLDER, "tag_cache.json")
NETWORK_FILE = os.path.join(PROJECT_FOLDER, "network.json")


# ======================================================================
# 2) STEAM API - asking Steam about players
# ======================================================================
# Every Steam request goes through get(), so the URL format and the API key are handled in one place.
# The functions below it each ask ONE question and give back only the part of Steam's answer we use.

# **params collects the extra named arguments (e.g. steamid="7656...") into a dictionary,
# which requests turns into the "?steamid=...&key=..." part of the URL.
def get(interface, method, version, **params):
    url = f"{STEAM_API_URL}/{interface}/{method}/{version}/"
    params["key"] = STEAM_API_KEY
    response = requests.get(url, params=params)
    # Stop with an error instead of carrying on with an error page we would misread as data
    response.raise_for_status()
    return response.json()


# All games a player owns, straight from Steam. Returns an empty list when the profile is private,
# because Steam then simply leaves "games" out of its answer.
def get_owned_games(steam_id):
    data = get("IPlayerService", "GetOwnedGames", "v1",
               steamid=steam_id,
               include_appinfo=1,             # without it we only get numbers, not game names
               include_played_free_games=1)   # free games (e.g. Smite) count for taste too
    return data["response"].get("games", [])


# The player's profile name, so p5 can show "orb" instead of a 17-digit number.
def get_name(steam_id):
    profile = get("ISteamUser", "GetPlayerSummaries", "v2", steamids=steam_id)
    players = profile["response"]["players"]   # a list, because Steam can look up many players at once
    if not players:      # deleted or banned accounts come back empty: fall back to the ID
        return steam_id
    return players[0]["personaname"]


# The Steam IDs of a player's friends, as a set (fast to check "is this a friend?", no duplicates).
def get_friend_ids(steam_id):
    try:
        data = get("ISteamUser", "GetFriendList", "v1", steamid=steam_id, relationship="friend")
    except requests.exceptions.HTTPError:
        # Steam answers a private friend list with an error. That's normal, not a crash:
        # the player simply has no friends we can see.
        print("Friend list is private for", steam_id)
        return set()
    return {friend["steamid"] for friend in data["friendslist"]["friends"]}


# The raw API answers we started the project with, kept to show what Steam sends back.
# Only runs when you ask for it, so the program can start without an API key:
#   .venv/bin/python -c "import fetch; print(fetch.api_examples()['profile'])"
def api_examples():
    example_id = "76561198085894149"
    return {
        # friend_since is a unix timestamp: seconds since 1 January 1970
        "friends": get("ISteamUser", "GetFriendList", "v1", steamid=example_id, relationship="friend"),
        "games": get("IPlayerService", "GetOwnedGames", "v1", steamid=example_id,
                     include_appinfo=1, include_played_free_games=1),
        "profile": get("ISteamUser", "GetPlayerSummaries", "v2", steamids=example_id),
    }


# ======================================================================
# 3) STEAMSPY - asking for a game's tags
# ======================================================================
# Steam's own API doesn't tell us a game's genre. SteamSpy (a third-party site) does: it has the
# tags players voted for, with the number of votes. The votes let us tell a game's main genre
# apart from a side tag (see section 7).

# Returns e.g. {"FPS": 90000, "Shooter": 65000, ...} = tag -> number of player votes
def fetch_tags(appid):
    # timeout=20: without it one slow answer from SteamSpy could freeze a scan forever
    reply = requests.get(STEAMSPY_URL, params={"request": "appdetails", "appid": appid}, timeout=20)
    reply.raise_for_status()
    return reply.json()["tags"]


# ======================================================================
# 4) TAG CACHE - remembering tags on disk
# ======================================================================
# SteamSpy only allows about one request per second, and a network has thousands of games.
# So every tag we fetch is kept in tag_cache.json and reused forever, also after a restart.
#
# tag_cache = {"730": {"FPS": 90000, ...}, ...}. The appid is text ("730"), because JSON keys must be text.

tag_cache = {}
cache_loaded_time = 0   # when tag_cache.json was last changed, the last time we read it

# In the server, the background tag fetcher (writes) and p5's requests (read) use the cache at the
# same time. The lock makes them take turns, so nobody ever reads it half-changed.
# RLock (not Lock) because a function holding it may call another function that takes it again.
cache_lock = threading.RLock()


# Reads tag_cache.json again, but only if the file changed since we last read it.
# Needed because another program (e.g. refresh_games() in a terminal) can add tags while the server runs.
def reload_cache_if_changed():
    global cache_loaded_time   # we change the variable outside the function, not a local copy
    with cache_lock:
        if not os.path.exists(CACHE_FILE):
            return
        changed_time = os.path.getmtime(CACHE_FILE)
        if changed_time != cache_loaded_time:
            with open(CACHE_FILE, "r", encoding="utf-8") as f:
                new_cache = json.load(f)
            # Refill the SAME dictionary instead of making a new one, so code that already holds
            # tag_cache sees the new tags too.
            tag_cache.clear()
            tag_cache.update(new_cache)
            cache_loaded_time = changed_time


# Writes the cache to disk. Called after every new game, so a stopped scan never loses tags.
# Written to a temporary file first and then swapped in, so nobody ever reads a half-written file.
def save_cache():
    global cache_loaded_time
    with cache_lock:
        temp_file = CACHE_FILE + ".tmp"
        with open(temp_file, "w", encoding="utf-8") as f:
            json.dump(tag_cache, f, indent=2)   # indent=2 keeps the file readable for people
        os.replace(temp_file, CACHE_FILE)
        # We wrote it ourselves, so the next reload_cache_if_changed() doesn't need to read it again
        cache_loaded_time = os.path.getmtime(CACHE_FILE)


reload_cache_if_changed()   # load the cache once when the program starts


# ======================================================================
# 5) TAG FETCHING - getting the tags we don't have yet
# ======================================================================
# Two ways to get missing tags:
#   - right now (ensure_tags): simple, used when you run fetch.py from a terminal
#   - in the background (queue): used by the server. A scan would otherwise wait ~1 second per new
#     game before it could add the next friend. Now the scan just puts games in a queue and moves on,
#     while a background thread fetches one per second and p5 colours the dots in as tags arrive.

tag_queue = queue.Queue()   # games waiting for tags, first in, first out
queued_appids = set()       # the same games, so a game is never queued twice
background_tags = False     # turned on by start_tag_worker(), which only server.py calls


# Makes sure one game's tags are in the cache, asking SteamSpy only if they aren't.
def ensure_tags(appid):
    key = str(appid)
    if key in tag_cache:
        return
    try:
        tags = fetch_tags(appid)
    except (requests.exceptions.RequestException, ValueError, KeyError):
        # SteamSpy timed out or sent something odd. We save nothing, so the game is simply
        # tried again next time instead of being stored without tags forever.
        print("Could not fetch tags for", appid)
        time.sleep(1)
        return
    with cache_lock:
        tag_cache[key] = tags
        save_cache()
    time.sleep(1)   # SteamSpy blocks us if we ask more than about once per second


# Gets the tags for a list of games, in whichever of the two ways is turned on.
def request_tags(games):
    for game in games:
        if background_tags:
            queue_tags(game["appid"])
        else:
            ensure_tags(game["appid"])


# Puts a game in the background queue, unless its tags are known or it's already waiting.
def queue_tags(appid):
    key = str(appid)
    if key in tag_cache or key in queued_appids:
        return
    queued_appids.add(key)
    tag_queue.put(appid)


# How many games are still waiting. p5 keeps reloading the network while this is above 0.
def tags_waiting():
    return len(queued_appids)


# The background thread: fetches the queued games' tags one at a time, forever.
def tag_worker():
    while True:
        appid = tag_queue.get()   # sleeps here until a game is put in the queue
        ensure_tags(appid)
        queued_appids.discard(str(appid))


# daemon=True: the thread dies with the server, so closing the server window really stops everything.
def start_tag_worker():
    global background_tags
    background_tags = True
    threading.Thread(target=tag_worker, daemon=True).start()


# ======================================================================
# 6) PLAYER GAMES - a player's games in our own format
# ======================================================================
# Steam sends a lot about every game. We keep only appid, name and hours, because that is all the
# genre and match calculations need, and it keeps network.json small.
# Each game ends up like: {"appid": 730, "name": "Counter-Strike 2", "hours": 1341.7}

# Returns two lists, or None if the profile is private:
#   "games":   the `count` most played games
#   "library": every game played at least LIBRARY_MIN_HOURS hours (what genres and matching use)
def fetch_player_games(steam_id, count=10):
    game_list = get_owned_games(steam_id)
    if not game_list:
        print("No games found for", steam_id, "(is the profile private?)")
        return None

    most_played = sorted(game_list, key=lambda game: game["playtime_forever"], reverse=True)
    all_games = [{
        "appid": game["appid"],
        "name": game["name"],
        "hours": round(game["playtime_forever"] / 60, 1),   # Steam counts minutes
    } for game in most_played]

    top_games = all_games[:count]
    library = [game for game in all_games if game["hours"] >= LIBRARY_MIN_HOURS]

    # Ask for the tags now, so they are ready (or on their way) when the genres are worked out
    request_tags(top_games + library)
    return {"games": top_games, "library": library}


# Only the most played games. An empty list for a private profile, so callers don't need to check for None.
def fetch_top_games(steam_id, count=10):
    player_games = fetch_player_games(steam_id, count)
    return player_games["games"] if player_games else []


# The games we judge a player by. Players saved before libraries existed only have "games",
# so they fall back to those instead of looking like they have no games.
def player_library(player):
    return player.get("library", player.get("games", []))


# ======================================================================
# 7) GENRES - from games to genres
# ======================================================================
# We describe a player by genres, not by games: two people who play different shooters still
# have the same taste. A game's genres are its top 5 tags, after the rules in tag_rules.py have
# removed tags that aren't genres (e.g. "Singleplayer") and merged tags that mean the same ("FPS" -> "Shooter").
#
# VOTE WEIGHTING: each game is worth 1 point, split over its top 5 tags by their share of the votes.
# A shooter with Shooter 900 votes and Military 100 gives Shooter 0.9 and Military 0.1, so a weak
# side tag can't count as much as the game's real genre. The game's hours are split the same way.
#
# MERGING KEEPS THE STRONGEST SYNONYM: when several tags merge into one genre ("FPS", "Shooter",
# "Hero Shooter" -> "Shooter"), the genre gets the votes of its strongest tag, not the sum.
# Why: the same players vote for every synonym, so adding them up counted one opinion several times.
# That gave genres with many synonyms (Shooter, RPG) extra weight in every game, taken from genres
# that are a single tag (Horror, Racing). With the sum, 45 of 145 players were coloured Shooter;
# with the strongest synonym it is 38, and genres like Racing and Strategy show up more.

# Re-reads tag_rules.py every time, so you can edit the rules while the server runs and just refresh the page.
def load_rules():
    importlib.reload(tag_rules)
    return tag_rules.merged_tags, tag_rules.excluded_tags


# Programs like Soundpad or Blender are skipped completely. Only excluding their tags isn't enough:
# Soundpad would still bring genres like "Music" and "Dating Sim" with it.
def is_software(game):
    tags = tag_cache.get(str(game["appid"]), {})
    return any(tag in tags for tag in getattr(tag_rules, "software_tags", ()))


# One game's genres with their weight: e.g. {"Shooter": 0.9, "Military": 0.1}. The weights add up to 1.
# Returns {} if we don't have the game's tags yet (still in the background queue): the game then
# simply doesn't count until its tags arrive.
def game_genre_weights(game, merged_tags, excluded_tags):
    tags = tag_cache.get(str(game["appid"]), {})
    if not tags:
        return {}

    # Exclude BEFORE picking the top 5, so the top 5 are the best tags that are real genres
    tags = {tag: votes for tag, votes in tags.items() if tag not in excluded_tags}
    combined = {}
    for tag, votes in tags.items():
        new_name = merged_tags.get(tag, tag)
        # max, not +: a synonym is the same opinion again, so only the strongest one counts (see above)
        combined[new_name] = max(combined.get(new_name, 0), votes)
    # Exclude AGAIN after merging: "FPS" becomes "Shooter", so an excluded "Shooter" would sneak back in
    combined = {tag: votes for tag, votes in combined.items() if tag not in excluded_tags}

    top5 = sorted(combined, key=combined.get, reverse=True)[:5]
    top5_votes = sum(combined[tag] for tag in top5)
    # If no tag has any votes, split the game equally instead of dividing by 0
    return {tag: combined[tag] / top5_votes if top5_votes else 1 / len(top5) for tag in top5}


# A player's genres from a list of their games:
#   {"RPG": {"hours": 800.5, "count": 3.4, "games": ["Skyrim", "Fallout 4"]}, ...}
#   hours = weighted hours in the genre, count = weighted number of games, games = their names
def genres_from_games(games):
    merged_tags, excluded_tags = load_rules()
    genres = {}
    for game in games:
        if is_software(game):
            continue
        for tag, weight in game_genre_weights(game, merged_tags, excluded_tags).items():
            if tag not in genres:
                genres[tag] = {"hours": 0, "count": 0, "games": []}
            genres[tag]["hours"] += game["hours"] * weight
            genres[tag]["count"] += weight
            genres[tag]["games"].append(game["name"])
    return genres


# For trying things in a terminal: fetch a player's top games and turn them into genres in one go,
# e.g. how many hours a player has in RPG:  fetch.fetch_genres("7656...")["RPG"]["hours"]
def fetch_genres(steam_id, count=10):
    return genres_from_games(fetch_top_games(steam_id, count))


# ======================================================================
# 8) STANDOUT GENRE - the genre a player is coloured by
# ======================================================================
# Colouring everyone by the genre they play most made almost every dot a shooter, because nearly
# everybody plays shooters. So the colour is the genre a player plays MORE THAN AVERAGE: what makes
# them different from the rest of the network. How hard "common" is punished is set in tag_rules.py.

# Each genre's share of a player's library, counted in games (e.g. 4 of 10 games RPG -> 0.4).
# Shares instead of counts, so a player with 100 games and one with 10 can be compared.
def genre_shares(genres, library_size):
    return {tag: genres[tag]["count"] / library_size for tag in genres}


# The average share of each genre over all players: what "normal" looks like in this network.
# players: a list of (genres, library_size) for every player who has genres.
def average_genre_shares(players):
    average = {}
    for genres, library_size in players:
        for tag, share in genre_shares(genres, library_size).items():
            # Adding share / number_of_players for everyone is the same as the average (sum / count)
            average[tag] = average.get(tag, 0) + share / len(players)
    return average


# The player's colour genre, or None if they have no genres.
# Only their 10 genres with the most hours may win, so the colour is always a genre they really play
# and not a tiny genre that just happens to be rare.
def standout_genre(genres, library_size, average_shares):
    if not genres:
        return None
    shares = genre_shares(genres, library_size)
    strength = tag_rules.STANDOUT_STRENGTH
    top10 = sorted(genres, key=lambda tag: genres[tag]["hours"], reverse=True)[:10]
    return max(top10, key=lambda tag: shares[tag] - strength * average_shares.get(tag, 0))


# ======================================================================
# 9) NETWORK FILE - network.json
# ======================================================================
# network.json is the memory of every scan: players (nodes) and friendships (edges).
#   {"nodes": [{"id", "name", "private", "games", "library"}], "edges": [{"source", "target"}]}
# It stores games, not genres, so the genres can be worked out again whenever tag_rules.py changes.

def load_network():
    if os.path.exists(NETWORK_FILE):
        with open(NETWORK_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"nodes": [], "edges": []}   # first run: start with an empty network


# Written to a temporary file first and then swapped in, so p5 never loads a half-written file.
def save_network(network):
    temp_file = NETWORK_FILE + ".tmp"
    with open(temp_file, "w", encoding="utf-8") as f:
        json.dump(network, f, indent=2, ensure_ascii=False)   # ensure_ascii=False keeps "Søren" readable
    os.replace(temp_file, NETWORK_FILE)
    print(f"Saved {len(network['nodes'])} players and {len(network['edges'])} connections")


# Adds a friendship, unless it's already there. Friendship has no direction, so A-B and B-A are the
# same line: comparing them as sets ignores the order.
def add_edge(network, a, b):
    for edge in network["edges"]:
        if {edge["source"], edge["target"]} == {a, b}:
            return
    network["edges"].append({"source": a, "target": b})


# Finds a player by user name or Steam ID, or None. Capitals and spaces at the ends are ignored,
# because people type names in the matchmaker by hand.
def find_player(network, name_or_id):
    wanted = name_or_id.strip().lower()
    for node in network["nodes"]:
        if node["id"] == wanted or node["name"].lower() == wanted:
            return node
    return None


# ======================================================================
# 10) SCANNING - growing the network
# ======================================================================
# A scan adds one player and up to MAX_FRIENDS of their friends. The network GROWS with every scan:
# we load network.json, add to it and save it again. Saving after every single player means p5
# can show the network growing live, and a stopped scan loses nothing.

# Adds ONE player and connects them to their friends who are already in the network.
# Private players are added too, just without games: we still learn who they are friends with.
def add_player(network, steam_id):
    node_ids = {node["id"] for node in network["nodes"]}
    if steam_id in node_ids:
        return

    player_games = fetch_player_games(steam_id)
    private = player_games is None
    if private:
        player_games = {"games": [], "library": []}

    network["nodes"].append({
        "id": steam_id,
        "name": get_name(steam_id),
        "private": private,
        "games": player_games["games"],
        "library": player_games["library"],
    })

    for friend_id in get_friend_ids(steam_id):
        if friend_id in node_ids:
            add_edge(network, steam_id, friend_id)

    save_network(network)


# Scans a player: adds them, then each of their friends.
def scan(steam_id):
    network = load_network()
    print("Scanning", steam_id)
    add_player(network, steam_id)

    # sorted() so a repeated scan picks the same friends (a set has no fixed order)
    friend_ids = sorted(get_friend_ids(steam_id))[:MAX_FRIENDS]
    for number, friend_id in enumerate(friend_ids, start=1):
        print(f"Friend {number}/{len(friend_ids)}: {friend_id}")
        add_player(network, friend_id)
        # We KNOW they are friends (friend_id came from steam_id's list), so the line is added even
        # when the friend's own friend list is private and add_player couldn't see it.
        add_edge(network, steam_id, friend_id)
        save_network(network)

    print("Scan done")
    return network


# Fetches the games again for EVERY player in network.json, e.g. to update their hours.
# Friendships stay the same. Not needed after editing tag_rules.py: just refresh the page.
#   .venv/bin/python -c "import fetch; fetch.refresh_games()"
# only_missing=True skips players who are already up to date, e.g. to continue after the internet dropped.
def refresh_games(only_missing=False):
    network = load_network()
    for number, node in enumerate(network["nodes"], start=1):
        library = node.get("library")
        if only_missing and library and all(game["hours"] >= LIBRARY_MIN_HOURS for game in library):
            continue
        player_games = fetch_player_games(node["id"])
        if player_games:   # if the profile has become private, keep the games we already have
            node["games"] = player_games["games"]
            node["library"] = player_games["library"]
        node.pop("top_genre", None)   # old files stored top_genre; it is worked out live now (section 11)
        print(f"{number}/{len(network['nodes'])} {node['name']}: {len(node.get('library', []))} games in library")
        save_network(network)
    return network


# ======================================================================
# 11) NETWORK FOR P5 - what server.py sends to the sketch
# ======================================================================
# p5 doesn't get the raw network.json. It gets each player's colour genre (top_genre), worked out
# fresh with the newest tag_rules.py on every request: edit the rules, refresh, and the colours change.

# network.json plus a top_genre for every player (None = no genre data, e.g. hidden playtime).
def calculate_genres():
    reload_cache_if_changed()   # use tags that another program fetched in the meantime
    network = load_network()

    # The standout genre needs to know what's normal in the whole network, so we first work out
    # everyone's genres, then the average, and only then each player's colour.
    for node in network["nodes"]:
        games = player_library(node)
        node["_genres"] = genres_from_games(games)
        node["_size"] = len([game for game in games if not is_software(game)])   # programs don't count

    average_shares = average_genre_shares(
        [(node["_genres"], node["_size"]) for node in network["nodes"] if node["_genres"]])

    for node in network["nodes"]:
        node["top_genre"] = standout_genre(node["_genres"], node["_size"], average_shares)
        del node["_genres"], node["_size"]   # only needed for the calculation, too big to send to p5
    return network


# The network p5 draws: only players we can compare, plus how many tags are still on their way.
def network_with_genres():
    # Held for the whole calculation, so the background fetcher can't add tags halfway through
    with cache_lock:
        network = calculate_genres()

    # The sketch is about comparing taste, so players without genre data are left out of what p5
    # sees (they stay in network.json). That's private profiles, hidden playtime, and players whose
    # tags are still being fetched: those appear as soon as their tags arrive.
    shown_ids = {node["id"] for node in network["nodes"] if node["top_genre"] is not None}
    network["nodes"] = [node for node in network["nodes"] if node["id"] in shown_ids]
    network["edges"] = [edge for edge in network["edges"]
                        if edge["source"] in shown_ids and edge["target"] in shown_ids]

    network["tags_waiting"] = tags_waiting()
    return network


# ======================================================================
# 12) MATCHING - how well two players fit together
# ======================================================================
# The score compares how players SPREAD their time over genres, not how many hours they have:
# someone with 5,000 hours and someone with 500 can still be a perfect match.
# For every shared genre we take the smaller of the two players' shares of playtime, because the
# time two people can really share in a genre is limited by whoever plays it least.
# Identical spreads give 1 (100 %), no shared genres give 0.

# The score's parts: one number per shared genre, e.g. {"Shooter": 0.30, "RPG": 0.20}.
# Kept separate from the score so the matchmaker can tell you WHICH genres you match on.
def genre_overlaps(genres1, genres2):
    total1 = sum(g["hours"] for g in genres1.values())
    total2 = sum(g["hours"] for g in genres2.values())
    if total1 == 0 or total2 == 0:   # no hours = nothing to compare (and we can't divide by 0)
        return {}
    shared = set(genres1) & set(genres2)
    return {t: min(genres1[t]["hours"] / total1, genres2[t]["hours"] / total2) for t in shared}


# The match score from 0 to 1: all the parts added up.
def match_score(genres1, genres2):
    return sum(genre_overlaps(genres1, genres2).values())


# The matchmaker's answer for two user names, ready for p5:
#   {"name1": "orb", "name2": "jace", "score": 51, "shared": ["Shooter", "RPG", "Survival"]}
#   shared = the 3 genres that add the most to the score, biggest first (p5 colours the meter by the first)
# or {"error": "..."} when a name is unknown or a player hides their playtime.
def match_players(name1, name2):
    network = load_network()
    player1 = find_player(network, name1)
    player2 = find_player(network, name2)
    if player1 is None:
        return {"error": f"Nobody called '{name1}' in the network"}
    if player2 is None:
        return {"error": f"Nobody called '{name2}' in the network"}

    with cache_lock:   # so the background fetcher can't change tags between the two players
        reload_cache_if_changed()
        genres1 = genres_from_games(player_library(player1))
        genres2 = genres_from_games(player_library(player2))

    if not genres1 or not genres2:
        return {"error": "One of you hides your playtime on Steam, so we can't compare"}

    overlaps = genre_overlaps(genres1, genres2)
    top_shared = sorted(overlaps, key=overlaps.get, reverse=True)[:3]
    return {"name1": player1["name"], "name2": player2["name"],
            "score": round(match_score(genres1, genres2) * 100),   # a whole percentage for the meter
            "shared": top_shared}


# The dream duo: the user name of the player who matches `name` best, or None.
# Used when you leave the partner field empty in the matchmaker.
def find_dream_duo(name):
    network = load_network()
    player = find_player(network, name)
    if player is None:
        return None

    with cache_lock:   # one consistent set of tags for the whole search
        reload_cache_if_changed()
        my_genres = genres_from_games(player_library(player))

        # Start below any real score, so the first player we can compare always becomes the best so far
        best_name = None
        best_score = -1
        for other in network["nodes"]:
            if other["id"] == player["id"]:
                continue
            other_genres = genres_from_games(player_library(other))
            if not other_genres:   # hidden playtime: nothing to compare
                continue
            score = match_score(my_genres, other_genres)
            if score > best_score:
                best_score = score
                best_name = other["name"]
    return best_name


# For trying the score in a terminal: prints the shared genres as a table and the score.
def compare(name1, genres1, name2, genres2):
    shared = set(genres1) & set(genres2)
    print("\nShared genres (sorted by how much both players play):")
    # :<25 / :>12 pad the text to a fixed width, so the columns line up
    print(f"{'Genre':<25}{name1:>12}{name2:>12}")
    for tag in sorted(shared, key=lambda t: min(genres1[t]["hours"], genres2[t]["hours"]), reverse=True):
        print(f"{tag:<25}{genres1[tag]['hours']:>11.1f}h{genres2[tag]['hours']:>11.1f}h")

    similarity = match_score(genres1, genres2)
    print(f"\nSimilarity between {name1} and {name2}: {round(similarity * 100)} %")
    return similarity


# ======================================================================
# 13) RUN
# ======================================================================
# Only runs when you start this file yourself (python fetch.py), not when server.py imports it.
if __name__ == "__main__":
    scan("76561198095791418")   # orb
