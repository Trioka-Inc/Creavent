"use client"

import { MAX_PRODUCT_PHOTOS, productInputSchema, type ProductInput, type VendorProduct, type VendorProducts } from "@creavent/shared"
import { zodResolver } from "@hookform/resolvers/zod"
import { CameraIcon, PlusIcon, StarIcon } from "@phosphor-icons/react"
import { useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as React from "react"
import { useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"

import { saveError } from "@/components/events/queries"
import { Alert } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, InputPrefix } from "@/components/ui/field"
import { Input, inputClass } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import { useUpload } from "@/lib/use-upload"
import { cn } from "@/lib/utils"
import { DeleteProductDialog, useToggleListing } from "./listing-actions"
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

const buyAtBoothHelp = "Customers can see this product, but they can't order it online yet. They buy it at your booth."

// Next keeps a page you leave, hidden, with its state (cacheComponents), so the
// form would come back with the last product still in it. It is removed on
// leaving and starts over on return. Removed rather than reset: a hidden copy
// would share its ids with the form on the next product page.
function FreshEachVisit({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = React.useState(true)
  React.useLayoutEffect(() => {
    // Hiding and showing a kept page is what runs this effect and its cleanup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShown(true)
    return () => setShown(false)
  }, [])
  return shown ? children : null
}

// /vendor/products/new (docs/event-shop/02-flows-and-pages.md P2).
export function NewProduct() {
  const { data, isError } = useProducts()
  // Save and add another starts a new form on the same page.
  const [added, setAdded] = React.useState(0)
  if (isError) return <Alert tone="danger">We couldn&apos;t load your products. Refresh to try again.</Alert>
  if (!data) return <p role="status" className="text-sm text-muted">Loading…</p>
  return (
    <FreshEachVisit>
      <ProductForm
        key={added}
        catalog={data}
        product={null}
        onAnother={() => {
          setAdded((n) => n + 1)
          window.scrollTo(0, 0)
        }}
      />
    </FreshEachVisit>
  )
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
  return (
    <FreshEachVisit>
      <ProductForm key={p.id} catalog={data} product={p} />
    </FreshEachVisit>
  )
}

// onAnother, on a new product only, offers Save and add another.
function ProductForm({ catalog, product: p, onAnother }: { catalog: VendorProducts; product: VendorProduct | null; onAnother?: () => void }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const photoUpload = useUpload("product_photo")
  const [images, setImages] = React.useState<Record<string, string>>(() => Object.fromEntries((p?.photos ?? []).map((x) => [x.id, x.url])))
  const [error, setError] = React.useState<string | null>(null)
  // The description stays out of the way until asked for, or there already is one.
  const [describing, setDescribing] = React.useState(false)
  const { register, control, handleSubmit, setValue, getValues, setError: setFieldError, formState } = useForm<Form>({
    resolver: zodResolver(productInputSchema, undefined, { raw: true }),
    defaultValues: defaults(p),
  })
  const values = useWatch({ control }) as Form
  const locked = catalog.suspended
  const photoIds = values.photoFileIds ?? []
  const description = values.description ?? ""
  const category = catalog.categories.find((c) => c.id === values.categoryId)
  // The shop's categories, plus the product's own if the shop no longer lists it:
  // it stays on its product until changed.
  const choices = p && !catalog.categories.some((c) => c.id === p.categoryId) ? [{ id: p.categoryId, name: p.categoryName }, ...catalog.categories] : catalog.categories
  // With one choice there is nothing to ask.
  const onlyChoice = choices.length === 1 ? choices[0]!.id : null
  React.useEffect(() => {
    if (onlyChoice) setValue("categoryId", onlyChoice)
  }, [onlyChoice, setValue])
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

  async function save(form: Form, another: boolean) {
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
    if (another) return onAnother?.()
    router.push("/vendor/products")
  }

  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <div className="flex flex-col gap-1">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          {/* The way back, with a 44 px target that takes no extra room. */}
          <Link href="/vendor/products" className="-my-3 inline-block py-3">
            Products
          </Link>{" "}
          / <span>{p ? "Edit" : "New"}</span>
        </nav>
        <h1 className="text-h1 break-words">{p ? p.name : "Add a product"}</h1>
        {p && !p.isActive && <p className="text-sm text-muted">Not listed. Customers don&apos;t see it.</p>}
      </div>

      {/* A focused field and the error under it stay above the tab bar (72 px) and the
          Save bar (125 px with two buttons) on phones: 197 px plus the error line,
          rounded up to 240 px. */}
      <form
        noValidate
        onSubmit={handleSubmit((form) => save(form, false))}
        className="flex flex-col gap-5 [&_input]:scroll-mb-60 [&_select]:scroll-mb-60 [&_textarea]:scroll-mb-60"
      >
        <fieldset disabled={locked} className="min-w-0">
          {/* One column, and photos beside the fields once both get 19rem. */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] items-start gap-5 md:rounded-lg md:border md:border-border md:bg-surface md:p-6">
            <div className="flex min-w-0 flex-col gap-2">
              <Photos ids={photoIds} images={images} productName={values.name} locked={locked} uploading={photoUpload.pending} onAdd={addPhotos} onChange={setPhotos} />
              {photoUpload.error && <Alert tone="danger">{photoUpload.error}. On iPhone, set Camera › Formats to Most Compatible, or choose a screenshot.</Alert>}
            </div>

            <div className="flex min-w-0 flex-col gap-4">
              <Field label="Name" htmlFor="name" error={err("name")}>
                <Input id="name" maxLength={80} placeholder="What are you selling?" aria-invalid={!!err("name")} aria-describedby={described("name")} {...register("name")} />
              </Field>
              <Field label="Price" htmlFor="price" error={err("price")}>
                <InputPrefix prefix="₱">
                  <Input
                    id="price"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    className="tabular-nums"
                    aria-invalid={!!err("price")}
                    aria-describedby={described("price")}
                    {...register("price", { setValueAs: toPrice })}
                  />
                </InputPrefix>
              </Field>
              {onlyChoice ? (
                category?.buyAtBooth && <p className="text-sm text-muted">{buyAtBoothHelp}</p>
              ) : (
                <Field
                  label="Category"
                  htmlFor="categoryId"
                  error={err("categoryId")}
                  help={category?.buyAtBooth ? buyAtBoothHelp : choices.length === 0 ? "Add what you sell to your shop profile first." : "Your shop sells in more than one. Shoppers filter the market by this."}
                >
                  <select id="categoryId" className={cn(inputClass, "h-11")} aria-invalid={!!err("categoryId")} aria-describedby={described("categoryId") ?? "categoryId-help"} {...register("categoryId")}>
                    <option value="">Pick a category</option>
                    {choices.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {describing || p?.description ? (
                <Field label="Description" optional htmlFor="description" error={err("description")}>
                  <Textarea id="description" autoFocus={describing} maxLength={500} aria-describedby={described("description")} {...register("description")} />
                  <p className="text-right text-help text-muted tabular-nums">{description.length} / 500</p>
                </Field>
              ) : (
                !locked && (
                  <Button type="button" variant="ghost" className="-ml-3 self-start px-3" onClick={() => setDescribing(true)}>
                    <PlusIcon aria-hidden="true" />
                    Add a description
                  </Button>
                )
              )}
            </div>
          </div>
        </fieldset>

        {error && <Alert tone="danger">{error}</Alert>}

        {!locked && (
          <div
            className={cn(
              "sticky bottom-18 z-10 -mx-4 flex gap-2 border-t border-border bg-surface px-4 pt-3 pb-4 shadow-up md:bottom-0 md:mx-0 md:flex-row md:items-center md:gap-3 md:rounded-lg md:border md:px-5 md:pb-3",
              onAnother ? "flex-col" : "items-center"
            )}
          >
            <Button type="submit" disabled={formState.isSubmitting} className={cn("md:flex-none md:px-7", !onAnother && "flex-1")}>
              {formState.isSubmitting ? "Saving…" : "Save product"}
            </Button>
            {onAnother ? (
              <Button type="button" variant="secondary" disabled={formState.isSubmitting} onClick={handleSubmit((form) => save(form, true))}>
                Save and add another
              </Button>
            ) : (
              <Button asChild variant="ghost">
                <Link href="/vendor/products">Cancel</Link>
              </Button>
            )}
          </div>
        )}
      </form>

      {p && !locked && <EndActions product={p} />}
    </div>
  )
}

// The cover in a large square and three more beside it. Picking a photo offers
// what can be done with it below, so no control has to fit on a small tile.
function Photos({
  ids,
  images,
  productName,
  locked,
  uploading,
  onAdd,
  onChange,
}: {
  ids: string[]
  images: Record<string, string>
  productName: string
  locked: boolean
  uploading: boolean
  onAdd: (files: FileList) => Promise<void>
  onChange: (ids: string[]) => void
}) {
  const input = React.useRef<HTMLInputElement>(null)
  const [picked, setPicked] = React.useState<string | null>(null)
  const at = picked ? ids.indexOf(picked) : -1
  const slots = locked ? ids.length : MAX_PRODUCT_PHOTOS
  const empty = "flex size-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border-[1.5px] border-dashed border-border-strong bg-surface text-center text-muted"

  function change(next: string[]) {
    onChange(next)
    setPicked(null)
  }

  return (
    <>
      {slots > 0 && (
        <ul aria-label="Photos" className="grid grid-cols-4 gap-2">
          {Array.from({ length: slots }, (_, i) => {
            const id = ids[i]
            const adds = !locked && i === ids.length
            return (
              <li key={id ?? `empty-${i}`} aria-hidden={!id && !adds ? true : undefined} className={cn("aspect-square", i === 0 && "col-span-2 row-span-2")}>
                {id ? (
                  <button
                    type="button"
                    aria-label={`Photo ${i + 1}`}
                    aria-pressed={id === picked}
                    onClick={() => setPicked(id === picked ? null : id)}
                    className={cn(
                      "relative size-full overflow-hidden rounded-md bg-sunken transition-transform duration-120 ease-out active:scale-[0.97]",
                      i === 0 && "border-2 border-ink",
                      id === picked && "ring-2 ring-focus ring-offset-2"
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- R2 addresses, already sized */}
                    {images[id] && <img src={images[id]} alt={`${productName || "Product"}, photo ${i + 1}`} className="size-full object-cover" />}
                    {i === 0 && (
                      <Badge tone="ink" dot={false} className="absolute top-1.5 left-1.5">
                        Cover
                      </Badge>
                    )}
                  </button>
                ) : adds ? (
                  <label htmlFor="product-photos" className={cn(empty, "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus")}>
                    {i === 0 ? <CameraIcon aria-hidden="true" className="size-8" /> : <PlusIcon aria-hidden="true" className="size-6" />}
                    <span className={i === 0 ? "text-label text-ink" : "sr-only"}>Add a photo</span>
                    <input
                      ref={input}
                      id="product-photos"
                      type="file"
                      multiple
                      accept={accept}
                      className="sr-only"
                      disabled={uploading}
                      onChange={(e) => {
                        if (e.target.files) void onAdd(e.target.files)
                        e.target.value = ""
                      }}
                    />
                  </label>
                ) : (
                  // Tapping any empty square adds a photo; the one control above is
                  // enough for the keyboard and screen readers.
                  <button type="button" tabIndex={-1} onClick={() => input.current?.click()} className={empty}>
                    <PlusIcon aria-hidden="true" className="size-6 text-subtle" />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex min-h-11 flex-wrap items-center gap-2">
        {picked && at >= 0 && !locked ? (
          <>
            {at > 0 && (
              <Button type="button" variant="secondary" className="px-3" onClick={() => change([picked, ...ids.filter((x) => x !== picked)])}>
                <StarIcon aria-hidden="true" />
                Make cover
              </Button>
            )}
            <Button type="button" variant="danger-ghost" className="px-3" onClick={() => change(ids.filter((x) => x !== picked))}>
              Remove photo
            </Button>
          </>
        ) : (
          <p role="status" className="text-help text-muted">
            {uploading
              ? "Uploading…"
              : ids.length === 0
                ? locked
                  ? "No photos."
                  : `Up to ${MAX_PRODUCT_PHOTOS} photos: JPEG, PNG or WebP, 10 MB each.`
                : !locked && "The first photo is the cover. Tap a photo to change it."}
          </p>
        )}
      </div>
    </>
  )
}

// Stop listing (or List again) and Delete product, apart from Save (02 §3.2).
function EndActions({ product: p }: { product: VendorProduct }) {
  const router = useRouter()
  const listing = useToggleListing(p)
  const [open, setOpen] = React.useState(false)

  return (
    <section aria-label="Listing" className="flex flex-col gap-3 border-t border-border pt-6 md:flex-row">
      <Button type="button" variant="secondary" disabled={listing.pending} onClick={listing.toggle}>
        {p.isActive ? "Stop listing" : "List again"}
      </Button>
      <Button type="button" variant="danger-ghost" disabled={listing.pending} onClick={() => setOpen(true)}>
        Delete product
      </Button>
      <DeleteProductDialog product={p} open={open} onOpenChange={setOpen} onDeleted={() => router.push("/vendor/products")} />
    </section>
  )
}
