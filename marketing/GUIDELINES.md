# Marketing guidelines

How we make Creavent posters, posts, stories and videos. The look people liked is minimal, clean, short and captivating. Everything here describes what the kit in this folder already does, so new work matches it.

The tokens are in [src/brand.css](src/brand.css), which follows [docs/design-brief.md](../docs/design-brief.md). Where this guide and the design brief differ, the brief wins. Copy the code, not the values: if a colour changes, change it once in `brand.css`.

## 1. The look

- **One idea per asset.** One headline, at most one supporting line, one action. If it needs a second idea, make a second asset.
- **Space is the design.** Leave more empty canvas than feels necessary. No photos of strangers, no stock imagery, no gradients, no shadows, no emoji.
- **Colour.** Canvas `#fafaf9` and ink `#18181b` carry the page. The dark version swaps them. Ember `#c93c17` appears only on the logo's centre square, the date stamp's month, and one button per asset. Never tint a whole page with it.
- **Type.** Geist for text, Geist Mono for codes and dates. Sentence case. Headlines are bold (650 to 700) with tight tracking (-0.025em to -0.04em). Nothing under 26px on a 1080px-wide asset, and only for small print.
- **The market grid.** The nine squares of the logo are the one motif. Use them as the logo, in the video morphs, and as the footprint of slot tiles. Do not invent other shapes or icons.
- **Slots and date stamps** are the product's own pieces: open slot (dashed outline), assigned, reserved, and the date stamp (ember month over an ink day). Draw them as the app does.
- **Corners** are slightly rounded, about 9% of the shorter side on squares. Buttons 16px.
- **Light and dark.** Light is the default. Use a dark asset to break up a set (a story or a video section), never for a whole feed.

## 2. Copy

Voice: plain, specific, friendly. Say what happens and what to do next. Copy rules are in section 4 of the design brief. The ones that matter most here:

- **No em-dashes or en-dashes.** Use commas, periods, colons or parentheses. Ranges read "9 AM to 5 PM".
- **"Approved by Creavent"**, never "verified". It is not a guarantee, and Creavent never holds anyone's money. Say so when the seal appears.
- **Pricing line:** "Free to use for now. Any future fees come with notice." Do not promise it stays free.
- **Say "you"** for the reader and "we" for Creavent. Sentence case, no exclamation marks, no hype words.
- **Never invent.** No made-up events, vendors, counts, testimonials or quotes. Where an event must appear before real ones exist, draw blank placeholder bars, as `story-visitors` does.
- **Keep the event shop out.** It is in test mode only. No payments, couriers or ordering in any marketing.
- **Call to action** is one link. Stories get a link sticker, since text in the image cannot be tapped.
- **No promises about outcomes** ("sell out your slots", "double your sales").

## 3. Formats

| Use | Size | Notes |
|---|---|---|
| Feed post, carousel | 1080 x 1350 | Content centred vertically |
| Story, Reel, TikTok, video | 1080 x 1920 | Keep content between y 250 and y 1580. The apps draw controls in the top 250px and bottom 340px |
| Profile picture | 1080 x 1080 | Logo only, fits a circle crop |
| Facebook cover | 1640 x 624 | Phones crop the sides, so keep everything in the middle |
| Print | A4, A6 | PNG and PDF, QR code to a real page, no bleed unless the printer asks |

## 4. Video

The reference is [src/intro-v2.html](src/intro-v2.html) and [src/audio.mjs](src/audio.mjs).

- **Length:** 9 to 12 seconds. Stories and Reels are watched in the first three, so show the logo and the first idea in that time.
- **Shape:** the nine squares stay on screen and rearrange to make each idea (logo, markets, bazaars, pop-ups, rows). One word or short line per beat. End on the logo, a short line, and the URL button.
- **Beat:** 120 BPM, so a cue lands every 0.5 seconds. Cut and morph on the beat. Use a dark section in the middle for contrast.
- **Motion:** ease out with a slight overshoot on arrivals. Nothing wobbles, spins for its own sake, or runs longer than about 0.4 seconds.
- **Sound:** original music and effects synthesized in `audio.mjs`, so nothing needs a licence. Target about -14 LUFS with peaks below -2 dBFS. Check on a phone speaker: kick and bass must be audible, the hook must not be shrill.
- **Two files per video:** with music and effects, and `-sfx` with effects only, so a platform's own licensed track can go underneath.
- **Cue times** are shared between the picture and `audio.mjs`. Change both together.
- **Rendering:** every frame is a pure function of time (`window.render(t)`), stepped at 30 fps and encoded H.264, yuv420p, AAC 192k, faststart. No screen recordings, so the output is repeatable.

## 5. Before anything ships

1. `node marketing/src/render.mjs`: it fails if text spills out of the frame.
2. View it at phone size, in the story safe area, with the app UI imagined on top.
3. Search for dashes: no em-dash or en-dash anywhere in the copy.
4. Scan every QR code with a phone and check it opens the right page. `src/qr-read.js` can read a rendered one.
5. Read every claim against the rules in section 2.
6. Check the **When** column in the [README](README.md):
   - **Now:** can be posted today.
   - **After clearance:** invites sign-ups, so it waits for the legal review in [docs/legal.md](../docs/legal.md) (section 1). Even a closed beta collects real people's data.
   - **Once events are listed:** points people at a listing, so it waits until the listing has events.
7. Write the caption in [captions.md](captions.md).

## 6. Adding an asset

1. **Still:** add it to `src/assets.mjs`, reusing the helpers (`post`, `story`, `poster`, `list`, `slots`, `seal`, `qr`, `beta`). Build a new helper only when two assets need it.
2. **Video:** add it to `VIDEOS` in `src/render-video.mjs`. Sound goes in `audio.mjs`.
3. Render it (`node marketing/src/render.mjs name`).
4. Add a row to the README table, with its size, use and **When**.
5. Add its caption to `captions.md`.
6. Look at the result before sending it to anyone.

## 7. What we do not do

- No stock photos, mascots, illustrations or gradients.
- No copyrighted music, fonts or images. Fonts are Geist (SIL Open Font License), sound is our own.
- No live payment details, prices we have not decided, or real organizer or vendor names without their permission.
- No "verified", "guaranteed", "best", "#1" or comparisons to named competitors.
- No new colours, new logo treatments, or new signature motifs.
