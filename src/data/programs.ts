export type PriceVariant = {
  id: string;
  /** Nama paket untuk tampilan/checkout, mis. "Reguler Online 8 pertemuan". */
  label: string;
  format: 'Reguler' | 'Private' | 'Rombongan';
  mode: 'Online' | 'Offline' | 'Di sekolah / Pare';
  /** Jumlah pertemuan/sesi; null untuk rombongan berbasis proposal. */
  sessions: number | null;
  minutes: number | null;
  participants: string;
  /** Harga tunggal varian ini dalam rupiah (harga mulai bila priceFrom). */
  price: number;
  priceFrom?: boolean;
  /** Harga tidak ditampilkan publik; dihitung dalam proposal (price = 0). */
  priceOnRequest?: boolean;
  unit: string;
  minimum?: number;
  /** Hanya varian per peserta dengan harga tetap yang boleh masuk checkout. */
  checkout: boolean;
  /** Offline berbasis durasi: label durasi, intensitas main/hari, dan camp. */
  durationLabel?: string;
  durationId?: string;
  mainPerDay?: number;
  camp?: boolean;
  totalMeetings?: number;
  totalHours?: number;
  recommended?: boolean;
};

export type Program = {
  slug: string; name: string; short: string; tagline: string; description: string;
  duration: string; level: string; priceNote: string;
  sessions: string; ratio: string; icon: 'speak'|'grammar'|'ielts'|'toefl'|'kids'|'business';
  color: 'blue'|'red'|'teal'|'navy'; highlights: string[];
  curriculum: { week: string; focus: string; detail: string }[]; outcome: string;
  popular?: boolean; track: string; image: string; imageAlt: string;
  includes: string[]; excludes: string[];
  /** Kelas 11 Jan 2027: true = tinggal di camp dibuka; false = tinggal di camp daftar tunggu. */
  intakeFullCamp?: boolean;
  /** Catatan kelas 11 Januari 2027 untuk kartu/halaman program. */
  intakeNote?: string;
  variants: PriceVariant[];
};

export const formatPrice = (n: number) => 'Rp' + Math.round(n).toLocaleString('id-ID');

/** Harga per pertemuan/sesi = harga paket dibagi jumlah pertemuan (dibulatkan). */
export const perSessionPrice = (v: PriceVariant) =>
  v.sessions ? Math.round(v.price / v.sessions) : null;

export const variantPriceLabel = (v: PriceVariant) =>
  v.priceOnRequest ? 'Harga di proposal' : `${v.priceFrom ? 'Mulai ' : ''}${formatPrice(v.price)} ${v.unit}`;

const onlineReguler = (
  prefix: string,
  online: [number, number][],
): PriceVariant[] =>
  online.map(([sessions, price]): PriceVariant => ({
    id: `${prefix}-reguler-online-${sessions}`,
    label: `Online reguler ${sessions} pertemuan`,
    format: 'Reguler', mode: 'Online', sessions, minutes: 90,
    participants: 'Maks. 8 peserta', price, unit: 'per peserta', checkout: true,
  }));

/** Durasi offline Pare dan harga camp tambahan (tempat tinggal + kelas camp pagi & malam). */
export const offlineDurations = [
  { id: '2-minggu', label: '2 minggu', weeks: 2, campAddOn: 250000 },
  { id: '1-bulan', label: '1 bulan', weeks: 4, campAddOn: 400000 },
  { id: '2-bulan', label: '2 bulan', weeks: 8, campAddOn: 750000 },
  { id: '3-bulan', label: '3 bulan', weeks: 12, campAddOn: 1050000 },
] as const;

export const campAddOnLabel = offlineDurations
  .map((d) => `${d.label} ${formatPrice(d.campAddOn)}`)
  .join(' · ');

/**
 * Matriks offline: kelas utama 1-5x/hari Senin-Kamis (60 menit) + ujian Jumat
 * 90 menit. Harga dasar tanpa camp per main/durasi; versi camp = dasar +
 * camp tambahan durasi itu (termasuk kelas camp pagi 45 menit & malam 60 menit).
 * Tinggal di camp yang dipromosikan: main 3/4/5 + camp, rekomendasi main 4
 * (total 6 pertemuan/hari).
 */
