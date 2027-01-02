param(
  [ValidateSet("activate", "verifyExisting", "writeSavedIni")]
  [string]$Mode = "activate",
  [string]$SerialKey = "",
  [string]$SchoolName = "",
  [string]$SchoolId = "",
  [string]$OutFile = ""
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$projectId  = "manifest-classifier-43zd3"
$databaseId = "ai-studio-duplicatepayroll-2cd13487-a861-4696-8782-75370a806e01"
$apiKey     = "AIzaSyBz_9LdpNDGEfF40vAZe6SXaOeNff7HSRk"
$baseUrl    = "https://firestore.googleapis.com/v1/projects/$projectId/databases/$databaseId"

$appDataDir = Join-Path $env:APPDATA "Human Resource Management Software"
$licenseFile = Join-Path $appDataDir "license.dat"

$handoffMagic = [System.Text.Encoding]::ASCII.GetBytes("PRG-HO-V3`0")
$safeStorageMagic = [System.Text.Encoding]::ASCII.GetBytes("PRG-SS-V3`0")

function Read-Reg64Value {
  param([string]$SubKey, [string]$ValueName)
  try {
    $regBase = [Microsoft.Win32.RegistryKey]::OpenBaseKey(
      [Microsoft.Win32.RegistryHive]::LocalMachine,
      [Microsoft.Win32.RegistryView]::Registry64
    )
    try {
      $key = $regBase.OpenSubKey($SubKey)
      if ($null -ne $key) {
        try {
          $val = $key.GetValue($ValueName)
          if ($null -ne $val) {
            return ([string]$val).Trim().ToUpperInvariant()
          }
        } finally {
          $key.Dispose()
        }
      }
    } finally {
      $regBase.Dispose()
    }
  } catch {}
  return ""
}

# Read-only hardware fingerprint matching desktop/license-guard.cjs (PRG-HW-V3) byte-for-byte
# Uses Registry64 read-only keys only (no WMI/CIM queries).
function Get-MachineFingerprint {
  $machineGuid = Read-Reg64Value -SubKey "SOFTWARE\Microsoft\Cryptography" -ValueName "MachineGuid"
  $sysMfg      = Read-Reg64Value -SubKey "HARDWARE\DESCRIPTION\System\BIOS" -ValueName "SystemManufacturer"
  $sysProd     = Read-Reg64Value -SubKey "HARDWARE\DESCRIPTION\System\BIOS" -ValueName "SystemProductName"
  $boardProd   = Read-Reg64Value -SubKey "HARDWARE\DESCRIPTION\System\BIOS" -ValueName "BaseBoardProduct"
  $cpuName     = Read-Reg64Value -SubKey "HARDWARE\DESCRIPTION\System\CentralProcessor\0" -ValueName "ProcessorNameString"

  if (-not [string]::IsNullOrWhiteSpace($machineGuid) -or
      -not [string]::IsNullOrWhiteSpace($sysMfg) -or
      -not [string]::IsNullOrWhiteSpace($sysProd) -or
      -not [string]::IsNullOrWhiteSpace($boardProd) -or
      -not [string]::IsNullOrWhiteSpace($cpuName)) {
    $rawHw = "PRG-HW-V3|$machineGuid|$sysMfg|$sysProd|$boardProd|$cpuName"
  } else {
    $hostName = ([string]$env:COMPUTERNAME).Trim().ToUpperInvariant()
    $procId   = ([string]$env:PROCESSOR_IDENTIFIER).Trim().ToUpperInvariant()
    $arch     = if ([Environment]::Is64BitOperatingSystem) { "x64" } else { "ia32" }
    $rawHw = "PRG-HW-V3|FALLBACK|$hostName|$procId|$arch"
  }

  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $hashBytes = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($rawHw))
    return ([BitConverter]::ToString($hashBytes) -replace '-', '').ToLowerInvariant()
  } finally {
    $sha.Dispose()
  }
}

function Get-ReceiptIntegrity {
  param(
    [string]$Serial,
    [string]$SchoolIdUpper,
    [string]$Fingerprint,
    [string]$Token,
    [string]$ActivatedAt
  )
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $keyMaterial = "PRG-SEAL-V2|$Fingerprint|E9F4A7C281B63D50"
    $hmacKey = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($keyMaterial))
    $hmac = New-Object System.Security.Cryptography.HMACSHA256 -ArgumentList @(,$hmacKey)
    try {
      $msg = "PRG-V2|$Serial|$SchoolIdUpper|$Fingerprint|$Token|$ActivatedAt"
      $sigBytes = $hmac.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($msg))
      return ([BitConverter]::ToString($sigBytes) -replace '-', '').ToLowerInvariant()
    } finally {
      $hmac.Dispose()
    }
  } finally {
    $sha.Dispose()
  }
}

