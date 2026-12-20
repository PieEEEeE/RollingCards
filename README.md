# RollingCards

A tactile, zero-dependency random card shuffler inspired by Wheel of Names (`wheelofnames.com`). Add any list of names, dinner ideas, team icebreakers, or items—one per line—and pick a winner with animated card shuffles.

**Live Site:** https://pieeeeee.github.io/RollingCards/

## Features

- **Three Shuffle & Draw Modes**
  - **Riffle**: Two-pass 3D card-table riffle shuffle with split piles, interleaved bridge arcs, spotlight deal, and a 3D reveal flip.
  - **Roll**: Horizontal rolling ribbon of cards gliding beneath antique-brass center pointers with quintic ease-out slowdown and wooden tick audio.
  - **Fan Pick**: Shuffles face-down mystery cards into an interactive fan so you can click (or tab + press Enter) to pick and flip any card yourself.
- **Wheel-of-Names Style Editor**
  - Edit one entry per line with live card-count sync and instant preview.
  - Repeat an entry on multiple lines to weight its odds.
  - Quick toolbar: **Shuffle** list order, **Sort A–Z**, curated **Presets**, **Clear** (with Undo toast), and **Restore All** for removed winners.
  - Optional **Remove winner after draw** toggle (draw without replacement).
- **Results History**: Records every draw with draw number, suit motif, mode, and time. Copy or clear history anytime.
- **Polished Table Experience**:
  - Three heritage card-back designs (Crimson, Navy, Forest) and three animation speeds (Fast, Normal, Suspense).
  - Synthesized Web Audio sound effects (card flicks, ribbon ticks, flips, and reveal chime) plus optional confetti burst.
  - **Shareable deck links** via UTF-8-safe URL hash encoding (`#deck=...`) and automatic `localStorage` persistence.
  - Keyboard shortcuts (`Space` or `Ctrl/Cmd+Enter` to shuffle & draw, `Esc` to close modals) and desktop **Focus Mode**.
  - Optional **Reduce animations** toggle in Settings, and cryptographically uniform randomness (`crypto.getRandomValues` with rejection sampling).

## Run Locally

No build step or package installation is needed. Serve the directory with any static HTTP server:

```bash
python3 -m http.server 8765
```

Then open `http://localhost:8765` in your browser.

## Run Unit Tests

Core deck logic, Fisher-Yates shuffling, duplicate removal, typography scaling, and URL-hash encoding are covered using Node's built-in test runner:

```bash
node --test tests/deck.test.mjs
```
