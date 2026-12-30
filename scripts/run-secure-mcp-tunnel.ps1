[CmdletBinding()]
param(
    [string]$TunnelClientCommand = "tunnel-client",
    [string]$Profile = "local-manager"
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($env:CONTROL_PLANE_API_KEY)) {
    throw "CONTROL_PLANE_API_KEY is missing. Set the runtime key in this PowerShell session."
}

if (-not (Get-Command $TunnelClientCommand -ErrorAction SilentlyContinue)) {
    throw "tunnel-client was not found. Install it and add it to PATH, or pass -TunnelClientCommand with its full path."
}

& $TunnelClientCommand run --profile $Profile
exit $LASTEXITCODE
