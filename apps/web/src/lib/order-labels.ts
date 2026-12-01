import type { DeliveryProvider, DeliveryStatus, OrderCanceledBy, OrderPaymentStatus, OrderStatus } from "@creavent/shared"

type Tone = "neutral" | "info" | "success" | "warning" | "danger"
type Order = { status: OrderStatus; canceledBy: OrderCanceledBy | null; delivery?: { status: DeliveryStatus; riderAssignedAt: string | null } | null }

// One badge per order for consumers and vendors (docs/event-shop/02-flows-and-pages.md
// §4.1): the order and its delivery together.
const canceled = {
  consumer: { consumer: "Canceled by you", vendor: "Canceled by the customer" },
  vendor: { consumer: "Canceled by the vendor", vendor: "Canceled by you" },
  staff: { consumer: "Canceled by Creavent", vendor: "Canceled by Creavent" },
  system: { consumer: "Canceled by Creavent", vendor: "Canceled by Creavent" },
} as const

const labels: Partial<Record<OrderStatus, { consumer: string; vendor: string; tone: Tone }>> = {
  placed: { consumer: "Waiting for the vendor", vendor: "New order", tone: "warning" },
  accepted: { consumer: "Accepted", vendor: "Waiting for payment", tone: "warning" },
  declined: { consumer: "Declined", vendor: "Declined", tone: "danger" },
  expired: { consumer: "No answer from the vendor", vendor: "Missed", tone: "neutral" },
  paid: { consumer: "Paid, booking a rider", vendor: "Paid, get it ready", tone: "info" },
  payment_expired: { consumer: "Not paid in time", vendor: "Not paid in time", tone: "neutral" },
  completed: { consumer: "Delivered", vendor: "Delivered", tone: "success" },
  failed: { consumer: "Not delivered", vendor: "Not delivered", tone: "danger" },
}

const onTheWay: Partial<Record<DeliveryStatus, { consumer: string; vendor: string; tone: Tone }>> = {
  rider_assigned: { consumer: "Rider assigned", vendor: "Rider coming", tone: "info" },
  picked_up: { consumer: "On the way to you", vendor: "Picked up", tone: "info" },
}

// A paid order whose delivery ended, or whose rider was sent back to booking, until staff book another or
// close the order (02 P8).
export function deliveryProblem(o: Order) {
  const d = o.delivery
  return o.status === "paid" && !!d && (d.status === "failed" || d.status === "canceled" || (d.status === "needs_staff" && d.riderAssignedAt !== null))
}

// The consumer's payment row on /orders/[id] (02 §4.1). "Didn't go through": Maya ends a failed or
// cancelled checkout, and Try again starts a new one before pay_by.
export const paymentBadge: Record<OrderPaymentStatus, { label: string; tone: Tone }> = {
  pending: { label: "Not paid yet", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  failed: { label: "Didn't go through", tone: "danger" },
  expired: { label: "Time to pay ran out", tone: "neutral" },
  refunded: { label: "Refunded (test)", tone: "neutral" },
}

export function orderBadge(o: Order, side: "consumer" | "vendor"): { label: string; tone: Tone } {
  if (o.status === "canceled") return { label: canceled[o.canceledBy ?? "system"][side], tone: "neutral" }
  if (deliveryProblem(o)) return { label: "Delivery problem", tone: "warning" }
  const l = (o.status === "paid" && o.delivery && onTheWay[o.delivery.status]) || labels[o.status]
  return l ? { label: l[side], tone: l.tone } : { label: o.status, tone: "neutral" }
}

// Staff see the delivery's own status (02 §4.2).
export const deliveryBadge: Record<DeliveryStatus, { label: string; tone: Tone }> = {
  pending: { label: "Waiting", tone: "neutral" },
  booking: { label: "Booking", tone: "info" },
  needs_staff: { label: "Needs staff", tone: "warning" },
  booked: { label: "Booked", tone: "info" },
  rider_assigned: { label: "Rider assigned", tone: "info" },
  picked_up: { label: "Picked up", tone: "info" },
  delivered: { label: "Delivered", tone: "success" },
  canceled: { label: "Canceled", tone: "danger" },
  failed: { label: "Failed", tone: "danger" },
}

// Provider tags (02 §4.2). maxim_business is reserved, so it has none.
export const providerTag: Partial<Record<DeliveryProvider, string>> = { staff_maxim: "Maxim, by staff", grabexpress: "GrabExpress (sandbox)", test_courier: "Test courier" }
