"use client"

import { barangayLabel, MAX_ADDRESSES } from "@creavent/shared"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"

import { Alert } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"
import { addressesKey, useAddresses } from "./queries"

// The Delivery addresses section of /account (docs/event-shop/02-flows-and-pages.md P4).
export function AddressesSection() {
  const queryClient = useQueryClient()
  const { data: addresses, isPending, isError } = useAddresses()
  const makeDefault = useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.POST("/api/me/addresses/{id}/default", { params: { path: { id } } })
      if (!data) throw new Error("Make default failed")
      return data.addresses
    },
    onSuccess: (list) => queryClient.setQueryData(addressesKey, list),
  })

  if (isPending) return <p role="status" className="text-sm text-muted">Loading…</p>
  if (isError) return <Alert tone="danger">We couldn&apos;t load your addresses. Refresh to try again.</Alert>

  return (
    <div className="flex flex-col gap-4">
      {addresses.length === 0 ? (
        <p className="text-sm text-muted">No delivery addresses yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {addresses.map((a) => {
            const name = a.label ?? a.addressLine
            return (
              <li key={a.id} aria-label={name} className="flex flex-col gap-3 rounded-lg border border-border p-4">
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="flex flex-wrap items-center gap-2 text-label font-semibold">
                    <span className="line-clamp-2 min-w-0 break-words">{name}</span>
                    {a.isDefault && (
                      <Badge tone="info" dot={false}>
                        Default
                      </Badge>
                    )}
                  </p>
                  {/* Kept short so ten addresses stay scannable: the edit page shows them in full. */}
                  <p className="truncate text-sm">{a.recipientName}</p>
                  {a.label && <p className="line-clamp-2 text-sm break-words">{a.addressLine}</p>}
                  <p className="text-sm text-muted">
                    {barangayLabel(a.barangay)}, {a.city}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="secondary">
                    <Link href={`/account/addresses/${a.id}`} aria-label={`Edit ${name}`}>
                      Edit
                    </Link>
                  </Button>
                  {!a.isDefault && (
                    <Button
                      type="button"
                      variant="ghost"
                      aria-label={`Make ${name} the default`}
                      disabled={makeDefault.isPending}
                      onClick={() => makeDefault.mutate(a.id)}
                    >
                      Make default
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {makeDefault.isError && <Alert tone="danger">We couldn&apos;t change the default. Try again.</Alert>}
      {addresses.length >= MAX_ADDRESSES ? (
        <p className="text-sm text-muted">You can keep up to {MAX_ADDRESSES} addresses. Delete one to add another.</p>
      ) : (
        <Button asChild variant="secondary" className="self-start">
          <Link href="/account/addresses/new">Add an address</Link>
        </Button>
      )}
    </div>
  )
}
