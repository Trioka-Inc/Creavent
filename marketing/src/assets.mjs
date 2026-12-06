// Every still asset: name, base size in CSS pixels, export scale, and its markup.
// Copy rules: docs/design-brief.md section 4.
import { execFileSync } from "node:child_process"

const here = new URL(".", import.meta.url).pathname

export function qr(url, size) {
  const rows = execFileSync("osascript", ["-l", "JavaScript", `${here}qr.js`, url])
    .toString().trim().split("\n")
  const n = rows.length
  const path = rows
    .flatMap((row, y) => [...row].map((bit, x) => (bit === "1" ? `M${x} ${y}h1v1h-1z` : "")))
    .join("")
  return `<div class="qr"><svg width="${size}" height="${size}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path fill="#18181b" d="${path}"/></svg></div>`
}

const mark = `<span class="mark">${"<i></i>".repeat(9)}</span>`
const logo = (size = 44) => `<span class="wm" style="font-size:${size}px">${mark}creavent</span>`

const list = (items) => `<ul class="list">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`

const slot = (code, state) => {
  const [cls, word] = { open: ["s-open", "Open"], asg: ["s-asg", "Assigned"], res: ["s-res", "Reserved"] }[state]
  return `<div class="slot ${cls}"><span>${code}</span><small>${word}</small></div>`
}
const slots = (states) =>
  `<div class="slots">${states.map((s, i) => slot(`${i < 4 ? "A" : i < 8 ? "B" : "C"}-0${(i % 4) + 1}`, s)).join("")}</div>`

const seal = `<span class="seal"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#2457a6"/><path d="M7 12.4l3.2 3.2L17 8.8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Approved by Creavent</span>`

const FREE = "Free to use for now. Any future fees come with notice."

// Print posters share one layout: A4 at 1080 x 1527, exported near 300 dpi.
const poster = ({ eyebrow, title, lead, items, qrUrl, qrLabel, note, extra = "", dark = false, titleSize = 104 }) => `
<div class="page${dark ? " dark" : ""}" style="width:1080px;height:1527px;padding:80px">
  ${logo(48)}
  <p class="eyebrow" style="margin-top:80px">${eyebrow}</p>
  <h1 style="margin-top:16px;font-size:${titleSize}px">${title}</h1>
  <p class="lead muted" style="margin-top:32px">${lead}</p>
  <div style="margin-top:56px">${list(items)}</div>
  ${extra}
  <div class="grow"></div>
  <div class="foot" style="justify-content:flex-start;gap:48px">
    ${qr(qrUrl, 250)}
    <div>
      <p style="font-size:40px;font-weight:650;line-height:1.3">${qrLabel}</p>
      <p class="url" style="margin-top:8px;color:var(--brand)">${qrUrl.replace("https://", "")}</p>
      <p class="muted" style="font-size:26px;line-height:1.4;margin-top:20px">${note}</p>
    </div>
  </div>
</div>`

// Feed posts are 4:5.
const post = (body, { dark = false, page = "", center = false } = {}) => `
<div class="page${dark ? " dark" : ""}${center ? " center" : ""}" style="width:1080px;height:1350px;padding:80px">
  <div class="grow"></div>
  ${body}
  <div class="grow"></div>
  <div class="foot" style="align-self:stretch">
    ${logo(40)}
    <span class="muted" style="font-size:30px;font-weight:500">${page || "creavent.app"}</span>
  </div>
</div>`

const slide = (n, of, title, text, visual) =>
  post(
    `<p class="eyebrow">Step ${n} of ${of}</p>
     <h2 style="margin-top:16px">${title}</h2>
     <p class="lead muted" style="margin-top:28px">${text}</p>
     <div style="margin-top:64px">${visual}</div>`,
    { page: "creavent.app" },
  )

const rows = (items) =>
  `<div class="panel" style="padding:8px 40px">${items
    .map(([k, v], i) => `<div style="display:flex;justify-content:space-between;gap:24px;padding:34px 0;font-size:34px;${i ? "border-top:2px solid var(--border)" : ""}"><span class="muted">${k}</span><span style="font-weight:600;text-align:right">${v}</span></div>`)
    .join("")}</div>`

