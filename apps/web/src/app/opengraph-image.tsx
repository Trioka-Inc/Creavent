import { ImageResponse } from "next/og"

import { BRAND_LINE } from "@/lib/seo"

// The default share image (docs/seo-plan.md, PR 1): the "market grid" logo
// and the brand line, for pages with no picture of their own. Colors are the
// design tokens (src/styles/tokens.css).
export const alt = BRAND_LINE
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const INK = "#18181b"
const BRAND = "#c93c17"

export default function Image() {
  const square = (i: number) => ({
    width: 56,
    height: 56,
    borderRadius: 10,
    background: i === 4 ? BRAND : i === 8 ? "transparent" : INK,
    border: i === 8 ? `10px solid ${INK}` : undefined,
  })
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 96, background: "#fafaf9", color: INK }}>
        <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
          <div style={{ display: "flex", flexWrap: "wrap", width: 200, gap: 16 }}>
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} style={square(i)} />
            ))}
          </div>
          <div style={{ fontSize: 120, fontWeight: 600, letterSpacing: -4 }}>creavent</div>
        </div>
        <div style={{ marginTop: 64, fontSize: 44, lineHeight: 1.3, color: "#5c5c63", maxWidth: 980 }}>{BRAND_LINE}</div>
      </div>
    ),
    size
  )
}
