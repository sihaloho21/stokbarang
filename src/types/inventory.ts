export const BARANG_TAG_MAX_COUNT = 10;
export const BARANG_TAG_MAX_LENGTH = 30;

const KETERANGAN_TAGS_REGEX = /(?:\r?\n)*#tags:(\[[^\r\n]*\])$/;

export function normalizeSingleTag(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, BARANG_TAG_MAX_LENGTH);
}

export function normalizeBarangTags(rawTags: unknown): string[] {
  if (!Array.isArray(rawTags)) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of rawTags) {
    if (typeof raw !== 'string') continue;
    const clean = normalizeSingleTag(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= BARANG_TAG_MAX_COUNT) break;
  }

  return result;
}

export function decodeKeteranganAndTags(
  rawKeterangan: unknown,
  rawTagsField?: unknown
): { keterangan: string; tags: string[] } {
  const rawText = typeof rawKeterangan === 'string' ? rawKeterangan : '';
  let cleanKeterangan = rawText;
  let embeddedTags: string[] = [];

  const match = rawText.match(KETERANGAN_TAGS_REGEX);
  if (match) {
    try {
      const parsed: unknown = JSON.parse(match[1]);
      if (Array.isArray(parsed)) {
        embeddedTags = normalizeBarangTags(parsed);
        cleanKeterangan = rawText.slice(0, rawText.length - match[0].length).trim();
      }
    } catch {
      // Leave rawText intact if suffix is not valid JSON
    }
  }

  const fieldTags = normalizeBarangTags(rawTagsField);
  const mergedTags = normalizeBarangTags([...fieldTags, ...embeddedTags]);

  return {
    keterangan: cleanKeterangan,
    tags: mergedTags,
  };
}

export function encodeKeteranganWithTags(
  rawKeterangan: string,
  rawTags: string[],
  maxLength = 500
): { value: string; tooLong: boolean } {
  const { keterangan: stripped } = decodeKeteranganAndTags(rawKeterangan);
  const cleanKeterangan = stripped.trim();
  const cleanTags = normalizeBarangTags(rawTags);

  if (cleanTags.length === 0) {
    return {
      value: cleanKeterangan.slice(0, maxLength),
      tooLong: cleanKeterangan.length > maxLength,
    };
  }

  const suffix = `#tags:${JSON.stringify(cleanTags)}`;
  const combined = cleanKeterangan ? `${cleanKeterangan}\n${suffix}` : suffix;

  return {
    value: combined,
    tooLong: combined.length > maxLength,
  };
}

export function collectAvailableTags(items: BarangItem[]): string[] {
  const map = new Map<string, string>();
  for (const item of items) {
    for (const tag of item.tags) {
      const clean = normalizeSingleTag(tag);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, clean);
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'id-ID'));
}

export interface BarangItem {
  id: string;
  nama: string;
  hargaModal: number;
  hargaJual: number;
  stok: number;
  keterangan: string;
  tags: string[];
}

export interface BarangFormValues {
  nama: string;
  hargaModal: string;
  hargaJual: string;
  stok: string;
  keterangan: string;
  tags: string[];
}

export interface BarangFormErrors {
  nama?: string;
  hargaModal?: string;
  hargaJual?: string;
  stok?: string;
  tags?: string;
}

export interface PenjualanItem {
  id: string;
  barangId: string;
  namaBarang: string;
  hargaModal: number;
  hargaJual: number;
  jumlah: number;
  totalPenjualan: number;
  totalKeuntungan: number;
  catatan: string;
  tanggal: string;
}

export interface RingkasanStok {
  totalJenisBarang: number;
  totalSeluruhStok: number;
  totalNilaiModal: number;
  estimasiKeuntungan: number;
}

export interface RingkasanPenjualan {
  totalTransaksi: number;
  totalUnitTerjual: number;
  totalOmzet: number;
  totalKeuntunganTerjual: number;
  unitTerjualHariIni: number;
  omzetHariIni: number;
  keuntunganHariIni: number;
}

export type ActivePage = 'dashboard' | 'data-barang' | 'kasir' | 'laporan';