// Stories keep clear of the top 250px and bottom 340px, where the apps draw controls.
const story = (body, { dark = false } = {}) => `
<div class="page${dark ? " dark" : ""}" style="width:1080px;height:1920px;padding:250px 80px 340px">
  ${logo(48)}
  <div class="grow"></div>
  ${body}
</div>`

// Story-size posters. Beta: one layout, with a closed and an open version.
const audience = (who, line) => `
  <div class="panel" style="padding:34px 40px;margin-top:24px">
    <p style="font-size:30px;font-weight:500;color:var(--muted)">${who}</p>
    <p style="font-size:46px;font-weight:650;letter-spacing:-0.02em;margin-top:8px">${line}</p>
  </div>`

const tag = (text) => `<span style="display:inline-flex;align-items:center;gap:16px;align-self:flex-start;padding:16px 28px;border-radius:999px;border:2px solid currentColor;font-size:30px;font-weight:500"><i style="width:18px;height:18px;border-radius:4px;background:var(--brand)"></i>${text}</span>`

const beta = ({ kind, title, ask, cta, under, dark }) => story(`
  ${tag(kind)}
  <h1 style="margin-top:44px;font-size:132px">${title}</h1>
  <p class="lead muted" style="margin-top:32px">${ask}</p>
  <div style="margin-top:40px">
    ${audience("Market organizers", "Run your market, not your inbox.")}
    ${audience("Vendors and small shops", "Find your next market.")}
  </div>
  <div class="grow"></div>
  <p class="btn" style="align-self:stretch;font-size:44px">${cta}</p>
  <p class="muted" style="font-size:28px;line-height:1.5;margin-top:28px;text-align:center">${under}</p>`, { dark })

// Event rows with the product's date stamp. Bars stand in for names, so no event is made up.
const eventRow = (day, type, width) => `
  <div class="panel" style="display:flex;align-items:center;gap:36px;padding:26px;margin-top:22px">
    <div style="width:132px;text-align:center;border:2px solid var(--border);border-radius:16px;padding:16px 0">
      <p style="font-size:26px;font-weight:600;color:var(--brand)">This</p>
      <p style="font-size:52px;font-weight:700;line-height:1.15">${day}</p>
    </div>
    <div style="flex:1">
      <i style="display:block;height:30px;width:${width}%;border-radius:8px;background:var(--ink)"></i>
      <i style="display:block;height:20px;width:${width - 24}%;border-radius:6px;background:var(--border);margin-top:18px"></i>
      <span style="display:inline-block;margin-top:20px;padding:6px 16px;border-radius:6px;background:var(--sunken);font-size:26px;font-weight:500">${type}</span>
    </div>
  </div>`

const still = (name, width, height, html, extra = {}) => ({ name, width, height, scale: 1, html, ...extra })
const print = (name, html) => still(name, 1080, 1527, html, { scale: 2480 / 1080, pdf: true })

