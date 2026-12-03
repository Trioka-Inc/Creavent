import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useRouter } from "next/navigation"
import * as React from "react"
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

// Next keeps a page you leave hidden in an <Activity> instead of unmounting it
// (cacheComponents). This renders a page, then leaves it and comes back.
function renderPage(page: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const at = (mode: "visible" | "hidden") => (
    <QueryClientProvider client={client}>
      <React.Activity mode={mode}>{page}</React.Activity>
    </QueryClientProvider>
  )
  const { rerender } = render(at("visible"))
  return {
    async leaveAndReturn() {
      await React.act(async () => rerender(at("hidden")))
      await React.act(async () => rerender(at("visible")))
    },
  }
}

const describeIt = async (text: string) => {
  await userEvent.click(screen.getByRole("button", { name: "Add a description" }))
  await userEvent.type(screen.getByLabelText(/^Description/), text)
}

const oneCategory = (buyAtBooth = false) => ({
  categories: [buyAtBooth ? { id: FOOD, name: "Food and drinks", buyAtBooth } : { id: PRELOVED, name: "Preloved clothing", buyAtBooth }],
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(window, "scrollTo").mockImplementation(() => {})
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
    await describeIt("Levi's, size M.")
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

  it("doesn't ask a shop with one category to pick it", async () => {
    serve(catalog([], oneCategory()))
    vi.mocked(api.POST).mockResolvedValue({ data: product(), response: { status: 201 } } as never)
    renderWithQuery(<NewProduct />)

    await userEvent.type(await screen.findByLabelText("Name"), "Denim jacket")
    expect(screen.queryByLabelText("Category")).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Price"), "450")
    await userEvent.click(screen.getByRole("button", { name: "Save product" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/products", { body: expect.objectContaining({ categoryId: PRELOVED }) })
  })

  it("still tells a shop that only sells food that the product is bought at the booth", async () => {
    serve(catalog([], oneCategory(true)))
    renderWithQuery(<NewProduct />)

    expect(await screen.findByText("Customers can see this product, but they can't order it online yet. They buy it at your booth.")).toBeInTheDocument()
    expect(screen.queryByLabelText("Category")).not.toBeInTheDocument()
  })

  it("says why a shop with several categories picks one", async () => {
    serve(catalog([]))
    renderWithQuery(<NewProduct />)

    expect(await screen.findByLabelText("Category")).toHaveAccessibleDescription("Your shop sells in more than one. Shoppers filter the market by this.")
  })

  it("starts empty again after you leave the page and come back", async () => {
    serve(catalog([]))
    upload.mockResolvedValue(photo(1))
    const page = renderPage(<NewProduct />)

    await userEvent.type(await screen.findByLabelText("Name"), "Coke Zero")
    await userEvent.type(screen.getByLabelText("Price"), "60")
    await userEvent.selectOptions(screen.getByLabelText("Category"), PRELOVED)
    await describeIt("A can.")
    await userEvent.upload(screen.getByLabelText("Add a photo"), new File(["x"], "1.png", { type: "image/png" }))
    expect(await screen.findByRole("button", { name: "Photo 1" })).toBeInTheDocument()
    await page.leaveAndReturn()

    expect(screen.getByLabelText("Name")).toHaveValue("")
    expect(screen.getByLabelText("Price")).toHaveValue("")
    expect(screen.getByLabelText("Category")).toHaveValue("")
    expect(screen.queryByLabelText(/^Description/)).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Photo 1" })).not.toBeInTheDocument()
  })

  it("has one control for adding photos, and says what it takes", async () => {
    serve(catalog([]))
    renderWithQuery(<NewProduct />)

    expect(await screen.findByLabelText("Add a photo")).toHaveAttribute("type", "file")
    expect(screen.getByText("Up to 4 photos: JPEG, PNG or WebP, 10 MB each.")).toBeInTheDocument()
  })

  it("offers to remove a photo, or make it the cover, once it is picked", async () => {
    serve(catalog([]))
    upload.mockImplementation(async (file: File) => photo(Number(file.name[0])))
    renderWithQuery(<NewProduct />)

    await userEvent.upload(await screen.findByLabelText("Add a photo"), [1, 2].map((n) => new File(["x"], `${n}.png`, { type: "image/png" })))
    expect(await screen.findByText("The first photo is the cover. Tap a photo to change it.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument()
    const cover = screen.getByRole("button", { name: "Photo 1" })
    await userEvent.click(cover)
    expect(cover).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "Remove photo" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Make cover" })).not.toBeInTheDocument()
    await userEvent.click(cover)
    expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument()
  })

  it("keeps the description out of the way until it is asked for", async () => {
    serve(catalog([]))
    renderWithQuery(<NewProduct />)

    const add = await screen.findByRole("button", { name: "Add a description" })
    expect(screen.queryByLabelText(/^Description/)).not.toBeInTheDocument()
    await userEvent.click(add)

    expect(screen.getByLabelText(/^Description/)).toHaveFocus()
    expect(screen.queryByRole("button", { name: "Add a description" })).not.toBeInTheDocument()
  })

  it("saves and stays, with an empty form for the next product", async () => {
    serve(catalog([]))
    vi.mocked(api.POST).mockResolvedValue({ data: product({ name: "Wooden puzzle" }), response: { status: 201 } } as never)
    renderWithQuery(<NewProduct />)

    await userEvent.type(await screen.findByLabelText("Name"), "Wooden puzzle")
    await userEvent.type(screen.getByLabelText("Price"), "250")
    await userEvent.selectOptions(screen.getByLabelText("Category"), PRELOVED)
    await describeIt("24 pieces.")
    await userEvent.click(screen.getByRole("button", { name: "Save and add another" }))

    expect(api.POST).toHaveBeenCalledWith("/api/vendor/products", {
      body: { name: "Wooden puzzle", price: 250, categoryId: PRELOVED, description: "24 pieces.", isActive: true, photoFileIds: [] },
    })
    await vi.waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue(""))
    expect(screen.getByLabelText("Price")).toHaveValue("")
    expect(screen.queryByLabelText(/^Description/)).not.toBeInTheDocument()
    expect(toast.success).toHaveBeenCalledWith("Wooden puzzle is listed.")
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
    expect(push).not.toHaveBeenCalled()
  })

  it("keeps what was typed when Save and add another is refused", async () => {
    serve(catalog([], oneCategory()))
    vi.mocked(api.POST).mockResolvedValue({ data: undefined, error: { message: "You have 100 products. Delete one to add another." }, response: { status: 400 } } as never)
    renderWithQuery(<NewProduct />)

    await userEvent.type(await screen.findByLabelText("Name"), "Wooden puzzle")
    await userEvent.type(screen.getByLabelText("Price"), "250")
    await userEvent.click(screen.getByRole("button", { name: "Save and add another" }))

    expect(await screen.findByText("You have 100 products. Delete one to add another.")).toBeInTheDocument()
    expect(screen.getByLabelText("Name")).toHaveValue("Wooden puzzle")
  })

  it("goes back to the list from the breadcrumb", async () => {
    serve(catalog([]))
    renderWithQuery(<NewProduct />)

    expect(await screen.findByRole("link", { name: "Products" })).toHaveAttribute("href", "/vendor/products")
    expect(screen.queryByRole("link", { name: "Cancel" })).not.toBeInTheDocument()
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
    await userEvent.upload(await screen.findByLabelText("Add a photo"), files)

    const photos = await screen.findByRole("list", { name: "Photos" })
    await vi.waitFor(() => expect(within(photos).getAllByRole("img")).toHaveLength(4))
    expect(within(photos).getAllByText("Cover")).toHaveLength(1)
    expect(screen.queryByLabelText("Add a photo")).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Photo 3" }))
    await userEvent.click(screen.getByRole("button", { name: "Make cover" }))
    await userEvent.click(screen.getByRole("button", { name: "Photo 2" }))
    await userEvent.click(screen.getByRole("button", { name: "Remove photo" }))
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

  it("shows a saved description, and offers one when there is none", async () => {
    const described = product({ description: "Levi's, size M." })
    serve(catalog([described, jacket]))
    const { unmount } = renderWithQuery(<EditProduct id={described.id} />)
    expect(await screen.findByLabelText(/^Description/)).toHaveValue("Levi's, size M.")
    unmount()

    renderWithQuery(<EditProduct id={jacket.id} />)
    expect(await screen.findByRole("button", { name: "Add a description" })).toBeInTheDocument()
  })

  it("saves or cancels, with no adding another", async () => {
    serve(catalog([jacket]))
    renderWithQuery(<EditProduct id={jacket.id} />)

    expect(await screen.findByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/vendor/products")
    expect(screen.queryByRole("button", { name: "Save and add another" })).not.toBeInTheDocument()
  })

  it("drops unsaved changes once you leave the page", async () => {
    serve(catalog([jacket]))
    const page = renderPage(<EditProduct id={jacket.id} />)

    await userEvent.type(await screen.findByLabelText("Name"), " (sold)")
    await page.leaveAndReturn()

    expect(screen.getByLabelText("Name")).toHaveValue("Denim jacket")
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

  it("asks a shop with one category only when the product is in another", async () => {
    const plant = product({ name: "Snake plant", categoryId: "c1000000-0000-4000-8000-000000000005", categoryName: "Plants" })
    serve(catalog([plant], oneCategory()))
    renderWithQuery(<EditProduct id={plant.id} />)

    expect(await screen.findByLabelText("Category")).toHaveValue(plant.categoryId)
    expect(within(screen.getByLabelText("Category")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Pick a category", "Plants", "Preloved clothing"])
  })

  it("is read-only while the vendor role is suspended", async () => {
    serve(catalog([jacket], { suspended: true }))
    renderWithQuery(<EditProduct id={jacket.id} />)

    expect(await screen.findByLabelText("Name")).toBeDisabled()
    expect(screen.queryByRole("button", { name: "Save product" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Delete product" })).not.toBeInTheDocument()
    expect(screen.queryByLabelText("Add a photo")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Photo 1" })).toBeDisabled()
  })

  it("says so for a product that isn't in the list", async () => {
    serve(catalog([jacket]))
    renderWithQuery(<EditProduct id="d1000000-0000-4000-8000-999999999999" />)

    expect(await screen.findByRole("heading", { name: "Product not found" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to products" })).toHaveAttribute("href", "/vendor/products")
  })
})
