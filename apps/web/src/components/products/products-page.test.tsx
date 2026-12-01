import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { renderWithQuery } from "@/test-utils"
import { inbox, vendorOrder } from "@/components/vendor-orders/fixtures"
import { VendorOrdersProvider } from "@/components/vendor-orders/live"
import { catalog, FOOD, product } from "./fixtures"
import { ProductsPage } from "./products-page"

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), PUT: vi.fn() } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("next/navigation", () => ({ usePathname: () => "/vendor/products", useRouter: () => ({ push: vi.fn() }) }))

function serve(data: unknown) {
  vi.mocked(api.GET).mockResolvedValue({ data, response: { status: 200 } } as never)
}

const jacket = product({ name: "Denim jacket", price: 450, photos: [{ id: "f1000000-0000-4000-8000-000000000001", url: "https://files.test/jacket.webp" }] })
const tote = product({ name: "Vintage tote", price: 1250 })
const shirt = product({ name: "Barong shirt", isActive: false, orderable: false, notOrderableReason: "inactive" })
const brew = product({ name: "Cold brew", price: 120, categoryId: FOOD, categoryName: "Food and drinks", orderable: false, notOrderableReason: "category_excluded" })

const row = (name: string) => screen.getByRole("article", { name })

beforeEach(() => {
  vi.clearAllMocks()
})

