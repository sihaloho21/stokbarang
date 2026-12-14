import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  AlertCircle,
  BarChart3,
  LayoutDashboard,
  LogOut,
  Package,
  PackagePlus,
  Plus,
  Receipt,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { BarangFormModal } from './components/BarangFormModal';
import { BarangMasukModal } from './components/BarangMasukModal';
import { BarangTableView } from './components/BarangTableView';
import { CancelSaleConfirmModal } from './components/CancelSaleConfirmModal';
import { DashboardView } from './components/DashboardView';
import { DeleteConfirmModal } from './components/DeleteConfirmModal';
import { KasirView, SaleEntryPayload } from './components/KasirView';
import { KoreksiHppModal } from './components/KoreksiHppModal';
import { LaporanView } from './components/LaporanView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OperasionalView } from './components/OperasionalView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PenggajianView } from './components/PenggajianView';
import { auth, googleProvider } from './firebase';
import {
  approveDraftBelanjaInDb,
  cancelSaleBatchInDb,
  clearLegacyDemoData,
  createBarangInDb,
  createBatchPenggajianInDb,
  createBiayaOperasionalInDb,
  createBonusKategoriInDb,
  createDraftBelanjaInDb,
  createKaryawanInDb,
  createOperasionalKategoriInDb,
  createPenggajianInDb,
  createStokOpnameInDb,
  createSusutStokInDb,
  deleteBarangFromDb,
  deleteBiayaOperasionalInDb,
  deleteBonusKategoriInDb,
  deleteDraftBelanjaInDb,
  deleteKaryawanInDb,
  deleteOperasionalKategoriInDb,
  deletePenggajianInDb,
  deleteSusutStokInDb,
  koreksiHppResmiInDb,
  recordBarangMasukBatchInDb,
  recordSalesBatchInDb,
  removeDraftBelanjaItemInDb,
  saveLowStockThresholdInDb,
  subscribeBarang,
  subscribeDraftBelanja,
  subscribeJejakWac,
  subscribePenjualan,
  subscribeStokOpname,
  subscribeSusutStok,
  updateBarangBatasAlertInDb,
  updateBarangInDb,
  updateBiayaOperasionalInDb,
  updateDraftBelanjaInDb,
  updateKaryawanInDb,
  updatePenggajianInDb,
} from './services/inventoryService';
import {
  ActivePage,
  BarangItem,
  BarangMasukEntryPayload,
  CreateDraftBelanjaItemPayload,
  CreateStokOpnamePayload,
  CreateSusutStokInput,
  DEFAULT_LOW_STOCK_THRESHOLD,
  DraftBelanja,
  DraftBelanjaItem,
  JejakWacItem,
  KoreksiHppMode,
  PenjualanItem,
  StokOpnameHeader,
  SusutStokItem,
  collectAvailableTags,
  formatAngka,
  formatBeratGram,
  formatRupiah,
  getTodayInputDateString,
  hitungPeringatanStok,
} from './types/inventory';
import {
  BiayaOperasionalInput,
  BiayaOperasionalItem,
  OperasionalKategoriItem,
} from './types/operasional';
import {
  BonusKategoriItem,
  KaryawanInput,
  KaryawanItem,
  PenggajianInput,
  PenggajianItem,
  formatPeriodeBulan,
} from './types/payroll';

const PAGE_TITLES: Record<ActivePage, string> = {
  dashboard: 'Dashboard',
  'data-barang': 'Data Barang',
  kasir: 'Kasir',
  operasional: 'Biaya Operasional Toko',
  penggajian: 'Penggajian & Bonus',
  laporan: 'Laporan Keuangan',
};

function formatAuthError(error: unknown): string {
  console.error('Google sign-in error:', error);
  const code =
    error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : '';
  const message = error instanceof Error ? error.message : String(error);
  const combined = `${code} ${message}`;

  if (combined.includes('auth/popup-closed-by-user')) {
    return 'Proses masuk dibatalkan sebelum selesai.';
  }
  if (combined.includes('auth/cancelled-popup-request')) {
    return 'Permintaan jendela login dibatalkan. Silakan klik tombol masuk sekali lagi.';
  }
  if (combined.includes('auth/popup-blocked')) {
    return 'Jendela login diblokir oleh browser. Izinkan pop-up untuk melanjutkan.';
  }
  if (combined.includes('auth/unauthorized-domain')) {
    return 'Domain aplikasi ini belum terdaftar di Authorized Domains Firebase Authentication (auth/unauthorized-domain).';
  }
  if (combined.includes('auth/operation-not-allowed')) {
    return 'Login Google belum diaktifkan pada proyek Firebase ini (auth/operation-not-allowed).';
  }
  if (combined.includes('auth/network-request-failed')) {
    return 'Koneksi internet bermasalah saat menghubungi server Google. Periksa jaringan lalu coba lagi.';
  }
  return code
    ? `Gagal masuk dengan akun Google (${code}). Silakan coba lagi.`
    : 'Gagal masuk dengan akun Google. Silakan coba lagi.';
}

