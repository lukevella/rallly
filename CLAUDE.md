# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Agent-to-human communication

Text written for a human to read goes 80% of the way to ASD-STE100 (Simplified Technical English). The goal is text that is clear and has one meaning, and is still short. In practice:
- Short sentences: one instruction or fact per sentence, about 20 words or fewer.
- Active voice and the imperative for instructions ("Run the migration", not "The migration should be run").
- One word for one concept. Do not switch between synonyms ("space", "workspace", "team") for the same thing.
- No idioms, metaphors or filler ("under the hood", "it's worth noting that", "basically").
- Name the thing. Avoid "it", "this" or "that" when the reference is not clear from the same sentence.
- Give the result first, then the reason.

Where it applies: chat replies, plans, summaries, PR descriptions, commit message bodies and review comments.

Where it does not apply: code, identifiers, code comments and other internal artifacts. Product UI copy has its own rules (see "UI Copy" under Code Standards), as do emails and the landing site.

## Project Overview

Rallly is a meeting scheduling application built with Next.js that allows users to create polls to find the best meeting times. It supports both self-hosted and cloud-hosted deployments with a freemium model.

**Core Technologies:**
- Next.js 16 with React 19
- tRPC for API layer
- Prisma with PostgreSQL
- Better-Auth for authentication
- TailwindCSS for styling
- TypeScript throughout
- `Intl` for all user-facing date and number formatting, wrapped in `lib/datetime/` (`format.ts`, `relative-time.tsx`, `duration.tsx`). Converting between wall-clock times and instants goes through `wallTimeToInstant`/`instantToWallTime` in `lib/datetime/wall-time.ts`, which apply the time zone overrides. dayjs is legacy: it survives only for calendar arithmetic and machine-format ISO strings in the poll options form and CSV export, without its timezone plugin. Never add a new dayjs import and never use it to render a date to a user
- ui-sdk (`@ui-sdk/react`, `@ui-sdk/core`) for primitives in `packages/ui`. It replaces Base UI (`@base-ui/react`) one component at a time: build every new primitive on ui-sdk, and move a Base UI component to ui-sdk when you rework it. Never add a new Base UI import. Style ui-sdk parts with Tailwind on their `data-slot` and state attributes; never import `@ui-sdk/core/web.css`, because it restyles plain elements and the `data-slot` names the Base UI components share. Before you use ui-sdk, read the ui-sdk section in `apps/web/AGENTS.md`. Radix was removed; never reintroduce it

## Development Commands

### Getting Started
```bash
# Install dependencies
pnpm install

# Setup environment
cp apps/web/.env.sample apps/web/.env
cp packages/database/.env.sample packages/database/.env

# Generate Prisma client
pnpm db:generate

# Start development database
pnpm docker:up

# Reset/setup database with seed data
pnpm db:reset

# Start development server
pnpm dev
```

### Common Commands
```bash
# Development
pnpm dev                    # Start web app dev server
pnpm dev:landing           # Start landing page dev server
pnpm dev:emails            # Start email template dev server
pnpm docs:dev              # Start docs site (Mintlify)

# Building
pnpm build                 # Build web app
pnpm build:web            # Build web app with version injection
pnpm build:landing        # Build landing page
pnpm build:test           # Build for testing

# Database
pnpm db:migrate           # Run database migrations
pnpm db:push              # Push schema changes
pnpm db:deploy            # Deploy migrations (production)
pnpm db:seed              # Seed an empty database (db:reset seeds after resetting)

# Testing
pnpm test:unit            # Run unit tests (Vitest)
pnpm test:integration     # Run integration tests (Playwright)

# Code Quality
pnpm check                # Run Biome linter/formatter
pnpm check:fix            # Auto-fix linting issues
pnpm type-check           # Run TypeScript type checking
pnpm check:structure      # Enforce the feature file vocabulary and no feature cycles
pnpm check:classes        # Fail on Tailwind class names built from parts
pnpm check:cascades       # Fail on User cascade relations the deletion code does not account for
pnpm check:locales        # Validate translations against their English source

# Utilities
pnpm cn:build             # Write the cn merge tables (packages/ui/cn-build.mjs); next dev, next build, type-check and test:unit run it for you
pnpm i18n:scan            # Scan for translation keys
pnpm --filter @rallly/web i18n:sync   # Push changed English defaults into app.json (no root script)
pnpm sherif               # Check package dependencies
pnpm screenshots          # Capture marketing screenshots (packages/screenshots)
pnpm release              # Cut a release (scripts/create-release.sh)
pnpm proxy:start          # Start the portless .localhost proxy (auto-starts with dev scripts)
```

## Architecture

### Monorepo Structure
- `apps/web/` - Main Next.js application
- `apps/landing/` - Marketing/landing page
- `apps/docs/` - Documentation site
- `packages/` - Shared packages:
  - `database/` - Prisma schema and client
  - `ui/` - Shared UI components
  - `emails/` - Email templates
  - `posthog/` - Analytics client
  - `billing/` - Stripe integration
  - `utils/` - Shared utilities
  - `languages/` - Supported locale list
  - `logger/` - Shared logger
  - `screenshots/` - Playwright capture scripts for marketing screenshots
  - `test-helpers/` - Shared test fixtures
  - `tailwind-config/`, `tsconfig/` - Shared config

