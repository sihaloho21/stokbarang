import { AlertCircle, History, Lock, ShieldCheck, X } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  BARANG_HARGA_MAX,
  BARANG_STOK_MAX,
  WAC_ALASAN_MAX_LENGTH,
} from '../services/inventoryService';
import {
  BarangItem,
  JejakWacItem,
  JejakWacSumber,
  KoreksiHppMode,
  SLOP_MULTIPLIER,
  SatuanBelanja,
  TIMBANG_GRAM_PER_KG,
  WeightSaleUnitType,
  formatAngka,
  formatBeratGram,
  formatRupiah,
  formatStokRokokDisplay,
  formatTanggalJam,
  getEffectiveStokBungkus,
  hitungWac,
  parseBeratDesimal,
  toGramFromWeightUnit,
} from '../types/inventory';

interface KoreksiHppModalProps {
  item: BarangItem | null;
  logs: JejakWacItem[];
  isSubmitting: boolean;
  onClose: () => void;
  onSubmitKoreksi: (params: {
    barangId: string;
    mode: KoreksiHppMode;
    hargaBeliBaru: number;
    qtyUnit: number;
    alasan: string;
  }) => Promise<boolean>;
}

function parseNonNegativeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return NaN;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : NaN;
}

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return NaN;
  const num = Number(trimmed);
  return Number.isInteger(num) ? num : NaN;
}

function formatSumberLabel(sumber: JejakWacSumber): string {
  if (sumber === 'belanja_masuk') return 'Belanja Masuk';
  if (sumber === 'stok_awal') return 'Stok Awal';
  return 'Koreksi Resmi';
}

