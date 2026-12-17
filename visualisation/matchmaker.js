// matchmaker.js - the Matchmaking Meter, the "love calculator" screen.
// Type two user names, click "get steamy", and the meter fills with steam up to their match score.
// Leave the partner empty and the server finds your dream duo instead.
// Rebuilt from the Figma design "Love calculator".
//
// Sections, one job each:
//   1) LOOKS    - colours and images from Figma
//   2) LAYOUT   - turning Figma positions into positions in the window
//   3) INPUTS   - the two text fields and the "get steamy" button
//   4) MATCH    - asking server.py for the score, and turning the answer into what we show
//   5) DRAWING  - drawMatchmaker(), which sketch.js calls instead of drawing the network
//   6) STEAM    - the coloured puffs of steam that fill the meter
//
// The screen is switched on and off by the toggle in sketch.js (section 6 there).


// ======================================================================
// 1) LOOKS - copied from the Figma design
// ======================================================================

// Background: dark grey with a see-through blue gradient on top, already mixed into two colours
const BG_TOP = "#222a37";
const BG_BOTTOM = "#253b4c";

const BLUE = "#137cad";          // the box around the inputs, and the glow around the title
const DARK_BLUE = "#0b1b33";     // the border of the tube
const PERCENT_COLOR = "#3d7393"; // the 10% ... 100% labels (in Figma a gradient from #137cad to #666)
const TEXT_WHITE = "#ffffff";
const TITLE_GREY = "#d9d9d9";
const METER_GREEN = "#3cbf3c";   // the steam before the first match (between the two greens of the button)

let tubeImage;        // the silver glass tube
let ticksImage;       // one line per 10% next to the tube
let bulbImage;        // the dark blue ball at the bottom
let logoLeftImage;    // the Steam logo is two overlapping halves
let logoRightImage;

// Called from preload() in sketch.js, so the images are ready before anything is drawn
function preloadMatchmaker() {
  tubeImage = loadImage("assets/steam-tube.png");
  ticksImage = loadImage("assets/meter-ticks.svg");
  bulbImage = loadImage("assets/bulb.svg");
  logoLeftImage = loadImage("assets/logo-left.svg");
  logoRightImage = loadImage("assets/logo-right.svg");
}


// ======================================================================
// 2) LAYOUT - from Figma pixels to window pixels
// ======================================================================
// Every position in this file is the EXACT number from the 1512 x 982 Figma frame. The whole design
// is then scaled to fit the window. Why: to move something, you can look it up in Figma and type it in,
// and it still fits every screen size.

const DESIGN_WIDTH = 1512;
const DESIGN_HEIGHT = 982;

// The glass tube's shape, in design pixels. Used three times (clipping the image, clipping the steam,
// and the border), so it's written once here and the three can never disagree.
const TUBE = { x: 1251.53, y: 84.9, w: 86.053, h: 675.722, corner: 57.754 };

function tubeShape() {
  rect(TUBE.x, TUBE.y, TUBE.w, TUBE.h, TUBE.corner);
}

// How much the design is scaled (1 = the size in Figma).
// min() makes it fit BOTH the width and the height, without stretching it.
function designScale() {
  return min(width / DESIGN_WIDTH, (height - TOGGLE_HEIGHT) / DESIGN_HEIGHT);
}

// Where the scaled design starts, so it sits in the middle of the window, below the toggle
function designLeft() {
  return (width - DESIGN_WIDTH * designScale()) / 2;
}
function designTop() {
  return TOGGLE_HEIGHT + (height - TOGGLE_HEIGHT - DESIGN_HEIGHT * designScale()) / 2;
}

// The y of a percentage on the meter. Read off the design: "10%" is at y=610 and "100%" at y=90.
// map() spreads the other percentages evenly between them.
function meterY(percent) {
  return map(percent, 10, 100, 610, 90);
}

// The text fields and the button are HTML, which doesn't scale with the canvas. This puts them on
// the same spot as in Figma, at the same scale as the drawing. Called again when the window resizes.
// The numbers are x, y, width, height and font size from Figma.
function placeMatchmakerInputs() {
  placeElement(userInput, 133.99, 716.15, 299.743, 54.289, 22);
  placeElement(partnerInput, 488.02, 716.15, 299.743, 54.289, 22);
  placeElement(matchButton, 853.6, 681.5, 231.594, 110.888, 25.989);
}