### Key Features & Structure
- **Polls**: Core scheduling functionality in `apps/web/src/features/poll/`
- **Spaces**: Workspace/team organization in `apps/web/src/features/space/`
- **Authentication**: Better-Auth config in `apps/web/src/lib/auth.ts`, domain logic in `apps/web/src/features/auth/`
- **tRPC API**: Routers in `apps/web/src/trpc/routers/`
- **Feature Flags**: Quick create and other toggles in `apps/web/src/lib/feature-flags/`

### Database
- PostgreSQL with Prisma ORM
- Multi-model schema split across files in `packages/database/prisma/models/`
- Rate limiting uses Upstash Redis over REST (`lib/kv.ts`, `lib/rate-limit/`), configured by `KV_REST_API_URL` and `KV_REST_API_TOKEN`. There is no other Redis path; when the vars are absent rate limiting is off

### Authentication & Authorization
- Better-Auth with multiple providers (Google, Microsoft, OIDC, email OTP, guest)
- CASL-based permissions system for spaces and polls
- User roles: admin, member with tier-based abilities (free/pro)

### Deployment Modes
- **Cloud Hosted**: Full SaaS with Stripe billing on Vercel
- **Self Hosted**: Docker-based deployment without billing features
- Environment variable `NEXT_PUBLIC_SELF_HOSTED=true` toggles features
- **Every cloud vs self-hosted behavior difference lives in one of two files, one line per field with the reason on the line, so the files are the inventory:**
  - **Capabilities** ("can this instance do X?") — `lib/feature-flags/config.ts` (`featureFlagConfig`, `isFeatureEnabled` server-side, `useFeatureFlag` client-side). Behavior forks key on a capability such as `billing`, never on `isSelfHosted` directly; "no billing ⇒ every paid feature is on" is derived once in `features/billing/utils.ts` (`resolveSpaceTier`).
  - **Policies** ("what does this instance's org decide for its spaces?") — `features/instance-policy/` (`deriveInstancePolicy` in `utils.ts` is the inventory; `getInstancePolicy` from `data.ts` for server code, `loadInstancePolicy` from `loaders.ts` for pages, `useInstancePolicy` from `client.tsx`). When the organization layer lands this becomes the org's policy with the same field names.
  - `isSelfHosted` is for infrastructure wiring (Stripe webhook, licensing routes, updates route, storage). A few legacy product forks still key on it directly (control panel footer links, API access, the guest poll upsell, the admin setup page, the license limit warning); they shrink toward zero and are never a precedent. `components/environment.tsx` (`IfSelfHosted`/`IfCloudHosted`) belongs to that legacy set, not to the sanctioned API. A new `isSelfHosted` product fork is a review blocker: add a capability or policy field instead.

## Testing

### Integration Tests (Playwright)
- Located in `apps/web/tests/`
- Use `pnpm test:integration` to run
- Test utilities in `apps/web/tests/test-utils.ts`
- Mailpit integration for email testing

### Unit Tests (Vitest)
- Use `pnpm test:unit` to run
- Test files co-located with source code

