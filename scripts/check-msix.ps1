# Signs a Store package with a throwaway certificate, installs it, and opens a Markdown file with it.
# For CI only: it trusts the certificate on the machine it runs on. The .cer lands beside the package.
param([Parameter(Mandatory)][string]$Package)
$ErrorActionPreference = 'Stop'

$publisher = 'CN=Clumsy Development'
$cert = New-SelfSignedCertificate -Type Custom -Subject $publisher -KeyUsage DigitalSignature `
  -CertStoreLocation 'Cert:\CurrentUser\My' `
  -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
$cer = Join-Path (Split-Path (Resolve-Path $Package)) 'Clumsy-test.cer'
Export-Certificate -Cert $cert -FilePath $cer | Out-Null
Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' | Out-Null

$signtool = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\10.*\x64\signtool.exe' |
  Sort-Object { [version]$_.Directory.Parent.Name } | Select-Object -Last 1
& $signtool.FullName sign /fd SHA256 /sha1 $cert.Thumbprint $Package
if ($LASTEXITCODE -ne 0) { throw 'Could not sign the package' }

Add-AppxPackage -Path $Package
$installed = Get-AppxPackage -Name 'Clumsy.Development'
if (-not $installed) { throw 'The package did not install' }

$note = Join-Path $env:TEMP 'clumsy-msix-check.md'
'# Hello' | Set-Content $note
Start-Process "shell:AppsFolder\$($installed.PackageFamilyName)!Clumsy" -ArgumentList "`"$note`""

$recent = Join-Path $env:LOCALAPPDATA "Packages\$($installed.PackageFamilyName)\LocalCache\Roaming\com.ry4nolson.clumsy\recent-files.json"
$deadline = (Get-Date).AddSeconds(60)
$opened = $false
while ((Get-Date) -lt $deadline) {
  if ((Test-Path $recent) -and "$(Get-Content $recent -Raw)".Contains('clumsy-msix-check.md')) { $opened = $true; break }
  Start-Sleep -Seconds 2
}
$process = Get-Process clumsy -ErrorAction SilentlyContinue
if (-not $process) { throw 'Clumsy is not running' }
if ($process[0].Path -notlike '*\WindowsApps\*') { throw "Clumsy ran from $($process[0].Path)" }
if (-not $opened) { throw 'Clumsy did not open the file' }
Write-Host "Opened a file from $($process[0].Path)"
$process | Stop-Process
Remove-AppxPackage $installed.PackageFullName
