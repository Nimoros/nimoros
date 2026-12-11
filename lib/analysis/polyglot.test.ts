import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { scanRepository } from "../server/scan";
import { readLocalSource } from "./local";

test("mixed-language source produces operations, redacted evidence, and unresolved destinations", (t) => {
  const root = mkdtempSync(join(tmpdir(), "flowmead-polyglot-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = {
    "client.py": [
      "import requests",
      "# requests.get('https://comment.example')",
      'example = """',
      'requests.get("https://documentation.example")',
      '"""',
      "requests.get(",
      '    "https://weather.example/forecast?token=private-literal",',
      ")",
      'requests.post(destination, data="https://in-the-body.example")',
      "import os",
      'if os.environ["APP_MODE"] == "development": pass',
      'os.environ["APP_MODE"] = "development"',
    ].join("\n"),
    "Config.java": [
      "class Config {",
      '  String label = "System.getenv(ignored)";',
      "  /* System.getenv(ignored); */",
      '  String value = System.getenv("APP_MODE");',
      "}",
    ].join("\n"),
    "reader.go": [
      "package reader",
      'import ("net/http"; "os")',
      "func read() {",
      '  _, _ = os.ReadFile("private-literal")',
      '  _, _ = http.Get("https://feed.example/list?token=private-literal")',
      "}",
    ].join("\n"),
    "writer.rs": [
      "fn run() {",
      '  let _ = std::fs::write("example.txt", "private-literal");',
      "}",
    ].join("\n"),
    "schema.ts": "export type Name = string;",
  };
  for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
  mkdirSync(join(root, ".venv"));
  writeFileSync(join(root, ".venv", "library.py"), 'import requests\nrequests.get("https://vendor.example")');
  writeFileSync(join(root, "README.md"), 'requests.get("https://prose.example")');

  const { observations, coverage } = scanRepository(readLocalSource(root));
  assert.deepEqual([...coverage.analyzedFiles].sort(), Object.keys(files).sort());
  assert.deepEqual(coverage.parseFailures, []);
  assert.deepEqual(coverage.languages, [
    { name: "Go", files: 1, method: "patterns" },
    { name: "Java", files: 1, method: "patterns" },
    { name: "Python", files: 1, method: "patterns" },
    { name: "Rust", files: 1, method: "patterns" },
    { name: "TypeScript", files: 1, method: "syntax" },
  ]);
  assert.deepEqual(observations.map(item => [item.file, item.line, item.operation]).sort(), [
    ["Config.java", 4, "environment_read"],
    ["client.py", 6, "external_api"],
    ["client.py", 9, "external_api"],
    ["client.py", 11, "environment_read"],
    ["reader.go", 4, "filesystem_read"],
    ["reader.go", 5, "external_api"],
    ["writer.rs", 2, "filesystem_write"],
  ].sort());
  const pythonCalls = observations.filter(item => item.file === "client.py" && item.operation === "external_api");
  assert.deepEqual(pythonCalls.map(item => [item.destination, item.method, item.endLine]), [
    ["https://weather.example", "GET", 8],
    [null, "POST", 9],
  ]);
  assert.deepEqual(coverage.unresolvedDestinations, [pythonCalls[1].id]);
  assert.equal(observations.find(item => item.file === "reader.go" && item.operation === "external_api")?.destination, "https://feed.example");
  assert.doesNotMatch(JSON.stringify(observations), /private-literal|token=|in-the-body\.example/);
});

test("additional languages distinguish dedicated rules from shared call patterns", () => {
  const files = [
    { path: "loader.rb", text: 'File.read("example.txt")' },
    { path: "writer.php", text: '<?php file_put_contents("example.txt", "test");' },
    { path: "src/task.custom", language: "generic", text: 'function readMode() { return System.getenv("APP_MODE"); }' },
  ];
  const { observations, coverage } = scanRepository({ files, unsupportedFiles: [], limits: [] });
  assert.deepEqual(observations.map(item => [item.file, item.operation]).sort(), [
    ["loader.rb", "filesystem_read"],
    ["src/task.custom", "environment_read"],
    ["writer.php", "filesystem_write"],
  ]);
  assert.deepEqual(coverage.languages, [
    { name: "Other source", files: 1, method: "generic" },
    { name: "PHP", files: 1, method: "patterns" },
    { name: "Ruby", files: 1, method: "patterns" },
  ]);
});

test("dedicated language profiles identify access through their standard APIs", () => {
  const cases = [
    ["C", "sample.c", 'FILE *input = fopen("data.txt", "r");', "filesystem_read"],
    ["C++", "sample.cpp", 'auto mode = std::getenv("APP_MODE");', "environment_read"],
    ["C#", "Sample.cs", 'System.IO.File.WriteAllText("status.txt", "ready");', "filesystem_write"],
    ["Kotlin", "sample.kt", "val text = java.nio.file.Files.readString(path)", "filesystem_read"],
    ["Scala", "sample.scala", 'val mode = System.getenv("APP_MODE")', "environment_read"],
    ["Groovy", "sample.groovy", "java.nio.file.Files.writeString(path, message)", "filesystem_write"],
    ["Swift", "sample.swift", 'let data = FileManager.default.contents(atPath: "data.txt")', "filesystem_read"],
    ["Shell", "sample.sh", 'curl --silent "https://weather.example"', "external_api"],
    ["PowerShell", "sample.ps1", "Get-Content ./status.txt", "filesystem_read"],
    ["Dart", "sample.dart", "await Process.run('date', []);", "process_execution"],
    ["Lua", "sample.lua", 'local output = io.open("status.txt", "w")', "filesystem_write"],
    ["R", "sample.R", 'values <- readLines("data.txt")', "filesystem_read"],
    ["Julia", "sample.jl", 'mode = ENV["APP_MODE"]', "environment_read"],
    ["Elixir", "sample.exs", 'File.read("data.txt")', "filesystem_read"],
  ];
  for (const [name, path, text, operation] of cases) {
    const { coverage, observations } = scanRepository({ files: [{ path, text }], unsupportedFiles: [], limits: [] });
    assert.deepEqual(coverage.languages, [{ name, files: 1, method: "patterns" }], path);
    assert.deepEqual(observations.map(item => [item.file, item.operation]), [[path, operation]], path);
  }
});

test("tagged code in SKILL.md reports original lines and leaves prose and text fences alone", () => {
  const source = {
    files: [], unsupportedFiles: [], limits: [], scope: "skills/example",
    skill: [
      'Example: requests.get("https://description.example")',
      "~~~text",
      'requests.get("https://quoted.example")',
      "~~~",
      "~~~python",
      "import requests",
      'requests.get("https://python.example")',
      "~~~",
      "~~~rust",
      'std::fs::write("example.txt", "fixture").unwrap();',
      "~~~",
      "~~~custom-lang",
      'System.getenv("APP_MODE")',
      "~~~",
      "~~~stdout",
      'System.getenv("IGNORED")',
      "~~~",
      "~~~",
      'System.getenv("IGNORED")',
      "~~~",
    ].join("\n"),
  };
  const { coverage, observations } = scanRepository(source);
  assert.deepEqual(coverage.analyzedFiles, ["skills/example/SKILL.md"]);
  assert.deepEqual(coverage.parseFailures, []);
  assert.deepEqual(observations.map(item => [item.file, item.line, item.operation, item.destination]), [
    ["skills/example/SKILL.md", 7, "external_api", "https://python.example"],
    ["skills/example/SKILL.md", 10, "filesystem_write", null],
    ["skills/example/SKILL.md", 13, "environment_read", null],
  ]);
});
