import { CheckIcon, EnvelopeSimpleIcon, StorefrontIcon, WarningIcon } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { CopyTextButton } from "./copy-text-button"
import { Mail, privacySections, termsSections } from "./legal-content"

function Point({ id, title, icon, children }: { id: string; title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:p-6">
      <h2 id={id} className="flex items-center gap-2.5 text-h3">
        {icon}
        {title}
      </h2>
      <ul className="flex flex-col gap-2 pl-8 text-sm md:text-body">{children}</ul>
    </section>
  )
}

// /approved (spec §2.1, §6.6, mockup Approved): what the seal means, and
// what it doesn't. Never says "verified".
export function ApprovedView({ supportEmail }: { supportEmail: string }) {
  return (
    // The intro wraps above the points when the two can't sit side by side (tablets). It
    // isn't sticky: a sticky intro on its own row would slide over the points.
    <div className="flex flex-col gap-10 md:flex-row md:flex-wrap md:items-start md:gap-x-20 md:gap-y-12">
      <div className="flex flex-col gap-5 md:flex-[1_1_380px]">
        <span aria-hidden="true" className="grid size-13 place-items-center rounded-pill bg-info md:size-16">
          <svg viewBox="0 0 12 12" className="size-6 fill-none stroke-on-inverse stroke-[1.6] [stroke-linecap:round] [stroke-linejoin:round] md:size-7.5">
            <path d="M3 6.2l2 2 4-4.4" />
          </svg>
        </span>
        <h1 className="text-display text-balance">What &quot;Approved by Creavent&quot; means</h1>
        <p className="text-muted md:text-body-lg">
          Every organizer is reviewed by the Creavent team before they can open an event to vendors. This seal shows they passed that review.
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-4 md:max-w-[720px] md:flex-[999_1_560px]">
        <Point id="a-check" title="What we check" icon={<CheckIcon aria-hidden="true" className="size-6 text-success" />}>
          <li>Their organizer page on Creavent: name, about, city, and contact details</li>
          <li>Their public pages, like Facebook or Instagram, and that they match</li>
          <li>Events they&apos;ve run before, where they have them</li>
        </Point>
        <Point id="a-not" title="What it doesn't mean" icon={<WarningIcon aria-hidden="true" className="size-6 text-warning" />}>
          <li>It isn&apos;t a guarantee. Organizers run their own events.</li>
          <li>Creavent doesn&apos;t hold or process payments. Vendors pay organizers directly, and refunds are between the two of them.</li>
        </Point>
        <Point id="a-pay" title="Before you pay for a slot" icon={<StorefrontIcon aria-hidden="true" className="size-6" />}>
          <li>Pay only with the options shown on your application page.</li>
          <li>Look at the organizer&apos;s page and their past events.</li>
          <li>Keep your receipt. Upload it as your proof of payment.</li>
        </Point>
        <Point id="a-hosts" title="On pop-up hosts" icon={<StorefrontIcon aria-hidden="true" className="size-6" />}>
          <li>A pop-up is a vendor&apos;s own stall. On a pop-up, the seal means one of two things.</li>
          <li>We reviewed the shop&apos;s social pages, or</li>
          <li>They already sold at a completed event on Creavent, where an approved organizer checked them.</li>
          <li>It isn&apos;t a promise the pop-up takes place. If it didn&apos;t, report it from its page.</li>
        </Point>
        <div className="flex flex-col gap-1 rounded-md bg-sunken px-4 py-4 md:px-5">
          <p className="text-label">Something wrong with an organizer?</p>
          <p className="text-sm text-muted">
            Email us at <Mail email={supportEmail} />. We can suspend organizers who break the rules.
          </p>
        </div>
      </div>
    </div>
  )
}

const versionDay = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" })

