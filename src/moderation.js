import * as badwordsModule from 'indonesian-badwords';

const api = typeof badwordsModule.Badwords === 'function'
  ? badwordsModule
  : (badwordsModule.default && typeof badwordsModule.default.Badwords === 'function'
    ? badwordsModule.default
    : badwordsModule);

const BadwordsCtor = api.Badwords;
const expandedDictionary = Array.isArray(api.expandedDictionary) ? api.expandedDictionary : [];
const defaultAllowPhrases = Array.isArray(api.defaultAllowPhrases) ? api.defaultAllowPhrases : [];
const fallbackChecker = typeof api.flag === 'function'
  ? api
  : (badwordsModule.default && typeof badwordsModule.default.flag === 'function'
    ? badwordsModule.default
    : null);

// Kata normal Indonesia / Jawa / Surabaya dan awalan kata umum (agar tidak terhapus saat sedang mengetik).
const SAFE_WORDS = new Set([
  'dan', 'dia', 'jam', 'bang', 'kon', 'demi', 'diam', 'dian', 'dong', 'mata',
  'sang', 'luck', 'bulu', 'jala', 'juri', 'kiri', 'kura', 'meme', 'mem',
  'siri', 'titi', 'tail', 'wing', 'baba', 'bebe', 'pila', 'puka', 'tela',
  'temp', 'tote',
  // Awalan kata umum Hari Ibu yang bertumpang tindih dengan awalan kamus
  'memb', 'samp', 'sampa', 'tolo', 'kepa', 'pela', 'jang', 'jara', 'gemb',
  'gend', 'kabu', 'kamp', 'kampu', 'kampun', 'kampung', 'kent', 'mamp',
  'mampu', 'pant', 'panta', 'keme', 'coco', 'bere', 'belo', 'bude', 'buju',
  'lape', 'manc', 'pese', 'sunt', 'sint', 'sili',
]);

// Awalan / singkatan 3 huruf yang jelas mengarah ke bad word.
const UNAMBIGUOUS_3CHAR_PREFIXES = new Set([
  'anj', 'ajg', 'asu', 'asw', 'cok', 'cuk', 'tai', 'tae', 'bct', 'bgs', 'bng',
  'gbl', 'gob', 'knt', 'jnc', 'dnc', 'mmk', 'mek', 'puk', 'pej', 'pep', 'ple',
  'bok', 'jmb', 'nji', 'njr', 'anc', 'any', 'anz', 'asy', 'bji', 'bjr', 'cib',
  'ewe', 'iti', 'jia', 'jil', 'keh', 'kic', 'kli', 'mpe', 'ngl', 'nye', 'oge',
  'ubl',
]);

const LEET_MAP = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  '$': 's',
};

const checker = typeof BadwordsCtor === 'function'
  ? new BadwordsCtor({
    dictionary: expandedDictionary,
    allowPhrases: defaultAllowPhrases,
    ignoreRepeatedLetters: true,
  })
  : fallbackChecker;

const dictWords = expandedDictionary.map((w) => w.toLowerCase());

function normalizeToken(raw) {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[013457@$]/g, (ch) => LEET_MAP[ch] || ch)
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1{2,}/g, '$1');
}

function isBadPrefixToken(raw) {
  const token = normalizeToken(raw);
  if (token.length < 3) return null;
  if (SAFE_WORDS.has(token)) return null;

  if (token.length === 3) {
    return UNAMBIGUOUS_3CHAR_PREFIXES.has(token) ? token : null;
  }

  // token.length >= 4: cek apakah menjadi awalan dari kata di expandedDictionary (mis. "kont" -> "kontol")
  return dictWords.some((word) => word.startsWith(token)) ? token : null;
}

function findPrefixMatches(text) {
  const tokens = text.split(/\s+/).filter(Boolean);
  const found = [];

  for (const raw of tokens) {
    const match = isBadPrefixToken(raw);
    if (match) found.push(match);
  }

  return found;
}

