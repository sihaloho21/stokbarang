export const KARYAWAN_NAMA_MAX_LENGTH = 36;
export const KARYAWAN_JABATAN_MAX_LENGTH = 24;
export const KARYAWAN_NOHP_MAX_LENGTH = 16;
export const KARYAWAN_CATATAN_MAX_LENGTH = 30;

export const PENGGAJIAN_NAMA_MAX_LENGTH = 32;
export const PENGGAJIAN_JABATAN_MAX_LENGTH = 20;
export const BONUS_KATEGORI_MAX_LENGTH = 24;
export const PENGGAJIAN_CATATAN_MAX_LENGTH = 28;
export const PAYROLL_STORAGE_JSON_MAX_LENGTH = 200;

export const PAYROLL_GAJI_MAX = 100_000_000_000;
export const PAYROLL_BONUS_MAX = 100_000_000;

export const DEFAULT_BONUS_KATEGORI: readonly string[] = [
  'Penjualan Ikan',
  'Penjualan Digital',
  'Kebersihan',
  'Lembur Kerja',
  'Bonus Target',
];

export type PenggajianStatus = 'belum_dibayar' | 'dibayar';

export interface BonusKategoriItem {
  id: string;
  nama: string;
  createdAtIso: string;
}

export interface BonusRincianItem {
  kategori: string;
  jumlah: number;
}

export interface KaryawanItem {
  id: string;
  nama: string;
  jabatan: string;
  gajiPokok: number;
  bonusDefault: number;
  kategoriBonusDefault: string;
  bonusRincianDefault: BonusRincianItem[];
  noHp: string;
  catatan: string;
  aktif: boolean;
  extIds: string[];
  createdAtIso: string;
}

export interface KaryawanInput {
  nama: string;
  jabatan: string;
  gajiPokok: number;
  bonusRincianDefault: BonusRincianItem[];
  noHp: string;
  catatan: string;
  aktif: boolean;
}

export interface PenggajianItem {
  id: string;
  karyawanId: string;
  namaKaryawan: string;
  jabatan: string;
  periode: string;
  gajiPokok: number;
  bonus: number;
  kategoriBonus: string;
  bonusRincian: BonusRincianItem[];
  potongan: number;
  totalGaji: number;
  status: PenggajianStatus;
  tanggalBayar: string;
  catatan: string;
  extIds: string[];
  createdAtIso: string;
}

export interface PenggajianInput {
  karyawanId: string;
  namaKaryawan: string;
  jabatan: string;
  periode: string;
  gajiPokok: number;
  bonusRincian: BonusRincianItem[];
  potongan: number;
  status: PenggajianStatus;
  tanggalBayar: string;
  catatan: string;
}

export interface RingkasanPenggajian {
  totalKaryawanAktif: number;
  totalKaryawan: number;
  jumlahSlip: number;
  totalGajiPokok: number;
  totalBonus: number;
  jumlahPenerimaBonus: number;
  totalPotongan: number;
  totalPengeluaranGaji: number;
  totalSudahDibayar: number;
  totalBelumDibayar: number;
}

