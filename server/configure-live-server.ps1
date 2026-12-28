param(
    [string]$WorkspaceRoot = (Split-Path -Parent $PSScriptRoot),
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
# Live Server reads the open workspace's settings, even for nested repositories.
$workspace = (Get-Item -LiteralPath $WorkspaceRoot).FullName.TrimEnd('\') + '\'
$project = (Get-Item -LiteralPath (Split-Path -Parent $PSScriptRoot)).FullName.TrimEnd('\') + '\'
if (!$project.StartsWith($workspace, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Select the VS Code workspace that contains the SWM portal.'
}
$prefix = '/' + $project.Substring($workspace.Length).Replace('\', '/')
$launcher = Join-Path $env:LOCALAPPDATA 'Programs\SWM Rates Portal\SWM Rates Portal.exe'
$command = "$launcher --live-server=$prefix"
$setting = 'liveServer.settings.AdvanceCustomBrowserCmdLine'
$folder = Join-Path $workspace '.vscode'
$path = Join-Path $folder 'settings.json'
$settings = [pscustomobject]@{}
if (Test-Path -LiteralPath $path) {
    $settings = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json
}

if ($Uninstall) {
    if ($settings.$setting -eq $command) {
        $settings.PSObject.Properties.Remove($setting)
    } else {
        return
    }
} else {
    if ($settings.$setting -and $settings.$setting -ne $command) {
        throw "This workspace already has a custom Live Server browser in $path."
    }
    if ($settings.'liveServer.settings.CustomBrowser' -or $settings.'liveServer.settings.NoBrowser') {
        throw "Check the workspace's existing Live Server browser preference in $path."
    }
    if ($launcher.Contains('--') -or $prefix.Contains('--')) {
        throw 'Live Server splits its command at each double hyphen. Use a workspace path without double hyphens.'
    }
    & (Join-Path $PSScriptRoot 'register-launcher.ps1')
    if ($settings.$setting -eq $command) { return }
    $settings | Add-Member -MemberType NoteProperty -Name $setting -Value $command -Force
    [void][IO.Directory]::CreateDirectory($folder)
}
$json = ConvertTo-Json -InputObject $settings -Depth 100
[IO.File]::WriteAllText($path, $json + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
Write-Output "Updated Live Server in $path"