function Get-VerifiedIntegrity {
  param(
    [string]$Serial,
    [string]$Fingerprint,
    [string]$Token,
    [string]$LastVerifiedAt
  )
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $keyMaterial = "PRG-SEAL-V2|$Fingerprint|E9F4A7C281B63D50"
    $hmacKey = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($keyMaterial))
    $hmac = New-Object System.Security.Cryptography.HMACSHA256 -ArgumentList @(,$hmacKey)
    try {
      $msg = "PRG-VER-V2|$Serial|$Fingerprint|$Token|$LastVerifiedAt"
      $sigBytes = $hmac.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($msg))
      return ([BitConverter]::ToString($sigBytes) -replace '-', '').ToLowerInvariant()
    } finally {
      $hmac.Dispose()
    }
  } finally {
    $sha.Dispose()
  }
}

function New-ActivationToken {
  $alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
  $bytes = New-Object byte[] 48
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  $chars = for ($i = 0; $i -lt $bytes.Length; $i++) {
    $alphabet[$bytes[$i] % $alphabet.Length]
  }
  return (-join $chars)
}

function Test-BytePrefix {
  param([byte[]]$Data, [byte[]]$Prefix)
  if ($null -eq $Data -or $Data.Length -le $Prefix.Length) { return $false }
  for ($i = 0; $i -lt $Prefix.Length; $i++) {
    if ($Data[$i] -ne $Prefix[$i]) { return $false }
  }
  return $true
}

function Read-LocalLicenseStatus {
  if (-not (Test-Path -LiteralPath $licenseFile)) {
    return @{ kind = "missing"; receipt = $null }
  }
  try {
    $raw = [System.IO.File]::ReadAllBytes($licenseFile)
  } catch {
    return @{ kind = "missing"; receipt = $null }
  }
  if (Test-BytePrefix -Data $raw -Prefix $safeStorageMagic) {
    # Already upgraded and encrypted in-place by the Electron app via Windows DPAPI safeStorage
    return @{ kind = "app_sealed"; receipt = $null }
  }
  if (Test-BytePrefix -Data $raw -Prefix $handoffMagic) {
    try {
      $len = $raw.Length - $handoffMagic.Length
      $jsonBytes = New-Object byte[] $len
      [Array]::Copy($raw, $handoffMagic.Length, $jsonBytes, 0, $len)
      $json = [System.Text.Encoding]::UTF8.GetString($jsonBytes)
      return @{ kind = "handoff"; receipt = ($json | ConvertFrom-Json) }
    } catch {
      return @{ kind = "invalid"; receipt = $null }
    }
  }
  return @{ kind = "invalid"; receipt = $null }
}

# Saves signed handoff receipt (no registry writes).
# On first launch, the Electron app validates the hardware-bound HMAC and seals it into native Windows DPAPI (safeStorage).
function Save-LocalHandoffLicense {
  param(
    [string]$Serial,
    [string]$CleanSchoolName,
    [string]$SchoolIdUpper,
    [string]$Fingerprint,
    [string]$Token,
    [string]$ActivatedAt
  )
  $nowIso = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  $integrity = Get-ReceiptIntegrity -Serial $Serial -SchoolIdUpper $SchoolIdUpper -Fingerprint $Fingerprint -Token $Token -ActivatedAt $ActivatedAt
  $verifiedIntegrity = Get-VerifiedIntegrity -Serial $Serial -Fingerprint $Fingerprint -Token $Token -LastVerifiedAt $nowIso
  $payload = @{
    v = 2
    serial = $Serial
    schoolName = $CleanSchoolName
    schoolId = $SchoolIdUpper
    machineFingerprint = $Fingerprint
    activationToken = $Token
    activatedAt = $ActivatedAt
    integrity = $integrity
    lastVerifiedAt = $nowIso
    verifiedIntegrity = $verifiedIntegrity
  } | ConvertTo-Json -Depth 5 -Compress

  $jsonBytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
  $outBytes = New-Object byte[] ($handoffMagic.Length + $jsonBytes.Length)
  [Array]::Copy($handoffMagic, 0, $outBytes, 0, $handoffMagic.Length)
  [Array]::Copy($jsonBytes, 0, $outBytes, $handoffMagic.Length, $jsonBytes.Length)

  if (-not (Test-Path -LiteralPath $appDataDir)) {
    $null = New-Item -Path $appDataDir -ItemType Directory -Force
  }
  $tmpFile = "$licenseFile.tmp"
  [System.IO.File]::WriteAllBytes($tmpFile, $outBytes)
  Move-Item -LiteralPath $tmpFile -Destination $licenseFile -Force
}

