// sketch.js - the Steam friend network: players are dots, friendships are lines.
// It draws network.json, which server.py makes from fetch.py.
//
// Sections, one job each:
//   1) LOOKS        - colours and sizes. Change these to change the design.
//   2) DATA         - loading network.json, and reloading it while a scan is running
//   3) PHYSICS      - moving the dots so friends end up close together
//   4) DRAWING      - drawing the dots, lines and legend
//   5) SCAN FIELD   - typing a Steam ID and asking the server to scan it
//   6) SCREENS      - the Network / Matchmaker toggle at the top
//   7) P5           - setup(), draw() etc., the functions p5 calls for us. They only connect
//                     the sections above, so this is where to look to see what happens when.
//
// matchmaker.js is the second screen. Both files share their variables and functions,
// because index.html loads them as plain scripts on the same page.
//
// Open the sketch through server.py (http://localhost:8080/visualisation/), not as a file:
// the server is the one that talks to Steam.


// ======================================================================
// 1) LOOKS
// ======================================================================
// All the design numbers in one place, so the look can be changed without touching how anything works.

const BACKGROUND = "#111111";
const NODE_SIZE = 20;             // diameter of a player dot, in pixels
const EDGE_COLOR = "#555555";
const EDGE_WEIGHT = 1;
const LABEL_COLOR = "#ffffff";
const LABEL_SIZE = 12;

// A player's dot gets the colour of their top_genre. Genres not in this list are grey, and the
// console says which ones those are (see logGenreCounts), so you know which colours to add.
// The matchmaker uses the same colours for its steam, so a genre looks the same on both screens.
const GENRE_COLORS = {
  "Shooter": "#e05d44",
  "Simulation": "#4a90d9",
  "RPG": "#F2C80F",          // golden yellow: the paler #FDFFA4 disappeared on the silver meter
  "Survival": "#6CA273",
  "Sports": "#884195",
  "Horror": "#381B1B",
  // Added after comparing 300 pairs in the matchmaker: the most common shared genres without a colour
  "Racing": "#F39C34",       // orange
  "Strategy": "#2FB5A8",     // teal
  "Tactical": "#E86FA8",     // pink
  "Sandbox": "#B07A4F",      // brown
  "Rogue-like": "#B9A3F0",   // lavender
  "Stealth": "#5B5FC7",      // indigo
  "Platformer": "#4FD3E8"    // sky cyan
};
const UNKNOWN_GENRE_COLOR = "#999999";   // a genre with no colour in the list above
const HIDDEN_PLAYER_COLOR = "#555555";   // top_genre is null: the player hides their playtime

const LEGEND_MARGIN = 16;        // distance from the window edge
const LEGEND_LINE_HEIGHT = 22;
const LEGEND_CIRCLE_SIZE = 12;

function playerColor(node) {
  if (node.top_genre === null) return HIDDEN_PLAYER_COLOR;
  return GENRE_COLORS[node.top_genre] || UNKNOWN_GENRE_COLOR;
}


// ======================================================================
// 2) DATA - network.json
// ======================================================================
// The network can change while the sketch runs (a scan adds players, background tags give grey
// dots their colour). So the data is not loaded once: it can be reloaded at any time, and players
// we already have KEEP their position, so the network doesn't jump around on every reload.

let data;          // the content of network.json, as the server sent it
let nodes = [];    // the players, with a position (x, y) and speed (vx, vy) added
let edges = [];    // the friendships, pointing to the player objects instead of IDs

// Turns `data` into nodes and edges we can draw.
function buildNetwork() {
  const oldNodeById = {};
  for (const node of nodes) oldNodeById[node.id] = node;

  nodes = data.nodes.map(player => {
    const old = oldNodeById[player.id];
    // "...player" copies every field from the file, so changes like a new top_genre come through
    if (old) return { ...player, x: old.x, y: old.y, vx: old.vx, vy: old.vy };
    // A new player starts somewhere random and standing still; the physics moves it into place
    return {
      ...player,
      x: random(width * 0.1, width * 0.9),
      y: random(height * 0.1, height * 0.9),
      vx: 0,
      vy: 0,
    };
  });

  // In the file a line only has two IDs. We swap them for the player objects once here,
  // so drawing and physics can use edge.source.x directly instead of searching 60 times a second.
  const nodeById = {};
  for (const node of nodes) nodeById[node.id] = node;
  edges = data.edges
    .map(edge => ({ ...edge, source: nodeById[edge.source], target: nodeById[edge.target] }))
    // A line to a player who isn't in the data would crash drawEdge(), so it's left out
    .filter(edge => edge.source && edge.target);
}

