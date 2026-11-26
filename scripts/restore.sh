#!/usr/bin/env bash
# ==============================================================================
# PEMIRA POLMED 2026 - Database Restore Script (Linux / Bash)
# ==============================================================================
# Usage:
#   chmod +x ./scripts/restore.sh
#   ./scripts/restore.sh ./backups/pemira_pemira_20261110_120000.dump pemira_staging
# ==============================================================================

set -euo pipefail

DUMP_FILE="${1:-}"
TARGET_DB="${2:-pemira_staging}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5432}"
DB_USER="${DB_USER:-postgres}"

if [ -z "${DUMP_FILE}" ] || [ ! -f "${DUMP_FILE}" ]; then
  echo "[X] Penggunaan: $0 <path_to_dump_file> [target_db]"
  exit 1
fi

echo "=== PEMIRA POLMED 2026 - PEMULIHAN DATABASE (Linux) ==="

# Proteksi penimpaan database utama
if [ "${TARGET_DB}" = "pemira" ]; then
  echo "[!] PERINGATAN: Anda akan memulihkan langsung ke database 'pemira'!"
  read -r -p "Ketik 'SAYA SETUJU TIMPA DATA UTAMA' untuk melanjutkan: " CONFIRM
  if [ "${CONFIRM}" != "SAYA SETUJU TIMPA DATA UTAMA" ]; then
    echo "[-] Dibatalkan oleh pengguna."
    exit 0
  fi
fi

# Cek integritas SHA256 jika ada
if [ -f "${DUMP_FILE}.sha256" ]; then
  echo "[*] Memverifikasi integritas checksum..."
  sha256sum -c "${DUMP_FILE}.sha256"
fi

# Pulihkan roles terlebih dahulu jika berkas roles terkait ditemukan
ROLES_FILE="${DUMP_FILE%_pemira_*}_roles_${DUMP_FILE##*_}"
ROLES_FILE="${ROLES_FILE%.dump}.sql"
if [ ! -f "${ROLES_FILE}" ]; then
  # Coba pola nama berkas cadangan langsung di direktori yang sama
  DIR_NAME=$(dirname "${DUMP_FILE}")
  BASE_NAME=$(basename "${DUMP_FILE}")
  TS=$(echo "${BASE_NAME}" | grep -oE '[0-9]{8}_[0-9]{6}' || true)
  if [ -n "${TS}" ] && [ -f "${DIR_NAME}/pemira_roles_${TS}.sql" ]; then
    ROLES_FILE="${DIR_NAME}/pemira_roles_${TS}.sql"
  fi
fi

if [ -f "${ROLES_FILE}" ]; then
  echo "[*] Ditemukan berkas roles: ${ROLES_FILE}"
  echo "[*] Memulihkan roles database..."
  psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -f "${ROLES_FILE}" || true
else
  echo "[i] Berkas roles tidak ditemukan (diasumsikan roles sudah ada di database)."
fi

# Buat target database jika belum ada
echo "[*] Memastikan database target ${TARGET_DB} tersedia..."
psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d postgres -tc "SELECT 1 FROM pg_database WHERE datname = '${TARGET_DB}'" | grep -q 1 || \
  psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d postgres -c "CREATE DATABASE ${TARGET_DB};"

echo "[*] Memulihkan ke database ${TARGET_DB} di ${DB_HOST}:${DB_PORT}..."
pg_restore -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${TARGET_DB}" --no-owner --clean --if-exists -v "${DUMP_FILE}"

echo "[V] Pemulihan database BERHASIL!"

