<#
.SYNOPSIS
    Copie les assets de l'ancien site (EDSVP 2024) vers web/public.
.NOTES
    - Idempotent : peut être relancé sans écraser js/main.js (modifié pour EDSVP Next).
    - Les photos de "New Folder" (365 Mo) ne sont pas copiées : à importer dans
      Supabase Storage (bucket 'gallery') ou Cloudflare R2.
#>

$ErrorActionPreference = 'Stop'

$source = Join-Path $PSScriptRoot '..\EDSVP 2024'
$dest = Join-Path $PSScriptRoot '..\web\public'

if (-not (Test-Path -LiteralPath $source)) {
    throw "Dossier source introuvable : $source"
}

New-Item -ItemType Directory -Path $dest -Force | Out-Null

foreach ($folder in @('css', 'img', 'galerie')) {
    $from = Join-Path $source $folder
    $to = Join-Path $dest $folder
    if (Test-Path -LiteralPath $from) {
        Write-Host "Copie de $folder ..."
        Copy-Item -LiteralPath $from -Destination $dest -Recurse -Force
    }
}

# Deux fichiers JS sont volontairement préservés :
#  - main.js : l'ancien appel à contact.php en a été retiré ;
#  - popper.min.js : l'ancien fichier était un module ESM incompatible avec <script> classique.
$jsSource = Join-Path $source 'js'
$jsDest = Join-Path $dest 'js'
New-Item -ItemType Directory -Path $jsDest -Force | Out-Null
Get-ChildItem -LiteralPath $jsSource -File |
    Where-Object { $_.Name -notin @('main.js', 'popper.min.js') } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $jsDest -Force }

$largeFolder = Join-Path $source 'New Folder'
if (Test-Path -LiteralPath $largeFolder) {
    $size = (Get-ChildItem -LiteralPath $largeFolder -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
    Write-Host "Photos non copiées : 'New Folder' ({0:N0} Mo) — à importer dans Supabase Storage / R2." -f $size
}

Write-Host 'Terminé. Assets disponibles dans web/public.'
