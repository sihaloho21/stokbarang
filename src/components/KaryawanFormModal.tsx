import { AlertCircle, Plus, UserPlus, X } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { formatRupiah } from '../types/inventory';
import {
  BONUS_KATEGORI_MAX_LENGTH,
  BonusRincianItem,
  DEFAULT_BONUS_KATEGORI,
  KARYAWAN_CATATAN_MAX_LENGTH,
  KARYAWAN_JABATAN_MAX_LENGTH,
  KARYAWAN_NAMA_MAX_LENGTH,
  KARYAWAN_NOHP_MAX_LENGTH,
  KaryawanInput,
  KaryawanItem,
  PAYROLL_BONUS_MAX,
  PAYROLL_GAJI_MAX,
  cleanSingleLine,
  encodeKaryawanRecordPayloads,
} from '../types/payroll';

interface KaryawanFormModalProps {
  isOpen: boolean;
  editingKaryawan: KaryawanItem | null;
  availableBonusKategori?: string[];
  isSubmitting?: boolean;
  onClose: () => void;
  onSave: (input: KaryawanInput, editingId?: string) => Promise<boolean> | void;
  onCreateBonusKategori?: (nama: string) => Promise<boolean>;
}

const JABATAN_PRESETS = ['Kasir', 'Penjaga Toko', 'Gudang', 'Admin', 'Kurir'];

function parseNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return NaN;
  const num = Number(trimmed);
  return Number.isInteger(num) ? num : NaN;
}

function parseOptionalInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (!/^\d+$/.test(trimmed)) return NaN;
  const num = Number(trimmed);
  return Number.isInteger(num) ? num : NaN;
}

function buildBonusMap(items: BonusRincianItem[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const item of items) {
    if (item.jumlah > 0) {
      map[item.kategori.toLowerCase()] = String(Math.round(item.jumlah));
    }
  }
  return map;
}

