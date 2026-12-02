"use client"

import { formatPeso, paymentMethodLabel, type AdminRefund } from "@creavent/shared"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import * as React from "react"
import { toast } from "sonner"

import { saveError } from "@/components/events/queries"
import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import { formatDeadline } from "@/lib/event-format"

type View = "due" | "refunded"

const why = (r: AdminRefund) =>
  r.kind === "booth_failed" ? `A booth couldn't hand over: ${r.reason}` : r.kind === "delivery_failed" ? "The delivery failed" : "The payment arrived after the order ended"

// /admin/refunds (docs/event-shop/05-multi-booth-basket.md §4.5, §7.4): what is owed back after something
// failed, oldest first, and staff's record once it is handled. Test mode: recording one moves no money.
export function RefundsPage() {
  const [view, setView] = React.useState<View>("due")
  const [recording, setRecording] = React.useState<AdminRefund | null>(null)
  const { data, isError } = useQuery({
    queryKey: ["admin", "refunds", view],
    staleTime: 0,
    queryFn: async () => {
      const { data, response } = await api.GET("/api/admin/refunds", { params: { query: { view } } })
      if (!data) throw new Error(`GET /api/admin/refunds failed with ${response.status}`)
      return data
    },
  })

  const body =
    isError && !data ? (
      <Alert tone="danger">We couldn&apos;t load the refunds. Refresh to try again.</Alert>
    ) : !data ? (
      <p role="status" className="text-sm text-muted">
        Loading…
      </p>
    ) : data.refunds.length === 0 ? (
      <p className="rounded-lg border border-dashed border-border-strong p-6 text-body">{view === "due" ? "No refunds due." : "No refunds recorded yet."}</p>
    ) : (
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(min(360px,100%),1fr))]">
        {data.refunds.map((r) => (
          <li key={r.id}>
            <RefundCard r={r} onRecord={() => setRecording(r)} />
          </li>
        ))}
      </ul>
    )

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-h1">Refunds</h1>
      <Alert tone="warning" role="note">
        Test mode: no money moves. Record a refund once it&apos;s handled in the Maya sandbox.
      </Alert>
      <Tabs value={view} onValueChange={(v) => setView(v as View)} className="gap-4">
        <TabsList>
          <TabsTrigger value="due">Due</TabsTrigger>
          <TabsTrigger value="refunded">Refunded</TabsTrigger>
        </TabsList>
        <TabsContent value="due">{body}</TabsContent>
        <TabsContent value="refunded">{body}</TabsContent>
      </Tabs>
      <RecordDialog refund={recording} onClose={() => setRecording(null)} />
    </div>
  )
}

function RefundCard({ r, onRecord }: { r: AdminRefund; onRecord: () => void }) {
  const titleId = React.useId()
  return (
    <article aria-labelledby={titleId} className="flex h-full flex-col gap-2 rounded-lg border border-border bg-surface p-4">
      <h2 id={titleId} className="text-label font-semibold tabular-nums">
        {`${r.marketOrderNumber} · ${formatPeso(r.amount)}`}
      </h2>
      <p className="text-sm break-words">{why(r)}</p>
      <p className="text-sm break-words text-muted">{[r.orderNumber, r.shopName, r.eventName].filter(Boolean).join(" · ")}</p>
      <p className="text-sm break-words text-muted">{`To ${r.consumerName} · ${paymentMethodLabel(r.paymentMethod)}`}</p>
      {r.status === "refunded" ? (
        <>
          <p className="text-sm">{`Recorded by ${r.refundedByName ?? "staff"} · ${r.refundedAt ? formatDeadline(r.refundedAt) : ""}`}</p>
          {r.note && <p className="text-sm break-words text-muted">{r.note}</p>}
        </>
      ) : (
        <Button variant="secondary" className="mt-auto self-start" onClick={onRecord}>
          Record refund
        </Button>
      )}
    </article>
  )
}

function RecordDialog({ refund: r, onClose }: { refund: AdminRefund | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [note, setNote] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const id = React.useId()

  function close() {
    setNote("")
    setError(null)
    onClose()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!r) return
    if (!note.trim()) return setError("Say how it was refunded")
    setSaving(true)
    const res = await api
      .POST("/api/admin/refunds/{id}/record", { params: { path: { id: r.id } }, body: { note: note.trim() } })
      .catch(() => ({ data: undefined, error: { message: "We couldn't reach Creavent. Check your connection and try again." } }))
    setSaving(false)
    void queryClient.invalidateQueries({ queryKey: ["admin", "refunds"] })
    if (!res.data) return setError(saveError(res.error).message)
    toast.success(`Refund recorded for ${r.marketOrderNumber}.`)
    close()
  }

  return (
    <Dialog open={!!r} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        {r && (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <DialogTitle>{`Record the ${formatPeso(r.amount)} refund for ${r.marketOrderNumber}?`}</DialogTitle>
            <DialogDescription>{`For ${r.consumerName}. Nothing is sent from here: this records that it was handled.`}</DialogDescription>
            <Field label="How it was refunded" htmlFor={id} error={error}>
              <Textarea id={id} value={note} maxLength={500} onChange={(e) => (setNote(e.target.value), setError(null))} aria-invalid={!!error} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                Record refund
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
