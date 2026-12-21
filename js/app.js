/**
 * RollingCards — main application controller.
 * Coordinates deck state, custom saved decks, localStorage persistence,
 * URL hash sharing, multi-card draws, table felt themes, sound/confetti,
 * results history & tally, modals, and keyboard shortcuts.
 */

import {
  DEFAULT_ENTRIES,
  PRESETS,
  computeResultsTally,
  decodeDeckFromHashAsync,
  encodeDeckToCompactHash,
  fisherYatesShuffle,
  getCardSuitMeta,
  parseEntries,
  pickRandomEntries,
  removeMultipleOccurrences,
  sortEntries,
} from './deck.js';
import { SoundEngine } from './audio.js';
import { ConfettiBurst } from './confetti.js';
import { CardStage } from './stage.js';

const STORAGE_KEY = 'rollingcards:v1';

const DEFAULT_SETTINGS = {
  mode: 'riffle', // 'riffle' | 'wash' | 'roll' | 'pick'
  drawCount: 1, // 1 | 2 | 3 | 5
  speed: 'normal', // 'fast' | 'normal' | 'suspense'
  sound: true,
  confetti: true,
  reducedMotion: false,
  cardBack: 'crimson', // 'crimson' | 'navy' | 'forest'
  feltTheme: 'emerald', // 'emerald' | 'midnight' | 'burgundy' | 'walnut'
  autoRemove: false,
};

function loadSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function formatDrawTime(isoString) {
  try {
    return new Date(isoString).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getModeDisplayLabel(mode) {
  if (mode === 'wash') return 'Wash';
  if (mode === 'roll') return 'Roll';
  if (mode === 'pick') return 'Fan Pick';
  return 'Riffle';
}

async function init() {
  // Query DOM elements
  const appShell = document.getElementById('app-shell');
  const stageEl = document.getElementById('card-stage');
  const stageStatus = document.getElementById('stage-status');
  const deckPill = document.getElementById('stage-deck-pill');
  const brandDeckCount = document.getElementById('brand-deck-count');

  const btnShuffleDraw = document.getElementById('btn-shuffle-draw');
  const drawBtnLabel = document.getElementById('draw-btn-label');
  const modeButtons = {
    riffle: document.getElementById('mode-riffle'),
    wash: document.getElementById('mode-wash'),
    roll: document.getElementById('mode-roll'),
    pick: document.getElementById('mode-pick'),
  };
  const drawCountButtons = Array.from(document.querySelectorAll('[data-draw-count]'));

  const btnSound = document.getElementById('btn-sound');
  const soundIconOn = document.getElementById('sound-icon-on');
  const soundIconOff = document.getElementById('sound-icon-off');
  const btnSettings = document.getElementById('btn-settings');
  const settingsPopover = document.getElementById('settings-popover');
  const btnShare = document.getElementById('btn-share');
  const btnFocus = document.getElementById('btn-focus');
  const btnFocusRestore = document.getElementById('btn-focus-restore');

  const tabEntries = document.getElementById('tab-entries');
  const tabResults = document.getElementById('tab-results');
  const panelEntries = document.getElementById('panel-entries');
  const panelResults = document.getElementById('panel-results');
  const entriesCountBadge = document.getElementById('entries-count-badge');
  const resultsCountBadge = document.getElementById('results-count-badge');

  const entriesInput = document.getElementById('entries-input');
  const btnShuffleList = document.getElementById('btn-shuffle-list');
  const btnSortList = document.getElementById('btn-sort-list');
  const btnPresets = document.getElementById('btn-presets');
  const presetsPopover = document.getElementById('presets-popover');
  const btnClearList = document.getElementById('btn-clear-list');

  const restoreBar = document.getElementById('restore-bar');
  const restoreText = document.getElementById('restore-text');
  const btnRestoreRemoved = document.getElementById('btn-restore-removed');
  const toggleAutoRemove = document.getElementById('toggle-auto-remove');

  const btnCopyResults = document.getElementById('btn-copy-results');
  const btnClearResults = document.getElementById('btn-clear-results');
  const btnResultsHistory = document.getElementById('btn-results-history');
  const btnResultsTally = document.getElementById('btn-results-tally');
  const resultsList = document.getElementById('results-list');
  const resultsEmpty = document.getElementById('results-empty');

  const toggleConfetti = document.getElementById('toggle-confetti');
  const toggleReducedMotion = document.getElementById('toggle-reduced-motion');
  const speedButtons = Array.from(document.querySelectorAll('[data-speed]'));
  const backButtons = Array.from(document.querySelectorAll('[data-card-back]'));
  const feltButtons = Array.from(document.querySelectorAll('[data-felt-theme]'));

  const winnerModal = document.getElementById('winner-modal');
  const winnerModalCard = document.getElementById('winner-modal-card');
  const winnerEyebrow = document.getElementById('winner-eyebrow');
  const winnerHeroCard = document.getElementById('winner-hero-card');
  const winnerCornerTop = document.getElementById('winner-corner-top');
  const winnerCornerBottom = document.getElementById('winner-corner-bottom');
  const winnerHeroText = document.getElementById('winner-hero-text');
  const winnerHandGrid = document.getElementById('winner-hand-grid');
  const winnerStatusNote = document.getElementById('winner-status-note');
  const btnWinnerRemove = document.getElementById('btn-winner-remove');
  const btnWinnerKeep = document.getElementById('btn-winner-keep');
  const btnWinnerAgain = document.getElementById('btn-winner-again');

  const toastRegion = document.getElementById('toast-region');
  const confettiCanvas = document.getElementById('confetti-canvas');

  // Hydrate initial state (URL hash deck overrides saved deck when valid)
  const saved = loadSavedState();
  const hashDeck = await decodeDeckFromHashAsync(window.location.hash);

  const state = {
    entriesText:
      hashDeck !== null
        ? hashDeck.join('\n')
        : typeof saved?.entriesText === 'string'
          ? saved.entriesText
          : DEFAULT_ENTRIES.join('\n'),
    entries: [],
    removedEntries: Array.isArray(saved?.removedEntries) ? saved.removedEntries.map(String) : [],
    results: Array.isArray(saved?.results) ? saved.results.slice(0, 200) : [],
    savedDecks: Array.isArray(saved?.savedDecks) ? saved.savedDecks.slice(0, 30) : [],
    settings: {
      ...DEFAULT_SETTINGS,
      ...(saved?.settings && typeof saved.settings === 'object' ? saved.settings : {}),
    },
    activeTab: 'entries',
    resultsView: 'history', // 'history' | 'tally'
    isAnimating: false,
    isAwaitingPick: false,
    isFocusMode: false,
    lastDraw: null, // { winners: [{ value, index }], autoRemoved, removedDone, removedValues }
    lastClearedText: null,
  };
  if (![1, 2, 3, 5].includes(Number(state.settings.drawCount))) {
    state.settings.drawCount = 1;
  } else {
    state.settings.drawCount = Number(state.settings.drawCount);
  }
  state.entries = parseEntries(state.entriesText);

  const sound = new SoundEngine(state.settings.sound);
  const confetti = new ConfettiBurst(
    confettiCanvas,
    Boolean(state.settings.confetti && !state.settings.reducedMotion),
  );

  const stage = new CardStage({
    stageEl,
    deckPillEl: deckPill,
    sound,
    onStageClick: () => {
      if (!state.isAnimating && state.entries.length > 0) {
        startDraw();
      }
    },
    onLoadSample: () => {
      loadPreset('classic');
    },
  });

  function persistState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          entriesText: state.entriesText,
          removedEntries: state.removedEntries,
          results: state.results.slice(0, 200),
          savedDecks: state.savedDecks.slice(0, 30),
          settings: state.settings,
        }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  function showToast(message, { actionLabel = '', onAction = null, duration = 3600 } = {}) {
    toastRegion.replaceChildren();
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');

    const text = document.createElement('span');
    text.textContent = message;
    toast.appendChild(text);

    if (actionLabel && typeof onAction === 'function') {
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'toast-action';
      actionBtn.textContent = actionLabel;
      actionBtn.addEventListener('click', () => {
        onAction();
        toast.remove();
      });
      toast.appendChild(actionBtn);
    }

    toastRegion.appendChild(toast);
    window.setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, duration);
  }

  function setStatusBanner(message) {
    if (!message) {
      stageStatus.classList.remove('is-visible');
      stageStatus.textContent = '';
      return;
    }
    stageStatus.textContent = message;
    stageStatus.classList.add('is-visible');
  }

  function closePopovers() {
    settingsPopover.hidden = true;
    btnSettings.setAttribute('aria-expanded', 'false');
    presetsPopover.hidden = true;
    btnPresets.setAttribute('aria-expanded', 'false');
  }

  /**
   * Populate the Decks popover safely using DOM APIs (Save Current + Saved Decks + Built-in Presets).
   */
  function renderDecksPopover() {
    presetsPopover.replaceChildren();

    // Save current deck form
    const saveForm = document.createElement('form');
    saveForm.className = 'deck-save-form';

    const saveInput = document.createElement('input');
    saveInput.type = 'text';
    saveInput.id = 'input-save-deck-name';
    saveInput.className = 'deck-save-input';
    saveInput.placeholder = 'Save current deck as…';
    saveInput.maxLength = 40;
    saveInput.setAttribute('aria-label', 'Name for saved deck');

    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.id = 'btn-save-deck';
    saveBtn.className = 'deck-save-submit';
    saveBtn.textContent = 'Save';
    saveBtn.disabled = state.entries.length === 0;

    saveForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (state.entries.length === 0) return;
      const name = saveInput.value.trim() || `Custom Deck ${state.savedDecks.length + 1}`;
      const existingIdx = state.savedDecks.findIndex(
        (d) => d.name.toLowerCase() === name.toLowerCase(),
      );
      const record = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        entriesText: state.entriesText,
        count: state.entries.length,
      };
      if (existingIdx >= 0) {
        state.savedDecks.splice(existingIdx, 1);
      }
      state.savedDecks.unshift(record);
      state.savedDecks = state.savedDecks.slice(0, 30);
      persistState();
      renderDecksPopover();
      showToast(`Saved "${name}"`);
    });

    saveForm.append(saveInput, saveBtn);
    presetsPopover.appendChild(saveForm);

    // Saved custom decks section
    if (state.savedDecks.length > 0) {
      const savedHeader = document.createElement('div');
      savedHeader.className = 'popover-section-label';
      savedHeader.textContent = 'Your Saved Decks';
      presetsPopover.appendChild(savedHeader);

      state.savedDecks.forEach((deck) => {
        const row = document.createElement('div');
        row.className = 'saved-deck-row';

        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = 'preset-item';
        const strong = document.createElement('strong');
        strong.textContent = deck.name;
        const span = document.createElement('span');
        const deckCount = parseEntries(deck.entriesText).length;
        span.textContent = `${deckCount} ${deckCount === 1 ? 'card' : 'cards'}`;
        loadBtn.append(strong, span);
        loadBtn.addEventListener('click', () => {
          syncEntriesFromText(deck.entriesText);
          closePopovers();
          showToast(`Loaded "${deck.name}"`);
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'saved-deck-delete';
        delBtn.textContent = '×';
        delBtn.setAttribute('aria-label', `Delete saved deck ${deck.name}`);
        delBtn.title = 'Delete deck';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.savedDecks = state.savedDecks.filter((d) => d.id !== deck.id);
          persistState();
          renderDecksPopover();
          showToast(`Deleted "${deck.name}"`);
        });

        row.append(loadBtn, delBtn);
        presetsPopover.appendChild(row);
      });
    }

    // Built-in presets section
    const presetHeader = document.createElement('div');
    presetHeader.className = 'popover-section-label';
    presetHeader.textContent = 'Starter Presets';
    presetsPopover.appendChild(presetHeader);

    Object.entries(PRESETS).forEach(([key, preset]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-item';
      const strong = document.createElement('strong');
      strong.textContent = preset.label;
      const span = document.createElement('span');
      span.textContent = `${preset.description} (${preset.entries.length})`;
      btn.append(strong, span);
      btn.addEventListener('click', () => {
        loadPreset(key);
        closePopovers();
      });
      presetsPopover.appendChild(btn);
    });
  }

  function updateCountsAndBars() {
    const count = state.entries.length;
    entriesCountBadge.textContent = String(count);
    brandDeckCount.textContent = `${count} ${count === 1 ? 'card' : 'cards'}`;
    resultsCountBadge.textContent = String(state.results.length);

    if (state.removedEntries.length > 0) {
      restoreBar.hidden = false;
      restoreText.textContent = `${state.removedEntries.length} removed`;
    } else {
      restoreBar.hidden = true;
    }

    btnCopyResults.disabled = state.results.length === 0;
    btnClearResults.disabled = state.results.length === 0;
    btnShuffleList.disabled = state.isAnimating || count < 2;
    btnSortList.disabled = state.isAnimating || count < 2;
    btnClearList.disabled = state.isAnimating || state.entriesText.trim().length === 0;
    btnPresets.disabled = state.isAnimating;
    entriesInput.disabled = state.isAnimating;
  }

  function updateControlsUI() {
    // Mode buttons
    Object.entries(modeButtons).forEach(([modeKey, btn]) => {
      if (!btn) return;
      const active = state.settings.mode === modeKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = state.isAnimating;
    });

    // Draw count buttons
    drawCountButtons.forEach((btn) => {
      const num = Number(btn.dataset.drawCount);
      const active = state.settings.drawCount === num;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = state.isAnimating;
    });

    const effectiveDraw = Math.min(state.settings.drawCount, Math.max(1, state.entries.length));

    // Primary draw button state
    if (state.isAwaitingPick) {
      btnShuffleDraw.disabled = false;
      btnShuffleDraw.classList.add('is-pick-prompt');
      drawBtnLabel.textContent = 'Pick Random for Me';
    } else if (state.isAnimating) {
      btnShuffleDraw.disabled = true;
      btnShuffleDraw.classList.remove('is-pick-prompt');
      drawBtnLabel.textContent =
        state.settings.mode === 'roll'
          ? 'Rolling Cards…'
          : state.settings.mode === 'wash'
            ? 'Washing Deck…'
            : 'Shuffling…';
    } else {
      btnShuffleDraw.disabled = state.entries.length === 0;
      btnShuffleDraw.classList.remove('is-pick-prompt');
      drawBtnLabel.textContent =
        state.entries.length > 0 && effectiveDraw > 1
          ? `Shuffle & Draw ${effectiveDraw}`
          : 'Shuffle & Draw';
    }

    // Sound toggle
    btnSound.setAttribute('aria-pressed', String(state.settings.sound));
    soundIconOn.hidden = !state.settings.sound;
    soundIconOff.hidden = state.settings.sound;

    // Settings popover controls
    speedButtons.forEach((btn) => {
      const active = btn.dataset.speed === state.settings.speed;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    backButtons.forEach((btn) => {
      const active = btn.dataset.cardBack === state.settings.cardBack;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    feltButtons.forEach((btn) => {
      const active = btn.dataset.feltTheme === state.settings.feltTheme;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    toggleConfetti.checked = Boolean(state.settings.confetti);
    toggleReducedMotion.checked = Boolean(state.settings.reducedMotion);
    toggleAutoRemove.checked = Boolean(state.settings.autoRemove);
    document.documentElement.dataset.reducedMotion = String(Boolean(state.settings.reducedMotion));
    document.documentElement.dataset.felt = state.settings.feltTheme || 'emerald';
    confetti.setEnabled(Boolean(state.settings.confetti && !state.settings.reducedMotion));

    // Results view switch
    const isHistory = state.resultsView === 'history';
    btnResultsHistory.classList.toggle('is-active', isHistory);
    btnResultsHistory.setAttribute('aria-pressed', String(isHistory));
    btnResultsTally.classList.toggle('is-active', !isHistory);
    btnResultsTally.setAttribute('aria-pressed', String(!isHistory));

    // Focus mode
    appShell.dataset.focus = String(state.isFocusMode);
    btnFocus.setAttribute('aria-pressed', String(state.isFocusMode));
    btnFocusRestore.hidden = !state.isFocusMode;

    updateCountsAndBars();
  }

  function renderResultsList() {
    resultsList.replaceChildren();
    if (state.results.length === 0) {
      resultsEmpty.hidden = false;
      resultsList.hidden = true;
      return;
    }
    resultsEmpty.hidden = true;
    resultsList.hidden = false;

    if (state.resultsView === 'tally') {
      const tally = computeResultsTally(state.results);
      const maxCount = tally[0]?.count || 1;
      tally.forEach((row) => {
        const li = document.createElement('li');
        li.className = 'tally-item';

        const top = document.createElement('div');
        top.className = 'tally-row-top';

        const suit = document.createElement('span');
        suit.className = `result-suit ${row.colorClass || 'suit-crimson'}`;
        suit.setAttribute('aria-hidden', 'true');
        suit.textContent = row.symbol || '✦';

        const name = document.createElement('div');
        name.className = 'result-name';
        name.textContent = row.value;

        const stat = document.createElement('span');
        stat.className = 'tally-stat';
        stat.textContent = `${row.count}× · ${row.share}%`;

        top.append(suit, name, stat);

        const track = document.createElement('div');
        track.className = 'tally-bar-track';
        const fill = document.createElement('div');
        fill.className = 'tally-bar-fill';
        fill.style.width = `${Math.max(8, Math.round((row.count / maxCount) * 100))}%`;
        track.appendChild(fill);

        li.append(top, track);
        resultsList.appendChild(li);
      });
      return;
    }

    state.results.forEach((item, idx) => {
      const drawNumber = state.results.length - idx;
      const li = document.createElement('li');
      li.className = 'result-item';

      const num = document.createElement('span');
      num.className = 'result-num';
      num.textContent = String(drawNumber);

      const suit = document.createElement('span');
      suit.className = `result-suit ${item.colorClass || 'suit-crimson'}`;
      suit.setAttribute('aria-hidden', 'true');
      suit.textContent = item.symbol || '✦';

      const body = document.createElement('div');
      body.className = 'result-body';

      const name = document.createElement('div');
      name.className = 'result-name';
      name.textContent = item.value;

      const meta = document.createElement('div');
      meta.className = 'result-meta';
      const timeLabel = formatDrawTime(item.timestamp);
      const modeLabel = getModeDisplayLabel(item.mode);
      meta.textContent = timeLabel ? `${modeLabel} · ${timeLabel}` : modeLabel;

      body.append(name, meta);
      li.append(num, suit, body);
      resultsList.appendChild(li);
    });
  }

  function setActiveTab(tab) {
    state.activeTab = tab;
    const isEntries = tab === 'entries';
    tabEntries.classList.toggle('is-active', isEntries);
    tabEntries.setAttribute('aria-selected', String(isEntries));
    tabResults.classList.toggle('is-active', !isEntries);
    tabResults.setAttribute('aria-selected', String(!isEntries));
    panelEntries.hidden = !isEntries;
    panelResults.hidden = isEntries;
  }

  function syncEntriesFromText(newText, { rerenderStage = true } = {}) {
    state.entriesText = newText;
    state.entries = parseEntries(newText);
    if (entriesInput.value !== newText) {
      entriesInput.value = newText;
    }
    updateControlsUI();
    persistState();
    if (rerenderStage && !state.isAnimating) {
      stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });
    }
  }

  function loadPreset(presetKey) {
    const preset = PRESETS[presetKey];
    if (!preset) return;
    syncEntriesFromText(preset.entries.join('\n'));
    showToast(`Loaded "${preset.label}"`);
  }

  function openWinnerModal(winners, totalResultsCount, autoRemoved, removedValues = []) {
    state.lastDraw = {
      winners,
      autoRemoved,
      removedDone: autoRemoved,
      removedValues: [...removedValues],
    };

    const isMulti = winners.length > 1;
    winnerModalCard.classList.toggle('is-multi-hand', isMulti);

    if (!isMulti) {
      const winner = winners[0];
      const suitMeta = getCardSuitMeta(winner.index, winner.value);

      winnerEyebrow.textContent = `Draw #${totalResultsCount}`;
      winnerHeroCard.hidden = false;
      winnerHandGrid.hidden = true;
      winnerHandGrid.replaceChildren();

      winnerHeroText.textContent = winner.value;
      winnerHeroText.classList.toggle('is-long', Array.from(winner.value).length > 26);

      winnerCornerTop.className = `card-corner card-corner-top ${suitMeta.colorClass}`;
      winnerCornerTop.replaceChildren();
      const s1 = document.createElement('span');
      s1.className = 'card-suit';
      s1.textContent = suitMeta.symbol;
      winnerCornerTop.appendChild(s1);

      winnerCornerBottom.className = `card-corner card-corner-bottom ${suitMeta.colorClass}`;
      winnerCornerBottom.replaceChildren();
      const s2 = document.createElement('span');
      s2.className = 'card-suit';
      s2.textContent = suitMeta.symbol;
      winnerCornerBottom.appendChild(s2);
    } else {
      winnerEyebrow.textContent = `Drawn Hand · ${winners.length} Cards`;
      winnerHeroCard.hidden = true;
      winnerHandGrid.hidden = false;
      winnerHandGrid.replaceChildren();

      winners.forEach((win) => {
        const suitMeta = getCardSuitMeta(win.index, win.value);
        const mini = document.createElement('div');
        mini.className = 'winner-mini-card';

        const top = document.createElement('div');
        top.className = `card-corner card-corner-top ${suitMeta.colorClass}`;
        top.setAttribute('aria-hidden', 'true');
        const ts = document.createElement('span');
        ts.className = 'card-suit';
        ts.textContent = suitMeta.symbol;
        top.appendChild(ts);

        const label = document.createElement('span');
        label.className = `winner-mini-label${Array.from(win.value).length > 18 ? ' is-long' : ''}`;
        label.textContent = win.value;

        const bot = document.createElement('div');
        bot.className = `card-corner card-corner-bottom ${suitMeta.colorClass}`;
        bot.setAttribute('aria-hidden', 'true');
        const bs = document.createElement('span');
        bs.className = 'card-suit';
        bs.textContent = suitMeta.symbol;
        bot.appendChild(bs);

        mini.append(top, label, bot);
        winnerHandGrid.appendChild(mini);
      });
    }

    if (autoRemoved) {
      winnerStatusNote.textContent = isMulti
        ? `Automatically removed ${winners.length} cards from deck`
        : 'Automatically removed from deck';
      winnerStatusNote.hidden = false;
      btnWinnerRemove.textContent = 'Removed — Undo';
      btnWinnerKeep.textContent = 'Close';
    } else {
      winnerStatusNote.hidden = true;
      btnWinnerRemove.textContent = isMulti ? 'Remove All from Deck' : 'Remove from Deck';
      btnWinnerKeep.textContent = 'Keep in Deck';
    }

    winnerModal.hidden = false;
    btnWinnerAgain.disabled = state.entries.length === 0;
    btnWinnerAgain.focus();
  }

  function closeWinnerModal({ restoreIdle = true } = {}) {
    winnerModal.hidden = true;
    state.lastDraw = null;
    if (restoreIdle && !state.isAnimating) {
      stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });
    }
  }

  function removeLastDrawFromDeck() {
    if (!state.lastDraw || state.lastDraw.winners.length === 0) return [];
    const result = removeMultipleOccurrences(state.entries, state.lastDraw.winners);
    if (result.removedValues.length > 0) {
      state.removedEntries.push(...result.removedValues);
      syncEntriesFromText(result.entries.join('\n'), { rerenderStage: false });
    }
    return result.removedValues;
  }

  function undoAutoRemoveLastDraw() {
    if (!state.lastDraw || !state.lastDraw.removedDone) return;
    const toRestore = state.lastDraw.removedValues;
    toRestore.forEach((val) => {
      const idx = state.removedEntries.lastIndexOf(val);
      if (idx !== -1) state.removedEntries.splice(idx, 1);
    });
    const restored = [...state.entries, ...toRestore];
    syncEntriesFromText(restored.join('\n'), { rerenderStage: false });
    state.lastDraw.removedDone = false;
    winnerStatusNote.textContent = 'Restored back to deck';
    btnWinnerRemove.textContent =
      state.lastDraw.winners.length > 1 ? 'Remove All from Deck' : 'Remove from Deck';
    btnWinnerAgain.disabled = state.entries.length === 0;
  }

  async function startDraw() {
    sound.unlock();
    closePopovers();

    if (state.isAwaitingPick) {
      stage.pickRandomPendingCard();
      return;
    }

    if (state.isAnimating || state.entries.length === 0) return;

    if (!winnerModal.hidden) {
      closeWinnerModal({ restoreIdle: false });
    }

    state.isAnimating = true;
    state.isAwaitingPick = false;
    updateControlsUI();

    const mode = state.settings.mode;
    const drawCount = Math.min(state.settings.drawCount, state.entries.length);
    const options = {
      backStyle: state.settings.cardBack,
      speed: state.settings.speed,
      reducedMotion: Boolean(state.settings.reducedMotion),
    };

    let outcome = null;
    if (mode === 'riffle') {
      const winners = pickRandomEntries(state.entries, drawCount);
      setStatusBanner(
        drawCount > 1 ? `Riffle shuffling ${drawCount} cards…` : 'Riffle shuffling the deck…',
      );
      outcome = await stage.playRiffle(state.entries, winners, options);
    } else if (mode === 'wash') {
      const winners = pickRandomEntries(state.entries, drawCount);
      setStatusBanner('Washing cards across the table…');
      outcome = await stage.playWash(state.entries, winners, options);
    } else if (mode === 'roll') {
      const winners = pickRandomEntries(state.entries, drawCount);
      setStatusBanner('Rolling through the deck…');
      outcome = await stage.playRoll(state.entries, winners, options);
    } else {
      const indexedShuffled = fisherYatesShuffle(
        state.entries.map((value, index) => ({ index, value })),
      );
      setStatusBanner('Shuffling mystery cards…');
      outcome = await stage.playFanPick(state.entries, indexedShuffled, {
        ...options,
        drawCount,
        onAwaitPick: (targetPicks) => {
          state.isAwaitingPick = true;
          setStatusBanner(
            targetPicks > 1
              ? `Choose ${targetPicks} cards to reveal`
              : 'Choose any card to reveal',
          );
          updateControlsUI();
        },
        onPickProgress: (pickedSoFar, targetPicks) => {
          const remaining = targetPicks - pickedSoFar;
          setStatusBanner(
            remaining === 1 ? 'Choose 1 final card' : `Choose ${remaining} more cards`,
          );
        },
      });
    }

    state.isAnimating = false;
    state.isAwaitingPick = false;
    setStatusBanner('');

    const winners =
      Array.isArray(outcome?.winners) && outcome.winners.length > 0
        ? outcome.winners
        : outcome?.winner
          ? [outcome.winner]
          : [];

    if (!outcome || outcome.cancelled || winners.length === 0) {
      updateControlsUI();
      return;
    }

    // Record every drawn card into Results history
    const nowIso = new Date().toISOString();
    winners.forEach((winner, idx) => {
      const suitMeta = getCardSuitMeta(winner.index, winner.value);
      state.results.unshift({
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        value: winner.value,
        symbol: suitMeta.symbol,
        colorClass: suitMeta.colorClass,
        mode,
        timestamp: nowIso,
      });
    });
    renderResultsList();

    // Auto-remove if enabled
    let autoRemoved = false;
    let removedValues = [];
    if (state.settings.autoRemove) {
      const removed = removeMultipleOccurrences(state.entries, winners);
      if (removed.removedValues.length > 0) {
        state.removedEntries.push(...removed.removedValues);
        syncEntriesFromText(removed.entries.join('\n'), { rerenderStage: false });
        autoRemoved = true;
        removedValues = removed.removedValues;
      }
    }

    persistState();
    updateControlsUI();

    sound.playWinnerChime();
    confetti.launch();
    openWinnerModal(winners, state.results.length, autoRemoved, removedValues);
  }

  // ---------- Event Wiring ----------

  let inputDebounce = null;
  entriesInput.addEventListener('input', () => {
    const val = entriesInput.value;
    state.entriesText = val;
    state.entries = parseEntries(val);
    updateCountsAndBars();
    updateControlsUI();
    persistState();
    window.clearTimeout(inputDebounce);
    inputDebounce = window.setTimeout(() => {
      if (!state.isAnimating) {
        stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });
      }
    }, 100);
  });

  btnShuffleDraw.addEventListener('click', () => startDraw());

  Object.entries(modeButtons).forEach(([modeKey, btn]) => {
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (state.isAnimating) return;
      sound.unlock();
      state.settings.mode = modeKey;
      persistState();
      updateControlsUI();
      stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });
    });
  });

  drawCountButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.isAnimating) return;
      const num = Number(btn.dataset.drawCount);
      if (![1, 2, 3, 5].includes(num)) return;
      sound.unlock();
      state.settings.drawCount = num;
      persistState();
      updateControlsUI();
    });
  });

  tabEntries.addEventListener('click', () => setActiveTab('entries'));
  tabResults.addEventListener('click', () => setActiveTab('results'));

  btnResultsHistory.addEventListener('click', () => {
    state.resultsView = 'history';
    updateControlsUI();
    renderResultsList();
  });

  btnResultsTally.addEventListener('click', () => {
    state.resultsView = 'tally';
    updateControlsUI();
    renderResultsList();
  });

  btnShuffleList.addEventListener('click', () => {
    if (state.entries.length < 2) return;
    sound.unlock();
    sound.playCardFlick(0.1);
    const shuffled = fisherYatesShuffle(state.entries);
    syncEntriesFromText(shuffled.join('\n'));
    showToast('Deck order shuffled');
  });

  btnSortList.addEventListener('click', () => {
    if (state.entries.length < 2) return;
    const sorted = sortEntries(state.entries);
    syncEntriesFromText(sorted.join('\n'));
    showToast('Sorted A–Z');
  });

  btnPresets.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = presetsPopover.hidden;
    closePopovers();
    if (open) {
      renderDecksPopover();
    }
    presetsPopover.hidden = !open;
    btnPresets.setAttribute('aria-expanded', String(open));
  });

  btnClearList.addEventListener('click', () => {
    if (!state.entriesText.trim()) return;
    state.lastClearedText = state.entriesText;
    syncEntriesFromText('');
    showToast('Deck cleared', {
      actionLabel: 'Undo',
      onAction: () => {
        if (state.lastClearedText !== null) {
          syncEntriesFromText(state.lastClearedText);
          state.lastClearedText = null;
        }
      },
      duration: 5000,
    });
  });

  btnRestoreRemoved.addEventListener('click', () => {
    if (state.removedEntries.length === 0) return;
    const restoredCount = state.removedEntries.length;
    const combined = [...state.entries, ...state.removedEntries];
    state.removedEntries = [];
    syncEntriesFromText(combined.join('\n'));
    showToast(`Restored ${restoredCount} ${restoredCount === 1 ? 'card' : 'cards'}`);
  });

  toggleAutoRemove.addEventListener('change', () => {
    state.settings.autoRemove = toggleAutoRemove.checked;
    persistState();
  });

  btnCopyResults.addEventListener('click', async () => {
    if (state.results.length === 0) return;
    const text =
      state.resultsView === 'tally'
        ? computeResultsTally(state.results)
            .map((row) => `${row.value}: ${row.count} (${row.share}%)`)
            .join('\n')
        : state.results
            .map((item, i) => `${state.results.length - i}. ${item.value}`)
            .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast(state.resultsView === 'tally' ? 'Tally copied to clipboard' : 'Results copied to clipboard');
    } catch {
      showToast('Could not access clipboard');
    }
  });

  btnClearResults.addEventListener('click', () => {
    state.results = [];
    renderResultsList();
    updateCountsAndBars();
    persistState();
    showToast('Results cleared');
  });

  btnSound.addEventListener('click', () => {
    sound.unlock();
    state.settings.sound = !state.settings.sound;
    sound.setEnabled(state.settings.sound);
    if (state.settings.sound) sound.playCardFlick(0.2);
    persistState();
    updateControlsUI();
  });

  btnSettings.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = settingsPopover.hidden;
    closePopovers();
    settingsPopover.hidden = !open;
    btnSettings.setAttribute('aria-expanded', String(open));
  });

  speedButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.speed = btn.dataset.speed;
      persistState();
      updateControlsUI();
    });
  });

  backButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.cardBack = btn.dataset.cardBack;
      persistState();
      updateControlsUI();
      if (!state.isAnimating) {
        stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });
      }
    });
  });

  feltButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.feltTheme = btn.dataset.feltTheme;
      persistState();
      updateControlsUI();
    });
  });

  toggleConfetti.addEventListener('change', () => {
    state.settings.confetti = toggleConfetti.checked;
    confetti.setEnabled(Boolean(state.settings.confetti && !state.settings.reducedMotion));
    persistState();
  });

  toggleReducedMotion.addEventListener('change', () => {
    state.settings.reducedMotion = toggleReducedMotion.checked;
    persistState();
    updateControlsUI();
  });

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to legacy textarea copy
      }
    }
    try {
      const helper = document.createElement('textarea');
      helper.value = text;
      helper.setAttribute('readonly', '');
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.select();
      const copied = document.execCommand('copy');
      helper.remove();
      return Boolean(copied);
    } catch {
      return false;
    }
  }

  btnShare.addEventListener('click', async () => {
    if (state.entries.length === 0) {
      showToast('Add cards before sharing');
      return;
    }
    const rawLines = state.entriesText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const hash = await encodeDeckToCompactHash(rawLines.length > 0 ? rawLines : state.entries);
    const shareUrl = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
    const copied = await copyTextToClipboard(shareUrl);
    if (copied) {
      showToast('Share link copied!');
    } else {
      showToast('Could not copy link automatically');
    }
  });

  btnFocus.addEventListener('click', () => {
    state.isFocusMode = !state.isFocusMode;
    updateControlsUI();
    if (!state.isAnimating) {
      window.setTimeout(() => {
        stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });
      }, 60);
    }
  });

  btnFocusRestore.addEventListener('click', () => {
    state.isFocusMode = false;
    updateControlsUI();
    if (!state.isAnimating) {
      window.setTimeout(() => {
        stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });
      }, 60);
    }
  });

  // Winner modal actions
  btnWinnerRemove.addEventListener('click', () => {
    if (!state.lastDraw) return;
    if (state.lastDraw.removedDone) {
      undoAutoRemoveLastDraw();
      return;
    }
    const removedVals = removeLastDrawFromDeck();
    closeWinnerModal({ restoreIdle: true });
    if (removedVals.length === 1) {
      showToast(`Removed "${removedVals[0]}" from deck`);
    } else if (removedVals.length > 1) {
      showToast(`Removed ${removedVals.length} cards from deck`);
    }
  });

  btnWinnerKeep.addEventListener('click', () => {
    closeWinnerModal({ restoreIdle: true });
  });

  btnWinnerAgain.addEventListener('click', () => {
    closeWinnerModal({ restoreIdle: false });
    startDraw();
  });

  winnerModal.addEventListener('click', (e) => {
    if (e.target === winnerModal) {
      closeWinnerModal({ restoreIdle: true });
    }
  });

  // Close popovers on outside click
  document.addEventListener('click', (e) => {
    if (
      !settingsPopover.hidden &&
      !settingsPopover.contains(e.target) &&
      !btnSettings.contains(e.target)
    ) {
      settingsPopover.hidden = true;
      btnSettings.setAttribute('aria-expanded', 'false');
    }
    if (
      !presetsPopover.hidden &&
      !presetsPopover.contains(e.target) &&
      !btnPresets.contains(e.target)
    ) {
      presetsPopover.hidden = true;
      btnPresets.setAttribute('aria-expanded', 'false');
    }
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!winnerModal.hidden) {
        closeWinnerModal({ restoreIdle: true });
        return;
      }
      if (!settingsPopover.hidden || !presetsPopover.hidden) {
        closePopovers();
        return;
      }
      if (state.isFocusMode) {
        state.isFocusMode = false;
        updateControlsUI();
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      startDraw();
      return;
    }

    if (e.code === 'Space' && winnerModal.hidden) {
      const target = e.target;
      const isInteractive =
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'BUTTON' ||
          target.isContentEditable);
      if (!isInteractive) {
        e.preventDefault();
        startDraw();
      }
    }
  });

  // Re-layout idle fan smoothly on viewport resize
  let resizeTimer = null;
  window.addEventListener(
    'resize',
    () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!state.isAnimating) {
          stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });
        }
      }, 150);
    },
    { passive: true },
  );

  // Initial render
  entriesInput.value = state.entriesText;
  renderDecksPopover();
  renderResultsList();
  updateControlsUI();
  stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });

  if (hashDeck !== null) {
    persistState();
    try {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`,
      );
    } catch {
      // Ignore if history API is restricted
    }
    const cardCount = state.entries.length;
    showToast(`Loaded shared deck (${cardCount} ${cardCount === 1 ? 'card' : 'cards'})`);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
