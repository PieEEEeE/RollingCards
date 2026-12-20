import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ENTRIES,
  PRESETS,
  parseEntries,
  fisherYatesShuffle,
  pickRandomEntry,
  removeSingleOccurrence,
  sortEntries,
  encodeDeckToHash,
  decodeDeckFromHash,
  getCardTypographyClass,
  getCardSuitMeta,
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
