import { AlertCircle, Banknote, Plus, X } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { formatRupiah, getTodayInputDateString } from '../types/inventory';
import {
  BONUS_KATEGORI_MAX_LENGTH,
  BonusRincianItem,
  DEFAULT_BONUS_KATEGORI,
  KaryawanItem,
  PAYROLL_BONUS_MAX,
  PAYROLL_GAJI_MAX,
  PENGGAJIAN_CATATAN_MAX_LENGTH,
  PENGGAJIAN_JABATAN_MAX_LENGTH,
  PENGGAJIAN_NAMA_MAX_LENGTH,
  PenggajianInput,
  PenggajianItem,
  PenggajianStatus,
  cleanSingleLine,
  encodePenggajianRecordPayloads,
  getCurrentMonthKey,
} from '../types/payroll';

interface PenggajianFormModalProps {
  isOpen: boolean;
  editingRecord: PenggajianItem | null;
  preselectedKaryawan: KaryawanItem | null;
  defaultPeriode: string;
  karyawanList: KaryawanItem[];
  availableBonusKategori?: string[];
  isSubmitting?: boolean;
  onClose: () => void;
  onSave: (input: PenggajianInput, editingId?: string) => Promise<boolean> | void;
  onCreateBonusKategori?: (nama: string) => Promise<boolean>;
}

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

