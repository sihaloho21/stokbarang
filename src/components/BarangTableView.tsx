import {
  ArrowRight,
  ClipboardList,
  History,
  Lock,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarangItem,
  CreateDraftBelanjaItemPayload,
  DraftBelanja,
  DraftBelanjaItem,
  JejakWacItem,
  formatAngka,
  formatRupiah,
  formatTanggalJam,
  hitungSelisihHarga,
} from '../types/inventory';
import { BelanjaGrosirModal } from './BelanjaGrosirModal';
import { DraftBelanjaModal } from './DraftBelanjaModal';
import { JejakWacModal } from './JejakWacModal';

interface BarangTableViewProps {
  uid: string;
  items: BarangItem[];
  drafts: DraftBelanja[];
  wacLogs: JejakWacItem[];
  searchQuery: string;
  isSubmitting: boolean;
  onSearchChange: (value: string) => void;
  onOpenAddModal: () => void;
  onOpenEditModal: (item: BarangItem) => void;
  onOpenKoreksiHpp: (item: BarangItem) => void;
  onRequestDelete: (item: BarangItem) => void;
  onCreateDraftBelanja: (
    catatan: string,
    entries: CreateDraftBelanjaItemPayload[]
  ) => Promise<boolean>;
  onRemoveDraftItem: (draftId: string, itemId: string) => Promise<void>;
  onUpdateDraftBelanja: (
    draftId: string,
    catatan: string,
    draftItems: DraftBelanjaItem[]
  ) => Promise<boolean>;
  onApproveDraftBelanja: (
    draftId: string,
    catatan: string,
    draftItems: DraftBelanjaItem[]
  ) => Promise<boolean>;
  onDeleteDraftBelanja: (draftId: string) => Promise<boolean>;
}

const UNTAGGED_FILTER = '__untagged__';

