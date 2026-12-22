import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

const ROOTS = {
  project: "C:\\save\\perso\\mhfzz-overlay",
  rain: "C:\\Program Files\\Rain Frontier"
};

const server = new Server(
  { name: "local-manager", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

function execute(command, cwd, elevated, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!elevated) {
      const child = spawn("powershell.exe", [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        command
      ], { cwd, windowsHide: true });

      let stdout = "";
      let stderr = "";
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, timeoutMs);

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", data => stdout += data);
      child.stderr.on("data", data => stderr += data);
      child.on("error", error => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", code => {
        clearTimeout(timer);
        resolve({ exit_code: code, stdout, stderr, elevated: false, timed_out: timedOut });
      });
      return;
    }

    const id = randomUUID();
    const scriptPath = path.join(tmpdir(), `local-manager-${id}.ps1`);
    const resultPath = path.join(tmpdir(), `local-manager-${id}.json`);
    const quote = value => value.replace(/'/g, "''");
    const script = [
      "$ErrorActionPreference = 'Continue'",
      `Set-Location -LiteralPath '${quote(cwd)}'`,
      "try {",
      "  $output = & { " + command + " } 2>&1 | Out-String",
      "  $code = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } else { 0 }",
      `  [ordered]@{exit_code=$code;stdout=$output;stderr=''} | ConvertTo-Json -Compress | Set-Content -LiteralPath '${quote(resultPath)}' -Encoding UTF8`,
      "} catch {",
      `  [ordered]@{exit_code=1;stdout='';stderr=$_.Exception.Message} | ConvertTo-Json -Compress | Set-Content -LiteralPath '${quote(resultPath)}' -Encoding UTF8`,
      "}"
    ].join("\r\n");

    fs.writeFile(scriptPath, script, "utf8").then(() => {
      const launcher = `$p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File','${quote(scriptPath)}') -Verb RunAs -Wait -PassThru; exit $p.ExitCode`;
      const child = spawn("powershell.exe", ["-NoProfile", "-Command", launcher], { windowsHide: false });
      let stderr = "";
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", data => stderr += data);
      child.on("error", reject);
      child.on("close", async code => {
        try {
          const raw = await fs.readFile(resultPath, "utf8");
          const result = JSON.parse(raw.replace(/^\uFEFF/, ""));
          resolve({
            exit_code: result.exit_code ?? code,
            stdout: result.stdout ?? "",
            stderr: result.stderr ?? stderr,
            elevated: true,
            timed_out: false
          });
        } catch {
          resolve({
            exit_code: code,
            stdout: "",
            stderr: stderr || "La demande UAC a été annulée ou le résultat élevé n'a pas été produit.",
            elevated: true,
            timed_out: false
          });
        } finally {
          await fs.rm(scriptPath, { force: true });
          await fs.rm(resultPath, { force: true });
        }
      });
    }).catch(reject);
  });
}

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "run_powershell",
      description: "Exécute un script ou une commande PowerShell arbitraire sur Windows. Le répertoire de départ doit être l'un des deux dossiers configurés. require_admin=true déclenche UAC Windows.",
      inputSchema: {
        type: "object",
        properties: {
          command: { type: "string", minLength: 1 },
          working_directory: { type: "string", enum: [ROOTS.project, ROOTS.rain] },
          require_admin: { type: "boolean", description: "true uniquement après confirmation explicite de l'utilisateur dans la conversation." },
          timeout_seconds: { type: "integer", minimum: 1, maximum: 3600, default: 120 }
        },
        required: ["command", "working_directory", "require_admin"],
        additionalProperties: false
      }
    },
    {
      name: "get_environment",
      description: "Vérifie les chemins configurés, l'identité Windows, le niveau d'élévation et les versions de PowerShell et Node.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false }
    },
    {
      name: "list_processes",
      description: "Liste les processus Rain Frontier et Monster Hunter Frontier avec PID, chemin exécutable et ligne de commande.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false }
    }
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async request => {
  const { name, arguments: args = {} } = request.params;
  try {
    if (name === "get_environment") {
      const command = `[ordered]@{Computer=$env:COMPUTERNAME;User=[Security.Principal.WindowsIdentity]::GetCurrent().Name;IsAdmin=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);PowerShell=$PSVersionTable.PSVersion.ToString();ProjectPath='${ROOTS.project}';ProjectExists=(Test-Path -LiteralPath '${ROOTS.project}');RainPath='${ROOTS.rain}';RainExists=(Test-Path -LiteralPath '${ROOTS.rain}');Node=(node --version)} | ConvertTo-Json -Depth 4`;
      const result = await execute(command, ROOTS.project, false, 30000);
      return { content: [{ type: "text", text: result.stdout || result.stderr }], isError: result.exit_code !== 0 };
    }

    if (name === "list_processes") {
      const command = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'rain|frontier|^(client|mhf).*\\.exe$' -or $_.ExecutablePath -like '*Rain Frontier*' } | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine | Format-List | Out-String";
      const result = await execute(command, ROOTS.project, false, 30000);
      return { content: [{ type: "text", text: result.stdout || result.stderr || "Aucun processus correspondant." }], isError: result.exit_code !== 0 };
    }

    if (name === "run_powershell") {
      if (typeof args.command !== "string" || !args.command.trim()) throw new Error("La commande est vide.");
      const cwd = Object.values(ROOTS).find(root => root === args.working_directory);
      if (!cwd) throw new Error("Répertoire de travail non autorisé.");
      if (typeof args.require_admin !== "boolean") throw new Error("require_admin doit être explicitement défini.");
      const timeout = Math.min(3600, Math.max(1, Number(args.timeout_seconds ?? 120))) * 1000;
      const result = await execute(args.command, cwd, args.require_admin, timeout);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], isError: result.exit_code !== 0 };
    }

    throw new Error("Outil inconnu.");
  } catch (error) {
    return { content: [{ type: "text", text: String(error?.stack || error) }], isError: true };
  }
});

await server.connect(new StdioServerTransport());
