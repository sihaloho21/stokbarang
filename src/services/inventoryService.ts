import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  BarangItem,
  BarangMasukEntryPayload,
  BarangMasukResult,
  CreateDraftBelanjaItemPayload,
  CreateSusutStokInput,
  DEFAULT_LOW_STOCK_THRESHOLD,
  DraftBelanja,
  DraftBelanjaItem,
  JejakWacItem,
  JejakWacSumber,
  KoreksiHppMode,
  MAX_LOW_STOCK_THRESHOLD,
  MAX_TIMBANG_ALERT_GRAM,
  MIN_LOW_STOCK_THRESHOLD,
  MIN_PRODUCT_ALERT_THRESHOLD,
  PenjualanItem,
  SLOP_MULTIPLIER,
  SYSTEM_CONFIG_DOC_PREFIX,
  SaleSatuanType,
  SatuanBelanja,
  StokOpnameCakupanMode,
  StokOpnameHeader,
  StokOpnameItem,
  StokOpnameItemPreview,
  SusutJenis,
  SusutStokItem,
  TIMBANG_GRAM_PER_KG,
  decodeKeteranganAndTags,
  decodeSaleCatatan,
  decodeSystemConfigDocument,
  encodeKeteranganWithTags,
  encodeLowStockConfigPayload,
  encodeSaleCatatanWithMeta,
  formatAngka,
  formatAngkaDesimal,
  formatBeratGram,
  formatRupiah,
  getTotalBatang,
  hitungPenjualanItem,
  hitungPreviewOpnameItem,
  hitungWac,
  isWeightUnit,
  normalizeEceranConfig,
  parseFlexibleLocalDate,
  toGramFromWeightUnit,
} from '../types/inventory';
import {
  BONUS_KATEGORI_MAX_LENGTH,
  BonusKategoriItem,
  BonusRincianItem,
  KaryawanInput,
  KaryawanItem,
  PAYROLL_BONUS_MAX,
  PAYROLL_GAJI_MAX,
  PenggajianInput,
  PenggajianItem,
  cleanSingleLine,
  decodePayrollDocument,
  encodeBonusKategoriPayload,
  encodeKaryawanRecordPayloads,
  encodePenggajianRecordPayloads,
  normalizeBonusRincian,
  sumBonusRincian,
  summarizeBonusKategori,
} from '../types/payroll';
import {
  BiayaOperasionalInput,
  BiayaOperasionalItem,
  OPERASIONAL_JUMLAH_MAX,
  OPERASIONAL_KATEGORI_MAX_LENGTH,
  OperasionalKategoriItem,
  decodeOperasionalDocument,
  encodeBiayaOperasionalPayload,
  encodeOperasionalKategoriPayload,
  isValidCalendarDate,
} from '../types/operasional';

const BARANG_COLLECTION = 'barang';
const PENJUALAN_COLLECTION = 'penjualan';
const DRAFT_BELANJA_COLLECTION = 'draftBelanja';
const DRAFT_BELANJA_ITEMS_SUBCOLLECTION = 'items';
const JEJAK_WAC_COLLECTION = 'jejakWac';
const SUSUT_STOK_COLLECTION = 'susutStok';
const STOK_OPNAME_COLLECTION = 'stokOpname';
const STOK_OPNAME_ITEMS_SUBCOLLECTION = 'items';

const LEGACY_LOCAL_BARANG_KEY = 'stok_barang_toko_v1';
const LEGACY_LOCAL_SALES_KEY = 'penjualan_barang_toko_v1';

export const BARANG_NAMA_MAX_LENGTH = 120;
export const BARANG_KETERANGAN_MAX_LENGTH = 500;
export const PENJUALAN_CATATAN_MAX_LENGTH = 300;
export const DRAFT_CATATAN_MAX_LENGTH = 200;
export const WAC_ALASAN_MAX_LENGTH = 300;
export const SUSUT_ALASAN_MAX_LENGTH = 300;
export const OPNAME_CAKUPAN_LABEL_MAX_LENGTH = 120;
export const OPNAME_CATATAN_MAX_LENGTH = 300;
export const OPNAME_MAX_ITEMS = 500;
export const BARANG_HARGA_MAX = 100_000_000_000;
export const BARANG_STOK_MAX = 100_000_000;
export const DRAFT_QTY_MAX = 1_000_000;
export const DRAFT_KG_QTY_MAX = 100_000;
export const DRAFT_MAX_ITEMS = 200;

