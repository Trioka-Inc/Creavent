"use client"

import { MAX_PRODUCT_PHOTOS, productInputSchema, type ProductInput, type VendorProduct, type VendorProducts } from "@creavent/shared"
import { zodResolver } from "@hookform/resolvers/zod"
import { PlusIcon, StarIcon, XIcon } from "@phosphor-icons/react"
import { useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as React from "react"
import { useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"

import { SetupPanel } from "@/components/events/parts"
import { saveError } from "@/components/events/queries"
import { Alert } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropZone } from "@/components/ui/drop-zone"
import { Field, InputPrefix } from "@/components/ui/field"
import { Input, inputClass } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import { useUpload } from "@/lib/use-upload"
import { cn } from "@/lib/utils"
import { productsKey, useProducts } from "./queries"

type Form = ProductInput

const fieldNames = Object.keys(productInputSchema.shape) as (keyof Form)[]
const accept = "image/jpeg,image/png,image/webp"
// "₱1,250" and "1250.50" both read as pesos. Blank stays blank, for "Enter a price".
const toPrice = (v: unknown) => (v === "" || v === undefined ? undefined : Number(String(v).replace(/[₱,\s]/g, "")))

function defaults(p: VendorProduct | null): Form {
  return {
    name: p?.name ?? "",
    description: p?.description ?? "",
    price: p?.price as number,
    categoryId: p?.categoryId ?? "",
    isActive: p?.isActive ?? true,
    photoFileIds: p?.photos.map((x) => x.id) ?? [],
  }
}

// The fields the API takes, from a saved product.
const saved = (p: VendorProduct) => ({ name: p.name, description: p.description, price: p.price, categoryId: p.categoryId, isActive: p.isActive, photoFileIds: p.photos.map((x) => x.id) })

// /vendor/products/new (docs/event-shop/02-flows-and-pages.md P2).
export function NewProduct() {
  const { data, isError } = useProducts()
  if (isError) return <Alert tone="danger">We couldn&apos;t load your products. Refresh to try again.</Alert>
  if (!data) return <p role="status" className="text-sm text-muted">Loading…</p>
  return <ProductForm catalog={data} product={null} />
}

// /vendor/products/[id]: the same form, plus Stop listing and Delete product.
export function EditProduct({ id }: { id: string }) {
  const { data, isError } = useProducts()
  if (isError) return <Alert tone="danger">We couldn&apos;t load your products. Refresh to try again.</Alert>
  if (!data) return <p role="status" className="text-sm text-muted">Loading…</p>
  const p = data.products.find((x) => x.id === id)
  if (!p) {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-h1">Product not found</h1>
        <p className="text-body text-muted">It may have been deleted.</p>
        <Button asChild variant="secondary">
          <Link href="/vendor/products">Back to products</Link>
        </Button>
      </div>
    )
  }
  return <ProductForm key={p.id} catalog={data} product={p} />
}

