param(
  [string]$TerraformExe = 'terraform',
  [switch]$CheckOnly,
  [switch]$Apply
)

$ErrorActionPreference = 'Stop'
if ($CheckOnly -and $Apply) {
  Write-Error 'Khong dung -CheckOnly va -Apply cung luc.'
  exit 1
}
$terraformDir = $PSScriptRoot
$backendDir = (Resolve-Path (Join-Path $terraformDir '..\..\..')).Path
$envPath = Join-Path $backendDir '.env'
$varsPath = Join-Path $terraformDir 'terraform.tfvars'
$requiredServices = @('youtube.googleapis.com', 'youtubeanalytics.googleapis.com')
$problems = 0

function Report([string]$label, [string]$message) {
  Write-Host "[$label] $message"
  if ($label -eq 'ERROR') { $script:problems++ }
}

if (-not (Test-Path -LiteralPath $varsPath)) {
  Report 'ERROR' 'Chua co terraform.tfvars. Sao chep terraform.tfvars.example va dien Project ID.'
  exit 1
}
$varsContent = Get-Content -LiteralPath $varsPath -Raw
$projectMatch = [regex]::Match($varsContent, '(?m)^\s*project_id\s*=\s*"([a-z][a-z0-9-]+)"\s*(?:#.*)?$')
if (-not $projectMatch.Success) {
  Report 'ERROR' 'project_id trong terraform.tfvars chua hop le.'
  exit 1
}
$cloudProjectId = $projectMatch.Groups[1].Value
Report 'OK' "Google Cloud project: $cloudProjectId"
$portMatch = [regex]::Match($varsContent, '(?m)^\s*frontend_port\s*=\s*(\d+)\s*(?:#.*)?$')
$configuredFrontendPort = if ($portMatch.Success) { [int]$portMatch.Groups[1].Value } else { 3030 }

if (-not (Test-Path -LiteralPath $envPath)) {
  Report 'ERROR' 'Chua co backend .env.'
} else {
  $settings = @{}
  foreach ($line in Get-Content -LiteralPath $envPath) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
      $settings[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'")
    }
  }
  foreach ($name in @('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI', 'YOUTUBE_OAUTH_RESULT_REDIRECT_URI')) {
    if (-not $settings[$name] -or $settings[$name] -match '^(your_|<)') {
      Report 'ERROR' "$name chua duoc dien trong backend .env."
    }
  }
  $backendPort = if ($settings['PORT'] -match '^\d+$') { [int]$settings['PORT'] } else { 4000 }
  $apiPrefix = if ($settings['API_PREFIX']) { $settings['API_PREFIX'].Trim('/') } else { 'api/v1' }
  $expectedCallback = "http://localhost:$backendPort/$apiPrefix/youtube/oauth/callback"
  if ($settings['GOOGLE_REDIRECT_URI'] -ne $expectedCallback) {
    Report 'ERROR' "GOOGLE_REDIRECT_URI phai la $expectedCallback khi chay local."
  } else {
    Report 'OK' "Backend callback: $expectedCallback"
  }
  if ($settings['GOOGLE_CLIENT_ID'] -and $settings['GOOGLE_CLIENT_ID'] -notmatch '\.apps\.googleusercontent\.com$') {
    Report 'WARN' 'GOOGLE_CLIENT_ID khong giong dinh dang OAuth Web client ID cua Google.'
  }
  $resultUri = $null
  if (-not [Uri]::TryCreate($settings['YOUTUBE_OAUTH_RESULT_REDIRECT_URI'], [UriKind]::Absolute, [ref]$resultUri) -or
      $resultUri.Scheme -ne 'http' -or $resultUri.Host -ne 'localhost' -or
      $resultUri.AbsolutePath -notin @('/workspace/youtube', '/workspace/youtube/connections')) {
    Report 'ERROR' 'YOUTUBE_OAUTH_RESULT_REDIRECT_URI phai tro ve trang /workspace/youtube tren localhost khi chay local.'
  } else {
    Report 'OK' "Frontend result URL: $($resultUri.AbsoluteUri)"
    if ($resultUri.Port -ne $configuredFrontendPort) {
      Report 'ERROR' "Cong FE trong .env ($($resultUri.Port)) khac frontend_port trong terraform.tfvars ($configuredFrontendPort)."
    }
    if (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue) {
      $frontendListener = Get-NetTCPConnection -State Listen -LocalPort $resultUri.Port -ErrorAction SilentlyContinue
      if (-not $frontendListener) {
        Report 'WARN' "Chua thay frontend lang nghe cong $($resultUri.Port). Hay chay FE truoc khi thu OAuth."
      }
    }
  }
  if (-not $settings['YOUTUBE_API_KEY']) {
    Report 'INFO' 'YOUTUBE_API_KEY de trong: OAuth van dung duoc; du lieu cong khai khi chua ket noi OAuth can API key.'
  }
  Report 'MANUAL' "Kiem tra Authorized redirect URI trong Google Auth Platform khop CHINH XAC: $expectedCallback"
  Report 'MANUAL' 'Kiem tra consent screen, Test users neu app o Testing, va nguoi so huu kenh tu chap thuan quyen.'
}

