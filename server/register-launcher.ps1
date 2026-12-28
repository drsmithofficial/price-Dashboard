param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$key = 'HKCU:\Software\Classes\swm-rates'
$folder = Join-Path $env:LOCALAPPDATA 'Programs\SWM Rates Portal'
$exe = Join-Path $folder 'SWM Rates Portal.exe'
$command = '"{0}" "%1"' -f $exe
$installed = Test-Path -LiteralPath $key

# Only manage our own registration. Never change HTML associations or sign-in settings.
if ($installed) {
    $current = (Get-Item -LiteralPath "$key\shell\open\command").GetValue('')
    if ($current -ne $command) { throw 'The swm-rates link is already used by another application.' }
} elseif (Test-Path -LiteralPath 'Registry::HKEY_CLASSES_ROOT\swm-rates') {
    throw 'The swm-rates link is already registered for this computer.'
}

if ($Uninstall) {
    if ($installed) {
        Remove-Item -LiteralPath $key -Recurse
        if (Test-Path -LiteralPath $exe) { Remove-Item -LiteralPath $exe }
    }
    Write-Output 'On-demand launch is disabled for this account.'
    return
}

if (!$installed -and (Test-Path -LiteralPath $exe)) { throw "A file already exists at $exe." }
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$script = (Get-Item -LiteralPath (Join-Path $PSScriptRoot 'launch.mjs')).FullName
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
$source = Join-Path $PSScriptRoot 'PortalLauncher.cs'
[void][IO.Directory]::CreateDirectory($folder)
& $compiler /nologo /target:winexe /optimize+ "/out:$exe" $source
if ($LASTEXITCODE -ne 0) { throw 'Could not build the SWM launcher.' }

if (!$installed) { [void](New-Item -Path "$key\shell\open\command" -Force) }
Set-Item -LiteralPath "$key\shell\open\command" -Value $command
Set-Item -LiteralPath $key -Value 'URL:SWM Rates Portal'
Set-ItemProperty -LiteralPath $key -Name 'URL Protocol' -Value ''
Set-ItemProperty -LiteralPath $key -Name 'NodePath' -Value $node
Set-ItemProperty -LiteralPath $key -Name 'LaunchPath' -Value $script
Write-Output 'On-demand launch is enabled for this account.'
