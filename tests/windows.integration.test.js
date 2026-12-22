import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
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

test("does not report a failed native process as successful", async () => {
  const result = await run('node.exe -e "process.exit(7)"');
  assert.equal(result.exit_code, 7, JSON.stringify(result));
});

test("preserves native exit codes when the executable path is absolute", async () => {
  const result = await run(`& '${process.execPath}' -e "process.exit(7)"`);
  assert.equal(result.exit_code, 7, JSON.stringify(result));
});

test("can read a native exit code inside the submitted PowerShell command", async () => {
  const result = await run('[Console]::WriteLine("POWERSHELL_VERSION=$($PSVersionTable.PSVersion)"); [Console]::WriteLine("NODE_PATH=$((Get-Command node.exe).Source)"); node.exe -e "console.log(''NODE_RAN''); process.exit(7)"; $nativeExitCode = $LASTEXITCODE; [Console]::WriteLine("OBSERVED_LASTEXITCODE=$nativeExitCode"); exit $nativeExitCode');
  assert.equal(result.exit_code, 7, JSON.stringify(result));
  assert.match(result.stdout, /OBSERVED_LASTEXITCODE=7/);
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
