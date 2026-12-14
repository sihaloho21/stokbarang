import {
  AlertCircle,
  ArrowRight,
  Check,
  Copy,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { BARANG_HARGA_MAX, fetchDraftBelanjaItems } from '../services/inventoryService';
import {
  BarangItem,
  DraftBelanja,
  DraftBelanjaItem,
  SLOP_MULTIPLIER,
  SatuanBelanja,
  TIMBANG_GRAM_PER_KG,
  formatAngka,
  formatAngkaDesimal,
  formatBeratGram,
  formatRupiah,
  formatStokRokokDisplay,
  formatTanggalJam,
  getEffectiveStokBungkus,
  getTotalBatang,
  hitungWac,
  parseBeratDesimal,
} from '../types/inventory';

interface DraftBelanjaModalProps {
  draft: DraftBelanja | null;
  uid: string;
  catalogItems: BarangItem[];
  isSubmitting: boolean;
  onClose: () => void;
  onRemoveItem: (draftId: string, itemId: string) => Promise<void>;
  onSaveEdits: (
    draftId: string,
    catatan: string,
    items: DraftBelanjaItem[]
  ) => Promise<boolean>;
  onApproveToStock: (
    draftId: string,
    catatan: string,
    items: DraftBelanjaItem[]
  ) => Promise<boolean>;
  onDeleteDraft: (draftId: string) => Promise<boolean>;
}

interface EditableRow {
  base: DraftBelanjaItem;
  qtyRaw: string;
  satuan: SatuanBelanja;
  hargaBeliRaw: string;
}

const MAX_QTY = 1_000_000;
const MAX_KG_QTY = 100_000;

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return NaN;
  const num = Number(trimmed);
  return Number.isInteger(num) ? num : NaN;
}

function parseNonNegativeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return NaN;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : NaN;
}

function formatSatuanLabel(satuan: SatuanBelanja): string {
  if (satuan === 'kg') return 'Kg';
  return satuan === 'slop' ? 'Slop' : 'Bungkus';
}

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

