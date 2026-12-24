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
    tagline: 'Berani bicara saat dinilai pewawancara.',
    description: 'Program utama English Booster Pare untuk pencari kerja yang paham dasar bahasa Inggris tetapi masih kaku saat harus menjawab. Latihan diarahkan ke perkenalan diri, pengalaman, kekuatan, situasi kerja, dan pertanyaan interview yang sering membuat peserta berhenti di tengah jawaban.',
    duration: '8, 12, atau 20 pertemuan', level: 'Online atau offline · level awal dipetakan',
    priceNote: 'harga per peserta; online dan offline terpisah',
    sessions: 'Reguler 90 menit/pertemuan · Private 60 menit/sesi', ratio: 'Reguler maks. 8 peserta · Private 1 peserta',
    icon: 'speak', color: 'red', popular: true, track: 'Program utama', code: '[EB-A1]', image: '/images/gallery-1.jpg', imageAlt: 'Peserta program Speaking for Work and Interview berlatih berbicara di depan kelas English Booster Pare',
    highlights: ['Rekaman mock interview awal dan akhir','Rubrik speaking yang bisa dibaca peserta','CV bahasa Inggris hasil pendampingan','Laporan progres dan rekomendasi latihan'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Peta awal', detail: 'Mock interview awal, perkenalan diri, dan target jawaban yang realistis.' },
      { week: 'Tahap 2', focus: 'Pengalaman & kekuatan', detail: 'Menyusun cerita pengalaman, skill, dan alasan melamar tanpa menghafal naskah kaku.' },
      { week: 'Tahap 3', focus: 'Situasi kerja', detail: 'Menjawab pertanyaan situasional, menjelaskan masalah, dan meminta klarifikasi dengan sopan.' },
      { week: 'Tahap 4', focus: 'Mock interview akhir', detail: 'Simulasi penuh, penilaian rubrik, perbaikan CV, dan rencana latihan setelah program.' },
    ],
    outcome: 'Peserta mempunyai rekaman awal–akhir, rubrik, CV bahasa Inggris, dan laporan progres sebagai bukti proses belajar.',
    includes: ['Reguler maks. 8 peserta atau private 1 peserta','Mock interview awal–akhir','Rubrik speaking','Pendampingan CV bahasa Inggris','Laporan progres','Kelas online: modul dan rekaman sesuai ketentuan program','Sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Program offline: camp dan merchandise kaos, tote bag, dan gantungan kunci','Program online tidak termasuk camp dan merchandise fisik'],
    excludes: ['Jaminan diterima kerja','Biaya tes resmi','Makan peserta individu hanya by request dengan biaya dan ketentuan yang dikonfirmasi tertulis; transport belum termasuk'],
    variants: [
      ...reguler('speaking', [[8, 499000], [12, 699000], [20, 999000]], [[8, 699000], [12, 999000], [20, 1499000]]),
      ...privateSpeakingFoundation('speaking'),
    ],
  },
  {
    slug: 'whv-ready', name: 'WHV-Ready', short: 'WHV-Ready',
    tagline: 'Siapkan skor, speaking kerja, dan berkas dengan urutan yang benar.',
    description: 'Pendampingan untuk calon Working Holiday Visa yang perlu mengejar skor bahasa, berlatih speaking untuk kerja, dan memahami checklist dokumen. Program ini membantu persiapan; keputusan ballot, visa, dan pekerjaan tetap berada di pihak berwenang dan pemberi kerja.',
    duration: '12 atau 20 pertemuan', level: 'Target IELTS General/PTE di atas minimum',
    priceNote: 'harga per peserta; online dan offline terpisah',
    sessions: 'Reguler 90 menit/pertemuan · Private 60 menit/sesi', ratio: 'Reguler maks. 8 peserta · Private 1 peserta',
    icon: 'ielts', color: 'navy', popular: true, track: 'Program utama', code: '[EB-A2]', image: '/images/gallery-2.jpg', imageAlt: 'Peserta WHV-Ready berdiskusi dan mencatat rencana persiapan bahasa Inggris dalam kelompok kecil',
    highlights: ['Audit kelayakan dan checklist dokumen','Target skor di atas batas minimum','Speaking untuk situasi kerja','Rencana belajar yang terukur'],
    curriculum: [
      { week: 'Fase 1', focus: 'Audit & diagnosis', detail: 'Memeriksa target, level bahasa, tenggat, dan dokumen yang perlu disiapkan.' },
      { week: 'Fase 2', focus: 'Skor bahasa', detail: 'Latihan terarah menuju IELTS General Training atau PTE sesuai kebutuhan peserta.' },
      { week: 'Fase 3', focus: 'Speaking kerja', detail: 'Perkenalan, pengalaman, keselamatan kerja, dan komunikasi dengan supervisor.' },
      { week: 'Fase 4', focus: 'Simulasi & checklist akhir', detail: 'Mock test/interview, evaluasi jarak ke target, dan daftar tindak lanjut.' },
    ],
    outcome: 'Peserta memahami jarak ke target skor, mempunyai rencana persiapan, dan lebih siap mengikuti proses WHV tanpa janji hasil pihak ketiga.',
    includes: ['Audit kelayakan','Checklist dokumen','Latihan skor dan speaking kerja','Evaluasi progres','Kelas online: modul dan rekaman sesuai ketentuan program','Sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Program offline: camp dan merchandise kaos, tote bag, dan gantungan kunci','Program online tidak termasuk camp dan merchandise fisik'],
    excludes: ['Jaminan ballot atau visa','Jaminan pekerjaan','Biaya tes resmi, paspor, medikal, dan pengajuan visa','Makan peserta individu hanya by request dengan biaya dan ketentuan yang dikonfirmasi tertulis; transport belum termasuk'],
    variants: [
      ...reguler('whv', [[12, 1699000], [20, 2499000]], [[12, 1999000], [20, 2999000]]),
      ...privateWhvSkor('whv'),
    ],
  },
  {
    slug: 'skor-karier-toeic-toefl', name: 'Skor Karier TOEIC/TOEFL + Interview', short: 'Skor Karier',
    tagline: 'Sprint skor yang tetap melatih cara menjawab.',
    description: 'Sprint pendukung untuk kebutuhan seleksi kerja atau syarat karier. Fokusnya diagnosis kelemahan, strategi bagian tes, latihan terarah, dan interview singkat agar skor tidak berdiri sendiri tanpa kemampuan bicara.',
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
    includes: ['Diagnosis awal','Latihan terarah','Simulasi/prediction bila paket dipilih','Mock interview pendukung','Kelas online: modul dan rekaman sesuai ketentuan program','Sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Program offline: camp dan merchandise kaos, tote bag, dan gantungan kunci','Program online tidak termasuk camp dan merchandise fisik'],
    excludes: ['Skor resmi','Jaminan lolos seleksi','Biaya pendaftaran tes resmi','Makan peserta individu hanya by request dengan biaya dan ketentuan yang dikonfirmasi tertulis; transport belum termasuk'],
    variants: [
      ...reguler('skor', [[8, 599000], [12, 849000], [20, 1249000]], [[8, 799000], [12, 1099000], [20, 1599000]]),
      ...privateWhvSkor('skor'),
    ],
  },
  {
    slug: 'foundation-speaking', name: 'Foundation Speaking', short: 'Foundation',
    tagline: 'Bangun dasar sebelum masuk kelas interview.',
    description: 'Kelas persiapan untuk peserta yang masih perlu memperkuat kalimat dasar, kosakata harian, dan keberanian menjawab. Tujuannya bukan mengejar materi sulit, tetapi membuat peserta siap naik ke Speaking for Work & Interview.',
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
    outcome: 'Peserta lebih siap mengikuti kelas speaking kerja dan interview.',
    includes: ['Latihan speaking dasar','Evaluasi kesiapan','Rekomendasi program lanjutan','Kelas online: modul dan rekaman sesuai ketentuan program','Sertifikat setelah menyelesaikan program dan penilaian sesuai ketentuan','Program offline: camp dan merchandise kaos, tote bag, dan gantungan kunci','Program online tidak termasuk camp dan merchandise fisik'],
    excludes: ['Jaminan naik level dalam waktu tertentu','Biaya program lanjutan','Makan peserta individu hanya by request dengan biaya dan ketentuan yang dikonfirmasi tertulis; transport belum termasuk'],
    variants: [
      ...reguler('foundation', [[8, 399000], [12, 549000], [20, 799000]], [[8, 549000], [12, 749000], [20, 1099000]]),
      ...privateSpeakingFoundation('foundation'),
    ],
  },
  {
    slug: 'rombongan-sekolah-institusi', name: 'Rombongan Sekolah & Institusi', short: 'Rombongan',
    tagline: 'English Camp dan Career English Day untuk rombongan.',
    description: 'Program untuk rombongan sekolah dan institusi: English Camp umum, Career English Day, dan kegiatan bahasa Inggris rombongan yang disusun mengikuti jumlah peserta, usia, tujuan, dan kalender sekolah. Rombongan hospitality diarahkan ke SAIL Academy Pare — Sekolah Hospitality & Kapal Pesiar.',
    duration: 'Sesuai proposal', level: 'Sekolah/institusi',
    priceNote: 'harga mulai; harga final melalui proposal tertulis',
    sessions: 'Sesuai rundown tertulis', ratio: 'Rombongan',
    icon: 'business', color: 'navy', track: 'Untuk rombongan', code: '[EB-B]', image: '/images/about.jpg', imageAlt: 'Rombongan peserta dan pendamping berfoto bersama untuk program sekolah dan institusi English Booster Pare',
    highlights: ['Rundown dan kebutuhan guru pendamping tertulis','English Camp umum atau Career English Day','Dokumentasi dan laporan kegiatan','Proposal sebelum pembayaran'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Kebutuhan sekolah', detail: 'Jumlah peserta, jenjang, tujuan, tanggal, dan batas anggaran.' },
      { week: 'Tahap 2', focus: 'Proposal', detail: 'Rundown, fasilitas, pendamping, harga, dan hal yang belum termasuk ditulis jelas.' },
      { week: 'Tahap 3', focus: 'Pelaksanaan', detail: 'Kegiatan speaking dan career English sesuai kesepakatan.' },
      { week: 'Tahap 4', focus: 'Laporan', detail: 'Dokumentasi dan ringkasan kegiatan untuk sekolah.' },
    ],
    outcome: 'Sekolah menerima proposal tertulis sebelum memutuskan, bukan harga lisan yang berubah di tengah jalan.',
    includes: ['Proposal tertulis','Rundown kegiatan','Dokumentasi sesuai kesepakatan','Sertifikat setelah menyelesaikan kegiatan dan penilaian sesuai ketentuan','Program offline rombongan: camp dan merchandise kaos, tote bag, dan gantungan kunci untuk peserta','Makan rombongan mengikuti rincian proposal atau by request dengan biaya dan ketentuan yang dikonfirmasi tertulis'],
    excludes: ['Transportasi dari kota asal kecuali tertulis di proposal','Konsumsi di luar rincian proposal atau permintaan tambahan yang belum dikonfirmasi tertulis'],
    variants: [
      {
        id: 'rombongan-career-english-day', label: 'Career English Day',
        format: 'Rombongan', mode: 'Di sekolah / Pare', sessions: null, minutes: null,
        participants: 'Min. 50 peserta', price: 3000000, priceFrom: true,
        unit: 'per rombongan', minimum: 50, checkout: false,
      },
      {
        id: 'rombongan-english-camp', label: 'English Camp',
        format: 'Rombongan', mode: 'Di sekolah / Pare', sessions: null, minutes: null,
        participants: 'Min. 25 siswa', price: 895000, priceFrom: true,
        unit: 'per siswa', minimum: 25, checkout: false,
      },
    ],
  },
];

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
  return program.variants.map((v) => `${v.label} mulai ${formatPrice(v.price)} ${v.unit}`).join(' · ');
};