export function KaryawanFormModal({
  isOpen,
  editingKaryawan,
  availableBonusKategori = [...DEFAULT_BONUS_KATEGORI],
  isSubmitting = false,
  onClose,
  onSave,
  onCreateBonusKategori,
}: KaryawanFormModalProps) {
  const [nama, setNama] = useState('');
  const [jabatan, setJabatan] = useState('');
  const [gajiPokokRaw, setGajiPokokRaw] = useState('');
  const [bonusAmounts, setBonusAmounts] = useState<Record<string, string>>({});
  const [showNewKategori, setShowNewKategori] = useState(false);
  const [newKategoriName, setNewKategoriName] = useState('');
  const [localAddedCategories, setLocalAddedCategories] = useState<string[]>([]);
  const [isCreatingKategori, setIsCreatingKategori] = useState(false);
  const [noHp, setNoHp] = useState('');
  const [catatan, setCatatan] = useState('');
  const [aktif, setAktif] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const namaInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (editingKaryawan) {
      setNama(editingKaryawan.nama);
      setJabatan(editingKaryawan.jabatan);
      setGajiPokokRaw(String(Math.round(editingKaryawan.gajiPokok)));
      setBonusAmounts(buildBonusMap(editingKaryawan.bonusRincianDefault));
      setNoHp(editingKaryawan.noHp);
      setCatatan(editingKaryawan.catatan);
      setAktif(editingKaryawan.aktif);
    } else {
      setNama('');
      setJabatan('Kasir');
      setGajiPokokRaw('');
      setBonusAmounts({});
      setNoHp('');
      setCatatan('');
      setAktif(true);
    }
    setShowNewKategori(false);
    setNewKategoriName('');
    setLocalAddedCategories([]);
    setErrorMsg(null);
    const timer = window.setTimeout(() => {
      namaInputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [isOpen, editingKaryawan]);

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

  const categoryRows = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const push = (kat: string) => {
      const clean = cleanSingleLine(kat);
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    for (const kat of availableBonusKategori) push(kat);
    for (const kat of localAddedCategories) push(kat);
    if (editingKaryawan) {
      for (const item of editingKaryawan.bonusRincianDefault) push(item.kategori);
    }
    return list;
  }, [availableBonusKategori, localAddedCategories, editingKaryawan]);

  if (!isOpen) return null;

  const isEditMode = Boolean(editingKaryawan);
  const parsedGaji = parseNonNegativeInt(gajiPokokRaw);

  let totalBonusValid = true;
  let totalBonus = 0;
  for (const kat of categoryRows) {
    const val = parseOptionalInt(bonusAmounts[kat.toLowerCase()] ?? '');
    if (val === null || !Number.isInteger(val) || val < 0) {
      totalBonusValid = false;
    } else {
      totalBonus += val;
    }
  }

  const totalEstimasi =
    parsedGaji !== null &&
    Number.isInteger(parsedGaji) &&
    parsedGaji >= 0 &&
    totalBonusValid
      ? parsedGaji + totalBonus
      : null;

  async function handleAddCustomKategori() {
    const clean = cleanSingleLine(newKategoriName).slice(0, BONUS_KATEGORI_MAX_LENGTH);
    if (!clean) {
      setErrorMsg('Isi nama kategori bonus terlebih dahulu.');
      return;
    }
    const exists = categoryRows.some((item) => item.toLowerCase() === clean.toLowerCase());
    if (exists) {
      setNewKategoriName('');
      setShowNewKategori(false);
      setErrorMsg(null);
      return;
    }
    if (onCreateBonusKategori) {
      setIsCreatingKategori(true);
      const ok = await onCreateBonusKategori(clean);
      setIsCreatingKategori(false);
      if (!ok) return;
    }
    setLocalAddedCategories((prev) => [...prev, clean]);
    setNewKategoriName('');
    setShowNewKategori(false);
    setErrorMsg(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const cleanNama = cleanSingleLine(nama);
    if (!cleanNama) {
      setErrorMsg('Nama karyawan wajib diisi.');
      return;
    }

    const cleanJabatan = cleanSingleLine(jabatan);
    if (!cleanJabatan) {
      setErrorMsg('Jabatan atau posisi kerja wajib diisi.');
      return;
    }

    if (
      parsedGaji === null ||
      !Number.isInteger(parsedGaji) ||
      parsedGaji < 0 ||
      parsedGaji > PAYROLL_GAJI_MAX
    ) {
      setErrorMsg('Gaji pokok harus berupa bilangan bulat yang valid.');
      return;
    }

    const rincian: BonusRincianItem[] = [];
    for (const kat of categoryRows) {
      const raw = bonusAmounts[kat.toLowerCase()] ?? '';
      const parsed = parseOptionalInt(raw);
      if (parsed === null || !Number.isInteger(parsed) || parsed < 0) {
        setErrorMsg(`Nominal bonus "${kat}" harus berupa angka bulat yang valid.`);
        return;
      }
      if (parsed > 0) {
        rincian.push({ kategori: kat, jumlah: parsed });
      }
    }

    const sumBonus = rincian.reduce((acc, item) => acc + item.jumlah, 0);
    if (sumBonus > PAYROLL_BONUS_MAX) {
      setErrorMsg('Total bonus tetap melebihi batas maksimum.');
      return;
    }

    const input: KaryawanInput = {
      nama: cleanNama,
      jabatan: cleanJabatan,
      gajiPokok: parsedGaji,
      bonusRincianDefault: rincian,
      noHp: cleanSingleLine(noHp),
      catatan: cleanSingleLine(catatan),
      aktif,
    };

    if (encodeKaryawanRecordPayloads(editingKaryawan?.id ?? 'emp-sample', input).baseTooLong) {
      setErrorMsg('Data karyawan terlalu panjang. Singkatkan catatan atau nama.');
      return;
    }

    setErrorMsg(null);
    await onSave(input, editingKaryawan?.id);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="karyawan-modal-title"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="karyawan-modal-title" className="text-base font-semibold text-slate-900">
                {isEditMode ? 'Edit Data Karyawan' : 'Tambah Karyawan Baru'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Atur gaji pokok dan bonus tetap per kategori untuk mempermudah penggajian bulanan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup formulir karyawan"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4 px-6 py-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="karyawan-nama"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Nama Karyawan <span className="text-red-600">*</span>
              </label>
              <input
                ref={namaInputRef}
                id="karyawan-nama"
                type="text"
                maxLength={KARYAWAN_NAMA_MAX_LENGTH}
                value={nama}
                disabled={isSubmitting}
                onChange={(e) => {
                  setNama(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="Contoh: Budi Santoso"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label
                htmlFor="karyawan-gaji"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Gaji Pokok / Bulan (Rp) <span className="text-red-600">*</span>
              </label>
              <input
                id="karyawan-gaji"
                type="text"
                inputMode="numeric"
                value={gajiPokokRaw}
                disabled={isSubmitting}
                onChange={(e) => {
                  setGajiPokokRaw(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="Contoh: 2500000"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="karyawan-jabatan"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Jabatan / Posisi <span className="text-red-600">*</span>
            </label>
            <input
              id="karyawan-jabatan"
              type="text"
              maxLength={KARYAWAN_JABATAN_MAX_LENGTH}
              value={jabatan}
              disabled={isSubmitting}
              onChange={(e) => {
                setJabatan(e.target.value);
                setErrorMsg(null);
              }}
              placeholder="Contoh: Kasir"
              className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {JABATAN_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setJabatan(preset);
                    setErrorMsg(null);
                  }}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    jabatan.trim().toLowerCase() === preset.toLowerCase()
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Bonus Tetap per Kategori (Opsional) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-sm font-medium text-slate-700">
                  Bonus Tetap per Kategori{' '}
                  <span className="text-xs font-normal text-slate-400">(opsional)</span>
                </span>
                <p className="text-[11px] text-slate-500">
                  Isi nominal Rp pada kategori yang diberikan saja; kolom lain boleh dikosongkan.
                </p>
              </div>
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
                  maxLength={BONUS_KATEGORI_MAX_LENGTH}
                  value={newKategoriName}
                  disabled={isSubmitting || isCreatingKategori}
                  onChange={(e) => {
                    setNewKategoriName(e.target.value);
                    setErrorMsg(null);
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
                  {isCreatingKategori ? 'Menyimpan...' : 'Tambah'}
                </button>
              </div>
            )}

            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {categoryRows.map((kat, index) => {
                const key = kat.toLowerCase();
                const inputId = `karyawan-bonus-item-${index}`;
                return (
                  <div
                    key={kat}
                    className="flex items-center justify-between gap-3 px-3.5 py-2"
                  >
                    <label
                      htmlFor={inputId}
                      className="text-xs font-medium text-slate-700"
                    >
                      {kat}
                    </label>
                    <div className="relative w-36 shrink-0 sm:w-44">
                      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-xs text-slate-400">
                        Rp
                      </span>
                      <input
                        id={inputId}
                        type="text"
                        inputMode="numeric"
                        value={bonusAmounts[key] ?? ''}
                        disabled={isSubmitting}
                        onChange={(e) => {
                          setBonusAmounts((prev) => ({ ...prev, [key]: e.target.value }));
                          setErrorMsg(null);
                        }}
                        placeholder="0"
                        className="min-h-[36px] w-full rounded-lg border border-slate-200 bg-white pr-3 pl-8 text-right font-mono text-xs text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                      />
                    </div>
                  </div>
                );
              })}
              <div className="flex items-center justify-between bg-slate-50/70 px-3.5 py-2 text-xs">
                <span className="font-medium text-slate-600">Total Bonus Tetap / Bulan</span>
                <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                  {totalBonusValid ? formatRupiah(totalBonus) : 'Rp 0'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="text-slate-600">Estimasi Gaji + Bonus Tetap / Bulan</span>
            <span className="font-mono text-sm font-semibold text-emerald-700 tabular-nums">
              {totalEstimasi !== null ? formatRupiah(totalEstimasi) : 'Rp 0'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="karyawan-nohp"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                No. HP / WhatsApp{' '}
                <span className="text-xs font-normal text-slate-400">(opsional)</span>
              </label>
              <input
                id="karyawan-nohp"
                type="text"
                maxLength={KARYAWAN_NOHP_MAX_LENGTH}
                value={noHp}
                disabled={isSubmitting}
                onChange={(e) => setNoHp(e.target.value)}
                placeholder="Contoh: 08123456789"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label
                htmlFor="karyawan-catatan"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Catatan{' '}
                <span className="text-xs font-normal text-slate-400">(opsional)</span>
              </label>
              <input
                id="karyawan-catatan"
                type="text"
                maxLength={KARYAWAN_CATATAN_MAX_LENGTH}
                value={catatan}
                disabled={isSubmitting}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Misal: Shift pagi"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={aktif}
              disabled={isSubmitting}
              onChange={(e) => setAktif(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-emerald-600"
            />
            <span>Karyawan berstatus aktif (ikut dalam pembuatan gaji bulanan)</span>
          </label>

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
                  : 'Simpan Karyawan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
