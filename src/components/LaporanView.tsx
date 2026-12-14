import { ArrowRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  BarangItem,
  DEFAULT_LOW_STOCK_THRESHOLD,
  PenjualanItem,
  RingkasanBulanan,
  RingkasanSusutPeriode,
  SusutStokItem,
  decodeSaleCatatan,
  formatAngka,
  formatBeratGram,
  formatJenisSusutLabel,
  formatNamaBulan,
  formatRupiah,
  formatSaleQtyDisplay,
  formatTanggalJam,
  getMonthKeyFromIso,
  hitungLaporanBulanan,
  hitungRincianProdukBulan,
  parseFlexibleLocalDate,
} from '../types/inventory';
import { BiayaOperasionalItem } from '../types/operasional';
import { PenggajianItem, formatTanggalSingkat } from '../types/payroll';
import { LaporanHarianPanel } from './LaporanHarianPanel';

interface LaporanViewProps {
  items?: BarangItem[];
  sales: PenjualanItem[];
  susutLogs?: SusutStokItem[];
  lowStockThreshold?: number;
  penggajian?: PenggajianItem[];
  biayaOperasional?: BiayaOperasionalItem[];
  onNavigateToKasir: () => void;
}

export function LaporanView({
  items = [],
  sales,
  susutLogs = [],
  lowStockThreshold = DEFAULT_LOW_STOCK_THRESHOLD,
  penggajian = [],
  biayaOperasional = [],
  onNavigateToKasir,
}: LaporanViewProps) {
  const [activeTab, setActiveTab] = useState<'harian' | 'bulanan'>('harian');
  const [periodFilter, setPeriodFilter] = useState<'semua' | 'bulan-lewat'>('semua');
  const [selectedYear, setSelectedYear] = useState<string>('semua');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);

  const salesMonths = useMemo(() => hitungLaporanBulanan(sales), [sales]);

  const paidPayrollByMonth = useMemo(() => {
    const map = new Map<string, { total: number; bonus: number; count: number }>();
    for (const rec of penggajian) {
      if (rec.status !== 'dibayar') continue;
      const existing = map.get(rec.periode) ?? { total: 0, bonus: 0, count: 0 };
      map.set(rec.periode, {
        total: existing.total + rec.totalGaji,
        bonus: existing.bonus + rec.bonus,
        count: existing.count + 1,
      });
    }
    return map;
  }, [penggajian]);

  const operasionalByMonth = useMemo(() => {
    const map = new Map<
      string,
      { total: number; count: number; items: BiayaOperasionalItem[] }
    >();
    for (const rec of biayaOperasional) {
      const existing = map.get(rec.periode) ?? { total: 0, count: 0, items: [] };
      existing.total += rec.jumlah;
      existing.count += 1;
      existing.items.push(rec);
      map.set(rec.periode, existing);
    }
    for (const entry of map.values()) {
      entry.items.sort(
        (a, b) =>
          b.tanggal.localeCompare(a.tanggal) ||
          b.createdAtIso.localeCompare(a.createdAtIso)
      );
    }
    return map;
  }, [biayaOperasional]);

  const susutByMonth = useMemo(() => {
    const map = new Map<string, RingkasanSusutPeriode>();
    for (const log of susutLogs) {
      const monthKey = getMonthKeyFromIso(log.tanggal);
      if (!monthKey) continue;
      const existing = map.get(monthKey) ?? {
        totalCatatan: 0,
        totalGram: 0,
        totalKerugian: 0,
        items: [],
      };
      existing.totalCatatan += 1;
      existing.totalGram += log.beratGram;
      existing.totalKerugian += log.estimasiKerugian;
      existing.items.push(log);
      map.set(monthKey, existing);
    }
    for (const entry of map.values()) {
      entry.items.sort(
        (a, b) =>
          b.tanggal.localeCompare(a.tanggal) ||
          b.createdAtIso.localeCompare(a.createdAtIso)
      );
    }
    return map;
  }, [susutLogs]);

  const allMonths = useMemo(() => {
    const map = new Map<string, RingkasanBulanan>(
      salesMonths.map((month) => [month.monthKey, month])
    );
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    const extraMonthKeys = new Set<string>([
      ...paidPayrollByMonth.keys(),
      ...operasionalByMonth.keys(),
      ...susutByMonth.keys(),
    ]);

    for (const monthKey of extraMonthKeys) {
      if (map.has(monthKey)) continue;
      const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
      if (!match) continue;
      const year = Number(match[1]);
      const month = Number(match[2]);
      if (!Number.isFinite(year) || month < 1 || month > 12) continue;

      const isCurrentMonth = year === currentYear && month === currentMonth;
      const isPastMonth =
        year < currentYear || (year === currentYear && month < currentMonth);

      map.set(monthKey, {
        monthKey,
        year,
        month,
        label: formatNamaBulan(year, month),
        isCurrentMonth,
        isPastMonth,
        totalTransaksi: 0,
        totalUnitTerjual: 0,
        totalGramTerjual: 0,
        unitLabel: '0 unit',
        totalPemasukan: 0,
        totalModal: 0,
        totalKeuntungan: 0,
      });
    }

    return Array.from(map.values()).sort((a, b) =>
      b.monthKey.localeCompare(a.monthKey)
    );
  }, [salesMonths, paidPayrollByMonth, operasionalByMonth, susutByMonth]);

  const availableYears = useMemo(() => {
    const yearSet = new Set<number>(allMonths.map((m) => m.year));
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [allMonths]);

  const filteredMonths = useMemo(() => {
    return allMonths.filter((m) => {
      if (periodFilter === 'bulan-lewat' && !m.isPastMonth) return false;
      if (selectedYear !== 'semua' && String(m.year) !== selectedYear) return false;
      return true;
    });
  }, [allMonths, periodFilter, selectedYear]);

  useEffect(() => {
    if (filteredMonths.length === 0) {
      setSelectedMonthKey(null);
      return;
    }
    const stillExists = filteredMonths.some((m) => m.monthKey === selectedMonthKey);
    if (!stillExists) {
      setSelectedMonthKey(filteredMonths[0].monthKey);
    }
  }, [filteredMonths, selectedMonthKey]);

  const overallTotals = useMemo(() => {
    let totalPemasukan = 0;
    let totalModal = 0;
    let totalKeuntungan = 0;
    let totalUnit = 0;
    let totalGram = 0;
    let totalTransaksi = 0;
    let totalPenghasilanBulanLewat = 0;
    let jumlahBulanLewat = 0;

    for (const m of allMonths) {
      if (selectedYear !== 'semua' && String(m.year) !== selectedYear) continue;
      totalPemasukan += m.totalPemasukan;
      totalModal += m.totalModal;
      totalKeuntungan += m.totalKeuntungan;
      totalUnit += m.totalUnitTerjual;
      totalGram += m.totalGramTerjual;
      totalTransaksi += m.totalTransaksi;
      if (m.isPastMonth && m.totalTransaksi > 0) {
        totalPenghasilanBulanLewat += m.totalKeuntungan;
        jumlahBulanLewat += 1;
      }
    }

    return {
      totalPemasukan,
      totalModal,
      totalKeuntungan,
      totalUnit,
      totalGram,
      totalTransaksi,
      totalPenghasilanBulanLewat,
      jumlahBulanLewat,
    };
  }, [allMonths, selectedYear]);

  const activeMonth = useMemo(
    () => filteredMonths.find((m) => m.monthKey === selectedMonthKey) ?? null,
    [filteredMonths, selectedMonthKey]
  );

  const payrollTotals = useMemo(() => {
    let totalDibayar = 0;
    let totalBonusDibayar = 0;
    let jumlahSlipDibayar = 0;
    for (const rec of penggajian) {
      if (rec.status !== 'dibayar') continue;
      if (selectedYear !== 'semua' && rec.periode.slice(0, 4) !== selectedYear) continue;
      totalDibayar += rec.totalGaji;
      totalBonusDibayar += rec.bonus;
      jumlahSlipDibayar += 1;
    }
    return {
      totalDibayar,
      totalBonusDibayar,
      jumlahSlipDibayar,
    };
  }, [penggajian, selectedYear]);

  const operasionalTotals = useMemo(() => {
    let totalBiaya = 0;
    let jumlahCatatan = 0;
    for (const rec of biayaOperasional) {
      if (selectedYear !== 'semua' && rec.periode.slice(0, 4) !== selectedYear) continue;
      totalBiaya += rec.jumlah;
      jumlahCatatan += 1;
    }
    return {
      totalBiaya,
      jumlahCatatan,
    };
  }, [biayaOperasional, selectedYear]);

  const susutTotals = useMemo(() => {
    let totalKerugian = 0;
    let totalGram = 0;
    let totalCatatan = 0;
    for (const log of susutLogs) {
      const monthKey = getMonthKeyFromIso(log.tanggal);
      if (!monthKey) continue;
      if (selectedYear !== 'semua' && monthKey.slice(0, 4) !== selectedYear) continue;
      totalKerugian += log.estimasiKerugian;
      totalGram += log.beratGram;
      totalCatatan += 1;
    }
    return {
      totalKerugian,
      totalGram,
      totalCatatan,
    };
  }, [susutLogs, selectedYear]);

  const estimasiLabaBersihToko =
    overallTotals.totalKeuntungan -
    payrollTotals.totalDibayar -
    operasionalTotals.totalBiaya -
    susutTotals.totalKerugian;

  const activeMonthPayroll = activeMonth
    ? paidPayrollByMonth.get(activeMonth.monthKey) ?? null
    : null;

  const activeMonthOperasional = activeMonth
    ? operasionalByMonth.get(activeMonth.monthKey) ?? null
    : null;

  const activeMonthSusut = activeMonth
    ? susutByMonth.get(activeMonth.monthKey) ?? null
    : null;

  const activeMonthProducts = useMemo(() => {
    if (!activeMonth) return [];
    return hitungRincianProdukBulan(sales, activeMonth.monthKey);
  }, [sales, activeMonth]);

  const activeMonthTransactions = useMemo(() => {
    if (!activeMonth) return [];
    return sales
      .filter((sale) => getMonthKeyFromIso(sale.tanggal) === activeMonth.monthKey)
      .sort(
        (a, b) =>
          parseFlexibleLocalDate(b.tanggal).getTime() -
          parseFlexibleLocalDate(a.tanggal).getTime()
      );
  }, [sales, activeMonth]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Mode tampilan laporan"
          className="inline-flex items-center gap-1 self-start rounded-lg bg-slate-100 p-1"
        >
          <button
            id="tab-laporan-harian"
            type="button"
            role="tab"
            aria-selected={activeTab === 'harian'}
            aria-controls="panel-laporan-harian"
            onClick={() => setActiveTab('harian')}
            className={`min-h-[38px] whitespace-nowrap rounded-md px-4 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'harian'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Laporan Harian
          </button>
          <button
            id="tab-laporan-bulanan"
            type="button"
            role="tab"
            aria-selected={activeTab === 'bulanan'}
            aria-controls="panel-laporan-bulanan"
            onClick={() => setActiveTab('bulanan')}
            className={`min-h-[38px] whitespace-nowrap rounded-md px-4 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'bulanan'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Laporan Bulanan
          </button>
        </div>

        <p className="text-xs text-slate-500">
          {activeTab === 'harian'
            ? 'Ringkasan harian siap salin & analisis best seller serta restock rokok'
            : 'Rekap pemasukan, modal terjual, dan laba bersih per periode bulan'}
        </p>
      </div>

      {activeTab === 'harian' ? (
        <div
          id="panel-laporan-harian"
          role="tabpanel"
          aria-labelledby="tab-laporan-harian"
        >
          <LaporanHarianPanel
            items={items}
            sales={sales}
            susutLogs={susutLogs}
            lowStockThreshold={lowStockThreshold}
            onNavigateToKasir={onNavigateToKasir}
          />
        </div>
      ) : (
        <div
          id="panel-laporan-bulanan"
          role="tabpanel"
          aria-labelledby="tab-laporan-bulanan"
          className="space-y-8"
        >
      <section aria-labelledby="ringkasan-laporan-heading">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="ringkasan-laporan-heading" className="text-base font-semibold text-slate-900">
              Ringkasan Keuangan Bulanan
            </h2>
            <p className="text-xs text-slate-500">
              Akumulasi pemasukan, modal barang terjual, dan penghasilan bersih tiap bulan
            </p>
          </div>

          {availableYears.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="filter-tahun-laporan" className="text-xs font-medium text-slate-600">
                Tahun:
              </label>
              <select
                id="filter-tahun-laporan"
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
              >
                <option value="semua">Semua Tahun</option>
                {availableYears.map((year) => (
                  <option key={year} value={String(year)}>
                    {year}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Pemasukan</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(overallTotals.totalPemasukan)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Dari{' '}
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatAngka(overallTotals.totalTransaksi)}
              </span>{' '}
              catatan penjualan
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Modal Terjual</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(overallTotals.totalModal)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Sebanyak{' '}
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {overallTotals.totalUnit > 0 && overallTotals.totalGram > 0
                  ? `${formatAngka(overallTotals.totalUnit)} unit + ${formatBeratGram(overallTotals.totalGram)}`
                  : overallTotals.totalGram > 0
                    ? formatBeratGram(overallTotals.totalGram)
                    : `${formatAngka(overallTotals.totalUnit)} unit`}
              </span>{' '}
              terjual
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Keuntungan (Penghasilan)</p>
            <p
              className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                overallTotals.totalKeuntungan > 0
                  ? 'text-emerald-700'
                  : overallTotals.totalKeuntungan < 0
                    ? 'text-red-600'
                    : 'text-slate-900'
              }`}
            >
              {formatRupiah(overallTotals.totalKeuntungan)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">Selisih pemasukan − modal terjual</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Penghasilan Bulan Sudah Lewat</p>
            <p
              className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                overallTotals.totalPenghasilanBulanLewat > 0
                  ? 'text-emerald-700'
                  : overallTotals.totalPenghasilanBulanLewat < 0
                    ? 'text-red-600'
                    : 'text-slate-900'
              }`}
            >
              {formatRupiah(overallTotals.totalPenghasilanBulanLewat)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Rekap{' '}
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatAngka(overallTotals.jumlahBulanLewat)}
              </span>{' '}
              bulan sebelumnya
            </p>
          </div>
        </div>

        {(payrollTotals.jumlahSlipDibayar > 0 ||
          operasionalTotals.jumlahCatatan > 0 ||
          susutTotals.totalCatatan > 0) && (
          <div
            className={`mt-4 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2 ${
              susutTotals.totalCatatan > 0 ? 'xl:grid-cols-4' : 'xl:grid-cols-3'
            }`}
          >
            <div>
              <p className="text-xs font-medium text-slate-500">
                Gaji &amp; Bonus Dibayar
              </p>
              <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {formatRupiah(payrollTotals.totalDibayar)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                <span className="font-mono font-medium text-slate-700 tabular-nums">
                  {formatAngka(payrollTotals.jumlahSlipDibayar)}
                </span>{' '}
                slip dibayar
                {payrollTotals.totalBonusDibayar > 0 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    Bonus{' '}
                    <span className="font-mono font-medium text-emerald-700 tabular-nums">
                      {formatRupiah(payrollTotals.totalBonusDibayar)}
                    </span>
                  </>
                )}
              </p>
            </div>

            <div className="sm:border-l sm:border-slate-200 sm:pl-5">
              <p className="text-xs font-medium text-slate-500">
                Biaya Operasional Toko
              </p>
              <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {formatRupiah(operasionalTotals.totalBiaya)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                <span className="font-mono font-medium text-slate-700 tabular-nums">
                  {formatAngka(operasionalTotals.jumlahCatatan)}
                </span>{' '}
                catatan pengeluaran operasional
              </p>
            </div>

            {susutTotals.totalCatatan > 0 && (
              <div className="xl:border-l xl:border-slate-200 xl:pl-5">
                <p className="text-xs font-medium text-slate-500">
                  Kerugian Ikan Mati / Susut
                </p>
                <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight text-red-700 tabular-nums">
                  {formatRupiah(susutTotals.totalKerugian)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  <span className="font-mono font-medium text-slate-700 tabular-nums">
                    {formatBeratGram(susutTotals.totalGram)}
                  </span>{' '}
                  ({formatAngka(susutTotals.totalCatatan)} catatan susut)
                </p>
              </div>
            )}

            <div className="sm:border-l sm:border-slate-200 sm:pl-5">
              <p className="text-xs font-medium text-slate-500">
                Estimasi Laba Bersih Toko
              </p>
              <p
                className={`mt-1.5 font-mono text-xl font-semibold tracking-tight tabular-nums ${
                  estimasiLabaBersihToko > 0
                    ? 'text-emerald-700'
                    : estimasiLabaBersihToko < 0
                      ? 'text-red-600'
                      : 'text-slate-900'
                }`}
              >
                {formatRupiah(estimasiLabaBersihToko)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Keuntungan − gaji − operasional
                {susutTotals.totalCatatan > 0 ? ' − susut ikan' : ''}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Tabel Riwayat Penghasilan Bulanan */}
      <section
        aria-labelledby="tabel-bulanan-heading"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="tabel-bulanan-heading" className="text-base font-semibold text-slate-900">
              Riwayat Penghasilan Bulanan
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Pilih baris bulan untuk melihat rincian produk dan transaksi pada bulan tersebut
            </p>
          </div>

          <div className="inline-flex items-center gap-1 self-start rounded-lg bg-slate-100 p-1 sm:self-auto">
            <button
              type="button"
              onClick={() => setPeriodFilter('semua')}
              className={`min-h-[34px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                periodFilter === 'semua'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua Bulan
            </button>
            <button
              type="button"
              onClick={() => setPeriodFilter('bulan-lewat')}
              className={`min-h-[34px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                periodFilter === 'bulan-lewat'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bulan Sudah Lewat
            </button>
          </div>
        </div>

        {allMonths.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">
              Belum ada riwayat penghasilan bulanan
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              Laporan keuangan bulanan akan otomatis tersusun dari catatan penjualan barang di menu
              Kasir.
            </p>
            <div className="mt-5">
              <button
                type="button"
                onClick={onNavigateToKasir}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <span>Buka Kasir</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : filteredMonths.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">
              Belum ada catatan untuk bulan yang sudah lewat
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              Penjualan bulan sebelumnya yang Anda catat di menu Kasir akan otomatis masuk sebagai
              riwayat bulan sudah lewat di sini.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setPeriodFilter('semua')}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Lihat Semua Bulan
              </button>
              <button
                type="button"
                onClick={onNavigateToKasir}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
              >
                <span>Catat di Kasir</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th scope="col" className="px-5 py-3">
                    Periode Bulan
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status Periode
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Unit Terjual
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Pemasukan
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Modal Terjual
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Keuntungan
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Rincian
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMonths.map((month) => {
                  const isSelected = activeMonth?.monthKey === month.monthKey;

                  return (
                    <tr
                      key={month.monthKey}
                      className={`transition-colors ${
                        isSelected ? 'bg-emerald-50/50' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-5 py-3 font-semibold text-slate-900">{month.label}</td>
                      <td className="px-4 py-3 text-xs">
                        {month.isCurrentMonth ? (
                          <span className="font-medium text-emerald-700">Bulan berjalan</span>
                        ) : (
                          <span className="text-slate-500">Bulan sudah lewat</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {month.unitLabel}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {formatRupiah(month.totalPemasukan)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {formatRupiah(month.totalModal)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          month.totalKeuntungan > 0
                            ? 'text-emerald-700'
                            : month.totalKeuntungan < 0
                              ? 'text-red-600'
                              : 'text-slate-700'
                        }`}
                      >
                        {formatRupiah(month.totalKeuntungan)}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedMonthKey(month.monthKey)}
                          className={`inline-flex min-h-[34px] items-center whitespace-nowrap rounded-lg border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                            isSelected
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {isSelected ? 'Sedang Dibuka' : 'Lihat Rincian'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Rincian Bulan Terpilih */}
      {activeMonth && (
        <section
          aria-labelledby="rincian-bulan-heading"
          className="rounded-xl border border-slate-200 bg-white"
        >
          <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="rincian-bulan-heading" className="text-base font-semibold text-slate-900">
                Rincian Periode {activeMonth.label}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {activeMonth.isCurrentMonth ? 'Bulan berjalan' : 'Arsip bulan sudah lewat'} ·{' '}
                {formatAngka(activeMonth.totalTransaksi)} catatan ·{' '}
                {activeMonth.unitLabel} terjual
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="text-slate-600">
                Pemasukan:{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatRupiah(activeMonth.totalPemasukan)}
                </span>
              </span>
              <span className="text-slate-600">
                Keuntungan:{' '}
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    activeMonth.totalKeuntungan > 0
                      ? 'text-emerald-700'
                      : activeMonth.totalKeuntungan < 0
                        ? 'text-red-600'
                        : 'text-slate-900'
                  }`}
                >
                  {formatRupiah(activeMonth.totalKeuntungan)}
                </span>
              </span>
              {activeMonthPayroll && activeMonthPayroll.total > 0 && (
                <span className="text-slate-600">
                  Gaji Dibayar:{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatRupiah(activeMonthPayroll.total)}
                  </span>
                </span>
              )}
              {activeMonthOperasional && activeMonthOperasional.total > 0 && (
                <span className="text-slate-600">
                  Biaya Operasional:{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatRupiah(activeMonthOperasional.total)}
                  </span>
                </span>
              )}
              {activeMonthSusut && activeMonthSusut.totalKerugian > 0 && (
                <span className="text-slate-600">
                  Susut Ikan:{' '}
                  <span className="font-mono font-semibold text-red-700 tabular-nums">
                    {formatRupiah(activeMonthSusut.totalKerugian)}
                  </span>
                </span>
              )}
              {((activeMonthPayroll && activeMonthPayroll.total > 0) ||
                (activeMonthOperasional && activeMonthOperasional.total > 0) ||
                (activeMonthSusut && activeMonthSusut.totalKerugian > 0)) && (() => {
                const netProfit =
                  activeMonth.totalKeuntungan -
                  (activeMonthPayroll?.total ?? 0) -
                  (activeMonthOperasional?.total ?? 0) -
                  (activeMonthSusut?.totalKerugian ?? 0);
                return (
                  <span className="text-slate-600">
                    Laba Bersih:{' '}
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        netProfit > 0
                          ? 'text-emerald-700'
                          : netProfit < 0
                            ? 'text-red-600'
                            : 'text-slate-900'
                      }`}
                    >
                      {formatRupiah(netProfit)}
                    </span>
                  </span>
                );
              })()}
            </div>
          </div>

          <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Rekap per Produk */}
            <div className="lg:col-span-5">
              <div className="border-b border-slate-100 px-5 py-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  Ringkasan per Barang
                </h3>
              </div>
              <div className="overflow-x-auto">
                {activeMonthProducts.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-slate-500">
                    Belum ada penjualan barang pada periode ini.
                  </p>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-600">
                        <th scope="col" className="px-5 py-2.5 font-medium">
                          Nama Barang
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          Unit
                        </th>
                        <th scope="col" className="px-5 py-2.5 text-right font-medium">
                          Keuntungan
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeMonthProducts.map((prod) => (
                        <tr key={prod.namaBarang} className="hover:bg-slate-50/80">
                          <td className="px-5 py-2.5 font-medium text-slate-900">
                            <div>{prod.namaBarang}</div>
                            <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                              Omzet: {formatRupiah(prod.totalPemasukan)}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                            {prod.unitLabel}
                          </td>
                          <td
                            className={`px-5 py-2.5 text-right font-mono font-semibold tabular-nums ${
                              prod.totalKeuntungan > 0
                                ? 'text-emerald-700'
                                : prod.totalKeuntungan < 0
                                  ? 'text-red-600'
                                  : 'text-slate-700'
                            }`}
                          >
                            {formatRupiah(prod.totalKeuntungan)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            {/* Daftar Transaksi Bulan Ini */}
            <div className="lg:col-span-7">
              <div className="border-b border-slate-100 px-5 py-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  Daftar Catatan Penjualan ({activeMonthTransactions.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                {activeMonthTransactions.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-slate-500">
                    Belum ada catatan penjualan pada periode ini.
                  </p>
                ) : (
                  <table className="w-full min-w-[460px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-600">
                        <th scope="col" className="px-5 py-2.5 font-medium">
                          Tanggal
                        </th>
                        <th scope="col" className="px-3 py-2.5 font-medium">
                          Barang
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          Jumlah
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          Pemasukan
                        </th>
                        <th scope="col" className="px-5 py-2.5 text-right font-medium">
                          Keuntungan
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeMonthTransactions.map((sale) => {
                        const cleanCatatan = decodeSaleCatatan(sale.catatan).cleanCatatan;
                        return (
                          <tr key={sale.id} className="hover:bg-slate-50/80">
                            <td className="px-5 py-2.5 font-mono whitespace-nowrap text-slate-500 tabular-nums">
                              {formatTanggalJam(sale.tanggal)}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-medium text-slate-900">{sale.namaBarang}</div>
                              {cleanCatatan && (
                                <div className="mt-0.5 text-[11px] text-slate-500">
                                  {cleanCatatan}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                              {formatSaleQtyDisplay(sale)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                              {formatRupiah(sale.totalPenjualan)}
                            </td>
                            <td
                              className={`px-5 py-2.5 text-right font-mono font-semibold tabular-nums ${
                                sale.totalKeuntungan > 0
                                  ? 'text-emerald-700'
                                  : sale.totalKeuntungan < 0
                                    ? 'text-red-600'
                                    : 'text-slate-700'
                              }`}
                            >
                              {formatRupiah(sale.totalKeuntungan)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>

          {activeMonthOperasional && activeMonthOperasional.items.length > 0 && (
            <div className="border-t border-slate-200">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  Rincian Biaya Operasional ({activeMonthOperasional.count})
                </h3>
                <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  Total: {formatRupiah(activeMonthOperasional.total)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-600">
                      <th scope="col" className="px-5 py-2.5 font-medium">
                        Tanggal
                      </th>
                      <th scope="col" className="px-3 py-2.5 font-medium">
                        Keperluan
                      </th>
                      <th scope="col" className="px-3 py-2.5 font-medium">
                        Kategori
                      </th>
                      <th scope="col" className="px-5 py-2.5 text-right font-medium">
                        Nominal
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeMonthOperasional.items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-2.5 font-mono whitespace-nowrap text-slate-500 tabular-nums">
                          {formatTanggalSingkat(item.tanggal)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-900">{item.nama}</div>
                          {item.catatan && (
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {item.catatan}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">
                          {item.kategori}
                        </td>
                        <td className="px-5 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatRupiah(item.jumlah)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeMonthSusut && activeMonthSusut.items.length > 0 && (
            <div className="border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  Rincian Ikan Mati / Susut Stok ({activeMonthSusut.totalCatatan})
                </h3>
                <span className="font-mono text-xs font-semibold text-red-700 tabular-nums">
                  {formatBeratGram(activeMonthSusut.totalGram)} · Kerugian:{' '}
                  {formatRupiah(activeMonthSusut.totalKerugian)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-600">
                      <th scope="col" className="px-5 py-2.5 font-medium">
                        Tanggal
                      </th>
                      <th scope="col" className="px-3 py-2.5 font-medium">
                        Produk
                      </th>
                      <th scope="col" className="px-3 py-2.5 font-medium">
                        Jenis
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">
                        Berat Susut
                      </th>
                      <th scope="col" className="px-5 py-2.5 text-right font-medium">
                        Kerugian Modal
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeMonthSusut.items.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-2.5 font-mono whitespace-nowrap text-slate-500 tabular-nums">
                          {formatTanggalSingkat(log.tanggal)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-900">{log.namaBarang}</div>
                          {log.alasan && (
                            <div className="mt-0.5 text-[11px] text-slate-500">{log.alasan}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">
                          {formatJenisSusutLabel(log.jenisSusut)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-800 tabular-nums">
                          {formatBeratGram(log.beratGram)}
                        </td>
                        <td className="px-5 py-2.5 text-right font-mono font-semibold text-red-700 tabular-nums">
                          {formatRupiah(log.estimasiKerugian)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}
        </div>
      )}
    </div>
  );
}
