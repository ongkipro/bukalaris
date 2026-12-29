import { LegalList, LegalPage, LegalRows, LegalSection, type LegalTocItem } from "@/components/legal-shell";
import { siteMetadata } from "@/components/site/site-config";
import Link from "next/link";

export const generateMetadata = () => siteMetadata({
  path: "/kebijakan-privasi",
  title: "Kebijakan Privasi — Bukalaris",
  description: "Penjelasan transparan tentang bagaimana Bukalaris dan TEMAN mengumpulkan, memproses, menyimpan, dan melindungi data pribadi Anda.",
});

const TOC: readonly LegalTocItem[] = [
  { id: "pengelola", label: "Pengelola dan kontak privasi" },
  { id: "peran-data", label: "Peran Pengendali dan Prosesor Data" },
  { id: "data-dikumpulkan", label: "Data pribadi yang diproses" },
  { id: "dasar-tujuan", label: "Dasar dan tujuan pemrosesan" },
  { id: "kuki", label: "Kuki dan penyimpanan peramban" },
  { id: "penerima-transfer", label: "Penerima data dan transfer lintas negara" },
  { id: "retensi", label: "Masa simpan, penghapusan, dan cadangan" },
  { id: "hak-anda", label: "Hak Anda dan cara mengajukannya" },
  { id: "keamanan", label: "Keamanan dan pemberitahuan insiden" },
  { id: "anak", label: "Data pribadi anak" },
  { id: "perubahan", label: "Perubahan kebijakan" },
  { id: "kontak", label: "Hubungi kami" },
];

