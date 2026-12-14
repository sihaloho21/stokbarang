import {
  AlertCircle,
  AlertTriangle,
  Check,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { PENJUALAN_CATATAN_MAX_LENGTH } from '../services/inventoryService';
import {
  BarangItem,
  DEFAULT_LOW_STOCK_THRESHOLD,
  PenjualanItem,
  SaleSatuanType,
  TIMBANG_GRAM_PER_KG,
  TIMBANG_GRAM_PER_ONS,
  WeightSaleUnitType,
  decodeSaleCatatan,
  formatAngka,
  formatAngkaDesimal,
  formatBeratGram,
  formatEceranRateSummary,
  formatRupiah,
  formatSaleQtyDisplay,
  formatStokRokokDisplay,
  formatTanggalJam,
  getBarangLowStockStatus,
  getTodayInputDateString,
  getTotalBatang,
  hitungPenjualanItem,
  hitungPeringatanStok,
  hitungRingkasanPenjualan,
  hitungSelisihHarga,
  isSameLocalDate,
  isWeightUnit,
  parseBeratDesimal,
  toGramFromWeightUnit,
} from '../types/inventory';
import { ApprovedVoiceEntry, VoiceKasirPanel } from './VoiceKasirPanel';

export interface SaleEntryPayload {
  barangId: string;
  jumlah: number;
  satuan?: SaleSatuanType;
}

interface CartSelection {
  qtyRaw: string;
  satuan: SaleSatuanType;
}

interface KasirViewProps {
  items: BarangItem[];
  sales: PenjualanItem[];
  lowStockThreshold?: number;
  isSubmitting?: boolean;
  onRecordSales: (
    entries: SaleEntryPayload[],
    catatan: string,
    tanggal: string
  ) => Promise<boolean> | boolean;
  onRequestCancelSale: (sale: PenjualanItem) => void;
  onOpenAddModal: () => void;
}

function parseJumlah(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return NaN;
  return Number(trimmed);
}

export function KasirView({
  items,
  sales,
  lowStockThreshold = DEFAULT_LOW_STOCK_THRESHOLD,
  isSubmitting = false,
  onRecordSales,
  onRequestCancelSale,
  onOpenAddModal,
}: KasirViewProps) {
  const [productSearch, setProductSearch] = useState<string>('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [showLowStockOnly, setShowLowStockOnly] = useState(false);
  const [selectedCartMap, setSelectedCartMap] = useState<Record<string, CartSelection>>({});
  const [tanggalInput, setTanggalInput] = useState<string>(() => getTodayInputDateString());
  const lastAutoTodayRef = useRef<string>(tanggalInput);
  const [catatan, setCatatan] = useState<string>('');
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [voiceAppliedNotice, setVoiceAppliedNotice] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<'hari-ini' | 'semua'>('hari-ini');

  useEffect(() => {
    function syncTodayIfUnchanged() {
      const currentToday = getTodayInputDateString();
      if (currentToday !== lastAutoTodayRef.current) {
        setTanggalInput((prev) =>
          prev === lastAutoTodayRef.current ? currentToday : prev
        );
        lastAutoTodayRef.current = currentToday;
      }
    }

    window.addEventListener('focus', syncTodayIfUnchanged);
    document.addEventListener('visibilitychange', syncTodayIfUnchanged);
    return () => {
      window.removeEventListener('focus', syncTodayIfUnchanged);
      document.removeEventListener('visibilitychange', syncTodayIfUnchanged);
    };
  }, []);

  useEffect(() => {
    if (!voiceAppliedNotice) return;
    const timer = window.setTimeout(() => {
      setVoiceAppliedNotice(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [voiceAppliedNotice]);

  // Bersihkan pilihan jika barang dihapus atau seluruh stok habis
  useEffect(() => {
    const validMap = new Map(items.map((item) => [item.id, item]));
    setSelectedCartMap((prev) => {
      let changed = false;
      const next: Record<string, CartSelection> = {};
      for (const [id, sel] of Object.entries(prev)) {
        const item = validMap.get(id);
        if (!item || getTotalBatang(item) <= 0) {
          changed = true;
          continue;
        }
        if (item.timbangConfig) {
          if (!isWeightUnit(sel.satuan)) {
            changed = true;
            next[id] = { ...sel, satuan: 'kg' };
            continue;
          }
          next[id] = sel;
          continue;
        }
        if (item.eceranConfig && sel.satuan === 'bungkus' && item.stok <= 0) {
          changed = true;
          next[id] = { ...sel, satuan: 'batang' };
          continue;
        }
        if (item.eceranConfig && sel.satuan !== 'batang' && sel.satuan !== 'bungkus') {
          changed = true;
          next[id] = { ...sel, satuan: item.stok <= 0 ? 'batang' : 'bungkus' };
          continue;
        }
        if (!item.eceranConfig && sel.satuan !== 'bungkus') {
          changed = true;
          next[id] = { ...sel, satuan: 'bungkus' };
          continue;
        }
        next[id] = sel;
      }
      return changed ? next : prev;
    });
  }, [items]);

  const itemMap = useMemo(() => {
    const map = new Map<string, BarangItem>();
    for (const item of items) {
      map.set(item.id, item);
    }
    return map;
  }, [items]);

  const tagOptions = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const item of items) {
      const seen = new Set<string>();
      for (const tag of item.tags) {
        const key = tag.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const existing = map.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(key, { label: tag, count: 1 });
        }
      }
    }
    return Array.from(map.entries())
      .map(([key, info]) => ({ key, ...info }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id-ID'));
  }, [items]);

  useEffect(() => {
    if (!selectedTag) return;
    if (!tagOptions.some((t) => t.key === selectedTag)) {
      setSelectedTag('');
    }
  }, [selectedTag, tagOptions]);

  const lowStockSummary = useMemo(
    () => hitungPeringatanStok(items, lowStockThreshold),
    [items, lowStockThreshold]
  );

  const filteredProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (
        showLowStockOnly &&
        getBarangLowStockStatus(item, lowStockThreshold) === 'aman'
      ) {
        return false;
      }
      if (
        selectedTag &&
        !item.tags.some((tag) => tag.toLowerCase() === selectedTag)
      ) {
        return false;
      }
      if (!query) return true;
      return (
        item.nama.toLowerCase().includes(query) ||
        item.keterangan.toLowerCase().includes(query) ||
        item.tags.some((tag) => tag.toLowerCase().includes(query))
      );
    });
  }, [items, productSearch, selectedTag, showLowStockOnly, lowStockThreshold]);

  const selectedTagLabel = useMemo(
    () => (selectedTag ? tagOptions.find((t) => t.key === selectedTag)?.label ?? '' : ''),
    [selectedTag, tagOptions]
  );

  const selectedEntries = useMemo(() => {
    const list: Array<{
      item: BarangItem;
      satuan: SaleSatuanType;
      maxQty: number;
      rawQty: string;
      parsedQty: number | null;
      isValidQty: boolean;
      calc: ReturnType<typeof hitungPenjualanItem>;
      subtotal: number;
      profit: number;
    }> = [];

    for (const [barangId, sel] of Object.entries(selectedCartMap)) {
      const item = itemMap.get(barangId);
      if (!item) continue;
      const isTimbang = Boolean(item.timbangConfig);
      const isEceran = Boolean(item.eceranConfig);
      const satuan: SaleSatuanType = isTimbang
        ? isWeightUnit(sel.satuan)
          ? sel.satuan
          : 'kg'
        : isEceran
          ? sel.satuan === 'batang' || sel.satuan === 'bungkus'
            ? sel.satuan
            : 'batang'
          : 'bungkus';

      const maxQty = isTimbang
        ? satuan === 'kg'
          ? item.stok / TIMBANG_GRAM_PER_KG
          : satuan === 'ons'
            ? item.stok / TIMBANG_GRAM_PER_ONS
            : item.stok
        : isEceran
          ? satuan === 'batang'
            ? getTotalBatang(item)
            : item.stok
          : item.stok;

      const parsedQty = isTimbang
        ? parseBeratDesimal(sel.qtyRaw)
        : parseJumlah(sel.qtyRaw);

      let isValidQty = false;
      let safeQty = 0;

      if (isTimbang) {
        const weightUnit = satuan as WeightSaleUnitType;
        const gram =
          parsedQty !== null && parsedQty > 0
            ? toGramFromWeightUnit(parsedQty, weightUnit)
            : 0;
        isValidQty =
          parsedQty !== null &&
          parsedQty > 0 &&
          (weightUnit !== 'gram' || Number.isInteger(parsedQty)) &&
          gram >= 1 &&
          gram <= item.stok;
        safeQty = parsedQty !== null && parsedQty > 0 ? parsedQty : 0;
      } else {
        isValidQty =
          parsedQty !== null &&
          Number.isInteger(parsedQty) &&
          parsedQty > 0 &&
          parsedQty <= maxQty;
        safeQty =
          parsedQty !== null && Number.isInteger(parsedQty) && parsedQty > 0
            ? parsedQty
            : 0;
      }

      const calc = hitungPenjualanItem({
        hargaModal: item.hargaModal,
        hargaJual: item.hargaJual,
        qty: safeQty,
        satuan,
        eceranConfig: item.eceranConfig,
        timbangConfig: item.timbangConfig,
      });

      list.push({
        item,
        satuan,
        maxQty,
        rawQty: sel.qtyRaw,
        parsedQty,
        isValidQty,
        calc,
        subtotal: calc.totalPenjualan,
        profit: calc.totalKeuntungan,
      });
    }

    return list;
  }, [selectedCartMap, itemMap]);

  const totalsPreview = useMemo(() => {
    let totalUnit = 0;
    let totalBungkus = 0;
    let totalBatang = 0;
    let totalPlain = 0;
    let totalGram = 0;
    let hasEceran = false;
    let hasTimbang = false;
    let totalJual = 0;
    let totalKeuntungan = 0;

    for (const entry of selectedEntries) {
      if (entry.item.timbangConfig) {
        hasTimbang = true;
        if (entry.parsedQty !== null && entry.parsedQty > 0) {
          totalGram += entry.calc.qtyBatang;
          totalJual += entry.subtotal;
          totalKeuntungan += entry.profit;
        }
      } else if (
        entry.parsedQty !== null &&
        Number.isInteger(entry.parsedQty) &&
        entry.parsedQty > 0
      ) {
        totalUnit += entry.parsedQty;
        if (entry.item.eceranConfig) {
          hasEceran = true;
          if (entry.satuan === 'batang') {
            totalBatang += entry.parsedQty;
          } else {
            totalBungkus += entry.parsedQty;
          }
        } else {
          totalPlain += entry.parsedQty;
        }
        totalJual += entry.subtotal;
        totalKeuntungan += entry.profit;
      }
    }

    let unitSummaryLabel = `${formatAngka(totalUnit)} unit`;
    if (hasEceran || hasTimbang) {
      const parts: string[] = [];
      if (totalBungkus > 0) parts.push(`${formatAngka(totalBungkus)} bks`);
      if (totalBatang > 0) parts.push(`${formatAngka(totalBatang)} btg`);
      if (totalPlain > 0) parts.push(`${formatAngka(totalPlain)} unit`);
      if (totalGram > 0) parts.push(formatBeratGram(totalGram));
      unitSummaryLabel = parts.length > 0 ? parts.join(' · ') : '0 item';
    }

    return {
      totalJenis: selectedEntries.length,
      totalUnit,
      totalGram,
      unitSummaryLabel,
      totalJual,
      totalKeuntungan,
    };
  }, [selectedEntries]);

  const ringkasanPenjualan = useMemo(() => hitungRingkasanPenjualan(sales), [sales]);

  const filteredSales = useMemo(() => {
    if (historyFilter === 'hari-ini') {
      const now = new Date();
      return sales.filter((sale) => isSameLocalDate(sale.tanggal, now));
    }
    return sales;
  }, [sales, historyFilter]);

  function clearErrorsForItem(barangId: string) {
    setSubmitError(null);
    setItemErrors((prev) => {
      if (!prev[barangId]) return prev;
      const next = { ...prev };
      delete next[barangId];
      return next;
    });
  }

  function getItemMaxQty(item: BarangItem, satuan: SaleSatuanType): number {
    if (item.timbangConfig) {
      if (satuan === 'kg') return item.stok / TIMBANG_GRAM_PER_KG;
      if (satuan === 'ons') return item.stok / TIMBANG_GRAM_PER_ONS;
      return item.stok;
    }
    if (!item.eceranConfig) return item.stok;
    return satuan === 'batang' ? getTotalBatang(item) : item.stok;
  }

  function handleSelectProduct(item: BarangItem) {
    if (getTotalBatang(item) <= 0) return;
    if (item.timbangConfig) {
      const defaultQty =
        item.stok >= TIMBANG_GRAM_PER_KG
          ? '1'
          : String(Math.round((item.stok / TIMBANG_GRAM_PER_KG) * 1000) / 1000);
      setSelectedCartMap((prev) => {
        if (prev[item.id] !== undefined) return prev;
        return { ...prev, [item.id]: { qtyRaw: defaultQty, satuan: 'kg' } };
      });
      clearErrorsForItem(item.id);
      return;
    }
    const defaultSatuan: SaleSatuanType = item.eceranConfig ? 'batang' : 'bungkus';
    setSelectedCartMap((prev) => {
      if (prev[item.id] !== undefined) return prev;
      return { ...prev, [item.id]: { qtyRaw: '1', satuan: defaultSatuan } };
    });
    clearErrorsForItem(item.id);
  }

  function handleSelectWeightPreset(
    item: BarangItem,
    qtyRaw: string,
    satuan: WeightSaleUnitType
  ) {
    if (!item.timbangConfig || item.stok <= 0) return;
    setSelectedCartMap((prev) => ({
      ...prev,
      [item.id]: { qtyRaw, satuan },
    }));
    clearErrorsForItem(item.id);
  }

  function handleRemoveSelected(barangId: string) {
    setSelectedCartMap((prev) => {
      if (prev[barangId] === undefined) return prev;
      const next = { ...prev };
      delete next[barangId];
      return next;
    });
    clearErrorsForItem(barangId);
  }

  function handleChangeSatuan(item: BarangItem, nextSatuan: SaleSatuanType) {
    if (item.timbangConfig) {
      if (!isWeightUnit(nextSatuan)) return;
      setSelectedCartMap((prev) => {
        const existing = prev[item.id];
        if (!existing) return prev;
        const oldUnit: WeightSaleUnitType = isWeightUnit(existing.satuan)
          ? existing.satuan
          : 'kg';
        if (oldUnit === nextSatuan) return prev;
        const parsed = parseBeratDesimal(existing.qtyRaw);
        const maxForNext = getItemMaxQty(item, nextSatuan);
        let nextQtyRaw = existing.qtyRaw;
        if (parsed !== null && parsed > 0) {
          const gram = toGramFromWeightUnit(parsed, oldUnit);
          let converted =
            nextSatuan === 'kg'
              ? Math.round((gram / TIMBANG_GRAM_PER_KG) * 1000) / 1000
              : nextSatuan === 'ons'
                ? Math.round((gram / TIMBANG_GRAM_PER_ONS) * 100) / 100
                : Math.round(gram);
          if (converted > maxForNext) {
            converted =
              nextSatuan === 'gram'
                ? Math.floor(maxForNext)
                : Math.floor(maxForNext * 1000) / 1000;
          }
          if (converted > 0) {
            nextQtyRaw = String(converted);
          }
        }
        return {
          ...prev,
          [item.id]: {
            qtyRaw: nextQtyRaw,
            satuan: nextSatuan,
          },
        };
      });
      clearErrorsForItem(item.id);
      return;
    }

    if (!item.eceranConfig) return;
    if (nextSatuan === 'bungkus' && item.stok <= 0) return;
    setSelectedCartMap((prev) => {
      const existing = prev[item.id];
      if (!existing) return prev;
      const parsed = parseJumlah(existing.qtyRaw);
      const maxForNext = getItemMaxQty(item, nextSatuan);
      let nextQtyRaw = existing.qtyRaw;
      if (parsed !== null && Number.isInteger(parsed) && parsed > maxForNext && maxForNext >= 1) {
        nextQtyRaw = String(maxForNext);
      }
      return {
        ...prev,
        [item.id]: {
          qtyRaw: nextQtyRaw,
          satuan: nextSatuan,
        },
      };
    });
    clearErrorsForItem(item.id);
  }

  function handleStepQuantity(item: BarangItem, delta: number) {
    const sel = selectedCartMap[item.id];
    if (item.timbangConfig) {
      const satuan: WeightSaleUnitType = isWeightUnit(sel?.satuan) ? sel.satuan : 'kg';
      const stepSize = satuan === 'kg' ? 0.5 : satuan === 'ons' ? 1 : 100;
      const maxQty = getItemMaxQty(item, satuan);
      const currentParsed = parseBeratDesimal(sel?.qtyRaw ?? '0');
      const currentNum =
        currentParsed !== null && currentParsed >= 0 ? currentParsed : 0;
      const nextRaw = currentNum + delta * stepSize;
      const nextNum =
        satuan === 'gram'
          ? Math.round(nextRaw)
          : Math.round(nextRaw * 1000) / 1000;

      if (nextNum <= 0) {
        handleRemoveSelected(item.id);
        return;
      }

      const clamped =
        satuan === 'gram'
          ? Math.min(nextNum, Math.floor(maxQty))
          : Math.min(nextNum, Math.floor(maxQty * 1000) / 1000);
      setSelectedCartMap((prev) => ({
        ...prev,
        [item.id]: { qtyRaw: String(clamped), satuan },
      }));
      clearErrorsForItem(item.id);
      return;
    }

    const satuan: SaleSatuanType = item.eceranConfig ? sel?.satuan ?? 'batang' : 'bungkus';
    const maxQty = getItemMaxQty(item, satuan);
    const currentRaw = sel?.qtyRaw ?? '0';
    const currentParsed = parseJumlah(currentRaw);
    const currentNum =
      currentParsed !== null && Number.isInteger(currentParsed) && currentParsed >= 0
        ? currentParsed
        : 1;
    const nextNum = currentNum + delta;

    if (nextNum <= 0) {
      handleRemoveSelected(item.id);
      return;
    }

    const clamped = Math.min(nextNum, maxQty);
    setSelectedCartMap((prev) => ({
      ...prev,
      [item.id]: { qtyRaw: String(clamped), satuan },
    }));
    clearErrorsForItem(item.id);
  }

  function handleInputQuantity(barangId: string, value: string) {
    setSelectedCartMap((prev) => {
      const existing = prev[barangId];
      const item = itemMap.get(barangId);
      const fallbackSatuan: SaleSatuanType = item?.timbangConfig
        ? 'kg'
        : item?.eceranConfig
          ? 'batang'
          : 'bungkus';
      return {
        ...prev,
        [barangId]: {
          qtyRaw: value,
          satuan: existing?.satuan ?? fallbackSatuan,
        },
      };
    });
    clearErrorsForItem(barangId);
  }

  function handleClearSelection() {
    setSelectedCartMap({});
    setItemErrors({});
    setSubmitError(null);
    setVoiceAppliedNotice(null);
  }

  function handleApproveVoiceItems(entries: ApprovedVoiceEntry[]) {
    if (entries.length === 0) return;

    let appliedCount = 0;
    setSelectedCartMap((prev) => {
      const next = { ...prev };
      for (const entry of entries) {
        const item = itemMap.get(entry.barangId);
        if (!item) continue;
        const totalBatang = getTotalBatang(item);
        if (totalBatang <= 0) continue;

        if (item.timbangConfig) {
          const incomingSatuan: WeightSaleUnitType = isWeightUnit(entry.satuan)
            ? entry.satuan
            : 'kg';
          const incomingGram = toGramFromWeightUnit(entry.jumlah, incomingSatuan);
          if (incomingGram < 1) continue;
          const existing = next[entry.barangId];
          if (!existing) {
            const clampedGram = Math.min(incomingGram, item.stok);
            const displayQty =
              incomingSatuan === 'gram'
                ? Math.round(clampedGram)
                : incomingSatuan === 'ons'
                  ? Math.round((clampedGram / TIMBANG_GRAM_PER_ONS) * 100) / 100
                  : Math.round((clampedGram / TIMBANG_GRAM_PER_KG) * 1000) / 1000;
            if (displayQty > 0) {
              next[entry.barangId] = { qtyRaw: String(displayQty), satuan: incomingSatuan };
              appliedCount += 1;
            }
          } else {
            const existingSatuan: WeightSaleUnitType = isWeightUnit(existing.satuan)
              ? existing.satuan
              : 'kg';
            const existingParsed = parseBeratDesimal(existing.qtyRaw);
            const existingGram =
              existingParsed !== null && existingParsed > 0
                ? toGramFromWeightUnit(existingParsed, existingSatuan)
                : 0;
            const mergedGram = Math.min(existingGram + incomingGram, item.stok);
            const targetUnit: WeightSaleUnitType =
              existingSatuan === incomingSatuan ? incomingSatuan : 'kg';
            const mergedQty =
              targetUnit === 'gram'
                ? Math.round(mergedGram)
                : targetUnit === 'ons'
                  ? Math.round((mergedGram / TIMBANG_GRAM_PER_ONS) * 100) / 100
                  : Math.round((mergedGram / TIMBANG_GRAM_PER_KG) * 1000) / 1000;
            if (mergedQty > 0) {
              next[entry.barangId] = { qtyRaw: String(mergedQty), satuan: targetUnit };
              appliedCount += 1;
            }
          }
          continue;
        }

        const incomingSatuan: SaleSatuanType = item.eceranConfig
          ? entry.satuan ?? (item.stok <= 0 ? 'batang' : 'bungkus')
          : 'bungkus';

        const existing = next[entry.barangId];
        if (!existing) {
          const maxForSatuan = getItemMaxQty(item, incomingSatuan);
          const clamped = Math.min(entry.jumlah, maxForSatuan);
          if (clamped >= 1) {
            next[entry.barangId] = { qtyRaw: String(clamped), satuan: incomingSatuan };
            appliedCount += 1;
          }
          continue;
        }

        const existingParsed = parseJumlah(existing.qtyRaw);
        const existingQty =
          existingParsed !== null && Number.isInteger(existingParsed) && existingParsed > 0
            ? existingParsed
            : 0;

        if (!item.eceranConfig || existing.satuan === incomingSatuan) {
          const maxForSatuan = getItemMaxQty(item, incomingSatuan);
          const mergedQty = Math.min(existingQty + entry.jumlah, maxForSatuan);
          if (mergedQty >= 1) {
            next[entry.barangId] = { qtyRaw: String(mergedQty), satuan: incomingSatuan };
            appliedCount += 1;
          }
        } else {
          const isi = item.eceranConfig.isiPerBungkus;
          const existingBatang =
            existing.satuan === 'batang' ? existingQty : existingQty * isi;
          const incomingBatang =
            incomingSatuan === 'batang' ? entry.jumlah : entry.jumlah * isi;
          const mergedBatang = Math.min(existingBatang + incomingBatang, totalBatang);
          if (mergedBatang >= 1) {
            next[entry.barangId] = { qtyRaw: String(mergedBatang), satuan: 'batang' };
            appliedCount += 1;
          }
        }
      }
      return next;
    });

    setItemErrors((prev) => {
      const next = { ...prev };
      for (const entry of entries) {
        delete next[entry.barangId];
      }
      return next;
    });
    setSubmitError(null);

    if (appliedCount > 0) {
      setVoiceAppliedNotice(
        `${appliedCount} barang dari hasil suara dimasukkan ke kasir. Klik Catat Terjual untuk menyimpan.`
      );
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    if (selectedEntries.length === 0) {
      setSubmitError('Pilih minimal satu barang dari daftar produk terlebih dahulu.');
      return;
    }

    const todayStr = getTodayInputDateString();
    const usedDate = tanggalInput || todayStr;
    if (usedDate > todayStr) {
      setSubmitError('Tanggal penjualan tidak boleh melebihi hari ini.');
      return;
    }

    const nextItemErrors: Record<string, string> = {};
    const validEntries: SaleEntryPayload[] = [];

    for (const entry of selectedEntries) {
      const { item, parsedQty, satuan, maxQty } = entry;
      const totalBatang = getTotalBatang(item);
      if (totalBatang <= 0) {
        nextItemErrors[item.id] = 'Stok barang ini sedang habis.';
      } else if (item.timbangConfig) {
        const weightUnit: WeightSaleUnitType = isWeightUnit(satuan) ? satuan : 'kg';
        if (parsedQty === null) {
          nextItemErrors[item.id] = 'Berat timbangan wajib diisi.';
        } else if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
          nextItemErrors[item.id] = 'Berat timbangan harus lebih dari 0.';
        } else if (weightUnit === 'gram' && !Number.isInteger(parsedQty)) {
          nextItemErrors[item.id] = 'Jumlah gram harus bilangan bulat.';
        } else {
          const neededGram = toGramFromWeightUnit(parsedQty, weightUnit);
          if (neededGram < 1) {
            nextItemErrors[item.id] = 'Berat minimal 1 gram.';
          } else if (neededGram > item.stok) {
            nextItemErrors[item.id] = `Melebihi stok tersedia (${formatBeratGram(item.stok)}).`;
          } else {
            validEntries.push({
              barangId: item.id,
              jumlah: parsedQty,
              satuan: weightUnit,
            });
          }
        }
      } else if (item.eceranConfig && satuan === 'bungkus' && item.stok <= 0) {
        nextItemErrors[item.id] = 'Stok bungkus utuh habis, pilih satuan Batang.';
      } else if (parsedQty === null) {
        nextItemErrors[item.id] = 'Jumlah wajib diisi.';
      } else if (!Number.isFinite(parsedQty) || !Number.isInteger(parsedQty)) {
        nextItemErrors[item.id] = 'Jumlah harus berupa bilangan bulat.';
      } else if (parsedQty <= 0) {
        nextItemErrors[item.id] = 'Jumlah minimal 1.';
      } else if (parsedQty > maxQty) {
        const unitName = item.eceranConfig
          ? satuan === 'batang'
            ? 'batang'
            : 'bungkus'
          : 'unit';
        nextItemErrors[item.id] = `Melebihi stok tersedia (${formatAngka(maxQty)} ${unitName}).`;
      } else {
        validEntries.push({
          barangId: item.id,
          jumlah: parsedQty,
          ...(item.eceranConfig ? { satuan } : {}),
        });
      }
    }

    if (Object.keys(nextItemErrors).length > 0) {
      setItemErrors(nextItemErrors);
      setSubmitError('Periksa kembali jumlah barang yang ditandai merah.');
      return;
    }

    const ok = await onRecordSales(validEntries, catatan.trim(), usedDate);
    if (ok) {
      setSelectedCartMap({});
      setCatatan('');
      setItemErrors({});
      setSubmitError(null);
      setVoiceAppliedNotice(null);
      if (usedDate !== todayStr) {
        setHistoryFilter('semua');
      }
    }
  }

  return (
    <div className="space-y-8">
      <section aria-labelledby="ringkasan-kasir-heading">
        <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 id="ringkasan-kasir-heading" className="text-base font-semibold text-slate-900">
            Ringkasan Barang Terjual
          </h2>
          <p className="text-xs text-slate-500">
            Setiap pencatatan penjualan otomatis mengurangi stok pada Data Barang
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Barang Terjual</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {ringkasanPenjualan.totalUnitTerjual > 0 ||
              ringkasanPenjualan.totalGramTerjual <= 0
                ? formatAngka(ringkasanPenjualan.totalUnitTerjual)
                : formatBeratGram(ringkasanPenjualan.totalGramTerjual)}
            </p>
            {ringkasanPenjualan.totalUnitTerjual > 0 &&
              ringkasanPenjualan.totalGramTerjual > 0 && (
                <p className="mt-0.5 font-mono text-xs font-medium text-emerald-700 tabular-nums">
                  + {formatBeratGram(ringkasanPenjualan.totalGramTerjual)} timbangan
                </p>
              )}
            <p className="mt-1.5 text-xs text-slate-500">
              Hari ini:{' '}
              {ringkasanPenjualan.unitTerjualHariIni > 0 ||
              ringkasanPenjualan.gramTerjualHariIni <= 0 ? (
                <>
                  <span className="font-mono font-medium text-slate-700 tabular-nums">
                    {formatAngka(ringkasanPenjualan.unitTerjualHariIni)}
                  </span>{' '}
                  unit
                  {ringkasanPenjualan.gramTerjualHariIni > 0 && (
                    <>
                      {' · '}
                      <span className="font-mono font-medium text-slate-700 tabular-nums">
                        {formatBeratGram(ringkasanPenjualan.gramTerjualHariIni)}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <span className="font-mono font-medium text-slate-700 tabular-nums">
                  {formatBeratGram(ringkasanPenjualan.gramTerjualHariIni)}
                </span>
              )}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Nilai Penjualan</p>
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

      {/* Catat Barang Terjual dengan Grid Produk */}
      <section
        aria-labelledby="form-kasir-heading"
        className="overflow-hidden rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="form-kasir-heading" className="text-base font-semibold text-slate-900">
              Catat Barang Terjual
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Anda dapat menambahkan satu atau lebih barang sekaligus dalam satu pencatatan
            </p>
          </div>

          {items.length > 0 && (
            <div className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Cari produk atau tag..."
                aria-label="Cari produk atau tag untuk dijual"
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white py-2 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
              />
              {productSearch && (
                <button
                  type="button"
                  onClick={() => setProductSearch('')}
                  aria-label="Hapus pencarian produk"
                  className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-emerald-600"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>

        {items.length > 0 && tagOptions.length > 0 && (
          <div
            aria-label="Filter produk kasir berdasarkan tag"
            className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-5 py-2.5"
          >
            <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500">
              <Tag className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Tag:</span>
            </span>
            <button
              type="button"
              onClick={() => setSelectedTag('')}
              aria-pressed={!selectedTag}
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                !selectedTag
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>Semua</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  !selectedTag ? 'text-emerald-100' : 'text-slate-400'
                }`}
              >
                {formatAngka(items.length)}
              </span>
            </button>
            {tagOptions.map((tag) => {
              const isActive = selectedTag === tag.key;
              return (
                <button
                  key={tag.key}
                  type="button"
                  onClick={() => setSelectedTag(isActive ? '' : tag.key)}
                  aria-pressed={isActive}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    isActive
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-slate-50/80 text-slate-700 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800'
                  }`}
                >
                  <span>{tag.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      isActive ? 'text-emerald-100' : 'text-slate-400'
                    }`}
                  >
                    {formatAngka(tag.count)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {items.length > 0 && (
          <VoiceKasirPanel
            items={items}
            disabled={isSubmitting}
            onApproveItems={handleApproveVoiceItems}
          />
        )}

        {items.length > 0 && (lowStockSummary.alertItems.length > 0 || showLowStockOnly) && (
          <div
            role="status"
            className={`flex flex-col gap-2 border-b px-5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
              lowStockSummary.outOfStockItems.length > 0
                ? 'border-red-200/80 bg-red-50/55 text-red-800'
                : 'border-amber-200/80 bg-amber-50/65 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {lowStockSummary.outOfStockItems.length > 0 ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              )}
              <span>
                <strong>Alert Stok:</strong>{' '}
                {lowStockSummary.outOfStockItems.length > 0 && (
                  <>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatAngka(lowStockSummary.outOfStockItems.length)}
                    </span>{' '}
                    habis
                  </>
                )}
                {lowStockSummary.outOfStockItems.length > 0 &&
                  lowStockSummary.lowStockItems.length > 0 && (
                    <span aria-hidden="true"> · </span>
                  )}
                {lowStockSummary.lowStockItems.length > 0 && (
                  <>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatAngka(lowStockSummary.lowStockItems.length)}
                    </span>{' '}
                    {lowStockSummary.hasCustomAlertItems ? (
                      <>
                        sisa sedikit (default ≤{' '}
                        <span className="font-mono font-semibold tabular-nums">
                          {formatAngka(lowStockSummary.threshold)}
                        </span>{' '}
                        / batas per produk)
                      </>
                    ) : (
                      <>
                        sisa ≤{' '}
                        <span className="font-mono font-semibold tabular-nums">
                          {formatAngka(lowStockSummary.threshold)}
                        </span>{' '}
                        unit
                      </>
                    )}
                  </>
                )}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowLowStockOnly((prev) => !prev)}
              aria-pressed={showLowStockOnly}
              className={`inline-flex min-h-[30px] shrink-0 items-center justify-center self-start whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors sm:self-auto ${
                showLowStockOnly
                  ? 'border-amber-700 bg-amber-700 text-white'
                  : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100/70'
              }`}
            >
              {showLowStockOnly ? 'Tampilkan Semua Produk' : 'Lihat Stok Menipis'}
            </button>
          </div>
        )}

        {items.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">Belum ada barang terdaftar</p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              Tambahkan barang terlebih dahulu sebelum mencatat penjualan di kasir.
            </p>
            <div className="mt-4">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tambah Barang</span>
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            noValidate
            className="grid grid-cols-1 lg:grid-cols-12"
          >
            {/* Grid Daftar Produk */}
            <div className="p-5 lg:col-span-8">
              <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
                <span>
                  {productSearch.trim() || selectedTagLabel
                    ? `Menampilkan ${filteredProducts.length} dari ${items.length} produk${
                        selectedTagLabel ? ` · Tag: ${selectedTagLabel}` : ''
                      }`
                    : `Pilih dari ${items.length} produk tersedia`}
                </span>
                {selectedEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="font-medium text-slate-600 underline underline-offset-2 hover:text-slate-900"
                  >
                    Bersihkan pilihan
                  </button>
                )}
              </div>

              {filteredProducts.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center">
                  <p className="text-sm font-medium text-slate-900">Produk tidak ditemukan</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {productSearch.trim() && selectedTagLabel
                      ? `Tidak ada produk bertag "${selectedTagLabel}" yang cocok dengan "${productSearch.trim()}".`
                      : selectedTagLabel
                        ? `Tidak ada produk yang memiliki tag "${selectedTagLabel}".`
                        : `Tidak ada produk yang cocok dengan "${productSearch.trim()}".`}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setProductSearch('');
                      setSelectedTag('');
                      setShowLowStockOnly(false);
                    }}
                    className="mt-3 inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Reset Filter &amp; Pencarian
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {filteredProducts.map((item) => {
                    const sel = selectedCartMap[item.id];
                    const isSelected = sel !== undefined;
                    const timbangCfg = item.timbangConfig ?? null;
                    const cfg = timbangCfg ? null : item.eceranConfig ?? null;
                    const activeSatuan: SaleSatuanType = timbangCfg
                      ? isWeightUnit(sel?.satuan)
                        ? sel.satuan
                        : 'kg'
                      : cfg
                        ? sel?.satuan === 'batang' || sel?.satuan === 'bungkus'
                          ? sel.satuan
                          : 'batang'
                        : 'bungkus';
                    const rawQty = sel?.qtyRaw ?? '';
                    const parsedQty = isSelected
                      ? timbangCfg
                        ? parseBeratDesimal(rawQty)
                        : parseJumlah(rawQty)
                      : 0;
                    const numericQty = timbangCfg
                      ? parsedQty !== null && parsedQty >= 0
                        ? parsedQty
                        : 0
                      : parsedQty !== null && Number.isInteger(parsedQty) && parsedQty >= 0
                        ? parsedQty
                        : 0;
                    const maxQty = getItemMaxQty(item, activeSatuan);
                    const errMsg = itemErrors[item.id];
                    const selisihUnit = hitungSelisihHarga(item.hargaJual, item.hargaModal);
                    const stockStatus = getBarangLowStockStatus(item, lowStockThreshold);
                    const outOfStock = stockStatus === 'habis';
                    const isLowStock = stockStatus === 'menipis';

                    const liveCalc =
                      isSelected && (cfg || timbangCfg) && numericQty > 0
                        ? hitungPenjualanItem({
                            hargaModal: item.hargaModal,
                            hargaJual: item.hargaJual,
                            qty: numericQty,
                            satuan: activeSatuan,
                            eceranConfig: cfg,
                            timbangConfig: timbangCfg,
                          })
                        : null;

                    let liveCalcNote = '';
                    if (liveCalc && timbangCfg) {
                      liveCalcNote = `${formatBeratGram(liveCalc.qtyBatang)} × ${formatRupiah(item.hargaJual)}/kg = ${formatRupiah(liveCalc.totalPenjualan)}`;
                    } else if (liveCalc && cfg) {
                      if (activeSatuan === 'batang') {
                        const parts: string[] = [];
                        if (liveCalc.fullBungkusCount > 0) {
                          parts.push(
                            `${formatAngka(liveCalc.fullBungkusCount)} bks (harga bungkus)`
                          );
                        }
                        if (liveCalc.paketCount > 0 && cfg.paketQty) {
                          parts.push(
                            `${formatAngka(liveCalc.paketCount * cfg.paketQty)} btg paket`
                          );
                        }
                        if (liveCalc.batangEceranCount > 0) {
                          parts.push(`${formatAngka(liveCalc.batangEceranCount)} btg`);
                        }
                        liveCalcNote = `${parts.join(' + ')} = ${formatRupiah(liveCalc.totalPenjualan)}`;
                      } else {
                        liveCalcNote = `${formatAngka(numericQty)} bks (${formatAngka(liveCalc.qtyBatang)} btg) = ${formatRupiah(liveCalc.totalPenjualan)}`;
                      }
                    }

                    return (
                      <div
                        key={item.id}
                        className={`flex flex-col justify-between rounded-lg border p-3.5 transition-colors ${
                          outOfStock
                            ? 'border-slate-200 bg-slate-50/80 opacity-75'
                            : errMsg
                              ? 'border-red-400 bg-red-50/30'
                              : isSelected
                                ? 'border-emerald-600 bg-emerald-50/35'
                                : isLowStock
                                  ? 'border-amber-200 bg-amber-50/25 hover:border-amber-300'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold leading-snug text-slate-900">
                              {item.nama}
                            </h3>
                          </div>

                          {item.tags.length > 0 && (
                            <p className="mt-1 text-[11px] text-slate-500">
                              {item.tags.join(' · ')}
                            </p>
                          )}

                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                            <span className="font-mono font-medium text-slate-800 tabular-nums">
                              {formatRupiah(item.hargaJual)}
                              {timbangCfg ? '/kg' : cfg ? '/bks' : ''}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              Stok:{' '}
                              <span
                                className={`font-mono font-semibold tabular-nums ${
                                  outOfStock
                                    ? 'text-red-600'
                                    : isLowStock
                                      ? 'text-amber-700'
                                      : 'text-slate-700 font-medium'
                                }`}
                              >
                                {outOfStock ? 'Habis' : formatStokRokokDisplay(item)}
                              </span>
                            </span>
                            {isLowStock && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                                  <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span>
                                    Sisa sedikit
                                    {item.batasAlert !== null
                                      ? ` (≤ ${
                                          timbangCfg
                                            ? formatBeratGram(item.batasAlert)
                                            : `${formatAngka(item.batasAlert)}${cfg ? ' bks' : ''}`
                                        })`
                                      : ''}
                                  </span>
                                </span>
                              </>
                            )}
                          </div>

                          {timbangCfg ? (
                            <p className="mt-1 text-xs text-slate-500">
                              Untung/kg:{' '}
                              <span
                                className={`font-mono font-medium tabular-nums ${
                                  selisihUnit > 0
                                    ? 'text-emerald-700'
                                    : selisihUnit < 0
                                      ? 'text-red-600'
                                      : 'text-slate-600'
                                }`}
                              >
                                {formatRupiah(selisihUnit)}
                              </span>
                            </p>
                          ) : cfg ? (
                            <p className="mt-1 text-[11px] font-medium text-emerald-700">
                              Ecer: {formatEceranRateSummary(cfg)}
                            </p>
                          ) : (
                            <p className="mt-1 text-xs text-slate-500">
                              Untung/unit:{' '}
                              <span
                                className={`font-mono font-medium tabular-nums ${
                                  selisihUnit > 0
                                    ? 'text-emerald-700'
                                    : selisihUnit < 0
                                      ? 'text-red-600'
                                      : 'text-slate-600'
                                }`}
                              >
                                {formatRupiah(selisihUnit)}
                              </span>
                            </p>
                          )}
                        </div>

                        <div className="mt-3 border-t border-slate-100 pt-2.5">
                          {outOfStock ? (
                            <span className="inline-flex min-h-[36px] w-full items-center justify-center rounded-lg border border-slate-200 bg-slate-100 px-3 text-xs font-medium text-slate-500">
                              Stok Habis
                            </span>
                          ) : !isSelected ? (
                            <button
                              type="button"
                              onClick={() => handleSelectProduct(item)}
                              disabled={isSubmitting}
                              className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-600 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{timbangCfg ? 'Timbang' : 'Pilih'}</span>
                            </button>
                          ) : (
                            <div className="space-y-1.5">
                              {timbangCfg && (
                                <>
                                  <div
                                    role="group"
                                    aria-label={`Pilih satuan timbang ${item.nama}`}
                                    className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-0.5"
                                  >
                                    {(
                                      [
                                        { value: 'kg', label: 'Kg' },
                                        { value: 'ons', label: 'Ons' },
                                        { value: 'gram', label: 'Gram' },
                                      ] as Array<{ value: WeightSaleUnitType; label: string }>
                                    ).map((opt) => (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        disabled={isSubmitting}
                                        onClick={() => handleChangeSatuan(item, opt.value)}
                                        aria-pressed={activeSatuan === opt.value}
                                        className={`min-h-[34px] rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                                          activeSatuan === opt.value
                                            ? 'bg-white text-emerald-800 shadow-sm'
                                            : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {(
                                      [
                                        { label: '250 g', qty: '250', unit: 'gram', gram: 250 },
                                        { label: '500 g', qty: '500', unit: 'gram', gram: 500 },
                                        { label: '1 kg', qty: '1', unit: 'kg', gram: 1000 },
                                        { label: '2 kg', qty: '2', unit: 'kg', gram: 2000 },
                                      ] as Array<{
                                        label: string;
                                        qty: string;
                                        unit: WeightSaleUnitType;
                                        gram: number;
                                      }>
                                    ).map((preset) => (
                                      <button
                                        key={preset.label}
                                        type="button"
                                        disabled={isSubmitting || preset.gram > item.stok}
                                        onClick={() =>
                                          handleSelectWeightPreset(
                                            item,
                                            preset.qty,
                                            preset.unit
                                          )
                                        }
                                        className="min-h-[26px] rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"
                                      >
                                        {preset.label}
                                      </button>
                                    ))}
                                  </div>
                                </>
                              )}
                              {cfg && (
                                <div
                                  role="group"
                                  aria-label={`Pilih satuan jual ${item.nama}`}
                                  className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5"
                                >
                                  <button
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => handleChangeSatuan(item, 'batang')}
                                    aria-pressed={activeSatuan === 'batang'}
                                    className={`min-h-[34px] rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                                      activeSatuan === 'batang'
                                        ? 'bg-white text-emerald-800 shadow-sm'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    Batang
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSubmitting || item.stok <= 0}
                                    onClick={() => handleChangeSatuan(item, 'bungkus')}
                                    aria-pressed={activeSatuan === 'bungkus'}
                                    title={
                                      item.stok <= 0
                                        ? 'Stok bungkus utuh habis (hanya tersisa batang terbuka)'
                                        : 'Jual per bungkus'
                                    }
                                    className={`min-h-[34px] rounded-md px-2 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                                      activeSatuan === 'bungkus'
                                        ? 'bg-white text-emerald-800 shadow-sm'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    Bungkus
                                  </button>
                                </div>
                              )}
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleStepQuantity(item, -1)}
                                  disabled={isSubmitting}
                                  aria-label={`Kurangi jumlah ${item.nama}`}
                                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-emerald-600"
                                >
                                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <input
                                  type="text"
                                  inputMode={
                                    timbangCfg && activeSatuan !== 'gram'
                                      ? 'decimal'
                                      : 'numeric'
                                  }
                                  disabled={isSubmitting}
                                  value={rawQty}
                                  onChange={(e) =>
                                    handleInputQuantity(item.id, e.target.value)
                                  }
                                  placeholder={
                                    timbangCfg
                                      ? activeSatuan === 'gram'
                                        ? '250'
                                        : '0,5'
                                      : '1'
                                  }
                                  aria-label={`Jumlah terjual ${item.nama}`}
                                  aria-invalid={Boolean(errMsg)}
                                  className={`h-9 min-w-0 flex-1 rounded-lg border bg-white px-2 text-center font-mono text-sm font-medium text-slate-900 tabular-nums focus:ring-2 focus:outline-none disabled:opacity-60 ${
                                    errMsg
                                      ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                                      : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600/15'
                                  }`}
                                />
                                <button
                                  type="button"
                                  onClick={() => handleStepQuantity(item, 1)}
                                  disabled={isSubmitting || numericQty >= maxQty}
                                  aria-label={`Tambah jumlah ${item.nama}`}
                                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-emerald-600"
                                >
                                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSelected(item.id)}
                                  disabled={isSubmitting}
                                  aria-label={`Hapus ${item.nama} dari pilihan`}
                                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-red-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                              {liveCalcNote && (
                                <p className="font-mono text-[11px] font-medium text-emerald-800 tabular-nums">
                                  {liveCalcNote}
                                </p>
                              )}
                              {errMsg && (
                                <p
                                  role="alert"
                                  className="flex items-center gap-1 text-xs font-medium text-red-600"
                                >
                                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>{errMsg}</span>
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Ringkasan Pilihan & Simpan Pencatatan */}
            <div
              id="kasir-checkout-panel"
              className="flex flex-col justify-between border-t border-slate-200 bg-slate-50/60 p-5 lg:col-span-4 lg:border-t-0 lg:border-l"
            >
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Daftar Barang Dipilih
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {selectedEntries.length === 0
                      ? 'Belum ada produk yang dipilih'
                      : `${formatAngka(totalsPreview.totalJenis)} jenis barang · ${totalsPreview.unitSummaryLabel}`}
                  </p>
                </div>

                {voiceAppliedNotice && (
                  <p
                    role="status"
                    className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
                  >
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{voiceAppliedNotice}</span>
                  </p>
                )}

                {selectedEntries.length > 0 ? (
                  <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                    {selectedEntries.map((entry) => (
                      <li
                        key={entry.item.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">
                            {entry.item.nama}
                          </p>
                          <p className="mt-0.5 font-mono text-slate-500 tabular-nums">
                            {entry.item.timbangConfig
                              ? `${formatAngkaDesimal(entry.parsedQty ?? 0, 3)} ${entry.satuan === 'gram' ? 'g' : entry.satuan} (${formatBeratGram(entry.calc.qtyBatang)}) × ${formatRupiah(entry.item.hargaJual)}/kg`
                              : entry.item.eceranConfig
                                ? entry.satuan === 'batang'
                                  ? `${entry.rawQty || '0'} btg${entry.calc.fullBungkusCount > 0 ? ' (harga bungkus)' : ''}`
                                  : `${entry.rawQty || '0'} bks × ${formatRupiah(entry.item.hargaJual)}`
                                : `${entry.rawQty || '0'} × ${formatRupiah(entry.item.hargaJual)}`}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatRupiah(entry.subtotal)}
                          </p>
                          <p
                            className={`font-mono tabular-nums ${
                              entry.profit > 0
                                ? 'text-emerald-700'
                                : entry.profit < 0
                                  ? 'text-red-600'
                                  : 'text-slate-500'
                            }`}
                          >
                            +{formatRupiah(entry.profit)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-xs text-slate-500">
                    Klik tombol <span className="font-semibold text-emerald-700">Pilih</span>{' '}
                    pada produk di grid sebelah kiri untuk memasukkannya ke pencatatan.
                  </div>
                )}

                <div>
                  <label
                    htmlFor="kasir-tanggal"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Tanggal Penjualan
                  </label>
                  <input
                    id="kasir-tanggal"
                    type="date"
                    max={getTodayInputDateString()}
                    value={tanggalInput}
                    onChange={(e) => setTanggalInput(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="kasir-catatan"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Catatan <span className="font-normal text-slate-400">(opsional)</span>
                  </label>
                  <input
                    id="kasir-catatan"
                    type="text"
                    maxLength={PENJUALAN_CATATAN_MAX_LENGTH}
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    placeholder="Contoh: Pembelian tunai / Nama pembeli"
                    className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-5 space-y-3 border-t border-slate-200 pt-4">
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Total Harga Jual</span>
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {formatRupiah(totalsPreview.totalJual)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Total Keuntungan</span>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        totalsPreview.totalKeuntungan > 0
                          ? 'text-emerald-700'
                          : totalsPreview.totalKeuntungan < 0
                            ? 'text-red-600'
                            : 'text-slate-700'
                      }`}
                    >
                      {formatRupiah(totalsPreview.totalKeuntungan)}
                    </span>
                  </div>
                </div>

                {submitError && (
                  <p
                    role="alert"
                    className="flex items-center gap-1.5 text-xs font-medium text-red-600"
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{submitError}</span>
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-[42px] w-full whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                >
                  {isSubmitting
                    ? 'Menyimpan...'
                    : selectedEntries.length > 1
                      ? `Catat ${selectedEntries.length} Barang Terjual`
                      : 'Catat Terjual'}
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Riwayat Barang Terjual */}
      <section
        aria-labelledby="riwayat-kasir-heading"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="riwayat-kasir-heading" className="text-base font-semibold text-slate-900">
              Riwayat Barang Terjual
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {historyFilter === 'hari-ini'
                ? `Menampilkan ${filteredSales.length} catatan hari ini`
                : `Menampilkan seluruh ${filteredSales.length} catatan`}
            </p>
          </div>

          <div className="inline-flex items-center gap-1 self-start rounded-lg bg-slate-100 p-1 sm:self-auto">
            <button
              type="button"
              onClick={() => setHistoryFilter('hari-ini')}
              className={`min-h-[34px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                historyFilter === 'hari-ini'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Hari Ini
            </button>
            <button
              type="button"
              onClick={() => setHistoryFilter('semua')}
              className={`min-h-[34px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                historyFilter === 'semua'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua ({sales.length})
            </button>
          </div>
        </div>

        {filteredSales.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">
              {historyFilter === 'hari-ini'
                ? 'Belum ada barang terjual hari ini'
                : 'Belum ada riwayat penjualan'}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
              Pilih satu atau beberapa barang dari grid produk di atas untuk mencatat barang yang
              terjual. Stok barang akan berkurang otomatis.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th scope="col" className="px-5 py-3">
                    Waktu
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Nama Barang
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Jumlah
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Total Jual
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Keuntungan
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSales.map((sale) => {
                  const cleanCatatan = decodeSaleCatatan(sale.catatan).cleanCatatan;
                  return (
                    <tr key={sale.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-5 py-3 font-mono text-xs whitespace-nowrap text-slate-500 tabular-nums">
                        {formatTanggalJam(sale.tanggal)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{sale.namaBarang}</div>
                        {cleanCatatan && (
                          <div className="mt-0.5 text-xs text-slate-500">{cleanCatatan}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums">
                        {formatSaleQtyDisplay(sale)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {formatRupiah(sale.totalPenjualan)}
                      </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-medium tabular-nums ${
                        sale.totalKeuntungan > 0
                          ? 'text-emerald-700'
                          : sale.totalKeuntungan < 0
                            ? 'text-red-600'
                            : 'text-slate-600'
                      }`}
                    >
                      {formatRupiah(sale.totalKeuntungan)}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onRequestCancelSale(sale)}
                        aria-label={`Batalkan penjualan ${sale.namaBarang}`}
                        className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Batalkan</span>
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

      {selectedEntries.length > 0 && (
        <div className="fixed inset-x-3 bottom-3 z-30 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white/95 px-4 py-2.5 shadow-lg backdrop-blur-xs lg:hidden">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-slate-600">
              {formatAngka(totalsPreview.totalJenis)} barang · {totalsPreview.unitSummaryLabel}
            </p>
            <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {formatRupiah(totalsPreview.totalJual)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              document
                .getElementById('kasir-checkout-panel')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
          >
            Ke Pembayaran
          </button>
        </div>
      )}
    </div>
  );
}
