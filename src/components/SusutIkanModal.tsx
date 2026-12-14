import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  History,
  RotateCcw,
  Scale,
  Trash2,
  X,
} from 'lucide-react';
import {
  BarangItem,
  CreateSusutStokInput,
  SusutJenis,
  SusutStokItem,
  TIMBANG_GRAM_PER_KG,
  WeightSaleUnitType,
  formatBeratGram,
  formatJenisSusutLabel,
  formatRupiah,
  formatTanggalLengkap,
  getTodayInputDateString,
  parseBeratDesimal,
  toGramFromWeightUnit,
} from '../types/inventory';

interface SusutIkanModalProps {
  isOpen: boolean;
  items: BarangItem[];
  susutLogs: SusutStokItem[];
  initialBarangId?: string | null;
  onClose: () => void;
  onCreateSusut: (input: CreateSusutStokInput) => Promise<void>;
  onDeleteSusut: (susutId: string) => Promise<void>;
}

const WEIGHT_PRESETS: Array<{ label: string; qty: string; unit: WeightSaleUnitType }> = [
  { label: '100 g', qty: '100', unit: 'gram' },
  { label: '250 g', qty: '250', unit: 'gram' },
  { label: '500 g', qty: '500', unit: 'gram' },
  { label: '1 kg', qty: '1', unit: 'kg' },
];

