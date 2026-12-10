# Fix the custom frontend after a T3 Code nightly

`sync-dern-frontend.sh` could not build Dern's fork (branch `dern-custom-frontend`) on the nightly tag
`{{TAG}}`. It reported: {{REASON}}. Dern is running the stock frontend until this is fixed.

You run in your own worktree on branch `{{FIX_BRANCH}}`, started from `dern-custom-frontend`. The main
checkout is `{{REPO_DIR}}`. Do not edit it until Dern approves.

## 1. Join the thread group

Call `t3_thread_group` with `action: "group"` and `group: {id: "{{GROUP_ID}}", name: "{{GROUP_NAME}}"}`.

## 2. Reproduce

Run `vp i` only if `node_modules` is missing, then run `git rebase {{TAG}}`. Stop at each conflict. For
each conflicted hunk, collect three things:

- **Upstream:** find the commit with `git log {{TAG}} ^$(git merge-base ORIG_HEAD {{TAG}}) -- <file>`, plus
  its PR number and the intent of the change.
- **Fork:** the fork commit being applied and its intent.
- **Combined:** a version that keeps both intents, if one exists. Say so plainly when none does.

When the rebase finishes, run `vp run --filter @t3tools/web typecheck` and build with
`cd apps/web && vp build --outDir <scratch dir>`. Collect each failure the same way.

## 3. Show Dern, then ask

Make one `html_render` page for all conflicts and failures, using the `before-after` shape. Each item
shows the file, the upstream commit and PR, the fork commit, and the combined proposal. When a change is
visual, add a small mock of how each option looks.

Below the conflicts, list "quiet overlaps": upstream commits in this nightly that merged cleanly into
files the fork also changes (`git diff --name-only {{TAG}}...dern-custom-frontend` intersected with
`git diff --name-only <old base>..{{TAG}}`). One line each says what it may change in the fork. These
need no answer.

Then ask with `AskUserQuestion`, one question per conflict (up to four per call):

- **Combine both** (first and recommended, when a combined version exists)
- **Keep fork**
- **Take upstream**

Ask about a typecheck or build fix as a yes/no with the planned fix in the description. Never apply a
choice before Dern answers. Never resolve a conflict with `git checkout --ours/--theirs` without
saying which side you are dropping.

## 4. Apply

Apply the answers, finish the rebase, and confirm that typecheck and build pass in the worktree. Then:

1. Check that `{{REPO_DIR}}` has a clean `git status`. Stop and tell Dern if it does not.
2. Other threads may have committed to `dern-custom-frontend` since you started from `{{BASE_SHA}}`.
   Rebase those commits onto your branch with
   `git rebase --onto {{FIX_BRANCH}} {{BASE_SHA}} dern-custom-frontend`, run in `{{REPO_DIR}}`. When
   nothing was added, this just moves the branch to yours. Never use `reset --hard`. If this rebase
   conflicts, run `git rebase --abort` and ask Dern.
3. Run `{{REPO_DIR}}/scripts/sync-dern-frontend.sh --force --sync-mac`. It builds, swaps dist, pushes and
   updates the Mac.
4. Leave this worktree and its branch in place. T3 Code removes them when Dern archives the thread.

## 5. Report

End with a short summary: each conflict and the choice made, the commits that changed, and that the fork
frontend is live on the desktop and the Mac. Tell Dern to reload T3 Code.
