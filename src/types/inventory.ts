export const BARANG_TAG_MAX_COUNT = 10;
export const BARANG_TAG_MAX_LENGTH = 30;
export const MIN_PRODUCT_ALERT_THRESHOLD = 0;

export const ECERAN_MIN_ISI_PER_BUNGKUS = 2;
export const ECERAN_MAX_ISI_PER_BUNGKUS = 1000;
export const ECERAN_MIN_PAKET_QTY = 2;

export const TIMBANG_GRAM_PER_KG = 1000;
export const TIMBANG_GRAM_PER_ONS = 100;
export const TIMBANG_DEFAULT_ALERT_GRAM = 5000;
export const MAX_TIMBANG_ALERT_GRAM = 100_000_000;

export type WeightSaleUnitType = 'kg' | 'ons' | 'gram';

export interface TimbangConfig {
  unit: 'kg';
}

export type SusutJenis = 'ikan_mati' | 'susut_timbang' | 'rusak';

export interface SusutStokItem {
  id: string;
  barangId: string;
  namaBarang: string;
  beratGram: number;
  hppPerKg: number;
  estimasiKerugian: number;
  jenisSusut: SusutJenis;
  alasan: string;
  tanggal: string;
  createdAtIso: string;
}

export interface CreateSusutStokInput {
  barangId: string;
  beratGram: number;
  jenisSusut: SusutJenis;
  alasan: string;
  tanggal: string;
}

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

export type SaleSatuanType = 'bungkus' | 'batang' | 'kg' | 'ons' | 'gram';

export interface DecodedSaleMeta {
  unit: SaleSatuanType;
  qtyBatang: number;
  isiPerBungkus: number;
  qtyInput?: number;
}

const KETERANGAN_TAGS_REGEX = /(?:\r?\n)*#tags:(\[[^\r\n]*\])$/;
const KETERANGAN_ALERT_REGEX = /(?:\r?\n)*#alert:(\d+)$/;
const KETERANGAN_ECERAN_REGEX = /(?:\r?\n)*#ecer:(\{[^\r\n]*\})$/;
const KETERANGAN_TIMBANG_REGEX = /(?:\r?\n)*#timbang:(\{[^\r\n]*\})$/;
const PENJUALAN_META_REGEX = /(?:\r?\n|\s)*#s:(\{[^\r\n]*\})$/;

export function isWeightUnit(unit: unknown): unit is WeightSaleUnitType {
  return unit === 'kg' || unit === 'ons' || unit === 'gram';
}

export function toGramFromWeightUnit(qty: number, unit: WeightSaleUnitType): number {
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  if (unit === 'kg') return Math.round(qty * TIMBANG_GRAM_PER_KG);
  if (unit === 'ons') return Math.round(qty * TIMBANG_GRAM_PER_ONS);
  return Math.round(qty);
}

export function formatBeratGram(gram: number): string {
  if (!Number.isFinite(gram) || gram <= 0) return '0 g';
  const rounded = Math.round(gram);
  if (rounded >= TIMBANG_GRAM_PER_KG) {
    const kg = rounded / TIMBANG_GRAM_PER_KG;
    return `${new Intl.NumberFormat('id-ID', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 3,
    }).format(kg)} kg`;
  }
  return `${formatAngka(rounded)} g`;
}

export function parseBeratDesimal(raw: string): number | null {
  const cleaned = raw.replace(/\s+/g, '').trim();
  if (!cleaned) return null;
  if (!/^[0-9]+(?:[.,][0-9]+)?$/.test(cleaned)) return null;
  const normalized = cleaned.replace(',', '.');
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

export function formatJenisSusutLabel(jenis: SusutJenis): string {
  if (jenis === 'ikan_mati') return 'Ikan Mati';
  if (jenis === 'susut_timbang') return 'Susut Timbang';
  return 'Rusak / Busuk';
}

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

export function normalizeProductBatasAlert(
  value: unknown,
  isTimbang = false
): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const maxVal = isTimbang ? MAX_TIMBANG_ALERT_GRAM : MAX_LOW_STOCK_THRESHOLD;
  const rounded = Math.round(value);
  if (rounded < MIN_PRODUCT_ALERT_THRESHOLD) return MIN_PRODUCT_ALERT_THRESHOLD;
  if (rounded > maxVal) return maxVal;
  return rounded;
}

