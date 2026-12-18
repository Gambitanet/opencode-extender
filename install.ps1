# Instalador oficial de opencode-extender para Windows (PowerShell 5.1 / 7+)
# Uso rápido:
#   irm https://raw.githubusercontent.com/Gambitanet/opencode-extender/main/install.ps1 | iex
param(
  [switch]$Uninstall,
  [switch]$NoCliConfig,
  [string]$Branch = "main",
  [string]$Owner = "Gambitanet",
  [string]$Repo = "opencode-extender",
  [string]$Dir = ""
)

$ErrorActionPreference = "Stop"

$ConfigRoot = if ($env:XDG_CONFIG_HOME) { Join-Path $env:XDG_CONFIG_HOME "opencode" } else { Join-Path $env:USERPROFILE ".config\opencode" }
$InstallDir = if ($Dir) { $Dir } else { Join-Path $ConfigRoot "plugins\$Repo" }
$OpencodeJson = Join-Path $ConfigRoot "opencode.json"
$CliJson = Join-Path $ConfigRoot "cli.json"

function Load-JsonFile($Path, $Fallback) {
  if (-not (Test-Path $Path)) { return $Fallback }
  $raw = Get-Content -Raw -Encoding UTF8 $Path
  return ($raw | ConvertFrom-Json)
}

function Save-JsonFile($Path, $Obj) {
  $parent = Split-Path -Parent $Path
  if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
  if (Test-Path $Path) { Copy-Item -Force $Path "$Path.bak-extender" }
  $Obj | ConvertTo-Json -Depth 12 | Set-Content -Encoding UTF8 $Path
}

function Is-ExtenderEntry($Item) {
  $val = if ($Item -is [string]) { $Item } elseif ($Item.package) { [string]$Item.package } else { "" }
  return ($val -match "opencode-extender" -or $val -match "opencode-tui-plus")
}

if ($Uninstall) {
  Write-Host "[extender] Desinstalando opencode-extender..." -ForegroundColor Cyan
  if (Test-Path $OpencodeJson) {
    $cfg = Load-JsonFile $OpencodeJson ([PSCustomObject]@{ '$schema' = "https://opencode.ai/config.json"; plugins = @() })
    if ($cfg.plugins) {
      $cfg.plugins = @($cfg.plugins | Where-Object { -not (Is-ExtenderEntry $_) })
      Save-JsonFile $OpencodeJson $cfg
    }
  }
  if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
  Write-Host "[   ok   ] opencode-extender desinstalado correctamente." -ForegroundColor Green
  exit 0
}

Write-Host "[extender] Instalando $Owner/$Repo@$Branch en $InstallDir..." -ForegroundColor Cyan
$parentDir = Split-Path -Parent $InstallDir
if (-not (Test-Path $parentDir)) { New-Item -ItemType Directory -Force -Path $parentDir | Out-Null }

if (Get-Command git -ErrorAction SilentlyContinue) {
  if (Test-Path (Join-Path $InstallDir ".git")) {
    git -C $InstallDir fetch --depth 1 origin $Branch
    git -C $InstallDir checkout -B $Branch "origin/$Branch"
  } else {
    if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
    git clone --depth 1 --branch $Branch "https://github.com/$Owner/$Repo.git" $InstallDir
  }
} else {
  $zipUrl = "https://github.com/$Owner/$Repo/archive/refs/heads/$Branch.zip"
  $tmp = Join-Path $env:TEMP ("extender-" + [Guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  try {
    $zipPath = Join-Path $tmp "repo.zip"
    Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath
    Expand-Archive -Path $zipPath -DestinationPath $tmp -Force
    $extracted = Get-ChildItem -Directory $tmp | Select-Object -First 1
    if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
    Move-Item $extracted.FullName $InstallDir
  } finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  }
}

$cfg = Load-JsonFile $OpencodeJson ([PSCustomObject]@{ '$schema' = "https://opencode.ai/config.json"; plugins = @() })
$existing = if ($cfg.plugins) { @($cfg.plugins) } else { @() }
$filtered = @($existing | Where-Object { -not (Is-ExtenderEntry $_) })
$entry = [PSCustomObject]@{
  package = $InstallDir
  options = [PSCustomObject]@{
    compaction = [PSCustomObject]@{
      strategy = "economy"
      auto = $true
      autoTokenThreshold = 150000
      autoPercentThreshold = 70
      pruneBeforeCompact = $true
      useSmallModel = $true
    }
  }
}
$filtered += $entry
if ($cfg.PSObject.Properties["plugins"]) { $cfg.plugins = $filtered } else { $cfg | Add-Member -NotePropertyName plugins -NotePropertyValue $filtered }
Save-JsonFile $OpencodeJson $cfg

if (-not $NoCliConfig) {
  $cli = Load-JsonFile $CliJson ([PSCustomObject]@{ '$schema' = "https://opencode.ai/v2/cli.json" })
  if ($cli.PSObject.Properties["mouse"]) { $cli.mouse = $true } else { $cli | Add-Member -NotePropertyName mouse -NotePropertyValue $true }
  $tabs = if ($cli.tabs) { $cli.tabs } else { [PSCustomObject]@{ mode = "on"; scope = "global"; indicators = "status" } }
  if ($tabs.PSObject.Properties["layout"]) { $tabs.layout = "horizontal" } else { $tabs | Add-Member -NotePropertyName layout -NotePropertyValue "horizontal" }
  if ($cli.PSObject.Properties["tabs"]) { $cli.tabs = $tabs } else { $cli | Add-Member -NotePropertyName tabs -NotePropertyValue $tabs }
  Save-JsonFile $CliJson $cli
}

Write-Host "[   ok   ] opencode-extender instalado correctamente." -ForegroundColor Green
Write-Host "  Atajos: Alt+1..6 (sidebar) · Alt+S (teclado) · Alt+E (config) · Alt+W/N (ancho) · Alt+A ([+]) · Alt+P (Prompts IA)"
Write-Host "Abre OpenCode (o ejecuta /reload) para activarlo."
