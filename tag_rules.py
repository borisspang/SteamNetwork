# tag_rules.py - the rules for turning SteamSpy tags into genres.
#
# Why a separate file: these rules are tuned by looking at the result, again and again. The server
# re-reads this file every time p5 loads the network, so you can edit it while server.py runs:
# save, refresh the page (or press R in the sketch), and the colours change. No restart needed.
#
# Sections, one job each:
#   1) STANDOUT STRENGTH - how a player's colour genre is picked
#   2) MERGED TAGS       - tags that mean the same genre
#   3) SOFTWARE TAGS     - "games" that are really programs
#   4) EXCLUDED TAGS     - tags that aren't genres


# ======================================================================
# 1) STANDOUT STRENGTH
# ======================================================================
# A player's colour is the genre with the highest:  their share of games - STANDOUT_STRENGTH x network average.
# Why: almost everybody plays shooters, so colouring by "most played" made nearly every dot a shooter.
#   0    = the genre they have the most games in wins (Shooter wins for almost everyone)
#   1    = the genre they have the most MORE than average wins (common genres rarely win)
#   0.75 = in between: a real shooter fan is still a shooter, but rarer tastes also show up
STANDOUT_STRENGTH = 0.75


# ======================================================================
# 2) MERGED TAGS
# ======================================================================
# SteamSpy has many tags for (almost) the same genre. Left separate, they split a player's hours,
# so neither would look important. Merged, the genre gets the votes of its strongest tag, not the sum:
# the same players vote for every synonym, so adding them up would count one opinion several times
# and give genres with many synonyms (Shooter, RPG) extra weight (see section 7 of fetch.py).
# Key = the tag SteamSpy gives, value = the genre we use instead.
merged_tags = {
    "Turn-Based Combat": "Turn-Based", "Turn-Based Strategy": "Turn-Based",
    "Adventure": "RPG", "Tactical RPG": "RPG", "Action RPG": "RPG", "CRPG": "RPG", "JRPG": "RPG",
    "MMORPG": "MMO", "Massively Multiplayer": "MMO",
    "Open World Survival Craft": "Survival",
    "Dark Fantasy": "Fantasy", "FPS": "Shooter",
    "Hero Shooter": "Shooter", "Looter Shooter": "Shooter",
    "Space": "Sci-fi", "Automobile Sim": "Simulation", "Life Sim": "Simulation",
    "Online Co-Op": "Co-op", "Local Co-Op": "Co-op",
    # Sub-genres that gave a few players a rare colour of their own, while they are really:
    "Battle Royale": "Shooter",   # PUBG, Apex etc. are shooters
    "Zombies": "Survival",        # the zombie games here are almost all survival games (Infestation, L4D2)
    "Psychological Horror": "Horror",   # a kind of horror; on its own it gave one player a colourless genre
    # Each sport has its own tag, but a sports fan is a sports fan. Kept apart, they would split a
    # player's sports hours into small genres. (Rocket League is tagged "Football (American)".)
    "Football (American)": "Sports", "Football (Soccer)": "Sports"
}


# ======================================================================
# 3) SOFTWARE TAGS
# ======================================================================
# Programs on Steam (Soundpad, 3DMark, Blender, Aseprite...) say nothing about taste in games.
# A game with ANY of these tags is skipped completely: no genres, and it doesn't count in the library size.
# Excluding the tag alone isn't enough: Soundpad would still bring "Music", "Dating Sim" etc. with it.
# Not "Benchmark": real games like DiRT 3 have that tag too.
software_tags = {"Software", "Utilities", "Audio Production"}


# ======================================================================
# 4) EXCLUDED TAGS
# ======================================================================
# Tags that describe HOW a game is played (camera, mode, price, mood) and not what kind of game it is.
# If we kept them, "Singleplayer" would be everybody's top genre. Add tags here as you spot them.
# They are removed both before AND after merging, so excluding "Shooter" also removes "FPS".
excluded_tags = {
    "Free to Play", "Early Access", "Great Soundtrack", "Moddable",   # price / status / extras
    "Third Person", "First-Person", "Isometric", "2D", "3D",          # camera
    "Singleplayer", "Multiplayer", "Co-op",                           # game mode (Online/Local Co-Op merge into Co-op)
    "Team-Based", "Massively Multiplayer",
    "Action", "MMO", "Software", "Utilities", "Indie", "Pixel Graphics",
    "Open World", "Competitive",
    "Funny", "Difficult", "Physics", "Gore", "Realistic", "Casual",   # mood / difficulty
    # Features, not genres. They only reached players' top genres once merged genres stopped adding
    # their synonyms' votes: then FIFA/Fall Guys made a player "Family Friendly", The Sims "Character Customization".
    "Family Friendly", "Character Customization",
    # Pace and screen setup, not genres. Rocket League's votes put them in a player's top genres.
    "Fast-Paced", "Split Screen",
    "Local Multiplayer", "Story Rich", "PvP", "PvE", "e-sports"
}