$gcloud = Get-Command 'gcloud' -ErrorAction SilentlyContinue
if ($gcloud) {
  $configuredProject = [string](& $gcloud.Source config get-value project 2>$null | Select-Object -Last 1)
  $configuredProject = $configuredProject.Trim()
  if ($configuredProject -ne $cloudProjectId) {
    Report 'WARN' "gcloud dang chon project $configuredProject; terraform.tfvars dung $cloudProjectId."
  } else {
    Report 'OK' 'gcloud dang chon dung project.'
  }
  if (-not $CheckOnly) {
    $enabledServices = @(& $gcloud.Source services list --enabled --project $cloudProjectId '--format=value(config.name)' 2>$null)
    foreach ($service in $requiredServices) {
      if ($enabledServices -contains $service) { Report 'OK' "API da bat: $service" }
      else { Report 'WARN' "Chua xac nhan duoc API: $service (kiem tra quyen gcloud hoac terraform plan)." }
    }
  }
} else {
  Report 'WARN' 'Khong tim thay gcloud trong PATH; bo qua kiem tra Google Cloud.'
}

if ($problems -gt 0) {
  Report 'ERROR' "Co $problems loi cau hinh. Sua truoc khi chay Terraform/OAuth."
  exit 1
}
if ($CheckOnly) {
  Report 'OK' 'Kiem tra local hoan tat. Chua goi Google Cloud hoac Terraform.'
  exit 0
}

$terraformCommand = Get-Command $TerraformExe -ErrorAction SilentlyContinue
if (-not $terraformCommand) {
  Report 'ERROR' 'Khong tim thay terraform.exe. Truyen -TerraformExe voi duong dan file exe.'
  exit 1
}
Push-Location $terraformDir
try {
  foreach ($arguments in @(@('init', '-input=false'), @('validate'), @('plan', '-input=false'))) {
    & $terraformCommand.Source @arguments
    if ($LASTEXITCODE -ne 0) { throw "terraform $($arguments[0]) that bai (exit $LASTEXITCODE)." }
  }
  if ($Apply) {
    Report 'INFO' 'Terraform se hien plan lai va yeu cau ban go yes de xac nhan thay doi tren Google Cloud.'
    & $terraformCommand.Source apply
    if ($LASTEXITCODE -ne 0) { throw "terraform apply that bai (exit $LASTEXITCODE)." }
  } else {
    Report 'OK' 'Da init, validate, plan. Khong apply va khong thay doi Google Cloud.'
  }
} catch {
  Report 'ERROR' $_.Exception.Message
  exit 1
} finally {
  Pop-Location
}
