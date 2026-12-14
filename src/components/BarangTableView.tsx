import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Copy,
  History,
  Lock,
  Pencil,
  Plus,
  Scale,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  BARANG_COPY_RANGE_OPTIONS,
  BarangCopyRangeDays,
  BarangItem,
  CreateDraftBelanjaItemPayload,
  CreateStokOpnamePayload,
  CreateSusutStokInput,
  DraftBelanja,
  DraftBelanjaItem,
  JejakWacItem,
  MAX_LOW_STOCK_THRESHOLD,
  MAX_TIMBANG_ALERT_GRAM,
  MIN_LOW_STOCK_THRESHOLD,
  MIN_PRODUCT_ALERT_THRESHOLD,
  PenjualanItem,
  StokOpnameHeader,
  SusutStokItem,
  TIMBANG_GRAM_PER_KG,
  formatAngka,
  formatBeratGram,
  formatEceranRateSummary,
  formatRupiah,
  formatSelectedBarangCopyText,
  formatStokRokokDisplay,
  formatTanggalJam,
  getBarangLowStockStatus,
  getEffectiveLowStockThreshold,
  getEffectiveStokBungkus,
  getTotalBatang,
  hitungPeringatanStok,
  hitungSelisihHarga,
  hitungTerjualProdukPerRentang,
  parseBeratDesimal,
} from '../types/inventory';
import { BelanjaGrosirModal } from './BelanjaGrosirModal';
import { DraftBelanjaModal } from './DraftBelanjaModal';
import { JejakWacModal } from './JejakWacModal';
import { StokOpnameModal } from './StokOpnameModal';
import { SusutIkanModal } from './SusutIkanModal';

interface BarangTableViewProps {
  uid: string;
  items: BarangItem[];
  sales?: PenjualanItem[];
  drafts: DraftBelanja[];
  wacLogs: JejakWacItem[];
  susutLogs?: SusutStokItem[];
  lowStockThreshold: number;
  stockAlertOnly: boolean;
  isUpdatingThreshold?: boolean;
  searchQuery: string;
  isSubmitting: boolean;
  onSearchChange: (value: string) => void;
  onToggleStockAlertOnly: (next: boolean) => void;
  onUpdateLowStockThreshold: (threshold: number) => Promise<boolean> | boolean;
  onUpdateBarangBatasAlert?: (
    barangId: string,
    batasAlert: number | null
  ) => Promise<boolean> | boolean;
  onOpenAddModal: () => void;
  onOpenEditModal: (item: BarangItem) => void;
  onOpenKoreksiHpp: (item: BarangItem) => void;
  onRequestDelete: (item: BarangItem) => void;
  onCreateDraftBelanja: (
    catatan: string,
    entries: CreateDraftBelanjaItemPayload[]
  ) => Promise<boolean>;
  onRemoveDraftItem: (draftId: string, itemId: string) => Promise<void>;
  onUpdateDraftBelanja: (
    draftId: string,
    catatan: string,
    draftItems: DraftBelanjaItem[]
  ) => Promise<boolean>;
  onApproveDraftBelanja: (
    draftId: string,
    catatan: string,
    draftItems: DraftBelanjaItem[]
  ) => Promise<boolean>;
  onDeleteDraftBelanja: (draftId: string) => Promise<boolean>;
  onCreateSusut?: (input: CreateSusutStokInput) => Promise<void>;
  onDeleteSusut?: (susutId: string) => Promise<void>;
  opnameLogs?: StokOpnameHeader[];
  onCreateStokOpname?: (payload: CreateStokOpnamePayload) => Promise<string | null>;
}

const UNTAGGED_FILTER = '__untagged__';

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to execCommand below
    }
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

