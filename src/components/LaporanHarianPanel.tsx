import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  RotateCcw,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarangItem,
  DEFAULT_LOW_STOCK_THRESHOLD,
  DailyCategoryScope,
  DailySummaryCopyOptions,
  PenjualanItem,
  RestockUrgencyStatus,
  SusutStokItem,
  collectAvailableTags,
  decodeSaleCatatan,
  formatAngka,
  formatAngkaDesimal,
  formatBeratGram,
  formatDailySummaryText,
  formatJenisSusutLabel,
  formatRestockRokokCopyText,
  formatRupiah,
  formatSaleQtyDisplay,
  formatTanggalJam,
  formatTanggalLengkap,
  getTodayInputDateString,
  hitungAnalisisRokok,
  hitungRingkasanHarian,
  hitungRingkasanSusutHarian,
  isSameLocalDate,
  parseFlexibleLocalDate,
  parseInputDateToLocalDate,
} from '../types/inventory';

interface LaporanHarianPanelProps {
  items: BarangItem[];
  sales: PenjualanItem[];
  susutLogs?: SusutStokItem[];
  lowStockThreshold?: number;
  onNavigateToKasir: () => void;
}

const PREFS_STORAGE_KEY = 'stokbarang_laporan_harian_prefs_v1';

const DEFAULT_COPY_OPTIONS: DailySummaryCopyOptions = {
  includeKeuntungan: true,
  includeOmset: true,
  includeUnitTerjual: true,
  includeModal: false,
  includeTransaksi: true,
  includeRincianKategori: true,
  includeRincianProduk: false,
  includeSusutIkan: true,
  includeBestSellerRokok: true,
  includeRekomendasiRestock: true,
};

interface StoredDailyPrefs {
  scope?: DailyCategoryScope;
  selectedTags?: string[];
  options?: Partial<DailySummaryCopyOptions>;
  windowDays?: number;
}

function loadStoredPrefs(): StoredDailyPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as StoredDailyPrefs;
  } catch {
    return {};
  }
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback to textarea copy below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function shiftInputDate(dateStr: string, deltaDays: number): string {
  const base = parseInputDateToLocalDate(dateStr);
  base.setDate(base.getDate() + deltaDays);
  return getTodayInputDateString(base);
}

function getRestockStatusDisplay(status: RestockUrgencyStatus): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'habis':
      return { label: 'Habis · Beli Segera', textClass: 'text-red-700 font-semibold' };
    case 'kritis':
      return { label: 'Kritis · <= 2 Hari', textClass: 'text-red-600 font-semibold' };
    case 'pantau':
      return { label: 'Perlu Restock', textClass: 'text-amber-700 font-semibold' };
    default:
      return { label: 'Stok Aman', textClass: 'text-emerald-700 font-medium' };
  }
}