function ProductForm({ catalog, product: p }: { catalog: VendorProducts; product: VendorProduct | null }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const photoUpload = useUpload("product_photo")
  const [images, setImages] = React.useState<Record<string, string>>(() => Object.fromEntries((p?.photos ?? []).map((x) => [x.id, x.url])))
  const [error, setError] = React.useState<string | null>(null)
  const { register, control, handleSubmit, setValue, getValues, setError: setFieldError, formState } = useForm<Form>({
    resolver: zodResolver(productInputSchema, undefined, { raw: true }),
    defaultValues: defaults(p),
  })
  const values = useWatch({ control }) as Form
  const locked = catalog.suspended
  const photoIds = values.photoFileIds ?? []
  const description = values.description ?? ""
  const category = catalog.categories.find((c) => c.id === values.categoryId)
  const err = (name: keyof Form) => formState.errors[name]?.message
  const described = (name: keyof Form) => (err(name) ? `${name}-error` : undefined)

  function setPhotos(ids: string[]) {
    setValue("photoFileIds", ids, { shouldDirty: true })
  }

  async function addPhotos(files: FileList) {
    for (const file of Array.from(files).slice(0, MAX_PRODUCT_PHOTOS - photoIds.length)) {
      const done = await photoUpload.upload(file)
      if (done) {
        setImages((m) => ({ ...m, [done.id]: done.url }))
        setPhotos([...(getValues("photoFileIds") ?? []), done.id])
      }
    }
  }

  async function onSubmit(form: Form) {
    setError(null)
    // Blank description as null, and the listing as it is saved now (Stop
    // listing may have changed it since the form opened).
    const body = productInputSchema.parse({ ...form, isActive: p?.isActive ?? true })
    const res = p ? await api.PUT("/api/vendor/products/{id}", { params: { path: { id: p.id } }, body }) : await api.POST("/api/vendor/products", { body })
    if (!res.data) {
      const { message, details } = saveError(res.error)
      const fields = details.filter((x) => fieldNames.includes(x.path as keyof Form))
      for (const x of fields) setFieldError(x.path as keyof Form, { message: x.message })
      return setError(fields.length ? "Check the highlighted fields" : message)
    }
    await queryClient.invalidateQueries({ queryKey: productsKey })
    toast.success(p ? `${res.data.name} is saved.` : `${res.data.name} is listed.`)
    router.push("/vendor/products")
  }

  return (
    <div className="flex max-w-160 flex-col gap-6">
      <div className="flex flex-col gap-1">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          <Link href="/vendor/products">Products</Link> / <span>{p ? "Edit" : "New"}</span>
        </nav>
        <h1 className="text-h1 break-words">{p ? p.name : "Add a product"}</h1>
        {p && !p.isActive && <p className="text-sm text-muted">Not listed. Customers don&apos;t see it.</p>}
      </div>

      {/* A focused field and the error under it stay above the tab bar (72 px) and the
          Save bar (73 px) on phones: 145 px plus the error line, rounded up to 192 px. */}
      <form
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-6 [&_input]:scroll-mb-48 [&_select]:scroll-mb-48 [&_textarea]:scroll-mb-48"
      >
        <fieldset disabled={locked} className="flex min-w-0 flex-col gap-6">
          <SetupPanel title="Photos" intro={`Up to ${MAX_PRODUCT_PHOTOS}. The first one is the cover.`}>
            {/* At least 136 px a tile, so Remove and Make cover never overlap or clip (break-ui). */}
            {photoIds.length > 0 && (
              <ul aria-label="Photos" className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2 md:gap-3">
                {photoIds.map((id, i) => (
                  <li key={id} className={cn("relative aspect-square overflow-hidden rounded-md bg-sunken", i === 0 && "outline-2 -outline-offset-2 outline-ink")}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- R2 addresses, already sized */}
                    {images[id] && <img src={images[id]} alt={`${values.name || "Product"}, photo ${i + 1}`} className="size-full object-cover" />}
                    {i === 0 && (
                      <Badge tone="ink" dot={false} className="absolute top-1.5 left-1.5">
                        Cover
                      </Badge>
                    )}
                    {!locked && (
                      <button
                        type="button"
                        aria-label={`Remove photo ${i + 1}`}
                        onClick={() => setPhotos(photoIds.filter((x) => x !== id))}
                        className="absolute top-1 right-1 grid size-11 place-items-center rounded-pill bg-surface/90 text-ink transition-transform duration-120 ease-out active:scale-[0.97]"
                      >
                        <XIcon aria-hidden="true" className="size-4" />
                      </button>
                    )}
                    {!locked && i > 0 && (
                      <button
                        type="button"
                        aria-label={`Make cover (photo ${i + 1})`}
                        onClick={() => setPhotos([id, ...photoIds.filter((x) => x !== id)])}
                        className="absolute bottom-1 left-1 flex h-11 items-center gap-1 rounded-pill bg-surface/90 px-2.5 text-cap text-ink transition-transform duration-120 ease-out active:scale-[0.97]"
                      >
                        <StarIcon aria-hidden="true" className="size-4" />
                        Make cover
                      </button>
                    )}
                  </li>
                ))}
                {!locked && photoIds.length < MAX_PRODUCT_PHOTOS && (
                  <li className="aspect-square">
                    <label
                      htmlFor="product-photos"
                      className="flex size-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border-[1.5px] border-dashed border-border-strong bg-surface text-center text-muted has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
                    >
                      <PlusIcon aria-hidden="true" className="size-6" />
                      <span className="text-cap">{photoUpload.pending ? "Uploading…" : "Add a photo"}</span>
                      <input id="product-photos" type="file" multiple accept={accept} className="sr-only" disabled={photoUpload.pending} onChange={(e) => pick(e)} />
                    </label>
                  </li>
                )}
              </ul>
            )}
            {photoIds.length === 0 && !locked && (
              <DropZone
                id="product-photos"
                multiple
                accept={accept}
                disabled={photoUpload.pending}
                prompt={photoUpload.pending ? "Uploading…" : "Take a photo or choose one"}
                hint={`JPEG, PNG or WebP, up to 10 MB each. Up to ${MAX_PRODUCT_PHOTOS} photos.`}
                onChange={(e) => pick(e)}
              />
            )}
            {photoIds.length === 0 && locked && <p className="text-sm text-muted">No photos.</p>}
            {photoUpload.error && <Alert tone="danger">{photoUpload.error}. On iPhone, set Camera › Formats to Most Compatible, or choose a screenshot.</Alert>}
          </SetupPanel>

          <SetupPanel title="Details">
            <Field label="Name" htmlFor="name" error={err("name")}>
              <Input id="name" maxLength={80} aria-invalid={!!err("name")} aria-describedby={described("name")} {...register("name")} />
            </Field>
            <Field label="Price" htmlFor="price" error={err("price")}>
              <InputPrefix prefix="₱" className="md:max-w-60">
                <Input
                  id="price"
                  inputMode="decimal"
                  autoComplete="off"
                  className="tabular-nums"
                  aria-invalid={!!err("price")}
                  aria-describedby={described("price")}
                  {...register("price", { setValueAs: toPrice })}
                />
              </InputPrefix>
            </Field>
            <Field
              label="Category"
              htmlFor="categoryId"
              error={err("categoryId")}
              help={
                category?.buyAtBooth
                  ? "Customers can see this product, but they can't order it online yet. They buy it at your booth."
                  : catalog.categories.length === 0
                    ? "Add what you sell to your shop profile first."
                    : "From the categories on your shop profile."
              }
            >
              <select id="categoryId" className={cn(inputClass, "h-11 md:max-w-80")} aria-invalid={!!err("categoryId")} aria-describedby={described("categoryId") ?? "categoryId-help"} {...register("categoryId")}>
                <option value="">Pick a category</option>
                {/* A category the shop no longer lists stays on its product until changed. */}
                {p && !catalog.categories.some((c) => c.id === p.categoryId) && <option value={p.categoryId}>{p.categoryName}</option>}
                {catalog.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Description" optional htmlFor="description" error={err("description")}>
              <Textarea id="description" maxLength={500} aria-describedby={described("description")} {...register("description")} />
              <p className="text-right text-help text-muted tabular-nums">{description.length} / 500</p>
            </Field>
          </SetupPanel>
        </fieldset>

        {error && <Alert tone="danger">{error}</Alert>}

        {!locked && (
          <div className="sticky bottom-18 z-10 -mx-4 flex items-center gap-3 border-t border-border bg-surface px-4 pt-3 pb-4 shadow-up md:bottom-0 md:mx-0 md:rounded-lg md:border md:px-5 md:pb-3">
            <Button type="submit" disabled={formState.isSubmitting} className="flex-1 md:flex-none md:px-7">
              {formState.isSubmitting ? "Saving…" : "Save product"}
            </Button>
            <Button asChild variant="ghost">
              <Link href="/vendor/products">Cancel</Link>
            </Button>
          </div>
        )}
      </form>

      {p && !locked && <EndActions product={p} />}
    </div>
  )

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files) void addPhotos(e.target.files)
    e.target.value = ""
  }
}