// /terms and /privacy (sitemap §3, mockup Terms). The text is in
// legal-content.tsx; the version is the configured one users accept.
export function LegalView({ kind, version, minimumAge, supportEmail }: { kind: "terms" | "privacy"; version: string; minimumAge: number; supportEmail: string }) {
  const sections = kind === "terms" ? termsSections(minimumAge, supportEmail) : privacySections(minimumAge, supportEmail)
  const title = kind === "terms" ? "Terms of use" : "Privacy notice"
  const dated = /^\d{4}-\d{2}-\d{2}$/.test(version) ? `Version of ${versionDay.format(new Date(`${version}T00:00:00Z`))}` : `Version ${version}`
  const tab = (href: string, label: string, current: boolean) => (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn("inline-flex h-11 items-center rounded-pill px-4 text-label no-underline md:h-9", current ? "bg-surface text-ink shadow-sm" : "text-muted")}
    >
      {label}
    </Link>
  )

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        {/* 44px tabs on phones; on wider screens the pill's inset brings them to 36px. */}
        <nav aria-label="Legal documents" className="inline-flex gap-0.5 self-start rounded-pill bg-sunken md:p-1">
          {tab("/terms", "Terms of use", kind === "terms")}
          {tab("/privacy", "Privacy notice", kind === "privacy")}
        </nav>
        <h1 className="text-h1">{title}</h1>
        <p className="-mt-2 text-sm text-muted">{dated}</p>
      </div>
      <div className="flex flex-col gap-8 md:flex-row md:items-start md:gap-20">
        {/* Wider screens: capped at the window's height, so the list scrolls and its last links stay reachable. */}
        <nav aria-label="On this page" className="flex flex-col gap-0.5 md:sticky md:top-6 md:max-h-[calc(100dvh-3rem)] md:w-[260px] md:flex-none">
          <p className="pb-2 text-label text-muted md:px-3">On this page</p>
          {/* Phones: one scrolling row, so the text starts right away. */}
          <ul className="-mx-4 -my-1 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:mx-0 md:flex-col md:gap-0 md:px-0">
            {sections.map((s) => (
              <li key={s.id} className="flex-none">
                <a
                  href={`#${s.id}`}
                  className="flex min-h-11 items-center rounded-pill border border-border-strong bg-surface px-4 text-label whitespace-nowrap text-ink no-underline md:rounded-md md:border-0 md:bg-transparent md:px-3 md:text-muted md:hover:bg-sunken md:hover:text-ink"
                >
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <article className="flex max-w-[680px] flex-col gap-3.5 text-body leading-[26px] [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1.5 [&_ul]:pl-5">
          {sections.map((s, i) => (
            <section key={s.id} aria-labelledby={s.id} className={cn("flex scroll-mt-6 flex-col gap-3", i > 0 && "mt-4")}>
              <h2 id={s.id} className="text-[20px] leading-7 font-semibold tracking-[-0.01em]">
                {s.title}
              </h2>
              {s.body}
            </section>
          ))}
        </article>
      </div>
    </div>
  )
}

// /support (sitemap §3, mockup Support): questions, reports, refunds, and
// account deletion all go to the support email (spec §1).
export function SupportView({ supportEmail }: { supportEmail: string }) {
  const topics = [
    {
      title: "Report an event or user",
      body: "Send the page link, what happened, and when. Add screenshots if you have them. Signed in? You can also use the report button on the page.",
    },
    {
      title: "Payments and refunds",
      body: "Creavent doesn't hold payments, so we can't send refunds. Contact the organizer using the details on your application page. Your payment records stay downloadable for 90 days after the event.",
    },
    { title: "Delete your account", body: "Email us from the address on your account and say you want it deleted." },
  ]
  return (
    <div className="flex flex-col gap-8 md:gap-10">
      <div className="flex flex-col gap-6 md:flex-row md:flex-wrap md:items-end md:gap-x-20 md:gap-y-8">
        <div className="flex flex-col gap-3.5 md:flex-[999_1_520px]">
          <h1 className="text-display">Support</h1>
          <p className="max-w-[560px] text-muted md:text-body-lg">
            Write to us for questions, reports about an event or user, or to delete your account. We reply by email.
          </p>
        </div>
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 md:max-w-[440px] md:flex-[1_1_360px] md:p-5 md:shadow-md">
          <p className="text-cap text-muted">Email</p>
          <p className="text-h3 break-all">{supportEmail}</p>
          <div className="flex flex-col gap-2 md:flex-row">
            <Button asChild>
              <a href={`mailto:${supportEmail}`}>
                <EnvelopeSimpleIcon aria-hidden="true" />
                Write an email
              </a>
            </Button>
            <CopyTextButton text={supportEmail} label="Copy address" done="Address copied" />
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-4 md:grid md:grid-cols-3 md:gap-6">
        {topics.map((t) => (
          <section key={t.title} className="flex flex-col gap-2.5 border-b border-border pb-4 last:border-b-0 md:rounded-lg md:border md:bg-surface md:p-6 md:last:border-b">
            <h2 className="text-h3">{t.title}</h2>
            <p className="text-sm text-muted">{t.body}</p>
          </section>
        ))}
      </div>
    </div>
  )
}
