export const BARANG_TAG_MAX_COUNT = 10;
export const BARANG_TAG_MAX_LENGTH = 30;
export const MIN_PRODUCT_ALERT_THRESHOLD = 0;

export const ECERAN_MIN_ISI_PER_BUNGKUS = 2;
export const ECERAN_MAX_ISI_PER_BUNGKUS = 1000;
export const ECERAN_MIN_PAKET_QTY = 2;

export interface EceranRokokConfig {
  isiPerBungkus: number;
  hargaBatang: number;
  paketQty: number | null;
  paketHarga: number | null;
  sisaBatang: number;
}

export interface EceranRokokPreset {
  id: string;
  label: string;
  keywords: string[];
  isiPerBungkus: number;
  hargaBatang: number;
  paketQty: number | null;
  paketHarga: number | null;
}

export const ECERAN_ROKOK_PRESETS: EceranRokokPreset[] = [
  {
    id: 'magnum-max-20',
    label: 'MAGNUM MAX 20',
    keywords: ['magnum max 20', 'magnum max'],
    isiPerBungkus: 20,
    hargaBatang: 2000,
    paketQty: 3,
    paketHarga: 5000,
  },
  {
    id: 'magnum-kretek',
    label: 'MAGNUM KRETEK',
    keywords: ['magnum kretek'],
    isiPerBungkus: 12,
    hargaBatang: 1500,
    paketQty: 4,
    paketHarga: 5000,
  },
  {
    id: 'surya-16',
    label: 'SURYA 16',
    keywords: ['surya 16'],
    isiPerBungkus: 16,
    hargaBatang: 2500,
    paketQty: null,
    paketHarga: null,
  },
  {
    id: 'samsu-kuning',
    label: 'SAMSU KUNING',
    keywords: ['samsu kuning', 'dji sam soe kuning'],
    isiPerBungkus: 12,
    hargaBatang: 2000,
    paketQty: null,
    paketHarga: null,
  },
];

export type SaleSatuanType = 'bungkus' | 'batang';

export interface DecodedSaleMeta {
  unit: SaleSatuanType;
  qtyBatang: number;
  isiPerBungkus: number;
}

const KETERANGAN_TAGS_REGEX = /(?:\r?\n)*#tags:(\[[^\r\n]*\])$/;
const KETERANGAN_ALERT_REGEX = /(?:\r?\n)*#alert:(\d+)$/;
const KETERANGAN_ECERAN_REGEX = /(?:\r?\n)*#ecer:(\{[^\r\n]*\})$/;
const PENJUALAN_META_REGEX = /(?:\r?\n|\s)*#s:(\{[^\r\n]*\})$/;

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

export function normalizeProductBatasAlert(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const rounded = Math.round(value);
  if (rounded < MIN_PRODUCT_ALERT_THRESHOLD) return MIN_PRODUCT_ALERT_THRESHOLD;
  if (rounded > MAX_LOW_STOCK_THRESHOLD) return MAX_LOW_STOCK_THRESHOLD;
  return rounded;
}

