/**
 * Pure deck utilities for RollingCards.
 * Zero DOM dependencies so every helper can be tested directly in Node.
 */

export const DEFAULT_ENTRIES = [
  'Ali',
  'Beatriz',
  'Charles',
  'Diya',
  'Eric',
  'Fatima',
  'Gabriel',
  'Hana',
];

export const PRESETS = {
  classic: {
    label: 'Classic Names',
    description: 'Eight starter names',
    entries: [...DEFAULT_ENTRIES],
  },
  dinner: {
    label: 'Dinner Ideas',
    description: 'Settle tonight’s meal',
    entries: [
      'Ramen',
      'Tacos',
      'Sushi',
      'Wood-Fired Pizza',
      'Thai Curry',
      'Dumplings',
      'Mediterranean Bowl',
      'Burgers',
    ],
  },
  icebreakers: {
    label: 'Team Icebreakers',
    description: 'Warm up a meeting',
    entries: [
      'Two truths and a lie',
      'Favorite childhood snack',
      'Best book read this year',
      'Dream travel destination',
      'Hidden talent or hobby',
      'Most-used emoji lately',
      'Morning person or night owl',
      'Comfort movie on repeat',
    ],
  },
  standup: {
    label: 'Standup Order',
    description: 'Pick who shares next',
    entries: ['Frontend', 'Backend', 'Design', 'QA', 'Product', 'DevOps'],
  },
  yesno: {
    label: 'Decision Deck',
    description: 'Quick tie-breakers',
    entries: [
      'Definitely Yes',
      'Go For It',
      'Ask Again Later',
      'Sleep On It',
      'Flip Another',
      'Probably Not',
    ],
  },
  playing: {
    label: 'Playing Cards',
    description: 'Classic high cards',
    entries: ['A♠', 'K♥', 'Q♦', 'J♣', '10♠', '9♥', '8♦', '7♣', 'Joker'],
  },
};

const SUIT_META = [
  { symbol: '♠', name: 'spade', colorClass: 'suit-navy' },
  { symbol: '♥', name: 'heart', colorClass: 'suit-crimson' },
  { symbol: '♦', name: 'diamond', colorClass: 'suit-ochre' },
  { symbol: '♣', name: 'club', colorClass: 'suit-forest' },
  { symbol: '✦', name: 'star', colorClass: 'suit-teal' },
  { symbol: '◈', name: 'lozenge', colorClass: 'suit-burgundy' },
];

const HASH_PREFIX = 'deck=';
const UINT32_RANGE = 0x100000000;

const MAX_ENTRY_WEIGHT = 50;
const WEIGHT_LINE_RE = /^(.+?)\s+\*(\d+)$/;

/**
 * Parse newline-separated entries, trimming whitespace and dropping blanks.
 * Supports optional inline weight syntax like "Pizza *3" (expanded 1..50 copies).
 * Preserves Unicode, emojis, special characters, and intentional duplicates.
 */
export function parseEntries(rawText) {
  if (typeof rawText !== 'string') return [];
  const expanded = [];
  const lines = rawText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const match = WEIGHT_LINE_RE.exec(trimmed);
    if (match) {
      const label = match[1].trim();
      const rawWeight = Number.parseInt(match[2], 10);
      if (label.length > 0 && Number.isFinite(rawWeight) && rawWeight >= 1) {
        const copies = Math.min(rawWeight, MAX_ENTRY_WEIGHT);
        for (let k = 0; k < copies; k += 1) {
          expanded.push(label);
        }
        continue;
      }
    }
    expanded.push(trimmed);
  }
  return expanded;
}

/**
 * Return an unbiased uniform integer in [0, max).
 * Uses Web Crypto with rejection sampling when available.
 */
export function secureRandomInt(max) {
  if (!Number.isInteger(max) || max <= 0) {
    throw new RangeError(`max must be a positive integer, received ${max}`);
  }
  if (max === 1) return 0;

  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buffer = new Uint32Array(1);
    const limit = UINT32_RANGE - (UINT32_RANGE % max);
    let candidate;
    do {
      cryptoObj.getRandomValues(buffer);
      candidate = buffer[0];
    } while (candidate >= limit);
    return candidate % max;
  }

  return Math.floor(Math.random() * max);
}

/**
 * Return a new array containing items shuffled with Fisher-Yates.
 * Does not mutate the input array.
 */
export function fisherYatesShuffle(items, rng = secureRandomInt) {
  const copy = Array.from(items);
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = rng(i + 1);
    const temp = copy[i];
    copy[i] = copy[j];
    copy[j] = temp;
  }
  return copy;
}

/**
 * Choose a single uniformly random entry from the list.
 * Returns null if the list is empty.
 */
