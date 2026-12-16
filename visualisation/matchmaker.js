// Matchmaking Meter - the "love calculator" screen
// Type two user names, click "get steamy", and the meter fills up with their match score.
// Rebuilt from the Figma design "Love calculator".
//
// The file has five parts:
//   1) TOGGLE  - the two buttons at the top of the screen: Network / Matchmaker
//   2) LOOKS   - colours, fonts and the images from Figma
//   3) INPUTS  - the two text fields and the "get steamy" button, and asking server.py for the score
//   4) DRAWING - drawMatchmaker(), which sketch.js calls instead of drawing the network
//   5) STEAM   - the coloured steam (particles) that fills the meter
//
// HOW THE SIZES WORK:
// The Figma design is 1512 x 982 pixels. We draw everything with the EXACT numbers from Figma,
// and then scale the whole thing so it fits the window. So if you want to move something,
// you can look up its position in Figma and type it in here.


// ======================================================================
// 1) TOGGLE - switch between the network and the matchmaker
// ======================================================================

let mode = "network";        // what we show right now: "network" or "matchmaker"
let networkToggle;           // the "Network" button
let matchmakerToggle;        // the "Matchmaker" button
const TOGGLE_HEIGHT = 56;    // the toggle and the space around it at the top. The matchmaker is drawn below it.

// Makes the two toggle buttons in the middle at the top. Called from setup() in sketch.js.
// Both buttons go inside one box (a <div>). style.css puts that box in the middle at the top,
// so we don't have to work out the position ourselves.
function setupToggle() {
  const toggleBox = createDiv();
  toggleBox.class("toggle-box");                     // the position is in style.css (.toggle-box)

  networkToggle = createButton("Network");
  networkToggle.class("toggle");                     // the look is in style.css (.toggle)
  networkToggle.parent(toggleBox);                   // put the button inside the box
  networkToggle.mousePressed(() => setMode("network"));

  matchmakerToggle = createButton("Matchmaker");
  matchmakerToggle.class("toggle");
  matchmakerToggle.parent(toggleBox);
  matchmakerToggle.mousePressed(() => setMode("matchmaker"));

  setMode("network");          // start on the network
}

// Changes what we show: hides the things of one mode and shows the things of the other
function setMode(newMode) {
  mode = newMode;

  // The selected button gets the class "selected", so it looks pressed (see style.css)
  networkToggle.removeClass("selected");
  matchmakerToggle.removeClass("selected");
  if (mode === "network") networkToggle.addClass("selected");
  else matchmakerToggle.addClass("selected");

  // The scan field (made in sketch.js) only belongs to the network
  for (const element of [steamIdInput, scanButton, statusText]) {
    if (mode === "network") element.show();
    else element.hide();
  }
  // The text fields and button of the matchmaker only belong to the matchmaker
  for (const element of [userInput, partnerInput, matchButton]) {
    if (mode === "matchmaker") element.show();
    else element.hide();
  }

  // Refresh the name suggestions every time we open the matchmaker, so newly scanned players are in it
  if (mode === "matchmaker") fillNameSuggestions();
}


// ======================================================================
// 2) LOOKS - numbers and colours copied from the Figma design
// ======================================================================

const DESIGN_WIDTH = 1512;       // size of the Figma frame
const DESIGN_HEIGHT = 982;

// Background: dark grey with a see-through blue gradient on top (already mixed together here)
const BG_TOP = "#222a37";        // top of the screen
const BG_BOTTOM = "#253b4c";     // bottom of the screen

const BLUE = "#137cad";          // the box around the inputs, and the glow around the title
const DARK_BLUE = "#0b1b33";     // borders of the text fields and the tube
const PERCENT_COLOR = "#3d7393"; // the 10% ... 100% labels (in Figma a gradient from #137cad to #666)
const TEXT_WHITE = "#ffffff";
const TITLE_GREY = "#d9d9d9";
const METER_GREEN = "#3cbf3c";   // the colour of the steam before the first match (between the two greens of the button)

// The images from Figma (downloaded into the assets folder)
let tubeImage;        // the silver glass tube
let ticksImage;       // the lines next to the tube (one line per 10%)
let bulbImage;        // the dark blue ball at the bottom
let logoLeftImage;    // the Steam logo is made of two halves that overlap
let logoRightImage;