const offlineMatrix = (
  prefix: string,
  /** Harga tanpa camp [main1..main5][2 minggu, 1, 2, 3 bulan]. */
  base: number[][],
  /** false = tinggal di camp (3–5 kelas utama per hari + camp) hanya daftar tunggu kelas berikutnya. */
  fullCampCheckout = true,
): PriceVariant[] =>
  base.flatMap((prices, i) => {
    const main = i + 1;
    return offlineDurations.flatMap((d, j) =>
      [false, true].map((camp): PriceVariant => {
        const totalMeetings = (main * 4 + (camp ? 8 : 0) + 1) * d.weeks;
        const totalHours = (main * 4 + (camp ? 7 : 0) + 1.5) * d.weeks;
        const waitlistFullCamp = camp && main >= 3 && !fullCampCheckout;
        return {
          id: `${prefix}-offline-main${main}-${camp ? 'camp' : 'tanpa-camp'}-${d.id}`,
          label: camp
            ? `Di Pare ${main} kelas utama per hari + tinggal di camp · ${d.label}${waitlistFullCamp ? ' · Daftar tunggu kelas berikutnya' : ''}`
            : `Di Pare ${main} kelas utama per hari, tanpa camp · ${d.label}`,
          format: 'Reguler', mode: 'Offline', sessions: totalMeetings, minutes: null,
          participants: 'Kelas utama maks. 8 peserta',
          price: prices[j] + (camp ? d.campAddOn : 0),
          unit: 'per peserta', checkout: !waitlistFullCamp,
          durationLabel: d.label, durationId: d.id, mainPerDay: main, camp,
          totalMeetings, totalHours,
          recommended: camp && main === 4,
        };
      }),
    );
  });

const privateVariants = (
  prefix: string,
  online: [number, number][],
  offline: [number, number][],
): PriceVariant[] => [
  ...online.map(([sessions, price]): PriceVariant => ({
    id: `${prefix}-private-online-${sessions}`,
    label: `Private online ${sessions} sesi`,
    format: 'Private', mode: 'Online', sessions, minutes: 60,
    participants: '1 peserta', price, unit: 'per peserta', checkout: true,
  })),
  ...offline.map(([sessions, price]): PriceVariant => ({
    id: `${prefix}-private-offline-${sessions}`,
    label: `Private di Pare ${sessions} sesi`,
    format: 'Private', mode: 'Offline', sessions, minutes: 60,
    participants: '1 peserta', price, unit: 'per peserta', checkout: true,
  })),
];

// Private Speaking/Foundation dan WHV-Ready/Skor Karier memakai tabel yang sama.
const privateSpeakingFoundation = (prefix: string) => privateVariants(
  prefix,
  [[4, 329000], [8, 599000], [12, 849000], [20, 1299000]],
  [[4, 399000], [8, 749000], [12, 1049000], [20, 1599000]],
);
const privateWhvSkor = (prefix: string) => privateVariants(
  prefix,
  [[4, 449000], [8, 799000], [12, 1099000], [20, 1699000]],
  [[4, 549000], [8, 999000], [12, 1399000], [20, 2099000]],
);

