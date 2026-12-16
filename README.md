# Baduk Buddies

The game of Go (Baduk) as a Windows desktop app.

- **vs Computer**: 50 levels with 10 characters.
  - Levels 1–20 are on a 9×9 board, levels 21–35 on 13×13, and levels 36–50 on 19×19.
  - Win a level to unlock the next one. Each win earns 1–3 stars.
- **vs Player**: two players on one screen.
  - Board size 9×9, 13×13 or 19×19.
  - Optional player names, handicap stones and komi.
- **Two looks**: *Cartoon* (bright colours, stones with faces) and *Clean* (minimal and flat). Switch any time with the 🎨 button or the `T` key.
- Hints, undo, pass and resign.
- Automatic dead-stone detection when counting. You can click a group to mark it dead or alive.
- Area scoring.
- Sound effects are generated in code, so there are no audio files.

## Run

```bash
npm install
npm start
```

## Build the Windows app

```bash
npm run dist
```

Output goes to `dist/`:

- `Baduk Buddies Setup 1.0.0.exe` is the installer.
- `BadukBuddies-Portable-1.0.0.exe` runs without installing.

`npm run pack` builds an unpacked folder only, at `dist/win-unpacked/`.

## Test

```bash
npm test
```

This checks the rules (capture, ko, suicide, scoring, undo and handicap) and benchmarks the AI.

## How the AI works

`src/ai.js` uses Monte-Carlo tree search with RAVE.

- Opening and tactical priors cover capture, escaping atari, avoiding self-atari and corner openings.
- Playouts are light and tactical, and never fill the AI's own eyes.
- It runs in a Web Worker (`src/ai-worker.js`), so the window stays responsive while it thinks.
- Difficulty per level (`src/levels.js`) is set by:
  - the number of playouts, from 40 up to 20,000;
  - a "noise" setting that makes low levels sometimes choose a weaker move.
- The AI passes when it has nothing useful left to play, and resigns when it is clearly lost.

## Files

| File | Purpose |
|---|---|
| `main.js` | Electron window |
| `src/index.html`, `src/styles.css` | UI and both themes |
| `src/app.js` | Screens, board rendering (SVG), game flow |
| `src/engine.js` | Go rules engine |
| `src/ai.js`, `src/ai-worker.js` | Computer opponent |
| `src/levels.js` | The 50 levels |
| `src/sound.js` | Synthesized sound effects |
| `scripts/make-icon.js` | Generates `build/icon.png` |

## Shortcuts

| Key | Action |
|---|---|
| `P` | Pass |
| `U` / `Ctrl+Z` | Undo |
| `H` | Hint |
| `T` | Switch theme |
| `M` | Sound on/off |
| `F11` | Fullscreen |
| `Esc` | Back |

Progress and settings are saved automatically.
