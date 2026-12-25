/**
 * Kebijakan refund, reschedule, dan jadwal English Booster Pare.
 * Final dan berlaku mulai 25 Desember 2026 (keputusan Sifa).
 * Satu sumber untuk halaman publik, FAQ, checkout/invoice, dan template admin
 * supaya bunyinya tidak berbeda antarpermukaan.
 */

export const POLICY_PATH = '/syarat-ketentuan';
export const POLICY_EFFECTIVE = '25 Desember 2026';
export const INTAKE_START = 'Senin, 11 Januari 2027';
export const INTAKE_DEADLINE = 'Jumat, 8 Januari 2027';
export const SERVICE_HOURS = '08.00–20.00 WIB';

/** DP program offline: 30% dari biaya program, minimal Rp250.000. */
export const DP_PERCENT = 30;
export const DP_MINIMUM = 250000;
export const INTAKE_START_ISO = '2027-01-11';
/** Landing khusus intake ini (satu URL untuk iklan, bio, dan broadcast). */
export const INTAKE_PATH = '/intake-11-januari-2027';
export const INTAKE_DEADLINE_ISO = '2027-01-08';
/**
 * Batas countdown landing: penutupan 8 Januari 2027 pukul 20.00 WIB
 * (akhir jam layanan admin). Countdown tidak pernah di-reset; setelah
 * lewat, landing menampilkan status ditutup.
 */
export const INTAKE_COUNTDOWN_TARGET = '2027-01-08T20:00:00+07:00';
/** Awal jendela tracker target harian admin (keputusan intake 25 Des 2026). */
export const INTAKE_TRACKER_START_ISO = '2026-12-25';
/** Sisa pembayaran paling lambat 3 hari sebelum kelas mulai (intake 11 Jan → 8 Jan 2027). */
export const DP_REMAINDER_DUE_ISO = '2027-01-08';
export const DP_REMAINDER_DUE = '8 Januari 2027';

/**
 * Keputusan intake pertama (ditetapkan Sifa, 25 Desember 2026).
 * Full camp hanya Foundation Speaking dan Speaking for Work & Interview,
 * minimum 8 peserta per kelas. Skor Karier dan WHV-Ready pada intake ini
 * hanya Main 1–2/hari, private, atau online; full camp-nya masuk daftar
 * tunggu untuk intake berikutnya. Istilah publik: kelas/intake.
 */
export const INTAKE_FULL_CAMP_MINIMUM = 8;
export const INTAKE_FULL_CAMP_PROGRAMS = ['Foundation Speaking', 'Speaking for Work & Interview'] as const;
export const INTAKE_WAITLIST_PROGRAMS = ['Skor Karier TOEIC/TOEFL + Interview', 'WHV-Ready'] as const;

export const intakeScheduleRows = [
  { time: '05.30–06.15', activity: 'Kelas camp pagi gabungan Foundation + Speaking Kerja (drill dibedakan per level)' },
  { time: '08.00–12.00', activity: 'Main class Foundation Speaking (4 pertemuan dengan jeda)' },
  { time: '13.00–17.00', activity: 'Main class Speaking for Work & Interview (4 pertemuan dengan jeda)' },
  { time: '19.00–20.00', activity: 'Kelas camp malam gabungan (conversation dan review)' },
  { time: 'Jumat pagi', activity: 'Exam mingguan bergantian per kelas' },
] as const;

export const intakeScheduleSummary =
  'Senin–Kamis: kelas camp pagi gabungan 05.30–06.15, main class Foundation Speaking ' +
  '08.00–12.00, main class Speaking for Work & Interview 13.00–17.00, dan kelas camp ' +
  'malam gabungan 19.00–20.00. Jumat pagi exam mingguan bergantian per kelas.';

export const intakeFullCampSummary =
  `Intake ${INTAKE_START} membuka full camp hanya untuk Foundation Speaking dan ` +
  `Speaking for Work & Interview, minimum ${INTAKE_FULL_CAMP_MINIMUM} peserta per kelas ` +
  `(maks. 8 peserta). Pendaftaran dan cek level ditutup ${INTAKE_DEADLINE}.`;