export const programs: Program[] = [
  {
    slug: 'speaking-kerja-interview', name: 'Speaking for Work & Interview', short: 'Speaking Kerja',
    tagline: 'Latihan menjawab interview kerja, dari perkenalan diri sampai pertanyaan situasional.',
    description: 'Program utama English Booster Pare untuk pencari kerja yang sudah paham dasar bahasa Inggris, tapi sering berhenti di tengah jawaban saat interview. Di kelas kecil maksimal 8 peserta, kamu latihan memperkenalkan diri, menceritakan pengalaman dan kekuatanmu, menjawab pertanyaan situasi kerja, dan latihan wawancara di awal dan akhir program.',
    duration: 'Online 8/12/20 pertemuan · Di Pare 2 minggu–3 bulan', level: 'Online atau di Pare · level awal dicek dulu',
    priceNote: 'per peserta · pilihan paling dipilih: tinggal di camp + belajar 6x sehari',
    sessions: 'Online 90 menit/pertemuan · Di Pare kelas utama 60 menit Sen–Kam + ujian Jumat · Private 60 menit/sesi', ratio: 'Reguler maks. 8 peserta · Private 1 peserta',
    icon: 'speak', color: 'red', popular: true, track: 'Program utama', intakeFullCamp: true, intakeNote: 'Kelas mulai 11 Januari 2027: tinggal di camp + belajar 6x sehari, minimum 8 peserta per kelas. Kelas utama 13.00–17.00, camp pagi 05.30–06.15, camp malam 19.00–20.00, ujian mingguan tiap Jumat. Daftar & cek level sampai 8 Januari 2027.', image: '/images/gallery-1.jpg', imageAlt: 'Peserta program Speaking for Work and Interview berlatih berbicara di depan kelas English Booster Pare',
    highlights: ['Rekaman latihan wawancara awal dan akhir','Rubrik speaking yang bisa dibaca peserta','CV bahasa Inggris hasil pendampingan','Laporan progres dan rekomendasi latihan'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Peta awal', detail: 'Latihan wawancara awal, perkenalan diri, dan target jawaban yang realistis.' },
      { week: 'Tahap 2', focus: 'Pengalaman & kekuatan', detail: 'Menyusun cerita pengalaman, keahlian, dan alasan melamar dengan kata-kata sendiri.' },
      { week: 'Tahap 3', focus: 'Situasi kerja', detail: 'Menjawab pertanyaan situasional, menjelaskan masalah, dan meminta klarifikasi dengan sopan.' },
      { week: 'Tahap 4', focus: 'Latihan wawancara akhir', detail: 'Simulasi penuh, penilaian terstruktur, perbaikan CV, dan rencana latihan setelah program.' },
    ],
    outcome: 'Peserta mempunyai rekaman awal–akhir, hasil penilaian, CV bahasa Inggris, dan laporan progres sebagai bukti proses belajar.',
    includes: ['Reguler maks. 8 peserta atau private 1 peserta','Latihan wawancara awal–akhir','Rubrik speaking','Pendampingan CV bahasa Inggris','Laporan progres','Di Pare: modul dan sertifikat fisik termasuk; paket camp mulai 1 bulan termasuk kaos, tote bag, dan gantungan kunci, selain itu bisa ditambah Rp99.000','Online: modul, rekaman sesuai ketentuan program, dan e-sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: sertifikat fisik bisa dikirim, ongkos kirim ditanggung peserta; tidak termasuk camp dan kaos/tote bag fisik'],
    excludes: ['Keputusan diterima kerja oleh perusahaan','Biaya tes resmi','Makan peserta individu tidak termasuk, hanya untuk rombongan atau permintaan khusus dengan biaya tertulis; transport belum termasuk'],
    variants: [
      ...onlineReguler('speaking', [[8, 299000], [12, 399000], [20, 549000]]),
      ...offlineMatrix('speaking', [
        [299000, 549000, 999000, 1449000],
        [399000, 749000, 1399000, 1999000],
        [499000, 899000, 1649000, 2399000],
        [549000, 999000, 1849000, 2649000],
        [599000, 1099000, 2049000, 2899000],
      ]),
      ...privateSpeakingFoundation('speaking'),
    ],
  },
  {
    slug: 'whv-ready', name: 'WHV-Ready', short: 'WHV-Ready',
    tagline: 'Kejar skor bahasa, latihan speaking kerja, dan siapkan dokumen WHV dengan urutan yang benar.',
    description: 'Mau daftar Working Holiday Visa, tapi skor bahasa belum sampai dan dokumen belum rapi? Program ini mendampingi persiapan skor IELTS General/PTE, speaking untuk kerja, dan checklist dokumen. Keputusan ballot, visa, dan pekerjaan tetap ada di pihak berwenang dan pemberi kerja.',
    duration: 'Online 12/20 pertemuan · Di Pare 2 minggu–3 bulan', level: 'Target IELTS General/PTE di atas minimum',
    priceNote: 'per peserta · kelas mulai 11 Jan 2027: 1–2 kelas utama per hari, private, atau online',
    sessions: 'Online 90 menit/pertemuan · Di Pare kelas utama 60 menit Sen–Kam + ujian Jumat · Private 60 menit/sesi', ratio: 'Reguler maks. 8 peserta · Private 1 peserta',
    icon: 'ielts', color: 'navy', popular: true, track: 'Program utama', intakeFullCamp: false, intakeNote: 'Kelas mulai 11 Januari 2027: WHV-Ready tersedia 1–2 kelas utama per hari, private, atau online. Paket tinggal di camp masuk daftar tunggu untuk kelas berikutnya.', image: '/images/gallery-2.jpg', imageAlt: 'Peserta WHV-Ready berdiskusi dan mencatat rencana persiapan bahasa Inggris dalam kelompok kecil',
    highlights: ['Audit kelayakan dan checklist dokumen','Target skor di atas batas minimum','Speaking untuk situasi kerja','Rencana belajar dengan target skor'],
    curriculum: [
      { week: 'Fase 1', focus: 'Audit & diagnosis', detail: 'Memeriksa target, level bahasa, tenggat, dan dokumen yang perlu disiapkan.' },
      { week: 'Fase 2', focus: 'Skor bahasa', detail: 'Latihan terarah menuju IELTS General Training atau PTE sesuai kebutuhan peserta.' },
      { week: 'Fase 3', focus: 'Speaking kerja', detail: 'Perkenalan, pengalaman, keselamatan kerja, dan komunikasi dengan supervisor.' },
      { week: 'Fase 4', focus: 'Simulasi & checklist akhir', detail: 'Simulasi tes dan wawancara, evaluasi jarak ke target, dan daftar tindak lanjut.' },
    ],
    outcome: 'Peserta tahu jarak skornya dari target, punya rencana persiapan, dan tahu dokumen apa saja yang harus dilengkapi sebelum mendaftar WHV.',
    includes: ['Audit kelayakan','Checklist dokumen','WHV di Pare 2 minggu hanya persiapan singkat setelah cek level/dokumen awal, bukan program pemula','Latihan skor dan speaking kerja','Evaluasi progres','Di Pare: modul dan sertifikat fisik termasuk; paket camp mulai 1 bulan termasuk kaos, tote bag, dan gantungan kunci, selain itu bisa ditambah Rp99.000','Online: modul, rekaman sesuai ketentuan program, dan e-sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: sertifikat fisik bisa dikirim, ongkos kirim ditanggung peserta; tidak termasuk camp dan kaos/tote bag fisik'],
    excludes: ['Keputusan ballot/visa oleh pihak berwenang','Keputusan diterima kerja oleh perusahaan','Biaya tes resmi, paspor, medikal, dan pengajuan visa','Makan peserta individu tidak termasuk, hanya untuk rombongan atau permintaan khusus dengan biaya tertulis; transport belum termasuk'],
    variants: [
      ...onlineReguler('whv', [[12, 699000], [20, 999000]]),
      ...offlineMatrix('whv', [
        [499000, 899000, 1649000, 2399000],
        [599000, 1049000, 1949000, 2799000],
        [649000, 1199000, 2199000, 3199000],
        [699000, 1299000, 2399000, 3449000],
        [749000, 1399000, 2599000, 3699000],
      ], false),
      ...privateWhvSkor('whv'),
    ],
  },
  {
    slug: 'skor-karier-toeic-toefl', name: 'Skor Karier TOEIC/TOEFL + Interview', short: 'Skor Karier',
    tagline: 'Mengejar skor TOEIC/TOEFL untuk seleksi? Latihan terarah, plus interview singkat.',
    description: 'Program singkat untuk peserta yang mengejar skor TOEIC/TOEFL untuk seleksi kerja atau syarat karier. Materinya diagnosis kelemahan, strategi mengerjakan tiap bagian tes, latihan soal terarah, dan latihan interview singkat untuk persiapan menjawab pertanyaan seleksi.',
    duration: 'Online 8/12/20 pertemuan · Di Pare 2 minggu–3 bulan', level: 'Diagnosis awal menentukan materi',
    priceNote: 'per peserta · kelas mulai 11 Jan 2027: 1–2 kelas utama per hari, private, atau online',
    sessions: 'Online 90 menit/pertemuan · Di Pare kelas utama 60 menit Sen–Kam + ujian Jumat · Private 60 menit/sesi', ratio: 'Reguler maks. 8 peserta · Private 1 peserta',
    icon: 'toefl', color: 'blue', track: 'Sprint pendukung', intakeFullCamp: false, intakeNote: 'Kelas mulai 11 Januari 2027: Skor Karier tersedia 1–2 kelas utama per hari, private, atau online. Paket tinggal di camp masuk daftar tunggu untuk kelas berikutnya.', image: '/images/gallery-4.jpg', imageAlt: 'Tutor mendampingi peserta Skor Karier TOEIC dan TOEFL berlatih menjawab pertanyaan interview',
    highlights: ['Diagnosis per bagian tes','Latihan pada kelemahan utama','Strategi waktu dan tipe soal','Latihan wawancara pendukung'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Diagnosis', detail: 'Memetakan skor awal, tenggat, dan bagian yang paling menghambat.' },
      { week: 'Tahap 2', focus: 'Latihan terarah', detail: 'Mengerjakan tipe soal prioritas dengan pembahasan kesalahan.' },
      { week: 'Tahap 3', focus: 'Simulasi', detail: 'Latihan berwaktu dan evaluasi jarak ke target.' },
      { week: 'Tahap 4', focus: 'Interview', detail: 'Menyiapkan jawaban kerja yang ringkas dan jelas.' },
    ],
    outcome: 'Peserta mengetahui kelemahan utama, jarak ke target, dan langkah latihan berikutnya sebelum tes resmi.',
    includes: ['Diagnosis awal','Latihan terarah','Simulasi tes bila paket dipilih','Latihan wawancara pendukung','Di Pare: modul dan sertifikat fisik termasuk; paket camp mulai 1 bulan termasuk kaos, tote bag, dan gantungan kunci, selain itu bisa ditambah Rp99.000','Online: modul, rekaman sesuai ketentuan program, dan e-sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: sertifikat fisik bisa dikirim, ongkos kirim ditanggung peserta; tidak termasuk camp dan kaos/tote bag fisik'],
    excludes: ['Skor resmi','Keputusan lolos seleksi oleh perusahaan/penyelenggara','Biaya pendaftaran tes resmi','Makan peserta individu tidak termasuk, hanya untuk rombongan atau permintaan khusus dengan biaya tertulis; transport belum termasuk'],
    variants: [
      ...onlineReguler('skor', [[8, 349000], [12, 449000], [20, 599000]]),
      ...offlineMatrix('skor', [
        [349000, 649000, 1199000, 1699000],
        [449000, 849000, 1549000, 2249000],
        [549000, 999000, 1849000, 2649000],
        [599000, 1099000, 2049000, 2899000],
        [649000, 1199000, 2199000, 3199000],
      ], false),
      ...privateWhvSkor('skor'),
    ],
  },
  {
    slug: 'foundation-speaking', name: 'Foundation Speaking', short: 'Foundation',
    tagline: 'Masih di level dasar? Bangun kalimat dan keberanian menjawab dulu di sini.',
    description: 'Baru mulai belajar bahasa Inggris, atau sudah lama tidak praktik? Kelas ini memperkuat kalimat dasar, kosakata harian, dan keberanian menjawab pertanyaan pendek. Setelah itu peserta bisa lanjut ke Speaking for Work & Interview.',
    duration: 'Online 8/12/20 pertemuan · Di Pare 2 minggu–3 bulan', level: 'Beginner',
    priceNote: 'per peserta · pilihan paling dipilih: tinggal di camp + belajar 6x sehari',
    sessions: 'Online 90 menit/pertemuan · Di Pare kelas utama 60 menit Sen–Kam + ujian Jumat · Private 60 menit/sesi', ratio: 'Reguler maks. 8 peserta · Private 1 peserta',
    icon: 'grammar', color: 'teal', track: 'Program utama · Persiapan dasar', intakeFullCamp: true, intakeNote: 'Kelas mulai 11 Januari 2027: tinggal di camp + belajar 6x sehari, minimum 8 peserta per kelas. Kelas utama 08.00–12.00, camp pagi 05.30–06.15, camp malam 19.00–20.00, ujian mingguan tiap Jumat. Daftar & cek level sampai 8 Januari 2027.', image: '/images/gallery-3.jpg', imageAlt: 'Peserta Foundation Speaking berfoto bersama di depan area belajar English Booster Pare',
    highlights: ['Kalimat dasar yang dipakai berulang','Kosakata diri, keluarga, dan kerja','Latihan tanya-jawab pendek','Rekomendasi naik level'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Kalimat inti', detail: 'Pola kalimat sederhana untuk memperkenalkan diri dan aktivitas.' },
      { week: 'Tahap 2', focus: 'Tanya-jawab', detail: 'Menjawab pertanyaan pendek tanpa menerjemahkan kata demi kata.' },
      { week: 'Tahap 3', focus: 'Cerita singkat', detail: 'Menceritakan pengalaman dan rencana dengan urutan jelas.' },
      { week: 'Tahap 4', focus: 'Cek kesiapan', detail: 'Menilai apakah peserta siap masuk program utama atau perlu penguatan lagi.' },
    ],
    outcome: 'Peserta bisa memperkenalkan diri, menjawab pertanyaan pendek, dan bercerita singkat dalam bahasa Inggris.',
    includes: ['Latihan speaking dasar','Evaluasi kesiapan','Rekomendasi program lanjutan','Di Pare: modul dan sertifikat fisik termasuk; paket camp mulai 1 bulan termasuk kaos, tote bag, dan gantungan kunci, selain itu bisa ditambah Rp99.000','Online: modul, rekaman sesuai ketentuan program, dan e-sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: sertifikat fisik bisa dikirim, ongkos kirim ditanggung peserta; tidak termasuk camp dan kaos/tote bag fisik'],
    excludes: ['Kecepatan naik level bergantung pada kehadiran dan latihan','Biaya program lanjutan','Makan peserta individu tidak termasuk, hanya untuk rombongan atau permintaan khusus dengan biaya tertulis; transport belum termasuk'],
    variants: [
      ...onlineReguler('foundation', [[8, 249000], [12, 329000], [20, 449000]]),
      ...offlineMatrix('foundation', [
        [249000, 449000, 849000, 1199000],
        [349000, 649000, 1199000, 1699000],
        [449000, 799000, 1499000, 2099000],
        [499000, 899000, 1649000, 2399000],
        [549000, 999000, 1849000, 2649000],
      ]),
      ...privateSpeakingFoundation('foundation'),
    ],
  },
  {
    slug: 'rombongan-sekolah-institusi', name: 'Rombongan Sekolah & Institusi', short: 'Rombongan',
    tagline: 'English Camp untuk rombongan sekolah, atau Career English Day di sekolahmu.',
    description: 'Program untuk rombongan sekolah dan institusi: English Camp dengan pilihan kamar Standard, VIP, dan VVIP, serta Career English Day. Harga English Camp disesuaikan dengan durasi, jumlah siswa, dan fasilitas yang dipilih, lalu ditulis dalam proposal. Susunan kegiatan mengikuti jumlah peserta, usia, tujuan, permintaan sekolah, dan kalender sekolah. Rombongan hospitality diarahkan ke SAIL Academy Pare — Pelatihan Hospitality & Kapal Pesiar.',
    duration: 'Durasi English Camp disesuaikan kebutuhan · Career English Day sesuai proposal', level: 'Sekolah/institusi',
    priceNote: 'Harga English Camp di proposal, menyesuaikan durasi, jumlah siswa, dan fasilitas',
    sessions: '5 kelas per hari atau sesuai permintaan sekolah · Senin–Kamis belajar, Jumat ujian mingguan', ratio: 'Rombongan sekolah/institusi',
    icon: 'business', color: 'navy', track: 'Untuk rombongan', image: '/images/about.jpg', imageAlt: 'Rombongan peserta dan pendamping berfoto bersama untuk program sekolah dan institusi English Booster Pare',
    highlights: ['Pilihan kamar Standard, VIP, atau VVIP','5 kelas per hari atau sesuai permintaan sekolah','Makan 3×, tea break 2×, dan laundry','Kelas pendamping gratis dan outing standard'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Kebutuhan sekolah', detail: 'Jumlah peserta, jenjang, tujuan, tanggal, pilihan kamar camp, dan permintaan khusus.' },
      { week: 'Tahap 2', focus: 'Proposal', detail: 'Rundown, fasilitas pilihan kamar, pendamping, harga final, dan hal yang belum termasuk ditulis jelas.' },
      { week: 'Tahap 3', focus: 'Pelaksanaan', detail: 'English Camp: Senin–Kamis belajar, Jumat ujian, dengan 5 kelas per hari atau sesuai permintaan sekolah. Career English Day mengikuti rundown proposal.' },
      { week: 'Tahap 4', focus: 'Laporan', detail: 'Dokumentasi dan ringkasan kegiatan untuk sekolah.' },
    ],
    outcome: 'Sekolah menerima proposal tertulis berisi rundown, fasilitas, dan harga final sebelum memutuskan.',
    includes: ['Proposal dan rundown tertulis','English Camp: camp English area dan Wi-Fi','Modul dan kaos, tote bag, dan gantungan kunci kaos, notebook, gantungan kunci, dan tote bag','5 kelas per hari atau sesuai permintaan sekolah; Senin–Kamis belajar, Jumat ujian','Kelas pendamping gratis dan outing standard','Makan 3×, tea break 2×, dan laundry','Sertifikat fisik English Booster/LKP setelah menyelesaikan program dan penilaian sesuai ketentuan','Dokumentasi sesuai kesepakatan'],
    excludes: ['Transport belum termasuk','Harga English Camp menyesuaikan durasi, jumlah siswa, dan fasilitas; harga final tertulis di proposal','Sertifikat fisik English Booster/LKP bukan sertifikat SK Diknas','Kebutuhan di luar fasilitas pilihan kamar dan rincian proposal'],
    variants: [
      {
        id: 'rombongan-english-camp-standard', label: 'English Camp Standard',
        format: 'Rombongan', mode: 'Offline', sessions: null, minutes: null,
        participants: '3–5 siswa/kamar', price: 0, priceOnRequest: true,
        unit: 'per siswa', checkout: false,
      },
      {
        id: 'rombongan-english-camp-vip', label: 'English Camp VIP',
        format: 'Rombongan', mode: 'Offline', sessions: null, minutes: null,
        participants: 'Maks. 6 siswa/kamar', price: 0, priceOnRequest: true,
        unit: 'per siswa', checkout: false,
      },
      {
        id: 'rombongan-english-camp-vvip', label: 'English Camp VVIP',
        format: 'Rombongan', mode: 'Offline', sessions: null, minutes: null,
        participants: 'Maks. 2 siswa/kamar eksklusif', price: 0, priceOnRequest: true,
        unit: 'per siswa', checkout: false,
      },
      {
        id: 'rombongan-career-english-day', label: 'Career English Day',
        format: 'Rombongan', mode: 'Di sekolah / Pare', sessions: null, minutes: null,
        participants: 'Min. 50 peserta', price: 3000000, priceFrom: true,
        unit: 'per rombongan', minimum: 50, checkout: false,
      },
    ],
  },
];

