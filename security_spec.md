# Security Specification: Stok Barang Toko

## 1. Data Invariants
1. Every `Barang` document belongs strictly to one authenticated, email-verified user (`ownerId == request.auth.uid`).
2. `Barang` document IDs and `ownerId`/`barangId` references must match `^[a-zA-Z0-9_-]+$` and `size() <= 128`.
3. `Barang.stok` is always an integer `>= 0`; `hargaModal` and `hargaJual` are finite numbers `>= 0`.
4. `Barang.createdAt` and `ownerId` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. Every `Penjualan` document belongs strictly to `request.auth.uid` and must reference an existing `Barang` document owned by `request.auth.uid`.
6. `Penjualan` records are immutable (updates forbidden; only create or delete/cancel by owner).
7. `allow list` queries strictly evaluate `resource.data.ownerId == request.auth.uid` so unauthorized users cannot scrape data.
8. Every `DraftBelanja` belongs strictly to `request.auth.uid` and can only transition once from `'draft'` to `'selesai'` (Terminal State Locking).
9. Every `DraftBelanjaItem` belongs to a parent `DraftBelanja` owned by `request.auth.uid` (verified via Master Gate `get`/`getAfter`), enforces `totalBungkus == qty` for `'bungkus'`, `totalBungkus == qty * 10` for `'slop'`, and gram conversion (`totalBungkus ≈ qty * 1000`) for `'kg'`, and cannot be updated or individually deleted once the parent draft reaches `'selesai'`.
10. `Barang.hargaModal` is protected from casual form edits; it can only change via restock (`stok + hargaModal`) or official HPP correction (`Koreksi HPP Resmi`), accompanied by an immutable `JejakWac` audit entry.
11. `JejakWac` documents are strictly append-only (`allow update: if false; allow delete: if false;`) and must reference a valid `Barang` owned by `request.auth.uid`.
12. `Barang.tags` (up to 10 tags, max 30 chars each) and `#timbang:{"u":"kg"}` mode markers are serialized within `Barang.keterangan` (<= 500 chars total) to remain compatible with the existing 8-field `Barang` Firestore schema.
13. `Karyawan` (`emp-*`), `Penggajian` (`pay-*`), `BonusKategori` (`bcat-*`), and multi-category bonus overflow (`pext-*`) records are persisted under `draftBelanja` (`status: 'draft'`) owned by `request.auth.uid`, with compact JSON metadata `<= 200` chars in `catatan` and validated numeric bounds matching `isValidDraftBelanja`.
14. Every `SusutStok` document belongs strictly to `request.auth.uid`, must reference an existing `Barang` owned by `request.auth.uid`, enforces integer `beratGram >= 1 && <= 100000000` and `jenisSusut in ['ikan_mati', 'susut_timbang', 'rusak']`, and is immutable (`allow update: if false;`).
15. Every `StokOpname` and `StokOpnameItem` document belongs strictly to `request.auth.uid` and is append-only (`allow update: if false; allow delete: if false;`). `StokOpnameItem` must reference an existing parent `StokOpname` and an existing `Barang` owned by `request.auth.uid`, with exact `opnameId` binding and strict integer/enum validation.

## 2. Adversarial Payloads (Dirty Dozen)
1. Unauthenticated read/write on `/barang/{id}` -> `PERMISSION_DENIED`
2. Unverified email (`email_verified: false`) creating `/barang/{id}` -> `PERMISSION_DENIED`
3. Spoofed `ownerId` (`ownerId != request.auth.uid`) on create -> `PERMISSION_DENIED`
4. Shadow field (`isAdmin: true`) injected on `Barang`, `DraftBelanja`, `JejakWac`, `SusutStok`, or `StokOpname` create -> `PERMISSION_DENIED`
5. Shadow field (`extra: "hack"`) injected on `Barang` or `DraftBelanja` update -> `PERMISSION_DENIED`
6. Negative `stok: -1` or float `stok: 1.5` -> `PERMISSION_DENIED`
7. Negative `hargaModal: -500` or `hargaJual: -100` -> `PERMISSION_DENIED`
8. Oversized `nama` (> 120 chars) or oversized document ID (> 128 chars / invalid chars) -> `PERMISSION_DENIED`
9. Client-forged `createdAt`, `updatedAt`, or `approvedAt` not matching `request.time` -> `PERMISSION_DENIED`
10. Cross-user `ownerId` mutation on `Barang` or `DraftBelanja` update -> `PERMISSION_DENIED`
11. Orphan `Penjualan`, `DraftBelanjaItem`, `JejakWac`, `SusutStok`, or `StokOpnameItem` creation referencing a nonexistent or another user's parent document -> `PERMISSION_DENIED`
12. Terminal state tampering: updating a `'selesai'` `DraftBelanja` or its `DraftBelanjaItem`s, or creating a `'selesai'` draft directly -> `PERMISSION_DENIED`
13. Unit conversion bypass: creating a `DraftBelanjaItem` with `satuan: 'slop'`, `qty: 2`, and `totalBungkus: 2` (instead of `20`), or mismatched `kg`-to-gram conversion -> `PERMISSION_DENIED`
14. `Penjualan`, `JejakWac`, `SusutStok`, `StokOpname`, or `StokOpnameItem` update/tampering attempt -> `PERMISSION_DENIED`
15. `StokOpname` creation with `totalProdukDicek: 0` or mismatched `totalCocok + totalSelisihLebih + totalSelisihKurang != totalProdukDicek` -> `PERMISSION_DENIED`
