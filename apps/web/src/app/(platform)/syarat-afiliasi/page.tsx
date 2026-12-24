import { LegalList, LegalPage, LegalRows, LegalSection, type LegalTocItem } from "@/components/legal-shell";
import { siteMetadata } from "@/components/site/site-config";
import Link from "next/link";

export const generateMetadata = () => siteMetadata({
  path: "/syarat-afiliasi",
  title: "Syarat Program Afiliasi — Bukalaris",
  description: "Syarat keikutsertaan afiliator dan aturan pencatatan komisi yang dibayarkan langsung oleh penjual toko di Bukalaris.",
});

const TOC: readonly LegalTocItem[] = [
  { id: "ruang-lingkup", label: "Ruang lingkup dan pihak terkait" },
  { id: "pendaftaran", label: "Akun afiliasi dan keanggotaan toko" },
  { id: "atribusi", label: "Tautan, kode, dan aturan atribusi" },
  { id: "komisi", label: "Perhitungan dan status komisi" },
  { id: "pembayaran", label: "Pembayaran komisi oleh penjual" },
  { id: "tunggakan", label: "Tunggakan dan pembekuan program" },
  { id: "rekening-pajak", label: "Rekening bank dan pajak" },
  { id: "privasi-larangan", label: "Batas privasi dan larangan promosi" },
  { id: "penangguhan", label: "Penangguhan, keberatan, dan penutupan" },
  { id: "perubahan-hukum", label: "Perubahan syarat dan hukum berlaku" },
  { id: "kontak", label: "Hubungi kami" },
];