// Called from preload() in sketch.js, so the images are ready before setup()
function preloadMatchmaker() {
  tubeImage = loadImage("assets/steam-tube.png");
  ticksImage = loadImage("assets/meter-ticks.svg");
  bulbImage = loadImage("assets/bulb.svg");
  logoLeftImage = loadImage("assets/logo-left.svg");
  logoRightImage = loadImage("assets/logo-right.svg");
}

// Where on the meter a percentage is (y in design pixels).
// We read it off the design: the "10%" label is at y=610 and "100%" at y=90.
// map() turns the percent into a y between those two. 0% ends up at the bottom of the tube.
function meterY(percent) {
  return map(percent, 10, 100, 610, 90);
}


// ======================================================================
// 3) INPUTS - the two text fields, the button and the result
// ======================================================================

let userInput;        // "Your user name"
let partnerInput;     // "Your (dream) partners user name"
let matchButton;      // "get steamy"

let shownScore = 0;   // the score the meter shows right now (it moves slowly towards targetScore)
let targetScore = 0;  // the score we got from the server
let resultText = "";  // the line under the box, e.g. "orb + Bob: 73% - you both love Shooter"
let meterColor = METER_GREEN;   // the colour of the steam: the genre that adds the most to the score

// Makes the text fields and the button. Called from setup() in sketch.js.
// Their position and size are set in placeMatchmakerInputs(), because they change with the window size.
function setupMatchmaker() {
  userInput = createInput("");
  userInput.class("love-input");               // the look is in style.css (.love-input)
  userInput.attribute("list", "player-names"); // suggest the names of the players in the network

  partnerInput = createInput("");
  partnerInput.class("love-input");
  partnerInput.attribute("list", "player-names");

  matchButton = createButton("get steamy");
  matchButton.class("love-button");            // the look is in style.css (.love-button)
  matchButton.mousePressed(findMatch);

  // Pressing Enter in one of the fields also clicks the button
  for (const input of [userInput, partnerInput]) {
    input.elt.addEventListener("keydown", event => {
      if (event.key === "Enter") findMatch();
    });
  }

  // A <datalist> is a list of suggestions the browser shows under a text field while you type
  createElement("datalist").id("player-names");

  placeMatchmakerInputs();
}

// Puts the names of all players in the network into the list of suggestions
function fillNameSuggestions() {
  // nodes is the list of players from sketch.js. Each name becomes one <option> in the list.
  const names = nodes.map(node => `<option value="${node.name}">`);
  select("#player-names").html(names.join(""));
}

// The text fields and button are HTML elements, not drawn on the canvas, so they don't scale
// by themselves. This puts them on the same spot as in Figma, at the same scale as the drawing.
function placeMatchmakerInputs() {
  // The numbers are x, y, width, height and font size, copied from the Figma design
  placeElement(userInput, 133.99, 716.15, 299.743, 54.289, 22);
  placeElement(partnerInput, 488.02, 716.15, 299.743, 54.289, 22);
  placeElement(matchButton, 853.6, 681.5, 231.594, 110.888, 25.989);
}

// Puts ONE HTML element at (x, y) with size (w, h), all in design pixels, and sets its font size
function placeElement(element, x, y, w, h, fontSize) {
  const s = designScale();
  // Same sum as translate() + scale() do for the drawing: start of the design + design position x scale
  element.position(designLeft() + x * s, designTop() + y * s);
  element.size(w * s, h * s);
  element.style("font-size", fontSize * s + "px");
}

