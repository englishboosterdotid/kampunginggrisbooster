export type Program = {
  slug: string; name: string; short: string; tagline: string; description: string;
  duration: string; level: string; price: string; priceAmount: number; priceNote: string;
  sessions: string; ratio: string; icon: 'speak'|'grammar'|'ielts'|'toefl'|'kids'|'business';
  color: 'blue'|'red'|'teal'|'navy'; highlights: string[];
  curriculum: { week: string; focus: string; detail: string }[]; outcome: string;
  popular?: boolean; track: string; focusShare: string; code: string; image: string; imageAlt: string;
  includes: string[]; excludes: string[];
};

export const programs: Program[] = [
  {
    slug: 'speaking-kerja-interview', name: 'Speaking for Work & Interview', short: 'Speaking Kerja',
    tagline: 'Berani bicara saat dinilai pewawancara.',
    description: 'Program flagship English Booster Pare untuk pencari kerja yang paham dasar bahasa Inggris tetapi masih kaku saat harus menjawab. Latihan diarahkan ke perkenalan diri, pengalaman, kekuatan, situasi kerja, dan pertanyaan interview yang sering membuat peserta berhenti di tengah jawaban.',
    duration: '4 minggu', level: 'Online/hybrid · level awal dipetakan', price: 'Rp999.000–1.499.000', priceAmount: 999000,
    priceNote: 'harga pilot periode pembukaan', sessions: 'Jadwal cohort dikonfirmasi admin', ratio: 'Maks. 8 peserta',
    icon: 'speak', color: 'red', popular: true, track: 'Jalur A · Flagship', focusShare: '60% fokus promosi', code: '[EB-A1]', image: '/images/gallery-1.jpg', imageAlt: 'Peserta program Speaking for Work and Interview berlatih berbicara di depan kelas English Booster Pare',
    highlights: ['Rekaman mock interview awal dan akhir','Rubrik speaking yang bisa dibaca peserta','CV bahasa Inggris hasil pendampingan','Laporan progres dan rekomendasi latihan'],
    curriculum: [
      { week: 'Minggu 1', focus: 'Peta awal', detail: 'Mock interview awal, perkenalan diri, dan target jawaban yang realistis.' },
      { week: 'Minggu 2', focus: 'Pengalaman & kekuatan', detail: 'Menyusun cerita pengalaman, skill, dan alasan melamar tanpa menghafal naskah kaku.' },
      { week: 'Minggu 3', focus: 'Situasi kerja', detail: 'Menjawab pertanyaan situasional, menjelaskan masalah, dan meminta klarifikasi dengan sopan.' },
      { week: 'Minggu 4', focus: 'Mock interview akhir', detail: 'Simulasi penuh, penilaian rubrik, perbaikan CV, dan rencana latihan setelah program.' },
    ],
    outcome: 'Peserta mempunyai rekaman awal–akhir, rubrik, CV bahasa Inggris, dan laporan progres sebagai bukti proses belajar.',
    includes: ['Kelas kecil maksimal 8 peserta','Mock interview awal–akhir','Rubrik speaking','Pendampingan CV bahasa Inggris','Laporan progres'],
    excludes: ['Jaminan diterima kerja','Biaya tes resmi','Transportasi dan tempat tinggal bila memilih hadir di Pare'],
  },
  {
    slug: 'whv-ready', name: 'WHV-Ready', short: 'WHV-Ready',
    tagline: 'Siapkan skor, speaking kerja, dan berkas dengan urutan yang benar.',
    description: 'Pendampingan 8–12 minggu untuk calon Working Holiday Visa yang perlu mengejar skor bahasa, berlatih speaking untuk kerja, dan memahami checklist dokumen. Program ini membantu persiapan; keputusan ballot, visa, dan pekerjaan tetap berada di pihak berwenang dan pemberi kerja.',
    duration: '8–12 minggu', level: 'Target IELTS General/PTE di atas minimum', price: 'Rp2.499.000–2.990.000', priceAmount: 2499000,
    priceNote: 'harga pilot periode pembukaan', sessions: 'Jadwal mengikuti level awal', ratio: 'Kelas kecil',
    icon: 'ielts', color: 'navy', popular: true, track: 'Jalur A · Flagship', focusShare: '60% fokus promosi', code: '[EB-A2]', image: '/images/gallery-2.jpg', imageAlt: 'Peserta WHV-Ready berdiskusi dan mencatat rencana persiapan bahasa Inggris dalam kelompok kecil',
    highlights: ['Audit kelayakan dan checklist dokumen','Target skor di atas batas minimum','Speaking untuk situasi kerja','Rencana belajar mingguan yang terukur'],
    curriculum: [
      { week: 'Fase 1', focus: 'Audit & diagnosis', detail: 'Memeriksa target, level bahasa, tenggat, dan dokumen yang perlu disiapkan.' },
      { week: 'Fase 2', focus: 'Skor bahasa', detail: 'Latihan terarah menuju IELTS General Training atau PTE sesuai kebutuhan peserta.' },
      { week: 'Fase 3', focus: 'Speaking kerja', detail: 'Perkenalan, pengalaman, keselamatan kerja, dan komunikasi dengan supervisor.' },
      { week: 'Fase 4', focus: 'Simulasi & checklist akhir', detail: 'Mock test/interview, evaluasi jarak ke target, dan daftar tindak lanjut.' },
    ],
    outcome: 'Peserta memahami jarak ke target skor, mempunyai rencana persiapan, dan lebih siap mengikuti proses WHV tanpa janji hasil pihak ketiga.',
    includes: ['Audit kelayakan','Checklist dokumen','Latihan skor dan speaking kerja','Evaluasi progres'],
    excludes: ['Jaminan ballot atau visa','Jaminan pekerjaan','Biaya tes resmi, paspor, medikal, dan pengajuan visa'],
  },
  {
    slug: 'skor-karier-toeic-toefl', name: 'Skor Karier TOEIC/TOEFL + Interview', short: 'Skor Karier',
    tagline: 'Sprint skor yang tetap melatih cara menjawab.',
    description: 'Sprint pendukung untuk kebutuhan seleksi kerja atau syarat karier. Fokusnya diagnosis kelemahan, strategi bagian tes, latihan terarah, dan interview singkat agar skor tidak berdiri sendiri tanpa kemampuan bicara.',
    duration: 'Mengikuti tenggat seleksi', level: 'Diagnosis awal menentukan materi', price: 'Rp750.000–1.250.000', priceAmount: 750000,
    priceNote: 'harga pilot; paket skor + interview dikonfirmasi admin', sessions: 'Sprint terjadwal', ratio: 'Kelas kecil',
    icon: 'toefl', color: 'blue', track: 'Jalur C · Sprint pendukung', focusShare: '15% fokus promosi', code: '[EB-C]', image: '/images/gallery-4.jpg', imageAlt: 'Tutor mendampingi peserta Skor Karier TOEIC dan TOEFL berlatih menjawab pertanyaan interview',
    highlights: ['Diagnosis per bagian tes','Latihan pada kelemahan utama','Strategi waktu dan tipe soal','Mock interview pendukung'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Diagnosis', detail: 'Memetakan skor awal, tenggat, dan bagian yang paling menghambat.' },
      { week: 'Tahap 2', focus: 'Latihan terarah', detail: 'Mengerjakan tipe soal prioritas dengan pembahasan kesalahan.' },
      { week: 'Tahap 3', focus: 'Simulasi', detail: 'Latihan berwaktu dan evaluasi jarak ke target.' },
      { week: 'Tahap 4', focus: 'Interview', detail: 'Menyiapkan jawaban kerja yang ringkas dan jelas.' },
    ],
    outcome: 'Peserta mengetahui kelemahan utama, jarak ke target, dan langkah latihan berikutnya sebelum tes resmi.',
    includes: ['Diagnosis awal','Latihan terarah','Simulasi/prediction bila paket dipilih','Mock interview pendukung'],
    excludes: ['Skor resmi','Jaminan lolos seleksi','Biaya pendaftaran tes resmi'],
  },
  {
    slug: 'foundation-speaking', name: 'Foundation Speaking', short: 'Foundation',
    tagline: 'Bangun dasar sebelum masuk kelas interview.',
    description: 'Feeder Jalur A untuk peserta yang masih perlu memperkuat kalimat dasar, kosakata harian, dan keberanian menjawab. Tujuannya bukan mengejar materi sulit, tetapi membuat peserta siap naik ke Speaking for Work & Interview.',
    duration: 'Disesuaikan hasil cek level', level: 'Beginner', price: 'Tanya admin', priceAmount: 0,
    priceNote: 'harga mengikuti durasi dan format', sessions: 'Jadwal cohort dikonfirmasi admin', ratio: 'Kelas kecil',
    icon: 'grammar', color: 'teal', track: 'Jalur A · Feeder', focusShare: 'Di dalam flagship', code: '[EB-A1]', image: '/images/gallery-3.jpg', imageAlt: 'Peserta Foundation Speaking berfoto bersama di depan area belajar English Booster Pare',
    highlights: ['Kalimat dasar yang dipakai berulang','Kosakata diri, keluarga, dan kerja','Latihan tanya-jawab pendek','Rekomendasi naik level'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Kalimat inti', detail: 'Pola kalimat sederhana untuk memperkenalkan diri dan aktivitas.' },
      { week: 'Tahap 2', focus: 'Tanya-jawab', detail: 'Menjawab pertanyaan pendek tanpa menerjemahkan kata demi kata.' },
      { week: 'Tahap 3', focus: 'Cerita singkat', detail: 'Menceritakan pengalaman dan rencana dengan urutan jelas.' },
      { week: 'Tahap 4', focus: 'Cek kesiapan', detail: 'Menilai apakah peserta siap masuk flagship atau perlu penguatan lagi.' },
    ],
    outcome: 'Peserta lebih siap mengikuti kelas speaking kerja dan interview.',
    includes: ['Latihan speaking dasar','Evaluasi kesiapan','Rekomendasi program lanjutan'],
    excludes: ['Jaminan naik level dalam waktu tertentu','Biaya program lanjutan'],
  },
  {
    slug: 'rombongan-sekolah-institusi', name: 'Rombongan Sekolah & Institusi', short: 'Rombongan',
    tagline: 'English Camp dan Career English Day untuk rombongan.',
    description: 'Program B2B musiman untuk sekolah dan institusi: English Camp umum, Career English Day, dan kegiatan bahasa Inggris rombongan yang disusun mengikuti jumlah peserta, usia, tujuan, dan kalender sekolah. Rombongan hospitality diarahkan ke SAIL Academy Pare.',
    duration: 'Sesuai proposal', level: 'Sekolah/institusi', price: 'Berdasarkan proposal', priceAmount: 0,
    priceNote: 'dihitung dari jumlah peserta dan kebutuhan', sessions: 'Sesuai rundown tertulis', ratio: 'Rombongan',
    icon: 'business', color: 'navy', track: 'Jalur B · B2B musiman', focusShare: '25% fokus promosi', code: '[EB-B]', image: '/images/about.jpg', imageAlt: 'Rombongan peserta dan pendamping berfoto bersama untuk program sekolah dan institusi English Booster Pare',
    highlights: ['Rundown dan kebutuhan guru pendamping tertulis','English Camp umum atau Career English Day','Dokumentasi dan laporan kegiatan','Proposal sebelum pembayaran'],
    curriculum: [
      { week: 'Tahap 1', focus: 'Kebutuhan sekolah', detail: 'Jumlah peserta, jenjang, tujuan, tanggal, dan batas anggaran.' },
      { week: 'Tahap 2', focus: 'Proposal', detail: 'Rundown, fasilitas, pendamping, harga, dan hal yang belum termasuk ditulis jelas.' },
      { week: 'Tahap 3', focus: 'Pelaksanaan', detail: 'Kegiatan speaking dan career English sesuai kesepakatan.' },
      { week: 'Tahap 4', focus: 'Laporan', detail: 'Dokumentasi dan ringkasan kegiatan untuk sekolah.' },
    ],
    outcome: 'Sekolah menerima proposal tertulis sebelum memutuskan, bukan harga lisan yang berubah di tengah jalan.',
    includes: ['Proposal tertulis','Rundown kegiatan','Dokumentasi sesuai kesepakatan'],
    excludes: ['Transportasi dari kota asal kecuali tertulis di proposal','Akomodasi/konsumsi di luar rincian proposal'],
  },
];
export const programBySlug = (slug: string) => programs.find((p) => p.slug === slug);
