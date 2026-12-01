"use client"

import { addressFieldsSchema, type Address, type MeResponse } from "@creavent/shared"
import { zodResolver } from "@hookform/resolvers/zod"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import * as React from "react"
import { useForm } from "react-hook-form"
import { toast } from "sonner"
import type { z } from "zod"

import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, InputPrefix } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import { safeNext } from "@/lib/safe-next"
import { emptyPin, PinPicker, usePinLocation, type PinState } from "./pin-picker"
import { addressesKey } from "./queries"

type Fields = z.input<typeof addressFieldsSchema>

const apiMessage = (error: unknown) => (error as { message?: string } | undefined)?.message ?? "Something went wrong. Try again."
const national = (phone: string | null) => phone?.replace(/^\+63/, "") ?? ""

// Add or edit a delivery address (docs/event-shop/02-flows-and-pages.md P4):
// the map pin first, then the fields. It saves only with a confirmed pin in a
// delivery city; the barangay always comes from the pin.
export function AddressForm({ me, address }: { me: MeResponse; address?: Address }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [error, setError] = React.useState<string | null>(null)
  const [pin, setPin] = React.useState<PinState>(() =>
    address
      ? {
          pin: { latitude: address.latitude, longitude: address.longitude },
          source: address.pinSource,
          gpsAccuracyM: address.gpsAccuracyM,
          googlePlaceId: address.googlePlaceId,
          confirmed: true,
        }
      : emptyPin
  )
  const located = usePinLocation(pin.pin)
  const ready = pin.confirmed && pin.pin !== null && located.data?.kind === "ok"
  const { register, handleSubmit, reset, formState } = useForm<Fields, unknown, z.output<typeof addressFieldsSchema>>({
    resolver: zodResolver(addressFieldsSchema),
    defaultValues: {
      label: address?.label ?? "",
      recipientName: address?.recipientName ?? me.fullName,
      phone: national(address?.phone ?? me.phone),
      addressLine: address?.addressLine ?? "",
      landmark: address?.landmark ?? "",
      notes: address?.notes ?? "",
    },
  })
  const err = (name: keyof Fields) => formState.errors[name]?.message

  async function onSubmit(values: z.output<typeof addressFieldsSchema>) {
    if (!ready || !pin.pin || !pin.source) return
    setError(null)
    const body = { ...values, ...pin.pin, pinSource: pin.source, gpsAccuracyM: pin.gpsAccuracyM, googlePlaceId: pin.googlePlaceId, pinConfirmed: true as const }
    const res = address
      ? await api.PUT("/api/me/addresses/{id}", { params: { path: { id: address.id } }, body })
      : await api.POST("/api/me/addresses", { body })
    if (!res.data) return setError(apiMessage(res.error))
    await queryClient.invalidateQueries({ queryKey: addressesKey })
    // Next keeps this page's state for the next visit: the next new address starts empty.
    if (!address) {
      reset()
      setPin(emptyPin)
    }
    toast.success("Address saved")
    // From the checkout's "Add an address", back to the checkout (02 P5).
    router.push(safeNext(new URLSearchParams(window.location.search).get("next")) ?? "/account#addresses")
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      // The sticky Save bar on phones never hides the field being typed in.
      className="flex flex-col gap-6 max-md:pb-32 max-md:[&_:is(input,textarea)]:scroll-mb-32 md:grid md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:items-start md:gap-8"
    >
      <div className="max-md:-mx-4 md:sticky md:top-6">
        <PinPicker value={pin} onChange={setPin} confirmLabel="This is my door" help="Put the pin on your door. The rider follows it." />
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        <Field label="Label" optional htmlFor="label" help="For example, Home or Office" error={err("label")}>
          <Input id="label" aria-invalid={!!err("label")} {...register("label")} />
        </Field>
        <Field label="Recipient name" htmlFor="recipientName" error={err("recipientName")}>
          <Input id="recipientName" autoComplete="name" aria-invalid={!!err("recipientName")} {...register("recipientName")} />
        </Field>
        <Field label="Mobile number" htmlFor="phone" help="The rider calls this number." error={err("phone")}>
          <InputPrefix prefix="+63">
            <Input id="phone" type="tel" inputMode="tel" autoComplete="tel-national" aria-invalid={!!err("phone")} {...register("phone")} />
          </InputPrefix>
        </Field>
        <Field label="House, street and building" htmlFor="addressLine" error={err("addressLine")}>
          <Input id="addressLine" autoComplete="address-line1" placeholder="12 Example St, Purok 5" aria-invalid={!!err("addressLine")} {...register("addressLine")} />
        </Field>
        <Field label="Landmark" htmlFor="landmark" help="What the rider can look for. Staff search it when they book." error={err("landmark")}>
          <Input id="landmark" placeholder="Beside the green gate, near Purok 5 chapel" aria-invalid={!!err("landmark")} {...register("landmark")} />
        </Field>
        <Field label="Notes for the rider" optional htmlFor="notes" error={err("notes")}>
          <Textarea id="notes" className="min-h-18" placeholder="Call when you're at the gate" aria-invalid={!!err("notes")} {...register("notes")} />
        </Field>

        {error && <Alert tone="danger">{error}</Alert>}

        <div className="flex flex-col gap-2 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-10 max-md:border-t max-md:border-border max-md:bg-surface max-md:px-4 max-md:pt-3 max-md:pb-5 max-md:shadow-up">
          {!ready && <p className="text-help text-muted">Confirm the pin on the map to save.</p>}
          <Button type="submit" block disabled={!ready || formState.isSubmitting}>
            {formState.isSubmitting ? "Saving…" : "Save address"}
          </Button>
        </div>

        {address && <DeleteAddress id={address.id} />}
      </div>
    </form>
  )
}

// Deleting keeps no personal data (00 §4, retention), so it asks first.
function DeleteAddress({ id }: { id: string }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [open, setOpen] = React.useState(false)
  const [state, setState] = React.useState<"idle" | "deleting" | "failed">("idle")

  async function remove() {
    setState("deleting")
    const res = await api.DELETE("/api/me/addresses/{id}", { params: { path: { id } } })
    if (res.response.status !== 204) return setState("failed")
    await queryClient.invalidateQueries({ queryKey: addressesKey })
    toast.success("Address deleted")
    router.push("/account#addresses")
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="danger-ghost" className="self-start" onClick={() => setOpen(true)}>
        Delete address
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this address?</DialogTitle>
          <DialogDescription>Orders you placed keep their own copy of it.</DialogDescription>
        </DialogHeader>
        {state === "failed" && <Alert tone="danger">We couldn&apos;t delete it. Try again.</Alert>}
        <DialogFooter className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
          <DialogClose asChild>
            <Button type="button" variant="secondary">
              Keep it
            </Button>
          </DialogClose>
          <Button type="button" variant="danger" disabled={state === "deleting"} onClick={remove}>
            Delete address
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