/** Fasilitas bersama dan pembeda kamar English Camp rombongan. */
export const englishCampDetails = {
  shared: [
    'Camp English area',
    'Wi-Fi',
    'Modul',
    'Kaos, tote bag, dan gantungan kunci kaos, notebook, gantungan kunci, dan tote bag',
    'Sertifikat fisik English Booster/LKP sesuai ketentuan',
    'Outing standard',
    '5 kelas per hari atau sesuai permintaan sekolah',
    'Senin–Kamis belajar, Jumat ujian',
    'Kelas pendamping gratis',
    'Makan 3×',
    'Tea break 2×',
    'Laundry',
  ],
  tiers: [
    {
      variantId: 'rombongan-english-camp-standard',
      room: '3–5 siswa per kamar',
      facilities: 'Kasur lantai dan kipas angin',
    },
    {
      variantId: 'rombongan-english-camp-vip',
      room: 'Maks. 6 siswa per kamar',
      facilities: 'Bed, AC, kamar mandi dalam, hall, CCTV, security, dan housekeeping',
    },
    {
      variantId: 'rombongan-english-camp-vvip',
      room: 'Maks. 2 siswa per kamar eksklusif',
      facilities: 'Bed, AC, kamar mandi dalam, hall, CCTV, security, dan housekeeping',
    },
  ],
  note: 'Harga English Camp disesuaikan dengan durasi, jumlah siswa, dan fasilitas yang dipilih; harga final ditulis dalam proposal sebelum pembayaran. Transport belum termasuk.',
  certificateNote: 'Sertifikat fisik diterbitkan oleh English Booster/LKP setelah peserta menyelesaikan program dan penilaian sesuai ketentuan; bukan sertifikat SK Diknas.',
};