function placeElement(element, x, y, w, h, fontSize) {
  const s = designScale();
  // The same sum translate() + scale() do for the drawing, so HTML and drawing line up exactly
  element.position(designLeft() + x * s, designTop() + y * s);
  element.size(w * s, h * s);
  element.style("font-size", fontSize * s + "px");
}


// ======================================================================
// 3) INPUTS - the text fields and the button
// ======================================================================

let userInput;        // "Your user name"
let partnerInput;     // "Your (dream) partners user name"
let matchButton;      // "get steamy"

// Called from setup() in sketch.js
function setupMatchmaker() {
  userInput = createInput("");
  userInput.class("love-input");               // the look is in style.css
  userInput.attribute("list", "player-names"); // suggest names, so nobody has to guess the spelling

  partnerInput = createInput("");
  partnerInput.class("love-input");
  partnerInput.attribute("list", "player-names");

  matchButton = createButton("get steamy");
  matchButton.class("love-button");
  matchButton.mousePressed(findMatch);

  // Enter works too, because that's what people expect after typing in a field
  for (const input of [userInput, partnerInput]) {
    input.elt.addEventListener("keydown", event => {
      if (event.key === "Enter") findMatch();
    });
  }

  // A <datalist> is the browser's own list of suggestions under a text field
  createElement("datalist").id("player-names");

  placeMatchmakerInputs();
}

// Shows or hides this screen's HTML elements (called by the toggle in sketch.js)
function showMatchmaker(visible) {
  for (const element of [userInput, partnerInput, matchButton]) {
    if (visible) element.show();
    else element.hide();
  }
  // Refreshed every time the screen opens, so players from a scan just now are suggested too
  if (visible) fillNameSuggestions();
}

function fillNameSuggestions() {
  // nodes is the list of players from sketch.js; each name becomes one <option>
  const names = nodes.map(node => `<option value="${node.name}">`);
  select("#player-names").html(names.join(""));
}


// ======================================================================
// 4) MATCH - asking the server, and what we show
// ======================================================================
// The score is worked out in fetch.py (match_players), so the matchmaker and the Python code can never
// disagree. This section only asks for it and sets the three things the drawing shows:
// targetScore (how full the meter is), meterColor (the steam) and resultText (the line under the box).

let shownScore = 0;   // what the meter shows right now; it moves slowly towards targetScore
let targetScore = 0;  // the score from the server
let resultText = "";  // e.g. "orb + Bob: 73%  -  you both love Shooter"
let meterColor = METER_GREEN;

// Called when you click "get steamy"
async function findMatch() {
  const name1 = userInput.value().trim();
  const name2 = partnerInput.value().trim();
  if (name1 === "") {
    resultText = "Type your user name first";
    return;
  }
  const dreamDuo = name2 === "";   // no partner typed: the server looks for the best match

  // encodeURIComponent keeps names with spaces or & in them from breaking the URL
  let url = "/match?player1=" + encodeURIComponent(name1);
  if (dreamDuo) {
    resultText = "Cupid is searching the whole network for your dream duo...";
  } else {
    url += "&player2=" + encodeURIComponent(name2);
    resultText = "Cupid is thinking...";
  }
  targetScore = 0;    // empty the meter while we wait, so an old score isn't mistaken for the new one

  try {
    const response = await fetch(url);
    const result = await response.json();   // {name1, name2, score, shared} or {error}
    if (!response.ok) {
      resultText = result.error;            // e.g. "Nobody called 'xyz' in the network"
      return;
    }
    showMatchResult(result, dreamDuo);
  } catch (error) {
    resultText = "Could not reach server.py - is it running?";
    console.log("Match failed:", error);
  }
}

// Turns the server's answer into what the screen shows.
// result.shared = the genres that add the most to the score, biggest first (empty if they share none).
function showMatchResult(result, dreamDuo) {
  targetScore = result.score;   // the meter starts filling up (see drawMeter)

  // The steam gets the colour of their biggest shared genre, the same colour it has in the network,
  // so the two screens tell the same story
  if (result.shared.length > 0) {
    meterColor = GENRE_COLORS[result.shared[0]] || UNKNOWN_GENRE_COLOR;
  }

  if (dreamDuo) {
    resultText = `Your dream duo is ${result.name2}: ${result.score}%`;
    partnerInput.value(result.name2);   // so you can see who it is, and look them up again
  } else {
    resultText = `${result.name1} + ${result.name2}: ${result.score}%`;
  }
  if (result.shared.length > 0) {
    resultText += "  -  you both love " + result.shared[0];
    const others = result.shared.slice(1);   // the list without its first genre
    if (others.length > 0) resultText += " (and also play " + others.join(", ") + ")";
  }
}


