import type { Metadata } from "next"
import { Suspense } from "react"

import { Checkout } from "@/components/ordering/checkout"
import { Container } from "@/components/ui/container"

export const metadata: Metadata = { title: "Review your order · Creavent", robots: { index: false } }

async function View({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return <Checkout slug={slug} />
}

// The checkout (docs/event-shop/02-flows-and-pages.md P5; 05 §7.2), for items
// from any booths at the market. Signed in or not: a signed-out visitor sees
// how to log in or sign up, keeping the basket.
export default function CheckoutPage({ params }: PageProps<"/events/[slug]/shop/checkout">) {
  return (
    <Container className="py-6 md:py-10">
      <Suspense>
        <View params={params} />
      </Suspense>
    </Container>
  )
}
