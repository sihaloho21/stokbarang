import { ArrowRight, Plus } from 'lucide-react';
import {
  BarangItem,
  PenjualanItem,
  formatAngka,
  formatRupiah,
  hitungEstimasiKeuntunganItem,
  hitungNilaiModalItem,
  hitungRingkasanPenjualan,
  hitungRingkasanStok,
  hitungSelisihHarga,
} from '../types/inventory';

interface DashboardViewProps {
  items: BarangItem[];
  sales: PenjualanItem[];
  onNavigateToData: () => void;
  onNavigateToKasir: () => void;
  onOpenAddModal: () => void;
}

export function DashboardView({
  items,
  sales,
  onNavigateToData,
  onNavigateToKasir,
  onOpenAddModal,
}: DashboardViewProps) {
  const ringkasan = hitungRingkasanStok(items);
  const ringkasanPenjualan = hitungRingkasanPenjualan(sales);
  const previewItems = items.slice(0, 6);

  return (
    <div className="space-y-8">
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
              {formatAngka(ringkasan.totalSeluruhStok)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">Jumlah unit stok tersedia</p>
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
              {formatAngka(ringkasanPenjualan.totalUnitTerjual)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Hari ini:{' '}
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {formatAngka(ringkasanPenjualan.unitTerjualHariIni)}
              </span>{' '}
              unit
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
                  const nilaiModal = hitungNilaiModalItem(item.hargaModal, item.stok);
                  const estimasiUntung = hitungEstimasiKeuntunganItem(
                    item.hargaJual,
                    item.hargaModal,
                    item.stok
                  );

                  return (
                    <tr key={item.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900">{item.nama}</div>
                        {item.tags.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.tags.map((tag) => (
                              <span
                                key={tag}
                                className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {formatAngka(item.stok)}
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
