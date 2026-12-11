import { Check, Copy, FileText, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatRupiah } from '../types/inventory';
import {
  PenggajianItem,
  formatPeriodeBulan,
  formatTanggalSingkat,
} from '../types/payroll';

interface SlipGajiModalProps {
  record: PenggajianItem | null;
  onClose: () => void;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function SlipGajiModal({ record, onClose }: SlipGajiModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [record]);

  useEffect(() => {
    if (!record) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [record, onClose]);

  if (!record) return null;

  const periodeLabel = formatPeriodeBulan(record.periode);
  const statusLabel =
    record.status === 'dibayar'
      ? `Sudah Dibayar (${formatTanggalSingkat(record.tanggalBayar)})`
      : 'Belum Dibayar';

  const bonusLines = record.bonusRincian.map(
    (item) => `  - ${item.kategori}: +${formatRupiah(item.jumlah)}`
  );

  const slipText = [
    `*SLIP GAJI & BONUS TOKO*`,
    `Periode: ${periodeLabel}`,
    `Nama: ${record.namaKaryawan}`,
    `Jabatan: ${record.jabatan || '-'}`,
    `---------------------------`,
    `Gaji Pokok : ${formatRupiah(record.gajiPokok)}`,
    `Bonus      : +${formatRupiah(record.bonus)}`,
    ...bonusLines,
    ...(record.potongan > 0 ? [`Potongan   : -${formatRupiah(record.potongan)}`] : []),
    `---------------------------`,
    `Total Diterima : ${formatRupiah(record.totalGaji)}`,
    `Status         : ${statusLabel}`,
    ...(record.catatan ? [`Catatan        : ${record.catatan}`] : []),
  ].join('\n');

  async function handleCopy() {
    const ok = await copyTextToClipboard(slipText);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="slip-gaji-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="slip-gaji-title" className="text-base font-semibold text-slate-900">
                Slip Gaji &amp; Bonus
              </h2>
              <p className="text-xs text-slate-500">Periode {periodeLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup slip gaji"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="space-y-1">
            <p className="text-base font-semibold text-slate-900">{record.namaKaryawan}</p>
            <p className="text-xs text-slate-500">
              {record.jabatan || 'Karyawan'}
              <span aria-hidden="true"> · </span>
              <span
                className={
                  record.status === 'dibayar' ? 'font-medium text-emerald-700' : 'font-medium text-amber-700'
                }
              >
                {statusLabel}
              </span>
            </p>
          </div>

          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/60 px-4 py-1 text-sm">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-slate-600">Gaji Pokok</span>
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {formatRupiah(record.gajiPokok)}
              </span>
            </div>
            <div className="py-2.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Bonus</span>
                <span className="font-mono font-medium text-emerald-700 tabular-nums">
                  +{formatRupiah(record.bonus)}
                </span>
              </div>
              {record.bonusRincian.length > 0 && (
                <div className="mt-1.5 space-y-1 pl-3 text-xs text-slate-500">
                  {record.bonusRincian.map((item) => (
                    <div
                      key={item.kategori}
                      className="flex items-center justify-between gap-2"
                    >
                      <span>{item.kategori}</span>
                      <span className="font-mono tabular-nums">
                        +{formatRupiah(item.jumlah)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-slate-600">Potongan</span>
              <span className="font-mono font-medium text-red-600 tabular-nums">
                {record.potongan > 0 ? `-${formatRupiah(record.potongan)}` : 'Rp 0'}
              </span>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="font-semibold text-slate-900">Total Diterima</span>
              <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                {formatRupiah(record.totalGaji)}
              </span>
            </div>
          </div>

          {record.catatan && (
            <p className="text-xs text-slate-600">
              <span className="font-medium text-slate-700">Catatan:</span> {record.catatan}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Slip Disalin</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Salin Slip (WhatsApp)</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
