"use client"

import { LinkSimpleIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

// "Copy link" on public pages: links are shared in Facebook groups (sitemap §1).
export function CopyLinkButton({ className, block = true }: { className?: string; block?: boolean }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href.split("?")[0]!)
      // Top of the screen: on phones the bottom holds the pinned actions.
      toast.success("Link copied", { position: "top-center" })
    } catch {
      toast.error("Couldn't copy the link. Copy it from the address bar.", { position: "top-center" })
    }
  }
  return (
    <Button type="button" variant="secondary" block={block} className={className} onClick={copy}>
      <LinkSimpleIcon aria-hidden="true" />
      Copy link
    </Button>
  )
}
