// Renders the videos to marketing/out as 1080x1920 H.264.
// Run from the repo root: node marketing/src/render-video.mjs [intro|organizers|intro-v2]
// Needs a full ffmpeg: set FFMPEG, or it uses `ffmpeg` on PATH.
// intro-v2 gets two soundtracks from audio.mjs. The others have a silent audio track.
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { unlinkSync } from "node:fs"
import { createRequire } from "node:module"

import { writeSoundtrack } from "./audio.mjs"

const out = new URL("../out/", import.meta.url).pathname
const { chromium } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("@playwright/test")
const FPS = 30
const VIDEOS = {
  intro: { page: "video.html", seconds: 9 },
  organizers: { page: "video.html", seconds: 18 },
  "intro-v2": { page: "intro-v2.html", seconds: 12, soundtracks: { "": { music: true }, "-sfx": { music: false } } },
}
const ffmpegPath = process.env.FFMPEG || "ffmpeg"
const wanted = process.argv.slice(2)

const browser = await chromium.launch()
for (const name of wanted.length ? wanted : Object.keys(VIDEOS)) {
  const video = VIDEOS[name]
  const silent = `${out}.${name}.mp4`
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } })
  await page.goto(new URL(video.page, import.meta.url).href)
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate((n) => window.show?.(n), name)

  const ffmpeg = spawn(ffmpegPath, [
    "-y", "-loglevel", "error",
    "-f", "image2pipe", "-framerate", String(FPS), "-i", "-",
    "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
    silent,
  ], { stdio: ["pipe", "inherit", "inherit"] })

  for (let frame = 0; frame < video.seconds * FPS; frame++) {
    await page.evaluate((t) => window.render(t), frame / FPS)
    const image = await page.screenshot({ type: "jpeg", quality: 95 })
    if (!ffmpeg.stdin.write(image)) await once(ffmpeg.stdin, "drain")
  }
  ffmpeg.stdin.end()
  const [code] = await once(ffmpeg, "close")
  if (code) throw new Error(`ffmpeg failed for ${name}`)
  await page.close()

  for (const [suffix, options] of Object.entries(video.soundtracks ?? { "": null })) {
    const wav = `${out}.${name}.wav`
    if (options) writeSoundtrack(wav, options)
    const audio = options ? ["-i", wav] : ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100"]
    execFileSync(ffmpegPath, [
      "-y", "-loglevel", "error", "-i", silent, ...audio,
      "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
      `${out}creavent-${name}${suffix}.mp4`,
    ])
    if (options) unlinkSync(wav)
    console.log(`ok creavent-${name}${suffix}.mp4`)
  }
  unlinkSync(silent)
}
await browser.close()
