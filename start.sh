#!/usr/bin/env bash
# Container entrypoint: apply Prisma migrations, then run the API (:4000,
# internal) and the Next.js web app ($PORT, public; proxies /api/* to the API).
#
# Migrations retry in the background instead of blocking boot: if the
# database is briefly unreachable at start, the servers still come up
# (/api/health answers, /api/health/ready reports the DB as down) and the
# schema lands as soon as Postgres accepts connections.
#
# This script is PID 1, so the platform's stop signal arrives here and nowhere
# else. It exits non-zero, for the platform to restart it, when either server
# dies or the migrations give up: new code must not go on serving an old schema.
#
# The programs are started directly rather than through npx, which would sit
# between them and the signals and wants a cache directory it can write to.

APP_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATION_ATTEMPTS="${MIGRATION_ATTEMPTS:-60}"
MIGRATION_RETRY_SECONDS="${MIGRATION_RETRY_SECONDS:-10}"
# How long one program may take to finish what it is doing before it is killed.
DRAIN_SECONDS="${DRAIN_SECONDS:-12}"

run_migrations() {
  # A signal ends the waiting, never a migration that is already running.
  trap 'exit 0' TERM
  local attempt=1
  until (cd "$APP_ROOT/packages/db" && exec node_modules/.bin/prisma migrate deploy); do
    if [ "$attempt" -ge "$MIGRATION_ATTEMPTS" ]; then
      echo "[start] migrations still failing after $attempt attempts; giving up" >&2
      return 1
    fi
    echo "[start] migrate attempt $attempt failed; retrying in ${MIGRATION_RETRY_SECONDS}s" >&2
    attempt=$((attempt + 1))
    sleep "$MIGRATION_RETRY_SECONDS" &
    wait $!
  done
  echo "[start] migrations applied"
}

# Asks one program to finish, and waits until it has. Polling, because a second
# signal would cut a plain `wait` short.
stop_program() {
  local pid=$1 deadline=$((SECONDS + DRAIN_SECONDS))
  kill -TERM "$pid" 2>/dev/null
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "[start] process $pid did not stop in time; killing it" >&2
      kill -KILL "$pid" 2>/dev/null
      return
    fi
    sleep 0.1
  done
}

# The web server goes first: a page it is still rendering needs the API. A
# migration cut off halfway is recorded as failed and blocks every later one.
stop_all() {
  stop_program "$web"
  stop_program "$api"
  stop_program "$migrations"
}

stopping=''
trap 'stopping=1' TERM INT

run_migrations &
migrations=$!
(cd "$APP_ROOT/apps/api" && exec node dist/main.js) &
api=$!
(cd "$APP_ROOT/apps/web" && exec node node_modules/next/dist/bin/next start -H 0.0.0.0 -p "${PORT:-3000}") &
web=$!

watched=("$migrations" "$api" "$web")
while [ -z "$stopping" ]; do
  ended=''
  wait -n -p ended "${watched[@]}"
  code=$?
  [ -n "$stopping" ] && break
  if [ "$ended" = "$migrations" ] && [ "$code" -eq 0 ]; then
    watched=("$api" "$web")
    continue
  fi
  case "$ended" in
    "$migrations") echo "[start] stopping: the database schema is not up to date" >&2 ;;
    "$api") echo "[start] stopping: the API exited with code $code" >&2 ;;
    *) echo "[start] stopping: the web server exited with code $code" >&2 ;;
  esac
  stop_all
  exit 1
done

echo "[start] stop signal received; finishing open requests"
stop_all
echo "[start] stopped"
exit 0
