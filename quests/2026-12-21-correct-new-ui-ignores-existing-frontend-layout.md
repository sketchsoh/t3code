Goal: Agent adds new UI in an arbitrary spot or a separate screen instead of placing it inside Dern's existing custom frontend layout and theme.

Status: ready

## Scope

- The new-ui-ignores-existing-frontend-layout mistake class, fixed at the docs level.
- No rule covers this yet. Add the row to scripts/lint/rules.json in the same change.

## Why docs

A test or lint would have to observe a judgment call, so this one stays written down.

## Steps

1. Reproduce the class with the evidence below.
2. Make the mistake impossible at the docs level instead of adding prose.
3. Prove the new check fails on the past mistake, then passes on the fixed tree.

## Acceptance criteria

- [ ] The check fails on the recorded past mistake.
- [ ] The check passes on the current tree.
- [ ] The rule table pairs the rule with its enforcer, or the rule is dropped.

## Notes

- t3-thread://v2/f2868c06-9e5e-4b26-9a03-9b1549d8da8e/18a7c22d-609d-4da1-b170-c120e487d233
- t3-thread://v2/f2868c06-9e5e-4b26-9a03-9b1549d8da8e/20d45105-71f1-4363-b7c3-184429332269
- t3-thread://v2/f2868c06-9e5e-4b26-9a03-9b1549d8da8e/3c4a048c-e176-42b2-9579-57a95ddc6d84
- t3-thread://v2/f2868c06-9e5e-4b26-9a03-9b1549d8da8e/04986370-2b92-4664-8ed3-1f004b1f0beb
- t3-thread://v2/f2868c06-9e5e-4b26-9a03-9b1549d8da8e/3eb7018f-9c06-4d48-8a9a-b2e9dbfdba55

Filed by the dern-correct workflow on 2026-12-21.
