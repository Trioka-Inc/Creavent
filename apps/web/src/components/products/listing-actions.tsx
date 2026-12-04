"use client"

import type { VendorProduct, VendorProducts } from "@creavent/shared"
import { useQueryClient } from "@tanstack/react-query"
import * as React from "react"
import { toast } from "sonner"

import { saveError } from "@/components/events/queries"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api } from "@/lib/api"
import { productsKey } from "./queries"

// Stop listing, List again and Delete product, shared by a product's row and
// its edit page (docs/event-shop/02-flows-and-pages.md P2, §3.2).

// The fields the API takes, from a saved product.
const saved = (p: VendorProduct) => ({ name: p.name, description: p.description, price: p.price, categoryId: p.categoryId, isActive: p.isActive, photoFileIds: p.photos.map((x) => x.id) })

export function useToggleListing(p: VendorProduct) {
  const queryClient = useQueryClient()
  const [pending, setPending] = React.useState(false)

  async function toggle() {
    setPending(true)
    const res = await api.PUT("/api/vendor/products/{id}", { params: { path: { id: p.id } }, body: { ...saved(p), isActive: !p.isActive } })
    setPending(false)
    if (!res.data) return toast.error(saveError(res.error).message)
    const updated = res.data
    queryClient.setQueryData<VendorProducts>(productsKey, (old) => old && { ...old, products: old.products.map((x) => (x.id === updated.id ? updated : x)) })
    toast.success(updated.isActive ? `${p.name} is listed again.` : `${p.name} is no longer listed.`)
  }

  return { pending, toggle }
}

// focusOnClose names the element that takes the keyboard once the dialog is
// gone. It runs at that moment, so it also works when deleting removed the row
// that held the dialog.
export function DeleteProductDialog({
  product: p,
  open,
  onOpenChange,
  onDeleted,
  focusOnClose,
}: {
  product: VendorProduct
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted?: () => void
  focusOnClose?: (deleted: boolean) => string
}) {
  const queryClient = useQueryClient()
  const deleted = React.useRef(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function remove() {
    setBusy(true)
    setError(null)
    const res = await api.DELETE("/api/vendor/products/{id}", { params: { path: { id: p.id } } })
    setBusy(false)
    if (res.response.status !== 204) return setError(saveError(res.error).message)
    deleted.current = true
    queryClient.setQueryData<VendorProducts>(productsKey, (old) => old && { ...old, products: old.products.filter((x) => x.id !== p.id) })
    toast.success(`${p.name} is deleted.`)
    onDeleted?.()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="md:max-w-[480px]"
        onCloseAutoFocus={
          focusOnClose &&
          ((e) => {
            e.preventDefault()
            document.getElementById(focusOnClose(deleted.current))?.focus()
          })
        }
      >
        <DialogHeader>
          <DialogTitle className="break-words">{`Delete ${p.name}?`}</DialogTitle>
          <DialogDescription>It disappears from your list. Past orders keep its name and price.</DialogDescription>
        </DialogHeader>
        {error && <p className="text-help text-danger-ink">{error}</p>}
        <DialogFooter className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Keep it
          </Button>
          <Button type="button" variant="danger" disabled={busy} onClick={remove}>
            Delete product
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