// Loads network.json again without reloading the page.
// "?t=" + the time makes every URL different, so the browser can't hand us an old saved copy.
function reloadNetwork() {
  loadJSON(
    "../network.json?t=" + Date.now(),
    newData => {
      const before = nodes.length;
      data = newData;
      buildNetwork();
      if (nodes.length !== before) {
        console.log(`Network reloaded: ${nodes.length} players (${nodes.length - before} new), ${edges.length} friendships`);
      }
      followTagProgress();
    },
    // A failed reload (e.g. the server is busy) isn't worth breaking the sketch over: keep what we have
    () => console.log("Could not reload network.json, keeping the old network")
  );
}

// The server fetches game tags in the background after a scan (tags_waiting = how many are left).
// Until they're all in, players keep getting their colours, so we keep reloading to show it.
function followTagProgress() {
  const waiting = data.tags_waiting || 0;
  if (waiting > 0) {
    startAutoReload();
    // SteamSpy gives about 1 game per second = 60 per minute
    if (!scanning) showStatus(`Fetching game tags: ${waiting} left (about ${ceil(waiting / 60)} min)`);
  } else if (reloadTimer && !scanning) {
    stopAutoReload();   // nothing more is coming, so stop asking the server
    showStatus(`Done: ${nodes.length} players, ${edges.length} friendships`);
    logGenreCounts();
  }
}

// Reloading every 2 seconds: started by a scan or by waiting tags, stopped by followTagProgress().
let reloadTimer = null;

function startAutoReload() {
  // The "if" makes sure we never run two timers at once
  if (!reloadTimer) reloadTimer = setInterval(reloadNetwork, 2000);
}

function stopAutoReload() {
  clearInterval(reloadTimer);
  reloadTimer = null;
}

// Prints in the console how many players have each top_genre, most common first.
// For the designer: genres marked "no colour yet" are common enough to deserve a colour in LOOKS.
function logGenreCounts() {
  const counts = {};
  for (const node of nodes) counts[node.top_genre] = (counts[node.top_genre] || 0) + 1;
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  console.log("Top genres (players):");
  for (const [genre, count] of sorted) {
    if (genre === "null") {      // object keys are text, so null has become "null"
      console.log(`  (hidden playtime): ${count}`);
      continue;
    }
    const note = GENRE_COLORS[genre] ? "" : "   <- no colour yet";
    console.log(`  ${genre}: ${count}${note}`);
  }
}


// ======================================================================
// 3) PHYSICS - friends pull together
// ======================================================================
// We never calculate where a dot "should" be. Instead three forces push the dots around every frame,
// and the layout appears by itself (the same idea as the Coding Train spring videos):
//   - every pair of players PUSHES apart, so dots don't pile up on each other
//   - every friendship is a SPRING that PULLS the two friends together, so friend groups form clusters
//   - a weak pull towards the CENTRE, so loose players don't drift off screen
// Friction slowly takes the speed away, so the network comes to rest instead of shaking forever.

const REPULSION = 800;         // how hard players push each other away
const SPRING_LENGTH = 60;      // the length a friendship line "wants" to be, in pixels
const SPRING_STRENGTH = 0.01;  // how hard a friendship line pulls
const CENTER_PULL = 0.002;     // how hard everything is pulled towards the middle
const DAMPING = 0.85;          // the share of speed kept each frame: 1 = never slows down, 0 = stops at once

function updatePhysics() {
  pushPlayersApart();
  pullFriendsTogether();
  pullToCentreAndMove();
}

function pushPlayersApart() {
  // j starts at i + 1, so every pair is handled once and nobody pushes themselves
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      // At least 5 px apart in the sum: two dots on the same spot would otherwise get an endless push
      const distSq = max(dx * dx + dy * dy, 25);
      const dist = sqrt(distSq);
      const force = REPULSION / distSq;   // like magnets: much stronger up close
      // (dx / dist, dy / dist) is the direction between them with length 1, so the push is exactly `force`
      a.vx += (dx / dist) * force;
      a.vy += (dy / dist) * force;
      b.vx -= (dx / dist) * force;
      b.vy -= (dy / dist) * force;
    }
  }
}

function pullFriendsTogether() {
  // Hooke's law: the further a spring is stretched past its length, the harder it pulls back
  for (const edge of edges) {
    const a = edge.source;
    const b = edge.target;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = max(sqrt(dx * dx + dy * dy), 1);   // never 0, because we divide by it
    const force = SPRING_STRENGTH * (dist - SPRING_LENGTH);   // too short gives a negative force: a push
    a.vx += (dx / dist) * force;
    a.vy += (dy / dist) * force;
    b.vx -= (dx / dist) * force;
    b.vy -= (dy / dist) * force;
  }
}

