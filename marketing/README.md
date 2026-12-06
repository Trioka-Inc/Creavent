# Marketing

Posters, social posts, videos and their sources. How to make new ones: [guidelines](GUIDELINES.md). Post text is in [captions](captions.md).

## Assets in `out/`

"Now" assets can be posted before the legal review ([Legal](../docs/legal.md)). "After clearance" assets invite sign-ups, so they wait for it.

| Files | Size | Use | When |
|---|---|---|---|
| `creavent-intro-v2.mp4` | 1080 x 1920, 12 s | Reels, TikTok, stories. With music and sound effects | Now |
| `creavent-intro-v2-sfx.mp4` | 1080 x 1920, 12 s | The same video with sound effects only, to add a platform track | Now |
| `creavent-intro.mp4` | 1080 x 1920, 9 s | The first, silent intro | Now |
| `creavent-organizers.mp4` | 1080 x 1920, 18 s | Reels, TikTok, stories | After clearance |
| `profile.png` | 1080 x 1080 | Profile picture | Now |
| `facebook-cover.png` | 1640 x 624 | Facebook Page cover | Now |
| `post-meet`, `post-christmas`, `post-approved`, `post-planning-2027` | 1080 x 1350 | Feed posts | Now |
| `story-organizers` | 1080 x 1920 | Story. Add a question sticker in the empty space | Now |
| `story-vendors` | 1080 x 1920 | Story | After clearance |
| `story-beta-open` | 1080 x 1920 | Story: open beta for organizers and vendors. Add a link sticker to `/signup` | After clearance |
| `story-beta-closed` | 1080 x 1920 | Story: closed beta, by message. Use this or the open one, not both | After clearance |
| `story-visitors` | 1080 x 1920 | Story: see the event listing. Add a link sticker to creavent.app | Once events are listed |
| `organizers-1` to `organizers-4` | 1080 x 1350 | Carousel | After clearance |
| `vendors-1` to `vendors-4` | 1080 x 1350 | Carousel | After clearance |
| `poster-organizers`, `poster-vendors` (PNG, PDF) | A4 | Print. QR opens `/signup` | After clearance |
| `poster-shoppers` (PNG, PDF) | A4 | Print. QR opens the listing | Once events are listed |
| `booth-card` (PNG, PDF) | A6 | Vendors write their shop name on it | After clearance |

The music and effects in `creavent-intro-v2` are original, synthesized by `src/audio.mjs`, so there is nothing to license. `creavent-intro` and `creavent-organizers` have a silent audio track: add music inside Instagram or TikTok, from their licensed libraries.

Scan a printed proof with a phone before a full print run, and ask the printer whether they need bleed (these files have none).

## Changing and rebuilding

The sources are in `src/`: `assets.mjs` (stills), `video.html` (the first two videos), `intro-v2.html` and `audio.mjs` (the new intro and its sound, which share cue times), `brand.css` (tokens from the design brief). From the repo root, on a Mac with `pnpm install` done:

```bash
node marketing/src/render.mjs
```

```bash
FFMPEG=/path/to/ffmpeg node marketing/src/render-video.mjs
```

The first renders every still (add names to render only some) and fails if anything spills out of its frame. The second needs an ffmpeg with x264. QR codes use macOS's own generator; check a rendered one with:

```bash
osascript -l JavaScript marketing/src/qr-read.js "$PWD/marketing/out/poster-vendors.png"
```

Fonts in `src/fonts` are Geist and Geist Mono (SIL Open Font License).
