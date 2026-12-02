"use client"

import { formatPeso, formatPriceRange, type ApplicationSlots, type VendorApplication } from "@creavent/shared"
import { ArrowSquareOutIcon, MinusIcon, PlusIcon } from "@phosphor-icons/react"
import * as React from "react"

import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"
import { slotTileName, useApplicationSlots } from "./slots"

type Section = ApplicationSlots["slotGroups"][number]
type Slot = Section["slots"][number]

// With more kinds of slot than this in a section, a header for each would
// outgrow the tiles, so each tile carries its price instead.
const MAX_KINDS = 4

const describe = (s: Slot) => [s.sizeLabel, s.note].filter(Boolean).join(" · ")
const priceText = (price: number | null) => (price === null ? "Price to follow" : formatPeso(price))
const openCount = (slots: Slot[]) => `${slots.filter((s) => !s.taken).length} of ${slots.length} open`

// A section's slots that cost the same and are alike: cheapest first, unpriced last.
function kinds(slots: Slot[]) {
  const found = new Map<string, { price: number | null; detail: string; slots: Slot[] }>()
  for (const s of slots) {
    const price = s.price ?? null
    const key = JSON.stringify([price, describe(s)])
    const kind = found.get(key) ?? { price, detail: describe(s), slots: [] }
    kind.slots.push(s)
    found.set(key, kind)
  }
  return [...found.values()].sort((a, b) => (a.price ?? Number.MAX_VALUE) - (b.price ?? Number.MAX_VALUE))
}

// Where vendors choose, they pick on this card until a slot is assigned, once
// they may see prices.
export function canPickSlot(a: VendorApplication) {
  return a.event.preferredSlots && !a.pricesHidden && !a.event.hidden && (a.status === "submitted" || a.status === "approved")
}

type Pick = { picked: string[]; onPick?: (id: string) => void }

// Every slot with its price, for a vendor waiting for theirs, who picks here
// where the event lets them (docs/event-shop/02 P1). One section opens at a
// time, so all the prices fit on a phone screen.
export function SlotPrices({ application: a, onSaved }: { application: VendorApplication; onSaved: (data: VendorApplication) => void }) {
  const { data, isError } = useApplicationSlots(a.id)
  const picking = canPickSlot(a)
  const max = a.slotsRequested
  const many = max > 1
  const saved = a.preferredSlots.map((p) => p.id)
  // The picks not saved yet. A saved pick since taken can't be picked again.
  const [draft, setDraft] = React.useState<string[] | null>(null)
  const picked = picking ? (draft ?? a.preferredSlots.filter((p) => p.state === "open").map((p) => p.id)) : saved
  const dirty = draft !== null && (draft.length !== saved.length || draft.some((id) => !saved.includes(id)))
  const [error, setError] = React.useState<string | null>(null)
  const [sending, setSending] = React.useState(false)
  // Until a section is tapped, the one holding the saved pick is open, or, to
  // pick from, the first with an open slot.
  const [tapped, setTapped] = React.useState<string | null>()
  const withPick = data?.slotGroups.find((g) => g.slots.some((s) => saved.includes(s.id)))?.name
  const first = picking ? data?.slotGroups.find((g) => g.slots.some((s) => !s.taken))?.name : undefined
  const open = tapped === undefined ? (withPick ?? first) : tapped
  const message = isError ? "We couldn't load slot prices. Refresh to try again." : data?.slotGroups.length === 0 ? "The organizer hasn't added slots yet." : null
  const title = !picking ? "Slot prices" : many ? "Pick preferred slots" : "Pick a preferred slot"

  function pick(id: string) {
    setError(null)
    if (picked.includes(id)) return setDraft(picked.filter((x) => x !== id))
    if (!many) return setDraft([id])
    if (picked.length < max) setDraft([...picked, id])
  }

  async function save(ids: string[]) {
    setSending(true)
    setError(null)
    const res = await api.PUT("/api/vendor/applications/{id}/preference", { params: { path: { id: a.id } }, body: { preferredSlotIds: ids } })
    setSending(false)
    if (!res.data) return setError((res.error as { message?: string } | undefined)?.message ?? "Something went wrong. Try again.")
    setDraft(null)
    onSaved(res.data)
  }

  // No overflow-hidden here: it would stop the save bar sticking on phones.
  return (
    <section aria-labelledby="prices-h" className="flex flex-col rounded-lg border border-border bg-surface">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 md:px-5">
        <h2 id="prices-h" className="text-h3">
          {title}
        </h2>
        {picking && a.event.vendorFloorPlanUrl && (
          <a href={a.event.vendorFloorPlanUrl} target="_blank" rel="noreferrer" className="-my-2.5 inline-flex min-h-11 flex-none items-center gap-1 text-sm underline underline-offset-3">
            Floor plan
            <ArrowSquareOutIcon aria-hidden="true" className="size-4" />
          </a>
        )}
      </div>
      {message ? (
        <p className="px-4 pb-4 text-sm md:px-5">{message}</p>
      ) : !data ? (
        <p role="status" className="px-4 pb-4 text-sm text-muted md:px-5">Loading…</p>
      ) : (
        <>
          {picking && (
            <div className="px-4 pb-3 md:px-5">
              <Alert tone="info">
                {`${saved.length ? `You can change your ${many ? "picks" : "pick"} here.` : many ? `You can now pick your slots here, up to ${max}.` : "You can now pick your slot here."} Open a section and tap an open slot. ${many ? "Your picks aren't reserved until the organizer assigns them." : "Your pick isn't reserved until the organizer assigns it."}`}
              </Alert>
            </div>
          )}
          {data.slotGroups.map((section) => (
            <PriceSection
              key={section.name}
              section={section}
              picked={picked}
              onPick={picking ? pick : undefined}
              open={open === section.name}
              onToggle={() => setTapped(open === section.name ? null : section.name)}
            />
          ))}
          <p className={cn("border-t border-border bg-sunken px-4 py-2.5 text-cap text-muted md:px-5", !picking && "rounded-b-lg")}>
            {`Tap a section to see its slots. ${picking || picked.length ? "Filled: your pick. " : ""}Crossed out: taken.`}
          </p>
          {picking && <SaveBar slots={data.slotGroups.flatMap((g) => g.slots)} application={a} picked={picked} dirty={dirty} error={error} sending={sending} onSave={save} />}
        </>
      )}
    </section>
  )
}

