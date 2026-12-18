import { expect, it } from "vite-plus/test";
import { counts, runsTests, resultState } from "./parser";

it.each([
  "vitest run",
  "CI=true vp test run src",
  "./node_modules/.bin/vitest run",
  "npx jest",
  "npx --yes jest --watchAll=false",
  "bunx vitest run",
  "pnpx vitest run",
  "python -m pytest",
  "python3 -m pytest tests/unit",
  "pytest -q",
  "cargo test",
  "go test ./...",
  "node --test",
  "node --experimental-strip-types --test src/a.test.ts",
  "bun test",
  "npm test",
  "npm run test",
  "pnpm test",
  "yarn test",
  "bash -lc 'cd app && vp test'",
  "bash -lc 'echo hi' && vitest run",
])("recognizes %s", (command) => expect(runsTests(command)).toBe(true));

it.each([
  "grep 'vitest; jest' file",
  "cat vitest.config.ts",
  "echo npm test",
  "rg --files | grep pytest",
  "ls ./jest",
  "cat foo # pytest",
  "node script.js --test",
  "cat tests/cargo-test.log",
])("ignores %s", (command) => expect(runsTests(command)).toBe(false));

it.each([
  [
    "\x1b[2m Test Files \x1b[22m \x1b[1m\x1b[32m1 passed\x1b[39m\x1b[22m (1)\n\x1b[2m      Tests \x1b[22m \x1b[1m\x1b[31m2 failed\x1b[39m\x1b[22m | \x1b[1m\x1b[32m8 passed\x1b[39m\x1b[22m (10)",
    8,
    10,
  ],
  [" Tests  1 failed | 2 passed | 1 todo (4)", 2, 4],
  [
    "Test Suites: 1 failed, 2 passed, 3 total\nTests:       1 failed, 5 passed, 6 total\nSnapshots:   0 total",
    5,
    6,
  ],
  ["Test Suites: 3 passed, 3 total\nTests:       2 skipped, 11 passed, 13 total", 11, 13],
  ["=== 1 failed, 2 passed in 0.19s ===", 2, 3],
  ["====== 12 passed, 2 warnings in 1.42s ======", 12, 12],
  ["2 errors in 0.50s", 0, 2],
  [
    "test result: ok. 9 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s",
    9,
    9,
  ],
  [
    "test result: FAILED. 7 passed; 2 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.12s",
    7,
    9,
  ],
  ["# tests 10\n# suites 0\n# pass 9\n# fail 1", 9, 10],
  ["ℹ tests 14\nℹ suites 3\nℹ pass 13\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0", 13, 14],
  [" 12 pass\n 1 fail\n 24 expect() calls\nRan 13 tests across 2 files. [42.00ms]", 12, 13],
  [" 8 pass\nRan 8 tests across 1 file. [15.00ms]", 8, 8],
])("reads summary %#", (text, passed, total) => expect(counts(text)).toEqual({ passed, total }));

it("returns null for unknown or go test package summaries without test counts", () => {
  expect(counts("A log says 3 passed")).toBeNull();
  expect(counts("ok  \texample.com/pkg\t0.124s\nFAIL\texample.com/other\t0.211s")).toBeNull();
});

it("prefers exitCode over outputIndicatesFailure and leaves missing status unknown", () => {
  expect(resultState({ exitCode: 0, outputIndicatesFailure: true })).toBe("passed");
  expect(resultState({ exitCode: 1, outputIndicatesFailure: false })).toBe("failed");
  expect(resultState({ outputIndicatesFailure: true })).toBe("failed");
  expect(resultState({ outputIndicatesFailure: false })).toBe("passed");
  expect(resultState({})).toBe("unknown");
});