export function DraftBelanjaModal({
  draft,
  uid,
  catalogItems,
  isSubmitting,
  onClose,
  onRemoveItem,
  onSaveEdits,
  onApproveToStock,
  onDeleteDraft,
}: DraftBelanjaModalProps) {
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [catatan, setCatatan] = useState('');
  const [initialCatatan, setInitialCatatan] = useState('');
  const [loadingItems, setLoadingItems] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [removingItemId, setRemovingItemId] = useState<string | null>(null);
  const [confirmDeleteDraft, setConfirmDeleteDraft] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [copyFormat, setCopyFormat] = useState<'qty' | 'stok' | 'lengkap'>('qty');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);

  const isReadOnly = draft?.status === 'selesai';

  const draftId = draft?.id ?? null;
  const draftStatus = draft?.status ?? null;
  const draftCatatan = draft?.catatan ?? '';

  useEffect(() => {
    if (!draftId) {
      setRows([]);
      setCatatan('');
      setInitialCatatan('');
      setLoadError(null);
      setRemovingItemId(null);
      setConfirmDeleteDraft(false);
      setShowErrors(false);
      setCopyFormat('qty');
      setCopyStatus('idle');
      setCopiedRowId(null);
      return;
    }

    let cancelled = false;
    setLoadingItems(true);
    setLoadError(null);
    setCatatan(draftCatatan);
    setInitialCatatan(draftCatatan);
    setConfirmDeleteDraft(false);
    setShowErrors(false);
    setCopyFormat('qty');
    setCopyStatus('idle');
    setCopiedRowId(null);

    fetchDraftBelanjaItems(uid, draftId)
      .then((fetched) => {
        if (cancelled) return;
        setRows(
          fetched.map((item) => ({
            base: item,
            qtyRaw: String(item.qty),
            satuan: item.satuan,
            hargaBeliRaw: String(item.hargaModal),
          }))
        );
      })
      .catch(() => {
        if (cancelled) return;
        setLoadError('Gagal memuat rincian barang pada draft ini.');
      })
      .finally(() => {
        if (!cancelled) setLoadingItems(false);
      });

    return () => {
      cancelled = true;
    };
  }, [draftId, draftStatus, uid]);

  useEffect(() => {
    if (!draft) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSubmitting && !removingItemId) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [draft, isSubmitting, removingItemId, onClose]);

  useEffect(() => {
    if (copyStatus !== 'copied') return;
    const timer = window.setTimeout(() => setCopyStatus('idle'), 3000);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  useEffect(() => {
    if (!copiedRowId) return;
    const timer = window.setTimeout(() => setCopiedRowId(null), 2500);
    return () => window.clearTimeout(timer);
  }, [copiedRowId]);

  const catalogMap = useMemo(
    () => new Map(catalogItems.map((item) => [item.id, item])),
    [catalogItems]
  );

  const computedRows = useMemo(() => {
    return rows.map((row) => {
      const liveCatalogItem = catalogMap.get(row.base.barangId);
      const isTimbangRow =
        row.satuan === 'kg' || Boolean(liveCatalogItem?.timbangConfig);

      let isQtyValid = false;
      let validQty = 0;
      let qtyErrorMessage: string | null = null;

      if (isTimbangRow) {
        const trimmed = row.qtyRaw.trim();
        const parsedKg = trimmed ? parseBeratDesimal(trimmed) : null;
        isQtyValid =
          parsedKg !== null &&
          Number.isFinite(parsedKg) &&
          parsedKg >= 0.001 &&
          parsedKg <= MAX_KG_QTY;
        validQty = isQtyValid
          ? Math.round(parsedKg! * TIMBANG_GRAM_PER_KG) / TIMBANG_GRAM_PER_KG
          : 0;
        if (!trimmed) {
          qtyErrorMessage = 'Isi berat (kg).';
        } else if (parsedKg === null || !Number.isFinite(parsedKg)) {
          qtyErrorMessage = 'Format berat tidak valid.';
        } else if (parsedKg < 0.001) {
          qtyErrorMessage = 'Berat minimal 0,001 kg.';
        } else if (parsedKg > MAX_KG_QTY) {
          qtyErrorMessage = 'Berat terlalu besar.';
        }
      } else {
        const parsedQty = parsePositiveInt(row.qtyRaw);
        isQtyValid =
          parsedQty !== null &&
          Number.isInteger(parsedQty) &&
          parsedQty >= 1 &&
          parsedQty <= MAX_QTY;
        validQty = isQtyValid ? parsedQty! : 0;
        if (parsedQty === null) {
          qtyErrorMessage = 'Isi jumlah qty.';
        } else if (!Number.isFinite(parsedQty) || !Number.isInteger(parsedQty)) {
          qtyErrorMessage = 'Qty harus bilangan bulat.';
        } else if (parsedQty < 1) {
          qtyErrorMessage = 'Qty minimal 1.';
        } else if (parsedQty > MAX_QTY) {
          qtyErrorMessage = 'Qty terlalu besar.';
        }
      }

      const parsedHargaBeli = parseNonNegativeNumber(row.hargaBeliRaw);
      const isHargaValid =
        parsedHargaBeli !== null &&
        Number.isFinite(parsedHargaBeli) &&
        parsedHargaBeli >= 0 &&
        parsedHargaBeli <= BARANG_HARGA_MAX;

      const isValid = isQtyValid && isHargaValid;
      const validHargaBeli = isHargaValid ? parsedHargaBeli : 0;
      const resolvedSatuan: SatuanBelanja = isTimbangRow ? 'kg' : row.satuan;
      const totalBungkus = isTimbangRow
        ? Math.round(validQty * TIMBANG_GRAM_PER_KG)
        : validQty * (resolvedSatuan === 'slop' ? SLOP_MULTIPLIER : 1);
      const subtotalModal = isTimbangRow
        ? Math.round(validHargaBeli * (totalBungkus / TIMBANG_GRAM_PER_KG))
        : validHargaBeli * totalBungkus;
      const isDirty =
        validQty !== row.base.qty ||
        resolvedSatuan !== row.base.satuan ||
        validHargaBeli !== row.base.hargaModal;

      const estimatedWac =
        isValid && liveCatalogItem
          ? hitungWac({
              stokLama: getEffectiveStokBungkus(liveCatalogItem),
              hppLama: liveCatalogItem.hargaModal,
              qtyBaru: isTimbangRow
                ? totalBungkus / TIMBANG_GRAM_PER_KG
                : totalBungkus,
              hargaBeliBaru: validHargaBeli,
            })
          : null;

      let hargaErrorMessage: string | null = null;
      if (parsedHargaBeli === null) {
        hargaErrorMessage = 'Isi harga beli.';
      } else if (!Number.isFinite(parsedHargaBeli) || parsedHargaBeli < 0) {
        hargaErrorMessage = 'Harga tidak valid.';
      } else if (parsedHargaBeli > BARANG_HARGA_MAX) {
        hargaErrorMessage = 'Harga terlalu besar.';
      }

      return {
        ...row,
        satuan: resolvedSatuan,
        isTimbangRow,
        isValid,
        isQtyValid,
        isHargaValid,
        validQty,
        validHargaBeli,
        totalBungkus,
        subtotalModal,
        liveCatalogItem,
        estimatedWac,
        isDirty,
        qtyErrorMessage,
        hargaErrorMessage,
      };
    });
  }, [rows, catalogMap]);

  const summary = useMemo(() => {
    let totalBungkus = 0;
    let totalGramTimbang = 0;
    let totalModal = 0;
    let hasMissingCatalog = false;
    let hasDirtyRow = catatan.trim() !== initialCatatan.trim();

    for (const row of computedRows) {
      if (row.isValid) {
        if (row.isTimbangRow) {
          totalGramTimbang += row.totalBungkus;
        } else {
          totalBungkus += row.totalBungkus;
        }
        totalModal += row.subtotalModal;
      }
      if (!row.liveCatalogItem) {
        hasMissingCatalog = true;
      }
      if (row.isDirty) {
        hasDirtyRow = true;
      }
    }

    const allValid =
      computedRows.length > 0 && computedRows.every((row) => row.isValid);

    const formatRowQty = (row: (typeof computedRows)[number]) =>
      row.isTimbangRow
        ? formatAngkaDesimal(row.validQty, 3)
        : formatAngka(row.validQty);

    const whatsappText = computedRows
      .filter((row) => row.isQtyValid)
      .map(
        (row) =>
          `${row.base.namaBarang} | ${formatRowQty(row)} ${formatSatuanLabel(row.satuan)}`
      )
      .join('\n');

    const namaStokText = computedRows
      .map((row) => {
        const stokStr =
          row.liveCatalogItem !== undefined
            ? formatStokRokokDisplay(row.liveCatalogItem)
            : 'Tidak ada';
        return `${row.base.namaBarang} | Sisa Stok: ${stokStr}`;
      })
      .join('\n');

    const lengkapText = computedRows
      .filter((row) => row.isQtyValid)
      .map((row) => {
        const stokStr =
          row.liveCatalogItem !== undefined
            ? formatStokRokokDisplay(row.liveCatalogItem)
            : 'Tidak ada';
        return `${row.base.namaBarang} | ${formatRowQty(row)} ${formatSatuanLabel(row.satuan)} | Sisa Stok: ${stokStr}`;
      })
      .join('\n');

    return {
      totalBungkus,
      totalGramTimbang,
      totalModal,
      hasMissingCatalog,
      hasDirtyRow,
      allValid,
      whatsappText,
      namaStokText,
      lengkapText,
    };
  }, [computedRows, catatan, initialCatatan]);

  if (!draft) return null;

  const activeCopyText =
    copyFormat === 'stok'
      ? summary.namaStokText
      : copyFormat === 'lengkap'
        ? summary.lengkapText
        : summary.whatsappText;

  function handleQtyChange(itemId: string, qtyRaw: string) {
    setRows((prev) =>
      prev.map((row) => (row.base.id === itemId ? { ...row, qtyRaw } : row))
    );
  }

  function handleSatuanChange(itemId: string, satuan: SatuanBelanja) {
    setRows((prev) =>
      prev.map((row) => (row.base.id === itemId ? { ...row, satuan } : row))
    );
  }

  function handleHargaBeliChange(itemId: string, hargaBeliRaw: string) {
    setRows((prev) =>
      prev.map((row) => (row.base.id === itemId ? { ...row, hargaBeliRaw } : row))
    );
  }

  async function handleRemoveRow(itemId: string) {
    if (!draft || isReadOnly || removingItemId || isSubmitting) return;
    setRemovingItemId(itemId);
    try {
      await onRemoveItem(draft.id, itemId);
      setRows((prev) => prev.filter((row) => row.base.id !== itemId));
    } finally {
      setRemovingItemId(null);
    }
  }

  function buildUpdatedItems(): DraftBelanjaItem[] {
    return computedRows.map((row) => ({
      ...row.base,
      hargaModal: row.validHargaBeli,
      qty: row.validQty,
      satuan: row.satuan,
      totalBungkus: row.totalBungkus,
      subtotalModal: row.subtotalModal,
    }));
  }

  async function handleSaveChanges() {
    if (!draft || isReadOnly) return;
    if (!summary.allValid) {
      setShowErrors(true);
      return;
    }
    const updatedItems = buildUpdatedItems();
    const ok = await onSaveEdits(draft.id, catatan.trim(), updatedItems);
    if (ok) {
      setInitialCatatan(catatan.trim());
      setRows(
        updatedItems.map((item) => ({
          base: item,
          qtyRaw: String(item.qty),
          satuan: item.satuan,
          hargaBeliRaw: String(item.hargaModal),
        }))
      );
    }
  }

  async function handleApprove() {
    if (!draft || isReadOnly) return;
    if (!summary.allValid || summary.hasMissingCatalog) {
      setShowErrors(true);
      return;
    }
    const updatedItems = buildUpdatedItems();
    const ok = await onApproveToStock(draft.id, catatan.trim(), updatedItems);
    if (ok) {
      onClose();
    }
  }

  async function handleConfirmDeleteDraft() {
    if (!draft) return;
    const ok = await onDeleteDraft(draft.id);
    if (ok) {
      onClose();
    }
  }

  async function handleCopy() {
    if (!activeCopyText) return;
    const ok = await copyTextToClipboard(activeCopyText);
    setCopyStatus(ok ? 'copied' : 'error');
  }

  async function handleCopyRowNamaStok(
    rowId: string,
    namaBarang: string,
    liveItem?: BarangItem
  ) {
    const stokLabel = liveItem !== undefined ? formatStokRokokDisplay(liveItem) : 'Tidak ada';
    const ok = await copyTextToClipboard(`${namaBarang} | Sisa Stok: ${stokLabel}`);
    if (ok) {
      setCopiedRowId(rowId);
    } else {
      setCopyStatus('error');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="draft-modal-title"
      onClick={() => {
        if (!isSubmitting && !removingItemId) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div>
            <h2 id="draft-modal-title" className="text-base font-semibold text-slate-900">
              {isReadOnly
                ? 'Detail Riwayat Belanja Masuk Stok'
                : 'Proses Draft Belanja ke Stok Barang'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Dibuat pada {formatTanggalJam(draft.createdAtIso)}
              {isReadOnly && draft.approvedAtIso
                ? ` · Masuk ke stok pada ${formatTanggalJam(draft.approvedAtIso)}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting || Boolean(removingItemId)}
            aria-label="Tutup detail draft belanja"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {!isReadOnly && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs leading-relaxed text-slate-600">
              Periksa barang yang tiba dari grosir. Jika ada barang{' '}
              <span className="font-semibold text-slate-800">kosong dari grosir</span>,
              hapus barisnya agar tidak masuk stok. Jika harga beli berubah dari HPP saat ini,
              sesuaikan kolom <span className="font-semibold text-slate-800">Harga Beli/bks (atau /kg)</span>{' '}
              agar sistem otomatis menghitung rata-rata modal (<span className="font-semibold text-emerald-700">WAC</span>) dan mencatat Jejak WAC.
            </div>
          )}

          <div>
            <label
              htmlFor="draft-catatan-input"
              className="block text-xs font-medium text-slate-700"
            >
              Catatan / Nama Grosir
            </label>
            <input
              id="draft-catatan-input"
              type="text"
              maxLength={200}
              value={catatan}
              disabled={isReadOnly || isSubmitting}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Tidak ada catatan tambahan"
              className="mt-1.5 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
            />
          </div>

          {loadingItems ? (
            <div className="space-y-2.5" aria-busy="true">
              {[1, 2, 3].map((slot) => (
                <div
                  key={slot}
                  className="h-14 animate-pulse rounded-lg border border-slate-200 bg-slate-50"
                />
              ))}
            </div>
          ) : loadError ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{loadError}</span>
            </div>
          ) : computedRows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center">
              <p className="text-sm font-medium text-slate-900">
                Semua barang pada draft ini telah dihapus
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Tidak ada barang yang tersisa untuk dimasukkan ke stok. Anda dapat menghapus draft ini.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-600">
                      <th scope="col" className="px-4 py-3">
                        Nama Barang
                      </th>
                      <th scope="col" className="px-3 py-3">
                        Harga Beli
                      </th>
                      <th scope="col" className="px-3 py-3">
                        QTY Belanja
                      </th>
                      <th scope="col" className="px-3 py-3">
                        Satuan
                      </th>
                      <th scope="col" className="px-3 py-3 text-right">
                        Masuk Stok &amp; WAC
                      </th>
                      <th scope="col" className="px-3 py-3 text-right">
                        Total Modal
                      </th>
                      {!isReadOnly && (
                        <th scope="col" className="px-4 py-3 text-right">
                          Kosong / Hapus
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {computedRows.map((row) => {
                      const hasQtyError = showErrors && !row.isQtyValid;
                      const hasHargaError = showErrors && !row.isHargaValid;
                      const currentStok = row.liveCatalogItem?.stok;
                      const currentHpp = row.liveCatalogItem?.hargaModal;
                      const isMissingInCatalog = !row.liveCatalogItem;
                      const isRemovingThis = removingItemId === row.base.id;
                      const wacChanged =
                        row.estimatedWac !== null &&
                        currentHpp !== undefined &&
                        row.estimatedWac !== currentHpp;

                      return (
                        <tr
                          key={row.base.id}
                          className={`align-top transition-colors ${
                            isMissingInCatalog && !isReadOnly
                              ? 'bg-red-50/40'
                              : 'hover:bg-slate-50/60'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900">
                                  {row.base.namaBarang}
                                </p>
                                {currentHpp !== undefined && row.liveCatalogItem !== undefined && (
                                  <p className="mt-0.5 text-xs text-slate-500">
                                    Sisa stok:{' '}
                                    <span
                                      className={`font-mono font-medium tabular-nums ${
                                        getTotalBatang(row.liveCatalogItem) <= 0
                                          ? 'text-red-600'
                                          : 'text-slate-700'
                                      }`}
                                    >
                                      {formatStokRokokDisplay(row.liveCatalogItem)}
                                    </span>
                                    <span aria-hidden="true"> · </span>
                                    HPP saat ini:{' '}
                                    <span className="font-mono text-slate-700 tabular-nums">
                                      {formatRupiah(currentHpp)}
                                      {row.liveCatalogItem.timbangConfig ? '/kg' : ''}
                                    </span>
                                  </p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyRowNamaStok(
                                    row.base.id,
                                    row.base.namaBarang,
                                    row.liveCatalogItem
                                  )
                                }
                                title={`Salin nama barang & sisa stok ${row.base.namaBarang}`}
                                aria-label={`Salin nama barang dan sisa stok ${row.base.namaBarang}`}
                                className="inline-flex min-h-[28px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-600"
                              >
                                {copiedRowId === row.base.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                                    <span className="text-emerald-800">Disalin</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" aria-hidden="true" />
                                    <span>Salin</span>
                                  </>
                                )}
                              </button>
                            </div>
                            {isMissingInCatalog && !isReadOnly && (
                              <p
                                role="alert"
                                className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-600"
                              >
                                <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>
                                  Barang sudah dihapus dari Data Barang. Hapus baris ini untuk melanjutkan.
                                </span>
                              </p>
                            )}
                          </td>

                          <td className="px-3 py-2.5">
                            {isReadOnly ? (
                              <span className="font-mono text-slate-800 tabular-nums">
                                {formatRupiah(row.base.hargaModal)}
                                {row.isTimbangRow ? '/kg' : ''}
                              </span>
                            ) : (
                              <>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={row.hargaBeliRaw}
                                  disabled={isSubmitting || Boolean(removingItemId)}
                                  onChange={(e) =>
                                    handleHargaBeliChange(row.base.id, e.target.value)
                                  }
                                  aria-label={`Harga beli ${row.isTimbangRow ? 'per kg' : 'per bungkus'} ${row.base.namaBarang}`}
                                  aria-invalid={hasHargaError}
                                  className={`min-h-[38px] w-28 rounded-lg border bg-white px-2.5 py-1.5 text-right font-mono text-sm font-medium text-slate-900 tabular-nums focus:ring-2 focus:outline-none disabled:bg-slate-50 ${
                                    hasHargaError
                                      ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                                      : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                                  }`}
                                />
                                {hasHargaError && row.hargaErrorMessage && (
                                  <p
                                    role="alert"
                                    className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-600"
                                  >
                                    <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span>{row.hargaErrorMessage}</span>
                                  </p>
                                )}
                              </>
                            )}
                          </td>

                          <td className="px-3 py-2.5">
                            {isReadOnly ? (
                              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                                {row.base.satuan === 'kg'
                                  ? formatAngkaDesimal(row.base.qty, 3)
                                  : formatAngka(row.base.qty)}
                              </span>
                            ) : (
                              <>
                                <input
                                  type="text"
                                  inputMode={row.isTimbangRow ? 'decimal' : 'numeric'}
                                  value={row.qtyRaw}
                                  disabled={isSubmitting || Boolean(removingItemId)}
                                  onChange={(e) =>
                                    handleQtyChange(row.base.id, e.target.value)
                                  }
                                  aria-label={`${row.isTimbangRow ? 'Berat (kg)' : 'QTY'} ${row.base.namaBarang}`}
                                  aria-invalid={hasQtyError}
                                  className={`min-h-[38px] w-20 rounded-lg border bg-white px-2.5 py-1.5 text-center font-mono text-sm font-semibold text-slate-900 tabular-nums focus:ring-2 focus:outline-none disabled:bg-slate-50 ${
                                    hasQtyError
                                      ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                                      : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                                  }`}
                                />
                                {hasQtyError && row.qtyErrorMessage && (
                                  <p
                                    role="alert"
                                    className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-600"
                                  >
                                    <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span>{row.qtyErrorMessage}</span>
                                  </p>
                                )}
                              </>
                            )}
                          </td>

                          <td className="px-3 py-2.5">
                            {isReadOnly ? (
                              <span className="text-xs font-medium text-slate-700">
                                {formatSatuanLabel(row.base.satuan)}
                              </span>
                            ) : (
                              <select
                                value={row.satuan}
                                disabled={
                                  isSubmitting || Boolean(removingItemId) || row.isTimbangRow
                                }
                                onChange={(e) =>
                                  handleSatuanChange(
                                    row.base.id,
                                    e.target.value as SatuanBelanja
                                  )
                                }
                                aria-label={`Satuan ${row.base.namaBarang}`}
                                className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                              >
                                {row.isTimbangRow ? (
                                  <option value="kg">Kg (×1.000 g)</option>
                                ) : (
                                  <>
                                    <option value="bungkus">Bungkus (×1)</option>
                                    <option value="slop">Slop (10 bks)</option>
                                  </>
                                )}
                              </select>
                            )}
                          </td>

                          <td className="px-3 py-3 text-right">
                            {row.isValid ? (
                              <div>
                                <p className="font-mono text-sm font-semibold text-emerald-700 tabular-nums">
                                  {row.isTimbangRow
                                    ? `+${formatBeratGram(row.totalBungkus)}`
                                    : `+${formatAngka(row.totalBungkus)} bks`}
                                </p>
                                {!isReadOnly && row.liveCatalogItem !== undefined && (
                                  <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                    Stok jadi{' '}
                                    {formatStokRokokDisplay({
                                      stok: row.liveCatalogItem.stok + row.totalBungkus,
                                      eceranConfig: row.liveCatalogItem.eceranConfig,
                                      timbangConfig: row.liveCatalogItem.timbangConfig,
                                    })}
                                  </p>
                                )}
                                {!isReadOnly && row.estimatedWac !== null && (
                                  <p
                                    className={`mt-0.5 font-mono text-[11px] tabular-nums ${
                                      wacChanged
                                        ? 'font-medium text-emerald-700'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    WAC: {formatRupiah(row.estimatedWac)}
                                    {row.isTimbangRow ? '/kg' : ''}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="font-mono text-xs text-slate-400">—</span>
                            )}
                          </td>

                          <td className="px-3 py-3 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {row.isValid ? formatRupiah(row.subtotalModal) : '—'}
                          </td>

                          {!isReadOnly && (
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={isSubmitting || Boolean(removingItemId)}
                                onClick={() => void handleRemoveRow(row.base.id)}
                                title="Hapus barang ini jika kosong dari grosir"
                                aria-label={`Hapus ${row.base.namaBarang} dari daftar belanja`}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              {isRemovingThis && (
                                <span className="mt-1 block text-[10px] text-slate-400">
                                  Menghapus...
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Ringkasan & Salin Ulang */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-600">
                      Daftar Produk (Format Salinan)
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      disabled={!activeCopyText}
                      className="inline-flex min-h-[28px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
                    >
                      {copyStatus === 'copied' ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                          <span>Disalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Salin</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div
                    role="tablist"
                    aria-label="Pilih format salinan draft"
                    className="mt-2.5 inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={copyFormat === 'qty'}
                      onClick={() => {
                        setCopyFormat('qty');
                        setCopyStatus('idle');
                      }}
                      className={`min-h-[28px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        copyFormat === 'qty'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Nama &amp; QTY
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={copyFormat === 'stok'}
                      onClick={() => {
                        setCopyFormat('stok');
                        setCopyStatus('idle');
                      }}
                      className={`min-h-[28px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        copyFormat === 'stok'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Nama &amp; Sisa Stok
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={copyFormat === 'lengkap'}
                      onClick={() => {
                        setCopyFormat('lengkap');
                        setCopyStatus('idle');
                      }}
                      className={`min-h-[28px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        copyFormat === 'lengkap'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      QTY &amp; Sisa Stok
                    </button>
                  </div>
                  <pre className="mt-2.5 max-h-32 overflow-y-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-800">
                    {activeCopyText || '—'}
                  </pre>
                </div>

                <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2 text-slate-600">
                      <span>Jumlah barang</span>
                      <span className="font-mono font-medium text-slate-900 tabular-nums">
                        {formatAngka(computedRows.length)} jenis barang
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-600">
                      <span>{isReadOnly ? 'Stok ditambahkan' : 'Total stok akan masuk'}</span>
                      <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                        +{summary.totalBungkus > 0 && summary.totalGramTimbang > 0
                          ? `${formatAngka(summary.totalBungkus)} bks + ${formatBeratGram(summary.totalGramTimbang)}`
                          : summary.totalGramTimbang > 0
                            ? formatBeratGram(summary.totalGramTimbang)
                            : `${formatAngka(summary.totalBungkus)} bungkus`}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-slate-200 pt-3">
                    <span className="text-xs font-semibold text-slate-700">
                      Total Belanja (Modal)
                    </span>
                    <span className="font-mono text-xl font-semibold tracking-tight text-slate-900 tabular-nums">
                      {formatRupiah(summary.totalModal)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          {showErrors && !summary.allValid && computedRows.length > 0 && (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-xs font-medium text-red-600"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Pastikan semua harga beli dan QTY bernilai valid.</span>
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col gap-3 border-t border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            {confirmDeleteDraft ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-red-700">
                  Hapus draft ini?
                </span>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleConfirmDeleteDraft()}
                  className="min-h-[34px] rounded-lg bg-red-600 px-3 py-1 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  Ya, Hapus
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setConfirmDeleteDraft(false)}
                  className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isSubmitting || Boolean(removingItemId)}
                onClick={() => setConfirmDeleteDraft(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isReadOnly ? 'Hapus Riwayat' : 'Hapus Draft'}</span>
              </button>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting || Boolean(removingItemId)}
              className="min-h-[40px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              Tutup
            </button>

            {!isReadOnly && summary.hasDirtyRow && computedRows.length > 0 && (
              <button
                type="button"
                onClick={() => void handleSaveChanges()}
                disabled={isSubmitting || Boolean(removingItemId)}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>Simpan Perubahan</span>
              </button>
            )}

            {!isReadOnly && (
              <button
                type="button"
                onClick={() => void handleApprove()}
                disabled={
                  isSubmitting ||
                  Boolean(removingItemId) ||
                  loadingItems ||
                  computedRows.length === 0 ||
                  summary.hasMissingCatalog
                }
                className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isSubmitting
                    ? 'Memproses Stok...'
                    : 'Teruskan ke Data Barang (Tambah Stok)'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