export function normalizeEceranConfig(raw: unknown): EceranRokokConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const rawIsi = obj.isiPerBungkus ?? obj.i;
  const rawHargaBatang = obj.hargaBatang ?? obj.hb;
  const rawPaketQty = obj.paketQty ?? obj.pq;
  const rawPaketHarga = obj.paketHarga ?? obj.ph;
  const rawSisaBatang = obj.sisaBatang ?? obj.sb;

  if (typeof rawIsi !== 'number' || !Number.isFinite(rawIsi)) return null;
  const isiPerBungkus = Math.round(rawIsi);
  if (
    isiPerBungkus < ECERAN_MIN_ISI_PER_BUNGKUS ||
    isiPerBungkus > ECERAN_MAX_ISI_PER_BUNGKUS
  ) {
    return null;
  }

  if (
    typeof rawHargaBatang !== 'number' ||
    !Number.isFinite(rawHargaBatang) ||
    rawHargaBatang < 0
  ) {
    return null;
  }
  const hargaBatang = Math.round(rawHargaBatang);

  let paketQty: number | null = null;
  let paketHarga: number | null = null;
  if (
    typeof rawPaketQty === 'number' &&
    Number.isFinite(rawPaketQty) &&
    typeof rawPaketHarga === 'number' &&
    Number.isFinite(rawPaketHarga) &&
    rawPaketHarga >= 0
  ) {
    const roundedPaketQty = Math.round(rawPaketQty);
    if (roundedPaketQty >= ECERAN_MIN_PAKET_QTY && roundedPaketQty <= isiPerBungkus) {
      paketQty = roundedPaketQty;
      paketHarga = Math.round(rawPaketHarga);
    }
  }

  let sisaBatang = 0;
  if (typeof rawSisaBatang === 'number' && Number.isFinite(rawSisaBatang)) {
    const roundedSisa = Math.round(rawSisaBatang);
    if (roundedSisa > 0) {
      sisaBatang = roundedSisa % isiPerBungkus;
    }
  }

  return {
    isiPerBungkus,
    hargaBatang,
    paketQty,
    paketHarga,
    sisaBatang,
  };
}

export function matchEceranRokokPreset(nama: string): EceranRokokPreset | null {
  const lower = nama.trim().toLowerCase();
  if (!lower) return null;
  for (const preset of ECERAN_ROKOK_PRESETS) {
    if (preset.keywords.some((kw) => lower.includes(kw))) {
      return preset;
    }
  }
  return null;
}

export function encodeEceranCompactJson(config: EceranRokokConfig): string {
  const normalized = normalizeEceranConfig(config);
  if (!normalized) return '';
  const payload: Record<string, number> = {
    i: normalized.isiPerBungkus,
    hb: normalized.hargaBatang,
  };
  if (normalized.paketQty !== null && normalized.paketHarga !== null) {
    payload.pq = normalized.paketQty;
    payload.ph = normalized.paketHarga;
  }
  if (normalized.sisaBatang > 0) {
    payload.sb = normalized.sisaBatang;
  }
  return JSON.stringify(payload);
}

export function decodeKeteranganAndTags(
  rawKeterangan: unknown,
  rawTagsField?: unknown
): {
  keterangan: string;
  tags: string[];
  batasAlert: number | null;
  eceranConfig: EceranRokokConfig | null;
} {
  const rawText = typeof rawKeterangan === 'string' ? rawKeterangan : '';
  let cleanKeterangan = rawText;
  let embeddedTags: string[] = [];
  let batasAlert: number | null = null;
  let eceranConfig: EceranRokokConfig | null = null;

  for (let pass = 0; pass < 4; pass += 1) {
    const tagsMatch = cleanKeterangan.match(KETERANGAN_TAGS_REGEX);
    if (tagsMatch) {
      try {
        const parsed: unknown = JSON.parse(tagsMatch[1]);
        if (Array.isArray(parsed)) {
          embeddedTags = normalizeBarangTags(parsed);
          cleanKeterangan = cleanKeterangan
            .slice(0, cleanKeterangan.length - tagsMatch[0].length)
            .trim();
          continue;
        }
      } catch {
        // Leave rawText intact if suffix is not valid JSON
      }
    }

    const alertMatch = cleanKeterangan.match(KETERANGAN_ALERT_REGEX);
    if (alertMatch) {
      const parsedAlert = Number(alertMatch[1]);
      if (Number.isFinite(parsedAlert)) {
        batasAlert = normalizeProductBatasAlert(parsedAlert);
        cleanKeterangan = cleanKeterangan
          .slice(0, cleanKeterangan.length - alertMatch[0].length)
          .trim();
        continue;
      }
    }

    const ecerMatch = cleanKeterangan.match(KETERANGAN_ECERAN_REGEX);
    if (ecerMatch) {
      try {
        const parsed: unknown = JSON.parse(ecerMatch[1]);
        const normalizedEcer = normalizeEceranConfig(parsed);
        if (normalizedEcer) {
          eceranConfig = normalizedEcer;
          cleanKeterangan = cleanKeterangan
            .slice(0, cleanKeterangan.length - ecerMatch[0].length)
            .trim();
          continue;
        }
      } catch {
        // Leave rawText intact if suffix is not valid JSON
      }
    }

    break;
  }

  const fieldTags = normalizeBarangTags(rawTagsField);
  const mergedTags = normalizeBarangTags([...fieldTags, ...embeddedTags]);

  return {
    keterangan: cleanKeterangan.trim(),
    tags: mergedTags,
    batasAlert,
    eceranConfig,
  };
}

