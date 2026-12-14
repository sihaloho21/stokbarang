import {
  AlertCircle,
  ArrowRight,
  Check,
  History,
  PackagePlus,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { FormEvent, KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useState } from 'react';
import {
  BARANG_HARGA_MAX,
  BARANG_KETERANGAN_MAX_LENGTH,
  BARANG_NAMA_MAX_LENGTH,
  BARANG_STOK_MAX,
  DRAFT_CATATAN_MAX_LENGTH,
  DRAFT_KG_QTY_MAX,
  DRAFT_MAX_ITEMS,
  DRAFT_QTY_MAX,
} from '../services/inventoryService';
import {
  BARANG_TAG_MAX_COUNT,
  BARANG_TAG_MAX_LENGTH,
  BarangItem,
  BarangMasukEntryPayload,
  DEFAULT_LOW_STOCK_THRESHOLD,
  ECERAN_MAX_ISI_PER_BUNGKUS,
  ECERAN_MIN_ISI_PER_BUNGKUS,
  ECERAN_MIN_PAKET_QTY,
  ECERAN_ROKOK_PRESETS,
  EceranRokokConfig,
  EceranRokokPreset,
  JejakWacItem,
  SLOP_MULTIPLIER,
  SatuanBelanja,
  TIMBANG_GRAM_PER_KG,
  encodeKeteranganWithTags,
  formatAngka,
  formatAngkaDesimal,
  formatBeratGram,
  formatRupiah,
  formatStokRokokDisplay,
  formatTanggalJam,
  getBarangLowStockStatus,
  getEffectiveStokBungkus,
  hitungWac,
  matchEceranRokokPreset,
  normalizeSingleTag,
  parseBeratDesimal,
} from '../types/inventory';

interface BarangMasukModalProps {
  isOpen: boolean;
  items: BarangItem[];
  wacLogs: JejakWacItem[];
  availableTags: string[];
  lowStockThreshold?: number;
  isSubmitting?: boolean;
  onClose: () => void;
  onSubmit: (
    entries: BarangMasukEntryPayload[],
    catatan: string
  ) => Promise<boolean>;
}

type ModalTab = 'catat' | 'riwayat';
type LeftPanelMode = 'catalog' | 'new';
type NewProductJenis = 'satuan' | 'eceran' | 'timbang';

interface ExistingQueueRow {
  rowId: string;
  kind: 'existing';
  barangId: string;
  qtyRaw: string;
  satuan: SatuanBelanja;
  hargaBeliRaw: string;
}

interface NewQueueRow {
  rowId: string;
  kind: 'new';
  nama: string;
  tags: string[];
  isTimbang: boolean;
  eceranConfig: EceranRokokConfig | null;
  hargaJual: number;
  qtyRaw: string;
  satuan: SatuanBelanja;
  hargaBeliRaw: string;
}

type QueueRow = ExistingQueueRow | NewQueueRow;

interface ComputedQueueRow {
  row: QueueRow;
  nama: string;
  isNew: boolean;
  isTimbang: boolean;
  hasEceran: boolean;
  tags: string[];
  currentStokDisplay: string;
  currentHargaModal: number;
  hargaJualDisplay: number;
  validQty: number;
  validHargaBeli: number;
  baseQty: number;
  hargaPerBase: number;
  subtotalModal: number;
  nextStokDisplay: string;
  nextHargaModalWac: number;
  isValid: boolean;
  errorMessage: string | null;
}

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return NaN;
  const num = Number(trimmed);
  return Number.isInteger(num) ? num : NaN;
}

function parseNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return NaN;
  const num = Number(trimmed);
  return Number.isFinite(num) ? Math.round(num) : NaN;
}