// Asks server.py for the match score of the two names. Called when you click "get steamy".
// If you leave the partner field empty, the server finds your DREAM DUO instead:
// the player in the network you match best with.
async function findMatch() {
  const name1 = userInput.value().trim();
  const name2 = partnerInput.value().trim();
  if (name1 === "") {
    resultText = "Type your user name first";
    return;
  }
  const dreamDuo = name2 === "";      // true = no partner typed, so look for the dream duo

  // encodeURIComponent makes names with spaces or & in them safe to put in a URL
  let url = "/match?player1=" + encodeURIComponent(name1);
  if (dreamDuo) {
    resultText = "Cupid is searching the whole network for your dream duo...";
  } else {
    url += "&player2=" + encodeURIComponent(name2);
    resultText = "Cupid is thinking...";
  }
  targetScore = 0;    // empty the meter while we wait

  try {
    const response = await fetch(url);        // ask server.py (the /match route) and wait for the answer
    const result = await response.json();    // the answer as an object: {name1, name2, score, shared} or {error}
    if (!response.ok) {                       // ok is false when the server answers with an error (400)
      resultText = result.error;    // e.g. "Nobody called 'xyz' in the network"
      return;
    }
    targetScore = result.score;     // the meter starts to fill up (see drawMeter)

    // result.shared = the genres that add the most to the score, biggest first (see genre_overlaps in fetch.py).
    // The steam gets the colour of the first one, using the same colours as the network
    // (GENRE_COLORS in sketch.js), and grey for a genre that has no colour there.
    // shared is empty if they share no genres at all (then the score is 0 and the meter is empty).
    if (result.shared.length > 0) {
      meterColor = GENRE_COLORS[result.shared[0]] || UNKNOWN_GENRE_COLOR;
    }

    // e.g. "Kunjin + Lucifax: 45%  -  you both love Shooter (and also play RPG, Strategy)"
    resultText = `${result.name1} + ${result.name2}: ${result.score}%`;
    if (dreamDuo) {
      // e.g. "Your dream duo is Miyagi: 60%  -  ...". And put their name in the partner field.
      resultText = `Your dream duo is ${result.name2}: ${result.score}%`;
      partnerInput.value(result.name2);
    }
    if (result.shared.length > 0) {
      resultText += "  -  you both love " + result.shared[0];
      // slice(1) = the list without its first genre
      const others = result.shared.slice(1);
      if (others.length > 0) {
        resultText += " (and also play " + others.join(", ") + ")";
      }
    }
  } catch (error) {
    resultText = "Could not reach server.py - is it running?";
    console.log("Match failed:", error);
  }
}


// ======================================================================
// 4) DRAWING
// ======================================================================

// How much we scale the design so it fits under the toggle (1 = the same size as in Figma)
function designScale() {
  // min() takes the smaller of the two, so the design fits BOTH the width and the height
  // without being stretched (the same scale is used in both directions)
  return min(width / DESIGN_WIDTH, (height - TOGGLE_HEIGHT) / DESIGN_HEIGHT);
}
// Where the scaled design starts, so it sits in the middle of the window, below the toggle
function designLeft() {
  return (width - DESIGN_WIDTH * designScale()) / 2;
}
function designTop() {
  return TOGGLE_HEIGHT + (height - TOGGLE_HEIGHT - DESIGN_HEIGHT * designScale()) / 2;
}

// Draws the whole matchmaker. sketch.js calls this in draw() when the toggle says "matchmaker".
function drawMatchmaker() {
  drawBackground();

  // From here on we draw in design pixels: move to where the design starts, and scale it
  // push() saves the current drawing settings; pop() below puts them back, so the move and scale
  // don't affect anything drawn later
  push();
  translate(designLeft(), designTop());
  scale(designScale());

  drawTitle();
  drawTexts();
  drawInputBox();
  drawMeter();

  pop();
}

// The background gradient: one thin line per pixel row, each a bit more blue than the one above
function drawBackground() {
  for (let y = 0; y < height; y++) {
    const amount = y / height;                       // 0 at the top, 1 at the bottom
    // lerpColor mixes two colours: amount 0 = all BG_TOP, 1 = all BG_BOTTOM, 0.5 = half of each
    stroke(lerpColor(color(BG_TOP), color(BG_BOTTOM), amount));
    line(0, y, width, y);
  }
}

// "Matchmaking Meter" in a handwriting font, with a blue glow around the letters
function drawTitle() {
  noStroke();
  fill(TITLE_GREY);
  textFont("Island Moments");     // loaded from Google Fonts in index.html
  textStyle(NORMAL);
  textSize(155.936);
  textAlign(LEFT, TOP);

  // drawingContext is the browser's own drawing tool that p5 uses. It can make a glow (a shadow
  // with no offset). p5 itself can't, so we use it directly here and turn it off right after.
  drawingContext.shadowColor = BLUE;
  drawingContext.shadowBlur = 12;
  text("Matchmaking Meter", 60.06, 61.22);
  drawingContext.shadowBlur = 0;
}

