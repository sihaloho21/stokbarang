import { AlertCircle, Flame, Lock, Plus, ShieldCheck, Tag, X } from 'lucide-react';
import { FormEvent, KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  BARANG_HARGA_MAX,
  BARANG_KETERANGAN_MAX_LENGTH,
  BARANG_NAMA_MAX_LENGTH,
  BARANG_STOK_MAX,
} from '../services/inventoryService';
import {
  BARANG_TAG_MAX_COUNT,
  BARANG_TAG_MAX_LENGTH,
  BarangFormErrors,
  BarangFormValues,
  BarangItem,
  DEFAULT_LOW_STOCK_THRESHOLD,
  ECERAN_MAX_ISI_PER_BUNGKUS,
  ECERAN_MIN_ISI_PER_BUNGKUS,
  ECERAN_MIN_PAKET_QTY,
  ECERAN_ROKOK_PRESETS,
  EceranRokokConfig,
  EceranRokokPreset,
  MAX_LOW_STOCK_THRESHOLD,
  MIN_PRODUCT_ALERT_THRESHOLD,
  encodeKeteranganWithTags,
  formatAngka,
  formatRupiah,
  hitungPenjualanItem,
  hitungSelisihHarga,
  matchEceranRokokPreset,
  normalizeBarangTags,
  normalizeSingleTag,
} from '../types/inventory';

interface BarangFormModalProps {
  isOpen: boolean;
  editingItem: BarangItem | null;
  availableTags?: string[];
  defaultLowStockThreshold?: number;
  isSubmitting?: boolean;
  onClose: () => void;
  onSave: (data: Omit<BarangItem, 'id'>, editingId?: string) => void | Promise<void>;
  onOpenKoreksiHpp?: (item: BarangItem) => void;
}

function getInitialValues(editingItem: BarangItem | null): BarangFormValues {
  if (editingItem) {
    const cfg = editingItem.eceranConfig ?? null;
    return {
      nama: editingItem.nama,
      hargaModal: String(editingItem.hargaModal),
      hargaJual: String(editingItem.hargaJual),
      stok: String(editingItem.stok),
      batasAlert: editingItem.batasAlert !== null ? String(editingItem.batasAlert) : '',
      keterangan: editingItem.keterangan,
      tags: editingItem.tags,
      eceranEnabled: Boolean(cfg),
      isiPerBungkus: cfg ? String(cfg.isiPerBungkus) : '12',
      hargaBatang: cfg ? String(cfg.hargaBatang) : '',
      paketEnabled: Boolean(cfg && cfg.paketQty !== null && cfg.paketHarga !== null),
      paketQty: cfg && cfg.paketQty !== null ? String(cfg.paketQty) : '',
      paketHarga: cfg && cfg.paketHarga !== null ? String(cfg.paketHarga) : '',
      sisaBatang: cfg ? String(cfg.sisaBatang) : '0',
    };
  }
  return {
    nama: '',
    hargaModal: '',
    hargaJual: '',
    stok: '',
    batasAlert: '',
    keterangan: '',
    tags: [],
    eceranEnabled: false,
    isiPerBungkus: '12',
    hargaBatang: '',
    paketEnabled: false,
    paketQty: '',
    paketHarga: '',
    sisaBatang: '0',
  };
}

function parseNumericString(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return NaN;
  return Number(trimmed);
}

