import type { Metadata } from "next"
import { Suspense } from "react"

import { Checkout } from "@/components/ordering/checkout"
import { Container } from "@/components/ui/container"

export const metadata: Metadata = { title: "Review your order · Creavent", robots: { index: false } }

async function View({ params }: { params: Promise<{ slug: string; vendorSlug: string }> }) {
  const { slug, vendorSlug } = await params
  return <Checkout slug={slug} vendorSlug={vendorSlug} />
}

// The checkout (docs/event-shop/02-flows-and-pages.md P5). Signed in or not:
// a signed-out visitor sees how to log in or sign up, keeping the basket.
export default function CheckoutPage({ params }: PageProps<"/events/[slug]/shop/[vendorSlug]/checkout">) {
  return (
    <Container className="py-6 md:py-10">
      <Suspense>
        <View params={params} />
      </Suspense>
    </Container>
  )
}
