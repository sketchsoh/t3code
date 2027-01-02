# Windows handoff for nightly 7157

This snapshot uses the web tree from `sketchsoh/t3code` commit
`a11385fe6c5b4763d7b532f5b5959404766032c7` on
`v0.1.19-nightly.20270102.7157`. It reads the published One Dark Glass JSON
and WebP from the separate dern-code checkout. No Linux profile or fonts are copied.

1. Open T3 Code Nightly once. Check About and the desktop CLI version below.
   On a different version, choose **View > Restore Bundled Frontend** and wait
   for a matching fork snapshot. Restore it before updating Nightly too.
2. Install Git for Windows and [Vite+](https://viteplus.dev/guide/).
   Use native Git Bash with the Windows Node and vp tools. With dern-code at
   `~/.config/dern-code`, run the following from a fresh shell.

```bash
"$HOME/.t3/bin/t3.cmd" --version
mkdir -p "$HOME/.t3/source"
git clone -c core.longpaths=true --depth 1 --single-branch -b chore/windows-frontend-sync https://github.com/sketchsoh/t3code.git "$HOME/.t3/source/dern-7157"
```

3. For the first build and each repeat, run the following. Keep the checkout
   separate from t3code-main. If the folder already exists, verify its origin
   before running its code. For a new snapshot, use a fresh folder. Avoid the
   legacy dern-code sync's frontend step (`--skip-t3code`), which can reset local commits.

```bash
cd "$HOME/.t3/source/dern-7157" &&
  bash scripts/prepare-dern-windows.sh "$HOME/.config/dern-code/themes/one-dark-glass"
```

4. After success, save drafts. Press Alt, choose **View > Use Custom Frontend**,
   paste the printed Windows folder and choose **Trust and Use**. Previous builds
   stay in place. To undo, select the prior folder or restore the bundled frontend.
5. If the setup job has not installed the theme, quit T3 and run this in Git Bash.
   It leaves existing files alone. Resolve differing files separately after backing
   them up. Also check for a conflicting one-dark-glass PNG or JPEG.

```bash
src="$HOME/.config/dern-code/themes/one-dark-glass"
dst="$HOME/.t3/userdata/themes"
mkdir -p "$dst" &&
  cp -n "$src/one-dark-glass.webp" "$src/one-dark-glass.json" "$dst/" &&
  cmp "$src/one-dark-glass.webp" "$dst/one-dark-glass.webp" &&
  diff --strip-trailing-cr "$src/one-dark-glass.json" "$dst/one-dark-glass.json"
```

6. Reopen T3, press Ctrl+Alt+A and select **One Dark Glass**. Check the background
   and composer. In typography settings, Cachy uses SF Pro Rounded for interface
   (18) and composer (15), Maple Mono NF for code (13) and terminal (15), with
   smoothing on. Use locally licensed fonts or Windows defaults. To undo, choose
   the prior theme and typography.
