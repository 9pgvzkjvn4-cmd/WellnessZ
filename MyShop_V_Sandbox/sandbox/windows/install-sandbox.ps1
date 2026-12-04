<#
.SYNOPSIS
  Installs or updates the MyShop sandbox on Windows Server 2022/2025 (or Windows 10/11) with IIS and SQL Server.

.DESCRIPTION
  Idempotent: run it again to upgrade the application files, re-apply settings and run new database migrations.
  Steps: IIS features -> ASP.NET Core Hosting Bundle -> SQL Server check (full-text) -> copy files ->
  migrate database -> IIS app pool and site (always running, so the demo simulators keep working) -> health check.

  NOTE: prepared and reviewed but not executed on a Windows host by the authors of this package; run it on a
  test server first and read the output. See the deployment guide, chapter "Windows Server + IIS".

.EXAMPLE
  .\install-sandbox.ps1 -SqlConnectionString "Server=.;Database=MyShop;Trusted_Connection=True;TrustServerCertificate=True" `
      -PublicBaseUrl "https://sandbox.example.com" -HostName sandbox.example.com -PlatformPassword (Read-Host -AsSecureString)
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $SqlConnectionString,
    [Parameter(Mandatory)] [securestring] $PlatformPassword,
    [string] $PublicBaseUrl = "http://localhost:8080",
    [string] $HostName = "",
    [int]    $Port = 8080,
    [string] $InstallRoot = "C:\MyShop",
    [string] $SiteName = "MyShopSandbox",
    [string] $PackageRoot = (Join-Path $PSScriptRoot "..\..\release\app"),
    [string] $PlatformAllowedCidrs = "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16",
    [string] $HostingBundleUrl = "https://aka.ms/dotnet/10.0/dotnet-hosting-win.exe",
    [switch] $SkipHostingBundle
)
$ErrorActionPreference = "Stop"
function Step($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Run this script in an elevated PowerShell (Run as administrator)."
}
$PackageRoot = (Resolve-Path $PackageRoot).Path
foreach ($p in "api\MyShop.Api.dll", "migrator\MyShop.DbMigrator.dll", "seed\MyShop.Seed.dll") {
    if (-not (Test-Path (Join-Path $PackageRoot $p))) { throw "Missing $p under $PackageRoot. Use the release\app folder from the package (or run build-release first)." }
}

Step "1/8 IIS features"
$isServer = (Get-CimInstance Win32_OperatingSystem).ProductType -ne 1
$features = "Web-Server", "Web-Default-Doc", "Web-Static-Content", "Web-Http-Errors", "Web-Http-Logging", "Web-Request-Monitor", "Web-Filtering", "Web-Stat-Compression", "Web-Mgmt-Console", "Web-AppInit"
if ($isServer) {
    $missing = $features | Where-Object { -not (Get-WindowsFeature $_).Installed }
    if ($missing) { Install-WindowsFeature $missing | Out-Null }
} else {
    $client = "IIS-WebServerRole", "IIS-WebServer", "IIS-DefaultDocument", "IIS-StaticContent", "IIS-HttpErrors", "IIS-HttpLogging", "IIS-RequestFiltering", "IIS-HttpCompressionStatic", "IIS-ManagementConsole", "IIS-ApplicationInit"
    foreach ($f in $client) { if ((Get-WindowsOptionalFeature -Online -FeatureName $f).State -ne "Enabled") { Enable-WindowsOptionalFeature -Online -FeatureName $f -All -NoRestart | Out-Null } }
}
Import-Module WebAdministration

Step "2/8 ASP.NET Core Hosting Bundle (.NET 10)"
$haveRuntime = $false
try { $haveRuntime = (& dotnet --list-runtimes 2>$null) -match "Microsoft.AspNetCore.App 10\." } catch { }
$haveModule = Test-Path "$env:ProgramFiles\IIS\Asp.Net Core Module\V2\aspnetcorev2.dll"
if (-not ($haveRuntime -and $haveModule)) {
    if ($SkipHostingBundle) { throw "The .NET 10 Hosting Bundle is not installed and -SkipHostingBundle was given." }
    $exe = Join-Path $env:TEMP "dotnet-hosting-10-win.exe"
    Invoke-WebRequest $HostingBundleUrl -OutFile $exe -UseBasicParsing
    $sig = Get-AuthenticodeSignature $exe
    if ($sig.Status -ne "Valid" -or $sig.SignerCertificate.Subject -notmatch "Microsoft") { throw "Hosting bundle signature check failed: $($sig.Status)" }
    Start-Process $exe -ArgumentList "/install", "/quiet", "/norestart" -Wait
    & net stop was /y | Out-Null; & net start w3svc | Out-Null
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine")
} else { Write-Host "Already installed." }

Step "3/8 SQL Server"
$cn = New-Object System.Data.SqlClient.SqlConnection(($SqlConnectionString -replace "Database=[^;]+", "Database=master"))
try { $cn.Open() } catch { throw "Cannot connect to SQL Server: $($_.Exception.Message). Install SQL Server 2022 (Developer for demos) WITH the Full-Text Search feature, then re-run." }
$cmd = $cn.CreateCommand(); $cmd.CommandText = "SELECT CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(40)), CAST(FULLTEXTSERVICEPROPERTY('IsFullTextInstalled') AS int)"
$r = $cmd.ExecuteReader(); $null = $r.Read(); $ver = $r.GetString(0); $fts = $r.GetInt32(1); $r.Close(); $cn.Close()
Write-Host "SQL Server $ver, full-text installed: $([bool]$fts)"
if ([int]($ver.Split('.')[0]) -lt 16) { Write-Warning "SQL Server 2022 (16.x) or later is expected." }
if (-not $fts) { Write-Warning "Full-Text Search is not installed: product search falls back to LIKE matching. Add the feature with SQL Server setup to fix." }

Step "4/8 Application files -> $InstallRoot"
$secretsFile = Join-Path $InstallRoot "secrets.json"
New-Item -ItemType Directory -Force -Path $InstallRoot, "$InstallRoot\data\files", "$InstallRoot\logs" | Out-Null
if (Get-Website -Name $SiteName -ErrorAction SilentlyContinue) { Stop-WebSite -Name $SiteName -ErrorAction SilentlyContinue }
if (Test-Path "IIS:\AppPools\$SiteName") { if ((Get-WebAppPoolState $SiteName).Value -ne "Stopped") { Stop-WebAppPool $SiteName; Start-Sleep 3 } }
foreach ($d in "api", "migrator", "seed") {
    New-Item -ItemType Directory -Force -Path "$InstallRoot\$d" | Out-Null
    robocopy (Join-Path $PackageRoot $d) "$InstallRoot\$d" /MIR /NFL /NDL /NJH /NJS /NP /XF web.config | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copy of $d failed (robocopy $LASTEXITCODE)" }
}

# Secrets are generated once and kept (re-running the script keeps sessions and authenticator set-up valid).
if (Test-Path $secretsFile) { $secrets = Get-Content $secretsFile | ConvertFrom-Json }
else {
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $b = New-Object byte[] 48; $rng.GetBytes($b); $jwt = [Convert]::ToBase64String($b)
    $t = New-Object byte[] 20; $rng.GetBytes($t)
    $alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; $bits = ($t | ForEach-Object { [Convert]::ToString($_, 2).PadLeft(8, '0') }) -join ''
    $totp = -join (0..($bits.Length / 5 - 1) | ForEach-Object { $alpha[[Convert]::ToInt32($bits.Substring($_ * 5, 5), 2)] })
    $secrets = [pscustomobject]@{ JwtKey = $jwt; PlatformTotpSecret = $totp }
    $secrets | ConvertTo-Json | Set-Content $secretsFile -Encoding UTF8
}
& icacls $secretsFile /inheritance:r /grant:r "BUILTIN\Administrators:F" "NT AUTHORITY\SYSTEM:F" | Out-Null
$plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($PlatformPassword))

function Esc([string]$s) { [Security.SecurityElement]::Escape($s) }
$envVars = [ordered]@{
    "ASPNETCORE_ENVIRONMENT"           = "Sandbox"
    "ConnectionStrings__MyShop"        = $SqlConnectionString
    "Jwt__Key"                         = $secrets.JwtKey
    "Auth__PlatformTotpSecret"         = $secrets.PlatformTotpSecret
    "Sandbox__Enabled"                 = "true"
    "Sandbox__PlatformPassword"        = $plain
    "Sandbox__PublicBaseUrl"           = $PublicBaseUrl
    "Sandbox__PlatformAllowedCidrs"    = $PlatformAllowedCidrs
    "Storage__Root"                    = "$InstallRoot\data\files"
}
$envXml = ($envVars.GetEnumerator() | ForEach-Object { "          <environmentVariable name=`"$($_.Key)`" value=`"$(Esc $_.Value)`" />" }) -join "`r`n"
@"
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <location path="." inheritInChildApplications="false">
    <system.webServer>
      <handlers><add name="aspNetCore" path="*" verb="*" modules="AspNetCoreModuleV2" resourceType="Unspecified" /></handlers>
      <aspNetCore processPath="dotnet" arguments=".\MyShop.Api.dll" stdoutLogEnabled="false" stdoutLogFile="$InstallRoot\logs\stdout" hostingModel="inprocess">
        <environmentVariables>
