import type { PublicEvent } from "@creavent/shared"

import { formatSchedule } from "@/lib/event-format"

// Search basics (docs/seo-plan.md, PR 1): the site's address, titles and
// descriptions, and structured data (JSON-LD). Copy stays place-neutral: an
// event carries its own city, Creavent never claims one.

export const BRAND_LINE = "Creavent: find markets to sell at, manage your events, and shop local markets."

// The share image for pages with no picture of their own (app/opengraph-image.tsx).
export const DEFAULT_OG_IMAGE = { url: "/opengraph-image", width: 1200, height: 630, alt: BRAND_LINE }

// The public address: SITE_URL, else the Vercel project's production domain,
// else the local app.
export function siteUrl() {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
  return (process.env.SITE_URL || (vercel ? `https://${vercel}` : "http://localhost:3100")).replace(/\/+$/, "")
}

// Pictures are served by the API itself until files have their own domain
// (docs/deployment.md), so their addresses can be relative.
const absolute = (url: string) => new URL(url, `${siteUrl()}/`).href

// "Matina Night Flea, Flea market in Davao City".
export function eventTitle(e: PublicEvent) {
  return `${e.name}, ${e.typeName}${e.city ? ` in ${e.city}` : ""}`
}

// The organizer's description, or one built from what the page shows.
export function eventDescription(e: PublicEvent) {
  const own = e.description?.trim()
  const text = own
    ? shorten(own)
    : [
        `${e.typeName}${e.venueName ? ` at ${[e.venueName, e.city].filter(Boolean).join(", ")}` : e.city ? ` in ${e.city}` : ""}.`,
        formatSchedule(e) && `${formatSchedule(e)}.`,
        e.host ? `Hosted by ${e.host.shopName}.` : e.vendors.length > 0 && `${e.vendors.length} ${e.vendors.length === 1 ? "vendor" : "vendors"} confirmed.`,
      ]
        .filter(Boolean)
        .join(" ")
  return e.status === "canceled" ? `Canceled. ${text}` : text
}

function shorten(text: string, max = 160) {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  return `${cut.slice(0, cut.lastIndexOf(" ")).trimEnd()}…`
}

// Event structured data, for Google's event results. Times are Manila's
// (+08:00); a multi-day event runs from the first opening to the last closing.
export function eventJsonLd(e: PublicEvent) {
  if (!e.startDate || !e.endDate || !e.opensAt || !e.closesAt) return null
  const base = siteUrl()
  const by = e.host
    ? { name: e.host.shopName, path: e.host.slug && `/vendors/${e.host.slug}` }
    : e.organizer && { name: e.organizer.displayName, path: e.organizer.slug && `/organizers/${e.organizer.slug}` }
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: e.name,
    url: `${base}/events/${e.slug}`,
    startDate: `${e.startDate}T${e.opensAt}:00+08:00`,
    endDate: `${e.endDate}T${e.closesAt}:00+08:00`,
    eventStatus: e.status === "canceled" ? "https://schema.org/EventCancelled" : "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    description: eventDescription(e),
    image: [absolute(e.coverUrl ?? DEFAULT_OG_IMAGE.url)],
    location: {
      "@type": "Place",
      ...(e.venueName ? { name: e.venueName } : {}),
      address: {
        "@type": "PostalAddress",
        ...(e.addressLine ? { streetAddress: e.addressLine } : {}),
        ...(e.city ? { addressLocality: e.city } : {}),
        ...(e.province ? { addressRegion: e.province } : {}),
        addressCountry: "PH",
      },
      ...(e.latitude !== null && e.longitude !== null ? { geo: { "@type": "GeoCoordinates", latitude: e.latitude, longitude: e.longitude } } : {}),
    },
    ...(by ? { organizer: { "@type": "Organization", name: by.name, ...(by.path ? { url: `${base}${by.path}` } : {}) } } : {}),
  }
}

// An organizer's or vendor's page, linked to their social pages.
export function organizationJsonLd(o: { name: string; path: string; logo: string | null; description: string | null; sameAs: string[] }) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: o.name,
    url: `${siteUrl()}${o.path}`,
    ...(o.logo ? { logo: absolute(o.logo) } : {}),
    ...(o.description ? { description: o.description } : {}),
    ...(o.sameAs.length ? { sameAs: o.sameAs } : {}),
  }
}

// Creavent itself, on the home page.
export function siteJsonLd() {
  const url = siteUrl()
  return [
    { "@context": "https://schema.org", "@type": "Organization", name: "Creavent", url, logo: `${url}/apple-icon.png`, description: BRAND_LINE },
    { "@context": "https://schema.org", "@type": "WebSite", name: "Creavent", url, description: BRAND_LINE },
  ]
}

// The questions a page answers, as shown on it (/for-vendors, /for-organizers).
export function faqJsonLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })),
  }
}
