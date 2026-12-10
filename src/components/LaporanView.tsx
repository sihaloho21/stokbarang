import { ArrowRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  PenjualanItem,
  formatAngka,
  formatRupiah,
  formatTanggalJam,
  getMonthKeyFromIso,
  hitungLaporanBulanan,
  hitungRincianProdukBulan,
} from '../types/inventory';

interface LaporanViewProps {
  sales: PenjualanItem[];
  onNavigateToKasir: () => void;
}

export function LaporanView({ sales, onNavigateToKasir }: LaporanViewProps) {
  const [periodFilter, setPeriodFilter] = useState<'semua' | 'bulan-lewat'>('semua');
  const [selectedYear, setSelectedYear] = useState<string>('semua');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);

  const allMonths = useMemo(() => hitungLaporanBulanan(sales), [sales]);

  const availableYears = useMemo(() => {
    const years = Array.from(new Set(allMonths.map((m) => m.year))).sort((a, b) => b - a);
    return years;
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
    let totalTransaksi = 0;
    let totalPenghasilanBulanLewat = 0;
    let jumlahBulanLewat = 0;

    for (const m of allMonths) {
      if (selectedYear !== 'semua' && String(m.year) !== selectedYear) continue;
      totalPemasukan += m.totalPemasukan;
      totalModal += m.totalModal;
      totalKeuntungan += m.totalKeuntungan;
      totalUnit += m.totalUnitTerjual;
      totalTransaksi += m.totalTransaksi;
      if (m.isPastMonth) {
        totalPenghasilanBulanLewat += m.totalKeuntungan;
        jumlahBulanLewat += 1;
      }
    }

    return {
      totalPemasukan,
      totalModal,
      totalKeuntungan,
      totalUnit,
      totalTransaksi,
      totalPenghasilanBulanLewat,
      jumlahBulanLewat,
    };
  }, [allMonths, selectedYear]);

  const activeMonth = useMemo(
    () => filteredMonths.find((m) => m.monthKey === selectedMonthKey) ?? null,
    [filteredMonths, selectedMonthKey]
  );

  const activeMonthProducts = useMemo(() => {
    if (!activeMonth) return [];
    return hitungRincianProdukBulan(sales, activeMonth.monthKey);
  }, [sales, activeMonth]);

  const activeMonthTransactions = useMemo(() => {
    if (!activeMonth) return [];
    return sales
      .filter((sale) => getMonthKeyFromIso(sale.tanggal) === activeMonth.monthKey)
      .sort((a, b) => new Date(b.tanggal).getTime() - new Date(a.tanggal).getTime());
  }, [sales, activeMonth]);

  return (
    <div className="space-y-8">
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
                {formatAngka(overallTotals.totalUnit)}
              </span>{' '}
              unit barang terjual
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

        {sales.length === 0 ? (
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
                        {formatAngka(month.totalUnitTerjual)}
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
                {formatAngka(activeMonth.totalUnitTerjual)} unit terjual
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
                          {formatAngka(prod.totalUnit)}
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
                    {activeMonthTransactions.map((sale) => (
                      <tr key={sale.id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-2.5 font-mono whitespace-nowrap text-slate-500 tabular-nums">
                          {formatTanggalJam(sale.tanggal)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-900">{sale.namaBarang}</div>
                          {sale.catatan && (
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {sale.catatan}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                          {formatAngka(sale.jumlah)}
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
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