// ======================================================================
// 5) DRAWING
// ======================================================================
// Everything is drawn back to front, like the layers in Figma.

// Called by draw() in sketch.js when the toggle says "matchmaker"
function drawMatchmaker() {
  drawBackground();

  // From here on we draw in Figma pixels: move to where the design starts and scale it (see LAYOUT).
  // push() and pop() keep the move and scale from affecting anything drawn later.
  push();
  translate(designLeft(), designTop());
  scale(designScale());
  drawTitle();
  drawTexts();
  drawInputBox();
  drawMeter();
  pop();
}

// p5 has no gradient fill, so we draw one thin line per pixel row, each a bit bluer than the last
function drawBackground() {
  for (let y = 0; y < height; y++) {
    stroke(lerpColor(color(BG_TOP), color(BG_BOTTOM), y / height));
    line(0, y, width, y);
  }
}

// "Matchmaking Meter" in a handwriting font with a blue glow
function drawTitle() {
  noStroke();
  fill(TITLE_GREY);
  textFont("Island Moments");     // loaded from Google Fonts in index.html
  textStyle(NORMAL);
  textSize(155.936);
  textAlign(LEFT, TOP);

  // p5 can't make a glow, but the browser's own drawing tool (drawingContext) can: a shadow with
  // no offset. It's turned off right after, or everything else would glow too.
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
  textAlign(LEFT, TOP);

  // text(words, x, y, width) wraps onto a new line at the width, like a text box in Figma.
  // "\n" starts a new line.
  textLeading(34.652 * 1.2);     // line spacing: 1.2 x the text size, like in Figma
  text("Let cupid tell you how compatible you are with that secret person you have been dying to play with. " +
       "Type both your usernames into the love calculator and find the truth...\n" +
       "OR find your new secret dream duo partner. Add your username in the first bar, " +
       "leaving the other empty to reveal your perfect partner.",
       60.06, 259.9, 1149.305);
  // The first paragraph wraps onto 5 lines of 41.6 pixels, so it ends at about y = 468. The second
  // paragraph starts at 480, just below it, and its 2 lines end at about 573, above the input box (613).
  // p5 can't tell us where wrapped text ends, so if you lengthen the first paragraph, move this one down too.
  textLeading(34.652 * 1.48);    // the last paragraph has wider line spacing in Figma
  text("Usernames will be carefully analyzed in our special network.\n" +
       "Let the calculator work its magic!",
       60.06, 480, 1149.305);
}

// The blue box with the two labels, and the result line under it.
// (The text fields and button inside the box are HTML, see INPUTS.)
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

  textStyle(ITALIC);
  text(resultText, 60.06, 870);
}

// The meter on the right: tick lines, glass tube, steam, tube border, Steam heart and percentages
function drawMeter() {
  image(ticksImage, 1289.65, 88.95, 97.609, 553.283);   // behind the tube

  // The tube image has square corners; in Figma it's cut to the rounded tube shape.
  // beginClip()/endClip() do the same: what's drawn after them only shows inside the shape.
  push();
  beginClip();
  tubeShape();
  endClip();
  image(tubeImage, TUBE.x, TUBE.y, TUBE.w, TUBE.h);
  pop();   // turns the clipping off again

  // shownScore moves 5% of the way to targetScore each frame, so the meter fills up smoothly
  shownScore = lerp(shownScore, targetScore, 0.05);
  drawSteam(meterY(shownScore));

  // The border goes on top of the steam, so the steam looks like it's inside the glass
  noFill();
  stroke(DARK_BLUE);
  strokeWeight(4.043);
  tubeShape();

  drawSteamHeart(1294.69, 751.4);   // 1294.69 = the middle of the tube

  noStroke();
  fill(PERCENT_COLOR);
  textFont("Instrument Sans");
  textStyle(BOLDITALIC);
  textSize(24.257);
  textAlign(LEFT, CENTER);
  for (let percent = 10; percent <= 100; percent += 10) {
    text(percent + "%", 1395.34, meterY(percent));
  }
}

