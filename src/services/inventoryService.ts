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
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  BarangItem,
  CreateDraftBelanjaItemPayload,
  DraftBelanja,
  DraftBelanjaItem,
  JejakWacItem,
  JejakWacSumber,
  KoreksiHppMode,
  PenjualanItem,
  SLOP_MULTIPLIER,
  SatuanBelanja,
  decodeKeteranganAndTags,
  encodeKeteranganWithTags,
  hitungWac,
} from '../types/inventory';

const BARANG_COLLECTION = 'barang';
const PENJUALAN_COLLECTION = 'penjualan';
const DRAFT_BELANJA_COLLECTION = 'draftBelanja';
const DRAFT_BELANJA_ITEMS_SUBCOLLECTION = 'items';
const JEJAK_WAC_COLLECTION = 'jejakWac';

const LEGACY_LOCAL_BARANG_KEY = 'stok_barang_toko_v1';
const LEGACY_LOCAL_SALES_KEY = 'penjualan_barang_toko_v1';

export const BARANG_NAMA_MAX_LENGTH = 120;
export const BARANG_KETERANGAN_MAX_LENGTH = 500;
export const PENJUALAN_CATATAN_MAX_LENGTH = 300;
export const DRAFT_CATATAN_MAX_LENGTH = 200;
export const WAC_ALASAN_MAX_LENGTH = 300;
export const BARANG_HARGA_MAX = 100_000_000_000;
export const BARANG_STOK_MAX = 100_000_000;
export const DRAFT_QTY_MAX = 1_000_000;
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
    limit(500)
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

      mapped.sort((a, b) => new Date(b.tanggal).getTime() - new Date(a.tanggal).getTime());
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
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, DRAFT_BELANJA_COLLECTION),
    where('ownerId', '==', uid),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const mapped: Array<DraftBelanja & { _createdMs: number }> = snapshot.docs.map(
        (docSnap) => {
          const data = docSnap.data();
          const status = data.status === 'selesai' ? 'selesai' : 'draft';
          const approvedIso = timestampToIso(data.approvedAt);
          return {
            id: docSnap.id,
            catatan: typeof data.catatan === 'string' ? data.catatan : '',
            status,
            itemCount: typeof data.itemCount === 'number' ? data.itemCount : 0,
            totalBungkus: typeof data.totalBungkus === 'number' ? data.totalBungkus : 0,
            totalBelanjaModal:
              typeof data.totalBelanjaModal === 'number' ? data.totalBelanjaModal : 0,
            createdAtIso: timestampToIso(data.createdAt),
            updatedAtIso: timestampToIso(data.updatedAt),
            approvedAtIso: approvedIso || null,
            _createdMs: timestampToMillis(data.createdAt),
          };
        }
      );

      mapped.sort((a, b) => b._createdMs - a._createdMs);
      onData(mapped.map(({ _createdMs: _unused, ...draft }) => draft));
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
        const satuan: SatuanBelanja = data.satuan === 'slop' ? 'slop' : 'bungkus';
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
}> {
  if (entries.length === 0) {
    throw new Error('Pilih minimal satu barang terlebih dahulu.');
  }
  if (entries.length > DRAFT_MAX_ITEMS) {
    throw new Error(`Maksimal ${DRAFT_MAX_ITEMS} barang dalam satu draft belanja.`);
  }

  let grandTotalBungkus = 0;
  let grandTotalModal = 0;

  const preparedItems = entries.map((entry) => {
    if (!Number.isInteger(entry.qty) || entry.qty < 1 || entry.qty > DRAFT_QTY_MAX) {
      throw new Error(`QTY untuk "${entry.namaBarang}" tidak valid.`);
    }
    const multiplier = entry.satuan === 'slop' ? SLOP_MULTIPLIER : 1;
    const totalBungkus = entry.qty * multiplier;
    const subtotalModal = entry.hargaModal * totalBungkus;

    grandTotalBungkus += totalBungkus;
    grandTotalModal += subtotalModal;

    return {
      id: generateRecordId(),
      barangId: entry.barangId,
      namaBarang: entry.namaBarang.trim().slice(0, BARANG_NAMA_MAX_LENGTH),
      hargaModal: entry.hargaModal,
      qty: entry.qty,
      satuan: entry.satuan,
      totalBungkus,
      subtotalModal,
    };
  });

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
    if (!Number.isInteger(row.qty) || row.qty < 1 || row.qty > DRAFT_QTY_MAX) {
      throw new Error(`QTY untuk "${row.namaBarang}" tidak valid.`);
    }
    if (
      !Number.isFinite(row.hargaModal) ||
      row.hargaModal < 0 ||
      row.hargaModal > BARANG_HARGA_MAX
    ) {
      throw new Error(`Harga beli untuk "${row.namaBarang}" tidak valid.`);
    }
    const multiplier = row.satuan === 'slop' ? SLOP_MULTIPLIER : 1;
    const rowBungkus = row.qty * multiplier;
    const rowSubtotal = row.hargaModal * rowBungkus;
    totalBungkus += rowBungkus;
    totalBelanjaModal += rowSubtotal;
    return {
      ...row,
      totalBungkus: rowBungkus,
      subtotalModal: rowSubtotal,
    };
  });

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
    { bungkus: number; totalCost: number; nama: string }
  >();

  const validatedRows = rows.map((row) => {
    if (!Number.isInteger(row.qty) || row.qty < 1 || row.qty > DRAFT_QTY_MAX) {
      throw new Error(`QTY untuk "${row.namaBarang}" tidak valid.`);
    }
    if (
      !Number.isFinite(row.hargaModal) ||
      row.hargaModal < 0 ||
      row.hargaModal > BARANG_HARGA_MAX
    ) {
      throw new Error(`Harga beli untuk "${row.namaBarang}" tidak valid.`);
    }
    const multiplier = row.satuan === 'slop' ? SLOP_MULTIPLIER : 1;
    const rowBungkus = row.qty * multiplier;
    const rowSubtotal = row.hargaModal * rowBungkus;

    grandTotalBungkus += rowBungkus;
    grandTotalModal += rowSubtotal;

    const existingAgg = incomingByBarangId.get(row.barangId);
    incomingByBarangId.set(row.barangId, {
      bungkus: (existingAgg?.bungkus ?? 0) + rowBungkus,
      totalCost: (existingAgg?.totalCost ?? 0) + rowSubtotal,
      nama: row.namaBarang,
    });

    return {
      ...row,
      totalBungkus: rowBungkus,
      subtotalModal: rowSubtotal,
    };
  });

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

        const nextStok = liveStok + info.bungkus;
        if (nextStok > BARANG_STOK_MAX) {
          throw new Error(
            `Stok "${liveNama}" melebihi batas maksimum penyimpanan.`
          );
        }

        const hargaBeliBaru = Math.round(info.totalCost / info.bungkus);
        const hppBaru = hitungWac({
          stokLama: liveStok,
          hppLama: liveModal,
          qtyBaru: info.bungkus,
          hargaBeliBaru,
        });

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

      let qtyMasuk = 0;
      let stokSesudah = liveStok;
      let hppBaru = liveModal;

      if (params.mode === 'tambah_stok') {
        if (
          !Number.isInteger(params.qtyUnit) ||
          params.qtyUnit < 1 ||
          params.qtyUnit > BARANG_STOK_MAX
        ) {
          throw new Error('Jumlah barang masuk harus bilangan bulat minimal 1.');
        }
        qtyMasuk = params.qtyUnit;
        stokSesudah = liveStok + qtyMasuk;
        if (stokSesudah > BARANG_STOK_MAX) {
          throw new Error(`Stok "${liveNama}" melebihi batas maksimum penyimpanan.`);
        }
        hppBaru = hitungWac({
          stokLama: liveStok,
          hppLama: liveModal,
          qtyBaru: qtyMasuk,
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
            `Porsi stok harga baru harus antara 1 sampai ${liveStok} bungkus.`
          );
        }
        qtyMasuk = 0;
        stokSesudah = liveStok;
        const porsiLama = liveStok - params.qtyUnit;
        hppBaru = hitungWac({
          stokLama: porsiLama,
          hppLama: liveModal,
          qtyBaru: params.qtyUnit,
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
        error.message.includes('melebihi batas') ||
        error.message.includes('Porsi stok') ||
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
    BARANG_KETERANGAN_MAX_LENGTH
  );
  if (encodedKeterangan.tooLong) {
    throw new Error(
      `Gabungan keterangan dan tag melebihi batas maksimal ${BARANG_KETERANGAN_MAX_LENGTH} karakter.`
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
    BARANG_KETERANGAN_MAX_LENGTH
  );
  if (encodedKeterangan.tooLong) {
    throw new Error(
      `Gabungan keterangan dan tag melebihi batas maksimal ${BARANG_KETERANGAN_MAX_LENGTH} karakter.`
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
  entries: Array<{ barangId: string; jumlah: number }>,
  catatan: string,
  tanggalIso: string
): Promise<{ countJenis: number; totalUnits: number; singleNama?: string }> {
  const itemMap = new Map(items.map((item) => [item.id, item]));
  const totalRequestedByBarang = new Map<string, number>();

  for (const entry of entries) {
    if (entry.jumlah <= 0 || !Number.isInteger(entry.jumlah)) {
      throw new Error('Jumlah terjual tidak valid.');
    }
    totalRequestedByBarang.set(
      entry.barangId,
      (totalRequestedByBarang.get(entry.barangId) ?? 0) + entry.jumlah
    );
  }

  if (totalRequestedByBarang.size === 0) {
    throw new Error('Pilih minimal satu barang terlebih dahulu.');
  }

  if (totalRequestedByBarang.size > 200) {
    throw new Error('Maksimal 200 jenis barang dalam satu pencatatan.');
  }

  for (const [barangId, totalJumlah] of totalRequestedByBarang.entries()) {
    const target = itemMap.get(barangId);
    if (!target || totalJumlah > target.stok) {
      throw new Error('Stok barang tidak mencukupi.');
    }
  }

  const safeCatatan = catatan.trim().slice(0, PENJUALAN_CATATAN_MAX_LENGTH);
  const safeTanggal = tanggalIso.slice(0, 40);

  try {
    return await runTransaction(db, async (transaction) => {
      const requestedList = Array.from(totalRequestedByBarang.entries());
      const barangRefs = requestedList.map(([barangId]) =>
        doc(db, BARANG_COLLECTION, barangId)
      );
      const barangSnaps = await Promise.all(
        barangRefs.map((ref) => transaction.get(ref))
      );

      let totalUnits = 0;
      let singleNama: string | undefined;
      let countJenis = 0;

      for (let i = 0; i < requestedList.length; i += 1) {
        const [, totalJumlah] = requestedList[i];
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

        if (totalJumlah > liveStok) {
          throw new Error(
            `Stok barang "${liveNama || 'terpilih'}" tidak mencukupi (tersisa ${liveStok}).`
          );
        }

        countJenis += 1;
        totalUnits += totalJumlah;
        if (countJenis === 1) {
          singleNama = liveNama;
        }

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

      return { countJenis, totalUnits, singleNama };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Stok barang') ||
        error.message.includes('tidak lagi tersedia') ||
        error.message.includes('tidak valid'))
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

      const liveSaleJumlah =
        typeof saleSnap.data().jumlah === 'number'
          ? saleSnap.data().jumlah
          : sale.jumlah;

      if (barangRef) {
        const barangSnap = await transaction.get(barangRef);
        if (barangSnap.exists()) {
          const liveStok =
            typeof barangSnap.data().stok === 'number' ? barangSnap.data().stok : 0;
          const restoredStok = Math.min(BARANG_STOK_MAX, liveStok + liveSaleJumlah);
          transaction.update(barangRef, {
            stok: restoredStok,
            updatedAt: serverTimestamp(),
          });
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
