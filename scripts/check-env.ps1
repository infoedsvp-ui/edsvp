<#
.SYNOPSIS
    Vérifie que les fichiers de configuration sont présents et renseignés.
#>

$files = @(
    @{ Path = '..\web\.env'; Keys = @('VITE_API_URL') },
    @{ Path = '..\worker\wrangler.toml'; Keys = @('name', 'compatibility_date', 'database_id') }
)

$missing = $false
foreach ($entry in $files) {
    $path = Join-Path $PSScriptRoot $entry.Path
    if (-not (Test-Path -LiteralPath $path)) {
        Write-Warning "Manquant : $path (copier le fichier .example correspondant)"
        $missing = $true
        continue
    }

    $content = Get-Content -LiteralPath $path -Raw
    foreach ($key in $entry.Keys) {
        if ($content -notmatch [regex]::Escape($key)) {
            Write-Warning "$path : clé $key absente"
            $missing = $true
        }
        if ($content -match '(xxxx|eyJhbGciOi\.\.\.)') {
            Write-Warning "$path : valeurs d'exemple non remplacées"
            $missing = $true
        }
    }
}

if ($missing) {
    Write-Host 'Configuration incomplète. Voir docs/DEPLOYMENT.md.'
    exit 1
}

Write-Host 'Configuration OK.'