export const intakeWaitlistSummary =
  'Skor Karier TOEIC/TOEFL dan WHV-Ready pada intake 11 Januari 2027 tersedia sebagai ' +
  'Main 1–2/hari, private, atau online. Full camp kedua program itu masuk daftar tunggu ' +
  'untuk intake berikutnya.';

export const intakeGateSummary =
  `Pada ${INTAKE_DEADLINE}, kelas full camp yang belum mencapai minimum ` +
  `${INTAKE_FULL_CAMP_MINIMUM} peserta tidak dipaksakan berjalan. Peserta yang sudah ` +
  'terdaftar memilih, dengan persetujuannya: dialihkan ke Main 1–2/hari atau private, ' +
  'pindah ke intake berikutnya, menunggu kelas ditunda sampai minimum tercapai, atau ' +
  'refund sesuai kebijakan refund yang berlaku. Pilihan dan perhitungan selisih biaya ' +
  'dikonfirmasi tertulis sebelum perubahan dijalankan.';

export function dpAmount(total: number, percent: number = DP_PERCENT): number {
  const cleanTotal = Math.max(0, Math.round(Number(total) || 0));
  if (cleanTotal === 0) return 0;
  const pct = Number.isFinite(percent) && percent > 0 && percent <= 100 ? percent : DP_PERCENT;
  return Math.min(cleanTotal, Math.max(DP_MINIMUM, Math.round((cleanTotal * pct) / 100)));
}

export const dpSummary =
  'Program offline dapat dibayar dengan DP 30% dari biaya program, minimal Rp250.000, atau langsung lunas. ' +
  'Kursi kelas dan camp terkunci setelah DP terverifikasi. Sisa pembayaran paling lambat 3 hari sebelum ' +
  `kelas mulai (untuk intake ${INTAKE_START}, paling lambat ${DP_REMAINDER_DUE}). DP mengikuti kebijakan ` +
  'refund yang berlaku. Bila sisa belum dibayar sampai batas tersebut, kursi dapat dilepas dan DP ' +
  'dialihkan ke intake berikutnya sesuai ketentuan.';

/** Ringkasan satu paragraf untuk invoice/checkout (disclaimer kecil). */
export const policyShortSummary =
  'Pembatalan sebelum kelas mulai: lebih dari 7 hari sebelum mulai, pembayaran terverifikasi ' +
  'kembali dikurangi biaya administrasi Rp100.000 dan biaya pihak ketiga yang terbukti tidak ' +
  'dapat dikembalikan; 3–7 hari kembali 75%; kurang dari 3 hari kembali 50% atau pindah satu ' +
  'kali ke intake berikutnya bila kuota tersedia. Setelah kelas berjalan, refund tunai tidak ' +
  'diberikan hanya karena berubah pikiran atau tidak hadir; sisa pertemuan dapat diajukan pindah ' +
  'intake satu kali sebelum 50% pertemuan berjalan bila kuota tersedia. ' +
  'Program offline dapat dibayar DP 30% (minimal Rp250.000) atau lunas; kursi dan camp terkunci ' +
  'setelah DP terverifikasi dan sisa dibayar paling lambat 3 hari sebelum kelas mulai.';