export const SusutIkanModal: React.FC<SusutIkanModalProps> = ({
  isOpen,
  items,
  susutLogs,
  initialBarangId,
  onClose,
  onCreateSusut,
  onDeleteSusut,
}) => {
  const timbangItems = useMemo(
    () => items.filter((item) => Boolean(item.timbangConfig)),
    [items]
  );

  const [activeTab, setActiveTab] = useState<'catat' | 'riwayat'>('catat');
  const [selectedBarangId, setSelectedBarangId] = useState('');
  const [jenisSusut, setJenisSusut] = useState<SusutJenis>('ikan_mati');
  const [weightUnit, setWeightUnit] = useState<WeightSaleUnitType>('kg');
  const [qtyInput, setQtyInput] = useState('');
  const [tanggal, setTanggal] = useState(getTodayInputDateString());
  const [alasan, setAlasan] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const prevIsOpenRef = useRef(false);

  useEffect(() => {
    const wasOpen = prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;
    if (!isOpen) return;

    if (!wasOpen) {
      setActiveTab('catat');
      const fallbackId =
        initialBarangId && timbangItems.some((item) => item.id === initialBarangId)
          ? initialBarangId
          : timbangItems[0]?.id ?? '';
      setSelectedBarangId(fallbackId);
      setJenisSusut('ikan_mati');
      setWeightUnit('kg');
      setQtyInput('');
      setTanggal(getTodayInputDateString());
      setAlasan('');
      setError(null);
      setSubmitting(false);
      setDeletingId(null);
      return;
    }

    if (!selectedBarangId || !timbangItems.some((item) => item.id === selectedBarangId)) {
      const fallbackId =
        initialBarangId && timbangItems.some((item) => item.id === initialBarangId)
          ? initialBarangId
          : timbangItems[0]?.id ?? '';
      setSelectedBarangId(fallbackId);
    }
  }, [isOpen, initialBarangId, timbangItems, selectedBarangId]);

  const selectedItem = useMemo(
    () => timbangItems.find((item) => item.id === selectedBarangId) ?? null,
    [timbangItems, selectedBarangId]
  );

  const parsedBeratGram = useMemo(() => {
    const parsed = parseBeratDesimal(qtyInput);
    if (parsed === null || parsed <= 0) return 0;
    if (weightUnit === 'gram' && !Number.isInteger(parsed)) {
      return Math.round(parsed);
    }
    return toGramFromWeightUnit(parsed, weightUnit);
  }, [qtyInput, weightUnit]);

  const estimasiKerugian = useMemo(() => {
    if (!selectedItem || parsedBeratGram <= 0) return 0;
    return Math.round((parsedBeratGram / TIMBANG_GRAM_PER_KG) * selectedItem.hargaModal);
  }, [selectedItem, parsedBeratGram]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedItem) {
      setError('Pilih produk ikan timbangan terlebih dahulu.');
      return;
    }
    const parsed = parseBeratDesimal(qtyInput);
    if (parsed === null || parsed <= 0) {
      setError('Masukkan berat penyusutan yang valid.');
      return;
    }
    if (weightUnit === 'gram' && !Number.isInteger(parsed)) {
      setError('Untuk satuan gram, gunakan angka bulat.');
      return;
    }
    const beratGram = toGramFromWeightUnit(parsed, weightUnit);
    if (beratGram < 1) {
      setError('Berat penyusutan minimal 1 gram.');
      return;
    }
    if (beratGram > selectedItem.stok) {
      setError(
        `Berat melebihi stok tersisa (${formatBeratGram(selectedItem.stok)}).`
      );
      return;
    }
    if (!tanggal) {
      setError('Tanggal wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateSusut({
        barangId: selectedItem.id,
        beratGram,
        jenisSusut,
        alasan: alasan.trim(),
        tanggal,
      });
      setQtyInput('');
      setAlasan('');
      setActiveTab('riwayat');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal mencatat susut stok ikan.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevert = async (log: SusutStokItem) => {
    setError(null);
    setDeletingId(log.id);
    try {
      await onDeleteSusut(log.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal membatalkan catatan penyusutan.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const sisaSetelahSusut =
    selectedItem && parsedBeratGram > 0
      ? selectedItem.stok - parsedBeratGram
      : selectedItem?.stok ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="susut-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-lg border border-slate-200 bg-white sm:rounded-lg">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-amber-200 bg-amber-50 text-amber-700">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="susut-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                Catat Ikan Mati / Susut Stok
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Kurangi stok fisik produk timbangan dan hitung kerugian modal otomatis.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-slate-200 bg-slate-50 px-5">
          <button
            type="button"
            onClick={() => {
              setActiveTab('catat');
              setError(null);
            }}
            className={`inline-flex h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition ${
              activeTab === 'catat'
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <AlertTriangle className="h-4 w-4" />
            Catat Susut Baru
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('riwayat');
              setError(null);
            }}
            className={`inline-flex h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition ${
              activeTab === 'riwayat'
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="h-4 w-4" />
            Riwayat ({susutLogs.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <div className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
              {error}
            </div>
          )}

          {activeTab === 'catat' ? (
            timbangItems.length === 0 ? (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-6 text-center">
                <p className="text-sm font-medium text-slate-800">
                  Belum ada produk dengan sistem timbangan
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Tambahkan atau edit produk lalu pilih mode Timbangan / Ikan Hidup Segar (Kg / Ons / Gram) terlebih dahulu.
                </p>
              </div>
            ) : (
              <form id="susut-ikan-form" onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="susut-barang"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Produk Ikan / Timbangan
                  </label>
                  <select
                    id="susut-barang"
                    value={selectedBarangId}
                    onChange={(e) => {
                      setSelectedBarangId(e.target.value);
                      setError(null);
                    }}
                    className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {timbangItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nama} — Sisa {formatBeratGram(item.stok)} ({formatRupiah(item.hargaModal)}/kg)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-700">
                    Jenis Penyusutan
                  </span>
                  <div className="mt-1.5 grid grid-cols-3 gap-2">
                    {(['ikan_mati', 'susut_timbang', 'rusak'] as SusutJenis[]).map(
                      (jenis) => (
                        <button
                          key={jenis}
                          type="button"
                          onClick={() => setJenisSusut(jenis)}
                          className={`h-10 rounded-md border px-2 text-xs font-medium whitespace-nowrap transition ${
                            jenisSusut === jenis
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {formatJenisSusutLabel(jenis)}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="susut-qty"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Berat Mati / Susut
                    </label>
                    <div className="mt-1 flex gap-2">
                      <input
                        id="susut-qty"
                        type="text"
                        inputMode={weightUnit === 'gram' ? 'numeric' : 'decimal'}
                        placeholder={weightUnit === 'gram' ? '500' : '1,5'}
                        value={qtyInput}
                        onChange={(e) => {
                          setQtyInput(e.target.value);
                          setError(null);
                        }}
                        className="h-10 min-w-0 flex-1 rounded-md border border-slate-300 px-3 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                      <select
                        aria-label="Satuan berat susut"
                        value={weightUnit}
                        onChange={(e) => {
                          setWeightUnit(e.target.value as WeightSaleUnitType);
                          setError(null);
                        }}
                        className="h-10 w-24 shrink-0 rounded-md border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                      >
                        <option value="kg">kg</option>
                        <option value="ons">ons</option>
                        <option value="gram">gram</option>
                      </select>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {WEIGHT_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setWeightUnit(preset.unit);
                            setQtyInput(preset.qty);
                            setError(null);
                          }}
                          className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="susut-tanggal"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Tanggal Kejadian
                    </label>
                    <input
                      id="susut-tanggal"
                      type="date"
                      value={tanggal}
                      onChange={(e) => setTanggal(e.target.value)}
                      className="mt-1 h-10 w-full rounded-md border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="susut-alasan"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Catatan / Penyebab (Opsional)
                  </label>
                  <input
                    id="susut-alasan"
                    type="text"
                    maxLength={300}
                    placeholder="Contoh: Mati saat pengiriman, susut kolam malam"
                    value={alasan}
                    onChange={(e) => setAlasan(e.target.value)}
                    className="mt-1 h-10 w-full rounded-md border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                {selectedItem && (
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div>
                        <span className="text-slate-500">Stok Sekarang</span>
                        <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                          {formatBeratGram(selectedItem.stok)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500">Sisa Setelah Susut</span>
                        <p
                          className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                            sisaSetelahSusut < 0
                              ? 'text-rose-700'
                              : 'text-slate-900'
                          }`}
                        >
                          {sisaSetelahSusut < 0
                            ? 'Melebihi stok'
                            : formatBeratGram(sisaSetelahSusut)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500">Estimasi Kerugian Modal</span>
                        <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-rose-700">
                          {formatRupiah(estimasiKerugian)}
                        </p>
                      </div>
                    </div>
                    {parsedBeratGram > 0 && (
                      <p className="mt-2 border-t border-slate-200 pt-2 text-[11px] text-slate-600">
                        Pengurangan stok:{' '}
                        <span className="font-mono font-semibold text-slate-800">
                          {formatBeratGram(parsedBeratGram)} ({parsedBeratGram.toLocaleString('id-ID')} g)
                        </span>{' '}
                        × HPP {formatRupiah(selectedItem.hargaModal)}/kg
                      </p>
                    )}
                  </div>
                )}
              </form>
            )
          ) : susutLogs.length === 0 ? (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              Belum ada catatan ikan mati atau penyusutan stok.
            </div>
          ) : (
            <div className="space-y-2.5">
              {susutLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-col justify-between gap-3 rounded-md border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {log.namaBarang}
                      </span>
                      <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                        {formatJenisSusutLabel(log.jenisSusut)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatBeratGram(log.beratGram)}
                      </span>{' '}
                      · Rugi modal{' '}
                      <span className="font-mono font-semibold text-rose-700 tabular-nums">
                        {formatRupiah(log.estimasiKerugian)}
                      </span>{' '}
                      · {formatTanggalLengkap(log.tanggal)}
                    </p>
                    {log.alasan && (
                      <p className="mt-1 text-xs text-slate-500">{log.alasan}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={deletingId === log.id}
                    onClick={() => handleRevert(log)}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-slate-700 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                  >
                    {deletingId === log.id ? (
                      'Mengembalikan...'
                    ) : (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" />
                        Batalkan &amp; Kembalikan
                        <Trash2 className="sr-only" />
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium whitespace-nowrap text-slate-700 transition hover:bg-slate-100"
          >
            Tutup
          </button>
          {activeTab === 'catat' && timbangItems.length > 0 && (
            <button
              type="submit"
              form="susut-ikan-form"
              disabled={submitting || !selectedItem}
              className="h-10 rounded-md bg-amber-600 px-4 text-sm font-medium whitespace-nowrap text-white transition hover:bg-amber-700 disabled:opacity-50"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Catatan Susut'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