function pullToCentreAndMove() {
  for (const node of nodes) {
    node.vx += (width / 2 - node.x) * CENTER_PULL;   // further from the middle = stronger pull back
    node.vy += (height / 2 - node.y) * CENTER_PULL;
    node.vx *= DAMPING;
    node.vy *= DAMPING;
    node.x += node.vx;
    node.y += node.vy;
  }
}


// ======================================================================
// 4) DRAWING
// ======================================================================
// Only drawing: positions come from PHYSICS and colours from LOOKS.

function drawNetwork() {
  background(BACKGROUND);   // paint over the last frame
  // Lines first, then dots, then the legend: each is drawn on top of the one before
  for (const edge of edges) drawEdge(edge);
  for (const node of nodes) drawNode(node);
  drawLegend();
}

// edge.source and edge.target are the two player objects (see buildNetwork)
function drawEdge(edge) {
  stroke(EDGE_COLOR);
  strokeWeight(EDGE_WEIGHT);
  line(edge.source.x, edge.source.y, edge.target.x, edge.target.y);
}

function drawNode(node) {
  noStroke();
  fill(playerColor(node));
  circle(node.x, node.y, NODE_SIZE);

  fill(LABEL_COLOR);
  textSize(LABEL_SIZE);
  textAlign(CENTER, TOP);
  text(node.name, node.x, node.y + NODE_SIZE / 2 + 4);   // just below the dot
}

// The legend in the top right corner. It's built from GENRE_COLORS, so a colour added
// there shows up here by itself and the legend can never disagree with the dots.
function drawLegend() {
  const entries = Object.entries(GENRE_COLORS);   // [["Shooter", "#e05d44"], ...]
  entries.push(["Other genre", UNKNOWN_GENRE_COLOR]);
  entries.push(["Hidden playtime", HIDDEN_PLAYER_COLOR]);

  // The box fits the longest name, so adding a long genre name never makes text stick out
  textSize(LABEL_SIZE);
  let longest = 0;
  for (const [genre] of entries) longest = max(longest, textWidth(genre));
  const padding = 10;
  const boxWidth = padding * 2 + LEGEND_CIRCLE_SIZE + 8 + longest;
  // One line per entry, minus the empty space under the last line
  const boxHeight = padding * 2 + entries.length * LEGEND_LINE_HEIGHT - (LEGEND_LINE_HEIGHT - LEGEND_CIRCLE_SIZE);
  const boxX = width - LEGEND_MARGIN - boxWidth;   // measured from the right, so it stays in the corner
  const boxY = LEGEND_MARGIN;

  // A dark see-through box, so the legend stays readable when dots move behind it
  noStroke();
  fill(0, 0, 0, 180);
  rect(boxX, boxY, boxWidth, boxHeight, 6);

  textAlign(LEFT, CENTER);
  for (let i = 0; i < entries.length; i++) {
    const [genre, color] = entries[i];
    const centerY = boxY + padding + LEGEND_CIRCLE_SIZE / 2 + i * LEGEND_LINE_HEIGHT;
    const circleX = boxX + padding + LEGEND_CIRCLE_SIZE / 2;
    fill(color);
    circle(circleX, centerY, LEGEND_CIRCLE_SIZE);
    fill(LABEL_COLOR);
    text(genre, circleX + LEGEND_CIRCLE_SIZE / 2 + 8, centerY);
  }
}


// ======================================================================
// 5) SCAN FIELD - adding players by Steam ID
// ======================================================================
// The text field, button and status line in the top left. They are HTML elements (createInput etc.),
// not drawings, because a drawing on the canvas can't be typed in.
// The scan itself happens in server.py; this section only asks for it and shows how it's going.

let steamIdInput;
let scanButton;
let statusText;
let scanning = false;   // true while a scan runs, so a second click can't start a second scan

function setupScanField() {
  steamIdInput = createInput("");
  steamIdInput.attribute("placeholder", "Steam ID (17 digits)");
  steamIdInput.position(16, 16);
  const buttonX = 16 + steamIdInput.width + 8;

  scanButton = createButton("Scan");
  scanButton.position(buttonX, 16);
  scanButton.mousePressed(startScan);

  statusText = createSpan("");
  statusText.position(buttonX + scanButton.width + 12, 18);
  statusText.style("color", LABEL_COLOR);
  statusText.style("font-family", "sans-serif");

  // Enter works too, because that's what people expect after typing in a field
  steamIdInput.elt.addEventListener("keydown", event => {
    if (event.key === "Enter") startScan();
  });
}

