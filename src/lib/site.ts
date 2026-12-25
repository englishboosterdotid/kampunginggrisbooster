export const site = {
  name: 'English Booster Pare',
  legalName: 'LKP English Booster',
  shortName: 'English Booster',
  url: 'https://kampunginggrisbooster.com',
  lang: 'id', locale: 'id_ID', currency: 'IDR',
  tagline: 'Latihan speaking untuk interview kerja, persiapan WHV, dan skor TOEIC/TOEFL',
  description: 'Kursus bahasa Inggris di Kampung Inggris, Pare untuk speaking kerja dan interview, persiapan WHV, rombongan sekolah, dan TOEIC/TOEFL. Kelas reguler maksimal 8 peserta, tersedia online dan offline.',
  phoneDisplay: '082231050500', phone: '+6282231050500', whatsapp: '6282231050500',
  sailWhatsapp: '6282231050400', sailPhoneDisplay: '082231050400',
  email: 'hello@kampunginggrisbooster.com',
  address: { street: 'Jl. Asparaga No. 81 RT 005 RW 015 Tegalsari', village: 'Desa Tulungrejo', district: 'Kecamatan Pare', city: 'Kabupaten Kediri', region: 'Jawa Timur', regionCode: 'JI', postalCode: '64213', country: 'ID', countryName: 'Indonesia' },
  geo: { lat: -7.7509228, lng: 112.1815257 },
  mapsUrl: 'https://maps.app.goo.gl/8vt8AffmfYqNmScX6',
  openingHours: 'Hubungi WhatsApp untuk jadwal layanan',
  priceRange: 'Rp249.000 – Rp4.749.000',
  permit: '421.9/7987/418.20/2024',
  permitValidity: '30 Desember 2024–29 Desember 2027',
  social: {
    instagram: 'https://instagram.com/kampunginggrisbooster',
    facebook: 'https://facebook.com/kampunginggrisbooster',
    tiktok: 'https://tiktok.com/@kampunginggrisbooster',
    youtube: 'https://youtube.com/@kampunginggrisbooster',
  },
  stats: [
    { value: 8, suffix: '', label: 'Maks. peserta program utama' },
    { value: 6, suffix: ' pertemuan/hari', label: 'Full camp Main 4 + camp pagi & malam' },
    { value: 3, suffix: '', label: 'Program kerja, sekolah, dan skor karier' },
    { value: 1, suffix: '', label: 'Rubrik + rekaman awal–akhir' },
  ],
  trustBadges: ['LKP English Booster', 'Izin Dinas Pendidikan Kab. Kediri', 'Kelas maks. 8 peserta', 'Mock interview awal–akhir'],
} as const;
export const fullAddress = `${site.address.street}, ${site.address.village}, ${site.address.district}, ${site.address.city}, ${site.address.region} ${site.address.postalCode}`;
export function waLink(message = '[EB-A1] Halo English Booster, saya ingin konsultasi program.') {
  return `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(message)}`;
}
export function sailWaLink(message = '[SAIL-PESERTA] Halo SAIL Academy Pare, saya ingin bertanya program hospitality/kapal pesiar.') {
  return `https://wa.me/${site.sailWhatsapp}?text=${encodeURIComponent(message)}`;
}
export const navigation = [
  { label: 'Beranda', href: '/' },
  { label: 'Program', href: '/program', children: [
    { label: 'Intake 11 Januari 2027', href: '/intake-11-januari-2027', description: 'Full camp Foundation & Speaking Kerja, cek level gratis' },
    { label: 'Speaking for Work & Interview', href: '/program/speaking-kerja-interview', description: 'Reguler maks. 8 peserta, online/offline' },
    { label: 'WHV-Ready', href: '/program/whv-ready', description: 'Skor, speaking kerja, audit kelayakan' },
    { label: 'Skor Karier TOEIC/TOEFL', href: '/program/skor-karier-toeic-toefl', description: 'Latihan TOEIC/TOEFL dan interview' },
    { label: 'Foundation Speaking', href: '/program/foundation-speaking', description: 'Persiapan dasar sebelum program utama' },
    { label: 'Lihat Semua Program', href: '/program', description: 'Semua program dan biayanya' },
    { label: 'SAIL Academy Pare ↗', href: 'https://sail.englishbooster.id', description: 'Sekolah Hospitality & Kapal Pesiar' },
  ]},
  { label: 'Untuk Sekolah', href: '/sekolah' },
  { label: 'Biaya & Jadwal', href: '/biaya-jadwal' },
  { label: 'Panduan', href: '/blog' },
  { label: 'Tentang', href: '/tentang', children: [
    { label: 'Tentang English Booster', href: '/tentang', description: 'Profil dan cara kerja' },
    { label: 'Legalitas', href: '/legalitas', description: 'LKP dan nomor izin' },
    { label: 'Galeri', href: '/galeri', description: 'Suasana dan merchandise' },
    { label: 'FAQ', href: '/tentang#faq', description: 'Pertanyaan umum' },
    { label: 'Kontak & Lokasi', href: '/kontak', description: 'Alamat dan WhatsApp' },
  ]},
];
export function absoluteUrl(path = '/') { return new URL(path, site.url).toString(); }
