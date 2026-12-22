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

const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_SECONDS = 120;

const server = new Server({ name: "local-manager", version: "1.0.1" }, { capabilities: { tools: {} } });

function appendLimited(current, chunk) {
  const remaining = MAX_OUTPUT_BYTES - Buffer.byteLength(current, "utf8");
  if (remaining <= 0) return current;
  const buffer = Buffer.from(chunk, "utf8");
  if (buffer.length <= remaining) return current + chunk;
  return current + buffer.subarray(0, remaining).toString("utf8");
}

function psLiteral(value) {
  return "'" + value.replace(/'/g, "''") + "'";
}

function makeCommandScript(command) {
  return [
    "$ErrorActionPreference = 'Stop'",
    "try {",
    "  & {",
    command,
    "  }",
    "  $code = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } else { 0 }",
    "  exit $code",
    "} catch {",
    "  [Console]::Error.WriteLine($_.ToString())",
    "  exit 1",
    "}"
  ].join("\r\n");
}

function runProcess(command, args, cwd, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";
    let outputTruncated = false;
    let timedOut = false;
    let settled = false;
    const collect = (current, chunk) => {
      if (Buffer.byteLength(current, "utf8") + Buffer.byteLength(chunk, "utf8") > MAX_OUTPUT_BYTES) outputTruncated = true;
      return appendLimited(current, chunk);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) {
        const killer = spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
        killer.on("error", () => child.kill());
      } else child.kill();
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { stdout = collect(stdout, chunk); });
    child.stderr.on("data", chunk => { stderr = collect(stderr, chunk); });
    child.on("error", error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exit_code: timedOut ? 124 : code, stdout, stderr, timed_out: timedOut, output_truncated: outputTruncated });
    });
  });
}

