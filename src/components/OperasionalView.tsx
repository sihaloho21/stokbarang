import { AlertTriangle, Pencil, Plus, Search, Tag, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatAngka, formatRupiah, getTodayInputDateString } from '../types/inventory';
import {
  BiayaOperasionalInput,
  BiayaOperasionalItem,
  OperasionalKategoriItem,
  collectAvailableOperasionalKategori,
  hitungRingkasanOperasional,
} from '../types/operasional';
import { formatPeriodeBulan, formatTanggalSingkat, getCurrentMonthKey } from '../types/payroll';
import { OperasionalFormModal } from './OperasionalFormModal';
import { OperasionalKategoriModal } from './OperasionalKategoriModal';

interface OperasionalViewProps {
  records: BiayaOperasionalItem[];
  customKategori: OperasionalKategoriItem[];
  isSubmitting: boolean;
  onSaveBiaya: (input: BiayaOperasionalInput, editingId?: string) => Promise<boolean>;
  onDeleteBiaya: (id: string) => Promise<boolean>;
  onCreateKategori: (nama: string) => Promise<boolean>;
  onDeleteKategori: (id: string) => Promise<boolean>;
}

export function OperasionalView({
  records,
  customKategori,
  isSubmitting,
  onSaveBiaya,
  onDeleteBiaya,
  onCreateKategori,
  onDeleteKategori,
}: OperasionalViewProps) {
  const currentMonth = getCurrentMonthKey();
  const todayStr = getTodayInputDateString();
  const currentYearStr = todayStr.slice(0, 4);

  const [selectedPeriode, setSelectedPeriode] = useState<string>(currentMonth);
  const [kategoriFilter, setKategoriFilter] = useState<string>('semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<BiayaOperasionalItem | null>(null);
  const [isKategoriModalOpen, setIsKategoriModalOpen] = useState(false);
  const [deletingItem, setDeletingItem] = useState<BiayaOperasionalItem | null>(null);

  useEffect(() => {
    if (!deletingItem) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSubmitting) {
        setDeletingItem(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deletingItem, isSubmitting]);

  const availablePeriods = useMemo(() => {
    const set = new Set<string>([currentMonth]);
    if (selectedPeriode !== 'semua' && /^\d{4}-\d{2}$/.test(selectedPeriode)) {
      set.add(selectedPeriode);
    }
    for (const rec of records) {
      if (/^\d{4}-\d{2}$/.test(rec.periode)) {
        set.add(rec.periode);
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [records, currentMonth, selectedPeriode]);

  const periodScopedRecords = useMemo(() => {
    if (selectedPeriode === 'semua') return records;
    return records.filter((rec) => rec.periode === selectedPeriode);
  }, [records, selectedPeriode]);

  const availableKategori = useMemo(
    () => collectAvailableOperasionalKategori(customKategori, records),
    [customKategori, records]
  );

  useEffect(() => {
    if (kategoriFilter === 'semua') return;
    const stillExists = availableKategori.some(
      (kat) => kat.toLowerCase() === kategoriFilter.toLowerCase()
    );
    if (!stillExists) {
      setKategoriFilter('semua');
    }
  }, [availableKategori, kategoriFilter]);

  const ringkasan = useMemo(
    () =>
      hitungRingkasanOperasional(
        periodScopedRecords,
        records,
        todayStr,
        currentYearStr
      ),
    [periodScopedRecords, records, todayStr, currentYearStr]
  );

  const breakdownByKategori = useMemo(() => {
    const canonicalByKey = new Map(
      availableKategori.map((kat) => [kat.toLowerCase(), kat])
    );
    const map = new Map<string, { label: string; total: number; count: number }>();
    for (const rec of periodScopedRecords) {
      const key = rec.kategori.toLowerCase();
      const label = canonicalByKey.get(key) ?? rec.kategori;
      const existing = map.get(key) ?? { label, total: 0, count: 0 };
      map.set(key, {
        label: existing.label,
        total: existing.total + rec.jumlah,
        count: existing.count + 1,
      });
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [periodScopedRecords, availableKategori]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return periodScopedRecords.filter((rec) => {
      if (
        kategoriFilter !== 'semua' &&
        rec.kategori.toLowerCase() !== kategoriFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        rec.nama.toLowerCase().includes(q) ||
        rec.kategori.toLowerCase().includes(q) ||
        rec.catatan.toLowerCase().includes(q)
      );
    });
  }, [periodScopedRecords, kategoriFilter, searchQuery]);

  function handleOpenAdd() {
    setEditingRecord(null);
    setIsFormOpen(true);
  }

  function handleOpenEdit(rec: BiayaOperasionalItem) {
    setEditingRecord(rec);
    setIsFormOpen(true);
  }

  async function handleSubmitForm(input: BiayaOperasionalInput, editingId?: string) {
    const ok = await onSaveBiaya(input, editingId);
    if (ok) {
      setIsFormOpen(false);
      setEditingRecord(null);
    }
    return ok;
  }

  async function handleConfirmDelete() {
    if (!deletingItem || isSubmitting) return;
    const ok = await onDeleteBiaya(deletingItem.id);
    if (ok) {
      setDeletingItem(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Ringkasan KPI */}
      <section aria-labelledby="ringkasan-operasional-heading">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="ringkasan-operasional-heading"
              className="text-base font-semibold text-slate-900"
            >
              Ringkasan Biaya Operasional
            </h2>
            <p className="text-xs text-slate-500">
              {selectedPeriode === 'semua'
                ? 'Menampilkan akumulasi seluruh periode pengeluaran toko'
                : `Periode ${formatPeriodeBulan(selectedPeriode)}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="filter-periode-operasional"
              className="text-xs font-medium text-slate-600"
            >
              Periode:
            </label>
            <select
              id="filter-periode-operasional"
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
              aria-label="Pilih bulan periode biaya operasional"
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
            <p className="text-xs font-medium text-slate-500">Total Biaya Periode</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(ringkasan.totalBiaya)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatAngka(ringkasan.jumlahCatatan)}
              </span>{' '}
              catatan pengeluaran
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Biaya Hari Ini</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(ringkasan.biayaHariIni)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatAngka(ringkasan.jumlahHariIni)}
              </span>{' '}
              pengeluaran tercatat hari ini
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Kategori Terbesar</p>
            <p className="mt-2 truncate font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {ringkasan.topKategori ? formatRupiah(ringkasan.topKategori.total) : 'Rp 0'}
            </p>
            <p className="mt-1.5 truncate text-xs text-slate-500">
              {ringkasan.topKategori ? ringkasan.topKategori.kategori : 'Belum ada data periode ini'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Tahun {currentYearStr}</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(ringkasan.totalTahunBerjalan)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">Akumulasi operasional sepanjang tahun</p>
          </div>
        </div>

        {breakdownByKategori.length > 0 && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-700">Rincian Biaya per Kategori</p>
              <button
                type="button"
                onClick={() => setIsKategoriModalOpen(true)}
                className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
              >
                Kelola Kategori ({availableKategori.length})
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600">
              {breakdownByKategori.map((entry) => {
                const isActive =
                  kategoriFilter.toLowerCase() === entry.label.toLowerCase();
                return (
                  <button
                    key={entry.label}
                    type="button"
                    onClick={() =>
                      setKategoriFilter(isActive ? 'semua' : entry.label)
                    }
                    className={`text-left transition-colors ${
                      isActive
                        ? 'font-semibold text-emerald-700'
                        : 'hover:text-slate-900'
                    }`}
                  >
                    <span>{entry.label}: </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatRupiah(entry.total)}
                    </span>
                    <span className="text-slate-400"> ({entry.count})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Tabel Catatan Biaya Operasional */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Daftar Biaya Operasional ({periodScopedRecords.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Otomatis mengurangi estimasi laba bersih toko di menu Laporan Keuangan
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsKategoriModalOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Tag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kategori ({availableKategori.length})</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleOpenAdd}
              className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Catat Biaya</span>
            </button>
          </div>
        </div>

        {/* Filter Bar */}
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
              placeholder="Cari keperluan, kategori, atau catatan..."
              aria-label="Cari catatan biaya operasional"
              className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-9 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian biaya operasional"
                className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="filter-kategori-operasional"
              className="text-xs font-medium text-slate-600"
            >
              Kategori:
            </label>
            <select
              id="filter-kategori-operasional"
              value={kategoriFilter}
              onChange={(e) => setKategoriFilter(e.target.value)}
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
            >
              <option value="semua">Semua Kategori</option>
              {availableKategori.map((kat) => (
                <option key={kat} value={kat}>
                  {kat}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">
              {periodScopedRecords.length === 0
                ? selectedPeriode === 'semua'
                  ? 'Belum ada catatan biaya operasional toko'
                  : `Belum ada biaya operasional di ${formatPeriodeBulan(selectedPeriode)}`
                : 'Tidak ada catatan biaya yang sesuai filter'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              Catat pengeluaran rutin seperti listrik, sewa, plastik kemasan, atau transport agar
              perhitungan laba bersih bulanan tercatat rapi.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {(kategoriFilter !== 'semua' || searchQuery.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setKategoriFilter('semua');
                    setSearchQuery('');
                  }}
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Reset Filter
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenAdd}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Catat Biaya Pertama</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th scope="col" className="px-5 py-3">
                    Tanggal
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Pengeluaran
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Kategori
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Nominal
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3 font-mono text-xs whitespace-nowrap text-slate-600 tabular-nums">
                      {formatTanggalSingkat(rec.tanggal)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{rec.nama}</div>
                      {rec.catatan && (
                        <div className="mt-0.5 text-xs text-slate-500">{rec.catatan}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                      {rec.kategori}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatRupiah(rec.jumlah)}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleOpenEdit(rec)}
                          aria-label={`Edit biaya ${rec.nama}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => setDeletingItem(rec)}
                          aria-label={`Hapus biaya ${rec.nama}`}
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
        )}
      </section>

      <OperasionalFormModal
        isOpen={isFormOpen}
        editingRecord={editingRecord}
        availableKategori={availableKategori}
        isSubmitting={isSubmitting}
        onClose={() => {
          if (!isSubmitting) {
            setIsFormOpen(false);
            setEditingRecord(null);
          }
        }}
        onSave={handleSubmitForm}
        onCreateKategori={onCreateKategori}
      />

      <OperasionalKategoriModal
        isOpen={isKategoriModalOpen}
        customKategori={customKategori}
        isSubmitting={isSubmitting}
        onClose={() => {
          if (!isSubmitting) setIsKategoriModalOpen(false);
        }}
        onCreateKategori={onCreateKategori}
        onDeleteKategori={onDeleteKategori}
      />

      {deletingItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-operasional-modal-title"
          onClick={() => {
            if (!isSubmitting) setDeletingItem(null);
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
                  id="delete-operasional-modal-title"
                  className="text-base font-semibold text-slate-900"
                >
                  Hapus Catatan Biaya?
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Pengeluaran{' '}
                  <span className="font-semibold text-slate-900">{deletingItem.nama}</span> sebesar{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatRupiah(deletingItem.jumlah)}
                  </span>{' '}
                  pada {formatTanggalSingkat(deletingItem.tanggal)} akan dihapus permanen.
                </p>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setDeletingItem(null)}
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
