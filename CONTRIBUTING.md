# Contributing

## Order of work

Spec first (`docs/feature-specification.md` and the other docs in `docs/`, or `docs/event-shop/` for the event shop), then designs (mockups of every new screen), then founder approval, then the build. The build follows `docs/development-plan.md` §4 and §5: one feature at a time through every layer, tests first, at phone width first.

## Branches and pull requests

- Two long-lived branches:
  - `staging`: where development happens, and the default branch. It isn't deployed: it runs locally, with the R2 dev buckets (`creavent-dev-public`, `creavent-dev-private`).
  - `main`: production. Every merge to `main` deploys the pilot (`docs/deployment.md`), so it changes only through releases and hotfixes.
- **Work:** branch from `staging` (`feat/<name>`, `fix/<name>`, `docs/<name>`, `chore/<name>`) and open the pull request into `staging`.
- **Release:** a pull request from `staging` into `main`, titled `release: <what it ships>`, merged with a **merge commit**, never squashed, so the two branches stay in step.
- **Hotfix:** for an urgent production bug, branch `hotfix/<name>` from `main` and open the pull request into `main`. After it merges, merge `main` into `staging` so the fix isn't lost at the next release.
- Every change goes through a pull request using the template: Summary, Evidence, Merge danger.
- The PR title follows Conventional Commits (`feat: ...`, `fix: ...`, `docs: ...`, `chore: ...`). Work and hotfix PRs are squash-merged, so the title becomes the commit.
- **Merge only when CI is green.** The free GitHub plan can't enforce this on a private repo, so it's a team rule. The PR author merges.
- Run Claude's code review on the branch before merging, and read the diff against the acceptance criteria.

## No AI attribution

No AI tool is credited anywhere: no `Co-Authored-By` trailers for an AI, no "Generated with" lines, no tool credits in commits, PR text, code or docs. Turn off your tool's co-author setting. The `No AI attribution` CI job checks commit messages and PR text (`scripts/check-attribution.sh`).

## Writing

No em dashes. User-facing copy follows `docs/design-brief.md` §4.

## Running the app

See `README.md`.
