import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ENTRIES,
  PRESETS,
  parseEntries,
  fisherYatesShuffle,
  pickRandomEntry,
  pickRandomEntries,
  removeSingleOccurrence,
  removeMultipleOccurrences,
  computeResultsTally,
  sortEntries,
  encodeDeckToHash,
  encodeDeckToCompactHash,
  decodeDeckFromHash,
  decodeDeckFromHashAsync,
  getCardTypographyClass,
  getCardSuitMeta,
  sampleDeckForStage,
} from '../js/deck.js';

describe('parseEntries', () => {
  it('trims whitespace, removes blank lines, and handles CRLF', () => {
    const raw = '  Ali  \r\n\n   Beatriz\t\n  \r\nCharles\n';
    assert.deepEqual(parseEntries(raw), ['Ali', 'Beatriz', 'Charles']);
  });

  it('preserves unicode, emojis, HTML-like text, and intentional duplicates', () => {
    const raw = 'Ramen 🍜\n<b>Pizza</b>\nសួស្តី\nRamen 🍜';
    assert.deepEqual(parseEntries(raw), ['Ramen 🍜', '<b>Pizza</b>', 'សួស្តី', 'Ramen 🍜']);
  });

  it('returns an empty array for non-string or empty input', () => {
    assert.deepEqual(parseEntries(''), []);
    assert.deepEqual(parseEntries('   \n\t\n'), []);
    assert.deepEqual(parseEntries(null), []);
  });
});

describe('fisherYatesShuffle', () => {
  it('preserves all elements including duplicates and does not mutate input', () => {
    const input = ['A', 'B', 'A', 'C', 'D', 'E'];
    const snapshot = [...input];
    const shuffled = fisherYatesShuffle(input);

    assert.deepEqual(input, snapshot);
    assert.equal(shuffled.length, input.length);
    assert.deepEqual([...shuffled].sort(), [...input].sort());
  });

  it('produces varied permutations over repeated runs', () => {
    const input = [...DEFAULT_ENTRIES];
    const seen = new Set();
    for (let i = 0; i < 12; i += 1) {
      seen.add(fisherYatesShuffle(input).join('|'));
    }
    assert.ok(seen.size > 1, 'Expected multiple distinct shuffle orders');
  });

  it('honors an injected deterministic rng', () => {
    const fixedRng = () => 0;
    const result = fisherYatesShuffle(['a', 'b', 'c'], fixedRng);
    assert.deepEqual(result, ['b', 'c', 'a']);
  });
});

describe('pickRandomEntry', () => {
  it('returns null for an empty deck', () => {
    assert.equal(pickRandomEntry([]), null);
  });

  it('returns valid index/value pairs and covers all entries over many trials', () => {
    const entries = ['Alpha', 'Beta', 'Gamma', 'Delta'];
    const hits = new Set();
    for (let i = 0; i < 120; i += 1) {
      const picked = pickRandomEntry(entries);
      assert.ok(picked !== null);
      assert.ok(picked.index >= 0 && picked.index < entries.length);
      assert.equal(picked.value, entries[picked.index]);
      hits.add(picked.value);
    }
    assert.equal(hits.size, entries.length);
  });
});

describe('removeSingleOccurrence', () => {
  it('removes only one copy when duplicates exist', () => {
    const entries = ['Ali', 'Beatriz', 'Ali', 'Charles'];
    const result = removeSingleOccurrence(entries, 'Ali', 2);
    assert.equal(result.removedValue, 'Ali');
    assert.deepEqual(result.entries, ['Ali', 'Beatriz', 'Charles']);
    // Original array must stay untouched
    assert.equal(entries.length, 4);
  });

  it('falls back to first matching value when preferredIndex does not match', () => {
    const entries = ['Ali', 'Beatriz', 'Ali'];
    const result = removeSingleOccurrence(entries, 'Ali', 1);
    assert.equal(result.removedValue, 'Ali');
    assert.deepEqual(result.entries, ['Beatriz', 'Ali']);
  });

  it('handles missing value cleanly', () => {
    const entries = ['Ali', 'Beatriz'];
    const result = removeSingleOccurrence(entries, 'Zara', 0);
    assert.equal(result.removedValue, null);
    assert.deepEqual(result.entries, ['Ali', 'Beatriz']);
  });
});

