[CmdletBinding()]
param(
    [string]$TunnelClientCommand = "tunnel-client",
    [string]$Profile = "local-manager"
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($env:CONTROL_PLANE_API_KEY)) {
    $secureKey = Read-Host "OpenAI tunnel runtime API key" -AsSecureString
    $keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
    try {
        $env:CONTROL_PLANE_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
        $secureKey.Dispose()
    }
}

if (-not (Get-Command $TunnelClientCommand -ErrorAction SilentlyContinue)) {
    throw "tunnel-client was not found. Install it and add it to PATH, or pass -TunnelClientCommand with its full path."
}

& $TunnelClientCommand run --profile $Profile
exit $LASTEXITCODE