## Git Commits
Always use gitmoji prefixes in commit messages. Follow the gitmoji convention (https://gitmoji.dev) for the type of change (e.g. `📝` docs, `♻️` refactor, `🐛` fix, `✨` feature).

## Code Standards

### Styling
- TailwindCSS with custom design system
- Use `cn()` from `@rallly/ui` to compose classes. Its merge tables are generated (not committed) from the classes in `apps/web/src`, `apps/landing/src` and `packages/ui/src` and from the `@theme` in `packages/tailwind-config/shared-styles.css`. In `next dev`, a class from a group no source used before passes through unmerged until the tables are rebuilt; an edit in the app folder rebuilds them, an edit in another folder needs a restart
- **Never build a class name from parts** (`gap-${size}`, `"p-" + size`, `w-[${x}px]`). Tailwind and `cn` read the source as text, so a token assembled at runtime gets no CSS and no merge rules. Use a lookup table or `cva` variants whose values are complete class names, and an inline `style` or CSS variable for a dynamic value. Never use a safelist instead. Interpolating complete class names (`flex ${active ? "bg-muted" : ""}`) is fine. `pnpm check:classes` (`scripts/check-class-names.mjs`) enforces the rule in CI
- Biome for code formatting (indent: 2 spaces, double quotes)
- Custom UI components in `packages/ui/src/` (shadcn-ui components go here)

### UI Copy
- **Sentence case** for all UI copy: capitalize the first word and proper nouns only. Applies to buttons, dialog titles, page and section headings, setting row titles, empty states, form labels, menu items and toast titles.
- Exceptions — the test is **"does the string name a thing?"**, not "is it a heading?":
  - Proper nouns and brands: "Google Calendar", "Microsoft Calendar"
  - Initialisms stay uppercase, the rest lowercases: "API keys", "Download ICS file"
  - Product feature names: "Event Types", "Quick Create", "Control Panel"
  - Sample/placeholder data standing in for user content: "Jessie Smith", "My Team"
- **Headings and dialog titles are not exempt.** Title Case has no single agreed rule (Chicago, AP and APA disagree), so it cannot be applied consistently; it degrades screen reader pronunciation and removes word-shape cues used by readers with dyslexia and low vision; and the same string often serves as both a button label and a dialog title, so a position-based rule would force two strings for one concept.
- **Descriptions are optional, and the default is none.** Add one only when it tells the user something the title and the controls do not: a consequence, a limit, a requirement, or the meaning of an unfamiliar term. If removing it loses nothing, remove it. Do not add one because the component has a slot for it or the neighbouring sections have one. The same goes for list rows: a "Google Calendar" row does not need "Gmail and Google Workspace accounts".
- **Describe the purpose, not the current behavior.** Copy for a feature, page, section or upsell must stay true when the feature gains a capability. Do not list what the feature does today or walk through its mechanics; name what it is for, in one short phrase.
  - "Calendars": "Manage your calendar connections". Not "Add the polls you finalize to your calendar and check it for conflicts"
  - "Webhooks": "Send events to your own server". Not "Send events to your own server with signed, retried deliveries"
  - Test: would shipping the next obvious improvement make this sentence wrong or incomplete? If so, it is too literal.
- **Be literal where the user acts on the detail.** Destructive confirmations, permissions, errors, limits, billing, and settings whose effect is not clear from the label say exactly what happens. Example: "Participants won't be able to add or change their responses. You can reopen the poll at any time." State the problem and the way out, without listing every feature it affects.
- **Changing `defaults` alone is not enough.** `pnpm i18n:scan` will not overwrite an existing key's value — the UI keeps rendering the old copy. Run `pnpm --filter @rallly/web i18n:sync` (`--sync-primary`; there is no root script) to push changed English values through. Never run `--sync-all`; it clears other locales' translations.

### Password Managers
An input that collects something other than the user's own credentials or contact details (someone else's email, a confirmation phrase, a display name) spreads `passwordManagerIgnoreProps` from `@rallly/ui`. `autocomplete="off"` is ignored by every manager; the constant carries each vendor's own opt-out attribute. Never write `data-1p-ignore` or its siblings inline.

### Permission-Gated UI
Choose the presentation by **why the user lacks the capability**, never ad hoc per surface:
- **Role or ownership** (another member could act; the user has no self-serve path) → **hide** the control, nav item, or tile — including inline controls and destructive menu items (per-row: omit inapplicable items; omit the menu when empty). If a whole page exists for the capability, show a read-only view of the current values (general settings pattern) or a denied state naming who can act (billing settings pattern). Deep links get the denied state, never a silent 404.
- **Plan** (the space gains it by paying) → keep the control **enabled with a `ProBadge`**; the click opens the pay wall via `showPayWall`. Never hide or plain-disable a plan-gated control. Turning a Pro setting off is always allowed. Upsells stay visible to all members; the pay wall routes non-owners to ask the space owner to upgrade.
- **Quota** (a paid limit is used up: seat limit reached) → paying resolves it, so it is a plan gate, not temporary state: keep the control **enabled**; the click opens the flow, which replaces the form with the reason and the way out (owner: link to buy more; non-owner: ask the owner; self-hosted: upgrade the license). Never show a form that cannot be submitted. Reference: the add member dialog on the members page.
- **Temporary state** (poll already scheduled, action in flight; resolves without paying) → **disabled with the reason discoverable in place** (adjacent alert or tooltip).
- **Environment/config** (self-hosted, feature flag) → hide client-side, `notFound()` server-side.
- **Composite gates: role wins.** A member of a free space sees neither a disabled control nor a pay wall trigger.
- **Never enabled-but-broken.** Any affordance whose action can fail server-side authorization must be gated client-side by the same ability the server checks.