// The scan field only belongs on the network screen (called by SCREENS)
function showScanField(visible) {
  for (const element of [steamIdInput, scanButton, statusText]) {
    if (visible) element.show();
    else element.hide();
  }
}

// The line next to the Scan button. A function of its own, so the DATA section can report
// progress there too without knowing how the status line is made.
function showStatus(message) {
  statusText.html(message);
}

// Asks server.py to scan the Steam ID (the player and their friends).
// "async" + "await" let us wait for the server without freezing the page, so the network keeps
// moving, and auto reload keeps showing new players while the scan runs.
async function startScan() {
  if (scanning) return;
  const steamId = steamIdInput.value().trim();
  // The same 17-digit check as server.py, so a typo is caught right away instead of after a request
  if (!/^\d{17}$/.test(steamId)) {
    showStatus("A Steam ID must be 17 digits");
    return;
  }

  scanning = true;
  showStatus("Scanning " + steamId + " and friends...");
  startAutoReload();

  try {
    const response = await fetch("/scan?steamid=" + steamId);
    if (response.status === 404) {
      // The page is served by something that doesn't know /scan, e.g. "python3 -m http.server"
      showStatus("This server can't scan - start it with: .venv/bin/python server.py");
    } else {
      const result = await response.json();
      if (response.ok) showStatus(`Scan done: ${result.players} players, ${result.friendships} friendships`);
      else showStatus("Error: " + (result.error || response.status));
    }
  } catch (error) {
    // No server at all, or it crashed (its answer wasn't JSON): the details are in its terminal
    showStatus("Could not reach server.py - is it running? (see its terminal for errors)");
    console.log("Scan failed:", error);
  }

  scanning = false;
  reloadNetwork();   // one last reload; followTagProgress stops the auto reload when all tags are in
}


// ======================================================================
// 6) SCREENS - the Network / Matchmaker toggle
// ======================================================================
// Both screens share one canvas. `mode` decides which one draw() paints, and setMode() shows only
// the HTML elements that belong to that screen (HTML elements don't disappear when the canvas changes).

let mode = "network";        // "network" or "matchmaker"
let networkToggle;
let matchmakerToggle;
const TOGGLE_HEIGHT = 56;    // the space the toggle takes at the top; the matchmaker is drawn below it

function setupToggle() {
  // Both buttons sit in one box that style.css centres at the top, so we never calculate positions
  const toggleBox = createDiv();
  toggleBox.class("toggle-box");

  networkToggle = createButton("Network");
  networkToggle.class("toggle");
  networkToggle.parent(toggleBox);
  networkToggle.mousePressed(() => setMode("network"));

  matchmakerToggle = createButton("Matchmaker");
  matchmakerToggle.class("toggle");
  matchmakerToggle.parent(toggleBox);
  matchmakerToggle.mousePressed(() => setMode("matchmaker"));

  setMode("network");
}

function setMode(newMode) {
  mode = newMode;
  // "selected" makes the button of the current screen look pressed (see style.css)
  networkToggle.removeClass("selected");
  matchmakerToggle.removeClass("selected");
  if (mode === "network") networkToggle.addClass("selected");
  else matchmakerToggle.addClass("selected");

  showScanField(mode === "network");
  showMatchmaker(mode === "matchmaker");   // in matchmaker.js
}


// ======================================================================
// 7) P5 - the functions p5 calls for us
// ======================================================================

// p5 waits for everything in preload() before it runs setup(), so setup can use the data right away.
// The path starts with "../" because network.json is served from the folder above this one.
function preload() {
  data = loadJSON("../network.json");
  preloadMatchmaker();   // the matchmaker's images (matchmaker.js)
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  buildNetwork();
  logGenreCounts();
  setupScanField();
  setupMatchmaker();     // matchmaker.js
  setupToggle();         // last, because it shows and hides the elements made above
  // The page may be opened while the server is still fetching tags from an earlier scan
  if (data.tags_waiting > 0) startAutoReload();
}

// p5 runs draw() about 60 times per second
function draw() {
  if (mode === "matchmaker") {
    drawMatchmaker();    // matchmaker.js
    return;
  }
  updatePhysics();       // move first, then draw everyone in their new place
  drawNetwork();
}

// Press R to reload network.json, e.g. after running fetch.py in a terminal
function keyPressed() {
  // Typing an "r" in a text field is just typing, not a reload
  if (document.activeElement.tagName === "INPUT") return;
  if (key === "r" || key === "R") {
    reloadNetwork();
    setTimeout(logGenreCounts, 500);   // give the reload time to arrive before printing
  }
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  placeMatchmakerInputs();   // HTML elements don't scale with the canvas by themselves (matchmaker.js)
}
