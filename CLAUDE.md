# CLAUDE.md

Project context and behavioral guidelines for Claude working on this codebase.

---

## Project

This is the **Creavent prototype**, a private copy of Creavent (Phases 0 to 6 built) used to test one direction:
- consumers browse a market online and order from booths during the market, with delivery
- organizers can keep slot prices away from rivals

**Read `docs/prototype/00-overview.md` first.** It holds the decisions and the canonical names (tables, statuses, config) that every change must use. Everything else in `docs/` describes the Creavent base and still applies, unless `docs/prototype/` changes it.

- **Order of work:** spec (`docs/prototype/`), then designs, then founder approval, then the build (`docs/development-plan.md` §4 and §5, phases in `docs/prototype/04-build-plan-and-designs.md`).
- **Current state:** `STATUS.md`.
- **Branches and PRs:** `CONTRIBUTING.md`.
- **Running the app:** `README.md`.

---

## Writing Rules

- No em-dashes. Use commas, periods, colons, or parentheses instead.
- No AI attribution anywhere: no `Co-Authored-By` trailer for an AI, no "Generated with" line, no tool or model credits in commits, PR text, code or docs. CI checks commit messages and PR text.
- Payments stay in test mode. Never add live payment keys or code paths that move real money.

---

## Development Approach

### Test-Driven Development

Write the test first. No production code without a failing test that demands it.

1. **Red**: write one failing test that describes the next behavior. Run it and confirm it fails for the right reason.
2. **Green**: write the minimum code to make it pass.
3. **Refactor**: clean up with the tests green. Run them again.

- Bug fixes start with a test that reproduces the bug.
- Test behavior through public interfaces (what a user or caller sees), not implementation details.
- Components: test what renders and how users interact (roles, labels, text), not internal state.
- Run the relevant tests before calling a task done. Report failures with their output, don't hide them.
- If a change genuinely can't be tested first (pure styling, config), say so and explain why.

### Mobile-First Design

Design and build for the smallest screen first, then enhance for larger ones.

- Write base styles for mobile (no breakpoint). Add `md:` styles (the only breakpoint, 760px) only to enhance for wider screens, never to undo mobile styles.
- Start layouts as a single column. Add columns and side-by-side arrangements as space allows.
- Touch targets at least 44x44px. Don't rely on hover for anything essential.
- Body text at least 16px on inputs to avoid iOS zoom. Keep content readable without horizontal scrolling.
- Verify every UI change at a narrow viewport (about 375px) before wider ones.
- Render each control once. For phone-only placement (a sticky bar), use `max-md:` classes on the same element instead of a second, hidden copy: duplicates break tests and screen readers.
- Assume organizers, vendors, and attendees are mostly on phones, often on slow connections. Keep pages light.

---

## Behavioral Guidelines

### Think Before Coding

Don't assume. Don't hide confusion. Surface tradeoffs.

Before implementing:
- State assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them, don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

### Simplicity First

Do not overcomplicate. Minimum code that solves the problem. Nothing speculative.

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

### Surgical Changes

Touch only what you must. Clean up only your own mess.

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it, don't delete it.

When your changes create orphans, remove imports/variables/functions that YOUR changes made unused. Don't touch pre-existing dead code unless asked.

Every changed line should trace directly to the user's request.

### Goal-Driven Execution

Define success criteria. Loop until verified.

Transform tasks into verifiable goals (see Test-Driven Development above):
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Build a screen" → "Write tests for its behavior, build it at mobile width first, then enhance for larger screens"

For multi-step tasks, state a brief plan before starting:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
```
