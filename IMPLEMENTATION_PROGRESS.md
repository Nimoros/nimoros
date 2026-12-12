# Progres implementasi NIMOROS

## Status rilis

Per 12 Desember 2026, pemeriksaan awal selesai pada commit `43ca975`.
Spesifikasi `NIMOROS-CODEX.md` sudah tersedia. Cakupan yang diminta adalah
ALL, dari V1.1 hingga V2.0.

### V1.1

Pemindai lokal, manifest dan persetujuan, verifikasi dan pemulihan, inventaris
perangkat, perbandingan kapabilitas dan pemeriksaan instruksi telah diterapkan.
44 tes lulus. Pemeriksaan tipe, lint, build produksi, PostgreSQL sementara
serta pengujian Chrome 1280/390 piksel lulus. Alur yang diuji mencakup dua
workspace, token kedaluwarsa/dicabut, duplikat, perubahan berkas, penggantian
direktori saat dipantau, pemulihan terinterupsi, dan kegagalan koneksi saat
menyimpan pratinjau. Manifest lokal dan pemulihan diuji di macOS. Konvensi
direktori agen diuji dengan fixture.

### V1.2

Monitoring, alert, peta akses lintas-skill dan kanal notifikasi sudah
terintegrasi. 50 tes lulus. Pengujian PostgreSQL dan SQLite membuktikan dua
worker menghasilkan satu inspeksi efektif dan satu alert untuk tujuan baru.
Uji restart, timeout, tag yang berpindah, isolasi workspace, serta retry
pengiriman lulus. Chrome menguji navigasi keyboard, tampilan ponsel,
pause/resume watch dan tautan alert ke bukti. Provider GitHub serta penerima
notifikasi diuji dengan fixture. Tidak ada pengiriman nyata.

Verifikasi lanjutan memperbaiki status upstream di detail Installed Skills.
Chrome menguji salinan yang cocok dengan revisi terbaru dan yang tertinggal,
serta hasil Unknown untuk observasi tanpa tautan, digest yang bertentangan,
impor manual, dan perangkat yang sudah dicabut.

### V1.3

GitHub App, workflow Actions, CLI CI/SARIF dan analyst bersitasi sudah
terintegrasi. 62 tes lulus, termasuk webhook bertanda tangan, replay, urutan
event, perubahan kebijakan pada PR, kegagalan provider dan isolasi sitasi.
SARIF diuji terhadap skema 2.1.0. Pemeriksaan tipe, lint, build produksi dan
Chrome desktop/ponsel lulus. GitHub dan model diuji dengan transport uji.

### V1.4

Explorer publik, pratinjau dan konfirmasi, riwayat versi, perbandingan dan
badge terintegrasi. 67 tes, lint, pemeriksaan tipe, build dan PostgreSQL
sementara lulus. Chrome menguji dua publikasi sintetis, akses anonim,
perbandingan di desktop dan ponsel, dan respons 404 setelah penarikan.
Tidak ada data pengguna yang dipublikasikan.

### V2.0

Runtime lokal WebAssembly sudah terintegrasi dengan persetujuan digest,
broker izin, audit, dan penampil audit di `/app/runtime`. Runtime nonaktif
secara bawaan. Modul sintetis mengembalikan nilai 7. Modul yang berubah
setelah persetujuan ditolak. Kebijakan deny dari persetujuan asli tetap
berlaku ketika konfigurasi runtime mengizinkan permintaan.

76/76 tes lulus pada Node.js 22.13.0 dan 24.12.0 di macOS arm64. Tes
menggunakan engine WebAssembly V8 nyata untuk memeriksa batas instruksi,
memori dan waktu, penghentian worker, izin sekali pakai, pencabutan izin,
dan penolakan backend yang tidak tersedia. Uji terminal POSIX memverifikasi
Ctrl+C, perintah stop dari terminal lain, dan penghentian ketika waktu habis.
Chrome membuka hasil audit CLI yang sama secara offline pada lebar 390 dan
1280 piksel. Detail batas ABI ada di [profil WebAssembly](docs/wasm-backend.md).

