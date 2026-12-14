import {
  AlertCircle,
  BookmarkPlus,
  Check,
  Copy,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  BARANG_HARGA_MAX,
  BARANG_NAMA_MAX_LENGTH,
} from '../services/inventoryService';
import {
  BarangItem,
  CreateDraftBelanjaItemPayload,
  SLOP_MULTIPLIER,
  SatuanBelanja,
  TIMBANG_GRAM_PER_KG,
  formatAngka,
  formatAngkaDesimal,
  formatBeratGram,
  formatRupiah,
  formatStokRokokDisplay,
  getTotalBatang,
  parseBeratDesimal,
} from '../types/inventory';

export type { SatuanBelanja };

interface BelanjaRowState {
  qtyRaw: string;
  satuan: SatuanBelanja;
}

interface ManualBelanjaItem {
  id: string;
  nama: string;
  hargaModal: number;
  hargaJual: number;
  isTimbang: boolean;
}

interface ComputedBelanjaRow {
  id: string;
  nama: string;
  hargaModal: number;
  hargaJual: number;
  isTimbang: boolean;
  stokDisplay: string;
  isOutOfStock: boolean;
  isManualNew: boolean;
  qtyRaw: string;
  satuan: SatuanBelanja;
  isValid: boolean;
  validQty: number;
  totalBungkus: number;
  subtotalModal: number;
  errorMessage: string | null;
}

interface BelanjaGrosirModalProps {
  isOpen: boolean;
  selectedItems: BarangItem[];
  allItems: BarangItem[];
  isSavingDraft?: boolean;
  onClose: () => void;
  onAddExistingItem: (barangId: string) => void;
  onRemoveItem: (barangId: string) => void;
  onSaveDraft: (
    catatan: string,
    items: CreateDraftBelanjaItemPayload[]
  ) => Promise<boolean>;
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
  if (!/^\d+$/.test(trimmed)) return NaN;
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

export function BelanjaGrosirModal({
  isOpen,
  selectedItems,
  allItems,
  isSavingDraft = false,
  onClose,
  onAddExistingItem,
  onRemoveItem,
  onSaveDraft,
}: BelanjaGrosirModalProps) {
  const [rowStates, setRowStates] = useState<Record<string, BelanjaRowState>>({});
  const [manualItems, setManualItems] = useState<ManualBelanjaItem[]>([]);
  const [catatan, setCatatan] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [copyFormat, setCopyFormat] = useState<'stok' | 'qty' | 'lengkap'>('stok');
  const [copyStatus, setCopyStatus] = useState<{
    state: 'idle' | 'copied' | 'error';
    label: string;
  }>({ state: 'idle', label: '' });
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);

  const [addMode, setAddMode] = useState<'catalog' | 'manual'>('catalog');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [showAllCatalog, setShowAllCatalog] = useState(false);

  const [manualNama, setManualNama] = useState('');
  const [manualIsTimbang, setManualIsTimbang] = useState(false);
  const [manualQty, setManualQty] = useState('1');
  const [manualSatuan, setManualSatuan] = useState<SatuanBelanja>('bungkus');
  const [manualHargaModal, setManualHargaModal] = useState('');
  const [manualHargaJual, setManualHargaJual] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  // Reset state modal hanya saat modal ditutup atau baru dibuka
  useEffect(() => {
    if (!isOpen) {
      setShowErrors(false);
      setCopyStatus((prev) => (prev.state === 'idle' && !prev.label ? prev : { state: 'idle', label: '' }));
      setCopiedRowId(null);
      setCopyFormat('stok');
      setCatatan('');
      setManualItems((prev) => (prev.length === 0 ? prev : []));
      setRowStates((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      setAddMode('catalog');
      setCatalogSearch('');
      setShowAllCatalog(false);
      setManualNama('');
      setManualIsTimbang(false);
      setManualQty('1');
      setManualSatuan('bungkus');
      setManualHargaModal('');
      setManualHargaJual('');
      setManualError(null);
      return;
    }

    if (allItems.length === 0) {
      setAddMode('manual');
    }
  }, [isOpen, allItems.length]);

  // Sinkronkan state baris saat daftar barang terpilih / manual berubah ketika modal terbuka
  useEffect(() => {
    if (!isOpen) return;

    setRowStates((prev) => {
      const expectedIds = new Set<string>();
      const next: Record<string, BelanjaRowState> = {};
      let changed = false;

      for (const item of selectedItems) {
        expectedIds.add(item.id);
        const isTimbang = Boolean(item.timbangConfig);
        if (prev[item.id]) {
          if (isTimbang && prev[item.id].satuan !== 'kg') {
            next[item.id] = { ...prev[item.id], satuan: 'kg' };
            changed = true;
          } else if (!isTimbang && prev[item.id].satuan === 'kg') {
            next[item.id] = { ...prev[item.id], satuan: 'bungkus' };
            changed = true;
          } else {
            next[item.id] = prev[item.id];
          }
        } else {
          next[item.id] = { qtyRaw: '', satuan: isTimbang ? 'kg' : 'bungkus' };
          changed = true;
        }
      }

      for (const manual of manualItems) {
        expectedIds.add(manual.id);
        if (prev[manual.id]) {
          next[manual.id] = prev[manual.id];
        } else {
          next[manual.id] = {
            qtyRaw: '1',
            satuan: manual.isTimbang ? 'kg' : 'bungkus',
          };
          changed = true;
        }
      }

      if (!changed) {
        for (const existingKey of Object.keys(prev)) {
          if (!expectedIds.has(existingKey)) {
            changed = true;
            break;
          }
        }
      }

      return changed ? next : prev;
    });
  }, [isOpen, selectedItems, manualItems]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSavingDraft) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSavingDraft, onClose]);

