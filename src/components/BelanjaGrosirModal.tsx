import { AlertCircle, BookmarkPlus, Check, Copy, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  BarangItem,
  CreateDraftBelanjaItemPayload,
  SLOP_MULTIPLIER,
  SatuanBelanja,
  formatAngka,
  formatRupiah,
} from '../types/inventory';

export type { SatuanBelanja };

interface BelanjaRowState {
  qtyRaw: string;
  satuan: SatuanBelanja;
}

interface BelanjaGrosirModalProps {
  isOpen: boolean;
  selectedItems: BarangItem[];
  isSavingDraft?: boolean;
  onClose: () => void;
  onRemoveItem: (barangId: string) => void;
  onSaveDraft: (
    catatan: string,
    items: CreateDraftBelanjaItemPayload[]
  ) => Promise<boolean>;
}

const MAX_QTY = 1_000_000;

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return NaN;
  const num = Number(trimmed);
  return Number.isInteger(num) ? num : NaN;
}

function formatSatuanLabel(satuan: SatuanBelanja): string {
  return satuan === 'slop' ? 'Slop' : 'Bungkus';
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to execCommand below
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

export function BelanjaGrosirModal({
  isOpen,
  selectedItems,
  isSavingDraft = false,
  onClose,
  onRemoveItem,
  onSaveDraft,
}: BelanjaGrosirModalProps) {
  const [rowStates, setRowStates] = useState<Record<string, BelanjaRowState>>({});
  const [catatan, setCatatan] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  // Sinkronkan state baris saat daftar barang terpilih berubah atau modal dibuka
  useEffect(() => {
    if (!isOpen) {
      setShowErrors(false);
      setCopyStatus('idle');
      setCatatan('');
      return;
    }

    setRowStates((prev) => {
      const next: Record<string, BelanjaRowState> = {};
      for (const item of selectedItems) {
        next[item.id] = prev[item.id] ?? { qtyRaw: '', satuan: 'bungkus' };
      }
      return next;
    });
  }, [isOpen, selectedItems]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSavingDraft) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSavingDraft, onClose]);

  useEffect(() => {
    if (copyStatus !== 'copied') return;
    const timer = window.setTimeout(() => {
      setCopyStatus('idle');
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  const computedRows = useMemo(() => {
    return selectedItems.map((item) => {
      const state = rowStates[item.id] ?? { qtyRaw: '', satuan: 'bungkus' as SatuanBelanja };
      const parsedQty = parsePositiveInt(state.qtyRaw);
      const isValid =
        parsedQty !== null &&
        Number.isInteger(parsedQty) &&
        parsedQty >= 1 &&
        parsedQty <= MAX_QTY;
      const multiplier = state.satuan === 'slop' ? SLOP_MULTIPLIER : 1;
      const validQty = isValid ? parsedQty : 0;
      const totalBungkus = validQty * multiplier;
      const subtotalModal = item.hargaModal * totalBungkus;

      let errorMessage: string | null = null;
      if (parsedQty === null) {
        errorMessage = 'Isi jumlah qty.';
      } else if (!Number.isFinite(parsedQty) || !Number.isInteger(parsedQty)) {
        errorMessage = 'Qty harus bilangan bulat.';
      } else if (parsedQty < 1) {
        errorMessage = 'Qty minimal 1.';
      } else if (parsedQty > MAX_QTY) {
        errorMessage = 'Qty terlalu besar.';
      }

      return {
        item,
        qtyRaw: state.qtyRaw,
        satuan: state.satuan,
        isValid,
        validQty,
        totalBungkus,
        subtotalModal,
        errorMessage,
      };
    });
  }, [selectedItems, rowStates]);

  const summary = useMemo(() => {
    let totalBelanjaModal = 0;
    let totalBungkus = 0;
    let filledCount = 0;

    for (const row of computedRows) {
      if (row.isValid) {
        filledCount += 1;
        totalBungkus += row.totalBungkus;
        totalBelanjaModal += row.subtotalModal;
      }
    }

    const allComplete =
      computedRows.length > 0 && computedRows.every((row) => row.isValid);

    const whatsappText = computedRows
      .filter((row) => row.isValid)
      .map(
        (row) =>
          `${row.item.nama} | ${formatAngka(row.validQty)} ${formatSatuanLabel(row.satuan)}`
      )
      .join('\n');

    return {
      totalBelanjaModal,
      totalBungkus,
      filledCount,
      allComplete,
      whatsappText,
    };
  }, [computedRows]);

  if (!isOpen) return null;

  function handleQtyChange(barangId: string, qtyRaw: string) {
    setCopyStatus('idle');
    setRowStates((prev) => ({
      ...prev,
      [barangId]: {
        qtyRaw,
        satuan: prev[barangId]?.satuan ?? 'bungkus',
      },
    }));
  }

  function handleSatuanChange(barangId: string, satuan: SatuanBelanja) {
    setCopyStatus('idle');
    setRowStates((prev) => ({
      ...prev,
      [barangId]: {
        qtyRaw: prev[barangId]?.qtyRaw ?? '',
        satuan,
      },
    }));
  }

  async function handleCopyWhatsApp() {
    if (!summary.allComplete) {
      setShowErrors(true);
      setCopyStatus('idle');
      return;
    }

    const ok = await copyTextToClipboard(summary.whatsappText);
    setCopyStatus(ok ? 'copied' : 'error');
  }

  async function handleSaveAsDraft() {
    if (!summary.allComplete) {
      setShowErrors(true);
      return;
    }

    const payload: CreateDraftBelanjaItemPayload[] = computedRows.map((row) => ({
      barangId: row.item.id,
      namaBarang: row.item.nama,
      hargaModal: row.item.hargaModal,
      qty: row.validQty,
      satuan: row.satuan,
    }));

    const ok = await onSaveDraft(catatan.trim(), payload);
    if (ok) {
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="belanja-modal-title"
      onClick={() => {
        if (!isSavingDraft) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Modal */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div>
            <h2 id="belanja-modal-title" className="text-base font-semibold text-slate-900">
              Daftar Belanja Grosir / Supplier
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Isi QTY belanja tiap barang, salin untuk WhatsApp, lalu simpan sebagai draft agar nanti bisa diteruskan ke stok barang.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSavingDraft}
            aria-label="Tutup daftar belanja"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Isi Daftar Belanja */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {computedRows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center">
              <p className="text-sm font-medium text-slate-900">
                Belum ada barang dalam daftar belanja
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Tutup jendela ini dan centang barang yang ingin dibeli dari tabel Daftar Barang.
              </p>
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor="belanja-catatan-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Catatan / Nama Grosir (Opsional)
                </label>
                <input
                  id="belanja-catatan-input"
                  type="text"
                  maxLength={200}
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  disabled={isSavingDraft}
                  placeholder="Contoh: Grosir Sumber Jaya / Belanja Mingguan"
                  className="mt-1.5 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[580px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-600">
                      <th scope="col" className="px-4 py-3">
                        Nama Barang
                      </th>
                      <th scope="col" className="px-3 py-3">
                        QTY Belanja
                      </th>
                      <th scope="col" className="px-3 py-3">
                        Satuan
                      </th>
                      <th scope="col" className="px-3 py-3 text-right">
                        Total Modal
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Hapus
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {computedRows.map((row) => {
                      const hasError = showErrors && !row.isValid;
                      return (
                        <tr key={row.item.id} className="align-top hover:bg-slate-50/60">
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">{row.item.nama}</p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              Modal/bks:{' '}
                              <span className="font-mono text-slate-700 tabular-nums">
                                {formatRupiah(row.item.hargaModal)}
                              </span>
                              <span aria-hidden="true"> · </span>
                              Stok toko:{' '}
                              <span className="font-mono text-slate-700 tabular-nums">
                                {formatAngka(row.item.stok)}
                              </span>
                            </p>
                          </td>

                          <td className="px-3 py-2.5">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={row.qtyRaw}
                              disabled={isSavingDraft}
                              onChange={(e) =>
                                handleQtyChange(row.item.id, e.target.value)
                              }
                              placeholder="0"
                              aria-label={`QTY belanja ${row.item.nama}`}
                              aria-invalid={hasError}
                              className={`min-h-[38px] w-24 rounded-lg border bg-white px-2.5 py-1.5 text-center font-mono text-sm font-semibold text-slate-900 tabular-nums placeholder:text-slate-400 focus:ring-2 focus:outline-none disabled:bg-slate-50 ${
                                hasError
                                  ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                                  : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                              }`}
                            />
                            {hasError && row.errorMessage && (
                              <p
                                role="alert"
                                className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-600"
                              >
                                <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>{row.errorMessage}</span>
                              </p>
                            )}
                          </td>

                          <td className="px-3 py-2.5">
                            <select
                              value={row.satuan}
                              disabled={isSavingDraft}
                              onChange={(e) =>
                                handleSatuanChange(
                                  row.item.id,
                                  e.target.value as SatuanBelanja
                                )
                              }
                              aria-label={`Satuan belanja ${row.item.nama}`}
                              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none disabled:bg-slate-50"
                            >
                              <option value="bungkus">Bungkus (×1)</option>
                              <option value="slop">Slop (10 bks)</option>
                            </select>
                          </td>

                          <td className="px-3 py-3 text-right">
                            {row.isValid ? (
                              <div>
                                <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                                  {formatRupiah(row.subtotalModal)}
                                </p>
                                <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                  {formatAngka(row.totalBungkus)} bungkus
                                </p>
                              </div>
                            ) : (
                              <span className="font-mono text-xs text-slate-400">—</span>
                            )}
                          </td>

                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              disabled={isSavingDraft}
                              onClick={() => onRemoveItem(row.item.id)}
                              aria-label={`Hapus ${row.item.nama} dari daftar belanja`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Ringkasan Total Belanja & Pratinjau WhatsApp */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <p className="text-xs font-medium text-slate-600">
                    Pratinjau Teks untuk WhatsApp
                  </p>
                  {summary.whatsappText ? (
                    <pre className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-800">
                      {summary.whatsappText}
                    </pre>
                  ) : (
                    <p className="mt-2 text-xs text-slate-400">
                      Isi QTY barang di atas untuk melihat format teks (Nama Barang | QTY Satuan).
                    </p>
                  )}
                </div>

                <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2 text-slate-600">
                      <span>Barang terisi QTY</span>
                      <span className="font-mono font-medium text-slate-900 tabular-nums">
                        {formatAngka(summary.filledCount)} / {formatAngka(computedRows.length)} barang
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-600">
                      <span>Total kuantitas</span>
                      <span className="font-mono font-medium text-slate-900 tabular-nums">
                        {formatAngka(summary.totalBungkus)} bungkus
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-slate-200 pt-3">
                    <span className="text-xs font-semibold text-slate-700">
                      Total Belanja (Modal)
                    </span>
                    <span className="font-mono text-xl font-semibold tracking-tight text-emerald-700 tabular-nums">
                      {formatRupiah(summary.totalBelanjaModal)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          {showErrors && !summary.allComplete && computedRows.length > 0 && (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-xs font-medium text-red-600"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Lengkapi QTY semua barang terlebih dahulu sebelum menyalin atau menyimpan draft.</span>
            </p>
          )}

          {copyStatus === 'copied' && (
            <p
              role="status"
              className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-800"
            >
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Teks daftar belanja berhasil disalin untuk WhatsApp. Klik &ldquo;Simpan sebagai Draft&rdquo; agar nanti dapat diproses ke stok barang.
              </span>
            </p>
          )}

          {copyStatus === 'error' && (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-xs font-medium text-red-600"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Gagal menyalin otomatis. Silakan salin manual dari kotak pratinjau.</span>
            </p>
          )}
        </div>

        {/* Footer Modal */}
        <div className="flex flex-col-reverse gap-2.5 border-t border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={onClose}
            disabled={isSavingDraft}
            className="min-h-[40px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={() => void handleCopyWhatsApp()}
            disabled={computedRows.length === 0 || isSavingDraft}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            {copyStatus === 'copied' ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Berhasil Disalin</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Salin Nama Produk &amp; QTY</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => void handleSaveAsDraft()}
            disabled={computedRows.length === 0 || isSavingDraft}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
            <span>{isSavingDraft ? 'Menyimpan Draft...' : 'Simpan sebagai Draft'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