$envXml
        </environmentVariables>
      </aspNetCore>
      <security><requestFiltering><requestLimits maxAllowedContentLength="8388608" /></requestFiltering></security>
      <httpProtocol><customHeaders><remove name="X-Powered-By" /></customHeaders></httpProtocol>
    </system.webServer>
  </location>
</configuration>
"@ | Set-Content "$InstallRoot\api\web.config" -Encoding UTF8
& icacls "$InstallRoot\api\web.config" /inheritance:r /grant:r "BUILTIN\Administrators:F" "NT AUTHORITY\SYSTEM:F" "IIS AppPool\$($SiteName):R" | Out-Null

Step "5/8 Database migrations"
$env:ConnectionStrings__MyShop = $SqlConnectionString
& dotnet "$InstallRoot\migrator\MyShop.DbMigrator.dll"
if ($LASTEXITCODE -ne 0) { throw "Database migration failed." }
Remove-Item Env:\ConnectionStrings__MyShop

Step "6/8 IIS application pool and site"
if (-not (Test-Path "IIS:\AppPools\$SiteName")) { New-WebAppPool $SiteName | Out-Null }
Set-ItemProperty "IIS:\AppPools\$SiteName" -Name managedRuntimeVersion -Value ""
Set-ItemProperty "IIS:\AppPools\$SiteName" -Name startMode -Value AlwaysRunning
Set-ItemProperty "IIS:\AppPools\$SiteName" -Name processModel.idleTimeout -Value ([TimeSpan]::Zero)
Set-ItemProperty "IIS:\AppPools\$SiteName" -Name recycling.periodicRestart.time -Value ([TimeSpan]::Zero)
if (-not (Get-Website -Name $SiteName -ErrorAction SilentlyContinue)) {
    New-Website -Name $SiteName -PhysicalPath "$InstallRoot\api" -ApplicationPool $SiteName -Port $Port -HostHeader $HostName | Out-Null
} else {
    Set-ItemProperty "IIS:\Sites\$SiteName" -Name physicalPath -Value "$InstallRoot\api"
}
Set-ItemProperty "IIS:\Sites\$SiteName" -Name applicationDefaults.preloadEnabled -Value $true
& icacls "$InstallRoot\data" /grant "IIS AppPool\$($SiteName):(OI)(CI)M" | Out-Null
& icacls "$InstallRoot\api" /grant "IIS AppPool\$($SiteName):(OI)(CI)RX" | Out-Null
Start-WebAppPool $SiteName -ErrorAction SilentlyContinue; Start-WebSite $SiteName

Step "7/8 Waiting for the sandbox to seed the five demo shops (first start: about 1 minute)"
$health = "http://localhost:$Port/health/ready"
$ok = $false
for ($i = 0; $i -lt 60 -and -not $ok; $i++) {
    try { $ok = (Invoke-WebRequest $health -UseBasicParsing -Headers @{ Host = $(if ($HostName) { $HostName } else { "localhost" }) } -TimeoutSec 5).StatusCode -eq 200 } catch { Start-Sleep 5 }
}
if (-not $ok) { throw "The site did not become ready. Check Event Viewer > Application, and set stdoutLogEnabled=true in $InstallRoot\api\web.config." }

Step "8/8 Done"
Write-Host "Platform console : $PublicBaseUrl/platform"
Write-Host "Operator sign-in : operator@platform.myshop.test + the password you entered"
Write-Host "Authenticator    : add secret $($secrets.PlatformTotpSecret) to an authenticator app (kept in $secretsFile, administrators only)"
Write-Host "Seed tool        : dotnet $InstallRoot\seed\MyShop.Seed.dll list|reset <code|all>|invite <code> [persona] [days]  (set ConnectionStrings__MyShop first)"