### Effect
- **Version**: `effect@4.2.1`, pinned exact, `apps/web` only. Upgrades are deliberate PRs; never widen the range. No vendored copy of the Effect repo: the npm package ships `src/`, `AGENTS.md` and `ai-docs/`. Before writing Effect code, read `apps/web/node_modules/effect/AGENTS.md` and the `ai-docs/` example it points at; the v4 API differs from v3 and from most online material.
- **Mutations are Effect-only**: every value export of a `features/**/mutations.ts` is an `Effect.fn("<feature>.<exportName>")` with its requirements and typed errors visible in the type, or a `Data.TaggedError` class. `pnpm check:structure` enforces it. The exceptions are on `PROMISE_MUTATION_ALLOWLIST` in `scripts/check-feature-structure.mjs`, one entry per export with its reason. A helper that runs inside its caller's transaction is not an exception: it is an Effect that requires `Transaction` (`recordPollActivities`, `queueEmails`). A new entry needs a reason a reviewer accepts, never "not converted yet".
- **Boundary rule**: `data.ts` stays Promise based and is lifted with `fromPrisma` from `lib/effect/db.ts`, which fails with `DatabaseError`. A read that must see the open transaction takes its client as a parameter. The one `ManagedRuntime` lives in `lib/effect/runtime.ts` and carries the live `Database`. It is built from infrastructure layers only, so `lib` never imports a feature; feature layers are provided at the call site with `Effect.provide(<Service>.layer)`.
- **Database client and transactions**: a mutation runs a query with `query((db) => db.poll.update(...))` from `lib/effect/db.ts`, never with the `prisma` import. `query` takes its client from the `Database` service. `fromPrisma` lifts a `data.ts` read. Open a transaction with `transaction(effect, options)` or `batch((db) => [...])` only, never `$transaction`. Inside it, run every query with `txQuery((tx) => tx.poll.update(...))`. `query` would use the same client there, but only `txQuery` stops compiling when the code moves out of the transaction. A `data.ts` read that must see the open transaction takes its client from `txQuery`: `txQuery((tx) => countOpenPolls({ db: tx, ... }))`.
  - An Effect that takes a lock or must commit with its caller's writes uses `txQuery`, which requires `Transaction`, so it does not compile outside `transaction`. An Effect that is also correct on its own uses `query`, which requires `Database`, and joins when its caller has a transaction open.
  - A typed error rolls back and stays in the error channel. To refuse inside a transaction, fail with a `Data.TaggedError` and fold it outside.
  - A nested `transaction` joins the open one: its options are ignored and there is no savepoint, so do not catch a nested failure and carry on.
  - `batch` runs queries that do not need each other's results as Prisma's array transaction. It has the same 5 second timeout as `transaction` and rolls back a slower run, so keep each query fast: a foreign key without an index makes every delete of the row it points to scan the whole table. Use `transaction` when a later query depends on an earlier one.
  - Call `after()` hooks (`scheduleWebhookDispatch`, `scheduleQueuedEmailDelivery`) once `transaction` returns, and keep third-party calls out of it. Reference: `features/poll/schedule/mutations.ts`.
