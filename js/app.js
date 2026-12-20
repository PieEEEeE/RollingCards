/**
 * RollingCards — main application controller.
 * Coordinates deck state, localStorage persistence, URL hash sharing,
 * sound/confetti preferences, sidebar tabs, modals, and keyboard shortcuts.
 */

import {
  DEFAULT_ENTRIES,
  PRESETS,
  decodeDeckFromHash,
  encodeDeckToHash,
  fisherYatesShuffle,
  getCardSuitMeta,
  parseEntries,
  pickRandomEntry,
  removeSingleOccurrence,
  sortEntries,
} from './deck.js';
import { SoundEngine } from './audio.js';
import { ConfettiBurst } from './confetti.js';
import { CardStage } from './stage.js';

const STORAGE_KEY = 'rollingcards:v1';

const DEFAULT_SETTINGS = {
  mode: 'riffle', // 'riffle' | 'roll' | 'pick'
  speed: 'normal', // 'fast' | 'normal' | 'suspense'
  sound: true,
  confetti: true,
  reducedMotion: false,
  cardBack: 'crimson', // 'crimson' | 'navy' | 'forest'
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

function init() {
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
    roll: document.getElementById('mode-roll'),
    pick: document.getElementById('mode-pick'),
  };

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
  const resultsList = document.getElementById('results-list');
  const resultsEmpty = document.getElementById('results-empty');

  const toggleConfetti = document.getElementById('toggle-confetti');
  const toggleReducedMotion = document.getElementById('toggle-reduced-motion');
  const speedButtons = Array.from(document.querySelectorAll('[data-speed]'));
  const backButtons = Array.from(document.querySelectorAll('[data-card-back]'));

  const winnerModal = document.getElementById('winner-modal');
  const winnerEyebrow = document.getElementById('winner-eyebrow');
  const winnerCornerTop = document.getElementById('winner-corner-top');
  const winnerCornerBottom = document.getElementById('winner-corner-bottom');
  const winnerHeroText = document.getElementById('winner-hero-text');
  const winnerStatusNote = document.getElementById('winner-status-note');
  const btnWinnerRemove = document.getElementById('btn-winner-remove');
  const btnWinnerKeep = document.getElementById('btn-winner-keep');
  const btnWinnerAgain = document.getElementById('btn-winner-again');

  const toastRegion = document.getElementById('toast-region');
  const confettiCanvas = document.getElementById('confetti-canvas');

  // Hydrate initial state (URL hash deck overrides saved deck when valid)
  const saved = loadSavedState();
  const hashDeck = decodeDeckFromHash(window.location.hash);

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
    settings: {
      ...DEFAULT_SETTINGS,
      ...(saved?.settings && typeof saved.settings === 'object' ? saved.settings : {}),
    },
    activeTab: 'entries',
    isAnimating: false,
    isAwaitingPick: false,
    isFocusMode: false,
    lastWinner: null, // { value, index, autoRemoved, removedDone }
    lastClearedText: null,
  };
  state.entries = parseEntries(state.entriesText);

  const sound = new SoundEngine(state.settings.sound);
  const confetti = new ConfettiBurst(confettiCanvas, state.settings.confetti);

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

  // Populate Presets menu safely with DOM APIs
  function renderPresetsMenu() {
    presetsPopover.replaceChildren();
    Object.entries(PRESETS).forEach(([key, preset]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-item';
      btn.setAttribute('role', 'menuitem');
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

  function persistState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          entriesText: state.entriesText,
          removedEntries: state.removedEntries,
          results: state.results.slice(0, 200),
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
      const active = state.settings.mode === modeKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = state.isAnimating;
    });

    // Primary draw button state
    if (state.isAwaitingPick) {
      btnShuffleDraw.disabled = false;
      btnShuffleDraw.classList.add('is-pick-prompt');
      drawBtnLabel.textContent = 'Pick Random for Me';
    } else if (state.isAnimating) {
      btnShuffleDraw.disabled = true;
      btnShuffleDraw.classList.remove('is-pick-prompt');
      drawBtnLabel.textContent =
        state.settings.mode === 'roll' ? 'Rolling Cards…' : 'Shuffling…';
    } else {
      btnShuffleDraw.disabled = state.entries.length === 0;
      btnShuffleDraw.classList.remove('is-pick-prompt');
      drawBtnLabel.textContent = 'Shuffle & Draw';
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
    toggleConfetti.checked = Boolean(state.settings.confetti);
    toggleReducedMotion.checked = Boolean(state.settings.reducedMotion);
    toggleAutoRemove.checked = Boolean(state.settings.autoRemove);
    document.documentElement.dataset.reducedMotion = String(Boolean(state.settings.reducedMotion));
    confetti.setEnabled(Boolean(state.settings.confetti && !state.settings.reducedMotion));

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
      const modeLabel =
        item.mode === 'roll'
          ? 'Roll'
          : item.mode === 'pick'
            ? 'Fan Pick'
            : 'Riffle';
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

  function openWinnerModal(winner, suitMeta, drawNumber, autoRemoved) {
    state.lastWinner = {
      value: winner.value,
      index: winner.index,
      autoRemoved,
      removedDone: autoRemoved,
    };

    winnerEyebrow.textContent = `Draw #${drawNumber}`;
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

    if (autoRemoved) {
      winnerStatusNote.textContent = 'Automatically removed from deck';
      winnerStatusNote.hidden = false;
      btnWinnerRemove.textContent = 'Removed — Undo';
      btnWinnerKeep.textContent = 'Close';
    } else {
      winnerStatusNote.hidden = true;
      btnWinnerRemove.textContent = 'Remove from Deck';
      btnWinnerKeep.textContent = 'Keep in Deck';
    }

    winnerModal.hidden = false;
    btnWinnerAgain.disabled = state.entries.length === 0;
    btnWinnerAgain.focus();
  }

  function closeWinnerModal({ restoreIdle = true } = {}) {
    winnerModal.hidden = true;
    state.lastWinner = null;
    if (restoreIdle && !state.isAnimating) {
      stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });
    }
  }

  function removeWinnerFromDeck() {
    if (!state.lastWinner) return;
    const { value, index } = state.lastWinner;
    const result = removeSingleOccurrence(state.entries, value, index);
    if (result.removedValue !== null) {
      state.removedEntries.push(result.removedValue);
      syncEntriesFromText(result.entries.join('\n'), { rerenderStage: false });
      return true;
    }
    return false;
  }

  function undoAutoRemoveWinner() {
    if (!state.lastWinner || !state.lastWinner.removedDone) return;
    const { value } = state.lastWinner;
    const removedIdx = state.removedEntries.lastIndexOf(value);
    if (removedIdx !== -1) {
      state.removedEntries.splice(removedIdx, 1);
    }
    const restored = [...state.entries, value];
    syncEntriesFromText(restored.join('\n'), { rerenderStage: false });
    state.lastWinner.removedDone = false;
    winnerStatusNote.textContent = 'Restored back to deck';
    btnWinnerRemove.textContent = 'Remove from Deck';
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
    const options = {
      backStyle: state.settings.cardBack,
      speed: state.settings.speed,
      reducedMotion: Boolean(state.settings.reducedMotion),
    };

    let outcome = null;
    if (mode === 'riffle') {
      const winner = pickRandomEntry(state.entries);
      setStatusBanner('Riffle shuffling the deck…');
      outcome = await stage.playRiffle(state.entries, winner, options);
    } else if (mode === 'roll') {
      const winner = pickRandomEntry(state.entries);
      setStatusBanner('Rolling through the deck…');
      outcome = await stage.playRoll(state.entries, winner, options);
    } else {
      const preShuffled = fisherYatesShuffle(state.entries);
      setStatusBanner('Shuffling mystery cards…');
      outcome = await stage.playFanPick(state.entries, preShuffled, {
        ...options,
        onAwaitPick: () => {
          state.isAwaitingPick = true;
          setStatusBanner('Choose any card to reveal');
          updateControlsUI();
        },
      });
    }

    state.isAnimating = false;
    state.isAwaitingPick = false;
    setStatusBanner('');

    if (!outcome || outcome.cancelled || !outcome.winner) {
      updateControlsUI();
      return;
    }

    const { winner } = outcome;
    const suitMeta = getCardSuitMeta(winner.index, winner.value);

    // Record result
    state.results.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      value: winner.value,
      symbol: suitMeta.symbol,
      colorClass: suitMeta.colorClass,
      mode,
      timestamp: new Date().toISOString(),
    });
    renderResultsList();

    // Auto-remove if enabled
    let autoRemoved = false;
    if (state.settings.autoRemove) {
      const removed = removeSingleOccurrence(state.entries, winner.value, winner.index);
      if (removed.removedValue !== null) {
        state.removedEntries.push(removed.removedValue);
        syncEntriesFromText(removed.entries.join('\n'), { rerenderStage: false });
        autoRemoved = true;
      }
    }

    persistState();
    updateControlsUI();

    sound.playWinnerChime();
    confetti.launch();
    openWinnerModal(winner, suitMeta, state.results.length, autoRemoved);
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
    btn.addEventListener('click', () => {
      if (state.isAnimating) return;
      sound.unlock();
      state.settings.mode = modeKey;
      persistState();
      updateControlsUI();
      stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });
    });
  });

  tabEntries.addEventListener('click', () => setActiveTab('entries'));
  tabResults.addEventListener('click', () => setActiveTab('results'));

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
    const text = state.results
      .map((item, i) => `${state.results.length - i}. ${item.value}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast('Results copied to clipboard');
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

  btnShare.addEventListener('click', async () => {
    if (state.entries.length === 0) {
      showToast('Add cards before sharing');
      return;
    }
    const hash = encodeDeckToHash(state.entries);
    try {
      window.history.replaceState(null, '', hash);
    } catch {
      window.location.hash = hash;
    }
    const shareUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Share link copied!');
    } catch {
      showToast('Link updated in address bar');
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
    if (!state.lastWinner) return;
    if (state.lastWinner.removedDone) {
      undoAutoRemoveWinner();
      return;
    }
    const removedVal = state.lastWinner.value;
    const removed = removeWinnerFromDeck();
    closeWinnerModal({ restoreIdle: true });
    if (removed) {
      showToast(`Removed "${removedVal}" from deck`);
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
  renderPresetsMenu();
  renderResultsList();
  updateControlsUI();
  stage.renderIdle(state.entries, { backStyle: state.settings.cardBack });

  if (hashDeck !== null) {
    showToast(`Loaded shared deck (${hashDeck.length} ${hashDeck.length === 1 ? 'card' : 'cards'})`);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
