import { randomUUID } from "node:crypto"
import { createServer, type Server } from "node:http"
import type { Page } from "@playwright/test"

// A local stand-in for Maya Checkout's sandbox API (docs/event-shop/03-payments-and-delivery.md §10.1), for
// the payment end-to-end test. The API reaches it through MAYA_API_BASE=http://127.0.0.1:<port>, which the
// live-key guard allows for loopback only. It answers as the sandbox did on 2026-11-29: a new checkout is
// PENDING_TOKEN, cancel works only before payment, failed and cancelled are final. The test never opens
// Maya's real hosted page, which has a reCAPTCHA.
export type FakeCheckout = { id: string; reference: string; totalAmount: string; status: string; redirectUrl: { success: string; failure: string; cancel: string }; cancels: number }

export class FakeMaya {
  checkouts: FakeCheckout[] = []
  // Which key each call authenticated with: create uses the public key, the rest the secret key.
  keys: string[] = []
  private server?: Server

  start(port: number) {
    this.server = createServer((req, res) => {
      let body = ""
      req.on("data", (chunk) => (body += chunk))
      req.on("end", () => {
        const auth = Buffer.from((req.headers.authorization ?? "").replace(/^Basic /, ""), "base64").toString()
        this.keys.push(`${req.method} ${req.url} ${auth.slice(0, 3)}`)
        const send = (status: number, value: unknown) => {
          res.writeHead(status, { "content-type": "application/json" })
          res.end(JSON.stringify(value))
        }
        const url = req.url ?? ""
        if (req.method === "POST" && url === "/checkout/v1/checkouts") {
          const input = JSON.parse(body)
          const c: FakeCheckout = { id: randomUUID(), reference: input.requestReferenceNumber, totalAmount: input.totalAmount.value, status: "PENDING_TOKEN", redirectUrl: input.redirectUrl, cancels: 0 }
          this.checkouts.push(c)
          return send(200, { checkoutId: c.id, redirectUrl: `https://payments-web-sandbox.maya.ph/v2/checkout?id=${c.id}` })
        }
        const pay = url.match(/^\/payments\/v1\/payments\/([^/]+)(\/cancel)?$/)
        const c = pay && this.checkouts.find((x) => x.id === pay[1])
        if (pay && !c) return send(404, { code: "PY0009" })
        if (c && pay?.[2]) {
          c.cancels += 1
          if (c.status !== "PENDING_TOKEN") return send(400, { code: "PY0010", message: "Failed to process payment." })
          c.status = "PAYMENT_CANCELLED"
          return send(200, this.payment(c))
        }
        if (c) return send(200, this.payment(c))
        const rrn = url.match(/^\/payments\/v1\/payment-rrns\/([^/]+)$/)
        if (rrn) {
          const found = this.checkouts.filter((x) => x.reference === rrn[1])
          return found.length ? send(200, found.map((x) => this.payment(x))) : send(404, { code: "PY0009" })
        }
        send(404, { code: "K004" })
      })
    })
    return new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve))
  }

  stop() {
    return new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()))
  }

  last() {
    return this.checkouts.at(-1)!
  }

  payment(c: FakeCheckout) {
    return { id: c.id, isPaid: c.status === "PAYMENT_SUCCESS", status: c.status, amount: String(Number(c.totalAmount)), currency: "PHP", requestReferenceNumber: c.reference, ...(c.status === "PAYMENT_SUCCESS" ? { fundSource: { type: "paymaya" } } : {}) }
  }

  // Maya's hosted page, answered in the browser so the real one (and its CAPTCHA) is never opened.
  static async hostedPage(page: Page) {
    await page.route("https://payments-web-sandbox.maya.ph/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Maya sandbox (fake)</title><h1>Maya sandbox checkout (fake)</h1>" })
    )
  }
}