- **Running an Effect from Promise code**: always `runEffect` from `lib/effect/run.ts`, whatever the caller: server actions, route handlers (`api/v1`, `api/integrations`, `api/stripe`, `api/licensing`, `api/unsubscribe`, `house-keeping`), `emails/queue.ts`, tRPC routers, `lib/auth.ts`, and a Promise callback inside a mutation (`after()`). It accepts only `Effect<A, AppError | DatabaseError, Database>`, so the caller provides every feature layer (the runtime provides `Database`) and folds every domain tagged error with `Effect.catchTags`; a domain error left unmapped is a compile error. It rejects with an `AppError` as itself and a `DatabaseError` as its driver error, so `handleServerError`, the `api/v1` error mapping and Sentry grouping see the error itself. Never call `runtime.runPromise` for this: it rejects with the tagged error and the `DatabaseError` wrapper. A direct run is allowed only with a comment giving the reason: the caller deliberately inspects the raw `Exit` or tagged error.
- **Effects calling Effects**: a mutation Effect that needs another one `yield*`s it directly; it never goes through `runEffect` or the runtime. Its requirements and errors then show up in the outer signature, and layers are provided once, at the outermost boundary that runs it.
- **Actions**: authentication and gating stay in the action; the action then provides feature layers and folds domain errors for `runEffect`: into a return value when it is an outcome the client renders (a limit reached), or into an `AppError` when it goes to the safe-action error handler (target not found, forbidden). Route handlers do the same with whatever their response mapping expects. Mutations never construct `AppError`: the wire mapping belongs to the caller. Reference shape: `features/webhook/actions.ts`.
- **Vocabulary mapping**: no new feature file names. A `Context.Service` with its `static layer` lives in `service.ts`; a `Context.Reference` for configuration lives next to the service that reads it; a tagged error lives next to the code that produces it. Errors are `Data.TaggedError` by default; `Schema.TaggedError` only when the error is decoded from or encoded to a wire (RPC, `HttpApi`), because it pulls the whole `Schema` module into every chunk that imports the error. Reference shape: `features/webhook/service.ts` (`WebhookSender`, `WebhookSendError`, `AllowPrivateTargets`) and `features/webhook/mutations.ts` (`deliverWebhooks`).
- **External services are Effect services**: a new `service.ts` that calls a third party (an OAuth provider, a calendar, a payment API) exports a `Context.Service` with its `static layer` and typed errors. Its consumers depend on the service, not on a Promise function, so the dependency and its failures show in their types and a test provides a stub layer. A service that needs another one takes it when its layer is built: `layerNoDeps` for tests, `layer` with the live dependencies provided. A vendor SDK can stay in a plain class or function behind the service. Put a slow step and the request that follows it in separate Effects: a timeout does not stop a Promise that has started. Promise-based services (`conferencing`, `moderation`, `licensing`, `instance-settings`) are legacy, never a precedent: convert one when you rework it. Pure helpers and `data.ts` reads are not services. Reference: `features/credentials/google/service.ts` (`GoogleAuth`) and `features/calendars/service.ts` (`CalendarProvider`).
- **Errors as data stay data**: typed errors are for control flow inside a mutation. An outcome the database persists (a delivery attempt's `{ ok, status, error }`) is folded back into a value with a trailing `Effect.catchTags` on the `Effect.fn`, so the mutation's error channel says exactly what can escape. A `never` error channel on a function that must not strand a row is the point: the compiler, not review, holds the convention.
- **Third-party calls that are not outcomes**: a non-Prisma Promise (Stripe, a mailer) whose failure the caller never branches on is lifted with `Effect.tryPromise` into a local tagged error for any internal branching (a Stripe `resource_missing` that triggers a create), then a trailing `Effect.catchTag` on the `Effect.fn` turns what is left into `Effect.die(error.cause)`. `runEffect` rethrows a defect as itself, so the caller's error handler and Sentry see the Stripe error itself, and no caller has to fold an error it can only rethrow. A call that cannot reject (the mailer swallows transport errors) is `Effect.promise`. Reference: `features/billing/nonprofit/mutations.ts`.
- **Testing**: stub layers replace one typed dependency and are allowed (`Effect.provide(Layer.succeed(Service, stub))`, `Effect.provideService(Reference, value)`). This amends the no-mock-heavy-tests rule: a layer replaces one dependency, `vi.mock` replaces the world. Tests never mutate `process.env` to reach a code path a `Context.Reference` already controls.

### State Management
- tRPC with TanStack Query for server state
- React Context for client state (auth, preferences, etc.)
- Form state with react-hook-form + Zod validation

### TypeScript Conventions
- Prefer inline prop types over named interfaces for simple component props
- Example: `function Component({ prop }: { prop: string })` instead of defining a separate interface
- Only create named interfaces when they're reused or complex
- Create separate import statements for types (use `import type`)
- Prefer `React.useState`, `React.useEffect`, etc. over standalone imports (`useState`, `useEffect`)
- Prefer implicit over explicit return types

### Dialog Management
- **IMPORTANT**: Always use the `useDialog` hook from `@rallly/ui/dialog` for managing dialog state instead of manual `useState` for open/close state
- The hook provides `dialog.trigger()`, `dialog.dismiss()`, and `dialog.dialogProps` which should be spread onto the dialog component
- Example usage:
  ```tsx
  const dialog = useDialog();
  
  // Trigger dialog
  <Button onClick={() => dialog.trigger()}>Open</Button>
  
  // Dialog component
  <MyDialog {...dialog.dialogProps} />
  ```

### Component Conventions
- Prefer composable components in the style of shadcn UI over large monolithic components
- Keep component props minimal — pass only the bare minimum information needed
- Add `"use client"` directive to the top of any `.tsx` file that requires client-side JavaScript

### Streaming & Server Data Access
These rules prepare the app for Next.js `cacheComponents` (static shell + streamed dynamic content). Follow them in all new and touched server code:
- Never await runtime data (session, `cookies()`, `headers()`, tRPC prefetches) at the top of a layout or page. Extract the awaits into a private async component rendered under a `<Suspense>` boundary (see the gate pattern in `app/(space)/layout.tsx`) so the shell streams immediately. The one exception is the locale cookie: the root layout awaits `getLocale()` because `<html lang>` and `I18nProvider` need it, and `AppProviders` awaits it to load the `app` translations; so no page is prerendered, and the root layout will need `export const instant = false` once `cacheComponents` is on.
- Pass `params`/`searchParams` promises down into Suspense-wrapped children and await them there, instead of awaiting at the top of the page.
- Don't call argless `dayjs()`, `new Date()`, `Date.now()`, or `Math.random()` during server render outside request-bound components — synchronous IO fails prerendering once `cacheComponents` is enabled. Compute "now" on the client or behind a Suspense boundary after `connection()`.

### Clock-Classified Reads (upcoming/past/relative-to-now)
Reads filtered or grouped by the viewer's present ("upcoming", "past", agenda groupings) have no cacheable answer: the classification depends on the viewer's clock and timezone. All-day events are floating calendar dates (RFC 5545), so classifying them requires the viewer's current calendar date — never drop the timezone from such a query; that silently substitutes UTC as the viewer's zone. The device time zone cookie (written by `TimeZoneMismatchDialog` on every space page) gives the server the viewer's zone, so these reads render on the server like any other:
- **Resolve the zone device-cookie-first** via `getDeviceTimeZone()` from `@/lib/datetime/server`, falling back to the stored `user.timeZone`, then UTC (see `loadViewerTimeZone` in `features/space/loaders.ts`). The session zone override is a poll-viewing aid and must not affect classification; `getDeviceDateTimeConfig` (which honors it) is for display on public pages.
- **Content of a long-lived surface** (events list): server render the list through a loader and mount `RefreshOnFocus` from `@/components/refresh-on-focus`, which calls `router.refresh()` when the tab becomes visible again, so an event that has ended since stops showing as upcoming. Filter and page changes are router navigations inside the page's `useTransition`, which shows the list skeleton while pending (reference: `app/(space)/(dashboard)/events/`).
- **Passing annotation on navigation chrome** (a count badge on a tile): the same server snapshot, without the focus refresh.
- **A surface that still queries on the client** passes `getBrowserTimeZone()`. Never server-prefetch such a query with a zone the client will disagree with (e.g. prefetching with the server's own zone and refetching after hydration); seed `initialData` from the device cookie zone or render a skeleton until the client fetch lands.

### File Organization
- Route handlers follow Next.js App Router conventions
- Always use kebab-case for file names

### Directory Structure (apps/web/src)

**Layering** — import direction is `app → features → components → lib`. Each layer may import from layers to its right, and anything may import `lib`. Nothing outside `app/` imports `@/app/*`. Boundaries are lint-enforced via `noRestrictedImports` in `apps/web/biome.json`; existing violations live on a shrinking migration allowlist there.

- `app/` — routing only. Pages/routes are thin adapters composing `features/*`. A route-private `components/` folder is allowed for exactly one route segment; the moment a second segment needs a component, it moves to the owning feature.
- `features/<domain>/` — the product (see below).
- `components/` — shared, domain-agnostic UI only. Admission test: "could this ship in a different product?" Must not import from `features/` or `app/`. Cross-app reusables graduate to `packages/ui`.
- `lib/` — infrastructure and cross-cutting clients (auth config, cache, datetime, errors, feature flags, rate limiting, storage). Never imports from `features/`, `components/`, or `app/`.

**What is a feature** — a feature owns at least one of: a database entity, an external integration, or server-side lifecycle logic. UI-only folders are NOT features — they belong in `components/` or an owning feature's `components/`. Create the folder when the first server logic for a new domain noun appears — never speculatively, never for a component alone. Sub-concerns are subdirectories of their parent feature (e.g. `space/member/`), not sibling features.

**Feature file vocabulary** — closed set, enforced by `pnpm check:structure` (`scripts/check-feature-structure.mjs`; update the script when the set changes). New file names require a team decision. Applies recursively in sub-concern directories:

- `data.ts` — parameterized reads (Prisma queries), must start with `import "server-only"`. Trusts its input: every query takes explicit arguments and carries its tenant scope in the where clause. Never reads the request — no `next/headers`, `next/navigation`, or session state (lint enforced)
- `loaders.ts` — request facing reads: resolve the actor from the session, apply page semantics (redirects to /login and /setup, `InvalidSessionError` on bans), and delegate to `data.ts` with proven scope. Loaders always consume `data.ts`, never the reverse, and never import `@rallly/database` — so query logic cannot fork between the session path and the API path. Server components call loaders; API routes, webhooks and cron call `data.ts` with proven scope from their own gate (API routes are lint banned from `@/features/**/loaders`). Naming note: `session-data.ts` and `queries.ts` were considered and rejected
- `mutations.ts` — writes + cache invalidation, must start with `import "server-only"`. Exports Effects only (see "Effect" under Code Standards). Trusts its input: takes explicit parameters (`userId`, not headers), no session reads, no `headers()`, callable from system contexts (webhooks, cron, moderation). Authorization happens in `actions.ts` (safe-action middleware + CASL against the database). Never call Better-Auth endpoints from a mutation — they resolve the target user from request headers and authorize against the session snapshot; use adapter-level APIs (`authLib.$context` → `internalAdapter`) instead
- `actions.ts` — `"use server"` actions, thin wrappers over mutations, validated via safe-action + `schema.ts`. Owns authentication and authorization (safe-action clients + CASL checks against database state, never against the session snapshot). Exception to the thin-wrapper rule: writes whose target user is defined by the session (self-profile updates) call the Better-Auth endpoint directly in the action — the endpoint refreshes the session snapshot and cookie cache in one step. Rule of thumb: target user from a parameter → mutation via `internalAdapter`; target user from the session → Better-Auth endpoint in the action
- `schema.ts` — Zod schemas (isomorphic, no Prisma imports)
- `types.ts` — domain types
- `ability.ts` — CASL permissions
- `constants.ts`
- `utils.ts` — pure domain helpers, co-located `*.test.ts`
- `client.tsx` — client entry: providers, context, hooks, stores (no separate `hooks.ts` or store files). A hook that only the feature's own components use may live in `components/` as `use-<name>.ts` (`poll/components/use-poll-actions.ts`); a hook another feature or a page consumes lives in `client.tsx`
- `service.ts` — external integration client (an Effect service wrapping a third-party API, see "Effect" under Code Standards), must start with `import "server-only"`
- `components/` — feature UI (no components at feature root)
- `assets/` — static files used by the feature
- NOT allowed: `index.ts` barrels, `helpers.ts`, `queries.ts`, `hooks.ts`, `lib/`, `libs/`

**Read/write symmetry** — the request facing / core split is the same on both sides:

|  | Request facing (session, redirects, auth) | Core (parameterized, trusts input) |
| -- | -- | -- |
| Reads | `loaders.ts` | `data.ts` |
| Writes | `actions.ts` | `mutations.ts` |

**Loader placement** — pages, layouts and route-private components never call `data.ts` directly: every read they consume goes through a loader in `features/<domain>/loaders.ts`, so the session gate that proves scope cannot be forgotten at the call site (lint-enforced: `@/features/**/data` is banned in `app/**`; existing violations sit on a shrinking migration allowlist in `apps/web/biome.json`). A loader bundles the gate and the read: `import "server-only"`, named with a `load*` prefix, wrapped in React `cache()` so every consumer in a request shares one read, resolves the actor via the session gates (`loadUser()`, `loadActiveSpace()` — both trust the session cookie cache; `loadOptionalUser()` is the database-verified read for pages that need DB-fresh user state) and delegates to `data.ts` with proven scope. Reference shape: `features/notifications/loaders.ts` (`loadNotificationPreferences`). **Every export from a `loaders.ts` is named `load*`**, gates included (enforced by `pnpm check:structure`). The bare prefix means the loader applies page semantics: it redirects or throws when the actor is missing. A loader that returns null instead is `loadOptional*` (`loadOptionalActiveSpace`, `loadOptionalUser`, `loadOptionalActor`). No `require*`/`get*` prefixes: that behaviour belongs in the return type, which the Effect migration will make explicit. Route-private `actions.ts` files are the write side, not pages — they keep calling `data.ts`/`mutations.ts` with proven scope from their safe-action gate (loaders' page semantics, redirects, don't belong in actions) and are exempt from the lint ban.

**DAL enforcement** — `@rallly/database` may only be imported from `features/**/data.ts` and `features/**/mutations.ts` (lint-enforced via `noRestrictedImports`; existing violations sit on a shrinking migration allowlist in `apps/web/biome.json`; `loaders.ts` is absent from the allowlist, so database imports are banned there by default). Parameterized reads take their tenant scope as `spaceId: AuthorizedSpaceId` (from `@/features/space/types`); only the session gate (`createSpaceDTO`) and the API key middleware may cast to it. API routes under `app/api/**` (except tRPC and better-auth) must not import `@/features/**/loaders` — they authenticate their own way and pass proven scope to parameterized reads. The inverse holds for pages: `app/**` (outside `app/api/**` and route-private `actions.ts`) must not import `@/features/**/data` — reads reach pages only through loaders. `api/private` handlers own serialization and must parse response bodies through their zod schemas.

**Cross-feature imports** — allowed, public surface only (the vocabulary files above); never reach into another feature's internals. No cycles between features (CI-enforced). For UI, prefer composing multiple features at the page level in `app/` over feature-to-feature component imports.

**`trpc/` is frozen legacy transport** — queries only; routers call `features/*/data.ts`. No new mutations — writes are server actions calling `features/*/mutations.ts`.

### PostHog Event Naming
- Use the `category:object_action` pattern
- Lowercase only, snake_case, present-tense verbs
  - **category** — the context/flow (e.g. `poll_creation`, `account_settings`)
  - **object** — the component/element (e.g. `invite_link`, `manage_button`)
  - **action** — what happened (e.g. `click`, `copy`, `submit`)
- Example: `posthog?.capture("poll_creation:manage_button_click")`

## i18n & Localization

- i18next for internationalization
- Translation files in `public/locales/[lang]/`
- Non-English translations are generated by the Translate workflow (`.github/workflows/translate.yml`, package `packages/translations`) using OpenAI; product terms live in `i18n/glossary.json`
- **Two namespaces in `apps/web`: `app` (the default) and `invite`.** The invite page is the most visited page and its translations are inlined in the HTML, so it gets only `invite`. The rule is one question: **can the component render on `/invite/[urlId]`?** If it can, it uses `invite`, even when it also renders in the app. If it cannot, it uses `app`. There is no `common` namespace: every route loads `invite`, so a shared component works everywhere. The root layout, `error.tsx` and `not-found.tsx` render on the invite page too, so they use `invite`.
  - Name the namespace at each use: `<Trans ns="invite" …>`, `useTranslation("invite")`, `getTranslation("invite")`. `pnpm i18n:scan` reads it from there to choose the file. For `invite`, bind the translator directly (`const { t } = await getTranslation("invite")`): the scan cannot see the namespace of a `getTranslation` inside `Promise.all` and writes its keys to `app`.
  - The root layout loads `invite`. `AppProviders` (`app/components/app-providers.tsx`) adds `app`, and every top-level route segment except `invite` mounts it in its `layout.tsx`. A new top-level segment must do the same. In development, `useTranslation` and the client `Trans` throw when their namespace is not loaded on the route. Both providers get their strings from `loadClientResources` (`i18n/client-resources.ts`), which sends one language: English fills only the keys the locale has not translated.
  - A key may exist in both files when an invite component and an app component use it. Moving a key between namespaces must also move its translations and lock entries in every locale, or the Translate workflow translates it again.
- Use `pnpm i18n:scan` to extract new translation keys
- **IMPORTANT**: When TypeScript errors occur for missing i18n keys, run `pnpm i18n:scan` instead of manually adding keys. This command automatically scans the codebase for `Trans` components and generates the necessary translation entries.
- **English locale files are generated, and their diffs are expected in feature PRs.** `pnpm i18n:scan` writes new keys into `apps/web/public/locales/en/*.json`, `apps/landing/public/locales/en/*.json` and `packages/emails/locales/en/*.json`; a PR that adds a `Trans` or `t()` call ships the matching English entry. Never hand-type an entry into those files — run the scan so the key and default cannot drift from the source.
- **Non-English locale files are written by the Translate workflow.** Never edit them in a feature PR; translations arrive through the rolling "🌐 Update translations" PR. A PR whose only purpose is correcting a translation may edit them: the lockfile in `i18n/lock/` keeps the correction until the English source changes. Never hand-edit `i18n/lock/`. Adding a language is the other exception: the workflow discovers languages by directory, so the PR creates `<locale>/` in each locale root with an empty `{}` file per namespace and adds the language to `languageNames` in `packages/translations/src/prompt.ts` and to the glossary. It leaves `packages/languages` for a follow-up once the translations merge, so the language switcher never offers an untranslated language.
- **Translated blog posts are generated too.** The Translate workflow writes `apps/landing/src/posts/<locale>/<slug>.md` from the English post and locks it in `i18n/lock/posts/`; the same rules as non-English locale files apply. Post categories stay English in frontmatter and are labelled through literal keys in `apps/landing/src/lib/blog-categories.ts`, so a new category needs a key there.
- **Pluralization**: Always use ICU message format for plurals. Example: `{count, plural, =0 {No items} one {1 item} other {# items}}` instead of separate singular/plural translation keys.
- i18n keys are in camelCase and should describe the message (e.g. `"lastUpdated": "Last updated"`)
- If an i18n key is not intended to be reused, prefix it with the component name in camelCase
- In client components, use the `<Trans>` component from `@/i18n/client` with the `defaults` prop:
  ```tsx
  import { Trans } from "@/i18n/client";
  <Trans i18nKey="menu" defaults="Menu" />
  ```
- **Toasts take strings from `t()`, never a `<Trans>` element.** The toaster is mounted in the root layout outside the translation providers, so a `<Trans>` there reads the global i18n instance, which may not hold `app`. `biome-plugins/no-trans-in-toast.grit` enforces it in `pnpm check`.
- When a server component needs `t` or `i18n` itself — for a string outside JSX, or to render `TransWithoutContext` — get them from `getTranslation` in `@/i18n/server` (rendering the client `Trans` instead needs neither; see below):
  ```tsx
  import { Trans } from "react-i18next/TransWithoutContext";
  import { getTranslation } from "@/i18n/server";

  const { t, i18n } = await getTranslation();
  t("menu", { defaultValue: "Menu" });
  <Trans t={t} i18n={i18n} ns="app" i18nKey="menu" defaults="Menu" />;
  ```
  Whenever you use `TransWithoutContext`, pass **both** `t` and `i18n` — omitting `i18n` falls back to the module-global instance, which can carry another request's language under concurrency.
- **Per-request instances are what make this safe.** `apps/web` (`i18n/client.tsx`, `initI18next`) and `packages/emails` (`createEmailI18n`) both build a fresh instance per render via `createInstance()`, so nothing is shared between concurrent requests. Any new i18n entry point must do the same — never `import i18next from "i18next"` (the package default export is a process-wide singleton) and never mutate a shared instance with `changeLanguage()` to serve a request. `apps/landing/src/i18n/` currently violates this and is the one place where passing `i18n` does *not* help, because the `i18n` it hands you **is** the singleton.
- **Where each `Trans` is required**, and where it's a free choice:
  - **Emails** — `TransWithoutContext` only, with `t` and `i18n` from `createEmailI18n(locale)` (`packages/emails/src/i18n.ts`). Emails are sent from server components, where React context is unavailable, and each render builds its own locale-bound instance so a concurrent fan-out can't cross languages. Only a Next build catches a violation.
  - **`app/global-error.tsx`** — neither. It replaces the root layout, which mounts `I18nProvider`, so there is no locale and no `t`. Copy there is hardcoded English.
  - **Everywhere else** — either import is correct. `I18nProvider` is mounted in `app/layout.tsx`, the root layout, so every page (public poll pages included) is inside it. A server component *may* render the `"use client"` `Trans` from `@/i18n/client`: React serializes it as a client reference and the browser renders it against the per-tab instance, so there is no cross-request language bleed and no extra bundle weight (`react-i18next` is already loaded app-wide). Prefer `TransWithoutContext` in server components to keep static copy out of hydration, but don't make an otherwise-static page `async` just to do it — and don't file the client import as a bug.