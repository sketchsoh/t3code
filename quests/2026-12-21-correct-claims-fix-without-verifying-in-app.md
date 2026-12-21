Goal: Agent reports a UI or behavior fix as done without checking it in the running app Dern uses, so the bug is still there or the build was never served.

Status: ready

## Scope

- The claims-fix-without-verifying-in-app mistake class, fixed at the test level.
- Existing rule: run-tests-before-done in scripts/lint/rules.json.

## Why test

A lint whose error names the fix would need a checker for one authored file, which is more machinery than the class earns.
The rule already existed and nothing enforced it, so this change adds the enforcer instead of the prose.

## Steps

1. Reproduce the class with the evidence below.
2. Make the mistake impossible at the test level instead of adding prose.
3. Prove the new check fails on the past mistake, then passes on the fixed tree.

## Acceptance criteria

- [ ] The check fails on the recorded past mistake.
- [ ] The check passes on the current tree.
- [ ] The rule table pairs the rule with its enforcer, or the rule is dropped.

## Notes

- t3-thread://v2/f2868c06-9e5e-4b26-9a03-9b1549d8da8e/b00c9cc8-7644-48ce-af44-d05d60bbf4c1
- t3-thread://v2/f2868c06-9e5e-4b26-9a03-9b1549d8da8e/5ec7e8d6-3fd8-48a2-b377-3b92cab99c26
- t3-thread://v2/f2868c06-9e5e-4b26-9a03-9b1549d8da8e/10307709-9e26-4503-8473-426fd137979b
- t3-thread://v2/f2868c06-9e5e-4b26-9a03-9b1549d8da8e/18a7c22d-609d-4da1-b170-c120e487d233

Filed by the dern-correct workflow on 2026-12-21.
