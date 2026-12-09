export type Program = {
  slug: string;
  name: string;
  short: string;
  tagline: string;
  description: string;
  duration: string;
  level: string;
  price: string;
  /**
   * Numeric price in whole rupiah — the single source of truth for anything
   * that computes money (Midtrans `gross_amount`, DP, totals).
   *
   * `price` stays the human-formatted string for display only; deriving
   * numbers by parsing it is fragile and Midtrans requires a JSON integer.
   */
  priceAmount: number;
  priceNote: string;
  sessions: string;
  ratio: string;
  icon: 'speak' | 'grammar' | 'ielts' | 'toefl' | 'kids' | 'business';
  color: 'blue' | 'red' | 'teal' | 'navy';
  highlights: string[];
  curriculum: { week: string; focus: string; detail: string }[];
  outcome: string;
  popular?: boolean;
};

export const programs: Program[] = [
  {
    slug: 'speaking-intensive',
    name: 'Speaking Intensive',
    short: 'Speaking',
    tagline: 'Berani ngomong dari hari pertama.',
    description:
      'Program paling diminati di English Booster. Fokus penuh pada kelancaran berbicara melalui daily conversation, role play, dan public speaking practice. Setiap hari kamu wajib tampil bicara — bukan sekadar mendengar teori.',
    duration: '2 minggu / 1 bulan',
    level: 'Beginner – Intermediate',
    price: 'Rp650.000',
    priceAmount: 650000,
    priceNote: 'per 2 minggu',
    sessions: '20 sesi',
    ratio: '1 : 8',
    icon: 'speak',
    color: 'blue',
    popular: true,
    highlights: [
      'Daily conversation 90 menit setiap hari',
      'Speaking partner & English area 24 jam',
      'Role play situasi nyata: kampus, kantor, traveling',
      'Rekaman audio + feedback tutor per sesi',
    ],
    curriculum: [
      { week: 'Minggu 1', focus: 'Fondasi & Kepercayaan Diri', detail: 'Pronunciation drill, daily expression, memperkenalkan diri, dan mengatasi rasa takut salah.' },
      { week: 'Minggu 2', focus: 'Situasi Sehari-hari', detail: 'Belanja, memesan makanan, bertanya arah, telepon, dan small talk dengan native speaker.' },
      { week: 'Minggu 3', focus: 'Diskusi & Opini', detail: 'Menyampaikan pendapat, debat ringan, presentasi singkat, dan menjawab pertanyaan spontan.' },
      { week: 'Minggu 4', focus: 'Performance & Evaluasi', detail: 'Public speaking, mock interview, dan final speaking assessment dengan sertifikat.' },
    ],
    outcome: 'Mampu berbicara 5–8 menit tanpa jeda panjang pada topik sehari-hari dengan pronunciation yang jelas.',
  },
  {
    slug: 'grammar-fundamental',
    name: 'Grammar Fundamental',
    short: 'Grammar',
    tagline: 'Struktur kalimat yang benar, sekali paham.',
    description:
      'Banyak orang bisa bicara tapi takut salah. Program ini membongkar 16 tenses dan struktur kalimat inti dengan pendekatan pola, bukan hafalan. Cocok untuk kamu yang ingin tulisan dan ucapan lebih akurat.',
    duration: '2 minggu',
    level: 'Beginner – Pre-Intermediate',
    price: 'Rp550.000',
    priceAmount: 550000,
    priceNote: 'per 2 minggu',
    sessions: '16 sesi',
    ratio: '1 : 10',
    icon: 'grammar',
    color: 'teal',
    highlights: [
      'Peta 16 tenses dalam satu diagram',
      'Latihan menulis & koreksi personal',
      'Error analysis: kesalahan umum orang Indonesia',
      'Kuis harian dengan skor progres',
    ],
    curriculum: [
      { week: 'Minggu 1', focus: 'Core Tenses', detail: 'Present, past, future, dan present perfect — kapan dipakai, bukan sekadar rumus.' },
      { week: 'Minggu 2', focus: 'Kalimat Kompleks', detail: 'Passive voice, conditional, relative clause, dan reported speech.' },
    ],
    outcome: 'Mampu menulis paragraf 150 kata dengan kesalahan tata bahasa minimal dan memahami struktur bacaan akademik.',
  },
  {
    slug: 'ielts-preparation',
    name: 'IELTS Preparation',
    short: 'IELTS',
    tagline: 'Target band score yang terukur.',
    description:
      'Persiapan IELTS untuk studi dan migrasi. Kamu akan menguasai keempat skill dengan simulasi tes penuh, analisis kesalahan, dan strategi time management per section.',
    duration: '1 bulan (intensif)',
    level: 'Intermediate – Advanced',
    price: 'Rp1.850.000',
    priceAmount: 1850000,
    priceNote: 'per 1 bulan',
    sessions: '32 sesi + 2 mock test',
    ratio: '1 : 6',
    icon: 'ielts',
    color: 'red',
    highlights: [
      '2 kali full mock test dengan feedback band score',
      'Strategi Writing Task 1 & 2 dengan template terbukti',
      'Speaking simulation dengan examiner berpengalaman',
      'Latihan listening dari materi otentik Cambridge',
    ],
    curriculum: [
      { week: 'Minggu 1', focus: 'Diagnostic & Listening', detail: 'Tes awal untuk memetakan band score, lalu strategi listening section 1–4.' },
      { week: 'Minggu 2', focus: 'Reading & Vocabulary', detail: 'Skimming, scanning, True/False/Not Given, dan academic word list.' },
      { week: 'Minggu 3', focus: 'Writing Task 1 & 2', detail: 'Deskripsi grafik, struktur esai argumentatif, dan koherensi paragraf.' },
      { week: 'Minggu 4', focus: 'Speaking & Full Mock', detail: 'Part 1–3 speaking, simulasi tes penuh, dan rencana perbaikan personal.' },
    ],
    outcome: 'Rata-rata alumni naik 1.0–1.5 band dari skor awal, dengan target minimum band 6.5.',
  },
  {
    slug: 'toefl-preparation',
    name: 'TOEFL ITP Preparation',
    short: 'TOEFL',
    tagline: 'Skor tinggi untuk syarat akademik.',
    description:
      'Dirancang untuk mahasiswa dan pelamar beasiswa yang butuh skor TOEFL ITP. Fokus pada listening comprehension, structure & written expression, dan reading comprehension.',
    duration: '3 minggu',
    level: 'Intermediate',
    price: 'Rp1.250.000',
    priceAmount: 1250000,
    priceNote: 'per 3 minggu',
    sessions: '24 sesi + 1 mock test',
    ratio: '1 : 8',
    icon: 'toefl',
    color: 'navy',
    highlights: [
      'Pembahasan 500+ soal pola TOEFL',
      'Trik structure & written expression',
      'Speed reading untuk section reading',
      'Simulasi tes dengan skor prediksi',
    ],
    curriculum: [
      { week: 'Minggu 1', focus: 'Listening', detail: 'Part A short dialogue, Part B conversation, Part C talks — strategi menangkap kunci.' },
      { week: 'Minggu 2', focus: 'Structure', detail: 'Subject-verb agreement, clause, parallel structure, dan pola error tersering.' },
      { week: 'Minggu 3', focus: 'Reading & Mock', detail: 'Main idea, inference, vocabulary in context, lalu full mock test.' },
    ],
    outcome: 'Siap menghadapi TOEFL ITP dengan target skor 500–550+.',
  },
  {
    slug: 'english-for-kids',
    name: 'English for Kids & Teens',
    short: 'Kids',
    tagline: 'Belajar sambil bermain, tanpa tekanan.',
    description:
      'Kelas ceria untuk usia 7–15 tahun. Materi disampaikan lewat games, story telling, dan project sederhana agar anak terbiasa mendengar dan berbicara bahasa Inggris sejak dini.',
    duration: '1 bulan (8 sesi)',
    level: 'Kids & Teens',
    price: 'Rp450.000',
    priceAmount: 450000,
    priceNote: 'per bulan',
    sessions: '8 sesi',
    ratio: '1 : 6',
    icon: 'kids',
    color: 'red',
    highlights: [
      'Metode belajar berbasis permainan',
      'Story telling & show and tell',
      'Laporan progres bulanan untuk orang tua',
      'Grup kelas kecil maksimal 6 anak',
    ],
    curriculum: [
      { week: 'Minggu 1–2', focus: 'Listening & Vocabulary', detail: 'Lagu, cerita bergambar, dan kosakata tematik (hewan, keluarga, warna).' },
      { week: 'Minggu 3–4', focus: 'Speaking & Show', detail: 'Show and tell, role play sederhana, dan mini performance di akhir bulan.' },
    ],
    outcome: 'Anak percaya diri memperkenalkan diri dan bercerita singkat dalam bahasa Inggris.',
  },
  {
    slug: 'business-english',
    name: 'Business English',
    short: 'Business',
    tagline: 'Komunikasi profesional di dunia kerja.',
    description:
      'Untuk profesional yang butuh bahasa Inggris di meeting, email, dan presentasi. Materi disesuaikan dengan industri peserta melalui need analysis di awal program.',
    duration: '1 bulan',
    level: 'Intermediate – Advanced',
    price: 'Rp1.100.000',
    priceAmount: 1100000,
    priceNote: 'per bulan',
    sessions: '16 sesi',
    ratio: '1 : 6',
    icon: 'business',
    color: 'blue',
    highlights: [
      'Email & report writing profesional',
      'Meeting, negosiasi, dan presentasi',
      'Mock interview kerja & beasiswa',
      'Need analysis per peserta di sesi pertama',
    ],
    curriculum: [
      { week: 'Minggu 1', focus: 'Professional Writing', detail: 'Struktur email, tone, follow-up, dan laporan singkat.' },
      { week: 'Minggu 2', focus: 'Meetings', detail: 'Membuka diskusi, menyampaikan pendapat, menolak dengan sopan, dan taking minutes.' },
      { week: 'Minggu 3', focus: 'Presentation', detail: 'Membuka presentasi, menjelaskan data, menangani pertanyaan.' },
      { week: 'Minggu 4', focus: 'Interview & Simulation', detail: 'Mock interview, feedback, dan simulasi meeting lintas divisi.' },
    ],
    outcome: 'Mampu memimpin meeting dan presentasi berbahasa Inggris dengan percaya diri.',
  },
];

export const programBySlug = (slug: string) => programs.find((p) => p.slug === slug);
