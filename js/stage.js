/**
 * CardStage — manages all DOM rendering and choreographed animations inside #card-stage.
 * Supports single-card and multi-card hand draws across 4 shuffle modes:
 * Riffle, Table Wash, Rolling Ribbon, and Interactive Fan Pick.
 * Always writes entry text via textContent to prevent XSS and guards every async step
 * with a monotonic runId so cancelled animations never trigger stale reveals.
 */

import {
  fisherYatesShuffle,
  getCardSuitMeta,
  getCardTypographyClass,
  sampleDeckForStage,
} from './deck.js';

const MAX_FAN_CARDS = 16;
const MAX_PICK_CARDS = 12;
const ROLL_TOTAL_CARDS = 56;
const ROLL_TARGET_INDEX = 45;

const SPEED_MULTIPLIERS = {
  fast: 0.6,
  normal: 1.0,
  suspense: 1.55,
};

function normalizeWinners(winnersInput) {
  if (Array.isArray(winnersInput)) {
    return winnersInput.filter(Boolean);
  }
  return winnersInput ? [winnersInput] : [];
}

export class CardStage {
  constructor({ stageEl, deckPillEl, sound, onStageClick, onLoadSample }) {
    this.stageEl = stageEl;
    this.deckPillEl = deckPillEl;
    this.sound = sound;
    this.onStageClick = onStageClick;
    this.onLoadSample = onLoadSample;

    this.currentRunId = 0;
    this.activeRafId = null;
    this.pickHandler = null;
  }

  cancel() {
    this.currentRunId += 1;
    if (this.activeRafId !== null) {
      cancelAnimationFrame(this.activeRafId);
      this.activeRafId = null;
    }
    this.pickHandler = null;
  }

  _wait(ms, runId) {
    return new Promise((resolve) => {
      window.setTimeout(() => {
        resolve(runId === this.currentRunId);
      }, Math.max(0, Math.round(ms)));
    });
  }