// The two paragraphs under the title
function drawTexts() {
  noStroke();
  fill(TEXT_WHITE);
  textFont("Inter");
  textStyle(ITALIC);
  textSize(34.652);
  textLeading(34.652 * 1.3);     // space between lines: 1.3 x the text size, like in Figma
  textAlign(LEFT, TOP);

  // text(words, x, y, width) wraps the words onto new lines when they reach the width.
  // "\n" starts a new line.
  text("Let cupid tell you how compatible you are with that secret person you have been dying to play with " +
       "OR find out whether your new dream duo partner is the perfect match for you.\n" +
       "Type both your usernames into the love calculator and find the truth...",
       60.06, 229.86, 1149.305);
  text("Both usernames will be carefully analyzed in our special network.\n" +
       "Let the love calculator work its magic...",
       60.06, 483.4, 1149.305);
}

// The blue box with the two labels. (The text fields and button inside it are HTML, see part 3.)
function drawInputBox() {
  noFill();
  stroke(BLUE);
  strokeWeight(2.888);
  rect(60.06, 612.77, 1077.69, 236.214);

  noStroke();
  fill(TEXT_WHITE);
  textFont("Inter");
  textStyle(BOLDITALIC);
  textSize(24.257);
  textLeading(24.257 * 1.2);
  textAlign(LEFT, TOP);
  text("Your user name:", 138.03, 676.3);
  text("Your (dream) partners\nuser name:", 488.02, 644.53);

  // The result of the last match, under the box
  textStyle(ITALIC);
  text(resultText, 60.06, 870);
}

// The meter on the right: tick lines, glass tube, the coloured steam inside it, the
// Steam heart (ball + logo) at the bottom, and the percentages. Drawn back to front, like layers in Figma.
function drawMeter() {
  // Tick lines (behind the tube)
  image(ticksImage, 1289.65, 88.95, 97.609, 553.283);

  // The glass tube. The image itself has square corners, but in Figma it is cut to the rounded
  // shape of the tube. beginClip()/endClip() do the same here: everything drawn after them only
  // shows inside the shape drawn between them. pop() turns the clipping off again.
  push();
  beginClip();
  rect(1251.53, 84.9, 86.053, 675.722, 57.754);   // the rounded shape of the tube
  endClip();
  image(tubeImage, 1251.53, 84.9, 86.053, 675.722);
  pop();

  // The steam, in the colour of the genre that adds the most to the score. shownScore moves 5% of the way to
  // targetScore each frame, so the meter fills up smoothly instead of jumping.
  shownScore = lerp(shownScore, targetScore, 0.05);
  drawSteam(meterY(shownScore));      // see part 5 below

  // The dark border around the tube (on top of the steam)
  noFill();
  stroke(DARK_BLUE);
  strokeWeight(4.043);
  rect(1251.53, 84.9, 86.053, 675.722, 57.754);

  // The Steam heart (the ball with the Steam logo on it) at the bottom of the tube, like in Figma
  drawSteamHeart(1294.69, 751.4);     // 1294.69 = the middle of the tube and the ball

  // The labels 10% ... 100% next to the tick lines
  noStroke();
  fill(PERCENT_COLOR);
  textFont("Instrument Sans");
  textStyle(BOLDITALIC);
  textSize(24.257);
  textAlign(LEFT, CENTER);
  for (let percent = 10; percent <= 100; percent += 10) {   // 10, 20, 30 ... 100
    text(percent + "%", 1395.34, meterY(percent));
  }
}

