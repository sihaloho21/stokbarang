import {
  AlertTriangle,
  Banknote,
  CalendarPlus,
  CheckCircle2,
  FileText,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatAngka, formatRupiah } from '../types/inventory';
import {
  BonusKategoriItem,
  KaryawanInput,
  KaryawanItem,
  PenggajianInput,
  PenggajianItem,
  PenggajianStatus,
  collectAvailableBonusKategori,
  formatPeriodeBulan,
  formatTanggalSingkat,
  getCurrentMonthKey,
  hitungRingkasanPenggajian,
} from '../types/payroll';
import { BonusKategoriModal } from './BonusKategoriModal';
import { KaryawanFormModal } from './KaryawanFormModal';
import { PenggajianFormModal } from './PenggajianFormModal';
import { SlipGajiModal } from './SlipGajiModal';

interface PenggajianViewProps {
  karyawan: KaryawanItem[];
  penggajian: PenggajianItem[];
  bonusKategori: BonusKategoriItem[];
  isSubmitting: boolean;
  onSaveKaryawan: (
    input: KaryawanInput,
    editingId?: string,
    existingExtIds?: string[]
  ) => Promise<boolean>;
  onDeleteKaryawan: (id: string, existingExtIds?: string[]) => Promise<boolean>;
  onSavePenggajian: (
    input: PenggajianInput,
    editingId?: string,
    existingExtIds?: string[]
  ) => Promise<boolean>;
  onGenerateBatchPeriode: (entries: PenggajianInput[]) => Promise<boolean>;
  onMarkPaid: (record: PenggajianItem) => Promise<boolean>;
  onDeletePenggajian: (id: string, existingExtIds?: string[]) => Promise<boolean>;
  onCreateBonusKategori: (nama: string) => Promise<boolean>;
  onDeleteBonusKategori: (id: string) => Promise<boolean>;
}

type PayrollTab = 'penggajian' | 'karyawan';
type StatusFilter = 'semua' | PenggajianStatus;

type DeletingTarget =
  | { kind: 'karyawan'; item: KaryawanItem }
  | { kind: 'penggajian'; item: PenggajianItem };

const TANPA_KATEGORI_FILTER = '__tanpa_kategori__';