async function executeNormal(command, cwd, timeoutMs) {
  const encoded = Buffer.from(makeCommandScript(command), "utf16le").toString("base64");
  return {
    ...(await runProcess("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], cwd, timeoutMs)),
    elevated: false
  };
}

async function executeElevated(command, cwd, timeoutMs) {
  const base = path.join(tmpdir(), "local-manager-" + randomUUID());
  const commandPath = base + "-command.ps1";
  const wrapperPath = base + "-wrapper.ps1";
  const resultPath = base + "-result.json";
  const wrapperScript = [
    "$ErrorActionPreference = 'Stop'",
    "$psi = New-Object System.Diagnostics.ProcessStartInfo",
    "$psi.FileName = 'powershell.exe'",
    "$psi.Arguments = '-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ' + [char]34 + " + psLiteral(commandPath) + " + [char]34",
    "$psi.WorkingDirectory = " + psLiteral(cwd),
    "$psi.UseShellExecute = $false",
    "$psi.RedirectStandardOutput = $true",
    "$psi.RedirectStandardError = $true",
    "$p = New-Object System.Diagnostics.Process",
    "$p.StartInfo = $psi",
    "$p.Start() | Out-Null",
    "$stdoutTask = $p.StandardOutput.ReadToEndAsync()",
    "$stderrTask = $p.StandardError.ReadToEndAsync()",
    "$finished = $p.WaitForExit(" + timeoutMs + ")",
    "if (-not $finished) {",
    "  & taskkill.exe /PID $p.Id /T /F 2>$null | Out-Null",
    "  $p.WaitForExit()",
    "}",
    "$stdout = $stdoutTask.GetAwaiter().GetResult()",
    "$stderr = $stderrTask.GetAwaiter().GetResult()",
    "$code = if ($finished) { $p.ExitCode } else { 124 }",
    "[ordered]@{exit_code=$code;stdout=$stdout;stderr=$stderr;timed_out=(-not $finished)} | ConvertTo-Json -Compress | Set-Content -LiteralPath " + psLiteral(resultPath) + " -Encoding UTF8",
    "exit 0"
  ].join("\r\n");
  try {
    await fs.writeFile(commandPath, makeCommandScript(command), "utf8");
    await fs.writeFile(wrapperPath, wrapperScript, "utf8");
    const launcher = [
      "$ErrorActionPreference = 'Stop'",
      "try {",
      "  $p = Start-Process -FilePath 'powershell.exe' -ArgumentList ('-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ' + [char]34 + " + JSON.stringify(wrapperPath) + " + [char]34) -Verb RunAs -Wait -PassThru",
      "  exit $p.ExitCode",
      "} catch {",
      "  [Console]::Error.WriteLine($_.Exception.Message)",
      "  exit 1223",
      "}"
    ].join("\r\n");
    const encodedLauncher = Buffer.from(launcher, "utf16le").toString("base64");
    const launcherResult = await runProcess("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodedLauncher], cwd, 24 * 60 * 60 * 1000);
    let raw;
    try {
      raw = await fs.readFile(resultPath, "utf8");
    } catch {
      const cancelled = launcherResult.exit_code === 1223 || /cancel|annul/i.test(launcherResult.stderr);
      return {
        exit_code: cancelled ? 1223 : launcherResult.exit_code,
        stdout: launcherResult.stdout,
        stderr: launcherResult.stderr || (cancelled ? "Élévation UAC annulée." : "Aucun résultat n'a été produit par le processus élevé."),
        elevated: true,
        timed_out: launcherResult.timed_out,
        cancelled,
        output_truncated: launcherResult.output_truncated
      };
    }
    const result = JSON.parse(raw.replace(/^\uFEFF/, ""));
    return {
      exit_code: result.exit_code,
      stdout: appendLimited("", result.stdout || ""),
      stderr: appendLimited("", result.stderr || ""),
      elevated: true,
      timed_out: Boolean(result.timed_out),
      cancelled: false,
      output_truncated: Buffer.byteLength(result.stdout || "", "utf8") > MAX_OUTPUT_BYTES || Buffer.byteLength(result.stderr || "", "utf8") > MAX_OUTPUT_BYTES
    };
  } finally {
    await Promise.all([fs.rm(commandPath, { force: true }), fs.rm(wrapperPath, { force: true }), fs.rm(resultPath, { force: true })]);
  }
}

async function execute(command, cwd, elevated, timeoutMs) {
  return elevated ? executeElevated(command, cwd, timeoutMs) : executeNormal(command, cwd, timeoutMs);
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
          timeout_seconds: { type: "integer", minimum: 1, maximum: 3600, default: DEFAULT_TIMEOUT_SECONDS }
        },
        required: ["command", "working_directory", "require_admin"],
        additionalProperties: false
      }
    },
    { name: "get_environment", description: "Vérifie les chemins configurés, l'identité Windows, le niveau d'élévation et les versions de PowerShell et Node.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
    { name: "list_processes", description: "Liste les processus Rain Frontier et Monster Hunter Frontier avec PID, chemin exécutable et ligne de commande.", inputSchema: { type: "object", properties: {}, additionalProperties: false } }
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async request => {
  const { name, arguments: args = {} } = request.params;
  try {
    if (name === "get_environment") {
      const command = [
        "$identity = [Security.Principal.WindowsIdentity]::GetCurrent()",
        "$principal = New-Object System.Security.Principal.WindowsPrincipal -ArgumentList $identity",
        "[ordered]@{",
        "Computer=$env:COMPUTERNAME",
        "User=$identity.Name",
        "IsAdmin=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
        "PowerShell=$PSVersionTable.PSVersion.ToString()",
        "ProjectPath=" + psLiteral(ROOTS.project),
        "ProjectExists=(Test-Path -LiteralPath " + psLiteral(ROOTS.project) + ")",
        "RainPath=" + psLiteral(ROOTS.rain),
        "RainExists=(Test-Path -LiteralPath " + psLiteral(ROOTS.rain) + ")",
        "Node=" + psLiteral(process.version),
        "} | ConvertTo-Json -Depth 4"
      ].join("\r\n");
      const result = await executeNormal(command, process.cwd(), 30000);
      return { content: [{ type: "text", text: result.stdout || result.stderr }], isError: result.exit_code !== 0 };
    }
    if (name === "list_processes") {
      const command = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'rain|frontier|^(client|mhf).*\\.exe$' -or $_.ExecutablePath -like '*Rain Frontier*' } | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine | Format-List | Out-String";
      const result = await executeNormal(command, process.cwd(), 30000);
      return { content: [{ type: "text", text: result.stdout || result.stderr || "Aucun processus correspondant." }], isError: result.exit_code !== 0 };
    }
    if (name === "run_powershell") {
      if (typeof args.command !== "string" || !args.command.trim()) throw new Error("La commande est vide.");
      const cwd = Object.values(ROOTS).find(root => root === args.working_directory);
      if (!cwd) throw new Error("Répertoire de travail non autorisé.");
      if (typeof args.require_admin !== "boolean") throw new Error("require_admin doit être explicitement défini.");
      const seconds = args.timeout_seconds ?? DEFAULT_TIMEOUT_SECONDS;
      if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) throw new Error("timeout_seconds doit être un entier compris entre 1 et 3600.");
      const result = await execute(args.command, cwd, args.require_admin, seconds * 1000);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], isError: result.exit_code !== 0 };
    }
    throw new Error("Outil inconnu.");
  } catch (error) {
    return { content: [{ type: "text", text: String(error?.stack || error) }], isError: true };
  }
});

await server.connect(new StdioServerTransport());