export default function SyaratAfiliasiPage() {
  return (
    <LegalPage
      title="Syarat Program Afiliasi"
      summary="Aturan bagi afiliator yang mendaftar dan mempromosikan produk toko penjual melalui Portal Afiliasi Bukalaris. Komisi ditanggung dan dibayarkan langsung oleh penjual toko."
      toc={TOC}
    >
      <LegalSection id="ruang-lingkup" heading="1. Ruang lingkup dan pihak terkait">
        <p>
          Syarat ini mengatur penggunaan Portal Afiliasi Bukalaris yang dikelola oleh{" "}
          <span className="font-medium">TEMAN</span> (teman.asia) —{" "}
          <span className="font-medium">CV Teknologi Memakmurkan Negeri</span>, Kota Malang, Jawa Timur, Indonesia. Dokumen ini dibaca bersama{" "}
          <Link href="/syarat-ketentuan" className="text-primary underline underline-offset-4">
            Syarat dan Ketentuan
          </Link>{" "}
          serta{" "}
          <Link href="/kebijakan-privasi" className="text-primary underline underline-offset-4">
            Kebijakan Privasi
          </Link>
          .
        </p>
        <p>
          Program afiliasi di Bukalaris dijalankan oleh masing-masing toko penjual. Bukalaris menyediakan akun afiliasi, pencatatan tautan atau kode referal, perhitungan atribusi, serta laporan komisi bersama antara penjual dan afiliator.
        </p>
      </LegalSection>

      <LegalSection id="pendaftaran" heading="2. Akun afiliasi dan keanggotaan per toko">
        <p>
          Akun afiliasi ditujukan bagi individu yang telah cakap hukum (berusia minimal 18 tahun atau sudah menikah) atau badan usaha yang sah.
        </p>
        <LegalList
          items={[
            "Anda cukup mendaftar satu akun afiliasi di Bukalaris dan memverifikasi alamat email Anda (tautan verifikasi berlaku 24 jam).",
            "Untuk mempromosikan suatu toko, Anda perlu melamar pada program afiliasi toko tersebut melalui tautan pendaftaran toko atau Portal Afiliasi.",
            "Saat melamar, penjual hanya melihat nama tampilan, kanal promosi yang Anda cantumkan, dan catatan lamaran Anda — bukan email, nomor HP, atau identitas pajak Anda.",
            "Pemilik toko berwenang menyetujui, menolak, atau menangguhkan keanggotaan Anda di tokonya. Anda hanya berhak memperoleh atribusi pada toko dengan status keanggotaan aktif.",
          ]}
        />
      </LegalSection>

      <LegalSection id="atribusi" heading="3. Tautan referal, kode, dan aturan atribusi">
        <p>Sistem Bukalaris mencatat atribusi pesanan secara otomatis berdasarkan aturan berikut:</p>
        <LegalList
          items={[
            <>
              <span className="font-medium">Kode yang diketik lebih diutamakan.</span> Apabila pembeli memasukkan kode referal yang valid saat checkout, kode tersebut menang atas klik tautan sebelumnya.
            </>,
            <>
              <span className="font-medium">Klik terakhir yang sah.</span> Jika pembeli tidak memasukkan kode, klik tautan referal terakhir yang sah pada toko tersebut dalam masa atribusi (bawaan <span className="font-medium">7 hari</span>, dapat diatur pengelola platform) yang memperoleh atribusi.
            </>,
            <>
              <span className="font-medium">Satu atribusi per pesanan.</span> Setiap pesanan hanya menghasilkan maksimal satu atribusi yang dikunci saat pesanan dibuat, hanya untuk afiliator dengan keanggotaan aktif pada saat itu.
            </>,
            <>
              <span className="font-medium">Tanpa komisi untuk pembelian sendiri (self-referral).</span> Apabila nomor HP pembeli cocok dengan nomor HP afiliator, atau tidak dapat dikenali sebagai nomor HP Indonesia, pesanan tetap berjalan normal namun komisi otomatis tidak diberikan.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection id="komisi" heading="4. Perhitungan dan status komisi">
        <p>
          Tarif komisi ditentukan oleh masing-masing penjual (dalam batas platform, bawaan 1% hingga 50%) dan dihitung dari nilai bersih barang setelah diskon toko. Ongkos kirim, pajak, dan biaya layanan tidak masuk dasar perhitungan komisi.
        </p>
        <p>
          Tarif dan dasar komisi dikunci pada saat pesanan dibuat; perubahan tarif oleh penjual di kemudian hari tidak mengubah pesanan yang sudah tercatat. Pesanan uji (<span className="italic">sandbox</span>) tidak menghasilkan komisi.
        </p>
        <LegalRows
          rows={[
            {
              label: "Belum siap dibayar",
              value: "Pesanan sudah dibuat, namun paket belum diterima pembeli (atau akses produk digital belum diberikan), atau masa tunggu belum selesai.",
            },
            {
              label: "Batal",
              value: "Pesanan dibatalkan atau diretur sebelum diterima pembeli. Tidak ada komisi yang timbul.",
            },
            {
              label: "Siap dibayar",
              value: "Pesanan telah diterima pembeli (atau akses produk digital telah diberikan) ditambah masa tunggu (bawaan 3 hari).",
            },
            {
              label: "Sudah dibayar toko",
              value: "Penjual telah mentransfer komisi di luar Bukalaris dan mencatat rincian transfernya pada laporan bersama.",
            },
            {
              label: "Dikonfirmasi (Sudah Anda terima)",
              value: "Anda mengonfirmasi di Portal Afiliasi bahwa dana komisi telah diterima dengan sesuai. Jawaban hanya dapat diberikan satu kali untuk setiap catatan pembayaran.",
            },
            {
              label: "Disengketakan",
              value: "Anda menandai bahwa pembayaran belum diterima atau nominalnya tidak sesuai catatan penjual.",
            },
          ]}
        />
        <p className="text-sm text-muted-foreground">
          Apabila barang diretur setelah diterima pembeli, termasuk selama masa tunggu, sistem tidak membatalkan atau memotong komisi secara otomatis; penjual dapat mencatat koreksi terbuka pada laporan bersama untuk diperhitungkan pada pembayaran berikutnya.
        </p>
      </LegalSection>

      <LegalSection id="pembayaran" heading="5. Pembayaran komisi langsung oleh penjual">
        <p className="font-medium text-foreground">
          Komisi ditanggung dan dibayarkan langsung oleh penjual toko. Bukalaris tidak memegang, menjamin, atau menalangi pembayaran komisi afiliasi.
        </p>
        <LegalList
          items={[
            "Tidak ada dompet afiliasi atau pencairan dana dari rekening Bukalaris. Penjual mentransfer komisi secara langsung ke rekening bank Anda di luar Bukalaris.",
            "Setelah mentransfer, penjual mencatat pembayaran di Bukalaris beserta data transaksi bank (bank pengirim, nama pengirim, bank dan rekening tujuan yang disamarkan saat ditampilkan, referensi transaksi, serta tanggal dan waktu transfer). Pencatatan ini hanya arsip bersama dan tidak memindahkan dana.",
            "Penjual dan Anda melihat angka laporan yang sama per toko. Catatan pembayaran tidak dapat diubah sepihak; kesalahan pencatatan hanya diperbaiki melalui catatan pembalikan yang terlihat kedua pihak. Pembayaran yang sudah Anda konfirmasi tidak dapat dibalik; selisihnya hanya dapat dicatat sebagai koreksi pada pembayaran berikutnya.",
            "Anda dapat mengunduh riwayat komisi Anda dalam format CSV melalui Portal Afiliasi.",
          ]}
        />
      </LegalSection>

      <LegalSection id="tunggakan" heading="6. Tunggakan pembayaran dan pembekuan program">
        <p>
          Komisi berstatus <span className="font-medium">Siap dibayar</span> yang belum dibayar penjual melampaui batas waktu tunggakan (bawaan{" "}
          <span className="font-medium">14 hari</span> sejak siap dibayar) akan ditandai, selama masih ada sisa yang harus dibayar setelah koreksi, sebagai tunggakan pada laporan bersama dan masuk ke daftar pemantauan tim Bukalaris.
        </p>
        <p>
          Pengelola Bukalaris dapat membekukan program afiliasi toko yang menunggak sehingga toko tersebut tidak dapat menerima afiliator baru maupun mencatat atribusi baru. Seluruh kewajiban komisi yang sudah tercatat tetap menjadi utang penjual kepada Anda. Pembekuan program merupakan langkah penertiban platform dan tidak mengalihkan kewajiban pembayaran penjual kepada Bukalaris.
        </p>
      </LegalSection>

      <LegalSection id="rekening-pajak" heading="7. Rekening bank dan kewajiban perpajakan">
        <LegalList
          items={[
            <>
              <span className="font-medium">Keamanan rekening bank:</span> Anda dapat menyimpan dan mengubah detail rekening bank penerima di Portal Afiliasi menggunakan verifikasi autentikasi dua langkah (TOTP).
            </>,
            <>
              <span className="font-medium">Pembatasan tampilan rekening:</span> nomor rekening Anda hanya ditampilkan tanpa penyamaran kepada pemilik toko yang sedang memiliki komisi berstatus Siap dibayar kepada Anda, dengan akses yang tercatat dalam log audit. Di tempat lain, nomor rekening selalu disamarkan.
            </>,
            <>
              <span className="font-medium">Pajak atas komisi:</span> karena Bukalaris tidak membayarkan komisi, Bukalaris tidak memotong pajak atas penghasilan komisi Anda dan tidak menerbitkan bukti potong pajak. Pelaporan dan pemenuhan kewajiban pajak atas komisi menjadi tanggung jawab Anda dan penjual sesuai ketentuan perpajakan Indonesia.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection id="privasi-larangan" heading="8. Batas privasi pembeli dan larangan promosi">
        <p>
          Untuk melindungi privasi pembeli, laporan dan ekspor CSV di Portal Afiliasi hanya menampilkan ringkasan agregat dan baris komisi milik Anda — tidak pernah memuat nama, nomor HP, email, alamat, maupun nomor pesanan pembeli.
        </p>
        <p>Selama mempromosikan produk toko di Bukalaris, Anda dilarang:</p>
        <LegalList
          items={[
            "Memanipulasi klik tautan referal, termasuk cookie stuffing, pemuatan tautan tersembunyi melalui iframe atau gambar, atau lalu lintas otomatis (bot).",
            "Melakukan self-referral berulang atau bekerja sama membuat pesanan fiktif demi memperoleh komisi.",
            "Membuat klaim produk yang menyesatkan, meniru identitas resmi Bukalaris atau merek pihak lain tanpa izin, melakukan spam, atau mempromosikan barang terlarang.",
          ]}
        />
      </LegalSection>

      <LegalSection id="penangguhan" heading="9. Penangguhan, keberatan, dan penutupan akun">
        <p>
          Penjual dapat menangguhkan keanggotaan Anda pada tokonya sendiri. Pengelola Bukalaris juga dapat menangguhkan akun afiliasi Anda lintas platform apabila ditemukan kecurangan atribusi, pelanggaran syarat ini, atau penyalahgunaan sistem. Setiap penangguhan oleh pengelola selalu disertai alasan yang dicatat dan disampaikan kepada Anda.
        </p>
        <p>
          Jika Anda keberatan atas penangguhan akun atau memerlukan bantuan terkait tunggakan pembayaran, hubungi kami melalui{" "}
          <a href="mailto:agent@teman.asia" className="text-primary underline underline-offset-4">
            agent@teman.asia
          </a>{" "}
          atau WhatsApp{" "}
          <a href="https://wa.me/6282136093430" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4 tabular-nums">
            0821-3609-3430
          </a>{" "}
          untuk peninjauan. Anda juga dapat meminta penutupan akun afiliasi secara tertulis melalui kontak tersebut. Penutupan akun tidak menghapus catatan kewajiban dan pembayaran komisi yang telah terjadi sebelumnya.
        </p>
      </LegalSection>

      <LegalSection id="perubahan-hukum" heading="10. Perubahan syarat dan hukum yang berlaku">
        <p>
          Perubahan material pada Syarat Program Afiliasi ini akan diumumkan paling lambat{" "}
          <span className="font-medium">14 hari kalender sebelum berlaku</span> melalui email akun terdaftar dan pembaruan versi serta tanggal berlaku pada halaman ini.
        </p>
        <p>
          Syarat ini tunduk pada hukum Negara Republik Indonesia. Perselisihan pembayaran komisi diselesaikan terlebih dahulu antara Anda dan penjual toko terkait, sedangkan perselisihan mengenai penggunaan Portal Afiliasi diselesaikan secara musyawarah bersama kami sebelum menempuh jalur hukum sesuai ketentuan yang berlaku.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
