import 'dotenv/config';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'crypto';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';

interface CatalogEntryInput {
  id: string;
  nama: string;
  stok: number;
  keterangan: string;
  isTimbang: boolean;
}

interface ParsedVoiceItem {
  barangId: string;
  namaTerdeteksi: string;
  status: string;
  jumlah: number;
  satuan: string;
}

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
  'audio/flac',
]);

const PORT = Number(process.env.PORT) || 3000;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GOOGLE_SECURE_TOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const VOICE_RATE_LIMIT_WINDOW_MS = 60_000;
const VOICE_RATE_LIMIT_MAX_REQUESTS = 20;
const MAX_AUDIO_DECODED_BYTES = Math.floor(10.5 * 1024 * 1024);

let cachedFirebaseProjectId: string | null | undefined;
let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;
const voiceRateLimiterStore = new Map<string, number[]>();

function getFirebaseProjectId(): string | null {
  if (cachedFirebaseProjectId !== undefined) return cachedFirebaseProjectId;
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: unknown;
      };
      if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        cachedFirebaseProjectId = parsed.projectId.trim();
        return cachedFirebaseProjectId;
      }
    }
  } catch {
    // Fallback to environment variables
  }
  const envProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    null;
  cachedFirebaseProjectId = envProjectId;
  return cachedFirebaseProjectId;
}

function decodeBase64UrlToBuffer(segment: string): Buffer {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (base64.length % 4)) % 4;
  return Buffer.from(base64 + '='.repeat(padLength), 'base64');
}

