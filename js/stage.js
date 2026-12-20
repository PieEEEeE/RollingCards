/**
 * CardStage — manages all DOM rendering and choreographed animations inside #card-stage.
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
const ROLL_TOTAL_CARDS = 52;
const ROLL_TARGET_INDEX = 44;

const SPEED_MULTIPLIERS = {
  fast: 0.6,
  normal: 1.0,
  suspense: 1.55,
};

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
   * Animation 1 — Choreographed 3D Riffle Shuffle & Spotlight Reveal.
   */
  async playRiffle(
    entries,
    winner,
    { backStyle = 'crimson', speed = 'normal', reducedMotion = false } = {},
  ) {
    this.cancel();
    const runId = this.currentRunId;
    const scale = this._speedScale(speed);
    const reduced = Boolean(reducedMotion);

    this.stageEl.replaceChildren();
    const stageCards = sampleDeckForStage(entries, MAX_FAN_CARDS, winner.value);
    const cardCount = Math.max(stageCards.length, Math.min(entries.length, 10));
    const displayList = [...stageCards];
    while (displayList.length < cardCount) {
      displayList.push(entries[displayList.length % entries.length]);
    }
    // Guarantee winner occupies the final top slot for a dramatic deal
    const winSlotIndex = displayList.length - 1;
    displayList[winSlotIndex] = winner.value;

    const anchor = document.createElement('div');
    anchor.className = 'card-deck-anchor';
    const cardEls = displayList.map((text, i) => {
      const suitMeta = getCardSuitMeta(i === winSlotIndex ? winner.index : i, text);
      const card = this.createCardElement(text, suitMeta, {
        faceDown: false,
        backStyle,
        displayIndex: i === winSlotIndex ? winner.index + 1 : i + 1,
      });
      anchor.appendChild(card);
      return card;
    });

    this.stageEl.appendChild(anchor);
    const measuredWidth = cardEls[0]?.offsetWidth || null;
    cardEls.forEach((card, i) => {
      const pose = this._getFanPose(i, displayList.length, { cardWidth: measuredWidth });
      card.style.zIndex = String(i + 1);
      card.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0) rotateZ(${pose.rot}deg)`;
    });
    this._updateDeckPill(entries.length, cardEls.length, 'shuffling…');

    const winnerCard = cardEls[winSlotIndex];

    if (reduced) {
      cardEls.forEach((c, idx) => {
        c.style.transition = 'transform 260ms ease, opacity 260ms ease';
        if (idx !== winSlotIndex) {
          c.style.opacity = '0.25';
          c.style.transform = 'translate3d(0, 0, -20px) scale(0.9)';
        } else {
          c.style.zIndex = '50';
          c.style.transform = 'translate3d(0, -10px, 40px) scale(1.12)';
          c.classList.add('is-revealed');
        }
      });
      this.sound.playCardFlip();
      if (!(await this._wait(360, runId))) return { cancelled: true };
      return { winner };
    }

    // Wait for initial fan state to paint before starting CSS transitions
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

    const cardWidth = measuredWidth || cardEls[0]?.getBoundingClientRect().width || 156;
    const stageWidth = this.stageEl.clientWidth || 640;
    const splitX = Math.min(Math.max(88, cardWidth * 0.82), Math.max(78, stageWidth * 0.24));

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
          this.sound.playCardFlick((idx / interleaved.length) - 0.5);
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

    // Phase 3: Spread slightly and glide winner forward to spotlight
    winnerCard.style.zIndex = '60';
    cardEls.forEach((card, i) => {
      if (card === winnerCard) {
        card.style.transition = `transform ${Math.round(430 * scale)}ms cubic-bezier(0.16, 1, 0.3, 1)`;
        card.style.transform = 'translate3d(0px, -16px, 70px) rotateZ(0deg) scale(1.18)';
      } else {
        const pose = this._getFanPose(i, cardEls.length, { spreadFactor: 0.78, cardWidth });
        card.style.transition = `transform ${Math.round(420 * scale)}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${Math.round(380 * scale)}ms ease`;
        card.style.opacity = '0.4';
        card.style.transform = `translate3d(${pose.x}px, ${pose.y + 18}px, -24px) rotateZ(${pose.rot * 0.75}deg) scale(0.9)`;
      }
    });
    this._updateDeckPill(entries.length, cardEls.length, 'revealing…');
    if (!(await this._wait(440 * scale, runId))) return { cancelled: true };

    // Phase 4: 3D Flip Reveal
    this._setCardFaceDown(winnerCard, false);
    this.sound.playCardFlip();
    if (!(await this._wait(360 * scale, runId))) return { cancelled: true };
    winnerCard.classList.add('is-revealed');
    if (!(await this._wait(420 * scale, runId))) return { cancelled: true };

    return { winner };
  }

  /**
   * Animation 2 — Horizontal Rolling Ribbon with brass center pointers & easing ticks.
   */
  playRoll(
    entries,
    winner,
    { backStyle = 'crimson', speed = 'normal', reducedMotion = false } = {},
  ) {
    this.cancel();
    const runId = this.currentRunId;
    const scale = this._speedScale(speed);
    const reduced = Boolean(reducedMotion);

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

    // Build a varied non-repeating ribbon sequence with winner placed at ROLL_TARGET_INDEX
    const ribbonEntries = [];
    let pool = fisherYatesShuffle(entries);
    while (ribbonEntries.length < ROLL_TOTAL_CARDS) {
      if (pool.length === 0) {
        pool = fisherYatesShuffle(entries);
      }
      const next = pool.pop();
      // Avoid immediate duplicate adjacency when deck has >= 2 items
      if (
        entries.length > 1 &&
        ribbonEntries.length > 0 &&
        next === ribbonEntries[ribbonEntries.length - 1]
      ) {
        continue;
      }
      ribbonEntries.push(next);
    }
    ribbonEntries[ROLL_TARGET_INDEX] = winner.value;
    if (entries.length > 1 && ribbonEntries[ROLL_TARGET_INDEX - 1] === winner.value) {
      const alt = entries.find((item) => item !== winner.value);
      if (alt) ribbonEntries[ROLL_TARGET_INDEX - 1] = alt;
    }

    const cardEls = ribbonEntries.map((text, i) => {
      const isTarget = i === ROLL_TARGET_INDEX;
      const suitMeta = getCardSuitMeta(isTarget ? winner.index : i, text);
      const card = this.createCardElement(text, suitMeta, {
        faceDown: false,
        backStyle,
        displayIndex: isTarget ? winner.index + 1 : (i % entries.length) + 1,
      });
      track.appendChild(card);
      return card;
    });

    viewport.append(centerLine, topPointer, bottomPointer, track);
    this.stageEl.appendChild(viewport);
    this._updateDeckPill(entries.length, entries.length, 'rolling…');

    return new Promise((resolve) => {
      // Measure rendered card step cleanly on next frame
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

        const targetCardCenter = ROLL_TARGET_INDEX * step + cardWidth / 2;
        const startOffset = viewportCenter - (2 * step + cardWidth / 2);
        const endOffset = viewportCenter - targetCardCenter;
        // Subtle authentic overshoot/landing variance that settles smoothly
        const jitter = (Math.random() - 0.5) * cardWidth * 0.2;

        if (reduced) {
          track.style.transform = `translate3d(${endOffset}px, 0, 0)`;
          cardEls.forEach((c, idx) => {
            if (idx === ROLL_TARGET_INDEX) {
              c.classList.add('is-winner-landed', 'is-revealed');
            } else {
              c.classList.add('is-dimmed');
            }
          });
          this.sound.playCardFlip();
          this._wait(360, runId).then((ok) => {
            resolve(ok ? { winner } : { cancelled: true });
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
          // Quintic ease-out for crisp wheel-like suspense slowdown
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
              if (idx === ROLL_TARGET_INDEX) {
                c.classList.add('is-winner-landed', 'is-revealed');
              } else {
                c.classList.add('is-dimmed');
              }
            });
            this.sound.playCardFlip();
            this._wait(480 * scale, runId).then((ok) => {
              resolve(ok ? { winner } : { cancelled: true });
            });
          }
        };

        track.style.transform = `translate3d(${startOffset}px, 0, 0)`;
        this.activeRafId = requestAnimationFrame(stepFrame);
      });
    });
  }

  /**
   * Animation 3 — Interactive Fan Pick: shuffles face-down and waits for user pick.
   */
  async playFanPick(
    entries,
    preShuffledDeck,
    { backStyle = 'crimson', speed = 'normal', reducedMotion = false, onAwaitPick } = {},
  ) {
    this.cancel();
    const runId = this.currentRunId;
    const scale = this._speedScale(speed);
    const reduced = Boolean(reducedMotion);

    this.stageEl.replaceChildren();

    const pickCount = Math.min(entries.length, MAX_PICK_CARDS);
    const assignedValues = preShuffledDeck.slice(0, pickCount);

    const anchor = document.createElement('div');
    anchor.className = 'card-deck-anchor';

    const cardEls = assignedValues.map((value, slotIdx) => {
      const originalIndex = entries.indexOf(value);
      const suitMeta = getCardSuitMeta(originalIndex >= 0 ? originalIndex : slotIdx, value);
      const card = this.createCardElement(value, suitMeta, {
        faceDown: false,
        backStyle,
        displayIndex: originalIndex >= 0 ? originalIndex + 1 : slotIdx + 1,
        asButton: true,
        ariaLabel: `Pick mystery card ${slotIdx + 1}`,
        extraClasses: ['is-interactive'],
      });
      anchor.appendChild(card);
      return card;
    });

    this.stageEl.appendChild(anchor);
    const measuredWidth = cardEls[0]?.offsetWidth || null;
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
      const cardW = measuredWidth || cardEls[0]?.getBoundingClientRect().width || 152;
      const mid = Math.ceil(cardEls.length / 2);
      cardEls.forEach((card, i) => {
        const dir = i < mid ? -1 : 1;
        card.style.transition = `transform ${Math.round(220 * scale)}ms ease-out`;
        card.style.transform = `translate3d(${dir * Math.min(115, cardW * 0.62)}px, ${-i * 0.8}px, ${i}px) rotateZ(${dir * 7}deg)`;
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

    // Fan cards out for selection
    cardEls.forEach((card, i) => {
      const pose = this._getFanPose(i, pickCount, { spreadFactor: 1.05, cardWidth: measuredWidth });
      card.style.transition = `transform ${Math.round(380 * scale)}ms cubic-bezier(0.16, 1, 0.3, 1), opacity 250ms ease`;
      card.style.zIndex = String(i + 1);
      card.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0) rotateZ(${pose.rot}deg)`;
      card.classList.add('is-pickable');
    });

    this._updateDeckPill(entries.length, pickCount, 'pick any card');
    if (typeof onAwaitPick === 'function') onAwaitPick();

    return new Promise((resolve) => {
      let chosen = false;

      const selectSlot = async (slotIdx) => {
        if (chosen || runId !== this.currentRunId) return;
        chosen = true;
        this.pickHandler = null;

        const chosenValue = assignedValues[slotIdx];
        const chosenCard = cardEls[slotIdx];
        const originalIndex = Math.max(0, entries.indexOf(chosenValue));

        cardEls.forEach((card, i) => {
          card.classList.remove('is-pickable');
          card.disabled = true;
          if (i === slotIdx) {
            card.style.zIndex = '60';
            card.style.transition = `transform ${Math.round(420 * scale)}ms cubic-bezier(0.16, 1, 0.3, 1)`;
            card.style.transform = 'translate3d(0px, -16px, 70px) rotateZ(0deg) scale(1.18)';
          } else {
            const pose = this._getFanPose(i, pickCount, { spreadFactor: 1.08, cardWidth: measuredWidth });
            card.style.opacity = '0.32';
            card.style.transform = `translate3d(${pose.x}px, ${pose.y + 24}px, -24px) rotateZ(${pose.rot * 0.8}deg) scale(0.88)`;
          }
        });

        this._updateDeckPill(entries.length, pickCount, 'revealing…');
        if (!(await this._wait(reduced ? 80 : 380 * scale, runId))) {
          resolve({ cancelled: true });
          return;
        }

        this._setCardFaceDown(chosenCard, false);
        chosenCard.setAttribute('aria-label', `Revealed card: ${chosenValue}`);
        this.sound.playCardFlip();
        if (!(await this._wait(reduced ? 120 : 380 * scale, runId))) {
          resolve({ cancelled: true });
          return;
        }

        chosenCard.classList.add('is-revealed');
        if (!(await this._wait(reduced ? 160 : 420 * scale, runId))) {
          resolve({ cancelled: true });
          return;
        }

        resolve({ winner: { index: originalIndex, value: chosenValue } });
      };

      this.pickHandler = (slotIdx) => {
        const safeIdx =
          Number.isInteger(slotIdx) && slotIdx >= 0 && slotIdx < cardEls.length
            ? slotIdx
            : Math.floor(Math.random() * cardEls.length);
        selectSlot(safeIdx);
      };

      cardEls.forEach((card, slotIdx) => {
        const pose = this._getFanPose(slotIdx, pickCount, { spreadFactor: 1.05, cardWidth: measuredWidth });
        card.addEventListener('mouseenter', () => {
          if (chosen) return;
          card.style.zIndex = '45';
          card.style.transform = `translate3d(${pose.x}px, ${pose.y - 26}px, 28px) rotateZ(${pose.rot * 0.8}deg) scale(1.06)`;
        });
        card.addEventListener('mouseleave', () => {
          if (chosen) return;
          card.style.zIndex = String(slotIdx + 1);
          card.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0) rotateZ(${pose.rot}deg)`;
        });
        card.addEventListener('focus', () => {
          if (chosen) return;
          card.style.zIndex = '45';
          card.style.transform = `translate3d(${pose.x}px, ${pose.y - 24}px, 28px) rotateZ(${pose.rot * 0.8}deg) scale(1.06)`;
        });
        card.addEventListener('blur', () => {
          if (chosen) return;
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
