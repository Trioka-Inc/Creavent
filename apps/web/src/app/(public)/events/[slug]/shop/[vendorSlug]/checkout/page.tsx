import { redirect } from "next/navigation"

// The checkout was one booth's before baskets held several (05 §7.2). Links
// from then, in emails and bookmarks, land on the market's checkout with the
// same basket.
export default async function BoothCheckoutPage({ params, searchParams }: PageProps<"/events/[slug]/shop/[vendorSlug]/checkout">) {
  const [{ slug }, raw] = await Promise.all([params, searchParams])
  const items = Array.isArray(raw.items) ? raw.items[0] : raw.items
  redirect(`/events/${slug}/shop/checkout${items ? `?items=${encodeURIComponent(items)}` : ""}`)
}