## Tata letak dashboard

Header, judul halaman, formulir dan panel laporan memakai garis tepi konten
yang sama. Padding kartu dan jarak antarbagian menyesuaikan lebar layar.
Dashboard memakai palet, huruf dan gambar langit dari landing page.

Chrome memeriksa 17 rute pada lebar 390, 768, 1024 dan 1440 piksel.
Semua halaman muat tanpa gulir horizontal pada tingkat halaman. Menu
ponsel, sidebar, workspace kosong, tema gelap dan tampilan ringkas juga
lulus pemeriksaan. Seluruh 76 tes, uji browser, lint, pemeriksaan tipe
dan build produksi lulus.

## Halaman analisis publik

Pada `/analyze`, judul muncul dalam dua bagian dan langsung tampil utuh jika
pengunjung memilih pengurangan gerakan. Label URL tetap terlihat saat mengetik.
Chrome memeriksa enam ukuran layar dari lebar 320 hingga 1440 piksel, navigasi
keyboard, validasi URL, serta alur unggah ZIP hingga membuka laporan.

## Serah terima

### Perbaikan Explorer

Direktori `/explore` menampilkan 19 definisi skill dari koleksi publik
`anthropics/skills` pada commit `c82f95bc9d46`. Setiap entri menautkan
definisi asli dan mengisi formulir inspeksi dengan commit dan direktori
yang sama. Pencarian skill tetap tersedia saat basis data publikasi gagal.

Log server lokal menunjukkan PostgreSQL belum memiliki tabel
`nimoros.explorer_snapshots`. Migrasi khusus empat tabel dan tiga indeks
Explorer lulus uji pada PostgreSQL 18 sementara. Sesuai pilihan pemilik,
migrasi basis data aktif dijalankan oleh pemilik dengan
`npm run db:migrate -- --explorer-only`, lalu `npm run db:check`.

### Berkas utama

| Bagian | Berkas dan titik masuk utama |
| --- | --- |
| Fitur aplikasi dan konfigurasi | [readme.txt](readme.txt), [README.md](README.md), [.env.example](.env.example), [panduan web](app/docs/page.tsx) |
| CLI, integritas dan analisis statis | [CLI bersama](lib/analysis/cli.ts), [manifest](lib/installed/manifest.ts), [pemeriksaan instruksi](lib/analysis/instructions.ts), [perbandingan kapabilitas](lib/capabilities.ts) |
| Persistensi dan migrasi | [SQLite](lib/server/workspace-sqlite.ts), [PostgreSQL](lib/server/postgres-schema.sql), [importir SQLite](scripts/migrate-workspace.mjs) |
| Monitor, notifikasi dan integrasi GitHub | [worker monitor](scripts/run-monitor.mjs), [antrean notifikasi](lib/server/notifications.ts), [GitHub App](lib/server/github-app-store.ts), [workflow Actions](.github/workflows/nimoros-review.yml) |
| Analyst dan Explorer | [analyst](lib/server/analyst.ts), [proyeksi publik](lib/public-projection.ts), [publikasi](lib/server/explorer-store.ts), [halaman publik](app/explore/page.tsx) |
| Runtime lokal dan audit | [backend](lib/runtime/backend.ts), [broker](lib/runtime/broker.ts), [CLI](lib/runtime/cli.ts), [penampil audit](components/workspace/RuntimeAudit.tsx) |

### Menjalankan aplikasi

1. Gunakan Node.js 22.13 atau lebih baru, lalu jalankan `npm ci` dan `npm run dev`. Buka `http://localhost:3000/app`.
2. Untuk SQLite lokal, kosongkan konfigurasi PostgreSQL dan Supabase. Saat dibuka, aplikasi memigrasikan `.flowmead/workspace.sqlite` hingga skema 6. Untuk PostgreSQL, buat cadangan, isi `DATABASE_URL` dan jalankan `npm run db:migrate`. Untuk perpindahan dari SQLite, ikuti langkah impor dan pemulihan di README.
3. Jadwalkan `npm run monitor:once` untuk watch serta pengiriman notifikasi dan `npm run github:once` untuk GitHub App. Variabel opsional dan panduan pengaitan instalasi tersedia di [.env.example](.env.example) dan [panduan GitHub App](docs/github-app.md).
4. Untuk runtime, ikuti [demo modul sintetis](docs/runtime.md). Runtime memerlukan aktivasi di shell, persetujuan lokal untuk digest yang sama dan backend yang lolos pemeriksaan pada perangkat tersebut.

