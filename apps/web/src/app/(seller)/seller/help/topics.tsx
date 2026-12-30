import { can, type Capability, type SellerScope } from "@bukalaris/db";

type Answer = { id: string; q: string; a: string; href: string; go: string; cap?: Capability };
/** Every answer describes what the console does today and ends at the page where it is done; an answer about a page the member cannot open is left out. */
const TOPICS: { id: string; title: string; answers: Answer[] }[] = [
  { id: "mulai", title: "Memulai", answers: [
    { id: "tanya-syarat", q: "Apa saja yang wajib sebelum toko bisa menerima pesanan?", a: "Setujui syarat penjual, siapkan pengiriman, dan aktifkan satu cara bayar. COD saja cukup.", href: "/seller", go: "Buka Ringkasan" },
    { id: "tanya-logo", q: "Bagaimana mengganti logo dan warna toko?", a: "Unggah logo dan pilih warna di Atur tema, lalu simpan.", href: "/seller/theme/atur#accent", go: "Buka Atur tema" },
    { id: "tanya-tema", q: "Apa yang berubah saat tema toko diganti?", a: "Hanya tampilannya. Produk, harga, warna, dan logo tetap, dan pengaturan tema lama tersimpan kalau mau kembali.", href: "/seller/theme", go: "Buka Pilih tema" },
    { id: "tanya-anggota", q: "Bagaimana mengajak orang lain mengelola toko?", a: "Undang lewat email. Staf mengurus pesanan, produk, dan halaman toko, dan bisa melihat angka penjualan serta nomor HP pelanggan. Keuangan dan rekening hanya untuk pemilik. Email pesanan baru juga sampai ke staf; email lain hanya ke pemilik.", href: "/seller/members", go: "Buka Anggota", cap: "members.manage" },
    { id: "tanya-hp-hilang", q: "HP untuk verifikasi dua langkah hilang, bagaimana masuk?", a: "Masuk dengan satu kode cadangan. Lalu di Keamanan akun, nonaktifkan verifikasinya dengan kode cadangan lain dan aktifkan lagi di HP baru. Kode cadangan juga hilang? Hubungi Bukalaris. Mengganti kata sandi tidak mematikan verifikasi.", href: "/account/security", go: "Buka Keamanan akun" },
  ] },
  { id: "pesanan", title: "Pesanan", answers: [
    { id: "tanya-konfirmasi", q: "Kenapa pesanan COD tertulis Menunggu konfirmasi?", a: "Pastikan pembeli dan alamatnya benar, lalu konfirmasi. Tahan kalau belum bisa dihubungi.", href: "/seller/orders?tab=konfirmasi", go: "Lihat yang perlu konfirmasi" },
    { id: "tanya-batal", q: "Apa yang terjadi saat pesanan dibatalkan?", a: "Stoknya kembali, alasannya tercatat, dan pesanan tidak bisa dilanjutkan lagi. Kalau cuma mau mengganti barang, alamat, atau kurir, pilih Ubah pesanan di menu Lainnya.", href: "/seller/orders", go: "Buka Pesanan" },
  ] },
  { id: "pengiriman", title: "Pengiriman", answers: [
    { id: "tanya-banyak", q: "Bagaimana mengirim banyak pesanan sekaligus?", a: "Centang pesanannya, maksimal 20 sekaligus, lalu pilih Booking.", href: "/seller/orders", go: "Buka Pesanan", cap: "orders.fulfill" },
    { id: "tanya-kurir", q: "Di mana mengatur kurir, COD, dan alamat asal?", a: "Semuanya di halaman Pengiriman, termasuk ongkir.", href: "/seller/shipping", go: "Buka Pengiriman" },
    { id: "tanya-kunci-mengantar", q: "Bagaimana menghubungkan akun Mengantar?", a: "Aktifkan verifikasi dua langkah, lalu simpan kunci API akun Mengantar-mu. Pakai akun baru khusus toko ini; akun yang sudah berisi pesanan lain ditolak.", href: "/seller/payments#mengantar", go: "Buka Akun Mengantar", cap: "integrations.manage" },
    { id: "tanya-webhook", q: "Apakah webhook Mengantar wajib dipasang?", a: "Tidak, status paket tetap diperbarui berkala. Supaya lebih cepat, pasang alamat webhook toko di Mengantar, lalu simpan Webhook Secret-nya di sini.", href: "/seller/shipping/account#webhook", go: "Buka webhook Mengantar", cap: "integrations.manage" },
    { id: "tanya-paket-asing", q: "Kenapa ada paket yang tidak dibuat lewat Bukalaris?", a: "Paket itu dibuat langsung di akun Mengantar-mu, jadi tidak masuk ke pesanan mana pun. Periksa di Mengantar, lalu beri catatan dan tandai sudah ditangani.", href: "/seller/shipping/account#sync", go: "Buka Sinkronisasi paket", cap: "shipping.manage" },
    { id: "tanya-booking-gagal", q: "Booking gagal, apa yang harus dilakukan?", a: "Buka pesanannya dan baca alasannya. Setelah diperbaiki, pilih Coba lagi, atau kirim dengan resimu sendiri.", href: "/seller/orders/ship?state=problem", go: "Lihat yang perlu perhatian", cap: "orders.fulfill" },
    { id: "tanya-booking-belum-pasti", q: "Kenapa hasil booking belum pasti dan tidak bisa diulang?", a: "Mengantar tidak menjawab dengan jelas, jadi ordernya mungkin sudah terbit. Cek daftar order di akun Mengantar: kalau ada, tautkan ID-nya di pesanan; kalau tidak ada, lepaskan booking. Setelah itu baru bisa diulang, supaya tidak terbit dua order.", href: "/seller/orders/ship?state=problem", go: "Lihat yang perlu perhatian", cap: "orders.fulfill" },
    { id: "tanya-gagal-antar", q: "Paket gagal diantar, apa yang bisa dilakukan?", a: "Hubungi pembeli, karena kurir bisa mencoba lagi. Tiket dan bukti antar dari kurir bisa dibaca di halaman pesanannya.", href: "/seller/orders/ship?state=problem", go: "Lihat yang perlu perhatian", cap: "orders.fulfill" },
    { id: "tanya-ganti-barang", q: "Barang rusak atau salah kirim, bagaimana mengirim penggantinya?", a: "Buat paketnya langsung di akun kurirmu, tulis resinya di Catatan toko pada pesanan asal, lalu kurangi stoknya sendiri di halaman produk.", href: "/seller/orders?tab=selesai", go: "Cari pesanan asalnya", cap: "orders.fulfill" },
    { id: "tanya-retur", q: "Bagaimana mencatat barang yang diretur?", a: "Setelah paket tercatat kembali ke toko, buka pesanannya dan isi berapa yang layak jual. Hanya jumlah itu yang kembali ke stok.", href: "/seller/orders/returns?tab=returned", go: "Lihat yang diretur", cap: "inventory.write" },
  ] },
  { id: "produk", title: "Produk dan promo", answers: [
    { id: "tanya-tampil", q: "Kenapa produk tidak tampil di toko?", a: "Hanya produk Aktif yang tampil. Klik statusnya di daftar produk untuk mengubah.", href: "/seller/products", go: "Buka Produk" },
    { id: "tanya-potongan", q: "Bagaimana memberi potongan harga?", a: "Pakai voucher berkode atau flash sale terjadwal. Potongannya ditanggung toko.", href: "/seller/promotions", go: "Buka Voucher" },
  ] },
  { id: "iklan", title: "Iklan", answers: [
    { id: "tanya-pixel", q: "Bagaimana memasang pixel iklan?", a: "Hubungkan platformnya, isi ID pixel, lalu aktifkan pengiriman event. Untuk Meta dan TikTok isi juga access token; tanpa itu pembelian lewat transfer tidak terkirim.", href: "/seller/marketing", go: "Buka Pemasaran", cap: "marketing.manage" },
    { id: "tanya-landing", q: "Bagaimana membuat landing page untuk iklan?", a: "Buat halaman dari produk, terbitkan, lalu salin link di bagian atasnya. Pixel toko ikut terpasang. Alamatnya tidak bisa diubah selama terbit; untuk alamat lain, pakai Duplikat.", href: "/seller/landing-pages", go: "Buka Landing page", cap: "catalog.write" },
  ] },
  { id: "uang", title: "Pembayaran", answers: [
    { id: "tanya-lunas", q: "Kapan transfer bank dianggap lunas?", a: "Setelah kamu lihat uangnya di mutasi dan menandainya. Bukti transfer belum berarti uang masuk.", href: "/seller/orders?tab=belum-bayar", go: "Lihat yang belum dibayar" },
  ] },
  { id: "langganan", title: "Langganan Bukalaris", answers: [
    { id: "tanya-bayar-langganan", q: "Bagaimana membayar langganan toko?", a: "Pilih lama langganan, lalu ikuti cara bayar di tagihannya.", href: "/seller/billing", go: "Buka Langganan" },
    { id: "tanya-tagihan-lunas", q: "Kapan tagihan langganan tercatat lunas?", a: "Setelah pembayaranmu masuk dan tercatat. Untuk transfer, tim Bukalaris yang mencatatnya, lalu pemilik toko dapat email.", href: "/seller/billing", go: "Lihat tagihan" },
    { id: "tanya-langganan-habis", q: "Apa yang terjadi kalau langganan habis?", a: "Tokomu tetap buka dan pesanan tetap masuk, tapi Seller Admin hanya bisa dibaca sampai diperpanjang.", href: "/seller/billing", go: "Buka Langganan" },
  ] },
];

/** The topics this member can act on. The search of the console (Ctrl/⌘ K) finds the same questions. */
export const helpTopics = (scope: SellerScope) => TOPICS.map((t) => ({ ...t, answers: t.answers.filter((a) => !a.cap || can(scope, a.cap)) })).filter((t) => t.answers.length > 0);
