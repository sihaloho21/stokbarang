import { History, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  BarangItem,
  JejakWacItem,
  JejakWacSumber,
  formatAngka,
  formatBeratGram,
  formatRupiah,
  formatTanggalJam,
} from '../types/inventory';

interface JejakWacModalProps {
  isOpen: boolean;
  logs: JejakWacItem[];
  items?: BarangItem[];
  onClose: () => void;
}

function formatSumberLabel(sumber: JejakWacSumber): string {
  if (sumber === 'belanja_masuk') return 'Belanja Masuk';
  if (sumber === 'stok_awal') return 'Stok Awal';
  return 'Koreksi Resmi';
}

export function JejakWacModal({
  isOpen,
  logs,
  items = [],
  onClose,
}: JejakWacModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSumber, setFilterSumber] = useState<'semua' | JejakWacSumber>('semua');

  const timbangItemIdSet = useMemo(
    () =>
      new Set(
        items.filter((item) => Boolean(item.timbangConfig)).map((item) => item.id)
      ),
    [items]
  );

  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery('');
    setFilterSumber('semua');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (filterSumber !== 'semua' && log.sumber !== filterSumber) return false;
      if (!q) return true;
      return (
        log.namaBarang.toLowerCase().includes(q) ||
        log.alasan.toLowerCase().includes(q)
      );
    });
  }, [logs, searchQuery, filterSumber]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="jejak-wac-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <History className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="jejak-wac-title" className="text-base font-semibold text-slate-900">
                Jejak WAC &amp; Riwayat Koreksi HPP
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Catatan permanen seluruh perubahan harga modal rata-rata (Weighted Average Cost) barang toko.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Jejak WAC"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari barang atau alasan..."
              aria-label="Cari di Jejak WAC"
              className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-8 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterSumber}
              onChange={(e) =>
                setFilterSumber(e.target.value as 'semua' | JejakWacSumber)
              }
              aria-label="Filter sumber WAC"
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
            >
              <option value="semua">Semua Sumber ({formatAngka(logs.length)})</option>
              <option value="koreksi_resmi">Koreksi Resmi</option>
              <option value="belanja_masuk">Belanja Masuk</option>
              <option value="stok_awal">Stok Awal</option>
            </select>
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {filteredLogs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 px-4 py-12 text-center">
              <p className="text-sm font-medium text-slate-900">
                Belum ada riwayat Jejak WAC
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Riwayat akan terisi otomatis saat menambah barang, menyetujui belanja masuk, atau melakukan Koreksi HPP Resmi.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 font-medium text-slate-600">
                    <th scope="col" className="px-4 py-3">
                      Waktu
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Nama Barang
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Sumber
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      Harga Beli Baru
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      HPP Lama → WAC Baru
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      Perubahan Stok
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Alasan / Catatan
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.map((log) => {
                    const isTimbang = timbangItemIdSet.has(log.barangId);
                    return (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                          {formatTanggalJam(log.createdAtIso)}
                        </td>
                        <td className="px-3 py-3 font-medium text-slate-900">
                          {log.namaBarang}
                        </td>
                        <td className="px-3 py-3 font-medium text-slate-700 whitespace-nowrap">
                          {formatSumberLabel(log.sumber)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {formatRupiah(log.hargaBeliBaru)}
                          {isTimbang && (
                            <span className="font-sans text-[10px] text-slate-400">
                              /kg
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="text-slate-500">
                            {formatRupiah(log.hppSebelumnya)}
                          </span>{' '}
                          <span aria-hidden="true">→</span>{' '}
                          <span className="font-semibold text-emerald-700">
                            {formatRupiah(log.hppBaru)}
                            {isTimbang && (
                              <span className="font-sans text-[10px] font-normal text-slate-500">
                                /kg
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {isTimbang
                            ? formatBeratGram(log.stokSebelumnya)
                            : formatAngka(log.stokSebelumnya)}{' '}
                          →{' '}
                          <span className="font-semibold text-slate-900">
                            {isTimbang
                              ? formatBeratGram(log.stokSesudah)
                              : formatAngka(log.stokSesudah)}
                          </span>
                          {log.qtyMasuk > 0
                            ? isTimbang
                              ? ` (+${formatBeratGram(log.qtyMasuk)})`
                              : ` (+${formatAngka(log.qtyMasuk)})`
                            : ''}
                        </td>
                        <td className="max-w-[240px] px-4 py-3 text-slate-600">
                          {log.alasan || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-200 px-5 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
