"use client"

import { datasets, type Dataset } from "./mock-api"

import { useSearchParams } from "next/navigation"

import { CountsPage } from "@/components/admin-counts/counts"
import { Container } from "@/components/ui/container"

// Dev-only break-ui harness for the admin counts page: the real component, with the API answered by the
// fixtures (mock-api.ts).
export function Harness() {
  const data = (useSearchParams().get("data") ?? "demo") as Dataset
  return (
    <>
      <Container className="py-6">
        <CountsPage key={data} />
      </Container>
      <div className="fixed bottom-3 left-1/2 z-[60] flex -translate-x-1/2 gap-1 rounded-lg bg-[#e5e5e5] p-1 font-[system-ui] text-[12px] text-[#000] shadow-md">
        {(Object.keys(datasets) as Dataset[]).map((d) => (
          <a key={d} href={`/dev/counts?data=${d}`} className={`rounded-md px-2 py-1 text-[#000] no-underline ${d === data ? "bg-[#fff]" : ""}`}>
            {d}
          </a>
        ))}
      </div>
    </>
  )
}
