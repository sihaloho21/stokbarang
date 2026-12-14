import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Plus,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  BarangItem,
  MAX_LOW_STOCK_THRESHOLD,
  MIN_LOW_STOCK_THRESHOLD,
  PenjualanItem,
  formatAngka,
  formatBeratGram,
  formatRupiah,
  formatStokRokokDisplay,
  getBarangLowStockStatus,
  getEffectiveLowStockThreshold,
  getEffectiveStokBungkus,
  hitungEstimasiKeuntunganItem,
  hitungNilaiModalItem,
  hitungPeringatanStok,
  hitungRingkasanPenjualan,
  hitungRingkasanStok,
  hitungSelisihHarga,
} from '../types/inventory';

interface DashboardViewProps {
  items: BarangItem[];
  sales: PenjualanItem[];
  lowStockThreshold: number;
  isUpdatingThreshold?: boolean;
  onUpdateLowStockThreshold: (threshold: number) => Promise<boolean> | boolean;
  onNavigateToData: () => void;
  onNavigateToLowStockBarang: () => void;
  onNavigateToKasir: () => void;
  onOpenAddModal: () => void;
  onOpenKoreksiHpp: (item: BarangItem) => void;
}

export function DashboardView({
  items,
  sales,
  lowStockThreshold,
  isUpdatingThreshold = false,
  onUpdateLowStockThreshold,
  onNavigateToData,
  onNavigateToLowStockBarang,
  onNavigateToKasir,
  onOpenAddModal,
  onOpenKoreksiHpp,
}: DashboardViewProps) {
  const [isEditingThreshold, setIsEditingThreshold] = useState(false);
  const [thresholdInput, setThresholdInput] = useState(String(lowStockThreshold));
  const [thresholdError, setThresholdError] = useState<string | null>(null);

  useEffect(() => {
    if (!isEditingThreshold) {
      setThresholdInput(String(lowStockThreshold));
    }
  }, [lowStockThreshold, isEditingThreshold]);

  const ringkasan = useMemo(() => hitungRingkasanStok(items), [items]);
  const ringkasanPenjualan = useMemo(() => hitungRingkasanPenjualan(sales), [sales]);
  const lowStockSummary = useMemo(
    () => hitungPeringatanStok(items, lowStockThreshold),
    [items, lowStockThreshold]
  );

  const previewItems = items.slice(0, 6);
  const previewAlertItems = lowStockSummary.alertItems.slice(0, 8);
  const hasOutOfStock = lowStockSummary.outOfStockItems.length > 0;
  const hasLowStockAlerts = lowStockSummary.alertItems.length > 0;

  async function handleSaveThreshold(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = Number(thresholdInput.trim());
    if (
      !thresholdInput.trim() ||
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed < MIN_LOW_STOCK_THRESHOLD ||
      parsed > MAX_LOW_STOCK_THRESHOLD
    ) {
      setThresholdError(
        `Masukkan bilangan bulat ${MIN_LOW_STOCK_THRESHOLD}–${formatAngka(MAX_LOW_STOCK_THRESHOLD)}.`
      );
      return;
    }

    setThresholdError(null);
    const ok = await onUpdateLowStockThreshold(parsed);
    if (ok) {
      setIsEditingThreshold(false);
    }
  }

  function renderThresholdControl() {
    if (!isEditingThreshold) {
      return (
        <button
          type="button"
          onClick={() => {
            setThresholdInput(String(lowStockThreshold));
            setThresholdError(null);
            setIsEditingThreshold(true);
          }}
          className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
        >
          <Settings2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
          <span>
            Batas Alert: <strong className="font-mono tabular-nums">{formatAngka(lowStockThreshold)}</strong> unit
          </span>
        </button>
      );
    }

    return (
      <form onSubmit={handleSaveThreshold} className="flex flex-wrap items-center gap-2">
        <label htmlFor="dashboard-low-stock-threshold" className="text-xs font-medium text-slate-700">
          Batas ≤
        </label>
        <input
          id="dashboard-low-stock-threshold"
          type="number"
          min={MIN_LOW_STOCK_THRESHOLD}
          max={MAX_LOW_STOCK_THRESHOLD}
          step={1}
          disabled={isUpdatingThreshold}
          value={thresholdInput}
          onChange={(e) => {
            setThresholdInput(e.target.value);
            if (thresholdError) setThresholdError(null);
          }}
          className="min-h-[38px] w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right font-mono text-sm font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
        />
        <span className="text-xs text-slate-600">unit</span>
        <button
          type="submit"
          disabled={isUpdatingThreshold}
          className="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400"
        >
          {isUpdatingThreshold ? 'Menyimpan...' : 'Simpan'}
        </button>
        <button
          type="button"
          disabled={isUpdatingThreshold}
          onClick={() => {
            setIsEditingThreshold(false);
            setThresholdError(null);
            setThresholdInput(String(lowStockThreshold));
          }}
          className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          Batal
        </button>
        {thresholdError && (
          <p role="alert" className="w-full text-xs font-medium text-red-600">
            {thresholdError}
          </p>
        )}
      </form>
    );
  }

  return (
    <div className="space-y-8">
      {items.length > 0 && hasLowStockAlerts && (
        <section
          aria-labelledby="alert-stok-heading"
          className={`overflow-hidden rounded-xl border bg-white ${
            hasOutOfStock ? 'border-red-200' : 'border-amber-200'
          }`}
        >
          <div
            className={`flex flex-col gap-3 border-b px-5 py-4 lg:flex-row lg:items-center lg:justify-between ${
              hasOutOfStock
                ? 'border-red-200/80 bg-red-50/60'
                : 'border-amber-200/80 bg-amber-50/70'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  hasOutOfStock
                    ? 'bg-red-100 text-red-700'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {hasOutOfStock ? (
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                )}
              </div>
              <div>
                <h2 id="alert-stok-heading" className="text-base font-semibold text-slate-900">
                  Peringatan Sisa Stok Sedikit &amp; Habis
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {lowStockSummary.outOfStockItems.length > 0 && (
                    <span className="font-semibold text-red-700">
                      <span className="font-mono tabular-nums">
                        {formatAngka(lowStockSummary.outOfStockItems.length)}
                      </span>{' '}
                      produk stok habis
                    </span>
                  )}
                  {lowStockSummary.outOfStockItems.length > 0 &&
                    lowStockSummary.lowStockItems.length > 0 && (
                      <span aria-hidden="true"> · </span>
                    )}
                  {lowStockSummary.lowStockItems.length > 0 && (
                    <span className="font-semibold text-amber-800">
                      <span className="font-mono tabular-nums">
                        {formatAngka(lowStockSummary.lowStockItems.length)}
                      </span>{' '}
                      {lowStockSummary.hasCustomAlertItems ? (
                        <>
                          produk sisa sedikit (default ≤{' '}
                          <span className="font-mono tabular-nums">
                            {formatAngka(lowStockSummary.threshold)}
                          </span>{' '}
                          / batas per produk)
                        </>
                      ) : (
                        <>
                          produk sisa ≤{' '}
                          <span className="font-mono tabular-nums">
                            {formatAngka(lowStockSummary.threshold)}
                          </span>{' '}
                          unit
                        </>
                      )}
                    </span>
                  )}
                  <span aria-hidden="true"> · </span>
                  <span>Segera lakukan restok atau susun daftar belanja grosir.</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {renderThresholdControl()}
              <button
                type="button"
                onClick={onNavigateToLowStockBarang}
                className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <span>Lihat &amp; Belanja Stok</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th scope="col" className="px-5 py-2.5">
                    Nama Barang
                  </th>
                  <th scope="col" className="px-4 py-2.5">
                    Status Stok
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right">
                    Sisa Stok
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right">
                    HPP Modal
                  </th>
                  <th scope="col" className="px-5 py-2.5 text-right">
                    Tindakan
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewAlertItems.map((item) => {
                  const status = getBarangLowStockStatus(item, lowStockSummary.threshold);
                  const isTimbang = Boolean(item.timbangConfig);
                  const effectiveThreshold = getEffectiveLowStockThreshold(
                    item.batasAlert,
                    lowStockSummary.threshold,
                    isTimbang
                  );
                  const isHabis = status === 'habis';
                  return (
                    <tr
                      key={item.id}
                      className={isHabis ? 'bg-red-50/30 hover:bg-red-50/50' : 'hover:bg-amber-50/35'}
                    >
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900">{item.nama}</div>
                        {item.keterangan && (
                          <div className="mt-0.5 truncate text-xs text-slate-500">
                            {item.keterangan}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {isHabis ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Stok Habis</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Sisa Sedikit</span>
                          </span>
                        )}
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {item.batasAlert !== null ? 'Batas khusus: ' : 'Default: '}
                          <span className="font-mono tabular-nums">
                            {isTimbang
                              ? formatBeratGram(effectiveThreshold)
                              : `${formatAngka(effectiveThreshold)} ${item.eceranConfig ? 'bks' : 'unit'}`}
                          </span>
                        </div>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          isHabis ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {isTimbang || item.eceranConfig
                          ? formatStokRokokDisplay(item)
                          : `${formatAngka(item.stok)} unit`}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {formatRupiah(item.hargaModal)}
                        {isTimbang ? '/kg' : ''}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenKoreksiHpp(item)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Tambah Stok</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {lowStockSummary.alertItems.length > previewAlertItems.length && (
            <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
              Menampilkan{' '}
              <span className="font-mono font-medium tabular-nums">
                {previewAlertItems.length}
              </span>{' '}
              dari{' '}
              <span className="font-mono font-semibold tabular-nums">
                {lowStockSummary.alertItems.length}
              </span>{' '}
              produk dengan stok menipis atau habis.{' '}
              <button
                type="button"
                onClick={onNavigateToLowStockBarang}
                className="font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
              >
                Lihat seluruh daftar peringatan
              </button>
            </div>
          )}
        </section>
      )}

      {items.length > 0 && !hasLowStockAlerts && (
        <section
          aria-label="Status pemantauan stok"
          className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-2.5 text-xs text-slate-600">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>
              Semua stok barang aman — berada di atas batas alert
              {lowStockSummary.hasCustomAlertItems ? (
                <>
                  {' '}
                  (default{' '}
                  <strong className="font-mono text-slate-900 tabular-nums">
                    {formatAngka(lowStockSummary.threshold)}
                  </strong>{' '}
                  unit &amp; batas khusus per produk).
                </>
              ) : (
                <>
                  {' '}
                  ≤{' '}
                  <strong className="font-mono text-slate-900 tabular-nums">
                    {formatAngka(lowStockSummary.threshold)}
                  </strong>{' '}
                  unit.
                </>
              )}
            </span>
          </div>
          <div className="shrink-0">{renderThresholdControl()}</div>
        </section>
      )}

      <section aria-labelledby="ringkasan-heading">
        <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 id="ringkasan-heading" className="text-base font-semibold text-slate-900">
            Ringkasan Persediaan
          </h2>
          <p className="text-xs text-slate-500">
            Diperbarui otomatis berdasarkan seluruh data barang yang tersimpan
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Jenis Barang</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatAngka(ringkasan.totalJenisBarang)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">Produk tercatat di toko</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Seluruh Stok</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {ringkasan.totalSeluruhStok === 0 && ringkasan.totalGramTimbang > 0
                ? formatBeratGram(ringkasan.totalGramTimbang)
                : formatAngka(ringkasan.totalSeluruhStok)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              {ringkasan.totalSeluruhStok === 0 && ringkasan.totalGramTimbang > 0
                ? `Total berat ${formatAngka(ringkasan.totalJenisTimbang)} produk timbangan`
                : ringkasan.totalGramTimbang > 0
                  ? `+ ${formatBeratGram(ringkasan.totalGramTimbang)} (${formatAngka(ringkasan.totalJenisTimbang)} timbangan)`
                  : 'Jumlah unit stok tersedia'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Nilai Modal Persediaan</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(ringkasan.totalNilaiModal)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">Akumulasi harga modal × stok</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Estimasi Keuntungan Stok</p>
            <p
              className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                ringkasan.estimasiKeuntungan > 0
                  ? 'text-emerald-700'
                  : ringkasan.estimasiKeuntungan < 0
                    ? 'text-red-600'
                    : 'text-slate-900'
              }`}
            >
              {formatRupiah(ringkasan.estimasiKeuntungan)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">Jika seluruh stok terjual</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="ringkasan-penjualan-heading">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="ringkasan-penjualan-heading"
              className="text-base font-semibold text-slate-900"
            >
              Ringkasan Barang Terjual
            </h2>
            <p className="text-xs text-slate-500">
              Tersinkron langsung dengan catatan kasir dan pengurangan stok
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateToKasir}
            className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 self-start whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 sm:self-auto"
          >
            <span>Buka Kasir</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Barang Terjual</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {ringkasanPenjualan.totalUnitTerjual === 0 &&
              ringkasanPenjualan.totalGramTerjual > 0
                ? formatBeratGram(ringkasanPenjualan.totalGramTerjual)
                : formatAngka(ringkasanPenjualan.totalUnitTerjual)}
            </p>
            {ringkasanPenjualan.totalUnitTerjual > 0 &&
              ringkasanPenjualan.totalGramTerjual > 0 && (
                <p className="mt-0.5 font-mono text-xs font-medium text-emerald-700 tabular-nums">
                  + {formatBeratGram(ringkasanPenjualan.totalGramTerjual)}
                </p>
              )}
            <p className="mt-1.5 text-xs text-slate-500">
              Hari ini:{' '}
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {ringkasanPenjualan.unitTerjualHariIni > 0 &&
                ringkasanPenjualan.gramTerjualHariIni > 0
                  ? `${formatAngka(ringkasanPenjualan.unitTerjualHariIni)} unit + ${formatBeratGram(ringkasanPenjualan.gramTerjualHariIni)}`
                  : ringkasanPenjualan.gramTerjualHariIni > 0
                    ? formatBeratGram(ringkasanPenjualan.gramTerjualHariIni)
                    : `${formatAngka(ringkasanPenjualan.unitTerjualHariIni)} unit`}
              </span>
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Penjualan Terjual</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatRupiah(ringkasanPenjualan.totalOmzet)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Hari ini:{' '}
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatRupiah(ringkasanPenjualan.omzetHariIni)}
              </span>
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Keuntungan Barang Terjual</p>
            <p
              className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                ringkasanPenjualan.totalKeuntunganTerjual > 0
                  ? 'text-emerald-700'
                  : ringkasanPenjualan.totalKeuntunganTerjual < 0
                    ? 'text-red-600'
                    : 'text-slate-900'
              }`}
            >
              {formatRupiah(ringkasanPenjualan.totalKeuntunganTerjual)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Hari ini:{' '}
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatRupiah(ringkasanPenjualan.keuntunganHariIni)}
              </span>
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="daftar-ringkas-heading"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="daftar-ringkas-heading" className="text-base font-semibold text-slate-900">
              Ikhtisar Nilai Stok Barang
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Menampilkan nilai modal dan potensi keuntungan per jenis barang
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateToData}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            <span>Kelola Data Barang</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {items.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">Belum ada data barang</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              Tambahkan barang pertama Anda untuk melihat ringkasan modal persediaan dan estimasi keuntungan stok.
            </p>
            <div className="mt-5">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tambah Barang</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th scope="col" className="px-5 py-3">
                    Nama Barang
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Stok
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Selisih / Unit
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Nilai Modal
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Estimasi Keuntungan
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewItems.map((item) => {
                  const selisih = hitungSelisihHarga(item.hargaJual, item.hargaModal);
                  const effectiveStok = getEffectiveStokBungkus(item);
                  const nilaiModal = Math.round(
                    hitungNilaiModalItem(item.hargaModal, effectiveStok)
                  );
                  const estimasiUntung = Math.round(
                    hitungEstimasiKeuntunganItem(item.hargaJual, item.hargaModal, effectiveStok)
                  );
                  const stockStatus = getBarangLowStockStatus(item, lowStockThreshold);

                  return (
                    <tr key={item.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900">{item.nama}</div>
                        {item.tags.length > 0 && (
                          <div className="mt-0.5 text-xs text-slate-500">
                            {item.tags.join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <span
                          className={
                            stockStatus === 'habis'
                              ? 'font-semibold text-red-700'
                              : stockStatus === 'menipis'
                                ? 'font-semibold text-amber-700'
                                : 'text-slate-700'
                          }
                        >
                          {formatStokRokokDisplay(item)}
                        </span>
                        {stockStatus === 'habis' && (
                          <div className="text-[11px] font-sans font-medium text-red-600">
                            Habis
                          </div>
                        )}
                        {stockStatus === 'menipis' && (
                          <div className="text-[11px] font-sans font-medium text-amber-700">
                            Menipis
                          </div>
                        )}
                        {item.batasAlert !== null && (
                          <div className="text-[11px] font-sans text-slate-400">
                            Batas:{' '}
                            <span className="font-mono tabular-nums">
                              {item.timbangConfig
                                ? formatBeratGram(item.batasAlert)
                                : `${formatAngka(item.batasAlert)}${item.eceranConfig ? ' bks' : ''}`}
                            </span>
                          </div>
                        )}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums ${
                          selisih > 0
                            ? 'text-emerald-700'
                            : selisih < 0
                              ? 'text-red-600'
                              : 'text-slate-600'
                        }`}
                      >
                        {formatRupiah(selisih)}
                        {item.timbangConfig ? '/kg' : ''}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {formatRupiah(nilaiModal)}
                      </td>
                      <td
                        className={`px-5 py-3 text-right font-mono font-medium tabular-nums ${
                          estimasiUntung > 0
                            ? 'text-emerald-700'
                            : estimasiUntung < 0
                              ? 'text-red-600'
                              : 'text-slate-700'
                        }`}
                      >
                        {formatRupiah(estimasiUntung)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {items.length > previewItems.length && (
              <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                Menampilkan {previewItems.length} dari {items.length} jenis barang. Buka halaman{' '}
                <button
                  type="button"
                  onClick={onNavigateToData}
                  className="font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
                >
                  Data Barang
                </button>{' '}
                untuk melihat seluruh daftar.
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
