# Contributing to RowWitness

Thanks for helping. RowWitness is small on purpose: one job, no native modules,
synthetic data only.

## Setup

```sh
git clone https://github.com/victorbarrera1/rowwitness.git
cd rowwitness
npm ci
npm run build
npm test
npm run demo
npm run test:mcp
```

Node.js 22.13 or newer is required (`node:sqlite`).

## Branches and commits

- `main` holds releases; `develop` holds the next one.
- Work on `feature/<topic>` branched from `develop`, and open the pull request
  against `develop`. Releases go through `release/<version>` into `main` with a tag.
- Keep commits small, one topic each: code, its tests, docs and formatting go in
  separate commits.
- Commit messages follow `type(scope): description` with `feat`, `fix`, `docs`,
  `test`, `chore` or `refactor`.

## Pull requests

- Add or update tests for every behaviour change; `npm test` must pass.
- A new failure category or report field needs a line in `docs/cli.md`. Renaming or
  removing a report field needs a new schema version.
- Use synthetic data only in examples and tests. Never commit a real database.
- Do not claim client compatibility you have not run; record evidence in
  `examples/clients/README.md`.

## Good first task

Add an example case where a migration changes a preserved field without losing any
row, for instance `UPDATE posts SET title = upper(title)` hidden in a rebuild. It
should fail as `field_changed` and shrink to one author and one post. You will touch
`examples/`, add a test in `test/rehearse.test.ts`, and list it in the README.

## Reporting a security issue

Please do not open a public issue. Use GitHub's private vulnerability reporting on
the repository once it is public.