export function clearLegacyDemoData(): void {
  try {
    window.localStorage.removeItem(LEGACY_LOCAL_BARANG_KEY);
    window.localStorage.removeItem(LEGACY_LOCAL_SALES_KEY);
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

export function generateRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rec-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function timestampToMillis(value: unknown): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (value && typeof value === 'object' && 'toMillis' in value) {
    const fn = (value as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn();
  }
  return 0;
}

function timestampToIso(value: unknown): string {
  const ms = timestampToMillis(value);
  return ms > 0 ? new Date(ms).toISOString() : '';
}

export function subscribeBarang(
  uid: string,
  onData: (items: BarangItem[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, BARANG_COLLECTION),
    where('ownerId', '==', uid),
    limit(500)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const mapped: Array<BarangItem & { _createdMs: number }> = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        const decoded = decodeKeteranganAndTags(data.keterangan, data.tags);
        return {
          id: docSnap.id,
          nama: typeof data.nama === 'string' ? data.nama : '',
          hargaModal: typeof data.hargaModal === 'number' ? data.hargaModal : 0,
          hargaJual: typeof data.hargaJual === 'number' ? data.hargaJual : 0,
          stok: typeof data.stok === 'number' ? data.stok : 0,
          keterangan: decoded.keterangan,
          tags: decoded.tags,
          batasAlert: decoded.batasAlert,
          eceranConfig: decoded.eceranConfig,
          timbangConfig: decoded.timbangConfig,
          _createdMs: timestampToMillis(data.createdAt),
        };
      });

      mapped.sort((a, b) => b._createdMs - a._createdMs);
      onData(mapped.map(({ _createdMs: _unused, ...item }) => item));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, BARANG_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribePenjualan(
  uid: string,
  onData: (sales: PenjualanItem[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, PENJUALAN_COLLECTION),
    where('ownerId', '==', uid),
    limit(5000)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const mapped: PenjualanItem[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          barangId: typeof data.barangId === 'string' ? data.barangId : '',
          namaBarang: typeof data.namaBarang === 'string' ? data.namaBarang : '',
          hargaModal: typeof data.hargaModal === 'number' ? data.hargaModal : 0,
          hargaJual: typeof data.hargaJual === 'number' ? data.hargaJual : 0,
          jumlah: typeof data.jumlah === 'number' ? data.jumlah : 0,
          totalPenjualan:
            typeof data.totalPenjualan === 'number' ? data.totalPenjualan : 0,
          totalKeuntungan:
            typeof data.totalKeuntungan === 'number' ? data.totalKeuntungan : 0,
          catatan: typeof data.catatan === 'string' ? data.catatan : '',
          tanggal: typeof data.tanggal === 'string' ? data.tanggal : '',
        };
      });

      mapped.sort(
        (a, b) =>
          parseFlexibleLocalDate(b.tanggal).getTime() -
          parseFlexibleLocalDate(a.tanggal).getTime()
      );
      onData(mapped);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, PENJUALAN_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeDraftBelanja(
  uid: string,
  onData: (drafts: DraftBelanja[]) => void,
  onError: (err: Error) => void,
  onPayrollData?: (payroll: {
    karyawan: KaryawanItem[];
    penggajian: PenggajianItem[];
    bonusKategori: BonusKategoriItem[];
  }) => void,
  onOperasionalData?: (operasional: {
    biayaOperasional: BiayaOperasionalItem[];
    operasionalKategori: OperasionalKategoriItem[];
  }) => void,
  onConfigData?: (config: {
    lowStockThreshold: number;
    configDocId: string | null;
  }) => void
): () => void {
  const q = query(
    collection(db, DRAFT_BELANJA_COLLECTION),
    where('ownerId', '==', uid),
    limit(1000)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const mappedDrafts: Array<DraftBelanja & { _createdMs: number }> = [];
      const mappedKaryawan: KaryawanItem[] = [];
      const mappedPenggajian: Array<PenggajianItem & { _createdMs: number }> = [];
      const mappedBonusKategori: BonusKategoriItem[] = [];
      const mappedBiayaOperasional: Array<BiayaOperasionalItem & { _createdMs: number }> = [];
      const mappedOperasionalKategori: OperasionalKategoriItem[] = [];
      let lowStockThreshold = DEFAULT_LOW_STOCK_THRESHOLD;
      let configDocId: string | null = null;
      const pendingExtensions: Array<{
        parentId: string;
        extId: string;
        bonusRincian: BonusRincianItem[];
      }> = [];

      for (const docSnap of snapshot.docs) {
        const data = docSnap.data();
        const createdMs = timestampToMillis(data.createdAt);
        const createdAtIso = timestampToIso(data.createdAt);

        const decodedConfig = decodeSystemConfigDocument(docSnap.id, data);
        if (decodedConfig) {
          lowStockThreshold = decodedConfig.lowStockThreshold;
          configDocId = docSnap.id;
          continue;
        }

        const decodedOperasional = decodeOperasionalDocument(docSnap.id, data, createdAtIso);
        if (decodedOperasional.kind === 'operasionalKategori') {
          mappedOperasionalKategori.push(decodedOperasional.item);
          continue;
        }
        if (decodedOperasional.kind === 'biayaOperasional') {
          mappedBiayaOperasional.push({ ...decodedOperasional.item, _createdMs: createdMs });
          continue;
        }

        const decodedPayroll = decodePayrollDocument(docSnap.id, data, createdAtIso);

        if (decodedPayroll.kind === 'bonusKategori') {
          mappedBonusKategori.push(decodedPayroll.item);
          continue;
        }
        if (decodedPayroll.kind === 'pext') {
          pendingExtensions.push({
            parentId: decodedPayroll.parentId,
            extId: decodedPayroll.extId,
            bonusRincian: decodedPayroll.bonusRincian,
          });
          continue;
        }
        if (decodedPayroll.kind === 'karyawan') {
          mappedKaryawan.push(decodedPayroll.item);
          continue;
        }
        if (decodedPayroll.kind === 'penggajian') {
          mappedPenggajian.push({ ...decodedPayroll.item, _createdMs: createdMs });
          continue;
        }

        const status = data.status === 'selesai' ? 'selesai' : 'draft';
        const approvedIso = timestampToIso(data.approvedAt);
        mappedDrafts.push({
          id: docSnap.id,
          catatan: typeof data.catatan === 'string' ? data.catatan : '',
          status,
          itemCount: typeof data.itemCount === 'number' ? data.itemCount : 0,
          totalBungkus: typeof data.totalBungkus === 'number' ? data.totalBungkus : 0,
          totalBelanjaModal:
            typeof data.totalBelanjaModal === 'number' ? data.totalBelanjaModal : 0,
          createdAtIso,
          updatedAtIso: timestampToIso(data.updatedAt),
          approvedAtIso: approvedIso || null,
          _createdMs: createdMs,
        });
      }

      if (pendingExtensions.length > 0) {
        const karyawanMap = new Map(mappedKaryawan.map((emp) => [emp.id, emp]));
        const penggajianMap = new Map(mappedPenggajian.map((rec) => [rec.id, rec]));

        for (const ext of pendingExtensions) {
          const emp = karyawanMap.get(ext.parentId);
          if (emp) {
            emp.extIds.push(ext.extId);
            emp.bonusRincianDefault = normalizeBonusRincian([
              ...emp.bonusRincianDefault,
              ...ext.bonusRincian,
            ]);
            emp.bonusDefault = sumBonusRincian(emp.bonusRincianDefault);
            emp.kategoriBonusDefault = summarizeBonusKategori(emp.bonusRincianDefault);
            continue;
          }

          const rec = penggajianMap.get(ext.parentId);
          if (rec) {
            rec.extIds.push(ext.extId);
            rec.bonusRincian = normalizeBonusRincian([
              ...rec.bonusRincian,
              ...ext.bonusRincian,
            ]);
            rec.bonus = sumBonusRincian(rec.bonusRincian);
            rec.kategoriBonus = summarizeBonusKategori(rec.bonusRincian);
            rec.totalGaji = Math.max(0, rec.gajiPokok + rec.bonus - rec.potongan);
          }
        }
      }

      mappedDrafts.sort((a, b) => b._createdMs - a._createdMs);
      onData(mappedDrafts.map(({ _createdMs: _unused, ...draft }) => draft));

      if (onPayrollData) {
        mappedKaryawan.sort((a, b) => {
          if (a.aktif !== b.aktif) return a.aktif ? -1 : 1;
          return a.nama.localeCompare(b.nama, 'id-ID');
        });
        mappedPenggajian.sort(
          (a, b) =>
            b.periode.localeCompare(a.periode) ||
            b._createdMs - a._createdMs ||
            a.namaKaryawan.localeCompare(b.namaKaryawan, 'id-ID')
        );
        mappedBonusKategori.sort((a, b) => a.nama.localeCompare(b.nama, 'id-ID'));
        onPayrollData({
          karyawan: mappedKaryawan,
          penggajian: mappedPenggajian.map(({ _createdMs: _unused, ...rec }) => rec),
          bonusKategori: mappedBonusKategori,
        });
      }

      if (onOperasionalData) {
        mappedBiayaOperasional.sort(
          (a, b) =>
            b.tanggal.localeCompare(a.tanggal) ||
            b._createdMs - a._createdMs ||
            a.nama.localeCompare(b.nama, 'id-ID')
        );
        mappedOperasionalKategori.sort((a, b) => a.nama.localeCompare(b.nama, 'id-ID'));
        onOperasionalData({
          biayaOperasional: mappedBiayaOperasional.map(({ _createdMs: _unused, ...rec }) => rec),
          operasionalKategori: mappedOperasionalKategori,
        });
      }

      if (onConfigData) {
        onConfigData({ lowStockThreshold, configDocId });
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, DRAFT_BELANJA_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchDraftBelanjaItems(
  uid: string,
  draftId: string
): Promise<DraftBelanjaItem[]> {
  const path = `${DRAFT_BELANJA_COLLECTION}/${draftId}/${DRAFT_BELANJA_ITEMS_SUBCOLLECTION}`;
  try {
    const q = query(
      collection(db, DRAFT_BELANJA_COLLECTION, draftId, DRAFT_BELANJA_ITEMS_SUBCOLLECTION),
      where('ownerId', '==', uid),
      limit(DRAFT_MAX_ITEMS)
    );
    const snapshot = await getDocs(q);
    const items: Array<DraftBelanjaItem & { _createdMs: number }> = snapshot.docs.map(
      (docSnap) => {
        const data = docSnap.data();
        const satuan: SatuanBelanja =
          data.satuan === 'kg'
            ? 'kg'
            : data.satuan === 'slop'
              ? 'slop'
              : 'bungkus';
        return {
          id: docSnap.id,
          draftId: typeof data.draftId === 'string' ? data.draftId : draftId,
          barangId: typeof data.barangId === 'string' ? data.barangId : '',
          namaBarang: typeof data.namaBarang === 'string' ? data.namaBarang : '',
          hargaModal: typeof data.hargaModal === 'number' ? data.hargaModal : 0,
          qty: typeof data.qty === 'number' ? data.qty : 1,
          satuan,
          totalBungkus: typeof data.totalBungkus === 'number' ? data.totalBungkus : 0,
          subtotalModal: typeof data.subtotalModal === 'number' ? data.subtotalModal : 0,
          _createdMs: timestampToMillis(data.createdAt),
        };
      }
    );

    items.sort((a, b) => a._createdMs - b._createdMs || a.namaBarang.localeCompare(b.namaBarang));
    return items.map(({ _createdMs: _unused, ...item }) => item);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDraftBelanjaInDb(
  uid: string,
  catatan: string,
  entries: CreateDraftBelanjaItemPayload[]
): Promise<{
  draftId: string;
  itemCount: number;
  totalBungkus: number;
  totalBelanjaModal: number;
  createdBarangCount: number;
}> {
  if (entries.length === 0) {
    throw new Error('Pilih minimal satu barang terlebih dahulu.');
  }
  if (entries.length > DRAFT_MAX_ITEMS) {
    throw new Error(`Maksimal ${DRAFT_MAX_ITEMS} barang dalam satu draft belanja.`);
  }

  let grandTotalBungkus = 0;
  let grandTotalModal = 0;
  const manualNewEntries: Array<{
    newBarangId: string;
    namaBarang: string;
    hargaModal: number;
    hargaJual: number;
    isTimbang: boolean;
  }> = [];

  const preparedItems = entries.map((entry) => {
    const cleanNama = entry.namaBarang.trim().slice(0, BARANG_NAMA_MAX_LENGTH);
    if (!cleanNama) {
      throw new Error('Nama barang pada daftar belanja wajib diisi.');
    }

    const isKg = entry.satuan === 'kg';
    let safeQty = entry.qty;
    if (isKg) {
      if (
        !Number.isFinite(entry.qty) ||
        entry.qty < 0.001 ||
        entry.qty > DRAFT_KG_QTY_MAX
      ) {
        throw new Error(`Berat (kg) untuk "${cleanNama}" tidak valid.`);
      }
      safeQty = Math.round(entry.qty * TIMBANG_GRAM_PER_KG) / TIMBANG_GRAM_PER_KG;
      if (safeQty < 0.001) {
        throw new Error(`Berat (kg) untuk "${cleanNama}" minimal 0,001 kg (1 gram).`);
      }
    } else if (!Number.isInteger(entry.qty) || entry.qty < 1 || entry.qty > DRAFT_QTY_MAX) {
      throw new Error(`QTY untuk "${cleanNama}" tidak valid.`);
    }

    if (
      !Number.isFinite(entry.hargaModal) ||
      entry.hargaModal < 0 ||
      entry.hargaModal > BARANG_HARGA_MAX
    ) {
      throw new Error(`Harga modal untuk "${cleanNama}" tidak valid.`);
    }

    const safeHargaJualRaw =
      typeof entry.hargaJual === 'number' && Number.isFinite(entry.hargaJual)
        ? entry.hargaJual
        : entry.hargaModal;
    if (safeHargaJualRaw < 0 || safeHargaJualRaw > BARANG_HARGA_MAX) {
      throw new Error(`Harga jual untuk "${cleanNama}" tidak valid.`);
    }

    const isTimbangNew = Boolean(entry.isTimbang || isKg);
    let resolvedBarangId = entry.barangId;
    if (entry.isManualNew) {
      resolvedBarangId = generateRecordId();
      manualNewEntries.push({
        newBarangId: resolvedBarangId,
        namaBarang: cleanNama,
        hargaModal: Math.round(entry.hargaModal),
        hargaJual: Math.round(safeHargaJualRaw),
        isTimbang: isTimbangNew,
      });
    }

    const totalBungkus = isKg
      ? Math.round(safeQty * TIMBANG_GRAM_PER_KG)
      : safeQty * (entry.satuan === 'slop' ? SLOP_MULTIPLIER : 1);
    const subtotalModal = isKg
      ? Math.round(entry.hargaModal * (totalBungkus / TIMBANG_GRAM_PER_KG))
      : entry.hargaModal * totalBungkus;

    grandTotalBungkus += totalBungkus;
    grandTotalModal += subtotalModal;

    return {
      id: generateRecordId(),
      barangId: resolvedBarangId,
      namaBarang: cleanNama,
      hargaModal: entry.hargaModal,
      qty: safeQty,
      satuan: entry.satuan,
      totalBungkus,
      subtotalModal,
    };
  });

  if (grandTotalBungkus > BARANG_STOK_MAX) {
    throw new Error('Total kuantitas pada daftar belanja melebihi batas maksimum.');
  }

  if (manualNewEntries.length > 0) {
    const barangBatch = writeBatch(db);
    for (const newEntry of manualNewEntries) {
      const encodedKet = newEntry.isTimbang
        ? encodeKeteranganWithTags(
            '',
            [],
            BARANG_KETERANGAN_MAX_LENGTH,
            null,
            null,
            { unit: 'kg' }
          ).value
        : '';
      barangBatch.set(doc(db, BARANG_COLLECTION, newEntry.newBarangId), {
        ownerId: uid,
        nama: newEntry.namaBarang,
        hargaModal: newEntry.hargaModal,
        hargaJual: newEntry.hargaJual,
        stok: 0,
        keterangan: encodedKet,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      barangBatch.set(doc(db, JEJAK_WAC_COLLECTION, generateRecordId()), {
        ownerId: uid,
        barangId: newEntry.newBarangId,
        namaBarang: newEntry.namaBarang,
        sumber: 'stok_awal' as JejakWacSumber,
        hppSebelumnya: 0,
        hppBaru: newEntry.hargaModal,
        hargaBeliBaru: newEntry.hargaModal,
        stokSebelumnya: 0,
        qtyMasuk: 0,
        stokSesudah: 0,
        alasan: 'Pencatatan produk baru dari Daftar Belanja Grosir',
        createdAt: serverTimestamp(),
      });
    }
    try {
      await barangBatch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, BARANG_COLLECTION);
    }
  }

  const draftId = generateRecordId();
  const safeCatatan = catatan.trim().slice(0, DRAFT_CATATAN_MAX_LENGTH);
  const batch = writeBatch(db);
  const draftRef = doc(db, DRAFT_BELANJA_COLLECTION, draftId);

  batch.set(draftRef, {
    ownerId: uid,
    catatan: safeCatatan,
    status: 'draft',
    itemCount: preparedItems.length,
    totalBungkus: grandTotalBungkus,
    totalBelanjaModal: grandTotalModal,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const item of preparedItems) {
    const itemRef = doc(
      db,
      DRAFT_BELANJA_COLLECTION,
      draftId,
      DRAFT_BELANJA_ITEMS_SUBCOLLECTION,
      item.id
    );
    batch.set(itemRef, {
      ownerId: uid,
      draftId,
      barangId: item.barangId,
      namaBarang: item.namaBarang,
      hargaModal: item.hargaModal,
      qty: item.qty,
      satuan: item.satuan,
      totalBungkus: item.totalBungkus,
      subtotalModal: item.subtotalModal,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return {
      draftId,
      itemCount: preparedItems.length,
      totalBungkus: grandTotalBungkus,
      totalBelanjaModal: grandTotalModal,
      createdBarangCount: manualNewEntries.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${DRAFT_BELANJA_COLLECTION}/${draftId}`);
  }
}

export async function removeDraftBelanjaItemInDb(
  draftId: string,
  itemId: string
): Promise<void> {
  const draftRef = doc(db, DRAFT_BELANJA_COLLECTION, draftId);
  const itemRef = doc(
    db,
    DRAFT_BELANJA_COLLECTION,
    draftId,
    DRAFT_BELANJA_ITEMS_SUBCOLLECTION,
    itemId
  );

  try {
    await runTransaction(db, async (transaction) => {
      const [draftSnap, itemSnap] = await Promise.all([
        transaction.get(draftRef),
        transaction.get(itemRef),
      ]);

      if (!draftSnap.exists()) {
        throw new Error('Draft daftar belanja tidak ditemukan.');
      }
      const draftData = draftSnap.data();
      if (draftData.status !== 'draft') {
        throw new Error('Draft daftar belanja ini sudah selesai diproses.');
      }
      if (!itemSnap.exists()) {
        return;
      }

      const itemData = itemSnap.data();
      const itemBungkus =
        typeof itemData.totalBungkus === 'number' ? itemData.totalBungkus : 0;
      const itemSubtotal =
        typeof itemData.subtotalModal === 'number' ? itemData.subtotalModal : 0;

      const currentCount = typeof draftData.itemCount === 'number' ? draftData.itemCount : 0;
      const currentBungkus =
        typeof draftData.totalBungkus === 'number' ? draftData.totalBungkus : 0;
      const currentModal =
        typeof draftData.totalBelanjaModal === 'number' ? draftData.totalBelanjaModal : 0;

      transaction.delete(itemRef);
      transaction.update(draftRef, {
        itemCount: Math.max(0, currentCount - 1),
        totalBungkus: Math.max(0, currentBungkus - itemBungkus),
        totalBelanjaModal: Math.max(0, currentModal - itemSubtotal),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('tidak ditemukan') ||
        error.message.includes('sudah selesai'))
    ) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `${DRAFT_BELANJA_COLLECTION}/${draftId}/${DRAFT_BELANJA_ITEMS_SUBCOLLECTION}/${itemId}`
    );
  }
}

export async function updateDraftBelanjaInDb(
  draftId: string,
  catatan: string,
  rows: DraftBelanjaItem[]
): Promise<void> {
  const safeCatatan = catatan.trim().slice(0, DRAFT_CATATAN_MAX_LENGTH);
  const draftRef = doc(db, DRAFT_BELANJA_COLLECTION, draftId);

  let totalBungkus = 0;
  let totalBelanjaModal = 0;

  const validatedRows = rows.map((row) => {
    const isKg = row.satuan === 'kg';
    let safeQty = row.qty;
    if (isKg) {
      if (
        !Number.isFinite(row.qty) ||
        row.qty < 0.001 ||
        row.qty > DRAFT_KG_QTY_MAX
      ) {
        throw new Error(`Berat (kg) untuk "${row.namaBarang}" tidak valid.`);
      }
      safeQty = Math.round(row.qty * TIMBANG_GRAM_PER_KG) / TIMBANG_GRAM_PER_KG;
      if (safeQty < 0.001) {
        throw new Error(`Berat (kg) untuk "${row.namaBarang}" minimal 0,001 kg.`);
      }
    } else if (!Number.isInteger(row.qty) || row.qty < 1 || row.qty > DRAFT_QTY_MAX) {
      throw new Error(`QTY untuk "${row.namaBarang}" tidak valid.`);
    }
    if (
      !Number.isFinite(row.hargaModal) ||
      row.hargaModal < 0 ||
      row.hargaModal > BARANG_HARGA_MAX
    ) {
      throw new Error(`Harga beli untuk "${row.namaBarang}" tidak valid.`);
    }
    const rowBungkus = isKg
      ? Math.round(safeQty * TIMBANG_GRAM_PER_KG)
      : safeQty * (row.satuan === 'slop' ? SLOP_MULTIPLIER : 1);
    const rowSubtotal = isKg
      ? Math.round(row.hargaModal * (rowBungkus / TIMBANG_GRAM_PER_KG))
      : row.hargaModal * rowBungkus;
    totalBungkus += rowBungkus;
    totalBelanjaModal += rowSubtotal;
    return {
      ...row,
      qty: safeQty,
      totalBungkus: rowBungkus,
      subtotalModal: rowSubtotal,
    };
  });

  if (totalBungkus > BARANG_STOK_MAX) {
    throw new Error('Total kuantitas pada daftar belanja melebihi batas maksimum.');
  }

  try {
    await runTransaction(db, async (transaction) => {
      const draftSnap = await transaction.get(draftRef);
      if (!draftSnap.exists()) {
        throw new Error('Draft daftar belanja tidak ditemukan.');
      }
      if (draftSnap.data().status !== 'draft') {
        throw new Error('Draft daftar belanja ini sudah selesai diproses.');
      }

      for (const row of validatedRows) {
        const itemRef = doc(
          db,
          DRAFT_BELANJA_COLLECTION,
          draftId,
          DRAFT_BELANJA_ITEMS_SUBCOLLECTION,
          row.id
        );
        transaction.update(itemRef, {
          hargaModal: row.hargaModal,
          qty: row.qty,
          satuan: row.satuan,
          totalBungkus: row.totalBungkus,
          subtotalModal: row.subtotalModal,
          updatedAt: serverTimestamp(),
        });
      }

      transaction.update(draftRef, {
        catatan: safeCatatan,
        itemCount: validatedRows.length,
        totalBungkus,
        totalBelanjaModal,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('tidak ditemukan') ||
        error.message.includes('sudah selesai') ||
        error.message.includes('tidak valid'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `${DRAFT_BELANJA_COLLECTION}/${draftId}`);
  }
}

export async function approveDraftBelanjaInDb(
  uid: string,
  draftId: string,
  catatan: string,
  rows: DraftBelanjaItem[]
): Promise<{ itemCount: number; totalBungkus: number }> {
  if (rows.length === 0) {
    throw new Error('Tidak ada barang dalam daftar belanja untuk dimasukkan ke stok.');
  }

  const safeCatatan = catatan.trim().slice(0, DRAFT_CATATAN_MAX_LENGTH);
  let grandTotalBungkus = 0;
  let grandTotalModal = 0;
  const incomingByBarangId = new Map<
    string,
    {
      bungkus: number;
      totalCost: number;
      nama: string;
      hasKg: boolean;
      hasNonKg: boolean;
    }
  >();

  const validatedRows = rows.map((row) => {
    const isKg = row.satuan === 'kg';
    let safeQty = row.qty;
    if (isKg) {
      if (
        !Number.isFinite(row.qty) ||
        row.qty < 0.001 ||
        row.qty > DRAFT_KG_QTY_MAX
      ) {
        throw new Error(`Berat (kg) untuk "${row.namaBarang}" tidak valid.`);
      }
      safeQty = Math.round(row.qty * TIMBANG_GRAM_PER_KG) / TIMBANG_GRAM_PER_KG;
      if (safeQty < 0.001) {
        throw new Error(`Berat (kg) untuk "${row.namaBarang}" minimal 0,001 kg.`);
      }
    } else if (!Number.isInteger(row.qty) || row.qty < 1 || row.qty > DRAFT_QTY_MAX) {
      throw new Error(`QTY untuk "${row.namaBarang}" tidak valid.`);
    }
    if (
      !Number.isFinite(row.hargaModal) ||
      row.hargaModal < 0 ||
      row.hargaModal > BARANG_HARGA_MAX
    ) {
      throw new Error(`Harga beli untuk "${row.namaBarang}" tidak valid.`);
    }
    const rowBungkus = isKg
      ? Math.round(safeQty * TIMBANG_GRAM_PER_KG)
      : safeQty * (row.satuan === 'slop' ? SLOP_MULTIPLIER : 1);
    const rowSubtotal = isKg
      ? Math.round(row.hargaModal * (rowBungkus / TIMBANG_GRAM_PER_KG))
      : row.hargaModal * rowBungkus;

    grandTotalBungkus += rowBungkus;
    grandTotalModal += rowSubtotal;

    const existingAgg = incomingByBarangId.get(row.barangId);
    incomingByBarangId.set(row.barangId, {
      bungkus: (existingAgg?.bungkus ?? 0) + rowBungkus,
      totalCost: (existingAgg?.totalCost ?? 0) + rowSubtotal,
      nama: row.namaBarang,
      hasKg: Boolean(existingAgg?.hasKg || isKg),
      hasNonKg: Boolean(existingAgg?.hasNonKg || !isKg),
    });

    return {
      ...row,
      qty: safeQty,
      totalBungkus: rowBungkus,
      subtotalModal: rowSubtotal,
    };
  });

  if (grandTotalBungkus > BARANG_STOK_MAX) {
    throw new Error('Total kuantitas pada daftar belanja melebihi batas maksimum.');
  }

  const draftRef = doc(db, DRAFT_BELANJA_COLLECTION, draftId);
  const uniqueBarangEntries = Array.from(incomingByBarangId.entries());

  try {
    await runTransaction(db, async (transaction) => {
      const draftSnap = await transaction.get(draftRef);
      if (!draftSnap.exists()) {
        throw new Error('Draft daftar belanja tidak ditemukan.');
      }
      if (draftSnap.data().status !== 'draft') {
        throw new Error('Draft daftar belanja ini sudah diproses masuk ke stok sebelumnya.');
      }

      const barangRefs = uniqueBarangEntries.map(([barangId]) =>
        doc(db, BARANG_COLLECTION, barangId)
      );
      const barangSnaps = await Promise.all(
        barangRefs.map((ref) => transaction.get(ref))
      );

      for (let i = 0; i < uniqueBarangEntries.length; i += 1) {
        const [, info] = uniqueBarangEntries[i];
        const barangSnap = barangSnaps[i];
        if (!barangSnap.exists()) {
          throw new Error(
            `Barang "${info.nama}" sudah tidak ada di Data Barang. Hapus baris tersebut dari daftar belanja terlebih dahulu.`
          );
        }

        const liveData = barangSnap.data();
        const liveStok = typeof liveData.stok === 'number' ? liveData.stok : 0;
        const liveModal =
          typeof liveData.hargaModal === 'number' ? liveData.hargaModal : 0;
        const liveNama =
          typeof liveData.nama === 'string' && liveData.nama ? liveData.nama : info.nama;
        const decodedLive = decodeKeteranganAndTags(liveData.keterangan, liveData.tags);
        const isTimbang = Boolean(decodedLive.timbangConfig);

        if (isTimbang && (!info.hasKg || info.hasNonKg)) {
          throw new Error(
            `Produk timbangan "${liveNama}" harus menggunakan satuan kg pada daftar belanja.`
          );
        }
        if (!isTimbang && info.hasKg) {
          throw new Error(
            `Produk satuan "${liveNama}" tidak dapat menggunakan satuan kg pada daftar belanja.`
          );
        }

        const nextStok = liveStok + info.bungkus;
        if (nextStok > BARANG_STOK_MAX) {
          throw new Error(
            `Stok "${liveNama}" melebihi batas maksimum penyimpanan.`
          );
        }

        let hargaBeliBaru = 0;
        let hppBaru = liveModal;
        if (isTimbang) {
          const effectiveOldKg = liveStok / TIMBANG_GRAM_PER_KG;
          const incomingKg = info.bungkus / TIMBANG_GRAM_PER_KG;
          hargaBeliBaru = Math.round(info.totalCost / incomingKg);
          hppBaru = hitungWac({
            stokLama: effectiveOldKg,
            hppLama: liveModal,
            qtyBaru: incomingKg,
            hargaBeliBaru,
          });
        } else {
          const effectiveOldStok = decodedLive.eceranConfig
            ? liveStok +
              decodedLive.eceranConfig.sisaBatang /
                decodedLive.eceranConfig.isiPerBungkus
            : liveStok;
          hargaBeliBaru = Math.round(info.totalCost / info.bungkus);
          hppBaru = hitungWac({
            stokLama: effectiveOldStok,
            hppLama: liveModal,
            qtyBaru: info.bungkus,
            hargaBeliBaru,
          });
        }

        transaction.update(barangRefs[i], {
          stok: nextStok,
          hargaModal: hppBaru,
          updatedAt: serverTimestamp(),
        });

        const wacLogRef = doc(db, JEJAK_WAC_COLLECTION, generateRecordId());
        const wacReason = safeCatatan
          ? `Barang masuk (${safeCatatan})`
          : 'Barang masuk dari Draft Belanja Grosir';

        transaction.set(wacLogRef, {
          ownerId: uid,
          barangId: barangSnap.id,
          namaBarang: liveNama.slice(0, BARANG_NAMA_MAX_LENGTH),
          sumber: 'belanja_masuk' as JejakWacSumber,
          hppSebelumnya: liveModal,
          hppBaru,
          hargaBeliBaru,
          stokSebelumnya: liveStok,
          qtyMasuk: info.bungkus,
          stokSesudah: nextStok,
          alasan: wacReason.slice(0, WAC_ALASAN_MAX_LENGTH),
          createdAt: serverTimestamp(),
        });
      }

      for (const row of validatedRows) {
        const itemRef = doc(
          db,
          DRAFT_BELANJA_COLLECTION,
          draftId,
          DRAFT_BELANJA_ITEMS_SUBCOLLECTION,
          row.id
        );
        transaction.update(itemRef, {
          hargaModal: row.hargaModal,
          qty: row.qty,
          satuan: row.satuan,
          totalBungkus: row.totalBungkus,
          subtotalModal: row.subtotalModal,
          updatedAt: serverTimestamp(),
        });
      }

      transaction.update(draftRef, {
        catatan: safeCatatan,
        status: 'selesai',
        itemCount: validatedRows.length,
        totalBungkus: grandTotalBungkus,
        totalBelanjaModal: grandTotalModal,
        approvedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    return {
      itemCount: validatedRows.length,
      totalBungkus: grandTotalBungkus,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('tidak ditemukan') ||
        error.message.includes('sudah diproses') ||
        error.message.includes('tidak ada di Data Barang') ||
        error.message.includes('melebihi batas') ||
        error.message.includes('tidak valid') ||
        error.message.includes('Tidak ada barang'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `${DRAFT_BELANJA_COLLECTION}/${draftId}`);
  }
}

export async function recordBarangMasukBatchInDb(
  uid: string,
  entries: BarangMasukEntryPayload[],
  catatan: string
): Promise<BarangMasukResult> {
  if (entries.length === 0) {
    throw new Error('Pilih minimal satu barang untuk dicatat masuk ke stok.');
  }
  if (entries.length > DRAFT_MAX_ITEMS) {
    throw new Error(`Maksimal ${DRAFT_MAX_ITEMS} baris dalam satu pencatatan barang masuk.`);
  }

  const safeCatatan = catatan.trim().slice(0, DRAFT_CATATAN_MAX_LENGTH);

  interface ValidatedExistingAgg {
    barangId: string;
    namaFallback: string;
    baseQty: number;
    totalCost: number;
    hasKg: boolean;
    hasNonKg: boolean;
    summaryParts: string[];
  }

  interface ValidatedNewProduct {
    newBarangId: string;
    nama: string;
    encodedKeterangan: string;
    hargaModalPerBase: number;
    hargaJual: number;
    baseQty: number;
    totalCost: number;
    isTimbang: boolean;
    reasonText: string;
  }

  const existingAggMap = new Map<string, ValidatedExistingAgg>();
  const newProducts: ValidatedNewProduct[] = [];
  let totalBungkus = 0;
  let totalGram = 0;
  let totalModalBelanja = 0;

  for (const entry of entries) {
    const labelNama =
      entry.kind === 'new' ? entry.nama.trim() : entry.namaBarang.trim();
    const isKg = entry.satuan === 'kg';

    let safeQty = entry.qty;
    if (isKg) {
      if (
        !Number.isFinite(entry.qty) ||
        entry.qty < 0.001 ||
        entry.qty > DRAFT_KG_QTY_MAX
      ) {
        throw new Error(`Berat (kg) untuk "${labelNama || 'barang'}" tidak valid.`);
      }
      safeQty = Math.round(entry.qty * TIMBANG_GRAM_PER_KG) / TIMBANG_GRAM_PER_KG;
      if (safeQty < 0.001) {
        throw new Error(`Berat (kg) untuk "${labelNama || 'barang'}" minimal 0,001 kg.`);
      }
    } else if (
      !Number.isInteger(entry.qty) ||
      entry.qty < 1 ||
      entry.qty > DRAFT_QTY_MAX
    ) {
      throw new Error(`QTY untuk "${labelNama || 'barang'}" tidak valid.`);
    }

    if (
      !Number.isFinite(entry.hargaBeliPerSatuan) ||
      entry.hargaBeliPerSatuan < 0 ||
      entry.hargaBeliPerSatuan > BARANG_HARGA_MAX
    ) {
      throw new Error(`Harga beli untuk "${labelNama || 'barang'}" tidak valid.`);
    }

    const safeHargaBeliPerSatuan = Math.round(entry.hargaBeliPerSatuan);
    const baseQty = isKg
      ? Math.round(safeQty * TIMBANG_GRAM_PER_KG)
      : safeQty * (entry.satuan === 'slop' ? SLOP_MULTIPLIER : 1);

    if (baseQty < 1 || baseQty > BARANG_STOK_MAX) {
      throw new Error(`Jumlah masuk untuk "${labelNama || 'barang'}" melebihi batas maksimum.`);
    }

    const rowTotalCost = isKg
      ? Math.round(safeHargaBeliPerSatuan * (baseQty / TIMBANG_GRAM_PER_KG))
      : safeHargaBeliPerSatuan * safeQty;

    const hargaModalPerBase = isKg
      ? safeHargaBeliPerSatuan
      : Math.round(rowTotalCost / baseQty);

    if (hargaModalPerBase > BARANG_HARGA_MAX) {
      throw new Error(`Harga beli satuan untuk "${labelNama || 'barang'}" terlalu besar.`);
    }

    const unitText = isKg
      ? `${formatAngkaDesimal(safeQty, 3)} kg @ ${formatRupiah(safeHargaBeliPerSatuan)}/kg`
      : entry.satuan === 'slop'
        ? `${formatAngka(safeQty)} slop (${formatAngka(baseQty)} bks) @ ${formatRupiah(safeHargaBeliPerSatuan)}/slop`
        : `${formatAngka(safeQty)} bks @ ${formatRupiah(safeHargaBeliPerSatuan)}/bks`;

    if (isKg) {
      totalGram += baseQty;
    } else {
      totalBungkus += baseQty;
    }
    totalModalBelanja += rowTotalCost;

    if (entry.kind === 'new') {
      const cleanNama = entry.nama.trim();
      if (!cleanNama) {
        throw new Error('Nama produk baru wajib diisi.');
      }
      if (cleanNama.length > BARANG_NAMA_MAX_LENGTH) {
        throw new Error(`Nama produk "${cleanNama}" maksimal ${BARANG_NAMA_MAX_LENGTH} karakter.`);
      }
      if (entry.isTimbang && !isKg) {
        throw new Error(`Produk timbangan "${cleanNama}" harus menggunakan satuan kg.`);
      }
      if (!entry.isTimbang && isKg) {
        throw new Error(`Produk satuan "${cleanNama}" tidak dapat menggunakan satuan kg.`);
      }
      if (
        !Number.isFinite(entry.hargaJual) ||
        entry.hargaJual < 0 ||
        entry.hargaJual > BARANG_HARGA_MAX
      ) {
        throw new Error(`Harga jual untuk "${cleanNama}" tidak valid.`);
      }

      const cleanEceran = entry.isTimbang
        ? null
        : entry.eceranConfig
          ? normalizeEceranConfig({ ...entry.eceranConfig, sisaBatang: 0 })
          : null;
      const cleanTimbang = entry.isTimbang ? { unit: 'kg' as const } : null;
      const encoded = encodeKeteranganWithTags(
        '',
        entry.tags ?? [],
        BARANG_KETERANGAN_MAX_LENGTH,
        null,
        cleanEceran,
        cleanTimbang
      );
      if (encoded.tooLong || encoded.worstCaseTooLong) {
        throw new Error(`Tag atau konfigurasi "${cleanNama}" terlalu panjang.`);
      }

      const reasonPrefix = safeCatatan
        ? `Produk baru & stok masuk (${safeCatatan})`
        : 'Produk baru & stok masuk langsung';

      newProducts.push({
        newBarangId: generateRecordId(),
        nama: cleanNama,
        encodedKeterangan: encoded.value,
        hargaModalPerBase,
        hargaJual: Math.round(entry.hargaJual),
        baseQty,
        totalCost: rowTotalCost,
        isTimbang: entry.isTimbang,
        reasonText: `${reasonPrefix} · ${unitText}`.slice(0, WAC_ALASAN_MAX_LENGTH),
      });
    } else {
      if (!entry.barangId) {
        throw new Error('ID barang tidak valid.');
      }
      const existing = existingAggMap.get(entry.barangId);
      if (existing) {
        const nextQty = existing.baseQty + baseQty;
        if (nextQty > BARANG_STOK_MAX) {
          throw new Error(`Jumlah masuk untuk "${existing.namaFallback}" melebihi batas maksimum.`);
        }
        existing.baseQty = nextQty;
        existing.totalCost += rowTotalCost;
        existing.hasKg = existing.hasKg || isKg;
        existing.hasNonKg = existing.hasNonKg || !isKg;
        existing.summaryParts.push(unitText);
      } else {
        existingAggMap.set(entry.barangId, {
          barangId: entry.barangId,
          namaFallback: labelNama || 'Barang',
          baseQty,
          totalCost: rowTotalCost,
          hasKg: isKg,
          hasNonKg: !isKg,
          summaryParts: [unitText],
        });
      }
    }
  }

  const existingAggList = Array.from(existingAggMap.values());

  try {
    await runTransaction(db, async (transaction) => {
      const barangRefs = existingAggList.map((agg) =>
        doc(db, BARANG_COLLECTION, agg.barangId)
      );
      const barangSnaps = await Promise.all(
        barangRefs.map((ref) => transaction.get(ref))
      );

      for (let i = 0; i < existingAggList.length; i += 1) {
        const agg = existingAggList[i];
        const barangSnap = barangSnaps[i];
        if (!barangSnap.exists()) {
          throw new Error(
            `Barang "${agg.namaFallback}" tidak ditemukan di Data Barang.`
          );
        }

        const liveData = barangSnap.data();
        const liveStok = typeof liveData.stok === 'number' ? liveData.stok : 0;
        const liveModal =
          typeof liveData.hargaModal === 'number' ? liveData.hargaModal : 0;
        const liveNama =
          typeof liveData.nama === 'string' && liveData.nama
            ? liveData.nama
            : agg.namaFallback;
        const decodedLive = decodeKeteranganAndTags(liveData.keterangan, liveData.tags);
        const isTimbang = Boolean(decodedLive.timbangConfig);

        if (isTimbang && (!agg.hasKg || agg.hasNonKg)) {
          throw new Error(
            `Produk timbangan "${liveNama}" harus menggunakan satuan kg pada pencatatan barang masuk.`
          );
        }
        if (!isTimbang && agg.hasKg) {
          throw new Error(
            `Produk satuan "${liveNama}" tidak dapat menggunakan satuan kg pada pencatatan barang masuk.`
          );
        }

        const nextStok = liveStok + agg.baseQty;
        if (nextStok > BARANG_STOK_MAX) {
          throw new Error(
            `Stok "${liveNama}" melebihi batas maksimum penyimpanan.`
          );
        }

        let hargaBeliBaru = 0;
        let hppBaru = liveModal;
        if (isTimbang) {
          const effectiveOldKg = liveStok / TIMBANG_GRAM_PER_KG;
          const incomingKg = agg.baseQty / TIMBANG_GRAM_PER_KG;
          hargaBeliBaru = Math.round(agg.totalCost / incomingKg);
          hppBaru = hitungWac({
            stokLama: effectiveOldKg,
            hppLama: liveModal,
            qtyBaru: incomingKg,
            hargaBeliBaru,
          });
        } else {
          const effectiveOldStok = decodedLive.eceranConfig
            ? liveStok +
              decodedLive.eceranConfig.sisaBatang /
                decodedLive.eceranConfig.isiPerBungkus
            : liveStok;
          hargaBeliBaru = Math.round(agg.totalCost / agg.baseQty);
          hppBaru = hitungWac({
            stokLama: effectiveOldStok,
            hppLama: liveModal,
            qtyBaru: agg.baseQty,
            hargaBeliBaru,
          });
        }

        transaction.update(barangRefs[i], {
          stok: nextStok,
          hargaModal: hppBaru,
          updatedAt: serverTimestamp(),
        });

        const wacReasonPrefix = safeCatatan
          ? `Barang masuk (${safeCatatan})`
          : 'Barang masuk langsung';
        const wacReason = `${wacReasonPrefix} · ${agg.summaryParts.join(', ')}`.slice(
          0,
          WAC_ALASAN_MAX_LENGTH
        );

        transaction.set(doc(db, JEJAK_WAC_COLLECTION, generateRecordId()), {
          ownerId: uid,
          barangId: barangSnap.id,
          namaBarang: liveNama.slice(0, BARANG_NAMA_MAX_LENGTH),
          sumber: 'belanja_masuk' as JejakWacSumber,
          hppSebelumnya: liveModal,
          hppBaru,
          hargaBeliBaru,
          stokSebelumnya: liveStok,
          qtyMasuk: agg.baseQty,
          stokSesudah: nextStok,
          alasan: wacReason,
          createdAt: serverTimestamp(),
        });
      }

      for (const prod of newProducts) {
        const barangRef = doc(db, BARANG_COLLECTION, prod.newBarangId);
        transaction.set(barangRef, {
          ownerId: uid,
          nama: prod.nama,
          hargaModal: prod.hargaModalPerBase,
          hargaJual: prod.hargaJual,
          stok: prod.baseQty,
          keterangan: prod.encodedKeterangan,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        transaction.set(doc(db, JEJAK_WAC_COLLECTION, generateRecordId()), {
          ownerId: uid,
          barangId: prod.newBarangId,
          namaBarang: prod.nama.slice(0, BARANG_NAMA_MAX_LENGTH),
          sumber: 'stok_awal' as JejakWacSumber,
          hppSebelumnya: 0,
          hppBaru: prod.hargaModalPerBase,
          hargaBeliBaru: prod.hargaModalPerBase,
          stokSebelumnya: 0,
          qtyMasuk: prod.baseQty,
          stokSesudah: prod.baseQty,
          alasan: prod.reasonText,
          createdAt: serverTimestamp(),
        });
      }
    });

    return {
      itemCount: existingAggList.length + newProducts.length,
      existingCount: existingAggList.length,
      createdCount: newProducts.length,
      totalBungkus,
      totalGram,
      totalModalBelanja,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('tidak ditemukan') ||
        error.message.includes('tidak valid') ||
        error.message.includes('melebihi batas') ||
        error.message.includes('harus menggunakan satuan kg') ||
        error.message.includes('tidak dapat menggunakan satuan kg') ||
        error.message.includes('terlalu'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, BARANG_COLLECTION);
  }
}

export async function deleteDraftBelanjaInDb(
  uid: string,
  draftId: string
): Promise<void> {
  const draftRef = doc(db, DRAFT_BELANJA_COLLECTION, draftId);
  try {
    const q = query(
      collection(db, DRAFT_BELANJA_COLLECTION, draftId, DRAFT_BELANJA_ITEMS_SUBCOLLECTION),
      where('ownerId', '==', uid),
      limit(DRAFT_MAX_ITEMS)
    );
    const itemsSnap = await getDocs(q);
    const batch = writeBatch(db);
    for (const itemDoc of itemsSnap.docs) {
      batch.delete(itemDoc.ref);
    }
    batch.delete(draftRef);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${DRAFT_BELANJA_COLLECTION}/${draftId}`);
  }
}

export function subscribeJejakWac(
  uid: string,
  onData: (logs: JejakWacItem[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, JEJAK_WAC_COLLECTION),
    where('ownerId', '==', uid),
    limit(300)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const mapped: Array<JejakWacItem & { _createdMs: number }> = snapshot.docs.map(
        (docSnap) => {
          const data = docSnap.data();
          const sumber: JejakWacSumber =
            data.sumber === 'stok_awal' || data.sumber === 'belanja_masuk'
              ? data.sumber
              : 'koreksi_resmi';
          return {
            id: docSnap.id,
            barangId: typeof data.barangId === 'string' ? data.barangId : '',
            namaBarang: typeof data.namaBarang === 'string' ? data.namaBarang : '',
            sumber,
            hppSebelumnya: typeof data.hppSebelumnya === 'number' ? data.hppSebelumnya : 0,
            hppBaru: typeof data.hppBaru === 'number' ? data.hppBaru : 0,
            hargaBeliBaru: typeof data.hargaBeliBaru === 'number' ? data.hargaBeliBaru : 0,
            stokSebelumnya: typeof data.stokSebelumnya === 'number' ? data.stokSebelumnya : 0,
            qtyMasuk: typeof data.qtyMasuk === 'number' ? data.qtyMasuk : 0,
            stokSesudah: typeof data.stokSesudah === 'number' ? data.stokSesudah : 0,
            alasan: typeof data.alasan === 'string' ? data.alasan : '',
            createdAtIso: timestampToIso(data.createdAt),
            _createdMs: timestampToMillis(data.createdAt),
          };
        }
      );

      mapped.sort((a, b) => b._createdMs - a._createdMs);
      onData(mapped.map(({ _createdMs: _unused, ...log }) => log));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, JEJAK_WAC_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function koreksiHppResmiInDb(
  uid: string,
  params: {
    barangId: string;
    mode: KoreksiHppMode;
    hargaBeliBaru: number;
    qtyUnit: number;
    alasan: string;
  }
): Promise<{
  namaBarang: string;
  hppSebelumnya: number;
  hppBaru: number;
  stokSebelumnya: number;
  stokSesudah: number;
}> {
  if (
    !Number.isFinite(params.hargaBeliBaru) ||
    params.hargaBeliBaru < 0 ||
    params.hargaBeliBaru > BARANG_HARGA_MAX
  ) {
    throw new Error('Harga modal baru tidak valid.');
  }

  const safeAlasan = params.alasan.trim().slice(0, WAC_ALASAN_MAX_LENGTH);
  if (!safeAlasan) {
    throw new Error('Alasan koreksi HPP resmi wajib diisi.');
  }

  const barangRef = doc(db, BARANG_COLLECTION, params.barangId);

  try {
    return await runTransaction(db, async (transaction) => {
      const barangSnap = await transaction.get(barangRef);
      if (!barangSnap.exists()) {
        throw new Error('Barang tidak ditemukan di database.');
      }

      const data = barangSnap.data();
      const liveStok = typeof data.stok === 'number' ? data.stok : 0;
      const liveModal = typeof data.hargaModal === 'number' ? data.hargaModal : 0;
      const liveNama = typeof data.nama === 'string' ? data.nama : '';
      const decodedLive = decodeKeteranganAndTags(data.keterangan, data.tags);
      const isTimbang = Boolean(decodedLive.timbangConfig);
      const effectiveOldStok = isTimbang
        ? liveStok / TIMBANG_GRAM_PER_KG
        : decodedLive.eceranConfig
          ? liveStok +
            decodedLive.eceranConfig.sisaBatang /
              decodedLive.eceranConfig.isiPerBungkus
          : liveStok;

      let qtyMasuk = 0;
      let stokSesudah = liveStok;
      let hppBaru = liveModal;

      if (params.mode === 'tambah_stok') {
        if (
          !Number.isInteger(params.qtyUnit) ||
          params.qtyUnit < 1 ||
          params.qtyUnit > BARANG_STOK_MAX
        ) {
          throw new Error(
            isTimbang
              ? 'Berat barang masuk harus minimal 1 gram.'
              : 'Jumlah barang masuk harus bilangan bulat minimal 1.'
          );
        }
        qtyMasuk = params.qtyUnit;
        stokSesudah = liveStok + qtyMasuk;
        if (stokSesudah > BARANG_STOK_MAX) {
          throw new Error(`Stok "${liveNama}" melebihi batas maksimum penyimpanan.`);
        }
        hppBaru = hitungWac({
          stokLama: effectiveOldStok,
          hppLama: liveModal,
          qtyBaru: isTimbang ? qtyMasuk / TIMBANG_GRAM_PER_KG : qtyMasuk,
          hargaBeliBaru: params.hargaBeliBaru,
        });
      } else if (params.mode === 'rata_rata_seimbang') {
        qtyMasuk = 0;
        stokSesudah = liveStok;
        hppBaru = Math.round((liveModal + params.hargaBeliBaru) / 2);
      } else {
        if (liveStok < 1) {
          throw new Error(
            'Mode porsi stok membutuhkan stok saat ini minimal 1. Gunakan Tambah Stok Baru atau Rata-rata Seimbang.'
          );
        }
        if (
          !Number.isInteger(params.qtyUnit) ||
          params.qtyUnit < 1 ||
          params.qtyUnit > liveStok
        ) {
          throw new Error(
            isTimbang
              ? `Porsi berat harga baru harus antara 1 gram sampai ${formatBeratGram(liveStok)}.`
              : `Porsi stok harga baru harus antara 1 sampai ${liveStok} bungkus.`
          );
        }
        qtyMasuk = 0;
        stokSesudah = liveStok;
        const porsiLama = liveStok - params.qtyUnit;
        hppBaru = hitungWac({
          stokLama: isTimbang ? porsiLama / TIMBANG_GRAM_PER_KG : porsiLama,
          hppLama: liveModal,
          qtyBaru: isTimbang ? params.qtyUnit / TIMBANG_GRAM_PER_KG : params.qtyUnit,
          hargaBeliBaru: params.hargaBeliBaru,
        });
      }

      if (qtyMasuk > 0) {
        transaction.update(barangRef, {
          stok: stokSesudah,
          hargaModal: hppBaru,
          updatedAt: serverTimestamp(),
        });
      } else {
        transaction.update(barangRef, {
          hargaModal: hppBaru,
          updatedAt: serverTimestamp(),
        });
      }

      const logRef = doc(db, JEJAK_WAC_COLLECTION, generateRecordId());
      transaction.set(logRef, {
        ownerId: uid,
        barangId: barangSnap.id,
        namaBarang: liveNama.slice(0, BARANG_NAMA_MAX_LENGTH),
        sumber: 'koreksi_resmi' as JejakWacSumber,
        hppSebelumnya: liveModal,
        hppBaru,
        hargaBeliBaru: Math.round(params.hargaBeliBaru),
        stokSebelumnya: liveStok,
        qtyMasuk,
        stokSesudah,
        alasan: safeAlasan,
        createdAt: serverTimestamp(),
      });

      return {
        namaBarang: liveNama,
        hppSebelumnya: liveModal,
        hppBaru,
        stokSebelumnya: liveStok,
        stokSesudah,
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('tidak ditemukan') ||
        error.message.includes('tidak valid') ||
        error.message.includes('wajib diisi') ||
        error.message.includes('bilangan bulat') ||
        error.message.includes('minimal 1 gram') ||
        error.message.includes('melebihi batas') ||
        error.message.includes('Porsi stok') ||
        error.message.includes('Porsi berat') ||
        error.message.includes('Mode porsi'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `${BARANG_COLLECTION}/${params.barangId}`);
  }
}

export async function createBarangInDb(
  uid: string,
  data: Omit<BarangItem, 'id'>
): Promise<void> {
  const id = generateRecordId();
  const path = `${BARANG_COLLECTION}/${id}`;
  const cleanNama = data.nama.trim().slice(0, BARANG_NAMA_MAX_LENGTH);
  const encodedKeterangan = encodeKeteranganWithTags(
    data.keterangan,
    data.tags,
    BARANG_KETERANGAN_MAX_LENGTH,
    data.batasAlert,
    data.eceranConfig ?? null,
    data.timbangConfig ?? null
  );
  if (encodedKeterangan.worstCaseTooLong) {
    throw new Error(
      `Gabungan keterangan, pengaturan eceran, batas alert, dan tag melebihi batas maksimal ${BARANG_KETERANGAN_MAX_LENGTH} karakter.`
    );
  }
  const batch = writeBatch(db);

  batch.set(doc(db, BARANG_COLLECTION, id), {
    ownerId: uid,
    nama: cleanNama,
    hargaModal: data.hargaModal,
    hargaJual: data.hargaJual,
    stok: data.stok,
    keterangan: encodedKeterangan.value,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, JEJAK_WAC_COLLECTION, generateRecordId()), {
    ownerId: uid,
    barangId: id,
    namaBarang: cleanNama,
    sumber: 'stok_awal' as JejakWacSumber,
    hppSebelumnya: 0,
    hppBaru: data.hargaModal,
    hargaBeliBaru: data.hargaModal,
    stokSebelumnya: 0,
    qtyMasuk: data.stok,
    stokSesudah: data.stok,
    alasan: 'Pencatatan barang baru (HPP awal)',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBarangInDb(
  barangId: string,
  data: Omit<BarangItem, 'id'>
): Promise<void> {
  const path = `${BARANG_COLLECTION}/${barangId}`;
  const encodedKeterangan = encodeKeteranganWithTags(
    data.keterangan,
    data.tags,
    BARANG_KETERANGAN_MAX_LENGTH,
    data.batasAlert,
    data.eceranConfig ?? null,
    data.timbangConfig ?? null
  );
  if (encodedKeterangan.worstCaseTooLong) {
    throw new Error(
      `Gabungan keterangan, pengaturan eceran, batas alert, dan tag melebihi batas maksimal ${BARANG_KETERANGAN_MAX_LENGTH} karakter.`
    );
  }

  const payload = {
    nama: data.nama.trim().slice(0, BARANG_NAMA_MAX_LENGTH),
    hargaJual: data.hargaJual,
    stok: data.stok,
    keterangan: encodedKeterangan.value,
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, BARANG_COLLECTION, barangId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateBarangBatasAlertInDb(
  barangId: string,
  batasAlert: number | null
): Promise<void> {
  if (
    batasAlert !== null &&
    (!Number.isFinite(batasAlert) ||
      !Number.isInteger(batasAlert) ||
      batasAlert < MIN_PRODUCT_ALERT_THRESHOLD ||
      batasAlert > MAX_TIMBANG_ALERT_GRAM)
  ) {
    throw new Error(
      `Batas alert produk harus bilangan bulat minimal ${MIN_PRODUCT_ALERT_THRESHOLD}.`
    );
  }

  const path = `${BARANG_COLLECTION}/${barangId}`;
  const barangRef = doc(db, BARANG_COLLECTION, barangId);

  try {
    await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(barangRef);
      if (!snap.exists()) {
        throw new Error('Barang tidak ditemukan di database.');
      }
      const liveData = snap.data();
      const decoded = decodeKeteranganAndTags(liveData.keterangan, liveData.tags);
      const maxAllowed = decoded.timbangConfig
        ? MAX_TIMBANG_ALERT_GRAM
        : MAX_LOW_STOCK_THRESHOLD;
      if (batasAlert !== null && batasAlert > maxAllowed) {
        throw new Error(
          decoded.timbangConfig
            ? `Batas alert produk timbangan maksimal ${Math.round(MAX_TIMBANG_ALERT_GRAM / TIMBANG_GRAM_PER_KG)} kg.`
            : `Batas alert produk harus bilangan bulat antara ${MIN_PRODUCT_ALERT_THRESHOLD} sampai ${MAX_LOW_STOCK_THRESHOLD} unit.`
        );
      }
      const encoded = encodeKeteranganWithTags(
        decoded.keterangan,
        decoded.tags,
        BARANG_KETERANGAN_MAX_LENGTH,
        batasAlert,
        decoded.eceranConfig,
        decoded.timbangConfig
      );
      if (encoded.worstCaseTooLong) {
        throw new Error(
          `Gabungan keterangan, pengaturan eceran, batas alert, dan tag melebihi batas maksimal ${BARANG_KETERANGAN_MAX_LENGTH} karakter.`
        );
      }

      transaction.update(barangRef, {
        keterangan: encoded.value,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('tidak ditemukan') ||
        error.message.includes('Gabungan keterangan') ||
        error.message.includes('Batas alert produk'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBarangFromDb(barangId: string): Promise<void> {
  const path = `${BARANG_COLLECTION}/${barangId}`;
  try {
    await deleteDoc(doc(db, BARANG_COLLECTION, barangId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordSalesBatchInDb(
  uid: string,
  items: BarangItem[],
  entries: Array<{ barangId: string; jumlah: number; satuan?: SaleSatuanType }>,
  catatan: string,
  tanggalIso: string
): Promise<{
  countJenis: number;
  totalUnits: number;
  totalGram: number;
  singleNama?: string;
  singleSatuanLabel?: string;
  singleQtyDisplay?: string;
}> {
  const itemMap = new Map(items.map((item) => [item.id, item]));
  const groupedEntries = new Map<
    string,
    Array<{ jumlah: number; satuan: SaleSatuanType }>
  >();

  for (const entry of entries) {
    const satuan: SaleSatuanType =
      entry.satuan === 'batang' ||
      entry.satuan === 'kg' ||
      entry.satuan === 'ons' ||
      entry.satuan === 'gram'
        ? entry.satuan
        : 'bungkus';

    if (isWeightUnit(satuan)) {
      if (!Number.isFinite(entry.jumlah) || entry.jumlah <= 0) {
        throw new Error('Berat timbangan terjual tidak valid.');
      }
      const gram = toGramFromWeightUnit(entry.jumlah, satuan);
      if (gram < 1 || gram > BARANG_STOK_MAX) {
        throw new Error('Berat timbangan minimal 1 gram.');
      }
    } else if (entry.jumlah <= 0 || !Number.isInteger(entry.jumlah)) {
      throw new Error('Jumlah terjual tidak valid.');
    }

    const existing = groupedEntries.get(entry.barangId) ?? [];
    existing.push({ jumlah: entry.jumlah, satuan });
    groupedEntries.set(entry.barangId, existing);
  }

  if (groupedEntries.size === 0) {
    throw new Error('Pilih minimal satu barang terlebih dahulu.');
  }

  if (groupedEntries.size > 200) {
    throw new Error('Maksimal 200 jenis barang dalam satu pencatatan.');
  }

  for (const [barangId, entryList] of groupedEntries.entries()) {
    const target = itemMap.get(barangId);
    if (!target) {
      throw new Error('Stok barang tidak mencukupi.');
    }
    if (target.timbangConfig) {
      const neededGram = entryList.reduce(
        (sum, e) =>
          sum +
          (isWeightUnit(e.satuan)
            ? toGramFromWeightUnit(e.jumlah, e.satuan)
            : Math.round(e.jumlah * TIMBANG_GRAM_PER_KG)),
        0
      );
      if (neededGram < 1 || neededGram > target.stok) {
        throw new Error('Stok barang tidak mencukupi.');
      }
    } else if (target.eceranConfig) {
      const isi = target.eceranConfig.isiPerBungkus;
      const neededBatang = entryList.reduce(
        (sum, e) => sum + (e.satuan === 'batang' ? e.jumlah : e.jumlah * isi),
        0
      );
      if (neededBatang > getTotalBatang(target)) {
        throw new Error('Stok barang tidak mencukupi.');
      }
    } else {
      const neededUnits = entryList.reduce((sum, e) => sum + e.jumlah, 0);
      if (neededUnits > target.stok) {
        throw new Error('Stok barang tidak mencukupi.');
      }
    }
  }

  const safeCatatan = catatan.trim().slice(0, PENJUALAN_CATATAN_MAX_LENGTH);
  const safeTanggal = tanggalIso.slice(0, 40);

  try {
    return await runTransaction(db, async (transaction) => {
      const requestedList = Array.from(groupedEntries.entries());
      const barangRefs = requestedList.map(([barangId]) =>
        doc(db, BARANG_COLLECTION, barangId)
      );
      const barangSnaps = await Promise.all(
        barangRefs.map((ref) => transaction.get(ref))
      );

      let totalUnits = 0;
      let totalGram = 0;
      let singleNama: string | undefined;
      let singleSatuanLabel: string | undefined;
      let singleQtyDisplay: string | undefined;
      let countJenis = 0;

      for (let i = 0; i < requestedList.length; i += 1) {
        const [, entryList] = requestedList[i];
        const snap = barangSnaps[i];
        if (!snap.exists()) {
          throw new Error('Salah satu barang tidak lagi tersedia di database.');
        }

        const liveData = snap.data();
        const liveStok = typeof liveData.stok === 'number' ? liveData.stok : 0;
        const liveNama = typeof liveData.nama === 'string' ? liveData.nama : '';
        const liveModal =
          typeof liveData.hargaModal === 'number' ? liveData.hargaModal : 0;
        const liveJual =
          typeof liveData.hargaJual === 'number' ? liveData.hargaJual : 0;
        const decodedLive = decodeKeteranganAndTags(liveData.keterangan, liveData.tags);
        const eceranCfg = decodedLive.eceranConfig;
        const timbangCfg = decodedLive.timbangConfig;

        countJenis += 1;
        if (countJenis === 1) {
          singleNama = liveNama;
        }

        if (timbangCfg) {
          const totalGramNeeded = entryList.reduce(
            (sum, e) =>
              sum +
              (isWeightUnit(e.satuan)
                ? toGramFromWeightUnit(e.jumlah, e.satuan)
                : Math.round(e.jumlah * TIMBANG_GRAM_PER_KG)),
            0
          );
          if (totalGramNeeded < 1) {
            throw new Error('Berat timbangan minimal 1 gram.');
          }
          if (totalGramNeeded > liveStok) {
            throw new Error(
              `Stok "${liveNama || 'terpilih'}" tidak mencukupi (tersisa ${formatBeratGram(liveStok)}).`
            );
          }

          transaction.update(barangRefs[i], {
            stok: liveStok - totalGramNeeded,
            updatedAt: serverTimestamp(),
          });

          for (const entry of entryList) {
            const weightUnit = isWeightUnit(entry.satuan) ? entry.satuan : 'kg';
            const calc = hitungPenjualanItem({
              hargaModal: liveModal,
              hargaJual: liveJual,
              qty: entry.jumlah,
              satuan: weightUnit,
              timbangConfig: timbangCfg,
            });
            if (calc.qtyBatang < 1) {
              throw new Error('Berat timbangan minimal 1 gram.');
            }
            totalGram += calc.qtyBatang;
            if (countJenis === 1 && entryList.length === 1) {
              singleSatuanLabel = formatBeratGram(calc.qtyBatang);
            }

            const saleId = generateRecordId();
            const saleRef = doc(db, PENJUALAN_COLLECTION, saleId);
            const saleCatatan = encodeSaleCatatanWithMeta(
              safeCatatan,
              {
                unit: calc.satuan,
                qtyBatang: calc.qtyBatang,
                isiPerBungkus: 0,
                qtyInput: calc.qtyInput,
              },
              PENJUALAN_CATATAN_MAX_LENGTH
            );

            transaction.set(saleRef, {
              ownerId: uid,
              barangId: snap.id,
              namaBarang: liveNama.slice(0, BARANG_NAMA_MAX_LENGTH),
              hargaModal: liveModal,
              hargaJual: liveJual,
              jumlah: calc.qtyBatang,
              totalPenjualan: calc.totalPenjualan,
              totalKeuntungan: calc.totalKeuntungan,
              catatan: saleCatatan,
              tanggal: safeTanggal,
              createdAt: serverTimestamp(),
            });
          }
        } else if (eceranCfg) {
          const isi = eceranCfg.isiPerBungkus;
          const liveTotalBatang = liveStok * isi + eceranCfg.sisaBatang;
          const totalBatangNeeded = entryList.reduce(
            (sum, e) => sum + (e.satuan === 'batang' ? e.jumlah : e.jumlah * isi),
            0
          );

          if (totalBatangNeeded > liveTotalBatang) {
            throw new Error(
              `Stok barang "${liveNama || 'terpilih'}" tidak mencukupi (tersisa ${liveStok} bks + ${eceranCfg.sisaBatang} btg).`
            );
          }

          const remBatang = liveTotalBatang - totalBatangNeeded;
          const nextStok = Math.floor(remBatang / isi);
          const nextSisaBatang = remBatang % isi;

          const encodedKet = encodeKeteranganWithTags(
            decodedLive.keterangan,
            decodedLive.tags,
            BARANG_KETERANGAN_MAX_LENGTH,
            decodedLive.batasAlert,
            {
              ...eceranCfg,
              sisaBatang: nextSisaBatang,
            },
            null
          );
          if (encodedKet.tooLong) {
            throw new Error(
              `Gabungan keterangan, pengaturan eceran, batas alert, dan tag melebihi batas maksimal ${BARANG_KETERANGAN_MAX_LENGTH} karakter.`
            );
          }

          transaction.update(barangRefs[i], {
            stok: nextStok,
            keterangan: encodedKet.value,
            updatedAt: serverTimestamp(),
          });

          for (const entry of entryList) {
            const calc = hitungPenjualanItem({
              hargaModal: liveModal,
              hargaJual: liveJual,
              qty: entry.jumlah,
              satuan: entry.satuan,
              eceranConfig: eceranCfg,
            });
            totalUnits += entry.jumlah;
            if (countJenis === 1 && entryList.length === 1) {
              singleSatuanLabel = calc.satuan === 'batang' ? 'batang' : 'bungkus';
            }

            const saleId = generateRecordId();
            const saleRef = doc(db, PENJUALAN_COLLECTION, saleId);
            const saleCatatan = encodeSaleCatatanWithMeta(
              safeCatatan,
              {
                unit: calc.satuan,
                qtyBatang: calc.qtyBatang,
                isiPerBungkus: isi,
              },
              PENJUALAN_CATATAN_MAX_LENGTH
            );
            const unitModal =
              calc.satuan === 'batang'
                ? Math.round((liveModal / isi) * 100) / 100
                : liveModal;
            const unitJual =
              calc.satuan === 'batang'
                ? Math.round((calc.totalPenjualan / entry.jumlah) * 100) / 100
                : liveJual;

            transaction.set(saleRef, {
              ownerId: uid,
              barangId: snap.id,
              namaBarang: liveNama.slice(0, BARANG_NAMA_MAX_LENGTH),
              hargaModal: unitModal,
              hargaJual: unitJual,
              jumlah: entry.jumlah,
              totalPenjualan: calc.totalPenjualan,
              totalKeuntungan: calc.totalKeuntungan,
              catatan: saleCatatan,
              tanggal: safeTanggal,
              createdAt: serverTimestamp(),
            });
          }

          if (requestedList.length === 1 && entryList.length > 1) {
            const sumBungkus = entryList
              .filter((e) => e.satuan !== 'batang')
              .reduce((sum, e) => sum + e.jumlah, 0);
            const sumBatang = entryList
              .filter((e) => e.satuan === 'batang')
              .reduce((sum, e) => sum + e.jumlah, 0);
            const parts: string[] = [];
            if (sumBungkus > 0) parts.push(`${sumBungkus} bungkus`);
            if (sumBatang > 0) parts.push(`${sumBatang} batang`);
            if (parts.length > 0) {
              singleQtyDisplay = parts.join(' + ');
            }
          }
        } else {
          if (entryList.some((e) => isWeightUnit(e.satuan))) {
            throw new Error(
              `Produk "${liveNama || 'terpilih'}" bukan produk timbangan.`
            );
          }
          const totalJumlah = entryList.reduce((sum, e) => sum + e.jumlah, 0);
          if (totalJumlah > liveStok) {
            throw new Error(
              `Stok barang "${liveNama || 'terpilih'}" tidak mencukupi (tersisa ${liveStok}).`
            );
          }

          totalUnits += totalJumlah;

          transaction.update(barangRefs[i], {
            stok: liveStok - totalJumlah,
            updatedAt: serverTimestamp(),
          });

          const saleId = generateRecordId();
          const saleRef = doc(db, PENJUALAN_COLLECTION, saleId);
          transaction.set(saleRef, {
            ownerId: uid,
            barangId: snap.id,
            namaBarang: liveNama.slice(0, BARANG_NAMA_MAX_LENGTH),
            hargaModal: liveModal,
            hargaJual: liveJual,
            jumlah: totalJumlah,
            totalPenjualan: liveJual * totalJumlah,
            totalKeuntungan: (liveJual - liveModal) * totalJumlah,
            catatan: safeCatatan,
            tanggal: safeTanggal,
            createdAt: serverTimestamp(),
          });
        }
      }

      return {
        countJenis,
        totalUnits,
        totalGram,
        singleNama,
        singleSatuanLabel,
        singleQtyDisplay,
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Stok barang') ||
        error.message.includes('tidak mencukupi') ||
        error.message.includes('tidak lagi tersedia') ||
        error.message.includes('tidak valid') ||
        error.message.includes('Berat timbangan') ||
        error.message.includes('bukan produk timbangan') ||
        error.message.includes('Gabungan keterangan'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, PENJUALAN_COLLECTION);
  }
}

export async function cancelSaleBatchInDb(
  sale: PenjualanItem,
  _currentItems: BarangItem[]
): Promise<void> {
  const saleRef = doc(db, PENJUALAN_COLLECTION, sale.id);
  const barangRef = sale.barangId
    ? doc(db, BARANG_COLLECTION, sale.barangId)
    : null;

  try {
    await runTransaction(db, async (transaction) => {
      const saleSnap = await transaction.get(saleRef);
      if (!saleSnap.exists()) {
        throw new Error('Catatan penjualan ini sudah dibatalkan sebelumnya.');
      }

      const liveSaleData = saleSnap.data();
      const liveSaleJumlah =
        typeof liveSaleData.jumlah === 'number'
          ? liveSaleData.jumlah
          : sale.jumlah;
      const liveSaleCatatan =
        typeof liveSaleData.catatan === 'string'
          ? liveSaleData.catatan
          : sale.catatan;
      const saleMeta = decodeSaleCatatan(liveSaleCatatan).meta;

      if (barangRef) {
        const barangSnap = await transaction.get(barangRef);
        if (barangSnap.exists()) {
          const liveBarangData = barangSnap.data();
          const liveStok =
            typeof liveBarangData.stok === 'number' ? liveBarangData.stok : 0;
          const decodedBarang = decodeKeteranganAndTags(
            liveBarangData.keterangan,
            liveBarangData.tags
          );
          const eceranCfg = decodedBarang.eceranConfig;

          if (eceranCfg) {
            const isi = eceranCfg.isiPerBungkus;
            const qtyBatangToRestore = saleMeta
              ? saleMeta.qtyBatang
              : liveSaleJumlah * isi;
            const currentTotalBatang = liveStok * isi + eceranCfg.sisaBatang;
            const restoredTotalBatang = Math.min(
              BARANG_STOK_MAX * isi,
              currentTotalBatang + qtyBatangToRestore
            );
            const nextStok = Math.floor(restoredTotalBatang / isi);
            const nextSisaBatang = restoredTotalBatang % isi;

            const encodedKet = encodeKeteranganWithTags(
              decodedBarang.keterangan,
              decodedBarang.tags,
              BARANG_KETERANGAN_MAX_LENGTH,
              decodedBarang.batasAlert,
              {
                ...eceranCfg,
                sisaBatang: nextSisaBatang,
              },
              null
            );
            if (!encodedKet.tooLong) {
              transaction.update(barangRef, {
                stok: nextStok,
                keterangan: encodedKet.value,
                updatedAt: serverTimestamp(),
              });
            } else {
              transaction.update(barangRef, {
                stok: Math.min(BARANG_STOK_MAX, nextStok),
                updatedAt: serverTimestamp(),
              });
            }
          } else {
            const qtyToRestore =
              decodedBarang.timbangConfig && saleMeta && isWeightUnit(saleMeta.unit)
                ? saleMeta.qtyBatang
                : liveSaleJumlah;
            const restoredStok = Math.min(BARANG_STOK_MAX, liveStok + qtyToRestore);
            transaction.update(barangRef, {
              stok: restoredStok,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      transaction.delete(saleRef);
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('sudah dibatalkan')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `${PENJUALAN_COLLECTION}/${sale.id}`);
  }
}

function generateCompactPayrollId(prefix: 'emp' | 'pay' | 'bcat' | 'pext'): string {
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${timePart}-${randPart}`;
}

function validateAndPackKaryawan(parentId: string, input: KaryawanInput): {
  mainCatatan: string;
  overflowPayloads: string[];
  totalBonus: number;
  roundedGaji: number;
} {
  if (!cleanSingleLine(input.nama)) {
    throw new Error('Nama karyawan wajib diisi.');
  }
  if (!Number.isFinite(input.gajiPokok) || input.gajiPokok < 0 || input.gajiPokok > PAYROLL_GAJI_MAX) {
    throw new Error('Gaji pokok karyawan tidak valid.');
  }
  const roundedGaji = Math.round(input.gajiPokok);

  for (const item of input.bonusRincianDefault) {
    if (!Number.isFinite(item.jumlah) || item.jumlah < 0 || !Number.isInteger(Math.round(item.jumlah))) {
      throw new Error('Nominal bonus tetap harus berupa angka yang valid.');
    }
  }
  const normalizedBonus = normalizeBonusRincian(input.bonusRincianDefault);
  const totalBonus = sumBonusRincian(normalizedBonus);
  if (totalBonus > PAYROLL_BONUS_MAX) {
    throw new Error('Total bonus tetap melebihi batas maksimum.');
  }

  const packed = encodeKaryawanRecordPayloads(parentId, {
    ...input,
    gajiPokok: roundedGaji,
    bonusRincianDefault: normalizedBonus,
  });
  if (packed.baseTooLong) {
    throw new Error('Data karyawan terlalu panjang untuk disimpan.');
  }
  return {
    mainCatatan: packed.mainCatatan,
    overflowPayloads: packed.overflowPayloads,
    totalBonus,
    roundedGaji,
  };
}

function validateAndPackPenggajian(parentId: string, input: PenggajianInput): {
  mainCatatan: string;
  overflowPayloads: string[];
  totalBonus: number;
  roundedGaji: number;
} {
  if (!cleanSingleLine(input.namaKaryawan)) {
    throw new Error('Nama karyawan wajib diisi.');
  }
  if (!/^\d{4}-\d{2}$/.test(input.periode.trim())) {
    throw new Error('Periode penggajian tidak valid.');
  }
  if (!Number.isFinite(input.gajiPokok) || input.gajiPokok < 0 || input.gajiPokok > PAYROLL_GAJI_MAX) {
    throw new Error('Nominal gaji pokok tidak valid.');
  }
  const roundedGaji = Math.round(input.gajiPokok);

  for (const item of input.bonusRincian) {
    if (!Number.isFinite(item.jumlah) || item.jumlah < 0) {
      throw new Error('Nominal bonus tidak valid.');
    }
  }
  const normalizedBonus = normalizeBonusRincian(input.bonusRincian);
  const totalBonus = sumBonusRincian(normalizedBonus);
  if (totalBonus > PAYROLL_BONUS_MAX) {
    throw new Error('Total nominal bonus melebihi batas maksimum.');
  }

  if (!Number.isFinite(input.potongan) || input.potongan < 0) {
    throw new Error('Nominal potongan tidak valid.');
  }
  const roundedPotongan = Math.round(input.potongan);
  if (roundedPotongan > roundedGaji + totalBonus) {
    throw new Error('Potongan tidak boleh melebihi total gaji dan bonus.');
  }

  const packed = encodePenggajianRecordPayloads(parentId, {
    ...input,
    gajiPokok: roundedGaji,
    potongan: roundedPotongan,
    bonusRincian: normalizedBonus,
  });
  if (packed.baseTooLong) {
    throw new Error('Catatan atau detail penggajian terlalu panjang.');
  }
  return {
    mainCatatan: packed.mainCatatan,
    overflowPayloads: packed.overflowPayloads,
    totalBonus,
    roundedGaji,
  };
}

export async function createKaryawanInDb(uid: string, input: KaryawanInput): Promise<void> {
  const id = generateCompactPayrollId('emp');
  const { mainCatatan, overflowPayloads, totalBonus, roundedGaji } = validateAndPackKaryawan(
    id,
    input
  );
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;

  const batch = writeBatch(db);
  batch.set(doc(db, DRAFT_BELANJA_COLLECTION, id), {
    ownerId: uid,
    catatan: mainCatatan,
    status: 'draft',
    itemCount: input.aktif ? 1 : 0,
    totalBungkus: totalBonus,
    totalBelanjaModal: roundedGaji,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const extPayload of overflowPayloads) {
    const extId = generateCompactPayrollId('pext');
    batch.set(doc(db, DRAFT_BELANJA_COLLECTION, extId), {
      ownerId: uid,
      catatan: extPayload,
      status: 'draft',
      itemCount: 0,
      totalBungkus: 0,
      totalBelanjaModal: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateKaryawanInDb(
  uid: string,
  id: string,
  input: KaryawanInput,
  existingExtIds: string[] = []
): Promise<void> {
  const { mainCatatan, overflowPayloads, totalBonus, roundedGaji } = validateAndPackKaryawan(
    id,
    input
  );
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;

  const batch = writeBatch(db);
  batch.update(doc(db, DRAFT_BELANJA_COLLECTION, id), {
    catatan: mainCatatan,
    itemCount: input.aktif ? 1 : 0,
    totalBungkus: totalBonus,
    totalBelanjaModal: roundedGaji,
    updatedAt: serverTimestamp(),
  });

  for (const extId of existingExtIds) {
    batch.delete(doc(db, DRAFT_BELANJA_COLLECTION, extId));
  }
  for (const extPayload of overflowPayloads) {
    const extId = generateCompactPayrollId('pext');
    batch.set(doc(db, DRAFT_BELANJA_COLLECTION, extId), {
      ownerId: uid,
      catatan: extPayload,
      status: 'draft',
      itemCount: 0,
      totalBungkus: 0,
      totalBelanjaModal: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteKaryawanInDb(
  id: string,
  existingExtIds: string[] = []
): Promise<void> {
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, DRAFT_BELANJA_COLLECTION, id));
  for (const extId of existingExtIds) {
    batch.delete(doc(db, DRAFT_BELANJA_COLLECTION, extId));
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createPenggajianInDb(uid: string, input: PenggajianInput): Promise<void> {
  const id = generateCompactPayrollId('pay');
  const { mainCatatan, overflowPayloads, totalBonus, roundedGaji } = validateAndPackPenggajian(
    id,
    input
  );
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;

  const batch = writeBatch(db);
  batch.set(doc(db, DRAFT_BELANJA_COLLECTION, id), {
    ownerId: uid,
    catatan: mainCatatan,
    status: 'draft',
    itemCount: input.status === 'dibayar' ? 1 : 0,
    totalBungkus: totalBonus,
    totalBelanjaModal: roundedGaji,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const extPayload of overflowPayloads) {
    const extId = generateCompactPayrollId('pext');
    batch.set(doc(db, DRAFT_BELANJA_COLLECTION, extId), {
      ownerId: uid,
      catatan: extPayload,
      status: 'draft',
      itemCount: 0,
      totalBungkus: 0,
      totalBelanjaModal: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createBatchPenggajianInDb(
  uid: string,
  entries: PenggajianInput[]
): Promise<number> {
  if (entries.length === 0) return 0;

  const writes: Array<{ id: string; data: Record<string, unknown> }> = [];
  for (const entry of entries) {
    const id = generateCompactPayrollId('pay');
    const packed = validateAndPackPenggajian(id, entry);
    writes.push({
      id,
      data: {
        ownerId: uid,
        catatan: packed.mainCatatan,
        status: 'draft',
        itemCount: entry.status === 'dibayar' ? 1 : 0,
        totalBungkus: packed.totalBonus,
        totalBelanjaModal: packed.roundedGaji,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    for (const extPayload of packed.overflowPayloads) {
      const extId = generateCompactPayrollId('pext');
      writes.push({
        id: extId,
        data: {
          ownerId: uid,
          catatan: extPayload,
          status: 'draft',
          itemCount: 0,
          totalBungkus: 0,
          totalBelanjaModal: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  const MAX_BATCH_OPS = 400;
  try {
    for (let i = 0; i < writes.length; i += MAX_BATCH_OPS) {
      const chunk = writes.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const writeOp of chunk) {
        batch.set(doc(db, DRAFT_BELANJA_COLLECTION, writeOp.id), writeOp.data);
      }
      await batch.commit();
    }
    return entries.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, DRAFT_BELANJA_COLLECTION);
  }
}

export async function updatePenggajianInDb(
  uid: string,
  id: string,
  input: PenggajianInput,
  existingExtIds: string[] = []
): Promise<void> {
  const { mainCatatan, overflowPayloads, totalBonus, roundedGaji } = validateAndPackPenggajian(
    id,
    input
  );
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;

  const batch = writeBatch(db);
  batch.update(doc(db, DRAFT_BELANJA_COLLECTION, id), {
    catatan: mainCatatan,
    itemCount: input.status === 'dibayar' ? 1 : 0,
    totalBungkus: totalBonus,
    totalBelanjaModal: roundedGaji,
    updatedAt: serverTimestamp(),
  });

  for (const extId of existingExtIds) {
    batch.delete(doc(db, DRAFT_BELANJA_COLLECTION, extId));
  }
  for (const extPayload of overflowPayloads) {
    const extId = generateCompactPayrollId('pext');
    batch.set(doc(db, DRAFT_BELANJA_COLLECTION, extId), {
      ownerId: uid,
      catatan: extPayload,
      status: 'draft',
      itemCount: 0,
      totalBungkus: 0,
      totalBelanjaModal: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePenggajianInDb(
  id: string,
  existingExtIds: string[] = []
): Promise<void> {
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, DRAFT_BELANJA_COLLECTION, id));
  for (const extId of existingExtIds) {
    batch.delete(doc(db, DRAFT_BELANJA_COLLECTION, extId));
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createBonusKategoriInDb(uid: string, nama: string): Promise<string> {
  const cleanNama = cleanSingleLine(nama).slice(0, BONUS_KATEGORI_MAX_LENGTH);
  if (!cleanNama) {
    throw new Error('Nama kategori bonus wajib diisi.');
  }
  const { encodedCatatan, tooLong } = encodeBonusKategoriPayload(cleanNama);
  if (tooLong) {
    throw new Error('Nama kategori bonus terlalu panjang.');
  }
  const id = generateCompactPayrollId('bcat');
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;

  try {
    await setDoc(doc(db, DRAFT_BELANJA_COLLECTION, id), {
      ownerId: uid,
      catatan: encodedCatatan,
      status: 'draft',
      itemCount: 0,
      totalBungkus: 0,
      totalBelanjaModal: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return cleanNama;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteBonusKategoriInDb(id: string): Promise<void> {
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, DRAFT_BELANJA_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function generateCompactOperasionalId(prefix: 'opx' | 'ocat'): string {
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${timePart}-${randPart}`;
}

function validateAndPackBiayaOperasional(input: BiayaOperasionalInput): {
  encodedCatatan: string;
  roundedJumlah: number;
} {
  if (!cleanSingleLine(input.nama)) {
    throw new Error('Nama atau keperluan biaya wajib diisi.');
  }
  if (!isValidCalendarDate(input.tanggal)) {
    throw new Error('Tanggal biaya operasional tidak valid.');
  }
  if (
    !Number.isFinite(input.jumlah) ||
    input.jumlah < 1 ||
    input.jumlah > OPERASIONAL_JUMLAH_MAX
  ) {
    throw new Error('Nominal biaya operasional harus minimal Rp 1.');
  }
  const roundedJumlah = Math.round(input.jumlah);
  const { encodedCatatan, tooLong } = encodeBiayaOperasionalPayload({
    ...input,
    jumlah: roundedJumlah,
  });
  if (tooLong) {
    throw new Error('Detail atau catatan biaya operasional terlalu panjang.');
  }
  return { encodedCatatan, roundedJumlah };
}

export async function createBiayaOperasionalInDb(
  uid: string,
  input: BiayaOperasionalInput
): Promise<void> {
  const { encodedCatatan, roundedJumlah } = validateAndPackBiayaOperasional(input);
  const id = generateCompactOperasionalId('opx');
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;

  try {
    await setDoc(doc(db, DRAFT_BELANJA_COLLECTION, id), {
      ownerId: uid,
      catatan: encodedCatatan,
      status: 'draft',
      itemCount: 1,
      totalBungkus: 0,
      totalBelanjaModal: roundedJumlah,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBiayaOperasionalInDb(
  id: string,
  input: BiayaOperasionalInput
): Promise<void> {
  const { encodedCatatan, roundedJumlah } = validateAndPackBiayaOperasional(input);
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;

  try {
    await updateDoc(doc(db, DRAFT_BELANJA_COLLECTION, id), {
      catatan: encodedCatatan,
      totalBelanjaModal: roundedJumlah,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBiayaOperasionalInDb(id: string): Promise<void> {
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, DRAFT_BELANJA_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createOperasionalKategoriInDb(
  uid: string,
  nama: string
): Promise<string> {
  const cleanNama = cleanSingleLine(nama).slice(0, OPERASIONAL_KATEGORI_MAX_LENGTH);
  if (!cleanNama) {
    throw new Error('Nama kategori biaya wajib diisi.');
  }
  const { encodedCatatan, tooLong } = encodeOperasionalKategoriPayload(cleanNama);
  if (tooLong) {
    throw new Error('Nama kategori biaya terlalu panjang.');
  }
  const id = generateCompactOperasionalId('ocat');
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;

  try {
    await setDoc(doc(db, DRAFT_BELANJA_COLLECTION, id), {
      ownerId: uid,
      catatan: encodedCatatan,
      status: 'draft',
      itemCount: 0,
      totalBungkus: 0,
      totalBelanjaModal: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return cleanNama;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteOperasionalKategoriInDb(id: string): Promise<void> {
  const path = `${DRAFT_BELANJA_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, DRAFT_BELANJA_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveLowStockThresholdInDb(
  uid: string,
  threshold: number,
  existingDocId: string | null
): Promise<string> {
  if (
    !Number.isFinite(threshold) ||
    !Number.isInteger(threshold) ||
    threshold < MIN_LOW_STOCK_THRESHOLD ||
    threshold > MAX_LOW_STOCK_THRESHOLD
  ) {
    throw new Error(
      `Batas stok minimal harus bilangan bulat antara ${MIN_LOW_STOCK_THRESHOLD} sampai ${MAX_LOW_STOCK_THRESHOLD} unit.`
    );
  }

  const sanitizedUidPart = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'store';
  const targetDocId = existingDocId || `${SYSTEM_CONFIG_DOC_PREFIX}stok-${sanitizedUidPart}`;
  const configRef = doc(db, DRAFT_BELANJA_COLLECTION, targetDocId);
  const encodedCatatan = encodeLowStockConfigPayload(threshold);

  try {
    await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(configRef);
      if (snap.exists()) {
        transaction.update(configRef, {
          catatan: encodedCatatan,
          totalBungkus: threshold,
          updatedAt: serverTimestamp(),
        });
      } else {
        transaction.set(configRef, {
          ownerId: uid,
          catatan: encodedCatatan,
          status: 'draft',
          itemCount: 0,
          totalBungkus: threshold,
          totalBelanjaModal: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
    return targetDocId;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `${DRAFT_BELANJA_COLLECTION}/${targetDocId}`
    );
  }
}

export function subscribeSusutStok(
  uid: string,
  onData: (logs: SusutStokItem[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, SUSUT_STOK_COLLECTION),
    where('ownerId', '==', uid),
    limit(500)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const mapped: Array<SusutStokItem & { _createdMs: number }> = snapshot.docs.map(
        (docSnap) => {
          const data = docSnap.data();
          const jenisSusut: SusutJenis =
            data.jenisSusut === 'susut_timbang' || data.jenisSusut === 'rusak'
              ? data.jenisSusut
              : 'ikan_mati';
          return {
            id: docSnap.id,
            barangId: typeof data.barangId === 'string' ? data.barangId : '',
            namaBarang: typeof data.namaBarang === 'string' ? data.namaBarang : '',
            beratGram: typeof data.beratGram === 'number' ? data.beratGram : 0,
            hppPerKg: typeof data.hppPerKg === 'number' ? data.hppPerKg : 0,
            estimasiKerugian:
              typeof data.estimasiKerugian === 'number' ? data.estimasiKerugian : 0,
            jenisSusut,
            alasan: typeof data.alasan === 'string' ? data.alasan : '',
            tanggal: typeof data.tanggal === 'string' ? data.tanggal : '',
            createdAtIso: timestampToIso(data.createdAt),
            _createdMs: timestampToMillis(data.createdAt),
          };
        }
      );

      mapped.sort(
        (a, b) =>
          b.tanggal.localeCompare(a.tanggal) || b._createdMs - a._createdMs
      );
      onData(mapped.map(({ _createdMs: _unused, ...item }) => item));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, SUSUT_STOK_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createSusutStokInDb(
  uid: string,
  input: CreateSusutStokInput
): Promise<{
  namaBarang: string;
  beratGram: number;
  estimasiKerugian: number;
  sisaStokGram: number;
}> {
  if (!input.barangId) {
    throw new Error('Pilih produk terlebih dahulu.');
  }
  if (
    !Number.isInteger(input.beratGram) ||
    input.beratGram < 1 ||
    input.beratGram > BARANG_STOK_MAX
  ) {
    throw new Error('Berat penyusutan harus minimal 1 gram.');
  }
  if (
    input.jenisSusut !== 'ikan_mati' &&
    input.jenisSusut !== 'susut_timbang' &&
    input.jenisSusut !== 'rusak'
  ) {
    throw new Error('Jenis penyusutan tidak valid.');
  }
  const safeTanggal = input.tanggal.trim().slice(0, 40);
  if (safeTanggal.length < 10) {
    throw new Error('Tanggal penyusutan tidak valid.');
  }
  const safeAlasan = input.alasan.trim().slice(0, SUSUT_ALASAN_MAX_LENGTH);

  const barangRef = doc(db, BARANG_COLLECTION, input.barangId);
  const susutId = generateRecordId();
  const susutRef = doc(db, SUSUT_STOK_COLLECTION, susutId);

  try {
    return await runTransaction(db, async (transaction) => {
      const barangSnap = await transaction.get(barangRef);
      if (!barangSnap.exists()) {
        throw new Error('Barang tidak ditemukan di database.');
      }

      const liveData = barangSnap.data();
      const liveStok = typeof liveData.stok === 'number' ? liveData.stok : 0;
      const liveModal =
        typeof liveData.hargaModal === 'number' ? liveData.hargaModal : 0;
      const liveNama = typeof liveData.nama === 'string' ? liveData.nama : '';
      const decodedLive = decodeKeteranganAndTags(liveData.keterangan, liveData.tags);

      if (!decodedLive.timbangConfig) {
        throw new Error('Catatan susut berat hanya untuk produk sistem timbangan.');
      }
      if (input.beratGram > liveStok) {
        throw new Error(
          `Stok "${liveNama || 'terpilih'}" tidak mencukupi untuk dikurangi (tersisa ${formatBeratGram(liveStok)}).`
        );
      }

      const nextStok = liveStok - input.beratGram;
      const estimasiKerugian = Math.round(
        (input.beratGram / TIMBANG_GRAM_PER_KG) * liveModal
      );

      transaction.update(barangRef, {
        stok: nextStok,
        updatedAt: serverTimestamp(),
      });

      transaction.set(susutRef, {
        ownerId: uid,
        barangId: barangSnap.id,
        namaBarang: liveNama.slice(0, BARANG_NAMA_MAX_LENGTH),
        beratGram: input.beratGram,
        hppPerKg: liveModal,
        estimasiKerugian,
        jenisSusut: input.jenisSusut,
        alasan: safeAlasan,
        tanggal: safeTanggal,
        createdAt: serverTimestamp(),
      });

      return {
        namaBarang: liveNama,
        beratGram: input.beratGram,
        estimasiKerugian,
        sisaStokGram: nextStok,
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('tidak ditemukan') ||
        error.message.includes('tidak valid') ||
        error.message.includes('Berat penyusutan') ||
        error.message.includes('tidak mencukupi') ||
        error.message.includes('sistem timbangan'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, `${SUSUT_STOK_COLLECTION}/${susutId}`);
  }
}

export async function deleteSusutStokInDb(susutId: string): Promise<void> {
  const susutRef = doc(db, SUSUT_STOK_COLLECTION, susutId);

  try {
    await runTransaction(db, async (transaction) => {
      const susutSnap = await transaction.get(susutRef);
      if (!susutSnap.exists()) {
        throw new Error('Catatan penyusutan sudah dihapus sebelumnya.');
      }

      const data = susutSnap.data();
      const barangId = typeof data.barangId === 'string' ? data.barangId : '';
      const beratGram = typeof data.beratGram === 'number' ? data.beratGram : 0;

      if (barangId && beratGram > 0) {
        const barangRef = doc(db, BARANG_COLLECTION, barangId);
        const barangSnap = await transaction.get(barangRef);
        if (barangSnap.exists()) {
          const liveStok =
            typeof barangSnap.data().stok === 'number' ? barangSnap.data().stok : 0;
          const nextStok = Math.min(BARANG_STOK_MAX, liveStok + Math.round(beratGram));
          transaction.update(barangRef, {
            stok: nextStok,
            updatedAt: serverTimestamp(),
          });
        }
      }

      transaction.delete(susutRef);
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('sudah dihapus')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, `${SUSUT_STOK_COLLECTION}/${susutId}`);
  }
}

export function subscribeStokOpname(
  uid: string,
  onData: (logs: StokOpnameHeader[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, STOK_OPNAME_COLLECTION),
    where('ownerId', '==', uid),
    limit(50)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const mapped: Array<StokOpnameHeader & { _createdMs: number }> = snapshot.docs.map(
        (docSnap) => {
          const data = docSnap.data();
          const createdAtIso = timestampToIso(data.createdAt);
          const rawMode = data.cakupanMode;
          const cakupanMode: StokOpnameCakupanMode =
            rawMode === 'tag' || rawMode === 'pilihan' ? rawMode : 'semua';

          return {
            id: docSnap.id,
            cakupanMode,
            cakupanLabel:
              typeof data.cakupanLabel === 'string' && data.cakupanLabel.trim()
                ? data.cakupanLabel
                : 'Semua Barang',
            catatan: typeof data.catatan === 'string' ? data.catatan : '',
            totalProdukDicek:
              typeof data.totalProdukDicek === 'number' ? data.totalProdukDicek : 0,
            totalCocok: typeof data.totalCocok === 'number' ? data.totalCocok : 0,
            totalSelisihLebih:
              typeof data.totalSelisihLebih === 'number' ? data.totalSelisihLebih : 0,
            totalSelisihKurang:
              typeof data.totalSelisihKurang === 'number' ? data.totalSelisihKurang : 0,
            totalNilaiSelisih:
              typeof data.totalNilaiSelisih === 'number' ? data.totalNilaiSelisih : 0,
            tanggal: typeof data.tanggal === 'string' ? data.tanggal : createdAtIso,
            createdAtIso,
            _createdMs: timestampToMillis(data.createdAt),
          };
        }
      );

      mapped.sort(
        (a, b) => b.tanggal.localeCompare(a.tanggal) || b._createdMs - a._createdMs
      );
      onData(mapped.map(({ _createdMs: _unused, ...item }) => item));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, STOK_OPNAME_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchStokOpnameItems(
  uid: string,
  opnameId: string
): Promise<StokOpnameItem[]> {
  try {
    const q = query(
      collection(db, STOK_OPNAME_COLLECTION, opnameId, STOK_OPNAME_ITEMS_SUBCOLLECTION),
      where('ownerId', '==', uid),
      limit(OPNAME_MAX_ITEMS)
    );
    const snapshot = await getDocs(q);

    const mapped: StokOpnameItem[] = snapshot.docs.map((docSnap) => {
      const data = docSnap.data();
      const rawJenis = data.jenisSatuan;
      const jenisSatuan: StokOpnameItem['jenisSatuan'] =
        rawJenis === 'eceran' || rawJenis === 'timbang' ? rawJenis : 'unit';
      const rawStatus = data.status;
      const status: StokOpnameItem['status'] =
        rawStatus === 'lebih' || rawStatus === 'kurang' ? rawStatus : 'cocok';

      return {
        id: docSnap.id,
        opnameId: typeof data.opnameId === 'string' ? data.opnameId : opnameId,
        barangId: typeof data.barangId === 'string' ? data.barangId : '',
        namaBarang: typeof data.namaBarang === 'string' ? data.namaBarang : '',
        jenisSatuan,
        hargaModal: typeof data.hargaModal === 'number' ? data.hargaModal : 0,
        isiPerBungkus: typeof data.isiPerBungkus === 'number' ? data.isiPerBungkus : 0,
        stokSistem: typeof data.stokSistem === 'number' ? data.stokSistem : 0,
        sisaBatangSistem:
          typeof data.sisaBatangSistem === 'number' ? data.sisaBatangSistem : 0,
        stokFisik: typeof data.stokFisik === 'number' ? data.stokFisik : 0,
        sisaBatangFisik:
          typeof data.sisaBatangFisik === 'number' ? data.sisaBatangFisik : 0,
        selisihSatuanDasar:
          typeof data.selisihSatuanDasar === 'number' ? data.selisihSatuanDasar : 0,
        nilaiSelisihModal:
          typeof data.nilaiSelisihModal === 'number' ? data.nilaiSelisihModal : 0,
        status,
        createdAtIso: timestampToIso(data.createdAt),
      };
    });

    const statusWeight: Record<StokOpnameItem['status'], number> = {
      kurang: 0,
      lebih: 1,
      cocok: 2,
    };

    mapped.sort(
      (a, b) =>
        statusWeight[a.status] - statusWeight[b.status] ||
        a.namaBarang.localeCompare(b.namaBarang, 'id-ID')
    );

    return mapped;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      `${STOK_OPNAME_COLLECTION}/${opnameId}/${STOK_OPNAME_ITEMS_SUBCOLLECTION}`
    );
  }
}

export async function createStokOpnameInDb(
  uid: string,
  payload: {
    cakupanMode: StokOpnameCakupanMode;
    cakupanLabel: string;
    catatan: string;
    tanggal: string;
    entries: Array<{
      barangId: string;
      stokFisik: number;
      sisaBatangFisik?: number;
    }>;
  }
): Promise<{
  opnameId: string;
  totalProdukDicek: number;
  totalCocok: number;
  totalSelisihLebih: number;
  totalSelisihKurang: number;
  totalNilaiSelisih: number;
  updatedCount: number;
}> {
  if (
    payload.cakupanMode !== 'semua' &&
    payload.cakupanMode !== 'tag' &&
    payload.cakupanMode !== 'pilihan'
  ) {
    throw new Error('Cakupan pengecekan stok tidak valid.');
  }

  const safeCakupanLabel =
    payload.cakupanLabel.trim().slice(0, OPNAME_CAKUPAN_LABEL_MAX_LENGTH) ||
    'Semua Barang';
  const safeCatatan = payload.catatan.trim().slice(0, OPNAME_CATATAN_MAX_LENGTH);
  const safeTanggal = payload.tanggal.trim().slice(0, 40);
  if (safeTanggal.length < 10) {
    throw new Error('Tanggal pengecekan stok tidak valid.');
  }

  const dedupMap = new Map<
    string,
    { barangId: string; stokFisik: number; sisaBatangFisik: number }
  >();
  for (const entry of payload.entries) {
    if (!entry.barangId) continue;
    if (
      !Number.isFinite(entry.stokFisik) ||
      !Number.isInteger(entry.stokFisik) ||
      entry.stokFisik < 0 ||
      entry.stokFisik > BARANG_STOK_MAX
    ) {
      throw new Error('Jumlah stok fisik tidak valid atau melebihi batas maksimum.');
    }
    const rawSisa = entry.sisaBatangFisik ?? 0;
    if (!Number.isFinite(rawSisa) || !Number.isInteger(rawSisa) || rawSisa < 0 || rawSisa > 1000) {
      throw new Error('Jumlah sisa batang fisik tidak valid.');
    }
    dedupMap.set(entry.barangId, {
      barangId: entry.barangId,
      stokFisik: entry.stokFisik,
      sisaBatangFisik: rawSisa,
    });
  }

  const cleanEntries = Array.from(dedupMap.values());
  if (cleanEntries.length === 0) {
    throw new Error('Isi stok fisik minimal untuk 1 produk sebelum menyimpan opname.');
  }
  if (cleanEntries.length > OPNAME_MAX_ITEMS) {
    throw new Error(`Maksimal ${OPNAME_MAX_ITEMS} produk dalam satu sesi pengecekan stok.`);
  }

  const opnameId = generateRecordId();
  const opnameRef = doc(db, STOK_OPNAME_COLLECTION, opnameId);

  try {
    const txResult = await runTransaction(db, async (transaction) => {
      const snaps = await Promise.all(
        cleanEntries.map((entry) =>
          transaction.get(doc(db, BARANG_COLLECTION, entry.barangId))
        )
      );

      const previews: Array<{
        itemId: string;
        preview: StokOpnameItemPreview;
        updatePayload: Record<string, unknown> | null;
      }> = [];

      let totalCocok = 0;
      let totalSelisihLebih = 0;
      let totalSelisihKurang = 0;
      let totalNilaiSelisih = 0;
      let updatedCount = 0;

      for (let i = 0; i < cleanEntries.length; i += 1) {
        const entry = cleanEntries[i];
        const snap = snaps[i];
        if (!snap.exists()) {
          throw new Error('Salah satu barang tidak ditemukan atau sudah dihapus.');
        }

        const liveData = snap.data();
        const liveNama = typeof liveData.nama === 'string' ? liveData.nama : '';
        const liveHargaModal =
          typeof liveData.hargaModal === 'number' ? liveData.hargaModal : 0;
        const liveHargaJual =
          typeof liveData.hargaJual === 'number' ? liveData.hargaJual : 0;
        const liveStok = typeof liveData.stok === 'number' ? liveData.stok : 0;
        const decodedLive = decodeKeteranganAndTags(liveData.keterangan, liveData.tags);

        const liveItem = {
          id: snap.id,
          nama: liveNama,
          hargaModal: liveHargaModal,
          hargaJual: liveHargaJual,
          stok: liveStok,
          keterangan: decodedLive.keterangan,
          tags: decodedLive.tags,
          batasAlert: decodedLive.batasAlert,
          eceranConfig: decodedLive.eceranConfig,
          timbangConfig: decodedLive.timbangConfig,
          createdAtIso: '',
          updatedAtIso: '',
        };

        const preview = hitungPreviewOpnameItem(
          liveItem,
          entry.stokFisik,
          entry.sisaBatangFisik
        );

        if (preview.stokFisik > BARANG_STOK_MAX) {
          throw new Error(`Stok fisik "${liveNama}" melebihi batas maksimum.`);
        }

        if (preview.status === 'cocok') totalCocok += 1;
        else if (preview.status === 'lebih') totalSelisihLebih += 1;
        else totalSelisihKurang += 1;
        totalNilaiSelisih += preview.nilaiSelisihModal;

        let updatePayload: Record<string, unknown> | null = null;
        const stokChanged = preview.stokFisik !== liveStok;
        const sisaBatangChanged =
          preview.jenisSatuan === 'eceran' &&
          decodedLive.eceranConfig !== null &&
          preview.sisaBatangFisik !== decodedLive.eceranConfig.sisaBatang;

        if (stokChanged || sisaBatangChanged) {
          updatedCount += 1;
          if (sisaBatangChanged && decodedLive.eceranConfig) {
            const nextEceran = {
              ...decodedLive.eceranConfig,
              sisaBatang: preview.sisaBatangFisik,
            };
            const encodedKet = encodeKeteranganWithTags(
              decodedLive.keterangan,
              decodedLive.tags,
              BARANG_KETERANGAN_MAX_LENGTH,
              decodedLive.batasAlert,
              nextEceran,
              null
            );
            if (encodedKet.tooLong) {
              throw new Error(
                `Catatan/metadata barang "${liveNama}" terlalu panjang untuk menyimpan sisa batang.`
              );
            }
            updatePayload = {
              stok: preview.stokFisik,
              keterangan: encodedKet.value,
              updatedAt: serverTimestamp(),
            };
          } else {
            updatePayload = {
              stok: preview.stokFisik,
              updatedAt: serverTimestamp(),
            };
          }
        }

        previews.push({
          itemId: generateRecordId(),
          preview,
          updatePayload,
        });
      }

      const totalProdukDicek = previews.length;

      for (const row of previews) {
        if (row.updatePayload) {
          transaction.update(
            doc(db, BARANG_COLLECTION, row.preview.barangId),
            row.updatePayload
          );
        }
      }

      transaction.set(opnameRef, {
        ownerId: uid,
        cakupanMode: payload.cakupanMode,
        cakupanLabel: safeCakupanLabel,
        catatan: safeCatatan,
        totalProdukDicek,
        totalCocok,
        totalSelisihLebih,
        totalSelisihKurang,
        totalNilaiSelisih,
        tanggal: safeTanggal,
        createdAt: serverTimestamp(),
      });

      const shouldWriteItemsInline = updatedCount + 1 + previews.length <= 450;
      if (shouldWriteItemsInline) {
        for (const row of previews) {
          const itemRef = doc(
            db,
            STOK_OPNAME_COLLECTION,
            opnameId,
            STOK_OPNAME_ITEMS_SUBCOLLECTION,
            row.itemId
          );
          transaction.set(itemRef, {
            ownerId: uid,
            opnameId,
            barangId: row.preview.barangId,
            namaBarang: row.preview.namaBarang.slice(0, BARANG_NAMA_MAX_LENGTH),
            jenisSatuan: row.preview.jenisSatuan,
            hargaModal: row.preview.hargaModal,
            isiPerBungkus: row.preview.isiPerBungkus,
            stokSistem: row.preview.stokSistem,
            sisaBatangSistem: row.preview.sisaBatangSistem,
            stokFisik: row.preview.stokFisik,
            sisaBatangFisik: row.preview.sisaBatangFisik,
            selisihSatuanDasar: row.preview.selisihSatuanDasar,
            nilaiSelisihModal: row.preview.nilaiSelisihModal,
            status: row.preview.status,
            createdAt: serverTimestamp(),
          });
        }
      }

      return {
        opnameId,
        totalProdukDicek,
        totalCocok,
        totalSelisihLebih,
        totalSelisihKurang,
        totalNilaiSelisih,
        updatedCount,
        pendingItems: shouldWriteItemsInline ? [] : previews,
      };
    });

    if (txResult.pendingItems.length > 0) {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < txResult.pendingItems.length; i += CHUNK_SIZE) {
        const chunk = txResult.pendingItems.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const row of chunk) {
          const itemRef = doc(
            db,
            STOK_OPNAME_COLLECTION,
            opnameId,
            STOK_OPNAME_ITEMS_SUBCOLLECTION,
            row.itemId
          );
          batch.set(itemRef, {
            ownerId: uid,
            opnameId,
            barangId: row.preview.barangId,
            namaBarang: row.preview.namaBarang.slice(0, BARANG_NAMA_MAX_LENGTH),
            jenisSatuan: row.preview.jenisSatuan,
            hargaModal: row.preview.hargaModal,
            isiPerBungkus: row.preview.isiPerBungkus,
            stokSistem: row.preview.stokSistem,
            sisaBatangSistem: row.preview.sisaBatangSistem,
            stokFisik: row.preview.stokFisik,
            sisaBatangFisik: row.preview.sisaBatangFisik,
            selisihSatuanDasar: row.preview.selisihSatuanDasar,
            nilaiSelisihModal: row.preview.nilaiSelisihModal,
            status: row.preview.status,
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    }

    return {
      opnameId: txResult.opnameId,
      totalProdukDicek: txResult.totalProdukDicek,
      totalCocok: txResult.totalCocok,
      totalSelisihLebih: txResult.totalSelisihLebih,
      totalSelisihKurang: txResult.totalSelisihKurang,
      totalNilaiSelisih: txResult.totalNilaiSelisih,
      updatedCount: txResult.updatedCount,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('tidak ditemukan') ||
        error.message.includes('tidak valid') ||
        error.message.includes('melebihi batas') ||
        error.message.includes('terlalu panjang') ||
        error.message.includes('minimal untuk 1 produk'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, `${STOK_OPNAME_COLLECTION}/${opnameId}`);
  }
}


