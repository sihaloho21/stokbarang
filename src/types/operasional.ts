import { cleanSingleLine } from './payroll';

export const OPERASIONAL_NAMA_MAX_LENGTH = 46;
export const OPERASIONAL_KATEGORI_MAX_LENGTH = 26;
export const OPERASIONAL_CATATAN_MAX_LENGTH = 46;
export const OPERASIONAL_STORAGE_JSON_MAX_LENGTH = 200;
export const OPERASIONAL_JUMLAH_MAX = 100_000_000_000;

export const DEFAULT_OPERASIONAL_KATEGORI: readonly string[] = [
  'Listrik & Air',
  'Sewa Tempat',
  'Plastik & Kemasan',
  'Transport & Bensin',
  'Internet & Pulsa',
  'Perawatan & Kebersihan',
  'Lainnya',
];

export function isValidCalendarDate(dateStr: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(year, month - 1, day);
  return (
    dt.getFullYear() === year &&
    dt.getMonth() === month - 1 &&
    dt.getDate() === day
  );
}

export interface OperasionalKategoriItem {
  id: string;
  nama: string;
  createdAtIso: string;
}

export interface BiayaOperasionalItem {
  id: string;
  nama: string;
  kategori: string;
  jumlah: number;
  tanggal: string;
  periode: string;
  catatan: string;
  createdAtIso: string;
}

export interface BiayaOperasionalInput {
  nama: string;
  kategori: string;
  jumlah: number;
  tanggal: string;
  catatan: string;
}

export interface RingkasanOperasional {
  jumlahCatatan: number;
  totalBiaya: number;
  biayaHariIni: number;
  jumlahHariIni: number;
  topKategori: { kategori: string; total: number } | null;
  totalTahunBerjalan: number;
}