export const programBySlug = (slug: string) => programs.find((p) => p.slug === slug);

export type ProgramVariant = { program: Program; variant: PriceVariant };

export const allVariants: ProgramVariant[] = programs.flatMap((program) =>
  program.variants.map((variant) => ({ program, variant })),
);

/** Varian yang boleh dibayar lewat checkout (harga tetap, per peserta). */
export const checkoutVariants = allVariants.filter(({ variant }) => variant.checkout && variant.price > 0);

export const variantById = (id: string) => allVariants.find(({ variant }) => variant.id === id);

/** Online: varian termurah. Offline kelas 11 Jan: tinggal di camp 4 kelas utama per hari, 1 bulan
 *  untuk Foundation/Speaking; 2 kelas utama per hari tanpa camp, 1 bulan untuk program yang
 *  paket tinggal di camp-nya daftar tunggu (Skor Karier/WHV-Ready). */
export const startingReguler = (program: Program, mode: 'Online' | 'Offline') =>
  mode === 'Offline'
    ? program.intakeFullCamp === false
      ? program.variants.find(
          (v) => v.mainPerDay === 2 && !v.camp && v.durationId === '1-bulan',
        )
      : program.variants.find((v) => v.recommended && v.durationId === '1-bulan')
    : program.variants
        .filter((v) => v.format === 'Reguler' && v.mode === mode)
        .sort((a, b) => a.price - b.price)[0];

