import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"

import { Toaster } from "@/components/ui/sonner"
import { EventShopProvider } from "@/lib/event-shop"
import { eventShopEnabled } from "@/lib/event-shop-server"
import { QueryProvider } from "@/lib/query-provider"
import { BRAND_LINE, siteUrl } from "@/lib/seo"
import "./globals.css"

const geist = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

// metadataBase makes canonical and share image addresses absolute (docs/seo-plan.md, PR 1).
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: "Creavent",
  description: BRAND_LINE,
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body className="min-h-dvh">
        <QueryProvider>
          <EventShopProvider enabled={eventShopEnabled()}>{children}</EventShopProvider>
        </QueryProvider>
        <Toaster position="bottom-center" />
      </body>
    </html>
  )
}
