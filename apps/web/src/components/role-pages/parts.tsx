import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import type * as React from "react"

import { JsonLd } from "@/components/public/json-ld"
import { faqJsonLd } from "@/lib/seo"

// Pieces shared by /for-vendors and /for-organizers (docs/seo-plan.md, PR 3).

export const CONTACT_EMAIL = "hello@creavent.app"

export function Mail() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className="text-ink underline underline-offset-2 hover:decoration-2">
      {CONTACT_EMAIL}
    </a>
  )
}

export function Hero({ title, lead, children }: { title: string; lead: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 pt-6 md:gap-4 md:pt-14">
      <h1 className="max-w-[680px] text-display text-balance">{title}</h1>
      <p className="max-w-[560px] text-muted md:text-body-lg">{lead}</p>
      <div className="mt-2 flex flex-col gap-2 md:flex-row md:items-center md:gap-3">{children}</div>
    </section>
  )
}

const panel = "flex flex-col gap-2 rounded-lg border border-border bg-surface p-5 md:p-6"

export function Steps({ steps }: { steps: { title: string; text: string }[] }) {
  return (
    <ol className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
      {steps.map((s, i) => (
        <li key={s.title} className={panel}>
          <span className="text-cap text-muted">{`Step ${i + 1}`}</span>
          <h3 className="text-h3">{s.title}</h3>
          <p className="text-sm text-muted">{s.text}</p>
        </li>
      ))}
    </ol>
  )
}

export function Features({ items }: { items: { icon: React.ReactNode; title: string; text: string; extra?: React.ReactNode }[] }) {
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
      {items.map((f) => (
        <li key={f.title} className={`${panel} items-start`}>
          <h3 className="flex items-center gap-2.5 text-h3">
            {f.icon}
            {f.title}
          </h3>
          <p className="text-sm text-muted">{f.text}</p>
          {f.extra}
        </li>
      ))}
    </ul>
  )
}

export type FaqItem = { q: string; a: string; link?: { href: string; label: string } }

// A plain expand-and-collapse list, and the same questions as FAQ structured data.
export function Faq({ title, items }: { title: string; items: FaqItem[] }) {
  return (
    <section aria-labelledby="faq-h" className="flex max-w-[680px] flex-col gap-4">
      <JsonLd data={faqJsonLd(items)} />
      <div className="flex flex-col gap-1.5">
        <h2 id="faq-h" className="text-h2">
          {title}
        </h2>
        <p className="text-muted">
          Something else? Email <Mail />
        </p>
      </div>
      <div className="border-t border-border">
        {items.map((i) => (
          <details key={i.q} className="group border-b border-border">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 py-2 text-ink [&::-webkit-details-marker]:hidden">
              <span className="text-body font-semibold">{i.q}</span>
              <CaretDownIcon aria-hidden="true" className="size-5 flex-none text-muted transition-transform group-open:rotate-180" />
            </summary>
            <div className="flex flex-col gap-2 pb-4 text-muted">
              <p>{i.a}</p>
              {i.link && (
                <p>
                  <Link href={i.link.href} className="inline-flex min-h-11 items-center text-ink underline underline-offset-2 hover:decoration-2">
                    {i.link.label}
                  </Link>
                </p>
              )}
            </div>
          </details>
        ))}
      </div>
    </section>
  )
}

// The closing panel, with the page's main button.
export function Closing({ title, children, action }: { title: string; children: React.ReactNode; action: React.ReactNode }) {
  return (
    <section aria-labelledby="go-h" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 md:flex-row md:items-center md:justify-between md:p-6">
      <div className="flex flex-col gap-1.5">
        <h2 id="go-h" className="text-h2">
          {title}
        </h2>
        <p className="text-muted">{children}</p>
      </div>
      {action}
    </section>
  )
}

// The page body: sections stacked, one column on phones.
export function Page({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex w-full max-w-page flex-col gap-10 px-4 pb-12 md:gap-14 md:px-8 md:pb-16">{children}</div>
}
