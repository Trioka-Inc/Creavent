import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/api"
import { useUpload } from "@/lib/use-upload"
import { renderWithQuery } from "@/test-utils"
import { catalog, FOOD, PRELOVED, product } from "./fixtures"
import { EditProduct, NewProduct } from "./product-form"

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }))
vi.mock("@/lib/api", () => ({ api: { GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() } }))
vi.mock("@/lib/use-upload", () => ({ useUpload: vi.fn() }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const push = vi.fn()
const upload = vi.fn()
const photo = (n: number) => ({ id: `f1000000-0000-4000-8000-00000000000${n}`, url: `https://files.test/${n}.webp` })

function serve(data: unknown) {
  vi.mocked(api.GET).mockResolvedValue({ data, response: { status: 200 } } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useRouter).mockReturnValue({ push, replace: vi.fn() } as never)
  vi.mocked(useUpload).mockReturnValue({ upload, pending: false, error: null })
})

// /vendor/products/new (docs/event-shop/02-flows-and-pages.md P2, §3.2).
describe("NewProduct (/vendor/products/new)", () => {
  it("saves a product and goes back to the list with a toast", async () => {
    serve(catalog([]))
    vi.mocked(api.POST).mockResolvedValue({ data: product(), response: { status: 201 } } as never)
    renderWithQuery(<NewProduct />)

    await userEvent.type(await screen.findByLabelText("Name"), "Denim jacket")
    await userEvent.type(screen.getByLabelText("Price"), "1,250.50")
    await userEvent.selectOptions(screen.getByLabelText("Category"), "Preloved clothing")
    await userEvent.type(screen.getByLabelText(/Description/), "Levi's, size M.")
    await userEvent.click(screen.getByRole("button", { name: "Save product" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/products", {
      body: { name: "Denim jacket", price: 1250.5, categoryId: PRELOVED, description: "Levi's, size M.", isActive: true, photoFileIds: [] },
    })
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/vendor/products"))
    expect(toast.success).toHaveBeenCalledWith("Denim jacket is listed.")
  })

  it("shows the price with a peso box and only the vendor's own categories", async () => {
    serve(catalog([]))
    renderWithQuery(<NewProduct />)

    await screen.findByLabelText("Price")
    expect(screen.getByText("₱")).toBeInTheDocument()
    expect(within(screen.getByLabelText("Category")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Pick a category", "Preloved clothing", "Food and drinks"])
  })

  it("puts a message on each missing or invalid field and sends nothing", async () => {
    serve(catalog([]))
    renderWithQuery(<NewProduct />)

    await userEvent.click(await screen.findByRole("button", { name: "Save product" }))

    expect(await screen.findByText("Enter the product name")).toBeInTheDocument()
    expect(screen.getByText("Enter a price")).toBeInTheDocument()
    expect(screen.getByText("Pick a category", { selector: "p" })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Price"), "0")
    await userEvent.click(screen.getByRole("button", { name: "Save product" }))
    expect(await screen.findByText("Enter a price above ₱0")).toBeInTheDocument()
    expect(api.POST).not.toHaveBeenCalled()
  })

  it("says a Food and drinks product is bought at the booth", async () => {
    serve(catalog([]))
    renderWithQuery(<NewProduct />)

    await userEvent.selectOptions(await screen.findByLabelText("Category"), FOOD)

    expect(screen.getByText("Customers can see this product, but they can't order it online yet. They buy it at your booth.")).toBeInTheDocument()
  })

  it("shows a refusal from the API on its field", async () => {
    serve(catalog([]))
    vi.mocked(api.POST).mockResolvedValue({
      data: undefined,
      error: { message: "Validation failed", details: [{ path: "name", message: "This name has hidden characters. Type it again." }] },
      response: { status: 400 },
    } as never)
    renderWithQuery(<NewProduct />)

    await userEvent.type(await screen.findByLabelText("Name"), "Denim jacket")
    await userEvent.type(screen.getByLabelText("Price"), "450")
    await userEvent.selectOptions(screen.getByLabelText("Category"), PRELOVED)
    await userEvent.click(screen.getByRole("button", { name: "Save product" }))

    expect(await screen.findByText("This name has hidden characters. Type it again.")).toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
  })

  it("adds up to 4 photos, with the first as the cover, and can make another the cover or remove one", async () => {
    serve(catalog([]))
    upload.mockImplementation(async (file: File) => photo(Number(file.name[0])))
    vi.mocked(api.POST).mockResolvedValue({ data: product(), response: { status: 201 } } as never)
    renderWithQuery(<NewProduct />)

    const files = [1, 2, 3, 4].map((n) => new File(["x"], `${n}.png`, { type: "image/png" }))
    await userEvent.upload(await screen.findByLabelText(/Take a photo or choose one/), files)

    const photos = await screen.findByRole("list", { name: "Photos" })
    await vi.waitFor(() => expect(within(photos).getAllByRole("img")).toHaveLength(4))
    expect(within(photos).getAllByText("Cover")).toHaveLength(1)
    expect(screen.queryByLabelText(/Add a photo/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Make cover (photo 3)" }))
    await userEvent.click(screen.getByRole("button", { name: "Remove photo 2" }))
    await userEvent.type(screen.getByLabelText("Name"), "Denim jacket")
    await userEvent.type(screen.getByLabelText("Price"), "450")
    await userEvent.selectOptions(screen.getByLabelText("Category"), PRELOVED)
    await userEvent.click(screen.getByRole("button", { name: "Save product" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/products", { body: expect.objectContaining({ photoFileIds: [photo(3).id, photo(2).id, photo(4).id] }) })
  })
})

// /vendor/products/[id].
describe("EditProduct (/vendor/products/[id])", () => {
  const jacket = product({ name: "Denim jacket", price: 450, description: null, photos: [photo(1)] })

  it("opens with the product's details and saves changes", async () => {
    serve(catalog([jacket]))
    vi.mocked(api.PUT).mockResolvedValue({ data: { ...jacket, price: 500 }, response: { status: 200 } } as never)
    renderWithQuery(<EditProduct id={jacket.id} />)

    expect(await screen.findByLabelText("Name")).toHaveValue("Denim jacket")
    expect(screen.getByLabelText("Price")).toHaveValue("450")
    expect(screen.getByLabelText("Category")).toHaveValue(PRELOVED)
    await userEvent.clear(screen.getByLabelText("Price"))
    await userEvent.type(screen.getByLabelText("Price"), "500")
    await userEvent.click(screen.getByRole("button", { name: "Save product" }))

    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/products/{id}", {
      params: { path: { id: jacket.id } },
      body: { name: "Denim jacket", price: 500, categoryId: PRELOVED, description: null, isActive: true, photoFileIds: [photo(1).id] },
    })
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/vendor/products"))
    expect(toast.success).toHaveBeenCalledWith("Denim jacket is saved.")
  })

  it("stops listing it, and lists it again", async () => {
    serve(catalog([jacket]))
    vi.mocked(api.PUT).mockResolvedValueOnce({ data: { ...jacket, isActive: false }, response: { status: 200 } } as never)
    renderWithQuery(<EditProduct id={jacket.id} />)

    await userEvent.click(await screen.findByRole("button", { name: "Stop listing" }))

    expect(api.PUT).toHaveBeenCalledWith("/api/vendor/products/{id}", {
      params: { path: { id: jacket.id } },
      body: { name: "Denim jacket", price: 450, categoryId: PRELOVED, description: null, isActive: false, photoFileIds: [photo(1).id] },
    })
    expect(await screen.findByRole("button", { name: "List again" })).toBeInTheDocument()
    expect(toast.success).toHaveBeenCalledWith("Denim jacket is no longer listed.")
  })

  it("deletes it after a confirm that says past orders keep it", async () => {
    serve(catalog([jacket]))
    vi.mocked(api.DELETE).mockResolvedValue({ data: undefined, response: { status: 204 } } as never)
    renderWithQuery(<EditProduct id={jacket.id} />)

    await userEvent.click(await screen.findByRole("button", { name: "Delete product" }))
    const dialog = await screen.findByRole("dialog", { name: "Delete Denim jacket?" })
    expect(within(dialog).getByText("It disappears from your list. Past orders keep its name and price.")).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete product" }))

    expect(api.DELETE).toHaveBeenCalledWith("/api/vendor/products/{id}", { params: { path: { id: jacket.id } } })
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/vendor/products"))
    expect(toast.success).toHaveBeenCalledWith("Denim jacket is deleted.")
  })

  it("keeps a category the shop no longer lists, so the product can still be saved", async () => {
    const plant = product({ name: "Snake plant", categoryId: "c1000000-0000-4000-8000-000000000005", categoryName: "Plants" })
    serve(catalog([plant]))
    renderWithQuery(<EditProduct id={plant.id} />)

    expect(await screen.findByLabelText("Category")).toHaveValue(plant.categoryId)
    expect(within(screen.getByLabelText("Category")).getByRole("option", { name: "Plants" })).toBeInTheDocument()
  })

  it("is read-only while the vendor role is suspended", async () => {
    serve(catalog([jacket], { suspended: true }))
    renderWithQuery(<EditProduct id={jacket.id} />)

    expect(await screen.findByLabelText("Name")).toBeDisabled()
    expect(screen.queryByRole("button", { name: "Save product" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Delete product" })).not.toBeInTheDocument()
  })

  it("says so for a product that isn't in the list", async () => {
    serve(catalog([jacket]))
    renderWithQuery(<EditProduct id="d1000000-0000-4000-8000-999999999999" />)

    expect(await screen.findByRole("heading", { name: "Product not found" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to products" })).toHaveAttribute("href", "/vendor/products")
  })
})
