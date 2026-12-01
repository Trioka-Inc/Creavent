# Contributing

## Order of work

Spec first (`docs/feature-specification.md` and the other docs in `docs/`, or `docs/event-shop/` for the event shop), then designs (mockups of every new screen), then founder approval, then the build. The build follows `docs/development-plan.md` §4 and §5: one feature at a time through every layer, tests first, at phone width first.

## Branches and pull requests

- `main` is the only long-lived branch. Branch from it: `feat/<name>`, `fix/<name>`, `docs/<name>`, `chore/<name>`.
- Every change goes through a pull request using the template: Summary, Evidence, Merge danger.
- The PR title follows Conventional Commits (`feat: ...`, `fix: ...`, `docs: ...`, `chore: ...`). PRs are squash-merged, so the title becomes the commit on `main`.
- **Merge only when CI is green.** The free GitHub plan can't enforce this on a private repo, so it's a team rule. The PR author merges.
- Run Claude's code review on the branch before merging, and read the diff against the acceptance criteria.

## No AI attribution

No AI tool is credited anywhere: no `Co-Authored-By` trailers for an AI, no "Generated with" lines, no tool credits in commits, PR text, code or docs. Turn off your tool's co-author setting. The `No AI attribution` CI job checks commit messages and PR text (`scripts/check-attribution.sh`).

## Writing

No em dashes. User-facing copy follows `docs/design-brief.md` §4.

## Running the app

See `README.md`.