export function PenggajianView({
  karyawan,
  penggajian,
  bonusKategori,
  isSubmitting,
  onSaveKaryawan,
  onDeleteKaryawan,
  onSavePenggajian,
  onGenerateBatchPeriode,
  onMarkPaid,
  onDeletePenggajian,
  onCreateBonusKategori,
  onDeleteBonusKategori,
}: PenggajianViewProps) {
  const currentMonth = getCurrentMonthKey();
  const [activeTab, setActiveTab] = useState<PayrollTab>('penggajian');
  const [selectedPeriode, setSelectedPeriode] = useState<string>(currentMonth);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('semua');
  const [kategoriFilter, setKategoriFilter] = useState<string>('semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [isKaryawanModalOpen, setIsKaryawanModalOpen] = useState(false);
  const [editingKaryawan, setEditingKaryawan] = useState<KaryawanItem | null>(null);

  const [isPenggajianModalOpen, setIsPenggajianModalOpen] = useState(false);
  const [editingPenggajian, setEditingPenggajian] = useState<PenggajianItem | null>(null);
  const [preselectedKaryawan, setPreselectedKaryawan] = useState<KaryawanItem | null>(null);

  const [isKategoriModalOpen, setIsKategoriModalOpen] = useState(false);
  const [slipRecord, setSlipRecord] = useState<PenggajianItem | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<DeletingTarget | null>(null);

  useEffect(() => {
    if (!deletingTarget) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSubmitting) {
        setDeletingTarget(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deletingTarget, isSubmitting]);

  const availablePeriods = useMemo(() => {
    const set = new Set<string>([currentMonth]);
    if (selectedPeriode !== 'semua' && /^\d{4}-\d{2}$/.test(selectedPeriode)) {
      set.add(selectedPeriode);
    }
    for (const rec of penggajian) {
      if (/^\d{4}-\d{2}$/.test(rec.periode)) {
        set.add(rec.periode);
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [penggajian, currentMonth, selectedPeriode]);

  const periodScopedRecords = useMemo(() => {
    if (selectedPeriode === 'semua') return penggajian;
    return penggajian.filter((rec) => rec.periode === selectedPeriode);
  }, [penggajian, selectedPeriode]);

  const ringkasan = useMemo(
    () => hitungRingkasanPenggajian(karyawan, periodScopedRecords),
    [karyawan, periodScopedRecords]
  );

  const availableBonusKategori = useMemo(
    () => collectAvailableBonusKategori(bonusKategori, penggajian, karyawan),
    [bonusKategori, penggajian, karyawan]
  );

  useEffect(() => {
    if (kategoriFilter === 'semua' || kategoriFilter === TANPA_KATEGORI_FILTER) {
      return;
    }
    const stillExists = availableBonusKategori.some(
      (kat) => kat.toLowerCase() === kategoriFilter.toLowerCase()
    );
    if (!stillExists) {
      setKategoriFilter('semua');
    }
  }, [availableBonusKategori, kategoriFilter]);

  const bonusByKategori = useMemo(() => {
    const canonicalByKey = new Map(
      availableBonusKategori.map((kat) => [kat.toLowerCase(), kat])
    );
    const map = new Map<string, { label: string; total: number; count: number }>();
    for (const rec of periodScopedRecords) {
      if (rec.bonusRincian.length > 0) {
        for (const item of rec.bonusRincian) {
          if (item.jumlah <= 0) continue;
          const key = item.kategori.toLowerCase();
          const canonicalLabel = canonicalByKey.get(key) ?? item.kategori;
          const existing = map.get(key) ?? { label: canonicalLabel, total: 0, count: 0 };
          map.set(key, {
            label: existing.label,
            total: existing.total + item.jumlah,
            count: existing.count + 1,
          });
        }
      } else if (rec.bonus > 0) {
        const rawLabel = rec.kategoriBonus || 'Tanpa Kategori';
        const key = rawLabel.toLowerCase();
        const canonicalLabel =
          rawLabel === 'Tanpa Kategori'
            ? rawLabel
            : canonicalByKey.get(key) ?? rawLabel;
        const existing = map.get(key) ?? { label: canonicalLabel, total: 0, count: 0 };
        map.set(key, {
          label: existing.label,
          total: existing.total + rec.bonus,
          count: existing.count + 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [periodScopedRecords, availableBonusKategori]);

  const filteredPenggajian = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return periodScopedRecords.filter((rec) => {
      if (statusFilter !== 'semua' && rec.status !== statusFilter) return false;
      if (kategoriFilter === TANPA_KATEGORI_FILTER) {
        if (rec.bonusRincian.length > 0 || rec.kategoriBonus) return false;
      } else if (kategoriFilter !== 'semua') {
        const katLower = kategoriFilter.toLowerCase();
        const hasInRincian = rec.bonusRincian.some(
          (item) => item.kategori.toLowerCase() === katLower && item.jumlah > 0
        );
        const matchesLegacy = rec.kategoriBonus.toLowerCase() === katLower;
        if (!hasInRincian && !matchesLegacy) return false;
      }
      if (!q) return true;
      const matchesRincian = rec.bonusRincian.some((item) =>
        item.kategori.toLowerCase().includes(q)
      );
      return (
        rec.namaKaryawan.toLowerCase().includes(q) ||
        rec.jabatan.toLowerCase().includes(q) ||
        rec.kategoriBonus.toLowerCase().includes(q) ||
        matchesRincian ||
        rec.catatan.toLowerCase().includes(q)
      );
    });
  }, [periodScopedRecords, statusFilter, kategoriFilter, searchQuery]);

  const filteredKaryawan = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return karyawan;
    return karyawan.filter(
      (emp) =>
        emp.nama.toLowerCase().includes(q) ||
        emp.jabatan.toLowerCase().includes(q) ||
        emp.noHp.toLowerCase().includes(q) ||
        emp.catatan.toLowerCase().includes(q)
    );
  }, [karyawan, searchQuery]);

  const targetBatchPeriode = selectedPeriode === 'semua' ? currentMonth : selectedPeriode;

  const missingActiveEmployees = useMemo(() => {
    const existingIds = new Set(
      penggajian
        .filter((rec) => rec.periode === targetBatchPeriode && rec.karyawanId)
        .map((rec) => rec.karyawanId)
    );
    const existingNames = new Set(
      penggajian
        .filter((rec) => rec.periode === targetBatchPeriode)
        .map((rec) => rec.namaKaryawan.trim().toLowerCase())
    );
    return karyawan.filter(
      (emp) =>
        emp.aktif &&
        !existingIds.has(emp.id) &&
        !existingNames.has(emp.nama.trim().toLowerCase())
    );
  }, [karyawan, penggajian, targetBatchPeriode]);

  function handleOpenAddKaryawan() {
    setEditingKaryawan(null);
    setIsKaryawanModalOpen(true);
  }

  function handleOpenEditKaryawan(emp: KaryawanItem) {
    setEditingKaryawan(emp);
    setIsKaryawanModalOpen(true);
  }

  function handleOpenAddPenggajian(presetEmployee: KaryawanItem | null = null) {
    setEditingPenggajian(null);
    setPreselectedKaryawan(presetEmployee);
    setIsPenggajianModalOpen(true);
  }

  function handleOpenEditPenggajian(record: PenggajianItem) {
    setEditingPenggajian(record);
    setPreselectedKaryawan(null);
    setIsPenggajianModalOpen(true);
  }

  async function handleSubmitKaryawan(input: KaryawanInput, editingId?: string) {
    const latestExtIds = editingId
      ? karyawan.find((emp) => emp.id === editingId)?.extIds ?? editingKaryawan?.extIds
      : undefined;
    const ok = await onSaveKaryawan(input, editingId, latestExtIds);
    if (ok) {
      setIsKaryawanModalOpen(false);
      setEditingKaryawan(null);
    }
    return ok;
  }

  async function handleSubmitPenggajian(input: PenggajianInput, editingId?: string) {
    const latestExtIds = editingId
      ? penggajian.find((rec) => rec.id === editingId)?.extIds ?? editingPenggajian?.extIds
      : undefined;
    const ok = await onSavePenggajian(input, editingId, latestExtIds);
    if (ok) {
      setIsPenggajianModalOpen(false);
      setEditingPenggajian(null);
      setPreselectedKaryawan(null);
    }
    return ok;
  }

  async function handleGenerateBatch() {
    if (missingActiveEmployees.length === 0 || isSubmitting) return;
    const entries: PenggajianInput[] = missingActiveEmployees.map((emp) => ({
      karyawanId: emp.id,
      namaKaryawan: emp.nama,
      jabatan: emp.jabatan,
      periode: targetBatchPeriode,
      gajiPokok: emp.gajiPokok,
      bonusRincian: emp.bonusRincianDefault,
      potongan: 0,
      status: 'belum_dibayar',
      tanggalBayar: '',
      catatan: emp.bonusDefault > 0 && emp.bonusRincianDefault.length === 0 ? 'Gaji & bonus tetap' : '',
    }));
    await onGenerateBatchPeriode(entries);
  }

  async function handleConfirmDelete() {
    if (!deletingTarget || isSubmitting) return;
    const ok =
      deletingTarget.kind === 'karyawan'
        ? await onDeleteKaryawan(
            deletingTarget.item.id,
            karyawan.find((emp) => emp.id === deletingTarget.item.id)?.extIds ??
              deletingTarget.item.extIds
          )
        : await onDeletePenggajian(
            deletingTarget.item.id,
            penggajian.find((rec) => rec.id === deletingTarget.item.id)?.extIds ??
              deletingTarget.item.extIds
          );
    if (ok) {
      setDeletingTarget(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Ringkasan KPI */}
      <section aria-labelledby="ringkasan-penggajian-heading">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="ringkasan-penggajian-heading" className="text-base font-semibold text-slate-900">
              Ringkasan Penggajian &amp; Bonus
            </h2>
            <p className="text-xs text-slate-500">
              {selectedPeriode === 'semua'
                ? 'Menampilkan akumulasi seluruh periode penggajian'
                : `Periode ${formatPeriodeBulan(selectedPeriode)}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="filter-periode-gaji" className="text-xs font-medium text-slate-600">
              Periode:
            </label>
            <select
              id="filter-periode-gaji"
              value={selectedPeriode}
              onChange={(e) => setSelectedPeriode(e.target.value)}
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
            >
              <option value="semua">Semua Periode</option>
              {availablePeriods.map((period) => (
                <option key={period} value={period}>
                  {formatPeriodeBulan(period)}
                </option>
              ))}
            </select>
            <input
              type="month"
              aria-label="Pilih bulan periode tertentu"
              value={selectedPeriode === 'semua' ? '' : selectedPeriode}
              onChange={(e) => {
                if (e.target.value) setSelectedPeriode(e.target.value);
              }}
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Karyawan Aktif</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatAngka(ringkasan.totalKaryawanAktif)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Dari{' '}
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatAngka(ringkasan.totalKaryawan)}
              </span>{' '}
              karyawan terdaftar
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Gaji Pokok</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(ringkasan.totalGajiPokok)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatAngka(ringkasan.jumlahSlip)}
              </span>{' '}
              slip gaji tercatat
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Bonus</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-emerald-700 tabular-nums">
              {formatRupiah(ringkasan.totalBonus)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatAngka(ringkasan.jumlahPenerimaBonus)}
              </span>{' '}
              slip mendapat bonus
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Pengeluaran Gaji</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(ringkasan.totalPengeluaranGaji)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Dibayar{' '}
              <span className="font-mono font-medium text-emerald-700 tabular-nums">
                {formatRupiah(ringkasan.totalSudahDibayar)}
              </span>
              <span aria-hidden="true"> · </span>
              Sisa{' '}
              <span className="font-mono font-medium text-amber-700 tabular-nums">
                {formatRupiah(ringkasan.totalBelumDibayar)}
              </span>
            </p>
          </div>
        </div>

        {bonusByKategori.length > 0 && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-700">Rincian Bonus per Kategori</p>
              <button
                type="button"
                onClick={() => setIsKategoriModalOpen(true)}
                className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
              >
                Kelola Kategori ({availableBonusKategori.length})
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600">
              {bonusByKategori.map((entry) => (
                <button
                  key={entry.label}
                  type="button"
                  onClick={() => {
                    setActiveTab('penggajian');
                    setKategoriFilter(
                      entry.label === 'Tanpa Kategori' ? TANPA_KATEGORI_FILTER : entry.label
                    );
                  }}
                  className="text-left transition-colors hover:text-slate-900"
                >
                  <span>{entry.label}: </span>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                    {formatRupiah(entry.total)}
                  </span>
                  <span className="text-slate-400"> ({entry.count})</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Panel Utama Penggajian & Daftar Karyawan */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="inline-flex items-center gap-1 self-start rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('penggajian')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'penggajian'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pembayaran Gaji &amp; Bonus ({periodScopedRecords.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('karyawan')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'karyawan'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Daftar Karyawan ({karyawan.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsKategoriModalOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Tag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kategori Bonus ({availableBonusKategori.length})</span>
            </button>
            {activeTab === 'penggajian' ? (
              <>
                {missingActiveEmployees.length > 0 && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleGenerateBatch()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Buat Gaji {formatPeriodeBulan(targetBatchPeriode)} ({missingActiveEmployees.length})
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleOpenAddPenggajian(null)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Catat Gaji / Bonus</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleOpenAddKaryawan}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tambah Karyawan</span>
              </button>
            )}
          </div>
        </div>

        {/* Bar Pencarian & Filter */}
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-sm">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'penggajian'
                  ? 'Cari nama, jabatan, kategori bonus, atau catatan...'
                  : 'Cari nama, jabatan, atau nomor HP...'
              }
              aria-label={
                activeTab === 'penggajian' ? 'Cari catatan penggajian' : 'Cari data karyawan'
              }
              className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-9 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian"
                className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {activeTab === 'penggajian' && (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2">
                <label htmlFor="filter-kategori-bonus" className="text-xs font-medium text-slate-600">
                  Kategori Bonus:
                </label>
                <select
                  id="filter-kategori-bonus"
                  value={kategoriFilter}
                  onChange={(e) => setKategoriFilter(e.target.value)}
                  className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                >
                  <option value="semua">Semua Kategori</option>
                  {availableBonusKategori.map((kat) => (
                    <option key={kat} value={kat}>
                      {kat}
                    </option>
                  ))}
                  <option value={TANPA_KATEGORI_FILTER}>Tanpa Kategori</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="filter-status-gaji" className="text-xs font-medium text-slate-600">
                  Status:
                </label>
                <select
                  id="filter-status-gaji"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                >
                  <option value="semua">Semua Status</option>
                  <option value="belum_dibayar">Belum Dibayar</option>
                  <option value="dibayar">Sudah Dibayar</option>
                </select>
              </div>
            </div>
          )}
        </div>

        {activeTab === 'penggajian' ? (
          filteredPenggajian.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-slate-900">
                {periodScopedRecords.length === 0
                  ? selectedPeriode === 'semua'
                    ? 'Belum ada catatan penggajian dan bonus'
                    : `Belum ada catatan gaji untuk ${formatPeriodeBulan(selectedPeriode)}`
                  : 'Tidak ada catatan gaji yang sesuai filter'}
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                {karyawan.length === 0
                  ? 'Tambahkan daftar karyawan terlebih dahulu agar gaji pokok dan bonus bulanan bisa dibuat otomatis, atau langsung catat slip gaji manual.'
                  : missingActiveEmployees.length > 0
                    ? `Ada ${missingActiveEmployees.length} karyawan aktif yang siap dibuatkan slip gaji untuk ${formatPeriodeBulan(targetBatchPeriode)}.`
                    : 'Gunakan tombol Catat Gaji / Bonus atau ubah filter periode untuk melihat data lainnya.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {karyawan.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('karyawan');
                      handleOpenAddKaryawan();
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Karyawan</span>
                  </button>
                )}
                {missingActiveEmployees.length > 0 && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleGenerateBatch()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Buat Gaji {formatPeriodeBulan(targetBatchPeriode)} ({missingActiveEmployees.length})
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleOpenAddPenggajian(null)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Catat Gaji / Bonus</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                    <th scope="col" className="px-5 py-3">
                      Karyawan
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Periode
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Gaji Pokok
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Bonus
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Potongan
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Total Diterima
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Status
                    </th>
                    <th scope="col" className="px-5 py-3 text-right">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPenggajian.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900">{rec.namaKaryawan}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {rec.jabatan || 'Karyawan'}
                          {rec.catatan && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>{rec.catatan}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-700">
                        {formatPeriodeBulan(rec.periode)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {formatRupiah(rec.gajiPokok)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {rec.bonus > 0 ? (
                          <div>
                            <span className="font-medium text-emerald-700">
                              +{formatRupiah(rec.bonus)}
                            </span>
                            {rec.bonusRincian.length > 0 ? (
                              <div className="mt-1 space-y-0.5 font-sans text-[11px] text-slate-500">
                                {rec.bonusRincian.map((item) => (
                                  <div key={item.kategori}>
                                    {item.kategori}:{' '}
                                    <span className="font-mono tabular-nums">
                                      {formatRupiah(item.jumlah)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              rec.kategoriBonus && (
                                <div className="mt-0.5 font-sans text-[11px] text-slate-500">
                                  {rec.kategoriBonus}
                                </div>
                              )
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">Rp 0</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {rec.potongan > 0 ? (
                          <span className="text-red-600">-{formatRupiah(rec.potongan)}</span>
                        ) : (
                          <span className="text-slate-400">Rp 0</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatRupiah(rec.totalGaji)}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {rec.status === 'dibayar' ? (
                          <div>
                            <span className="font-medium text-emerald-700">Sudah Dibayar</span>
                            {rec.tanggalBayar && (
                              <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                {formatTanggalSingkat(rec.tanggalBayar)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="font-medium text-amber-700">Belum Dibayar</span>
                        )}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {rec.status === 'belum_dibayar' && (
                            <button
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => void onMarkPaid(rec)}
                              className="inline-flex min-h-[32px] items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Bayar</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSlipRecord(rec)}
                            title="Lihat & salin slip gaji"
                            className="inline-flex min-h-[32px] items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Slip</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleOpenEditPenggajian(rec)}
                            aria-label={`Edit gaji ${rec.namaKaryawan}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => setDeletingTarget({ kind: 'penggajian', item: rec })}
                            aria-label={`Hapus gaji ${rec.namaKaryawan}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredKaryawan.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">
              {karyawan.length === 0
                ? 'Belum ada data karyawan terdaftar'
                : 'Tidak ada karyawan yang cocok dengan pencarian'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              Simpan nama, jabatan, gaji pokok, dan bonus tetap karyawan agar pencatatan gaji bulanan
              cukup dilakukan dalam satu klik.
            </p>
            {karyawan.length === 0 && (
              <div className="mt-5">
                <button
                  type="button"
                  onClick={handleOpenAddKaryawan}
                  className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tambah Karyawan Pertama</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th scope="col" className="px-5 py-3">
                    Karyawan
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Jabatan
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Gaji Pokok
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Bonus Tetap
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredKaryawan.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3">
                      <div className="font-semibold text-slate-900">{emp.nama}</div>
                      {(emp.noHp || emp.catatan) && (
                        <div className="mt-0.5 text-xs text-slate-500">
                          {emp.noHp && <span className="font-mono">{emp.noHp}</span>}
                          {emp.noHp && emp.catatan && <span aria-hidden="true"> · </span>}
                          {emp.catatan && <span>{emp.catatan}</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700">
                      {emp.jabatan || '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                      {formatRupiah(emp.gajiPokok)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {emp.bonusDefault > 0 ? (
                        <div>
                          <span className="font-medium text-emerald-700">
                            +{formatRupiah(emp.bonusDefault)}
                          </span>
                          {emp.bonusRincianDefault.length > 0 ? (
                            <div className="mt-1 space-y-0.5 font-sans text-[11px] text-slate-500">
                              {emp.bonusRincianDefault.map((item) => (
                                <div key={item.kategori}>
                                  {item.kategori}:{' '}
                                  <span className="font-mono tabular-nums">
                                    {formatRupiah(item.jumlah)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            emp.kategoriBonusDefault && (
                              <div className="mt-0.5 font-sans text-[11px] text-slate-500">
                                {emp.kategoriBonusDefault}
                              </div>
                            )
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">Rp 0</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {emp.aktif ? (
                        <span className="font-medium text-emerald-700">Aktif</span>
                      ) : (
                        <span className="text-slate-500">Nonaktif</span>
                      )}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleOpenAddPenggajian(emp)}
                          className="inline-flex min-h-[32px] items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Catat Gaji</span>
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleOpenEditKaryawan(emp)}
                          aria-label={`Edit karyawan ${emp.nama}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => setDeletingTarget({ kind: 'karyawan', item: emp })}
                          aria-label={`Hapus karyawan ${emp.nama}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Tambah / Edit Karyawan */}
      <KaryawanFormModal
        isOpen={isKaryawanModalOpen}
        editingKaryawan={editingKaryawan}
        availableBonusKategori={availableBonusKategori}
        isSubmitting={isSubmitting}
        onClose={() => {
          if (!isSubmitting) {
            setIsKaryawanModalOpen(false);
            setEditingKaryawan(null);
          }
        }}
        onSave={handleSubmitKaryawan}
        onCreateBonusKategori={onCreateBonusKategori}
      />

      {/* Modal Tambah / Edit Penggajian & Bonus */}
      <PenggajianFormModal
        isOpen={isPenggajianModalOpen}
        editingRecord={editingPenggajian}
        preselectedKaryawan={preselectedKaryawan}
        defaultPeriode={selectedPeriode === 'semua' ? currentMonth : selectedPeriode}
        karyawanList={karyawan}
        availableBonusKategori={availableBonusKategori}
        isSubmitting={isSubmitting}
        onClose={() => {
          if (!isSubmitting) {
            setIsPenggajianModalOpen(false);
            setEditingPenggajian(null);
            setPreselectedKaryawan(null);
          }
        }}
        onSave={handleSubmitPenggajian}
        onCreateBonusKategori={onCreateBonusKategori}
      />

      {/* Modal Kelola Kategori Bonus */}
      <BonusKategoriModal
        isOpen={isKategoriModalOpen}
        customKategori={bonusKategori}
        isSubmitting={isSubmitting}
        onClose={() => {
          if (!isSubmitting) setIsKategoriModalOpen(false);
        }}
        onCreateKategori={onCreateBonusKategori}
        onDeleteKategori={onDeleteBonusKategori}
      />

      {/* Modal Slip Gaji & Bonus */}
      <SlipGajiModal record={slipRecord} onClose={() => setSlipRecord(null)} />

      {/* Modal Konfirmasi Hapus */}
      {deletingTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-payroll-modal-title"
          onClick={() => {
            if (!isSubmitting) setDeletingTarget(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="delete-payroll-modal-title"
                  className="text-base font-semibold text-slate-900"
                >
                  {deletingTarget.kind === 'karyawan'
                    ? 'Hapus Data Karyawan?'
                    : 'Hapus Catatan Gaji & Bonus?'}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {deletingTarget.kind === 'karyawan' ? (
                    <>
                      Data karyawan{' '}
                      <span className="font-semibold text-slate-900">
                        {deletingTarget.item.nama}
                      </span>{' '}
                      akan dihapus dari daftar karyawan. Slip gaji yang sudah dibuat sebelumnya
                      tetap tersimpan.
                    </>
                  ) : (
                    <>
                      Catatan gaji{' '}
                      <span className="font-semibold text-slate-900">
                        {deletingTarget.item.namaKaryawan}
                      </span>{' '}
                      periode {formatPeriodeBulan(deletingTarget.item.periode)} sebesar{' '}
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatRupiah(deletingTarget.item.totalGaji)}
                      </span>{' '}
                      akan dihapus permanen.
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setDeletingTarget(null)}
                className="min-h-[40px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[40px] whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:bg-red-400"
              >
                {isSubmitting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