function Remove-LocalLicense {
  try {
    if (Test-Path -LiteralPath $licenseFile) {
      Remove-Item -LiteralPath $licenseFile -Force -ErrorAction SilentlyContinue
    }
  } catch {}
}

function Test-LocalReceiptValid {
  param($Receipt, [string]$CurrentFp)
  if ($null -eq $Receipt) { return $false }
  if ([int]$Receipt.v -ne 2) { return $false }
  $rSerial = [string]$Receipt.serial
  $rSchoolId = ([string]$Receipt.schoolId).Trim().ToUpperInvariant()
  $rFp = [string]$Receipt.machineFingerprint
  $rToken = [string]$Receipt.activationToken
  $rAt = [string]$Receipt.activatedAt
  $rIntegrity = [string]$Receipt.integrity

  if ($rSerial -notmatch '^PRG-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$') { return $false }
  if ($rFp -ne $CurrentFp) { return $false }
  if ($rToken -notmatch '^[A-Za-z0-9]{32,64}$') { return $false }
  if ([string]::IsNullOrWhiteSpace($rAt)) { return $false }

  $expected = Get-ReceiptIntegrity -Serial $rSerial -SchoolIdUpper $rSchoolId -Fingerprint $rFp -Token $rToken -ActivatedAt $rAt
  return ($rIntegrity -eq $expected)
}

$currentFp = Get-MachineFingerprint

if ($Mode -eq "writeSavedIni") {
  $local = Read-LocalLicenseStatus
  if ($local.kind -ne "handoff" -or -not (Test-LocalReceiptValid -Receipt $local.receipt -CurrentFp $currentFp)) {
    exit 1
  }
  if ([string]::IsNullOrWhiteSpace($OutFile)) {
    exit 2
  }
  $sName = ([string]$local.receipt.schoolName).Trim() -replace '[\r\n]+', ' '
  $sId = ([string]$local.receipt.schoolId).Trim().ToUpperInvariant() -replace '[\r\n]+', ''
  $sKey = ([string]$local.receipt.serial).Trim().ToUpperInvariant() -replace '[\r\n]+', ''
  $iniBody = "[Saved]`r`nSchoolName=$sName`r`nSchoolId=$sId`r`nSerialKey=$sKey`r`n"
  [System.IO.File]::WriteAllText($OutFile, $iniBody, [System.Text.Encoding]::Unicode)
  exit 0
}

if ($Mode -eq "verifyExisting") {
  $local = Read-LocalLicenseStatus
  if ($local.kind -eq "app_sealed") {
    # Electron already sealed license.dat using native DPAPI safeStorage and enforces online checks on launch.
    Write-Output "VERIFIED_SILENT_SEALED"
    exit 0
  }
  if ($local.kind -ne "handoff" -or -not (Test-LocalReceiptValid -Receipt $local.receipt -CurrentFp $currentFp)) {
    Write-Output "Activation verification failed. This PC does not hold a valid hardware-bound license. Please run the interactive installer with your Serial Number."
    exit 14
  }

  $localReceipt = $local.receipt
  $sn = ([string]$localReceipt.serial).Trim().ToUpperInvariant()
  $getUri = "$baseUrl/documents/serial_keys/${sn}?key=$apiKey"
  try {
    $doc = Invoke-RestMethod -Method Get -Uri $getUri -TimeoutSec 20
  } catch {
    $statusCode = $null
    try {
      if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
        $statusCode = [int]$_.Exception.Response.StatusCode
      }
    } catch {}
    if ($statusCode -eq 404) {
      Remove-LocalLicense
      Write-Output "Serial Number '$sn' is no longer registered. Installation aborted."
      exit 16
    }
    Write-Output "VERIFIED_SILENT_LOCAL:$sn"
    exit 0
  }

  $docStatus = ""
  $docFp = ""
  $docToken = ""
  $docSchoolId = ""
  try { $docStatus = [string]$doc.fields.status.stringValue } catch {}
  try { $docFp = [string]$doc.fields.machineFingerprint.stringValue } catch {}
  try { $docToken = [string]$doc.fields.activationToken.stringValue } catch {}
  try { $docSchoolId = ([string]$doc.fields.schoolId.stringValue).Trim().ToUpperInvariant() } catch {}

  if ($docStatus -ne "used" -or $docFp -ne $currentFp -or $docToken -ne [string]$localReceipt.activationToken -or $docSchoolId -ne ([string]$localReceipt.schoolId).ToUpperInvariant()) {
    Remove-LocalLicense
    Write-Output "This license was reactivated, transferred to another PC, or revoked. Please activate with a valid available Serial Number."
    exit 16
  }

  Write-Output "VERIFIED_SILENT:$sn"
  exit 0
}

