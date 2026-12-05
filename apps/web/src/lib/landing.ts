import type { ListingParams } from "@/components/listing/listing-view"

// Landing pages (docs/seo-plan.md, PR 2): one listing filter each, at an
// address search engines rank better than a query parameter. Copy stays
// place-neutral (seo-plan §6): event cards carry each event's own city.
export type Landing = {
  path: string
  // The page's heading, and its name in links.
  name: string
  filter: { type: string } | { when: "weekend" }
  description: string
  // Under the heading: with events coming up, and with none.
  lede: string
  emptyLede: string
  upcomingHeading: string
  // "4 markets".
  noun: [one: string, many: string]
  emptyNote: string
  pastHeading: string
  aboutHeading: string
  about: string[]
}

const payWith = "Bring cash and e-wallets (GCash or Maya)"

export const landings: Landing[] = [
  {
    path: "/flea-markets",
    name: "Flea markets",
    filter: { type: "flea-market" },
    description: "Upcoming flea markets, with dates, hours and venues: preloved clothes, vintage finds, handmade goods and street food.",
    lede: "Upcoming flea markets: preloved clothes, vintage finds, handmade goods and street food. Soonest first.",
    emptyLede: "Preloved clothes, vintage finds, handmade goods and street food.",
    upcomingHeading: "Upcoming flea markets",
    noun: ["market", "markets"],
    emptyNote: "No flea markets coming up right now.",
    pastHeading: "Past flea markets",
    aboutHeading: "About flea markets",
    about: [
      "A flea market is a group of stalls selling preloved clothes, vintage finds, handmade goods, plants and street food. Most are open air or in a covered court, and anyone can walk in.",
      `Most run on weekends, from late afternoon into the night. ${payWith}, a tote bag, and time to look around.`,
      "Want a stall? Organizers open applications a few weeks before the market. Make a vendor profile once, then apply from the market's page.",
    ],
  },
  {
    path: "/bazaars",
    name: "Bazaars",
    filter: { type: "bazaar" },
    description: "Upcoming bazaars, with dates, hours and venues: holiday fairs, gifts, food and local makers under one roof.",
    lede: "Upcoming bazaars: holiday fairs, gifts, food and local makers under one roof. Soonest first.",
    emptyLede: "Holiday fairs, gifts, food and local makers under one roof.",
    upcomingHeading: "Upcoming bazaars",
    noun: ["bazaar", "bazaars"],
    emptyNote: "No bazaars coming up right now.",
    pastHeading: "Past bazaars",
    aboutHeading: "About bazaars",
    about: [
      "A bazaar brings many sellers together for a few days: gifts, clothes, home goods, local food and pasalubong. Many are indoors, in a mall atrium, a hall or a function room.",
      `They often run around Christmas and other holidays, for a weekend or a whole week, from morning into the evening. ${payWith}, and a bag for what you buy.`,
      "Want a booth? Organizers open applications weeks before the bazaar. Make a vendor profile once, then apply from the bazaar's page.",
    ],
  },
  {
    path: "/pop-ups",
    name: "Pop-ups",
    filter: { type: "pop-up" },
    description: "Upcoming pop-ups, with dates, hours and venues: shops selling in person for a day or a weekend.",
    lede: "Upcoming pop-ups: a shop, or a few, selling in person for a day at a café, a mall or a park. Soonest first.",
    emptyLede: "A shop, or a few, selling in person for a day at a café, a mall or a park.",
    upcomingHeading: "Upcoming pop-ups",
    noun: ["pop-up", "pop-ups"],
    emptyNote: "No pop-ups coming up right now.",
    pastHeading: "Past pop-ups",
    aboutHeading: "About pop-ups",
    about: [
      "A pop-up is a small, short sale: a shop sets up for a day or a weekend so you can see, try and buy in person what it usually sells online.",
      `Some last only a few hours, so check the time before you go. ${payWith}.`,
      "Selling online and want to meet your buyers? A vendor on Creavent can host their own pop-up and list it here.",
    ],
  },
  {
    path: "/this-weekend",
    name: "This weekend",
    filter: { when: "weekend" },
    description: "Flea markets, bazaars and pop-ups open this Saturday and Sunday, with hours and venues.",
    lede: "Flea markets, bazaars and pop-ups open this Saturday and Sunday. Soonest first.",
    emptyLede: "Flea markets, bazaars and pop-ups open this Saturday and Sunday.",
    upcomingHeading: "Open this weekend",
    noun: ["event", "events"],
    emptyNote: "Nothing on this weekend yet.",
    pastHeading: "Recent events",
    aboutHeading: "Planning your weekend",
    about: [
      "Everything here is open on Saturday, Sunday or both, including markets that started earlier in the week. Each card shows the dates, the hours and where it is.",
      `Night markets usually open in the late afternoon, and morning markets can start early, so check the hours before you go. ${payWith}, and a tote bag.`,
      "Looking further ahead? The flea market, bazaar and pop-up pages list everything coming up.",
    ],
  },
]

export const landingPathForType = (typeSlug: string) => landings.find((l) => "type" in l.filter && l.filter.type === typeSlug)?.path

// A filtered listing address that matches a landing page exactly points
// search engines to it; every other one points to the plain listing.
export function listingCanonical(params: ListingParams) {
  const set = Object.entries(params).filter(([, v]) => v)
  if (set.length !== 1) return "/"
  const [key, value] = set[0]!
  const match = landings.find((l) => (key === "type" && "type" in l.filter && l.filter.type === value) || (key === "when" && "when" in l.filter && l.filter.when === value))
  return match?.path ?? "/"
}