export function encodeKeteranganWithTags(
  rawKeterangan: string,
  rawTags: string[],
  maxLength = 500,
  batasAlert: number | null = null,
  eceranConfig: EceranRokokConfig | null = null
): { value: string; tooLong: boolean; worstCaseTooLong: boolean } {
  const { keterangan: stripped } = decodeKeteranganAndTags(rawKeterangan);
  const cleanKeterangan = stripped.trim();
  const cleanTags = normalizeBarangTags(rawTags);
  const cleanAlert = normalizeProductBatasAlert(batasAlert);
  const cleanEcer = normalizeEceranConfig(eceranConfig);

  const buildCombined = (ecer: EceranRokokConfig | null): string => {
    const suffixes: string[] = [];
    if (ecer) {
      const compactJson = encodeEceranCompactJson(ecer);
      if (compactJson) {
        suffixes.push(`#ecer:${compactJson}`);
      }
    }
    if (cleanAlert !== null) {
      suffixes.push(`#alert:${cleanAlert}`);
    }
    if (cleanTags.length > 0) {
      suffixes.push(`#tags:${JSON.stringify(cleanTags)}`);
    }
    if (suffixes.length === 0) {
      return cleanKeterangan;
    }
    const suffixBlock = suffixes.join('\n');
    return cleanKeterangan ? `${cleanKeterangan}\n${suffixBlock}` : suffixBlock;
  };

  const combined = buildCombined(cleanEcer);
  const worstCaseEcer = cleanEcer
    ? {
        ...cleanEcer,
        sisaBatang: Math.max(cleanEcer.sisaBatang, cleanEcer.isiPerBungkus - 1),
      }
    : null;
  const worstCaseCombined = worstCaseEcer ? buildCombined(worstCaseEcer) : combined;

  if (!cleanEcer && cleanAlert === null && cleanTags.length === 0) {
    return {
      value: combined.slice(0, maxLength),
      tooLong: combined.length > maxLength,
      worstCaseTooLong: combined.length > maxLength,
    };
  }

  return {
    value: combined,
    tooLong: combined.length > maxLength,
    worstCaseTooLong: worstCaseCombined.length > maxLength,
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
  batasAlert: number | null;
  eceranConfig?: EceranRokokConfig | null;
}

export function getTotalBatang(item: Pick<BarangItem, 'stok' | 'eceranConfig'>): number {
  const cfg = item.eceranConfig;
  if (!cfg) return Math.max(0, item.stok);
  return Math.max(0, item.stok) * cfg.isiPerBungkus + Math.max(0, cfg.sisaBatang);
}

export function getEffectiveStokBungkus(
  item: Pick<BarangItem, 'stok' | 'eceranConfig'>
): number {
  const cfg = item.eceranConfig;
  if (!cfg) return Math.max(0, item.stok);
  return Math.max(0, item.stok) + Math.max(0, cfg.sisaBatang) / cfg.isiPerBungkus;
}

export function formatStokRokokDisplay(
  item: Pick<BarangItem, 'stok' | 'eceranConfig'>
): string {
  const cfg = item.eceranConfig;
  if (!cfg) {
    return formatAngka(item.stok);
  }
  const totalBatang = getTotalBatang(item);
  if (totalBatang <= 0) {
    return '0 bks';
  }
  if (cfg.sisaBatang > 0) {
    return `${formatAngka(item.stok)} bks + ${formatAngka(cfg.sisaBatang)} btg`;
  }
  return `${formatAngka(item.stok)} bks`;
}

export function formatEceranRateSummary(cfg: EceranRokokConfig): string {
  const base = `${formatRupiah(cfg.hargaBatang)}/btg · ${formatAngka(cfg.isiPerBungkus)} btg/bks`;
  if (cfg.paketQty && cfg.paketHarga !== null) {
    return `${base} · ${formatAngka(cfg.paketQty)} btg ${formatRupiah(cfg.paketHarga)}`;
  }
  return base;
}

export interface HitungPenjualanEceranResult {
  satuan: SaleSatuanType;
  qtyInput: number;
  qtyBatang: number;
  fullBungkusCount: number;
  paketCount: number;
  batangEceranCount: number;
  totalPenjualan: number;
  totalModal: number;
  totalKeuntungan: number;
  usesBungkusPrice: boolean;
}

export function hitungPenjualanItem(params: {
  hargaModal: number;
  hargaJual: number;
  qty: number;
  satuan?: SaleSatuanType;
  eceranConfig?: EceranRokokConfig | null;
}): HitungPenjualanEceranResult {
  const safeQty = Math.max(0, Math.floor(params.qty));
  const cfg = params.eceranConfig ?? null;

  if (!cfg) {
    const totalPenjualan = params.hargaJual * safeQty;
    const totalModal = params.hargaModal * safeQty;
    return {
      satuan: 'bungkus',
      qtyInput: safeQty,
      qtyBatang: safeQty,
      fullBungkusCount: safeQty,
      paketCount: 0,
      batangEceranCount: 0,
      totalPenjualan,
      totalModal,
      totalKeuntungan: totalPenjualan - totalModal,
      usesBungkusPrice: true,
    };
  }

  const satuan: SaleSatuanType = params.satuan === 'batang' ? 'batang' : 'bungkus';
  const isi = cfg.isiPerBungkus;

  if (satuan === 'bungkus') {
    const totalPenjualan = params.hargaJual * safeQty;
    const totalModal = params.hargaModal * safeQty;
    return {
      satuan: 'bungkus',
      qtyInput: safeQty,
      qtyBatang: safeQty * isi,
      fullBungkusCount: safeQty,
      paketCount: 0,
      batangEceranCount: 0,
      totalPenjualan,
      totalModal,
      totalKeuntungan: totalPenjualan - totalModal,
      usesBungkusPrice: true,
    };
  }

  const fullBungkusCount = Math.floor(safeQty / isi);
  const sisaQty = safeQty % isi;
  const hargaBungkusPart = fullBungkusCount * params.hargaJual;

  let paketCount = 0;
  let batangEceranCount = sisaQty;
  let eceranPart = sisaQty * cfg.hargaBatang;

  if (cfg.paketQty && cfg.paketHarga !== null) {
    paketCount = Math.floor(sisaQty / cfg.paketQty);
    batangEceranCount = sisaQty % cfg.paketQty;
    eceranPart = paketCount * cfg.paketHarga + batangEceranCount * cfg.hargaBatang;
  }

  const totalPenjualan = hargaBungkusPart + eceranPart;
  const totalModal = Math.round((params.hargaModal * safeQty) / isi);

  return {
    satuan: 'batang',
    qtyInput: safeQty,
    qtyBatang: safeQty,
    fullBungkusCount,
    paketCount,
    batangEceranCount,
    totalPenjualan,
    totalModal,
    totalKeuntungan: totalPenjualan - totalModal,
    usesBungkusPrice: fullBungkusCount > 0,
  };
}

export function encodeSaleCatatanWithMeta(
  rawCatatan: string,
  meta: DecodedSaleMeta | null,
  maxLength = 300
): string {
  const cleanCatatan = decodeSaleCatatan(rawCatatan).cleanCatatan;
  if (!meta) {
    return cleanCatatan.slice(0, maxLength);
  }
  const compact = JSON.stringify({
    u: meta.unit === 'batang' ? 'btg' : 'bks',
    b: meta.qtyBatang,
    i: meta.isiPerBungkus,
  });
  const marker = `#s:${compact}`;
  if (marker.length >= maxLength) {
    return marker.slice(0, maxLength);
  }
  if (!cleanCatatan) return marker;
  const availableNoteLen = maxLength - marker.length - 1;
  const trimmedNote = cleanCatatan.slice(0, Math.max(0, availableNoteLen)).trim();
  return trimmedNote ? `${trimmedNote} ${marker}` : marker;
}

export function decodeSaleCatatan(rawCatatan: unknown): {
  cleanCatatan: string;
  meta: DecodedSaleMeta | null;
} {
  const rawText = typeof rawCatatan === 'string' ? rawCatatan : '';
  const match = rawText.match(PENJUALAN_META_REGEX);
  if (!match) {
    return { cleanCatatan: rawText.trim(), meta: null };
  }
  try {
    const parsed: unknown = JSON.parse(match[1]);
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const unit: SaleSatuanType = obj.u === 'btg' ? 'batang' : 'bungkus';
      const qtyBatang =
        typeof obj.b === 'number' && Number.isFinite(obj.b) && obj.b >= 1
          ? Math.round(obj.b)
          : 0;
      const isiPerBungkus =
        typeof obj.i === 'number' && Number.isFinite(obj.i) && obj.i >= 2
          ? Math.round(obj.i)
          : 0;
      if (qtyBatang >= 1 && isiPerBungkus >= 2) {
        return {
          cleanCatatan: rawText.slice(0, rawText.length - match[0].length).trim(),
          meta: { unit, qtyBatang, isiPerBungkus },
        };
      }
    }
  } catch {
    // Ignore malformed marker
  }
  return { cleanCatatan: rawText.trim(), meta: null };
}

