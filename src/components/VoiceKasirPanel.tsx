import { AlertCircle, Check, Mic, Plus, RotateCcw, Square, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { auth } from '../firebase';
import {
  BarangItem,
  SaleSatuanType,
  WeightSaleUnitType,
  formatAngka,
  formatBeratGram,
  formatRupiah,
  formatStokRokokDisplay,
  getTotalBatang,
  hitungPenjualanItem,
  parseBeratDesimal,
  toGramFromWeightUnit,
} from '../types/inventory';

export interface ApprovedVoiceEntry {
  barangId: string;
  jumlah: number;
  satuan?: SaleSatuanType;
}

interface VoiceReviewRow {
  localId: string;
  barangId: string;
  namaTerdeteksi: string;
  status: string;
  jumlahRaw: string;
  satuan: string;
}

interface VoiceKasirPanelProps {
  items: BarangItem[];
  disabled?: boolean;
  onApproveItems: (entries: ApprovedVoiceEntry[]) => void;
}

type VoiceStage = 'idle' | 'recording' | 'processing' | 'review';

const MAX_RECORDING_SECONDS = 45;

function pickSupportedAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(mime)
    ) {
      return mime;
    }
  }
  return undefined;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Gagal membaca hasil rekaman suara.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Gagal memproses file rekaman suara.'));
    reader.readAsDataURL(blob);
  });
}

function createLocalId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isInteger(num) && num >= 1 ? num : null;
}

function isVoiceWeightUnit(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  return (
    lower === 'kg' ||
    lower === 'kilo' ||
    lower === 'kilogram' ||
    lower === 'ons' ||
    lower === 'g' ||
    lower === 'gr' ||
    lower.includes('gram')
  );
}

function normalizeVoiceWeightUnit(raw: string): WeightSaleUnitType {
  const lower = raw.trim().toLowerCase();
  if (lower.includes('ons')) return 'ons';
  if (lower === 'g' || lower.includes('gram') || lower === 'gr') return 'gram';
  return 'kg';
}

function parseVoiceRowQty(
  jumlahRaw: string,
  matched: BarangItem | undefined,
  satuan: string
): number | null {
  if (matched?.timbangConfig) {
    const unit = normalizeVoiceWeightUnit(satuan);
    if (unit === 'gram') {
      return parsePositiveInt(jumlahRaw);
    }
    const val = parseBeratDesimal(jumlahRaw);
    if (val === null || val <= 0) return null;
    return Math.round(val * 1000) / 1000;
  }
  return parsePositiveInt(jumlahRaw);
}