  useEffect(() => {
    if (copyStatus.state !== 'copied') return;
    const timer = window.setTimeout(() => {
      setCopyStatus({ state: 'idle', label: '' });
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  useEffect(() => {
    if (!copiedRowId) return;
    const timer = window.setTimeout(() => {
      setCopiedRowId(null);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [copiedRowId]);

  const selectedIdSet = useMemo(
    () => new Set(selectedItems.map((item) => item.id)),
    [selectedItems]
  );

  const remainingCatalogCount = useMemo(
    () => allItems.filter((item) => !selectedIdSet.has(item.id)).length,
    [allItems, selectedIdSet]
  );

  const filteredCatalogItems = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q && !showAllCatalog) return [];
    const matched = allItems.filter((item) => {
      if (!q) return true;
      if (item.nama.toLowerCase().includes(q)) return true;
      return item.tags.some((t) => t.toLowerCase().includes(q));
    });
    return matched.slice(0, 40);
  }, [allItems, catalogSearch, showAllCatalog]);

  const exactCatalogMatchForManual = useMemo(() => {
    const q = manualNama.trim().toLowerCase();
    if (!q) return null;
    return allItems.find((item) => item.nama.trim().toLowerCase() === q) ?? null;
  }, [allItems, manualNama]);

  const computedRows = useMemo<ComputedBelanjaRow[]>(() => {
    const combined: Array<{
      id: string;
      nama: string;
      hargaModal: number;
      hargaJual: number;
      isTimbang: boolean;
      stokDisplay: string;
      isOutOfStock: boolean;
      isManualNew: boolean;
    }> = [
      ...selectedItems.map((item) => ({
        id: item.id,
        nama: item.nama,
        hargaModal: item.hargaModal,
        hargaJual: item.hargaJual,
        isTimbang: Boolean(item.timbangConfig),
        stokDisplay: formatStokRokokDisplay(item),
        isOutOfStock: getTotalBatang(item) <= 0,
        isManualNew: false,
      })),
      ...manualItems.map((manual) => ({
        id: manual.id,
        nama: manual.nama,
        hargaModal: manual.hargaModal,
        hargaJual: manual.hargaJual,
        isTimbang: manual.isTimbang,
        stokDisplay: manual.isTimbang ? '0 gram' : '0',
        isOutOfStock: false,
        isManualNew: true,
      })),
    ];

    return combined.map((entry) => {
      const state = rowStates[entry.id] ?? {
        qtyRaw: '',
        satuan: (entry.isTimbang ? 'kg' : 'bungkus') as SatuanBelanja,
      };
      const isKg = entry.isTimbang || state.satuan === 'kg';

      if (isKg) {
        const trimmed = state.qtyRaw.trim();
        const parsedKg = trimmed ? parseBeratDesimal(trimmed) : null;
        const isValid =
          parsedKg !== null &&
          Number.isFinite(parsedKg) &&
          parsedKg >= 0.001 &&
          parsedKg <= MAX_KG_QTY;
        const validQty = isValid
          ? Math.round(parsedKg * TIMBANG_GRAM_PER_KG) / TIMBANG_GRAM_PER_KG
          : 0;
        const totalBungkus = isValid ? Math.round(validQty * TIMBANG_GRAM_PER_KG) : 0;
        const subtotalModal = isValid
          ? Math.round(entry.hargaModal * (totalBungkus / TIMBANG_GRAM_PER_KG))
          : 0;

        let errorMessage: string | null = null;
        if (!trimmed) {
          errorMessage = 'Isi berat (kg).';
        } else if (parsedKg === null || !Number.isFinite(parsedKg)) {
          errorMessage = 'Format berat tidak valid.';
        } else if (parsedKg < 0.001) {
          errorMessage = 'Berat minimal 0,001 kg (1 gram).';
        } else if (parsedKg > MAX_KG_QTY) {
          errorMessage = 'Berat terlalu besar.';
        }

        return {
          ...entry,
          qtyRaw: state.qtyRaw,
          satuan: 'kg' as SatuanBelanja,
          isValid,
          validQty,
          totalBungkus,
          subtotalModal,
          errorMessage,
        };
      }

      const parsedQty = parsePositiveInt(state.qtyRaw);
      const isValid =
        parsedQty !== null &&
        Number.isInteger(parsedQty) &&
        parsedQty >= 1 &&
        parsedQty <= MAX_QTY;
      const multiplier = state.satuan === 'slop' ? SLOP_MULTIPLIER : 1;
      const validQty = isValid ? parsedQty : 0;
      const totalBungkus = validQty * multiplier;
      const subtotalModal = entry.hargaModal * totalBungkus;

      let errorMessage: string | null = null;
      if (parsedQty === null) {
        errorMessage = 'Isi jumlah qty.';
      } else if (!Number.isFinite(parsedQty) || !Number.isInteger(parsedQty)) {
        errorMessage = 'Qty harus bilangan bulat.';
      } else if (parsedQty < 1) {
        errorMessage = 'Qty minimal 1.';
      } else if (parsedQty > MAX_QTY) {
        errorMessage = 'Qty terlalu besar.';
      }

      return {
        ...entry,
        qtyRaw: state.qtyRaw,
        satuan: state.satuan,
        isValid,
        validQty,
        totalBungkus,
        subtotalModal,
        errorMessage,
      };
    });
  }, [selectedItems, manualItems, rowStates]);

  const summary = useMemo(() => {
    let totalBelanjaModal = 0;
    let totalBungkus = 0;
    let totalGramTimbang = 0;
    let filledCount = 0;

    for (const row of computedRows) {
      if (row.isValid) {
        filledCount += 1;
        if (row.satuan === 'kg') {
          totalGramTimbang += row.totalBungkus;
        } else {
          totalBungkus += row.totalBungkus;
        }
        totalBelanjaModal += row.subtotalModal;
      }
    }

    const allComplete =
      computedRows.length > 0 && computedRows.every((row) => row.isValid);

    const namaStokText = computedRows
      .map((row) => `${row.nama} | Sisa Stok: ${row.stokDisplay}`)
      .join('\n');

    const formatRowQty = (row: ComputedBelanjaRow) =>
      row.satuan === 'kg'
        ? formatAngkaDesimal(row.validQty, 3)
        : formatAngka(row.validQty);

    const whatsappText = computedRows
      .filter((row) => row.isValid)
      .map(
        (row) =>
          `${row.nama} | ${formatRowQty(row)} ${formatSatuanLabel(row.satuan)}`
      )
      .join('\n');

    const lengkapText = computedRows
      .filter((row) => row.isValid)
      .map(
        (row) =>
          `${row.nama} | ${formatRowQty(row)} ${formatSatuanLabel(row.satuan)} | Sisa Stok: ${row.stokDisplay}`
      )
      .join('\n');

    return {
      totalBelanjaModal,
      totalBungkus,
      totalGramTimbang,
      filledCount,
      allComplete,
      namaStokText,
      whatsappText,
      lengkapText,
    };
  }, [computedRows]);

  if (!isOpen) return null;

  const activePreviewText =
    copyFormat === 'stok'
      ? summary.namaStokText
      : copyFormat === 'lengkap'
        ? summary.lengkapText
        : summary.whatsappText;

  function handleQtyChange(rowId: string, qtyRaw: string) {
    setCopyStatus({ state: 'idle', label: '' });
    setRowStates((prev) => ({
      ...prev,
      [rowId]: {
        qtyRaw,
        satuan: prev[rowId]?.satuan ?? 'bungkus',
      },
    }));
  }

  function handleSatuanChange(rowId: string, satuan: SatuanBelanja) {
    setCopyStatus({ state: 'idle', label: '' });
    setRowStates((prev) => ({
      ...prev,
      [rowId]: {
        qtyRaw: prev[rowId]?.qtyRaw ?? '',
        satuan,
      },
    }));
  }

  function handleRemoveRow(row: ComputedBelanjaRow) {
    setCopyStatus({ state: 'idle', label: '' });
    if (row.isManualNew) {
      setManualItems((prev) => prev.filter((item) => item.id !== row.id));
      setRowStates((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    } else {
      onRemoveItem(row.id);
    }
  }

  function handleAddFromCatalog(item: BarangItem) {
    if (selectedIdSet.has(item.id)) return;
    setCopyStatus({ state: 'idle', label: '' });
    onAddExistingItem(item.id);
  }

  function handleSwitchToManualWithName(prefillName: string) {
    setAddMode('manual');
    setManualNama(prefillName.trim().slice(0, BARANG_NAMA_MAX_LENGTH));
    setManualError(null);
  }

  function handleAddManualSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanNama = manualNama.trim();
    if (!cleanNama) {
      setManualError('Nama barang wajib diisi.');
      return;
    }
    if (cleanNama.length > BARANG_NAMA_MAX_LENGTH) {
      setManualError(`Nama barang maksimal ${BARANG_NAMA_MAX_LENGTH} karakter.`);
      return;
    }

    const isTimbangNew = manualIsTimbang || manualSatuan === 'kg';
    let safeQty = 0;
    if (isTimbangNew) {
      const parsedKg = parseBeratDesimal(manualQty);
      if (
        parsedKg === null ||
        !Number.isFinite(parsedKg) ||
        parsedKg < 0.001 ||
        parsedKg > MAX_KG_QTY
      ) {
        setManualError('Berat belanja (kg) minimal 0,001 kg (1 gram).');
        return;
      }
      safeQty = Math.round(parsedKg * TIMBANG_GRAM_PER_KG) / TIMBANG_GRAM_PER_KG;
    } else {
      const parsedQty = parsePositiveInt(manualQty);
      if (
        parsedQty === null ||
        !Number.isInteger(parsedQty) ||
        parsedQty < 1 ||
        parsedQty > MAX_QTY
      ) {
        setManualError('QTY belanja harus bilangan bulat minimal 1.');
        return;
      }
      safeQty = parsedQty;
    }

    let modalVal = 0;
    if (manualHargaModal.trim() !== '') {
      const parsedModal = parseNonNegativeNumber(manualHargaModal);
      if (parsedModal === null || !Number.isFinite(parsedModal) || parsedModal > BARANG_HARGA_MAX) {
        setManualError('Perkiraan harga modal tidak valid.');
        return;
      }
      modalVal = parsedModal;
    }

    let jualVal = modalVal;
    if (manualHargaJual.trim() !== '') {
      const parsedJual = parseNonNegativeNumber(manualHargaJual);
      if (parsedJual === null || !Number.isFinite(parsedJual) || parsedJual > BARANG_HARGA_MAX) {
        setManualError('Harga jual tidak valid.');
        return;
      }
      jualVal = parsedJual;
    }

    const lowerName = cleanNama.toLowerCase();
    const duplicateInManual = manualItems.some(
      (item) => item.nama.trim().toLowerCase() === lowerName
    );
    if (duplicateInManual) {
      setManualError(`"${cleanNama}" sudah ada di daftar belanja manual.`);
      return;
    }

    const tempId = `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    setManualItems((prev) => [
      ...prev,
      {
        id: tempId,
        nama: cleanNama,
        hargaModal: modalVal,
        hargaJual: jualVal,
        isTimbang: isTimbangNew,
      },
    ]);
    setRowStates((prev) => ({
      ...prev,
      [tempId]: {
        qtyRaw: String(safeQty),
        satuan: isTimbangNew ? 'kg' : manualSatuan,
      },
    }));

    setManualNama('');
    setManualIsTimbang(false);
    setManualQty('1');
    setManualSatuan('bungkus');
    setManualHargaModal('');
    setManualHargaJual('');
    setManualError(null);
    setCopyStatus({ state: 'idle', label: '' });
  }

  async function handleCopyNamaStok() {
    if (!summary.namaStokText) return;
    setCopyFormat('stok');
    const ok = await copyTextToClipboard(summary.namaStokText);
    setCopyStatus(
      ok
        ? {
            state: 'copied',
            label: 'Daftar nama barang beserta sisa stok berhasil disalin.',
          }
        : { state: 'error', label: '' }
    );
  }

  async function handleCopyRowNamaStok(row: ComputedBelanjaRow) {
    const line = `${row.nama} | Sisa Stok: ${row.stokDisplay}`;
    const ok = await copyTextToClipboard(line);
    if (ok) {
      setCopiedRowId(row.id);
      setCopyStatus({
        state: 'copied',
        label: `"${row.nama}" (sisa stok ${row.stokDisplay}) disalin.`,
      });
    } else {
      setCopyStatus({ state: 'error', label: '' });
    }
  }

  async function handleCopyWhatsApp() {
    if (!summary.allComplete) {
      setShowErrors(true);
      setCopyFormat('qty');
      setCopyStatus({ state: 'idle', label: '' });
      return;
    }

    const ok = await copyTextToClipboard(summary.whatsappText);
    setCopyStatus(
      ok
        ? {
            state: 'copied',
            label:
              'Teks daftar belanja & QTY berhasil disalin. Klik "Simpan sebagai Draft" agar nanti dapat diproses ke stok barang.',
          }
        : { state: 'error', label: '' }
    );
  }

  async function handleCopyActivePreview() {
    if (copyFormat === 'stok') {
      await handleCopyNamaStok();
      return;
    }
    if (!summary.allComplete) {
      setShowErrors(true);
      setCopyStatus({ state: 'idle', label: '' });
      return;
    }
    const textToCopy =
      copyFormat === 'lengkap' ? summary.lengkapText : summary.whatsappText;
    const ok = await copyTextToClipboard(textToCopy);
    setCopyStatus(
      ok
        ? {
            state: 'copied',
            label:
              copyFormat === 'lengkap'
                ? 'Daftar nama barang, QTY, dan sisa stok berhasil disalin.'
                : 'Teks daftar belanja & QTY berhasil disalin.',
          }
        : { state: 'error', label: '' }
    );
  }

  async function handleSaveAsDraft() {
    if (!summary.allComplete) {
      setShowErrors(true);
      return;
    }

    const payload: CreateDraftBelanjaItemPayload[] = computedRows.map((row) => ({
      barangId: row.id,
      namaBarang: row.nama,
      hargaModal: row.hargaModal,
      qty: row.validQty,
      satuan: row.satuan,
      ...(row.isManualNew
        ? {
            isManualNew: true,
            hargaJual: row.hargaJual,
            isTimbang: row.isTimbang,
          }
        : {}),
    }));

    const ok = await onSaveDraft(catatan.trim(), payload);
    if (ok) {
      onClose();
    }
  }

  const manualProductCount = manualItems.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="belanja-modal-title"
      onClick={() => {
        if (!isSavingDraft) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Modal */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div>
            <h2 id="belanja-modal-title" className="text-base font-semibold text-slate-900">
              Daftar Belanja Grosir / Supplier
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Tambahkan produk secara manual dari Data Barang atau input produk baru, salin teks ke supplier, atau simpan sebagai draft.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSavingDraft}
            aria-label="Tutup daftar belanja"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Isi Daftar Belanja */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          <div>
            <label
              htmlFor="belanja-catatan-input"
              className="block text-xs font-medium text-slate-700"
            >
              Catatan / Nama Grosir (Opsional)
            </label>
            <input
              id="belanja-catatan-input"
              type="text"
              maxLength={200}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              disabled={isSavingDraft}
              placeholder="Contoh: Grosir Sumber Jaya / Belanja Mingguan"
              className="mt-1.5 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
            />
          </div>

          {/* Panel Tambah Produk Manual */}
          <section
            aria-label="Tambah produk ke daftar belanja"
            className="rounded-lg border border-slate-200 bg-slate-50/70 p-4"
          >
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-xs font-semibold text-slate-800">
                  Tambah Produk ke Daftar Belanja
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Pilih produk yang sudah ada di Data Barang atau input nama produk baru secara manual.
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Mode tambah produk daftar belanja"
                className="inline-flex w-fit items-center gap-1 rounded-lg bg-slate-200/75 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={addMode === 'catalog'}
                  disabled={allItems.length === 0 || isSavingDraft}
                  onClick={() => {
                    setAddMode('catalog');
                    setManualError(null);
                  }}
                  className={`min-h-[30px] whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    addMode === 'catalog'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Dari Data Barang
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={addMode === 'manual'}
                  disabled={isSavingDraft}
                  onClick={() => {
                    setAddMode('manual');
                    setManualError(null);
                  }}
                  className={`min-h-[30px] whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    addMode === 'manual'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Input Produk Baru
                </button>
              </div>
            </div>

            {addMode === 'catalog' ? (
              <div className="mt-3 space-y-2.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id="belanja-manual-catalog-search"
                      type="text"
                      value={catalogSearch}
                      disabled={isSavingDraft}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Ketik nama atau tag barang untuk ditambahkan..."
                      aria-label="Cari barang dari Data Barang"
                      className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-8 pl-8.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                    />
                    {catalogSearch && (
                      <button
                        type="button"
                        onClick={() => setCatalogSearch('')}
                        aria-label="Hapus pencarian barang"
                        className="absolute top-1/2 right-2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isSavingDraft}
                    onClick={() => setShowAllCatalog((prev) => !prev)}
                    className="inline-flex min-h-[38px] shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
                  >
                    {showAllCatalog
                      ? 'Sembunyikan Daftar'
                      : `Lihat Semua (${formatAngka(remainingCatalogCount)} belum dipilih)`}
                  </button>
                </div>

                {(catalogSearch.trim() !== '' || showAllCatalog) && (
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                    {filteredCatalogItems.length === 0 ? (
                      <div className="flex flex-col items-center justify-between gap-2 px-4 py-4 text-center sm:flex-row sm:text-left">
                        <p className="text-xs text-slate-600">
                          Barang <span className="font-medium text-slate-900">"{catalogSearch.trim()}"</span> tidak ditemukan di Data Barang.
                        </p>
                        {catalogSearch.trim() && (
                          <button
                            type="button"
                            onClick={() => handleSwitchToManualWithName(catalogSearch)}
                            className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Input sebagai Produk Baru</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-100">
                        {filteredCatalogItems.map((item) => {
                          const alreadyAdded = selectedIdSet.has(item.id);
                          const stokText = formatStokRokokDisplay(item);
                          return (
                            <li
                              key={item.id}
                              className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-slate-50/70"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-medium text-slate-900">
                                  {item.nama}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  Sisa stok:{' '}
                                  <span
                                    className={`font-mono tabular-nums ${
                                      getTotalBatang(item) <= 0 ? 'font-medium text-red-600' : 'text-slate-700'
                                    }`}
                                  >
                                    {stokText}
                                  </span>
                                  <span aria-hidden="true"> · </span>
                                  {item.timbangConfig ? 'Modal/kg:' : 'Modal/bks:'}{' '}
                                  <span className="font-mono text-slate-700 tabular-nums">
                                    {formatRupiah(item.hargaModal)}
                                  </span>
                                </p>
                              </div>

                              {alreadyAdded ? (
                                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-emerald-700">
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Sudah di daftar</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isSavingDraft}
                                  onClick={() => handleAddFromCatalog(item)}
                                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Tambah</span>
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleAddManualSubmit} className="mt-3 space-y-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={manualIsTimbang}
                    disabled={isSavingDraft}
                    onChange={(e) => {
                      const nextTimbang = e.target.checked;
                      setManualIsTimbang(nextTimbang);
                      setManualSatuan(nextTimbang ? 'kg' : 'bungkus');
                      if (manualError) setManualError(null);
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>Produk Timbangan (Ikan Hidup Segar / Harga per Kg)</span>
                </label>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="manual-item-nama"
                      className="block text-[11px] font-medium text-slate-700"
                    >
                      Nama Produk Baru *
                    </label>
                    <input
                      id="manual-item-nama"
                      type="text"
                      maxLength={BARANG_NAMA_MAX_LENGTH}
                      value={manualNama}
                      disabled={isSavingDraft}
                      onChange={(e) => {
                        setManualNama(e.target.value);
                        if (manualError) setManualError(null);
                      }}
                      placeholder={
                        manualIsTimbang
                          ? 'Contoh: Ikan Lele Hidup Segar'
                          : 'Contoh: Gudang Garam Merah 12'
                      }
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="manual-item-qty"
                      className="block text-[11px] font-medium text-slate-700"
                    >
                      {manualIsTimbang ? 'Berat (Kg) *' : 'QTY *'}
                    </label>
                    <input
                      id="manual-item-qty"
                      type="text"
                      inputMode={manualIsTimbang ? 'decimal' : 'numeric'}
                      value={manualQty}
                      disabled={isSavingDraft}
                      onChange={(e) => {
                        setManualQty(e.target.value);
                        if (manualError) setManualError(null);
                      }}
                      placeholder={manualIsTimbang ? '1,5' : '1'}
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-center font-mono text-sm font-semibold text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="manual-item-satuan"
                      className="block text-[11px] font-medium text-slate-700"
                    >
                      Satuan
                    </label>
                    <select
                      id="manual-item-satuan"
                      value={manualIsTimbang ? 'kg' : manualSatuan}
                      disabled={isSavingDraft || manualIsTimbang}
                      onChange={(e) => setManualSatuan(e.target.value as SatuanBelanja)}
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                    >
                      {manualIsTimbang ? (
                        <option value="kg">Kg (×1.000 g)</option>
                      ) : (
                        <>
                          <option value="bungkus">Bungkus</option>
                          <option value="slop">Slop (10)</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor="manual-item-modal"
                      className="block text-[11px] font-medium text-slate-700"
                    >
                      {manualIsTimbang ? 'Modal/kg (Opsional)' : 'Modal/bks (Opsional)'}
                    </label>
                    <input
                      id="manual-item-modal"
                      type="text"
                      inputMode="numeric"
                      value={manualHargaModal}
                      disabled={isSavingDraft}
                      onChange={(e) => {
                        setManualHargaModal(e.target.value);
                        if (manualError) setManualError(null);
                      }}
                      placeholder="Rp 0"
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-right font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between">
                  <div className="w-full sm:max-w-[230px]">
                    <label
                      htmlFor="manual-item-jual"
                      className="block text-[11px] font-medium text-slate-700"
                    >
                      {manualIsTimbang
                        ? 'Harga Jual/kg (Opsional)'
                        : 'Harga Jual/bks (Opsional)'}
                    </label>
                    <input
                      id="manual-item-jual"
                      type="text"
                      inputMode="numeric"
                      value={manualHargaJual}
                      disabled={isSavingDraft}
                      onChange={(e) => {
                        setManualHargaJual(e.target.value);
                        if (manualError) setManualError(null);
                      }}
                      placeholder="Samakan dgn modal"
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-right font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSavingDraft}
                    className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah ke Daftar</span>
                  </button>
                </div>

                {exactCatalogMatchForManual && (
                  <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between">
                    <span>
                      Produk <span className="font-semibold">"{exactCatalogMatchForManual.nama}"</span> sudah ada di Data Barang (sisa stok: {formatStokRokokDisplay(exactCatalogMatchForManual)}).
                    </span>
                    {!selectedIdSet.has(exactCatalogMatchForManual.id) ? (
                      <button
                        type="button"
                        onClick={() => {
                          handleAddFromCatalog(exactCatalogMatchForManual);
                          setManualNama('');
                          setManualError(null);
                        }}
                        className="inline-flex min-h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        <span>Pakai dari Data Barang</span>
                      </button>
                    ) : (
                      <span className="shrink-0 font-medium text-emerald-700">
                        Sudah ada di daftar
                      </span>
                    )}
                  </div>
                )}

                {manualError && (
                  <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-red-600">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{manualError}</span>
                  </p>
                )}

                <p className="text-[11px] text-slate-500">
                  Saat disimpan sebagai Draft, produk baru otomatis dicatat ke Data Barang dengan stok awal 0 agar siap masuk stok saat barang tiba.
                </p>
              </form>
            )}
          </section>

          {computedRows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center">
              <p className="text-sm font-medium text-slate-900">
                Belum ada barang dalam daftar belanja
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Gunakan kolom Tambah Produk di atas untuk memilih dari Data Barang atau menginput produk baru secara manual.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-600">
                      <th scope="col" className="px-4 py-3">
                        Nama Barang &amp; Sisa Stok
                      </th>
                      <th scope="col" className="px-3 py-3">
                        QTY Belanja
                      </th>
                      <th scope="col" className="px-3 py-3">
                        Satuan
                      </th>
                      <th scope="col" className="px-3 py-3 text-right">
                        Total Modal
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Hapus
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {computedRows.map((row) => {
                      const hasError = showErrors && !row.isValid;
                      const isRowCopied = copiedRowId === row.id;
                      return (
                        <tr key={row.id} className="align-top hover:bg-slate-50/60">
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900">{row.nama}</p>
                                <p className="mt-0.5 text-xs text-slate-500">
                                  {row.isManualNew && (
                                    <>
                                      <span className="font-medium text-emerald-700">
                                        Produk baru manual
                                      </span>
                                      <span aria-hidden="true"> · </span>
                                    </>
                                  )}
                                  Sisa stok:{' '}
                                  <span
                                    className={`font-mono font-medium tabular-nums ${
                                      row.isOutOfStock ? 'text-red-600' : 'text-slate-700'
                                    }`}
                                  >
                                    {row.stokDisplay}
                                  </span>
                                  <span aria-hidden="true"> · </span>
                                  {row.isTimbang ? 'Modal/kg:' : 'Modal/bks:'}{' '}
                                  <span className="font-mono text-slate-700 tabular-nums">
                                    {formatRupiah(row.hargaModal)}
                                  </span>
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleCopyRowNamaStok(row)}
                                title={`Salin "${row.nama} | Sisa Stok: ${row.stokDisplay}"`}
                                aria-label={`Salin nama barang dan sisa stok ${row.nama}`}
                                className="inline-flex min-h-[28px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-600"
                              >
                                {isRowCopied ? (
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
                          </td>

                          <td className="px-3 py-2.5">
                            <input
                              type="text"
                              inputMode={row.isTimbang ? 'decimal' : 'numeric'}
                              value={row.qtyRaw}
                              disabled={isSavingDraft}
                              onChange={(e) => handleQtyChange(row.id, e.target.value)}
                              placeholder={row.isTimbang ? '0,0' : '0'}
                              aria-label={`${row.isTimbang ? 'Berat (kg)' : 'QTY belanja'} ${row.nama}`}
                              aria-invalid={hasError}
                              className={`min-h-[38px] w-24 rounded-lg border bg-white px-2.5 py-1.5 text-center font-mono text-sm font-semibold text-slate-900 tabular-nums placeholder:text-slate-400 focus:ring-2 focus:outline-none disabled:bg-slate-50 ${
                                hasError
                                  ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                                  : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                              }`}
                            />
                            {hasError && row.errorMessage && (
                              <p
                                role="alert"
                                className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-600"
                              >
                                <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>{row.errorMessage}</span>
                              </p>
                            )}
                          </td>

                          <td className="px-3 py-2.5">
                            <select
                              value={row.satuan}
                              disabled={isSavingDraft || row.isTimbang}
                              onChange={(e) =>
                                handleSatuanChange(row.id, e.target.value as SatuanBelanja)
                              }
                              aria-label={`Satuan belanja ${row.nama}`}
                              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                            >
                              {row.isTimbang ? (
                                <option value="kg">Kg (×1.000 g)</option>
                              ) : (
                                <>
                                  <option value="bungkus">Bungkus (×1)</option>
                                  <option value="slop">Slop (10 bks)</option>
                                </>
                              )}
                            </select>
                          </td>

                          <td className="px-3 py-3 text-right">
                            {row.isValid ? (
                              <div>
                                <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                                  {formatRupiah(row.subtotalModal)}
                                </p>
                                <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                  {row.satuan === 'kg'
                                    ? `+${formatBeratGram(row.totalBungkus)}`
                                    : `${formatAngka(row.totalBungkus)} bungkus`}
                                </p>
                              </div>
                            ) : (
                              <span className="font-mono text-xs text-slate-400">—</span>
                            )}
                          </td>

                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              disabled={isSavingDraft}
                              onClick={() => handleRemoveRow(row)}
                              aria-label={`Hapus ${row.nama} dari daftar belanja`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Ringkasan Total Belanja & Pratinjau Salin */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-700">
                      Pratinjau Teks Salinan
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyActivePreview()}
                      disabled={computedRows.length === 0 || isSavingDraft}
                      className="inline-flex min-h-[28px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      <span>Salin Pratinjau</span>
                    </button>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Pilih format teks salinan"
                    className="mt-2.5 inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={copyFormat === 'stok'}
                      onClick={() => setCopyFormat('stok')}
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
                      aria-selected={copyFormat === 'qty'}
                      onClick={() => setCopyFormat('qty')}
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
                      aria-selected={copyFormat === 'lengkap'}
                      onClick={() => setCopyFormat('lengkap')}
                      className={`min-h-[28px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        copyFormat === 'lengkap'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      QTY &amp; Sisa Stok
                    </button>
                  </div>

                  {activePreviewText ? (
                    <pre className="mt-2.5 max-h-36 overflow-y-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-800">
                      {activePreviewText}
                    </pre>
                  ) : (
                    <p className="mt-2.5 text-xs text-slate-400">
                      Isi QTY barang di atas untuk melihat format teks yang menyertakan QTY belanja.
                    </p>
                  )}
                </div>

                <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2 text-slate-600">
                      <span>Barang terisi QTY</span>
                      <span className="font-mono font-medium text-slate-900 tabular-nums">
                        {formatAngka(summary.filledCount)} / {formatAngka(computedRows.length)} barang
                      </span>
                    </div>
                    {manualProductCount > 0 && (
                      <div className="flex items-center justify-between gap-2 text-slate-600">
                        <span>Produk baru manual</span>
                        <span className="font-mono font-medium text-emerald-700 tabular-nums">
                          {formatAngka(manualProductCount)} produk
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 text-slate-600">
                      <span>Total kuantitas</span>
                      <span className="font-mono font-medium text-slate-900 tabular-nums">
                        {summary.totalBungkus > 0 && summary.totalGramTimbang > 0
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
                    <span className="font-mono text-xl font-semibold tracking-tight text-emerald-700 tabular-nums">
                      {formatRupiah(summary.totalBelanjaModal)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          {showErrors && !summary.allComplete && computedRows.length > 0 && (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-xs font-medium text-red-600"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Lengkapi QTY semua barang terlebih dahulu sebelum menyalin QTY atau menyimpan draft.</span>
            </p>
          )}

          {copyStatus.state === 'copied' && (
            <p
              role="status"
              className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-800"
            >
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{copyStatus.label}</span>
            </p>
          )}

          {copyStatus.state === 'error' && (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-xs font-medium text-red-600"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Gagal menyalin otomatis. Silakan salin manual dari kotak pratinjau.</span>
            </p>
          )}
        </div>

        {/* Footer Modal */}
        <div className="flex flex-col-reverse gap-2.5 border-t border-slate-200 px-5 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-6">
          <button
            type="button"
            onClick={onClose}
            disabled={isSavingDraft}
            className="min-h-[40px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            Tutup
          </button>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={() => void handleCopyNamaStok()}
              disabled={computedRows.length === 0 || isSavingDraft}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              <span>Salin Nama &amp; Sisa Stok</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyWhatsApp()}
              disabled={computedRows.length === 0 || isSavingDraft}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              <span>Salin Nama &amp; QTY</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSaveAsDraft()}
              disabled={computedRows.length === 0 || isSavingDraft}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
              <span>{isSavingDraft ? 'Menyimpan Draft...' : 'Simpan sebagai Draft'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