export function KoreksiHppModal({
  item,
  logs,
  isSubmitting,
  onClose,
  onSubmitKoreksi,
}: KoreksiHppModalProps) {
  const [activeTab, setActiveTab] = useState<'koreksi' | 'jejak'>('koreksi');
  const [mode, setMode] = useState<KoreksiHppMode>('tambah_stok');
  const [hargaBaruRaw, setHargaBaruRaw] = useState('');
  const [qtyRaw, setQtyRaw] = useState('');
  const [satuan, setSatuan] = useState<SatuanBelanja>('bungkus');
  const [weightUnit, setWeightUnit] = useState<WeightSaleUnitType>('kg');
  const [alasan, setAlasan] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const itemId = item?.id ?? null;
  const isTimbang = Boolean(item?.timbangConfig);

  useEffect(() => {
    if (!itemId) return;
    setActiveTab('koreksi');
    setMode('tambah_stok');
    setHargaBaruRaw('');
    setQtyRaw('');
    setSatuan('bungkus');
    setWeightUnit('kg');
    setAlasan('');
    setErrorMessage(null);
  }, [itemId]);

  useEffect(() => {
    if (!item) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, isSubmitting, onClose]);

  const productLogs = useMemo(() => {
    if (!item) return [];
    return logs.filter((log) => log.barangId === item.id);
  }, [item, logs]);

  const preview = useMemo(() => {
    if (!item) return null;

    const hargaBaru = parseNonNegativeNumber(hargaBaruRaw);
    const isHargaValid =
      hargaBaru !== null &&
      Number.isFinite(hargaBaru) &&
      hargaBaru >= 0 &&
      hargaBaru <= BARANG_HARGA_MAX;

    const parsedQty = parsePositiveInt(qtyRaw);
    const parsedBerat = parseBeratDesimal(qtyRaw);
    const validBeratGram =
      isTimbang &&
      parsedBerat !== null &&
      parsedBerat > 0 &&
      (weightUnit !== 'gram' || Number.isInteger(parsedBerat))
        ? toGramFromWeightUnit(parsedBerat, weightUnit)
        : 0;

    if (mode === 'tambah_stok') {
      const validQty = isTimbang
        ? validBeratGram
        : parsedQty !== null && Number.isInteger(parsedQty) && parsedQty >= 1
          ? parsedQty * (satuan === 'slop' ? SLOP_MULTIPLIER : 1)
          : 0;

      if (!isHargaValid || validQty < 1) {
        return {
          ready: false,
          hppBaru: item.hargaModal,
          stokSesudah: item.stok,
          qtyUnit: 0,
          formula: isTimbang
            ? 'Isi berat masuk dan harga modal per kg terbaru untuk menghitung rata-rata (WAC).'
            : 'Isi jumlah barang masuk dan harga modal terbaru untuk melihat kalkulasi rata-rata (WAC).',
        };
      }

      const effectiveStok = getEffectiveStokBungkus(item);
      const qtyBaruForWac = isTimbang ? validQty / TIMBANG_GRAM_PER_KG : validQty;
      const hppBaru = hitungWac({
        stokLama: effectiveStok,
        hppLama: item.hargaModal,
        qtyBaru: qtyBaruForWac,
        hargaBeliBaru: hargaBaru,
      });

      const stokSesudah = item.stok + validQty;
      const stokSesudahEfektif = effectiveStok + qtyBaruForWac;
      const formula =
        effectiveStok > 0
          ? isTimbang
            ? `((${formatBeratGram(item.stok)} × ${formatRupiah(item.hargaModal)}/kg) + (${formatBeratGram(validQty)} × ${formatRupiah(hargaBaru)}/kg)) / ${formatBeratGram(stokSesudah)}`
            : `((${formatStokRokokDisplay(item)} × ${formatRupiah(item.hargaModal)}) + (${formatAngka(validQty)} × ${formatRupiah(hargaBaru)})) / ${Number(stokSesudahEfektif.toFixed(2))}`
          : `Stok lama 0 → HPP mengikuti harga beli baru (${formatRupiah(hargaBaru)}${isTimbang ? '/kg' : ''})`;

      return {
        ready: true,
        hppBaru,
        stokSesudah,
        qtyUnit: validQty,
        formula,
      };
    }

    if (mode === 'rata_rata_seimbang') {
      if (!isHargaValid) {
        return {
          ready: false,
          hppBaru: item.hargaModal,
          stokSesudah: item.stok,
          qtyUnit: 0,
          formula:
            'Isi harga modal baru untuk menghitung rata-rata langsung dengan HPP saat ini.',
        };
      }

      const hppBaru = Math.round((item.hargaModal + hargaBaru) / 2);
      const formula = `(${formatRupiah(item.hargaModal)} + ${formatRupiah(hargaBaru)}) / 2`;
      return {
        ready: true,
        hppBaru,
        stokSesudah: item.stok,
        qtyUnit: 0,
        formula,
      };
    }

    const validPorsi = isTimbang
      ? validBeratGram >= 1 && validBeratGram <= item.stok
        ? validBeratGram
        : 0
      : parsedQty !== null &&
          Number.isInteger(parsedQty) &&
          parsedQty >= 1 &&
          parsedQty <= item.stok
        ? parsedQty
        : 0;

    if (!isHargaValid || validPorsi < 1) {
      return {
        ready: false,
        hppBaru: item.hargaModal,
        stokSesudah: item.stok,
        qtyUnit: 0,
        formula: isTimbang
          ? `Isi porsi berat harga baru (1 g – ${formatBeratGram(item.stok)}) dan harga modal per kg baru.`
          : `Isi porsi unit harga baru (1–${formatAngka(item.stok)}) dan harga modal baru.`,
      };
    }

    const porsiLama = item.stok - validPorsi;
    const hppBaru = hitungWac({
      stokLama: isTimbang ? porsiLama / TIMBANG_GRAM_PER_KG : porsiLama,
      hppLama: item.hargaModal,
      qtyBaru: isTimbang ? validPorsi / TIMBANG_GRAM_PER_KG : validPorsi,
      hargaBeliBaru: hargaBaru,
    });
    const formula = isTimbang
      ? `((${formatBeratGram(porsiLama)} × ${formatRupiah(item.hargaModal)}/kg) + (${formatBeratGram(validPorsi)} × ${formatRupiah(hargaBaru)}/kg)) / ${formatBeratGram(item.stok)}`
      : `((${formatAngka(porsiLama)} × ${formatRupiah(item.hargaModal)}) + (${formatAngka(validPorsi)} × ${formatRupiah(hargaBaru)})) / ${formatAngka(item.stok)}`;

    return {
      ready: true,
      hppBaru,
      stokSesudah: item.stok,
      qtyUnit: validPorsi,
      formula,
    };
  }, [item, isTimbang, mode, hargaBaruRaw, qtyRaw, satuan, weightUnit]);

  if (!item) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!item || isSubmitting) return;

    const hargaBaru = parseNonNegativeNumber(hargaBaruRaw);
    if (
      hargaBaru === null ||
      !Number.isFinite(hargaBaru) ||
      hargaBaru < 0 ||
      hargaBaru > BARANG_HARGA_MAX
    ) {
      setErrorMessage('Harga modal baru harus berupa angka yang valid.');
      return;
    }

    let qtyUnit = 0;
    if (mode === 'tambah_stok') {
      if (isTimbang) {
        const parsedBerat = parseBeratDesimal(qtyRaw);
        if (parsedBerat === null || parsedBerat <= 0) {
          setErrorMessage('Berat barang masuk wajib diisi dan lebih dari 0.');
          return;
        }
        if (weightUnit === 'gram' && !Number.isInteger(parsedBerat)) {
          setErrorMessage('Untuk satuan gram, gunakan bilangan bulat.');
          return;
        }
        const gram = toGramFromWeightUnit(parsedBerat, weightUnit);
        if (gram < 1) {
          setErrorMessage('Berat barang masuk minimal 1 gram.');
          return;
        }
        qtyUnit = gram;
      } else {
        const parsedQty = parsePositiveInt(qtyRaw);
        const multiplier = satuan === 'slop' ? SLOP_MULTIPLIER : 1;
        if (parsedQty === null || !Number.isInteger(parsedQty) || parsedQty < 1) {
          setErrorMessage('Jumlah barang masuk minimal 1.');
          return;
        }
        qtyUnit = parsedQty * multiplier;
      }
      if (item.stok + qtyUnit > BARANG_STOK_MAX) {
        setErrorMessage('Total stok setelah ditambah melebihi batas maksimal.');
        return;
      }
    } else if (mode === 'rata_rata_porsi') {
      if (item.stok < 1) {
        setErrorMessage('Stok saat ini kosong. Gunakan mode Tambah Stok Baru atau Rata-rata Seimbang.');
        return;
      }
      if (isTimbang) {
        const parsedBerat = parseBeratDesimal(qtyRaw);
        if (parsedBerat === null || parsedBerat <= 0) {
          setErrorMessage('Porsi berat harga baru wajib diisi.');
          return;
        }
        if (weightUnit === 'gram' && !Number.isInteger(parsedBerat)) {
          setErrorMessage('Untuk satuan gram, gunakan bilangan bulat.');
          return;
        }
        const gram = toGramFromWeightUnit(parsedBerat, weightUnit);
        if (gram < 1 || gram > item.stok) {
          setErrorMessage(
            `Porsi berat harga baru harus antara 1 g sampai ${formatBeratGram(item.stok)}.`
          );
          return;
        }
        qtyUnit = gram;
      } else {
        const parsedQty = parsePositiveInt(qtyRaw);
        if (
          parsedQty === null ||
          !Number.isInteger(parsedQty) ||
          parsedQty < 1 ||
          parsedQty > item.stok
        ) {
          setErrorMessage(`Porsi stok harga baru harus antara 1 sampai ${formatAngka(item.stok)}.`);
          return;
        }
        qtyUnit = parsedQty;
      }
    }

    const trimmedAlasan = alasan.trim();
    if (!trimmedAlasan) {
      setErrorMessage('Alasan koreksi resmi wajib diisi untuk Jejak WAC.');
      return;
    }

    setErrorMessage(null);
    const ok = await onSubmitKoreksi({
      barangId: item.id,
      mode,
      hargaBeliBaru: hargaBaru,
      qtyUnit,
      alasan: trimmedAlasan,
    });
    if (ok) {
      setHargaBaruRaw('');
      setQtyRaw('');
      setAlasan('');
      setActiveTab('jejak');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="koreksi-hpp-title"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <h2 id="koreksi-hpp-title" className="text-base font-semibold text-slate-900">
                WAC / HPP Modal (Protected) &amp; Koreksi Resmi
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {item.nama} — Sistem menghitung harga modal rata-rata (WAC) dan menyimpan jejak audit resmi.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup jendela koreksi HPP"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Ringkasan Status Protected + Tab */}
        <div className="border-b border-slate-200 bg-slate-50/70 px-5 pt-4 sm:px-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
              <p className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                <Lock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                <span>HPP Modal Saat Ini</span>
              </p>
              <p className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                {formatRupiah(item.hargaModal)}
                {isTimbang ? '/kg' : ''}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-slate-500">Stok Toko Saat Ini</p>
              <p className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                {isTimbang || item.eceranConfig
                  ? formatStokRokokDisplay(item)
                  : `${formatAngka(item.stok)} bungkus`}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-slate-500">Total Nilai Modal Stok</p>
              <p className="mt-0.5 font-mono text-base font-semibold text-emerald-700 tabular-nums">
                {formatRupiah(Math.round(item.hargaModal * getEffectiveStokBungkus(item)))}
              </p>
            </div>
          </div>

          <div className="mt-4 flex gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('koreksi')}
              className={`border-b-2 pb-2.5 text-xs font-semibold transition-colors ${
                activeTab === 'koreksi'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Koreksi HPP Resmi
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('jejak')}
              className={`inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors ${
                activeTab === 'jejak'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Jejak WAC ({formatAngka(productLogs.length)})</span>
            </button>
          </div>
        </div>

        {/* Konten Tab */}
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {activeTab === 'koreksi' ? (
            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Metode Hitung Rata-Rata Modal (WAC)
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('tambah_stok');
                      setErrorMessage(null);
                    }}
                    className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      mode === 'tambah_stok'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-semibold">Stok Baru Masuk</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Tambah qty + hitung WAC tertimbang
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('rata_rata_seimbang');
                      setErrorMessage(null);
                    }}
                    className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      mode === 'rata_rata_seimbang'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-semibold">Rata-Rata Seimbang</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      (HPP Lama + Harga Baru) ÷ 2
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={item.stok < 1}
                    onClick={() => {
                      setMode('rata_rata_porsi');
                      setErrorMessage(null);
                    }}
                    className={`rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      mode === 'rata_rata_porsi'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-semibold">Porsi Stok Saat Ini</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Bagi porsi dari{' '}
                      {isTimbang ? formatBeratGram(item.stok) : `${formatAngka(item.stok)} stok`}
                    </p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="wac-harga-baru"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    {isTimbang
                      ? 'Harga Modal Baru per Kg (Rp)'
                      : 'Harga Modal Baru per Bungkus (Rp)'}{' '}
                    <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="wac-harga-baru"
                    type="text"
                    inputMode="numeric"
                    value={hargaBaruRaw}
                    disabled={isSubmitting}
                    onChange={(e) => {
                      setHargaBaruRaw(e.target.value);
                      setErrorMessage(null);
                    }}
                    placeholder={isTimbang ? 'Contoh: 24000' : 'Contoh: 22000'}
                    className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                {mode === 'tambah_stok' ? (
                  <div>
                    <label
                      htmlFor="wac-qty-masuk"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      {isTimbang ? 'Berat Barang Masuk' : 'Jumlah Barang Masuk'}{' '}
                      <span className="text-red-600">*</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="wac-qty-masuk"
                        type="text"
                        inputMode={isTimbang && weightUnit !== 'gram' ? 'decimal' : 'numeric'}
                        value={qtyRaw}
                        disabled={isSubmitting}
                        onChange={(e) => {
                          setQtyRaw(e.target.value);
                          setErrorMessage(null);
                        }}
                        placeholder={isTimbang && weightUnit !== 'gram' ? '0,0' : '0'}
                        className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                      />
                      {isTimbang ? (
                        <select
                          value={weightUnit}
                          disabled={isSubmitting}
                          onChange={(e) => setWeightUnit(e.target.value as WeightSaleUnitType)}
                          aria-label="Satuan berat masuk"
                          className="min-h-[40px] shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                        >
                          <option value="kg">kg</option>
                          <option value="ons">ons</option>
                          <option value="gram">gram</option>
                        </select>
                      ) : (
                        <select
                          value={satuan}
                          disabled={isSubmitting}
                          onChange={(e) => setSatuan(e.target.value as SatuanBelanja)}
                          aria-label="Satuan barang masuk"
                          className="min-h-[40px] shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                        >
                          <option value="bungkus">Bungkus (×1)</option>
                          <option value="slop">Slop (10 bks)</option>
                        </select>
                      )}
                    </div>
                  </div>
                ) : mode === 'rata_rata_porsi' ? (
                  <div>
                    <label
                      htmlFor="wac-qty-porsi"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      {isTimbang
                        ? `Porsi Berat Harga Baru (maks ${formatBeratGram(item.stok)})`
                        : `Unit Berharga Baru (dari ${formatAngka(item.stok)} stok)`}{' '}
                      <span className="text-red-600">*</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="wac-qty-porsi"
                        type="text"
                        inputMode={isTimbang && weightUnit !== 'gram' ? 'decimal' : 'numeric'}
                        value={qtyRaw}
                        disabled={isSubmitting}
                        onChange={(e) => {
                          setQtyRaw(e.target.value);
                          setErrorMessage(null);
                        }}
                        placeholder={
                          isTimbang
                            ? `maks ${formatBeratGram(item.stok)}`
                            : `1 - ${formatAngka(item.stok)}`
                        }
                        className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                      />
                      {isTimbang && (
                        <select
                          value={weightUnit}
                          disabled={isSubmitting}
                          onChange={(e) => setWeightUnit(e.target.value as WeightSaleUnitType)}
                          aria-label="Satuan porsi berat"
                          className="min-h-[40px] shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                        >
                          <option value="kg">kg</option>
                          <option value="ons">ons</option>
                          <option value="gram">gram</option>
                        </select>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-end">
                    <div className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                      Stok toko tetap{' '}
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {isTimbang
                          ? formatBeratGram(item.stok)
                          : `${formatAngka(item.stok)} bungkus`}
                      </span>
                      , HPP dihitung rata-rata 50:50.
                    </div>
                  </div>
                )}
              </div>

              {/* Hasil Kalkulasi Preview WAC */}
              {preview && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-emerald-900">
                      Hasil Kalkulasi HPP Modal Rata-Rata (WAC)
                    </span>
                    <span className="font-mono text-lg font-bold text-emerald-700 tabular-nums">
                      {preview.ready
                        ? `${formatRupiah(preview.hppBaru)}${isTimbang ? '/kg' : ''}`
                        : '—'}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-emerald-800/80">
                    {preview.formula}
                  </p>
                  {preview.ready && (
                    <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 border-t border-emerald-200/70 pt-2 text-xs text-emerald-900">
                      <span>
                        HPP:{' '}
                        <span className="font-mono tabular-nums">
                          {formatRupiah(item.hargaModal)} →{' '}
                          <strong>
                            {formatRupiah(preview.hppBaru)}
                            {isTimbang ? '/kg' : ''}
                          </strong>
                        </span>
                      </span>
                      <span>
                        Stok:{' '}
                        <span className="font-mono tabular-nums">
                          {isTimbang
                            ? `${formatBeratGram(item.stok)} → ${formatBeratGram(preview.stokSesudah)}`
                            : `${formatAngka(item.stok)} → ${formatAngka(preview.stokSesudah)} bungkus`}
                        </span>
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="wac-alasan-input"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Alasan Koreksi HPP Resmi <span className="text-red-600">*</span>
                </label>
                <input
                  id="wac-alasan-input"
                  type="text"
                  maxLength={WAC_ALASAN_MAX_LENGTH}
                  value={alasan}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setAlasan(e.target.value);
                    setErrorMessage(null);
                  }}
                  placeholder="Contoh: Harga grosir naik menjadi Rp 22.000, koreksi rata-rata modal"
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                />
              </div>

              {errorMessage && (
                <p
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-red-600"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errorMessage}</span>
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="min-h-[40px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isSubmitting ? 'Menyimpan Koreksi...' : 'Simpan Koreksi HPP Resmi'}
                  </span>
                </button>
              </div>
            </form>
          ) : productLogs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center">
              <p className="text-sm font-medium text-slate-900">
                Belum ada Jejak WAC untuk barang ini
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Setiap penambahan stok belanja atau koreksi HPP resmi akan tercatat otomatis di sini.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {productLogs.map((log) => (
                <div key={log.id} className="space-y-1.5 px-4 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {formatSumberLabel(log.sumber)}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatTanggalJam(log.createdAtIso)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
                    <span>
                      HPP Modal:{' '}
                      <span className="font-mono text-slate-900 tabular-nums">
                        {formatRupiah(log.hppSebelumnya)} →{' '}
                        <strong className="text-emerald-700">
                          {formatRupiah(log.hppBaru)}
                          {isTimbang ? '/kg' : ''}
                        </strong>
                      </span>
                    </span>
                    <span>
                      Harga Beli Baru:{' '}
                      <span className="font-mono font-medium text-slate-800 tabular-nums">
                        {formatRupiah(log.hargaBeliBaru)}
                        {isTimbang ? '/kg' : ''}
                      </span>
                    </span>
                    <span>
                      Stok:{' '}
                      <span className="font-mono text-slate-800 tabular-nums">
                        {isTimbang
                          ? `${formatBeratGram(log.stokSebelumnya)} → ${formatBeratGram(log.stokSesudah)}${
                              log.qtyMasuk > 0 ? ` (+${formatBeratGram(log.qtyMasuk)})` : ''
                            }`
                          : `${formatAngka(log.stokSebelumnya)} → ${formatAngka(log.stokSesudah)}${
                              log.qtyMasuk > 0 ? ` (+${formatAngka(log.qtyMasuk)})` : ''
                            }`}
                      </span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">{log.alasan || '—'}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