  _nextFrame(runId) {
    return new Promise((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve(runId === this.currentRunId);
        });
      });
    });
  }

  _speedScale(speed = 'normal') {
    return SPEED_MULTIPLIERS[speed] || 1.0;
  }

  /**
   * Build a single 3D card element safely using textContent only.
   */
  createCardElement(
    entryText,
    suitMeta,
    {
      faceDown = false,
      backStyle = 'crimson',
      displayIndex = 1,
      asButton = false,
      ariaLabel = '',
      extraClasses = [],
    } = {},
  ) {
    const card = document.createElement(asButton ? 'button' : 'div');
    if (asButton) {
      card.type = 'button';
    }
    card.className = ['card', `back-${backStyle}`, ...extraClasses].join(' ');
    if (faceDown) card.classList.add('is-face-down');
    if (ariaLabel) card.setAttribute('aria-label', ariaLabel);

    const inner = document.createElement('div');
    inner.className = 'card-inner';

    // Front face
    const front = document.createElement('div');
    front.className = 'card-face card-front';
    if (faceDown) {
      front.setAttribute('aria-hidden', 'true');
    }

    const topCorner = document.createElement('div');
    topCorner.className = `card-corner card-corner-top ${suitMeta.colorClass}`;
    topCorner.setAttribute('aria-hidden', 'true');
    const topSuit = document.createElement('span');
    topSuit.className = 'card-suit';
    topSuit.textContent = suitMeta.symbol;
    const topNum = document.createElement('span');
    topNum.className = 'card-index-dot';
    topNum.textContent = String(displayIndex);
    topCorner.append(topSuit, topNum);

    const bottomCorner = document.createElement('div');
    bottomCorner.className = `card-corner card-corner-bottom ${suitMeta.colorClass}`;
    bottomCorner.setAttribute('aria-hidden', 'true');
    const botSuit = document.createElement('span');
    botSuit.className = 'card-suit';
    botSuit.textContent = suitMeta.symbol;
    const botNum = document.createElement('span');
    botNum.className = 'card-index-dot';
    botNum.textContent = String(displayIndex);
    bottomCorner.append(botSuit, botNum);

    const label = document.createElement('span');
    label.className = `card-label ${getCardTypographyClass(entryText)}`;
    label.textContent = entryText;

    front.append(topCorner, label, bottomCorner);

    // Back face
    const back = document.createElement('div');
    back.className = 'card-face card-back';
    back.setAttribute('aria-hidden', 'true');
    const pattern = document.createElement('div');
    pattern.className = 'card-back-pattern';
    const emblem = document.createElement('div');
    emblem.className = 'card-back-emblem';
    emblem.textContent = '✦';
    pattern.appendChild(emblem);
    back.appendChild(pattern);

    inner.append(front, back);
    card.appendChild(inner);
    return card;
  }

  _setCardFaceDown(card, faceDown) {
    card.classList.toggle('is-face-down', faceDown);
    const front = card.querySelector('.card-front');
    if (front) {
      if (faceDown) {
        front.setAttribute('aria-hidden', 'true');
      } else {
        front.removeAttribute('aria-hidden');
      }
    }
  }

  _updateDeckPill(totalEntries, visibleCount, suffix = '') {
    if (!this.deckPillEl) return;
    if (totalEntries === 0) {
      this.deckPillEl.hidden = true;
      return;
    }
    let text = `${totalEntries} ${totalEntries === 1 ? 'card' : 'cards'} in deck`;
    if (totalEntries > visibleCount && visibleCount > 0) {
      text = `Showing ${visibleCount} of ${totalEntries} cards`;
    }
    if (suffix) {
      text = `${text} · ${suffix}`;
    }
    this.deckPillEl.textContent = text;
    this.deckPillEl.hidden = false;
  }

  /**
   * Compute centered fan coordinates that adapt to viewport width and rotated card bounds
   * so the outermost cards never clip past the stage edges.
   */
  _getFanPose(i, count, { spreadFactor = 1, liftSelected = false, cardWidth = null } = {}) {
    const stageWidth = this.stageEl.clientWidth || 640;
    const isNarrow = stageWidth < 520;
    if (count === 1) {
      return { x: 0, y: 0, rot: 0 };
    }

    const estimatedCardW =
      cardWidth ||
      Math.max(
        104,
        Math.min(
          isNarrow ? 152 : 178,
          stageWidth * (isNarrow ? 0.28 : 0.14),
        ),
      );
    const estimatedCardH = estimatedCardW * 1.4;

    const maxArc = isNarrow ? 16 : 26;
    const halfSpan = Math.min(maxArc, (count - 1) * (isNarrow ? 2.8 : 3.4));
    const t = (i / (count - 1)) * 2 - 1; // -1 .. +1
    const rot = t * halfSpan * spreadFactor;

    const maxRad = (Math.abs(halfSpan * spreadFactor) * Math.PI) / 180;
    const halfRotatedWidth =
      0.5 * (estimatedCardW * Math.cos(maxRad) + estimatedCardH * Math.sin(maxRad));
    const edgePadding = isNarrow ? 6 : 28;
    const maxSafeX = Math.max(0, stageWidth / 2 - halfRotatedWidth - edgePadding);

    const desiredX = Math.min(
      stageWidth * (isNarrow ? 0.3 : 0.35),
      (count - 1) * (isNarrow ? 24 : 34),
    );
    const x = t * Math.min(desiredX * spreadFactor, maxSafeX);

    const archMax = isNarrow ? 16 : 28;
    const archDrop = Math.pow(t, 2) * archMax;
    const y = archDrop - archMax * 0.45 - (liftSelected ? 18 : 0);
    return { x, y, rot };
  }

  /**
   * Compute spotlight reveal coordinates for 1..5 drawn cards so multi-card hands
   * fan cleanly across center stage without clipping.
   */
  _getSpotlightPose(rankIndex, totalWinners, cardWidth = 156) {
    if (totalWinners <= 1) {
      return { x: 0, y: -16, z: 70, rot: 0, scale: 1.18 };
    }
    const stageWidth = this.stageEl.clientWidth || 640;
    const isNarrow = stageWidth < 520;
    const cardScale =
      totalWinners === 2
        ? isNarrow
          ? 0.94
          : 1.06
        : totalWinners === 3
          ? isNarrow
            ? 0.84
            : 0.96
          : isNarrow
            ? 0.7
            : 0.84;
    const effectiveW = cardWidth * cardScale;
    const edgePadding = isNarrow ? 14 : 36;
    const maxHalfSpan = Math.max(0, stageWidth / 2 - effectiveW / 2 - edgePadding);
    const desiredStep = effectiveW * (totalWinners >= 4 ? 0.78 : 0.96);
    const desiredHalfSpan = (desiredStep * (totalWinners - 1)) / 2;
    const actualHalfSpan = Math.min(desiredHalfSpan, maxHalfSpan);

    const t = (rankIndex / (totalWinners - 1)) * 2 - 1; // -1 .. +1
    const x = t * actualHalfSpan;
    const rot = t * (totalWinners >= 4 ? 7 : 5);
    const y = -12 + Math.pow(t, 2) * 14;
    return { x, y, z: 65 + rankIndex * 4, rot, scale: cardScale };
  }

  /**
   * Build the stage deck for Riffle / Wash, placing all drawn winners cleanly at the top slots.
   */
  _buildStageDeckForWinners(entries, winners, backStyle) {
    const pinnedValues = winners.map((w) => w.value);
    const stageCards = sampleDeckForStage(entries, MAX_FAN_CARDS, pinnedValues);
    const minCards = Math.max(stageCards.length, Math.min(entries.length, 10), winners.length);
    const displayList = [...stageCards];
    while (displayList.length < minCards) {
      displayList.push(entries[displayList.length % entries.length]);
    }

    // Reserve the final `winners.length` slots for the drawn winners
    const firstWinnerSlot = displayList.length - winners.length;
    for (let k = 0; k < winners.length; k += 1) {
      displayList[firstWinnerSlot + k] = winners[k].value;
    }

    const anchor = document.createElement('div');
    anchor.className = 'card-deck-anchor';

    const cardEls = displayList.map((text, i) => {
      const winnerRank = i >= firstWinnerSlot ? i - firstWinnerSlot : -1;
      const winObj = winnerRank >= 0 ? winners[winnerRank] : null;
      const suitMeta = getCardSuitMeta(winObj ? winObj.index : i, text);
      const card = this.createCardElement(text, suitMeta, {
        faceDown: false,
        backStyle,
        displayIndex: winObj ? winObj.index + 1 : i + 1,
      });
      anchor.appendChild(card);
      return card;
    });

    this.stageEl.appendChild(anchor);
    const measuredWidth = cardEls[0]?.offsetWidth || 156;
    cardEls.forEach((card, i) => {
      const pose = this._getFanPose(i, displayList.length, { cardWidth: measuredWidth });
      card.style.zIndex = String(i + 1);
      card.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0) rotateZ(${pose.rot}deg)`;
    });

    const winnerCards = cardEls.slice(firstWinnerSlot);
    return { anchor, cardEls, winnerCards, firstWinnerSlot, measuredWidth };
  }

  /**
   * Shared spotlight deal & staggered 3D reveal for Riffle and Table Wash modes.
   */
  async _spotlightAndFlipWinners(
    entries,
    cardEls,
    winnerCards,
    measuredWidth,
    { scale, reduced, runId },
  ) {
    const winnerSet = new Set(winnerCards);
    if (reduced) {
      cardEls.forEach((c) => {
        c.style.transition = 'transform 220ms ease, opacity 220ms ease';
        if (!winnerSet.has(c)) {
          c.style.opacity = '0.22';
          c.style.transform = 'translate3d(0, 0, -20px) scale(0.88)';
        }
      });
      winnerCards.forEach((wc, idx) => {
        const spot = this._getSpotlightPose(idx, winnerCards.length, measuredWidth);
        wc.style.zIndex = String(60 + idx);
        wc.style.transform = `translate3d(${spot.x}px, ${spot.y}px, ${spot.z}px) rotateZ(${spot.rot}deg) scale(${spot.scale})`;
        this._setCardFaceDown(wc, false);
        wc.classList.add('is-revealed');
      });
      this.sound.playCardFlip();
      return this._wait(360, runId);
    }

    // Spread background cards & glide drawn winner(s) into spotlight hand
    cardEls.forEach((card, i) => {
      if (!winnerSet.has(card)) {
        const pose = this._getFanPose(i, cardEls.length, {
          spreadFactor: 0.78,
          cardWidth: measuredWidth,
        });
        card.style.transition = `transform ${Math.round(420 * scale)}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${Math.round(380 * scale)}ms ease`;
        card.style.opacity = '0.36';
        card.style.transform = `translate3d(${pose.x}px, ${pose.y + 22}px, -28px) rotateZ(${pose.rot * 0.75}deg) scale(0.88)`;
      }
    });

    winnerCards.forEach((wc, idx) => {
      const spot = this._getSpotlightPose(idx, winnerCards.length, measuredWidth);
      wc.style.zIndex = String(60 + idx);
      wc.style.transition = `transform ${Math.round(430 * scale)}ms cubic-bezier(0.16, 1, 0.3, 1)`;
      wc.style.transform = `translate3d(${spot.x}px, ${spot.y}px, ${spot.z}px) rotateZ(${spot.rot}deg) scale(${spot.scale})`;
    });

    this._updateDeckPill(entries.length, cardEls.length, 'revealing…');
    if (!(await this._wait(440 * scale, runId))) return false;

    // Flip each winning card face-up with a crisp staggered cadence
    const flipStagger = winnerCards.length > 1 ? Math.round(170 * scale) : 0;
    for (let idx = 0; idx < winnerCards.length; idx += 1) {
      const wc = winnerCards[idx];
      this._setCardFaceDown(wc, false);
      this.sound.playCardFlip();
      window.setTimeout(() => {
        if (runId !== this.currentRunId) return;
        wc.classList.add('is-revealed');
      }, Math.round(240 * scale));
      if (idx < winnerCards.length - 1) {
        if (!(await this._wait(flipStagger, runId))) return false;
      }
    }

    return this._wait(520 * scale, runId);
  }

  /**
   * Render the idle deck fan (or empty deck placeholder).
   */
  renderIdle(entries, { backStyle = 'crimson' } = {}) {
    this.cancel();
    this.stageEl.replaceChildren();

    if (!entries || entries.length === 0) {
      const emptySlot = document.createElement('div');
      emptySlot.className = 'empty-deck-slot';
      const msg = document.createElement('p');
      msg.textContent = 'Add names or items on the right to build your deck.';
      const sampleBtn = document.createElement('button');
      sampleBtn.type = 'button';
      sampleBtn.className = 'btn-secondary-felt';
      sampleBtn.id = 'btn-load-sample';
      sampleBtn.textContent = 'Load Sample Deck';
      sampleBtn.addEventListener('click', () => {
        if (typeof this.onLoadSample === 'function') this.onLoadSample();
      });
      emptySlot.append(msg, sampleBtn);
      this.stageEl.appendChild(emptySlot);
      this._updateDeckPill(0, 0);
      return;
    }

    const visibleEntries = sampleDeckForStage(entries, MAX_FAN_CARDS);
    const anchor = document.createElement('div');
    anchor.className = 'card-deck-anchor';

    const cardEls = visibleEntries.map((entryText, i) => {
      const suitMeta = getCardSuitMeta(i, entryText);
      const card = this.createCardElement(entryText, suitMeta, {
        faceDown: false,
        backStyle,
        displayIndex: i + 1,
        extraClasses: ['is-idle-fan'],
        ariaLabel: `${entryText} — click table to shuffle and draw`,
      });
      anchor.appendChild(card);
      return card;
    });

    this.stageEl.appendChild(anchor);
    const measuredWidth = cardEls[0]?.offsetWidth || null;

    cardEls.forEach((card, i) => {
      const pose = this._getFanPose(i, visibleEntries.length, { cardWidth: measuredWidth });
      card.style.zIndex = String(i + 1);
      card.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0) rotateZ(${pose.rot}deg)`;

      card.addEventListener('mouseenter', () => {
        card.style.zIndex = '40';
        card.style.transform = `translate3d(${pose.x}px, ${pose.y - 22}px, 24px) rotateZ(${pose.rot * 0.85}deg) scale(1.05)`;
      });
      card.addEventListener('mouseleave', () => {
        card.style.zIndex = String(i + 1);
        card.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0) rotateZ(${pose.rot}deg)`;
      });
      card.addEventListener('click', () => {
        if (typeof this.onStageClick === 'function') this.onStageClick();
      });
    });

    this._updateDeckPill(entries.length, visibleEntries.length, 'click to shuffle');
  }

  /**
   * Animation 1 — Choreographed 3D Riffle Shuffle & Spotlight Reveal (1..5 cards).
   */
  async playRiffle(
    entries,
    winnersInput,
    { backStyle = 'crimson', speed = 'normal', reducedMotion = false } = {},
  ) {
    this.cancel();
    const runId = this.currentRunId;
    const scale = this._speedScale(speed);
    const reduced = Boolean(reducedMotion);
    const winners = normalizeWinners(winnersInput);
    if (winners.length === 0) return { cancelled: true };

    this.stageEl.replaceChildren();
    const { cardEls, winnerCards, measuredWidth } = this._buildStageDeckForWinners(
      entries,
      winners,
      backStyle,
    );
    this._updateDeckPill(entries.length, cardEls.length, 'shuffling…');

    if (reduced) {
      const ok = await this._spotlightAndFlipWinners(
        entries,
        cardEls,
        winnerCards,
        measuredWidth,
        { scale, reduced: true, runId },
      );
      return ok ? { winners, winner: winners[0] } : { cancelled: true };
    }

    if (!(await this._nextFrame(runId))) return { cancelled: true };

    // Phase 1: Gather to center stack & flip face-down
    cardEls.forEach((card, i) => {
      const stackOffset = (i - cardEls.length / 2) * 0.6;
      card.style.transition = `transform ${Math.round(360 * scale)}ms cubic-bezier(0.22, 1, 0.36, 1)`;
      card.style.transform = `translate3d(${stackOffset}px, ${-stackOffset * 0.9}px, ${i}px) rotateZ(0deg)`;
      this._setCardFaceDown(card, true);
    });
    this.sound.playCardFlick(-0.3);
    if (!(await this._wait(440 * scale, runId))) return { cancelled: true };

    const stageWidth = this.stageEl.clientWidth || 640;
    const splitX = Math.min(Math.max(88, measuredWidth * 0.82), Math.max(78, stageWidth * 0.24));

    // Phase 2: Two crisp riffle interleave passes
    const totalPasses = cardEls.length >= 2 ? 2 : 1;
    for (let pass = 0; pass < totalPasses; pass += 1) {
      const mid = Math.ceil(cardEls.length / 2);

      // Split into Left & Right stacks
      cardEls.forEach((card, i) => {
        const isLeft = i < mid;
        const localIdx = isLeft ? i : i - mid;
        const dir = isLeft ? -1 : 1;
        card.style.transition = `transform ${Math.round(240 * scale)}ms cubic-bezier(0.22, 1, 0.36, 1)`;
        card.style.transform = `translate3d(${dir * splitX}px, ${-localIdx * 1.4}px, ${localIdx}px) rotateZ(${dir * (pass === 0 ? 9 : 11)}deg)`;
      });
      if (!(await this._wait(270 * scale, runId))) return { cancelled: true };

      // Interleave alternating Left/Right with upward bridge arc
      const leftPile = cardEls.slice(0, mid);
      const rightPile = cardEls.slice(mid);
      const interleaved = [];
      const maxLen = Math.max(leftPile.length, rightPile.length);
      for (let k = 0; k < maxLen; k += 1) {
        if (k < leftPile.length) interleaved.push(leftPile[k]);
        if (k < rightPile.length) interleaved.push(rightPile[k]);
      }

      const stepMs = Math.max(24, Math.min(44, (420 / Math.max(interleaved.length, 1)) * scale));
      interleaved.forEach((card, idx) => {
        const jitterX = (idx % 2 === 0 ? -1 : 1) * 6;
        const jitterRot = (idx % 2 === 0 ? -1 : 1) * 2.2;
        const delay = idx * stepMs;

        window.setTimeout(() => {
          if (runId !== this.currentRunId) return;
          card.style.zIndex = String(idx + 1);
          card.style.transition = `transform ${Math.round(160 * scale)}ms cubic-bezier(0.22, 1, 0.36, 1)`;
          card.style.transform = `translate3d(${jitterX}px, ${-30 - idx * 0.45}px, ${idx * 2}px) rotateZ(${jitterRot}deg)`;
          this.sound.playCardFlick(idx / interleaved.length - 0.5);
        }, delay);

        window.setTimeout(() => {
          if (runId !== this.currentRunId) return;
          card.style.transition = `transform ${Math.round(140 * scale)}ms cubic-bezier(0.32, 0, 0.67, 1)`;
          card.style.transform = `translate3d(0px, ${-idx * 0.7}px, ${idx}px) rotateZ(0deg)`;
        }, delay + Math.round(105 * scale));
      });

      const passDuration = interleaved.length * stepMs + 280 * scale;
      if (!(await this._wait(passDuration, runId))) return { cancelled: true };

      // Brief square-up side cut between pass 1 and pass 2
      if (pass === 0 && totalPasses > 1) {
        cardEls.forEach((card, i) => {
          const shift = i < mid ? 32 : -32;
          card.style.transition = `transform ${Math.round(150 * scale)}ms ease-out`;
          card.style.transform = `translate3d(${shift}px, ${-i * 0.6}px, ${i}px) rotateZ(0deg)`;
        });
        if (!(await this._wait(190 * scale, runId))) return { cancelled: true };
        cardEls.forEach((card, i) => {
          card.style.transform = `translate3d(0px, ${-i * 0.6}px, ${i}px) rotateZ(0deg)`;
        });
        if (!(await this._wait(150 * scale, runId))) return { cancelled: true };
      }
    }

    const ok = await this._spotlightAndFlipWinners(
      entries,
      cardEls,
      winnerCards,
      measuredWidth,
      { scale, reduced: false, runId },
    );
    return ok ? { winners, winner: winners[0] } : { cancelled: true };
  }

  /**
   * Animation 2 — Casino Table Wash: cards scatter & swirl organically across the felt,
   * gather back into a tidy stack, and flip the winning hand in 3D.
   */
  async playWash(
    entries,
    winnersInput,
    { backStyle = 'crimson', speed = 'normal', reducedMotion = false } = {},
  ) {
    this.cancel();
    const runId = this.currentRunId;
    const scale = this._speedScale(speed);
    const reduced = Boolean(reducedMotion);
    const winners = normalizeWinners(winnersInput);
    if (winners.length === 0) return { cancelled: true };

    this.stageEl.replaceChildren();
    const { cardEls, winnerCards, measuredWidth } = this._buildStageDeckForWinners(
      entries,
      winners,
      backStyle,
    );
    this._updateDeckPill(entries.length, cardEls.length, 'washing deck…');

    if (reduced) {
      const ok = await this._spotlightAndFlipWinners(
        entries,
        cardEls,
        winnerCards,
        measuredWidth,
        { scale, reduced: true, runId },
      );
      return ok ? { winners, winner: winners[0] } : { cancelled: true };
    }

    if (!(await this._nextFrame(runId))) return { cancelled: true };

    // Phase 1: Flip face-down & gather briefly
    cardEls.forEach((card, i) => {
      card.style.transition = `transform ${Math.round(300 * scale)}ms cubic-bezier(0.22, 1, 0.36, 1)`;
      card.style.transform = `translate3d(0px, ${-i * 0.6}px, ${i}px) rotateZ(0deg)`;
      this._setCardFaceDown(card, true);
    });
    this.sound.playCardFlick(-0.2);
    if (!(await this._wait(360 * scale, runId))) return { cancelled: true };

    // Compute safe oval wash bounds inside the card stage
    const stageWidth = this.stageEl.clientWidth || 640;
    const stageHeight = this.stageEl.clientHeight || 400;
    const cardHeight = measuredWidth * 1.4;
    const radiusX = Math.max(60, Math.min(240, stageWidth / 2 - measuredWidth * 0.72));
    const radiusY = Math.max(36, Math.min(110, stageHeight / 2 - cardHeight * 0.62));

    // Seed each card with an initial orbital angle and ring radius
    const orbitSeeds = cardEls.map((_, i) => ({
      angle: (i / cardEls.length) * Math.PI * 2 + (Math.random() - 0.5) * 0.45,
      ring: 0.42 + ((i % 3) * 0.24) + Math.random() * 0.12,
      spin: (Math.random() - 0.5) * 86,
    }));

    // Phase 2: Three swirling casino-wash passes across the felt
    const swirlPasses = [
      { angleDelta: 0, dur: 420, brush: 0.45 },
      { angleDelta: Math.PI * 0.72, dur: 460, brush: 0.85 },
      { angleDelta: Math.PI * 1.45, dur: 430, brush: 0.65 },
    ];

    for (let p = 0; p < swirlPasses.length; p += 1) {
      const pass = swirlPasses[p];
      this.sound.playWashBrush(pass.brush);
      cardEls.forEach((card, i) => {
        const seed = orbitSeeds[i];
        const theta = seed.angle + pass.angleDelta + (p > 0 ? (Math.random() - 0.5) * 0.35 : 0);
        const rFactor = p === 2 ? seed.ring * 0.75 : seed.ring;
        const x = Math.cos(theta) * radiusX * rFactor;
        const y = Math.sin(theta) * radiusY * rFactor;
        const rot = seed.spin + pass.angleDelta * 36 * (i % 2 === 0 ? 1 : -1);
        card.style.zIndex = String(((i + p * 5) % cardEls.length) + 1);
        card.style.transition = `transform ${Math.round(pass.dur * scale)}ms cubic-bezier(0.37, 0, 0.25, 1)`;
        card.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${i}px) rotateZ(${rot.toFixed(1)}deg)`;
      });
      if (!(await this._wait(pass.dur * scale, runId))) return { cancelled: true };
    }

    // Phase 3: Gather & square up the washed deck
    this.sound.playCardFlick(0.15);
    cardEls.forEach((card, i) => {
      card.style.zIndex = String(i + 1);
      card.style.transition = `transform ${Math.round(360 * scale)}ms cubic-bezier(0.16, 1, 0.3, 1)`;
      card.style.transform = `translate3d(0px, ${-i * 0.6}px, ${i}px) rotateZ(0deg)`;
    });
    if (!(await this._wait(390 * scale, runId))) return { cancelled: true };

    const ok = await this._spotlightAndFlipWinners(
      entries,
      cardEls,
      winnerCards,
      measuredWidth,
      { scale, reduced: false, runId },
    );
    return ok ? { winners, winner: winners[0] } : { cancelled: true };
  }

  /**
   * Animation 3 — Horizontal Rolling Ribbon with brass center pointers & easing ticks.
   * Supports landing cleanly on 1..5 winning cards centered beneath the pointer.
   */
  playRoll(
    entries,
    winnersInput,
    { backStyle = 'crimson', speed = 'normal', reducedMotion = false } = {},
  ) {
    this.cancel();
    const runId = this.currentRunId;
    const scale = this._speedScale(speed);
    const reduced = Boolean(reducedMotion);
    const winners = normalizeWinners(winnersInput);
    if (winners.length === 0) return Promise.resolve({ cancelled: true });

    this.stageEl.replaceChildren();

    const viewport = document.createElement('div');
    viewport.className = 'roll-viewport';

    const topPointer = document.createElement('div');
    topPointer.className = 'roll-pointer roll-pointer-top';
    topPointer.innerHTML = '<div class="roll-pointer-triangle"></div>';

    const bottomPointer = document.createElement('div');
    bottomPointer.className = 'roll-pointer roll-pointer-bottom';
    bottomPointer.innerHTML = '<div class="roll-pointer-triangle"></div>';

    const centerLine = document.createElement('div');
    centerLine.className = 'roll-pointer-line';

    const track = document.createElement('div');
    track.className = 'roll-track';

    // Build a varied ribbon sequence with the winning cluster centered at ROLL_TARGET_INDEX
    const ribbonEntries = [];
    let pool = fisherYatesShuffle(entries);
    while (ribbonEntries.length < ROLL_TOTAL_CARDS) {
      if (pool.length === 0) {
        pool = fisherYatesShuffle(entries);
      }
      const next = pool.pop();
      if (
        entries.length > 1 &&
        ribbonEntries.length > 0 &&
        next === ribbonEntries[ribbonEntries.length - 1]
      ) {
        continue;
      }
      ribbonEntries.push(next);
    }

    const clusterStart = ROLL_TARGET_INDEX - Math.floor((winners.length - 1) / 2);
    const clusterIndices = new Set();
    for (let k = 0; k < winners.length; k += 1) {
      const slot = clusterStart + k;
      ribbonEntries[slot] = winners[k].value;
      clusterIndices.add(slot);
    }
    if (entries.length > 1 && clusterStart > 0 && ribbonEntries[clusterStart - 1] === winners[0].value) {
      const alt = entries.find((item) => item !== winners[0].value);
      if (alt) ribbonEntries[clusterStart - 1] = alt;
    }

    const cardEls = ribbonEntries.map((text, i) => {
      const isWinnerSlot = clusterIndices.has(i);
      const winObj = isWinnerSlot ? winners[i - clusterStart] : null;
      const suitMeta = getCardSuitMeta(winObj ? winObj.index : i, text);
      const card = this.createCardElement(text, suitMeta, {
        faceDown: false,
        backStyle,
        displayIndex: winObj ? winObj.index + 1 : (i % entries.length) + 1,
      });
      track.appendChild(card);
      return card;
    });

    viewport.append(centerLine, topPointer, bottomPointer, track);
    this.stageEl.appendChild(viewport);
    this._updateDeckPill(entries.length, entries.length, 'rolling…');

    return new Promise((resolve) => {
      requestAnimationFrame(() => {
        if (runId !== this.currentRunId) {
          resolve({ cancelled: true });
          return;
        }
        const viewportRect = viewport.getBoundingClientRect();
        const firstRect = cardEls[0].getBoundingClientRect();
        const secondRect = cardEls[1]?.getBoundingClientRect();
        const cardWidth = firstRect.width || 140;
        const step = secondRect ? secondRect.left - firstRect.left : cardWidth + 14;
        const viewportCenter = viewportRect.width / 2;

        // Center midpoint of winning cluster directly beneath brass pointers
        const clusterMidIndex = clusterStart + (winners.length - 1) / 2;
        const targetCenter = clusterMidIndex * step + cardWidth / 2;
        const startOffset = viewportCenter - (2 * step + cardWidth / 2);
        const endOffset = viewportCenter - targetCenter;
        const jitter = (Math.random() - 0.5) * cardWidth * 0.2;

        if (reduced) {
          track.style.transform = `translate3d(${endOffset}px, 0, 0)`;
          cardEls.forEach((c, idx) => {
            if (clusterIndices.has(idx)) {
              c.classList.add('is-winner-landed', 'is-revealed');
            } else {
              c.classList.add('is-dimmed');
            }
          });
          this.sound.playCardFlip();
          this._wait(360, runId).then((ok) => {
            resolve(ok ? { winners, winner: winners[0] } : { cancelled: true });
          });
          return;
        }

        const duration = 2650 * scale;
        const startTime = performance.now();
        let lastCrossedIndex = -1;

        const stepFrame = (now) => {
          if (runId !== this.currentRunId) {
            resolve({ cancelled: true });
            return;
          }
          const elapsed = now - startTime;
          const t = Math.min(1, elapsed / duration);
          const eased = 1 - Math.pow(1 - t, 5);
          const settleBlend = t > 0.88 ? (t - 0.88) / 0.12 : 0;
          const appliedJitter = jitter * (1 - settleBlend);
          const currentX = startOffset + (endOffset - startOffset) * eased + appliedJitter;
          track.style.transform = `translate3d(${currentX}px, 0, 0)`;

          const centerInTrack = viewportCenter - currentX;
          const crossedIndex = Math.round((centerInTrack - cardWidth / 2) / step);
          if (crossedIndex !== lastCrossedIndex && crossedIndex >= 0 && crossedIndex < cardEls.length) {
            lastCrossedIndex = crossedIndex;
            this.sound.playTick(1 - t);
          }

          if (t < 1) {
            this.activeRafId = requestAnimationFrame(stepFrame);
          } else {
            this.activeRafId = null;
            track.style.transform = `translate3d(${endOffset}px, 0, 0)`;
            cardEls.forEach((c, idx) => {
              if (clusterIndices.has(idx)) {
                c.classList.add('is-winner-landed', 'is-revealed');
              } else {
                c.classList.add('is-dimmed');
              }
            });
            this.sound.playCardFlip();
            this._wait(520 * scale, runId).then((ok) => {
              resolve(ok ? { winners, winner: winners[0] } : { cancelled: true });
            });
          }
        };

        track.style.transform = `translate3d(${startOffset}px, 0, 0)`;
        this.activeRafId = requestAnimationFrame(stepFrame);
      });
    });
  }

  /**
   * Animation 4 — Interactive Fan Pick: shuffles face-down and lets the user pick 1..5 cards.
   */
  async playFanPick(
    entries,
    preShuffledDeck,
    {
      backStyle = 'crimson',
      speed = 'normal',
      reducedMotion = false,
      drawCount = 1,
      onAwaitPick,
      onPickProgress,
    } = {},
  ) {
    this.cancel();
    const runId = this.currentRunId;
    const scale = this._speedScale(speed);
    const reduced = Boolean(reducedMotion);

    this.stageEl.replaceChildren();

    const pickCount = Math.min(entries.length, MAX_PICK_CARDS);
    const targetPicks = Math.max(1, Math.min(drawCount, pickCount));
    const assignedItems = preShuffledDeck.slice(0, pickCount);

    const anchor = document.createElement('div');
    anchor.className = 'card-deck-anchor';

    const cardEls = assignedItems.map((item, slotIdx) => {
      const value = typeof item === 'object' ? item.value : item;
      const originalIndex = typeof item === 'object' ? item.index : Math.max(0, entries.indexOf(value));
      const suitMeta = getCardSuitMeta(originalIndex, value);
      const card = this.createCardElement(value, suitMeta, {
        faceDown: false,
        backStyle,
        displayIndex: originalIndex + 1,
        asButton: true,
        ariaLabel: `Pick mystery card ${slotIdx + 1}`,
        extraClasses: ['is-interactive'],
      });
      anchor.appendChild(card);
      return card;
    });

    this.stageEl.appendChild(anchor);
    const measuredWidth = cardEls[0]?.offsetWidth || 152;
    cardEls.forEach((card, slotIdx) => {
      const pose = this._getFanPose(slotIdx, pickCount, { cardWidth: measuredWidth });
      card.style.zIndex = String(slotIdx + 1);
      card.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0) rotateZ(${pose.rot}deg)`;
    });
    this._updateDeckPill(entries.length, pickCount, 'shuffling…');

    if (!reduced) {
      if (!(await this._nextFrame(runId))) return { cancelled: true };
      // Gather & flip face-down
      cardEls.forEach((card, i) => {
        card.style.transition = `transform ${Math.round(320 * scale)}ms cubic-bezier(0.22, 1, 0.36, 1)`;
        card.style.transform = `translate3d(0px, ${-i * 0.7}px, ${i}px) rotateZ(0deg)`;
        this._setCardFaceDown(card, true);
      });
      this.sound.playCardFlick(-0.2);
      if (!(await this._wait(390 * scale, runId))) return { cancelled: true };

      // Quick single riffle cut
      const mid = Math.ceil(cardEls.length / 2);
      cardEls.forEach((card, i) => {
        const dir = i < mid ? -1 : 1;
        card.style.transition = `transform ${Math.round(220 * scale)}ms ease-out`;
        card.style.transform = `translate3d(${dir * Math.min(115, measuredWidth * 0.62)}px, ${-i * 0.8}px, ${i}px) rotateZ(${dir * 7}deg)`;
      });
      this.sound.playCardFlick(0.25);
      if (!(await this._wait(260 * scale, runId))) return { cancelled: true };
      cardEls.forEach((card, i) => {
        card.style.transform = `translate3d(0px, ${-i * 0.6}px, ${i}px) rotateZ(0deg)`;
      });
      this.sound.playCardFlick(0.05);
      if (!(await this._wait(240 * scale, runId))) return { cancelled: true };
    } else {
      cardEls.forEach((card) => this._setCardFaceDown(card, true));
    }

    // Fan cards out for interactive selection
    cardEls.forEach((card, i) => {
      const pose = this._getFanPose(i, pickCount, { spreadFactor: 1.05, cardWidth: measuredWidth });
      card.style.transition = `transform ${Math.round(380 * scale)}ms cubic-bezier(0.16, 1, 0.3, 1), opacity 250ms ease`;
      card.style.zIndex = String(i + 1);
      card.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0) rotateZ(${pose.rot}deg)`;
      card.classList.add('is-pickable');
    });

    this._updateDeckPill(
      entries.length,
      pickCount,
      targetPicks > 1 ? `pick ${targetPicks} cards` : 'pick any card',
    );
    if (typeof onAwaitPick === 'function') onAwaitPick(targetPicks);

    return new Promise((resolve) => {
      const pickedSlots = [];
      const pickedSet = new Set();
      let finishing = false;

      const finishHand = async () => {
        finishing = true;
        this.pickHandler = null;
        const winners = pickedSlots.map((slotIdx) => {
          const item = assignedItems[slotIdx];
          return typeof item === 'object'
            ? { index: item.index, value: item.value }
            : { index: Math.max(0, entries.indexOf(item)), value: item };
        });

        cardEls.forEach((card, i) => {
          card.classList.remove('is-pickable');
          card.disabled = true;
          if (!pickedSet.has(i)) {
            const pose = this._getFanPose(i, pickCount, {
              spreadFactor: 1.08,
              cardWidth: measuredWidth,
            });
            card.style.opacity = '0.3';
            card.style.transform = `translate3d(${pose.x}px, ${pose.y + 24}px, -24px) rotateZ(${pose.rot * 0.8}deg) scale(0.88)`;
          }
        });

        pickedSlots.forEach((slotIdx, rankIdx) => {
          const card = cardEls[slotIdx];
          const spot = this._getSpotlightPose(rankIdx, pickedSlots.length, measuredWidth);
          card.style.zIndex = String(60 + rankIdx);
          card.style.transition = `transform ${Math.round(420 * scale)}ms cubic-bezier(0.16, 1, 0.3, 1)`;
          card.style.transform = `translate3d(${spot.x}px, ${spot.y}px, ${spot.z}px) rotateZ(${spot.rot}deg) scale(${spot.scale})`;
        });

        this._updateDeckPill(entries.length, pickCount, 'revealing…');
        if (!(await this._wait(reduced ? 180 : 520 * scale, runId))) {
          resolve({ cancelled: true });
          return;
        }
        resolve({ winners, winner: winners[0] });
      };

      const selectSlot = async (slotIdx) => {
        if (finishing || pickedSet.has(slotIdx) || runId !== this.currentRunId) return;
        pickedSet.add(slotIdx);
        pickedSlots.push(slotIdx);

        const item = assignedItems[slotIdx];
        const chosenValue = typeof item === 'object' ? item.value : item;
        const chosenCard = cardEls[slotIdx];
        const pose = this._getFanPose(slotIdx, pickCount, {
          spreadFactor: 1.05,
          cardWidth: measuredWidth,
        });

        chosenCard.classList.remove('is-pickable');
        chosenCard.disabled = true;
        chosenCard.style.zIndex = String(50 + pickedSlots.length);
        chosenCard.style.transition = `transform ${Math.round(340 * scale)}ms cubic-bezier(0.16, 1, 0.3, 1)`;
        const liftY = targetPicks > 1 ? pose.y - 54 : pose.y - 34;
        const liftScale = targetPicks > 1 ? 0.96 : 1.08;
        chosenCard.style.transform = `translate3d(${pose.x}px, ${liftY}px, 44px) rotateZ(${pose.rot * 0.45}deg) scale(${liftScale})`;
        this._setCardFaceDown(chosenCard, false);
        chosenCard.setAttribute('aria-label', `Revealed card: ${chosenValue}`);
        this.sound.playCardFlip();
        window.setTimeout(() => {
          if (runId !== this.currentRunId) return;
          chosenCard.classList.add('is-revealed');
        }, Math.round(220 * scale));

        if (pickedSlots.length < targetPicks) {
          const remaining = targetPicks - pickedSlots.length;
          this._updateDeckPill(
            entries.length,
            pickCount,
            `${remaining} more ${remaining === 1 ? 'card' : 'cards'} to pick`,
          );
          if (typeof onPickProgress === 'function') {
            onPickProgress(pickedSlots.length, targetPicks);
          }
          return;
        }

        if (!(await this._wait(reduced ? 100 : 280 * scale, runId))) {
          resolve({ cancelled: true });
          return;
        }
        await finishHand();
      };

      this.pickHandler = (slotIdx) => {
        if (finishing) return;
        if (
          Number.isInteger(slotIdx) &&
          slotIdx >= 0 &&
          slotIdx < cardEls.length &&
          !pickedSet.has(slotIdx)
        ) {
          selectSlot(slotIdx);
          return;
        }
        const available = [];
        for (let i = 0; i < cardEls.length; i += 1) {
          if (!pickedSet.has(i)) available.push(i);
        }
        if (available.length > 0) {
          const randomChoice = available[Math.floor(Math.random() * available.length)];
          selectSlot(randomChoice);
        }
      };

      cardEls.forEach((card, slotIdx) => {
        const pose = this._getFanPose(slotIdx, pickCount, {
          spreadFactor: 1.05,
          cardWidth: measuredWidth,
        });
        card.addEventListener('mouseenter', () => {
          if (finishing || pickedSet.has(slotIdx)) return;
          card.style.zIndex = '45';
          card.style.transform = `translate3d(${pose.x}px, ${pose.y - 26}px, 28px) rotateZ(${pose.rot * 0.8}deg) scale(1.06)`;
        });
        card.addEventListener('mouseleave', () => {
          if (finishing || pickedSet.has(slotIdx)) return;
          card.style.zIndex = String(slotIdx + 1);
          card.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0) rotateZ(${pose.rot}deg)`;
        });
        card.addEventListener('focus', () => {
          if (finishing || pickedSet.has(slotIdx)) return;
          card.style.zIndex = '45';
          card.style.transform = `translate3d(${pose.x}px, ${pose.y - 24}px, 28px) rotateZ(${pose.rot * 0.8}deg) scale(1.06)`;
        });
        card.addEventListener('blur', () => {
          if (finishing || pickedSet.has(slotIdx)) return;
          card.style.zIndex = String(slotIdx + 1);
          card.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0) rotateZ(${pose.rot}deg)`;
        });
        card.addEventListener('click', () => {
          selectSlot(slotIdx);
        });
      });
    });
  }

  /**
   * Trigger a card selection programmatically while in Fan Pick awaiting state.
   */
  pickRandomPendingCard() {
    if (typeof this.pickHandler === 'function') {
      this.pickHandler(-1);
      return true;
    }
    return false;
  }
}