export interface RingkasanBulanan {
  monthKey: string;
  year: number;
  month: number;
  label: string;
  isCurrentMonth: boolean;
  isPastMonth: boolean;
  totalTransaksi: number;
  totalUnitTerjual: number;
  totalPemasukan: number;
  totalModal: number;
  totalKeuntungan: number;
}

export interface RincianProdukBulanan {
  namaBarang: string;
  totalUnit: number;
  totalPemasukan: number;
  totalModal: number;
  totalKeuntungan: number;
}

export type SatuanBelanja = 'bungkus' | 'slop';
export type DraftBelanjaStatus = 'draft' | 'selesai';

export const SLOP_MULTIPLIER = 10;

export interface DraftBelanjaItem {
  id: string;
  draftId: string;
  barangId: string;
  namaBarang: string;
  hargaModal: number;
  qty: number;
  satuan: SatuanBelanja;
  totalBungkus: number;
  subtotalModal: number;
}

export interface DraftBelanja {
  id: string;
  catatan: string;
  status: DraftBelanjaStatus;
  itemCount: number;
  totalBungkus: number;
  totalBelanjaModal: number;
  createdAtIso: string;
  updatedAtIso: string;
  approvedAtIso: string | null;
}

export interface CreateDraftBelanjaItemPayload {
  barangId: string;
  namaBarang: string;
  hargaModal: number;
  qty: number;
  satuan: SatuanBelanja;
}

export type JejakWacSumber = 'stok_awal' | 'koreksi_resmi' | 'belanja_masuk';

export interface JejakWacItem {
  id: string;
  barangId: string;
  namaBarang: string;
  sumber: JejakWacSumber;
  hppSebelumnya: number;
  hppBaru: number;
  hargaBeliBaru: number;
  stokSebelumnya: number;
  qtyMasuk: number;
  stokSesudah: number;
  alasan: string;
  createdAtIso: string;
}

export type KoreksiHppMode =
  | 'tambah_stok'
  | 'rata_rata_seimbang'
  | 'rata_rata_porsi';

export function hitungWac(params: {
  stokLama: number;
  hppLama: number;
  qtyBaru: number;
  hargaBeliBaru: number;
}): number {
  const safeStokLama = Math.max(0, params.stokLama);
  const safeQtyBaru = Math.max(0, params.qtyBaru);
  const totalStok = safeStokLama + safeQtyBaru;

  if (totalStok <= 0) {
    return Math.round(params.hargaBeliBaru);
  }

  const totalNilai =
    safeStokLama * params.hppLama + safeQtyBaru * params.hargaBeliBaru;
  return Math.round(totalNilai / totalStok);
}

export function hitungSelisihHarga(hargaJual: number, hargaModal: number): number {
  return hargaJual - hargaModal;
}

export function hitungNilaiModalItem(hargaModal: number, stok: number): number {
  return hargaModal * stok;
}

export function hitungEstimasiKeuntunganItem(
  hargaJual: number,
  hargaModal: number,
  stok: number
): number {
  return (hargaJual - hargaModal) * stok;
}

export function hitungRingkasanStok(items: BarangItem[]): RingkasanStok {
  return items.reduce<RingkasanStok>(
    (acc, item) => {
      acc.totalJenisBarang += 1;
      acc.totalSeluruhStok += item.stok;
      acc.totalNilaiModal += hitungNilaiModalItem(item.hargaModal, item.stok);
      acc.estimasiKeuntungan += hitungEstimasiKeuntunganItem(
        item.hargaJual,
        item.hargaModal,
        item.stok
      );
      return acc;
    },
    {
      totalJenisBarang: 0,
      totalSeluruhStok: 0,
      totalNilaiModal: 0,
      estimasiKeuntungan: 0,
    }
  );
}

export function isSameLocalDate(isoDate: string, referenceDate = new Date()): boolean {
  const target = new Date(isoDate);
  if (Number.isNaN(target.getTime())) return false;
  return (
    target.getFullYear() === referenceDate.getFullYear() &&
    target.getMonth() === referenceDate.getMonth() &&
    target.getDate() === referenceDate.getDate()
  );
}