export function BarangTableView({
  uid,
  items,
  drafts,
  wacLogs,
  searchQuery,
  isSubmitting,
  onSearchChange,
  onOpenAddModal,
  onOpenEditModal,
  onOpenKoreksiHpp,
  onRequestDelete,
  onCreateDraftBelanja,
  onRemoveDraftItem,
  onUpdateDraftBelanja,
  onApproveDraftBelanja,
  onDeleteDraftBelanja,
}: BarangTableViewProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [isBelanjaModalOpen, setIsBelanjaModalOpen] = useState(false);
  const [isJejakWacOpen, setIsJejakWacOpen] = useState(false);
  const [draftTab, setDraftTab] = useState<'draft' | 'selesai'>('draft');
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const tagSummary = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    let untaggedCount = 0;

    for (const item of items) {
      if (item.tags.length === 0) {
        untaggedCount += 1;
        continue;
      }
      const seenInItem = new Set<string>();
      for (const tag of item.tags) {
        const key = tag.toLowerCase();
        if (seenInItem.has(key)) continue;
        seenInItem.add(key);
        const existing = map.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(key, { label: tag, count: 1 });
        }
      }
    }

    const tags = Array.from(map.entries())
      .map(([key, info]) => ({ key, ...info }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id-ID'));

    return { tags, untaggedCount };
  }, [items]);

  useEffect(() => {
    if (!selectedTag) return;
    if (selectedTag === UNTAGGED_FILTER) {
      if (tagSummary.untaggedCount === 0 || tagSummary.tags.length === 0) {
        setSelectedTag('');
      }
      return;
    }
    const stillExists = tagSummary.tags.some((t) => t.key === selectedTag);
    if (!stillExists) {
      setSelectedTag('');
    }
  }, [selectedTag, tagSummary]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (selectedTag === UNTAGGED_FILTER && item.tags.length > 0) {
        return false;
      }
      if (
        selectedTag &&
        selectedTag !== UNTAGGED_FILTER &&
        !item.tags.some((tag) => tag.toLowerCase() === selectedTag)
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        item.nama.toLowerCase().includes(normalizedQuery) ||
        item.keterangan.toLowerCase().includes(normalizedQuery) ||
        item.tags.some((tag) => tag.toLowerCase().includes(normalizedQuery))
      );
    });
  }, [items, normalizedQuery, selectedTag]);

  const selectedTagLabel = useMemo(() => {
    if (!selectedTag) return '';
    if (selectedTag === UNTAGGED_FILTER) return 'Tanpa Tag';
    return tagSummary.tags.find((t) => t.key === selectedTag)?.label ?? '';
  }, [selectedTag, tagSummary.tags]);

  const hasActiveFilter = Boolean(normalizedQuery || selectedTag);

  // Bersihkan ID terpilih apabila ada barang yang dihapus dari daftar utama
  useEffect(() => {
    const validIds = new Set(items.map((item) => item.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [items]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const selectedItems = useMemo(() => {
    const itemMap = new Map(items.map((item) => [item.id, item]));
    return selectedIds
      .map((id) => itemMap.get(id))
      .filter((item): item is BarangItem => item !== undefined);
  }, [items, selectedIds]);

  const activeDrafts = useMemo(
    () => drafts.filter((draft) => draft.status === 'draft'),
    [drafts]
  );

  const completedDrafts = useMemo(
    () => drafts.filter((draft) => draft.status === 'selesai'),
    [drafts]
  );

  const visibleDrafts = draftTab === 'draft' ? activeDrafts : completedDrafts;

  const activeDraft = useMemo(
    () => drafts.find((draft) => draft.id === activeDraftId) ?? null,
    [drafts, activeDraftId]
  );

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((item) => selectedIdSet.has(item.id));
  const someFilteredSelected = filteredItems.some((item) => selectedIdSet.has(item.id));

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredSelected && !allFilteredSelected;
    }
  }, [someFilteredSelected, allFilteredSelected]);

  function handleToggleSelectAllFiltered() {
    if (allFilteredSelected) {
      const filteredIdSet = new Set(filteredItems.map((item) => item.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredIdSet.has(id)));
      return;
    }

    setSelectedIds((prev) => {
      const existing = new Set(prev);
      const next = [...prev];
      for (const item of filteredItems) {
        if (!existing.has(item.id)) {
          next.push(item.id);
        }
      }
      return next;
    });
  }

  function handleToggleItem(barangId: string) {
    setSelectedIds((prev) =>
      prev.includes(barangId)
        ? prev.filter((id) => id !== barangId)
        : [...prev, barangId]
    );
  }

  function handleRemoveFromBelanja(barangId: string) {
    setSelectedIds((prev) => prev.filter((id) => id !== barangId));
  }

  async function handleSaveDraftFromModal(
    catatan: string,
    entries: CreateDraftBelanjaItemPayload[]
  ): Promise<boolean> {
    const ok = await onCreateDraftBelanja(catatan, entries);
    if (ok) {
      setSelectedIds([]);
      setDraftTab('draft');
    }
    return ok;
  }

  return (
    <div className="space-y-6">
      {drafts.length > 0 && (
        <section
          aria-labelledby="draft-belanja-heading"
          className="rounded-xl border border-slate-200 bg-white"
        >
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                <ClipboardList className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 id="draft-belanja-heading" className="text-base font-semibold text-slate-900">
                  Draft Daftar Belanja Grosir
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {activeDrafts.length > 0
                    ? `${formatAngka(activeDrafts.length)} draft menunggu barang tiba di toko untuk diteruskan ke stok.`
                    : 'Semua daftar belanja sudah diproses masuk ke stok barang.'}
                </p>
              </div>
            </div>

            <div className="flex border-b border-slate-200 sm:border-b-0">
              <button
                type="button"
                onClick={() => setDraftTab('draft')}
                className={`border-b-2 px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  draftTab === 'draft'
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Draft Aktif ({formatAngka(activeDrafts.length)})
              </button>
              <button
                type="button"
                onClick={() => setDraftTab('selesai')}
                className={`border-b-2 px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  draftTab === 'selesai'
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Masuk Stok ({formatAngka(completedDrafts.length)})
              </button>
            </div>
          </div>

          {visibleDrafts.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-slate-500">
              {draftTab === 'draft'
                ? 'Tidak ada draft daftar belanja yang menunggu barang masuk.'
                : 'Belum ada riwayat daftar belanja yang sudah masuk ke stok.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleDrafts.map((draft) => {
                const isDone = draft.status === 'selesai';
                return (
                  <div
                    key={draft.id}
                    className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <p className="text-sm font-semibold text-slate-900">
                          {draft.catatan || 'Belanja Grosir / Supplier'}
                        </p>
                        <span
                          className={`text-xs font-medium ${
                            isDone ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {isDone ? 'Masuk ke Stok' : 'Menunggu Barang Masuk'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {formatTanggalJam(draft.createdAtIso)}
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono text-slate-700 tabular-nums">
                          {formatAngka(draft.itemCount)} barang
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono text-slate-700 tabular-nums">
                          {formatAngka(draft.totalBungkus)} bungkus
                        </span>
                        <span aria-hidden="true"> · </span>
                        Modal:{' '}
                        <span className="font-mono font-medium text-slate-800 tabular-nums">
                          {formatRupiah(draft.totalBelanjaModal)}
                        </span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {isDone ? (
                        <button
                          type="button"
                          onClick={() => setActiveDraftId(draft.id)}
                          className="inline-flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                        >
                          Lihat Detail
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveDraftId(draft.id)}
                          className="inline-flex min-h-[36px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                        >
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Teruskan ke Data Barang</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <section
        aria-labelledby="daftar-barang-heading"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex flex-col gap-4 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="daftar-barang-heading" className="text-base font-semibold text-slate-900">
              Daftar Barang
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {hasActiveFilter
                ? `Menampilkan ${filteredItems.length} dari ${items.length} barang${
                    selectedTagLabel ? ` · Tag: ${selectedTagLabel}` : ''
                  }`
                : `Total ${items.length} jenis barang tersimpan`}
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => setIsJejakWacOpen(true)}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Jejak WAC ({formatAngka(wacLogs.length)})</span>
            </button>

            <div className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Cari nama atau tag barang..."
                aria-label="Cari berdasarkan nama atau tag barang"
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white py-2 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Hapus pencarian"
                  className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-emerald-600"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        {items.length > 0 && tagSummary.tags.length > 0 && (
          <div
            aria-label="Filter berdasarkan tag barang"
            className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-5 py-3"
          >
            <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500">
              <Tag className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Filter Tag:</span>
            </span>

            <button
              type="button"
              onClick={() => setSelectedTag('')}
              aria-pressed={!selectedTag}
              className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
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

            {tagSummary.tags.map((tag) => {
              const isActive = selectedTag === tag.key;
              return (
                <button
                  key={tag.key}
                  type="button"
                  onClick={() => setSelectedTag(isActive ? '' : tag.key)}
                  aria-pressed={isActive}
                  className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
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

            {tagSummary.untaggedCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSelectedTag(selectedTag === UNTAGGED_FILTER ? '' : UNTAGGED_FILTER)
                }
                aria-pressed={selectedTag === UNTAGGED_FILTER}
                className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  selectedTag === UNTAGGED_FILTER
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span>Tanpa Tag</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    selectedTag === UNTAGGED_FILTER ? 'text-emerald-100' : 'text-slate-400'
                  }`}
                >
                  {formatAngka(tagSummary.untaggedCount)}
                </span>
              </button>
            )}
          </div>
        )}

        {items.length > 0 && (
          <div
            className={`flex flex-col gap-2.5 border-b border-slate-200 px-5 py-3 sm:flex-row sm:items-center sm:justify-between ${
              selectedItems.length > 0 ? 'bg-emerald-50/50' : 'bg-slate-50/50'
            }`}
          >
            <p className="text-xs text-slate-600">
              {selectedItems.length > 0 ? (
                <>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                    {formatAngka(selectedItems.length)}
                  </span>{' '}
                  barang dipilih untuk disusun ke daftar belanja grosir / supplier.
                </>
              ) : (
                'Centang lebih dari satu barang pada tabel untuk menyusun daftar belanja ke grosir / supplier.'
              )}
            </p>

            {selectedItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="inline-flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                >
                  Bersihkan Pilihan
                </button>
                <button
                  type="button"
                  onClick={() => setIsBelanjaModalOpen(true)}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                >
                  <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Buat Daftar Belanja ({formatAngka(selectedItems.length)})</span>
                </button>
              </div>
            )}
          </div>
        )}

        {items.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">Belum ada data barang</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              Mulai catat barang toko Anda dengan menekan tombol Tambah Barang di bawah ini.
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
        ) : filteredItems.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">Barang tidak ditemukan</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              {normalizedQuery && selectedTagLabel
                ? `Tidak ada barang dengan tag "${selectedTagLabel}" yang cocok dengan "${searchQuery.trim()}".`
                : selectedTagLabel
                  ? `Tidak ada barang yang memiliki tag "${selectedTagLabel}".`
                  : `Tidak ada barang yang cocok dengan "${searchQuery.trim()}".`}
            </p>
            <div className="mt-5">
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setSelectedTag('');
                }}
                className="inline-flex min-h-[40px] items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                Reset Filter & Pencarian
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1020px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th scope="col" className="w-12 px-4 py-3 text-center">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={handleToggleSelectAllFiltered}
                      aria-label="Pilih semua barang yang ditampilkan"
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                    />
                  </th>
                  <th scope="col" className="w-12 px-3 py-3">
                    No.
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Nama Barang
                  </th>
                  <th
                    scope="col"
                    title="WAC / HPP Modal (Protected)"
                    className="px-4 py-3 text-right"
                  >
                    <span className="inline-flex items-center justify-end gap-1">
                      <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      <span>HPP Modal (WAC)</span>
                    </span>
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Harga Jual
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Stok
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Selisih Harga
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Keterangan
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((item, index) => {
                  const selisih = hitungSelisihHarga(item.hargaJual, item.hargaModal);
                  const isSelected = selectedIdSet.has(item.id);

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-emerald-50/40 hover:bg-emerald-50/70'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleItem(item.id)}
                          aria-label={`Pilih ${item.nama} untuk daftar belanja`}
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                        />
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-slate-500 tabular-nums">
                        {index + 1}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{item.nama}</div>
                        {item.tags.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.tags.map((tag) => {
                              const tagKey = tag.toLowerCase();
                              const isTagActive = selectedTag === tagKey;
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() =>
                                    setSelectedTag(isTagActive ? '' : tagKey)
                                  }
                                  title={
                                    isTagActive
                                      ? `Hapus filter tag ${tag}`
                                      : `Filter berdasarkan tag ${tag}`
                                  }
                                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                                    isTagActive
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
                                  }`}
                                >
                                  {tag}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {formatRupiah(item.hargaModal)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {formatRupiah(item.hargaJual)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums">
                        {formatAngka(item.stok)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-medium tabular-nums ${
                          selisih > 0
                            ? 'text-emerald-700'
                            : selisih < 0
                              ? 'text-red-600'
                              : 'text-slate-600'
                        }`}
                      >
                        {formatRupiah(selisih)}
                      </td>
                      <td
                        className="max-w-[220px] truncate px-4 py-3 text-slate-600"
                        title={item.keterangan || undefined}
                      >
                        {item.keterangan ? item.keterangan : '—'}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenKoreksiHpp(item)}
                            aria-label={`Koreksi HPP Resmi ${item.nama}`}
                            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Koreksi HPP</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenEditModal(item)}
                            aria-label={`Edit ${item.nama}`}
                            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDelete(item)}
                            aria-label={`Hapus ${item.nama}`}
                            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <BelanjaGrosirModal
          isOpen={isBelanjaModalOpen}
          selectedItems={selectedItems}
          isSavingDraft={isSubmitting}
          onClose={() => setIsBelanjaModalOpen(false)}
          onRemoveItem={handleRemoveFromBelanja}
          onSaveDraft={handleSaveDraftFromModal}
        />

        <DraftBelanjaModal
          draft={activeDraft}
          uid={uid}
          catalogItems={items}
          isSubmitting={isSubmitting}
          onClose={() => setActiveDraftId(null)}
          onRemoveItem={onRemoveDraftItem}
          onSaveEdits={onUpdateDraftBelanja}
          onApproveToStock={onApproveDraftBelanja}
          onDeleteDraft={onDeleteDraftBelanja}
        />

        <JejakWacModal
          isOpen={isJejakWacOpen}
          logs={wacLogs}
          onClose={() => setIsJejakWacOpen(false)}
        />
      </section>
    </div>
  );
}