/** Template pengaturan admin: kebijakan refund (teks polos untuk invoice/WA). */
export const refundPolicyTemplate = [
  `Kebijakan refund English Booster Pare (berlaku ${POLICY_EFFECTIVE}). Ketentuan pada invoice/proposal/perjanjian saat pembayaran adalah yang berlaku untuk peserta; perubahan kebijakan tidak berlaku surut tanpa persetujuan peserta.`,
  'Pembatalan reguler/private sebelum pertemuan pertama: lebih dari 7 hari kalender sebelum mulai kembali 100% pembayaran terverifikasi dikurangi biaya administrasi Rp100.000 dan biaya pihak ketiga yang terbukti tidak dapat dikembalikan; 3–7 hari kembali 75%; kurang dari 3 hari kembali 50% atau pindah satu kali ke intake berikutnya tanpa potongan bila kuota tersedia. Tidak hadir pada pertemuan pertama tanpa pemberitahuan dianggap sudah mulai.',
  'Setelah kelas berjalan refund tunai tidak diberikan hanya karena berubah pikiran, jadwal pribadi berubah, atau tidak hadir. Sisa pertemuan dapat diajukan pindah intake satu kali sebelum 50% total pertemuan berjalan bila kuota tersedia dan program/level sama. Sakit/keluarga/darurat yang terbukti dapat dipertimbangkan untuk pembekuan, pindah intake, atau refund proporsional sisa pertemuan.',
  dpSummary,
  `Gerbang minimum intake ${INTAKE_START}: ${intakeGateSummary}`,
  'Rombongan sekolah/institusi mengikuti proposal/perjanjian tertulis. Bila belum diatur: batal lebih dari 30 hari kembali 100% dikurangi biaya pihak ketiga terbukti; 15–30 hari 75%; 7–14 hari 50%; kurang dari 7 hari 25% atau pindah tanggal satu kali dalam 6 bulan bila kapasitas tersedia.',
  'Bila lembaga membatalkan atau mengubah jadwal secara material, peserta dapat memilih kelas pengganti, pindah intake, atau refund proporsional pertemuan yang belum berjalan tanpa biaya administrasi.',
  'Pengajuan tertulis via WhatsApp resmi English Booster 082231050500 pada jam layanan 08.00–20.00 WIB, berisi nama, program, nomor invoice, alasan, dan pilihan refund/reschedule. Keputusan dan rincian perhitungan dikirim tertulis maks. 3 hari kerja setelah data lengkap. Refund yang disetujui diproses maks. 7 hari kerja (transfer langsung) atau 14 hari kerja (Midtrans) sejak data rekening tujuan lengkap dan keputusan final. Refund Midtrans dikembalikan melalui transaksi/metode asal bila memungkinkan; bila tidak, transfer ke rekening atas nama peserta/pembayar asal setelah verifikasi.',
  `Rincian lengkap: https://kampunginggrisbooster.com${POLICY_PATH}`,
].join('\n\n');

/** Template pengaturan admin: kebijakan reschedule/jadwal (teks polos). */
export const reschedulePolicyTemplate = [
  `Kebijakan reschedule & jadwal English Booster Pare (berlaku ${POLICY_EFFECTIVE}). Intake berikutnya mulai ${INTAKE_START}; pendaftaran dan cek level sampai ${INTAKE_DEADLINE}.`,
  `${intakeFullCampSummary} ${intakeScheduleSummary} ${intakeWaitlistSummary}`,
  `Gerbang ${INTAKE_DEADLINE}: ${intakeGateSummary}`,
  'Pilihan offline lain tetap Main 1–5 pertemuan/hari Senin–Kamis (60 menit/main) plus exam Jumat, mengikuti ketersediaan tutor/ruang dan konfirmasi tertulis sebelum bayar; paket camp menambah kelas camp pagi 05.30–06.15 dan malam 19.00–20.00. Ketidakhadiran dihitung per pertemuan dan tidak otomatis mendapat kelas pengganti; beri tahu admin sebelum pertemuan pertama hari itu untuk materi/tugas yang terlewat.',
  'Online reguler 90 menit/pertemuan Senin–Kamis 19.00–20.30 WIB bergilir: Senin Foundation Speaking, Selasa Speaking for Work & Interview, Rabu Skor Karier TOEIC/TOEFL, Kamis WHV-Ready. Tiap program bertemu 1× seminggu, jadi paket 8/12/20 pertemuan selesai dalam 8/12/20 minggu.',
  'Private 60 menit/sesi, fleksibel Senin–Sabtu 08.00–20.00 WIB sesuai ketersediaan tutor. Reschedule private paling lambat 1×24 jam sebelum sesi, maks. 2 kali per paket; kurang dari 24 jam atau tidak hadir sesi dianggap terpakai kecuali darurat terbukti. Bila tutor/lembaga membatalkan, sesi diganti penuh.',
  'Pindah intake reguler maks. satu kali, diajukan sebelum 50% pertemuan berjalan, bila kuota tersedia. Upgrade intensitas main/camp berlaku mulai Senin berikutnya dengan selisih prorata sisa minggu penuh (tengah minggu hanya bila kursi tersedia, prorata sisa hari belajar, dicatat tertulis). Downgrade berlaku periode berikutnya; selisih periode berjalan tidak dikembalikan tunai dan hanya menjadi kredit program berikutnya bila disetujui tertulis sebelum periode berakhir.',
  'Kehadiran minimum untuk sertifikat English Booster: 75% dari total pertemuan terjadwal sesuai pilihan main/camp dan durasi (dikurangi pertemuan yang dibatalkan lembaga tanpa pengganti), plus mengikuti exam akhir/mock assessment.',
  `Rincian lengkap: https://kampunginggrisbooster.com${POLICY_PATH}`,
].join('\n\n');

