#!/bin/sh
# Backs up the database and locally stored files once a day, and deletes old backups.
set -u
keep="${BACKUP_KEEP_DAYS:-14}"

backup() {
  day=$(date +%Y-%m-%d_%H%M)
  # Written under another name first, so a half-finished backup never looks complete.
  if mongodump --quiet --uri "$MONGO_URI" --archive="/backups/.db.tmp" --gzip && mv /backups/.db.tmp "/backups/db-$day.gz" &&
    tar -czf /backups/.files.tmp -C /uploads . && mv /backups/.files.tmp "/backups/files-$day.tar.gz"; then
    echo "Backup $day done"
    find /backups -name '*.gz' -mtime "+$keep" -delete
  else
    echo "BACKUP FAILED $day" >&2
    return 1
  fi
}

if [ "${1:-}" = "now" ]; then
  backup
  exit
fi
while true; do
  backup
  sleep 86400
done
