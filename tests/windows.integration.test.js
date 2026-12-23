import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const workingDirectory = "C:\\Program Files\\Rain Frontier";
let client;
let transport;

before(async () => {
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve("dist/index.js")]
  });
  client = new Client({ name: "local-manager-windows-tests", version: "1.0.0" });
  await client.connect(transport);
});

after(async () => {
  await client?.close();
});

async function run(command, timeout_seconds = 60, cwd = workingDirectory) {
  const response = await client.callTool({
    name: "run_powershell",
    arguments: {
      command,
      working_directory: cwd,
      require_admin: false,
      timeout_seconds
    }
  });
  const content = response.content.find(item => item.type === "text")?.text;
  return JSON.parse(content);
}

test("executes PowerShell in a working directory containing spaces", async () => {
  const result = await run("[Console]::WriteLine((Get-Location).Path)");
  assert.equal(result.exit_code, 0);
  assert.match(result.stdout, /Rain Frontier/);
});

test("accepts any accessible working directory", async () => {
  const result = await run("[Console]::WriteLine((Get-Location).Path)", 60, process.env.TEMP);
  assert.equal(result.exit_code, 0);
  const actualDirectory = result.stdout.trim();
  assert.ok(path.isAbsolute(actualDirectory));
  assert.equal(fs.statSync(actualDirectory).isDirectory(), true);
  assert.equal(fs.statSync(process.env.TEMP).isDirectory(), true);
});

test("Node can capture the PowerShell native process exit code directly", async () => {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$Error.Clear()",
    "$global:LASTEXITCODE = 0",
    'node.exe -e "console.log(123);process.exit(7)"',
    "$commandExitCode = $LASTEXITCODE",
    "$commandSucceeded = $?",
    "$commandHadErrors = $Error.Count -gt 0",
    "$code = if ($null -ne $commandExitCode) { [int]$commandExitCode } elseif ($commandHadErrors -or -not $commandSucceeded) { 1 } else { 0 }",
    "exit $code"
  ].join("\r\n");
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const result = await new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
      cwd: workingDirectory,
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.stdin.end();
    child.once("error", reject);
    child.once("close", code => resolve({ code, stdout, stderr }));
  });
  assert.equal(result.code, 7, JSON.stringify(result));
  assert.match(result.stdout, /123/);
});

test("keeps PowerShell output around a native command", async () => {
  const result = await run('$nodePath = (Get-Command node.exe).Source; [Console]::WriteLine("NODE_PATH=$nodePath"); [Console]::WriteLine("BEFORE_NATIVE"); & $nodePath -e "console.log(123);process.exit(7)"; [Console]::WriteLine("AFTER_NATIVE=$LASTEXITCODE")');
  assert.match(result.stdout, /BEFORE_NATIVE/ , JSON.stringify(result));
  assert.match(result.stdout, /AFTER_NATIVE=7/, JSON.stringify(result));
  assert.equal(result.exit_code, 7, JSON.stringify(result));
});
test("executes a native command side effect", async () => {
  const result = await run('$probe = Join-Path $env:TEMP "local-manager-native-probe.txt"; Remove-Item -LiteralPath $probe -Force -ErrorAction SilentlyContinue; node.exe -e "require(\'fs\').writeFileSync(process.env.TEMP + \'/local-manager-native-probe.txt\',\'yes\')"; [Console]::WriteLine("PROBE_EXISTS=" + (Test-Path -LiteralPath $probe)); [Console]::WriteLine("NATIVE_EXIT=$LASTEXITCODE")');
  assert.match(result.stdout, /PROBE_EXISTS=True/, JSON.stringify(result));
  assert.equal(result.exit_code, 0, JSON.stringify(result));
});
test("does not report a failed native process as successful", async () => {
  const result = await run('node.exe -e "process.exit(7)"');
  assert.equal(result.exit_code, 7, JSON.stringify(result));
});

test("captures native command output", async () => {
  const result = await run('cmd.exe /c "echo NATIVE_OUTPUT"');
  assert.equal(result.exit_code, 0, JSON.stringify(result));
  assert.match(result.stdout, /NATIVE_OUTPUT/);
});

test("captures native command exit codes from cmd.exe", async () => {
  const result = await run('cmd.exe /c "exit 7"');
  assert.equal(result.exit_code, 7, JSON.stringify(result));
});

test("preserves explicit PowerShell exit codes", async () => {
  const result = await run("exit 42");
  assert.equal(result.exit_code, 42);
});

test("reports PowerShell errors", async () => {
  const result = await run("Get-Item -LiteralPath 'C:\\__local_manager_missing_file__'");
  assert.equal(result.exit_code, 1);
  assert.notEqual(result.stderr.length, 0);
});

test("terminates commands that exceed their timeout", async () => {
  const result = await run("Start-Sleep -Seconds 10", 1);
  assert.equal(result.timed_out, true);
  assert.equal(result.exit_code, 124);
});

test("bounds captured output and reports truncation", async () => {
  const result = await run("for ($i = 0; $i -lt 100000; $i++) { [Console]::Out.WriteLine('012345678901234567890123456789') }", 30);
  assert.equal(result.exit_code, 0);
  assert.equal(result.output_truncated, true);
  assert.ok(Buffer.byteLength(result.stdout, "utf8") <= 2 * 1024 * 1024);
});
