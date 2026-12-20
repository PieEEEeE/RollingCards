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

/**
 * Parse newline-separated entries, trimming whitespace and dropping blanks.
 * Preserves Unicode, emojis, special characters, and intentional duplicates.
 */
export function parseEntries(rawText) {
  if (typeof rawText !== 'string') return [];
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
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

/**
 * Encode a list of entries into a UTF-8-safe base64url hash string ("#deck=...").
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
 * Decode a "#deck=..." hash back into an array of entry strings.
 * Returns null safely if the hash is absent or malformed.
 */
export function decodeDeckFromHash(hash) {
  if (typeof hash !== 'string' || hash.length === 0) return null;
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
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
 * an optional pinned value is present when requested.
 */
export function sampleDeckForStage(entries, maxCount, pinnedValue = null) {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  if (entries.length <= maxCount) {
    return [...entries];
  }
  const sampled = [];
  const step = entries.length / maxCount;
  for (let i = 0; i < maxCount; i += 1) {
    sampled.push(entries[Math.floor(i * step)]);
  }
  if (pinnedValue !== null && !sampled.includes(pinnedValue)) {
    sampled[sampled.length - 1] = pinnedValue;
  }
  return sampled;
}
