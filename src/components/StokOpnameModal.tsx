import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  History,
  RotateCcw,
  Search,
  Tag,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { fetchStokOpnameItems } from '../services/inventoryService';
import {
  BarangItem,
  CreateStokOpnamePayload,
  StokOpnameCakupanMode,
  StokOpnameHeader,
  StokOpnameItem,
  StokOpnameItemPreview,
  TIMBANG_GRAM_PER_KG,
  WeightSaleUnitType,
  formatAngka,
  formatOpnameStockCountLabel,
  formatRupiah,
  formatSelisihOpnameLabel,
  formatStokOpnameCopyText,
  formatStokRokokDisplay,
  formatTanggalJam,
  getTodayInputDateString,
  hitungPreviewOpnameItem,
  parseBeratDesimal,
  toGramFromWeightUnit,
} from '../types/inventory';

interface StokOpnameModalProps {
  isOpen: boolean;
  uid: string;
  items: BarangItem[];
  opnameLogs: StokOpnameHeader[];
  initialSelectedIds?: string[];
  initialTab?: 'sesi' | 'riwayat';
  isSubmitting: boolean;
  onClose: () => void;
  onSaveOpname: (payload: CreateStokOpnamePayload) => Promise<string | null>;
}

interface DraftRowInput {
  stokRaw: string;
  sisaBatangRaw: string;
  weightUnit: WeightSaleUnitType;
}

type RowStatusFilter = 'semua' | 'belum' | 'selisih' | 'cocok';

const UNTAGGED_KEY = '__untagged__';

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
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