export function cleanSingleLine(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function getCurrentMonthKey(referenceDate = new Date()): string {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatPeriodeBulan(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey || '-';
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isFinite(year) || month < 1 || month > 12) return monthKey;
  const date = new Date(year, month - 1, 1);
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatTanggalSingkat(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return '-';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function normalizeBonusRincian(items: BonusRincianItem[]): BonusRincianItem[] {
  const map = new Map<string, BonusRincianItem>();
  for (const item of items) {
    const cleanKat = cleanSingleLine(item.kategori).slice(0, BONUS_KATEGORI_MAX_LENGTH);
    if (!cleanKat) continue;
    if (!Number.isFinite(item.jumlah) || item.jumlah <= 0) continue;
    const rounded = Math.round(item.jumlah);
    const key = cleanKat.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.jumlah = Math.min(PAYROLL_BONUS_MAX, existing.jumlah + rounded);
    } else {
      map.set(key, {
        kategori: cleanKat,
        jumlah: Math.min(PAYROLL_BONUS_MAX, rounded),
      });
    }
  }
  return Array.from(map.values());
}

export function sumBonusRincian(items: BonusRincianItem[]): number {
  let total = 0;
  for (const item of items) {
    if (Number.isFinite(item.jumlah) && item.jumlah > 0) {
      total += Math.round(item.jumlah);
    }
  }
  return total;
}

export function summarizeBonusKategori(items: BonusRincianItem[]): string {
  return items.map((item) => item.kategori).join(', ');
}

export function collectAvailableBonusKategori(
  customKategori: BonusKategoriItem[],
  penggajian: PenggajianItem[],
  karyawan: KaryawanItem[]
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushUnique = (raw: string) => {
    const clean = cleanSingleLine(raw).slice(0, BONUS_KATEGORI_MAX_LENGTH);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  for (const def of DEFAULT_BONUS_KATEGORI) {
    pushUnique(def);
  }
  for (const custom of customKategori) {
    pushUnique(custom.nama);
  }
  for (const rec of penggajian) {
    for (const item of rec.bonusRincian) {
      pushUnique(item.kategori);
    }
    if (rec.kategoriBonus) pushUnique(rec.kategoriBonus);
  }
  for (const emp of karyawan) {
    for (const item of emp.bonusRincianDefault) {
      pushUnique(item.kategori);
    }
    if (emp.kategoriBonusDefault) pushUnique(emp.kategoriBonusDefault);
  }

  return result;
}

function encodeBonusTuple(item: BonusRincianItem): [number | string, number] {
  const defaultIdx = DEFAULT_BONUS_KATEGORI.findIndex(
    (def) => def.toLowerCase() === item.kategori.toLowerCase()
  );
  return [
    defaultIdx >= 0 ? defaultIdx : cleanSingleLine(item.kategori).slice(0, BONUS_KATEGORI_MAX_LENGTH),
    Math.round(item.jumlah),
  ];
}

function decodeBonusTuple(raw: unknown): BonusRincianItem | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const [rawKat, rawAmt] = raw;
  if (typeof rawAmt !== 'number' || !Number.isFinite(rawAmt) || rawAmt <= 0) return null;

  let kategori = '';
  if (typeof rawKat === 'number' && Number.isInteger(rawKat)) {
    if (rawKat >= 0 && rawKat < DEFAULT_BONUS_KATEGORI.length) {
      kategori = DEFAULT_BONUS_KATEGORI[rawKat];
    }
  } else if (typeof rawKat === 'string') {
    kategori = cleanSingleLine(rawKat).slice(0, BONUS_KATEGORI_MAX_LENGTH);
  }
  if (!kategori) return null;

  return {
    kategori,
    jumlah: Math.round(rawAmt),
  };
}

function packBonusOverflow(
  parentId: string,
  basePayload: Record<string, unknown>,
  bonusRincian: BonusRincianItem[]
): {
  mainCatatan: string;
  overflowPayloads: string[];
  baseTooLong: boolean;
} {
  const normalized = normalizeBonusRincian(bonusRincian);
  const baseJson = JSON.stringify(basePayload);
  if (baseJson.length > PAYROLL_STORAGE_JSON_MAX_LENGTH) {
    return { mainCatatan: baseJson, overflowPayloads: [], baseTooLong: true };
  }

  if (normalized.length === 0) {
    return { mainCatatan: baseJson, overflowPayloads: [], baseTooLong: false };
  }

  const tuples = normalized.map(encodeBonusTuple);
  const mainTuples: Array<[number | string, number]> = [];
  let cursor = 0;

  while (cursor < tuples.length) {
    const candidate = { ...basePayload, b: [...mainTuples, tuples[cursor]] };
    const candidateJson = JSON.stringify(candidate);
    if (candidateJson.length <= PAYROLL_STORAGE_JSON_MAX_LENGTH) {
      mainTuples.push(tuples[cursor]);
      cursor += 1;
    } else {
      break;
    }
  }

  const mainCatatan =
    mainTuples.length > 0
      ? JSON.stringify({ ...basePayload, b: mainTuples })
      : baseJson;

  const overflowPayloads: string[] = [];
  while (cursor < tuples.length) {
    const chunk: Array<[number | string, number]> = [];
    while (cursor < tuples.length) {
      const candidate = { _t: 'pext', r: parentId, b: [...chunk, tuples[cursor]] };
      const candidateJson = JSON.stringify(candidate);
      if (candidateJson.length <= PAYROLL_STORAGE_JSON_MAX_LENGTH) {
        chunk.push(tuples[cursor]);
        cursor += 1;
      } else {
        break;
      }
    }
    if (chunk.length === 0) {
      return { mainCatatan, overflowPayloads, baseTooLong: true };
    }
    overflowPayloads.push(JSON.stringify({ _t: 'pext', r: parentId, b: chunk }));
  }

  return { mainCatatan, overflowPayloads, baseTooLong: false };
}

export function encodeBonusKategoriPayload(nama: string): {
  encodedCatatan: string;
  tooLong: boolean;
} {
  const payload = {
    _t: 'bcat' as const,
    n: cleanSingleLine(nama).slice(0, BONUS_KATEGORI_MAX_LENGTH),
  };
  const encodedCatatan = JSON.stringify(payload);
  return {
    encodedCatatan,
    tooLong: encodedCatatan.length > PAYROLL_STORAGE_JSON_MAX_LENGTH,
  };
}

export function encodeKaryawanRecordPayloads(
  parentId: string,
  input: KaryawanInput
): {
  mainCatatan: string;
  overflowPayloads: string[];
  baseTooLong: boolean;
} {
  const cleanJabatan = cleanSingleLine(input.jabatan).slice(0, KARYAWAN_JABATAN_MAX_LENGTH);
  const cleanNoHp = cleanSingleLine(input.noHp).slice(0, KARYAWAN_NOHP_MAX_LENGTH);
  const cleanCatatan = cleanSingleLine(input.catatan).slice(0, KARYAWAN_CATATAN_MAX_LENGTH);

  const basePayload: Record<string, unknown> = {
    _t: 'emp',
    n: cleanSingleLine(input.nama).slice(0, KARYAWAN_NAMA_MAX_LENGTH),
  };
  if (cleanJabatan) basePayload.j = cleanJabatan;
  if (cleanNoHp) basePayload.h = cleanNoHp;
  if (cleanCatatan) basePayload.c = cleanCatatan;

  return packBonusOverflow(parentId, basePayload, input.bonusRincianDefault);
}

export function encodePenggajianRecordPayloads(
  parentId: string,
  input: PenggajianInput
): {
  mainCatatan: string;
  overflowPayloads: string[];
  baseTooLong: boolean;
} {
  const cleanEmpId = cleanSingleLine(input.karyawanId).slice(0, 26);
  const cleanJabatan = cleanSingleLine(input.jabatan).slice(0, PENGGAJIAN_JABATAN_MAX_LENGTH);
  const roundedPotongan = Math.max(0, Math.round(input.potongan));
  const cleanTanggal =
    input.status === 'dibayar' ? cleanSingleLine(input.tanggalBayar).slice(0, 10) : '';
  const cleanCatatan = cleanSingleLine(input.catatan).slice(0, PENGGAJIAN_CATATAN_MAX_LENGTH);

  const basePayload: Record<string, unknown> = {
    _t: 'pay',
    n: cleanSingleLine(input.namaKaryawan).slice(0, PENGGAJIAN_NAMA_MAX_LENGTH),
    p: cleanSingleLine(input.periode).slice(0, 7),
  };
  if (cleanEmpId && cleanEmpId !== 'manual') basePayload.e = cleanEmpId;
  if (cleanJabatan) basePayload.j = cleanJabatan;
  if (roundedPotongan > 0) basePayload.d = roundedPotongan;
  if (cleanTanggal) basePayload.t = cleanTanggal;
  if (cleanCatatan) basePayload.c = cleanCatatan;

  return packBonusOverflow(parentId, basePayload, input.bonusRincian);
}

export function decodePayrollDocument(
  id: string,
  data: Record<string, unknown>,
  createdAtIso: string
):
  | { kind: 'karyawan'; item: KaryawanItem }
  | { kind: 'penggajian'; item: PenggajianItem }
  | { kind: 'bonusKategori'; item: BonusKategoriItem }
  | { kind: 'pext'; parentId: string; extId: string; bonusRincian: BonusRincianItem[] }
  | { kind: 'draft' } {
  const rawCatatan = typeof data.catatan === 'string' ? data.catatan.trim() : '';
  if (!rawCatatan.startsWith('{')) {
    return { kind: 'draft' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawCatatan);
  } catch {
    return { kind: 'draft' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { kind: 'draft' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj._t === 'bcat' && typeof obj.n === 'string' && obj.n.trim()) {
    return {
      kind: 'bonusKategori',
      item: {
        id,
        nama: cleanSingleLine(obj.n),
        createdAtIso,
      },
    };
  }

  if (obj._t === 'pext' && typeof obj.r === 'string' && Array.isArray(obj.b)) {
    const decodedList = obj.b
      .map(decodeBonusTuple)
      .filter((entry): entry is BonusRincianItem => entry !== null);
    return {
      kind: 'pext',
      parentId: obj.r,
      extId: id,
      bonusRincian: decodedList,
    };
  }

  if (obj._t === 'emp' && typeof obj.n === 'string') {
    const gajiPokok =
      typeof data.totalBelanjaModal === 'number' && Number.isFinite(data.totalBelanjaModal)
        ? Math.max(0, data.totalBelanjaModal)
        : 0;
    const rawBonusDefault =
      typeof data.totalBungkus === 'number' && Number.isFinite(data.totalBungkus)
        ? Math.max(0, data.totalBungkus)
        : 0;
    const aktif = data.itemCount !== 0;

    let bonusRincianDefault: BonusRincianItem[] = [];
    if (Array.isArray(obj.b)) {
      bonusRincianDefault = normalizeBonusRincian(
        obj.b.map(decodeBonusTuple).filter((entry): entry is BonusRincianItem => entry !== null)
      );
    } else if (rawBonusDefault > 0) {
      const legacyKat =
        typeof obj.k === 'string' && obj.k.trim() ? cleanSingleLine(obj.k) : 'Bonus Tetap';
      bonusRincianDefault = [{ kategori: legacyKat, jumlah: rawBonusDefault }];
    }

    const bonusDefault =
      bonusRincianDefault.length > 0 ? sumBonusRincian(bonusRincianDefault) : rawBonusDefault;
    const kategoriBonusDefault =
      bonusRincianDefault.length > 0
        ? summarizeBonusKategori(bonusRincianDefault)
        : typeof obj.k === 'string'
          ? obj.k
          : '';

    return {
      kind: 'karyawan',
      item: {
        id,
        nama: obj.n,
        jabatan: typeof obj.j === 'string' ? obj.j : '',
        gajiPokok,
        bonusDefault,
        kategoriBonusDefault,
        bonusRincianDefault,
        noHp: typeof obj.h === 'string' ? obj.h : '',
        catatan: typeof obj.c === 'string' ? obj.c : '',
        aktif,
        extIds: [],
        createdAtIso,
      },
    };
  }

  if (obj._t === 'pay' && typeof obj.n === 'string' && typeof obj.p === 'string') {
    const gajiPokok =
      typeof data.totalBelanjaModal === 'number' && Number.isFinite(data.totalBelanjaModal)
        ? Math.max(0, data.totalBelanjaModal)
        : 0;
    const rawBonus =
      typeof data.totalBungkus === 'number' && Number.isFinite(data.totalBungkus)
        ? Math.max(0, data.totalBungkus)
        : 0;
    const potongan =
      typeof obj.d === 'number' && Number.isFinite(obj.d) ? Math.max(0, obj.d) : 0;
    const status: PenggajianStatus = data.itemCount === 1 ? 'dibayar' : 'belum_dibayar';

    let bonusRincian: BonusRincianItem[] = [];
    if (Array.isArray(obj.b)) {
      bonusRincian = normalizeBonusRincian(
        obj.b.map(decodeBonusTuple).filter((entry): entry is BonusRincianItem => entry !== null)
      );
    } else if (rawBonus > 0) {
      const legacyKat =
        typeof obj.k === 'string' && obj.k.trim() ? cleanSingleLine(obj.k) : 'Bonus Lainnya';
      bonusRincian = [{ kategori: legacyKat, jumlah: rawBonus }];
    }

    const bonus = bonusRincian.length > 0 ? sumBonusRincian(bonusRincian) : rawBonus;
    const kategoriBonus =
      bonusRincian.length > 0
        ? summarizeBonusKategori(bonusRincian)
        : typeof obj.k === 'string'
          ? obj.k
          : '';
    const totalGaji = Math.max(0, gajiPokok + bonus - potongan);

    return {
      kind: 'penggajian',
      item: {
        id,
        karyawanId: typeof obj.e === 'string' ? obj.e : '',
        namaKaryawan: obj.n,
        jabatan: typeof obj.j === 'string' ? obj.j : '',
        periode: obj.p,
        gajiPokok,
        bonus,
        kategoriBonus,
        bonusRincian,
        potongan,
        totalGaji,
        status,
        tanggalBayar: status === 'dibayar' && typeof obj.t === 'string' ? obj.t : '',
        catatan: typeof obj.c === 'string' ? obj.c : '',
        extIds: [],
        createdAtIso,
      },
    };
  }

  return { kind: 'draft' };
}

export function hitungRingkasanPenggajian(
  karyawan: KaryawanItem[],
  records: PenggajianItem[]
): RingkasanPenggajian {
  let totalGajiPokok = 0;
  let totalBonus = 0;
  let jumlahPenerimaBonus = 0;
  let totalPotongan = 0;
  let totalPengeluaranGaji = 0;
  let totalSudahDibayar = 0;
  let totalBelumDibayar = 0;

  for (const rec of records) {
    totalGajiPokok += rec.gajiPokok;
    totalBonus += rec.bonus;
    if (rec.bonus > 0) jumlahPenerimaBonus += 1;
    totalPotongan += rec.potongan;
    totalPengeluaranGaji += rec.totalGaji;
    if (rec.status === 'dibayar') {
      totalSudahDibayar += rec.totalGaji;
    } else {
      totalBelumDibayar += rec.totalGaji;
    }
  }

  return {
    totalKaryawanAktif: karyawan.filter((k) => k.aktif).length,
    totalKaryawan: karyawan.length,
    jumlahSlip: records.length,
    totalGajiPokok,
    totalBonus,
    jumlahPenerimaBonus,
    totalPotongan,
    totalPengeluaranGaji,
    totalSudahDibayar,
    totalBelumDibayar,
  };
}
