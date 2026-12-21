# RollingCards

A tactile, zero-dependency random card shuffler inspired by Wheel of Names (`wheelofnames.com`). Add any list of names, dinner ideas, team icebreakers, or items—one per line—and pick a winner (or deal an entire hand) with animated card shuffles.

**Live Site:** https://pieeeeee.github.io/RollingCards/

## Features

- **Four Shuffle & Draw Modes**
  - **Riffle**: Two-pass 3D card-table riffle shuffle with split piles, interleaved bridge arcs, spotlight deal, and a 3D reveal flip.
  - **Wash**: Casino-style table wash that flips cards face-down, swirls them organically across the felt with soft brushing audio, squares the deck, and deals the winner(s).
  - **Roll**: Horizontal rolling ribbon of cards gliding beneath antique-brass center pointers with quintic ease-out slowdown and wooden tick audio.
  - **Pick (Fan Pick)**: Shuffles face-down mystery cards into an interactive fan so you can click (or tab + press Enter) to pick and flip card(s) yourself.
- **Multi-Card Hand Draws (`1`, `2`, `3`, `5`)**: Deal a single winner or a full multi-card hand without replacement across every shuffle mode—great for picking teams, chores, or prompts.
- **Wheel-of-Names Style Editor & Custom Deck Library**
  - Edit one entry per line with live card-count sync and instant preview.
  - Weight a card's odds with inline multipliers like `Pizza *3` or by repeating lines.
  - Quick toolbar: **Shuffle** list order, **Sort A–Z**, **Decks** library (save, load, and delete your own custom decks alongside 6 starter presets), **Clear** (with Undo toast), and **Restore All** for removed winners.
  - Optional **Remove winner after draw** toggle (draw without replacement).
- **Results History & Tally Leaderboard**: Switch between chronological **History** (with draw number, suit motif, mode, and time) and a **Tally** view showing draw counts, win percentages, and progress bars. Copy or clear anytime.
- **Customizable Table Experience**:
  - Four table felt themes (**Emerald**, **Midnight**, **Burgundy**, **Walnut**), three heritage card-back designs (**Crimson**, **Navy**, **Forest**), and three animation speeds (**Fast**, **Normal**, **Suspense**).
  - Synthesized Web Audio sound effects (card flicks, felt wash swooshes, ribbon ticks, flips, and reveal chime) plus optional confetti burst.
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

Core deck logic, weighted multipliers, Fisher-Yates shuffling, multi-card draws, batch removal, tally aggregation, typography scaling, and URL-hash encoding are covered using Node's built-in test runner:

```bash
node --test tests/deck.test.mjs
```
