# Threat model

## What this project does and where untrusted input enters

Rallly is a Next.js meeting scheduling app (polls to find a time, scheduled
events, event types, workspaces called spaces). It runs as a multi-tenant SaaS
(rallly.co) and as a self-hosted Docker image (`NEXT_PUBLIC_SELF_HOSTED=true`).
Treat every HTTP request as untrusted. Entry points, all under `apps/web/src`:

- Server actions (`features/**/actions.ts`, safe-action + CASL) and pages under `app/`
- tRPC queries (`app/api/trpc`, routers in `trpc/routers/`)
- Public REST API with API keys (`app/api/v1`, middleware in `app/api/middleware/`)
- Authentication (`app/api/better-auth`, config `lib/auth.ts`): email OTP, password,
  Google, Microsoft, OIDC, guest (anonymous) sessions
- Public poll and event pages reached by link, participant voting and comments
  (`features/poll/participant`, `vote`, `comment`, `invite`)
- File uploads and serving (`app/api/storage`, `app/api/asset-load`)
- OAuth callbacks for calendar and conferencing integrations (`app/api/integrations`)
- Outgoing webhooks to user-supplied URLs (`features/webhook`)
- Stripe webhook (`app/api/stripe/webhook`), cron routes (`app/api/house-keeping`,
  bearer `CRON_SECRET`), unsubscribe links (`app/api/unsubscribe/[token]`)
- Emails rendered with user-controlled content (`packages/emails`)

Actors, least to most trusted: anonymous visitor; guest (anonymous session);
poll participant holding a link or participant token; signed-in user; space
member; space admin/owner; instance admin (self-hosted control panel).

## Components that matter most / least

Most important:
- Authorization between tenants: a user or API key reading or writing another
  space's polls, events, members, billing or settings. Space scope is proven
  before the ID is branded `AuthorizedSpaceId`: on the session path by the
  membership lookup that feeds `createSpaceDTO`; on the API path by the API key
  middleware verifying the key's hash and taking the space from that key's
  record. The brand itself is only a type cast, so any path that casts, or
  builds a space DTO, without one of those proofs, or reaches a
  `data.ts`/`mutations.ts` call with an unproven scope, matters.
- Poll access: editing or deleting another participant's vote or comment,
  reaching the admin view of a poll you do not own, seeing participant details
  the poll hides (`hideParticipants`, `hideScores`, participant visibility).
- Authentication and session handling: account takeover, OTP bypass, guest to
  user migration merging data into the wrong account, linking an OAuth identity
  to someone else's account.
- SSRF via webhooks or integrations (private targets must be refused unless
  `AllowPrivateTargets` is set), stored XSS in poll titles/descriptions/comments/
  branding, injection into emails or ICS files, path traversal in storage keys.
- Leaking secrets: OAuth refresh tokens, API keys, session secrets.

Less important / out of scope:
- `apps/landing`, `apps/docs`, `packages/screenshots`, `packages/translations`,
  `scripts/`, test code and fixtures under `apps/web/tests`.
- Anything that needs a misconfigured self-hosted deployment (weak
  `SECRET_PASSWORD`, exposed database, missing `CRON_SECRET`).
- Third-party services (Stripe, PostHog, Sentry, the hosting provider).

## How to exercise it

The image has Postgres 18, the Prisma client, a production test build of the
web app and Chromium. From `/src`:

- Start the database: `/src/.oss-scanner/start-db.sh` (migrations are applied at build)
- Seed data: `pnpm db:seed`
- Unit tests (Vitest, co-located `*.test.ts`): `pnpm test:unit`
- Run the app: `pnpm --filter @rallly/web start` (http://localhost:3000)
- Integration tests (Playwright, `apps/web/tests`): `pnpm --filter @rallly/web test:integration`.
  Tests that read email need Mailpit, which is not in the image; expect those to fail.
- Redis/rate limiting is off when `KV_REST_API_URL` is unset; S3 storage is not configured.

## How you rate severity

- Critical: unauthenticated or guest account takeover; read or write access to
  any other tenant's data at scale; RCE; leaking OAuth tokens or API keys.
- High: cross-tenant read or write of a specific space's or user's data with a
  realistic precondition; stored XSS that runs for other users in the app origin;
  SSRF reaching internal services; privilege escalation from member to admin/owner
  or from participant to poll admin.
- Medium: modifying another participant's vote or comment on a poll you can
  see; disclosing data a poll is configured to hide; open redirect usable in an
  auth flow; plan/quota bypass that grants paid features without paying.
- Low: information disclosure of non-sensitive metadata; issues needing an
  unlikely user interaction.
- Not reportable: everything listed under "Out of Scope" in `SECURITY.md`,
  including denial of service, user/email enumeration, missing security headers
  without an exploit, self-XSS and rate limiting on non-sensitive endpoints.

## Anything to leave alone

- Possession of a poll's link is its access control for viewing and voting by
  design. Do not report that anyone with the link can view or vote.
- Guests (anonymous sessions) can create polls by design.
- The instance admin of a self-hosted deployment is fully trusted.