function analyzeSafely(text) {
  const input = typeof text === 'string' ? text : '';
  if (!input.trim() || !checker) {
    return { occurrenceCount: 0, badwords: [], locations: [] };
  }

  try {
    const report = checker.analyze(input);
    const badwords = Array.isArray(report?.badwords) ? report.badwords : [];
    const locations = Array.isArray(report?.locations) ? report.locations : [];
    const occurrenceCount = typeof report?.occurrenceCount === 'number'
      ? report.occurrenceCount
      : badwords.length;
    return { occurrenceCount, badwords, locations };
  } catch (error) {
    console.warn('Gagal menganalisis bad words dengan analyze(), fallback ke flag():', error);
    const flagged = checker.flag(input);
    return { occurrenceCount: flagged ? 1 : 0, badwords: [], locations: [] };
  }
}

function removeFlaggedSpans(text, locations) {
  if (!locations.length) return text;
  const sorted = [...locations].sort((a, b) => a.index - b.index || b.end - a.end);
  const merged = [];

  for (const loc of sorted) {
    if (typeof loc.index !== 'number' || typeof loc.end !== 'number') continue;
    const prev = merged[merged.length - 1];
    if (prev && loc.index <= prev.end) {
      prev.end = Math.max(prev.end, loc.end);
    } else {
      merged.push({ index: loc.index, end: loc.end });
    }
  }

  if (!merged.length) return text;

  let result = '';
  let cursor = 0;
  for (const span of merged) {
    result += text.slice(cursor, span.index);
    cursor = span.end;
  }
  result += text.slice(cursor);
  return result;
}

/**
 * Hapus bad word & awalan >= 3 huruf langsung dari teks kolom pesan (real-time).
 * Kolom nama tidak melalui fungsi ini.
 */
export function sanitizeMessageInput(text) {
  const input = typeof text === 'string' ? text : '';
  if (!input) {
    return { cleanedText: '', removedWords: [], didRemove: false };
  }

  const removedWords = [];
  let didRemove = false;
  let workingText = input;

  // 1. Hapus frasa / kata bad word utuh (termasuk multi-kata seperti "cuki mai").
  const fullReport = analyzeSafely(workingText);
  if (fullReport.occurrenceCount > 0) {
    didRemove = true;
    removedWords.push(...fullReport.badwords.map((w) => w.toLowerCase()));
    if (fullReport.locations.length > 0) {
      workingText = removeFlaggedSpans(workingText, fullReport.locations);
    } else {
      workingText = checker.filter(workingText, { preserveLineBreaks: true });
    }
  }

  // 2. Hapus awalan / singkatan >= 3 huruf yang mengarah ke bad word.
  const parts = workingText.split(/(\s+)/);
  const keptParts = [];

  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      keptParts.push(part);
      continue;
    }

    const prefixHit = isBadPrefixToken(part);
    if (prefixHit) {
      didRemove = true;
      removedWords.push(prefixHit);
      continue;
    }

    keptParts.push(part);
  }

  let cleanedText = keptParts.join('');

  if (didRemove) {
    // Rapikan spasi ganda akibat kata yang terhapus tanpa merusak baris baru.
    cleanedText = cleanedText
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/^[ \t]+/, '');
  }

  return {
    cleanedText,
    removedWords: Array.from(new Set(removedWords)),
    didRemove,
  };
}

/**
 * Evaluasi isi pesan saja (kolom nama dikecualikan), tanpa Auto-ACC:
 * - Jika ada bad word atau awalan/singkatan >= 3 huruf -> delete
 * - Jika bersih -> review (masuk Admin sebagai 'pending' untuk ACC manual)
 */
export function evaluateMessageModeration(pesan) {
  const input = typeof pesan === 'string' ? pesan : '';
  if (!input.trim()) {
    return {
      decision: 'review',
      queueStatus: 'pending',
      matchCount: 0,
      matchedWords: [],
      flagged: false,
    };
  }

  const messageReport = analyzeSafely(input);
  const prefixMatches = findPrefixMatches(input);

  const matchedWords = Array.from(
    new Set([
      ...messageReport.badwords.map((w) => w.toLowerCase()),
      ...prefixMatches,
    ]),
  );
  const matchCount = Math.max(messageReport.occurrenceCount + prefixMatches.length, matchedWords.length);

  if (matchCount >= 1) {
    return {
      decision: 'delete',
      queueStatus: null,
      matchCount,
      matchedWords,
      flagged: true,
    };
  }

  return {
    decision: 'review',
    queueStatus: 'pending',
    matchCount: 0,
    matchedWords: [],
    flagged: false,
  };
}