// The dark blue ball with the Steam logo on it, with its middle at (x, y).
// The logo is two halves, each turned 12.5 degrees, 18.67 pixels left and right of the middle
// (measured in Figma). The right half is the left half mirrored.
function drawSteamHeart(x, y) {
  // CENTER: image() now places the MIDDLE of the image at x, y, which is what rotating needs
  imageMode(CENTER);
  angleMode(DEGREES);   // Figma gives the angle in degrees

  image(bulbImage, x, y, 195.786, 195.786);

  // To turn an image around its own middle: move there, rotate, then draw it at (0, 0)
  push();
  translate(x - 18.67, y);
  rotate(12.5);
  image(logoLeftImage, 0, 0, 140.974, 140.132);
  pop();

  push();
  translate(x + 18.67, y);
  rotate(-12.5);
  scale(-1, 1);   // mirror left-right
  image(logoRightImage, 0, 0, 140.974, 140.132);
  pop();

  // Put both settings back, so other images and anything that rotates aren't affected
  imageMode(CORNER);
  angleMode(RADIANS);
}


// ======================================================================
// 6) STEAM - the puffs that fill the tube
// ======================================================================
// The "liquid" in the meter is made only of particles: soft puffs that rise from the ball, sway,
// grow, and fade out a little above the score line. Why particles and not a filled rectangle:
// it looks like real steam, and the soft wisps at the top make the score line feel alive.
// They are clipped to the tube, so the steam never leaks out of the glass.

let puffs = [];                 // the puffs flying right now
const PUFFS_PER_FRAME = 2;      // new puffs per frame: more = thicker steam, but slower drawing
const WISP_HEIGHT = 30;         // how far above the score line the puffs drift before they're gone
const STEAM_BOTTOM = 745;       // where puffs start: inside the ball
const TUBE_LEFT = 1258;         // the inside walls of the tube, so new puffs start inside the glass
const TUBE_RIGHT = 1331;

// Draws the steam up to topY (the y of the score on the meter)
function drawSteam(topY) {
  // Nothing before the first match: an empty meter should look empty
  if (shownScore < 0.5) {
    puffs = [];
    return;
  }

  push();
  beginClip();
  tubeShape();
  endClip();
  noStroke();

  addPuffs();
  for (const puff of puffs) {
    movePuff(puff);
    drawPuff(puff, topY);
  }
  // Forget the puffs that have drifted past the top, or the list would grow forever
  puffs = puffs.filter(puff => puff.y > topY - WISP_HEIGHT);

  pop();   // turns the clipping off again
}

// New puffs at the bottom. Every puff gets its own random size and speed, so the steam looks natural.
function addPuffs() {
  for (let i = 0; i < PUFFS_PER_FRAME; i++) {
    puffs.push({
      x: random(TUBE_LEFT, TUBE_RIGHT),
      y: STEAM_BOTTOM,
      size: random(20, 36),
      grow: random(0.2, 0.5),   // the puff spreads out as it rises, like steam does
      speed: random(2.5, 5),    // pixels per frame upwards
      wobble: random(1000),     // a random start for the sway, so the puffs don't all sway together
    });
  }
}

function movePuff(puff) {
  puff.y -= puff.speed;   // y = 0 is the top of the screen, so a smaller y is higher up
  // sin() goes smoothly between -1 and 1, so the puff drifts left and right
  puff.x += sin(frameCount * 0.05 + puff.wobble) * 0.6;
  puff.size += puff.grow;
}

// Each puff is two circles: a big faint one and a smaller, lighter one in the middle.
// Lots of these on top of each other look soft and cloudy.
function drawPuff(puff, topY) {
  // Fade out from 60 pixels below the score line to WISP_HEIGHT above it, so the top of the steam is
  // soft instead of a hard edge. Fully visible (45 of 255) below that; very faint, because hundreds overlap.
  const alpha = constrain(map(puff.y - (topY - WISP_HEIGHT), 0, 60 + WISP_HEIGHT, 0, 45), 0, 45);

  const steamColor = color(meterColor);   // color() so we can change how see-through it is
  steamColor.setAlpha(alpha);
  fill(steamColor);
  circle(puff.x, puff.y, puff.size);

  const lighter = lerpColor(color(meterColor), color(255), 0.4);   // 40% mixed with white
  lighter.setAlpha(alpha * 0.8);
  fill(lighter);
  circle(puff.x, puff.y, puff.size * 0.55);
}
