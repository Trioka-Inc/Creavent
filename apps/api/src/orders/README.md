# orders

The prototype's ordering area (`docs/event-shop/01-data-and-api.md` §3.2, §5.4 to §5.8). B4 built placing an order and the vendor's answer:

- `order-status.ts`: `changeOrderStatus` (accept, decline, expire, cancel, pay, expire_payment, and B6's complete and fail), its emails, `cancelOpenOrders` for the system cancels, and `queueStaffAlert`. Paying creates the order's delivery (`src/deliveries/`).
- `ordering.service.ts`: the live ordering status (`GET /api/events/:slug/ordering`), the quote and placing an order.
- `vendor-orders.service.ts`, `consumer-orders.service.ts`: the vendor's inbox and answers, the consumer's orders.
- `expire-orders.ts`: the every-minute job that expires orders nobody answered by `accept_by`.
- `ordering-window.ts`, `order-money.ts`, `order-views.ts`: the window, the money in an order, and what each side sees.

The delivery fee is one pure function:

- `delivery-fee.ts`: `computeDeliveryFee(venue, dropoff, config)`, the distance-based delivery fee (`docs/event-shop/00-overview.md` §4, Delivery fee). Haversine distance times `DELIVERY_ROAD_FACTOR`, rounded to 2 decimals, then the base fee, the per-km fee, the minimum and the round-up. Over `DELIVERY_MAX_KM` it answers `inRange: false`.

Its config comes from `deliveryFeeConfig()` in `src/config.ts`, which never throws: a bad `DELIVERY_*` value makes it answer `available: false` with the reasons, so ordering answers 503 while the app still starts.

The quote, placing an order and the live status use it. Paying (B5) is in `src/order-payments/`: accept sets `pay_by` and starts the order's payment, and `pay` and `expire_payment` are actions here. B6 adds delivery.