export function pickRandomEntry(entries, rng = secureRandomInt) {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const index = rng(entries.length);
  return { index, value: entries[index] };
}

/**
 * Uniformly draw up to `count` distinct card slots from the deck without replacement.
 * Returns an array of `{ index, value }` objects.
 */
export function pickRandomEntries(entries, count = 1, rng = secureRandomInt) {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const targetCount = Math.max(1, Math.min(Math.floor(Number(count) || 1), entries.length));
  if (targetCount === 1) {
    const single = pickRandomEntry(entries, rng);
    return single ? [single] : [];
  }
  const indexed = entries.map((value, index) => ({ index, value }));
  return fisherYatesShuffle(indexed, rng).slice(0, targetCount);
}

/**
 * Remove the entry at targetIndex without mutating the input array.
 */
export function removeEntryAt(entries, targetIndex) {
  if (!Array.isArray(entries) || targetIndex < 0 || targetIndex >= entries.length) {
    return { entries: Array.isArray(entries) ? [...entries] : [], removedValue: null };
  }
  const copy = [...entries];
  const [removedValue] = copy.splice(targetIndex, 1);
  return { entries: copy, removedValue };
}

/**
 * Remove exactly one occurrence of value, preferring preferredIndex when it matches.
 * Preserves any other duplicate copies so intentional weighting keeps working.
 */
export function removeSingleOccurrence(entries, value, preferredIndex = -1) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { entries: [], removedValue: null };
  }
  if (
    Number.isInteger(preferredIndex) &&
    preferredIndex >= 0 &&
    preferredIndex < entries.length &&
    entries[preferredIndex] === value
  ) {
    return removeEntryAt(entries, preferredIndex);
  }
  const foundIndex = entries.indexOf(value);
  if (foundIndex === -1) {
    return { entries: [...entries], removedValue: null };
  }
  return removeEntryAt(entries, foundIndex);
}

/**
 * Remove multiple drawn entries (one occurrence per winner object `{ value, index }`).
 * Returns `{ entries, removedValues }` without mutating inputs.
 */
export function removeMultipleOccurrences(entries, targets) {
  if (!Array.isArray(entries) || !Array.isArray(targets) || targets.length === 0) {
    return { entries: Array.isArray(entries) ? [...entries] : [], removedValues: [] };
  }
  // Remove higher indices first so lower preferred indices stay aligned
  const ordered = [...targets].sort((a, b) => (b.index ?? -1) - (a.index ?? -1));
  let remaining = [...entries];
  const removedValues = [];
  for (let i = 0; i < ordered.length; i += 1) {
    const target = ordered[i];
    const res = removeSingleOccurrence(remaining, target.value, target.index);
    remaining = res.entries;
    if (res.removedValue !== null) {
      removedValues.push(res.removedValue);
    }
  }
  return { entries: remaining, removedValues };
}

/**
 * Aggregate draw history into a sorted leaderboard/tally with win counts and percentages.
 */
export function computeResultsTally(results) {
  if (!Array.isArray(results) || results.length === 0) return [];
  const total = results.length;
  const counts = new Map();
  for (let i = 0; i < results.length; i += 1) {
    const item = results[i];
    if (!item || typeof item.value !== 'string') continue;
    const existing = counts.get(item.value);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(item.value, {
        value: item.value,
        count: 1,
        symbol: item.symbol || '✦',
        colorClass: item.colorClass || 'suit-crimson',
      });
    }
  }
  return Array.from(counts.values())
    .map((row) => ({
      ...row,
      share: Math.round((row.count / total) * 100),
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.value.localeCompare(b.value, undefined, { sensitivity: 'base', numeric: true });
    });
}

/**
 * Return a new array sorted alphabetically in a locale-aware, case-insensitive order.
 */
