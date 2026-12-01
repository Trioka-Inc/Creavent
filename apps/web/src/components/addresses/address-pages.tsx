"use client"

import Link from "next/link"
import type * as React from "react"

import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Container } from "@/components/ui/container"
import { useMe } from "@/lib/queries"
import { AddressForm } from "./address-form"
import { useAddresses } from "./queries"

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Container className="flex flex-col gap-2 py-2 md:gap-4 md:py-8">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-muted">
        <Link href="/account#addresses" className="inline-flex min-h-11 items-center hover:text-ink">
          Account
        </Link>
        <span aria-hidden="true">/</span>
        <span>Delivery addresses</span>
      </nav>
      <h1 className="mb-2 text-h1 break-words">{title}</h1>
      {children}
    </Container>
  )
}

const loading = <p role="status" className="p-8 text-sm text-muted">Loading…</p>

// /account/addresses/new (02 P4).
export function NewAddressPage() {
  const { data: me } = useMe()
  if (!me) return loading
  return (
    <Frame title="Add an address">
      <AddressForm me={me} />
    </Frame>
  )
}

// /account/addresses/[id]: the owner's live address, or a plain refusal.
export function EditAddressPage({ id }: { id: string }) {
  const { data: me } = useMe()
  const { data: addresses, isError } = useAddresses()
  if (isError) return <Alert tone="danger">We couldn&apos;t load your addresses. Refresh to try again.</Alert>
  if (!me || !addresses) return loading
  const address = addresses.find((a) => a.id === id)
  if (!address) {
    return (
      <Frame title="Address not found">
        <p className="text-body text-muted">This address isn&apos;t in your account. It may have been deleted.</p>
        <Button asChild variant="secondary" className="self-start">
          <Link href="/account#addresses">Back to your addresses</Link>
        </Button>
      </Frame>
    )
  }
  return (
    <Frame title={`Edit ${address.label ?? "address"}`}>
      <AddressForm me={me} address={address} />
    </Frame>
  )
}