// Stop listing (or List again) and Delete product, apart from Save (02 §3.2).
function EndActions({ product: p }: { product: VendorProduct }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [open, setOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function toggleListing() {
    setBusy(true)
    const res = await api.PUT("/api/vendor/products/{id}", { params: { path: { id: p.id } }, body: { ...saved(p), isActive: !p.isActive } })
    setBusy(false)
    if (!res.data) return toast.error(saveError(res.error).message)
    const updated = res.data
    queryClient.setQueryData<VendorProducts>(productsKey, (old) => old && { ...old, products: old.products.map((x) => (x.id === updated.id ? updated : x)) })
    toast.success(updated.isActive ? `${p.name} is listed again.` : `${p.name} is no longer listed.`)
  }

  async function remove() {
    setBusy(true)
    setError(null)
    const res = await api.DELETE("/api/vendor/products/{id}", { params: { path: { id: p.id } } })
    setBusy(false)
    if (res.response.status !== 204) return setError(saveError(res.error).message)
    queryClient.setQueryData<VendorProducts>(productsKey, (old) => old && { ...old, products: old.products.filter((x) => x.id !== p.id) })
    toast.success(`${p.name} is deleted.`)
    router.push("/vendor/products")
  }

  return (
    <section aria-label="Listing" className="flex flex-col gap-3 border-t border-border pt-6 md:flex-row">
      <Button type="button" variant="secondary" disabled={busy} onClick={toggleListing}>
        {p.isActive ? "Stop listing" : "List again"}
      </Button>
      <Button type="button" variant="danger-ghost" disabled={busy} onClick={() => setOpen(true)}>
        Delete product
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="md:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="break-words">{`Delete ${p.name}?`}</DialogTitle>
            <DialogDescription>It disappears from your list. Past orders keep its name and price.</DialogDescription>
          </DialogHeader>
          {error && <p className="text-help text-danger-ink">{error}</p>}
          <DialogFooter className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Keep it
            </Button>
            <Button type="button" variant="danger" disabled={busy} onClick={remove}>
              Delete product
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