# Interactive activation mode
if ([string]::IsNullOrWhiteSpace($SchoolName)) {
  $SchoolName = [string]$env:PRG_SCHOOL_NAME
}
if ([string]::IsNullOrWhiteSpace($SchoolId)) {
  $SchoolId = [string]$env:PRG_SCHOOL_ID
}
if ([string]::IsNullOrWhiteSpace($SerialKey)) {
  $SerialKey = [string]$env:PRG_SERIAL_KEY
}

$cleanSchoolName = ([string]$SchoolName).Trim() -replace '\s+', ' '
$cleanSchoolId   = ([string]$SchoolId).Trim() -replace '\s+', ''
$sn              = ([string]$SerialKey).Trim().ToUpper() -replace '\s+', ''

if ([string]::IsNullOrWhiteSpace($cleanSchoolName)) {
  Write-Output "Please enter your School Name before installing."
  exit 2
}
if ([string]::IsNullOrWhiteSpace($cleanSchoolId)) {
  Write-Output "Please enter your School ID before installing."
  exit 2
}
if ($cleanSchoolId -notmatch '^[A-Za-z0-9\-]+$') {
  Write-Output "Invalid School ID format. Please use letters, numbers, or hyphens only."
  exit 2
}
if ([string]::IsNullOrWhiteSpace($sn)) {
  Write-Output "Please enter your Serial Number before installing."
  exit 2
}
if ($sn -notmatch '^PRG-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$') {
  Write-Output "Invalid Serial Number format. Expected format: PRG-XXXX-XXXX-XXXX."
  exit 2
}

$inputSchoolNameNorm = $cleanSchoolName.ToUpperInvariant()
$inputSchoolIdNorm   = $cleanSchoolId.ToUpperInvariant()

$getUri = "$baseUrl/documents/serial_keys/${sn}?key=$apiKey"

try {
  $doc = Invoke-RestMethod -Method Get -Uri $getUri -TimeoutSec 20
} catch {
  $statusCode = $null
  try {
    if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
      $statusCode = [int]$_.Exception.Response.StatusCode
    }
  } catch {}

  if ($statusCode -eq 404) {
    Write-Output "Serial Number '$sn' was not found. Please verify the code and try again."
    exit 3
  }
  if ($null -eq $statusCode) {
    Write-Output "Internet connection required. Unable to reach the online Serial Number verification server."
    exit 4
  }
  Write-Output "Online verification error (HTTP $statusCode). Please try again."
  exit 5
}

$status = ""
$docFp = ""
$docToken = ""
$docUsedMachine = ""
try { $status = [string]$doc.fields.status.stringValue } catch {}
try { $docFp = [string]$doc.fields.machineFingerprint.stringValue } catch {}
try { $docToken = [string]$doc.fields.activationToken.stringValue } catch {}
try { $docUsedMachine = [string]$doc.fields.usedMachine.stringValue } catch {}

$storedSchoolName = ""
$storedSchoolId = ""
try {
  if ($doc.fields.schoolName -and $doc.fields.schoolName.stringValue) {
    $storedSchoolName = ([string]$doc.fields.schoolName.stringValue).Trim() -replace '\s+', ' '
  }
} catch {}
try {
  if ($doc.fields.schoolId -and $doc.fields.schoolId.stringValue) {
    $storedSchoolId = ([string]$doc.fields.schoolId.stringValue).Trim() -replace '\s+', ''
  }
} catch {}

if ([string]::IsNullOrWhiteSpace($storedSchoolName) -or [string]::IsNullOrWhiteSpace($storedSchoolId)) {
  Write-Output "This Serial Number is not assigned to a School Name and School ID yet. Please ask the software owner to update or reissue this key."
  exit 11
}

if (($storedSchoolName.ToUpperInvariant() -ne $inputSchoolNameNorm) -or ($storedSchoolId.ToUpperInvariant() -ne $inputSchoolIdNorm)) {
  Write-Output "The School Name or School ID does not match Serial Number '$sn'. Please double-check all three entries and try again."
  exit 12
}