export function formatSaleQtyDisplay(sale: Pick<PenjualanItem, 'jumlah' | 'catatan'>): string {
  const { meta } = decodeSaleCatatan(sale.catatan);
  if (!meta) return formatAngka(sale.jumlah);
  if (meta.unit === 'batang') {
    const fullBks = Math.floor(sale.jumlah / meta.isiPerBungkus);
    const remBtg = sale.jumlah % meta.isiPerBungkus;
    if (fullBks > 0 && remBtg === 0) {
      return `${formatAngka(sale.jumlah)} btg (${formatAngka(fullBks)} bks)`;
    }
    if (fullBks > 0) {
      return `${formatAngka(sale.jumlah)} btg (${formatAngka(fullBks)} bks + ${formatAngka(remBtg)} btg)`;
    }
    return `${formatAngka(sale.jumlah)} btg`;
  }
  return `${formatAngka(sale.jumlah)} bks`;
}

export const DEFAULT_LOW_STOCK_THRESHOLD = 5;
export const MIN_LOW_STOCK_THRESHOLD = 1;
export const MAX_LOW_STOCK_THRESHOLD = 100_000;
export const SYSTEM_CONFIG_DOC_PREFIX = 'cfg-';

export type LowStockStatus = 'aman' | 'menipis' | 'habis';

