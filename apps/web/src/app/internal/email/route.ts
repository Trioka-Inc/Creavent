import nodemailer from "nodemailer"
import { z } from "zod"

import { secretMatches } from "@/lib/secret-matches"

// One rendered email. The sender is never taken from the body, so the route
// can't send as anyone else.
const bodySchema = z.strictObject({
  to: z.email().max(320),
  subject: z.string().min(1).max(300),
  html: z.string().min(1).max(500_000),
  text: z.string().min(1).max(200_000),
})

// The API's outbox sends each email through here with EMAIL_ROUTE_SECRET:
// Render's free plan blocks outbound SMTP ports, Vercel only port 25
// (https://vercel.com/kb/guide/serverless-functions-and-smtp). Gmail SMTP with
// an app password (docs/deploy-free.md). A non-2xx answer makes the API retry.
export async function POST(request: Request) {
  if (!secretMatches(request.headers.get("x-email-secret"), process.env.EMAIL_ROUTE_SECRET)) return new Response(null, { status: 401 })
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return new Response(null, { status: 400 })
  const { SMTP_USER: user, SMTP_PASS: pass, EMAIL_FROM: from } = process.env
  if (!user || !pass || !from) return Response.json({ message: "SMTP_USER, SMTP_PASS and EMAIL_FROM must be set" }, { status: 503 })

  const port = Number(process.env.SMTP_PORT || 465)
  // 465 is TLS from the start; 587 upgrades with STARTTLS.
  const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST || "smtp.gmail.com", port, secure: port === 465, auth: { user, pass } })
  try {
    // Awaited before answering: the function stops once it answers, which
    // would cut off a send still in flight (the Vercel guide above).
    const info = await transport.sendMail({ from, ...parsed.data })
    return Response.json({ messageId: info.messageId })
  } catch (error) {
    return Response.json({ message: (error as Error).message }, { status: 502 })
  }
}
