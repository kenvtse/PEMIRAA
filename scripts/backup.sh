#!/usr/bin/env bash
# ==============================================================================
# PEMIRA POLMED 2026 - Database Backup Script (Linux / Bash)
# ==============================================================================
# Usage:
#   chmod +x ./scripts/backup.sh
#   ./scripts/backup.sh
# ==============================================================================

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5432}"
DB_NAME="${DB_NAME:-pemira}"
DB_USER="${DB_USER:-postgres}"
KEEP_DAYS="${KEEP_DAYS:-30}"

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
DUMP_FILE="${BACKUP_DIR}/pemira_${DB_NAME}_${TIMESTAMP}.dump"
ROLES_FILE="${BACKUP_DIR}/pemira_roles_${TIMESTAMP}.sql"
SHA_FILE="${DUMP_FILE}.sha256"

mkdir -p "${BACKUP_DIR}"

echo "=== PEMIRA POLMED 2026 - PENCADANGAN DATABASE (Linux) ==="
echo "[*] Mencadangkan roles/pengguna database dari ${DB_HOST}:${DB_PORT}..."
pg_dumpall -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" --roles-only -f "${ROLES_FILE}" || true

echo "[*] Mencadangkan database ${DB_NAME} dari ${DB_HOST}:${DB_PORT}..."
pg_dump -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -F c -b -v -f "${DUMP_FILE}"

if [ -f "${DUMP_FILE}" ]; then
  FILE_SIZE=$(du -h "${DUMP_FILE}" | cut -f1)
  sha256sum "${DUMP_FILE}" > "${SHA_FILE}"
  echo "[V] Pencadangan BERHASIL!"
  echo "    Berkas Data: ${DUMP_FILE} (${FILE_SIZE})"
  echo "    Berkas Roles: ${ROLES_FILE}"
  echo "    Checksum: $(cat "${SHA_FILE}")"
else
  echo "[X] Gagal membuat berkas cadangan."
  exit 1
fi

# Rotasi cadangan lama
find "${BACKUP_DIR}" -name "pemira_*.dump" -mtime +"${KEEP_DAYS}" -delete
find "${BACKUP_DIR}" -name "pemira_*.dump.sha256" -mtime +"${KEEP_DAYS}" -delete
find "${BACKUP_DIR}" -name "pemira_roles_*.sql" -mtime +"${KEEP_DAYS}" -delete

echo "=== Selesai ==="