export function collectAvailableOperasionalKategori(
  customKategori: OperasionalKategoriItem[],
  records: BiayaOperasionalItem[]
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushUnique = (raw: string) => {
    const clean = cleanSingleLine(raw).slice(0, OPERASIONAL_KATEGORI_MAX_LENGTH);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  for (const def of DEFAULT_OPERASIONAL_KATEGORI) {
    pushUnique(def);
  }
  for (const custom of customKategori) {
    pushUnique(custom.nama);
  }
  for (const rec of records) {
    if (rec.kategori) pushUnique(rec.kategori);
  }

  return result;
}

export function encodeOperasionalKategoriPayload(nama: string): {
  encodedCatatan: string;
  tooLong: boolean;
} {
  const payload = {
    _t: 'ocat' as const,
    n: cleanSingleLine(nama).slice(0, OPERASIONAL_KATEGORI_MAX_LENGTH),
  };
  const encodedCatatan = JSON.stringify(payload);
  return {
    encodedCatatan,
    tooLong: encodedCatatan.length > OPERASIONAL_STORAGE_JSON_MAX_LENGTH,
  };
}

export function encodeBiayaOperasionalPayload(input: BiayaOperasionalInput): {
  encodedCatatan: string;
  tooLong: boolean;
} {
  const cleanNama = cleanSingleLine(input.nama).slice(0, OPERASIONAL_NAMA_MAX_LENGTH);
  const cleanKat =
    cleanSingleLine(input.kategori).slice(0, OPERASIONAL_KATEGORI_MAX_LENGTH) || 'Lainnya';
  const cleanTanggal = cleanSingleLine(input.tanggal).slice(0, 10);
  const cleanCatatan = cleanSingleLine(input.catatan).slice(0, OPERASIONAL_CATATAN_MAX_LENGTH);

  const defaultIdx = DEFAULT_OPERASIONAL_KATEGORI.findIndex(
    (def) => def.toLowerCase() === cleanKat.toLowerCase()
  );

  const payload: Record<string, unknown> = {
    _t: 'opx',
    n: cleanNama,
    k: defaultIdx >= 0 ? defaultIdx : cleanKat,
    d: cleanTanggal,
  };
  if (cleanCatatan) {
    payload.c = cleanCatatan;
  }

  const encodedCatatan = JSON.stringify(payload);
  return {
    encodedCatatan,
    tooLong: encodedCatatan.length > OPERASIONAL_STORAGE_JSON_MAX_LENGTH,
  };
}

export function decodeOperasionalDocument(
  id: string,
  data: Record<string, unknown>,
  createdAtIso: string
):
  | { kind: 'operasionalKategori'; item: OperasionalKategoriItem }
  | { kind: 'biayaOperasional'; item: BiayaOperasionalItem }
  | { kind: 'other' } {
  const rawCatatan = typeof data.catatan === 'string' ? data.catatan.trim() : '';
  if (!rawCatatan.startsWith('{')) {
    return { kind: 'other' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawCatatan);
  } catch {
    return { kind: 'other' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { kind: 'other' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj._t === 'ocat' && typeof obj.n === 'string' && obj.n.trim()) {
    return {
      kind: 'operasionalKategori',
      item: {
        id,
        nama: cleanSingleLine(obj.n),
        createdAtIso,
      },
    };
  }

  if (obj._t === 'opx' && typeof obj.n === 'string' && typeof obj.d === 'string') {
    const jumlah =
      typeof data.totalBelanjaModal === 'number' && Number.isFinite(data.totalBelanjaModal)
        ? Math.max(0, Math.round(data.totalBelanjaModal))
        : 0;

    let kategori = 'Lainnya';
    if (typeof obj.k === 'number' && Number.isInteger(obj.k)) {
      if (obj.k >= 0 && obj.k < DEFAULT_OPERASIONAL_KATEGORI.length) {
        kategori = DEFAULT_OPERASIONAL_KATEGORI[obj.k];
      }
    } else if (typeof obj.k === 'string' && obj.k.trim()) {
      kategori = cleanSingleLine(obj.k).slice(0, OPERASIONAL_KATEGORI_MAX_LENGTH);
    }

    const tanggal = /^\d{4}-\d{2}-\d{2}$/.test(obj.d.trim()) ? obj.d.trim() : '';
    const periode = tanggal ? tanggal.slice(0, 7) : '';

    return {
      kind: 'biayaOperasional',
      item: {
        id,
        nama: cleanSingleLine(obj.n),
        kategori,
        jumlah,
        tanggal,
        periode,
        catatan: typeof obj.c === 'string' ? cleanSingleLine(obj.c) : '',
        createdAtIso,
      },
    };
  }

  return { kind: 'other' };
}

export function hitungRingkasanOperasional(
  scopedRecords: BiayaOperasionalItem[],
  allRecords: BiayaOperasionalItem[],
  todayDateStr: string,
  targetYearStr: string
): RingkasanOperasional {
  let totalBiaya = 0;
  const perKategori = new Map<string, { kategori: string; total: number }>();

  for (const rec of scopedRecords) {
    totalBiaya += rec.jumlah;
    const key = rec.kategori.toLowerCase();
    const existing = perKategori.get(key) ?? { kategori: rec.kategori, total: 0 };
    perKategori.set(key, {
      kategori: existing.kategori,
      total: existing.total + rec.jumlah,
    });
  }

  let topKategori: { kategori: string; total: number } | null = null;
  for (const entry of perKategori.values()) {
    if (!topKategori || entry.total > topKategori.total) {
      topKategori = entry;
    }
  }

  let biayaHariIni = 0;
  let jumlahHariIni = 0;
  let totalTahunBerjalan = 0;

  for (const rec of allRecords) {
    if (rec.tanggal === todayDateStr) {
      biayaHariIni += rec.jumlah;
      jumlahHariIni += 1;
    }
    if (rec.periode.startsWith(`${targetYearStr}-`)) {
      totalTahunBerjalan += rec.jumlah;
    }
  }

  return {
    jumlahCatatan: scopedRecords.length,
    totalBiaya,
    biayaHariIni,
    jumlahHariIni,
    topKategori,
    totalTahunBerjalan,
  };
}
