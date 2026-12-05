// Renders every still asset to marketing/out, and print pieces to PDF as well.
// Run from the repo root: node marketing/src/render.mjs [name ...]
// Reports any asset whose content spills past its frame.
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"

import { assets } from "./assets.mjs"

const src = new URL(".", import.meta.url).pathname
const out = new URL("../out/", import.meta.url).pathname
const { chromium } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("@playwright/test")

mkdirSync(out, { recursive: true })
const wanted = process.argv.slice(2)
const browser = await chromium.launch()
let problems = 0

for (const a of assets.filter((a) => !wanted.length || wanted.includes(a.name))) {
  const file = `${src}.render.html`
  writeFileSync(file, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="brand.css"><body style="width:${a.width}px">${a.html}`)
  const page = await browser.newPage({ viewport: { width: a.width, height: a.height }, deviceScaleFactor: a.scale })
  await page.goto(pathToFileURL(file).href)
  await page.evaluate(() => document.fonts.ready)

  const spill = await page.evaluate(() => {
    const frame = document.querySelector(".page")
    const box = frame.getBoundingClientRect()
    return [...frame.querySelectorAll("*")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width && (r.bottom > box.bottom + 1 || r.right > box.right + 1))
      .map(({ el }) => `${el.tagName} ${el.textContent.trim().slice(0, 40)}`)
  })
  if (spill.length) {
    problems++
    console.log(`SPILL ${a.name}: ${spill.slice(0, 3).join(" | ")}`)
  }

  await page.screenshot({ path: `${out}${a.name}.png` })
  if (a.pdf) {
    // A4 is 794 x 1123 CSS px, A6 is 397 x 559.
    const [format, width] = a.name === "booth-card" ? ["A6", 397] : ["A4", 794]
    await page.pdf({ path: `${out}${a.name}.pdf`, format, printBackground: true, scale: width / a.width, pageRanges: "1" })
  }
  await page.close()
  unlinkSync(file)
  console.log(`ok ${a.name}`)
}

await browser.close()
process.exit(problems ? 1 : 0)
