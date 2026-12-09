/**
 * Single source of truth for brand / NAP data.
 * Update the phone, address and social links here and they change site-wide
 * (header, footer, JSON-LD, WhatsApp links, contact page).
 */
export const site = {
  name: 'English Booster',
  legalName: 'English Booster Kampung Inggris',
  shortName: 'English Booster',
  url: 'https://kampunginggrisbooster.com',
  lang: 'id',
  locale: 'id_ID',
  currency: 'IDR',

  tagline: 'Kursus Bahasa Inggris Intensif di Kampung Inggris Pare',
  description:
    'English Booster adalah lembaga kursus bahasa Inggris intensif di Kampung Inggris Pare, Kediri. Program speaking, grammar, IELTS, dan TOEFL dengan tutor berpengalaman dan kelas kecil.',

  // Contact
  phoneDisplay: '+62 822-3105-0500',
  phone: '+6282231050500',
  whatsapp: '6282231050500',
  email: 'hello@kampunginggrisbooster.com',

  address: {
    street: 'Jl. Asparaga',
    village: 'Tulungrejo',
    district: 'Pare',
    city: 'Kabupaten Kediri',
    region: 'Jawa Timur',
    /** ISO 3166-2 subdivision code — used by geo.region and PostalAddress. */
    regionCode: 'JI',
    postalCode: '64213',
    country: 'ID',
    countryName: 'Indonesia',
  },

  /** Pinned from the Google Business Profile listing (English Booster Kampung Inggris). */
  geo: { lat: -7.7509228, lng: 112.1815257 },
  mapsUrl: 'https://maps.app.goo.gl/8vt8AffmfYqNmScX6',

  openingHours: 'Setiap hari, 07.00 – 21.00 WIB',
  priceRange: 'Rp350.000 – Rp2.500.000',
  foundingYear: 2015,

  social: {
    instagram: 'https://instagram.com/kampunginggrisbooster',
    facebook: 'https://facebook.com/kampunginggrisbooster',
    tiktok: 'https://tiktok.com/@kampunginggrisbooster',
    youtube: 'https://youtube.com/@kampunginggrisbooster',
  },

  stats: [
    { value: 3200, suffix: '+', label: 'Alumni sejak 2015' },
    { value: 45, suffix: '+', label: 'Tutor & native speaker' },
    { value: 98, suffix: '%', label: 'Alumni puas' },
    { value: 4.9, suffix: '/5', label: 'Rating Google', decimals: 1 },
  ],

  trustBadges: ['Terdaftar Dinas Pendidikan', 'Sertifikat Resmi', 'Garansi Bisa', 'Asrama 24 Jam'],
} as const;

export const fullAddress = `${site.address.street}, ${site.address.village}, ${site.address.district}, ${site.address.city}, ${site.address.region} ${site.address.postalCode}`;

/** Builds a wa.me deep link with a pre-filled Indonesian message. */
export function waLink(message = 'Halo English Booster, saya ingin bertanya tentang program kursus.') {
  return `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(message)}`;
}

export const navigation = [
  { label: 'Beranda', href: '/' },
  { label: 'Program', href: '/program' },
  { label: 'Tentang', href: '/tentang' },
  { label: 'Blog', href: '/blog' },
  { label: 'Galeri', href: '/galeri' },
  { label: 'Kontak', href: '/kontak' },
];

/** Absolute URL helper — always use for canonical / OG tags. */
export function absoluteUrl(path = '/') {
  return new URL(path, site.url).toString();
}