if ($status -eq "revoked") {
  Write-Output "Serial Number '$sn' has been revoked. Please request an active Serial Number."
  exit 7
}

if ($status -eq "used") {
  $local = Read-LocalLicenseStatus
  $sameHardwarePc = (-not [string]::IsNullOrWhiteSpace($docFp)) -and
    ($docFp -eq $currentFp) -and
    ($docToken -match '^[A-Za-z0-9]{32,64}$')

  if ($sameHardwarePc) {
    $preservedAt = ""
    if ($local.kind -eq "handoff" -and (Test-LocalReceiptValid -Receipt $local.receipt -CurrentFp $currentFp) -and -not [string]::IsNullOrWhiteSpace([string]$local.receipt.activatedAt)) {
      $preservedAt = [string]$local.receipt.activatedAt
    } else {
      try { $preservedAt = [string]$doc.fields.usedAt.timestampValue } catch {}
    }
    if ([string]::IsNullOrWhiteSpace($preservedAt)) {
      $preservedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    }
    Save-LocalHandoffLicense -Serial $sn -CleanSchoolName $storedSchoolName -SchoolIdUpper $inputSchoolIdNorm -Fingerprint $currentFp -Token $docToken -ActivatedAt $preservedAt
    Write-Output "VERIFIED_EXISTING:$sn"
    exit 0
  }

  $pcHint = if ([string]::IsNullOrWhiteSpace($docUsedMachine)) { "another PC" } else { "PC '$docUsedMachine'" }
  Write-Output "Serial Number '$sn' is already locked to $pcHint. Each key can only be used on one PC unless reactivated by the software owner."
  exit 6
}

if ($status -ne "available") {
  Write-Output "Serial Number '$sn' is not active for installation."
  exit 8
}

$currentCount = 0
try {
  if ($doc.fields.activationCount.integerValue) {
    $currentCount = [int]$doc.fields.activationCount.integerValue
  }
} catch {}
$nextCount = $currentCount + 1

$pcName = ([string]$env:COMPUTERNAME -replace '[^a-zA-Z0-9_\-\s]', '').Trim()
if ([string]::IsNullOrWhiteSpace($pcName)) {
  $pcName = "Windows-PC"
}
if ($pcName.Length -gt 60) {
  $pcName = $pcName.Substring(0, 60)
}

$activationToken = New-ActivationToken
$activatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")

$commitBody = @{
  writes = @(
    @{
      update = @{
        name = "projects/$projectId/databases/$databaseId/documents/serial_keys/$sn"
        fields = @{
          status = @{ stringValue = "used" }
          usedMachine = @{ stringValue = $pcName }
          machineFingerprint = @{ stringValue = $currentFp }
          activationToken = @{ stringValue = $activationToken }
          activationCount = @{ integerValue = [string]$nextCount }
        }
      }
      updateMask = @{
        fieldPaths = @("status", "usedMachine", "machineFingerprint", "activationToken", "activationCount")
      }
      updateTransforms = @(
        @{ fieldPath = "usedAt"; setToServerValue = "REQUEST_TIME" },
        @{ fieldPath = "updatedAt"; setToServerValue = "REQUEST_TIME" }
      )
      currentDocument = @{
        updateTime = [string]$doc.updateTime
      }
    }
  )
} | ConvertTo-Json -Depth 10 -Compress

$commitUri = "$baseUrl/documents:commit?key=$apiKey"

try {
  $null = Invoke-RestMethod -Method Post -Uri $commitUri -ContentType "application/json; charset=utf-8" -Body ([System.Text.Encoding]::UTF8.GetBytes($commitBody)) -TimeoutSec 20
} catch {
  $commitCode = $null
  try {
    if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
      $commitCode = [int]$_.Exception.Response.StatusCode
    }
  } catch {}
  if ($commitCode -eq 400 -or $commitCode -eq 409) {
    Write-Output "This Serial Number was just claimed on another PC or changed. Please use another key or ask the owner to reactivate it."
    exit 9
  }
  Write-Output "Unable to complete online activation. Please check your internet connection and try again."
  exit 10
}

Save-LocalHandoffLicense -Serial $sn -CleanSchoolName $storedSchoolName -SchoolIdUpper $inputSchoolIdNorm -Fingerprint $currentFp -Token $activationToken -ActivatedAt $activatedAt

Write-Output "VERIFIED:$sn"
exit 0