// The Steam heart: the dark blue ball, with the Steam logo on top of it.
// The logo is made of two halves that overlap, each turned 12.5 degrees, and the right half is
// the left half mirrored. (x, y) is the middle of the whole heart.
// The two halves sit 18.67 pixels to the left and right of the middle (measured in Figma).
function drawSteamHeart(x, y) {
  // imageMode(CENTER): the x and y of image() are now the MIDDLE of the image, not its corner
  imageMode(CENTER);
  angleMode(DEGREES);

  // The ball behind the logo
  image(bulbImage, x, y, 195.786, 195.786);

  // To turn an image around its middle: move to the middle, rotate, then draw it centred on (0, 0)

  push();
  translate(x - 18.67, y);           // middle of the left half
  rotate(12.5);
  image(logoLeftImage, 0, 0, 140.974, 140.132);
  pop();

  push();
  translate(x + 18.67, y);           // middle of the right half
  rotate(-12.5);
  scale(-1, 1);                      // mirror it left-right
  image(logoRightImage, 0, 0, 140.974, 140.132);
  pop();

  imageMode(CORNER);                 // back to normal, so other images aren't affected
  angleMode(RADIANS);                // the physics in sketch.js uses radians
}


// ======================================================================
// 5) STEAM - the coloured "steam" that fills the tube
// ======================================================================
// The steam is ONLY particles: lots of soft puffs that rise from the ball, sway from side to side,
// grow bigger, and drift a little past the score line as wisps before they fade away.
// They are clipped to the glass tube, so the steam never leaks out of it.

let puffs = [];                 // all the puffs of steam that are flying right now
const PUFFS_PER_FRAME = 2;      // how many new puffs come out of the ball each frame
const WISP_HEIGHT = 30;         // how far (pixels) the puffs drift above the score line before they are gone
const STEAM_BOTTOM = 745;       // where the puffs start: inside the ball (y in design pixels)
const TUBE_LEFT = 1258;         // the inside of the glass tube, so the puffs start inside it
const TUBE_RIGHT = 1331;

// Draws the steam up to topY (the y of the score on the meter)
function drawSteam(topY) {
  // Nothing to show before the first match (or while the meter is empty)
  if (shownScore < 0.5) {
    puffs = [];
    return;
  }

  // Everything in here is only visible inside the rounded tube (see the tube in drawMeter)
  push();
  beginClip();
  rect(1251.53, 84.9, 86.053, 675.722, 57.754);
  endClip();
  noStroke();

  // color() makes a colour we can change: setAlpha() sets how see-through it is (0 = invisible, 255 = solid)
  const steamColor = color(meterColor);

  // The puffs. First make new ones at the bottom...
  for (let i = 0; i < PUFFS_PER_FRAME; i++) {
    puffs.push({
      x: random(TUBE_LEFT, TUBE_RIGHT),
      y: STEAM_BOTTOM,
      size: random(20, 36),           // diameter: starts small...
      grow: random(0.2, 0.5),         // ...and grows this much each frame, like steam spreading out
      speed: random(2.5, 5),          // how fast it rises (pixels per frame)
      wobble: random(1000),           // a random starting point, so the puffs don't all sway together
    });
  }

  // ...then move, draw and remove them
  for (const puff of puffs) {
    puff.y -= puff.speed;             // y gets smaller = the puff moves UP (y = 0 is the top of the screen)
    // Sway from side to side. sin() goes smoothly between -1 and 1, so the puff drifts left and right.
    puff.x += sin(frameCount * 0.05 + puff.wobble) * 0.6;
    puff.size += puff.grow;

    // Fade out from 60 pixels below the score line to WISP_HEIGHT above it, so the top of
    // the steam is soft and wispy instead of a hard edge.
    // map() turns "how far below the end" (0 to 60 + WISP_HEIGHT pixels) into "how visible" (0 to 45).
    // constrain() keeps the number between 0 and 45.
    const alpha = constrain(map(puff.y - (topY - WISP_HEIGHT), 0, 60 + WISP_HEIGHT, 0, 45), 0, 45);

    // Each puff is two circles: a big faint one, and a smaller, lighter one in the middle.
    // Lots of these on top of each other look soft and cloudy.
    steamColor.setAlpha(alpha);
    fill(steamColor);
    circle(puff.x, puff.y, puff.size);
    const lighter = lerpColor(color(meterColor), color(255), 0.4);   // the steam colour mixed 40% with white
    lighter.setAlpha(alpha * 0.8);
    fill(lighter);
    circle(puff.x, puff.y, puff.size * 0.55);
  }

  // Keep only the puffs that haven't drifted all the way past the score line yet.
  // filter() makes a new list with only the puffs where the test is true.
  puffs = puffs.filter(puff => puff.y > topY - WISP_HEIGHT);

  pop();   // turns the clipping off again
}