export interface LowStockSummary {
  threshold: number;
  outOfStockItems: BarangItem[];
  lowStockItems: BarangItem[];
  alertItems: BarangItem[];
  hasCustomAlertItems: boolean;
}

export function normalizeLowStockThreshold(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_LOW_STOCK_THRESHOLD;
  }
  const rounded = Math.round(value);
  if (rounded < MIN_LOW_STOCK_THRESHOLD) return MIN_LOW_STOCK_THRESHOLD;
  if (rounded > MAX_LOW_STOCK_THRESHOLD) return MAX_LOW_STOCK_THRESHOLD;
  return rounded;
}

export function getEffectiveLowStockThreshold(
  customBatasAlert: number | null | undefined,
  globalThreshold = DEFAULT_LOW_STOCK_THRESHOLD
): number {
  const normalizedCustom = normalizeProductBatasAlert(customBatasAlert);
  if (normalizedCustom !== null) {
    return normalizedCustom;
  }
  return normalizeLowStockThreshold(globalThreshold);
}

export function getLowStockStatus(
  stok: number,
  threshold = DEFAULT_LOW_STOCK_THRESHOLD,
  customBatasAlert?: number | null
): LowStockStatus {
  if (stok <= 0) return 'habis';
  const effectiveThreshold = getEffectiveLowStockThreshold(customBatasAlert, threshold);
  if (effectiveThreshold > 0 && stok <= effectiveThreshold) return 'menipis';
  return 'aman';
}

