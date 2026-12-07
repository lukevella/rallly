#!/bin/sh
# Starts the local Postgres 18 cluster (localhost:5450) used by .oss-scanner/Dockerfile.
# Idempotent: creates the cluster on first run, then (re)starts it.
set -e
PGBIN=/usr/lib/postgresql/18/bin
PGDATA=/var/lib/postgresql/oss-scanner
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  install -d -o postgres -g postgres "$PGDATA"
  su postgres -c "$PGBIN/initdb -D $PGDATA -U postgres --auth=trust" >/dev/null
fi
install -d -o postgres -g postgres /var/run/postgresql
su postgres -c "$PGBIN/pg_ctl -D $PGDATA -l $PGDATA/server.log -w status" >/dev/null 2>&1 \
  || su postgres -c "$PGBIN/pg_ctl -D $PGDATA -l $PGDATA/server.log -o '-c listen_addresses=localhost -c port=5450' -w start"
psql -h localhost -p 5450 -U postgres -tc "ALTER USER postgres PASSWORD 'postgres'" >/dev/null
psql -h localhost -p 5450 -U postgres -tc "SELECT 1 FROM pg_database WHERE datname='rallly'" | grep -q 1 \
  || psql -h localhost -p 5450 -U postgres -c "CREATE DATABASE rallly" >/dev/null