export function LaporanHarianPanel({
  items,
  sales,
  susutLogs = [],
  lowStockThreshold = DEFAULT_LOW_STOCK_THRESHOLD,
  onNavigateToKasir,
}: LaporanHarianPanelProps) {
  const initialPrefs = useMemo(() => loadStoredPrefs(), []);

  const [scope, setScope] = useState<DailyCategoryScope>(() =>
    initialPrefs.scope === 'tanpa-kategori' || initialPrefs.scope === 'kategori-tertentu'
      ? initialPrefs.scope
      : 'semua'
  );
  const [selectedTags, setSelectedTags] = useState<string[]>(() =>
    Array.isArray(initialPrefs.selectedTags)
      ? initialPrefs.selectedTags.filter((t): t is string => typeof t === 'string')
      : []
  );
  const [copyOptions, setCopyOptions] = useState<DailySummaryCopyOptions>(() => ({
    ...DEFAULT_COPY_OPTIONS,
    ...(initialPrefs.options ?? {}),
  }));
  const [windowDays, setWindowDays] = useState<7 | 14 | 30>(() => {
    if (initialPrefs.windowDays === 14) return 14;
    if (initialPrefs.windowDays === 30) return 30;
    return 7;
  });

  const [restockFilter, setRestockFilter] = useState<'perlu' | 'semua'>('perlu');
  const [customDraftText, setCustomDraftText] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<'summary' | 'restock' | null>(null);
  const [copyErrorMessage, setCopyErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    try {
      const payload: StoredDailyPrefs = {
        scope,
        selectedTags,
        options: copyOptions,
        windowDays,
      };
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [scope, selectedTags, copyOptions, windowDays]);

  useEffect(() => {
    if (!copiedTarget) return;
    const timer = window.setTimeout(() => setCopiedTarget(null), 2500);
    return () => window.clearTimeout(timer);
  }, [copiedTarget]);

  const [todayStr, setTodayStr] = useState<string>(() => getTodayInputDateString());
  const lastAutoTodayRef = useRef<string>(todayStr);
  const [selectedDate, setSelectedDate] = useState<string>(() => todayStr);

  useEffect(() => {
    function syncTodayIfRolledOver() {
      const currentToday = getTodayInputDateString();
      if (currentToday !== lastAutoTodayRef.current) {
        const previousToday = lastAutoTodayRef.current;
        lastAutoTodayRef.current = currentToday;
        setTodayStr(currentToday);
        setSelectedDate((prev) => (prev === previousToday ? currentToday : prev));
      }
    }

    window.addEventListener('focus', syncTodayIfRolledOver);
    document.addEventListener('visibilitychange', syncTodayIfRolledOver);
    return () => {
      window.removeEventListener('focus', syncTodayIfRolledOver);
      document.removeEventListener('visibilitychange', syncTodayIfRolledOver);
    };
  }, []);

  const availableTags = useMemo(() => collectAvailableTags(items), [items]);
  const isTodaySelected = selectedDate === todayStr;
  const isAtOrAfterToday = selectedDate >= todayStr;

  useEffect(() => {
    if (items.length === 0) return;
    const canonicalByKey = new Map(
      availableTags.map((tag) => [tag.toLowerCase(), tag])
    );
    setSelectedTags((prev) => {
      const next: string[] = [];
      const seen = new Set<string>();
      for (const raw of prev) {
        const key = raw.trim().toLowerCase();
        const canonical = canonicalByKey.get(key);
        if (!canonical || seen.has(key)) continue;
        seen.add(key);
        next.push(canonical);
      }
      if (
        next.length === prev.length &&
        next.every((tag, idx) => tag === prev[idx])
      ) {
        return prev;
      }
      return next;
    });
  }, [items.length, availableTags]);

  const dailyAggregate = useMemo(
    () =>
      hitungRingkasanHarian({
        sales,
        items,
        dateStr: selectedDate,
        scope,
        selectedTags,
      }),
    [sales, items, selectedDate, scope, selectedTags]
  );

  const rokokAnalysis = useMemo(
    () =>
      hitungAnalisisRokok({
        items,
        sales,
        dateStr: selectedDate,
        windowDays,
        lowStockThreshold,
      }),
    [items, sales, selectedDate, windowDays, lowStockThreshold]
  );

  const filteredAggregateForCopy = useMemo(() => {
    if (scope === 'semua') return dailyAggregate;
    const selectedTagKeys = new Set(selectedTags.map((t) => t.toLowerCase()));
    const filteredCategories = dailyAggregate.categoryBreakdown.filter((cat) => {
      if (scope === 'tanpa-kategori') return cat.isUntagged;
      return !cat.isUntagged && selectedTagKeys.has(cat.key);
    });
    return {
      ...dailyAggregate,
      categoryBreakdown: filteredCategories,
    };
  }, [dailyAggregate, scope, selectedTags]);

  const susutSummary = useMemo(
    () => hitungRingkasanSusutHarian(susutLogs, selectedDate),
    [susutLogs, selectedDate]
  );

  const autoGeneratedSummaryText = useMemo(
    () =>
      formatDailySummaryText({
        aggregate: filteredAggregateForCopy,
        rokokAnalysis,
        susutSummary,
        options: copyOptions,
      }),
    [filteredAggregateForCopy, rokokAnalysis, susutSummary, copyOptions]
  );

  const activeSummaryText = customDraftText ?? autoGeneratedSummaryText;

  const dayTransactions = useMemo(() => {
    const refDate = parseInputDateToLocalDate(selectedDate);
    return sales
      .filter((sale) => isSameLocalDate(sale.tanggal, refDate))
      .sort(
        (a, b) =>
          parseFlexibleLocalDate(b.tanggal).getTime() -
          parseFlexibleLocalDate(a.tanggal).getTime()
      );
  }, [sales, selectedDate]);

  const displayedRestockList = useMemo(() => {
    if (restockFilter === 'semua') {
      const weight: Record<RestockUrgencyStatus, number> = {
        habis: 0,
        kritis: 1,
        pantau: 2,
        aman: 3,
      };
      return [...rokokAnalysis.allRokokItems].sort(
        (a, b) =>
          weight[a.statusRestock] - weight[b.statusRestock] ||
          b.avgHarianBks - a.avgHarianBks ||
          a.nama.localeCompare(b.nama, 'id-ID')
      );
    }
    return rokokAnalysis.restockRecommendations;
  }, [rokokAnalysis, restockFilter]);

  function handleToggleTag(tag: string) {
    setCustomDraftText(null);
    setSelectedTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === tag.toLowerCase());
      if (exists) {
        return prev.filter((t) => t.toLowerCase() !== tag.toLowerCase());
      }
      return [...prev, tag];
    });
  }

  function handleToggleOption(key: keyof DailySummaryCopyOptions) {
    setCustomDraftText(null);
    setCopyOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function handleApplyPreset(preset: 'ringkas' | 'lengkap') {
    setCustomDraftText(null);
    if (preset === 'ringkas') {
      setCopyOptions({
        includeKeuntungan: true,
        includeOmset: true,
        includeUnitTerjual: true,
        includeModal: false,
        includeTransaksi: false,
        includeRincianKategori: false,
        includeRincianProduk: false,
        includeSusutIkan: false,
        includeBestSellerRokok: false,
        includeRekomendasiRestock: false,
      });
    } else {
      setCopyOptions({
        includeKeuntungan: true,
        includeOmset: true,
        includeUnitTerjual: true,
        includeModal: true,
        includeTransaksi: true,
        includeRincianKategori: true,
        includeRincianProduk: true,
        includeSusutIkan: true,
        includeBestSellerRokok: true,
        includeRekomendasiRestock: true,
      });
    }
  }

  async function handleCopySummary() {
    setCopyErrorMessage(null);
    const ok = await copyTextSafe(activeSummaryText);
    if (ok) {
      setCopiedTarget('summary');
    } else {
      setCopyErrorMessage('Browser memblokir salin otomatis. Silakan salin manual dari kotak teks.');
    }
  }

  async function handleCopyRestockList() {
    setCopyErrorMessage(null);
    const text = formatRestockRokokCopyText(rokokAnalysis);
    const ok = await copyTextSafe(text);
    if (ok) {
      setCopiedTarget('restock');
    } else {
      setCopyErrorMessage('Browser memblokir salin otomatis. Silakan salin manual.');
    }
  }

  const bestSellerMaxUnits =
    rokokAnalysis.bestSellers.length > 0
      ? Math.max(1, rokokAnalysis.bestSellers[0].terjualPeriodeBksEq)
      : 1;

  return (
    <div className="space-y-8">
      {/* Kontrol Tanggal & KPI Harian */}
      <section aria-labelledby="ringkasan-harian-heading">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="ringkasan-harian-heading" className="text-base font-semibold text-slate-900">
              Ringkasan Penjualan Harian
            </h2>
            <p className="text-xs text-slate-500">
              {formatTanggalLengkap(selectedDate)}
              {scope !== 'semua' && (
                <>
                  {' '}
                  <span aria-hidden="true">·</span> {dailyAggregate.scopeLabel}
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => {
                  setCustomDraftText(null);
                  setSelectedDate((prev) => shiftInputDate(prev, -1));
                }}
                aria-label="Hari sebelumnya"
                className="inline-flex min-h-[38px] items-center justify-center px-2.5 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <input
                type="date"
                aria-label="Pilih tanggal laporan harian"
                value={selectedDate}
                max={todayStr}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  if (!nextVal) return;
                  setCustomDraftText(null);
                  setCopyErrorMessage(null);
                  setSelectedDate(nextVal > todayStr ? todayStr : nextVal);
                }}
                className="min-h-[38px] border-x border-slate-200 bg-white px-3 py-1.5 font-mono text-xs font-medium text-slate-800 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (isAtOrAfterToday) return;
                  setCustomDraftText(null);
                  setCopyErrorMessage(null);
                  setSelectedDate((prev) => {
                    const next = shiftInputDate(prev, 1);
                    return next > todayStr ? todayStr : next;
                  });
                }}
                disabled={isAtOrAfterToday}
                aria-label="Hari berikutnya"
                className="inline-flex min-h-[38px] items-center justify-center px-2.5 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {!isTodaySelected && (
              <button
                type="button"
                onClick={() => {
                  setCustomDraftText(null);
                  setSelectedDate(todayStr);
                }}
                className="min-h-[38px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                Hari Ini
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">
              Total Keuntungan {isTodaySelected ? 'Hari Ini' : 'Tanggal Dipilih'}
            </p>
            <p
              className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                dailyAggregate.totalKeuntungan > 0
                  ? 'text-emerald-700'
                  : dailyAggregate.totalKeuntungan < 0
                    ? 'text-red-600'
                    : 'text-slate-900'
              }`}
            >
              {formatRupiah(dailyAggregate.totalKeuntungan)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              {scope === 'semua'
                ? 'Seluruh produk terjual'
                : `Total semua toko: ${formatRupiah(dailyAggregate.allDayKeuntungan)}`}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Omset</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(dailyAggregate.totalOmset)}
            </p>
            <p className="mt-1.5 truncate text-xs text-slate-500" title={dailyAggregate.scopeLabel}>
              {dailyAggregate.scopeLabel}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Unit Terjual</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {dailyAggregate.unitLabel}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Dari{' '}
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatAngka(dailyAggregate.totalTransaksi)}
              </span>{' '}
              catatan penjualan
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Modal Terjual</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(dailyAggregate.totalModal)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              {rokokAnalysis.restockRecommendations.length > 0 ? (
                <span className="font-medium text-amber-700">
                  {formatAngka(rokokAnalysis.restockRecommendations.length)} rokok perlu dicek restock
                </span>
              ) : (
                'Stok rokok terpantau aman'
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Penyusun Ringkasan & Salin */}
      <section
        aria-labelledby="builder-salin-heading"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="builder-salin-heading" className="text-base font-semibold text-slate-900">
              Susun &amp; Salin Ringkasan Sesuai Keinginan
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Pilih cakupan kategori serta metrik yang dicentang, lalu salin teks siap kirim ke WhatsApp
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleApplyPreset('ringkas')}
              className="min-h-[36px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Pilih Ringkas
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('lengkap')}
              className="min-h-[36px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Centang Semua
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Kolom Kiri: Filter Kategori, Centang Metrik, Rincian Kategori */}
          <div className="space-y-6 p-5 lg:col-span-7">
            <div>
              <p className="text-xs font-semibold text-slate-700">
                1. Cakupan Kategori Produk (Omset &amp; Unit Terjual)
              </p>
              <div className="mt-2.5 inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setCustomDraftText(null);
                    setScope('semua');
                  }}
                  className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    scope === 'semua'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Seluruh Produk
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomDraftText(null);
                    setScope('kategori-tertentu');
                    if (selectedTags.length === 0 && availableTags.length > 0) {
                      setSelectedTags([availableTags[0]]);
                    }
                  }}
                  className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    scope === 'kategori-tertentu'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Per Kategori (Tag)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomDraftText(null);
                    setScope('tanpa-kategori');
                  }}
                  className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    scope === 'tanpa-kategori'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tanpa Kategori
                </button>
              </div>

              {scope === 'kategori-tertentu' && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
                  {availableTags.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Belum ada kategori/tag pada Data Barang. Tambahkan tag (misalnya{' '}
                      <span className="font-medium text-slate-700">Rokok</span>,{' '}
                      <span className="font-medium text-slate-700">Minuman</span>) di menu Data
                      Barang agar bisa difilter per kategori.
                    </p>
                  ) : (
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-600">
                          Pilih satu atau beberapa kategori:
                        </span>
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setCustomDraftText(null);
                              setSelectedTags([...availableTags]);
                            }}
                            className="font-medium text-emerald-700 hover:text-emerald-800"
                          >
                            Semua Tag
                          </button>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setCustomDraftText(null);
                              setSelectedTags([]);
                            }}
                            className="text-slate-500 hover:text-slate-800"
                          >
                            Kosongkan
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {availableTags.map((tag) => {
                          const isChecked = selectedTags.some(
                            (t) => t.toLowerCase() === tag.toLowerCase()
                          );
                          return (
                            <label
                              key={tag}
                              className={`inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                                isChecked
                                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => handleToggleTag(tag)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                              />
                              <span>{tag}</span>
                            </label>
                          );
                        })}
                      </div>

                      {selectedTags.length === 0 && (
                        <p className="mt-2.5 text-xs font-medium text-amber-700">
                          Pilih minimal satu kategori/tag untuk menghitung omset dan unit terjual.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 pt-5">
              <p className="text-xs font-semibold text-slate-700">
                2. Pilih Data yang Masuk ke Teks Salinan
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {[
                  {
                    key: 'includeKeuntungan' as const,
                    label: 'Total Keuntungan Hari Ini',
                  },
                  {
                    key: 'includeOmset' as const,
                    label: 'Total Omset (sesuai cakupan)',
                  },
                  {
                    key: 'includeUnitTerjual' as const,
                    label: 'Total Unit Terjual (sesuai cakupan)',
                  },
                  {
                    key: 'includeModal' as const,
                    label: 'Total Modal Terjual',
                  },
                  {
                    key: 'includeTransaksi' as const,
                    label: 'Jumlah Catatan Transaksi',
                  },
                  {
                    key: 'includeRincianKategori' as const,
                    label: 'Rincian Omset & Unit per Kategori',
                  },
                  {
                    key: 'includeRincianProduk' as const,
                    label: 'Daftar Barang Terjual Hari Ini',
                  },
                  {
                    key: 'includeSusutIkan' as const,
                    label: 'Catatan Ikan Mati / Susut Stok',
                  },
                  {
                    key: 'includeBestSellerRokok' as const,
                    label: `Top Rokok Best Seller (${windowDays} hr)`,
                  },
                  {
                    key: 'includeRekomendasiRestock' as const,
                    label: 'Rekomendasi Restock Rokok',
                  },
                ].map((opt) => (
                  <label
                    key={opt.key}
                    className="flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(copyOptions[opt.key])}
                      onChange={() => handleToggleOption(opt.key)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Rincian per Kategori Hari Terpilih */}
            <div className="border-t border-slate-100 pt-5">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700">
                  Rekap Penjualan per Kategori ({formatTanggalLengkap(selectedDate)})
                </p>
                {dailyAggregate.categoryBreakdown.length > 0 && (
                  <span className="text-[11px] text-slate-500">
                    Klik baris untuk fokus ke kategori tersebut
                  </span>
                )}
              </div>

              {dailyAggregate.categoryBreakdown.length === 0 ? (
                <p className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500">
                  Belum ada transaksi penjualan pada tanggal ini.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[440px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th scope="col" className="px-4 py-2.5 font-medium">
                          Kategori
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          Unit Terjual
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          Omset
                        </th>
                        <th scope="col" className="px-4 py-2.5 text-right font-medium">
                          Keuntungan
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dailyAggregate.categoryBreakdown.map((cat) => {
                        const isFocused =
                          (cat.isUntagged && scope === 'tanpa-kategori') ||
                          (!cat.isUntagged &&
                            scope === 'kategori-tertentu' &&
                            selectedTags.some((t) => t.toLowerCase() === cat.key));

                        return (
                          <tr
                            key={cat.key}
                            onClick={() => {
                              setCustomDraftText(null);
                              if (cat.isUntagged) {
                                setScope('tanpa-kategori');
                              } else {
                                setScope('kategori-tertentu');
                                setSelectedTags([cat.label]);
                              }
                            }}
                            className={`cursor-pointer transition-colors ${
                              isFocused ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="px-4 py-2.5 font-medium text-slate-900">
                              <span>{cat.label}</span>
                              <span className="ml-2 font-mono text-[11px] text-slate-500 tabular-nums">
                                ({formatAngka(cat.totalTransaksi)} trx)
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                              {cat.unitLabel}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-800 tabular-nums">
                              {formatRupiah(cat.totalOmset)}
                            </td>
                            <td
                              className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                                cat.totalKeuntungan > 0
                                  ? 'text-emerald-700'
                                  : cat.totalKeuntungan < 0
                                    ? 'text-red-600'
                                    : 'text-slate-700'
                              }`}
                            >
                              {formatRupiah(cat.totalKeuntungan)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Kolom Kanan: Pratinjau Siap Salin */}
          <div className="flex flex-col justify-between gap-4 bg-slate-50/40 p-5 lg:col-span-5">
            <div className="flex flex-1 flex-col">
              <div className="mb-2 flex items-center justify-between gap-2">
                <label
                  htmlFor="pratinjau-ringkasan-harian"
                  className="text-xs font-semibold text-slate-700"
                >
                  Pratinjau Teks Siap Salin
                </label>
                {customDraftText !== null && (
                  <button
                    type="button"
                    onClick={() => setCustomDraftText(null)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Reset Otomatis</span>
                  </button>
                )}
              </div>

              <textarea
                id="pratinjau-ringkasan-harian"
                value={activeSummaryText}
                onChange={(e) => setCustomDraftText(e.target.value)}
                rows={14}
                className="w-full flex-1 resize-y rounded-lg border border-slate-200 bg-white p-3.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
              />
              <p className="mt-2 text-[11px] text-slate-500">
                Teks otomatis terisi sesuai centangan Anda dan bisa diedit langsung bila perlu
                catatan tambahan sebelum disalin.
              </p>
            </div>

            {copyErrorMessage && (
              <p role="alert" className="text-xs font-medium text-red-600">
                {copyErrorMessage}
              </p>
            )}

            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              {copiedTarget === 'summary' ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Ringkasan Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Salin Ringkasan</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Analisis Rokok Best Seller & Rekomendasi Restock */}
      <section
        aria-labelledby="analisis-rokok-heading"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="analisis-rokok-heading" className="text-base font-semibold text-slate-900">
              Analisis Rokok Best Seller &amp; Rekomendasi Restock
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Produk dikenali dari tag <span className="font-medium text-slate-700">Rokok</span>{' '}
              atau mode <span className="font-medium text-slate-700">Eceran Batang</span> ·
              Kecepatan jual dihitung dari {windowDays} hari terakhir hingga{' '}
              {formatTanggalLengkap(selectedDate)}
            </p>
          </div>

          <div className="inline-flex items-center gap-1 self-start rounded-lg bg-slate-100 p-1 sm:self-auto">
            {([7, 14, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setWindowDays(days)}
                className={`min-h-[34px] whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  windowDays === days
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {days} Hari
              </button>
            ))}
          </div>
        </div>

        {rokokAnalysis.totalRokokProducts === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">
              Belum ada produk rokok yang terdeteksi
            </p>
            <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-slate-500">
              Tambahkan tag <span className="font-semibold text-slate-700">Rokok</span> atau aktifkan
              pengaturan <span className="font-semibold text-slate-700">Eceran Batang</span> pada
              produk rokok di menu Data Barang agar analisis best seller dan estimasi restock tampil
              otomatis.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Best Seller Rokok */}
            <div className="lg:col-span-5">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  Rokok Best Seller ({windowDays} Hari Terakhir)
                </h3>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {formatAngka(rokokAnalysis.bestSellers.length)} merek terjual
                </span>
              </div>

              {rokokAnalysis.bestSellers.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <p className="text-xs font-medium text-slate-700">
                    Belum ada penjualan rokok dalam {windowDays} hari terakhir
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Coba pilih rentang 14 atau 30 hari, atau catat penjualan di Kasir.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {rokokAnalysis.bestSellers.slice(0, 8).map((rokok, index) => {
                    const widthPct = Math.max(
                      6,
                      Math.min(100, Math.round((rokok.terjualPeriodeBksEq / bestSellerMaxUnits) * 100))
                    );
                    const statusInfo = getRestockStatusDisplay(rokok.statusRestock);

                    return (
                      <div key={rokok.barangId} className="px-5 py-3.5 hover:bg-slate-50/70">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums">
                                {String(index + 1).padStart(2, '0')}.
                              </span>
                              <span className="truncate text-sm font-semibold text-slate-900">
                                {rokok.nama}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                              <span className="font-mono font-medium text-slate-700 tabular-nums">
                                {formatAngkaDesimal(rokok.avgHarianBks)} bks/hari
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                Sisa:{' '}
                                <span className="font-mono font-medium text-slate-700 tabular-nums">
                                  {rokok.stokDisplay}
                                </span>
                              </span>
                              {rokok.statusRestock !== 'aman' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className={statusInfo.textClass}>{statusInfo.label}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                              {rokok.terjualPeriodeLabel}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] font-medium text-emerald-700 tabular-nums">
                              +{formatRupiah(rokok.totalKeuntunganPeriode)}
                            </div>
                          </div>
                        </div>

                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-sm bg-slate-100">
                          <div
                            className="h-full bg-emerald-600 transition-all"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Rekomendasi Restock Sebelum Habis */}
            <div className="lg:col-span-7">
              <div className="flex flex-col gap-2.5 border-b border-slate-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold text-slate-700">
                    Prioritas Restock Sebelum Habis (
                    {formatAngka(rokokAnalysis.restockRecommendations.length)})
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => setRestockFilter('perlu')}
                      className={`min-h-[30px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        restockFilter === 'perlu'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Perlu Restock ({formatAngka(rokokAnalysis.restockRecommendations.length)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setRestockFilter('semua')}
                      className={`min-h-[30px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        restockFilter === 'semua'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Semua ({formatAngka(rokokAnalysis.allRokokItems.length)})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyRestockList}
                    className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    {copiedTarget === 'restock' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        <span className="text-emerald-700">Daftar Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Salin Daftar Restock</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {displayedRestockList.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <p className="text-sm font-medium text-emerald-700">
                    Semua stok rokok masih aman
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Berdasarkan kecepatan penjualan {windowDays} hari terakhir, belum ada rokok yang
                    mendekati habis dalam 5 hari ke depan.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-600">
                        <th scope="col" className="px-5 py-2.5 font-medium">
                          Rokok &amp; Status
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          Sisa Stok
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          Laku / Hari
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          Estimasi Habis
                        </th>
                        <th scope="col" className="px-5 py-2.5 text-right font-medium">
                          Saran Beli (7 Hr)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {displayedRestockList.map((rokok) => {
                        const statusInfo = getRestockStatusDisplay(rokok.statusRestock);
                        const estimasiLabel =
                          rokok.statusRestock === 'habis'
                            ? '0 hari'
                            : rokok.estimasiHariHabis !== null
                              ? `~${formatAngkaDesimal(rokok.estimasiHariHabis)} hari`
                              : 'Belum ada jual';

                        return (
                          <tr key={rokok.barangId} className="hover:bg-slate-50/80">
                            <td className="px-5 py-2.5">
                              <div className="font-medium text-slate-900">{rokok.nama}</div>
                              <div className={`mt-0.5 text-[11px] ${statusInfo.textClass}`}>
                                {statusInfo.label}
                                {rokok.terjualHariIniBksEq > 0 && (
                                  <span className="ml-1.5 font-normal text-slate-500">
                                    · Tgl ini: {rokok.terjualHariIniLabel}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-800 tabular-nums">
                              {rokok.stokDisplay}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                              {formatAngkaDesimal(rokok.avgHarianBks)} bks
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                                rokok.statusRestock === 'habis' || rokok.statusRestock === 'kritis'
                                  ? 'font-semibold text-red-600'
                                  : rokok.statusRestock === 'pantau'
                                    ? 'font-semibold text-amber-700'
                                    : 'text-slate-600'
                              }`}
                            >
                              {estimasiLabel}
                            </td>
                            <td className="px-5 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                              {rokok.rekomendasiLabel}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {susutSummary.totalCatatan > 0 && (
        <section
          aria-labelledby="susut-harian-heading"
          className="rounded-xl border border-amber-200 bg-white"
        >
          <div className="flex flex-col gap-2 border-b border-amber-200/80 bg-amber-50/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="susut-harian-heading" className="text-base font-semibold text-slate-900">
                Ikan Mati / Susut Stok ({formatTanggalLengkap(selectedDate)})
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Total susut:{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatBeratGram(susutSummary.totalGram)}
                </span>{' '}
                ({formatAngka(susutSummary.totalCatatan)} catatan) · Estimasi kerugian modal:{' '}
                <span className="font-mono font-semibold text-red-700 tabular-nums">
                  {formatRupiah(susutSummary.totalKerugian)}
                </span>
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-600">
                  <th scope="col" className="px-5 py-2.5 font-medium">
                    Produk
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Jenis
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Berat Susut
                  </th>
                  <th scope="col" className="px-5 py-2.5 text-right font-medium">
                    Kerugian Modal
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {susutSummary.items.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-2.5">
                      <div className="font-medium text-slate-900">{log.namaBarang}</div>
                      {log.alasan && (
                        <div className="mt-0.5 text-[11px] text-slate-500">{log.alasan}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      {formatJenisSusutLabel(log.jenisSusut)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums">
                      {formatBeratGram(log.beratGram)}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono font-semibold text-red-700 tabular-nums">
                      {formatRupiah(log.estimasiKerugian)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Rincian Barang & Transaksi Tanggal Dipilih */}
      <section
        aria-labelledby="transaksi-harian-heading"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="transaksi-harian-heading" className="text-base font-semibold text-slate-900">
              Rincian Penjualan ({formatTanggalLengkap(selectedDate)})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {formatAngka(dailyAggregate.allDayTransaksi)} transaksi tercatat · Omset{' '}
              {formatRupiah(dailyAggregate.allDayOmset)} · Keuntungan{' '}
              {formatRupiah(dailyAggregate.allDayKeuntungan)}
            </p>
          </div>
        </div>

        {dayTransactions.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">
              Belum ada transaksi penjualan pada {formatTanggalLengkap(selectedDate)}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              Penjualan yang dicatat di Kasir pada tanggal ini akan otomatis muncul di sini dan
              masuk ke ringkasan salin harian.
            </p>
            <div className="mt-5">
              <button
                type="button"
                onClick={onNavigateToKasir}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <span>Buka Kasir</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            <div className="lg:col-span-5">
              <div className="border-b border-slate-100 px-5 py-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  Ringkasan per Barang ({dailyAggregate.scopeLabel})
                </h3>
              </div>
              {dailyAggregate.productBreakdown.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-slate-500">
                  Tidak ada barang yang cocok dengan filter kategori terpilih.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-600">
                        <th scope="col" className="px-5 py-2.5 font-medium">
                          Barang
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          Unit
                        </th>
                        <th scope="col" className="px-5 py-2.5 text-right font-medium">
                          Untung
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dailyAggregate.productBreakdown.map((prod) => (
                        <tr key={prod.key} className="hover:bg-slate-50/80">
                          <td className="px-5 py-2.5">
                            <div className="font-medium text-slate-900">{prod.namaBarang}</div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              <span className="font-mono tabular-nums">
                                Omset {formatRupiah(prod.totalOmset)}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span>{prod.tags.length > 0 ? prod.tags.join(', ') : 'Tanpa Kategori'}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                            {prod.unitLabel}
                          </td>
                          <td
                            className={`px-5 py-2.5 text-right font-mono font-semibold tabular-nums ${
                              prod.totalKeuntungan > 0
                                ? 'text-emerald-700'
                                : prod.totalKeuntungan < 0
                                  ? 'text-red-600'
                                  : 'text-slate-700'
                            }`}
                          >
                            {formatRupiah(prod.totalKeuntungan)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-7">
              <div className="border-b border-slate-100 px-5 py-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  Catatan Transaksi Tanggal Ini ({formatAngka(dayTransactions.length)})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[460px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-600">
                      <th scope="col" className="px-5 py-2.5 font-medium">
                        Waktu
                      </th>
                      <th scope="col" className="px-3 py-2.5 font-medium">
                        Barang
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">
                        Jumlah
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">
                        Pemasukan
                      </th>
                      <th scope="col" className="px-5 py-2.5 text-right font-medium">
                        Keuntungan
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dayTransactions.map((sale) => {
                      const cleanCatatan = decodeSaleCatatan(sale.catatan).cleanCatatan;
                      return (
                        <tr key={sale.id} className="hover:bg-slate-50/80">
                          <td className="px-5 py-2.5 font-mono whitespace-nowrap text-slate-500 tabular-nums">
                            {formatTanggalJam(sale.tanggal)}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-slate-900">{sale.namaBarang}</div>
                            {cleanCatatan && (
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {cleanCatatan}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                            {formatSaleQtyDisplay(sale)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                            {formatRupiah(sale.totalPenjualan)}
                          </td>
                          <td
                            className={`px-5 py-2.5 text-right font-mono font-semibold tabular-nums ${
                              sale.totalKeuntungan > 0
                                ? 'text-emerald-700'
                                : sale.totalKeuntungan < 0
                                  ? 'text-red-600'
                                  : 'text-slate-700'
                            }`}
                          >
                            {formatRupiah(sale.totalKeuntungan)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
