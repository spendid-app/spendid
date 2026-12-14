#!/bin/sh
# shellcheck shell=dash
# Backup service of spendid: backs up the database and the media folder every day at BACKUP_TIME, into a folder of
# BACKUP_DIR named after the date, then removes the backups older than BACKUP_RETENTION_DAYS.
#
# Runs in the spendid image (default variant, which has a shell) for SQLite, in the postgres image for PostgreSQL:
# both have dash as sh (with local), GNU date, tar and find, and the script installs nothing.
#
#   backup.sh schedule   runs a backup every day at BACKUP_TIME, until stopped
#   backup.sh once       runs one backup now, and exits with 1 if it failed
#   backup.sh health     exits with 1 if the last scheduled backup failed (health check of the service)
#
# A backup is written into a hidden folder, then renamed: a folder with a date for a name is always complete. A failed
# backup is removed, logged on the standard error and turns the service unhealthy; older backups are only removed after
# a backup succeeds. Every file is readable by its owner only.
set -eu
umask 077

BACKUP_DIR="/backups"
BACKUP_TIME="${BACKUP_TIME:-03:30}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
DEFAULT_STORAGE_DIR="/data/media"
STORAGE_DIR_RECORD="/data/storage-dir"
SQLITE_BACKUP_COMMAND="/app/packages/server/src/backup-sqlite.ts"
FAILURE_FILE="/tmp/spendid-backup-failed"
PARTIAL_PREFIX=".partial-"
MINUTES_PER_DAY=1440

log() {
  printf '%s %s\n' "$(date -Iseconds)" "$*"
}

log_error() {
  log "$*" >&2
}

fail_configuration() {
  log_error "$*"
  exit 1
}

check_configuration() {
  case "$BACKUP_TIME" in
    [0-1][0-9]:[0-5][0-9] | 2[0-3]:[0-5][0-9]) ;;
    *) fail_configuration "BACKUP_TIME must be a time of day such as 03:30, not ${BACKUP_TIME}." ;;
  esac

  case "$BACKUP_RETENTION_DAYS" in
    '' | *[!0-9]* | 0*) fail_configuration "BACKUP_RETENTION_DAYS must be a whole number of days of at least 1." ;;
  esac

  if [ ! -d "$BACKUP_DIR" ] || [ ! -w "$BACKUP_DIR" ]; then
    fail_configuration "The backup folder ${BACKUP_DIR} is missing or cannot be written."
  fi
}

database_url() {
  if [ -n "${DATABASE_URL_FILE:-}" ]; then
    cat "$DATABASE_URL_FILE"
  else
    printf '%s' "${DATABASE_URL:-}"
  fi
}

back_up_database() {
  local target="$1"
  local url
  url="$(database_url)" || return 1

  case "$url" in
    sqlite:*)
      bun "$SQLITE_BACKUP_COMMAND" "${target}/spendid.db"
      ;;
    postgres:* | postgresql:*)
      pg_dump --format=custom --file="${target}/spendid.dump" --dbname="$url"
      ;;
    *)
      log_error "DATABASE_URL or DATABASE_URL_FILE must give a sqlite:, postgres: or postgresql: URL."
      return 1
      ;;
  esac
}

# GNU tar exits with 1 when a file changed or went away while it was read, as a photo that the server removes: the
# archive is still complete for every other file. Only a higher code is a failure.
archive_folder() {
  local parent="$1"
  local name="$2"
  local archive="$3"
  local status=0
  tar -C "$parent" -cf "$archive" "$name" || status=$?

  if [ "$status" -gt 1 ]; then
    return 1
  fi
}

# The server records its media folder at each start, so that this service needs none of its settings. Without a photo
# yet, the default folder may not exist: the archive then holds an empty media folder, so that a restore gives the same
# layout. Any other missing folder, or one outside the volume of the record, is not the media of the server.
back_up_media() {
  local archive="${1}/media.tar"
  local data_dir
  local storage_dir
  local empty
  local status

  if [ ! -r "$STORAGE_DIR_RECORD" ]; then
    log_error "The server has not recorded its media folder in ${STORAGE_DIR_RECORD}: start it first."
    return 1
  fi

  storage_dir="$(cat "$STORAGE_DIR_RECORD")" || return 1
  data_dir="$(dirname "$STORAGE_DIR_RECORD")"

  case "$storage_dir" in
    "$data_dir"/*) ;;
    *)
      log_error "The media folder ${storage_dir} is outside of ${data_dir}, so this service cannot archive it."
      return 1
      ;;
  esac

  if [ -d "$storage_dir" ]; then
    archive_folder "$(dirname "$storage_dir")" "$(basename "$storage_dir")" "$archive"
  elif [ "$storage_dir" != "$DEFAULT_STORAGE_DIR" ]; then
    log_error "The media folder ${storage_dir} does not exist."
    return 1
  else
    empty="$(mktemp -d)" || return 1
    mkdir "${empty}/$(basename "$storage_dir")"
    status=0
    archive_folder "$empty" "$(basename "$storage_dir")" "$archive" || status=$?
    rm -rf "$empty"
    return "$status"
  fi
}

remove_expired_backups() {
  find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '[0-9]*-[0-9]*' \
    -mmin "+$((BACKUP_RETENTION_DAYS * MINUTES_PER_DAY))" -print -exec rm -rf {} + |
    while read -r removed; do
      log "The backup ${removed} is older than ${BACKUP_RETENTION_DAYS} days and is removed."
    done
}

# The steps are chained with && and ||, since set -e does not apply inside a function called in a condition.
run_backup() {
  local name
  local partial
  name="$(date +%Y%m%d-%H%M%S)"
  partial="${BACKUP_DIR}/${PARTIAL_PREFIX}${name}"

  rm -rf "${BACKUP_DIR:?}/${PARTIAL_PREFIX}"*
  log "The backup ${name} starts."

  if mkdir "$partial" && back_up_database "$partial" && back_up_media "$partial" &&
    mv "$partial" "${BACKUP_DIR}/${name}"; then
    rm -f "$FAILURE_FILE"
    log "The backup ${name} is complete: ${BACKUP_DIR}/${name}."
    remove_expired_backups

    return 0
  fi

  rm -rf "$partial"
  log "The backup ${name} failed." >"$FAILURE_FILE"
  log_error "The backup ${name} failed; the older backups are kept."

  return 1
}

seconds_until_next_run() {
  local now
  local next
  now="$(date +%s)"
  next="$(date -d "today ${BACKUP_TIME}" +%s)"

  if [ "$next" -le "$now" ]; then
    next="$(date -d "tomorrow ${BACKUP_TIME}" +%s)"
  fi

  echo "$((next - now))"
}

# sleep runs in the background, so that a stop of the container interrupts it at once.
schedule() {
  trap 'exit 0' TERM INT
  log "Backups run every day at ${BACKUP_TIME} (${TZ:-UTC}), kept ${BACKUP_RETENTION_DAYS} days."

  while true; do
    sleep "$(seconds_until_next_run)" &
    wait $!
    run_backup || true
  done
}

case "${1:-}" in
  schedule)
    check_configuration
    schedule
    ;;
  once)
    check_configuration
    run_backup
    ;;
  health)
    test ! -e "$FAILURE_FILE"
    ;;
  *)
    fail_configuration "Give one of schedule, once or health."
    ;;
esac
