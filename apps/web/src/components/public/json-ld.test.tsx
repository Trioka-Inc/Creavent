import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { JsonLd } from "./json-ld"

// docs/seo-plan.md, PR 1.
describe("JsonLd", () => {
  it("writes the data as a JSON-LD script that page text can't break out of", () => {
    const { container } = render(<JsonLd data={{ name: "Night </script><b>market</b>" }} />)

    const script = container.querySelector('script[type="application/ld+json"]')
    expect(script?.innerHTML).not.toContain("</script>")
    expect(JSON.parse(script!.innerHTML)).toEqual({ name: "Night </script><b>market</b>" })
  })

  it("writes nothing without data", () => {
    const { container } = render(<JsonLd data={null} />)

    expect(container).toBeEmptyDOMElement()
  })
})