function formatWriteError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  if (lower.includes('quota exceeded')) {
    return 'Kuota harian database tercapai. Kuota akan diperbarui besok (tengah malam waktu Pasifik).';
  }
  if (
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied')
  ) {
    return 'Izin database Firestore menolak penyimpanan. Pastikan Anda masuk dengan akun yang benar dan data tidak melebihi batas aturan database.';
  }
  if (
    message.includes('Stok barang') ||
    message.includes('sudah dibatalkan') ||
    message.includes('tidak lagi tersedia') ||
    message.includes('tidak valid') ||
    message.includes('Maksimal 200') ||
    message.includes('Pilih minimal') ||
    message.includes('Draft daftar belanja') ||
    message.includes('sudah selesai') ||
    message.includes('sudah diproses') ||
    message.includes('tidak ada di Data Barang') ||
    message.includes('melebihi batas') ||
    message.includes('Tidak ada barang') ||
    message.includes('Alasan koreksi') ||
    message.includes('Harga modal baru') ||
    message.includes('Jumlah barang masuk') ||
    message.includes('Porsi stok') ||
    message.includes('Mode porsi') ||
    message.includes('wajib diisi') ||
    message.includes('bilangan bulat') ||
    message.includes('tidak ditemukan') ||
    message.includes('Gabungan keterangan') ||
    message.includes('Nama karyawan') ||
    message.includes('Gaji pokok') ||
    message.includes('Bonus tetap') ||
    message.includes('Data karyawan') ||
    message.includes('Periode penggajian') ||
    message.includes('Nominal gaji') ||
    message.includes('Nominal bonus') ||
    message.includes('Potongan tidak boleh') ||
    message.includes('Catatan atau detail penggajian') ||
    message.includes('Nama kategori bonus') ||
    message.includes('Total bonus') ||
    message.includes('Total nominal bonus') ||
    message.includes('Nama atau keperluan biaya') ||
    message.includes('Tanggal biaya operasional') ||
    message.includes('Nominal biaya operasional') ||
    message.includes('Detail atau catatan biaya operasional') ||
    message.includes('Nama kategori biaya') ||
    message.includes('Batas stok minimal') ||
    message.includes('Batas alert produk') ||
    message.includes('Berat') ||
    message.includes('Jenis penyusutan') ||
    message.includes('Tanggal penyusutan') ||
    message.includes('sistem timbangan') ||
    message.includes('harus menggunakan satuan kg') ||
    message.includes('tidak dapat menggunakan satuan kg') ||
    message.includes('bukan produk timbangan') ||
    message.includes('sudah dihapus') ||
    message.includes('Cakupan pengecekan') ||
    message.includes('Tanggal pengecekan') ||
    message.includes('Jumlah stok fisik') ||
    message.includes('Jumlah sisa batang fisik') ||
    message.includes('Isi stok fisik') ||
    message.includes('Salah satu barang tidak ditemukan') ||
    message.includes('Total kuantitas pada daftar belanja') ||
    message.includes('dicatat masuk ke stok') ||
    message.includes('pencatatan barang masuk') ||
    message.includes('Nama produk baru wajib diisi') ||
    message.includes('Harga jual untuk') ||
    message.includes('Harga beli') ||
    message.includes('tidak ditemukan di Data Barang') ||
    message.includes('Tag atau konfigurasi')
  ) {
    return message;
  }
  return 'Gagal menyimpan perubahan ke database. Silakan coba lagi.';
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activePage, setActivePage] = useState<ActivePage>('dashboard');
  const [items, setItems] = useState<BarangItem[]>([]);
  const [sales, setSales] = useState<PenjualanItem[]>([]);
  const [drafts, setDrafts] = useState<DraftBelanja[]>([]);
  const [karyawan, setKaryawan] = useState<KaryawanItem[]>([]);
  const [penggajian, setPenggajian] = useState<PenggajianItem[]>([]);
  const [bonusKategori, setBonusKategori] = useState<BonusKategoriItem[]>([]);
  const [biayaOperasional, setBiayaOperasional] = useState<BiayaOperasionalItem[]>([]);
  const [operasionalKategori, setOperasionalKategori] = useState<OperasionalKategoriItem[]>([]);
  const [wacLogs, setWacLogs] = useState<JejakWacItem[]>([]);
  const [susutLogs, setSusutLogs] = useState<SusutStokItem[]>([]);
  const [opnameLogs, setOpnameLogs] = useState<StokOpnameHeader[]>([]);
  const [lowStockThreshold, setLowStockThreshold] = useState<number>(DEFAULT_LOW_STOCK_THRESHOLD);
  const [lowStockConfigDocId, setLowStockConfigDocId] = useState<string | null>(null);
  const [barangStockAlertOnly, setBarangStockAlertOnly] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [fatalDbError, setFatalDbError] = useState<Error | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isBarangMasukOpen, setIsBarangMasukOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BarangItem | null>(null);
  const [koreksiHppBarangId, setKoreksiHppBarangId] = useState<string | null>(null);
  const [deletingItem, setDeletingItem] = useState<BarangItem | null>(null);
  const [cancellingSale, setCancellingSale] = useState<PenjualanItem | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  if (fatalDbError) {
    throw fatalDbError;
  }

  // Bersihkan sisa data demo localStorage jika ada
  useEffect(() => {
    clearLegacyDemoData();
  }, []);

  // Pantau status login pengguna
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (!currentUser) {
        setItems([]);
        setSales([]);
        setDrafts([]);
        setKaryawan([]);
        setPenggajian([]);
        setBonusKategori([]);
        setBiayaOperasional([]);
        setOperasionalKategori([]);
        setWacLogs([]);
        setSusutLogs([]);
        setOpnameLogs([]);
        setLowStockThreshold(DEFAULT_LOW_STOCK_THRESHOLD);
        setLowStockConfigDocId(null);
        setBarangStockAlertOnly(false);
        setIsBarangMasukOpen(false);
        setDataLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  // Sinkronisasi realtime dengan Cloud Firestore setelah login
  useEffect(() => {
    if (!authReady || !user) return;

    let isActive = true;
    setDataLoading(true);
    let barangLoaded = false;
    let salesLoaded = false;
    let draftsLoaded = false;
    let wacLoaded = false;
    let susutLoaded = false;
    let opnameLoaded = false;

    const markLoaded = () => {
      if (
        isActive &&
        barangLoaded &&
        salesLoaded &&
        draftsLoaded &&
        wacLoaded &&
        susutLoaded &&
        opnameLoaded
      ) {
        setDataLoading(false);
      }
    };

    const handleSubError = (err: Error) => {
      if (isActive && auth.currentUser) {
        setFatalDbError(err);
      }
    };

    const unsubBarang = subscribeBarang(
      user.uid,
      (nextItems) => {
        if (!isActive) return;
        setItems(nextItems);
        barangLoaded = true;
        markLoaded();
      },
      handleSubError
    );

    const unsubSales = subscribePenjualan(
      user.uid,
      (nextSales) => {
        if (!isActive) return;
        setSales(nextSales);
        salesLoaded = true;
        markLoaded();
      },
      handleSubError
    );

    const unsubDrafts = subscribeDraftBelanja(
      user.uid,
      (nextDrafts) => {
        if (!isActive) return;
        setDrafts(nextDrafts);
        draftsLoaded = true;
        markLoaded();
      },
      handleSubError,
      ({
        karyawan: nextKaryawan,
        penggajian: nextPenggajian,
        bonusKategori: nextBonusKategori,
      }) => {
        if (!isActive) return;
        setKaryawan(nextKaryawan);
        setPenggajian(nextPenggajian);
        setBonusKategori(nextBonusKategori);
      },
      ({
        biayaOperasional: nextBiaya,
        operasionalKategori: nextKat,
      }) => {
        if (!isActive) return;
        setBiayaOperasional(nextBiaya);
        setOperasionalKategori(nextKat);
      },
      ({ lowStockThreshold: nextThreshold, configDocId }) => {
        if (!isActive) return;
        setLowStockThreshold(nextThreshold);
        setLowStockConfigDocId(configDocId);
      }
    );

    const unsubWac = subscribeJejakWac(
      user.uid,
      (nextLogs) => {
        if (!isActive) return;
        setWacLogs(nextLogs);
        wacLoaded = true;
        markLoaded();
      },
      handleSubError
    );

    const unsubSusut = subscribeSusutStok(
      user.uid,
      (nextSusut) => {
        if (!isActive) return;
        setSusutLogs(nextSusut);
        susutLoaded = true;
        markLoaded();
      },
      handleSubError
    );

    const unsubOpname = subscribeStokOpname(
      user.uid,
      (nextOpname) => {
        if (!isActive) return;
        setOpnameLogs(nextOpname);
        opnameLoaded = true;
        markLoaded();
      },
      handleSubError
    );

    return () => {
      isActive = false;
      unsubBarang();
      unsubSales();
      unsubDrafts();
      unsubWac();
      unsubSusut();
      unsubOpname();
    };
  }, [authReady, user]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => {
      setFeedback(null);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function handleGoogleSignIn() {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      setAuthError(formatAuthError(error));
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignOut() {
    try {
      await signOut(auth);
      setActivePage('dashboard');
      setSearchQuery('');
      setBarangStockAlertOnly(false);
      setIsFormOpen(false);
      setEditingItem(null);
      setKoreksiHppBarangId(null);
      setDeletingItem(null);
      setCancellingSale(null);
      setFatalDbError(null);
      setFeedback(null);
    } catch {
      setFeedback({ type: 'error', message: 'Gagal keluar dari akun.' });
    }
  }

  function handleOpenAddModal() {
    setEditingItem(null);
    setIsFormOpen(true);
  }

  function handleOpenEditModal(item: BarangItem) {
    setEditingItem(item);
    setIsFormOpen(true);
  }

  function handleCloseFormModal() {
    if (isSubmitting) return;
    setIsFormOpen(false);
    setEditingItem(null);
  }

  async function handleSaveBarang(data: Omit<BarangItem, 'id'>, editingId?: string) {
    if (!user) return;
    setIsSubmitting(true);
    try {
      if (editingId) {
        await updateBarangInDb(editingId, data);
        setFeedback({ type: 'success', message: 'Data barang berhasil diperbarui.' });
      } else {
        await createBarangInDb(user.uid, data);
        setFeedback({ type: 'success', message: 'Barang baru berhasil disimpan.' });
      }
      setIsFormOpen(false);
      setEditingItem(null);
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirmDelete(id: string) {
    if (!user) return;
    setIsSubmitting(true);
    try {
      await deleteBarangFromDb(id);
      setDeletingItem(null);
      setFeedback({ type: 'success', message: 'Barang berhasil dihapus.' });
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
    } finally {
      setIsSubmitting(false);
    }
  }

  function buildSaleTimestamp(tanggalInput: string): string {
    const todayStr = getTodayInputDateString();
    if (!tanggalInput || tanggalInput === todayStr) {
      return new Date().toISOString();
    }
    const parts = tanggalInput.split('-').map(Number);
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      const [year, month, day] = parts;
      const customDate = new Date(year, month - 1, day, 12, 0, 0);
      if (!Number.isNaN(customDate.getTime())) {
        return customDate.toISOString();
      }
    }
    return new Date().toISOString();
  }

  async function handleRecordSales(
    entries: SaleEntryPayload[],
    catatan: string,
    tanggalInput: string
  ): Promise<boolean> {
    if (!user || entries.length === 0) return false;
    setIsSubmitting(true);
    try {
      const timestamp = buildSaleTimestamp(tanggalInput);
      const result = await recordSalesBatchInDb(
        user.uid,
        items,
        entries,
        catatan,
        timestamp
      );

      if (result.countJenis === 1 && result.singleNama) {
        const qtyDisplay =
          result.singleQtyDisplay ??
          (result.totalGram > 0
            ? result.singleSatuanLabel ?? formatBeratGram(result.totalGram)
            : `${result.totalUnits} ${result.singleSatuanLabel ?? 'unit'}`);
        setFeedback({
          type: 'success',
          message: `Penjualan ${result.singleNama} (${qtyDisplay}) dicatat.`,
        });
      } else {
        const multiSummary =
          result.totalUnits > 0 && result.totalGram > 0
            ? `${result.totalUnits} unit + ${formatBeratGram(result.totalGram)}`
            : result.totalGram > 0
              ? formatBeratGram(result.totalGram)
              : `${result.totalUnits} unit`;
        setFeedback({
          type: 'success',
          message: `${result.countJenis} jenis barang terjual (${multiSummary}) berhasil dicatat.`,
        });
      }
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirmCancelSale(sale: PenjualanItem) {
    if (!user) return;
    setIsSubmitting(true);
    try {
      await cancelSaleBatchInDb(sale, items);
      setCancellingSale(null);
      setFeedback({
        type: 'success',
        message: 'Penjualan dibatalkan dan stok dikembalikan.',
      });
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCreateDraftBelanja(
    catatan: string,
    entries: CreateDraftBelanjaItemPayload[]
  ): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      const result = await createDraftBelanjaInDb(user.uid, catatan, entries);
      let unitQty = 0;
      let gramQty = 0;
      for (const entry of entries) {
        if (entry.satuan === 'kg') {
          gramQty += Math.round(entry.qty * 1000);
        } else {
          unitQty += entry.qty * (entry.satuan === 'slop' ? 10 : 1);
        }
      }
      const qtySummary =
        unitQty > 0 && gramQty > 0
          ? `${formatAngka(unitQty)} bungkus + ${formatBeratGram(gramQty)}`
          : gramQty > 0
            ? formatBeratGram(gramQty)
            : `${formatAngka(result.totalBungkus)} bungkus`;
      const extraNewInfo =
        result.createdBarangCount > 0
          ? ` (${result.createdBarangCount} produk baru juga ditambahkan ke Data Barang)`
          : '';
      setFeedback({
        type: 'success',
        message: `Draft daftar belanja (${result.itemCount} barang, ${qtySummary}) berhasil disimpan${extraNewInfo}.`,
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRemoveDraftItem(
    draftId: string,
    itemId: string
  ): Promise<void> {
    if (!user) return;
    try {
      await removeDraftBelanjaItemInDb(draftId, itemId);
      setFeedback({
        type: 'success',
        message: 'Barang dihapus dari daftar belanja dan tidak akan masuk ke stok.',
      });
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      throw error;
    }
  }

  async function handleUpdateDraftBelanja(
    draftId: string,
    catatan: string,
    draftItems: DraftBelanjaItem[]
  ): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      await updateDraftBelanjaInDb(draftId, catatan, draftItems);
      setFeedback({
        type: 'success',
        message: 'Perubahan draft daftar belanja berhasil disimpan.',
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleApproveDraftBelanja(
    draftId: string,
    catatan: string,
    draftItems: DraftBelanjaItem[]
  ): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      const result = await approveDraftBelanjaInDb(
        user.uid,
        draftId,
        catatan,
        draftItems
      );
      let unitQty = 0;
      let gramQty = 0;
      for (const item of draftItems) {
        if (item.satuan === 'kg') {
          gramQty += Math.round(item.qty * 1000);
        } else {
          unitQty += item.qty * (item.satuan === 'slop' ? 10 : 1);
        }
      }
      const qtySummary =
        unitQty > 0 && gramQty > 0
          ? `+${formatAngka(unitQty)} bungkus & +${formatBeratGram(gramQty)}`
          : gramQty > 0
            ? `+${formatBeratGram(gramQty)}`
            : `+${formatAngka(result.totalBungkus)} bungkus`;
      setFeedback({
        type: 'success',
        message: `Stok ${result.itemCount} barang (${qtySummary}) & HPP rata-rata (WAC) berhasil diperbarui.`,
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleKoreksiHppResmi(params: {
    barangId: string;
    mode: KoreksiHppMode;
    hargaBeliBaru: number;
    qtyUnit: number;
    alasan: string;
  }): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      const result = await koreksiHppResmiInDb(user.uid, params);
      setFeedback({
        type: 'success',
        message: `Koreksi HPP resmi ${result.namaBarang}: ${formatRupiah(result.hppSebelumnya)} → ${formatRupiah(result.hppBaru)} tersimpan di Jejak WAC.`,
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeleteDraftBelanja(draftId: string): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      await deleteDraftBelanjaInDb(user.uid, draftId);
      setFeedback({
        type: 'success',
        message: 'Draft daftar belanja berhasil dihapus.',
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSaveKaryawan(
    input: KaryawanInput,
    editingId?: string,
    existingExtIds: string[] = []
  ): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      if (editingId) {
        await updateKaryawanInDb(user.uid, editingId, input, existingExtIds);
        setFeedback({ type: 'success', message: 'Data karyawan berhasil diperbarui.' });
      } else {
        await createKaryawanInDb(user.uid, input);
        setFeedback({ type: 'success', message: 'Karyawan baru berhasil ditambahkan.' });
      }
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeleteKaryawan(
    id: string,
    existingExtIds: string[] = []
  ): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      await deleteKaryawanInDb(id, existingExtIds);
      setFeedback({ type: 'success', message: 'Data karyawan berhasil dihapus.' });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSavePenggajian(
    input: PenggajianInput,
    editingId?: string,
    existingExtIds: string[] = []
  ): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      if (editingId) {
        await updatePenggajianInDb(user.uid, editingId, input, existingExtIds);
        setFeedback({ type: 'success', message: 'Catatan gaji & bonus berhasil diperbarui.' });
      } else {
        await createPenggajianInDb(user.uid, input);
        setFeedback({ type: 'success', message: 'Catatan gaji & bonus berhasil disimpan.' });
      }
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGenerateBatchPenggajian(entries: PenggajianInput[]): Promise<boolean> {
    if (!user || entries.length === 0) return false;
    setIsSubmitting(true);
    try {
      const count = await createBatchPenggajianInDb(user.uid, entries);
      const periodeLabel = formatPeriodeBulan(entries[0].periode);
      setFeedback({
        type: 'success',
        message: `${count} slip gaji & bonus untuk ${periodeLabel} berhasil dibuat.`,
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleMarkPenggajianPaid(record: PenggajianItem): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      await updatePenggajianInDb(
        user.uid,
        record.id,
        {
          karyawanId: record.karyawanId,
          namaKaryawan: record.namaKaryawan,
          jabatan: record.jabatan,
          periode: record.periode,
          gajiPokok: record.gajiPokok,
          bonusRincian: record.bonusRincian,
          potongan: record.potongan,
          status: 'dibayar',
          tanggalBayar: getTodayInputDateString(),
          catatan: record.catatan,
        },
        record.extIds
      );
      setFeedback({
        type: 'success',
        message: `Gaji ${record.namaKaryawan} ditandai sudah dibayar.`,
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeletePenggajian(
    id: string,
    existingExtIds: string[] = []
  ): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      await deletePenggajianInDb(id, existingExtIds);
      setFeedback({ type: 'success', message: 'Catatan gaji berhasil dihapus.' });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCreateBonusKategori(nama: string): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      const savedName = await createBonusKategoriInDb(user.uid, nama);
      setFeedback({
        type: 'success',
        message: `Kategori bonus "${savedName}" berhasil ditambahkan.`,
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeleteBonusKategori(id: string): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      await deleteBonusKategoriInDb(id);
      setFeedback({ type: 'success', message: 'Kategori bonus berhasil dihapus.' });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSaveBiayaOperasional(
    input: BiayaOperasionalInput,
    editingId?: string
  ): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      if (editingId) {
        await updateBiayaOperasionalInDb(editingId, input);
        setFeedback({ type: 'success', message: 'Biaya operasional berhasil diperbarui.' });
      } else {
        await createBiayaOperasionalInDb(user.uid, input);
        setFeedback({ type: 'success', message: 'Biaya operasional berhasil dicatat.' });
      }
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeleteBiayaOperasional(id: string): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      await deleteBiayaOperasionalInDb(id);
      setFeedback({ type: 'success', message: 'Catatan biaya operasional dihapus.' });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCreateOperasionalKategori(nama: string): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      const savedName = await createOperasionalKategoriInDb(user.uid, nama);
      setFeedback({
        type: 'success',
        message: `Kategori biaya "${savedName}" berhasil ditambahkan.`,
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeleteOperasionalKategori(id: string): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      await deleteOperasionalKategoriInDb(id);
      setFeedback({ type: 'success', message: 'Kategori biaya berhasil dihapus.' });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSaveLowStockThreshold(nextThreshold: number): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      const savedDocId = await saveLowStockThresholdInDb(
        user.uid,
        nextThreshold,
        lowStockConfigDocId
      );
      setLowStockThreshold(nextThreshold);
      setLowStockConfigDocId(savedDocId);
      setFeedback({
        type: 'success',
        message: `Batas peringatan stok sedikit diatur ke ${formatAngka(nextThreshold)} unit.`,
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleUpdateBarangBatasAlert(
    barangId: string,
    batasAlert: number | null
  ): Promise<boolean> {
    if (!user) return false;
    try {
      await updateBarangBatasAlertInDb(barangId, batasAlert);
      const isTimbang = Boolean(items.find((i) => i.id === barangId)?.timbangConfig);
      setFeedback({
        type: 'success',
        message:
          batasAlert === null
            ? 'Batas alert produk dikembalikan ke default toko.'
            : `Batas alert produk diatur ke ${
                isTimbang ? formatBeratGram(batasAlert) : `${formatAngka(batasAlert)} unit`
              }.`,
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    }
  }

  async function handleCreateSusutStok(input: CreateSusutStokInput): Promise<void> {
    if (!user) return;
    setIsSubmitting(true);
    try {
      const result = await createSusutStokInDb(user.uid, input);
      setFeedback({
        type: 'success',
        message: `Susut stok ${result.namaBarang} (${formatBeratGram(result.beratGram)}, rugi modal ${formatRupiah(result.estimasiKerugian)}) dicatat.`,
      });
    } catch (error) {
      const msg = formatWriteError(error);
      setFeedback({ type: 'error', message: msg });
      throw new Error(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeleteSusutStok(susutId: string): Promise<void> {
    if (!user) return;
    setIsSubmitting(true);
    try {
      await deleteSusutStokInDb(susutId);
      setFeedback({
        type: 'success',
        message: 'Catatan penyusutan dibatalkan dan berat stok dikembalikan.',
      });
    } catch (error) {
      const msg = formatWriteError(error);
      setFeedback({ type: 'error', message: msg });
      throw new Error(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCreateStokOpname(
    payload: CreateStokOpnamePayload
  ): Promise<string | null> {
    if (!user) return null;
    setIsSubmitting(true);
    try {
      const result = await createStokOpnameInDb(user.uid, payload);
      setFeedback({
        type: 'success',
        message: `Cek stok tersimpan (${formatAngka(result.totalProdukDicek)} produk dicek, ${formatAngka(result.updatedCount)} stok diperbarui).`,
      });
      return result.opnameId;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRecordBarangMasuk(
    entries: BarangMasukEntryPayload[],
    catatan: string
  ): Promise<boolean> {
    if (!user) return false;
    setIsSubmitting(true);
    try {
      const result = await recordBarangMasukBatchInDb(user.uid, entries, catatan);
      const qtySummary =
        result.totalBungkus > 0 && result.totalGram > 0
          ? `+${formatAngka(result.totalBungkus)} bks & +${formatBeratGram(result.totalGram)}`
          : result.totalGram > 0
            ? `+${formatBeratGram(result.totalGram)}`
            : `+${formatAngka(result.totalBungkus)} bks`;
      const newInfo =
        result.createdCount > 0
          ? ` (${formatAngka(result.createdCount)} produk baru)`
          : '';
      setFeedback({
        type: 'success',
        message: `Barang masuk ${formatAngka(result.itemCount)} jenis (${qtySummary})${newInfo} & modal WAC berhasil diperbarui.`,
      });
      return true;
    } catch (error) {
      setFeedback({ type: 'error', message: formatWriteError(error) });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  const availableTags = useMemo(() => collectAvailableTags(items), [items]);
  const lowStockSummary = useMemo(
    () => hitungPeringatanStok(items, lowStockThreshold),
    [items, lowStockThreshold]
  );
  const lowStockAlertCount = lowStockSummary.alertItems.length;

  const koreksiHppItem = koreksiHppBarangId
    ? items.find((i) => i.id === koreksiHppBarangId) ?? null
    : null;

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <Package className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-medium text-slate-600">Memuat aplikasi...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 text-slate-900">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <Package className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                Stok Barang Toko
              </h1>
              <p className="text-xs text-slate-500">
                Pencatatan stok, kasir, dan laporan keuangan bulanan
              </p>
            </div>
          </div>

          <p className="mt-6 text-sm leading-relaxed text-slate-600">
            Masuk dengan akun Google Anda untuk menyimpan seluruh data barang, penjualan kasir,
            dan riwayat laporan bulanan secara aman di database.
          </p>

          {authError && (
            <p
              role="alert"
              className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{authError}</span>
            </p>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={authLoading}
            className="mt-6 flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            <span>{authLoading ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
          </button>

          <div className="mt-3">
            <PWAInstallButton fullWidth />
          </div>
        </div>
        <OfflineIndicator />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 md:flex">
      {/* Sidebar Navigasi Desktop */}
      <aside className="hidden md:flex md:w-60 md:shrink-0 md:flex-col md:border-r md:border-slate-200 md:bg-white">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
            <Package className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="truncate text-base font-bold tracking-tight text-slate-900">
            Stok Barang
          </span>
        </div>

        <nav aria-label="Navigasi utama" className="flex-1 space-y-1 p-3">
          <button
            type="button"
            onClick={() => setActivePage('dashboard')}
            aria-current={activePage === 'dashboard' ? 'page' : undefined}
            className={`flex min-h-[42px] w-full items-center gap-3 whitespace-nowrap rounded-lg px-3.5 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 ${
              activePage === 'dashboard'
                ? 'bg-emerald-50 text-emerald-800'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <LayoutDashboard
              className={`h-4 w-4 shrink-0 ${
                activePage === 'dashboard' ? 'text-emerald-700' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Dashboard</span>
          </button>

          <button
            type="button"
            onClick={() => setActivePage('data-barang')}
            aria-current={activePage === 'data-barang' ? 'page' : undefined}
            className={`flex min-h-[42px] w-full items-center gap-3 whitespace-nowrap rounded-lg px-3.5 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 ${
              activePage === 'data-barang'
                ? 'bg-emerald-50 text-emerald-800'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Package
              className={`h-4 w-4 shrink-0 ${
                activePage === 'data-barang' ? 'text-emerald-700' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Data Barang</span>
            {lowStockAlertCount > 0 && (
              <span
                className={`ml-auto font-mono text-xs font-semibold tabular-nums ${
                  lowStockSummary.outOfStockItems.length > 0
                    ? 'text-red-600'
                    : 'text-amber-700'
                }`}
                title={`${formatAngka(lowStockAlertCount)} barang stok menipis atau habis`}
              >
                {formatAngka(lowStockAlertCount)}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActivePage('kasir')}
            aria-current={activePage === 'kasir' ? 'page' : undefined}
            className={`flex min-h-[42px] w-full items-center gap-3 whitespace-nowrap rounded-lg px-3.5 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 ${
              activePage === 'kasir'
                ? 'bg-emerald-50 text-emerald-800'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Receipt
              className={`h-4 w-4 shrink-0 ${
                activePage === 'kasir' ? 'text-emerald-700' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Kasir</span>
          </button>

          <button
            type="button"
            onClick={() => setActivePage('operasional')}
            aria-current={activePage === 'operasional' ? 'page' : undefined}
            className={`flex min-h-[42px] w-full items-center gap-3 whitespace-nowrap rounded-lg px-3.5 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 ${
              activePage === 'operasional'
                ? 'bg-emerald-50 text-emerald-800'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Wallet
              className={`h-4 w-4 shrink-0 ${
                activePage === 'operasional' ? 'text-emerald-700' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Biaya Operasional</span>
          </button>

          <button
            type="button"
            onClick={() => setActivePage('penggajian')}
            aria-current={activePage === 'penggajian' ? 'page' : undefined}
            className={`flex min-h-[42px] w-full items-center gap-3 whitespace-nowrap rounded-lg px-3.5 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 ${
              activePage === 'penggajian'
                ? 'bg-emerald-50 text-emerald-800'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Users
              className={`h-4 w-4 shrink-0 ${
                activePage === 'penggajian' ? 'text-emerald-700' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Penggajian</span>
          </button>

          <button
            type="button"
            onClick={() => setActivePage('laporan')}
            aria-current={activePage === 'laporan' ? 'page' : undefined}
            className={`flex min-h-[42px] w-full items-center gap-3 whitespace-nowrap rounded-lg px-3.5 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 ${
              activePage === 'laporan'
                ? 'bg-emerald-50 text-emerald-800'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <BarChart3
              className={`h-4 w-4 shrink-0 ${
                activePage === 'laporan' ? 'text-emerald-700' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Laporan</span>
          </button>
        </nav>

        <div className="space-y-2.5 border-t border-slate-200 px-4 py-4">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-slate-800">
              {user.displayName || 'Pemilik Toko'}
            </p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
          <PWAInstallButton fullWidth />
          <button
            type="button"
            onClick={handleSignOut}
            className="flex min-h-[36px] w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Konten Utama */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white md:hidden">
                <Package className="h-4 w-4" aria-hidden="true" />
              </div>
              <h1 className="truncate text-lg font-semibold tracking-tight text-slate-900">
                {PAGE_TITLES[activePage]}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="md:hidden">
                <PWAInstallButton compact />
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                aria-label="Keluar akun"
                className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-slate-600 hover:bg-slate-50 md:hidden"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setIsBarangMasukOpen(true)}
                aria-label="Barang Masuk"
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-600 bg-white px-3 py-2 text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 sm:gap-2 sm:px-3.5"
              >
                <PackagePlus className="h-4 w-4" aria-hidden="true" />
                <span className="sm:hidden">Masuk</span>
                <span className="hidden sm:inline">Barang Masuk</span>
              </button>
              <button
                type="button"
                onClick={handleOpenAddModal}
                aria-label="Tambah Barang"
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 sm:gap-2 sm:px-4"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span className="sm:hidden">Barang</span>
                <span className="hidden sm:inline">Tambah Barang</span>
              </button>
            </div>
          </div>

          {/* Navigasi Mobile & Tablet */}
          <nav
            aria-label="Navigasi seluler"
            className="flex overflow-x-auto border-t border-slate-100 px-1 md:hidden"
          >
            <button
              type="button"
              onClick={() => setActivePage('dashboard')}
              aria-current={activePage === 'dashboard' ? 'page' : undefined}
              className={`flex min-h-[44px] min-w-[56px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1.5 py-1 text-[10px] font-medium whitespace-nowrap transition-colors sm:flex-row sm:gap-1.5 sm:py-0 sm:text-sm ${
                activePage === 'dashboard'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutDashboard className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
              <span className="sm:hidden">Home</span>
              <span className="hidden sm:inline">Dashboard</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('data-barang')}
              aria-current={activePage === 'data-barang' ? 'page' : undefined}
              className={`flex min-h-[44px] min-w-[68px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1.5 py-1 text-[10px] font-medium whitespace-nowrap transition-colors sm:flex-row sm:gap-1.5 sm:py-0 sm:text-sm ${
                activePage === 'data-barang'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Package className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
              <span className="sm:hidden">
                Barang{lowStockAlertCount > 0 ? ` (${formatAngka(lowStockAlertCount)})` : ''}
              </span>
              <span className="hidden sm:inline">
                Data Barang{lowStockAlertCount > 0 ? ` (${formatAngka(lowStockAlertCount)})` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('kasir')}
              aria-current={activePage === 'kasir' ? 'page' : undefined}
              className={`flex min-h-[44px] min-w-[52px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1.5 py-1 text-[10px] font-medium whitespace-nowrap transition-colors sm:flex-row sm:gap-1.5 sm:py-0 sm:text-sm ${
                activePage === 'kasir'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Receipt className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
              <span>Kasir</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('operasional')}
              aria-current={activePage === 'operasional' ? 'page' : undefined}
              className={`flex min-h-[44px] min-w-[52px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1.5 py-1 text-[10px] font-medium whitespace-nowrap transition-colors sm:flex-row sm:gap-1.5 sm:py-0 sm:text-sm ${
                activePage === 'operasional'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wallet className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
              <span className="sm:hidden">Biaya</span>
              <span className="hidden sm:inline">Operasional</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('penggajian')}
              aria-current={activePage === 'penggajian' ? 'page' : undefined}
              className={`flex min-h-[44px] min-w-[52px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1.5 py-1 text-[10px] font-medium whitespace-nowrap transition-colors sm:flex-row sm:gap-1.5 sm:py-0 sm:text-sm ${
                activePage === 'penggajian'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
              <span className="sm:hidden">Gaji</span>
              <span className="hidden sm:inline">Penggajian</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('laporan')}
              aria-current={activePage === 'laporan' ? 'page' : undefined}
              className={`flex min-h-[44px] min-w-[56px] flex-1 flex-col items-center justify-center gap-0.5 border-b-2 px-1.5 py-1 text-[10px] font-medium whitespace-nowrap transition-colors sm:flex-row sm:gap-1.5 sm:py-0 sm:text-sm ${
                activePage === 'laporan'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
              <span>Laporan</span>
            </button>
          </nav>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {dataLoading ? (
            <div className="space-y-6" aria-busy="true" aria-label="Memuat data dari database">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[1, 2, 3, 4].map((slot) => (
                  <div
                    key={slot}
                    className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
                  />
                ))}
              </div>
              <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
            </div>
          ) : activePage === 'dashboard' ? (
            <DashboardView
              items={items}
              sales={sales}
              lowStockThreshold={lowStockThreshold}
              isUpdatingThreshold={isSubmitting}
              onUpdateLowStockThreshold={handleSaveLowStockThreshold}
              onNavigateToData={() => {
                setBarangStockAlertOnly(false);
                setActivePage('data-barang');
              }}
              onNavigateToLowStockBarang={() => {
                setBarangStockAlertOnly(true);
                setActivePage('data-barang');
              }}
              onNavigateToKasir={() => setActivePage('kasir')}
              onOpenAddModal={handleOpenAddModal}
              onOpenKoreksiHpp={(item) => setKoreksiHppBarangId(item.id)}
            />
          ) : activePage === 'data-barang' ? (
            <BarangTableView
              uid={user.uid}
              items={items}
              sales={sales}
              drafts={drafts}
              wacLogs={wacLogs}
              susutLogs={susutLogs}
              lowStockThreshold={lowStockThreshold}
              stockAlertOnly={barangStockAlertOnly}
              isUpdatingThreshold={isSubmitting}
              searchQuery={searchQuery}
              isSubmitting={isSubmitting}
              onSearchChange={setSearchQuery}
              onToggleStockAlertOnly={setBarangStockAlertOnly}
              onUpdateLowStockThreshold={handleSaveLowStockThreshold}
              onUpdateBarangBatasAlert={handleUpdateBarangBatasAlert}
              onOpenAddModal={handleOpenAddModal}
              onOpenEditModal={handleOpenEditModal}
              onOpenKoreksiHpp={(item) => setKoreksiHppBarangId(item.id)}
              onRequestDelete={(item) => setDeletingItem(item)}
              onCreateDraftBelanja={handleCreateDraftBelanja}
              onRemoveDraftItem={handleRemoveDraftItem}
              onUpdateDraftBelanja={handleUpdateDraftBelanja}
              onApproveDraftBelanja={handleApproveDraftBelanja}
              onDeleteDraftBelanja={handleDeleteDraftBelanja}
              onCreateSusut={handleCreateSusutStok}
              onDeleteSusut={handleDeleteSusutStok}
              opnameLogs={opnameLogs}
              onCreateStokOpname={handleCreateStokOpname}
            />
          ) : activePage === 'kasir' ? (
            <KasirView
              items={items}
              sales={sales}
              lowStockThreshold={lowStockThreshold}
              isSubmitting={isSubmitting}
              onRecordSales={handleRecordSales}
              onRequestCancelSale={(sale) => setCancellingSale(sale)}
              onOpenAddModal={handleOpenAddModal}
            />
          ) : activePage === 'operasional' ? (
            <OperasionalView
              records={biayaOperasional}
              customKategori={operasionalKategori}
              isSubmitting={isSubmitting}
              onSaveBiaya={handleSaveBiayaOperasional}
              onDeleteBiaya={handleDeleteBiayaOperasional}
              onCreateKategori={handleCreateOperasionalKategori}
              onDeleteKategori={handleDeleteOperasionalKategori}
            />
          ) : activePage === 'penggajian' ? (
            <PenggajianView
              karyawan={karyawan}
              penggajian={penggajian}
              bonusKategori={bonusKategori}
              isSubmitting={isSubmitting}
              onSaveKaryawan={handleSaveKaryawan}
              onDeleteKaryawan={handleDeleteKaryawan}
              onSavePenggajian={handleSavePenggajian}
              onGenerateBatchPeriode={handleGenerateBatchPenggajian}
              onMarkPaid={handleMarkPenggajianPaid}
              onDeletePenggajian={handleDeletePenggajian}
              onCreateBonusKategori={handleCreateBonusKategori}
              onDeleteBonusKategori={handleDeleteBonusKategori}
            />
          ) : (
            <LaporanView
              items={items}
              sales={sales}
              susutLogs={susutLogs}
              lowStockThreshold={lowStockThreshold}
              penggajian={penggajian}
              biayaOperasional={biayaOperasional}
              onNavigateToKasir={() => setActivePage('kasir')}
            />
          )}
        </main>
      </div>

      <BarangFormModal
        isOpen={isFormOpen}
        editingItem={editingItem}
        availableTags={availableTags}
        defaultLowStockThreshold={lowStockThreshold}
        isSubmitting={isSubmitting}
        onClose={handleCloseFormModal}
        onSave={handleSaveBarang}
        onOpenKoreksiHpp={(item) => setKoreksiHppBarangId(item.id)}
      />

      <BarangMasukModal
        isOpen={isBarangMasukOpen}
        items={items}
        wacLogs={wacLogs}
        availableTags={availableTags}
        lowStockThreshold={lowStockThreshold}
        isSubmitting={isSubmitting}
        onClose={() => {
          if (!isSubmitting) setIsBarangMasukOpen(false);
        }}
        onSubmit={handleRecordBarangMasuk}
      />

      <KoreksiHppModal
        item={koreksiHppItem}
        logs={wacLogs}
        isSubmitting={isSubmitting}
        onClose={() => {
          if (!isSubmitting) setKoreksiHppBarangId(null);
        }}
        onSubmitKoreksi={handleKoreksiHppResmi}
      />

      <DeleteConfirmModal
        item={deletingItem}
        isSubmitting={isSubmitting}
        onCancel={() => {
          if (!isSubmitting) setDeletingItem(null);
        }}
        onConfirm={handleConfirmDelete}
      />

      <CancelSaleConfirmModal
        sale={cancellingSale}
        isSubmitting={isSubmitting}
        onCancel={() => {
          if (!isSubmitting) setCancellingSale(null);
        }}
        onConfirm={handleConfirmCancelSale}
      />

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 bottom-4 z-40 flex max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-lg border bg-white py-2.5 pr-2.5 pl-4 text-sm font-medium shadow-lg ${
            feedback.type === 'error'
              ? 'border-red-200 text-red-700'
              : 'border-emerald-200 text-emerald-800'
          }`}
        >
          <span className="min-w-0 leading-snug">{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Tutup notifikasi"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