// What is picked, and the button that saves it. On phones it stays above the
// tab bar while there is something to save and the card is in view.
function SaveBar({
  slots,
  application: a,
  picked,
  dirty,
  error,
  sending,
  onSave,
}: {
  slots: Slot[]
  application: VendorApplication
  picked: string[]
  dirty: boolean
  error: string | null
  sending: boolean
  onSave: (ids: string[]) => void
}) {
  const max = a.slotsRequested
  const many = max > 1
  const choice = slots.filter((s) => picked.includes(s.id))
  const labels = choice.map((s) => s.label).join(", ")
  const total = choice.every((s) => s.price != null) ? ` · ${formatPeso(choice.reduce((sum, s) => sum + (s.price ?? 0), 0))}` : ""
  const gone = a.preferredSlots.filter((p) => p.state !== "open")
  return (
    <div className={cn("flex flex-col gap-2 rounded-b-lg border-t border-border bg-surface px-4 py-3 md:px-5", dirty && "max-md:sticky max-md:bottom-18 max-md:z-10 max-md:shadow-up")}>
      {many && (
        <p className="text-cap text-muted" aria-live="polite">
          {`${choice.length} of ${max} picked.${choice.length >= max ? " Tap a pick to change it." : ""}`}
        </p>
      )}
      {gone.map((p) => (
        <p key={p.id} className="text-sm text-warning-ink">{`${p.label} is ${p.state === "taken" ? "taken now" : "no longer available"}.`}</p>
      ))}
      {choice.length > 0 ? (
        <p className="flex justify-between gap-3 text-sm">
          <span className="text-muted">{dirty ? "Not saved yet" : many ? "Saved picks" : "Saved pick"}</span>
          <span className="text-right font-semibold tabular-nums">{`${labels}${total}`}</span>
        </p>
      ) : (
        <p className="text-sm">{dirty ? "No preference. Save to clear your pick." : many ? "No preference. The organizer picks your slots." : "No preference. The organizer picks a slot for you."}</p>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {dirty ? (
        <Button disabled={sending} onClick={() => onSave(choice.map((s) => s.id))} className="h-12 text-base">
          {choice.length ? `Prefer ${labels}` : "Clear pick"}
        </Button>
      ) : (
        a.preferredSlots.length > 0 && (
          <Button variant="secondary" disabled={sending} onClick={() => onSave([])} className="h-11 md:self-start">
            {many ? "Clear picks" : "Clear pick"}
          </Button>
        )
      )}
    </div>
  )
}

function PriceSection({ section, picked, onPick, open, onToggle }: Pick & { section: Section; open: boolean; onToggle: () => void }) {
  const panel = React.useId()
  const all = kinds(section.slots)
  const prices = section.slots.flatMap((s) => (s.price == null ? [] : [s.price]))
  const range = formatPriceRange(prices) ?? "Price to follow"
  const different = new Set(prices).size
  const sizes = [...new Set(section.slots.flatMap((s) => s.sizeLabel ?? []))].join(", ")
  const summary = all.length === 1 ? all[0].detail : different > 1 ? `${different} prices` : sizes

  return (
    <div className="border-t border-border">
      <h3>
        <button type="button" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={onToggle} className="flex min-h-19 w-full items-center gap-2 px-4 py-3 text-left focus-visible:-outline-offset-2 md:px-5">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-label font-semibold">{section.name}</span>
            {summary && <span className="text-cap text-muted">{summary}</span>}
            <span className="text-cap text-success-ink">{openCount(section.slots)}</span>
          </span>
          <span className={cn("tabular-nums", new Set(prices).size === 1 ? "text-price" : "text-body font-semibold")}>{range}</span>
          {open ? <MinusIcon aria-hidden="true" className="size-5 flex-none text-muted" /> : <PlusIcon aria-hidden="true" className="size-5 flex-none text-muted" />}
        </button>
      </h3>
      {open && (
        <div id={panel} className="flex flex-col gap-4 px-4 pb-4 md:px-5">
          {all.length > MAX_KINDS ? (
            <>
              <Tiles label={section.name} slots={section.slots} picked={picked} onPick={onPick} showPrice />
              <Details slots={section.slots} />
            </>
          ) : (
            all.map((kind) => (
              <div key={`${kind.price} ${kind.detail}`} className="flex flex-col gap-2">
                {all.length > 1 && (
                  <div className="flex items-center justify-between gap-3 rounded-sm bg-sunken px-2.5 py-2">
                    <p className="flex min-w-0 flex-col text-cap">
                      <span className="font-semibold">{kind.detail}</span>
                      <span className="text-muted">{openCount(kind.slots)}</span>
                    </p>
                    <p className="text-body font-semibold tabular-nums">{priceText(kind.price)}</p>
                  </div>
                )}
                <Tiles label={all.length > 1 ? [kind.detail, priceText(kind.price)].filter(Boolean).join(", ") : section.name} slots={kind.slots} picked={picked} onPick={onPick} />
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

// The state is in the tile's border and fill, and in its accessible name. With
// onPick the tiles are buttons; without it they only show.
function Tiles({ label, slots, picked, onPick, showPrice }: Pick & { label: string; slots: Slot[]; showPrice?: boolean }) {
  return (
    <ul aria-label={label} className="grid grid-cols-5 gap-2 md:grid-cols-[repeat(auto-fill,minmax(64px,1fr))]">
      {slots.map((s) => {
        const mine = picked.includes(s.id)
        const state = s.taken ? "taken" : mine ? "your pick" : "open"
        const face = cn(
          "flex min-h-11 w-full flex-col items-center justify-center rounded-xs border-[1.5px] font-mono text-[12px] leading-4 font-medium",
          s.taken ? "border-border-strong bg-sunken text-muted line-through" : mine ? "border-inverse bg-inverse text-on-inverse" : "border-dashed border-border-strong bg-surface"
        )
        const text = (
          <>
            {s.label}
            {showPrice && <span className="font-sans text-[11px] tabular-nums">{s.price == null ? "TBA" : formatPeso(s.price)}</span>}
          </>
        )
        return (
          <li key={s.id} className="flex">
            {onPick ? (
              <button
                type="button"
                disabled={s.taken}
                aria-pressed={mine}
                aria-label={slotTileName(s.label, state, s.price)}
                onClick={() => onPick(s.id)}
                className={cn(face, s.taken ? "cursor-not-allowed" : !mine && "hover:border-ink")}
              >
                {text}
              </button>
            ) : (
              <span className={face}>
                {text}
                <span className="sr-only">{`, ${state}`}</span>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// With the price on each tile, sizes and notes are named here with their slots.
function Details({ slots }: { slots: Slot[] }) {
  const labels = new Map<string, string[]>()
  for (const s of slots) if (describe(s)) labels.set(describe(s), [...(labels.get(describe(s)) ?? []), s.label])
  return (
    <div className="flex flex-col gap-1 text-cap text-muted">
      {[...labels].map(([detail, names]) => (
        <p key={detail}>
          {`${detail}: `}
          {/* A label never breaks at its hyphen. */}
          {names.map((name, i) => (
            <React.Fragment key={name}>
              {i > 0 && ", "}
              <span className="whitespace-nowrap">{name}</span>
            </React.Fragment>
          ))}
        </p>
      ))}
    </div>
  )
}
