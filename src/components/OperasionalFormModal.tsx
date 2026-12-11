import { AlertCircle, Plus, Wallet, X } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { getTodayInputDateString } from '../types/inventory';
import {
  BiayaOperasionalInput,
  BiayaOperasionalItem,
  DEFAULT_OPERASIONAL_KATEGORI,
  OPERASIONAL_CATATAN_MAX_LENGTH,
  OPERASIONAL_JUMLAH_MAX,
  OPERASIONAL_KATEGORI_MAX_LENGTH,
  OPERASIONAL_NAMA_MAX_LENGTH,
  encodeBiayaOperasionalPayload,
  isValidCalendarDate,
} from '../types/operasional';
import { cleanSingleLine } from '../types/payroll';

interface OperasionalFormModalProps {
  isOpen: boolean;
  editingRecord: BiayaOperasionalItem | null;
  availableKategori?: string[];
  isSubmitting?: boolean;
  onClose: () => void;
  onSave: (input: BiayaOperasionalInput, editingId?: string) => Promise<boolean> | void;
  onCreateKategori?: (nama: string) => Promise<boolean>;
}

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return NaN;
  const num = Number(trimmed);
  return Number.isInteger(num) ? num : NaN;
}

export function OperasionalFormModal({
  isOpen,
  editingRecord,
  availableKategori = [...DEFAULT_OPERASIONAL_KATEGORI],
  isSubmitting = false,
  onClose,
  onSave,
  onCreateKategori,
}: OperasionalFormModalProps) {
  const [nama, setNama] = useState('');
  const [kategori, setKategori] = useState(DEFAULT_OPERASIONAL_KATEGORI[0]);
  const [jumlahRaw, setJumlahRaw] = useState('');
  const [tanggal, setTanggal] = useState(getTodayInputDateString());
  const [catatan, setCatatan] = useState('');
  const [showNewKategori, setShowNewKategori] = useState(false);
  const [newKategoriName, setNewKategoriName] = useState('');
  const [localAddedCategories, setLocalAddedCategories] = useState<string[]>([]);
  const [isCreatingKategori, setIsCreatingKategori] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const namaInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (editingRecord) {
      setNama(editingRecord.nama);
      const matchedKategori = availableKategori.find(
        (kat) => kat.toLowerCase() === editingRecord.kategori.toLowerCase()
      );
      setKategori(
        matchedKategori || editingRecord.kategori || DEFAULT_OPERASIONAL_KATEGORI[0]
      );
      setJumlahRaw(String(Math.round(editingRecord.jumlah)));
      setTanggal(editingRecord.tanggal || getTodayInputDateString());
      setCatatan(editingRecord.catatan);
    } else {
      setNama('');
      setKategori(DEFAULT_OPERASIONAL_KATEGORI[0]);
      setJumlahRaw('');
      setTanggal(getTodayInputDateString());
      setCatatan('');
    }
    setShowNewKategori(false);
    setNewKategoriName('');
    setLocalAddedCategories([]);
    setErrorMsg(null);
    const timer = window.setTimeout(() => {
      namaInputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [isOpen, editingRecord]);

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

  const categoryOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const push = (kat: string) => {
      const clean = cleanSingleLine(kat).slice(0, OPERASIONAL_KATEGORI_MAX_LENGTH);
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    for (const kat of availableKategori) push(kat);
    for (const kat of localAddedCategories) push(kat);
    if (editingRecord?.kategori) push(editingRecord.kategori);
    return list;
  }, [availableKategori, localAddedCategories, editingRecord]);

  if (!isOpen) return null;

  const isEditMode = Boolean(editingRecord);

  async function handleAddCustomKategori() {
    const clean = cleanSingleLine(newKategoriName).slice(0, OPERASIONAL_KATEGORI_MAX_LENGTH);
    if (!clean) {
      setErrorMsg('Isi nama kategori biaya terlebih dahulu.');
      return;
    }
    const existingMatch = categoryOptions.find(
      (item) => item.toLowerCase() === clean.toLowerCase()
    );
    if (existingMatch) {
      setKategori(existingMatch);
      setNewKategoriName('');
      setShowNewKategori(false);
      setErrorMsg(null);
      return;
    }
    if (onCreateKategori) {
      setIsCreatingKategori(true);
      const ok = await onCreateKategori(clean);
      setIsCreatingKategori(false);
      if (!ok) return;
    }
    setLocalAddedCategories((prev) => [...prev, clean]);
    setKategori(clean);
    setNewKategoriName('');
    setShowNewKategori(false);
    setErrorMsg(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const cleanNama = cleanSingleLine(nama);
    if (!cleanNama) {
      setErrorMsg('Nama atau keperluan biaya wajib diisi.');
      return;
    }

    const cleanKat = cleanSingleLine(kategori) || 'Lainnya';
    const parsedJumlah = parsePositiveInt(jumlahRaw);
    if (
      parsedJumlah === null ||
      !Number.isInteger(parsedJumlah) ||
      parsedJumlah < 1 ||
      parsedJumlah > OPERASIONAL_JUMLAH_MAX
    ) {
      setErrorMsg('Nominal biaya harus berupa bilangan bulat minimal Rp 1.');
      return;
    }

    if (!isValidCalendarDate(tanggal)) {
      setErrorMsg('Pilih tanggal pengeluaran yang valid.');
      return;
    }

    const input: BiayaOperasionalInput = {
      nama: cleanNama.slice(0, OPERASIONAL_NAMA_MAX_LENGTH),
      kategori: cleanKat.slice(0, OPERASIONAL_KATEGORI_MAX_LENGTH),
      jumlah: parsedJumlah,
      tanggal: tanggal.trim(),
      catatan: cleanSingleLine(catatan).slice(0, OPERASIONAL_CATATAN_MAX_LENGTH),
    };

    if (encodeBiayaOperasionalPayload(input).tooLong) {
      setErrorMsg('Detail nama atau catatan terlalu panjang. Mohon dipersingkat.');
      return;
    }

    setErrorMsg(null);
    await onSave(input, editingRecord?.id);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="operasional-modal-title"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Wallet className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="operasional-modal-title" className="text-base font-semibold text-slate-900">
                {isEditMode ? 'Edit Biaya Operasional' : 'Catat Biaya Operasional'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Catat pengeluaran rutin toko agar perhitungan laba bersih bulanan akurat.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup formulir biaya operasional"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4 px-6 py-5">
          <div>
            <label
              htmlFor="operasional-nama"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Keperluan / Nama Pengeluaran <span className="text-red-600">*</span>
            </label>
            <input
              ref={namaInputRef}
              id="operasional-nama"
              type="text"
              maxLength={OPERASIONAL_NAMA_MAX_LENGTH}
              value={nama}
              disabled={isSubmitting}
              onChange={(e) => {
                setNama(e.target.value);
                setErrorMsg(null);
              }}
              placeholder="Contoh: Token Listrik Toko / Plastik Packing"
              className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="operasional-kategori"
                className="text-sm font-medium text-slate-700"
              >
                Kategori Biaya <span className="text-red-600">*</span>
              </label>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowNewKategori((prev) => !prev)}
                className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-emerald-700 hover:text-emerald-800"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>{showNewKategori ? 'Tutup' : 'Buat Kategori'}</span>
              </button>
            </div>

            {showNewKategori && (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <input
                  type="text"
                  maxLength={OPERASIONAL_KATEGORI_MAX_LENGTH}
                  value={newKategoriName}
                  disabled={isSubmitting || isCreatingKategori}
                  onChange={(e) => {
                    setNewKategoriName(e.target.value);
                    setErrorMsg(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddCustomKategori();
                    }
                  }}
                  placeholder="Nama kategori baru..."
                  className="min-h-[36px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={isSubmitting || isCreatingKategori}
                  onClick={() => void handleAddCustomKategori()}
                  className="min-h-[36px] whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:bg-emerald-400"
                >
                  {isCreatingKategori ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            )}

            <select
              id="operasional-kategori"
              value={kategori}
              disabled={isSubmitting}
              onChange={(e) => {
                setKategori(e.target.value);
                setErrorMsg(null);
              }}
              className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
            >
              {categoryOptions.map((kat) => (
                <option key={kat} value={kat}>
                  {kat}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="operasional-jumlah"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Nominal Biaya (Rp) <span className="text-red-600">*</span>
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-xs text-slate-400">
                  Rp
                </span>
                <input
                  id="operasional-jumlah"
                  type="text"
                  inputMode="numeric"
                  value={jumlahRaw}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setJumlahRaw(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="150000"
                  className="min-h-[42px] w-full rounded-lg border border-slate-200 py-2 pr-3.5 pl-9 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="operasional-tanggal"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Tanggal Pengeluaran <span className="text-red-600">*</span>
              </label>
              <input
                id="operasional-tanggal"
                type="date"
                value={tanggal}
                disabled={isSubmitting}
                onChange={(e) => {
                  setTanggal(e.target.value);
                  setErrorMsg(null);
                }}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="operasional-catatan"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Catatan Tambahan{' '}
              <span className="text-xs font-normal text-slate-400">(opsional)</span>
            </label>
            <input
              id="operasional-catatan"
              type="text"
              maxLength={OPERASIONAL_CATATAN_MAX_LENGTH}
              value={catatan}
              disabled={isSubmitting}
              onChange={(e) => {
                setCatatan(e.target.value);
                setErrorMsg(null);
              }}
              placeholder="Contoh: Nota PLN prabayar / 2 pak plastik"
              className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
            />
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-xs font-medium text-red-600"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[40px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[40px] whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400"
            >
              {isSubmitting
                ? 'Menyimpan...'
                : isEditMode
                  ? 'Simpan Perubahan'
                  : 'Simpan Biaya'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