describe('sortEntries', () => {
  it('sorts case-insensitively and numerically without mutating input', () => {
    const entries = ['zebra', 'Item 10', 'Apple', 'item 2'];
    const sorted = sortEntries(entries);
    assert.deepEqual(sorted, ['Apple', 'item 2', 'Item 10', 'zebra']);
    assert.deepEqual(entries, ['zebra', 'Item 10', 'Apple', 'item 2']);
  });
});

describe('encodeDeckToHash / decodeDeckFromHash', () => {
  it('round-trips ASCII, emojis, HTML characters, Khmer, and Japanese losslessly', () => {
    const deck = [
      'Ali & Beatriz',
      '<script>alert(1)</script>',
      'Ramen 🍜🔥',
      'សួស្តីកម្ពុជា',
      '日本語カード',
    ];
    const hash = encodeDeckToHash(deck);
    assert.ok(hash.startsWith('#deck='));
    assert.deepEqual(decodeDeckFromHash(hash), deck);
  });

  it('returns null safely on absent or malformed hashes', () => {
    assert.equal(decodeDeckFromHash(''), null);
    assert.equal(decodeDeckFromHash('#other=123'), null);
    assert.equal(decodeDeckFromHash('#deck='), null);
    assert.equal(decodeDeckFromHash('#deck=***not-base64***'), null);
    assert.equal(decodeDeckFromHash('#deck=' + Buffer.from('{"a":1}').toString('base64url')), null);
  });

  it('produces shorter compact hashes and round-trips short, weighted, unicode, and large decks', async () => {
    const starterCompact = await encodeDeckToCompactHash(DEFAULT_ENTRIES);
    const starterLegacy = encodeDeckToHash(DEFAULT_ENTRIES);
    assert.ok(starterCompact.startsWith('#d=') || starterCompact.startsWith('#l='));
    assert.ok(
      starterCompact.length < starterLegacy.length,
      `Expected compact hash (${starterCompact.length}) to be shorter than legacy (${starterLegacy.length})`,
    );
    assert.deepEqual(await decodeDeckFromHashAsync(starterCompact), DEFAULT_ENTRIES);
    // Legacy #deck= links remain readable via decodeDeckFromHashAsync
    assert.deepEqual(await decodeDeckFromHashAsync(starterLegacy), DEFAULT_ENTRIES);

    const unicodeDeck = ['Pizza *3', 'Ramen 🍜', 'សួស្តីកម្ពុជា', '日本語カード'];
    const unicodeHash = await encodeDeckToCompactHash(unicodeDeck);
    assert.deepEqual(await decodeDeckFromHashAsync(unicodeHash), unicodeDeck);

    // Larger repetitive deck benefits strongly from deflate-raw (#d=)
    const largeDeck = Array.from({ length: 40 }, (_, i) => `Team Member ${i + 1}`);
    const largeCompact = await encodeDeckToCompactHash(largeDeck);
    const largeLegacy = encodeDeckToHash(largeDeck);
    assert.ok(largeCompact.startsWith('#d='));
    assert.ok(largeCompact.length < largeLegacy.length * 0.5);
    assert.deepEqual(await decodeDeckFromHashAsync(largeCompact), largeDeck);

    // Malformed compressed hash returns null cleanly
    assert.equal(await decodeDeckFromHashAsync('#d=not_valid_deflate_bytes'), null);
  });
});

describe('getCardTypographyClass', () => {
  it('maps lengths to responsive card font classes', () => {
    assert.equal(getCardTypographyClass('Ali'), 'text-xl');
    assert.equal(getCardTypographyClass('A♠'), 'text-xl');
    assert.equal(getCardTypographyClass('Beatriz'), 'text-lg');
    assert.equal(getCardTypographyClass('Wood-Fired Pizza'), 'text-md');
    assert.equal(getCardTypographyClass('Two truths and a very sneaky little lie'), 'text-sm');
    assert.equal(
      getCardTypographyClass('This is an exceptionally long card label that should shrink gracefully'),
      'text-xs',
    );
  });
});