export function getBarangLowStockStatus(
  item: Pick<BarangItem, 'stok' | 'batasAlert' | 'eceranConfig'>,
  threshold = DEFAULT_LOW_STOCK_THRESHOLD
): LowStockStatus {
  if (item.eceranConfig) {
    const totalBatang = getTotalBatang(item);
    if (totalBatang <= 0) return 'habis';
    const effectiveThreshold = getEffectiveLowStockThreshold(item.batasAlert, threshold);
    if (effectiveThreshold > 0 && item.stok <= effectiveThreshold) return 'menipis';
    return 'aman';
  }
  return getLowStockStatus(item.stok, threshold, item.batasAlert);
}

export function hitungPeringatanStok(
  items: BarangItem[],
  threshold = DEFAULT_LOW_STOCK_THRESHOLD
): LowStockSummary {
  const safeThreshold = normalizeLowStockThreshold(threshold);
  const outOfStockItems: BarangItem[] = [];
  const lowStockItems: BarangItem[] = [];
  let hasCustomAlertItems = false;

  for (const item of items) {
    if (item.batasAlert !== null) {
      hasCustomAlertItems = true;
    }
    const status = getBarangLowStockStatus(item, safeThreshold);
    if (status === 'habis') {
      outOfStockItems.push(item);
    } else if (status === 'menipis') {
      lowStockItems.push(item);
    }
  }

  const sortLowStock = (a: BarangItem, b: BarangItem) =>
    getEffectiveStokBungkus(a) - getEffectiveStokBungkus(b) ||
    a.nama.localeCompare(b.nama, 'id-ID');

  outOfStockItems.sort(sortLowStock);
  lowStockItems.sort(sortLowStock);

  return {
    threshold: safeThreshold,
    outOfStockItems,
    lowStockItems,
    alertItems: [...outOfStockItems, ...lowStockItems],
    hasCustomAlertItems,
  };
}

export function encodeLowStockConfigPayload(threshold: number): string {
  const safeThreshold = normalizeLowStockThreshold(threshold);
  return JSON.stringify({ _t: 'cfg', lst: safeThreshold });
}

export function decodeSystemConfigDocument(
  docId: string,
  data: Record<string, unknown>
): { kind: 'config'; lowStockThreshold: number } | null {
  if (!docId.startsWith(SYSTEM_CONFIG_DOC_PREFIX)) return null;
  const rawCatatan = typeof data.catatan === 'string' ? data.catatan : '';
  if (rawCatatan.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(rawCatatan);
      if (parsed && typeof parsed === 'object' && '_t' in parsed && (parsed as { _t?: unknown })._t === 'cfg') {
        const lst = (parsed as { lst?: unknown }).lst;
        return {
          kind: 'config',
          lowStockThreshold: normalizeLowStockThreshold(lst),
        };
      }
    } catch {
      // Fallback to totalBungkus field below
    }
  }
  return {
    kind: 'config',
    lowStockThreshold: normalizeLowStockThreshold(data.totalBungkus),
  };
}

export interface BarangFormValues {
  nama: string;
  hargaModal: string;
  hargaJual: string;
  stok: string;
  batasAlert: string;
  keterangan: string;
  tags: string[];
  eceranEnabled: boolean;
  isiPerBungkus: string;
  hargaBatang: string;
  paketEnabled: boolean;
  paketQty: string;
  paketHarga: string;
  sisaBatang: string;
}