export const policyFaqs = [
  {
    q: 'Bisa bayar DP dulu untuk program offline?',
    a: `Bisa. DP-nya 30% dari biaya program, minimal Rp250.000, atau kamu bisa langsung bayar lunas. Kursi kelas dan camp terkunci setelah DP terverifikasi. Sisa pembayaran paling lambat 3 hari sebelum kelas mulai — untuk intake ${INTAKE_START}, paling lambat ${DP_REMAINDER_DUE}. DP mengikuti kebijakan refund yang berlaku; bila sisa belum dibayar sampai batas itu, kursi dapat dilepas dan DP dialihkan ke intake berikutnya sesuai ketentuan.`,
  },
  {
    q: 'Kalau saya batal sebelum kelas mulai, uang kembali berapa?',
    a: 'Lebih dari 7 hari kalender sebelum mulai: pembayaran terverifikasi kembali dikurangi biaya administrasi Rp100.000 dan biaya pihak ketiga yang terbukti tidak dapat dikembalikan. Batal 3–7 hari sebelum mulai kembali 75%, dan kurang dari 3 hari kembali 50% — atau kamu bisa memilih pindah satu kali ke intake berikutnya tanpa potongan bila kuota tersedia. Rincian lengkap ada di halaman Syarat & Ketentuan.',
  },
  {
    q: 'Kelas sudah berjalan, bisa refund atau pindah intake?',
    a: 'Refund tunai tidak diberikan hanya karena berubah pikiran, jadwal pribadi berubah, atau tidak hadir. Sisa pertemuan yang belum terpakai bisa diajukan pindah intake satu kali sebelum 50% total pertemuan berjalan, bila kuota tersedia dan program/levelnya sama. Untuk sakit atau keadaan darurat keluarga yang bisa dibuktikan, pembekuan, pindah intake, atau refund proporsional sisa pertemuan dapat dipertimbangkan.',
  },
  {
    q: 'Bagaimana cara mengajukan refund atau reschedule?',
    a: 'Kirim pesan tertulis ke WhatsApp resmi English Booster 082231050500 pada jam layanan 08.00–20.00 WIB, berisi nama, program, nomor invoice, alasan, dan pilihanmu (refund atau reschedule). Keputusan dan rincian perhitungan kami kirim tertulis maks. 3 hari kerja setelah data lengkap. Refund yang disetujui diproses maks. 7 hari kerja untuk transfer langsung dan 14 hari kerja untuk Midtrans.',
  },
  {
    q: 'Kapan intake berikutnya dan bagaimana jadwal kelasnya?',
    a: `${intakeFullCampSummary} ${intakeScheduleSummary} ${intakeWaitlistSummary} Online reguler Senin–Kamis 19.00–20.30 WIB bergilir per program, jadi tiap program bertemu 1× seminggu.`,
  },
  {
    q: 'Apa yang terjadi bila kelas full camp belum mencapai 8 peserta pada 8 Januari 2027?',
    a: intakeGateSummary,
  },
  {
    q: 'Berapa kehadiran minimum untuk mendapat sertifikat?',
    a: 'Minimal 75% dari total pertemuan terjadwal sesuai pilihan main/camp dan durasimu, dan mengikuti exam akhir atau mock assessment. Pertemuan yang dibatalkan lembaga tanpa pengganti tidak dihitung mengurangi kehadiranmu.',
  },
  {
    q: 'Bisa upgrade atau downgrade intensitas di tengah program?',
    a: 'Bisa. Upgrade main/camp berlaku mulai Senin berikutnya dengan selisih harga prorata sisa minggu penuh; upgrade tengah minggu hanya bila kursi tersedia dan dicatat tertulis. Downgrade berlaku mulai periode berikutnya — selisih periode yang sedang berjalan tidak dikembalikan tunai dan hanya menjadi kredit program berikutnya bila disetujui tertulis sebelum periode berakhir.',
  },
];