export function VoiceKasirPanel({
  items,
  disabled = false,
  onApproveItems,
}: VoiceKasirPanelProps) {
  const [stage, setStage] = useState<VoiceStage>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [transcript, setTranscript] = useState<string>('');
  const [reviewRows, setReviewRows] = useState<VoiceReviewRow[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const cancelledRef = useRef<boolean>(false);
  const isRequestingMicRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const itemsRef = useRef<BarangItem[]>(items);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const itemMap = useMemo(() => {
    const map = new Map<string, BarangItem>();
    for (const item of items) {
      map.set(item.id, item);
    }
    return map;
  }, [items]);

  function stopMediaResources() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      cancelledRef.current = true;
      stopMediaResources();
    };
  }, []);

  useEffect(() => {
    if (stage === 'recording' && elapsedSeconds >= MAX_RECORDING_SECONDS) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        cancelledRef.current = false;
        mediaRecorderRef.current.stop();
      }
    }
  }, [stage, elapsedSeconds]);

  async function processAudioBlob(blob: Blob, mimeType: string) {
    if (!isMountedRef.current) return;
    setStage('processing');
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      if (blob.size < 256) {
        if (!isMountedRef.current) return;
        setStage('idle');
        setErrorMsg('Rekaman terlalu singkat. Silakan tahan dan ucapkan lebih jelas.');
        return;
      }

      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Sesi login tidak ditemukan. Silakan masuk kembali untuk menggunakan kasir suara.');
      }
      const idToken = await currentUser.getIdToken();
      if (!isMountedRef.current) return;

      const audioBase64 = await blobToBase64(blob);
      if (!isMountedRef.current) return;
      const currentItems = itemsRef.current;

      const response = await fetch('/api/voice-parse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          audioBase64,
          mimeType,
          catalog: currentItems.map((item) => ({
            id: item.id,
            nama: item.nama,
            stok: item.eceranConfig ? getTotalBatang(item) : item.stok,
            keterangan: item.keterangan,
            isTimbang: Boolean(item.timbangConfig),
          })),
        }),
      });

      const rawBody = await response.text();
      let data: {
        transcript?: string;
        items?: Array<{
          barangId?: string;
          namaTerdeteksi?: string;
          status?: string;
          jumlah?: number;
          satuan?: string;
        }>;
        message?: string;
        error?: string;
      } = {};

      if (rawBody) {
        try {
          data = JSON.parse(rawBody) as typeof data;
        } catch {
          throw new Error(
            response.ok
              ? 'Respons server tidak valid.'
              : 'Gagal terhubung ke layanan pemroses suara. Silakan coba lagi.'
          );
        }
      }

      if (!response.ok) {
        throw new Error(data.error || 'Gagal memproses rekaman suara.');
      }
      if (!isMountedRef.current) return;

      const nextTranscript = (data.transcript ?? '').trim();
      setTranscript(nextTranscript);

      const mappedRows: VoiceReviewRow[] = Array.isArray(data.items)
        ? data.items.map((entry) => {
            const matchedId = typeof entry.barangId === 'string' ? entry.barangId : '';
            const matchedItem = matchedId
              ? currentItems.find((it) => it.id === matchedId)
              : undefined;
            const rawSatuan =
              typeof entry.satuan === 'string' && entry.satuan.trim()
                ? entry.satuan.trim()
                : matchedItem?.timbangConfig
                  ? 'kg'
                  : 'bungkus';
            let normalizedSatuan = rawSatuan;
            let parsedJumlah = 1;
            const numRaw = Number(entry.jumlah);

            if (matchedItem?.timbangConfig || (!matchedItem && isVoiceWeightUnit(rawSatuan))) {
              const weightUnit = normalizeVoiceWeightUnit(rawSatuan);
              normalizedSatuan = weightUnit;
              if (Number.isFinite(numRaw) && numRaw > 0) {
                parsedJumlah =
                  weightUnit === 'gram'
                    ? Math.max(1, Math.round(numRaw))
                    : Math.round(numRaw * 1000) / 1000 || 1;
              }
            } else if (matchedItem?.eceranConfig) {
              const lower = rawSatuan.toLowerCase();
              if (lower.includes('batang') || lower.includes('btg')) {
                normalizedSatuan = 'batang';
              } else if (matchedItem.stok <= 0 && getTotalBatang(matchedItem) > 0) {
                normalizedSatuan = 'batang';
              } else {
                normalizedSatuan = 'bungkus';
              }
              parsedJumlah =
                Number.isFinite(numRaw) && numRaw >= 1 ? Math.floor(numRaw) : 1;
            } else {
              parsedJumlah =
                Number.isFinite(numRaw) && numRaw >= 1 ? Math.floor(numRaw) : 1;
            }
            return {
              localId: createLocalId(),
              barangId: matchedId,
              namaTerdeteksi:
                typeof entry.namaTerdeteksi === 'string' && entry.namaTerdeteksi.trim()
                  ? entry.namaTerdeteksi.trim()
                  : 'Barang tidak dikenal',
              status: 'Terjual',
              jumlahRaw: String(parsedJumlah),
              satuan: normalizedSatuan,
            };
          })
        : [];

      setReviewRows(mappedRows);

      if (data.message) {
        setInfoMsg(data.message);
      } else if (nextTranscript && mappedRows.length === 0) {
        setInfoMsg(
          'Tidak ditemukan barang terjual dari ucapan tersebut. Anda dapat menambah baris manual atau merekam ulang.'
        );
      }

      setStage('review');
    } catch (err) {
      if (!isMountedRef.current) return;
      setStage('idle');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal memproses rekaman suara. Silakan coba lagi.'
      );
    }
  }

  async function handleStartRecording() {
    if (disabled || stage === 'recording' || stage === 'processing' || isRequestingMicRef.current) {
      return;
    }

    setErrorMsg(null);
    setInfoMsg(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setErrorMsg('Browser atau perangkat ini tidak mendukung perekaman mikrofon.');
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      setErrorMsg('Fitur rekam suara tidak didukung oleh browser ini.');
      return;
    }

    isRequestingMicRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isMountedRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }

      streamRef.current = stream;
      chunksRef.current = [];
      cancelledRef.current = false;

      const supportedMime = pickSupportedAudioMimeType();
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      const rawResolvedMime = (recorder.mimeType || supportedMime || 'audio/webm').trim();
      const resolvedMime = rawResolvedMime.toLowerCase().startsWith('video/webm')
        ? rawResolvedMime.replace(/^video\/webm/i, 'audio/webm')
        : rawResolvedMime;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current;
        const recordedChunks = [...chunksRef.current];
        chunksRef.current = [];
        stopMediaResources();

        if (!isMountedRef.current) return;
        if (wasCancelled) {
          setStage('idle');
          return;
        }

        const audioBlob = new Blob(recordedChunks, { type: resolvedMime });
        void processAudioBlob(audioBlob, resolvedMime);
      };

      recorder.onerror = () => {
        cancelledRef.current = true;
        stopMediaResources();
        if (!isMountedRef.current) return;
        setStage('idle');
        setErrorMsg('Terjadi kesalahan saat merekam suara dari mikrofon.');
      };

      setElapsedSeconds(0);
      setStage('recording');
      recorder.start();

      timerRef.current = window.setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      stopMediaResources();
      if (!isMountedRef.current) return;
      setStage('idle');
      const errName = err instanceof DOMException ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setErrorMsg(
          'Izin mikrofon ditolak. Izinkan akses mikrofon pada browser untuk menggunakan input suara.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setErrorMsg('Mikrofon tidak ditemukan pada perangkat ini.');
      } else {
        setErrorMsg('Tidak dapat mengakses mikrofon. Pastikan mikrofon tersedia.');
      }
    } finally {
      isRequestingMicRef.current = false;
    }
  }

  function handleStopAndProcess() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      cancelledRef.current = false;
      mediaRecorderRef.current.stop();
    }
  }

  function handleCancelRecording() {
    cancelledRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      stopMediaResources();
      setStage('idle');
    }
  }

  function handleCancelReview() {
    setStage('idle');
    setTranscript('');
    setReviewRows([]);
    setErrorMsg(null);
    setInfoMsg(null);
  }

  function handleRowProductChange(localId: string, barangId: string) {
    setErrorMsg(null);
    const matched = barangId ? itemMap.get(barangId) : undefined;
    setReviewRows((prev) =>
      prev.map((row) => {
        if (row.localId !== localId) return row;
        if (matched?.timbangConfig) {
          const lower = row.satuan.toLowerCase();
          const nextSatuan: WeightSaleUnitType =
            lower.includes('ons') || lower === 'g' || lower.includes('gram') || lower === 'kg' || lower.includes('kilo')
              ? normalizeVoiceWeightUnit(row.satuan)
              : 'kg';
          return { ...row, barangId, satuan: nextSatuan };
        }
        if (matched?.eceranConfig) {
          const lower = row.satuan.toLowerCase();
          const nextSatuan: SaleSatuanType =
            lower.includes('batang') || lower.includes('btg')
              ? 'batang'
              : matched.stok <= 0 && getTotalBatang(matched) > 0
                ? 'batang'
                : 'bungkus';
          return { ...row, barangId, satuan: nextSatuan };
        }
        return { ...row, barangId, satuan: 'bungkus' };
      })
    );
  }

  function handleRowQtyChange(localId: string, jumlahRaw: string) {
    setErrorMsg(null);
    setReviewRows((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, jumlahRaw } : row))
    );
  }

  function handleRowSatuanChange(localId: string, satuan: SaleSatuanType) {
    setErrorMsg(null);
    setReviewRows((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, satuan } : row))
    );
  }

  function handleRemoveRow(localId: string) {
    setErrorMsg(null);
    setReviewRows((prev) => prev.filter((row) => row.localId !== localId));
  }

  function handleAddManualReviewRow() {
    setErrorMsg(null);
    setReviewRows((prev) => [
      ...prev,
      {
        localId: createLocalId(),
        barangId: '',
        namaTerdeteksi: 'Tambah manual',
        status: 'Terjual',
        jumlahRaw: '1',
        satuan: 'bungkus',
      },
    ]);
  }

  const rowValidations = useMemo(() => {
    const requestedPerBarang = new Map<string, number>();
    const requestedBatangPerBarang = new Map<string, number>();
    const requestedGramPerBarang = new Map<string, number>();

    for (const row of reviewRows) {
      const matched = row.barangId ? itemMap.get(row.barangId) : undefined;
      const qty = parseVoiceRowQty(row.jumlahRaw, matched, row.satuan);
      if (matched && qty !== null) {
        if (matched.timbangConfig) {
          const weightUnit = normalizeVoiceWeightUnit(row.satuan);
          const gram = toGramFromWeightUnit(qty, weightUnit);
          requestedGramPerBarang.set(
            row.barangId,
            (requestedGramPerBarang.get(row.barangId) ?? 0) + gram
          );
        } else {
          requestedPerBarang.set(
            row.barangId,
            (requestedPerBarang.get(row.barangId) ?? 0) + qty
          );
          if (matched.eceranConfig) {
            const rowSatuan: SaleSatuanType =
              row.satuan.toLowerCase().includes('batang') ||
              row.satuan.toLowerCase().includes('btg')
                ? 'batang'
                : 'bungkus';
            const batang =
              rowSatuan === 'batang' ? qty : qty * matched.eceranConfig.isiPerBungkus;
            requestedBatangPerBarang.set(
              row.barangId,
              (requestedBatangPerBarang.get(row.barangId) ?? 0) + batang
            );
          }
        }
      }
    }

    return reviewRows.map((row) => {
      const matched = row.barangId ? itemMap.get(row.barangId) : undefined;
      const qty = parseVoiceRowQty(row.jumlahRaw, matched, row.satuan);

      if (!matched) {
        return {
          valid: false,
          error: 'Pilih barang dari Data Barang.',
        };
      }
      const totalBatangAvailable = getTotalBatang(matched);
      if (totalBatangAvailable <= 0) {
        return {
          valid: false,
          error: 'Stok barang ini sedang habis.',
        };
      }
      if (matched.timbangConfig) {
        const weightUnit = normalizeVoiceWeightUnit(row.satuan);
        if (qty === null || qty <= 0) {
          return {
            valid: false,
            error:
              weightUnit === 'gram'
                ? 'Jumlah gram harus bilangan bulat minimal 1.'
                : 'Masukkan berat timbangan lebih dari 0.',
          };
        }
        const gramThisRow = toGramFromWeightUnit(qty, weightUnit);
        if (gramThisRow < 1) {
          return {
            valid: false,
            error: 'Berat minimal 1 gram.',
          };
        }
        const totalGramReq = requestedGramPerBarang.get(matched.id) ?? gramThisRow;
        if (totalGramReq > matched.stok) {
          return {
            valid: false,
            error: `Total (${formatBeratGram(totalGramReq)}) melebihi stok (${formatBeratGram(matched.stok)}).`,
          };
        }
        return { valid: true, error: null };
      }
      if (qty === null) {
        return {
          valid: false,
          error: 'Jumlah harus bilangan bulat minimal 1.',
        };
      }
      if (matched.eceranConfig) {
        const rowSatuan: SaleSatuanType =
          row.satuan.toLowerCase().includes('batang') ||
          row.satuan.toLowerCase().includes('btg')
            ? 'batang'
            : 'bungkus';
        if (rowSatuan === 'bungkus' && matched.stok <= 0) {
          return {
            valid: false,
            error: 'Stok bungkus utuh habis, pilih satuan batang.',
          };
        }
        const totalBatangReq = requestedBatangPerBarang.get(matched.id) ?? qty;
        if (totalBatangReq > totalBatangAvailable) {
          return {
            valid: false,
            error: `Total (${formatAngka(totalBatangReq)} btg) melebihi stok (${formatStokRokokDisplay(matched)}).`,
          };
        }
        return { valid: true, error: null };
      }
      const totalRequested = requestedPerBarang.get(matched.id) ?? qty;
      if (totalRequested > matched.stok) {
        return {
          valid: false,
          error: `Total jumlah (${formatAngka(totalRequested)}) melebihi stok (${formatAngka(matched.stok)}).`,
        };
      }
      return { valid: true, error: null };
    });
  }, [reviewRows, itemMap]);

  const canApprove =
    !disabled &&
    reviewRows.length > 0 &&
    rowValidations.every((validation) => validation.valid);

  function handleApproveReview() {
    if (disabled) return;
    if (!canApprove) {
      setErrorMsg('Periksa kembali barang yang dipilih dan jumlah terjual sebelum menyetujui.');
      return;
    }

    const aggregated = new Map<
      string,
      { barangId: string; jumlah: number; satuan?: SaleSatuanType }
    >();
    for (const row of reviewRows) {
      const matched = row.barangId ? itemMap.get(row.barangId) : undefined;
      const qty = parseVoiceRowQty(row.jumlahRaw, matched, row.satuan);
      if (!row.barangId || qty === null) continue;
      let satuan: SaleSatuanType | undefined;
      if (matched?.timbangConfig) {
        satuan = normalizeVoiceWeightUnit(row.satuan);
      } else if (matched?.eceranConfig) {
        satuan =
          row.satuan.toLowerCase().includes('batang') ||
          row.satuan.toLowerCase().includes('btg')
            ? 'batang'
            : 'bungkus';
      }
      const aggKey = `${row.barangId}::${satuan ?? 'default'}`;
      const existing = aggregated.get(aggKey);
      const nextSum = (existing?.jumlah ?? 0) + qty;
      aggregated.set(aggKey, {
        barangId: row.barangId,
        jumlah: matched?.timbangConfig && satuan !== 'gram'
          ? Math.round(nextSum * 1000) / 1000
          : nextSum,
        ...(satuan ? { satuan } : {}),
      });
    }

    const entries: ApprovedVoiceEntry[] = Array.from(aggregated.values());

    if (entries.length === 0) return;

    onApproveItems(entries);
    setStage('idle');
    setTranscript('');
    setReviewRows([]);
    setErrorMsg(null);
    setInfoMsg(null);
  }

  return (
    <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-3.5">
      {stage === 'idle' && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-800">Input Suara Kasir</p>
            <p className="mt-0.5 text-xs text-slate-500">
              Format ucapan:{' '}
              <span className="font-medium text-slate-700">
                Nama Barang - terjual - Qty
              </span>{' '}
              (misal:{' '}
              <span className="font-medium text-slate-700">
                &ldquo;Sampurna mild 16 terjual 3 bungkus&rdquo;
              </span>{' '}
              atau{' '}
              <span className="font-medium text-slate-700">
                &ldquo;Lele hidup terjual 1,5 kg&rdquo;
              </span>
              ). Pengucapan nama barang tidak harus sama persis.
            </p>
          </div>

          <button
            type="button"
            onClick={handleStartRecording}
            disabled={disabled}
            className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-emerald-600 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
            <span>Catat Lewat Suara</span>
          </button>
        </div>
      )}

      {stage === 'recording' && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white">
              <Mic className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-900">
                Merekam suara admin...{' '}
                <span className="font-mono text-red-600 tabular-nums">
                  {formatDuration(elapsedSeconds)}
                </span>
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Sebutkan nama barang dan jumlah terjual dengan jelas, lalu tekan Selesai.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelRecording}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-600"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Batal</span>
            </button>
            <button
              type="button"
              onClick={handleStopAndProcess}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Selesai &amp; Review</span>
            </button>
          </div>
        </div>
      )}

      {stage === 'processing' && (
        <div className="flex items-center gap-3 py-1" aria-busy="true">
          <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
          <p className="text-xs font-medium text-slate-700">
            Mengenali suara dan mencocokkan dengan Data Barang...
          </p>
        </div>
      )}

      {stage === 'review' && (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                Hasil Suara — Cek &amp; Setujui
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Periksa pencocokan barang di bawah ini. Setelah disetujui, data akan masuk otomatis ke daftar kasir.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleStartRecording}
                disabled={disabled}
                className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-emerald-600"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Rekam Ulang</span>
              </button>
              <button
                type="button"
                onClick={handleCancelReview}
                aria-label="Tutup hasil suara"
                className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-600"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {transcript && (
            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-600">
              <span className="font-medium text-slate-500">Suara terdengar: </span>
              <span className="font-medium text-slate-900">&ldquo;{transcript}&rdquo;</span>
            </div>
          )}

          {infoMsg && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
              {infoMsg}
            </p>
          )}

          {reviewRows.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th scope="col" className="px-3.5 py-2.5 font-medium">
                      Nama Barang (Suara &rarr; Data Barang)
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Qty (Satuan)
                    </th>
                    <th scope="col" className="px-3.5 py-2.5 text-right font-medium">
                      Hapus
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reviewRows.map((row, index) => {
                    const validation = rowValidations[index];
                    const matched = row.barangId ? itemMap.get(row.barangId) : undefined;
                    const rowWeightSatuan = normalizeVoiceWeightUnit(row.satuan);
                    const rowSatuan: SaleSatuanType =
                      row.satuan.toLowerCase().includes('batang') ||
                      row.satuan.toLowerCase().includes('btg')
                        ? 'batang'
                        : 'bungkus';
                    const parsedTimbangQty = matched?.timbangConfig
                      ? parseVoiceRowQty(row.jumlahRaw, matched, rowWeightSatuan)
                      : null;
                    const timbangCalc =
                      matched?.timbangConfig && parsedTimbangQty !== null && parsedTimbangQty > 0
                        ? hitungPenjualanItem({
                            hargaModal: matched.hargaModal,
                            hargaJual: matched.hargaJual,
                            qty: parsedTimbangQty,
                            satuan: rowWeightSatuan,
                            timbangConfig: matched.timbangConfig,
                          })
                        : null;
                    const inputModeVal =
                      matched?.timbangConfig && rowWeightSatuan !== 'gram'
                        ? 'decimal'
                        : 'numeric';

                    return (
                      <tr key={row.localId} className="align-top">
                        <td className="px-3.5 py-2.5">
                          <div className="mb-1 text-[11px] text-slate-500">
                            Terdeteksi:{' '}
                            <span className="font-medium text-slate-800">
                              {row.namaTerdeteksi}
                            </span>
                          </div>
                          <select
                            value={row.barangId}
                            onChange={(e) =>
                              handleRowProductChange(row.localId, e.target.value)
                            }
                            aria-label={`Pilih produk untuk ${row.namaTerdeteksi}`}
                            className={`min-h-[36px] w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:ring-2 focus:outline-none ${
                              !row.barangId
                                ? 'border-amber-400 focus:border-amber-500 focus:ring-amber-500/15'
                                : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                            }`}
                          >
                            <option value="">-- Pilih barang yang sesuai --</option>
                            {items.map((item) => {
                              const totalBatang = getTotalBatang(item);
                              return (
                                <option
                                  key={item.id}
                                  value={item.id}
                                  disabled={totalBatang <= 0}
                                >
                                  {item.nama} (
                                  {totalBatang <= 0
                                    ? 'Stok Habis'
                                    : `Stok: ${formatStokRokokDisplay(item)}`}
                                  )
                                </option>
                              );
                            })}
                          </select>
                          {validation && !validation.valid && validation.error && (
                            <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-600">
                              <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>{validation.error}</span>
                            </p>
                          )}
                        </td>

                        <td className="px-3 py-2.5">
                          <span className="mt-5 inline-flex items-center rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                            {row.status}
                          </span>
                        </td>

                        <td className="px-3 py-2.5">
                          <div className="mt-4 flex items-center gap-1.5">
                            <input
                              type="text"
                              inputMode={inputModeVal}
                              value={row.jumlahRaw}
                              onChange={(e) =>
                                handleRowQtyChange(row.localId, e.target.value)
                              }
                              aria-label={`Jumlah terjual ${row.namaTerdeteksi}`}
                              className="h-9 w-20 rounded-lg border border-slate-200 bg-white px-2 text-center font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                            />
                            {matched?.timbangConfig ? (
                              <select
                                value={rowWeightSatuan}
                                onChange={(e) =>
                                  handleRowSatuanChange(
                                    row.localId,
                                    e.target.value as SaleSatuanType
                                  )
                                }
                                aria-label={`Satuan timbang ${row.namaTerdeteksi}`}
                                className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                              >
                                <option value="kg">kg</option>
                                <option value="ons">ons</option>
                                <option value="gram">gram</option>
                              </select>
                            ) : matched?.eceranConfig ? (
                              <select
                                value={rowSatuan}
                                onChange={(e) =>
                                  handleRowSatuanChange(
                                    row.localId,
                                    e.target.value as SaleSatuanType
                                  )
                                }
                                aria-label={`Satuan terjual ${row.namaTerdeteksi}`}
                                className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                              >
                                <option value="batang">batang</option>
                                <option value="bungkus" disabled={matched.stok <= 0}>
                                  bungkus
                                </option>
                              </select>
                            ) : (
                              <span className="text-xs text-slate-500">{row.satuan}</span>
                            )}
                          </div>
                          {timbangCalc && timbangCalc.qtyBatang > 0 && (
                            <p className="mt-1 font-mono text-[11px] font-medium text-emerald-700 tabular-nums">
                              {formatBeratGram(timbangCalc.qtyBatang)} · {formatRupiah(timbangCalc.totalPenjualan)}
                            </p>
                          )}
                        </td>

                        <td className="px-3.5 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.localId)}
                            aria-label={`Hapus baris ${row.namaTerdeteksi}`}
                            className="mt-4 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-600"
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
          )}

          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={handleAddManualReviewRow}
              className="inline-flex min-h-[36px] items-center justify-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-600"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tambah Baris</span>
            </button>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCancelReview}
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-600"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleApproveReview}
                disabled={!canApprove}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Setujui &amp; Masukkan ke Kasir</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <p
          role="alert"
          className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-red-600"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </p>
      )}
    </div>
  );
}