export function BarangFormModal({
  isOpen,
  editingItem,
  availableTags = [],
  defaultLowStockThreshold = DEFAULT_LOW_STOCK_THRESHOLD,
  isSubmitting = false,
  onClose,
  onSave,
  onOpenKoreksiHpp,
}: BarangFormModalProps) {
  const [values, setValues] = useState<BarangFormValues>(() => getInitialValues(editingItem));
  const [tagInput, setTagInput] = useState('');
  const [errors, setErrors] = useState<BarangFormErrors>({});
  const namaInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setValues(getInitialValues(editingItem));
      setTagInput('');
      setErrors({});
      const timer = window.setTimeout(() => {
        namaInputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, editingItem]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const suggestedTags = useMemo(() => {
    const selectedSet = new Set(values.tags.map((tag) => tag.toLowerCase()));
    return availableTags.filter((tag) => !selectedSet.has(tag.toLowerCase()));
  }, [availableTags, values.tags]);

  const detectedPreset = useMemo(
    () => matchEceranRokokPreset(values.nama),
    [values.nama]
  );

  if (!isOpen) return null;

  const isEditMode = Boolean(editingItem);

  const parsedModal = isEditMode && editingItem
    ? editingItem.hargaModal
    : parseNumericString(values.hargaModal);
  const parsedJual = parseNumericString(values.hargaJual);
  const showSelisihPreview =
    parsedModal !== null &&
    parsedJual !== null &&
    Number.isFinite(parsedModal) &&
    Number.isFinite(parsedJual) &&
    parsedModal >= 0 &&
    parsedJual >= 0;

  const previewSelisih = showSelisihPreview
    ? hitungSelisihHarga(parsedJual, parsedModal)
    : null;

  const parsedIsiPreview = parseNumericString(values.isiPerBungkus);
  const parsedHargaBatangPreview = parseNumericString(values.hargaBatang);
  const parsedPaketQtyPreview = parseNumericString(values.paketQty);
  const parsedPaketHargaPreview = parseNumericString(values.paketHarga);

  const previewEceranCalc = (() => {
    if (!values.eceranEnabled) return null;
    if (
      parsedIsiPreview === null ||
      !Number.isInteger(parsedIsiPreview) ||
      parsedIsiPreview < ECERAN_MIN_ISI_PER_BUNGKUS ||
      parsedIsiPreview > ECERAN_MAX_ISI_PER_BUNGKUS
    ) {
      return null;
    }
    if (
      parsedHargaBatangPreview === null ||
      !Number.isFinite(parsedHargaBatangPreview) ||
      parsedHargaBatangPreview < 0
    ) {
      return null;
    }
    const paketQty =
      values.paketEnabled &&
      parsedPaketQtyPreview !== null &&
      Number.isInteger(parsedPaketQtyPreview) &&
      parsedPaketQtyPreview >= ECERAN_MIN_PAKET_QTY &&
      parsedPaketQtyPreview <= parsedIsiPreview
        ? parsedPaketQtyPreview
        : null;
    const paketHarga =
      paketQty !== null &&
      parsedPaketHargaPreview !== null &&
      Number.isFinite(parsedPaketHargaPreview) &&
      parsedPaketHargaPreview >= 0
        ? Math.round(parsedPaketHargaPreview)
        : null;
    const cfg: EceranRokokConfig = {
      isiPerBungkus: parsedIsiPreview,
      hargaBatang: Math.round(parsedHargaBatangPreview),
      paketQty: paketHarga !== null ? paketQty : null,
      paketHarga,
      sisaBatang: 0,
    };
    const modalPerBungkus =
      parsedModal !== null && Number.isFinite(parsedModal) && parsedModal >= 0
        ? parsedModal
        : 0;
    const jualPerBungkus =
      parsedJual !== null && Number.isFinite(parsedJual) && parsedJual >= 0
        ? parsedJual
        : 0;
    const sample1 = hitungPenjualanItem({
      hargaModal: modalPerBungkus,
      hargaJual: jualPerBungkus,
      qty: 1,
      satuan: 'batang',
      eceranConfig: cfg,
    });
    const samplePaket =
      cfg.paketQty && cfg.paketHarga !== null
        ? hitungPenjualanItem({
            hargaModal: modalPerBungkus,
            hargaJual: jualPerBungkus,
            qty: cfg.paketQty,
            satuan: 'batang',
            eceranConfig: cfg,
          })
        : null;
    const sampleBungkus = hitungPenjualanItem({
      hargaModal: modalPerBungkus,
      hargaJual: jualPerBungkus,
      qty: cfg.isiPerBungkus,
      satuan: 'batang',
      eceranConfig: cfg,
    });
    return {
      cfg,
      modalPerBatang: Math.round(modalPerBungkus / cfg.isiPerBungkus),
      sample1,
      samplePaket,
      sampleBungkus,
      jualPerBungkus,
    };
  })();

  function appendTags(rawText: string, baseTags: string[]): {
    nextTags: string[];
    rejectedText: string;
    errorMsg?: string;
  } {
    const rawParts = rawText
      .split(',')
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    if (rawParts.length === 0) {
      return { nextTags: baseTags, rejectedText: '' };
    }

    const existingKeys = new Set(baseTags.map((tag) => tag.toLowerCase()));
    const nextTags = [...baseTags];
    const oversizedParts: string[] = [];
    let hitLimit = false;

    for (const part of rawParts) {
      if (part.length > BARANG_TAG_MAX_LENGTH) {
        oversizedParts.push(part);
        continue;
      }
      const clean = normalizeSingleTag(part);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (existingKeys.has(key)) continue;
      if (nextTags.length >= BARANG_TAG_MAX_COUNT) {
        hitLimit = true;
        break;
      }
      existingKeys.add(key);
      nextTags.push(clean);
    }

    const errorsList: string[] = [];
    if (oversizedParts.length > 0) {
      errorsList.push(`Setiap tag maksimal ${BARANG_TAG_MAX_LENGTH} karakter.`);
    }
    if (hitLimit) {
      errorsList.push(`Maksimal ${BARANG_TAG_MAX_COUNT} tag per barang.`);
    }

    return {
      nextTags,
      rejectedText: oversizedParts.join(', '),
      errorMsg: errorsList.length > 0 ? errorsList.join(' ') : undefined,
    };
  }

  function handleAddTagFromInput() {
    if (!tagInput.trim()) return;
    const { nextTags, rejectedText, errorMsg } = appendTags(tagInput, values.tags);
    setValues((prev) => ({ ...prev, tags: nextTags }));
    setTagInput(rejectedText);
    setErrors((prev) => ({ ...prev, tags: errorMsg }));
  }

  function handleTagInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      handleAddTagFromInput();
    } else if (event.key === 'Backspace' && !tagInput && values.tags.length > 0) {
      setValues((prev) => ({ ...prev, tags: prev.tags.slice(0, -1) }));
      setErrors((prev) => ({ ...prev, tags: undefined }));
    }
  }

  function handleAddSuggestedTag(tag: string) {
    const { nextTags, errorMsg } = appendTags(tag, values.tags);
    setValues((prev) => ({ ...prev, tags: nextTags }));
    setErrors((prev) => ({ ...prev, tags: errorMsg }));
  }

  function handleRemoveTag(tagToRemove: string) {
    const keyToRemove = tagToRemove.toLowerCase();
    setValues((prev) => ({
      ...prev,
      tags: prev.tags.filter((tag) => tag.toLowerCase() !== keyToRemove),
    }));
    setErrors((prev) => ({ ...prev, tags: undefined }));
  }

  function handleApplyPreset(preset: EceranRokokPreset) {
    setValues((prev) => ({
      ...prev,
      nama: prev.nama.trim() === '' ? preset.label : prev.nama,
      eceranEnabled: true,
      isiPerBungkus: String(preset.isiPerBungkus),
      hargaBatang: String(preset.hargaBatang),
      paketEnabled: preset.paketQty !== null && preset.paketHarga !== null,
      paketQty: preset.paketQty !== null ? String(preset.paketQty) : '',
      paketHarga: preset.paketHarga !== null ? String(preset.paketHarga) : '',
      sisaBatang: prev.sisaBatang.trim() === '' ? '0' : prev.sisaBatang,
    }));
    setErrors((prev) => ({
      ...prev,
      nama: prev.nama && values.nama.trim() === '' ? undefined : prev.nama,
      isiPerBungkus: undefined,
      hargaBatang: undefined,
      paketQty: undefined,
      paketHarga: undefined,
      sisaBatang: undefined,
      tags: undefined,
    }));
  }

  function validate(current: BarangFormValues): {
    valid: boolean;
    nextErrors: BarangFormErrors;
    parsedData?: Omit<BarangItem, 'id'>;
  } {
    const nextErrors: BarangFormErrors = {};
    const trimmedNama = current.nama.trim();

    if (!trimmedNama) {
      nextErrors.nama = 'Nama barang wajib diisi.';
    } else if (trimmedNama.length > BARANG_NAMA_MAX_LENGTH) {
      nextErrors.nama = `Nama barang maksimal ${BARANG_NAMA_MAX_LENGTH} karakter.`;
    }

    const modalNumber = isEditMode && editingItem
      ? editingItem.hargaModal
      : parseNumericString(current.hargaModal);
    if (!isEditMode) {
      if (modalNumber === null) {
        nextErrors.hargaModal = 'Harga modal wajib diisi.';
      } else if (!Number.isFinite(modalNumber)) {
        nextErrors.hargaModal = 'Harga modal harus berupa angka yang valid.';
      } else if (modalNumber < 0) {
        nextErrors.hargaModal = 'Harga modal tidak boleh negatif.';
      } else if (modalNumber > BARANG_HARGA_MAX) {
        nextErrors.hargaModal = 'Harga modal melebihi batas maksimal.';
      }
    }

    const jualNumber = parseNumericString(current.hargaJual);
    if (jualNumber === null) {
      nextErrors.hargaJual = 'Harga jual wajib diisi.';
    } else if (!Number.isFinite(jualNumber)) {
      nextErrors.hargaJual = 'Harga jual harus berupa angka yang valid.';
    } else if (jualNumber < 0) {
      nextErrors.hargaJual = 'Harga jual tidak boleh negatif.';
    } else if (jualNumber > BARANG_HARGA_MAX) {
      nextErrors.hargaJual = 'Harga jual melebihi batas maksimal.';
    }

    const stokNumber = parseNumericString(current.stok);
    if (stokNumber === null) {
      nextErrors.stok = 'Jumlah stok wajib diisi.';
    } else if (!Number.isFinite(stokNumber)) {
      nextErrors.stok = 'Stok harus berupa bilangan bulat yang valid.';
    } else if (stokNumber < 0) {
      nextErrors.stok = 'Stok tidak boleh negatif.';
    } else if (!Number.isInteger(stokNumber)) {
      nextErrors.stok = 'Stok harus berupa bilangan bulat (tanpa desimal).';
    } else if (stokNumber > BARANG_STOK_MAX) {
      nextErrors.stok = 'Jumlah stok melebihi batas maksimal.';
    }

    let parsedBatasAlert: number | null = null;
    if (current.batasAlert.trim()) {
      const alertNumber = parseNumericString(current.batasAlert);
      if (alertNumber === null || !Number.isFinite(alertNumber)) {
        nextErrors.batasAlert = 'Batas alert harus berupa bilangan bulat yang valid.';
      } else if (alertNumber < MIN_PRODUCT_ALERT_THRESHOLD) {
        nextErrors.batasAlert = 'Batas alert tidak boleh negatif.';
      } else if (!Number.isInteger(alertNumber)) {
        nextErrors.batasAlert = 'Batas alert harus berupa bilangan bulat (tanpa desimal).';
      } else if (alertNumber > MAX_LOW_STOCK_THRESHOLD) {
        nextErrors.batasAlert = `Batas alert maksimal ${formatAngka(MAX_LOW_STOCK_THRESHOLD)} unit.`;
      } else {
        parsedBatasAlert = alertNumber;
      }
    }

    let parsedEceranConfig: EceranRokokConfig | null = null;
    if (current.eceranEnabled) {
      const isiNum = parseNumericString(current.isiPerBungkus);
      if (
        isiNum === null ||
        !Number.isFinite(isiNum) ||
        !Number.isInteger(isiNum) ||
        isiNum < ECERAN_MIN_ISI_PER_BUNGKUS ||
        isiNum > ECERAN_MAX_ISI_PER_BUNGKUS
      ) {
        nextErrors.isiPerBungkus = `Isi per bungkus harus bilangan bulat ${ECERAN_MIN_ISI_PER_BUNGKUS}–${ECERAN_MAX_ISI_PER_BUNGKUS} batang.`;
      }

      const hargaBatangNum = parseNumericString(current.hargaBatang);
      if (hargaBatangNum === null || !Number.isFinite(hargaBatangNum)) {
        nextErrors.hargaBatang = 'Harga per batang wajib diisi.';
      } else if (hargaBatangNum < 0) {
        nextErrors.hargaBatang = 'Harga per batang tidak boleh negatif.';
      } else if (hargaBatangNum > BARANG_HARGA_MAX) {
        nextErrors.hargaBatang = 'Harga per batang melebihi batas maksimal.';
      }

      let validPaketQty: number | null = null;
      let validPaketHarga: number | null = null;
      if (current.paketEnabled) {
        const pQtyNum = parseNumericString(current.paketQty);
        const maxPaketQty =
          isiNum !== null && Number.isInteger(isiNum) && isiNum >= ECERAN_MIN_ISI_PER_BUNGKUS
            ? isiNum
            : ECERAN_MAX_ISI_PER_BUNGKUS;
        if (
          pQtyNum === null ||
          !Number.isFinite(pQtyNum) ||
          !Number.isInteger(pQtyNum) ||
          pQtyNum < ECERAN_MIN_PAKET_QTY ||
          pQtyNum > maxPaketQty
        ) {
          nextErrors.paketQty = `Kelipatan paket harus ${ECERAN_MIN_PAKET_QTY}–${maxPaketQty} batang.`;
        } else {
          validPaketQty = pQtyNum;
        }

        const pHargaNum = parseNumericString(current.paketHarga);
        if (pHargaNum === null || !Number.isFinite(pHargaNum)) {
          nextErrors.paketHarga = 'Harga paket wajib diisi.';
        } else if (pHargaNum < 0) {
          nextErrors.paketHarga = 'Harga paket tidak boleh negatif.';
        } else if (pHargaNum > BARANG_HARGA_MAX) {
          nextErrors.paketHarga = 'Harga paket melebihi batas maksimal.';
        } else {
          validPaketHarga = Math.round(pHargaNum);
        }
      }

      const sisaRaw = current.sisaBatang.trim() === '' ? '0' : current.sisaBatang;
      const sisaNum = parseNumericString(sisaRaw);
      const maxSisa =
        isiNum !== null && Number.isInteger(isiNum) && isiNum >= ECERAN_MIN_ISI_PER_BUNGKUS
          ? isiNum - 1
          : ECERAN_MAX_ISI_PER_BUNGKUS - 1;
      if (
        sisaNum === null ||
        !Number.isFinite(sisaNum) ||
        !Number.isInteger(sisaNum) ||
        sisaNum < 0 ||
        sisaNum > maxSisa
      ) {
        nextErrors.sisaBatang = `Sisa batang terbuka harus 0–${maxSisa} batang.`;
      }

      if (
        !nextErrors.isiPerBungkus &&
        !nextErrors.hargaBatang &&
        !nextErrors.paketQty &&
        !nextErrors.paketHarga &&
        !nextErrors.sisaBatang &&
        isiNum !== null &&
        hargaBatangNum !== null &&
        sisaNum !== null
      ) {
        parsedEceranConfig = {
          isiPerBungkus: isiNum,
          hargaBatang: Math.round(hargaBatangNum),
          paketQty: validPaketQty,
          paketHarga: validPaketHarga,
          sisaBatang: sisaNum,
        };
      }
    }

    const normalizedTags = normalizeBarangTags(current.tags);
    if (current.tags.length > BARANG_TAG_MAX_COUNT) {
      nextErrors.tags = `Maksimal ${BARANG_TAG_MAX_COUNT} tag per barang.`;
    } else if (
      encodeKeteranganWithTags(
        current.keterangan,
        normalizedTags,
        BARANG_KETERANGAN_MAX_LENGTH,
        parsedBatasAlert,
        parsedEceranConfig
      ).worstCaseTooLong
    ) {
      nextErrors.tags = `Gabungan keterangan, pengaturan eceran, batas alert, dan tag melebihi batas ${BARANG_KETERANGAN_MAX_LENGTH} karakter.`;
    }

    if (
      Object.keys(nextErrors).length > 0 ||
      modalNumber === null ||
      jualNumber === null ||
      stokNumber === null
    ) {
      return { valid: false, nextErrors };
    }

    return {
      valid: true,
      nextErrors: {},
      parsedData: {
        nama: trimmedNama,
        hargaModal: modalNumber,
        hargaJual: jualNumber,
        stok: stokNumber,
        batasAlert: parsedBatasAlert,
        keterangan: current.keterangan.trim(),
        tags: normalizedTags,
        eceranConfig: parsedEceranConfig,
      },
    };
  }

  function handleFieldChange(
    field:
      | 'nama'
      | 'hargaModal'
      | 'hargaJual'
      | 'stok'
      | 'batasAlert'
      | 'keterangan'
      | 'isiPerBungkus'
      | 'hargaBatang'
      | 'paketQty'
      | 'paketHarga'
      | 'sisaBatang',
    nextValue: string
  ) {
    setValues((prev) => ({ ...prev, [field]: nextValue }));
    if (field in errors || (field === 'keterangan' && errors.tags)) {
      setErrors((prev) => ({
        ...prev,
        [field]: undefined,
        ...(field === 'keterangan' ? { tags: undefined } : {}),
      }));
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    let currentValues = values;
    if (tagInput.trim()) {
      const merged = appendTags(tagInput, values.tags);
      if (merged.errorMsg) {
        setValues((prev) => ({ ...prev, tags: merged.nextTags }));
        setTagInput(merged.rejectedText);
        setErrors((prev) => ({ ...prev, tags: merged.errorMsg }));
        return;
      }
      currentValues = { ...values, tags: merged.nextTags };
      setValues(currentValues);
      setTagInput('');
    }

    const result = validate(currentValues);
    if (!result.valid || !result.parsedData) {
      setErrors(result.nextErrors);
      return;
    }
    onSave(result.parsedData, editingItem?.id);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="barang-modal-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="barang-modal-title" className="text-base font-semibold text-slate-900">
              {isEditMode ? 'Edit Data Barang' : 'Tambah Barang Baru'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {isEditMode
                ? 'Perbarui nama, harga jual, stok, mode rokok eceran, atau tag barang. HPP modal dilindungi sistem WAC.'
                : 'Masukkan detail barang untuk ditambahkan ke daftar stok toko.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup formulir"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4 px-6 py-5">
          <div>
            <label
              htmlFor="input-nama-barang"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Nama Barang <span className="text-red-600">*</span>
            </label>
            <input
              ref={namaInputRef}
              id="input-nama-barang"
              type="text"
              maxLength={BARANG_NAMA_MAX_LENGTH}
              value={values.nama}
              onChange={(e) => handleFieldChange('nama', e.target.value)}
              placeholder="Contoh: MAGNUM MAX 20 atau Beras Ramos 5 kg"
              aria-invalid={Boolean(errors.nama)}
              aria-describedby={errors.nama ? 'error-nama-barang' : undefined}
              className={`min-h-[42px] w-full rounded-lg border px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:outline-none ${
                errors.nama
                  ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                  : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
              }`}
            />
            {errors.nama && (
              <p
                id="error-nama-barang"
                role="alert"
                className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-600"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{errors.nama}</span>
              </p>
            )}
            {detectedPreset && !values.eceranEnabled && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs">
                <span className="text-emerald-900">
                  Preset eceran <strong>{detectedPreset.label}</strong> tersedia (
                  <span className="font-mono tabular-nums">
                    {detectedPreset.isiPerBungkus}
                  </span>{' '}
                  btg/bks ·{' '}
                  <span className="font-mono tabular-nums">
                    {formatRupiah(detectedPreset.hargaBatang)}
                  </span>
                  /btg).
                </span>
                <button
                  type="button"
                  onClick={() => handleApplyPreset(detectedPreset)}
                  className="inline-flex min-h-[28px] shrink-0 items-center rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                >
                  Aktifkan Preset
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="input-harga-modal"
                className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700"
              >
                <span>
                  {isEditMode
                    ? 'WAC / HPP Modal'
                    : values.eceranEnabled
                      ? 'Harga Modal / Bungkus (Rp)'
                      : 'Harga Modal (Rp)'}
                </span>
                {isEditMode ? (
                  <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                ) : (
                  <span className="text-red-600">*</span>
                )}
              </label>
              {isEditMode && editingItem ? (
                <div className="space-y-1.5">
                  <div
                    id="input-harga-modal"
                    className="flex min-h-[42px] items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-sm font-semibold text-slate-700 tabular-nums"
                  >
                    <span>{formatRupiah(editingItem.hargaModal)}</span>
                    <span className="font-sans text-[11px] font-medium text-slate-500">
                      Protected
                    </span>
                  </div>
                  {onOpenKoreksiHpp && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenKoreksiHpp(editingItem);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 hover:underline"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Koreksi HPP Resmi (Hitung Rata-rata WAC)</span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <input
                    id="input-harga-modal"
                    type="text"
                    inputMode="numeric"
                    value={values.hargaModal}
                    onChange={(e) => handleFieldChange('hargaModal', e.target.value)}
                    placeholder="Contoh: 26000"
                    aria-invalid={Boolean(errors.hargaModal)}
                    aria-describedby={errors.hargaModal ? 'error-harga-modal' : undefined}
                    className={`min-h-[42px] w-full rounded-lg border px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:ring-2 focus:outline-none ${
                      errors.hargaModal
                        ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                        : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                    }`}
                  />
                  {errors.hargaModal && (
                    <p
                      id="error-harga-modal"
                      role="alert"
                      className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-600"
                    >
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{errors.hargaModal}</span>
                    </p>
                  )}
                </>
              )}
            </div>

            <div>
              <label
                htmlFor="input-harga-jual"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                {values.eceranEnabled ? 'Harga Jual / Bungkus (Rp)' : 'Harga Jual (Rp)'}{' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                id="input-harga-jual"
                type="text"
                inputMode="numeric"
                value={values.hargaJual}
                onChange={(e) => handleFieldChange('hargaJual', e.target.value)}
                placeholder="Contoh: 30000"
                aria-invalid={Boolean(errors.hargaJual)}
                aria-describedby={errors.hargaJual ? 'error-harga-jual' : undefined}
                className={`min-h-[42px] w-full rounded-lg border px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:ring-2 focus:outline-none ${
                  errors.hargaJual
                    ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                    : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                }`}
              />
              {errors.hargaJual && (
                <p
                  id="error-harga-jual"
                  role="alert"
                  className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-600"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.hargaJual}</span>
                </p>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">
                {values.eceranEnabled
                  ? 'Selisih Harga per Bungkus (Harga Jual − Modal)'
                  : 'Selisih Harga Otomatis (Harga Jual − Modal)'}
              </span>
              <span
                className={`font-mono text-sm font-semibold tabular-nums ${
                  previewSelisih === null
                    ? 'text-slate-400'
                    : previewSelisih > 0
                      ? 'text-emerald-700'
                      : previewSelisih < 0
                        ? 'text-red-600'
                        : 'text-slate-700'
                }`}
              >
                {previewSelisih !== null ? formatRupiah(previewSelisih) : 'Rp 0'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="input-stok-barang"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                {values.eceranEnabled ? 'Jumlah Stok (Bungkus Utuh)' : 'Jumlah Stok'}{' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                id="input-stok-barang"
                type="text"
                inputMode="numeric"
                value={values.stok}
                onChange={(e) => handleFieldChange('stok', e.target.value)}
                placeholder="Contoh: 25"
                aria-invalid={Boolean(errors.stok)}
                aria-describedby={errors.stok ? 'error-stok-barang' : undefined}
                className={`min-h-[42px] w-full rounded-lg border px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:ring-2 focus:outline-none ${
                  errors.stok
                    ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                    : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                }`}
              />
              {errors.stok && (
                <p
                  id="error-stok-barang"
                  role="alert"
                  className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-600"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.stok}</span>
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="input-batas-alert-barang"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                {values.eceranEnabled ? 'Batas Alert Stok (Bungkus)' : 'Batas Alert Stok'}{' '}
                <span className="text-xs font-normal text-slate-400">(opsional)</span>
              </label>
              <input
                id="input-batas-alert-barang"
                type="text"
                inputMode="numeric"
                value={values.batasAlert}
                onChange={(e) => handleFieldChange('batasAlert', e.target.value)}
                placeholder={`Default: ${formatAngka(defaultLowStockThreshold)} ${
                  values.eceranEnabled ? 'bungkus' : 'unit'
                }`}
                aria-invalid={Boolean(errors.batasAlert)}
                aria-describedby={
                  errors.batasAlert ? 'error-batas-alert-barang' : 'help-batas-alert-barang'
                }
                className={`min-h-[42px] w-full rounded-lg border px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:ring-2 focus:outline-none ${
                  errors.batasAlert
                    ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                    : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                }`}
              />
              {errors.batasAlert ? (
                <p
                  id="error-batas-alert-barang"
                  role="alert"
                  className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-600"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.batasAlert}</span>
                </p>
              ) : (
                <p id="help-batas-alert-barang" className="mt-1.5 text-[11px] text-slate-500">
                  {values.eceranEnabled
                    ? `Dihitung dari stok bungkus utuh (default ${formatAngka(defaultLowStockThreshold)} bks).`
                    : `Kosongkan untuk ikut default (${formatAngka(defaultLowStockThreshold)} unit), atau isi 0 untuk alert saat habis saja.`}
                </p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={values.eceranEnabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setValues((prev) => ({
                    ...prev,
                    eceranEnabled: checked,
                  }));
                  if (!checked) {
                    setErrors((prev) => ({
                      ...prev,
                      isiPerBungkus: undefined,
                      hargaBatang: undefined,
                      paketQty: undefined,
                      paketHarga: undefined,
                      sisaBatang: undefined,
                      tags: undefined,
                    }));
                  }
                }}
                className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-300 accent-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-600"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <Flame className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  <span>Mode Eceran Rokok (Per Batang &amp; Bungkus)</span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Aktifkan untuk mencatat stok per bungkus dan sisa batang terbuka, serta menghitung harga eceran bertingkat otomatis di kasir.
                </p>
              </div>
            </label>

            {values.eceranEnabled && (
              <div className="mt-4 space-y-3.5 border-t border-slate-200 pt-3.5">
                <div>
                  <p className="mb-1.5 text-[11px] font-medium text-slate-600">
                    Pilih Preset Cepat Merek Rokok:
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {ECERAN_ROKOK_PRESETS.map((preset) => {
                      const isMatched =
                        values.isiPerBungkus === String(preset.isiPerBungkus) &&
                        values.hargaBatang === String(preset.hargaBatang) &&
                        values.paketEnabled === (preset.paketQty !== null) &&
                        (preset.paketQty === null ||
                          (values.paketQty === String(preset.paketQty) &&
                            values.paketHarga === String(preset.paketHarga)));

                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleApplyPreset(preset)}
                          className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                            isMatched
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-200 hover:bg-emerald-50/60'
                          }`}
                        >
                          <div className="truncate text-[11px] font-semibold">{preset.label}</div>
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                            {preset.isiPerBungkus} btg · {formatRupiah(preset.hargaBatang)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="input-isi-per-bungkus"
                      className="mb-1 block text-xs font-medium text-slate-700"
                    >
                      Isi / Bungkus (btg) <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="input-isi-per-bungkus"
                      type="text"
                      inputMode="numeric"
                      value={values.isiPerBungkus}
                      onChange={(e) => handleFieldChange('isiPerBungkus', e.target.value)}
                      placeholder="12 / 16 / 20"
                      aria-invalid={Boolean(errors.isiPerBungkus)}
                      className={`min-h-[38px] w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums focus:ring-2 focus:outline-none ${
                        errors.isiPerBungkus
                          ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                          : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                      }`}
                    />
                    {errors.isiPerBungkus && (
                      <p role="alert" className="mt-1 text-[11px] font-medium text-red-600">
                        {errors.isiPerBungkus}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="input-harga-batang"
                      className="mb-1 block text-xs font-medium text-slate-700"
                    >
                      Harga / Batang (Rp) <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="input-harga-batang"
                      type="text"
                      inputMode="numeric"
                      value={values.hargaBatang}
                      onChange={(e) => handleFieldChange('hargaBatang', e.target.value)}
                      placeholder="Contoh: 2000"
                      aria-invalid={Boolean(errors.hargaBatang)}
                      className={`min-h-[38px] w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums focus:ring-2 focus:outline-none ${
                        errors.hargaBatang
                          ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                          : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                      }`}
                    />
                    {errors.hargaBatang && (
                      <p role="alert" className="mt-1 text-[11px] font-medium text-red-600">
                        {errors.hargaBatang}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="input-sisa-batang"
                      className="mb-1 block text-xs font-medium text-slate-700"
                    >
                      Sisa Batang Terbuka
                    </label>
                    <input
                      id="input-sisa-batang"
                      type="text"
                      inputMode="numeric"
                      value={values.sisaBatang}
                      onChange={(e) => handleFieldChange('sisaBatang', e.target.value)}
                      placeholder="0"
                      aria-invalid={Boolean(errors.sisaBatang)}
                      className={`min-h-[38px] w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums focus:ring-2 focus:outline-none ${
                        errors.sisaBatang
                          ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                          : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                      }`}
                    />
                    {errors.sisaBatang && (
                      <p role="alert" className="mt-1 text-[11px] font-medium text-red-600">
                        {errors.sisaBatang}
                      </p>
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                    <input
                      type="checkbox"
                      checked={values.paketEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setValues((prev) => ({
                          ...prev,
                          paketEnabled: checked,
                          paketQty: checked && !prev.paketQty ? '3' : prev.paketQty,
                          paketHarga: checked && !prev.paketHarga ? '5000' : prev.paketHarga,
                        }));
                        if (!checked) {
                          setErrors((prev) => ({
                            ...prev,
                            paketQty: undefined,
                            paketHarga: undefined,
                          }));
                        }
                      }}
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-emerald-600"
                    />
                    <span>Gunakan Harga Paket Kelipatan (mis. 3 btg Rp 5.000 / 4 btg Rp 5.000)</span>
                  </label>

                  {values.paketEnabled && (
                    <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="input-paket-qty"
                          className="mb-1 block text-xs font-medium text-slate-700"
                        >
                          Kelipatan Paket (btg) <span className="text-red-600">*</span>
                        </label>
                        <input
                          id="input-paket-qty"
                          type="text"
                          inputMode="numeric"
                          value={values.paketQty}
                          onChange={(e) => handleFieldChange('paketQty', e.target.value)}
                          placeholder="Contoh: 3 atau 4"
                          aria-invalid={Boolean(errors.paketQty)}
                          className={`min-h-[36px] w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums focus:ring-2 focus:outline-none ${
                            errors.paketQty
                              ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                              : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                          }`}
                        />
                        {errors.paketQty && (
                          <p role="alert" className="mt-1 text-[11px] font-medium text-red-600">
                            {errors.paketQty}
                          </p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="input-paket-harga"
                          className="mb-1 block text-xs font-medium text-slate-700"
                        >
                          Harga per Paket (Rp) <span className="text-red-600">*</span>
                        </label>
                        <input
                          id="input-paket-harga"
                          type="text"
                          inputMode="numeric"
                          value={values.paketHarga}
                          onChange={(e) => handleFieldChange('paketHarga', e.target.value)}
                          placeholder="Contoh: 5000"
                          aria-invalid={Boolean(errors.paketHarga)}
                          className={`min-h-[36px] w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums focus:ring-2 focus:outline-none ${
                            errors.paketHarga
                              ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                              : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                          }`}
                        />
                        {errors.paketHarga && (
                          <p role="alert" className="mt-1 text-[11px] font-medium text-red-600">
                            {errors.paketHarga}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {previewEceranCalc && (
                  <div className="rounded-lg border border-emerald-200 bg-white px-3.5 py-2.5 text-xs">
                    <p className="font-semibold text-emerald-900">Pratinjau Tarif Kasir Eceran</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
                      <span>
                        1 btg:{' '}
                        <strong className="font-mono text-slate-900 tabular-nums">
                          {formatRupiah(previewEceranCalc.sample1.totalPenjualan)}
                        </strong>
                      </span>
                      {previewEceranCalc.samplePaket && previewEceranCalc.cfg.paketQty && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {formatAngka(previewEceranCalc.cfg.paketQty)} btg:{' '}
                            <strong className="font-mono text-emerald-700 tabular-nums">
                              {formatRupiah(previewEceranCalc.samplePaket.totalPenjualan)}
                            </strong>
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatAngka(previewEceranCalc.cfg.isiPerBungkus)} btg (1 bks):{' '}
                        <strong className="font-mono text-slate-900 tabular-nums">
                          {formatRupiah(previewEceranCalc.jualPerBungkus)}
                        </strong>
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Estimasi modal/batang:{' '}
                      <span className="font-mono font-medium text-slate-700 tabular-nums">
                        {formatRupiah(previewEceranCalc.modalPerBatang)}
                      </span>{' '}
                      · Pembelian kelipatan {formatAngka(previewEceranCalc.cfg.isiPerBungkus)} btg otomatis memakai harga bungkus.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="input-tag-barang"
                className="flex items-center gap-1.5 text-sm font-medium text-slate-700"
              >
                <Tag className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>
                  Tag / Kategori{' '}
                  <span className="text-xs font-normal text-slate-400">(opsional)</span>
                </span>
              </label>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {values.tags.length}/{BARANG_TAG_MAX_COUNT}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                id="input-tag-barang"
                type="text"
                maxLength={150}
                value={tagInput}
                onChange={(e) => {
                  setTagInput(e.target.value);
                  if (errors.tags) {
                    setErrors((prev) => ({ ...prev, tags: undefined }));
                  }
                }}
                onKeyDown={handleTagInputKeyDown}
                disabled={values.tags.length >= BARANG_TAG_MAX_COUNT}
                placeholder={
                  values.tags.length >= BARANG_TAG_MAX_COUNT
                    ? 'Batas maksimal 10 tag tercapai'
                    : 'Contoh: Sembako, Minuman (tekan Enter)'
                }
                aria-invalid={Boolean(errors.tags)}
                aria-describedby={errors.tags ? 'error-tag-barang' : undefined}
                className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
              />
              <button
                type="button"
                onClick={handleAddTagFromInput}
                disabled={!tagInput.trim() || values.tags.length >= BARANG_TAG_MAX_COUNT}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tambah</span>
              </button>
            </div>

            {errors.tags && (
              <p
                id="error-tag-barang"
                role="alert"
                className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-600"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{errors.tags}</span>
              </p>
            )}

            {values.tags.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {values.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800"
                  >
                    <span>{tag}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      aria-label={`Hapus tag ${tag}`}
                      className="inline-flex h-4 w-4 items-center justify-center rounded text-emerald-700 hover:bg-emerald-200/70 hover:text-emerald-900"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {suggestedTags.length > 0 && values.tags.length < BARANG_TAG_MAX_COUNT && (
              <div className="mt-2.5">
                <p className="mb-1.5 text-[11px] font-medium text-slate-500">
                  Pilih dari tag yang sudah ada:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedTags.slice(0, 12).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleAddSuggestedTag(tag)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800"
                    >
                      <Plus className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      <span>{tag}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="input-keterangan"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Keterangan <span className="text-xs font-normal text-slate-400">(opsional)</span>
            </label>
            <textarea
              id="input-keterangan"
              rows={2}
              maxLength={BARANG_KETERANGAN_MAX_LENGTH}
              value={values.keterangan}
              onChange={(e) => handleFieldChange('keterangan', e.target.value)}
              placeholder="Catatan tambahan, misalnya ukuran kemasan atau lokasi rak"
              className="w-full resize-none rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[40px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[40px] whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              {isSubmitting
                ? 'Menyimpan...'
                : isEditMode
                  ? 'Simpan Perubahan'
                  : 'Simpan Barang'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

