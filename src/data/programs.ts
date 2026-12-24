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
  unit: string;
  minimum?: number;
  /** Hanya varian per peserta dengan harga tetap yang boleh masuk checkout. */
  checkout: boolean;
};

export type Program = {
  slug: string; name: string; short: string; tagline: string; description: string;
  duration: string; level: string; priceNote: string;
  sessions: string; ratio: string; icon: 'speak'|'grammar'|'ielts'|'toefl'|'kids'|'business';
  color: 'blue'|'red'|'teal'|'navy'; highlights: string[];
  curriculum: { week: string; focus: string; detail: string }[]; outcome: string;
  popular?: boolean; track: string; code: string; image: string; imageAlt: string;
  includes: string[]; excludes: string[];
  variants: PriceVariant[];
};

export const formatPrice = (n: number) => 'Rp' + Math.round(n).toLocaleString('id-ID');

/** Harga per pertemuan/sesi = harga paket dibagi jumlah pertemuan (dibulatkan). */
export const perSessionPrice = (v: PriceVariant) =>
  v.sessions ? Math.round(v.price / v.sessions) : null;

export const variantPriceLabel = (v: PriceVariant) =>
  `${v.priceFrom ? 'Mulai ' : ''}${formatPrice(v.price)} ${v.unit}`;

const reguler = (
  prefix: string,
  online: [number, number][],
  offline: [number, number][],
): PriceVariant[] => [
  ...online.map(([sessions, price]): PriceVariant => ({
    id: `${prefix}-reguler-online-${sessions}`,
    label: `Reguler Online ${sessions} pertemuan`,
    format: 'Reguler', mode: 'Online', sessions, minutes: 90,
    participants: 'Maks. 8 peserta', price, unit: 'per peserta', checkout: true,
  })),
  ...offline.map(([sessions, price]): PriceVariant => ({
    id: `${prefix}-reguler-offline-${sessions}`,
    label: `Reguler Offline ${sessions} pertemuan`,
    format: 'Reguler', mode: 'Offline', sessions, minutes: 90,
    participants: 'Maks. 8 peserta', price, unit: 'per peserta', checkout: true,
  })),
];

const privateVariants = (
  prefix: string,
  online: [number, number][],
  offline: [number, number][],
): PriceVariant[] => [
  ...online.map(([sessions, price]): PriceVariant => ({
    id: `${prefix}-private-online-${sessions}`,
    label: `Private Online ${sessions} sesi`,
    format: 'Private', mode: 'Online', sessions, minutes: 60,
    participants: '1 peserta', price, unit: 'per peserta', checkout: true,
  })),
  ...offline.map(([sessions, price]): PriceVariant => ({
    id: `${prefix}-private-offline-${sessions}`,
    label: `Private Offline ${sessions} sesi`,
    format: 'Private', mode: 'Offline', sessions, minutes: 60,
    participants: '1 peserta', price, unit: 'per peserta', checkout: true,
  })),
];

// Private Speaking/Foundation dan WHV-Ready/Skor Karier memakai tabel yang sama.
const privateSpeakingFoundation = (prefix: string) => privateVariants(
  prefix,
  [[4, 399000], [8, 749000], [12, 1049000], [20, 1599000]],
  [[4, 499000], [8, 949000], [12, 1349000], [20, 1999000]],
);
const privateWhvSkor = (prefix: string) => privateVariants(
  prefix,
  [[4, 599000], [8, 1099000], [12, 1549000], [20, 2399000]],
  [[4, 699000], [8, 1299000], [12, 1849000], [20, 2899000]],
);

