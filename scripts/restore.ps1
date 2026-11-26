# ==============================================================================
# PEMIRA POLMED 2026 - Database Restore Script (PowerShell / Windows)
# ==============================================================================
# Usage:
#   .\scripts\restore.ps1 -DumpFile ".\backups\pemira_pemira_20261110_120000.dump" -TargetDatabase "pemira_staging"
# ==============================================================================

param(
    [Parameter(Mandatory=$true)]
    [string]$DumpFile,

    [string]$TargetDatabase = "pemira_staging",
    [string]$HostName = "127.0.0.1",
    [int]$Port = 5432,
    [string]$Username = "postgres",
    [switch]$ForceOverwriteLive
)

$ErrorActionPreference = "Stop"

Write-Host "=== PEMIRA POLMED 2026 - PEMULIHAN DATABASE (RESTORE) ===" -ForegroundColor Cyan

if (-not (Test-Path $DumpFile)) {
    Write-Host "[X] Berkas cadangan tidak ditemukan: $DumpFile" -ForegroundColor Red
    exit 1
}

# 1. Validasi Keamanan: Cegah timpa database utama secara tidak sengaja
if ($TargetDatabase -eq "pemira" -and -not $ForceOverwriteLive) {
    Write-Host "[!] PERINGATAN KEAMANAN TINGKAT TINGGI:" -ForegroundColor Red
    Write-Host "    Target database adalah 'pemira' (DATABASE AKTIF PEMILIHAN)." -ForegroundColor Yellow
    Write-Host "    Pemulihan akan menimpa seluruh data suara, audit log, dan status verifikasi!" -ForegroundColor Yellow
    Write-Host ""
    $confirm = Read-Host "Ketik 'SAYA SETUJU TIMPA DATA UTAMA' untuk melanjutkan, atau tekan Enter untuk batal"
    if ($confirm -ne "SAYA SETUJU TIMPA DATA UTAMA") {
        Write-Host "[-] Pemulihan dibatalkan demi keamanan." -ForegroundColor Green
        exit 0
    }
}

# 2. Verifikasi Checksum SHA256 jika ada file .sha256
$shaFile = "$DumpFile.sha256"
if (Test-Path $shaFile) {
    Write-Host "[*] Memverifikasi integritas checksum SHA256..." -ForegroundColor Cyan
    $expectedHash = (Get-Content $shaFile).Split(" ")[0].Trim().ToUpper()
    $actualHash = (Get-FileHash -Path $DumpFile -Algorithm SHA256).Hash.ToUpper()

    if ($expectedHash -ne $actualHash) {
        Write-Host "[X] GAGAL: Checksum SHA256 tidak cocok!" -ForegroundColor Red
        Write-Host "    Diharapkan: $expectedHash" -ForegroundColor Yellow
        Write-Host "    Aktual    : $actualHash" -ForegroundColor Red
        Write-Host "    Berkas cadangan kemungkinan korup atau telah dimodifikasi." -ForegroundColor Red
        exit 1
    } else {
        Write-Host "[V] Verifikasi integritas SHA256 valid: $actualHash" -ForegroundColor Green
    }
}

# 3. Cari pg_restore dan psql
$pgRestore = Get-Command "pg_restore" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1
$psql = Get-Command "psql" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1

if (-not $pgRestore -or -not $psql) {
    $commonPaths = Get-ChildItem "C:\Program Files\PostgreSQL" -Filter "pg_restore.exe" -Recurse -ErrorAction SilentlyContinue
    if ($commonPaths) {
        $pgRestore = $commonPaths[0].FullName
        $binDir = Split-Path $pgRestore
        $psqlCandidate = Join-Path $binDir "psql.exe"
        if (Test-Path $psqlCandidate) { $psql = $psqlCandidate }
    }
}

if (-not $pgRestore) {
    Write-Host "[!] 'pg_restore' tidak ditemukan di PATH Windows." -ForegroundColor Yellow
    Write-Host "[i] Anda dapat menjalankan pemulihan di VM Ubuntu via SSH:" -ForegroundColor Gray
    Write-Host "    ssh -p 2222 erneest@localhost 'pg_restore -U postgres -d $TargetDatabase -c -v < $DumpFile'" -ForegroundColor White
    exit 1
}

# 3b. Pulihkan roles terlebih dahulu jika berkas roles tersedia
$dumpDir = Split-Path $DumpFile
$dumpBase = Split-Path $DumpFile -Leaf
if ($dumpBase -match 'pemira_.*_(\d{8}_\d{6})\.dump') {
    $ts = $Matches[1]
    $rolesFile = Join-Path $dumpDir "pemira_roles_${ts}.sql"
    if (Test-Path $rolesFile) {
        Write-Host "[*] Ditemukan berkas roles: $rolesFile" -ForegroundColor Cyan
        Write-Host "[*] Memulihkan roles database..." -ForegroundColor Yellow
        if ($psql) {
            try {
                & $psql -h $HostName -p $Port -U $Username -f $rolesFile
            } catch {
                Write-Host "[!] Peringatan pemulihan roles: $_" -ForegroundColor Yellow
            }
        }
    }
}

# 3c. Pastikan target database dibuat jika belum ada
if ($psql) {
    try {
        & $psql -h $HostName -p $Port -U $Username -d postgres -c "CREATE DATABASE $TargetDatabase;" 2>$null
    } catch {
        # Abaikan jika database sudah ada
    }
}

Write-Host "[*] Memulai pemulihan ke $HostName`:$Port ($TargetDatabase)..." -ForegroundColor Cyan

try {
    $argsList = @(
        "-h", $HostName,
        "-p", $Port,
        "-U", $Username,
        "-d", $TargetDatabase,
        "--no-owner",
        "--clean",
        "--if-exists",
        "-v",
        $DumpFile
    )

    & $pgRestore $argsList
    Write-Host "[V] Pemulihan database BERHASIL diselesaikan!" -ForegroundColor Green
} catch {
    Write-Host "[X] Terjadi kesalahan saat memulihkan: $_" -ForegroundColor Red
    exit 1
}

Write-Host "=== Selesai ===" -ForegroundColor Cyan

