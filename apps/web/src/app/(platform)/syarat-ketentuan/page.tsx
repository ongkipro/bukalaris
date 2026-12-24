import { LegalList, LegalPage, LegalRows, LegalSection, type LegalTocItem } from "@/components/legal-shell";
import { BILLING_TERMS, PLAN_VAT_PERCENT, VAT_NOTE, formatIdr } from "@/components/site/plan";
import { siteMetadata } from "@/components/site/site-config";
import Link from "next/link";

export const generateMetadata = () => siteMetadata({
  path: "/syarat-ketentuan",
  title: "Syarat dan Ketentuan — Bukalaris",
  description: "Syarat dan ketentuan penggunaan platform Bukalaris untuk penjual, staf toko, pembeli, dan pengunjung.",
});

const TOC: readonly LegalTocItem[] = [
  { id: "pengelola", label: "Pengelola dan ruang lingkup" },
  { id: "peran", label: "Peran Bukalaris dan transaksi" },
  { id: "pesanan", label: "Tanggung jawab pesanan" },
  { id: "akun", label: "Akun, usia, dan keamanan" },
  { id: "langganan", label: "Paket langganan dan harga" },
  { id: "tenggang", label: "Masa tenggang, berhenti, dan data" },
  { id: "pembeli", label: "Ketentuan bagi pembeli" },
  { id: "pihak-ketiga", label: "Layanan pihak ketiga milik penjual" },
  { id: "larangan", label: "Barang dan konten yang dilarang" },
  { id: "penangguhan", label: "Penangguhan dan hak keberatan" },
  { id: "tanggung-jawab", label: "Batas tanggung jawab" },
  { id: "perubahan", label: "Perubahan syarat" },
  { id: "hukum", label: "Hukum dan penyelesaian sengketa" },
  { id: "kontak", label: "Hubungi kami" },
];