export const assets = [
  print("poster-organizers", poster({
    eyebrow: "For market organizers",
    title: "Run your market, not your inbox.",
    lead: "Vendor applications, slots and payment checks in one place.",
    items: [
      "Applications with your categories and permits",
      "Slots assigned from your own list and floor plan",
      "Proofs of payment reviewed one by one",
      "A public event page when you're ready to announce",
    ],
    qrUrl: "https://creavent.app/signup",
    qrLabel: "Scan to set up your market",
    note: `${FREE}<br>Organizers are approved before opening to vendors.`,
  })),

  print("poster-vendors", poster({
    dark: true,
    eyebrow: "For vendors and small shops",
    title: "Find your next market.",
    lead: "One shop profile. Apply, see your slot, and know your deadline.",
    items: [
      "Apply with your shop profile and documents",
      "See your slot, amount due and deadline",
      "Pay the organizer directly and upload your proof",
      "A public shop page that shows where you're next",
    ],
    qrUrl: "https://creavent.app/signup",
    qrLabel: "Scan to start your shop",
    note: `${FREE}<br>Creavent never holds your money.`,
  })),

  print("poster-shoppers", poster({
    eyebrow: "Markets, bazaars and pop-ups",
    title: "Where are you going this weekend?",
    titleSize: 92,
    lead: "See what's on and who's selling. No account needed.",
    items: [
      "Dates, venues and directions",
      "The vendors at each market",
    ],
    extra: `<div style="margin-top:40px">${seal}<p class="muted" style="font-size:26px;margin-top:16px;max-width:760px;line-height:1.45">We reviewed the organizer's public pages and past events. It is not a guarantee.</p></div>`,
    qrUrl: "https://creavent.app",
    qrLabel: "Scan to see what's on",
    note: "Open it on your phone. Nothing to install.",
  })),

  // A6 card for vendors to keep on their table.
  still("booth-card", 1080, 1522, `
    <div class="page center" style="width:1080px;height:1522px;padding:100px">
      <p class="eyebrow" style="font-size:44px">Like what you see?</p>
      <h1 style="margin-top:24px">Find us at our next market.</h1>
      <div style="width:100%;margin-top:150px;border-bottom:4px solid var(--ink)"></div>
      <p class="muted" style="font-size:32px;margin-top:20px">Our shop name</p>
      <div class="grow"></div>
      ${qr("https://creavent.app", 400)}
      <p style="font-size:40px;font-weight:600;margin-top:32px">Search markets and who's selling</p>
      <p class="url" style="color:var(--brand);margin:8px 0 72px">creavent.app</p>
      ${logo(48)}
    </div>`, { scale: 1240 / 1080, pdf: true }),

  still("post-meet", 1080, 1350, post(`
    <div style="font-size:340px;line-height:1">${mark}</div>
    <h1 style="margin-top:80px">Markets, bazaars and pop-ups, in one place.</h1>
    <p class="lead muted" style="margin-top:36px">For the people who run them, sell at them, and visit them.</p>`)),

  still("post-christmas", 1080, 1350, post(`
    <p class="eyebrow">It's market season</p>
    <h1 style="margin-top:20px;font-size:116px">Which market are you at this Christmas?</h1>
    <div class="panel" style="margin-top:72px;padding:56px">
      <p style="font-size:52px;font-weight:600;line-height:1.3">Tell us in the comments:</p>
      <div style="margin-top:24px">${list(["The market", "The booth we shouldn't miss", "What you took home"])}</div>
    </div>`)),

  still("post-approved", 1080, 1350, post(`
    ${seal}
    <h2 style="margin-top:48px">What does it actually mean?</h2>
    <div style="margin-top:56px">${list([
      "We reviewed the organizer's public pages and past events",
      "It is not a guarantee",
      "Creavent never holds your money: you pay the organizer",
      "Before you pay for a slot, look at their past events",
    ])}</div>`)),

  still("post-planning-2027", 1080, 1350, post(`
    <p class="eyebrow">Market organizers</p>
    <h1 style="margin-top:20px;font-size:124px">Planning a market in 2027?</h1>
    <p class="lead muted" style="margin-top:40px">Send us a message. We'd love to hear how you take applications and check payments today.</p>
    <div class="btn" style="margin-top:64px">Message us</div>`, { dark: true })),

  still("organizers-1", 1080, 1350, post(`
    <p class="eyebrow">For market organizers</p>
    <h1 style="margin-top:20px">Applications in one chat. Payment screenshots in another.</h1>
    <p class="lead muted" style="margin-top:40px">Here's the vendor side of your market in one place.</p>
    <p style="font-size:34px;font-weight:600;margin-top:56px">Swipe to see how</p>`, { dark: true, page: "1 / 4" })),
  still("organizers-2", 1080, 1350, slide(1, 3, "Take applications", "Set the categories and permits you need. Approve or decline each vendor.",
    rows([["Categories", "You choose"], ["Permits", "Uploaded with the application"], ["Slot prices", "You choose who sees them"], ["Decision", "Approve or decline"]]))),
  still("organizers-3", 1080, 1350, slide(2, 3, "Assign slots", "List your slots, upload your floor plan, and place approved vendors.",
    slots(["res", "res", "asg", "open", "res", "asg", "open", "open"]))),
  still("organizers-4", 1080, 1350, post(`
    <p class="eyebrow">Step 3 of 3</p>
    <h2 style="margin-top:16px">Check payments, then announce</h2>
    <p class="lead muted" style="margin-top:28px">Vendors pay you directly and upload proof. When your list is final, announce, and shoppers can find your event.</p>
    <div style="margin-top:96px" class="btn">Run your next market on Creavent</div>
    <p class="muted" style="font-size:30px;margin-top:32px">${FREE}</p>`)),

  still("vendors-1", 1080, 1350, post(`
    <p class="eyebrow">For vendors and small shops</p>
    <h1 style="margin-top:20px;font-size:128px">From shop profile to your slot.</h1>
    <p style="font-size:34px;font-weight:600;margin-top:56px">Swipe for the four steps</p>`, { dark: true, page: "1 / 4" })),
  still("vendors-2", 1080, 1350, slide(1, 4, "Make your shop profile, then apply", "Add what you sell and some photos. Apply to markets that are looking for vendors.",
    rows([["Shop name", "Yours"], ["What you sell", "Your categories"], ["Documents", "Only if the organizer asks"]]))),
  still("vendors-3", 1080, 1350, slide(2, 4, "Get approved and get your slot", "The organizer reviews your application and assigns your slot. You see the amount and the deadline.",
    slots(["res", "res", "asg", "open", "res", "open", "open", "open"]))),
  still("vendors-4", 1080, 1350, post(`
    <p class="eyebrow">Steps 3 and 4</p>
    <h2 style="margin-top:16px">Pay the organizer, then show up</h2>
    <p class="lead muted" style="margin-top:28px">Pay directly, upload your proof, and wait for the organizer to confirm. Your public shop page shows where to find you next.</p>
    <div style="margin-top:96px" class="btn">Create your vendor profile</div>
    <p class="muted" style="font-size:30px;margin-top:32px">${FREE}</p>`)),

  still("story-organizers", 1080, 1920, story(`
    <p class="eyebrow">Organizers</p>
    <h1 style="margin-top:20px;font-size:120px">What takes most of your time before a market?</h1>
    <div style="height:440px"></div>
    <div class="grow"></div>`, { dark: true })),

  still("story-vendors", 1080, 1920, story(`
    <p class="eyebrow">Vendors and small shops</p>
    <h1 style="margin-top:20px;font-size:128px">Where are you selling next?</h1>
    <div style="margin-top:72px">${slots(["res", "asg", "open", "open"])}</div>
    <p class="lead muted" style="margin-top:56px">Make your shop profile and find markets looking for vendors.</p>
    <p class="url" style="margin-top:32px;color:var(--brand)">creavent.app</p>
    <div class="grow"></div>`)),

  still("story-beta-open", 1080, 1920, beta({
    kind: "Open beta",
    title: "Be one of our first.",
    ask: "Try Creavent early and tell us what to fix.",
    cta: "creavent.app/signup",
    under: FREE.replace(". ", ".<br>"),
  })),

  still("story-beta-closed", 1080, 1920, beta({
    kind: "Closed beta",
    title: "Be one of our first.",
    ask: "We're inviting a small group to try Creavent early.",
    cta: "Message us to join",
    under: FREE.replace(". ", ".<br>"),
    dark: true,
  })),

  still("story-visitors", 1080, 1920, story(`
    <h1 style="font-size:124px">What's on this weekend?</h1>
    <p class="lead muted" style="margin-top:28px">Markets, bazaars and pop-ups, and who's selling.</p>
    <div style="margin-top:34px">
      ${eventRow("Fri", "Pop-up", 66)}
      ${eventRow("Sat", "Flea market", 82)}
      ${eventRow("Sun", "Bazaar", 72)}
    </div>
    <div class="grow"></div>
    <p class="btn" style="align-self:stretch;font-size:44px">See events at creavent.app</p>
    <p class="muted" style="font-size:28px;margin-top:28px;text-align:center">No account needed to look around.</p>`)),

  still("profile", 1080, 1080, `
    <div class="page" style="width:1080px;height:1080px;align-items:center;justify-content:center;background:#fff">
      <div style="font-size:560px;line-height:1">${mark}</div>
    </div>`),

  // Facebook cover, 1640 x 624. Phones crop the sides, so the content stays in the middle.
  still("facebook-cover", 1640, 624, `
    <div class="page center" style="width:1640px;height:624px;justify-content:center">
      ${logo(112)}
      <p style="font-size:44px;margin-top:48px;font-weight:500">Markets, bazaars and pop-ups, in one place</p>
      <p class="muted" style="font-size:32px;margin-top:16px">creavent.app</p>
    </div>`),
]