export const StokOpnameModal: React.FC<StokOpnameModalProps> = ({
  isOpen,
  uid,
  items,
  opnameLogs,
  initialSelectedIds = [],
  initialTab = 'sesi',
  isSubmitting,
  onClose,
  onSaveOpname,
}) => {
  const [activeTab, setActiveTab] = useState<'sesi' | 'riwayat'>('sesi');
  const [cakupanMode, setCakupanMode] = useState<StokOpnameCakupanMode>('semua');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [pickerSearch, setPickerSearch] = useState('');
  const [isPickerExpanded, setIsPickerExpanded] = useState(false);

  const [rowSearch, setRowSearch] = useState('');
  const [rowFilter, setRowFilter] = useState<RowStatusFilter>('semua');
  const [tanggal, setTanggal] = useState(getTodayInputDateString());
  const [catatan, setCatatan] = useState('');
  const [draftInputs, setDraftInputs] = useState<Record<string, DraftRowInput>>({});
  const [confirmSaveStep, setConfirmSaveStep] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saveSuccessBanner, setSaveSuccessBanner] = useState<string | null>(null);

  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const [logItemsCache, setLogItemsCache] = useState<Record<string, StokOpnameItem[]>>({});
  const [loadingLogId, setLoadingLogId] = useState<string | null>(null);
  const [logError, setLogError] = useState<string | null>(null);
  const [detailOnlySelisih, setDetailOnlySelisih] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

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
  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    const validPreselected = initialSelectedIds.filter((id) => itemById.has(id));
    if (validPreselected.length > 0) {
      setCakupanMode('pilihan');
      setPickedIds(validPreselected);
      setIsPickerExpanded(false);
    } else {
      setCakupanMode('semua');
      setPickedIds([]);
      setIsPickerExpanded(true);
    }
    setSelectedTags([]);
    setPickerSearch('');
    setRowSearch('');
    setRowFilter('semua');
    setTanggal(getTodayInputDateString());
    setCatatan('');
    setDraftInputs({});
    setConfirmSaveStep(false);
    setFormError(null);
    setSaveSuccessBanner(null);
    setSelectedLogId(opnameLogs[0]?.id ?? null);
    setDetailOnlySelisih(false);
    setCopyStatus('idle');
    setLogError(null);
    // Reset only on open transition
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  useEffect(() => {
    if (copyStatus === 'idle') return;
    const timer = window.setTimeout(() => setCopyStatus('idle'), 2200);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'riwayat' || !selectedLogId || !uid) return;
    if (logItemsCache[selectedLogId]) return;

    let cancelled = false;
    setLoadingLogId(selectedLogId);
    setLogError(null);

    fetchStokOpnameItems(uid, selectedLogId)
      .then((rows) => {
        if (cancelled) return;
        setLogItemsCache((prev) => ({ ...prev, [selectedLogId]: rows }));
      })
      .catch((err) => {
        if (cancelled) return;
        setLogError(
          err instanceof Error ? err.message : 'Gagal memuat rincian riwayat opname.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingLogId((curr) => (curr === selectedLogId ? null : curr));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, selectedLogId, uid, logItemsCache]);

  const scopedItems = useMemo(() => {
    let base: BarangItem[] = [];
    if (cakupanMode === 'semua') {
      base = items;
    } else if (cakupanMode === 'tag') {
      if (selectedTags.length === 0) {
        base = [];
      } else {
        const tagSet = new Set(selectedTags);
        base = items.filter((item) => {
          if (item.tags.length === 0) {
            return tagSet.has(UNTAGGED_KEY);
          }
          return item.tags.some((t) => tagSet.has(t.toLowerCase()));
        });
      }
    } else {
      const pickedSet = new Set(pickedIds);
      base = items.filter((item) => pickedSet.has(item.id));
    }

    return [...base].sort((a, b) => a.nama.localeCompare(b.nama, 'id-ID'));
  }, [items, cakupanMode, selectedTags, pickedIds]);

  const pickerFilteredItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    const sorted = [...items].sort((a, b) => a.nama.localeCompare(b.nama, 'id-ID'));
    if (!q) return sorted;
    return sorted.filter(
      (item) =>
        item.nama.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [items, pickerSearch]);

  const rowEvaluations = useMemo(() => {
    const map = new Map<
      string,
      {
        hasInput: boolean;
        error: string | null;
        preview: StokOpnameItemPreview | null;
      }
    >();

    for (const item of scopedItems) {
      const draft = draftInputs[item.id];
      const rawStok = draft?.stokRaw.trim() ?? '';
      const rawSisa = draft?.sisaBatangRaw.trim() ?? '';
      const unit = draft?.weightUnit ?? 'kg';

      if (item.timbangConfig) {
        if (!rawStok) {
          map.set(item.id, { hasInput: false, error: null, preview: null });
          continue;
        }
        const parsed = parseBeratDesimal(rawStok);
        if (parsed === null || parsed < 0) {
          map.set(item.id, {
            hasInput: true,
            error: 'Masukkan angka berat yang valid (>= 0).',
            preview: null,
          });
          continue;
        }
        if (unit === 'gram' && !Number.isInteger(parsed)) {
          map.set(item.id, {
            hasInput: true,
            error: 'Satuan gram harus bilangan bulat.',
            preview: null,
          });
          continue;
        }
        const gramFisik =
          parsed === 0
            ? 0
            : unit === 'gram'
              ? Math.round(parsed)
              : toGramFromWeightUnit(parsed, unit);
        if (gramFisik > 100_000_000) {
          map.set(item.id, {
            hasInput: true,
            error: 'Berat melebihi batas maksimum.',
            preview: null,
          });
          continue;
        }
        map.set(item.id, {
          hasInput: true,
          error: null,
          preview: hitungPreviewOpnameItem(item, gramFisik, 0),
        });
        continue;
      }

      if (item.eceranConfig) {
        if (!rawStok && !rawSisa) {
          map.set(item.id, { hasInput: false, error: null, preview: null });
          continue;
        }
        const parsedBks = rawStok === '' ? 0 : Number(rawStok);
        const parsedSisa = rawSisa === '' ? 0 : Number(rawSisa);
        if (
          !Number.isFinite(parsedBks) ||
          !Number.isInteger(parsedBks) ||
          parsedBks < 0
        ) {
          map.set(item.id, {
            hasInput: true,
            error: 'Jumlah bungkus harus bilangan bulat >= 0.',
            preview: null,
          });
          continue;
        }
        if (
          !Number.isFinite(parsedSisa) ||
          !Number.isInteger(parsedSisa) ||
          parsedSisa < 0 ||
          parsedSisa >= item.eceranConfig.isiPerBungkus
        ) {
          map.set(item.id, {
            hasInput: true,
            error: `Sisa batang harus 0–${item.eceranConfig.isiPerBungkus - 1}.`,
            preview: null,
          });
          continue;
        }
        map.set(item.id, {
          hasInput: true,
          error: null,
          preview: hitungPreviewOpnameItem(item, parsedBks, parsedSisa),
        });
        continue;
      }

      if (!rawStok) {
        map.set(item.id, { hasInput: false, error: null, preview: null });
        continue;
      }
      const parsedUnit = Number(rawStok);
      if (
        !Number.isFinite(parsedUnit) ||
        !Number.isInteger(parsedUnit) ||
        parsedUnit < 0
      ) {
        map.set(item.id, {
          hasInput: true,
          error: 'Stok fisik harus bilangan bulat >= 0.',
          preview: null,
        });
        continue;
      }
      map.set(item.id, {
        hasInput: true,
        error: null,
        preview: hitungPreviewOpnameItem(item, parsedUnit, 0),
      });
    }

    return map;
  }, [scopedItems, draftInputs]);

  const sessionSummary = useMemo(() => {
    let totalDicek = 0;
    let totalCocok = 0;
    let totalSelisihLebih = 0;
    let totalSelisihKurang = 0;
    let totalNilaiSelisih = 0;
    let totalErrorRows = 0;
    const validEntries: Array<{
      barangId: string;
      stokFisik: number;
      sisaBatangFisik: number;
    }> = [];

    for (const item of scopedItems) {
      const ev = rowEvaluations.get(item.id);
      if (!ev || !ev.hasInput) continue;
      if (ev.error || !ev.preview) {
        totalErrorRows += 1;
        continue;
      }
      totalDicek += 1;
      if (ev.preview.status === 'cocok') totalCocok += 1;
      else if (ev.preview.status === 'lebih') totalSelisihLebih += 1;
      else totalSelisihKurang += 1;
      totalNilaiSelisih += ev.preview.nilaiSelisihModal;
      validEntries.push({
        barangId: item.id,
        stokFisik: ev.preview.stokFisik,
        sisaBatangFisik: ev.preview.sisaBatangFisik,
      });
    }

    return {
      totalScope: scopedItems.length,
      totalDicek,
      totalCocok,
      totalSelisihLebih,
      totalSelisihKurang,
      totalChanged: totalSelisihLebih + totalSelisihKurang,
      totalNilaiSelisih,
      totalErrorRows,
      validEntries,
    };
  }, [scopedItems, rowEvaluations]);

  const visibleRows = useMemo(() => {
    const q = rowSearch.trim().toLowerCase();
    return scopedItems.filter((item) => {
      if (q) {
        const matchText =
          item.nama.toLowerCase().includes(q) ||
          item.tags.some((t) => t.toLowerCase().includes(q));
        if (!matchText) return false;
      }

      const ev = rowEvaluations.get(item.id);
      if (rowFilter === 'belum') return !ev?.hasInput;
      if (rowFilter === 'selisih')
        return Boolean(ev?.preview && ev.preview.status !== 'cocok');
      if (rowFilter === 'cocok')
        return Boolean(ev?.preview && ev.preview.status === 'cocok');
      return true;
    });
  }, [scopedItems, rowSearch, rowFilter, rowEvaluations]);

  const cakupanLabel = useMemo(() => {
    if (cakupanMode === 'semua') return `Semua Barang (${formatAngka(items.length)})`;
    if (cakupanMode === 'tag') {
      if (selectedTags.length === 0) return 'Per Tag (Belum dipilih)';
      const labels = selectedTags.map((key) => {
        if (key === UNTAGGED_KEY) return 'Tanpa Tag';
        const match = tagSummary.tags.find((t) => t.key === key);
        return match?.label ?? key;
      });
      return `Tag: ${labels.join(', ')}`.slice(0, 120);
    }
    return `Barang Tertentu (${formatAngka(scopedItems.length)} produk)`;
  }, [cakupanMode, items.length, selectedTags, tagSummary.tags, scopedItems.length]);

  const selectedLogHeader = useMemo(
    () => opnameLogs.find((log) => log.id === selectedLogId) ?? opnameLogs[0] ?? null,
    [opnameLogs, selectedLogId]
  );

  const selectedLogItems = useMemo(() => {
    if (!selectedLogHeader) return [];
    const list = logItemsCache[selectedLogHeader.id] ?? [];
    if (!detailOnlySelisih) return list;
    return list.filter((item) => item.status !== 'cocok');
  }, [selectedLogHeader, logItemsCache, detailOnlySelisih]);

  if (!isOpen) return null;

  function updateDraftRow(barangId: string, patch: Partial<DraftRowInput>) {
    setConfirmSaveStep(false);
    setFormError(null);
    setDraftInputs((prev) => {
      const current = prev[barangId] ?? {
        stokRaw: '',
        sisaBatangRaw: '',
        weightUnit: 'kg' as WeightSaleUnitType,
      };
      return {
        ...prev,
        [barangId]: { ...current, ...patch },
      };
    });
  }

  function handleSetSameAsSystem(item: BarangItem) {
    setConfirmSaveStep(false);
    setFormError(null);
    if (item.timbangConfig) {
      const unit: WeightSaleUnitType =
        item.stok > 0 && item.stok < TIMBANG_GRAM_PER_KG ? 'gram' : 'kg';
      const raw =
        unit === 'gram'
          ? String(item.stok)
          : String(Number((item.stok / TIMBANG_GRAM_PER_KG).toFixed(3)));
      updateDraftRow(item.id, {
        stokRaw: raw,
        sisaBatangRaw: '',
        weightUnit: unit,
      });
      return;
    }
    if (item.eceranConfig) {
      updateDraftRow(item.id, {
        stokRaw: String(item.stok),
        sisaBatangRaw: String(item.eceranConfig.sisaBatang),
      });
      return;
    }
    updateDraftRow(item.id, {
      stokRaw: String(item.stok),
      sisaBatangRaw: '',
    });
  }

  function handleClearRow(barangId: string) {
    setConfirmSaveStep(false);
    setDraftInputs((prev) => {
      if (!(barangId in prev)) return prev;
      const next = { ...prev };
      delete next[barangId];
      return next;
    });
  }

  function toggleTagSelection(tagKey: string) {
    setConfirmSaveStep(false);
    setSelectedTags((prev) =>
      prev.includes(tagKey) ? prev.filter((t) => t !== tagKey) : [...prev, tagKey]
    );
  }

  function togglePickedItem(barangId: string) {
    setConfirmSaveStep(false);
    setPickedIds((prev) =>
      prev.includes(barangId) ? prev.filter((id) => id !== barangId) : [...prev, barangId]
    );
  }

  async function handleExecuteSave() {
    setFormError(null);
    if (sessionSummary.totalErrorRows > 0) {
      setFormError('Perbaiki input stok fisik yang masih tidak valid sebelum menyimpan.');
      setConfirmSaveStep(false);
      return;
    }
    if (sessionSummary.validEntries.length === 0) {
      setFormError('Isi stok fisik minimal untuk 1 produk terlebih dahulu.');
      setConfirmSaveStep(false);
      return;
    }

    const now = new Date();
    const parts = tanggal.split('-').map(Number);
    const isoTanggal =
      parts.length === 3 && parts.every((n) => Number.isFinite(n))
        ? new Date(
            parts[0],
            parts[1] - 1,
            parts[2],
            now.getHours(),
            now.getMinutes(),
            now.getSeconds()
          ).toISOString()
        : now.toISOString();

    const createdId = await onSaveOpname({
      cakupanMode,
      cakupanLabel,
      catatan: catatan.trim(),
      tanggal: isoTanggal,
      entries: sessionSummary.validEntries,
    });

    if (createdId) {
      setDraftInputs({});
      setCatatan('');
      setConfirmSaveStep(false);
      setSaveSuccessBanner(
        `Opname tersimpan (${formatAngka(sessionSummary.totalDicek)} produk dicek, ${formatAngka(sessionSummary.totalChanged)} stok diperbarui).`
      );
      setSelectedLogId(createdId);
      setActiveTab('riwayat');
    }
  }

  function handlePrimarySaveClick() {
    setFormError(null);
    if (sessionSummary.totalErrorRows > 0) {
      setFormError('Masih ada baris dengan angka tidak valid. Silakan periksa kembali.');
      return;
    }
    if (sessionSummary.validEntries.length === 0) {
      setFormError('Isi stok fisik minimal untuk 1 produk terlebih dahulu.');
      return;
    }
    if (sessionSummary.totalChanged > 0 && !confirmSaveStep) {
      setConfirmSaveStep(true);
      return;
    }
    void handleExecuteSave();
  }

  async function handleCopyLogSummary() {
    if (!selectedLogHeader) return;
    const allItems = logItemsCache[selectedLogHeader.id] ?? [];
    const text = formatStokOpnameCopyText(selectedLogHeader, allItems);
    const ok = await copyTextToClipboard(text);
    setCopyStatus(ok ? 'copied' : 'error');
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stok-opname-modal-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="stok-opname-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                Cek Stok Barang (Stock Opname)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Bandingkan stok fisik di toko dengan stok sistem, lalu sesuaikan stok dan catat riwayatnya.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Tutup modal cek stok"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('sesi');
                setSaveSuccessBanner(null);
              }}
              className={`inline-flex min-h-[42px] items-center gap-2 border-b-2 px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'sesi'
                  ? 'border-emerald-600 text-emerald-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              <span>Sesi Cek Stok</span>
              {sessionSummary.totalDicek > 0 && (
                <span className="font-mono text-[11px] text-emerald-700 tabular-nums">
                  ({formatAngka(sessionSummary.totalDicek)})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('riwayat')}
              className={`inline-flex min-h-[42px] items-center gap-2 border-b-2 px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'riwayat'
                  ? 'border-emerald-600 text-emerald-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="h-4 w-4" aria-hidden="true" />
              <span>Riwayat Opname</span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                ({formatAngka(opnameLogs.length)})
              </span>
            </button>
          </div>
        </div>

        {/* Tab 1: Active Check Session */}
        {activeTab === 'sesi' && (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Scope & Session Metadata */}
              <div className="space-y-3 border-b border-slate-200 pb-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs font-medium text-slate-600">
                      Cakupan Cek:
                    </span>
                    <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() => setCakupanMode('semua')}
                        className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          cakupanMode === 'semua'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Semua Barang ({formatAngka(items.length)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCakupanMode('tag')}
                        className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          cakupanMode === 'tag'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Per Tag / Kategori
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCakupanMode('pilihan');
                          if (pickedIds.length === 0) setIsPickerExpanded(true);
                        }}
                        className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          cakupanMode === 'pilihan'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Barang Tertentu ({formatAngka(pickedIds.length)})
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:w-[430px]">
                    <div>
                      <label htmlFor="opname-tanggal" className="sr-only">
                        Tanggal Opname
                      </label>
                      <input
                        id="opname-tanggal"
                        type="date"
                        value={tanggal}
                        onChange={(e) => setTanggal(e.target.value)}
                        className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="opname-catatan" className="sr-only">
                        Catatan Opname
                      </label>
                      <input
                        id="opname-catatan"
                        type="text"
                        maxLength={300}
                        value={catatan}
                        onChange={(e) => setCatatan(e.target.value)}
                        placeholder="Catatan opname (opsional)..."
                        className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Tag Selector when mode = 'tag' */}
                {cakupanMode === 'tag' && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 mr-1">
                      <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Pilih Tag:</span>
                    </span>
                    {tagSummary.tags.length === 0 && tagSummary.untaggedCount === 0 ? (
                      <span className="text-xs text-slate-500">Belum ada barang.</span>
                    ) : (
                      <>
                        {tagSummary.tags.map((t) => {
                          const active = selectedTags.includes(t.key);
                          return (
                            <button
                              key={t.key}
                              type="button"
                              onClick={() => toggleTagSelection(t.key)}
                              aria-pressed={active}
                              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                                active
                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <span>{t.label}</span>
                              <span
                                className={`font-mono text-[11px] tabular-nums ${
                                  active ? 'text-emerald-100' : 'text-slate-400'
                                }`}
                              >
                                {formatAngka(t.count)}
                              </span>
                            </button>
                          );
                        })}
                        {tagSummary.untaggedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleTagSelection(UNTAGGED_KEY)}
                            aria-pressed={selectedTags.includes(UNTAGGED_KEY)}
                            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                              selectedTags.includes(UNTAGGED_KEY)
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span>Tanpa Tag</span>
                            <span
                              className={`font-mono text-[11px] tabular-nums ${
                                selectedTags.includes(UNTAGGED_KEY)
                                  ? 'text-emerald-100'
                                  : 'text-slate-400'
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

                {/* Specific Items Picker when mode = 'pilihan' */}
                {cakupanMode === 'pilihan' && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-700">
                        Terpilih{' '}
                        <strong className="font-mono text-slate-900 tabular-nums">
                          {formatAngka(pickedIds.length)}
                        </strong>{' '}
                        dari {formatAngka(items.length)} barang
                      </span>
                      <div className="flex items-center gap-2">
                        {pickedIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setPickedIds([])}
                            className="text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            Kosongkan Pilihan
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setIsPickerExpanded((v) => !v)}
                          className="inline-flex min-h-[30px] items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {isPickerExpanded ? 'Sembunyikan Pemilih' : 'Ubah Pilihan Barang'}
                        </button>
                      </div>
                    </div>

                    {isPickerExpanded && (
                      <div className="space-y-2">
                        <div className="relative">
                          <Search
                            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            value={pickerSearch}
                            onChange={(e) => setPickerSearch(e.target.value)}
                            placeholder="Cari nama barang untuk dicentang..."
                            className="min-h-[36px] w-full rounded-lg border border-slate-200 bg-white py-1 pr-8 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                          />
                          {pickerSearch && (
                            <button
                              type="button"
                              onClick={() => setPickerSearch('')}
                              aria-label="Hapus pencarian pilihan"
                              className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                          {pickerFilteredItems.map((item) => {
                            const checked = pickedIds.includes(item.id);
                            return (
                              <label
                                key={item.id}
                                className={`flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                                  checked
                                    ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span className="flex min-w-0 items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => togglePickedItem(item.id)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                                  />
                                  <span className="truncate font-medium">{item.nama}</span>
                                </span>
                                <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                                  {formatStokRokokDisplay(item)}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Search & Row Filter + Helper Note */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'semua', label: 'Semua Baris' },
                        { id: 'belum', label: 'Belum Diisi' },
                        { id: 'selisih', label: 'Ada Selisih' },
                        { id: 'cocok', label: 'Cocok' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRowFilter(tab.id)}
                        className={`min-h-[32px] rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          rowFilter === tab.id
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                    {Object.keys(draftInputs).length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftInputs({});
                          setConfirmSaveStep(false);
                        }}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Reset Input</span>
                      </button>
                    )}
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={rowSearch}
                      onChange={(e) => setRowSearch(e.target.value)}
                      placeholder="Filter nama barang..."
                      className="min-h-[36px] w-full rounded-lg border border-slate-200 bg-white py-1 pr-8 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                    />
                    {rowSearch && (
                      <button
                        type="button"
                        onClick={() => setRowSearch('')}
                        aria-label="Hapus filter barang"
                        className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-slate-500">
                  Baris yang dikosongkan akan dilewati (tidak mengubah stok). Ketik{' '}
                  <strong className="font-mono text-slate-700">0</strong> jika stok fisik memang habis, atau tekan{' '}
                  <strong className="text-slate-700">Pas</strong> untuk menyamakan dengan stok sistem.
                </p>
              </div>

              {/* Count Table / Empty State */}
              {scopedItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 px-6 py-10 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    {cakupanMode === 'tag'
                      ? 'Pilih minimal satu tag barang untuk mulai mengecek stok.'
                      : cakupanMode === 'pilihan'
                        ? 'Pilih minimal satu barang tertentu di pemilih barang di atas.'
                        : 'Belum ada data barang tersimpan.'}
                  </p>
                </div>
              ) : visibleRows.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 px-6 py-10 text-center">
                  <p className="text-sm text-slate-600">
                    Tidak ada baris yang sesuai dengan filter atau pencarian saat ini.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                    <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-3.5 py-2.5">Produk</th>
                        <th className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          Stok Sistem
                        </th>
                        <th className="px-3.5 py-2.5 whitespace-nowrap">
                          Stok Fisik (Hasil Hitung)
                        </th>
                        <th className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          Selisih &amp; Modal
                        </th>
                        <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {visibleRows.map((item) => {
                        const draft = draftInputs[item.id] ?? {
                          stokRaw: '',
                          sisaBatangRaw: '',
                          weightUnit: 'kg' as WeightSaleUnitType,
                        };
                        const ev = rowEvaluations.get(item.id);
                        const preview = ev?.preview ?? null;

                        return (
                          <tr key={item.id} className="hover:bg-slate-50/70">
                            <td className="px-3.5 py-2.5 align-top">
                              <div className="font-medium text-slate-900">{item.nama}</div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                                <span>
                                  {item.timbangConfig
                                    ? 'Timbangan'
                                    : item.eceranConfig
                                      ? `Rokok (${item.eceranConfig.isiPerBungkus} btg/bks)`
                                      : 'Unit'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  Modal {formatRupiah(item.hargaModal)}
                                  {item.timbangConfig ? '/kg' : ''}
                                </span>
                                {item.tags.length > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{item.tags.join(', ')}</span>
                                  </>
                                )}
                              </div>
                            </td>

                            <td className="px-3.5 py-2.5 text-right align-top font-mono text-xs font-medium text-slate-800 tabular-nums whitespace-nowrap">
                              {formatStokRokokDisplay(item)}
                            </td>

                            <td className="px-3.5 py-2.5 align-top">
                              {item.timbangConfig ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`Stok fisik ${item.nama}`}
                                    value={draft.stokRaw}
                                    onChange={(e) =>
                                      updateDraftRow(item.id, { stokRaw: e.target.value })
                                    }
                                    placeholder={
                                      draft.weightUnit === 'gram' ? 'gram' : '0,00 kg'
                                    }
                                    className="min-h-[38px] w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right font-mono text-xs font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                                  />
                                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                                    {(['kg', 'gram'] as const).map((u) => (
                                      <button
                                        key={u}
                                        type="button"
                                        onClick={() =>
                                          updateDraftRow(item.id, { weightUnit: u })
                                        }
                                        className={`min-h-[30px] rounded-md px-2 text-[11px] font-semibold transition-colors ${
                                          draft.weightUnit === u
                                            ? 'bg-white text-emerald-800 shadow-sm'
                                            : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                      >
                                        {u === 'gram' ? 'g' : 'kg'}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              ) : item.eceranConfig ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="number"
                                      min={0}
                                      step={1}
                                      aria-label={`Bungkus fisik ${item.nama}`}
                                      value={draft.stokRaw}
                                      onChange={(e) =>
                                        updateDraftRow(item.id, { stokRaw: e.target.value })
                                      }
                                      placeholder="Bks"
                                      className="min-h-[38px] w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                                    />
                                    <span className="text-[11px] text-slate-500">bks</span>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="number"
                                      min={0}
                                      max={item.eceranConfig.isiPerBungkus - 1}
                                      step={1}
                                      aria-label={`Sisa batang fisik ${item.nama}`}
                                      value={draft.sisaBatangRaw}
                                      onChange={(e) =>
                                        updateDraftRow(item.id, {
                                          sisaBatangRaw: e.target.value,
                                        })
                                      }
                                      placeholder="Btg"
                                      className="min-h-[38px] w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                                    />
                                    <span className="text-[11px] text-slate-500">btg</span>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    step={1}
                                    aria-label={`Stok fisik ${item.nama}`}
                                    value={draft.stokRaw}
                                    onChange={(e) =>
                                      updateDraftRow(item.id, { stokRaw: e.target.value })
                                    }
                                    placeholder="Stok fisik"
                                    className="min-h-[38px] w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right font-mono text-xs font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                                  />
                                  <span className="text-xs text-slate-500">unit</span>
                                </div>
                              )}
                              {ev?.error && (
                                <p className="mt-1 text-[11px] font-medium text-red-600">
                                  {ev.error}
                                </p>
                              )}
                            </td>

                            <td className="px-3.5 py-2.5 text-right align-top whitespace-nowrap">
                              {!ev?.hasInput ? (
                                <span className="text-xs text-slate-400">Belum diisi</span>
                              ) : ev.error || !preview ? (
                                <span className="text-xs font-medium text-red-600">
                                  Input tidak valid
                                </span>
                              ) : (
                                <div className="space-y-0.5">
                                  <div
                                    className={`font-mono text-xs font-semibold tabular-nums ${
                                      preview.status === 'cocok'
                                        ? 'text-slate-700'
                                        : preview.status === 'lebih'
                                          ? 'text-emerald-700'
                                          : 'text-red-700'
                                    }`}
                                  >
                                    {formatSelisihOpnameLabel({
                                      jenisSatuan: preview.jenisSatuan,
                                      selisihSatuanDasar: preview.selisihSatuanDasar,
                                      isiPerBungkus: preview.isiPerBungkus,
                                    })}
                                  </div>
                                  <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                    {preview.nilaiSelisihModal === 0
                                      ? 'Rp 0'
                                      : `${preview.nilaiSelisihModal > 0 ? '+' : '-'}${formatRupiah(Math.abs(preview.nilaiSelisihModal))}`}
                                  </div>
                                </div>
                              )}
                            </td>

                            <td className="px-3.5 py-2.5 text-right align-top whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleSetSameAsSystem(item)}
                                  className="inline-flex min-h-[34px] items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                                >
                                  Pas
                                </button>
                                {ev?.hasInput && (
                                  <button
                                    type="button"
                                    onClick={() => handleClearRow(item.id)}
                                    aria-label={`Kosongkan input ${item.nama}`}
                                    className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}
            </div>

            {/* Footer Summary & Action Bar */}
            <div className="border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                  <span>
                    Dicek:{' '}
                    <strong className="font-mono text-slate-900 tabular-nums">
                      {formatAngka(sessionSummary.totalDicek)}
                    </strong>{' '}
                    / {formatAngka(sessionSummary.totalScope)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Cocok:{' '}
                    <strong className="font-mono text-slate-900 tabular-nums">
                      {formatAngka(sessionSummary.totalCocok)}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700">
                    Lebih:{' '}
                    <strong className="font-mono tabular-nums">
                      +{formatAngka(sessionSummary.totalSelisihLebih)}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-700">
                    Kurang:{' '}
                    <strong className="font-mono tabular-nums">
                      -{formatAngka(sessionSummary.totalSelisihKurang)}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Nilai Selisih:{' '}
                    <strong
                      className={`font-mono tabular-nums ${
                        sessionSummary.totalNilaiSelisih > 0
                          ? 'text-emerald-700'
                          : sessionSummary.totalNilaiSelisih < 0
                            ? 'text-red-700'
                            : 'text-slate-900'
                      }`}
                    >
                      {sessionSummary.totalNilaiSelisih > 0
                        ? '+'
                        : sessionSummary.totalNilaiSelisih < 0
                          ? '-'
                          : ''}
                      {formatRupiah(Math.abs(sessionSummary.totalNilaiSelisih))}
                    </strong>
                  </span>
                </div>

                {confirmSaveStep ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-amber-800">
                      Sesuaikan stok untuk {formatAngka(sessionSummary.totalChanged)} produk selisih?
                    </span>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => setConfirmSaveStep(false)}
                      className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Periksa Lagi
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleExecuteSave()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:bg-emerald-400"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {isSubmitting ? 'Menyimpan...' : 'Ya, Simpan & Sesuaikan'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={onClose}
                      className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Tutup
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting || sessionSummary.validEntries.length === 0}
                      onClick={handlePrimarySaveClick}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {isSubmitting
                          ? 'Menyimpan...'
                          : sessionSummary.totalChanged > 0
                            ? `Simpan & Sesuaikan Stok (${formatAngka(sessionSummary.totalChanged)})`
                            : 'Simpan Hasil Cek Stok'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* Tab 2: Opname History */}
        {activeTab === 'riwayat' && (
          <div className="flex flex-1 flex-col overflow-hidden">
            {saveSuccessBanner && (
              <div className="flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2.5 text-xs font-medium text-emerald-800">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{saveSuccessBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSaveSuccessBanner(null)}
                  className="text-emerald-700 hover:text-emerald-950"
                  aria-label="Tutup pemberitahuan"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {opnameLogs.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-14 text-center">
                <History className="h-8 w-8 text-slate-300" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-800">
                    Belum ada riwayat pengecekan stok
                  </p>
                  <p className="text-xs text-slate-500">
                    Mulai sesi Cek Stok pertama Anda untuk mencatat perbandingan stok fisik dan sistem.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('sesi')}
                  className="inline-flex min-h-[38px] items-center rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Mulai Cek Stok Sekarang
                </button>
              </div>
            ) : (
              <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
                {/* History List */}
                <div className="max-h-60 overflow-y-auto border-b border-slate-200 divide-y divide-slate-100 lg:col-span-4 lg:max-h-none lg:border-r lg:border-b-0">
                  {opnameLogs.map((log) => {
                    const isSelected = selectedLogHeader?.id === log.id;
                    return (
                      <button
                        key={log.id}
                        type="button"
                        onClick={() => {
                          setSelectedLogId(log.id);
                          setCopyStatus('idle');
                        }}
                        className={`w-full px-4 py-3 text-left transition-colors ${
                          isSelected ? 'bg-emerald-50/75' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">
                            {formatTanggalJam(log.tanggal || log.createdAtIso)}
                          </span>
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              log.totalNilaiSelisih > 0
                                ? 'text-emerald-700'
                                : log.totalNilaiSelisih < 0
                                  ? 'text-red-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {log.totalNilaiSelisih > 0
                              ? '+'
                              : log.totalNilaiSelisih < 0
                                ? '-'
                                : ''}
                            {formatRupiah(Math.abs(log.totalNilaiSelisih))}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-600 truncate">
                          {log.cakupanLabel}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                          <span>{formatAngka(log.totalProdukDicek)} dicek</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatAngka(log.totalCocok)} cocok</span>
                          {(log.totalSelisihLebih > 0 || log.totalSelisihKurang > 0) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-800">
                                {formatAngka(log.totalSelisihLebih + log.totalSelisihKurang)}{' '}
                                selisih
                              </span>
                            </>
                          )}
                        </div>
                        {log.catatan && (
                          <p className="mt-1 truncate text-[11px] text-slate-500">
                            {log.catatan}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Selected Opname Detail */}
                <div className="flex flex-1 flex-col overflow-y-auto p-4 lg:col-span-8">
                  {selectedLogHeader && (
                    <div className="space-y-4">
                      <div className="flex flex-col gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            {selectedLogHeader.cakupanLabel}
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {formatTanggalJam(
                              selectedLogHeader.tanggal || selectedLogHeader.createdAtIso
                            )}
                            {selectedLogHeader.catatan ? ` · ${selectedLogHeader.catatan}` : ''}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 text-xs text-slate-600">
                            <span>
                              Dicek:{' '}
                              <strong className="font-mono text-slate-900 tabular-nums">
                                {formatAngka(selectedLogHeader.totalProdukDicek)}
                              </strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              Cocok:{' '}
                              <strong className="font-mono text-slate-900 tabular-nums">
                                {formatAngka(selectedLogHeader.totalCocok)}
                              </strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700">
                              Lebih:{' '}
                              <strong className="font-mono tabular-nums">
                                +{formatAngka(selectedLogHeader.totalSelisihLebih)}
                              </strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="text-red-700">
                              Kurang:{' '}
                              <strong className="font-mono tabular-nums">
                                -{formatAngka(selectedLogHeader.totalSelisihKurang)}
                              </strong>
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setDetailOnlySelisih((v) => !v)}
                            className={`inline-flex min-h-[34px] items-center rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                              detailOnlySelisih
                                ? 'border-amber-700 bg-amber-700 text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {detailOnlySelisih ? 'Tampilkan Semua' : 'Hanya Selisih'}
                          </button>
                          <button
                            type="button"
                            disabled={loadingLogId === selectedLogHeader.id}
                            onClick={() => void handleCopyLogSummary()}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {copyStatus === 'copied' ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-700" />
                                <span className="text-emerald-700">Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Salin Ringkasan</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {logError && (
                        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                          {logError}
                        </div>
                      )}

                      {loadingLogId === selectedLogHeader.id ? (
                        <div className="py-10 text-center text-xs text-slate-500">
                          Memuat rincian barang opname...
                        </div>
                      ) : selectedLogItems.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                          {detailOnlySelisih
                            ? 'Tidak ada barang yang berselisih pada sesi ini.'
                            : 'Tidak ada rincian barang ditemukan.'}
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                            <thead className="bg-slate-50 font-semibold text-slate-600">
                              <tr>
                                <th className="px-3 py-2">Barang</th>
                                <th className="px-3 py-2 text-right whitespace-nowrap">
                                  Stok Sistem
                                </th>
                                <th className="px-3 py-2 text-right whitespace-nowrap">
                                  Stok Fisik
                                </th>
                                <th className="px-3 py-2 text-right whitespace-nowrap">
                                  Selisih
                                </th>
                                <th className="px-3 py-2 text-right whitespace-nowrap">
                                  Nilai Modal
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 bg-white">
                              {selectedLogItems.map((row) => (
                                <tr key={row.id}>
                                  <td className="px-3 py-2 font-medium text-slate-900">
                                    {row.namaBarang}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                                    {formatOpnameStockCountLabel({
                                      jenisSatuan: row.jenisSatuan,
                                      stok: row.stokSistem,
                                      sisaBatang: row.sisaBatangSistem,
                                    })}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                                    {formatOpnameStockCountLabel({
                                      jenisSatuan: row.jenisSatuan,
                                      stok: row.stokFisik,
                                      sisaBatang: row.sisaBatangFisik,
                                    })}
                                  </td>
                                  <td
                                    className={`px-3 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                                      row.status === 'cocok'
                                        ? 'text-slate-500'
                                        : row.status === 'lebih'
                                          ? 'text-emerald-700'
                                          : 'text-red-700'
                                    }`}
                                  >
                                    {formatSelisihOpnameLabel({
                                      jenisSatuan: row.jenisSatuan,
                                      selisihSatuanDasar: row.selisihSatuanDasar,
                                      isiPerBungkus: row.isiPerBungkus,
                                    })}
                                  </td>
                                  <td
                                    className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                                      row.nilaiSelisihModal > 0
                                        ? 'text-emerald-700'
                                        : row.nilaiSelisihModal < 0
                                          ? 'text-red-700'
                                          : 'text-slate-500'
                                    }`}
                                  >
                                    {row.nilaiSelisihModal > 0
                                      ? '+'
                                      : row.nilaiSelisihModal < 0
                                        ? '-'
                                        : ''}
                                    {formatRupiah(Math.abs(row.nilaiSelisihModal))}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