export function BarangTableView({
  uid,
  items,
  sales = [],
  drafts,
  wacLogs,
  susutLogs = [],
  lowStockThreshold,
  stockAlertOnly,
  isUpdatingThreshold = false,
  searchQuery,
  isSubmitting,
  onSearchChange,
  onToggleStockAlertOnly,
  onUpdateLowStockThreshold,
  onUpdateBarangBatasAlert,
  onOpenAddModal,
  onOpenEditModal,
  onOpenKoreksiHpp,
  onRequestDelete,
  onCreateDraftBelanja,
  onRemoveDraftItem,
  onUpdateDraftBelanja,
  onApproveDraftBelanja,
  onDeleteDraftBelanja,
  onCreateSusut,
  onDeleteSusut,
  opnameLogs = [],
  onCreateStokOpname,
}: BarangTableViewProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [isBelanjaModalOpen, setIsBelanjaModalOpen] = useState(false);
  const [isJejakWacOpen, setIsJejakWacOpen] = useState(false);
  const [isSusutModalOpen, setIsSusutModalOpen] = useState(false);
  const [susutInitialBarangId, setSusutInitialBarangId] = useState<string | null>(null);
  const [isOpnameModalOpen, setIsOpnameModalOpen] = useState(false);
  const [opnameInitialSelectedIds, setOpnameInitialSelectedIds] = useState<string[]>([]);
  const [opnameInitialTab, setOpnameInitialTab] = useState<'sesi' | 'riwayat'>('sesi');
  const [draftTab, setDraftTab] = useState<'draft' | 'selesai'>('draft');
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [isEditingThreshold, setIsEditingThreshold] = useState(false);
  const [thresholdInput, setThresholdInput] = useState(String(lowStockThreshold));
  const [thresholdError, setThresholdError] = useState<string | null>(null);
  const [editingItemAlertId, setEditingItemAlertId] = useState<string | null>(null);
  const [itemAlertInput, setItemAlertInput] = useState('');
  const [itemAlertError, setItemAlertError] = useState<string | null>(null);
  const [savingItemAlertId, setSavingItemAlertId] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [copyIncludeNama, setCopyIncludeNama] = useState(true);
  const [copyIncludeSisaStok, setCopyIncludeSisaStok] = useState(true);
  const [copyIncludeTerjual, setCopyIncludeTerjual] = useState(false);
  const [copyRangeDays, setCopyRangeDays] = useState<BarangCopyRangeDays>(7);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const hasTimbangItems = useMemo(
    () => items.some((item) => Boolean(item.timbangConfig)),
    [items]
  );

  useEffect(() => {
    if (!isEditingThreshold) {
      setThresholdInput(String(lowStockThreshold));
    }
  }, [lowStockThreshold, isEditingThreshold]);

  useEffect(() => {
    setCopyStatus('idle');
  }, [selectedIds, copyIncludeNama, copyIncludeSisaStok, copyIncludeTerjual, copyRangeDays]);

  useEffect(() => {
    if (copyStatus === 'idle') return;
    const timer = window.setTimeout(() => {
      setCopyStatus('idle');
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  const lowStockSummary = useMemo(
    () => hitungPeringatanStok(items, lowStockThreshold),
    [items, lowStockThreshold]
  );

  const tagSummary = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    let untaggedCount = 0;

    for (const item of items) {
      if (item.tags.length === 0) {
        untaggedCount += 1;
        continue;
      }
      const seenInItem = new Set<string>();
      for (const tag of item.tags) {
        const key = tag.toLowerCase();
        if (seenInItem.has(key)) continue;
        seenInItem.add(key);
        const existing = map.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(key, { label: tag, count: 1 });
        }
      }
    }

    const tags = Array.from(map.entries())
      .map(([key, info]) => ({ key, ...info }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id-ID'));

    return { tags, untaggedCount };
  }, [items]);

  useEffect(() => {
    if (!selectedTag) return;
    if (selectedTag === UNTAGGED_FILTER) {
      if (tagSummary.untaggedCount === 0 || tagSummary.tags.length === 0) {
        setSelectedTag('');
      }
      return;
    }
    const stillExists = tagSummary.tags.some((t) => t.key === selectedTag);
    if (!stillExists) {
      setSelectedTag('');
    }
  }, [selectedTag, tagSummary]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredItems = useMemo(() => {
    const base = items.filter((item) => {
      if (
        stockAlertOnly &&
        getBarangLowStockStatus(item, lowStockThreshold) === 'aman'
      ) {
        return false;
      }
      if (selectedTag === UNTAGGED_FILTER && item.tags.length > 0) {
        return false;
      }
      if (
        selectedTag &&
        selectedTag !== UNTAGGED_FILTER &&
        !item.tags.some((tag) => tag.toLowerCase() === selectedTag)
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        item.nama.toLowerCase().includes(normalizedQuery) ||
        item.keterangan.toLowerCase().includes(normalizedQuery) ||
        item.tags.some((tag) => tag.toLowerCase().includes(normalizedQuery))
      );
    });

    if (stockAlertOnly) {
      return [...base].sort(
        (a, b) =>
          getEffectiveStokBungkus(a) - getEffectiveStokBungkus(b) ||
          a.nama.localeCompare(b.nama, 'id-ID')
      );
    }

    return base;
  }, [items, normalizedQuery, selectedTag, stockAlertOnly, lowStockThreshold]);

  const selectedTagLabel = useMemo(() => {
    if (!selectedTag) return '';
    if (selectedTag === UNTAGGED_FILTER) return 'Tanpa Tag';
    return tagSummary.tags.find((t) => t.key === selectedTag)?.label ?? '';
  }, [selectedTag, tagSummary.tags]);

  const hasActiveFilter = Boolean(normalizedQuery || selectedTag || stockAlertOnly);

  // Bersihkan ID terpilih apabila ada barang yang dihapus dari daftar utama
  useEffect(() => {
    const validIds = new Set(items.map((item) => item.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [items]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const selectedItems = useMemo(() => {
    const itemMap = new Map(items.map((item) => [item.id, item]));
    return selectedIds
      .map((id) => itemMap.get(id))
      .filter((item): item is BarangItem => item !== undefined);
  }, [items, selectedIds]);

  const activeDrafts = useMemo(
    () => drafts.filter((draft) => draft.status === 'draft'),
    [drafts]
  );

  const completedDrafts = useMemo(
    () => drafts.filter((draft) => draft.status === 'selesai'),
    [drafts]
  );

  const visibleDrafts = draftTab === 'draft' ? activeDrafts : completedDrafts;

  const activeDraft = useMemo(
    () => drafts.find((draft) => draft.id === activeDraftId) ?? null,
    [drafts, activeDraftId]
  );

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((item) => selectedIdSet.has(item.id));
  const someFilteredSelected = filteredItems.some((item) => selectedIdSet.has(item.id));

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredSelected && !allFilteredSelected;
    }
  }, [someFilteredSelected, allFilteredSelected]);

  function handleToggleSelectAllFiltered() {
    if (allFilteredSelected) {
      const filteredIdSet = new Set(filteredItems.map((item) => item.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredIdSet.has(id)));
      return;
    }

    setSelectedIds((prev) => {
      const existing = new Set(prev);
      const next = [...prev];
      for (const item of filteredItems) {
        if (!existing.has(item.id)) {
          next.push(item.id);
        }
      }
      return next;
    });
  }

  function handleToggleItem(barangId: string) {
    setSelectedIds((prev) =>
      prev.includes(barangId)
        ? prev.filter((id) => id !== barangId)
        : [...prev, barangId]
    );
  }

  function handleAddToBelanja(barangId: string) {
    setSelectedIds((prev) => (prev.includes(barangId) ? prev : [...prev, barangId]));
  }

  function handleRemoveFromBelanja(barangId: string) {
    setSelectedIds((prev) => prev.filter((id) => id !== barangId));
  }

  async function handleSaveDraftFromModal(
    catatan: string,
    entries: CreateDraftBelanjaItemPayload[]
  ): Promise<boolean> {
    const ok = await onCreateDraftBelanja(catatan, entries);
    if (ok) {
      setSelectedIds([]);
      setDraftTab('draft');
    }
    return ok;
  }

  async function handleSaveThreshold(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = Number(thresholdInput.trim());
    if (
      !thresholdInput.trim() ||
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed < MIN_LOW_STOCK_THRESHOLD ||
      parsed > MAX_LOW_STOCK_THRESHOLD
    ) {
      setThresholdError(
        `Masukkan bilangan bulat ${MIN_LOW_STOCK_THRESHOLD}–${formatAngka(MAX_LOW_STOCK_THRESHOLD)}.`
      );
      return;
    }

    setThresholdError(null);
    const ok = await onUpdateLowStockThreshold(parsed);
    if (ok) {
      setIsEditingThreshold(false);
    }
  }

  async function handleSaveItemAlert(event: FormEvent<HTMLFormElement>, item: BarangItem) {
    event.preventDefault();
    if (!onUpdateBarangBatasAlert) return;

    const trimmed = itemAlertInput.trim();
    let nextValue: number | null = null;
    if (trimmed !== '') {
      if (item.timbangConfig) {
        const parsedKg = parseBeratDesimal(trimmed);
        if (parsedKg === null || !Number.isFinite(parsedKg) || parsedKg < 0) {
          setItemAlertError('Isi batas dalam kg (mis. 2,5) atau kosongkan.');
          return;
        }
        const gram = Math.round(parsedKg * TIMBANG_GRAM_PER_KG);
        if (gram > MAX_TIMBANG_ALERT_GRAM) {
          setItemAlertError(
            `Maksimal ${formatAngka(Math.round(MAX_TIMBANG_ALERT_GRAM / TIMBANG_GRAM_PER_KG))} kg.`
          );
          return;
        }
        nextValue = gram;
      } else {
        const parsed = Number(trimmed);
        if (
          !Number.isFinite(parsed) ||
          !Number.isInteger(parsed) ||
          parsed < MIN_PRODUCT_ALERT_THRESHOLD ||
          parsed > MAX_LOW_STOCK_THRESHOLD
        ) {
          setItemAlertError(
            `Isi ${MIN_PRODUCT_ALERT_THRESHOLD}–${formatAngka(MAX_LOW_STOCK_THRESHOLD)} atau kosongkan.`
          );
          return;
        }
        nextValue = parsed;
      }
    }

    setItemAlertError(null);
    setSavingItemAlertId(item.id);
    try {
      const ok = await onUpdateBarangBatasAlert(item.id, nextValue);
      if (ok) {
        setEditingItemAlertId(null);
      }
    } finally {
      setSavingItemAlertId(null);
    }
  }

  async function handleResetItemAlert(barangId: string) {
    if (!onUpdateBarangBatasAlert) return;
    setItemAlertError(null);
    setSavingItemAlertId(barangId);
    try {
      const ok = await onUpdateBarangBatasAlert(barangId, null);
      if (ok) {
        setEditingItemAlertId(null);
      }
    } finally {
      setSavingItemAlertId(null);
    }
  }

  function handleSelectAlertItemsForBelanja() {
    if (lowStockSummary.alertItems.length === 0) return;
    setSelectedIds(lowStockSummary.alertItems.map((item) => item.id));
    setIsBelanjaModalOpen(true);
  }

  const terjualByBarangId = useMemo(
    () =>
      hitungTerjualProdukPerRentang({
        items,
        sales,
        rangeDays: copyRangeDays,
      }),
    [items, sales, copyRangeDays]
  );

  const hasAnyCopyFieldSelected =
    copyIncludeNama || copyIncludeSisaStok || copyIncludeTerjual;

  const copyPreviewLine = useMemo(() => {
    if (selectedItems.length === 0 || !hasAnyCopyFieldSelected) return '';
    return formatSelectedBarangCopyText({
      selectedItems: [selectedItems[0]],
      terjualMap: terjualByBarangId,
      options: {
        includeNama: copyIncludeNama,
        includeSisaStok: copyIncludeSisaStok,
        includeTerjual: copyIncludeTerjual,
        rangeDays: copyRangeDays,
      },
    });
  }, [
    selectedItems,
    hasAnyCopyFieldSelected,
    terjualByBarangId,
    copyIncludeNama,
    copyIncludeSisaStok,
    copyIncludeTerjual,
    copyRangeDays,
  ]);

  async function handleCopySelectedNamaStok() {
    if (selectedItems.length === 0 || !hasAnyCopyFieldSelected) return;
    const text = formatSelectedBarangCopyText({
      selectedItems,
      terjualMap: terjualByBarangId,
      options: {
        includeNama: copyIncludeNama,
        includeSisaStok: copyIncludeSisaStok,
        includeTerjual: copyIncludeTerjual,
        rangeDays: copyRangeDays,
      },
    });
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    setCopyStatus(ok ? 'copied' : 'error');
  }

  function renderThresholdControl() {
    if (!isEditingThreshold) {
      return (
        <button
          type="button"
          onClick={() => {
            setThresholdInput(String(lowStockThreshold));
            setThresholdError(null);
            setIsEditingThreshold(true);
          }}
          className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
        >
          <Settings2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
          <span>
            Batas Alert: <strong className="font-mono tabular-nums">{formatAngka(lowStockThreshold)}</strong> unit
          </span>
        </button>
      );
    }

    return (
      <form onSubmit={handleSaveThreshold} className="flex flex-wrap items-center gap-2">
        <label htmlFor="barang-low-stock-threshold" className="text-xs font-medium text-slate-700">
          Batas ≤
        </label>
        <input
          id="barang-low-stock-threshold"
          type="number"
          min={MIN_LOW_STOCK_THRESHOLD}
          max={MAX_LOW_STOCK_THRESHOLD}
          step={1}
          disabled={isUpdatingThreshold}
          value={thresholdInput}
          onChange={(e) => {
            setThresholdInput(e.target.value);
            if (thresholdError) setThresholdError(null);
          }}
          className="min-h-[38px] w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right font-mono text-sm font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
        />
        <span className="text-xs text-slate-600">unit</span>
        <button
          type="submit"
          disabled={isUpdatingThreshold}
          className="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400"
        >
          {isUpdatingThreshold ? 'Menyimpan...' : 'Simpan'}
        </button>
        <button
          type="button"
          disabled={isUpdatingThreshold}
          onClick={() => {
            setIsEditingThreshold(false);
            setThresholdError(null);
            setThresholdInput(String(lowStockThreshold));
          }}
          className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          Batal
        </button>
        {thresholdError && (
          <p role="alert" className="w-full text-xs font-medium text-red-600">
            {thresholdError}
          </p>
        )}
      </form>
    );
  }

  const hasOutOfStock = lowStockSummary.outOfStockItems.length > 0;
  const hasAlerts = lowStockSummary.alertItems.length > 0;

  return (
    <div className="space-y-6">
      {items.length > 0 && hasAlerts && (
        <section
          aria-labelledby="barang-alert-heading"
          className={`rounded-xl border px-5 py-4 ${
            hasOutOfStock
              ? 'border-red-200 bg-red-50/55'
              : 'border-amber-200 bg-amber-50/65'
          }`}
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  hasOutOfStock
                    ? 'bg-red-100 text-red-700'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {hasOutOfStock ? (
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                )}
              </div>
              <div>
                <h2 id="barang-alert-heading" className="text-sm font-semibold text-slate-900">
                  Peringatan Stok Menipis &amp; Habis
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  {lowStockSummary.outOfStockItems.length > 0 && (
                    <span className="font-semibold text-red-700">
                      <span className="font-mono tabular-nums">
                        {formatAngka(lowStockSummary.outOfStockItems.length)}
                      </span>{' '}
                      produk habis
                    </span>
                  )}
                  {lowStockSummary.outOfStockItems.length > 0 &&
                    lowStockSummary.lowStockItems.length > 0 && (
                      <span aria-hidden="true"> · </span>
                    )}
                  {lowStockSummary.lowStockItems.length > 0 && (
                    <span className="font-semibold text-amber-800">
                      <span className="font-mono tabular-nums">
                        {formatAngka(lowStockSummary.lowStockItems.length)}
                      </span>{' '}
                      {lowStockSummary.hasCustomAlertItems ? (
                        <>
                          produk sisa sedikit (default ≤{' '}
                          <span className="font-mono tabular-nums">
                            {formatAngka(lowStockSummary.threshold)}
                          </span>{' '}
                          / batas per produk)
                        </>
                      ) : (
                        <>
                          produk sisa ≤{' '}
                          <span className="font-mono tabular-nums">
                            {formatAngka(lowStockSummary.threshold)}
                          </span>{' '}
                          unit
                        </>
                      )}
                    </span>
                  )}
                  <span aria-hidden="true"> · </span>
                  <span>Atur batas alert per produk langsung di kolom Stok atau pilih untuk belanja grosir.</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {renderThresholdControl()}
              <button
                type="button"
                onClick={() => onToggleStockAlertOnly(!stockAlertOnly)}
                aria-pressed={stockAlertOnly}
                className={`inline-flex min-h-[38px] shrink-0 items-center justify-center whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                  stockAlertOnly
                    ? 'border-amber-700 bg-amber-700 text-white hover:bg-amber-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {stockAlertOnly
                  ? 'Tampilkan Semua Barang'
                  : `Filter Stok Menipis (${formatAngka(lowStockSummary.alertItems.length)})`}
              </button>
              <button
                type="button"
                onClick={handleSelectAlertItemsForBelanja}
                className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Belanja Stok Menipis ({formatAngka(lowStockSummary.alertItems.length)})</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {items.length > 0 && !hasAlerts && (
        <section
          aria-label="Status batas peringatan stok"
          className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-2.5 text-xs text-slate-600">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>
              Seluruh stok barang saat ini berada di atas batas alert
              {lowStockSummary.hasCustomAlertItems
                ? ` (default ${formatAngka(lowStockSummary.threshold)} unit & batas khusus per produk).`
                : ` (${formatAngka(lowStockSummary.threshold)} unit).`}
            </span>
          </div>
          <div className="shrink-0">{renderThresholdControl()}</div>
        </section>
      )}

      {drafts.length > 0 && (
        <section
          aria-labelledby="draft-belanja-heading"
          className="rounded-xl border border-slate-200 bg-white"
        >
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                <ClipboardList className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 id="draft-belanja-heading" className="text-base font-semibold text-slate-900">
                  Draft Daftar Belanja Grosir
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {activeDrafts.length > 0
                    ? `${formatAngka(activeDrafts.length)} draft menunggu barang tiba di toko untuk diteruskan ke stok.`
                    : 'Semua daftar belanja sudah diproses masuk ke stok barang.'}
                </p>
              </div>
            </div>

            <div className="flex border-b border-slate-200 sm:border-b-0">
              <button
                type="button"
                onClick={() => setDraftTab('draft')}
                className={`border-b-2 px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  draftTab === 'draft'
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Draft Aktif ({formatAngka(activeDrafts.length)})
              </button>
              <button
                type="button"
                onClick={() => setDraftTab('selesai')}
                className={`border-b-2 px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  draftTab === 'selesai'
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Masuk Stok ({formatAngka(completedDrafts.length)})
              </button>
            </div>
          </div>

          {visibleDrafts.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-slate-500">
              {draftTab === 'draft'
                ? 'Tidak ada draft daftar belanja yang menunggu barang masuk.'
                : 'Belum ada riwayat daftar belanja yang sudah masuk ke stok.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleDrafts.map((draft) => {
                const isDone = draft.status === 'selesai';
                return (
                  <div
                    key={draft.id}
                    className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <p className="text-sm font-semibold text-slate-900">
                          {draft.catatan || 'Belanja Grosir / Supplier'}
                        </p>
                        <span
                          className={`text-xs font-medium ${
                            isDone ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {isDone ? 'Masuk ke Stok' : 'Menunggu Barang Masuk'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {formatTanggalJam(draft.createdAtIso)}
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono text-slate-700 tabular-nums">
                          {formatAngka(draft.itemCount)} barang
                        </span>
                        <span aria-hidden="true"> · </span>
                        Modal:{' '}
                        <span className="font-mono font-medium text-slate-800 tabular-nums">
                          {formatRupiah(draft.totalBelanjaModal)}
                        </span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {isDone ? (
                        <button
                          type="button"
                          onClick={() => setActiveDraftId(draft.id)}
                          className="inline-flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                        >
                          Lihat Detail
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveDraftId(draft.id)}
                          className="inline-flex min-h-[36px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                        >
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Teruskan ke Data Barang</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <section
        aria-labelledby="daftar-barang-heading"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex flex-col gap-4 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="daftar-barang-heading" className="text-base font-semibold text-slate-900">
              Daftar Barang
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {hasActiveFilter
                ? `Menampilkan ${filteredItems.length} dari ${items.length} barang${
                    stockAlertOnly
                      ? lowStockSummary.hasCustomAlertItems
                        ? ' · Stok Menipis & Habis (batas per produk / default)'
                        : ` · Stok ≤ ${formatAngka(lowStockThreshold)} unit`
                      : ''
                  }${selectedTagLabel ? ` · Tag: ${selectedTagLabel}` : ''}`
                : `Total ${items.length} jenis barang tersimpan`}
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            {onCreateStokOpname && (
              <button
                type="button"
                onClick={() => {
                  setOpnameInitialSelectedIds([]);
                  setOpnameInitialTab('sesi');
                  setIsOpnameModalOpen(true);
                }}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Cek Stok (Opname)
                  {opnameLogs.length > 0 ? ` (${formatAngka(opnameLogs.length)})` : ''}
                </span>
              </button>
            )}

            {hasTimbangItems && onCreateSusut && (
              <button
                type="button"
                onClick={() => {
                  setSusutInitialBarangId(null);
                  setIsSusutModalOpen(true);
                }}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600"
              >
                <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ikan Mati / Susut ({formatAngka(susutLogs.length)})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsJejakWacOpen(true)}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Jejak WAC ({formatAngka(wacLogs.length)})</span>
            </button>

            <div className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Cari nama atau tag barang..."
                aria-label="Cari berdasarkan nama atau tag barang"
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white py-2 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Hapus pencarian"
                  className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-emerald-600"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        {items.length > 0 && (tagSummary.tags.length > 0 || hasAlerts || stockAlertOnly) && (
          <div
            aria-label="Filter daftar barang"
            className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-5 py-3"
          >
            {(hasAlerts || stockAlertOnly) && (
              <>
                <button
                  type="button"
                  onClick={() => onToggleStockAlertOnly(!stockAlertOnly)}
                  aria-pressed={stockAlertOnly}
                  className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    stockAlertOnly
                      ? 'border-amber-700 bg-amber-700 text-white'
                      : 'border-amber-300 bg-amber-50/70 text-amber-800 hover:bg-amber-100'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Stok Menipis &amp; Habis</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      stockAlertOnly ? 'text-amber-100' : 'text-amber-700'
                    }`}
                  >
                    {formatAngka(lowStockSummary.alertItems.length)}
                  </span>
                </button>
                {tagSummary.tags.length > 0 && (
                  <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />
                )}
              </>
            )}

            {tagSummary.tags.length > 0 && (
              <>
                <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                  <Tag className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>Filter Tag:</span>
                </span>

                <button
                  type="button"
                  onClick={() => setSelectedTag('')}
                  aria-pressed={!selectedTag}
                  className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    !selectedTag
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>Semua</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      !selectedTag ? 'text-emerald-100' : 'text-slate-400'
                    }`}
                  >
                    {formatAngka(items.length)}
                  </span>
                </button>

                {tagSummary.tags.map((tag) => {
                  const isActive = selectedTag === tag.key;
                  return (
                    <button
                      key={tag.key}
                      type="button"
                      onClick={() => setSelectedTag(isActive ? '' : tag.key)}
                      aria-pressed={isActive}
                      className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        isActive
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 bg-slate-50/80 text-slate-700 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800'
                      }`}
                    >
                      <span>{tag.label}</span>
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          isActive ? 'text-emerald-100' : 'text-slate-400'
                        }`}
                      >
                        {formatAngka(tag.count)}
                      </span>
                    </button>
                  );
                })}

                {tagSummary.untaggedCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedTag(selectedTag === UNTAGGED_FILTER ? '' : UNTAGGED_FILTER)
                    }
                    aria-pressed={selectedTag === UNTAGGED_FILTER}
                    className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      selectedTag === UNTAGGED_FILTER
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span>Tanpa Tag</span>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        selectedTag === UNTAGGED_FILTER ? 'text-emerald-100' : 'text-slate-400'
                      }`}
                    >
                      {formatAngka(tagSummary.untaggedCount)}
                    </span>
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {items.length > 0 && (
          <div
            className={`flex flex-col gap-3 border-b border-slate-200 px-5 py-3 lg:flex-row lg:items-center lg:justify-between ${
              selectedItems.length > 0
                ? 'md:sticky md:top-0 z-20 border-emerald-200 bg-emerald-50/95 shadow-sm backdrop-blur-xs'
                : 'bg-slate-50/50'
            }`}
          >
            <div className="min-w-0 space-y-2">
              <p className="text-xs text-slate-600">
                {selectedItems.length > 0 ? (
                  <>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      {formatAngka(selectedItems.length)}
                    </span>{' '}
                    barang dipilih — centang data yang ingin disalin atau teruskan ke Cek Stok / Daftar Belanja.
                  </>
                ) : (
                  'Centang satu atau lebih barang pada tabel untuk menyalin nama, sisa stok, dan jumlah terjual atau menyusun daftar belanja.'
                )}
              </p>

              {selectedItems.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                    <span className="font-medium text-slate-700">Isi Salinan:</span>
                    <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 text-slate-800 select-none">
                      <input
                        type="checkbox"
                        checked={copyIncludeNama}
                        onChange={(e) => setCopyIncludeNama(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 accent-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-600"
                      />
                      <span>Nama Barang</span>
                    </label>
                    <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 text-slate-800 select-none">
                      <input
                        type="checkbox"
                        checked={copyIncludeSisaStok}
                        onChange={(e) => setCopyIncludeSisaStok(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 accent-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-600"
                      />
                      <span>Sisa Stok</span>
                    </label>
                    <div className="inline-flex flex-wrap items-center gap-1.5">
                      <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 text-slate-800 select-none">
                        <input
                          type="checkbox"
                          checked={copyIncludeTerjual}
                          onChange={(e) => setCopyIncludeTerjual(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 accent-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-600"
                        />
                        <span>Terjual</span>
                      </label>
                      <select
                        aria-label="Rentang waktu jumlah barang terjual"
                        value={copyRangeDays}
                        onChange={(e) => {
                          const next = Number(e.target.value) as BarangCopyRangeDays;
                          setCopyRangeDays(next);
                          setCopyIncludeTerjual(true);
                        }}
                        className={`min-h-[32px] rounded-md border px-2 py-1 text-xs font-medium transition-colors focus:border-emerald-600 focus:outline-none ${
                          copyIncludeTerjual
                            ? 'border-emerald-300 bg-white text-emerald-900'
                            : 'border-slate-200 bg-white/80 text-slate-600'
                        }`}
                      >
                        {BARANG_COPY_RANGE_OPTIONS.map((opt) => (
                          <option key={opt.days} value={opt.days}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {hasAnyCopyFieldSelected ? (
                    copyPreviewLine && (
                      <p className="truncate text-[11px] text-slate-600">
                        <span className="font-medium text-slate-500">Contoh: </span>
                        <span className="font-mono text-slate-800">{copyPreviewLine}</span>
                      </p>
                    )
                  ) : (
                    <p className="text-[11px] font-medium text-amber-800">
                      Pilih minimal satu isi salinan (Nama Barang, Sisa Stok, atau Terjual).
                    </p>
                  )}
                </div>
              )}

              {copyStatus === 'copied' && selectedItems.length > 0 && (
                <p
                  role="status"
                  className="flex items-center gap-1.5 text-xs font-medium text-emerald-700"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {formatAngka(selectedItems.length)} baris data barang berhasil disalin ke clipboard.
                  </span>
                </p>
              )}
              {copyStatus === 'error' && (
                <p
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-red-600"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Browser memblokir akses clipboard. Coba lagi atau buka melalui Buat Daftar Belanja.</span>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {selectedItems.length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="inline-flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                  >
                    Bersihkan Pilihan
                  </button>
                  <button
                    type="button"
                    disabled={!hasAnyCopyFieldSelected}
                    onClick={handleCopySelectedNamaStok}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 ${
                      copyStatus === 'copied'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-white text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/70 hover:text-emerald-800'
                    }`}
                  >
                    {copyStatus === 'copied' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    )}
                    <span>
                      {copyStatus === 'copied'
                        ? 'Tersalin!'
                        : `Salin (${formatAngka(selectedItems.length)})`}
                    </span>
                  </button>
                  {onCreateStokOpname && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpnameInitialSelectedIds(selectedIds);
                        setOpnameInitialTab('sesi');
                        setIsOpnameModalOpen(true);
                      }}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Cek Stok ({formatAngka(selectedItems.length)})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsBelanjaModalOpen(true)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Buat Daftar Belanja ({formatAngka(selectedItems.length)})</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsBelanjaModalOpen(true)}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                >
                  <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Buat Daftar Belanja</span>
                </button>
              )}
            </div>
          </div>
        )}

        {items.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">Belum ada data barang</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              Mulai catat barang toko Anda dengan menekan tombol Tambah Barang di bawah ini.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tambah Barang</span>
              </button>
              <button
                type="button"
                onClick={() => setIsBelanjaModalOpen(true)}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                <span>Daftar Belanja Grosir</span>
              </button>
            </div>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">
              {stockAlertOnly && !normalizedQuery && !selectedTagLabel
                ? 'Tidak ada barang dengan stok menipis atau habis'
                : 'Barang tidak ditemukan'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              {stockAlertOnly && !normalizedQuery && !selectedTagLabel
                ? lowStockSummary.hasCustomAlertItems
                  ? 'Seluruh barang saat ini berada di atas batas alert masing-masing.'
                  : `Seluruh barang saat ini memiliki stok di atas batas ${formatAngka(lowStockThreshold)} unit.`
                : normalizedQuery && selectedTagLabel
                  ? `Tidak ada barang dengan tag "${selectedTagLabel}" yang cocok dengan "${searchQuery.trim()}".`
                  : selectedTagLabel
                    ? `Tidak ada barang yang memiliki tag "${selectedTagLabel}".`
                    : stockAlertOnly
                      ? `Tidak ada barang stok menipis yang cocok dengan filter aktif.`
                      : `Tidak ada barang yang cocok dengan "${searchQuery.trim()}".`}
            </p>
            <div className="mt-5">
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setSelectedTag('');
                  onToggleStockAlertOnly(false);
                }}
                className="inline-flex min-h-[40px] items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                Reset Filter &amp; Pencarian
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th scope="col" className="w-11 px-3 py-3 text-center">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={handleToggleSelectAllFiltered}
                      aria-label="Pilih semua barang yang ditampilkan"
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                    />
                  </th>
                  <th scope="col" className="w-10 px-2 py-3">
                    No.
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Nama Barang
                  </th>
                  <th
                    scope="col"
                    title="WAC / HPP Modal (Protected)"
                    className="px-3 py-3 text-right whitespace-nowrap"
                  >
                    <span className="inline-flex items-center justify-end gap-1">
                      <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      <span>HPP Modal (WAC)</span>
                    </span>
                  </th>
                  <th scope="col" className="px-3 py-3 text-right whitespace-nowrap">
                    Harga Jual
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Stok
                  </th>
                  <th scope="col" className="px-3 py-3 text-right whitespace-nowrap">
                    Selisih
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Keterangan
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((item, index) => {
                  const selisih = hitungSelisihHarga(item.hargaJual, item.hargaModal);
                  const isSelected = selectedIdSet.has(item.id);
                  const isTimbang = Boolean(item.timbangConfig);
                  const stockStatus = getBarangLowStockStatus(item, lowStockThreshold);
                  const effectiveThreshold = getEffectiveLowStockThreshold(
                    item.batasAlert,
                    lowStockThreshold,
                    isTimbang
                  );
                  const hasCustomAlert = item.batasAlert !== null;
                  const isEditingThisAlert = editingItemAlertId === item.id;
                  const isSavingThisAlert = savingItemAlertId === item.id;

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-emerald-50/40 hover:bg-emerald-50/70'
                          : stockStatus === 'habis'
                            ? 'bg-red-50/25 hover:bg-red-50/45'
                            : stockStatus === 'menipis'
                              ? 'bg-amber-50/25 hover:bg-amber-50/45'
                              : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleItem(item.id)}
                          aria-label={`Pilih ${item.nama} untuk daftar belanja`}
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                        />
                      </td>
                      <td className="px-2 py-3 font-mono text-xs text-slate-500 tabular-nums">
                        {index + 1}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900">{item.nama}</div>
                        {isTimbang && (
                          <div className="mt-0.5 text-[11px] font-medium text-sky-700">
                            Timbang: kg / ons / gram
                          </div>
                        )}
                        {item.eceranConfig && (
                          <div className="mt-0.5 text-[11px] font-medium text-emerald-700">
                            Ecer: {formatEceranRateSummary(item.eceranConfig)}
                          </div>
                        )}
                        {item.tags.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.tags.map((tag) => {
                              const tagKey = tag.toLowerCase();
                              const isTagActive = selectedTag === tagKey;
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() =>
                                    setSelectedTag(isTagActive ? '' : tagKey)
                                  }
                                  title={
                                    isTagActive
                                      ? `Hapus filter tag ${tag}`
                                      : `Filter berdasarkan tag ${tag}`
                                  }
                                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                                    isTagActive
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
                                  }`}
                                >
                                  {tag}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono whitespace-nowrap text-slate-700 tabular-nums">
                        {formatRupiah(item.hargaModal)}
                        {isTimbang && (
                          <span className="font-sans text-[11px] font-normal text-slate-400">
                            /kg
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono whitespace-nowrap text-slate-700 tabular-nums">
                        {formatRupiah(item.hargaJual)}
                        {isTimbang && (
                          <span className="font-sans text-[11px] font-normal text-slate-400">
                            /kg
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div
                          className={`font-mono whitespace-nowrap font-semibold tabular-nums ${
                            stockStatus === 'habis'
                              ? 'text-red-700'
                              : stockStatus === 'menipis'
                                ? 'text-amber-700'
                                : 'font-medium text-slate-900'
                          }`}
                        >
                          {formatStokRokokDisplay(item)}
                        </div>
                        {isTimbang && item.stok >= 1000 && (
                          <div className="mt-0.5 font-mono text-[11px] whitespace-nowrap text-slate-500 tabular-nums">
                            {formatAngka(item.stok)} g
                          </div>
                        )}
                        {item.eceranConfig && (
                          <div className="mt-0.5 font-mono text-[11px] whitespace-nowrap text-slate-500 tabular-nums">
                            {formatAngka(getTotalBatang(item))} btg ·{' '}
                            {formatAngka(item.eceranConfig.isiPerBungkus)}/bks
                          </div>
                        )}
                        {stockStatus === 'habis' && (
                          <div className="mt-0.5 inline-flex items-center justify-end gap-1 text-[11px] font-medium text-red-600">
                            <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Stok habis</span>
                          </div>
                        )}
                        {stockStatus === 'menipis' && (
                          <div className="mt-0.5 inline-flex items-center justify-end gap-1 text-[11px] font-medium text-amber-700">
                            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Sisa sedikit</span>
                          </div>
                        )}
                        {onUpdateBarangBatasAlert && (
                          <div className="mt-1">
                            {isEditingThisAlert ? (
                              <form
                                onSubmit={(e) => handleSaveItemAlert(e, item)}
                                className="flex flex-col items-end gap-1"
                              >
                                <div className="flex items-center justify-end gap-1">
                                  <input
                                    type={isTimbang ? 'text' : 'number'}
                                    inputMode={isTimbang ? 'decimal' : 'numeric'}
                                    min={isTimbang ? undefined : MIN_PRODUCT_ALERT_THRESHOLD}
                                    max={isTimbang ? undefined : MAX_LOW_STOCK_THRESHOLD}
                                    step={isTimbang ? undefined : 1}
                                    autoFocus
                                    disabled={isSavingThisAlert}
                                    value={itemAlertInput}
                                    onChange={(e) => {
                                      setItemAlertInput(e.target.value);
                                      if (itemAlertError) setItemAlertError(null);
                                    }}
                                    placeholder={
                                      isTimbang
                                        ? `${lowStockThreshold} kg`
                                        : String(lowStockThreshold)
                                    }
                                    aria-label={`Batas alert stok ${item.nama}${isTimbang ? ' (kg)' : ''}`}
                                    className="h-8 w-16 rounded border border-slate-300 bg-white px-1.5 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                                  />
                                  <button
                                    type="submit"
                                    disabled={isSavingThisAlert}
                                    className="inline-flex h-8 items-center rounded bg-emerald-600 px-2.5 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:bg-emerald-400"
                                  >
                                    {isSavingThisAlert ? '...' : 'Simpan'}
                                  </button>
                                  {hasCustomAlert && (
                                    <button
                                      type="button"
                                      disabled={isSavingThisAlert}
                                      onClick={() => handleResetItemAlert(item.id)}
                                      title="Kembalikan ke batas default toko"
                                      className="inline-flex h-8 items-center rounded border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                                    >
                                      Default
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={isSavingThisAlert}
                                    onClick={() => {
                                      setEditingItemAlertId(null);
                                      setItemAlertError(null);
                                    }}
                                    aria-label={`Batal atur batas alert ${item.nama}`}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                                  >
                                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                                {itemAlertError && (
                                  <p role="alert" className="text-[11px] font-medium text-red-600">
                                    {itemAlertError}
                                  </p>
                                )}
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingItemAlertId(item.id);
                                  setItemAlertInput(
                                    item.batasAlert !== null
                                      ? isTimbang
                                        ? String(item.batasAlert / TIMBANG_GRAM_PER_KG)
                                        : String(item.batasAlert)
                                      : ''
                                  );
                                  setItemAlertError(null);
                                }}
                                title={
                                  isTimbang
                                    ? hasCustomAlert
                                      ? `Batas alert khusus produk ini (${formatBeratGram(effectiveThreshold)}). Klik untuk ubah (dalam kg).`
                                      : `Mengikuti batas default (${formatBeratGram(effectiveThreshold)}). Klik untuk set manual dalam kg.`
                                    : hasCustomAlert
                                      ? `Batas alert khusus produk ini (${formatAngka(effectiveThreshold)} ${item.eceranConfig ? 'bungkus' : 'unit'}). Klik untuk ubah.`
                                      : `Mengikuti batas default (${formatAngka(effectiveThreshold)} ${item.eceranConfig ? 'bungkus' : 'unit'}). Klik untuk set manual.`
                                }
                                className={`inline-flex min-h-[30px] items-center justify-end gap-1 rounded px-1.5 py-1 text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                                  hasCustomAlert
                                    ? 'font-medium text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800'
                                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'
                                }`}
                              >
                                <Bell className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span className="font-mono whitespace-nowrap tabular-nums">
                                  {isTimbang
                                    ? hasCustomAlert
                                      ? `Batas: ${formatBeratGram(effectiveThreshold)}`
                                      : `Default: ${formatBeratGram(effectiveThreshold)}`
                                    : hasCustomAlert
                                      ? `Batas: ${formatAngka(effectiveThreshold)}${item.eceranConfig ? ' bks' : ''}`
                                      : `Default: ${formatAngka(effectiveThreshold)}${item.eceranConfig ? ' bks' : ''}`}
                                </span>
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono whitespace-nowrap font-medium tabular-nums ${
                          selisih > 0
                            ? 'text-emerald-700'
                            : selisih < 0
                              ? 'text-red-600'
                              : 'text-slate-600'
                        }`}
                      >
                        {formatRupiah(selisih)}
                        {isTimbang && (
                          <span className="font-sans text-[11px] font-normal text-slate-400">
                            /kg
                          </span>
                        )}
                      </td>
                      <td
                        className="max-w-[150px] truncate px-3 py-3 text-slate-600"
                        title={item.keterangan || undefined}
                      >
                        {item.keterangan ? item.keterangan : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {isTimbang && onCreateSusut && (
                            <button
                              type="button"
                              onClick={() => {
                                setSusutInitialBarangId(item.id);
                                setIsSusutModalOpen(true);
                              }}
                              aria-label={`Catat ikan mati atau susut ${item.nama}`}
                              className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600"
                            >
                              <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Susut</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenKoreksiHpp(item)}
                            aria-label={`Koreksi HPP Resmi ${item.nama}`}
                            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Koreksi HPP</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenEditModal(item)}
                            aria-label={`Edit ${item.nama}`}
                            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDelete(item)}
                            aria-label={`Hapus ${item.nama}`}
                            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <BelanjaGrosirModal
          isOpen={isBelanjaModalOpen}
          selectedItems={selectedItems}
          allItems={items}
          isSavingDraft={isSubmitting}
          onClose={() => setIsBelanjaModalOpen(false)}
          onAddExistingItem={handleAddToBelanja}
          onRemoveItem={handleRemoveFromBelanja}
          onSaveDraft={handleSaveDraftFromModal}
        />

        <DraftBelanjaModal
          draft={activeDraft}
          uid={uid}
          catalogItems={items}
          isSubmitting={isSubmitting}
          onClose={() => setActiveDraftId(null)}
          onRemoveItem={onRemoveDraftItem}
          onSaveEdits={onUpdateDraftBelanja}
          onApproveToStock={onApproveDraftBelanja}
          onDeleteDraft={onDeleteDraftBelanja}
        />

        <JejakWacModal
          isOpen={isJejakWacOpen}
          logs={wacLogs}
          items={items}
          onClose={() => setIsJejakWacOpen(false)}
        />

        {onCreateSusut && onDeleteSusut && (
          <SusutIkanModal
            isOpen={isSusutModalOpen}
            items={items}
            susutLogs={susutLogs}
            initialBarangId={susutInitialBarangId}
            onClose={() => setIsSusutModalOpen(false)}
            onCreateSusut={onCreateSusut}
            onDeleteSusut={onDeleteSusut}
          />
        )}

        {onCreateStokOpname && (
          <StokOpnameModal
            isOpen={isOpnameModalOpen}
            uid={uid}
            items={items}
            opnameLogs={opnameLogs}
            initialSelectedIds={opnameInitialSelectedIds}
            initialTab={opnameInitialTab}
            isSubmitting={isSubmitting}
            onClose={() => setIsOpnameModalOpen(false)}
            onSaveOpname={onCreateStokOpname}
          />
        )}
      </section>
    </div>
  );
}
