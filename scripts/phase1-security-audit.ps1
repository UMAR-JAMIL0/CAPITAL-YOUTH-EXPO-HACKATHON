[CmdletBinding()]
param(
    [string]$Root
)

$ErrorActionPreference = 'Stop'
$scriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
if ([string]::IsNullOrWhiteSpace($Root)) { $Root = Split-Path -Parent $scriptRoot }
$excludedDirectories = @('.git', 'node_modules', '.next', 'dist', 'build')
$excludedFiles = @('.env.local', '.env', '*.pem', '*.key')
$secretPatterns = @(
    @{ Name = 'ScrapeBadger key assignment'; Pattern = '(?im)^\s*SCRAPEBADGER_API_KEY\s*=[ \t]*(?!$|replace-locally|optional|your[_-]|<)[^\r\n]+' },
    @{ Name = 'Makerend key assignment'; Pattern = '(?im)^\s*MAKEREND_API_KEY\s*=[ \t]*(?!$|replace-locally|optional|your[_-]|<)[^\r\n]+' },
    @{ Name = 'Generic secret assignment'; Pattern = '(?im)^\s*(?:API_KEY|SECRET|TOKEN|PASSWORD|PRIVATE_KEY)\s*=[ \t]*(?!$|replace-locally|optional|your[_-]|<)[^\r\n]+' },
    @{ Name = 'ScrapeBadger live key'; Pattern = 'sb_live_[A-Za-z0-9_]+' },
    @{ Name = 'OpenAI-style key'; Pattern = 'sk-[A-Za-z0-9]{20,}' },
    @{ Name = 'GitHub token'; Pattern = 'gh[pousr]_[A-Za-z0-9_]{20,}'
    }
)

function Test-ExcludedPath {
    param([string]$Path)
    $rootPrefix = $Root.TrimEnd('\', '/')
    $relative = $Path.Substring($rootPrefix.Length).TrimStart('\', '/')
    foreach ($directory in $excludedDirectories) {
        if ($relative -split '[\\/]' -contains $directory) { return $true }
    }
    foreach ($pattern in $excludedFiles) {
        if ([IO.Path]::GetFileName($Path) -like $pattern) { return $true }
    }
    return $false
}

$issues = @()
$tracked = @(Get-ChildItem -LiteralPath $Root -File -Recurse | Where-Object { -not (Test-ExcludedPath $_.FullName) })

foreach ($file in $tracked) {
    try { $content = Get-Content -LiteralPath $file.FullName -Raw -ErrorAction Stop } catch { continue }
    foreach ($rule in $secretPatterns) {
        $matches = [regex]::Matches($content, $rule.Pattern)
        foreach ($match in $matches) {
            $line = ($content.Substring(0, $match.Index) -split "`n").Count
            $issues += [pscustomobject]@{
                File = $file.FullName.Substring(($Root.TrimEnd('\', '/')).Length).TrimStart('\', '/')
                Line = $line
                Rule = $rule.Name
            }
        }
    }
}

$gitignore = Join-Path $Root '.gitignore'
$gitignoreText = if (Test-Path -LiteralPath $gitignore) { Get-Content -LiteralPath $gitignore -Raw } else { '' }
$ignoreChecks = [ordered]@{
    '.env.local ignored' = ($gitignoreText -match '(?m)^\.env\.local\s*$')
    '.env.* ignored' = ($gitignoreText -match '(?m)^\.env\.\*\s*$')
}

Write-Output 'Phase 1 security audit'
Write-Output ('Root: ' + $Root)
Write-Output ('Files scanned: ' + $tracked.Count)
Write-Output ''
Write-Output 'Ignore checks:'
foreach ($check in $ignoreChecks.GetEnumerator()) {
    Write-Output ('- ' + $check.Key + ': ' + ($(if ($check.Value) { 'PASS' } else { 'FAIL' })))
}

Write-Output ''
if ($issues.Count -eq 0) {
    Write-Output 'Secret-pattern scan: PASS (no matching values found outside excluded secret files).'
} else {
    Write-Output ('Secret-pattern scan: FAIL (' + $issues.Count + ' finding(s)).')
    foreach ($issue in $issues) {
        # Deliberately print only metadata; never print the matched value.
        Write-Output ('- ' + $issue.File + ':' + $issue.Line + ' [' + $issue.Rule + ']')
    }
}

if (($issues.Count -eq 0) -and ($ignoreChecks.Values -notcontains $false)) {
    exit 0
}
exit 1