export default function KebijakanPrivasiPage() {
  return (
    <LegalPage
      title="Kebijakan Privasi"
      summary="Penjelasan jujur tentang data pribadi yang diproses Bukalaris, siapa yang mengendalikannya, ke mana data dikirim, berapa lama disimpan, dan bagaimana Anda menggunakan hak privasi Anda."
      toc={TOC}
    >
      <LegalSection id="pengelola" heading="1. Pengelola dan kontak privasi">
        <p>
          Kebijakan Privasi ini menjelaskan pemrosesan data pribadi pada platform <span className="font-medium">Bukalaris</span> (bukalaris.com dan toko penjual pada{" "}
          <span className="font-mono text-sm">namatoko.bukalaris.id</span>), yang dikembangkan dan dikelola oleh{" "}
          <span className="font-medium">TEMAN</span> (teman.asia) — <span className="font-medium">CV Teknologi Memakmurkan Negeri</span>, Kota Malang, Jawa Timur, Indonesia.
        </p>
        <p>
          Pertanyaan dan permintaan terkait data pribadi dapat disampaikan ke{" "}
          <a href="mailto:agent@teman.asia" className="text-primary underline underline-offset-4">
            agent@teman.asia
          </a>{" "}
          atau WhatsApp{" "}
          <a href="https://wa.me/6282136093430" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4 tabular-nums">
            0821-3609-3430
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection id="peran-data" heading="2. Peran Pengendali dan Prosesor Data Pribadi">
        <p>
          Pemrosesan data di Bukalaris memisahkan tanggung jawab antara Penjual dan TEMAN sesuai peran masing-masing:
        </p>
        <LegalList
          items={[
            <>
              <span className="font-medium">Penjual sebagai Pengendali, TEMAN sebagai Prosesor:</span> untuk data pribadi pembeli pada toko masing-masing penjual. Data ini mencakup pesanan, kontak pengiriman, keranjang tertinggal, bukti transfer bank, ulasan produk, dan catatan internal toko. TEMAN memproses data tersebut berdasarkan instruksi dan pengaturan penjual, termasuk meneruskan data pengiriman ke akun Mengantar milik penjual atau sinyal iklan ke platform iklan yang diaktifkan penjual.
            </>,
            <>
              <span className="font-medium">TEMAN sebagai Pengendali Data Pribadi:</span> untuk data akun Penjual dan staf toko, data akun dan pembayaran Afiliator, identitas pembeli di tingkat platform, catatan langganan toko, log keamanan dan audit sistem, serta pencegahan penyalahgunaan platform.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection id="data-dikumpulkan" heading="3. Data pribadi yang diproses">
        <p>Jenis data yang diproses bergantung pada peran Anda saat menggunakan Bukalaris:</p>
        <LegalRows
          rows={[
            {
              label: "Penjual dan staf toko",
              value:
                "Nama dan email akun, status verifikasi, kata sandi yang disimpan dalam bentuk hash, pengaturan autentikasi dua langkah (TOTP), serta IP dan info peramban sesi masuk. Untuk toko, kami juga menyimpan profil publik toko (nama, WhatsApp, alamat/kota/email publik bila diisi), alamat penjemputan kurir, rekening bank tujuan transfer yang didaftarkan pemilik toko, email staf yang diundang, serta kunci API dan rahasia webhook Mengantar atau token iklan yang disimpan terenkripsi. Bila pemilik toko mengisi data pajak untuk faktur pajak langganannya, kami menyimpan jenis pembeli, NIK atau NPWP, serta nama dan alamat terdaftar secara terenkripsi.",
            },
            {
              label: "Pembeli di toko penjual",
              value:
                "Nama penerima, nomor HP/WhatsApp, alamat pengiriman (untuk barang fisik), serta alamat email (wajib untuk produk digital, opsional untuk barang fisik). Kami juga memproses rincian pesanan, status pengiriman, foto bukti transfer hingga 3 gambar per kiriman (bila memilih transfer bank), ulasan produk (dapat tampil di halaman produk dengan nama singkat Anda), catatan toko terkait pesanan, serta kontak yang Anda ketik di formulir checkout sebelum pesanan selesai (keranjang tertinggal). Bila Anda memesan lewat chat, penjual dapat mengetik data yang sama ke pesanan. Bila Anda memakai voucher, kami menyimpan sidik kode dari nomor HP, bukan nomornya, untuk membatasi pemakaian voucher.",
            },
            {
              label: "Identitas pembeli tingkat platform",
              value:
                "Saat Anda memesan di toko Bukalaris tanpa perlu membuat akun terlebih dahulu, sistem mencocokkan nomor HP dan email pesanan di tingkat platform untuk mengaitkan catatan pesanan secara internal. Pencocokan ini tidak menampilkan profil atau riwayat belanja Anda kepada penjual lain dan tidak membuka akses masuk otomatis.",
            },
            {
              label: "Afiliator",
              value:
                "Nama dan email akun, nama tampilan, nomor HP/WhatsApp (juga dipakai untuk mengenali pembelian sendiri), kata sandi dalam bentuk hash, pengaturan TOTP, serta IP dan info peramban sesi masuk. Kami juga menyimpan kanal promosi dan catatan yang Anda cantumkan saat melamar ke toko, catatan klik tautan (tanpa IP atau info peramban pengunjung), riwayat komisi dan catatan pembayaran per toko, serta detail rekening bank untuk keperluan transfer komisi oleh penjual (hanya ditampilkan penuh kepada pemilik toko saat ada komisi siap dibayar).",
            },
            {
              label: "Pengunjung dan keamanan",
              value:
                "Alamat IP dan informasi peramban diproses untuk pembatasan laju (rate limit), pencegahan pesanan palsu, dan keamanan. Bila toko mengaktifkan sinyal iklan, keduanya disimpan bersama pesanan paling lama sekitar 30 hari. Penghitung kunjungan toko hanya menyimpan angka agregat harian per toko, sumber kunjungan, jenis perangkat, dan produk, tanpa ID pengunjung atau alamat IP.",
            },
          ]}
        />
      </LegalSection>

      <LegalSection id="dasar-tujuan" heading="4. Dasar pemrosesan dan tujuan penggunaan">
        <p>Kami dan penjual memproses data pribadi berdasarkan dasar yang sah sesuai peraturan pelindungan data pribadi di Indonesia:</p>
        <LegalList
          items={[
            <>
              <span className="font-medium">Pelaksanaan perjanjian dan transaksi:</span> membuat akun, memproses keranjang dan pesanan, menampilkan instruksi transfer bank, memesan pengiriman barang fisik melalui Mengantar, memberikan tautan akses produk digital, mengirim email notifikasi pesanan, serta mengelola langganan dan program afiliasi.
            </>,
            <>
              <span className="font-medium">Kewajiban hukum:</span> menyimpan catatan transaksi keuangan, faktur langganan, dan rekam jejak audit sistem sesuai ketentuan peraturan perundang-undangan.
            </>,
            <>
              <span className="font-medium">Kepentingan sah yang seimbang:</span> menjaga keamanan akun dan server, mencegah spam, kecurangan pesanan COD, atau penyalahgunaan klik afiliasi, serta menangani laporan pelanggaran.
            </>,
            <>
              <span className="font-medium">Persetujuan:</span> apabila diwajibkan hukum untuk pemrosesan tertentu atau integrasi periklanan opsional yang diaktifkan penjual pada tokonya.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection id="kuki" heading="5. Kuki dan penyimpanan peramban">
        <p>
          Kuki yang dipasang Bukalaris adalah kuki pihak pertama (per domain layanan, tidak lintas domain). Bukalaris menggunakan kuki tersebut dan penyimpanan sesi tab (<span className="font-mono text-xs">sessionStorage</span>) agar situs berjalan aman dan sesuai fungsi:
        </p>
        <LegalRows
          rows={[
            {
              label: "Kuki sesi & akun",
              value: (
                <span>
                  <span className="font-mono text-xs">__Host-bl_owner</span>, <span className="font-mono text-xs">__Host-bl_seller</span>,{" "}
                  <span className="font-mono text-xs">__Host-bl_aff</span>, dan <span className="font-mono text-xs">__Host-bl_buyer</span> (HttpOnly, khusus HTTPS) untuk menjaga sesi masuk pada layanan yang aktif, <span className="font-mono text-xs">__Host-bl_&lt;layanan&gt;_2fa</span> untuk langkah kode TOTP saat masuk, serta{" "}
                  <span className="font-mono text-xs">__Host-bl_store</span> untuk mengingat toko aktif di Seller Admin.
                </span>
              ),
            },
            {
              label: "Kuki keranjang & pesanan",
              value: (
                <span>
                  <span className="font-mono text-xs">__Host-bl_cart_&lt;id&gt;</span> dan{" "}
                  <span className="font-mono text-xs">__Host-bl_order_cart</span> (HttpOnly, berlaku 30 hari) untuk menyimpan isi keranjang dan halaman konfirmasi pesanan Anda di satu toko.
                </span>
              ),
            },
            {
              label: "Kuki referal afiliasi",
              value: (
                <span>
                  <span className="font-mono text-xs">__Host-bl_click</span> (HttpOnly, mengikuti masa atribusi bawaan 7 hari) saat Anda membuka tautan afiliasi yang sah, dan{" "}
                  <span className="font-mono text-xs">bl_from</span> (1 menit) untuk mencatat sumber kunjungan.
                </span>
              ),
            },
            {
              label: "Kuki operasional",
              value: (
                <span>
                  <span className="font-mono text-xs">bl_rid</span> (5 menit) untuk kode korelasi saat terjadi galat dukungan teknis, serta{" "}
                  <span className="font-mono text-xs">bl_notice_away</span> (30 hari, khusus Seller Admin) untuk mengingat pengumuman platform yang sudah ditutup.
                </span>
              ),
            },
            {
              label: "Penyimpanan tab (sessionStorage)",
              value: (
                <span>
                  Kunci <span className="font-mono text-xs">bl_visit:&lt;toko&gt;</span> hanya hidup di tab peramban Anda untuk mencegah hitungan kunjungan ganda saat muat ulang. Seller Admin dan konsol pengelola juga menyimpan daftar catatan yang baru dibuka (jenis, nomor, dan alamat halaman). Keduanya hilang saat tab ditutup.
                </span>
              ),
            },
            {
              label: "Kuki iklan (opsional per toko)",
              value: (
                <span>
                  Hanya aktif apabila penjual menghubungkan piksel Meta, TikTok, atau Google di tokonya: dapat melibatkan{" "}
                  <span className="font-mono text-xs">_fbp</span>, <span className="font-mono text-xs">_fbc</span>,{" "}
                  <span className="font-mono text-xs">_ttp</span>, serta <span className="font-mono text-xs">bl_click</span> (30 hari) untuk pencocokan konversi iklan toko tersebut. Skrip dari platform iklan itu dapat memasang kuki lain miliknya sendiri.
                </span>
              ),
            },
          ]}
        />
      </LegalSection>

      <LegalSection id="penerima-transfer" heading="6. Penerima data dan transfer ke luar Indonesia">
        <p>
          Kami tidak menjual data pribadi Anda. Data pribadi hanya diteruskan kepada kategori penerima berikut sejauh diperlukan untuk menjalankan layanan:
        </p>
        <LegalList
          items={[
            <>
              <span className="font-medium">Jaringan, keamanan, dan pengiriman trafik:</span>{" "}
              <span className="font-medium">Cloudflare</span> untuk perlindungan lalu lintas, TLS/HTTPS, dan perutean domain.
            </>,
            <>
              <span className="font-medium">Penyedia server dan basis data di Singapura:</span> aplikasi dan basis data Bukalaris dijalankan pada penyedia infrastruktur server dengan pusat data di <span className="font-medium">Singapura</span>. Artinya, data pribadi Anda diproses dan disimpan di luar wilayah hukum Indonesia. Kami menerapkan enkripsi transit (HTTPS), isolasi data antar-toko, pembatasan akses staf, serta langkah pengamanan teknis guna memenuhi kewajiban transfer lintas batas.
            </>,
            <>
              <span className="font-medium">Layanan pengiriman email (Cloudflare):</span> untuk mengirim notifikasi pesanan, verifikasi akun, undangan, tautan pengaturan ulang kata sandi, serta pemberitahuan langganan dan afiliasi.
            </>,
            <>
              <span className="font-medium">Agregator kurir yang dihubungkan penjual (Mengantar):</span> untuk estimasi ongkir, pemesanan pengiriman, dan pelacakan paket barang fisik menggunakan akun Mengantar milik penjual. Saat pengiriman dipesan, yang dikirim adalah nama, nomor HP, dan alamat penerima, isi dan berat paket, serta nilai barang atau nilai COD.
            </>,
            <>
              <span className="font-medium">Platform periklanan (hanya jika diaktifkan penjual):</span> Meta, TikTok, atau Google hanya menerima sinyal kunjungan, produk, checkout, atau pembelian apabila penjual mengaktifkan integrasi tersebut di tokonya. Skrip platform tersebut dimuat di peramban Anda. Saat pembelian, ketiganya dapat menerima nomor HP yang di-hash SHA-256 (Meta juga nama yang di-hash) beserta nomor dan nilai pesanan. Sinyal server ke Meta atau TikTok juga dapat mencakup pengenal klik iklan, alamat IP, dan info peramban.
            </>,
            <>
              <span className="font-medium">YouTube (Google), hanya jika Anda memutar video:</span> penjual dapat memasang video YouTube di halaman promonya. Tidak ada yang dimuat dari YouTube sebelum Anda menekan tombol putar. Setelah itu video diputar lewat alamat youtube-nocookie.com, dan Google menerima alamat IP serta info peramban Anda sesuai kebijakan privasinya sendiri.
            </>,
            <>
              <span className="font-medium">Direktorat Jenderal Pajak:</span> data pajak yang diisi pemilik toko dan rincian tagihan langganannya, untuk faktur pajak yang dibuat tim kami di Coretax.
            </>,
            <>
              <span className="font-medium">Penegakan hukum:</span> instansi berwenang apabila diwajibkan oleh perintah hukum yang sah di Indonesia.
            </>,
          ]}
        />
        <p className="text-sm text-muted-foreground">
          Catatan: Saat ini Bukalaris tidak terhubung dengan penyedia gerbang pembayaran pihak ketiga; pembayaran di toko menggunakan transfer bank langsung ke rekening penjual atau COD.
        </p>
      </LegalSection>

      <LegalSection id="retensi" heading="7. Masa penyimpanan, penghapusan, dan cadangan data">
        <p>
          Kami menerapkan pembersihan otomatis untuk data sementara dan menyediakan kendali penghapusan bagi penjual atas data pembeli di tokonya:
        </p>
        <LegalRows
          rows={[
            {
              label: "Keranjang yang belum menjadi pesanan",
              value: "Dihapus otomatis 7 hari (168 jam) setelah dibuat. Keranjang yang sudah masuk checkout dihapus setelah data checkout-nya dihapus (30 hari).",
            },
            {
              label: "Keranjang tertinggal (checkout)",
              value: "Ditandai tertinggal setelah 60 menit; data kontak yang diketik dihapus otomatis setelah 30 hari (tautan lanjutkan berlaku 7 hari).",
            },
            {
              label: "Konteks klik & data pengguna sinyal iklan",
              value: "Dihapus atau dilepas dari catatan event iklan secara otomatis setelah 30 hari.",
            },
            {
              label: "Foto bukti transfer pembeli",
              value: "Disimpan di penyimpanan privat dan file gambarnya dihapus otomatis 90 hari setelah perubahan terakhir pada pesanan yang selesai, dibatalkan (termasuk karena kedaluwarsa), atau diretur.",
            },
            {
              label: "Sesi masuk kedaluwarsa",
              value: "Dihapus otomatis 30 hari setelah masa sesi berakhir, termasuk alamat IP dan info peramban sesi tersebut.",
            },
            {
              label: "Nama pengirim kabar transfer langganan",
              value: "Dihapus otomatis 90 hari setelah kabar transfer langganan selesai ditangani tim kami.",
            },
            {
              label: "Pembatas laju & catatan idempotensi",
              value: "Dihapus otomatis setelah 24 jam.",
            },
            {
              label: "Tautan status pesanan (/o/...)",
              value: "Berlaku selama 30 hari sejak diterbitkan.",
            },
            {
              label: "Data pesanan di toko",
              value:
                "Disimpan sampai pemilik toko menghapus data kontak pembeli melalui menu Data pembeli (penghapusan otomatis berdasarkan usia pesanan tidak aktif secara bawaan). Saat dihapus oleh penjual, nama, nomor HP, alamat, email, isi email pesanan, catatan toko, teks ulasan, dan konteks iklan diganti menjadi “[dihapus]” atau dikosongkan, dan tautan produk digital dicabut. Nominal, daftar item, status, resi, nilai bintang ulasan, dan alasan yang diketik penjual pada riwayat pesanan tetap disimpan. File foto bukti transfer tetap mengikuti penghapusan otomatis di atas. Penghapusan oleh penjual tidak menghapus identitas pembeli tingkat platform.",
            },
            {
              label: "Data tanpa penghapusan otomatis",
              value:
                "Saat ini belum ada masa hapus otomatis untuk data akun, identitas pembeli tingkat platform, catatan klik afiliasi, catatan komisi dan pembayaran, faktur langganan, data pajak pemilik toko, serta log sistem dan audit. Data pajak yang sudah dipakai di faktur pajak tetap disimpan selama diwajibkan aturan perpajakan.",
            },
            {
              label: "Batas penghapusan pihak ketiga",
              value:
                "Penghapusan di Bukalaris hanya berlaku pada salinan di platform Bukalaris dan tidak menghapus data yang sudah terkirim ke akun Mengantar atau platform iklan milik penjual.",
            },
            {
              label: "Cadangan basis data (backup)",
              value:
                "Data yang baru dihapus masih dapat berada di salinan cadangan untuk pemulihan sampai salinan itu dihapus. Prosedur pemulihan kami menerapkan ulang penghapusan data pembeli sejauh catatan penghapusannya masih tersedia.",
            },
          ]}
        />
      </LegalSection>

      <LegalSection id="hak-anda" heading="8. Hak Anda atas data pribadi dan cara mengajukannya">
        <p>
          Sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi, Anda berhak untuk:
        </p>
        <LegalList
          items={[
            "Memperoleh kejelasan informasi mengenai identitas pengelola, dasar kepentingan hukum, dan tujuan pemrosesan data Anda.",
            "Melengkapi, memperbarui, atau memperbaiki ketidakakuratan data pribadi Anda.",
            "Mendapatkan akses serta memperoleh salinan data pribadi Anda dalam format yang lazim dibaca sistem elektronik.",
            "Mengakhiri pemrosesan, menghapus, atau memusnahkan data pribadi Anda, sepanjang tidak bertentangan dengan kewajiban penyimpanan hukum atau pencatatan keuangan.",
            "Menarik kembali persetujuan pemrosesan yang sebelumnya Anda berikan.",
            "Menunda atau membatasi pemrosesan data pribadi secara proporsional, serta mengajukan keberatan atas pengambilan keputusan yang semata-mata otomatis apabila ada.",
          ]}
        />
        <p>
          <span className="font-medium">Cara mengajukan permintaan:</span>
        </p>
        <LegalList
          items={[
            <>
              <span className="font-medium">Jika Anda adalah Pembeli terkait pesanan di satu toko:</span> hubungi terlebih dahulu penjual toko tempat Anda berbelanja. Pemilik toko memiliki menu <span className="font-medium">Data pembeli</span> di Seller Admin untuk mengunduh salinan data (JSON) atau menghapus data kontak pesanan Anda. Anda juga dapat menghubungi kami bila kesulitan menjangkau penjual agar kami membantu berkoordinasi.
            </>,
            <>
              <span className="font-medium">Jika permintaan menyangkut data yang dikendalikan TEMAN</span> (akun penjual, staf, afiliator, atau catatan identitas pembeli di tingkat platform): kirim permintaan tertulis ke{" "}
              <a href="mailto:agent@teman.asia" className="text-primary underline underline-offset-4">
                agent@teman.asia
              </a>{" "}
              atau WhatsApp{" "}
              <a href="https://wa.me/6282136093430" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4 tabular-nums">
                0821-3609-3430
              </a>
              . Tim kami akan memverifikasi identitas Anda terlebih dahulu sebelum memproses permintaan secara manual.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection id="keamanan" heading="9. Keamanan data dan pemberitahuan insiden">
        <p>
          Kami melindungi data pribadi melalui langkah teknis dan operasional yang terukur. Langkah tersebut meliputi pemisahan data antar-toko di tingkat basis data (<span className="italic">Row-Level Security</span>), enkripsi kredensial integrasi penjual (AES-256-GCM), penyimpanan privat terpisah untuk bukti transfer pembeli, kuki sesi <span className="font-mono text-xs">__Host-</span> HttpOnly, autentikasi dua langkah (TOTP), serta penyamaran nama dan email anggota toko di konsol operator, yang hanya dapat dibuka dengan kasus dan alasan yang tercatat.
        </p>
        <p>
          Apabila terjadi kegagalan pelindungan data pribadi pada data yang kami kendalikan, TEMAN akan menyampaikan pemberitahuan tertulis paling lambat{" "}
          <span className="font-medium">3 × 24 jam</span> kepada subjek data terdampak dan lembaga berwenang sesuai UU PDP. Pemberitahuan tersebut memuat data yang terungkap, waktu dan cara terjadinya insiden, serta upaya penanganan dan pemulihan. Apabila insiden menyangkut data pembeli yang dikendalikan penjual, kami akan segera memberitahu penjual terkait agar dapat mengambil langkah pemberitahuan yang diperlukan.
        </p>
      </LegalSection>

      <LegalSection id="anak" heading="10. Data pribadi anak">
        <p>
          Layanan Bukalaris tidak ditujukan bagi anak-anak. Pembuatan akun penjual, staf, maupun afiliator hanya diperuntukkan bagi individu yang telah cakap hukum (berusia minimal 18 tahun atau sudah menikah).
        </p>
        <p>
          Pemrosesan data pribadi anak memerlukan persetujuan orang tua atau wali yang sah. Apabila Anda sebagai orang tua atau wali mengetahui bahwa data pribadi anak Anda dikirimkan ke Bukalaris tanpa persetujuan Anda, segera hubungi kami di{" "}
          <a href="mailto:agent@teman.asia" className="text-primary underline underline-offset-4">
            agent@teman.asia
          </a>{" "}
          agar kami dapat memverifikasi dan membantu penghapusannya.
        </p>
      </LegalSection>

      <LegalSection id="perubahan" heading="11. Perubahan kebijakan privasi">
        <p>
          Kami dapat memperbarui Kebijakan Privasi ini untuk menyesuaikan perkembangan layanan atau ketentuan hukum. Perubahan yang bersifat material akan diumumkan paling lambat{" "}
          <span className="font-medium">14 hari kalender sebelum berlaku</span> melalui pemberitahuan di Seller Admin, email terdaftar, dan pembaruan versi serta tanggal berlaku di bagian atas halaman ini.
        </p>
        <p>
          Baca pula ketentuan layanan lengkap pada{" "}
          <Link href="/syarat-ketentuan" className="text-primary underline underline-offset-4">
            Syarat dan Ketentuan
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
