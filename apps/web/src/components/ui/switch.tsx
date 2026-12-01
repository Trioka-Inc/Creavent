"use client"

import * as React from "react"
import { Switch as SwitchPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

// An on or off setting that applies at once ("Sold out today"). Ink when on.
// The thumb is border-strong when off so the state keeps 3:1 contrast, and
// the touch area reaches 44px around the 24px track.
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer relative inline-flex h-6 w-10 shrink-0 items-center rounded-pill border-[1.5px] border-border-strong bg-surface p-[3px] transition-colors duration-120 ease-out after:absolute after:-inset-[10px] disabled:cursor-not-allowed disabled:opacity-50 data-checked:border-ink data-checked:bg-ink",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-4 rounded-pill bg-border-strong transition-transform duration-120 ease-out data-checked:translate-x-[15px] data-checked:bg-on-inverse motion-reduce:transition-none" />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