export const programs: Program[] = [
  {
    slug: 'speaking-kerja-interview', name: 'Speaking for Work & Interview', short: 'Speaking Kerja',
    tagline: 'Latihan menjawab interview kerja, dari perkenalan diri sampai pertanyaan situasional.',
    description: 'Program utama English Booster Pare untuk pencari kerja yang sudah paham dasar bahasa Inggris, tapi sering berhenti di tengah jawaban saat interview. Di kelas kecil maksimal 8 peserta, kamu latihan memperkenalkan diri, menceritakan pengalaman dan kekuatanmu, menjawab pertanyaan situasi kerja, dan mock interview di awal dan akhir program.',
    duration: '8, 12, atau 20 pertemuan', level: 'Online atau offline · level awal dipetakan',
    priceNote: 'harga per peserta; online dan offline terpisah',
    sessions: 'Reguler 90 menit/pertemuan · Private 60 menit/sesi', ratio: 'Reguler maks. 8 peserta · Private 1 peserta',
    icon: 'speak', color: 'red', popular: true, track: 'Program utama', code: '[EB-A1]', image: '/images/gallery-1.jpg', imageAlt: 'Peserta program Speaking for Work and Interview berlatih berbicara di depan kelas English Booster Pare',
    highlights: ['Rekaman mock interview awal dan akhir','Rubrik speaking yang bisa dibaca peserta','CV bahasa Inggris hasil pendampingan','Laporan progres dan rekomendasi latihan'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Peta awal', detail: 'Mock interview awal, perkenalan diri, dan target jawaban yang realistis.' },
      { week: 'Tahap 2', focus: 'Pengalaman & kekuatan', detail: 'Menyusun cerita pengalaman, keahlian, dan alasan melamar dengan kata-kata sendiri.' },
      { week: 'Tahap 3', focus: 'Situasi kerja', detail: 'Menjawab pertanyaan situasional, menjelaskan masalah, dan meminta klarifikasi dengan sopan.' },
      { week: 'Tahap 4', focus: 'Mock interview akhir', detail: 'Simulasi penuh, penilaian rubrik, perbaikan CV, dan rencana latihan setelah program.' },
    ],
    outcome: 'Peserta mempunyai rekaman awal–akhir, rubrik, CV bahasa Inggris, dan laporan progres sebagai bukti proses belajar.',
    includes: ['Reguler maks. 8 peserta atau private 1 peserta','Mock interview awal–akhir','Rubrik speaking','Pendampingan CV bahasa Inggris','Laporan progres','Offline: camp, modul, merchandise kaos, tote bag, dan gantungan kunci, serta sertifikat fisik setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: modul, rekaman sesuai ketentuan program, dan e-sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: sertifikat fisik (hard certificate) bisa dikirim, ongkos kirim ditanggung peserta; tidak termasuk camp dan merchandise fisik'],
    excludes: ['Jaminan diterima kerja','Biaya tes resmi','Makan peserta individu hanya bila diminta, dengan biaya dan ketentuan yang dikonfirmasi tertulis; transport belum termasuk'],
    variants: [
      ...reguler('speaking', [[8, 499000], [12, 699000], [20, 999000]], [[8, 699000], [12, 999000], [20, 1499000]]),
      ...privateSpeakingFoundation('speaking'),
    ],
  },
  {
    slug: 'whv-ready', name: 'WHV-Ready', short: 'WHV-Ready',
    tagline: 'Kejar skor bahasa, latihan speaking kerja, dan siapkan dokumen WHV dengan urutan yang benar.',
    description: 'Mau daftar Working Holiday Visa, tapi skor bahasa belum sampai dan dokumen belum rapi? Program ini mendampingi persiapan skor IELTS General/PTE, speaking untuk kerja, dan checklist dokumen. Keputusan ballot, visa, dan pekerjaan tetap ada di pihak berwenang dan pemberi kerja.',
    duration: '12 atau 20 pertemuan', level: 'Target IELTS General/PTE di atas minimum',
    priceNote: 'harga per peserta; online dan offline terpisah',
    sessions: 'Reguler 90 menit/pertemuan · Private 60 menit/sesi', ratio: 'Reguler maks. 8 peserta · Private 1 peserta',
    icon: 'ielts', color: 'navy', popular: true, track: 'Program utama', code: '[EB-A2]', image: '/images/gallery-2.jpg', imageAlt: 'Peserta WHV-Ready berdiskusi dan mencatat rencana persiapan bahasa Inggris dalam kelompok kecil',
    highlights: ['Audit kelayakan dan checklist dokumen','Target skor di atas batas minimum','Speaking untuk situasi kerja','Rencana belajar dengan target skor'],
    curriculum: [
      { week: 'Fase 1', focus: 'Audit & diagnosis', detail: 'Memeriksa target, level bahasa, tenggat, dan dokumen yang perlu disiapkan.' },
      { week: 'Fase 2', focus: 'Skor bahasa', detail: 'Latihan terarah menuju IELTS General Training atau PTE sesuai kebutuhan peserta.' },
      { week: 'Fase 3', focus: 'Speaking kerja', detail: 'Perkenalan, pengalaman, keselamatan kerja, dan komunikasi dengan supervisor.' },
      { week: 'Fase 4', focus: 'Simulasi & checklist akhir', detail: 'Mock test/interview, evaluasi jarak ke target, dan daftar tindak lanjut.' },
    ],
    outcome: 'Peserta tahu jarak skornya dari target, punya rencana persiapan, dan tahu dokumen apa saja yang harus dilengkapi sebelum mendaftar WHV.',
    includes: ['Audit kelayakan','Checklist dokumen','Latihan skor dan speaking kerja','Evaluasi progres','Offline: camp, modul, merchandise kaos, tote bag, dan gantungan kunci, serta sertifikat fisik setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: modul, rekaman sesuai ketentuan program, dan e-sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: sertifikat fisik (hard certificate) bisa dikirim, ongkos kirim ditanggung peserta; tidak termasuk camp dan merchandise fisik'],
    excludes: ['Jaminan ballot atau visa','Jaminan pekerjaan','Biaya tes resmi, paspor, medikal, dan pengajuan visa','Makan peserta individu hanya bila diminta, dengan biaya dan ketentuan yang dikonfirmasi tertulis; transport belum termasuk'],
    variants: [
      ...reguler('whv', [[12, 1699000], [20, 2499000]], [[12, 1999000], [20, 2999000]]),
      ...privateWhvSkor('whv'),
    ],
  },
  {
    slug: 'skor-karier-toeic-toefl', name: 'Skor Karier TOEIC/TOEFL + Interview', short: 'Skor Karier',
    tagline: 'Mengejar skor TOEIC/TOEFL untuk seleksi? Latihan terarah, plus interview singkat.',
    description: 'Program singkat untuk peserta yang mengejar skor TOEIC/TOEFL untuk seleksi kerja atau syarat karier. Materinya diagnosis kelemahan, strategi mengerjakan tiap bagian tes, latihan soal terarah, dan latihan interview singkat untuk persiapan menjawab pertanyaan seleksi.',
    duration: '8, 12, atau 20 pertemuan', level: 'Diagnosis awal menentukan materi',
    priceNote: 'harga per peserta; online dan offline terpisah',
    sessions: 'Reguler 90 menit/pertemuan · Private 60 menit/sesi', ratio: 'Reguler maks. 8 peserta · Private 1 peserta',
    icon: 'toefl', color: 'blue', track: 'Sprint pendukung', code: '[EB-C]', image: '/images/gallery-4.jpg', imageAlt: 'Tutor mendampingi peserta Skor Karier TOEIC dan TOEFL berlatih menjawab pertanyaan interview',
    highlights: ['Diagnosis per bagian tes','Latihan pada kelemahan utama','Strategi waktu dan tipe soal','Mock interview pendukung'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Diagnosis', detail: 'Memetakan skor awal, tenggat, dan bagian yang paling menghambat.' },
      { week: 'Tahap 2', focus: 'Latihan terarah', detail: 'Mengerjakan tipe soal prioritas dengan pembahasan kesalahan.' },
      { week: 'Tahap 3', focus: 'Simulasi', detail: 'Latihan berwaktu dan evaluasi jarak ke target.' },
      { week: 'Tahap 4', focus: 'Interview', detail: 'Menyiapkan jawaban kerja yang ringkas dan jelas.' },
    ],
    outcome: 'Peserta mengetahui kelemahan utama, jarak ke target, dan langkah latihan berikutnya sebelum tes resmi.',
    includes: ['Diagnosis awal','Latihan terarah','Simulasi/prediction bila paket dipilih','Mock interview pendukung','Offline: camp, modul, merchandise kaos, tote bag, dan gantungan kunci, serta sertifikat fisik setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: modul, rekaman sesuai ketentuan program, dan e-sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: sertifikat fisik (hard certificate) bisa dikirim, ongkos kirim ditanggung peserta; tidak termasuk camp dan merchandise fisik'],
    excludes: ['Skor resmi','Jaminan lolos seleksi','Biaya pendaftaran tes resmi','Makan peserta individu hanya bila diminta, dengan biaya dan ketentuan yang dikonfirmasi tertulis; transport belum termasuk'],
    variants: [
      ...reguler('skor', [[8, 599000], [12, 849000], [20, 1249000]], [[8, 799000], [12, 1099000], [20, 1599000]]),
      ...privateWhvSkor('skor'),
    ],
  },
  {
    slug: 'foundation-speaking', name: 'Foundation Speaking', short: 'Foundation',
    tagline: 'Masih di level dasar? Bangun kalimat dan keberanian menjawab dulu di sini.',
    description: 'Baru mulai belajar bahasa Inggris, atau sudah lama tidak praktik? Kelas ini memperkuat kalimat dasar, kosakata harian, dan keberanian menjawab pertanyaan pendek. Setelah itu peserta bisa lanjut ke Speaking for Work & Interview.',
    duration: '8, 12, atau 20 pertemuan', level: 'Beginner',
    priceNote: 'harga per peserta; online dan offline terpisah',
    sessions: 'Reguler 90 menit/pertemuan · Private 60 menit/sesi', ratio: 'Reguler maks. 8 peserta · Private 1 peserta',
    icon: 'grammar', color: 'teal', track: 'Program utama · Persiapan dasar', code: '[EB-A1]', image: '/images/gallery-3.jpg', imageAlt: 'Peserta Foundation Speaking berfoto bersama di depan area belajar English Booster Pare',
    highlights: ['Kalimat dasar yang dipakai berulang','Kosakata diri, keluarga, dan kerja','Latihan tanya-jawab pendek','Rekomendasi naik level'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Kalimat inti', detail: 'Pola kalimat sederhana untuk memperkenalkan diri dan aktivitas.' },
      { week: 'Tahap 2', focus: 'Tanya-jawab', detail: 'Menjawab pertanyaan pendek tanpa menerjemahkan kata demi kata.' },
      { week: 'Tahap 3', focus: 'Cerita singkat', detail: 'Menceritakan pengalaman dan rencana dengan urutan jelas.' },
      { week: 'Tahap 4', focus: 'Cek kesiapan', detail: 'Menilai apakah peserta siap masuk program utama atau perlu penguatan lagi.' },
    ],
    outcome: 'Peserta bisa memperkenalkan diri, menjawab pertanyaan pendek, dan bercerita singkat dalam bahasa Inggris.',
    includes: ['Latihan speaking dasar','Evaluasi kesiapan','Rekomendasi program lanjutan','Offline: camp, modul, merchandise kaos, tote bag, dan gantungan kunci, serta sertifikat fisik setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: modul, rekaman sesuai ketentuan program, dan e-sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Online: sertifikat fisik (hard certificate) bisa dikirim, ongkos kirim ditanggung peserta; tidak termasuk camp dan merchandise fisik'],
    excludes: ['Jaminan naik level dalam waktu tertentu','Biaya program lanjutan','Makan peserta individu hanya bila diminta, dengan biaya dan ketentuan yang dikonfirmasi tertulis; transport belum termasuk'],
    variants: [
      ...reguler('foundation', [[8, 399000], [12, 549000], [20, 799000]], [[8, 549000], [12, 749000], [20, 1099000]]),
      ...privateSpeakingFoundation('foundation'),
    ],
  },
  {
    slug: 'rombongan-sekolah-institusi', name: 'Rombongan Sekolah & Institusi', short: 'Rombongan',
    tagline: 'English Camp 2 minggu untuk rombongan sekolah, atau Career English Day di sekolahmu.',
    description: 'Program untuk rombongan sekolah dan institusi: English Camp 2 minggu dengan pilihan Camp Standard, VIP, dan VVIP per siswa, serta Career English Day. Susunan kegiatan mengikuti jumlah peserta, usia, tujuan, permintaan sekolah, dan kalender sekolah. Rombongan hospitality diarahkan ke SAIL Academy Pare — Sekolah Hospitality & Kapal Pesiar.',
    duration: 'English Camp 2 minggu · Career English Day sesuai proposal', level: 'Sekolah/institusi',
    priceNote: 'English Camp per siswa; harga menyesuaikan permintaan dan jumlah peserta',
    sessions: '5 kelas/hari atau sesuai permintaan sekolah · Senin–Kamis belajar, Jumat exam', ratio: 'Rombongan sekolah/institusi',
    icon: 'business', color: 'navy', track: 'Untuk rombongan', code: '[EB-B]', image: '/images/about.jpg', imageAlt: 'Rombongan peserta dan pendamping berfoto bersama untuk program sekolah dan institusi English Booster Pare',
    highlights: ['English Camp 2 minggu: Standard, VIP, atau VVIP','5 kelas per hari atau sesuai permintaan sekolah','Makan 3×, tea break 2×, dan laundry','Kelas pendamping gratis dan outing standard'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Kebutuhan sekolah', detail: 'Jumlah peserta, jenjang, tujuan, tanggal, pilihan tier camp, dan permintaan khusus.' },
      { week: 'Tahap 2', focus: 'Proposal', detail: 'Rundown, fasilitas tier, pendamping, harga final, dan hal yang belum termasuk ditulis jelas.' },
      { week: 'Tahap 3', focus: 'Pelaksanaan', detail: 'English Camp: Senin–Kamis belajar, Jumat exam, dengan 5 kelas per hari atau sesuai permintaan sekolah. Career English Day mengikuti rundown proposal.' },
      { week: 'Tahap 4', focus: 'Laporan', detail: 'Dokumentasi dan ringkasan kegiatan untuk sekolah.' },
    ],
    outcome: 'Sekolah menerima proposal tertulis berisi rundown, fasilitas, dan harga final sebelum memutuskan.',
    includes: ['Proposal dan rundown tertulis','English Camp 2 minggu: camp English area dan Wi-Fi','Modul dan merchandise kaos, notebook, gantungan kunci, dan tote bag','5 kelas per hari atau sesuai permintaan sekolah; Senin–Kamis belajar, Jumat exam','Kelas pendamping gratis dan outing standard','Makan 3×, tea break 2×, dan laundry','Sertifikat fisik English Booster/LKP setelah menyelesaikan program dan penilaian sesuai ketentuan','Dokumentasi sesuai kesepakatan'],
    excludes: ['Transport belum termasuk','Harga English Camp menyesuaikan permintaan dan jumlah peserta; harga final tertulis di proposal','Sertifikat fisik English Booster/LKP bukan sertifikat SK Diknas','Kebutuhan di luar fasilitas tier dan rincian proposal'],
    variants: [
      {
        id: 'rombongan-english-camp-standard', label: 'English Camp Standard',
        format: 'Rombongan', mode: 'Offline', sessions: null, minutes: null,
        participants: '2 minggu · 3–5 siswa/kamar', price: 1860000,
        unit: 'per siswa', checkout: false,
      },
      {
        id: 'rombongan-english-camp-vip', label: 'English Camp VIP',
        format: 'Rombongan', mode: 'Offline', sessions: null, minutes: null,
        participants: '2 minggu · maks. 6 siswa/kamar', price: 2260000,
        unit: 'per siswa', checkout: false,
      },
      {
        id: 'rombongan-english-camp-vvip', label: 'English Camp VVIP',
        format: 'Rombongan', mode: 'Offline', sessions: null, minutes: null,
        participants: '2 minggu · maks. 2 siswa/kamar eksklusif', price: 2660000,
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

/** Fasilitas bersama dan pembeda kamar English Camp rombongan 2 minggu. */
export const englishCampDetails = {
  shared: [
    'Camp English area',
    'Wi-Fi',
    'Modul',
    'Merchandise kaos, notebook, gantungan kunci, dan tote bag',
    'Sertifikat fisik English Booster/LKP sesuai ketentuan',
    'Outing standard',
    '5 kelas per hari atau sesuai permintaan sekolah',
    'Senin–Kamis belajar, Jumat exam',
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
  note: 'Harga English Camp per siswa menyesuaikan permintaan dan jumlah peserta; harga final ditulis dalam proposal sebelum pembayaran. Transport belum termasuk.',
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

/** Varian reguler termurah per mode, untuk ringkasan kartu program. */
export const startingReguler = (program: Program, mode: 'Online' | 'Offline') =>
  program.variants
    .filter((v) => v.format === 'Reguler' && v.mode === mode)
    .sort((a, b) => a.price - b.price)[0];

/** Ringkasan satu baris, mis. untuk daftar program di halaman pendaftaran. */
export const priceSummary = (program: Program) => {
  const online = startingReguler(program, 'Online');
  const offline = startingReguler(program, 'Offline');
  if (online && offline) {
    return `Online ${online.sessions}× ${formatPrice(online.price)} · Offline ${offline.sessions}× ${formatPrice(offline.price)}`;
  }
  return program.variants.map((v) => `${v.label} ${v.priceFrom ? 'mulai ' : ''}${formatPrice(v.price)} ${v.unit}`).join(' · ');
};
