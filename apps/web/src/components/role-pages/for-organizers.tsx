import { ClipboardTextIcon, FileTextIcon, LinkSimpleIcon, ReceiptIcon, SealCheckIcon, SquaresFourIcon } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"

import { Button } from "@/components/ui/button"

import { Closing, Faq, Features, Hero, Mail, Page, Steps, type FaqItem } from "./parts"

const icon = "size-6"

const features = [
  {
    icon: <ClipboardTextIcon aria-hidden="true" className={icon} />,
    title: "Vendor applications",
    text: "Vendors apply with their shop profile and pick a category. You see every application in one list, with a clear status.",
  },
  {
    icon: <FileTextIcon aria-hidden="true" className={icon} />,
    title: "Documents in one place",
    text: "Ask for business permits, product photos or anything else, per category. Review and approve them from your phone.",
  },
  {
    icon: <SquaresFourIcon aria-hidden="true" className={icon} />,
    title: "Slots and floor plan",
    text: "Set up sections, sizes and prices. Assign slots, or let vendors pick a preferred one. Slot numbers match your floor plan.",
  },
  {
    icon: <ReceiptIcon aria-hidden="true" className={icon} />,
    title: "Payments you can track",
    text: "Vendors pay you directly and upload proof. You confirm it, and the slot is reserved. Creavent never holds the money.",
  },
  {
    icon: <LinkSimpleIcon aria-hidden="true" className={icon} />,
    title: "One link to share",
    text: "Your event page shows the dates, venue, floor plan and who's selling. Share one link in your posts and groups.",
  },
  {
    icon: <SealCheckIcon aria-hidden="true" className={icon} />,
    title: "Approved by Creavent",
    text: "Once we review your organizer page, the badge shows on your events, so vendors know you're real.",
  },
]

const steps = [
  { title: "Create your organizer page", text: "Your name, logo, about and social links. Submit it, and Creavent reviews it for the Approved badge." },
  { title: "Set up your event", text: "Dates, venue, cover photo, slots and fees, vendor categories, and the documents you need." },
  { title: "Open to vendors", text: "Vendors can now find your event and apply. Share the link wherever you post." },
  { title: "Approve, assign, confirm", text: "Review applications, assign slots, and confirm payments as proofs come in." },
  { title: "Announce", text: "Your event page goes public, with the floor plan and the list of who's selling." },
]

// Pricing copy decided 2026-12-06 (docs/seo-plan.md §10).
const faq: FaqItem[] = [
  {
    q: "Is it free for organizers?",
    a: "Creavent is free for founding users. Whatever you charge vendors is paid to you directly, not through Creavent.",
  },
  {
    q: "Do vendors pay through Creavent?",
    a: "No. Vendors pay you directly with the options you list, such as GCash or a bank transfer, and upload their proof. You confirm each payment on Creavent.",
  },
  {
    q: "How do I get Approved by Creavent?",
    a: "Fill in your organizer page and submit it for review. We look at your public pages and past events. You can set up your first event as a draft while you wait.",
  },
  {
    q: "Can I run a bazaar over several days?",
    a: "Yes. An event can run 1 to 7 days in a row, with the same hours each day. Vendors book the whole event.",
  },
  {
    q: "Who sees what?",
    a: "Vendors see your fees, slots, requirements and policy. Shoppers see the public page once you announce: dates, venue, floor plan and who's selling. Your contact details are for vendors only.",
  },
  {
    q: "Do I need a computer?",
    a: "No. Everything works on a phone, from setting up slots to checking payment proofs.",
  },
]

function SignUp({ brand }: { brand?: boolean }) {
  return (
    <Button asChild variant={brand ? "brand" : "primary"} className="max-md:w-full">
      <Link href="/signup?as=organizer">Sign up as an organizer</Link>
    </Button>
  )
}

// /for-organizers (docs/seo-plan.md, PR 3, mockup SeoForOrganizers).
export function ForOrganizersView() {
  return (
    <Page>
      <Hero
        title="Run your market from your phone"
        lead="Take vendor applications, review documents, assign slots and track payments in one place. Then share one link for your event."
      >
        <SignUp brand />
      </Hero>
      <section aria-labelledby="ft-h" className="flex flex-col gap-4 md:gap-5">
        <h2 id="ft-h" className="text-h2">
          Everything for your vendors, in one place
        </h2>
        <Features items={features} />
      </section>
      <section aria-labelledby="how-h" className="flex flex-col gap-4 md:gap-5">
        <h2 id="how-h" className="text-h2">
          How it works
        </h2>
        <Steps steps={steps} />
      </section>
      <section aria-labelledby="ap-h" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 md:p-6">
        <h2 id="ap-h" className="flex items-center gap-2.5 text-h3">
          <SealCheckIcon aria-hidden="true" className="size-6 flex-none text-info" />
          What Approved by Creavent means
        </h2>
        <p>
          Before you can open your first event to vendors, we review your organizer page, your public pages and your past events. When you pass, your
          events show the badge.
        </p>
        <p className="text-sm text-muted">It tells vendors we checked who you are. It isn&apos;t a guarantee of the event, and payments happen between you and your vendors.</p>
        <p className="text-sm">
          <Link href="/approved" className="inline-flex min-h-11 items-center text-ink underline underline-offset-2 hover:decoration-2">
            Read the full explanation
          </Link>
        </p>
      </section>
      <Faq title="Questions organizers ask" items={faq} />
      <Closing title="Set up your first event" action={<SignUp />}>
        Questions first? Email <Mail />
      </Closing>
    </Page>
  )
}