export function PenggajianFormModal({
  isOpen,
  editingRecord,
  preselectedKaryawan,
  defaultPeriode,
  karyawanList,
  availableBonusKategori = [...DEFAULT_BONUS_KATEGORI],
  isSubmitting = false,
  onClose,
  onSave,
  onCreateBonusKategori,
}: PenggajianFormModalProps) {
  const [karyawanId, setKaryawanId] = useState('');
  const [namaKaryawan, setNamaKaryawan] = useState('');
  const [jabatan, setJabatan] = useState('');
  const [periode, setPeriode] = useState(defaultPeriode || getCurrentMonthKey());
  const [gajiPokokRaw, setGajiPokokRaw] = useState('');
  const [bonusAmounts, setBonusAmounts] = useState<Record<string, string>>({});
  const [showNewKategori, setShowNewKategori] = useState(false);
  const [newKategoriName, setNewKategoriName] = useState('');
  const [localAddedCategories, setLocalAddedCategories] = useState<string[]>([]);
  const [isCreatingKategori, setIsCreatingKategori] = useState(false);
  const [potonganRaw, setPotonganRaw] = useState('0');
  const [status, setStatus] = useState<PenggajianStatus>('belum_dibayar');
  const [tanggalBayar, setTanggalBayar] = useState(getTodayInputDateString());
  const [catatan, setCatatan] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const karyawanListRef = useRef(karyawanList);
  karyawanListRef.current = karyawanList;

  useEffect(() => {
    if (!isOpen) return;
    if (editingRecord) {
      setKaryawanId(editingRecord.karyawanId);
      setNamaKaryawan(editingRecord.namaKaryawan);
      setJabatan(editingRecord.jabatan);
      setPeriode(editingRecord.periode);
      setGajiPokokRaw(String(Math.round(editingRecord.gajiPokok)));
      setBonusAmounts(buildBonusMap(editingRecord.bonusRincian));
      setPotonganRaw(String(Math.round(editingRecord.potongan)));
      setStatus(editingRecord.status);
      setTanggalBayar(editingRecord.tanggalBayar || getTodayInputDateString());
      setCatatan(editingRecord.catatan);
    } else if (preselectedKaryawan) {
      setKaryawanId(preselectedKaryawan.id);
      setNamaKaryawan(preselectedKaryawan.nama);
      setJabatan(preselectedKaryawan.jabatan);
      setPeriode(defaultPeriode || getCurrentMonthKey());
      setGajiPokokRaw(String(Math.round(preselectedKaryawan.gajiPokok)));
      setBonusAmounts(buildBonusMap(preselectedKaryawan.bonusRincianDefault));
      setPotonganRaw('0');
      setStatus('belum_dibayar');
      setTanggalBayar(getTodayInputDateString());
      setCatatan('');
    } else {
      const currentList = karyawanListRef.current;
      const firstActive = currentList.find((k) => k.aktif) ?? currentList[0] ?? null;
      if (firstActive) {
        setKaryawanId(firstActive.id);
        setNamaKaryawan(firstActive.nama);
        setJabatan(firstActive.jabatan);
        setGajiPokokRaw(String(Math.round(firstActive.gajiPokok)));
        setBonusAmounts(buildBonusMap(firstActive.bonusRincianDefault));
      } else {
        setKaryawanId('');
        setNamaKaryawan('');
        setJabatan('');
        setGajiPokokRaw('');
        setBonusAmounts({});
      }
      setPeriode(defaultPeriode || getCurrentMonthKey());
      setPotonganRaw('0');
      setStatus('belum_dibayar');
      setTanggalBayar(getTodayInputDateString());
      setCatatan('');
    }
    setShowNewKategori(false);
    setNewKategoriName('');
    setLocalAddedCategories([]);
    setErrorMsg(null);
  }, [isOpen, editingRecord, preselectedKaryawan, defaultPeriode]);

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

  const karyawanMap = useMemo(
    () => new Map(karyawanList.map((k) => [k.id, k])),
    [karyawanList]
  );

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
    if (editingRecord) {
      for (const item of editingRecord.bonusRincian) push(item.kategori);
    }
    if (preselectedKaryawan) {
      for (const item of preselectedKaryawan.bonusRincianDefault) push(item.kategori);
    }
    return list;
  }, [availableBonusKategori, localAddedCategories, editingRecord, preselectedKaryawan]);

  if (!isOpen) return null;

  const isEditMode = Boolean(editingRecord);
  const parsedGaji = parseNonNegativeInt(gajiPokokRaw);
  const parsedPotongan = parseOptionalInt(potonganRaw);

  let totalBonusValid = true;
  let totalBonus = 0;
  let filledKategoriCount = 0;
  for (const kat of categoryRows) {
    const val = parseOptionalInt(bonusAmounts[kat.toLowerCase()] ?? '');
    if (val === null || !Number.isInteger(val) || val < 0) {
      totalBonusValid = false;
    } else {
      totalBonus += val;
      if (val > 0) filledKategoriCount += 1;
    }
  }

  const isCalculationReady =
    parsedGaji !== null &&
    Number.isInteger(parsedGaji) &&
    parsedGaji >= 0 &&
    totalBonusValid &&
    parsedPotongan !== null &&
    Number.isInteger(parsedPotongan) &&
    parsedPotongan >= 0;

  const totalDiterima = isCalculationReady
    ? Math.max(0, parsedGaji + totalBonus - parsedPotongan)
    : null;

  function handleSelectKaryawan(nextId: string) {
    setKaryawanId(nextId);
    setErrorMsg(null);
    if (!nextId) {
      setNamaKaryawan('');
      setJabatan('');
      setGajiPokokRaw('');
      setBonusAmounts({});
      return;
    }
    const found = karyawanMap.get(nextId);
    if (found) {
      setNamaKaryawan(found.nama);
      setJabatan(found.jabatan);
      setGajiPokokRaw(String(Math.round(found.gajiPokok)));
      setBonusAmounts(buildBonusMap(found.bonusRincianDefault));
    }
  }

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

    const cleanNama = cleanSingleLine(namaKaryawan);
    if (!cleanNama) {
      setErrorMsg('Pilih atau isi nama karyawan terlebih dahulu.');
      return;
    }

    const cleanJabatan = cleanSingleLine(jabatan) || 'Karyawan';
    if (!/^\d{4}-\d{2}$/.test(periode.trim())) {
      setErrorMsg('Pilih periode bulan penggajian yang valid.');
      return;
    }

    if (
      parsedGaji === null ||
      !Number.isInteger(parsedGaji) ||
      parsedGaji < 0 ||
      parsedGaji > PAYROLL_GAJI_MAX
    ) {
      setErrorMsg('Nominal gaji pokok harus berupa bilangan bulat yang valid.');
      return;
    }

    const bonusRincian: BonusRincianItem[] = [];
    for (const kat of categoryRows) {
      const raw = bonusAmounts[kat.toLowerCase()] ?? '';
      const parsed = parseOptionalInt(raw);
      if (parsed === null || !Number.isInteger(parsed) || parsed < 0) {
        setErrorMsg(`Nominal bonus "${kat}" harus berupa bilangan bulat yang valid.`);
        return;
      }
      if (parsed > 0) {
        bonusRincian.push({ kategori: kat, jumlah: parsed });
      }
    }

    const sumBonus = bonusRincian.reduce((acc, item) => acc + item.jumlah, 0);
    if (sumBonus > PAYROLL_BONUS_MAX) {
      setErrorMsg('Total bonus melebihi batas maksimum.');
      return;
    }

    if (
      parsedPotongan === null ||
      !Number.isInteger(parsedPotongan) ||
      parsedPotongan < 0
    ) {
      setErrorMsg('Nominal potongan harus berupa bilangan bulat yang valid.');
      return;
    }

    if (parsedPotongan > parsedGaji + sumBonus) {
      setErrorMsg('Potongan tidak boleh melebihi jumlah gaji pokok dan total bonus.');
      return;
    }

    if (status === 'dibayar' && !/^\d{4}-\d{2}-\d{2}$/.test(tanggalBayar.trim())) {
      setErrorMsg('Isi tanggal pembayaran gaji.');
      return;
    }

    const input: PenggajianInput = {
      karyawanId: karyawanId || 'manual',
      namaKaryawan: cleanNama.slice(0, PENGGAJIAN_NAMA_MAX_LENGTH),
      jabatan: cleanJabatan.slice(0, PENGGAJIAN_JABATAN_MAX_LENGTH),
      periode: periode.trim(),
      gajiPokok: parsedGaji,
      bonusRincian,
      potongan: parsedPotongan,
      status,
      tanggalBayar: status === 'dibayar' ? tanggalBayar.trim() : '',
      catatan: cleanSingleLine(catatan).slice(0, PENGGAJIAN_CATATAN_MAX_LENGTH),
    };

    if (encodePenggajianRecordPayloads(editingRecord?.id ?? 'pay-sample', input).baseTooLong) {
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
      aria-labelledby="penggajian-modal-title"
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
              <Banknote className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="penggajian-modal-title" className="text-base font-semibold text-slate-900">
                {isEditMode ? 'Edit Gaji & Bonus' : 'Catat Gaji & Bonus Karyawan'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Isi gaji pokok serta nominal bonus (Rp) pada satu atau beberapa kategori yang diberikan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup formulir penggajian"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4 px-6 py-5">
          {!isEditMode && karyawanList.length > 0 && (
            <div>
              <label
                htmlFor="payroll-karyawan-select"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Pilih Karyawan
              </label>
              <select
                id="payroll-karyawan-select"
                value={karyawanId}
                disabled={isSubmitting}
                onChange={(e) => handleSelectKaryawan(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              >
                <option value="">-- Input nama manual --</option>
                {karyawanList.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.nama} — {emp.jabatan}
                    {!emp.aktif ? ' (Nonaktif)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="payroll-nama"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Nama Karyawan <span className="text-red-600">*</span>
              </label>
              <input
                id="payroll-nama"
                type="text"
                maxLength={PENGGAJIAN_NAMA_MAX_LENGTH}
                value={namaKaryawan}
                disabled={isSubmitting || Boolean(!isEditMode && karyawanId)}
                onChange={(e) => {
                  setNamaKaryawan(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="Nama lengkap karyawan"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>

            <div>
              <label
                htmlFor="payroll-jabatan"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Jabatan
              </label>
              <input
                id="payroll-jabatan"
                type="text"
                maxLength={PENGGAJIAN_JABATAN_MAX_LENGTH}
                value={jabatan}
                disabled={isSubmitting || Boolean(!isEditMode && karyawanId)}
                onChange={(e) => setJabatan(e.target.value)}
                placeholder="Contoh: Kasir"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="payroll-periode"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Periode Bulan <span className="text-red-600">*</span>
              </label>
              <input
                id="payroll-periode"
                type="month"
                value={periode}
                disabled={isSubmitting}
                onChange={(e) => {
                  setPeriode(e.target.value);
                  setErrorMsg(null);
                }}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label
                htmlFor="payroll-gaji"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Gaji Pokok (Rp) <span className="text-red-600">*</span>
              </label>
              <input
                id="payroll-gaji"
                type="text"
                inputMode="numeric"
                value={gajiPokokRaw}
                disabled={isSubmitting}
                onChange={(e) => {
                  setGajiPokokRaw(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="0"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label
                htmlFor="payroll-potongan"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Potongan / Kasbon (Rp)
              </label>
              <input
                id="payroll-potongan"
                type="text"
                inputMode="numeric"
                value={potonganRaw}
                disabled={isSubmitting}
                onChange={(e) => {
                  setPotonganRaw(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="0"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              />
            </div>
          </div>

          {/* Input Nominal Bonus per Kategori */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-sm font-medium text-slate-700">
                  Bonus per Kategori{' '}
                  <span className="text-xs font-normal text-slate-400">
                    (opsional, bisa lebih dari satu)
                  </span>
                </span>
                <p className="text-[11px] text-slate-500">
                  Isi nominal Rp hanya pada kategori yang diberikan. Kategori lain boleh dikosongkan.
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowNewKategori((prev) => !prev)}
                className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-emerald-700 hover:text-emerald-800"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>{showNewKategori ? 'Tutup' : 'Buat Kategori Baru'}</span>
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
                  placeholder="Contoh: Bonus Lebaran / Pengiriman"
                  className="min-h-[36px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={isSubmitting || isCreatingKategori}
                  onClick={() => void handleAddCustomKategori()}
                  className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:bg-emerald-400"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isCreatingKategori ? 'Menyimpan...' : 'Simpan Kategori'}</span>
                </button>
              </div>
            )}

            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              <div className="flex items-center justify-between bg-slate-50/70 px-3.5 py-2 text-[11px] font-medium text-slate-600">
                <span>Kategori Bonus</span>
                <span>Nominal Diberikan (Rp)</span>
              </div>
              {categoryRows.map((kat, index) => {
                const key = kat.toLowerCase();
                const inputId = `payroll-bonus-item-${index}`;
                return (
                  <div
                    key={kat}
                    className="flex items-center justify-between gap-3 px-3.5 py-2"
                  >
                    <label
                      htmlFor={inputId}
                      className="text-xs font-medium text-slate-800"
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
              <div className="flex items-center justify-between bg-slate-50/70 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="font-medium text-slate-700">
                    Total Bonus ({filledKategoriCount} kategori)
                  </span>
                  {totalBonus > 0 && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => setBonusAmounts({})}
                      className="text-[11px] font-medium text-slate-500 underline hover:text-slate-800"
                    >
                      Kosongkan
                    </button>
                  )}
                </div>
                <span className="font-mono text-sm font-semibold text-emerald-700 tabular-nums">
                  {totalBonusValid ? `+${formatRupiah(totalBonus)}` : 'Rp 0'}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-emerald-900">
                Total Diterima (Gaji + Total Bonus − Potongan)
              </span>
              <span className="font-mono text-base font-bold text-emerald-700 tabular-nums">
                {totalDiterima !== null ? formatRupiah(totalDiterima) : 'Rp 0'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="payroll-status"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Status Pembayaran
              </label>
              <select
                id="payroll-status"
                value={status}
                disabled={isSubmitting}
                onChange={(e) => setStatus(e.target.value as PenggajianStatus)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
              >
                <option value="belum_dibayar">Belum Dibayar</option>
                <option value="dibayar">Sudah Dibayar</option>
              </select>
            </div>

            {status === 'dibayar' && (
              <div>
                <label
                  htmlFor="payroll-tanggal"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Tanggal Bayar <span className="text-red-600">*</span>
                </label>
                <input
                  id="payroll-tanggal"
                  type="date"
                  value={tanggalBayar}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setTanggalBayar(e.target.value);
                    setErrorMsg(null);
                  }}
                  className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                />
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="payroll-catatan"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Catatan Tambahan{' '}
              <span className="text-xs font-normal text-slate-400">(opsional)</span>
            </label>
            <input
              id="payroll-catatan"
              type="text"
              maxLength={PENGGAJIAN_CATATAN_MAX_LENGTH}
              value={catatan}
              disabled={isSubmitting}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Misal: Transfer BCA / Lunas"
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
                  : 'Simpan Gaji & Bonus'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
