# Prism Tactics

A same-screen competitive **laser ricochet strategy game** for **1v1** or **2v2 team play**.

All information is open on a 9×9 grid—no screen-peeking issues, no build step required, and every rotation reshapes the geometry for both teams.

## Quick Start

### Option 1: Open Directly
Open [`index.html`](index.html) in any modern web browser.

### Option 2: Run a Local Server (Python)
```bash
python -m http.server 8000
```
Then open `http://localhost:8000` in your browser.

## Game Modes & Options
- **1v1 Duel:** Each player controls 1 Emitter and defends one 3-HP Core.
- **2v2 Teams (`C1 → R1 → C2 → R2`):** Each player owns their own Emitter and pieces while defending two 2-HP Cores per team. Try playing with **no table talk** so teammates must coordinate purely through the angles on the board.
- **Arena Layouts:** `Classic`, `Crossroads`, and `Fortress`.
- **Turn Timer:** `Off`, `20s`, `35s`, or `60s` (auto-fires on timeout).
- **Laser Targeting Assist:** `Off (Pure)` for full mental calculation, `1-Bounce`, or `Full Path`.

## Rules & Pieces

### Turn Structure
On your turn, perform **one** action, after which **your Emitter fires automatically**:
1. **Place** a piece from your reserve onto any empty square.
2. **Move** one of your own pieces 1 square orthogonally (up, down, left, or right).
3. **Rotate** one of your own pieces (or your Emitter) 90°.
4. **Fire Emitter** directly without moving or placing.

### Pieces
- **Mirror (`/` or `\`)**: Reflects incoming laser beams 90°.
- **Splitter (dashed prism)**: Reflects incoming beams 90° *and* lets a second beam pass straight through.
- **Aegis Shield**: Blocks beams hitting its thick armored front face; **shatters** if struck from the side or back.
- **Emitter**: Fires a laser at the end of its owner's turn (can be rotated 90°).
- **Core**: Takes 1 damage per turn when struck by *any* beam (including friendly fire). Destroy all enemy Cores to win.

## Controls
- **Click** a reserve piece, then click an empty square to place it (`Q` / `R` or right-click to rotate angle before placing).
- **Click** your piece on the board to move to a highlighted adjacent square or rotate it.
- **Right-click** any of your rotatable pieces on the board for an instant 90° rotation and fire.
- **Keyboard shortcuts:** `Q` / `R` rotate • `Space` fire without moving • `Esc` deselect.

## Project Structure
- [`index.html`](index.html) — Game UI, match setup modal, rules modal, and victory screen.
- [`style.css`](style.css) — Dark tactical theme and responsive arena layout.
- [`engine.js`](engine.js) — Deterministic board rules, turn rotation, and loop-safe laser raytracer.
- [`game.js`](game.js) — Canvas renderer, animated laser beams, Web Audio SFX, and input handling.
- [`tests/engine.test.js`](tests/engine.test.js) — Unit tests for reflections, shield flanking, loop safety, 1v1 win conditions, and 2v2 turn order.

## Running Tests (Node.js)
```bash
node tests/engine.test.js
```