describe('getCardSuitMeta and PRESETS', () => {
  it('returns deterministic suit symbol and color class', () => {
    const a = getCardSuitMeta(0, 'Ali');
    const b = getCardSuitMeta(0, 'Ali');
    assert.deepEqual(a, b);
    assert.ok(a.symbol);
    assert.ok(a.colorClass.startsWith('suit-'));
  });

  it('defines non-empty curated presets including classic defaults', () => {
    assert.deepEqual(PRESETS.classic.entries, DEFAULT_ENTRIES);
    for (const preset of Object.values(PRESETS)) {
      assert.ok(preset.label.length > 0);
      assert.ok(Array.isArray(preset.entries) && preset.entries.length >= 4);
    }
  });
});

describe('weighted parseEntries', () => {
  it('expands trailing *N weight syntax cleanly and clamps extreme weights', () => {
    const raw = 'Pizza *3\nTacos\nSushi *2\nItem *0\nWild *999';
    const parsed = parseEntries(raw);
    assert.deepEqual(parsed.slice(0, 7), [
      'Pizza',
      'Pizza',
      'Pizza',
      'Tacos',
      'Sushi',
      'Sushi',
      'Item *0',
    ]);
    // Wild *999 clamped to 50 copies
    assert.equal(parsed.filter((v) => v === 'Wild').length, 50);
  });
});

describe('pickRandomEntries & removeMultipleOccurrences', () => {
  it('draws distinct indices without replacement up to deck size', () => {
    const deck = ['A', 'B', 'C', 'D', 'E'];
    const hand = pickRandomEntries(deck, 3);
    assert.equal(hand.length, 3);
    const uniqueIndices = new Set(hand.map((item) => item.index));
    assert.equal(uniqueIndices.size, 3);
    for (const item of hand) {
      assert.equal(item.value, deck[item.index]);
    }
    // Asking for more than deck size clamps cleanly to deck size
    assert.equal(pickRandomEntries(deck, 10).length, 5);
  });

  it('removes all drawn occurrences accurately without mutating input', () => {
    const deck = ['A', 'B', 'A', 'C', 'D'];
    const result = removeMultipleOccurrences(deck, [
      { index: 0, value: 'A' },
      { index: 3, value: 'C' },
    ]);
    assert.deepEqual(result.entries, ['B', 'A', 'D']);
    assert.equal(result.removedValues.length, 2);
    assert.equal(deck.length, 5);
  });
});

describe('computeResultsTally & sampleDeckForStage', () => {
  it('aggregates draw counts and percentages sorted descending', () => {
    const results = [
      { value: 'Ramen', symbol: '♠', colorClass: 'suit-navy' },
      { value: 'Tacos', symbol: '♥', colorClass: 'suit-crimson' },
      { value: 'Ramen', symbol: '♠', colorClass: 'suit-navy' },
      { value: 'Ramen', symbol: '♠', colorClass: 'suit-navy' },
    ];
    const tally = computeResultsTally(results);
    assert.equal(tally.length, 2);
    assert.equal(tally[0].value, 'Ramen');
    assert.equal(tally[0].count, 3);
    assert.equal(tally[0].share, 75);
    assert.equal(tally[1].value, 'Tacos');
    assert.equal(tally[1].count, 1);
    assert.equal(tally[1].share, 25);
  });

  it('guarantees all pinned values appear in sampled stage deck', () => {
    const bigDeck = Array.from({ length: 40 }, (_, i) => `Card ${i + 1}`);
    const sampled = sampleDeckForStage(bigDeck, 12, ['Card 2', 'Card 39']);
    assert.equal(sampled.length, 12);
    assert.ok(sampled.includes('Card 2'));
    assert.ok(sampled.includes('Card 39'));
  });
});

