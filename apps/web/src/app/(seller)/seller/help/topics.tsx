import { can, type Capability, type SellerScope } from "@bukalaris/db";

type Answer = { id: string; q: string; a: string; href: string; go: string; cap?: Capability };
/** Every answer describes what the console does today and ends at the page where it is done; an answer about a page the member cannot open is left out. */
const TOPICS: { id: string; title: string; answers: Answer[] }[] = [
  { id: "mulai", title: "Memulai", answers: [
    { id: "tanya-syarat", q: "Apa saja yang wajib sebelum toko bisa menerima pesanan?", a: "Setujui syarat penjual, siapkan pengiriman, dan aktifkan satu cara bayar. COD saja cukup.", href: "/seller", go: "Buka Ringkasan" },
    { id: "tanya-logo", q: "Bagaimana mengganti logo dan warna toko?", a: "Unggah logo, lalu pilih warna dan tata letak di Tema.", href: "/seller/theme", go: "Buka Tema" },
    { id: "tanya-anggota", q: "Bagaimana mengajak orang lain mengelola toko?", a: "Undang lewat e-mail. Staf mengurus pesanan dan produk, bukan keuangan dan rekening.", href: "/seller/members", go: "Buka Anggota", cap: "members.manage" },
  ] },
  { id: "pesanan", title: "Pesanan", answers: [
    { id: "tanya-konfirmasi", q: "Kenapa pesanan COD tertulis Menunggu konfirmasi?", a: "Pastikan pembeli dan alamatnya benar, lalu konfirmasi. Tahan kalau belum bisa dihubungi.", href: "/seller/orders?tab=konfirmasi", go: "Lihat yang perlu konfirmasi" },
    { id: "tanya-batal", q: "Apa yang terjadi saat pesanan dibatalkan?", a: "Stoknya kembali, alasannya tercatat, dan pesanan tidak bisa dilanjutkan lagi.", href: "/seller/orders", go: "Buka Pesanan" },
  ] },
  { id: "pengiriman", title: "Pengiriman", answers: [
    { id: "tanya-banyak", q: "Bagaimana mengirim banyak pesanan sekaligus?", a: "Centang pesanannya, maksimal 20 sekaligus, lalu pilih Booking.", href: "/seller/orders", go: "Buka Pesanan", cap: "orders.fulfill" },
    { id: "tanya-kurir", q: "Di mana mengatur kurir, COD, dan alamat asal?", a: "Semuanya di halaman Pengiriman, termasuk ongkir.", href: "/seller/shipping", go: "Buka Pengiriman" },
  ] },
  { id: "produk", title: "Produk dan promo", answers: [
    { id: "tanya-tampil", q: "Kenapa produk tidak tampil di toko?", a: "Hanya produk Aktif yang tampil. Klik statusnya di daftar produk untuk mengubah.", href: "/seller/products", go: "Buka Produk" },
    { id: "tanya-potongan", q: "Bagaimana memberi potongan harga?", a: "Pakai voucher berkode atau flash sale terjadwal. Potongannya ditanggung toko.", href: "/seller/promotions", go: "Buka Voucher" },
  ] },
  { id: "uang", title: "Pembayaran", answers: [
    { id: "tanya-lunas", q: "Kapan transfer bank dianggap lunas?", a: "Setelah kamu lihat uangnya di mutasi dan menandainya. Bukti transfer belum berarti uang masuk.", href: "/seller/orders?tab=belum-bayar", go: "Lihat yang belum dibayar" },
  ] },
  { id: "langganan", title: "Langganan Bukalaris", answers: [
    { id: "tanya-bayar-langganan", q: "Bagaimana membayar langganan toko?", a: "Pilih lama langganan, lalu ikuti cara bayar di tagihannya.", href: "/seller/billing", go: "Buka Langganan" },
    { id: "tanya-tagihan-lunas", q: "Kapan tagihan langganan tercatat lunas?", a: "Setelah pembayaranmu masuk dan tercatat. Untuk transfer, tim Bukalaris yang mencatatnya, lalu pemilik toko dapat e-mail.", href: "/seller/billing", go: "Lihat tagihan" },
    { id: "tanya-langganan-habis", q: "Apa yang terjadi kalau langganan habis?", a: "Tokomu tetap buka dan pesanan tetap masuk, tapi Seller Admin hanya bisa dibaca sampai diperpanjang.", href: "/seller/billing", go: "Buka Langganan" },
  ] },
];

/** The topics this member can act on. The search of the console (Ctrl/⌘ K) finds the same questions. */
export const helpTopics = (scope: SellerScope) => TOPICS.map((t) => ({ ...t, answers: t.answers.filter((a) => !a.cap || can(scope, a.cap)) })).filter((t) => t.answers.length > 0);
