# Build image for Anthropic's OSS Scanner (https://github.com/anthropics/oss-scanner).
# The scanner builds this with the repository root as the build context, then
# removes network access. Everything the app, its tests and a reproducer need
# (dependencies, Prisma client, Chromium, Postgres) must be installed here.
FROM node:24-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    NEXT_TELEMETRY_DISABLED=1 \
    CI=true \
    PNPM_HOME=/pnpm \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV PATH="$PNPM_HOME:$PATH"

# Postgres 18 from PGDG, to match docker-compose.dev.yml and CI.
RUN install -d /usr/share/postgresql-common/pgdg \
  && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(. /etc/os-release && echo "$VERSION_CODENAME")-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends postgresql-18 \
  && rm -rf /var/lib/apt/lists/*

# scanner contract: the checkout lives inside the image, at /src
COPY . /src
WORKDIR /src

# pnpm version comes from package.json "packageManager"; fetch it now, while online.
RUN corepack enable && corepack install

RUN pnpm install --frozen-lockfile \
  && pnpm db:generate

# Chromium for the Playwright integration suite (apps/web/tests).
RUN pnpm --filter @rallly/web exec playwright install --with-deps chromium

# Postgres listens on 5450, the port the committed apps/web/.env.test (read by
# Playwright) and the env samples already use.
# Local env for running the app offline. Written
# here because .dockerignore keeps every .env* file (samples included) out of
# the build context. SMTP points at nothing: email sends fail, the app runs.
RUN printf '%s\n' \
      'DATABASE_URL=postgresql://postgres:postgres@localhost:5450/rallly' \
      'SECRET_PASSWORD=0123456789abcdef0123456789abcdef' \
      'NEXT_PUBLIC_BASE_URL=http://localhost:3000' \
      'SUPPORT_EMAIL=support@example.com' \
      'SMTP_HOST=localhost' \
      'SMTP_PORT=1025' \
      'SMTP_SECURE=false' \
      > apps/web/.env \
  && printf '%s\n' 'DATABASE_URL=postgresql://postgres:postgres@localhost:5450/rallly' \
      > packages/database/.env

# Production-mode test build of the web app, as CI's integration job does.
RUN SKIP_ENV_VALIDATION=1 pnpm turbo build:test --filter=@rallly/web

# Database with all migrations applied. Start it later with: /src/.oss-scanner/start-db.sh
# Stop cleanly so no postmaster.pid is left in the image.
RUN /src/.oss-scanner/start-db.sh && pnpm db:deploy \
  && su postgres -c "/usr/lib/postgresql/18/bin/pg_ctl -D /var/lib/postgresql/oss-scanner -m fast -w stop"

# Cheap tests to prove the image works; failures must not abort the build.
# --continue: one failing package must not hide the rest (a chmod-based
# translations test fails when run as root).
RUN pnpm turbo test:unit --continue || echo "WARNING: unit tests reported failures"
