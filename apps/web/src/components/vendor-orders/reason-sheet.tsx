"use client"

import { orderDeclineReasonLabels, type OrderDeclineReason } from "@creavent/shared"
import * as React from "react"

import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ChoiceCard } from "@/components/ui/choice-card"
import { Field } from "@/components/ui/field"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"

// Bottom sheets slide up on the drawer curve and close faster (02 §3.7). With
// reduced motion they only fade.
export const sheetMotion =
  "ease-(--ease-drawer) data-[side=bottom]:data-open:slide-in-from-bottom data-[side=bottom]:data-closed:slide-out-to-bottom data-closed:duration-150 motion-reduce:data-open:animate-[cv-fade_200ms_var(--ease-out)]! md:mx-auto md:max-w-[560px]"

const declineReasons = Object.keys(orderDeclineReasonLabels) as OrderDeclineReason[]

// "Why can't you take this order?" (02 P6, §4.3): a reason is required, and
// a note too for Other.
export function DeclineSheet({
  number,
  open,
  onOpenChange,
  onSubmit,
}: {
  number: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (input: { reason: OrderDeclineReason; note: string }) => Promise<string | null>
}) {
  const [reason, setReason] = React.useState<OrderDeclineReason | null>(null)
  const [note, setNote] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [noteError, setNoteError] = React.useState<string | null>(null)
  const [sending, setSending] = React.useState(false)
  const name = React.useId()


  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!reason) return setError("Pick a reason")
    if (reason === "other" && !note.trim()) return setNoteError("Write a note for the customer")
    setSending(true)
    const refused = await onSubmit({ reason, note: note.trim() })
    setSending(false)
    if (refused) setError(refused)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className={sheetMotion}>
        <form onSubmit={submit} className="flex min-h-0 flex-col overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Why can&apos;t you take this order?</SheetTitle>
            <SheetDescription className="font-mono">{number}</SheetDescription>
          </SheetHeader>
          <fieldset className="flex flex-col gap-2 px-4 pt-4 md:px-6">
            <legend className="sr-only">Reason</legend>
            {declineReasons.map((r) => (
              <ChoiceCard key={r} className="min-h-12 items-center py-3">
                <input type="radio" name={name} value={r} checked={reason === r} onChange={() => (setReason(r), setError(null))} className="size-5 accent-ink" />
                <span className="text-body">{r === "other" ? "Other (write a note)" : orderDeclineReasonLabels[r]}</span>
              </ChoiceCard>
            ))}
          </fieldset>
          <div className="px-4 pt-4 md:px-6">
            <Field label="Note for the customer" optional={reason !== "other"} required={reason === "other"} htmlFor={`${name}-note`} error={noteError}>
              <Textarea
                id={`${name}-note`}
                value={note}
                maxLength={300}
                aria-invalid={Boolean(noteError)}
                onChange={(e) => (setNote(e.target.value), setNoteError(null))}
                placeholder="Only the blue one is left. Order it again."
                className="min-h-20"
              />
            </Field>
          </div>
          <SheetFooter>
            {error && <Alert tone="danger">{error}</Alert>}
            <Button type="submit" variant="danger" block className="h-12" disabled={sending}>
              {sending ? "Declining…" : "Decline order"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}

const cancelPicks = ["Accepted by mistake", "It sold at the booth"]

type SheetProps = { open: boolean; onOpenChange: (open: boolean) => void; onSubmit: (reason: string) => Promise<string | null> }

// Cancel order, before payment, with a reason (00 §4, 02 P6).
export function CancelSheet({ number, ...props }: SheetProps & { number: string }) {
  return (
    <ReasonSheet
      {...props}
      title={`Cancel ${number}?`}
      description="The customer is emailed with your reason. Nothing was charged."
      picks={cancelPicks}
      otherLabel="Reason for the customer"
      submit="Cancel order"
      busy="Canceling…"
    />
  )
}

// Can't hand it over, after payment and before pickup (05 §7.3): the booth's part fails and its goods are refunded.
export function HandOverSheet({ number, subtotal, ...props }: SheetProps & { number: string; subtotal: string }) {
  return (
    <ReasonSheet
      {...props}
      title={`Can't hand over ${number}?`}
      description={`The buyer gets ${subtotal} back. The rest of their order still goes out.`}
      picks={["Out of stock", "Just sold at the booth"]}
      otherLabel="Reason for the buyer"
      submit="Can't hand it over"
      busy="Sending…"
    />
  )
}

// A required reason: quick picks that fill it, or Other to write one.
export function ReasonSheet({
  open,
  onOpenChange,
  onSubmit,
  title,
  description,
  picks,
  otherLabel,
  submit: submitLabel,
  busy,
  maxLength = 300,
  variant = "danger",
}: SheetProps & { title: string; description: string; picks: string[]; otherLabel: string; submit: string; busy: string; maxLength?: number; variant?: "danger" | "primary" }) {
  const [pick, setPick] = React.useState<string | null>(null)
  const [other, setOther] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [sending, setSending] = React.useState(false)
  const name = React.useId()
  const reason = pick === "other" ? other.trim() : pick

  // Starts fresh each time it opens.
  function change(next: boolean) {
    if (!next) {
      setPick(null)
      setOther("")
      setError(null)
    }
    onOpenChange(next)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!reason) return setError(pick === "other" ? "Write a reason" : "Pick a reason")
    setSending(true)
    const refused = await onSubmit(reason)
    setSending(false)
    if (refused) return setError(refused)
    setPick(null)
    setOther("")
  }

  return (
    <Sheet open={open} onOpenChange={change}>
      <SheetContent side="bottom" className={sheetMotion}>
        <form onSubmit={submit} className="flex min-h-0 flex-col overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>{description}</SheetDescription>
          </SheetHeader>
          <fieldset className="flex flex-col gap-2 px-4 pt-4 md:px-6">
            <legend className="sr-only">Reason</legend>
            {[...picks, "other"].map((p) => (
              <ChoiceCard key={p} className="min-h-12 items-center py-3">
                <input type="radio" name={name} value={p} checked={pick === p} onChange={() => (setPick(p), setError(null))} className="size-5 accent-ink" />
                <span className="text-body">{p === "other" ? "Other" : p}</span>
              </ChoiceCard>
            ))}
          </fieldset>
          {pick === "other" && (
            <div className="px-4 pt-4 md:px-6">
              <Field label={otherLabel} htmlFor={`${name}-reason`}>
                <Textarea id={`${name}-reason`} value={other} maxLength={maxLength} onChange={(e) => setOther(e.target.value)} className="min-h-20" />
              </Field>
            </div>
          )}
          <SheetFooter>
            {error && <Alert tone="danger">{error}</Alert>}
            <Button type="submit" variant={variant} block className="h-12" disabled={sending}>
              {sending ? busy : submitLabel}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
