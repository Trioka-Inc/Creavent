import { timingSafeEqual } from "node:crypto"

// The shared secret of an internal route the API calls. Refuses when none is configured.
export function secretMatches(given: string | null, expected: string | undefined) {
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}
