import { AlertCircle, Lock, Plus, Tag, Trash2, X } from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_OPERASIONAL_KATEGORI,
  OPERASIONAL_KATEGORI_MAX_LENGTH,
  OperasionalKategoriItem,
} from '../types/operasional';
import { cleanSingleLine } from '../types/payroll';

interface OperasionalKategoriModalProps {
  isOpen: boolean;
  customKategori: OperasionalKategoriItem[];
  isSubmitting?: boolean;
  onClose: () => void;
  onCreateKategori: (nama: string) => Promise<boolean>;
  onDeleteKategori: (id: string) => Promise<boolean>;
}

export function OperasionalKategoriModal({
  isOpen,
  customKategori,
  isSubmitting = false,
  onClose,
  onCreateKategori,
  onDeleteKategori,
}: OperasionalKategoriModalProps) {
  const [namaBaru, setNamaBaru] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNamaBaru('');
    setErrorMsg(null);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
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

  if (!isOpen) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const cleanNama = cleanSingleLine(namaBaru);
    if (!cleanNama) {
      setErrorMsg('Nama kategori biaya wajib diisi.');
      return;
    }

    const existsInDefault = DEFAULT_OPERASIONAL_KATEGORI.some(
      (item) => item.toLowerCase() === cleanNama.toLowerCase()
    );
    const existsInCustom = customKategori.some(
      (item) => item.nama.toLowerCase() === cleanNama.toLowerCase()
    );
    if (existsInDefault || existsInCustom) {
      setErrorMsg(`Kategori "${cleanNama}" sudah tersedia.`);
      return;
    }

    setErrorMsg(null);
    const ok = await onCreateKategori(cleanNama);
    if (ok) {
      setNamaBaru('');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="operasional-kategori-modal-title"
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
              <Tag className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="operasional-kategori-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                Kategori Biaya Operasional
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Gunakan kategori standar atau tambahkan kategori pengeluaran khusus toko Anda.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup kelola kategori biaya"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-2.5">
            <label
              htmlFor="operasional-kategori-baru-input"
              className="block text-sm font-medium text-slate-700"
            >
              Buat Kategori Biaya Baru
            </label>
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                id="operasional-kategori-baru-input"
                type="text"
                maxLength={OPERASIONAL_KATEGORI_MAX_LENGTH}
                value={namaBaru}
                disabled={isSubmitting}
                onChange={(e) => {
                  setNamaBaru(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="Misal: Pajak / Iuran Keamanan"
                className="min-h-[40px] flex-1 rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              />
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isSubmitting ? 'Menyimpan...' : 'Tambah'}</span>
              </button>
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
          </form>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <h3 className="text-xs font-semibold text-slate-700">
              Kategori Bawaan ({DEFAULT_OPERASIONAL_KATEGORI.length})
            </h3>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {DEFAULT_OPERASIONAL_KATEGORI.map((nama, index) => (
                <li
                  key={nama}
                  className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                >
                  <span className="font-medium text-slate-900">
                    {index + 1}. {nama}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>Bawaan</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">
              Kategori Buatan Sendiri ({customKategori.length})
            </h3>
            {customKategori.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-center text-xs text-slate-500">
                Belum ada kategori biaya tambahan. Ketik nama kategori di atas untuk membuatnya.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {customKategori.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                  >
                    <span className="font-medium text-slate-900">{item.nama}</span>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void onDeleteKategori(item.id)}
                      aria-label={`Hapus kategori ${item.nama}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="min-h-[40px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
