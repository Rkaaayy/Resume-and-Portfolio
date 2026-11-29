# Builds the PUBLIC CV (no birth date / phone / address) from cv.tex and puts it where the website expects it,
# so you can preview the "Download CV" button locally. GitHub does the same thing automatically on every push.
# Usage (from anywhere):  powershell -File cv-latex\build-public-cv.ps1

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$tmp  = Join-Path $env:TEMP 'cv-public-build'

Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory $tmp | Out-Null
Copy-Item (Join-Path $here 'cv.tex') $tmp
Copy-Item (Join-Path $here 'header-public.tex') (Join-Path $tmp 'header.tex')

Push-Location $tmp
latexmk -pdf -interaction=nonstopmode cv.tex | Out-Null
$ok = ($LASTEXITCODE -eq 0)
Pop-Location
if (-not $ok) { Write-Error 'LaTeX failed. Run latexmk in cv-latex to see the error.'; exit 1 }

$dest = Join-Path $here '..\cv-website\assets'
New-Item -ItemType Directory $dest -Force | Out-Null
Copy-Item (Join-Path $tmp 'cv.pdf') (Join-Path $dest 'CV-Public.pdf') -Force
Write-Host "Public CV written to $((Resolve-Path (Join-Path $dest 'CV-Public.pdf')).Path)"
