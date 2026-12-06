import { ShoppingBagOpenIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr"

import { Badge } from "@/components/ui/badge"

import { Closing, Faq, Features, Hero, Page, Steps, type FaqItem } from "./parts"
import { OpenCalls, ReadyText, VendorCta } from "./vendor-view"

const steps = [
  { title: "Make your shop profile once", text: "Your shop name, what you sell, photos and social links. Every application uses it, so you never fill the same form twice." },
  { title: "Apply to markets", text: "Pick a market, choose your category, and upload the documents the organizer asks for. Some organizers let you pick a preferred slot." },
  { title: "Pay for your slot", text: "Pay the organizer directly with the options they list, then upload your proof. Once they confirm it, your slot is reserved." },
  { title: "Show up and sell", text: "Your slot number and the organizer's instructions are on your application, and shoppers see your shop on the market's page." },
]

// Pricing copy decided 2026-12-06 (docs/seo-plan.md §10).
const vendorFaq: FaqItem[] = [
  {
    q: "Is it free?",
    a: "Creavent is free for founding users. Each organizer sets their own slot fee, and you pay them directly, outside Creavent.",
  },
  {
    q: "How do I get a slot?",
    a: "Apply on the market's page. The organizer reviews your application and documents, then approves you and assigns a slot. Some organizers let you pick a preferred slot when you apply.",
  },
  {
    q: "How do I pay for my slot?",
    a: "You pay the organizer directly, using the options they list, such as GCash or a bank transfer. Upload your proof of payment on Creavent. When the organizer confirms it, your slot is reserved.",
  },
  {
    q: "What does Approved by Creavent mean?",
    a: "Creavent reviewed the organizer before they could run markets here. It isn't a guarantee, and payments happen outside Creavent.",
    link: { href: "/approved", label: "Read what it means" },
  },
  {
    q: "Can I host my own pop-up?",
    a: "Yes. Ask Creavent to approve you as a host. Then you can create a pop-up for your own shop and share its page.",
  },
  {
    q: "What do I need to apply?",
    a: "Your shop profile, and the documents the organizer asks for, such as a business permit. Each market lists what it needs.",
  },
]

// /for-vendors (docs/seo-plan.md, PR 3, mockups SeoForVendors and
// SeoForVendorsIn). `count`: markets taking applications now, the only thing
// the public page says about them.
export function ForVendorsView({ count }: { count: number }) {
  return (
    <Page>
      <Hero
        title="Find markets to sell at, all in one place"
        lead="No more scrolling Facebook groups for calls for vendors. See flea markets, bazaars and pop-ups that are taking vendors, apply with one profile, and pay for your slot."
      >
        <VendorCta brand />
      </Hero>
      <OpenCalls count={count} />
      <section aria-labelledby="how-h" className="flex flex-col gap-4 md:gap-5">
        <h2 id="how-h" className="text-h2">
          How it works
        </h2>
        <Steps steps={steps} />
        <Features
          items={[
            {
              icon: <StorefrontIcon aria-hidden="true" className="size-6" />,
              title: "Host your own pop-up",
              text: "Run a small market for your own shop, with no organizer. Once Creavent approves you to host, your pop-up shows on the listing like any market.",
            },
            {
              icon: <ShoppingBagOpenIcon aria-hidden="true" className="size-6" />,
              title: "Sell online during the market",
              text: "Soon, shoppers will be able to order from your booth while the market is open, where the market has an online shop. You accept the order, they pay, and delivery is booked.",
              // Until real payments go live (docs/seo-plan.md §10).
              extra: <Badge dot={false}>Coming soon</Badge>,
            },
          ]}
        />
      </section>
      <Faq title="Questions vendors ask" items={vendorFaq} />
      <Closing title="Ready for your next market?" action={<VendorCta />}>
        <ReadyText />
      </Closing>
    </Page>
  )
}
