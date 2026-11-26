# ==============================================================================
# PEMIRA POLMED 2026 - Database Backup Script (PowerShell / Windows)
# ==============================================================================
# Usage:
#   .\scripts\backup.ps1
#   .\scripts\backup.ps1 -TargetDir "D:\PEMIRA\backups" -KeepDays 14
# ==============================================================================

param(
    [string]$TargetDir = ".\backups",
    [string]$HostName = "127.0.0.1",
    [int]$Port = 5432,
    [string]$Database = "pemira",
    [string]$Username = "postgres",
    [int]$KeepDays = 30
)

$ErrorActionPreference = "Stop"

Write-Host "=== PEMIRA POLMED 2026 - PENCADANGAN DATABASE ===" -ForegroundColor Cyan

# 1. Baca konfigurasi dari .env jika ada
if (Test-Path ".env") {
    Get-Content ".env" | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#")) {
            $kv = $line -split "=", 2
            if ($kv.Length -eq 2) {
                $key = $kv[0].Trim()
                $val = $kv[1].Trim()
                if ($key -eq "DB_HOST" -and $HostName -eq "127.0.0.1") { $HostName = $val }
                if ($key -eq "DB_PORT" -and $Port -eq 5434) { [int]::TryParse($val, [ref]$Port) | Out-Null }
                if ($key -eq "DB_NAME" -and $Database -eq "pemira") { $Database = $val }
            }
        }
    }
}

# 2. Siapkan folder target
if (-not (Test-Path $TargetDir)) {
    New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
    Write-Host "[+] Direktori cadangan dibuat: $TargetDir" -ForegroundColor Green
}

# 3. Cari pg_dump executable
$pgDump = Get-Command "pg_dump" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1

if (-not $pgDump) {
    # Periksa jalur standar Windows
    $commonPaths = Get-ChildItem "C:\Program Files\PostgreSQL" -Filter "pg_dump.exe" -Recurse -ErrorAction SilentlyContinue
    if ($commonPaths) {
        $pgDump = $commonPaths[0].FullName
    }
}

if (-not $pgDump) {
    Write-Host "[!] 'pg_dump' tidak ditemukan di PATH Windows." -ForegroundColor Yellow
    Write-Host "[i] Jika PostgreSQL berjalan di VM Ubuntu, Anda juga dapat menjalankan pencadangan langsung di dalam VM melalui SSH:" -ForegroundColor Gray
    Write-Host "    ssh -p 2222 erneest@localhost 'pg_dump -U postgres -d pemira -F c > ~/pemira_$(Get-Date -Format 'yyyyMMdd_HHmmss').dump'" -ForegroundColor White
    exit 1
}

$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$dumpFileName = "pemira_${Database}_${timestamp}.dump"
$dumpFilePath = Join-Path $TargetDir $dumpFileName
$rolesFileName = "pemira_roles_${timestamp}.sql"
$rolesFilePath = Join-Path $TargetDir $rolesFileName
$shaFilePath = "$dumpFilePath.sha256"

# 3b. Dump roles jika pg_dumpall tersedia
$pgDumpall = Get-Command "pg_dumpall" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1
if (-not $pgDumpall) {
    $commonPathsAll = Get-ChildItem "C:\Program Files\PostgreSQL" -Filter "pg_dumpall.exe" -Recurse -ErrorAction SilentlyContinue
    if ($commonPathsAll) { $pgDumpall = $commonPathsAll[0].FullName }
}
if ($pgDumpall) {
    Write-Host "[*] Mencadangkan roles database ke $rolesFileName..." -ForegroundColor Cyan
    try {
        & $pgDumpall -h $HostName -p $Port -U $Username --roles-only -f $rolesFilePath
    } catch {
        Write-Host "[!] Gagal dump roles (dapat diabaikan jika tidak ada izin role): $_" -ForegroundColor Yellow
    }
}

Write-Host "[*] Menghubungkan ke $HostName`:$Port ($Database) dengan user $Username..." -ForegroundColor Cyan

try {
    # Jalankan pg_dump format custom compressed (-F c)
    $argsList = @(
        "-h", $HostName,
        "-p", $Port,
        "-U", $Username,
        "-d", $Database,
        "-F", "c",
        "-b",
        "-v",
        "-f", $dumpFilePath
    )

    & $pgDump $argsList
    
    if (Test-Path $dumpFilePath) {
        $fileSize = (Get-Item $dumpFilePath).Length
        $sizeMB = [math]::Round($fileSize / 1MB, 2)
        
        # Hitung checksum SHA-256 untuk audit integritas
        $sha256 = (Get-FileHash -Path $dumpFilePath -Algorithm SHA256).Hash
        "$sha256  $dumpFileName" | Out-File -FilePath $shaFilePath -Encoding utf8

        Write-Host "[V] Pencadangan BERHASIL!" -ForegroundColor Green
        Write-Host "    File Cadangan : $dumpFilePath ($sizeMB MB)" -ForegroundColor White
        Write-Host "    Checksum SHA256: $sha256" -ForegroundColor White
        Write-Host "    File Hash     : $shaFilePath" -ForegroundColor White
    } else {
        Write-Host "[X] Gagal: File cadangan tidak terbuat." -ForegroundColor Red
        exit 1
    }
} catch {
    Write-Host "[X] Terjadi kesalahan saat menjalankan pg_dump: $_" -ForegroundColor Red
    exit 1
}

# 4. Rotasi berkas lama jika melebihi batas simpan
Get-ChildItem -Path $TargetDir -Filter "pemira_*.dump" | Where-Object {
    $_.CreationTime -lt (Get-Date).AddDays(-$KeepDays)
} | ForEach-Object {
    Remove-Item $_.FullName -Force
    $hashFile = "$($_.FullName).sha256"
    if (Test-Path $hashFile) { Remove-Item $hashFile -Force }
    Write-Host "[-] Menghapus cadangan lama: $($_.Name)" -ForegroundColor Gray
}
Get-ChildItem -Path $TargetDir -Filter "pemira_roles_*.sql" | Where-Object {
    $_.CreationTime -lt (Get-Date).AddDays(-$KeepDays)
} | ForEach-Object {
    Remove-Item $_.FullName -Force
    Write-Host "[-] Menghapus cadangan roles lama: $($_.Name)" -ForegroundColor Gray
}

Write-Host "=== Selesai ===" -ForegroundColor Cyan