/** Template pengaturan admin: keputusan intake 11 Januari 2027 (teks polos). */
export const intakePolicyTemplate = [
  `Intake English Booster mulai ${INTAKE_START}. Pendaftaran dan cek level ditutup ${INTAKE_DEADLINE}.`,
  intakeFullCampSummary,
  intakeScheduleSummary,
  intakeWaitlistSummary,
  intakeGateSummary,
  'Sampaikan ketentuan minimum dan gerbang 8 Januari kepada peserta sebelum menerima pembayaran, dan catat pilihan peserta secara tertulis bila kelasnya belum mencapai minimum.',
  `Rincian lengkap: https://kampunginggrisbooster.com${POLICY_PATH}`,
].join('\n\n');

/**
 * Template INTERNAL admin (tidak ditampilkan ke publik): opsi ekspansi
 * full camp Skor Karier/WHV-Ready. Info Sifa 25 Desember 2026: tutor,
 * kamar, dan ruang kelas di sekitar Pare aman dan mudah dicari lagi;
 * kapasitas bukan kendala utama. Janji publik intake pertama tidak berubah.
 */
export const intakeExpansionTemplate = [
  'OPSI EKSPANSI INTERNAL — Skor Karier & WHV-Ready full camp (jangan diumumkan sebelum diaktifkan Sifa).',
  'Kondisi menurut Sifa (25 Desember 2026): tutor, kamar, dan ruang kelas di sekitar Pare aman dan mudah dicari lagi; kapasitas bukan kendala utama.',
  `Janji publik intake pertama tetap: full camp hanya Foundation Speaking dan Speaking for Work & Interview, minimum ${INTAKE_FULL_CAMP_MINIMUM} peserta per kelas, mulai ${INTAKE_START}, pendaftaran/cek level ditutup ${INTAKE_DEADLINE}. Skor Karier dan WHV-Ready intake itu hanya Main 1–2/hari, private, atau online; full camp-nya daftar tunggu.`,
  'Full camp Skor Karier/WHV-Ready hanya dibuka bila semua terkonfirmasi tertulis: (1) permintaan dari daftar tunggu cukup untuk minimum kelas yang ditetapkan Sifa, (2) tutor pengampu terkonfirmasi (nama, jadwal, beban mengajar), (3) ruang kelas dan kamar camp terkonfirmasi, (4) jadwal tidak menabrak kelas Foundation/Speaking Kerja dan camp gabungan, (5) harga, fasilitas, dan jadwal dikonfirmasi ke peserta sebelum menerima pembayaran.',
  'Cara aktivasi setelah persetujuan Sifa: aktifkan kembali item katalog full camp Skor Karier/WHV-Ready (saat ini nonaktif/daftar tunggu), buat jadwal kelasnya di menu Jadwal, lalu umumkan sebagai kelas/intake tambahan. Jangan mengubah janji kepada peserta intake pertama tanpa persetujuan mereka.',
].join('\n\n');