export function normalizeTimbangConfig(raw: unknown): TimbangConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.u === 'kg' || obj.unit === 'kg') {
    return { unit: 'kg' };
  }
  return null;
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
  timbangConfig: TimbangConfig | null;
} {
  const rawText = typeof rawKeterangan === 'string' ? rawKeterangan : '';
  let cleanKeterangan = rawText;
  let embeddedTags: string[] = [];
  let rawParsedAlert: number | null = null;
  let eceranConfig: EceranRokokConfig | null = null;
  let timbangConfig: TimbangConfig | null = null;

  for (let pass = 0; pass < 5; pass += 1) {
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
        rawParsedAlert = parsedAlert;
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

    const timbangMatch = cleanKeterangan.match(KETERANGAN_TIMBANG_REGEX);
    if (timbangMatch) {
      try {
        const parsed: unknown = JSON.parse(timbangMatch[1]);
        const normalizedTimbang = normalizeTimbangConfig(parsed);
        if (normalizedTimbang) {
          timbangConfig = normalizedTimbang;
          cleanKeterangan = cleanKeterangan
            .slice(0, cleanKeterangan.length - timbangMatch[0].length)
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
  const batasAlert = normalizeProductBatasAlert(rawParsedAlert, Boolean(timbangConfig));

  return {
    keterangan: cleanKeterangan.trim(),
    tags: mergedTags,
    batasAlert,
    eceranConfig: timbangConfig ? null : eceranConfig,
    timbangConfig,
  };
}

export function encodeKeteranganWithTags(
  rawKeterangan: string,
  rawTags: string[],
  maxLength = 500,
  batasAlert: number | null = null,
  eceranConfig: EceranRokokConfig | null = null,
  timbangConfig: TimbangConfig | null = null
): { value: string; tooLong: boolean; worstCaseTooLong: boolean } {
  const { keterangan: stripped } = decodeKeteranganAndTags(rawKeterangan);
  const cleanKeterangan = stripped.trim();
  const cleanTags = normalizeBarangTags(rawTags);
  const cleanTimbang = normalizeTimbangConfig(timbangConfig);
  const cleanAlert = normalizeProductBatasAlert(batasAlert, Boolean(cleanTimbang));
  const cleanEcer = cleanTimbang ? null : normalizeEceranConfig(eceranConfig);

  const buildCombined = (ecer: EceranRokokConfig | null): string => {
    const suffixes: string[] = [];
    if (cleanTimbang) {
      suffixes.push(`#timbang:${JSON.stringify({ u: cleanTimbang.unit })}`);
    } else if (ecer) {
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

  if (!cleanTimbang && !cleanEcer && cleanAlert === null && cleanTags.length === 0) {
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
  timbangConfig?: TimbangConfig | null;
}

export function getTotalBatang(
  item: Pick<BarangItem, 'stok' | 'eceranConfig' | 'timbangConfig'>
): number {
  if (item.timbangConfig) return Math.max(0, item.stok);
  const cfg = item.eceranConfig;
  if (!cfg) return Math.max(0, item.stok);
  return Math.max(0, item.stok) * cfg.isiPerBungkus + Math.max(0, cfg.sisaBatang);
}

export function getEffectiveStokBungkus(
  item: Pick<BarangItem, 'stok' | 'eceranConfig' | 'timbangConfig'>
): number {
  if (item.timbangConfig) {
    return Math.max(0, item.stok) / TIMBANG_GRAM_PER_KG;
  }
  const cfg = item.eceranConfig;
  if (!cfg) return Math.max(0, item.stok);
  return Math.max(0, item.stok) + Math.max(0, cfg.sisaBatang) / cfg.isiPerBungkus;
}

export function formatStokDisplay(
  item: Pick<BarangItem, 'stok' | 'eceranConfig' | 'timbangConfig'>
): string {
  if (item.timbangConfig) {
    return item.stok <= 0 ? '0 kg' : formatBeratGram(item.stok);
  }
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

export function formatStokRokokDisplay(
  item: Pick<BarangItem, 'stok' | 'eceranConfig' | 'timbangConfig'>
): string {
  return formatStokDisplay(item);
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
  timbangConfig?: TimbangConfig | null;
}): HitungPenjualanEceranResult {
  if (params.timbangConfig) {
    const weightUnit: WeightSaleUnitType = isWeightUnit(params.satuan)
      ? params.satuan
      : 'kg';
    const rawQty = Math.max(0, Number.isFinite(params.qty) ? params.qty : 0);
    const qtyGram = toGramFromWeightUnit(rawQty, weightUnit);
    const weightKg = qtyGram / TIMBANG_GRAM_PER_KG;
    const totalPenjualan = Math.round(params.hargaJual * weightKg);
    const totalModal = Math.round(params.hargaModal * weightKg);
    return {
      satuan: weightUnit,
      qtyInput: rawQty,
      qtyBatang: qtyGram,
      fullBungkusCount: 0,
      paketCount: 0,
      batangEceranCount: 0,
      totalPenjualan,
      totalModal,
      totalKeuntungan: totalPenjualan - totalModal,
      usesBungkusPrice: false,
    };
  }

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
  const compact = isWeightUnit(meta.unit)
    ? JSON.stringify({
        u: meta.unit === 'gram' ? 'g' : meta.unit,
        q:
          typeof meta.qtyInput === 'number' && Number.isFinite(meta.qtyInput)
            ? Math.round(meta.qtyInput * 1000) / 1000
            : meta.qtyBatang,
        b: meta.qtyBatang,
      })
    : JSON.stringify({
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
      if (obj.u === 'kg' || obj.u === 'ons' || obj.u === 'g') {
        const weightUnit: WeightSaleUnitType =
          obj.u === 'g' ? 'gram' : obj.u === 'ons' ? 'ons' : 'kg';
        const qtyGram =
          typeof obj.b === 'number' && Number.isFinite(obj.b) && obj.b >= 1
            ? Math.round(obj.b)
            : 0;
        const qtyInput =
          typeof obj.q === 'number' && Number.isFinite(obj.q) && obj.q > 0
            ? obj.q
            : undefined;
        if (qtyGram >= 1) {
          return {
            cleanCatatan: rawText.slice(0, rawText.length - match[0].length).trim(),
            meta: {
              unit: weightUnit,
              qtyBatang: qtyGram,
              isiPerBungkus: 0,
              qtyInput,
            },
          };
        }
      }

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
  if (isWeightUnit(meta.unit)) {
    const gram = meta.qtyBatang || sale.jumlah;
    if (meta.unit === 'ons' && meta.qtyInput && meta.qtyInput > 0) {
      return `${formatAngkaDesimal(meta.qtyInput, 2)} ons (${formatBeratGram(gram)})`;
    }
    if (meta.unit === 'gram' && gram >= TIMBANG_GRAM_PER_KG) {
      return `${formatAngka(gram)} g (${formatBeratGram(gram)})`;
    }
    return formatBeratGram(gram);
  }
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
  globalThreshold = DEFAULT_LOW_STOCK_THRESHOLD,
  isTimbang = false
): number {
  const normalizedCustom = normalizeProductBatasAlert(customBatasAlert, isTimbang);
  if (normalizedCustom !== null) {
    return normalizedCustom;
  }
  const baseGlobal = normalizeLowStockThreshold(globalThreshold);
  return isTimbang ? baseGlobal * TIMBANG_GRAM_PER_KG : baseGlobal;
}

export function getLowStockStatus(
  stok: number,
  threshold = DEFAULT_LOW_STOCK_THRESHOLD,
  customBatasAlert?: number | null
): LowStockStatus {
  if (stok <= 0) return 'habis';
  const effectiveThreshold = getEffectiveLowStockThreshold(customBatasAlert, threshold, false);
  if (effectiveThreshold > 0 && stok <= effectiveThreshold) return 'menipis';
  return 'aman';
}

export function getBarangLowStockStatus(
  item: Pick<BarangItem, 'stok' | 'batasAlert' | 'eceranConfig' | 'timbangConfig'>,
  threshold = DEFAULT_LOW_STOCK_THRESHOLD
): LowStockStatus {
  if (item.timbangConfig) {
    if (item.stok <= 0) return 'habis';
    const effectiveGram = getEffectiveLowStockThreshold(
      item.batasAlert,
      threshold,
      true
    );
    if (effectiveGram > 0 && item.stok <= effectiveGram) return 'menipis';
    return 'aman';
  }
  if (item.eceranConfig) {
    const totalBatang = getTotalBatang(item);
    if (totalBatang <= 0) return 'habis';
    const effectiveThreshold = getEffectiveLowStockThreshold(item.batasAlert, threshold, false);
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
  stokTimbangUnit: WeightSaleUnitType;
  batasAlert: string;
  keterangan: string;
  tags: string[];
  eceranEnabled: boolean;
  timbangEnabled: boolean;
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
  totalJenisTimbang: number;
  totalGramTimbang: number;
  totalNilaiModal: number;
  estimasiKeuntungan: number;
}

export interface RingkasanPenjualan {
  totalTransaksi: number;
  totalUnitTerjual: number;
  totalGramTerjual: number;
  totalOmzet: number;
  totalKeuntunganTerjual: number;
  unitTerjualHariIni: number;
  gramTerjualHariIni: number;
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
  totalGramTerjual: number;
  unitLabel: string;
  totalPemasukan: number;
  totalModal: number;
  totalKeuntungan: number;
}

export interface RincianProdukBulanan {
  namaBarang: string;
  totalUnit: number;
  totalBungkus: number;
  totalBatang: number;
  totalGram: number;
  unitLabel: string;
  totalPemasukan: number;
  totalModal: number;
  totalKeuntungan: number;
}

export type SatuanBelanja = 'bungkus' | 'slop' | 'kg';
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
  isTimbang?: boolean;
}

export interface BarangMasukExistingEntryPayload {
  kind: 'existing';
  barangId: string;
  namaBarang: string;
  qty: number;
  satuan: SatuanBelanja;
  hargaBeliPerSatuan: number;
}

export interface BarangMasukNewEntryPayload {
  kind: 'new';
  nama: string;
  tags: string[];
  isTimbang: boolean;
  eceranConfig: EceranRokokConfig | null;
  hargaJual: number;
  qty: number;
  satuan: SatuanBelanja;
  hargaBeliPerSatuan: number;
}

export type BarangMasukEntryPayload =
  | BarangMasukExistingEntryPayload
  | BarangMasukNewEntryPayload;

export interface BarangMasukResult {
  itemCount: number;
  existingCount: number;
  createdCount: number;
  totalBungkus: number;
  totalGram: number;
  totalModalBelanja: number;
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
      if (item.timbangConfig) {
        acc.totalJenisTimbang += 1;
        acc.totalGramTimbang += item.stok;
      } else {
        acc.totalSeluruhStok += item.stok;
      }
      acc.totalNilaiModal += Math.round(hitungNilaiModalItem(item.hargaModal, effectiveStok));
      acc.estimasiKeuntungan += Math.round(
        hitungEstimasiKeuntunganItem(item.hargaJual, item.hargaModal, effectiveStok)
      );
      return acc;
    },
    {
      totalJenisBarang: 0,
      totalSeluruhStok: 0,
      totalJenisTimbang: 0,
      totalGramTimbang: 0,
      totalNilaiModal: 0,
      estimasiKeuntungan: 0,
    }
  );
}

export function parseFlexibleLocalDate(isoOrDate: string): Date {
  const trimmed = isoOrDate.trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    return new Date(
      Number(dateOnlyMatch[1]),
      Number(dateOnlyMatch[2]) - 1,
      Number(dateOnlyMatch[3]),
      12,
      0,
      0
    );
  }
  return new Date(trimmed);
}

export function isSameLocalDate(isoDate: string, referenceDate = new Date()): boolean {
  const target = parseFlexibleLocalDate(isoDate);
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
  const date = parseFlexibleLocalDate(isoDate);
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
  const map = new Map<
    string,
    RingkasanBulanan & { totalBks: number; totalBtg: number; totalPlain: number }
  >();

  for (const sale of sales) {
    const date = parseFlexibleLocalDate(sale.tanggal);
    if (Number.isNaN(date.getTime())) continue;

    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    const modal = Math.round(sale.totalPenjualan - sale.totalKeuntungan);
    const { meta } = decodeSaleCatatan(sale.catatan);
    const isWeight = Boolean(meta && isWeightUnit(meta.unit));
    const addGram = isWeight ? sale.jumlah : 0;
    const addUnit = isWeight ? 0 : sale.jumlah;
    const addBks = !isWeight && meta && meta.unit === 'bungkus' ? sale.jumlah : 0;
    const addBtg = !isWeight && meta && meta.unit === 'batang' ? sale.jumlah : 0;
    const addPlain = !meta ? sale.jumlah : 0;

    const existing = map.get(monthKey);
    if (existing) {
      existing.totalTransaksi += 1;
      existing.totalUnitTerjual += addUnit;
      existing.totalGramTerjual += addGram;
      existing.totalBks += addBks;
      existing.totalBtg += addBtg;
      existing.totalPlain += addPlain;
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
        totalUnitTerjual: addUnit,
        totalGramTerjual: addGram,
        unitLabel: '',
        totalBks: addBks,
        totalBtg: addBtg,
        totalPlain: addPlain,
        totalPemasukan: sale.totalPenjualan,
        totalModal: modal,
        totalKeuntungan: sale.totalKeuntungan,
      });
    }
  }

  return Array.from(map.values())
    .map(({ totalBks, totalBtg, totalPlain, ...row }) => ({
      ...row,
      unitLabel: buildCombinedUnitLabel({
        totalUnit: row.totalUnitTerjual,
        totalBungkus: totalBks,
        totalBatang: totalBtg,
        totalPlain,
        totalGram: row.totalGramTerjual,
      }),
    }))
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey));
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
      totalGram: number;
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
    const isWeight = Boolean(meta && isWeightUnit(meta.unit));
    const addGram = isWeight ? sale.jumlah : 0;
    const addBungkus = !isWeight && meta && meta.unit === 'bungkus' ? sale.jumlah : 0;
    const addBatang = !isWeight && meta && meta.unit === 'batang' ? sale.jumlah : 0;
    const addPlain = !meta ? sale.jumlah : 0;

    const existing = map.get(key);
    if (existing) {
      existing.totalUnit += isWeight ? 0 : sale.jumlah;
      existing.totalBungkus += addBungkus;
      existing.totalBatang += addBatang;
      existing.totalPlain += addPlain;
      existing.totalGram += addGram;
      existing.totalPemasukan += sale.totalPenjualan;
      existing.totalModal += modal;
      existing.totalKeuntungan += sale.totalKeuntungan;
    } else {
      map.set(key, {
        namaBarang: sale.namaBarang,
        totalUnit: isWeight ? 0 : sale.jumlah,
        totalBungkus: addBungkus,
        totalBatang: addBatang,
        totalPlain: addPlain,
        totalGram: addGram,
        totalPemasukan: sale.totalPenjualan,
        totalModal: modal,
        totalKeuntungan: sale.totalKeuntungan,
      });
    }
  }

  return Array.from(map.values())
    .map((row) => ({
      namaBarang: row.namaBarang,
      totalUnit: row.totalUnit,
      totalBungkus: row.totalBungkus,
      totalBatang: row.totalBatang,
      totalGram: row.totalGram,
      unitLabel: buildCombinedUnitLabel({
        totalUnit: row.totalUnit,
        totalBungkus: row.totalBungkus,
        totalBatang: row.totalBatang,
        totalPlain: row.totalPlain,
        totalGram: row.totalGram,
      }),
      totalPemasukan: row.totalPemasukan,
      totalModal: row.totalModal,
      totalKeuntungan: row.totalKeuntungan,
    }))
    .sort((a, b) => b.totalKeuntungan - a.totalKeuntungan);
}

export function hitungRingkasanPenjualan(sales: PenjualanItem[]): RingkasanPenjualan {
  const now = new Date();
  return sales.reduce<RingkasanPenjualan>(
    (acc, sale) => {
      const { meta } = decodeSaleCatatan(sale.catatan);
      const isWeight = Boolean(meta && isWeightUnit(meta.unit));

      acc.totalTransaksi += 1;
      if (isWeight) {
        acc.totalGramTerjual += sale.jumlah;
      } else {
        acc.totalUnitTerjual += sale.jumlah;
      }
      acc.totalOmzet += sale.totalPenjualan;
      acc.totalKeuntunganTerjual += sale.totalKeuntungan;

      if (isSameLocalDate(sale.tanggal, now)) {
        if (isWeight) {
          acc.gramTerjualHariIni += sale.jumlah;
        } else {
          acc.unitTerjualHariIni += sale.jumlah;
        }
        acc.omzetHariIni += sale.totalPenjualan;
        acc.keuntunganHariIni += sale.totalKeuntungan;
      }

      return acc;
    },
    {
      totalTransaksi: 0,
      totalUnitTerjual: 0,
      totalGramTerjual: 0,
      totalOmzet: 0,
      totalKeuntunganTerjual: 0,
      unitTerjualHariIni: 0,
      gramTerjualHariIni: 0,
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
  const trimmed = isoDate.trim();
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  const date = parseFlexibleLocalDate(trimmed);
  if (Number.isNaN(date.getTime())) return '-';
  if (isDateOnly) {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatTanggalLengkap(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return dateStr;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function parseInputDateToLocalDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return new Date();
  const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0, 0);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function formatAngkaDesimal(value: number, maxFractionDigits = 1): string {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFractionDigits,
  }).format(value);
}

export function formatBungkusDanSlop(totalBungkus: number): string {
  const rounded = Math.max(0, Math.round(totalBungkus));
  if (rounded >= SLOP_MULTIPLIER) {
    const slop = Math.floor(rounded / SLOP_MULTIPLIER);
    const sisaBks = rounded % SLOP_MULTIPLIER;
    if (sisaBks === 0) {
      return `${formatAngka(rounded)} bks (${formatAngka(slop)} slop)`;
    }
    return `${formatAngka(rounded)} bks (${formatAngka(slop)} slop + ${formatAngka(sisaBks)} bks)`;
  }
  return `${formatAngka(rounded)} bks`;
}

export type DailyCategoryScope = 'semua' | 'tanpa-kategori' | 'kategori-tertentu';

export interface DailyCategoryStat {
  key: string;
  label: string;
  isUntagged: boolean;
  totalTransaksi: number;
  totalUnit: number;
  totalBungkus: number;
  totalBatang: number;
  totalPlain: number;
  totalGram: number;
  unitLabel: string;
  totalOmset: number;
  totalModal: number;
  totalKeuntungan: number;
}

export interface DailyProductStat {
  key: string;
  barangId: string;
  namaBarang: string;
  tags: string[];
  totalTransaksi: number;
  totalUnit: number;
  totalBungkus: number;
  totalBatang: number;
  totalPlain: number;
  totalGram: number;
  unitLabel: string;
  totalOmset: number;
  totalModal: number;
  totalKeuntungan: number;
}

export interface DailySalesAggregate {
  dateStr: string;
  scopeLabel: string;
  totalTransaksi: number;
  totalUnit: number;
  totalGram: number;
  unitLabel: string;
  totalOmset: number;
  totalModal: number;
  totalKeuntungan: number;
  categoryBreakdown: DailyCategoryStat[];
  productBreakdown: DailyProductStat[];
  allDayTransaksi: number;
  allDayOmset: number;
  allDayKeuntungan: number;
  allDayUnit: number;
  allDayGram: number;
  allDayUnitLabel: string;
}

function buildCombinedUnitLabel(params: {
  totalUnit: number;
  totalBungkus: number;
  totalBatang: number;
  totalPlain: number;
  totalGram?: number;
}): string {
  const parts: string[] = [];
  if (params.totalPlain > 0) parts.push(`${formatAngka(params.totalPlain)} unit`);
  if (params.totalBungkus > 0) parts.push(`${formatAngka(params.totalBungkus)} bks`);
  if (params.totalBatang > 0) parts.push(`${formatAngka(params.totalBatang)} btg`);
  if (params.totalGram && params.totalGram > 0) parts.push(formatBeratGram(params.totalGram));
  if (parts.length > 0) {
    return parts.join(' + ');
  }
  return `${formatAngka(params.totalUnit)} unit`;
}

export function isProductRokok(item: Pick<BarangItem, 'tags' | 'eceranConfig'>): boolean {
  if (item.eceranConfig) return true;
  return item.tags.some((tag) => tag.toLowerCase().includes('rokok'));
}

export function hitungRingkasanHarian(params: {
  sales: PenjualanItem[];
  items: BarangItem[];
  dateStr: string;
  scope: DailyCategoryScope;
  selectedTags: string[];
}): DailySalesAggregate {
  const refDate = parseInputDateToLocalDate(params.dateStr);
  const itemById = new Map<string, BarangItem>(params.items.map((item) => [item.id, item]));
  const itemByName = new Map<string, BarangItem>(
    params.items.map((item) => [item.nama.trim().toLowerCase(), item])
  );

  const selectedTagKeys = new Set(params.selectedTags.map((t) => t.trim().toLowerCase()));

  const daySales = params.sales.filter((sale) => isSameLocalDate(sale.tanggal, refDate));

  let allDayTransaksi = 0;
  let allDayOmset = 0;
  let allDayKeuntungan = 0;
  let allDayUnit = 0;
  let allDayBks = 0;
  let allDayBtg = 0;
  let allDayPlain = 0;
  let allDayGram = 0;

  let filteredTransaksi = 0;
  let filteredOmset = 0;
  let filteredModal = 0;
  let filteredKeuntungan = 0;
  let filteredUnit = 0;
  let filteredBks = 0;
  let filteredBtg = 0;
  let filteredPlain = 0;
  let filteredGram = 0;

  const categoryMap = new Map<
    string,
    {
      key: string;
      label: string;
      isUntagged: boolean;
      totalTransaksi: number;
      totalUnit: number;
      totalBungkus: number;
      totalBatang: number;
      totalPlain: number;
      totalGram: number;
      totalOmset: number;
      totalModal: number;
      totalKeuntungan: number;
    }
  >();

  const productMap = new Map<
    string,
    {
      key: string;
      barangId: string;
      namaBarang: string;
      tags: string[];
      totalTransaksi: number;
      totalUnit: number;
      totalBungkus: number;
      totalBatang: number;
      totalPlain: number;
      totalGram: number;
      totalOmset: number;
      totalModal: number;
      totalKeuntungan: number;
    }
  >();

  for (const sale of daySales) {
    const matchedItem =
      itemById.get(sale.barangId) ?? itemByName.get(sale.namaBarang.trim().toLowerCase());
    const tags = matchedItem?.tags ?? [];
    const { meta } = decodeSaleCatatan(sale.catatan);
    const isWeight = Boolean(meta && isWeightUnit(meta.unit));
    const addGram = isWeight ? sale.jumlah : 0;
    const addUnit = isWeight ? 0 : sale.jumlah;
    const addBks = !isWeight && meta && meta.unit === 'bungkus' ? sale.jumlah : 0;
    const addBtg = !isWeight && meta && meta.unit === 'batang' ? sale.jumlah : 0;
    const addPlain = !meta ? sale.jumlah : 0;
    const modal = Math.round(sale.totalPenjualan - sale.totalKeuntungan);

    allDayTransaksi += 1;
    allDayOmset += sale.totalPenjualan;
    allDayKeuntungan += sale.totalKeuntungan;
    allDayUnit += addUnit;
    allDayBks += addBks;
    allDayBtg += addBtg;
    allDayPlain += addPlain;
    allDayGram += addGram;

    const categoryEntries =
      tags.length === 0
        ? [{ key: '__untagged__', label: 'Tanpa Kategori', isUntagged: true }]
        : tags.map((tag) => ({
            key: tag.toLowerCase(),
            label: tag,
            isUntagged: false,
          }));

    for (const cat of categoryEntries) {
      const existingCat = categoryMap.get(cat.key);
      if (existingCat) {
        existingCat.totalTransaksi += 1;
        existingCat.totalUnit += addUnit;
        existingCat.totalBungkus += addBks;
        existingCat.totalBatang += addBtg;
        existingCat.totalPlain += addPlain;
        existingCat.totalGram += addGram;
        existingCat.totalOmset += sale.totalPenjualan;
        existingCat.totalModal += modal;
        existingCat.totalKeuntungan += sale.totalKeuntungan;
      } else {
        categoryMap.set(cat.key, {
          key: cat.key,
          label: cat.label,
          isUntagged: cat.isUntagged,
          totalTransaksi: 1,
          totalUnit: addUnit,
          totalBungkus: addBks,
          totalBatang: addBtg,
          totalPlain: addPlain,
          totalGram: addGram,
          totalOmset: sale.totalPenjualan,
          totalModal: modal,
          totalKeuntungan: sale.totalKeuntungan,
        });
      }
    }

    let matchesScope = false;
    if (params.scope === 'semua') {
      matchesScope = true;
    } else if (params.scope === 'tanpa-kategori') {
      matchesScope = tags.length === 0;
    } else if (params.scope === 'kategori-tertentu') {
      if (selectedTagKeys.size > 0) {
        matchesScope = tags.some((tag) => selectedTagKeys.has(tag.toLowerCase()));
      }
    }

    if (!matchesScope) continue;

    filteredTransaksi += 1;
    filteredOmset += sale.totalPenjualan;
    filteredModal += modal;
    filteredKeuntungan += sale.totalKeuntungan;
    filteredUnit += addUnit;
    filteredBks += addBks;
    filteredBtg += addBtg;
    filteredPlain += addPlain;
    filteredGram += addGram;

    const prodKey = sale.barangId || sale.namaBarang.trim().toLowerCase();
    const existingProd = productMap.get(prodKey);
    if (existingProd) {
      existingProd.totalTransaksi += 1;
      existingProd.totalUnit += addUnit;
      existingProd.totalBungkus += addBks;
      existingProd.totalBatang += addBtg;
      existingProd.totalPlain += addPlain;
      existingProd.totalGram += addGram;
      existingProd.totalOmset += sale.totalPenjualan;
      existingProd.totalModal += modal;
      existingProd.totalKeuntungan += sale.totalKeuntungan;
    } else {
      productMap.set(prodKey, {
        key: prodKey,
        barangId: sale.barangId,
        namaBarang: sale.namaBarang,
        tags,
        totalTransaksi: 1,
        totalUnit: addUnit,
        totalBungkus: addBks,
        totalBatang: addBtg,
        totalPlain: addPlain,
        totalGram: addGram,
        totalOmset: sale.totalPenjualan,
        totalModal: modal,
        totalKeuntungan: sale.totalKeuntungan,
      });
    }
  }

  let scopeLabel = 'Seluruh Produk';
  if (params.scope === 'tanpa-kategori') {
    scopeLabel = 'Tanpa Kategori';
  } else if (params.scope === 'kategori-tertentu') {
    scopeLabel =
      params.selectedTags.length > 0
        ? `Kategori: ${params.selectedTags.join(', ')}`
        : 'Kategori Belum Dipilih';
  }

  const categoryBreakdown: DailyCategoryStat[] = Array.from(categoryMap.values())
    .map((row) => ({
      ...row,
      unitLabel: buildCombinedUnitLabel({
        totalUnit: row.totalUnit,
        totalBungkus: row.totalBungkus,
        totalBatang: row.totalBatang,
        totalPlain: row.totalPlain,
        totalGram: row.totalGram,
      }),
    }))
    .sort((a, b) => {
      if (a.isUntagged !== b.isUntagged) return a.isUntagged ? 1 : -1;
      return b.totalOmset - a.totalOmset || a.label.localeCompare(b.label, 'id-ID');
    });

  const productBreakdown: DailyProductStat[] = Array.from(productMap.values())
    .map((row) => ({
      ...row,
      unitLabel: buildCombinedUnitLabel({
        totalUnit: row.totalUnit,
        totalBungkus: row.totalBungkus,
        totalBatang: row.totalBatang,
        totalPlain: row.totalPlain,
        totalGram: row.totalGram,
      }),
    }))
    .sort((a, b) => b.totalOmset - a.totalOmset || b.totalUnit - a.totalUnit);

  return {
    dateStr: params.dateStr,
    scopeLabel,
    totalTransaksi: filteredTransaksi,
    totalUnit: filteredUnit,
    totalGram: filteredGram,
    unitLabel: buildCombinedUnitLabel({
      totalUnit: filteredUnit,
      totalBungkus: filteredBks,
      totalBatang: filteredBtg,
      totalPlain: filteredPlain,
      totalGram: filteredGram,
    }),
    totalOmset: filteredOmset,
    totalModal: filteredModal,
    totalKeuntungan: filteredKeuntungan,
    categoryBreakdown,
    productBreakdown,
    allDayTransaksi,
    allDayOmset,
    allDayKeuntungan,
    allDayUnit,
    allDayGram,
    allDayUnitLabel: buildCombinedUnitLabel({
      totalUnit: allDayUnit,
      totalBungkus: allDayBks,
      totalBatang: allDayBtg,
      totalPlain: allDayPlain,
      totalGram: allDayGram,
    }),
  };
}

export type RestockUrgencyStatus = 'habis' | 'kritis' | 'pantau' | 'aman';

export interface RokokAnalysisItem {
  barangId: string;
  nama: string;
  tags: string[];
  hasEceran: boolean;
  isiPerBungkus: number | null;
  stokDisplay: string;
  effectiveStokBks: number;
  batasAlert: number;
  terjualHariIniBksEq: number;
  terjualHariIniLabel: string;
  terjualPeriodeBksEq: number;
  terjualPeriodeLabel: string;
  avgHarianBks: number;
  totalOmsetPeriode: number;
  totalKeuntunganPeriode: number;
  totalTransaksiPeriode: number;
  estimasiHariHabis: number | null;
  statusRestock: RestockUrgencyStatus;
  rekomendasiBeliBks: number;
  rekomendasiLabel: string;
}

export interface RokokAnalysisResult {
  totalRokokProducts: number;
  windowDays: number;
  bestSellers: RokokAnalysisItem[];
  restockRecommendations: RokokAnalysisItem[];
  allRokokItems: RokokAnalysisItem[];
}

export function hitungAnalisisRokok(params: {
  items: BarangItem[];
  sales: PenjualanItem[];
  dateStr: string;
  windowDays: number;
  lowStockThreshold: number;
}): RokokAnalysisResult {
  const safeWindowDays = Math.max(1, Math.round(params.windowDays));
  const endDate = parseInputDateToLocalDate(params.dateStr);
  const endTimestamp = new Date(
    endDate.getFullYear(),
    endDate.getMonth(),
    endDate.getDate(),
    23,
    59,
    59,
    999
  ).getTime();
  const startDate = new Date(
    endDate.getFullYear(),
    endDate.getMonth(),
    endDate.getDate() - (safeWindowDays - 1),
    0,
    0,
    0,
    0
  );
  const startTimestamp = startDate.getTime();

  const rokokItems = params.items.filter((item) => isProductRokok(item));
  const rokokById = new Map<string, BarangItem>(rokokItems.map((item) => [item.id, item]));
  const rokokByName = new Map<string, BarangItem>(
    rokokItems.map((item) => [item.nama.trim().toLowerCase(), item])
  );

  interface SalesAccumulator {
    todayBksEq: number;
    todayBks: number;
    todayBtg: number;
    todayPlain: number;
    periodBksEq: number;
    periodBks: number;
    periodBtg: number;
    periodPlain: number;
    periodOmset: number;
    periodKeuntungan: number;
    periodTransaksi: number;
  }

  const accMap = new Map<string, SalesAccumulator>();
  for (const item of rokokItems) {
    accMap.set(item.id, {
      todayBksEq: 0,
      todayBks: 0,
      todayBtg: 0,
      todayPlain: 0,
      periodBksEq: 0,
      periodBks: 0,
      periodBtg: 0,
      periodPlain: 0,
      periodOmset: 0,
      periodKeuntungan: 0,
      periodTransaksi: 0,
    });
  }

  for (const sale of params.sales) {
    const matched =
      rokokById.get(sale.barangId) ?? rokokByName.get(sale.namaBarang.trim().toLowerCase());
    if (!matched) continue;

    const saleTime = parseFlexibleLocalDate(sale.tanggal).getTime();
    if (Number.isNaN(saleTime)) continue;

    const acc = accMap.get(matched.id);
    if (!acc) continue;

    const { meta } = decodeSaleCatatan(sale.catatan);
    const isi =
      meta?.isiPerBungkus ?? matched.eceranConfig?.isiPerBungkus ?? null;

    let bksEq = sale.jumlah;
    let addBks = 0;
    let addBtg = 0;
    let addPlain = 0;

    if (meta?.unit === 'batang' && isi && isi > 0) {
      bksEq = sale.jumlah / isi;
      addBtg = sale.jumlah;
    } else if (meta?.unit === 'bungkus' || matched.eceranConfig) {
      bksEq = sale.jumlah;
      addBks = sale.jumlah;
    } else {
      bksEq = sale.jumlah;
      addPlain = sale.jumlah;
    }

    if (isSameLocalDate(sale.tanggal, endDate)) {
      acc.todayBksEq += bksEq;
      acc.todayBks += addBks;
      acc.todayBtg += addBtg;
      acc.todayPlain += addPlain;
    }

    if (saleTime >= startTimestamp && saleTime <= endTimestamp) {
      acc.periodBksEq += bksEq;
      acc.periodBks += addBks;
      acc.periodBtg += addBtg;
      acc.periodPlain += addPlain;
      acc.periodOmset += sale.totalPenjualan;
      acc.periodKeuntungan += sale.totalKeuntungan;
      acc.periodTransaksi += 1;
    }
  }

  const allRokokItems: RokokAnalysisItem[] = rokokItems.map((item) => {
    const acc = accMap.get(item.id)!;
    const effectiveStokBks = getEffectiveStokBungkus(item);
    const totalBatang = getTotalBatang(item);
    const batasAlert = getEffectiveLowStockThreshold(item.batasAlert, params.lowStockThreshold);
    const avgHarianBks = acc.periodBksEq / safeWindowDays;
    const estimasiHariHabis = avgHarianBks > 0 ? effectiveStokBks / avgHarianBks : null;

    let statusRestock: RestockUrgencyStatus = 'aman';
    if (totalBatang <= 0) {
      statusRestock = 'habis';
    } else if (
      (estimasiHariHabis !== null && estimasiHariHabis <= 2) ||
      (effectiveStokBks <= batasAlert && avgHarianBks > 0)
    ) {
      statusRestock = 'kritis';
    } else if (
      (estimasiHariHabis !== null && estimasiHariHabis <= 5) ||
      effectiveStokBks <= batasAlert
    ) {
      statusRestock = 'pantau';
    }

    const targetStockBks =
      avgHarianBks > 0
        ? Math.max(batasAlert + 2, Math.ceil(avgHarianBks * 7))
        : batasAlert + 3;

    const rekomendasiBeliBks =
      statusRestock === 'aman'
        ? 0
        : Math.max(1, Math.ceil(targetStockBks - effectiveStokBks));

    const formatRokokQtyText = (bks: number, btg: number, plain: number, totalEq: number) => {
      if (totalEq <= 0) return '0 bks';
      const isi = item.eceranConfig?.isiPerBungkus ?? null;
      const parts: string[] = [];
      if (bks > 0) parts.push(`${formatAngka(bks)} bks`);
      if (btg > 0) {
        if (isi && btg >= isi) {
          const eqBks = Math.floor(btg / isi);
          const remBtg = btg % isi;
          parts.push(
            remBtg === 0
              ? `${formatAngka(btg)} btg (${formatAngka(eqBks)} bks)`
              : `${formatAngka(btg)} btg (${formatAngka(eqBks)} bks + ${formatAngka(remBtg)} btg)`
          );
        } else {
          parts.push(`${formatAngka(btg)} btg`);
        }
      }
      if (plain > 0) parts.push(`${formatAngka(plain)} bks`);
      return parts.join(' + ') || `${formatAngkaDesimal(totalEq)} bks`;
    };

    return {
      barangId: item.id,
      nama: item.nama,
      tags: item.tags,
      hasEceran: Boolean(item.eceranConfig),
      isiPerBungkus: item.eceranConfig?.isiPerBungkus ?? null,
      stokDisplay: item.eceranConfig
        ? formatStokRokokDisplay(item)
        : `${formatAngka(item.stok)} bks`,
      effectiveStokBks,
      batasAlert,
      terjualHariIniBksEq: acc.todayBksEq,
      terjualHariIniLabel: formatRokokQtyText(
        acc.todayBks,
        acc.todayBtg,
        acc.todayPlain,
        acc.todayBksEq
      ),
      terjualPeriodeBksEq: acc.periodBksEq,
      terjualPeriodeLabel: formatRokokQtyText(
        acc.periodBks,
        acc.periodBtg,
        acc.periodPlain,
        acc.periodBksEq
      ),
      avgHarianBks,
      totalOmsetPeriode: acc.periodOmset,
      totalKeuntunganPeriode: acc.periodKeuntungan,
      totalTransaksiPeriode: acc.periodTransaksi,
      estimasiHariHabis,
      statusRestock,
      rekomendasiBeliBks,
      rekomendasiLabel:
        rekomendasiBeliBks > 0 ? formatBungkusDanSlop(rekomendasiBeliBks) : '-',
    };
  });

  const bestSellers = [...allRokokItems]
    .filter((r) => r.terjualPeriodeBksEq > 0)
    .sort(
      (a, b) =>
        b.terjualPeriodeBksEq - a.terjualPeriodeBksEq ||
        b.totalKeuntunganPeriode - a.totalKeuntunganPeriode ||
        a.nama.localeCompare(b.nama, 'id-ID')
    );

  const urgencyWeight: Record<RestockUrgencyStatus, number> = {
    habis: 0,
    kritis: 1,
    pantau: 2,
    aman: 3,
  };

  const restockRecommendations = [...allRokokItems]
    .filter((r) => r.statusRestock !== 'aman')
    .sort((a, b) => {
      const weightDiff = urgencyWeight[a.statusRestock] - urgencyWeight[b.statusRestock];
      if (weightDiff !== 0) return weightDiff;
      if (a.estimasiHariHabis !== null && b.estimasiHariHabis !== null) {
        const dayDiff = a.estimasiHariHabis - b.estimasiHariHabis;
        if (Math.abs(dayDiff) > 0.01) return dayDiff;
      } else if (a.estimasiHariHabis !== null) {
        return -1;
      } else if (b.estimasiHariHabis !== null) {
        return 1;
      }
      return b.avgHarianBks - a.avgHarianBks || a.effectiveStokBks - b.effectiveStokBks;
    });

  return {
    totalRokokProducts: rokokItems.length,
    windowDays: safeWindowDays,
    bestSellers,
    restockRecommendations,
    allRokokItems,
  };
}

export interface RingkasanSusutPeriode {
  totalCatatan: number;
  totalGram: number;
  totalKerugian: number;
  items: SusutStokItem[];
}

export function hitungRingkasanSusutHarian(
  susutLogs: SusutStokItem[],
  dateStr: string
): RingkasanSusutPeriode {
  const refDate = parseInputDateToLocalDate(dateStr);
  const filtered = susutLogs.filter((log) => isSameLocalDate(log.tanggal, refDate));
  return {
    totalCatatan: filtered.length,
    totalGram: filtered.reduce((sum, log) => sum + log.beratGram, 0),
    totalKerugian: filtered.reduce((sum, log) => sum + log.estimasiKerugian, 0),
    items: filtered,
  };
}

export function hitungRingkasanSusutBulanan(
  susutLogs: SusutStokItem[],
  monthKey: string
): RingkasanSusutPeriode {
  const filtered = susutLogs.filter((log) => getMonthKeyFromIso(log.tanggal) === monthKey);
  return {
    totalCatatan: filtered.length,
    totalGram: filtered.reduce((sum, log) => sum + log.beratGram, 0),
    totalKerugian: filtered.reduce((sum, log) => sum + log.estimasiKerugian, 0),
    items: filtered,
  };
}

export interface DailySummaryCopyOptions {
  includeKeuntungan: boolean;
  includeOmset: boolean;
  includeUnitTerjual: boolean;
  includeModal: boolean;
  includeTransaksi: boolean;
  includeRincianKategori: boolean;
  includeRincianProduk: boolean;
  includeSusutIkan?: boolean;
  includeBestSellerRokok: boolean;
  includeRekomendasiRestock: boolean;
}

export function formatDailySummaryText(params: {
  aggregate: DailySalesAggregate;
  rokokAnalysis: RokokAnalysisResult;
  susutSummary?: RingkasanSusutPeriode;
  options: DailySummaryCopyOptions;
}): string {
  const { aggregate, rokokAnalysis, susutSummary, options } = params;
  const lines: string[] = [];

  lines.push(`*RINGKASAN PENJUALAN HARIAN*`);
  lines.push(`Tanggal: ${formatTanggalLengkap(aggregate.dateStr)}`);
  lines.push(`Cakupan: ${aggregate.scopeLabel}`);
  lines.push('');

  const metricLines: string[] = [];
  if (options.includeKeuntungan) {
    metricLines.push(`Total Keuntungan: ${formatRupiah(aggregate.totalKeuntungan)}`);
  }
  if (options.includeOmset) {
    metricLines.push(`Total Omset: ${formatRupiah(aggregate.totalOmset)}`);
  }
  if (options.includeModal) {
    metricLines.push(`Total Modal Terjual: ${formatRupiah(aggregate.totalModal)}`);
  }
  if (options.includeUnitTerjual) {
    metricLines.push(`Total Terjual: ${aggregate.unitLabel}`);
  }
  if (options.includeTransaksi) {
    metricLines.push(`Jumlah Transaksi: ${formatAngka(aggregate.totalTransaksi)}`);
  }

  if (metricLines.length > 0) {
    lines.push(...metricLines);
  }

  if (options.includeSusutIkan && susutSummary && susutSummary.totalCatatan > 0) {
    lines.push('');
    lines.push('*Ikan Mati / Susut Stok:*');
    lines.push(
      `Total Susut: ${formatBeratGram(susutSummary.totalGram)} (${formatAngka(susutSummary.totalCatatan)} catatan) | Kerugian Modal: ${formatRupiah(susutSummary.totalKerugian)}`
    );
    for (const s of susutSummary.items.slice(0, 10)) {
      lines.push(
        `- ${s.namaBarang}: ${formatBeratGram(s.beratGram)} (${formatJenisSusutLabel(s.jenisSusut)}) · Rugi ${formatRupiah(s.estimasiKerugian)}`
      );
    }
  }

  if (options.includeRincianKategori && aggregate.categoryBreakdown.length > 0) {
    lines.push('');
    lines.push('*Rincian Per Kategori:*');
    for (const cat of aggregate.categoryBreakdown) {
      lines.push(
        `- ${cat.label}: ${cat.unitLabel} | Omset ${formatRupiah(cat.totalOmset)} | Untung ${formatRupiah(cat.totalKeuntungan)}`
      );
    }
  }

  if (options.includeRincianProduk && aggregate.productBreakdown.length > 0) {
    lines.push('');
    lines.push('*Rincian Barang Terjual:*');
    for (const prod of aggregate.productBreakdown) {
      lines.push(
        `- ${prod.namaBarang}: ${prod.unitLabel} | Omset ${formatRupiah(prod.totalOmset)}`
      );
    }
  }

  if (options.includeBestSellerRokok && rokokAnalysis.bestSellers.length > 0) {
    lines.push('');
    lines.push(`*Rokok Best Seller (${rokokAnalysis.windowDays} hari terakhir):*`);
    rokokAnalysis.bestSellers.slice(0, 5).forEach((rokok, idx) => {
      lines.push(
        `${idx + 1}. ${rokok.nama} — ${rokok.terjualPeriodeLabel} (${formatAngkaDesimal(rokok.avgHarianBks)} bks/hari · sisa ${rokok.stokDisplay})`
      );
    });
  }

  if (options.includeRekomendasiRestock && rokokAnalysis.restockRecommendations.length > 0) {
    lines.push('');
    lines.push('*Rekomendasi Restock Rokok:*');
    rokokAnalysis.restockRecommendations.slice(0, 10).forEach((rokok) => {
      const statusText =
        rokok.statusRestock === 'habis'
          ? 'HABIS'
          : rokok.estimasiHariHabis !== null
            ? `sisa ~${formatAngkaDesimal(rokok.estimasiHariHabis)} hari`
            : 'stok menipis';
      lines.push(
        `- ${rokok.nama}: Sisa ${rokok.stokDisplay} (${statusText}) -> Saran beli ${rokok.rekomendasiLabel}`
      );
    });
  }

  return lines.join('\n').trim();
}

export function formatRestockRokokCopyText(rokokAnalysis: RokokAnalysisResult): string {
  const lines: string[] = [];
  lines.push(`*REKOMENDASI RESTOCK ROKOK*`);
  lines.push(`Acuan kecepatan jual: ${rokokAnalysis.windowDays} hari terakhir`);
  lines.push('');

  if (rokokAnalysis.restockRecommendations.length === 0) {
    lines.push('Semua stok rokok saat ini dalam kondisi aman.');
    return lines.join('\n');
  }

  rokokAnalysis.restockRecommendations.forEach((rokok, idx) => {
    const statusLabel =
      rokok.statusRestock === 'habis'
        ? 'HABIS'
        : rokok.statusRestock === 'kritis'
          ? 'KRITIS'
          : 'PERLU RESTOCK';
    const estimasiText =
      rokok.statusRestock === 'habis'
        ? 'Stok kosong'
        : rokok.estimasiHariHabis !== null
          ? `~${formatAngkaDesimal(rokok.estimasiHariHabis)} hari lagi`
          : 'Di bawah batas alert';

    lines.push(
      `${idx + 1}. ${rokok.nama} [${statusLabel}]`
    );
    lines.push(
      `   Sisa: ${rokok.stokDisplay} | Laku: ${formatAngkaDesimal(rokok.avgHarianBks)} bks/hari (${estimasiText})`
    );
    lines.push(`   Saran Belanja: ${rokok.rekomendasiLabel}`);
  });

  return lines.join('\n').trim();
}

export type StokOpnameCakupanMode = 'semua' | 'tag' | 'pilihan';
export type StokOpnameItemJenis = 'unit' | 'eceran' | 'timbang';
export type StokOpnameItemStatus = 'cocok' | 'lebih' | 'kurang';

export interface StokOpnameHeader {
  id: string;
  cakupanMode: StokOpnameCakupanMode;
  cakupanLabel: string;
  catatan: string;
  totalProdukDicek: number;
  totalCocok: number;
  totalSelisihLebih: number;
  totalSelisihKurang: number;
  totalNilaiSelisih: number;
  tanggal: string;
  createdAtIso: string;
}

export interface StokOpnameItem {
  id: string;
  opnameId: string;
  barangId: string;
  namaBarang: string;
  jenisSatuan: StokOpnameItemJenis;
  hargaModal: number;
  isiPerBungkus: number;
  stokSistem: number;
  sisaBatangSistem: number;
  stokFisik: number;
  sisaBatangFisik: number;
  selisihSatuanDasar: number;
  nilaiSelisihModal: number;
  status: StokOpnameItemStatus;
  createdAtIso: string;
}

export interface StokOpnameEntryInput {
  barangId: string;
  stokFisik: number;
  sisaBatangFisik?: number;
}

export interface StokOpnameItemPreview {
  barangId: string;
  namaBarang: string;
  jenisSatuan: StokOpnameItemJenis;
  hargaModal: number;
  isiPerBungkus: number;
  stokSistem: number;
  sisaBatangSistem: number;
  stokFisik: number;
  sisaBatangFisik: number;
  selisihSatuanDasar: number;
  nilaiSelisihModal: number;
  status: StokOpnameItemStatus;
}

export interface CreateStokOpnamePayload {
  cakupanMode: StokOpnameCakupanMode;
  cakupanLabel: string;
  catatan: string;
  tanggal: string;
  entries: StokOpnameEntryInput[];
}

export function getStokOpnameItemJenis(item: BarangItem): StokOpnameItemJenis {
  if (item.timbangConfig) return 'timbang';
  if (item.eceranConfig) return 'eceran';
  return 'unit';
}

export function hitungPreviewOpnameItem(
  item: BarangItem,
  rawStokFisik: number,
  rawSisaBatangFisik = 0
): StokOpnameItemPreview {
  const jenisSatuan = getStokOpnameItemJenis(item);
  const stokSistem = Math.max(0, Math.round(item.stok));

  if (jenisSatuan === 'timbang') {
    const stokFisik = Math.max(0, Math.round(rawStokFisik));
    const selisihSatuanDasar = stokFisik - stokSistem;
    const nilaiSelisihModal = Math.round(
      (selisihSatuanDasar / TIMBANG_GRAM_PER_KG) * item.hargaModal
    );
    const status: StokOpnameItemStatus =
      selisihSatuanDasar === 0 ? 'cocok' : selisihSatuanDasar > 0 ? 'lebih' : 'kurang';
    return {
      barangId: item.id,
      namaBarang: item.nama,
      jenisSatuan,
      hargaModal: item.hargaModal,
      isiPerBungkus: 0,
      stokSistem,
      sisaBatangSistem: 0,
      stokFisik,
      sisaBatangFisik: 0,
      selisihSatuanDasar,
      nilaiSelisihModal,
      status,
    };
  }

  if (jenisSatuan === 'eceran' && item.eceranConfig) {
    const isiPerBungkus = item.eceranConfig.isiPerBungkus;
    const sisaBatangSistem = item.eceranConfig.sisaBatang;
    const totalBatangSistem = stokSistem * isiPerBungkus + sisaBatangSistem;

    const cleanBungkusFisik = Math.max(0, Math.round(rawStokFisik));
    const cleanSisaRaw = Math.max(0, Math.round(rawSisaBatangFisik));
    const extraBungkus = Math.floor(cleanSisaRaw / isiPerBungkus);
    const stokFisik = cleanBungkusFisik + extraBungkus;
    const sisaBatangFisik = cleanSisaRaw % isiPerBungkus;

    const totalBatangFisik = stokFisik * isiPerBungkus + sisaBatangFisik;
    const selisihSatuanDasar = totalBatangFisik - totalBatangSistem;
    const nilaiSelisihModal = Math.round(
      (selisihSatuanDasar / isiPerBungkus) * item.hargaModal
    );
    const status: StokOpnameItemStatus =
      selisihSatuanDasar === 0 ? 'cocok' : selisihSatuanDasar > 0 ? 'lebih' : 'kurang';
    return {
      barangId: item.id,
      namaBarang: item.nama,
      jenisSatuan,
      hargaModal: item.hargaModal,
      isiPerBungkus,
      stokSistem,
      sisaBatangSistem,
      stokFisik,
      sisaBatangFisik,
      selisihSatuanDasar,
      nilaiSelisihModal,
      status,
    };
  }

  const stokFisik = Math.max(0, Math.round(rawStokFisik));
  const selisihSatuanDasar = stokFisik - stokSistem;
  const nilaiSelisihModal = Math.round(selisihSatuanDasar * item.hargaModal);
  const status: StokOpnameItemStatus =
    selisihSatuanDasar === 0 ? 'cocok' : selisihSatuanDasar > 0 ? 'lebih' : 'kurang';
  return {
    barangId: item.id,
    namaBarang: item.nama,
    jenisSatuan: 'unit',
    hargaModal: item.hargaModal,
    isiPerBungkus: 0,
    stokSistem,
    sisaBatangSistem: 0,
    stokFisik,
    sisaBatangFisik: 0,
    selisihSatuanDasar,
    nilaiSelisihModal,
    status,
  };
}

export function formatOpnameStockCountLabel(params: {
  jenisSatuan: StokOpnameItemJenis;
  stok: number;
  sisaBatang?: number;
}): string {
  const { jenisSatuan, stok, sisaBatang = 0 } = params;
  if (jenisSatuan === 'timbang') {
    return formatBeratGram(stok);
  }
  if (jenisSatuan === 'eceran') {
    if (sisaBatang > 0) {
      return `${formatAngka(stok)} bks + ${formatAngka(sisaBatang)} btg`;
    }
    return `${formatAngka(stok)} bks`;
  }
  return `${formatAngka(stok)} unit`;
}

export function formatSelisihOpnameLabel(params: {
  jenisSatuan: StokOpnameItemJenis;
  selisihSatuanDasar: number;
  isiPerBungkus?: number;
}): string {
  const { jenisSatuan, selisihSatuanDasar, isiPerBungkus = 0 } = params;
  if (selisihSatuanDasar === 0) return 'Cocok (0)';
  const sign = selisihSatuanDasar > 0 ? '+' : '-';
  const abs = Math.abs(selisihSatuanDasar);

  if (jenisSatuan === 'timbang') {
    return `${sign}${formatBeratGram(abs)}`;
  }

  if (jenisSatuan === 'eceran' && isiPerBungkus > 0) {
    const bks = Math.floor(abs / isiPerBungkus);
    const btg = abs % isiPerBungkus;
    if (bks > 0 && btg > 0) {
      return `${sign}${formatAngka(bks)} bks ${formatAngka(btg)} btg`;
    }
    if (bks > 0) {
      return `${sign}${formatAngka(bks)} bks`;
    }
    return `${sign}${formatAngka(btg)} btg`;
  }

  return `${sign}${formatAngka(abs)} unit`;
}

export function formatStokOpnameCopyText(
  header: StokOpnameHeader,
  items: StokOpnameItem[]
): string {
  const lines: string[] = [];
  lines.push('*HASIL CEK STOK (STOCK OPNAME)*');
  lines.push(`Tanggal: ${formatTanggalJam(header.tanggal || header.createdAtIso)}`);
  lines.push(`Cakupan: ${header.cakupanLabel}`);
  if (header.catatan) {
    lines.push(`Catatan: ${header.catatan}`);
  }
  lines.push('');
  lines.push(
    `Dicek: ${formatAngka(header.totalProdukDicek)} produk | Cocok: ${formatAngka(header.totalCocok)} | Lebih: ${formatAngka(header.totalSelisihLebih)} | Kurang: ${formatAngka(header.totalSelisihKurang)}`
  );
  const nilaiSign = header.totalNilaiSelisih > 0 ? '+' : header.totalNilaiSelisih < 0 ? '-' : '';
  lines.push(
    `Total Nilai Selisih Modal: ${nilaiSign}${formatRupiah(Math.abs(header.totalNilaiSelisih))}`
  );

  const selisihItems = items.filter((item) => item.status !== 'cocok');
  if (selisihItems.length > 0) {
    lines.push('');
    lines.push('*Daftar Barang Selisih:*');
    for (const item of selisihItems) {
      const sisLabel = formatOpnameStockCountLabel({
        jenisSatuan: item.jenisSatuan,
        stok: item.stokSistem,
        sisaBatang: item.sisaBatangSistem,
      });
      const fisLabel = formatOpnameStockCountLabel({
        jenisSatuan: item.jenisSatuan,
        stok: item.stokFisik,
        sisaBatang: item.sisaBatangFisik,
      });
      const diffLabel = formatSelisihOpnameLabel({
        jenisSatuan: item.jenisSatuan,
        selisihSatuanDasar: item.selisihSatuanDasar,
        isiPerBungkus: item.isiPerBungkus,
      });
      const valSign = item.nilaiSelisihModal > 0 ? '+' : item.nilaiSelisihModal < 0 ? '-' : '';
      lines.push(
        `- ${item.namaBarang}: Sistem ${sisLabel} -> Fisik ${fisLabel} (${diffLabel} · ${valSign}${formatRupiah(Math.abs(item.nilaiSelisihModal))})`
      );
    }
  } else {
    lines.push('');
    lines.push('Semua produk yang dicek sesuai dengan stok sistem.');
  }

  return lines.join('\n').trim();
}

export type BarangCopyRangeDays = 7 | 14 | 21 | 30;

export const BARANG_COPY_RANGE_OPTIONS: Array<{
  days: BarangCopyRangeDays;
  label: string;
  shortLabel: string;
}> = [
  { days: 7, label: '1 minggu (7 hari)', shortLabel: '7 hari' },
  { days: 14, label: '2 minggu (14 hari)', shortLabel: '14 hari' },
  { days: 21, label: '3 minggu (21 hari)', shortLabel: '21 hari' },
  { days: 30, label: '1 bulan (30 hari)', shortLabel: '30 hari' },
];

export interface BarangCopyOptions {
  includeNama: boolean;
  includeSisaStok: boolean;
  includeTerjual: boolean;
  rangeDays: BarangCopyRangeDays;
}

export function hitungTerjualProdukPerRentang(params: {
  items: BarangItem[];
  sales: PenjualanItem[];
  rangeDays: BarangCopyRangeDays;
  now?: Date;
}): Map<string, string> {
  const refNow = params.now ?? new Date();
  const safeDays = Math.max(1, Math.round(params.rangeDays));
  const endTimestamp = new Date(
    refNow.getFullYear(),
    refNow.getMonth(),
    refNow.getDate(),
    23,
    59,
    59,
    999
  ).getTime();
  const startTimestamp = new Date(
    refNow.getFullYear(),
    refNow.getMonth(),
    refNow.getDate() - (safeDays - 1),
    0,
    0,
    0,
    0
  ).getTime();

  const itemById = new Map<string, BarangItem>(params.items.map((item) => [item.id, item]));
  const itemByName = new Map<string, BarangItem>(
    params.items.map((item) => [item.nama.trim().toLowerCase(), item])
  );

  const accMap = new Map<
    string,
    { totalUnit: number; totalBatang: number; totalGram: number }
  >();
  for (const item of params.items) {
    accMap.set(item.id, { totalUnit: 0, totalBatang: 0, totalGram: 0 });
  }

  for (const sale of params.sales) {
    const saleTime = parseFlexibleLocalDate(sale.tanggal).getTime();
    if (Number.isNaN(saleTime) || saleTime < startTimestamp || saleTime > endTimestamp) {
      continue;
    }

    const matched =
      itemById.get(sale.barangId) ?? itemByName.get(sale.namaBarang.trim().toLowerCase());
    if (!matched) continue;

    const acc = accMap.get(matched.id);
    if (!acc) continue;

    const { meta } = decodeSaleCatatan(sale.catatan);

    if (matched.timbangConfig) {
      const gram =
        meta && isWeightUnit(meta.unit) && meta.qtyInput
          ? toGramFromWeightUnit(meta.qtyInput, meta.unit)
          : sale.jumlah;
      acc.totalGram += Math.max(0, Math.round(gram));
      continue;
    }

    if (matched.eceranConfig) {
      const isi = meta?.isiPerBungkus ?? matched.eceranConfig.isiPerBungkus;
      if (meta?.unit === 'batang') {
        acc.totalBatang += Math.max(0, Math.round(sale.jumlah));
      } else {
        acc.totalBatang += Math.max(0, Math.round(sale.jumlah)) * isi;
      }
      continue;
    }

    acc.totalUnit += Math.max(0, Math.round(sale.jumlah));
  }

  const result = new Map<string, string>();
  for (const item of params.items) {
    const acc = accMap.get(item.id) ?? { totalUnit: 0, totalBatang: 0, totalGram: 0 };
    if (item.timbangConfig) {
      result.set(item.id, acc.totalGram > 0 ? formatBeratGram(acc.totalGram) : '0 g');
    } else if (item.eceranConfig) {
      const isi = item.eceranConfig.isiPerBungkus;
      const bks = Math.floor(acc.totalBatang / isi);
      const btg = acc.totalBatang % isi;
      if (bks > 0 && btg > 0) {
        result.set(item.id, `${formatAngka(bks)} bks + ${formatAngka(btg)} btg`);
      } else if (bks > 0) {
        result.set(item.id, `${formatAngka(bks)} bks`);
      } else if (btg > 0) {
        result.set(item.id, `${formatAngka(btg)} btg`);
      } else {
        result.set(item.id, '0 bks');
      }
    } else {
      result.set(item.id, `${formatAngka(acc.totalUnit)} unit`);
    }
  }

  return result;
}

export function formatSelectedBarangCopyText(params: {
  selectedItems: BarangItem[];
  terjualMap: Map<string, string>;
  options: BarangCopyOptions;
}): string {
  const { selectedItems, terjualMap, options } = params;
  if (!options.includeNama && !options.includeSisaStok && !options.includeTerjual) {
    return '';
  }

  const lines = selectedItems
    .map((item) => {
      const parts: string[] = [];
      if (options.includeNama) {
        parts.push(item.nama);
      }
      if (options.includeSisaStok) {
        parts.push(`Sisa Stok: ${formatStokRokokDisplay(item)}`);
      }
      if (options.includeTerjual) {
        const defaultZero = item.timbangConfig
          ? '0 g'
          : item.eceranConfig
            ? '0 bks'
            : '0 unit';
        const terjualLabel = terjualMap.get(item.id) ?? defaultZero;
        parts.push(`Terjual (${options.rangeDays} hari): ${terjualLabel}`);
      }
      return parts.join(' | ');
    })
    .filter((line) => line.length > 0);

  return lines.join('\n');
}

