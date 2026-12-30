# OpenAI Secure MCP Tunnel

This plugin exposes a local MCP server over STDIO. OpenAI's `tunnel-client` can launch that server as its STDIO child and make it reachable through a Secure MCP Tunnel. The plugin itself does not need an HTTP listener or an inbound firewall rule.

## Prerequisites

- Windows 10/11
- Node.js 20 or newer and npm
- The Local Manager plugin built locally
- The official OpenAI `tunnel-client` binary installed and available in PATH
- A provisioned OpenAI tunnel ID and a runtime API key with Tunnels Read + Use permissions

Download `tunnel-client` from the [official releases](https://github.com/openai/tunnel-client/releases/latest) or the OpenAI Platform Tunnels page. Follow the [OpenAI Secure MCP Tunnel guide](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) for tunnel provisioning, organization/workspace association, and ChatGPT connector setup.

## Configure the local profile

Open PowerShell in the plugin directory and build the MCP server:

```powershell
npm install
npm run build
```

The setup and run scripts prompt for the runtime key using PowerShell's secure input. The key is passed to the child process through the current process environment; it is not written to the profile or repository. Do not paste it into ChatGPT, a command argument, a repository file, or a screenshot.

Run the setup script with the tunnel ID created in OpenAI Platform:

```powershell
.\scripts\setup-secure-mcp-tunnel.ps1 -TunnelId "tunnel_..."
```

The script creates the `local-manager` profile using the official `sample_mcp_stdio_local` template and runs `tunnel-client doctor`. It does not create an OpenAI tunnel or store credentials in this repository. The profile is stored in tunnel-client's user configuration directory.

If `tunnel-client` is not in PATH, pass its full executable path:

```powershell
.\scripts\setup-secure-mcp-tunnel.ps1 -TunnelId "tunnel_..." -TunnelClientCommand "C:\Tools\tunnel-client.exe"
```

## Start the tunnel

In the same PowerShell session, with `CONTROL_PLANE_API_KEY` still set:

```powershell
.\scripts\run-secure-mcp-tunnel.ps1
```

Keep this process running while using the connector. Stop it with Ctrl+C. Only one active tunnel-client instance should use a given tunnel ID for this STDIO server.

To use another PowerShell session, run the script there and enter the key again at its secure prompt. Avoid persisting the key in shell profiles or plaintext files.

## Connect ChatGPT

1. Open ChatGPT settings and go to Plugins/Connectors.
2. Add a custom MCP server and select **Connection: Tunnel**.
3. Select the same tunnel or enter its tunnel ID.
4. Complete the connector authentication and install the connector.
5. With the local tunnel client running, test a low-risk tool such as `get_environment`.

The tunnel must belong to the correct OpenAI organization/workspace and the connector operator must have permission to use it. A configured local profile alone does not mean the ChatGPT connector is installed or working.

## Security

The runtime key is separate from any OpenAI admin key. The long-running client needs a restricted runtime key; do not use an admin key for it. Never commit either key.

The `run_powershell` tool can execute arbitrary PowerShell scripts with the Windows account's permissions. Elevated operations may trigger UAC. Install this connector only in a workspace and on a machine where that level of access is intended. Review tool calls and approve UAC prompts deliberately.