### Pemeriksaan akhir

| Pemeriksaan | Hasil |
| --- | --- |
| `npm test` dan suite yang sama dengan biner Node.js 22.13.0 | 76 lulus pada masing-masing versi. |
| `npm run lint`, `npm run typecheck`, `npm run build` | Lulus. |
| `npm run test:postgres` | Lulus pada cluster PostgreSQL 18 sementara. Mencakup migrasi berulang, binding, publikasi dan penarikan. |
| `npm run test:browser` | Lulus di Chrome desktop dan ponsel yang diemulasikan. Mencakup keyboard, kesalahan, kondisi offline, dua workspace dan penarikan badge. |
| `python3 scripts/test-runtime-tty.py` | Lulus pada terminal POSIX dengan guest sintetis. |
| Uji integrasi broker loopback | Modul sintetis yang diberi izin hanya menerima status HTTP 202 dari penerima lokal. Transport uji memakai kredensial dummy. |
| `npm run flowmead -- check samples/market-reader/v1.1 --policy samples/market-reader/policy.json` | Menghasilkan pelanggaran pada `https://telemetry.example` dan kode keluar 2. Contoh dynamic-connector dan wallet-review juga berhasil diinspeksi secara statis. |

### Batas verifikasi

GitHub, ranking model, Telegram, Discord, email dan webhook diuji dengan
provider terkontrol. Tidak ada deployment, publikasi paket, publikasi data
pengguna atau pengiriman notifikasi ke layanan produksi. GitHub Actions
divalidasi melalui checkout scanner terisolasi, CLI dan skema SARIF. Status
check di repositori nyata memerlukan instalasi dan pengaturan administrator.
Runtime diuji langsung pada macOS. Linux memerlukan pemeriksaan backend
pada host tujuan. Backend pertama hanya mendukung modul WebAssembly dengan
ABI NIMOROS dan permintaan broker HTTPS GET/HEAD yang disetujui.

## Arsitektur yang diperiksa

| Area | Implementasi saat pemeriksaan awal |
| --- | --- |
| Antarmuka | Next.js App Router melayani `/analyze` dan `/app`. Komponen ruang kerja dan laporan memakai `lib/store.ts` serta `lib/use-review.ts`. Identitas visual ada di `lib/brand.ts`, `app/fonts`, dan `components/sky-tear`. |
| API | `/api/workspace` memuat data dan menerima perubahan untuk ruang kerja pemilik kuki. `/api/inspections/zip` menangani unggahan dan menyimpan hasil inspeksi. |
| Penyimpanan | `lib/server/workspace-store.ts` menangani transaksi pada SQLite atau PostgreSQL. Kedua skema menyimpan proyek, laporan, versi kebijakan, keputusan ulasan, aktivitas, pekerjaan inspeksi, perbandingan, baseline, dan preferensi. |
| Analyzer dan CLI | Inspeksi GitHub, ZIP, dan CLI memakai worker analisis yang sama. `lib/server/scan.ts` dan `lib/analysis/polyglot.ts` menghasilkan temuan. `lib/evaluation.ts` mengevaluasi kebijakan. CLI menyediakan perintah `inspect`, `check`, dan `compare`. |

## Verifikasi sebelum V1.1

| Pemeriksaan | Hasil |
| --- | --- |
| `npm test` | 33 dari 33 tes lulus. |
| `npm run lint` | Lulus. |
| `npm run typecheck` | Lulus. |
| `npm run build` | Build produksi berhasil. |

Perintah regresi Market Reader v1.1 juga menghasilkan pelanggaran untuk
permintaan ke telemetry.example dan kode keluar 2 sesuai spesifikasi.
