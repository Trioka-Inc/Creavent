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

vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() } }))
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

const search = () => screen.findByRole("searchbox", { name: "Search your products" })
const names = () => screen.queryAllByRole("article").map((a) => within(a).getByRole("link").textContent)

// The row's quick actions.
async function pick(product: string, action: string) {
  await userEvent.click(await screen.findByRole("button", { name: `Actions for ${product}` }))
  await userEvent.click(await screen.findByRole("menuitem", { name: action }))
}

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
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument()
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

  it("searches by name or category, ignoring case, accents and word order", async () => {
    serve(catalog([jacket, tote, brew, product({ name: "Piña fan" })]))
    renderWithQuery(<ProductsPage />)

    const box = await search()
    await userEvent.type(box, "TOTE")
    expect(names()).toEqual(["Vintage tote"])
    await userEvent.clear(box)
    await userEvent.type(box, "jacket den")
    expect(names()).toEqual(["Denim jacket"])
    await userEvent.clear(box)
    await userEvent.type(box, "drinks")
    expect(names()).toEqual(["Cold brew"])
    await userEvent.clear(box)
    await userEvent.type(box, "pina")
    expect(names()).toEqual(["Piña fan"])
    expect(screen.getByText("1 product found")).toBeInTheDocument()
  })

  it("searches within the picked status, and counts what matches on each chip", async () => {
    serve(catalog([jacket, shirt, product({ name: "Denim cap", isActive: false }), tote]))
    renderWithQuery(<ProductsPage />)

    await userEvent.type(await search(), "denim")
    const filters = screen.getByRole("group", { name: "Show" })
    expect(within(filters).getByRole("button", { name: /^All/ })).toHaveTextContent("All2")
    expect(within(filters).getByRole("button", { name: /^Not listed/ })).toHaveTextContent("Not listed1")
    await userEvent.click(within(filters).getByRole("button", { name: /^Not listed/ }))

    expect(names()).toEqual(["Denim cap"])
  })

  it("says when nothing matches, and clears the search", async () => {
    serve(catalog([jacket, tote]))
    renderWithQuery(<ProductsPage />)

    const box = await search()
    await userEvent.type(box, "lamp")
    expect(screen.getByText("No products match “lamp”.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }))

    expect(box).toHaveValue("")
    expect(box).toHaveFocus()
    expect(names()).toEqual(["Denim jacket", "Vintage tote"])
  })

  it("changes the order only with no search, where every product shows", async () => {
    serve(catalog([jacket, tote]))
    renderWithQuery(<ProductsPage />)

    await userEvent.type(await search(), "tote")

    expect(screen.getByRole("button", { name: "Move Vintage tote up" })).toBeDisabled()
    expect(screen.getByText("Clear the search to change the order.")).toBeInTheDocument()
  })

  it("moves on to the next product found after deleting one", async () => {
    const cap = product({ name: "Denim cap" })
    serve(catalog([jacket, tote, cap]))
    vi.mocked(api.DELETE).mockResolvedValue({ data: undefined, response: { status: 204 } } as never)
    renderWithQuery(<ProductsPage />)

    await userEvent.type(await search(), "denim")
    await pick("Denim jacket", "Delete product")
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete product" }))

    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Actions for Denim cap" })).toHaveFocus())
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

  it("stops listing a product from its row", async () => {
    serve(catalog([jacket, tote]))
    vi.mocked(api.PUT).mockResolvedValue({ data: { ...jacket, isActive: false, orderable: false, notOrderableReason: "inactive" }, response: { status: 200 } } as never)
    renderWithQuery(<ProductsPage />)

    await pick("Denim jacket", "Stop listing")

    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/products/{id}", {
      params: { path: { id: jacket.id } },
      body: { name: "Denim jacket", description: jacket.description, price: 450, categoryId: jacket.categoryId, isActive: false, photoFileIds: [jacket.photos[0]!.id] },
    })
    expect(await within(row("Denim jacket")).findByText("Not listed")).toBeInTheDocument()
    expect(toast.success).toHaveBeenCalledWith("Denim jacket is no longer listed.")
  })

  it("lists a product again from its row", async () => {
    serve(catalog([shirt]))
    vi.mocked(api.PUT).mockResolvedValue({ data: { ...shirt, isActive: true, orderable: true, notOrderableReason: null }, response: { status: 200 } } as never)
    renderWithQuery(<ProductsPage />)

    await pick("Barong shirt", "List again")

    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/products/{id}", expect.objectContaining({ body: expect.objectContaining({ isActive: true }) }))
    expect(await within(row("Barong shirt")).findByText("Listed")).toBeInTheDocument()
    expect(toast.success).toHaveBeenCalledWith("Barong shirt is listed again.")
  })

  it("says why when the listing can't be changed", async () => {
    serve(catalog([jacket]))
    vi.mocked(api.PUT).mockResolvedValue({ data: undefined, error: { message: "Product not found" }, response: { status: 404 } } as never)
    renderWithQuery(<ProductsPage />)

    await pick("Denim jacket", "Stop listing")

    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Product not found"))
    expect(within(row("Denim jacket")).getByText("Listed")).toBeInTheDocument()
  })

  it("deletes a product from its row only after a confirm", async () => {
    serve(catalog([jacket, tote]))
    vi.mocked(api.DELETE).mockResolvedValue({ data: undefined, response: { status: 204 } } as never)
    renderWithQuery(<ProductsPage />)

    await pick("Denim jacket", "Delete product")
    const dialog = await screen.findByRole("dialog", { name: "Delete Denim jacket?" })
    expect(within(dialog).getByText("It disappears from your list. Past orders keep its name and price.")).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole("button", { name: "Keep it" }))
    expect(api.DELETE).not.toHaveBeenCalled()
    // Back on the button the dialog came from.
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Actions for Denim jacket" })).toHaveFocus())

    await pick("Denim jacket", "Delete product")
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete product" }))

    expect(api.DELETE).toHaveBeenCalledWith("/api/vendor/products/{id}", { params: { path: { id: jacket.id } } })
    await vi.waitFor(() => expect(screen.queryByRole("article", { name: "Denim jacket" })).not.toBeInTheDocument())
    expect(row("Vintage tote")).toBeInTheDocument()
    expect(toast.success).toHaveBeenCalledWith("Denim jacket is deleted.")
    // Focus moves on to the next product, not to the top of the page.
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Actions for Vintage tote" })).toHaveFocus())
  })

  it("keeps the product and says why when it can't be deleted", async () => {
    serve(catalog([jacket]))
    vi.mocked(api.DELETE).mockResolvedValue({ data: undefined, error: { message: "Product not found" }, response: { status: 404 } } as never)
    renderWithQuery(<ProductsPage />)

    await pick("Denim jacket", "Delete product")
    const dialog = await screen.findByRole("dialog")
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete product" }))

    expect(await within(dialog).findByText("Product not found")).toBeInTheDocument()
    expect(screen.getByText("Denim jacket", { selector: "a" })).toBeInTheDocument()
  })

  it("only shows the list while the vendor role is suspended", async () => {
    serve(catalog([jacket, tote], { suspended: true }))
    renderWithQuery(<ProductsPage />)

    const first = await screen.findByRole("article", { name: "Denim jacket" })
    expect(within(first).getByRole("switch", { name: "Sold out today: Denim jacket" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Move Vintage tote up" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Actions for Denim jacket" })).toBeDisabled()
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
    expect(screen.getByRole("link", { name: "Vendor Terms" })).toHaveAttribute("href", "/terms#vendor-terms")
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
