// @vitest-environment node
import nodemailer from "nodemailer"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { POST } from "./route"

const sendMail = vi.fn()
vi.mock("nodemailer", () => ({ default: { createTransport: vi.fn(() => ({ sendMail })) } }))

const email = { to: "maria@example.com", subject: "Confirm your email", html: "<p>Hi</p>", text: "Hi" }

const post = (body: unknown, secret?: string) =>
  POST(
    new Request("http://localhost:3100/internal/email", {
      method: "POST",
      headers: { "content-type": "application/json", ...(secret ? { "x-email-secret": secret } : {}) },
      body: JSON.stringify(body),
    })
  )

// The API's outbox sends each email through here: Render's free plan blocks
// outbound SMTP (docs/deploy-free.md).
describe("POST /internal/email", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("EMAIL_ROUTE_SECRET", "s3cret")
    vi.stubEnv("SMTP_USER", "team@gmail.com")
    vi.stubEnv("SMTP_PASS", "app-password")
    vi.stubEnv("EMAIL_FROM", "Creavent <team@gmail.com>")
    sendMail.mockResolvedValue({ messageId: "<id@gmail.com>" })
  })
  afterEach(() => vi.unstubAllEnvs())

  it("sends through Gmail SMTP on port 465 and answers with the message id", async () => {
    const res = await post(email, "s3cret")

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ messageId: "<id@gmail.com>" })
    expect(nodemailer.createTransport).toHaveBeenCalledWith({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: "team@gmail.com", pass: "app-password" },
    })
    expect(sendMail).toHaveBeenCalledWith({ from: "Creavent <team@gmail.com>", ...email })
  })

  it("uses STARTTLS on port 587", async () => {
    vi.stubEnv("SMTP_PORT", "587")

    await post(email, "s3cret")

    expect(nodemailer.createTransport).toHaveBeenCalledWith(expect.objectContaining({ port: 587, secure: false }))
  })

  it("refuses a wrong or missing secret", async () => {
    expect((await post(email, "nope")).status).toBe(401)
    expect((await post(email)).status).toBe(401)
    expect(sendMail).not.toHaveBeenCalled()
  })

  it("refuses when no secret is configured", async () => {
    vi.stubEnv("EMAIL_ROUTE_SECRET", "")

    expect((await post(email, "")).status).toBe(401)
  })

  it("refuses a body that isn't one email, and never takes a sender from it", async () => {
    expect((await post({ ...email, to: "not an email" }, "s3cret")).status).toBe(400)
    expect((await post({ ...email, subject: "" }, "s3cret")).status).toBe(400)
    expect((await post({ ...email, from: "someone@else.com" }, "s3cret")).status).toBe(400)
    expect(sendMail).not.toHaveBeenCalled()
  })

  it("answers 503 while SMTP isn't set up", async () => {
    vi.stubEnv("SMTP_PASS", "")

    expect((await post(email, "s3cret")).status).toBe(503)
    expect(sendMail).not.toHaveBeenCalled()
  })

  it("answers 502 with the reason when Gmail refuses, so the API tries again", async () => {
    sendMail.mockRejectedValue(new Error("Invalid login: 535-5.7.8 Username and Password not accepted"))

    const res = await post(email, "s3cret")

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ message: "Invalid login: 535-5.7.8 Username and Password not accepted" })
  })
})