export function sortEntries(entries) {
  return [...entries].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }),
  );
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(base64Url) {
  if (!/^[A-Za-z0-9_-]*$/.test(base64Url)) {
    throw new Error('Invalid base64url characters');
  }
  const paddedLength = base64Url.length + ((4 - (base64Url.length % 4)) % 4);
  const base64 = base64Url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(paddedLength, '=');
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

const PLAIN_HASH_PREFIX = 'l=';
const COMPRESSED_HASH_PREFIX = 'd=';

async function transformStreamBytes(bytes, stream) {
  const piped = new Blob([bytes]).stream().pipeThrough(stream);
  const buffer = await new Response(piped).arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Encode a list of entries into a UTF-8-safe base64url hash string ("#deck=...").
 * Kept for backwards compatibility with legacy share links.
 */
export function encodeDeckToHash(entries) {
  const clean = Array.isArray(entries)
    ? entries.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const json = JSON.stringify(clean);
  const bytes = new TextEncoder().encode(json);
  return `#${HASH_PREFIX}${bytesToBase64Url(bytes)}`;
}

/**
 * Encode a list of deck lines into the shortest possible URL hash:
 * compares compact newline UTF-8 ("#l=...") against deflate-raw compressed ("#d=...")
 * and returns whichever is shorter.
 */
export async function encodeDeckToCompactHash(lines) {
  const clean = Array.isArray(lines)
    ? lines.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const plainText = clean.join('\n');
  const rawBytes = new TextEncoder().encode(plainText);
  const plainHash = `#${PLAIN_HASH_PREFIX}${bytesToBase64Url(rawBytes)}`;

  if (typeof globalThis.CompressionStream === 'function' && rawBytes.byteLength > 0) {
    try {
      const compressed = await transformStreamBytes(
        rawBytes,
        new globalThis.CompressionStream('deflate-raw'),
      );
      const compressedHash = `#${COMPRESSED_HASH_PREFIX}${bytesToBase64Url(compressed)}`;
      return compressedHash.length < plainHash.length ? compressedHash : plainHash;
    } catch {
      // Fall back to compact plain hash if deflate-raw is unsupported
    }
  }

  return plainHash;
}

/**
 * Decode a legacy "#deck=..." or compact "#l=..." hash synchronously into an array of lines.
 * Returns null safely if the hash is absent, compressed ("#d=..."), or malformed.
 */
export function decodeDeckFromHash(hash) {
  if (typeof hash !== 'string' || hash.length === 0) return null;
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;

  if (trimmed.startsWith(PLAIN_HASH_PREFIX)) {
    const payload = trimmed.slice(PLAIN_HASH_PREFIX.length);
    if (!payload) return null;
    try {
      const bytes = base64UrlToBytes(payload);
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    } catch {
      return null;
    }
  }

  if (!trimmed.startsWith(HASH_PREFIX)) return null;

  const payload = trimmed.slice(HASH_PREFIX.length);
  if (!payload) return null;

  try {
    const bytes = base64UrlToBytes(payload);
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return null;
    const entries = parsed
      .filter((item) => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
    return entries;
  } catch {
    return null;
  }
}

/**
 * Decode any RollingCards share hash ("#d=..." compressed, "#l=..." compact, or legacy "#deck=...").
 * Returns null safely if the hash is absent or malformed.
 */
export async function decodeDeckFromHashAsync(hash) {
  if (typeof hash !== 'string' || hash.length === 0) return null;
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;

  if (trimmed.startsWith(COMPRESSED_HASH_PREFIX)) {
    const payload = trimmed.slice(COMPRESSED_HASH_PREFIX.length);
    if (!payload || typeof globalThis.DecompressionStream !== 'function') return null;
    try {
      const compressedBytes = base64UrlToBytes(payload);
      const rawBytes = await transformStreamBytes(
        compressedBytes,
        new globalThis.DecompressionStream('deflate-raw'),
      );
      const text = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
      return text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    } catch {
      return null;
    }
  }

  return decodeDeckFromHash(hash);
}

/**
 * Choose a responsive typography size class for a card face label based on length.
 */
export function getCardTypographyClass(text) {
  const length = Array.from(String(text ?? '').trim()).length;
  if (length <= 5) return 'text-xl';
  if (length <= 12) return 'text-lg';
  if (length <= 24) return 'text-md';
  if (length <= 42) return 'text-sm';
  return 'text-xs';
}

/**
 * Deterministically assign a heritage suit symbol and color class to an entry.
 */
export function getCardSuitMeta(index = 0, text = '') {
  const str = String(text ?? '');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  const slot = Math.abs((hash + Number(index || 0)) % SUIT_META.length);
  return SUIT_META[slot];
}

/**
 * Sample up to maxCount items for visual card stacks while guaranteeing
 * optional pinned value(s) are present when requested.
 */
export function sampleDeckForStage(entries, maxCount, pinnedValues = null) {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  if (entries.length <= maxCount) {
    return [...entries];
  }
  const sampled = [];
  const step = entries.length / maxCount;
  for (let i = 0; i < maxCount; i += 1) {
    sampled.push(entries[Math.floor(i * step)]);
  }
  const pins = Array.isArray(pinnedValues)
    ? pinnedValues.filter((v) => v !== null && v !== undefined)
    : pinnedValues !== null && pinnedValues !== undefined
      ? [pinnedValues]
      : [];
  let replaceCursor = sampled.length - 1;
  for (let i = 0; i < pins.length && replaceCursor >= 0; i += 1) {
    if (!sampled.includes(pins[i])) {
      sampled[replaceCursor] = pins[i];
      replaceCursor -= 1;
    }
  }
  return sampled;
}