// /vendor/products (docs/event-shop/02-flows-and-pages.md P2, §3.2, §4.4).
describe("ProductsPage (/vendor/products)", () => {
  it("starts empty with what the catalog is for and Add a product", async () => {
    serve(catalog([]))
    renderWithQuery(<ProductsPage />)

    expect(await screen.findByRole("heading", { level: 1, name: "Products" })).toBeInTheDocument()
    expect(screen.getByText("Add the things you sell. Customers can order them during markets where your slot is confirmed.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Add a product" })).toHaveAttribute("href", "/vendor/products/new")
  })

  it("lists each product with its photo, name, price, category and status, opening its form", async () => {
    serve(catalog([jacket, shirt, brew]))
    renderWithQuery(<ProductsPage />)

    const first = await screen.findByRole("article", { name: "Denim jacket" })
    expect(within(first).getByRole("img", { name: "Denim jacket" })).toHaveAttribute("src", "https://files.test/jacket.webp")
    expect(within(first).getByText("₱450")).toBeInTheDocument()
    expect(within(first).getByText("Preloved clothing")).toBeInTheDocument()
    expect(within(first).getByText("Listed")).toBeInTheDocument()
    expect(within(first).getByRole("link", { name: "Denim jacket" })).toHaveAttribute("href", `/vendor/products/${jacket.id}`)
    expect(within(row("Barong shirt")).getByText("Not listed")).toBeInTheDocument()
    expect(within(row("Cold brew")).getByText("Buy at the booth")).toBeInTheDocument()
    expect(screen.getByText("Your products show online at markets where your slot is confirmed.")).toBeInTheDocument()
  })

  it("filters by status, with a count on each chip", async () => {
    serve(catalog([jacket, product({ name: "Sold tote", soldOut: true, soldOutUntil: "2026-11-30T16:00:00.000Z", orderable: false, notOrderableReason: "sold_out" }), shirt]))
    renderWithQuery(<ProductsPage />)

    const filters = await screen.findByRole("group", { name: "Show" })
    const chip = (label: string) => within(filters).getByRole("button", { name: new RegExp(`^${label}`) })
    expect(chip("All")).toHaveAttribute("aria-pressed", "true")
    expect(chip("All")).toHaveTextContent("All3")
    expect(chip("Listed")).toHaveTextContent("Listed2")
    expect(chip("Sold out today")).toHaveTextContent("Sold out today1")
    expect(chip("Not listed")).toHaveTextContent("Not listed1")

    await userEvent.click(chip("Not listed"))

    expect(screen.getAllByRole("article")).toHaveLength(1)
    expect(row("Barong shirt")).toBeInTheDocument()
  })

  it("names each Sold out today switch after its product", async () => {
    serve(catalog([jacket, tote]))
    renderWithQuery(<ProductsPage />)

    await screen.findByRole("article", { name: "Denim jacket" })
    expect(screen.getByRole("switch", { name: "Sold out today: Denim jacket" })).toBeInTheDocument()
    expect(screen.getByRole("switch", { name: "Sold out today: Vintage tote" })).toBeInTheDocument()
  })

  it("marks a product sold out today from its row, and says until when", async () => {
    serve(catalog([jacket, tote]))
    const soldOut = { ...jacket, soldOut: true, soldOutUntil: "2026-11-30T16:00:00.000Z", orderable: false, notOrderableReason: "sold_out" as const }
    vi.mocked(api.PUT).mockResolvedValue({ data: { product: soldOut, waitingOrderCount: 0 }, response: { status: 200 } } as never)
    renderWithQuery(<ProductsPage />)

    const toggle = within(await screen.findByRole("article", { name: "Denim jacket" })).getByRole("switch", { name: "Sold out today: Denim jacket" })
    expect(toggle).toHaveAttribute("aria-checked", "false")
    await userEvent.click(toggle)

    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/products/{id}/sold-out", { params: { path: { id: jacket.id } }, body: { soldOut: true } })
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Denim jacket is sold out until the end of today."))
    expect(within(row("Denim jacket")).getByRole("switch", { name: "Sold out today: Denim jacket" })).toHaveAttribute("aria-checked", "true")
    expect(within(row("Denim jacket")).getAllByText("Sold out today").length).toBeGreaterThan(1)
  })

  it("turns Sold out today off again", async () => {
    const soldOut = { ...jacket, soldOut: true, soldOutUntil: "2026-11-30T16:00:00.000Z", orderable: false, notOrderableReason: "sold_out" as const }
    serve(catalog([soldOut]))
    vi.mocked(api.PUT).mockResolvedValue({ data: { product: jacket, waitingOrderCount: 0 }, response: { status: 200 } } as never)
    renderWithQuery(<ProductsPage />)

    await userEvent.click(within(await screen.findByRole("article", { name: "Denim jacket" })).getByRole("switch", { name: "Sold out today: Denim jacket" }))

    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/products/{id}/sold-out", { params: { path: { id: jacket.id } }, body: { soldOut: false } })
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Denim jacket can be ordered again."))
  })

  it("moves a product up or down, and says where it went", async () => {
    const third = product({ name: "Barong shirt" })
    serve(catalog([jacket, tote, third]))
    vi.mocked(api.PUT).mockResolvedValue({ data: catalog([jacket, third, tote]), response: { status: 200 } } as never)
    renderWithQuery(<ProductsPage />)

    await screen.findByRole("article", { name: "Denim jacket" })
    expect(screen.getByRole("button", { name: "Move Denim jacket up" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Move Barong shirt down" })).toBeDisabled()

    await userEvent.click(screen.getByRole("button", { name: "Move Barong shirt up" }))

    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/products/sort", { body: { productIds: [jacket.id, third.id, tote.id] } })
    await vi.waitFor(() => expect(screen.getAllByRole("article").map((a) => within(a).getByRole("link").textContent)).toEqual(["Denim jacket", "Barong shirt", "Vintage tote"]))
    expect(screen.getByText("Barong shirt moved to 2 of 3.")).toBeInTheDocument()
  })

  it("changes the order only from All, where every product shows", async () => {
    serve(catalog([jacket, shirt, tote]))
    renderWithQuery(<ProductsPage />)

    await userEvent.click(within(await screen.findByRole("group", { name: "Show" })).getByRole("button", { name: /^Listed/ }))

    expect(screen.getByRole("button", { name: "Move Vintage tote up" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Move Denim jacket down" })).toBeDisabled()
    expect(screen.getByText("Show all to change the order.")).toBeInTheDocument()
  })

  it("only shows the list while the vendor role is suspended", async () => {
    serve(catalog([jacket, tote], { suspended: true }))
    renderWithQuery(<ProductsPage />)

    const first = await screen.findByRole("article", { name: "Denim jacket" })
    expect(within(first).getByRole("switch", { name: "Sold out today: Denim jacket" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Move Vintage tote up" })).toBeDisabled()
    expect(screen.queryByRole("link", { name: "Add a product" })).not.toBeInTheDocument()
  })

  // "Take orders online" and the Vendor Terms (02 P2 step 2, 00 §4: orders_enabled_at).
  it("turns on Take orders online only once the Vendor Terms are accepted", async () => {
    serve(catalog([jacket]))
    vi.mocked(api.PUT).mockResolvedValue({ data: { ordersEnabledAt: "2026-12-19T11:00:00.000Z" }, response: { status: 200 } } as never)
    renderWithQuery(<ProductsPage />)

    const toggle = await screen.findByRole("switch", { name: "Take orders online" })
    await userEvent.click(toggle)
    expect(screen.getByText("When a buyer orders from your booth, we share your name, mobile number and booth location with the courier and its rider so they can collect the order.")).toBeInTheDocument()
    // Still off while the terms wait (handbook walk issue 5), and says the terms opened below.
    expect(toggle).not.toBeChecked()
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("Off: customers see your products with “Buy at the booth”.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Start taking orders" }))
    expect(screen.getByText("Accept the Vendor Terms to take orders online")).toBeInTheDocument()
    expect(toggle).not.toBeChecked()
    expect(api.PUT).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole("checkbox", { name: /I accept the Vendor Terms/ }))
    await userEvent.click(screen.getByRole("button", { name: "Start taking orders" }))
    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/ordering", { body: { enabled: true, acceptTerms: true } })
    expect(await screen.findByRole("switch", { name: "Take orders online" })).toBeChecked()
  })

  it("closes the Vendor Terms when the switch is tapped again, leaving it off", async () => {
    serve(catalog([jacket]))
    renderWithQuery(<ProductsPage />)

    const toggle = await screen.findByRole("switch", { name: "Take orders online" })
    await userEvent.click(toggle)
    await userEvent.click(screen.getByRole("checkbox", { name: /I accept the Vendor Terms/ }))
    await userEvent.click(toggle)

    expect(screen.queryByRole("button", { name: "Start taking orders" })).not.toBeInTheDocument()
    expect(toggle).not.toBeChecked()
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    expect(api.PUT).not.toHaveBeenCalled()
    // Opened again, the terms wait for a new tick.
    await userEvent.click(toggle)
    expect(screen.getByRole("checkbox", { name: /I accept the Vendor Terms/ })).not.toBeChecked()
  })

  it("turns Take orders online off, saying placed orders carry on", async () => {
    serve(catalog([jacket], { ordersEnabledAt: "2026-12-19T11:00:00.000Z" }))
    vi.mocked(api.PUT).mockResolvedValue({ data: { ordersEnabledAt: null }, response: { status: 200 } } as never)
    renderWithQuery(<ProductsPage />)

    const toggle = await screen.findByRole("switch", { name: "Take orders online" })
    expect(toggle).toBeChecked()
    await userEvent.click(toggle)
    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/ordering", { body: { enabled: false } })
    expect(toast.success).toHaveBeenCalledWith("New orders stop. Orders already placed carry on.")
  })

  it("warns on a sold-out product's row while a new order holds it, with Open orders", async () => {
    const sold = product({ name: "Denim jacket", soldOut: true, soldOutUntil: "2026-12-19T16:00:00.000Z", orderable: false, notOrderableReason: "sold_out" })
    const order = vendorOrder()
    order.items[0]!.productId = sold.id
    vi.mocked(api.GET).mockImplementation(async (path: string) => ({ data: path === "/api/vendor/products" ? catalog([sold, tote]) : inbox([order]), response: { status: 200 } }) as never)
    renderWithQuery(
      <VendorOrdersProvider enabled>
        <ProductsPage />
      </VendorOrdersProvider>
    )

    const row = await screen.findByRole("article", { name: "Denim jacket" })
    expect(await within(row).findByText("1 new order has Denim jacket. Answer it in Orders.")).toBeInTheDocument()
    expect(within(row).getByRole("link", { name: "Open orders" })).toHaveAttribute("href", "/vendor/orders")
    expect(within(screen.getByRole("article", { name: "Vintage tote" })).queryByText(/new order/)).not.toBeInTheDocument()
  })

  it("says when the list can't load", async () => {
    vi.mocked(api.GET).mockResolvedValue({ data: undefined, response: { status: 500 } } as never)
    renderWithQuery(<ProductsPage />)

    expect(await screen.findByText("We couldn't load your products. Refresh to try again.")).toBeInTheDocument()
  })
})
