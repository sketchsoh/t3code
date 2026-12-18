import type { OrchestrationV2TurnItem } from "@t3tools/contracts";

export type Command = Extract<OrchestrationV2TurnItem, { type: "command_execution" }>;

export function runsTests(input: string, depth = 0): boolean {
  if (depth > 3) return false;
  const words: string[] = [];
  function matches(): boolean {
    while (words.length) {
      const head = words[0];
      if (
        head !== undefined &&
        (/^\w+=/.test(head) || ["env", "command", "npx", "bunx", "pnpx", "exec"].includes(head))
      ) {
        const wrapper = words.shift();
        if (wrapper === "npx" || wrapper === "bunx" || wrapper === "pnpx") {
          while (words[0]?.startsWith("-")) words.shift();
        }
        continue;
      }
      break;
    }
    const [path = "", first = "", second = ""] = words;
    const bin = path.split("/").at(-1);
    if (bin && ["sh", "bash", "zsh"].includes(bin) && /^-[a-z]*c$/.test(first))
      return runsTests(second, depth + 1);
    if (bin === "python" || bin === "python3") return first === "-m" && second === "pytest";
    if (bin === "node") {
      for (let i = 1; i < words.length; i++) {
        const arg = words[i];
        if (arg === "--test") return true;
        if (arg === undefined || !arg.startsWith("-")) return false;
      }
      return false;
    }
    if (bin === "cargo" || bin === "go" || bin === "vp") return first === "test";
    if (bin && ["bun", "npm", "pnpm", "yarn"].includes(bin))
      return (
        first === "test" ||
        (first === "run" && second === "test") ||
        (["exec", "dlx"].includes(first) && ["vitest", "jest"].includes(second)) ||
        ["vitest", "jest"].includes(first)
      );
    return bin === "pytest" || bin === "vitest" || bin === "jest";
  }
  let word = "",
    quote = "",
    escaped = false,
    comment = false;
  for (const c of input + "\n") {
    if (comment && c !== "\n") continue;
    comment = false;
    if (escaped) {
      if (c !== "\n") word += c;
      escaped = false;
      continue;
    }
    if (c === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (c === quote) quote = "";
      else word += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      continue;
    }
    if (c === "#" && !word) {
      comment = true;
      continue;
    }
    if (!/[\s;&|]/.test(c)) {
      word += c;
      continue;
    }
    if (word) words.push(word);
    word = "";
    if (/[;&|\n]/.test(c)) {
      if (matches()) return true;
      words.length = 0;
    }
  }
  return false;
}
export function resultState(item: Pick<Command, "exitCode" | "outputIndicatesFailure">) {
  if (item.exitCode !== undefined) return item.exitCode === 0 ? "passed" : "failed";
  return item.outputIndicatesFailure === undefined
    ? "unknown"
    : item.outputIndicatesFailure
      ? "failed"
      : "passed";
}
export function counts(output: string) {
  const clean = output.replace(/\u001b\[[0-9;?]*[a-z]/gi, "");
  const node = clean.match(/^[#ℹ] tests (\d+)\s*\n[#ℹ] suites \d+\s*\n[#ℹ] pass (\d+)/m);
  if (node) return { passed: Number(node[2]), total: Number(node[1]) };
  const bun = clean.match(
    /^\s*(\d+) pass\s*\n(?:\s*(\d+) fail\s*\n)?(?:\s*\d+ expect\(\) calls?\s*\n)?Ran (\d+) tests?/m,
  );
  if (bun) return { passed: Number(bun[1]), total: Number(bun[3]) };
  for (const raw of clean.split(/\r?\n/).reverse()) {
    const line = raw.trim();
    const rust = line.match(/^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed;/);
    if (rust) return { passed: Number(rust[1]), total: Number(rust[1]) + Number(rust[2]) };
    if (
      !/^Tests(?:\s+|:\s*)\d+ (?:passed|failed|skipped|todo)/.test(line) &&
      !/^(?:=+ )?\d+ (?:passed|failed|errors?|skipped|xfailed|xpassed|deselected).* in [\d.]+s(?: .*)?$/.test(
        line,
      )
    )
      continue;
    const passed = Number(line.match(/(\d+) passed/)?.[1] ?? 0);
    const total = line.match(/(?:\((\d+)\)|([\d]+) total)$/);
    return {
      passed,
      total: total
        ? Number(total[1] ?? total[2])
        : Array.from(
            line.matchAll(/(\d+) (?:passed|failed|errors?|skipped|xfailed|xpassed|todo)/g),
          ).reduce((sum, m) => sum + Number(m[1]), 0),
    };
  }
  return null;
}
