import { AlertTriangle, X } from 'lucide-react';
import { useEffect } from 'react';
import {
  PenjualanItem,
  decodeSaleCatatan,
  formatRupiah,
  formatSaleQtyDisplay,
} from '../types/inventory';

interface CancelSaleConfirmModalProps {
  sale: PenjualanItem | null;
  isSubmitting?: boolean;
  onCancel: () => void;
  onConfirm: (sale: PenjualanItem) => void | Promise<void>;
}

export function CancelSaleConfirmModal({
  sale,
  isSubmitting = false,
  onCancel,
  onConfirm,
}: CancelSaleConfirmModalProps) {
  useEffect(() => {
    if (!sale) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onCancel();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sale, onCancel]);

  if (!sale) return null;

  const hasSaleMeta = Boolean(decodeSaleCatatan(sale.catatan).meta);
  const qtyDisplay = formatSaleQtyDisplay(sale);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-sale-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 id="cancel-sale-title" className="text-base font-semibold text-slate-900">
              Batalkan Catatan Penjualan?
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Tutup konfirmasi"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-6 py-5">
          <p className="text-sm leading-relaxed text-slate-600">
            Catatan penjualan{' '}
            <span className="font-semibold text-slate-900">&ldquo;{sale.namaBarang}&rdquo;</span>{' '}
            sebanyak{' '}
            <span className="font-mono font-medium text-slate-900 tabular-nums">
              {qtyDisplay}
            </span>
            {hasSaleMeta ? '' : ' unit'} ({formatRupiah(sale.totalPenjualan)}) akan dihapus, dan
            stok barang akan dikembalikan ke Data Barang jika barang masih terdaftar.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="min-h-[40px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            Kembali
          </button>
          <button
            type="button"
            onClick={() => onConfirm(sale)}
            disabled={isSubmitting}
            className="min-h-[40px] whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:bg-red-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
          >
            {isSubmitting ? 'Membatalkan...' : 'Ya, Batalkan'}
          </button>
        </div>
      </div>
    </div>
  );
}