function createRowId(): string {
  return `bm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatSatuanUnitLabel(satuan: SatuanBelanja): string {
  if (satuan === 'kg') return 'kg';
  if (satuan === 'slop') return 'slop';
  return 'bks';
}

export function BarangMasukModal({
  isOpen,
  items,
  wacLogs,
  availableTags,
  lowStockThreshold = DEFAULT_LOW_STOCK_THRESHOLD,
  isSubmitting = false,
  onClose,
  onSubmit,
}: BarangMasukModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('catat');
  const [leftMode, setLeftMode] = useState<LeftPanelMode>('catalog');
  const [catatan, setCatatan] = useState('');
  const [queueRows, setQueueRows] = useState<QueueRow[]>([]);
  const [showErrors, setShowErrors] = useState(false);

  // Catalog picker state
  const [catalogSearch, setCatalogSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // Inline new product form state
  const [newNama, setNewNama] = useState('');
  const [newTagInput, setNewTagInput] = useState('');
  const [newTags, setNewTags] = useState<string[]>([]);
  const [newJenis, setNewJenis] = useState<NewProductJenis>('satuan');
  const [newHargaJual, setNewHargaJual] = useState('');
  const [newSatuanMasuk, setNewSatuanMasuk] = useState<SatuanBelanja>('bungkus');
  const [newQtyMasuk, setNewQtyMasuk] = useState('1');
  const [newHargaBeli, setNewHargaBeli] = useState('');
  const [newIsiPerBungkus, setNewIsiPerBungkus] = useState('12');
  const [newHargaBatang, setNewHargaBatang] = useState('');
  const [newPaketEnabled, setNewPaketEnabled] = useState(false);
  const [newPaketQty, setNewPaketQty] = useState('');
  const [newPaketHarga, setNewPaketHarga] = useState('');
  const [newFormError, setNewFormError] = useState<string | null>(null);

  // History tab state
  const [historySearch, setHistorySearch] = useState('');
  const [historySourceFilter, setHistorySourceFilter] = useState<
    'semua' | 'belanja_masuk' | 'stok_awal'
  >('semua');

  const itemMap = useMemo(
    () => new Map<string, BarangItem>(items.map((item) => [item.id, item])),
    [items]
  );

  const incomingLogs = useMemo(
    () =>
      wacLogs.filter(
        (log) => log.sumber === 'belanja_masuk' || log.sumber === 'stok_awal'
      ),
    [wacLogs]
  );

  const resetNewProductForm = () => {
    setNewNama('');
    setNewTagInput('');
    setNewTags([]);
    setNewJenis('satuan');
    setNewHargaJual('');
    setNewSatuanMasuk('bungkus');
    setNewQtyMasuk('1');
    setNewHargaBeli('');
    setNewIsiPerBungkus('12');
    setNewHargaBatang('');
    setNewPaketEnabled(false);
    setNewPaketQty('');
    setNewPaketHarga('');
    setNewFormError(null);
  };

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('catat');
    setLeftMode('catalog');
    setCatatan('');
    setQueueRows([]);
    setShowErrors(false);
    setCatalogSearch('');
    setLowStockOnly(false);
    setHistorySearch('');
    setHistorySourceFilter('semua');
    resetNewProductForm();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  const queuedExistingIds = useMemo(() => {
    const set = new Set<string>();
    for (const row of queueRows) {
      if (row.kind === 'existing') set.add(row.barangId);
    }
    return set;
  }, [queueRows]);

  const lowStockCount = useMemo(
    () =>
      items.filter(
        (item) => getBarangLowStockStatus(item, lowStockThreshold) !== 'aman'
      ).length,
    [items, lowStockThreshold]
  );

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return items
      .filter((item) => {
        if (
          lowStockOnly &&
          getBarangLowStockStatus(item, lowStockThreshold) === 'aman'
        ) {
          return false;
        }
        if (!q) return true;
        return (
          item.nama.toLowerCase().includes(q) ||
          item.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        const aLow = getBarangLowStockStatus(a, lowStockThreshold) !== 'aman' ? 0 : 1;
        const bLow = getBarangLowStockStatus(b, lowStockThreshold) !== 'aman' ? 0 : 1;
        if (aLow !== bLow) return aLow - bLow;
        return a.nama.localeCompare(b.nama, 'id-ID');
      });
  }, [items, catalogSearch, lowStockOnly, lowStockThreshold]);

  const computedRows = useMemo<ComputedQueueRow[]>(() => {
    return queueRows.map((row) => {
      if (row.kind === 'existing') {
        const liveItem = itemMap.get(row.barangId);
        if (!liveItem) {
          return {
            row,
            nama: 'Barang tidak ditemukan',
            isNew: false,
            isTimbang: false,
            hasEceran: false,
            tags: [],
            currentStokDisplay: '-',
            currentHargaModal: 0,
            hargaJualDisplay: 0,
            validQty: 0,
            validHargaBeli: 0,
            baseQty: 0,
            hargaPerBase: 0,
            subtotalModal: 0,
            nextStokDisplay: '-',
            nextHargaModalWac: 0,
            isValid: false,
            errorMessage: 'Produk sudah dihapus dari Data Barang. Hapus baris ini.',
          };
        }

        const isTimbang = Boolean(liveItem.timbangConfig);
        const satuan: SatuanBelanja = isTimbang
          ? 'kg'
          : row.satuan === 'slop'
            ? 'slop'
            : 'bungkus';

        let validQty = 0;
        let baseQty = 0;
        let errorMessage: string | null = null;

        if (isTimbang) {
          const parsedWeight = parseBeratDesimal(row.qtyRaw);
          if (parsedWeight === null || parsedWeight < 0.001) {
            errorMessage = 'Isi berat minimal 0,001 kg.';
          } else if (parsedWeight > DRAFT_KG_QTY_MAX) {
            errorMessage = `Berat maksimal ${formatAngka(DRAFT_KG_QTY_MAX)} kg.`;
          } else {
            validQty = Math.round(parsedWeight * TIMBANG_GRAM_PER_KG) / TIMBANG_GRAM_PER_KG;
            baseQty = Math.round(validQty * TIMBANG_GRAM_PER_KG);
          }
        } else {
          const parsedInt = parsePositiveInt(row.qtyRaw);
          if (parsedInt === null || Number.isNaN(parsedInt) || parsedInt < 1) {
            errorMessage = 'Isi jumlah minimal 1.';
          } else if (parsedInt > DRAFT_QTY_MAX) {
            errorMessage = `Jumlah maksimal ${formatAngka(DRAFT_QTY_MAX)}.`;
          } else {
            validQty = parsedInt;
            baseQty = parsedInt * (satuan === 'slop' ? SLOP_MULTIPLIER : 1);
          }
        }

        const parsedHarga = parseNonNegativeInt(row.hargaBeliRaw);
        let validHargaBeli = 0;
        if (!errorMessage) {
          if (parsedHarga === null || Number.isNaN(parsedHarga) || parsedHarga < 0) {
            errorMessage = 'Isi harga beli (Rp >= 0).';
          } else if (parsedHarga > BARANG_HARGA_MAX) {
            errorMessage = 'Harga beli melebihi batas maksimum.';
          } else {
            validHargaBeli = parsedHarga;
          }
        } else if (parsedHarga !== null && !Number.isNaN(parsedHarga) && parsedHarga >= 0) {
          validHargaBeli = parsedHarga;
        }

        if (!errorMessage && liveItem.stok + baseQty > BARANG_STOK_MAX) {
          errorMessage = 'Total stok melebihi batas maksimum penyimpanan.';
        }

        const subtotalModal = isTimbang
          ? Math.round(validHargaBeli * (baseQty / TIMBANG_GRAM_PER_KG))
          : validHargaBeli * validQty;

        const hargaPerBase =
          baseQty > 0
            ? isTimbang
              ? validHargaBeli
              : Math.round(subtotalModal / baseQty)
            : 0;

        const nextStokRaw = liveItem.stok + baseQty;
        const nextStokDisplay = formatStokRokokDisplay({
          stok: nextStokRaw,
          eceranConfig: liveItem.eceranConfig,
          timbangConfig: liveItem.timbangConfig,
        });

        let nextHargaModalWac = liveItem.hargaModal;
        if (baseQty > 0) {
          if (isTimbang) {
            nextHargaModalWac = hitungWac({
              stokLama: liveItem.stok / TIMBANG_GRAM_PER_KG,
              hppLama: liveItem.hargaModal,
              qtyBaru: baseQty / TIMBANG_GRAM_PER_KG,
              hargaBeliBaru: hargaPerBase,
            });
          } else {
            nextHargaModalWac = hitungWac({
              stokLama: getEffectiveStokBungkus(liveItem),
              hppLama: liveItem.hargaModal,
              qtyBaru: baseQty,
              hargaBeliBaru: hargaPerBase,
            });
          }
        }

        return {
          row,
          nama: liveItem.nama,
          isNew: false,
          isTimbang,
          hasEceran: Boolean(liveItem.eceranConfig),
          tags: liveItem.tags,
          currentStokDisplay: formatStokRokokDisplay(liveItem),
          currentHargaModal: liveItem.hargaModal,
          hargaJualDisplay: liveItem.hargaJual,
          validQty,
          validHargaBeli,
          baseQty,
          hargaPerBase,
          subtotalModal,
          nextStokDisplay,
          nextHargaModalWac,
          isValid: errorMessage === null,
          errorMessage,
        };
      }

      // New product row
      const isTimbang = row.isTimbang;
      const satuan: SatuanBelanja = isTimbang
        ? 'kg'
        : row.satuan === 'slop'
          ? 'slop'
          : 'bungkus';

      let validQty = 0;
      let baseQty = 0;
      let errorMessage: string | null = null;

      if (isTimbang) {
        const parsedWeight = parseBeratDesimal(row.qtyRaw);
        if (parsedWeight === null || parsedWeight < 0.001) {
          errorMessage = 'Isi berat minimal 0,001 kg.';
        } else if (parsedWeight > DRAFT_KG_QTY_MAX) {
          errorMessage = `Berat maksimal ${formatAngka(DRAFT_KG_QTY_MAX)} kg.`;
        } else {
          validQty = Math.round(parsedWeight * TIMBANG_GRAM_PER_KG) / TIMBANG_GRAM_PER_KG;
          baseQty = Math.round(validQty * TIMBANG_GRAM_PER_KG);
        }
      } else {
        const parsedInt = parsePositiveInt(row.qtyRaw);
        if (parsedInt === null || Number.isNaN(parsedInt) || parsedInt < 1) {
          errorMessage = 'Isi jumlah minimal 1.';
        } else if (parsedInt > DRAFT_QTY_MAX) {
          errorMessage = `Jumlah maksimal ${formatAngka(DRAFT_QTY_MAX)}.`;
        } else {
          validQty = parsedInt;
          baseQty = parsedInt * (satuan === 'slop' ? SLOP_MULTIPLIER : 1);
        }
      }

      const parsedHarga = parseNonNegativeInt(row.hargaBeliRaw);
      let validHargaBeli = 0;
      if (!errorMessage) {
        if (parsedHarga === null || Number.isNaN(parsedHarga) || parsedHarga < 0) {
          errorMessage = 'Isi harga beli (Rp >= 0).';
        } else if (parsedHarga > BARANG_HARGA_MAX) {
          errorMessage = 'Harga beli melebihi batas maksimum.';
        } else {
          validHargaBeli = parsedHarga;
        }
      } else if (parsedHarga !== null && !Number.isNaN(parsedHarga) && parsedHarga >= 0) {
        validHargaBeli = parsedHarga;
      }

      if (!errorMessage && baseQty > BARANG_STOK_MAX) {
        errorMessage = 'Stok awal melebihi batas maksimum penyimpanan.';
      }

      const subtotalModal = isTimbang
        ? Math.round(validHargaBeli * (baseQty / TIMBANG_GRAM_PER_KG))
        : validHargaBeli * validQty;

      const hargaPerBase =
        baseQty > 0
          ? isTimbang
            ? validHargaBeli
            : Math.round(subtotalModal / baseQty)
          : 0;

      const nextStokDisplay = formatStokRokokDisplay({
        stok: baseQty,
        eceranConfig: row.eceranConfig,
        timbangConfig: isTimbang ? { unit: 'kg' } : null,
      });

      return {
        row,
        nama: row.nama,
        isNew: true,
        isTimbang,
        hasEceran: Boolean(row.eceranConfig),
        tags: row.tags,
        currentStokDisplay: 'Produk Baru (0)',
        currentHargaModal: 0,
        hargaJualDisplay: row.hargaJual,
        validQty,
        validHargaBeli,
        baseQty,
        hargaPerBase,
        subtotalModal,
        nextStokDisplay,
        nextHargaModalWac: hargaPerBase,
        isValid: errorMessage === null,
        errorMessage,
      };
    });
  }, [queueRows, itemMap]);

  const summary = useMemo(() => {
    let existingCount = 0;
    let newCount = 0;
    let totalBungkus = 0;
    let totalGram = 0;
    let totalModalBelanja = 0;
    let invalidCount = 0;

    for (const c of computedRows) {
      if (c.isNew) newCount += 1;
      else existingCount += 1;
      if (!c.isValid) {
        invalidCount += 1;
      }
      if (c.isTimbang) {
        totalGram += c.baseQty;
      } else {
        totalBungkus += c.baseQty;
      }
      totalModalBelanja += c.subtotalModal;
    }

    return {
      itemCount: computedRows.length,
      existingCount,
      newCount,
      totalBungkus,
      totalGram,
      totalModalBelanja,
      invalidCount,
    };
  }, [computedRows]);

  const filteredHistoryLogs = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return incomingLogs.filter((log) => {
      if (historySourceFilter !== 'semua' && log.sumber !== historySourceFilter) {
        return false;
      }
      if (!q) return true;
      return (
        log.namaBarang.toLowerCase().includes(q) ||
        log.alasan.toLowerCase().includes(q)
      );
    });
  }, [incomingLogs, historySearch, historySourceFilter]);

  const matchedPreset = useMemo(() => {
    if (newJenis !== 'eceran') return null;
    return matchEceranRokokPreset(newNama);
  }, [newJenis, newNama]);

  if (!isOpen) return null;

  function handleAddExisting(item: BarangItem) {
    if (queuedExistingIds.has(item.id)) return;
    if (queueRows.length >= DRAFT_MAX_ITEMS) return;
    const isTimbang = Boolean(item.timbangConfig);
    setQueueRows((prev) => [
      ...prev,
      {
        rowId: createRowId(),
        kind: 'existing',
        barangId: item.id,
        qtyRaw: '1',
        satuan: isTimbang ? 'kg' : 'bungkus',
        hargaBeliRaw: String(Math.max(0, Math.round(item.hargaModal))),
      },
    ]);
  }

  function handleRemoveRow(rowId: string) {
    setQueueRows((prev) => prev.filter((r) => r.rowId !== rowId));
  }

  function handleUpdateRowQty(rowId: string, nextQtyRaw: string) {
    setQueueRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, qtyRaw: nextQtyRaw } : r))
    );
  }

  function handleUpdateRowHargaBeli(rowId: string, nextHargaRaw: string) {
    setQueueRows((prev) =>
      prev.map((r) =>
        r.rowId === rowId ? { ...r, hargaBeliRaw: nextHargaRaw } : r
      )
    );
  }

  function handleToggleRowSatuan(rowId: string, targetSatuan: SatuanBelanja) {
    setQueueRows((prev) =>
      prev.map((r) => {
        if (r.rowId !== rowId) return r;
        const isTimbang =
          r.kind === 'new'
            ? r.isTimbang
            : Boolean(itemMap.get(r.barangId)?.timbangConfig);
        if (isTimbang || targetSatuan === 'kg' || r.satuan === targetSatuan) {
          return r;
        }
        const parsedHarga = parseNonNegativeInt(r.hargaBeliRaw);
        let scaledHargaRaw = r.hargaBeliRaw;
        if (parsedHarga !== null && !Number.isNaN(parsedHarga)) {
          if (r.satuan === 'bungkus' && targetSatuan === 'slop') {
            scaledHargaRaw = String(Math.round(parsedHarga * SLOP_MULTIPLIER));
          } else if (r.satuan === 'slop' && targetSatuan === 'bungkus') {
            scaledHargaRaw = String(Math.round(parsedHarga / SLOP_MULTIPLIER));
          }
        }
        return {
          ...r,
          satuan: targetSatuan,
          hargaBeliRaw: scaledHargaRaw,
        };
      })
    );
  }

  function handleApplyPreset(preset: EceranRokokPreset) {
    setNewJenis('eceran');
    setNewIsiPerBungkus(String(preset.isiPerBungkus));
    setNewHargaBatang(String(preset.hargaBatang));
    if (preset.paketQty && preset.paketHarga !== null) {
      setNewPaketEnabled(true);
      setNewPaketQty(String(preset.paketQty));
      setNewPaketHarga(String(preset.paketHarga));
    } else {
      setNewPaketEnabled(false);
      setNewPaketQty('');
      setNewPaketHarga('');
    }
    if (!newTags.some((t) => t.toLowerCase() === 'rokok') && newTags.length < BARANG_TAG_MAX_COUNT) {
      setNewTags((prev) => [...prev, 'Rokok']);
    }
    setNewFormError(null);
  }

  function handleAddTag(rawTag: string) {
    const clean = normalizeSingleTag(rawTag);
    if (!clean) return;
    if (clean.length > BARANG_TAG_MAX_LENGTH) return;
    if (newTags.length >= BARANG_TAG_MAX_COUNT) return;
    if (newTags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setNewTagInput('');
      return;
    }
    setNewTags((prev) => [...prev, clean]);
    setNewTagInput('');
  }

  function handleTagKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      handleAddTag(newTagInput);
    }
  }

  function handleSwitchNewJenis(jenis: NewProductJenis) {
    setNewJenis(jenis);
    setNewFormError(null);
    if (jenis === 'timbang') {
      setNewSatuanMasuk('kg');
    } else if (newSatuanMasuk === 'kg') {
      setNewSatuanMasuk('bungkus');
    }
    if (jenis === 'eceran' && !newTags.some((t) => t.toLowerCase() === 'rokok') && newTags.length < BARANG_TAG_MAX_COUNT) {
      setNewTags((prev) => [...prev, 'Rokok']);
    }
  }

  function handleSwitchNewSatuanMasuk(targetSatuan: SatuanBelanja) {
    if (newJenis === 'timbang' || targetSatuan === 'kg' || newSatuanMasuk === targetSatuan) {
      return;
    }
    const parsedHarga = parseNonNegativeInt(newHargaBeli);
    if (parsedHarga !== null && !Number.isNaN(parsedHarga)) {
      if (newSatuanMasuk === 'bungkus' && targetSatuan === 'slop') {
        setNewHargaBeli(String(Math.round(parsedHarga * SLOP_MULTIPLIER)));
      } else if (newSatuanMasuk === 'slop' && targetSatuan === 'bungkus') {
        setNewHargaBeli(String(Math.round(parsedHarga / SLOP_MULTIPLIER)));
      }
    }
    setNewSatuanMasuk(targetSatuan);
  }

  function handleAddNewProductToQueue() {
    if (queueRows.length >= DRAFT_MAX_ITEMS) {
      setNewFormError(`Maksimal ${DRAFT_MAX_ITEMS} baris dalam satu pencatatan.`);
      return;
    }

    const cleanNama = newNama.trim();
    if (!cleanNama) {
      setNewFormError('Nama produk baru wajib diisi.');
      return;
    }
    if (cleanNama.length > BARANG_NAMA_MAX_LENGTH) {
      setNewFormError(`Nama produk maksimal ${BARANG_NAMA_MAX_LENGTH} karakter.`);
      return;
    }

    const duplicateExisting = items.find(
      (i) => i.nama.trim().toLowerCase() === cleanNama.toLowerCase()
    );
    if (duplicateExisting) {
      setNewFormError(
        `"${duplicateExisting.nama}" sudah terdaftar di Data Barang. Gunakan tab "Pilih dari Katalog".`
      );
      return;
    }

    const duplicateNewInQueue = queueRows.some(
      (r) => r.kind === 'new' && r.nama.trim().toLowerCase() === cleanNama.toLowerCase()
    );
    if (duplicateNewInQueue) {
      setNewFormError(`Produk baru "${cleanNama}" sudah ada di daftar masuk.`);
      return;
    }

    const parsedHargaJual = parseNonNegativeInt(newHargaJual);
    if (parsedHargaJual === null || Number.isNaN(parsedHargaJual) || parsedHargaJual < 0) {
      setNewFormError('Isi harga jual yang valid (Rp >= 0).');
      return;
    }
    if (parsedHargaJual > BARANG_HARGA_MAX) {
      setNewFormError('Harga jual melebihi batas maksimum.');
      return;
    }

    const isTimbang = newJenis === 'timbang';
    const satuan: SatuanBelanja = isTimbang ? 'kg' : newSatuanMasuk;

    if (isTimbang) {
      const weight = parseBeratDesimal(newQtyMasuk);
      if (weight === null || weight < 0.001 || weight > DRAFT_KG_QTY_MAX) {
        setNewFormError('Isi berat masuk minimal 0,001 kg.');
        return;
      }
    } else {
      const qtyInt = parsePositiveInt(newQtyMasuk);
      if (qtyInt === null || Number.isNaN(qtyInt) || qtyInt < 1 || qtyInt > DRAFT_QTY_MAX) {
        setNewFormError('Isi jumlah masuk minimal 1.');
        return;
      }
    }

    const parsedHargaBeli = parseNonNegativeInt(newHargaBeli);
    if (parsedHargaBeli === null || Number.isNaN(parsedHargaBeli) || parsedHargaBeli < 0) {
      setNewFormError('Isi harga beli per satuan yang valid.');
      return;
    }
    if (parsedHargaBeli > BARANG_HARGA_MAX) {
      setNewFormError('Harga beli melebihi batas maksimum.');
      return;
    }

    let eceranConfig: EceranRokokConfig | null = null;
    if (newJenis === 'eceran') {
      const isi = parsePositiveInt(newIsiPerBungkus);
      if (
        isi === null ||
        Number.isNaN(isi) ||
        isi < ECERAN_MIN_ISI_PER_BUNGKUS ||
        isi > ECERAN_MAX_ISI_PER_BUNGKUS
      ) {
        setNewFormError(
          `Isi per bungkus harus antara ${ECERAN_MIN_ISI_PER_BUNGKUS} hingga ${ECERAN_MAX_ISI_PER_BUNGKUS} batang.`
        );
        return;
      }

      const hargaBtg = parseNonNegativeInt(newHargaBatang);
      if (hargaBtg === null || Number.isNaN(hargaBtg) || hargaBtg < 0) {
        setNewFormError('Isi harga eceran per batang yang valid.');
        return;
      }

      let paketQty: number | null = null;
      let paketHarga: number | null = null;
      if (newPaketEnabled) {
        const pq = parsePositiveInt(newPaketQty);
        const ph = parseNonNegativeInt(newPaketHarga);
        if (pq === null || Number.isNaN(pq) || pq < ECERAN_MIN_PAKET_QTY || pq > isi) {
          setNewFormError(
            `Jumlah batang paket harus ${ECERAN_MIN_PAKET_QTY} hingga ${isi} batang.`
          );
          return;
        }
        if (ph === null || Number.isNaN(ph) || ph < 0) {
          setNewFormError('Isi harga paket eceran yang valid.');
          return;
        }
        paketQty = pq;
        paketHarga = ph;
      }

      eceranConfig = {
        isiPerBungkus: isi,
        hargaBatang: hargaBtg,
        paketQty,
        paketHarga,
        sisaBatang: 0,
      };
    }

    const encodedCheck = encodeKeteranganWithTags(
      '',
      newTags,
      BARANG_KETERANGAN_MAX_LENGTH,
      null,
      eceranConfig,
      isTimbang ? { unit: 'kg' } : null
    );
    if (encodedCheck.tooLong || encodedCheck.worstCaseTooLong) {
      setNewFormError('Tag terlalu banyak atau panjang untuk disimpan.');
      return;
    }

    setQueueRows((prev) => [
      ...prev,
      {
        rowId: createRowId(),
        kind: 'new',
        nama: cleanNama,
        tags: newTags,
        isTimbang,
        eceranConfig,
        hargaJual: parsedHargaJual,
        qtyRaw: newQtyMasuk.trim(),
        satuan,
        hargaBeliRaw: String(parsedHargaBeli),
      },
    ]);

    resetNewProductForm();
    setLeftMode('catalog');
  }

  async function handleSubmitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    if (computedRows.length === 0) {
      setShowErrors(true);
      return;
    }

    if (summary.invalidCount > 0) {
      setShowErrors(true);
      return;
    }

    const entries: BarangMasukEntryPayload[] = computedRows.map((c) => {
      if (c.row.kind === 'existing') {
        return {
          kind: 'existing',
          barangId: c.row.barangId,
          namaBarang: c.nama,
          qty: c.validQty,
          satuan: c.isTimbang ? 'kg' : c.row.satuan,
          hargaBeliPerSatuan: c.validHargaBeli,
        };
      }
      return {
        kind: 'new',
        nama: c.row.nama,
        tags: c.row.tags,
        isTimbang: c.row.isTimbang,
        eceranConfig: c.row.eceranConfig,
        hargaJual: c.row.hargaJual,
        qty: c.validQty,
        satuan: c.row.isTimbang ? 'kg' : c.row.satuan,
        hargaBeliPerSatuan: c.validHargaBeli,
      };
    });

    const ok = await onSubmit(entries, catatan);
    if (ok) {
      onClose();
    }
  }

  const newBaseQtyPreview = (() => {
    if (newJenis === 'timbang') {
      const w = parseBeratDesimal(newQtyMasuk);
      return w && w > 0 ? Math.round(w * TIMBANG_GRAM_PER_KG) : 0;
    }
    const q = parsePositiveInt(newQtyMasuk);
    if (!q || Number.isNaN(q) || q < 1) return 0;
    return q * (newSatuanMasuk === 'slop' ? SLOP_MULTIPLIER : 1);
  })();

  const newHargaModalPerBasePreview = (() => {
    const hb = parseNonNegativeInt(newHargaBeli);
    if (hb === null || Number.isNaN(hb)) return null;
    if (newJenis === 'timbang') return hb;
    if (newSatuanMasuk === 'slop') return Math.round(hb / SLOP_MULTIPLIER);
    return hb;
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="barang-masuk-title"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <PackagePlus className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="barang-masuk-title" className="text-base font-semibold text-slate-900">
                Catat Barang Masuk &amp; Harga Modal
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Tambah stok barang datang dari supplier, catat harga beli per bungkus/slop/kg, dan hitung modal rata-rata (WAC) otomatis.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup modal Barang Masuk"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 sm:px-6">
          <div className="flex items-center gap-1" role="tablist" aria-label="Tab Barang Masuk">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'catat'}
              onClick={() => setActiveTab('catat')}
              className={`inline-flex min-h-[42px] items-center gap-2 border-b-2 px-3 py-2 text-xs font-medium transition-colors sm:text-sm ${
                activeTab === 'catat'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Catat Barang Masuk</span>
              {summary.itemCount > 0 && (
                <span className="font-mono tabular-nums text-[11px] font-semibold text-emerald-700">
                  ({formatAngka(summary.itemCount)})
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'riwayat'}
              onClick={() => setActiveTab('riwayat')}
              className={`inline-flex min-h-[42px] items-center gap-2 border-b-2 px-3 py-2 text-xs font-medium transition-colors sm:text-sm ${
                activeTab === 'riwayat'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Riwayat Masuk</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                ({formatAngka(incomingLogs.length)})
              </span>
            </button>
          </div>
        </div>

        {/* Body */}
        {activeTab === 'catat' ? (
          <form onSubmit={handleSubmitForm} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              {/* Supplier / Note + Live Summary Strip */}
              <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <label
                    htmlFor="barang-masuk-catatan"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Catatan / Nama Supplier / No. Nota (Opsional)
                  </label>
                  <input
                    id="barang-masuk-catatan"
                    type="text"
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    maxLength={DRAFT_CATATAN_MAX_LENGTH}
                    placeholder="Contoh: Agen Jaya · Nota #042"
                    className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 lg:col-span-7">
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Barang Masuk</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {formatAngka(summary.itemCount)} jenis
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Total Qty</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {summary.totalBungkus > 0 && summary.totalGram > 0
                        ? `${formatAngka(summary.totalBungkus)} bks · ${formatBeratGram(summary.totalGram)}`
                        : summary.totalGram > 0
                          ? formatBeratGram(summary.totalGram)
                          : `${formatAngka(summary.totalBungkus)} bks`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] font-medium text-slate-500">Total Modal Beli</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-700">
                      {formatRupiah(summary.totalModalBelanja)}
                    </p>
                  </div>
                </div>
              </div>

              {/* 2-Column Main Workspace */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Left Column: Catalog Picker or Inline New Product */}
                <div className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-5">
                  <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50/70 p-2">
                    <button
                      type="button"
                      onClick={() => setLeftMode('catalog')}
                      className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        leftMode === 'catalog'
                          ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Pilih dari Katalog ({formatAngka(items.length)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeftMode('new')}
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        leftMode === 'new'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-emerald-700 hover:bg-emerald-50'
                      }`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Produk Baru</span>
                    </button>
                  </div>

                  {leftMode === 'catalog' ? (
                    <div className="flex flex-1 flex-col p-3">
                      <div className="mb-2.5 flex flex-wrap items-center gap-2">
                        <div className="relative min-w-0 flex-1">
                          <Search
                            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            value={catalogSearch}
                            onChange={(e) => setCatalogSearch(e.target.value)}
                            placeholder="Cari nama atau tag barang..."
                            aria-label="Cari barang untuk stok masuk"
                            className="min-h-[36px] w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setLowStockOnly((prev) => !prev)}
                          aria-pressed={lowStockOnly}
                          className={`min-h-[36px] shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            lowStockOnly
                              ? 'border-amber-300 bg-amber-50 text-amber-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Menipis ({formatAngka(lowStockCount)})
                        </button>
                      </div>

                      <div className="max-h-[380px] flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                        {filteredCatalog.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-slate-200 px-3 py-8 text-center">
                            <p className="text-xs font-medium text-slate-700">
                              Barang tidak ditemukan
                            </p>
                            <p className="mt-1 text-[11px] text-slate-500">
                              Ubah kata kunci pencarian atau klik &ldquo;Produk Baru&rdquo; untuk langsung mendaftarkannya.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                if (catalogSearch.trim()) {
                                  setNewNama(catalogSearch.trim());
                                }
                                setLeftMode('new');
                              }}
                              className="mt-3 inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-600 bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Buat Produk Baru</span>
                            </button>
                          </div>
                        ) : (
                          filteredCatalog.map((item) => {
                            const isQueued = queuedExistingIds.has(item.id);
                            const lowStatus = getBarangLowStockStatus(
                              item,
                              lowStockThreshold
                            );
                            const unitSuffix = item.timbangConfig ? '/kg' : '/bks';
                            return (
                              <div
                                key={item.id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 transition-colors hover:border-slate-300 hover:bg-slate-50/60"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <p className="truncate text-xs font-semibold text-slate-900">
                                      {item.nama}
                                    </p>
                                    {lowStatus === 'habis' && (
                                      <span className="shrink-0 text-[10px] font-semibold text-red-600">
                                        · Habis
                                      </span>
                                    )}
                                    {lowStatus === 'menipis' && (
                                      <span className="shrink-0 text-[10px] font-semibold text-amber-600">
                                        · Menipis
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-slate-500">
                                    Stok {formatStokRokokDisplay(item)} · Modal{' '}
                                    {formatRupiah(item.hargaModal)}
                                    {unitSuffix}
                                    {item.tags.length > 0
                                      ? ` · ${item.tags.slice(0, 2).join(', ')}`
                                      : ''}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleAddExisting(item)}
                                  disabled={isQueued || queueRows.length >= DRAFT_MAX_ITEMS}
                                  className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                                    isQueued
                                      ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                                      : 'border border-slate-200 bg-white text-slate-700 hover:border-emerald-600 hover:text-emerald-700'
                                  } disabled:cursor-default`}
                                >
                                  {isQueued ? (
                                    <>
                                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Di Daftar</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Tambah</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ) : (
                    /* Inline New Product Form */
                    <div className="space-y-3 p-3.5">
                      <div>
                        <label
                          htmlFor="bm-new-nama"
                          className="mb-1 block text-xs font-medium text-slate-700"
                        >
                          Nama Produk Baru <span className="text-red-500">*</span>
                        </label>
                        <input
                          id="bm-new-nama"
                          type="text"
                          value={newNama}
                          onChange={(e) => {
                            setNewNama(e.target.value);
                            setNewFormError(null);
                          }}
                          maxLength={BARANG_NAMA_MAX_LENGTH}
                          placeholder="Contoh: Gudang Garam Filter 12"
                          className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                        />
                      </div>

                      {/* Jenis Produk */}
                      <div>
                        <span className="mb-1 block text-xs font-medium text-slate-700">
                          Jenis Produk
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSwitchNewJenis('satuan')}
                            className={`min-h-[34px] rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                              newJenis === 'satuan'
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            Satuan / Bks
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSwitchNewJenis('eceran')}
                            className={`min-h-[34px] rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                              newJenis === 'eceran'
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            Rokok Eceran
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSwitchNewJenis('timbang')}
                            className={`min-h-[34px] rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                              newJenis === 'timbang'
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            Timbangan (Kg)
                          </button>
                        </div>
                      </div>

                      {/* Eceran Config */}
                      {newJenis === 'eceran' && (
                        <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600">
                              <Sparkles className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                              Preset:
                            </span>
                            {ECERAN_ROKOK_PRESETS.map((preset) => (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => handleApplyPreset(preset)}
                                className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                  matchedPreset?.id === preset.id
                                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                                    : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-500'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label
                                htmlFor="bm-new-isi"
                                className="mb-1 block text-[11px] font-medium text-slate-600"
                              >
                                Isi / Bungkus (btg)
                              </label>
                              <input
                                id="bm-new-isi"
                                type="text"
                                inputMode="numeric"
                                value={newIsiPerBungkus}
                                onChange={(e) => setNewIsiPerBungkus(e.target.value)}
                                className="min-h-[34px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="bm-new-harga-btg"
                                className="mb-1 block text-[11px] font-medium text-slate-600"
                              >
                                Harga / Batang (Rp)
                              </label>
                              <input
                                id="bm-new-harga-btg"
                                type="text"
                                inputMode="numeric"
                                value={newHargaBatang}
                                onChange={(e) => setNewHargaBatang(e.target.value)}
                                placeholder="2000"
                                className="min-h-[34px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700">
                              <input
                                type="checkbox"
                                checked={newPaketEnabled}
                                onChange={(e) => setNewPaketEnabled(e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                              />
                              <span>Aktifkan harga paket ecer (mis. 3 btg 5rb)</span>
                            </label>
                          </div>

                          {newPaketEnabled && (
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={newPaketQty}
                                onChange={(e) => setNewPaketQty(e.target.value)}
                                placeholder="Qty paket (mis. 3)"
                                aria-label="Jumlah batang paket"
                                className="min-h-[34px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none"
                              />
                              <input
                                type="text"
                                inputMode="numeric"
                                value={newPaketHarga}
                                onChange={(e) => setNewPaketHarga(e.target.value)}
                                placeholder="Harga paket (mis. 5000)"
                                aria-label="Harga paket eceran"
                                className="min-h-[34px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Harga Jual & Satuan Masuk */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label
                            htmlFor="bm-new-harga-jual"
                            className="mb-1 block text-xs font-medium text-slate-700"
                          >
                            Harga Jual / {newJenis === 'timbang' ? 'Kg' : 'Bks'}{' '}
                            <span className="text-red-500">*</span>
                          </label>
                          <input
                            id="bm-new-harga-jual"
                            type="text"
                            inputMode="numeric"
                            value={newHargaJual}
                            onChange={(e) => {
                              setNewHargaJual(e.target.value);
                              setNewFormError(null);
                            }}
                            placeholder="28000"
                            className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                          />
                        </div>

                        <div>
                          <span className="mb-1 block text-xs font-medium text-slate-700">
                            Satuan Masuk
                          </span>
                          {newJenis === 'timbang' ? (
                            <div className="flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700">
                              Kilogram (Kg)
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-1">
                              <button
                                type="button"
                                onClick={() => handleSwitchNewSatuanMasuk('bungkus')}
                                className={`min-h-[38px] rounded-lg border px-2 text-xs font-medium transition-colors ${
                                  newSatuanMasuk === 'bungkus'
                                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                Bungkus
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSwitchNewSatuanMasuk('slop')}
                                className={`min-h-[38px] rounded-lg border px-2 text-xs font-medium transition-colors ${
                                  newSatuanMasuk === 'slop'
                                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                Slop (×10)
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Qty Masuk & Harga Beli per Satuan */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label
                            htmlFor="bm-new-qty"
                            className="mb-1 block text-xs font-medium text-slate-700"
                          >
                            Jumlah Masuk ({formatSatuanUnitLabel(newJenis === 'timbang' ? 'kg' : newSatuanMasuk)}){' '}
                            <span className="text-red-500">*</span>
                          </label>
                          <input
                            id="bm-new-qty"
                            type="text"
                            inputMode={newJenis === 'timbang' ? 'decimal' : 'numeric'}
                            value={newQtyMasuk}
                            onChange={(e) => {
                              setNewQtyMasuk(e.target.value);
                              setNewFormError(null);
                            }}
                            placeholder={newJenis === 'timbang' ? '5,5' : '1'}
                            className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="bm-new-harga-beli"
                            className="mb-1 block text-xs font-medium text-slate-700"
                          >
                            Harga Beli / {formatSatuanUnitLabel(newJenis === 'timbang' ? 'kg' : newSatuanMasuk)}{' '}
                            <span className="text-red-500">*</span>
                          </label>
                          <input
                            id="bm-new-harga-beli"
                            type="text"
                            inputMode="numeric"
                            value={newHargaBeli}
                            onChange={(e) => {
                              setNewHargaBeli(e.target.value);
                              setNewFormError(null);
                            }}
                            placeholder={newSatuanMasuk === 'slop' ? '240000' : '24000'}
                            className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                          />
                        </div>
                      </div>

                      {/* Tags (Opsional) */}
                      <div>
                        <label
                          htmlFor="bm-new-tag"
                          className="mb-1 block text-xs font-medium text-slate-700"
                        >
                          Tag Kategori (Opsional)
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            id="bm-new-tag"
                            type="text"
                            value={newTagInput}
                            onChange={(e) => setNewTagInput(e.target.value)}
                            onKeyDown={handleTagKeyDown}
                            maxLength={BARANG_TAG_MAX_LENGTH}
                            placeholder="Ketik tag lalu Enter..."
                            className="min-h-[34px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddTag(newTagInput)}
                            className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            + Tag
                          </button>
                        </div>
                        {availableTags.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {availableTags.slice(0, 8).map((tag) => {
                              const selected = newTags.some(
                                (t) => t.toLowerCase() === tag.toLowerCase()
                              );
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => {
                                    if (selected) {
                                      setNewTags((prev) =>
                                        prev.filter(
                                          (t) => t.toLowerCase() !== tag.toLowerCase()
                                        )
                                      );
                                    } else {
                                      handleAddTag(tag);
                                    }
                                  }}
                                  className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                                    selected
                                      ? 'border-emerald-600 bg-emerald-50 font-medium text-emerald-700'
                                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                                  }`}
                                >
                                  {selected ? `✓ ${tag}` : tag}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Live Preview for New Item */}
                      {(newBaseQtyPreview > 0 || newHargaModalPerBasePreview !== null) && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2 font-mono text-[11px] tabular-nums text-slate-700">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              Stok awal:{' '}
                              <strong className="text-slate-900">
                                {newJenis === 'timbang'
                                  ? formatBeratGram(newBaseQtyPreview)
                                  : `${formatAngka(newBaseQtyPreview)} bks`}
                              </strong>
                            </span>
                            {newHargaModalPerBasePreview !== null && (
                              <span>
                                Modal:{' '}
                                <strong className="text-emerald-700">
                                  {formatRupiah(newHargaModalPerBasePreview)}/
                                  {newJenis === 'timbang' ? 'kg' : 'bks'}
                                </strong>
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {newFormError && (
                        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{newFormError}</span>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={handleAddNewProductToQueue}
                        className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Masukkan ke Daftar Barang Masuk</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Right Column: Active Queue */}
                <div className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-7">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900 sm:text-sm">
                        Daftar Barang Masuk ({formatAngka(computedRows.length)})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Atur satuan (bungkus/slop/kg), jumlah, dan harga modal beli tiap barang.
                      </p>
                    </div>
                    {computedRows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setQueueRows([])}
                        className="min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-red-600"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>

                  <div className="max-h-[430px] flex-1 space-y-2.5 overflow-y-auto p-3.5">
                    {computedRows.length === 0 ? (
                      <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center">
                        <PackagePlus className="mb-2 h-8 w-8 text-slate-300" aria-hidden="true" />
                        <p className="text-sm font-medium text-slate-800">
                          Daftar barang masuk masih kosong
                        </p>
                        <p className="mt-1 max-w-sm text-xs text-slate-500">
                          Pilih produk dari katalog di sebelah kiri atau buat produk baru untuk langsung menambah stok sekaligus menghitung rata-rata modal (WAC).
                        </p>
                        {showErrors && (
                          <p className="mt-2 text-xs font-medium text-red-600">
                            Pilih minimal satu barang sebelum menyimpan.
                          </p>
                        )}
                      </div>
                    ) : (
                      computedRows.map((c) => {
                        const row = c.row;
                        const activeSatuan = c.isTimbang ? 'kg' : row.satuan;
                        const wacDiff = c.nextHargaModalWac - c.currentHargaModal;

                        return (
                          <div
                            key={row.rowId}
                            className={`rounded-lg border p-3 transition-colors ${
                              showErrors && !c.isValid
                                ? 'border-red-300 bg-red-50/40'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            {/* Top Row: Name + Current Info + Remove */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate text-sm font-semibold text-slate-900">
                                    {c.nama}
                                  </span>
                                  {c.isNew && (
                                    <span className="text-[11px] font-semibold text-emerald-700">
                                      · Produk Baru
                                    </span>
                                  )}
                                  {c.hasEceran && (
                                    <span className="text-[11px] text-slate-500">
                                      · Eceran
                                    </span>
                                  )}
                                  {c.isTimbang && (
                                    <span className="text-[11px] text-slate-500">
                                      · Timbangan
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                                  {c.isNew
                                    ? `Harga Jual: ${formatRupiah(c.hargaJualDisplay)}/${c.isTimbang ? 'kg' : 'bks'}`
                                    : `Stok saat ini: ${c.currentStokDisplay} · Modal lama: ${formatRupiah(c.currentHargaModal)}/${c.isTimbang ? 'kg' : 'bks'}`}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleRemoveRow(row.rowId)}
                                aria-label={`Hapus ${c.nama} dari daftar masuk`}
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>

                            {/* Inputs Row */}
                            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-12">
                              {/* Satuan */}
                              <div className="sm:col-span-4">
                                <span className="mb-1 block text-[11px] font-medium text-slate-600">
                                  Satuan Beli
                                </span>
                                {c.isTimbang ? (
                                  <div className="flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700">
                                    Kg
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-2 gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleToggleRowSatuan(row.rowId, 'bungkus')
                                      }
                                      className={`min-h-[36px] rounded-lg border px-2 text-xs font-medium transition-colors ${
                                        activeSatuan === 'bungkus'
                                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      Bungkus
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleToggleRowSatuan(row.rowId, 'slop')
                                      }
                                      className={`min-h-[36px] rounded-lg border px-2 text-xs font-medium transition-colors ${
                                        activeSatuan === 'slop'
                                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      Slop ×10
                                    </button>
                                  </div>
                                )}
                              </div>

                              {/* Qty */}
                              <div className="sm:col-span-3">
                                <label
                                  htmlFor={`bm-qty-${row.rowId}`}
                                  className="mb-1 block text-[11px] font-medium text-slate-600"
                                >
                                  Jumlah ({formatSatuanUnitLabel(activeSatuan)})
                                </label>
                                <input
                                  id={`bm-qty-${row.rowId}`}
                                  type="text"
                                  inputMode={c.isTimbang ? 'decimal' : 'numeric'}
                                  value={row.qtyRaw}
                                  onChange={(e) =>
                                    handleUpdateRowQty(row.rowId, e.target.value)
                                  }
                                  className="min-h-[36px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                                />
                              </div>

                              {/* Harga Beli */}
                              <div className="sm:col-span-5">
                                <label
                                  htmlFor={`bm-harga-${row.rowId}`}
                                  className="mb-1 block text-[11px] font-medium text-slate-600"
                                >
                                  Harga Beli / {formatSatuanUnitLabel(activeSatuan)} (Rp)
                                </label>
                                <input
                                  id={`bm-harga-${row.rowId}`}
                                  type="text"
                                  inputMode="numeric"
                                  value={row.hargaBeliRaw}
                                  onChange={(e) =>
                                    handleUpdateRowHargaBeli(row.rowId, e.target.value)
                                  }
                                  className="min-h-[36px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                                />
                              </div>
                            </div>

                            {/* Live WAC & Stock Preview Strip */}
                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-slate-700">
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                <span>
                                  Stok:{' '}
                                  <strong className="text-slate-900">
                                    {c.nextStokDisplay}
                                  </strong>
                                  {!c.isTimbang && activeSatuan === 'slop' && c.baseQty > 0 && (
                                    <span className="text-slate-500">
                                      {' '}
                                      (+{formatAngka(c.baseQty)} bks)
                                    </span>
                                  )}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <span>{c.isNew ? 'Modal Awal:' : 'WAC Modal:'}</span>
                                  {!c.isNew && (
                                    <>
                                      <span className="text-slate-500">
                                        {formatRupiah(c.currentHargaModal)}
                                      </span>
                                      <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                                    </>
                                  )}
                                  <strong
                                    className={
                                      wacDiff > 0
                                        ? 'text-amber-700'
                                        : wacDiff < 0
                                          ? 'text-emerald-700'
                                          : 'text-slate-900'
                                    }
                                  >
                                    {formatRupiah(c.nextHargaModalWac)}/
                                    {c.isTimbang ? 'kg' : 'bks'}
                                  </strong>
                                </span>
                              </div>

                              <div>
                                Subtotal:{' '}
                                <strong className="text-slate-900">
                                  {formatRupiah(c.subtotalModal)}
                                </strong>
                              </div>
                            </div>

                            {showErrors && c.errorMessage && (
                              <p className="mt-1.5 text-xs font-medium text-red-600">
                                {c.errorMessage}
                              </p>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span>
                  <strong className="font-mono tabular-nums text-slate-900">
                    {formatAngka(summary.existingCount)}
                  </strong>{' '}
                  restok WAC
                </span>
                <span>·</span>
                <span>
                  <strong className="font-mono tabular-nums text-emerald-700">
                    {formatAngka(summary.newCount)}
                  </strong>{' '}
                  produk baru
                </span>
                <span>·</span>
                <span>
                  Total Belanja:{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {formatRupiah(summary.totalModalBelanja)}
                  </strong>
                </span>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 sm:text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || computedRows.length === 0}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isSubmitting ? 'Menyimpan...' : 'Simpan ke Stok & Hitung WAC'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        ) : (
          /* Tab 2: Riwayat Masuk */
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-col gap-2.5 border-b border-slate-200 bg-slate-50/70 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="relative w-full sm:w-72">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Cari nama barang atau catatan supplier..."
                  aria-label="Cari riwayat barang masuk"
                  className="min-h-[36px] w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'semua', label: 'Semua Masuk' },
                    { id: 'belanja_masuk', label: 'Restok (WAC)' },
                    { id: 'stok_awal', label: 'Produk Baru' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setHistorySourceFilter(opt.id)}
                    className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                      historySourceFilter === opt.id
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              {filteredHistoryLogs.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 px-4 py-12 text-center">
                  <p className="text-sm font-medium text-slate-900">
                    Belum ada riwayat barang masuk
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Setiap pencatatan barang masuk atau penambahan produk baru akan tercatat otomatis di sini beserta perubahan harga modalnya.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[800px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 font-medium text-slate-600">
                        <th scope="col" className="px-4 py-3">
                          Waktu
                        </th>
                        <th scope="col" className="px-3 py-3">
                          Nama Barang
                        </th>
                        <th scope="col" className="px-3 py-3">
                          Jenis
                        </th>
                        <th scope="col" className="px-3 py-3 text-right">
                          Qty Masuk
                        </th>
                        <th scope="col" className="px-3 py-3 text-right">
                          Harga Beli
                        </th>
                        <th scope="col" className="px-3 py-3 text-right">
                          Modal Lama → WAC Baru
                        </th>
                        <th scope="col" className="px-4 py-3">
                          Catatan / Rincian
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredHistoryLogs.map((log) => {
                        const liveItem = itemMap.get(log.barangId);
                        const isTimbang = Boolean(liveItem?.timbangConfig);
                        const unitSuffix = isTimbang ? '/kg' : '/bks';
                        const qtyLabel =
                          log.qtyMasuk > 0
                            ? isTimbang
                              ? `+${formatBeratGram(log.qtyMasuk)}`
                              : `+${formatAngka(log.qtyMasuk)} bks`
                            : '-';
                        const stokSesudahLabel = isTimbang
                          ? formatBeratGram(log.stokSesudah)
                          : `${formatAngka(log.stokSesudah)} bks`;

                        return (
                          <tr key={log.id} className="hover:bg-slate-50/60">
                            <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                              {formatTanggalJam(log.createdAtIso)}
                            </td>
                            <td className="px-3 py-2.5 font-medium text-slate-900">
                              {log.namaBarang}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5">
                              <span
                                className={
                                  log.sumber === 'stok_awal'
                                    ? 'font-medium text-emerald-700'
                                    : 'font-medium text-slate-700'
                                }
                              >
                                {log.sumber === 'stok_awal'
                                  ? 'Produk Baru'
                                  : 'Restok WAC'}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">
                              <div>{qtyLabel}</div>
                              <div className="text-[11px] text-slate-400">
                                Jadi {stokSesudahLabel}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                              {formatRupiah(log.hargaBeliBaru)}
                              {unitSuffix}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums">
                              {log.sumber === 'stok_awal' ? (
                                <span className="font-semibold text-emerald-700">
                                  {formatRupiah(log.hppBaru)}
                                  {unitSuffix}
                                </span>
                              ) : (
                                <span className="inline-flex items-center justify-end gap-1">
                                  <span className="text-slate-500">
                                    {formatRupiah(log.hppSebelumnya)}
                                  </span>
                                  <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                                  <span className="font-semibold text-slate-900">
                                    {formatRupiah(log.hppBaru)}
                                    {unitSuffix}
                                  </span>
                                </span>
                              )}
                            </td>
                            <td className="max-w-xs px-4 py-2.5 text-slate-600">
                              <span className="line-clamp-2">{log.alasan || '-'}</span>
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
      </div>
    </div>
  );
}