export interface BarangFormErrors {
  nama?: string;
  hargaModal?: string;
  hargaJual?: string;
  stok?: string;
  batasAlert?: string;
  tags?: string;
  isiPerBungkus?: string;
  hargaBatang?: string;
  paketQty?: string;
  paketHarga?: string;
  sisaBatang?: string;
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

export type ActivePage =
  | 'dashboard'
  | 'data-barang'
  | 'kasir'
  | 'operasional'
  | 'penggajian'
  | 'laporan';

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
  totalBungkus: number;
  totalBatang: number;
  unitLabel: string;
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
  isManualNew?: boolean;
  hargaJual?: number;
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
      const effectiveStok = getEffectiveStokBungkus(item);
      acc.totalJenisBarang += 1;
      acc.totalSeluruhStok += item.stok;
      acc.totalNilaiModal += Math.round(hitungNilaiModalItem(item.hargaModal, effectiveStok));
      acc.estimasiKeuntungan += Math.round(
        hitungEstimasiKeuntunganItem(item.hargaJual, item.hargaModal, effectiveStok)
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
    const modal = Math.round(sale.totalPenjualan - sale.totalKeuntungan);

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
  const map = new Map<
    string,
    {
      namaBarang: string;
      totalUnit: number;
      totalBungkus: number;
      totalBatang: number;
      totalPlain: number;
      totalPemasukan: number;
      totalModal: number;
      totalKeuntungan: number;
    }
  >();

  for (const sale of sales) {
    if (getMonthKeyFromIso(sale.tanggal) !== monthKey) continue;
    const modal = Math.round(sale.totalPenjualan - sale.totalKeuntungan);
    const key = sale.namaBarang.toLowerCase();
    const { meta } = decodeSaleCatatan(sale.catatan);
    const addBungkus = meta && meta.unit === 'bungkus' ? sale.jumlah : 0;
    const addBatang = meta && meta.unit === 'batang' ? sale.jumlah : 0;
    const addPlain = !meta ? sale.jumlah : 0;

    const existing = map.get(key);
    if (existing) {
      existing.totalUnit += sale.jumlah;
      existing.totalBungkus += addBungkus;
      existing.totalBatang += addBatang;
      existing.totalPlain += addPlain;
      existing.totalPemasukan += sale.totalPenjualan;
      existing.totalModal += modal;
      existing.totalKeuntungan += sale.totalKeuntungan;
    } else {
      map.set(key, {
        namaBarang: sale.namaBarang,
        totalUnit: sale.jumlah,
        totalBungkus: addBungkus,
        totalBatang: addBatang,
        totalPlain: addPlain,
        totalPemasukan: sale.totalPenjualan,
        totalModal: modal,
        totalKeuntungan: sale.totalKeuntungan,
      });
    }
  }

  return Array.from(map.values())
    .map((row) => {
      const parts: string[] = [];
      if (row.totalBungkus > 0) parts.push(`${formatAngka(row.totalBungkus)} bks`);
      if (row.totalBatang > 0) parts.push(`${formatAngka(row.totalBatang)} btg`);
      let unitLabel: string;
      if (parts.length > 0 && row.totalPlain === 0) {
        unitLabel = parts.join(' + ');
      } else if (parts.length > 0 && row.totalPlain > 0) {
        unitLabel = [`${formatAngka(row.totalPlain)} unit`, ...parts].join(' + ');
      } else {
        unitLabel = formatAngka(row.totalUnit);
      }
      return {
        namaBarang: row.namaBarang,
        totalUnit: row.totalUnit,
        totalBungkus: row.totalBungkus,
        totalBatang: row.totalBatang,
        unitLabel,
        totalPemasukan: row.totalPemasukan,
        totalModal: row.totalModal,
        totalKeuntungan: row.totalKeuntungan,
      };
    })
    .sort((a, b) => b.totalKeuntungan - a.totalKeuntungan);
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