export function getTodayInputDateString(referenceDate = new Date()): string {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const day = String(referenceDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMonthKeyFromIso(isoDate: string): string | null {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatNamaBulan(year: number, month: number): string {
  const date = new Date(year, month - 1, 1);
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function hitungLaporanBulanan(
  sales: PenjualanItem[],
  referenceDate = new Date()
): RingkasanBulanan[] {
  const currentYear = referenceDate.getFullYear();
  const currentMonth = referenceDate.getMonth() + 1;
  const map = new Map<string, RingkasanBulanan>();

  for (const sale of sales) {
    const date = new Date(sale.tanggal);
    if (Number.isNaN(date.getTime())) continue;

    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    const modal = sale.hargaModal * sale.jumlah;

    const existing = map.get(monthKey);
    if (existing) {
      existing.totalTransaksi += 1;
      existing.totalUnitTerjual += sale.jumlah;
      existing.totalPemasukan += sale.totalPenjualan;
      existing.totalModal += modal;
      existing.totalKeuntungan += sale.totalKeuntungan;
    } else {
      const isCurrentMonth = year === currentYear && month === currentMonth;
      const isPastMonth =
        year < currentYear || (year === currentYear && month < currentMonth);
      map.set(monthKey, {
        monthKey,
        year,
        month,
        label: formatNamaBulan(year, month),
        isCurrentMonth,
        isPastMonth,
        totalTransaksi: 1,
        totalUnitTerjual: sale.jumlah,
        totalPemasukan: sale.totalPenjualan,
        totalModal: modal,
        totalKeuntungan: sale.totalKeuntungan,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );
}

export function hitungRincianProdukBulan(
  sales: PenjualanItem[],
  monthKey: string
): RincianProdukBulanan[] {
  const map = new Map<string, RincianProdukBulanan>();

  for (const sale of sales) {
    if (getMonthKeyFromIso(sale.tanggal) !== monthKey) continue;
    const modal = sale.hargaModal * sale.jumlah;
    const key = sale.namaBarang.toLowerCase();
    const existing = map.get(key);

    if (existing) {
      existing.totalUnit += sale.jumlah;
      existing.totalPemasukan += sale.totalPenjualan;
      existing.totalModal += modal;
      existing.totalKeuntungan += sale.totalKeuntungan;
    } else {
      map.set(key, {
        namaBarang: sale.namaBarang,
        totalUnit: sale.jumlah,
        totalPemasukan: sale.totalPenjualan,
        totalModal: modal,
        totalKeuntungan: sale.totalKeuntungan,
      });
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.totalKeuntungan - a.totalKeuntungan
  );
}

export function hitungRingkasanPenjualan(sales: PenjualanItem[]): RingkasanPenjualan {
  const now = new Date();
  return sales.reduce<RingkasanPenjualan>(
    (acc, sale) => {
      acc.totalTransaksi += 1;
      acc.totalUnitTerjual += sale.jumlah;
      acc.totalOmzet += sale.totalPenjualan;
      acc.totalKeuntunganTerjual += sale.totalKeuntungan;

      if (isSameLocalDate(sale.tanggal, now)) {
        acc.unitTerjualHariIni += sale.jumlah;
        acc.omzetHariIni += sale.totalPenjualan;
        acc.keuntunganHariIni += sale.totalKeuntungan;
      }

      return acc;
    },
    {
      totalTransaksi: 0,
      totalUnitTerjual: 0,
      totalOmzet: 0,
      totalKeuntunganTerjual: 0,
      unitTerjualHariIni: 0,
      omzetHariIni: 0,
      keuntunganHariIni: 0,
    }
  );
}

const numberFormatter = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 0,
});

export function formatAngka(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return numberFormatter.format(value);
}

export function formatRupiah(value: number): string {
  if (!Number.isFinite(value)) return 'Rp 0';
  const isNegative = value < 0;
  const absValue = Math.abs(value);
  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(absValue);

  return isNegative ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function formatTanggalJam(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
