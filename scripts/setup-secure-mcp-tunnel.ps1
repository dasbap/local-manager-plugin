[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^tunnel_[A-Za-z0-9_-]+$')]
    [string]$TunnelId,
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

$pluginRoot = Split-Path -Parent $PSScriptRoot
$serverPath = [System.IO.Path]::GetFullPath((Join-Path $pluginRoot "dist/index.js"))

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js was not found in PATH. Install Node.js 20 or newer."
}

if (-not (Test-Path -LiteralPath $serverPath -PathType Leaf)) {
    throw "Compiled MCP server not found at '$serverPath'. Run npm install and npm run build first."
}

if (-not (Get-Command $TunnelClientCommand -ErrorAction SilentlyContinue)) {
    throw "tunnel-client was not found. Install it and add it to PATH, or pass -TunnelClientCommand with its full path."
}

# tunnel-client parses this command string itself. Forward slashes prevent it
# from treating Windows path separators as escapes while Node accepts them.
$serverPathForCommand = $serverPath.Replace('\', '/')
$mcpCommand = 'node "' + $serverPathForCommand + '"'

& $TunnelClientCommand init --sample sample_mcp_stdio_local --profile $Profile --tunnel-id $TunnelId --mcp-command $mcpCommand
if ($LASTEXITCODE -ne 0) {
    throw "tunnel-client init failed with exit code $LASTEXITCODE."
}

& $TunnelClientCommand doctor --profile $Profile --explain
if ($LASTEXITCODE -ne 0) {
    throw "tunnel-client doctor failed with exit code $LASTEXITCODE."
}

Write-Host "Profile '$Profile' configured. Start it with:"
Write-Host "& '$TunnelClientCommand' run --profile '$Profile'"
