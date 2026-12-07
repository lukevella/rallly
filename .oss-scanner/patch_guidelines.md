# How we would like patches made

## Size and scope of a fix
- Narrow: fix the faulty check at the boundary that owns it. Authorization
  belongs in `actions.ts` (safe-action + CASL) or the API key middleware, not in
  `data.ts`/`mutations.ts`, which trust their input.
- No refactoring or unrelated cleanup.

## Code style
- TypeScript, formatted with Biome (`pnpm check:fix`): 2 spaces, double quotes.
- Few comments, only where the code is not obvious.

## Tests
- Add a regression test: a co-located Vitest `*.test.ts` where the logic is
  unit testable, otherwise a Playwright spec in `apps/web/tests`.

## Branch and commit message
- Against `main`. Commit subject starts with a gitmoji, e.g. `🔒️ Check space scope in ...`.