/** Label kartu untuk varian offline kelas 11 Januari 2027. */
export const offlineIntakeLabel = (program: Program) =>
  program.intakeFullCamp === false
    ? 'Di Pare 2 kelas utama per hari · 1 bulan'
    : 'Tinggal di camp + belajar 6x sehari · 1 bulan';

export const recommendedOffline = (program: Program) =>
  program.variants.filter((v) => v.recommended);

/** Ringkasan satu baris, mis. untuk daftar program di halaman pendaftaran. */
export const priceSummary = (program: Program) => {
  const online = startingReguler(program, 'Online');
  const offline = startingReguler(program, 'Offline');
  if (online && offline) {
    return program.intakeFullCamp === false
      ? `Online mulai ${formatPrice(online.price)} (${online.sessions} pertemuan) · Di Pare 2 kelas utama per hari 1 bulan ${formatPrice(offline.price)} · Paket tinggal di camp daftar tunggu kelas berikutnya`
      : `Online mulai ${formatPrice(online.price)} (${online.sessions} pertemuan) · Tinggal di camp 4 kelas utama per hari 1 bulan ${formatPrice(offline.price)} (kelas 11 Jan 2027, min. 8 peserta/kelas)`;
  }
  return program.variants.map((v) => `${v.label}: ${variantPriceLabel(v)}`).join(' · ');
};