export default function SyaratKetentuanPage() {
  return (
    <LegalPage
      title="Syarat dan Ketentuan"
      summary="Aturan penggunaan Bukalaris bagi pemilik toko, staf toko, pembeli yang berbelanja di toko penjual, serta pengunjung situs bukalaris.com."
      toc={TOC}
    >
      <LegalSection id="pengelola" heading="1. Pengelola dan ruang lingkup">
        <p>
          Bukalaris (<span className="font-medium">bukalaris.com</span>) adalah platform untuk membuat dan mengelola toko online bagi penjual di Indonesia. Toko milik penjual diakses melalui alamat{" "}
          <span className="font-mono text-sm">namatoko.bukalaris.id</span>.
        </p>
        <p>
          Bukalaris dikembangkan dan dikelola oleh <span className="font-medium">TEMAN</span> (teman.asia), dengan badan usaha{" "}
          <span className="font-medium">CV Teknologi Memakmurkan Negeri</span>, berkedudukan di Kota Malang, Jawa Timur, Indonesia. Dalam dokumen ini, TEMAN juga disebut “kami”.
        </p>
        <p>
          Syarat ini berlaku saat Anda mengunjungi bukalaris.com, mengelola toko sebagai penjual atau staf, atau berbelanja di toko penjual yang berjalan di atas Bukalaris. Dokumen ini dibaca bersama{" "}
          <Link href="/kebijakan-privasi" className="text-primary underline underline-offset-4">
            Kebijakan Privasi
          </Link>{" "}
          dan, jika Anda mengikuti program afiliasi,{" "}
          <Link href="/syarat-afiliasi" className="text-primary underline underline-offset-4">
            Syarat Program Afiliasi
          </Link>
          .
        </p>
        <p>
          Pada tahap awal, pembukaan toko baru dilakukan melalui undangan. Calon penjual dapat mengajukan permintaan melalui email{" "}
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

      <LegalSection id="peran" heading="2. Peran Bukalaris dan transaksi jual beli">
        <p>
          Bukalaris menyediakan perangkat lunak toko online, bukan penjual barang dan bukan perantara pembayaran. Perjanjian jual beli terjadi langsung antara Pembeli dan Penjual pemilik toko.
        </p>
        <LegalList
          items={[
            <>
              <span className="font-medium">Uang pembeli dan COD masuk langsung ke penjual.</span> Pembayaran transfer bank pembeli masuk langsung ke rekening bank milik penjual, dan uang tunai saat pengiriman (COD) diproses melalui akun kurir milik penjual. Bukalaris tidak pernah memegang, menahan, atau meneruskan dana transaksi pembeli.
            </>,
            <>
              <span className="font-medium">Peran catatan transaksi.</span> Bukalaris menyimpan catatan tertulis atas pesanan, konfirmasi pembayaran manual, catatan pengembalian dana, dan komisi afiliasi sebagai arsip bagi penjual. Bukalaris tidak mencocokkan (merekonsiliasi) rekening bank atau saldo akun eksternal milik penjual.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection id="pesanan" heading="3. Pesanan adalah tanggung jawab penjual">
        <p>
          Setiap pesanan adalah transaksi antara penjual dan pembeli. Bukalaris menyediakan perangkat lunaknya dan bukan pihak dalam jual beli itu. Karena itu, seluruh proses pesanan menjadi tanggung jawab penjual, <span className="font-medium">bukan Bukalaris</span>, termasuk:
        </p>
        <LegalList
          items={[
            "Memeriksa dan mengonfirmasi pesanan serta pembayaran, lalu mengemas dan mengirimkannya tepat waktu.",
            "Kebenaran deskripsi, foto, harga, promo, dan jumlah stok yang ditampilkan di toko.",
            "Mutu, keamanan, keaslian, dan izin barang atau produk digital yang dijual.",
            "Pemilihan kurir, data pengiriman, ongkos kirim, paket hilang atau rusak, COD yang ditolak, dan biaya retur, termasuk klaim ke kurir.",
            "Pertanyaan dan keluhan pembeli, penukaran, retur, dan pengembalian dana.",
            "Pesanan yang terlambat, terlewat, atau dibatalkan karena tidak diproses.",
            "Komisi afiliator serta pajak dan kewajiban usaha lain atas penjualan toko.",
          ]}
        />
        <p>
          Kami membantu dengan pengingat di Seller Admin dan email saat ada pesanan yang menunggu lebih dari 48 jam, lalu lebih dari 72 jam. Pengingat ini hanya alat bantu. Jika pengingat tidak terkirim atau tidak terbaca, kewajiban memproses pesanan tetap ada pada penjual.
        </p>
        <p>
          Ketentuan ini tidak menghapus hak pembeli menurut hukum dan tidak mengalihkan kerugian yang timbul langsung dari kesalahan kami sendiri (lihat <a href="#tanggung-jawab" className="text-primary underline underline-offset-4">Batas tanggung jawab</a>).
        </p>
      </LegalSection>

      <LegalSection id="akun" heading="4. Akun, kelayakan usia, dan keamanan">
        <p>
          Akun penjual dan staf toko ditujukan bagi individu yang telah cakap hukum menurut hukum Indonesia (berusia minimal 18 tahun atau sudah menikah), atau badan usaha yang diwakili pihak berwenang.
        </p>
        <LegalList
          items={[
            "Anda wajib memberikan data pendaftaran yang benar dan menjaga kerahasiaan kata sandi serta kode autentikasi dua langkah (TOTP).",
            "Pemilik toko bertanggung jawab atas seluruh tindakan staf yang diundang ke tokonya dan dapat mencabut akses staf sewaktu-waktu melalui Seller Admin.",
            "Pemilik toko wajib menyetujui Syarat Penjual di Seller Admin sebelum menghubungkan akun pengiriman atau menyimpan rekening bank toko.",
            "Segera beri tahu kami apabila Anda mencurigai adanya akses tidak sah ke akun Anda.",
          ]}
        />
      </LegalSection>

      <LegalSection id="langganan" heading="5. Paket langganan, harga, dan pembayaran penjual">
        <p>
          Bukalaris menyediakan satu paket langganan dengan semua fitur untuk setiap toko, tanpa potongan dari penjualan toko Anda. Setiap toko baru memperoleh{" "}
          <span className="font-medium">masa coba 14 hari</span> dan <span className="font-medium">masa tenggang 3 hari</span>.
        </p>
        <p>
          Penjual dapat memilih durasi pembayaran berikut. Seluruh harga dasar di bawah ini{" "}
          <span className="font-medium">belum termasuk PPN 11%</span>, dan PPN 11% ditanggung oleh penjual:
        </p>
        <LegalRows
            rows={BILLING_TERMS.map((term) => ({
              label: term.label,
              value: `${formatIdr(term.baseIdr)} (${VAT_NOTE}). Total dengan PPN ${PLAN_VAT_PERCENT}%: ${formatIdr(term.totalWithVatIdr)}`,
            }))}
          />
        <p>
          Saat ini pembayaran langganan dilakukan melalui <span className="font-medium">transfer bank</span> bersama tim kami. Masa aktif diperpanjang setelah transfer diverifikasi oleh tim Bukalaris.
        </p>
        <p>
          Biaya langganan untuk periode yang sedang atau telah berjalan umumnya tidak dapat dikembalikan. Namun, kami tidak menolak pengembalian dana secara mutlak. Anda berhak mengajukan peninjauan dan pengembalian dana proporsional apabila layanan gagal berfungsi secara material akibat kesalahan kami. Hak yang sama berlaku apabila Anda memilih berhenti sebelum perubahan syarat yang bersifat material mulai berlaku.
        </p>
      </LegalSection>

      <LegalSection id="tenggang" heading="6. Masa tenggang, berhenti berlangganan, dan data Anda">
        <p>
          Apabila masa coba atau periode berbayar berakhir dan tagihan belum dibayar, masa tenggang 3 hari mulai dihitung. Selama masa tenggang Anda tetap dapat menambah dan mengubah data di Seller Admin seperti biasa. Setelah masa tenggang lewat, status langganan menjadi ditangguhkan dan Seller Admin berubah menjadi mode <span className="font-medium">baca-saja</span> sampai langganan dibayar.
        </p>
        <LegalList
          items={[
            <>
              <span className="font-medium">Toko tidak dimatikan karena tunggakan langganan.</span> Etalase toko dan checkout pembeli tetap berjalan. Data toko tidak dihapus otomatis karena keterlambatan bayar.
            </>,
            <>
              <span className="font-medium">Fitur yang tetap bisa digunakan dalam mode baca-saja:</span> membaca katalog, pesanan, pengiriman, laporan keuangan, promosi, keranjang tertinggal, dan afiliasi. Anda juga tetap dapat melihat tagihan, membayar langganan, mengunduh atau menghapus data pembeli di menu Data pembeli, mencatat pembayaran komisi afiliator, serta mencabut akses staf, rekening bank, atau token integrasi demi keamanan.
            </>,
            <>
              <span className="font-medium">Tanpa tagihan mundur.</span> Periode terlewat yang tidak dibayar dibatalkan (hangus); saat Anda melanjutkan langganan, yang dibayar adalah periode yang sedang berjalan menurut tanggal tagihan toko, bukan periode baru sejak tanggal pembayaran.
            </>,
            <>
              <span className="font-medium">Ekspor data yang tersedia.</span> Pemilik toko dapat mengunduh data sendiri dari Seller Admin dalam bentuk CSV (pesanan, daftar pelanggan, penghasilan, analitik, dan riwayat tagihan langganan) serta JSON per pembeli di menu Data pembeli.
            </>,
            <>
              <span className="font-medium">Berhenti dan penutupan toko.</span> Saat ini belum tersedia tombol hapus toko mandiri di Seller Admin. Untuk menghentikan langganan, menutup toko, atau meminta penghapusan data setelah berhenti, unduh terlebih dahulu data yang Anda perlukan lalu kirim permintaan tertulis ke{" "}
              <a href="mailto:agent@teman.asia" className="text-primary underline underline-offset-4">
                agent@teman.asia
              </a>{" "}
              atau WhatsApp{" "}
              <a href="https://wa.me/6282136093430" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4 tabular-nums">
                0821-3609-3430
              </a>
              . Catatan faktur langganan dan catatan transaksi tertentu tetap dapat disimpan sejauh diwajibkan hukum.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection id="pembeli" heading="7. Ketentuan transaksi bagi pembeli">
        <p>
          Saat Anda berbelanja di toko penjual pada Bukalaris, Anda membeli langsung dari penjual toko tersebut. Anda dapat berbelanja tanpa membuat akun terlebih dahulu, dan satu proses checkout hanya berlaku untuk satu toko.
        </p>
        <LegalList
          items={[
            <>
              <span className="font-medium">Metode pembayaran yang tersedia saat ini:</span> transfer bank langsung ke rekening milik penjual, atau bayar di tempat (COD) untuk produk fisik pada kurir yang diaktifkan penjual. Untuk transfer bank, Anda dapat mengunggah maksimal 3 foto bukti transfer per kiriman (masing-masing maksimal 3 MB) di halaman status pesanan selama batas waktu pembayaran belum lewat. Pesanan berubah lunas setelah penjual memeriksa mutasi rekeningnya dan mengonfirmasi secara manual. Pesanan transfer bank yang melewati batas waktu pembayaran toko tanpa pembayaran akan dibatalkan otomatis, kecuali ada bukti transfer yang masih menunggu pemeriksaan penjual.
            </>,
            <>
              <span className="font-medium">Pengiriman produk fisik:</span> ongkos kirim dihitung dari tarif kurir melalui akun Mengantar milik penjual. Untuk COD, biaya COD dapat ditambahkan sesuai pengaturan toko dan ditampilkan saat checkout. Pengemasan, penjadwalan kirim, dan penanganan paket menjadi tanggung jawab penjual bersama kurir.
            </>,
            <>
              <span className="font-medium">Produk digital:</span> hanya dapat dibeli secara prabayar (tidak mendukung COD), tidak dikenakan ongkos kirim, dan memerlukan alamat email pembeli. Setelah penjual mengonfirmasi pembayaran, tautan akses atau catatan akses dari penjual muncul pada halaman status pesanan bertanda tangan (<span className="font-mono text-sm">/o/...</span>, berlaku 30 hari). Bukalaris tidak menyimpan, menyalin, atau memindai file produk digital milik penjual.
            </>,
            <>
              <span className="font-medium">Pengembalian barang dan dana:</span> keluhan ketidaksesuaian barang, retur, penukaran, dan pengembalian dana diajukan langsung kepada penjual toko terkait sesuai hak konsumen menurut peraturan perundang-undangan Indonesia. Pengembalian dana dikirim oleh penjual di luar Bukalaris dan dapat dicatat oleh penjual pada halaman pesanan Anda.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection id="pihak-ketiga" heading="8. Layanan pihak ketiga milik penjual">
        <p>
          Penjual menghubungkan sendiri layanan pihak ketiga yang dibutuhkan tokonya, meliputi akun <span className="font-medium">Mengantar</span> (wajib untuk toko yang menjual barang fisik) dan, bila penjual mengaktifkannya, piksel iklan dari Meta, TikTok, atau Google.
        </p>
        <p>
          Hubungan hukum, biaya, saldo, syarat layanan, dan gangguan pada layanan pihak ketiga tersebut berlangsung langsung antara penjual dan penyedia masing-masing.
        </p>
      </LegalSection>

      <LegalSection id="larangan" heading="9. Barang, konten, dan penggunaan yang dilarang">
        <p>Penjual, staf, pembeli, dan pengunjung dilarang menggunakan Bukalaris untuk:</p>
        <LegalList
          items={[
            "Menawarkan atau menjual barang dan jasa yang dilarang atau melanggar ketentuan izin edar menurut hukum Indonesia (termasuk narkotika, senjata ilegal, barang curian, atau barang palsu).",
            "Menyebarkan konten penipuan, pemalsuan identitas, phishing, malware, tautan berbahaya, pornografi, atau konten yang melanggar hak anak.",
            "Melanggar hak cipta, merek, paten, atau hak kekayaan intelektual pihak lain, termasuk pada produk fisik maupun produk digital.",
            "Menyalahgunakan sistem, mencoba mengakses data toko lain, melewati pembatasan keamanan, atau melakukan pesanan palsu secara massal.",
          ]}
        />
      </LegalSection>

      <LegalSection id="penangguhan" heading="10. Penangguhan layanan dan hak keberatan">
        <p>
          Kami dapat menangguhkan sebagian atau seluruh akses toko atau akun apabila terdapat pelanggaran terhadap ketentuan larangan, indikasi penipuan yang merugikan pembeli, risiko keamanan sistem, atau perintah sah dari aparat penegak hukum maupun instansi berwenang.
        </p>
        <LegalList
          items={[
            <>
              <span className="font-medium">Selalu disertai alasan.</span> Setiap penangguhan dicatat bersama alasannya dan disampaikan kepada pemilik akun atau toko. Laporan dari pihak luar tidak memicu penutupan otomatis tanpa peninjauan tim kami.
            </>,
            <>
              <span className="font-medium">Dampak penangguhan toko oleh pengelola.</span> Etalase toko, tautan produk digital, dan checkout baru dihentikan sementara. Seller Admin toko tersebut juga ditutup, termasuk ekspor data dan menu Data pembeli. Pembeli yang sudah memiliki tautan status pesanan tetap dapat melihat status pesanannya.
            </>,
            <>
              <span className="font-medium">Hak mengajukan keberatan.</span> Jika Anda menilai penangguhan terjadi karena kekeliruan atau masalah telah diperbaiki, kirim keberatan beserta bukti pendukung ke{" "}
              <a href="mailto:agent@teman.asia" className="text-primary underline underline-offset-4">
                agent@teman.asia
              </a>{" "}
              atau WhatsApp{" "}
              <a href="https://wa.me/6282136093430" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4 tabular-nums">
                0821-3609-3430
              </a>
              . Tim kami akan meninjau kembali dan menyampaikan keputusan tertulis.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection id="tanggung-jawab" heading="11. Batas tanggung jawab yang adil">
        <p>
          Kami berkomitmen mengoperasikan Bukalaris secara andal dan aman sesuai ketentuan hukum di Indonesia. Kami tidak mengalihkan tanggung jawab atas kerugian yang secara langsung timbul akibat kesalahan atau kelalaian kami sendiri dalam menyelenggarakan sistem elektronik.
        </p>
        <p>
          Di sisi lain, Bukalaris tidak bertanggung jawab atas proses pesanan, kualitas, atau pengiriman barang yang dijual penjual, maupun isi tautan produk digital yang dikelola penjual di luar Bukalaris. Kami juga tidak bertanggung jawab atas gangguan layanan pihak ketiga milik penjual (seperti kurir Mengantar atau bank), kesalahan penggunaan oleh pengguna, atau keadaan memaksa (<span className="italic">force majeure</span>) di luar kendali wajar kami.
        </p>
      </LegalSection>

      <LegalSection id="perubahan" heading="12. Perubahan syarat dan pemberitahuan">
        <p>
          Kami tidak mengubah ketentuan secara sepihak tanpa pemberitahuan. Setiap perubahan material pada syarat atau harga langganan akan diumumkan paling lambat{" "}
          <span className="font-medium">14 hari kalender sebelum berlaku</span>. Pemberitahuan disampaikan melalui Seller Admin, email akun terdaftar, serta pembaruan versi dan tanggal berlaku di halaman ini.
        </p>
        <p>
          Apabila Anda tidak menyetujui perubahan material tersebut, Anda berhak menghentikan penggunaan layanan sebelum tanggal berlaku dan mengajukan pengembalian dana secara proporsional atas sisa masa langganan berbayar yang belum terpakai.
        </p>
      </LegalSection>

      <LegalSection id="hukum" heading="13. Hukum yang berlaku dan penyelesaian sengketa">
        <p>
          Syarat dan Ketentuan ini tunduk pada hukum Negara Republik Indonesia.
        </p>
        <p>
          Apabila timbul perselisihan terkait penggunaan platform Bukalaris, Anda dan kami sepakat mengutamakan musyawarah melalui kontak kami terlebih dahulu. Jika kesepakatan belum tercapai dalam waktu yang wajar, perselisihan dapat diselesaikan melalui lembaga penyelesaian sengketa atau pengadilan yang berwenang di Indonesia. Ketentuan ini tidak mengurangi hak konsumen menurut peraturan perlindungan konsumen.
        </p>
        <p>
          Perselisihan yang berkaitan dengan jual beli barang atau jasa antara Pembeli dan Penjual diselesaikan terlebih dahulu antara Pembeli dan Penjual terkait.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