async function fetchGoogleSecureTokenCerts(
  forceRefresh = false
): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(GOOGLE_SECURE_TOKEN_CERTS_URL, {
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Cert fetch failed with status ${res.status}`);
    }
    const certs = (await res.json()) as Record<string, string>;
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
    const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 300;
    cachedCerts = {
      certs,
      expiresAt: now + maxAgeSec * 1000,
    };
    return certs;
  } finally {
    clearTimeout(timeout);
  }
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser | null> {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Konfigurasi Firebase projectId tidak ditemukan pada server.');
  }

  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) return null;

  let header: { alg?: unknown; kid?: unknown };
  let payload: {
    iss?: unknown;
    aud?: unknown;
    sub?: unknown;
    exp?: unknown;
    iat?: unknown;
    auth_time?: unknown;
    email?: unknown;
    email_verified?: unknown;
    firebase?: { sign_in_provider?: unknown };
  };

  try {
    header = JSON.parse(decodeBase64UrlToBuffer(headerB64).toString('utf8')) as typeof header;
    payload = JSON.parse(decodeBase64UrlToBuffer(payloadB64).toString('utf8')) as typeof payload;
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  let certs = await fetchGoogleSecureTokenCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGoogleSecureTokenCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigValid = verifier.verify(pem, decodeBase64UrlToBuffer(signatureB64));
  if (!sigValid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0 ||
    payload.sub.length > 128
  ) {
    return null;
  }
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
  if (typeof payload.auth_time !== 'number' || payload.auth_time > nowSec + 300) {
    return null;
  }
  if (payload.firebase?.sign_in_provider === 'anonymous') return null;
  if (payload.email_verified !== true) return null;

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
  };
}

function checkVoiceRateLimit(rateKey: string): boolean {
  const now = Date.now();
  const windowStart = now - VOICE_RATE_LIMIT_WINDOW_MS;

  if (voiceRateLimiterStore.size > 500) {
    for (const [key, timestamps] of voiceRateLimiterStore.entries()) {
      const active = timestamps.filter((t) => t > windowStart);
      if (active.length === 0) {
        voiceRateLimiterStore.delete(key);
      } else {
        voiceRateLimiterStore.set(key, active);
      }
    }
  }

  const recent = (voiceRateLimiterStore.get(rateKey) ?? []).filter((t) => t > windowStart);
  if (recent.length >= VOICE_RATE_LIMIT_MAX_REQUESTS) {
    voiceRateLimiterStore.set(rateKey, recent);
    return false;
  }
  recent.push(now);
  voiceRateLimiterStore.set(rateKey, recent);
  return true;
}

let cachedAiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  if (cachedAiClient) return cachedAiClient;
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  cachedAiClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedAiClient;
}

function normalizeMimeType(rawMime: unknown): string | null {
  if (typeof rawMime !== 'string') return null;
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'video/webm') return 'audio/webm';
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (!ALLOWED_AUDIO_MIME_TYPES.has(base)) return null;
  return base;
}

function isEmptyOrSilenceTranscript(rawText: string): boolean {
  const cleaned = rawText.trim().toLowerCase();
  if (!cleaned) return true;
  return /^(\.\.\.|\[.*silence.*\]|\(.*silence.*\)|\[no speech\]|\(no speech\)|\[tidak ada suara\]|\(tidak ada suara\))$/i.test(
    cleaned
  );
}

function sanitizeCatalog(rawCatalog: unknown): CatalogEntryInput[] {
  if (!Array.isArray(rawCatalog)) return [];
  const result: CatalogEntryInput[] = [];
  for (const item of rawCatalog.slice(0, 500)) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id.trim().slice(0, 120) : '';
    const nama = typeof record.nama === 'string' ? record.nama.trim().slice(0, 160) : '';
    if (!id || !nama) continue;
    const stokRaw = Number(record.stok);
    const stok = Number.isFinite(stokRaw) && stokRaw >= 0 ? Math.floor(stokRaw) : 0;
    const keterangan =
      typeof record.keterangan === 'string' ? record.keterangan.trim().slice(0, 200) : '';
    const isTimbang = Boolean(record.isTimbang);
    result.push({ id, nama, stok, keterangan, isTimbang });
  }
  return result;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const status = (error as { status?: unknown }).status;
  if (typeof status === 'number') return status;
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('"code":503') || msg.includes('UNAVAILABLE')) return 503;
  if (msg.includes('"code":429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('"code":403') || msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('"code":400') || msg.includes('API_KEY_INVALID')) return 400;
  return undefined;
}

function isTransientError(error: unknown): boolean {
  const status = getHttpStatus(error);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('high demand') ||
    msg.includes('unavailable') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timeout after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function retryOnTransient<T>(
  fn: () => Promise<T>,
  retries = 2,
  baseDelayMs = 500
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < retries && isTransientError(err)) {
        await sleep(baseDelayMs * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

function extractTranscriptionText(response: {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        audioTranscription?: { text?: string };
      }>;
    };
  }>;
  text?: string;
}): string {
  const parts = response.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts) && parts.length > 0) {
    const joined = parts
      .map((part) => {
        if (typeof part.text === 'string' && part.text.trim()) return part.text;
        if (typeof part.audioTranscription?.text === 'string') {
          return part.audioTranscription.text;
        }
        return '';
      })
      .filter(Boolean)
      .join(' ')
      .trim();
    if (joined) return joined;
  }
  return (response.text ?? '').trim();
}

// Normalisasi fonetik Bahasa Indonesia agar pengucapan tidak harus sama persis
function normalizeIndonesianPhonetic(raw: string): string {
  let s = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Ejaan klasik & pelafalan umum toko Indonesia
  s = s
    .replace(/oe/g, 'u')
    .replace(/dj/g, 'j')
    .replace(/tj/g, 'c')
    .replace(/ph/g, 'f')
    .replace(/ie\b/g, 'i')
    .replace(/ie/g, 'i')
    .replace(/y/g, 'i')
    .replace(/v/g, 'f')
    .replace(/z/g, 's')
    .replace(/([a-z])\1+/g, '$1');

  return s.trim();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1] + 1,
        prev[j] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }

  return prev[b.length];
}

function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  if (a.includes(b) || b.includes(a)) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    return 0.72 + 0.28 * ratio;
  }
  const dist = levenshteinDistance(a, b);
  const maxLen = Math.max(a.length, b.length);
  const sim = 1 - dist / maxLen;
  return sim > 0 ? sim : 0;
}

function scoreCatalogMatch(spokenName: string, item: CatalogEntryInput): number {
  const normSpoken = normalizeIndonesianPhonetic(spokenName);
  const normNama = normalizeIndonesianPhonetic(item.nama);
  if (!normSpoken || !normNama) return 0;

  if (normSpoken === normNama) return 1.0;

  let substringBonus = 0;
  if (normNama.includes(normSpoken) || normSpoken.includes(normNama)) {
    const ratio = Math.min(normSpoken.length, normNama.length) / Math.max(normSpoken.length, normNama.length);
    substringBonus = 0.78 + 0.2 * ratio;
  }

  const spokenTokens = normSpoken.split(' ').filter(Boolean);
  const namaTokens = normNama.split(' ').filter(Boolean);
  if (spokenTokens.length === 0 || namaTokens.length === 0) return substringBonus;

  let matchedSum = 0;
  for (const sTok of spokenTokens) {
    let bestTokScore = 0;
    for (const nTok of namaTokens) {
      const sim = tokenSimilarity(sTok, nTok);
      if (sim > bestTokScore) bestTokScore = sim;
    }
    // Bobot ekstra jika token angka varian (misal "16", "12", "600") cocok persis
    const isNumeric = /^\d+$/.test(sTok);
    if (isNumeric && bestTokScore < 1) {
      matchedSum += bestTokScore * 0.25;
    } else {
      matchedSum += bestTokScore;
    }
  }
  const tokenCoverage = matchedSum / spokenTokens.length;

  let reverseSum = 0;
  for (const nTok of namaTokens) {
    let best = 0;
    for (const sTok of spokenTokens) {
      const sim = tokenSimilarity(nTok, sTok);
      if (sim > best) best = sim;
    }
    reverseSum += best;
  }
  const reverseCoverage = reverseSum / namaTokens.length;

  const fullDist = levenshteinDistance(normSpoken, normNama);
  const fullSim = 1 - fullDist / Math.max(normSpoken.length, normNama.length);

  const combined =
    tokenCoverage * 0.55 + reverseCoverage * 0.25 + Math.max(0, fullSim) * 0.2;

  return Math.max(substringBonus, combined);
}

function findBestCatalogMatch(
  spokenName: string,
  catalog: CatalogEntryInput[]
): CatalogEntryInput | null {
  let bestItem: CatalogEntryInput | null = null;
  let bestScore = 0;

  for (const item of catalog) {
    const score = scoreCatalogMatch(spokenName, item);
    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestScore >= 0.45 ? bestItem : null;
}

const NUMBER_WORD_MAP: Record<string, number> = {
  satu: 1,
  se: 1,
  one: 1,
  a: 1,
  dua: 2,
  two: 2,
  tiga: 3,
  three: 3,
  empat: 4,
  four: 4,
  lima: 5,
  five: 5,
  enam: 6,
  six: 6,
  tujuh: 7,
  seven: 7,
  delapan: 8,
  eight: 8,
  sembilan: 9,
  nine: 9,
  sepuluh: 10,
  ten: 10,
  sebelas: 11,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  selusin: 12,
  lusin: 12,
  sekodi: 20,
};

function isWeightUnitWord(unit: string): boolean {
  return unit === 'kg' || unit === 'ons' || unit === 'gram';
}

function parseIndonesianQuantity(rawQtyText: string): number | null {
  const cleaned = rawQtyText.trim().toLowerCase();
  if (!cleaned) return null;

  const mixedHalfDigitMatch = cleaned.match(/(\d+)\s+setengah\b/);
  if (mixedHalfDigitMatch) {
    const base = Number(mixedHalfDigitMatch[1]);
    if (Number.isFinite(base) && base >= 0) return base + 0.5;
  }

  const mixedHalfWordMatch = cleaned.match(
    /\b(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\s+setengah\b/
  );
  if (mixedHalfWordMatch) {
    const base = NUMBER_WORD_MAP[mixedHalfWordMatch[1]] ?? 0;
    if (base >= 1) return base + 0.5;
  }

  const decimalMatch = cleaned.match(/\d+(?:[.,]\d+)?/);
  if (decimalMatch) {
    const normalized = decimalMatch[0].replace(',', '.');
    const val = Number(normalized);
    if (Number.isFinite(val) && val > 0) {
      return Math.round(val * 1000) / 1000;
    }
  }

  if (/\b(?:tiga\s+perempat|3\/4)\b/.test(cleaned)) return 0.75;
  if (/\b(?:seperempat|1\/4)\b/.test(cleaned)) return 0.25;
  if (/\b(?:setengah|stengah|stngh|1\/2)\b/.test(cleaned)) return 0.5;

  // Cek "dua puluh lima", "dua belas", dst.
  const belasMatch = cleaned.match(/\b(dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\s+belas\b/);
  if (belasMatch) {
    const base = NUMBER_WORD_MAP[belasMatch[1]] ?? 0;
    if (base >= 2) return 10 + base;
  }

  const puluhMatch = cleaned.match(
    /\b(dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\s+puluh(?:\s+(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan))?\b/
  );
  if (puluhMatch) {
    const tens = (NUMBER_WORD_MAP[puluhMatch[1]] ?? 0) * 10;
    const ones = puluhMatch[2] ? NUMBER_WORD_MAP[puluhMatch[2]] ?? 0 : 0;
    if (tens >= 20) return tens + ones;
  }

  for (const token of cleaned.split(/\s+/)) {
    if (token in NUMBER_WORD_MAP) {
      return NUMBER_WORD_MAP[token];
    }
  }

  if (
    /^se(?:batang|btg|bungkus|bks|botol|btl|pcs|sachet|dus|pak|pack|kotak|buah|biji|unit|kg|kilo|kilogram|ons|gram|gr)$/.test(
      cleaned
    )
  ) {
    return 1;
  }

  return null;
}

const KNOWN_UNITS_REGEX =
  /\b(batang|btg|bungkus|bunkus|bks|pcs|piece|pieces|botol|btl|sachet|saset|dus|box|kotak|pak|pack|slop|pres|buah|biji|kg|kilo|kilogram|gram|gr|ons|liter|unit)\b/i;

const SALE_SEPARATOR_REGEX =
  /\b(?:terjual(?:nya)?|tarjool|terjwal|kejual|laku|keluar|terbeli|jual)\b/i;

function normalizeUnitWord(rawUnit: string | undefined): string {
  if (!rawUnit) return 'bungkus';
  const lower = rawUnit.trim().toLowerCase();
  if (lower === 'btg' || lower === 'batang') return 'batang';
  if (lower === 'bunkus' || lower === 'bks') return 'bungkus';
  if (lower === 'btl') return 'botol';
  if (lower === 'saset') return 'sachet';
  if (lower === 'piece' || lower === 'pieces') return 'pcs';
  if (lower === 'kg' || lower === 'kilo' || lower === 'kilogram') return 'kg';
  if (lower === 'gr' || lower === 'gram') return 'gram';
  if (lower === 'ons') return 'ons';
  return lower;
}

// Parser cadangan deterministik berbasis transkripsi nyata dari gemini-3.5-transcribe
// Mendukung format: "Nama Barang - terjual - Qty (satuan)" serta variasi tanpa kata terjual
function parseTranscriptFallback(
  transcript: string,
  catalog: CatalogEntryInput[]
): ParsedVoiceItem[] {
  const cleaned = transcript
    .replace(/["""'']/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  // Pecah beberapa item jika admin menyebutkan lebih dari satu barang
  // Wajib diawali angka/kata jumlah atau awalan "se-" agar kata satuan dalam nama produk (mis. "Teh Botol") tidak ikut terpotong
  const unitBoundaryRegex =
    /((?:\b(?:\d+(?:[.,]\d+)?(?:\s+setengah)?|(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\s+setengah|setengah|seperempat|tiga\s+perempat|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belas|puluh|lusin|selusin|kodi|sekodi|one|two|three|four|five|six|seven|eight|nine|ten)\s+|\bse)(?:batang|btg|bungkus|bunkus|bks|pcs|botol|btl|sachet|saset|dus|box|kotak|pak|pack|slop|buah|biji|unit|kg|kilo|kilogram|ons|gram|gr)\b)[.,;]?\s*(?:\b(?:dan|sama|lalu|terus|kemudian)\b\s+)?/gi;

  const chunks: string[] = [];
  let lastIndex = 0;
  for (const match of cleaned.matchAll(unitBoundaryRegex)) {
    const idx = match.index ?? 0;
    const endIdx = idx + match[0].length;
    const segment = cleaned.slice(lastIndex, idx + match[1].length).trim();
    if (segment) chunks.push(segment);
    lastIndex = endIdx;
  }
  const tail = cleaned.slice(lastIndex).trim();
  if (tail && tail.length > 1) {
    chunks.push(tail);
  }

  const candidateSegments =
    chunks.length > 0
      ? chunks
      : cleaned
          .split(/[,;\n]+|\s+\bdan\b\s+/i)
          .map((s) => s.trim())
          .filter(Boolean);

  const results: ParsedVoiceItem[] = [];

  for (const segment of candidateSegments) {
    const cleanSeg = segment.replace(/^[\s\-–—]+|[\s\-–—.,]+$/g, '').trim();
    if (!cleanSeg) continue;

    let spokenName = '';
    let qtyPart = '';

    const saleMatch = cleanSeg.match(SALE_SEPARATOR_REGEX);
    if (saleMatch && typeof saleMatch.index === 'number') {
      spokenName = cleanSeg
        .slice(0, saleMatch.index)
        .replace(/[\s\-–—:]+$/g, '')
        .trim();
      qtyPart = cleanSeg
        .slice(saleMatch.index + saleMatch[0].length)
        .replace(/^[\s\-–—:]+/g, '')
        .trim();
    } else {
      // Coba format tanpa kata "terjual": "<nama barang> <angka/kata_angka> <satuan?>"
      const trailingQtyMatch = cleanSeg.match(
        /^(.*?)\s+(\d+(?:[.,]\d+)?(?:\s+setengah)?|(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\s+setengah|setengah|seperempat|tiga\s+perempat|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|one|two|three|four|five|six|seven|eight|nine|ten)(?:\s+(batang|btg|bungkus|bunkus|bks|pcs|botol|btl|sachet|saset|dus|box|kotak|pak|pack|slop|buah|biji|unit|kg|kilo|kilogram|ons|gram|gr))?$/i
      );
      if (trailingQtyMatch) {
        spokenName = trailingQtyMatch[1].trim();
        qtyPart = `${trailingQtyMatch[2]} ${trailingQtyMatch[3] ?? ''}`.trim();
      } else {
        spokenName = cleanSeg;
      }
    }

    if (!spokenName) continue;

    const matchedItem = findBestCatalogMatch(spokenName, catalog);
    const parsedQtyRaw = parseIndonesianQuantity(qtyPart) ?? 1;
    const unitMatch = qtyPart.match(KNOWN_UNITS_REGEX);
    let satuan = normalizeUnitWord(unitMatch?.[1]);
    if (matchedItem?.isTimbang && !isWeightUnitWord(satuan)) {
      satuan = 'kg';
    }
    const jumlah =
      isWeightUnitWord(satuan) || matchedItem?.isTimbang
        ? parsedQtyRaw > 0
          ? Math.round(parsedQtyRaw * 1000) / 1000
          : 1
        : Math.max(1, Math.floor(parsedQtyRaw));

    results.push({
      barangId: matchedItem ? matchedItem.id : '',
      namaTerdeteksi: spokenName,
      status: 'terjual',
      jumlah,
      satuan,
    });
  }

  return results;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);

  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/voice-parse', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      const bearerToken =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';

      if (!bearerToken) {
        res.status(401).json({
          error: 'Autentikasi diperlukan untuk menggunakan fitur kasir suara.',
        });
        return;
      }

      let verifiedUser: VerifiedFirebaseUser | null = null;
      try {
        verifiedUser = await verifyFirebaseIdToken(bearerToken);
      } catch (verifyErr) {
        console.error('Firebase token verification error:', verifyErr);
        res.status(503).json({
          error: 'Gagal memverifikasi sesi login. Silakan coba lagi sebentar lagi.',
        });
        return;
      }

      if (!verifiedUser) {
        res.status(401).json({
          error: 'Sesi login tidak valid atau telah berakhir. Silakan login kembali.',
        });
        return;
      }

      const rateKey = verifiedUser.uid || req.ip || 'unknown';
      if (!checkVoiceRateLimit(rateKey)) {
        res.status(429).json({
          error: 'Terlalu banyak permintaan kasir suara. Tunggu sebentar lalu coba lagi.',
        });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(500).json({
          error: 'Kunci API Gemini belum dikonfigurasi pada server.',
        });
        return;
      }

      const body = req.body as Record<string, unknown> | undefined;
      const rawAudioBase64 = typeof body?.audioBase64 === 'string' ? body.audioBase64.replace(/\s+/g, '') : '';
      const mimeType = normalizeMimeType(body?.mimeType);
      const catalog = sanitizeCatalog(body?.catalog);

      if (!rawAudioBase64) {
        res.status(400).json({ error: 'Data rekaman suara tidak boleh kosong.' });
        return;
      }
      if (rawAudioBase64.length > 14 * 1024 * 1024) {
        res.status(413).json({
          error: 'Durasi rekaman terlalu panjang. Silakan rekam ulang lebih singkat.',
        });
        return;
      }
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(rawAudioBase64) || rawAudioBase64.length % 4 !== 0) {
        res.status(400).json({ error: 'Format data rekaman audio tidak valid.' });
        return;
      }
      const decodedAudioBytes = Buffer.byteLength(rawAudioBase64, 'base64');
      if (decodedAudioBytes < 64) {
        res.status(400).json({ error: 'Rekaman suara terlalu singkat.' });
        return;
      }
      if (decodedAudioBytes > MAX_AUDIO_DECODED_BYTES) {
        res.status(413).json({
          error: 'Durasi rekaman terlalu panjang. Silakan rekam ulang lebih singkat.',
        });
        return;
      }
      const audioBase64 = rawAudioBase64;
      if (!mimeType) {
        res.status(400).json({ error: 'Format audio tidak didukung oleh sistem.' });
        return;
      }
      if (catalog.length === 0) {
        res.status(400).json({
          error: 'Daftar barang masih kosong. Tambahkan barang terlebih dahulu.',
        });
        return;
      }

      // Langkah 1: Transkripsi suara admin dengan gemini-3.5-transcribe (+ retry jika transient)
      const transcribeResponse = await retryOnTransient(
        () =>
          withTimeout(
            ai.models.generateContent({
              model: 'gemini-3.5-transcribe',
              contents: {
                parts: [
                  {
                    inlineData: {
                      mimeType,
                      data: audioBase64,
                    },
                  },
                  {
                    text: 'Transkripsikan rekaman suara kasir toko dalam Bahasa Indonesia ini secara akurat ke dalam teks Bahasa Indonesia. Pertahankan nama produk (termasuk ikan segar seperti lele, nila, gurame, patin), merek, angka varian, angka desimal atau pecahan (misalnya 1,5 kg, setengah kilo, seperempat kilo, 5 ons, 250 gram), kata terjual, jumlah, dan satuan seperti batang, bungkus, pcs, botol, dus, kg, kilo, ons, atau gram.',
                  },
                ],
              },
            }),
            15000,
            'Transkripsi suara'
          ),
        2,
        500
      );

      const transcript = extractTranscriptionText(
        transcribeResponse as Parameters<typeof extractTranscriptionText>[0]
      );

      if (isEmptyOrSilenceTranscript(transcript)) {
        res.json({
          transcript: '',
          items: [],
          message: 'Tidak ada suara ucapan yang terdeteksi. Coba ucapkan lebih dekat ke mikrofon.',
        });
        return;
      }

      // Langkah 2: Cocokkan hasil transkripsi dengan katalog Data Barang menggunakan AI,
      // lalu lengkapi / cadangkan dengan pencocokan fonetik Indonesia jika model teks sibuk (503).
      const catalogListText = catalog
        .map(
          (item) =>
            `- id: ${JSON.stringify(item.id)} | nama: ${JSON.stringify(item.nama)}${
              item.isTimbang ? ' [TIMBANG]' : ''
            } | stok: ${item.isTimbang ? `${item.stok}g` : item.stok}${
              item.keterangan ? ` | ket: ${JSON.stringify(item.keterangan)}` : ''
            }`
        )
        .join('\n');

      const matchingPrompt = [
        'Anda adalah asisten pencatatan kasir toko di Indonesia.',
        'Tugas Anda mengekstrak daftar barang terjual dari transkripsi suara admin dan mencocokkannya dengan daftar barang toko.',
        'Pengucapan nama barang tidak harus sama persis dengan teks di katalog.',
        'Format ucapan umum: "nama barang - terjual - qty (satuan)".',
        '',
        `Transkripsi suara admin: ${JSON.stringify(transcript)}`,
        '',
        'Daftar barang di toko:',
        catalogListText,
        '',
        'Aturan:',
        '1. Ekstrak semua barang terjual (bisa 1 atau lebih barang). Jika untuk satu produk yang sama disebutkan dua satuan sekaligus (misalnya "2 bungkus dan 3 batang"), buat sebagai dua item terpisah sesuai masing-masing satuannya.',
        '2. Cocokkan nama barang secara fleksibel / fonetik Indonesia (contoh: "Sampurna mild 16" -> "Sampoerna Mild 16", "Indomi" -> "Indomie", "Ikan lele" -> "Lele Hidup").',
        '3. Isi "barangId" dengan "id" yang paling mendekati dari daftar barang. Jika benar-benar tidak ada yang mirip, isi "".',
        '4. Isi "namaTerdeteksi" dengan nama barang yang diucapkan admin.',
        '5. Isi "status" selalu dengan "terjual".',
        '6. Isi "jumlah" sebagai angka positif: untuk produk non-timbangan gunakan bilangan bulat (misal "tiga" -> 3), sedangkan untuk produk timbangan/ikan mendukung angka desimal (misal "setengah kilo" -> 0.5, "1,5 kg" -> 1.5, "seperempat kilo" -> 0.25, "5 ons" -> 5, "250 gram" -> 250).',
        '7. Isi "satuan" dengan satuan yang diucapkan (misal: "batang", "bungkus", "pcs", "botol", "sachet", "dus", "kg", "ons", "gram"). Untuk produk bertanda [TIMBANG] tanpa satuan jelas gunakan "kg"; untuk produk biasa gunakan "bungkus" jika tidak disebut.',
      ].join('\n');

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                barangId: { type: Type.STRING },
                namaTerdeteksi: { type: Type.STRING },
                status: { type: Type.STRING },
                jumlah: { type: Type.NUMBER },
                satuan: { type: Type.STRING },
              },
              required: ['barangId', 'namaTerdeteksi', 'status', 'jumlah', 'satuan'],
            },
          },
        },
        required: ['items'],
      };

      let llmItems: unknown[] | null = null;

      // Coba gemini-4-hydrogen (ThinkingLevel.LOW + timeout 6s), lalu gemini-3.1-flash-lite jika sibuk
      try {
        const parseResponse = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: matchingPrompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema,
            },
          }),
          6000,
          'gemini-4-hydrogen'
        );
        const rawJson = (parseResponse.text ?? '').trim();
        if (rawJson) {
          const parsed = JSON.parse(rawJson) as { items?: unknown[] };
          if (Array.isArray(parsed.items)) llmItems = parsed.items;
        }
      } catch (hydrogenErr) {
        console.warn(
          'gemini-4-hydrogen unavailable, trying fallback:',
          getHttpStatus(hydrogenErr) ?? (hydrogenErr instanceof Error ? hydrogenErr.message : hydrogenErr)
        );
        try {
          const fallbackResponse = await withTimeout(
            ai.models.generateContent({
              model: 'gemini-3.1-flash-lite',
              contents: matchingPrompt,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                responseMimeType: 'application/json',
                responseSchema,
              },
            }),
            6000,
            'gemini-3.1-flash-lite'
          );
          const rawJson = (fallbackResponse.text ?? '').trim();
          if (rawJson) {
            const parsed = JSON.parse(rawJson) as { items?: unknown[] };
            if (Array.isArray(parsed.items)) llmItems = parsed.items;
          }
        } catch (liteErr) {
          console.warn(
            'gemini-3.1-flash-lite unavailable, using deterministic fuzzy matcher on transcript:',
            getHttpStatus(liteErr) ?? (liteErr instanceof Error ? liteErr.message : liteErr)
          );
        }
      }

      const validIdSet = new Set(catalog.map((c) => c.id));
      let finalItems: ParsedVoiceItem[] = [];

      if (llmItems && llmItems.length > 0) {
        for (const rawItem of llmItems) {
          if (!rawItem || typeof rawItem !== 'object') continue;
          const record = rawItem as Record<string, unknown>;
          const namaTerdeteksi =
            typeof record.namaTerdeteksi === 'string' && record.namaTerdeteksi.trim()
              ? record.namaTerdeteksi.trim().slice(0, 160)
              : 'Barang tidak dikenal';

          const rawBarangId =
            typeof record.barangId === 'string' ? record.barangId.trim() : '';
          let barangId = validIdSet.has(rawBarangId) ? rawBarangId : '';

          // Jika model belum menemukan kecocokan tepat, bantu cocokkan secara fonetik
          if (!barangId && namaTerdeteksi !== 'Barang tidak dikenal') {
            const fuzzyMatch = findBestCatalogMatch(namaTerdeteksi, catalog);
            if (fuzzyMatch) barangId = fuzzyMatch.id;
          }

          const matchedItem = barangId
            ? catalog.find((c) => c.id === barangId)
            : undefined;
          let satuan = normalizeUnitWord(
            typeof record.satuan === 'string' ? record.satuan : undefined
          ).slice(0, 40);
          if (matchedItem?.isTimbang && !isWeightUnitWord(satuan)) {
            satuan = 'kg';
          }

          const rawQty = Number(record.jumlah);
          const jumlah =
            isWeightUnitWord(satuan) || matchedItem?.isTimbang
              ? Number.isFinite(rawQty) && rawQty > 0
                ? Math.round(rawQty * 1000) / 1000 || 1
                : 1
              : Number.isFinite(rawQty) && rawQty >= 1
                ? Math.floor(rawQty)
                : 1;

          finalItems.push({
            barangId,
            namaTerdeteksi,
            status: 'terjual',
            jumlah,
            satuan,
          });
        }
      } else {
        // Jalankan parser & pencocokan fonetik pada hasil transkripsi nyata dari gemini-3.5-transcribe
        finalItems = parseTranscriptFallback(transcript, catalog);
      }

      res.json({
        transcript,
        items: finalItems,
      });
    } catch (error) {
      const status = getHttpStatus(error);
      console.error('Error in /api/voice-parse:', status ?? '', error);

      if (status === 400 || status === 403) {
        res.status(502).json({
          error: 'Kunci API Gemini tidak valid atau belum aktif pada server.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Batas permintaan layanan suara tercapai. Tunggu beberapa detik lalu coba lagi.',
        });
        return;
      }
      if (status === 503) {
        res.status(503).json({
          error: 'Layanan pengenalan suara sedang mengalami lonjakan trafik. Silakan coba lagi sebentar lagi.',
        });
        return;
      }

      res.status(500).json({
        error: 'Gagal memproses rekaman suara. Silakan coba lagi beberapa saat lagi.',
      });
    }
  });

  // Catch unhandled /api routes as JSON 404 before SPA fallback
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Pastikan error parsing JSON atau payload terlalu besar mengembalikan JSON, bukan HTML
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 400;
      if (status === 413) {
        res.status(413).json({
          error: 'Durasi rekaman terlalu panjang. Silakan rekam ulang lebih singkat.',
        });
        return;
      }
      res.status(status).json({
        error: 'Permintaan tidak valid.',
      });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build files not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server berjalan pada http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal memulai server:', err);
  process.exit(1);
});
