import { site, fullAddress, absoluteUrl } from './site';
import type { Post } from './db';

export type SeoInput = {
  title: string;
  description: string;
  /** Path relative to site root, e.g. "/blog/judul" */
  path: string;
  image?: string | null;
  imageAlt?: string;
  type?: 'website' | 'article';
  publishedTime?: string | null;
  modifiedTime?: string | null;
  author?: string;
  noindex?: boolean;
  keywords?: string[];
};

/** Trim a description to a safe SERP length without cutting mid-word. */
export function metaDescription(input: string, max = 158): string {
  const clean = (input ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** Keep titles under ~60 chars so Google does not truncate them mid-word. */
export function metaTitle(input: string, max = 62): string {
  const clean = (input ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  // Fall back to a hard cut only when the first word alone is longer than `max`.
  const trimmed = lastSpace > max * 0.4 ? cut.slice(0, lastSpace) : cut;
  return trimmed.replace(/[\s|—–-]+$/, '') + '…';
}

/**
 * Compose the final `<title>`.
 *
 * Appending the brand blindly produces titles like "… | English…" once the
 * result exceeds the SERP limit, which looks broken and wastes the brand slot.
 * Instead we pick the longest variant that still fits:
 *   1. "Page title | Brand"
 *   2. "Page title"            (brand dropped rather than truncated)
 */
export function composeTitle(title: string, brand: string, max = 62): string {
  const clean = (title ?? '').replace(/\s+/g, ' ').trim();
  if (clean.includes(brand)) return metaTitle(clean, max);

  const branded = `${clean} | ${brand}`;
  if (branded.length <= max) return branded;
  if (clean.length <= max) return clean;
  return metaTitle(clean, max);
}

/* ------------------------------------------------------------------ */
/* JSON-LD builders                                                    */
/* ------------------------------------------------------------------ */

export function organizationSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': ['EducationalOrganization', 'LocalBusiness'],
    '@id': `${site.url}/#organization`,
    name: site.name,
    legalName: site.legalName,
    alternateName: 'Kampung Inggris Booster',
    url: site.url,
    logo: absoluteUrl('/logo/eb-mark.png'),
    image: absoluteUrl('/images/og-default.jpg'),
    description: site.description,
    telephone: site.phone,
    email: site.email,
    priceRange: site.priceRange,
    currenciesAccepted: 'IDR',
    paymentAccepted: 'Cash, Bank Transfer, QRIS',
    address: {
      '@type': 'PostalAddress',
      streetAddress: site.address.street,
      addressLocality: `${site.address.district}, ${site.address.city}`,
      addressRegion: site.address.region,
      postalCode: site.address.postalCode,
      addressCountry: site.address.country,
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: site.geo.lat,
      longitude: site.geo.lng,
    },
    hasMap: site.mapsUrl,
    areaServed: [
      { '@type': 'City', name: 'Pare' },
      { '@type': 'City', name: 'Kediri' },
      { '@type': 'Country', name: 'Indonesia' },
    ],
    sameAs: Object.values(site.social),
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
        opens: '07:00',
        closes: '21:00',
      },
    ],
    /*
     * No `aggregateRating` here, on purpose.
     *
     * This used to claim 4.9 / 312 reviews. There is no review system in this
     * project — no `reviews` table, no way for a student to leave one — so those
     * numbers were invented. Two reasons that had to go:
     *
     *   1. Google's structured data policy requires ratings to be collected from
     *      real users. Invented ones are "spammy structured markup" and can cost
     *      the whole site its rich results.
     *   2. It bought nothing anyway: Google does not display self-serving reviews
     *      for LocalBusiness/Organization, so the markup was never going to show.
     *
     * To bring it back honestly, the rating has to be traceable to something real —
     * a Google Business Profile aggregate (allowed, since Google is the collector),
     * or reviews actually stored and rendered on this site. Until then, silence is
     * both compliant and more accurate.
     */
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: 'Program Kursus Bahasa Inggris',
      itemListElement: [
        'Speaking for Work & Interview',
        'WHV-Ready',
        'Skor Karier TOEIC/TOEFL + Interview',
        'Foundation Speaking',
        'Rombongan Sekolah & Institusi',
      ].map((name) => ({
        '@type': 'Offer',
        itemOffered: { '@type': 'Course', name, provider: { '@id': `${site.url}/#organization` } },
      })),
    },
  };
}

export function websiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${site.url}/#website`,
    url: site.url,
    name: site.name,
    inLanguage: 'id-ID',
    publisher: { '@id': `${site.url}/#organization` },
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${site.url}/blog?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function breadcrumbSchema(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

export function articleSchema(post: Post, url: string, image?: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    headline: post.title,
    description: post.seo_description || post.excerpt,
    image: [image || post.cover_url || absoluteUrl('/images/og-default.jpg')],
    datePublished: post.published_at ?? post.created_at,
    dateModified: post.updated_at,
    author: { '@type': 'Person', name: post.author },
    publisher: { '@id': `${site.url}/#organization` },
    articleSection: post.category,
    keywords: post.tags.join(', '),
    inLanguage: 'id-ID',
    isAccessibleForFree: true,
  };
}

export function faqSchema(faqs: { q: string; a: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };
}

export function courseSchema(program: {
  name: string;
  description: string;
  duration: string;
  level: string;
  /** One offer per purchasable/proposal variant, each with its own single price. */
  offers: { name: string; price: number; priceFrom?: boolean }[];
}) {
  const offers = program.offers
    .filter((o) => Number.isFinite(o.price) && o.price > 0)
    .map((o) => ({
      '@type': 'Offer',
      name: o.priceFrom ? `${o.name} (harga mulai)` : o.name,
      price: o.price,
      priceCurrency: 'IDR',
      availability: 'https://schema.org/InStock',
      category: 'Paid',
    }));
  return {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name: program.name,
    description: program.description,
    provider: { '@id': `${site.url}/#organization` },
    educationalLevel: program.level,
    inLanguage: 'id-ID',
    hasCourseInstance: [
      {
        '@type': 'CourseInstance',
        courseMode: 'online',
        courseWorkload: program.duration,
      },
      {
        '@type': 'CourseInstance',
        courseMode: 'onsite',
        courseWorkload: program.duration,
        location: { '@type': 'Place', name: site.name, address: fullAddress },
      },
    ],
    ...(offers.length ? { offers } : {}),
  };
}
