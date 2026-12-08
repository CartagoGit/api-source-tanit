# Publishing the desktop app

How to ship a version of the installers and leave them where somebody
can download them.

---

## First: all three come from CI, not from your machine

It is not a preference. **A `.dmg` is not built from Linux, nor a `.msi`
from macOS**: every installer demands the SDK of its system and its
signature, and Tauri links against the native libraries of the machine
where it compiles.

`.github/workflows/release-desktop.yml` solves it with a matrix of three
runners:

| Platform | Runner | Produces |
|---|---|---|
| Linux | `ubuntu-latest` | `.deb`, `.AppImage` |
| macOS | `macos-latest` | `.dmg`, `.app` |
| Windows | `windows-latest` | `.msi`, `.exe` |

It uses `fail-fast: false` on purpose: if Windows fails, the other two
still have to arrive. A failure on one platform is no reason to end up
without the others.

---

## Shipping a version

### 1. Bump the number in the three places

```bash
# package.json  →  "version"
# packages/desktop/tauri.conf.json  →  "version"
# packages/contracts/constants/cli/cli-version.constant.ts  →  CLI_VERSION
```

They have to match. The one in `package.json` describes the product; the
one in `tauri.conf.json` goes into the installer name and into what the
system shows in "Installed Programs"; the one in `CLI_VERSION` is what
`apisrc --version` prints.

`bun run lint:release-channel` checks it, and also says which channel the
version belongs to. The channel ladder —alpha, beta, rc and stable— is in
[RELEASE.md](RELEASE.md#the-alpha-beta-rc-and-stable-channels).

### 2. Check that the gate passes whole

```bash
bun run validate
```

It is not optional. The installer **contains** the CLI binary, so
publishing with the gate red is putting the failure inside something
people install on their machine.

### 3. Merge `develop` into `main`

The version ships through `main`: every PR from `develop` to `main` is a
version that gets cut. The PR is merged with a **merge commit**, never
with a squash: the repo policy says `mergeMethod: "merge"`, and a squash
flattens the history and leaves out of the tree the commits that
`lint:proposals` audits — the gate demands that every `shippedIn` be an
ancestor of HEAD, and the branch would be left red.

### 4. Tag

```bash
git tag v0.1.0-alpha.1
git push origin v0.1.0-alpha.1
```

The tag has to say the same as the repo version: the workflow compares
the tag with the `package.json` and stops if they do not match.

The `release-cut` workflow triggers with the tag and **creates the
release**, with the notes that come from the CHANGELOG and with the
prerelease mark the channel decides. Afterwards, `release-binaries`
attaches the executables and `release-desktop` the installers.

### 5. Check what came out

Download at least one and really install it. A 2 KB `.deb` is an empty
`.deb`, and from the releases page it looks exactly like a good one.

---

## Signing, and why it is not done yet

Unsigned, the installers work but warn:

- **macOS**: Gatekeeper says that "it cannot be verified that it is free
  of malware". It is opened with "Open Anyway".
- **Windows**: SmartScreen says "unknown publisher". It is run with
  "More info → Run anyway".

Getting rid of it costs money and paperwork:

| Platform | What is needed |
|---|---|
| macOS | Apple Developer account (99 $/year) + notarization with `notarytool` |
| Windows | Authenticode certificate from a CA (~200-400 $/year) |

When they exist, they go as repository secrets
(`APPLE_CERTIFICATE`, `APPLE_ID`, `WINDOWS_CERTIFICATE`) and Tauri uses
them only. Until then, **the honest thing is to document the warning**,
which is what [DESKTOP-INSTALL.md](DESKTOP-INSTALL.md) does, instead of
letting it look like the application is broken.

---

## The CLI ships with the release, not on npm

The CLI is not published on npm. It comes out in the **GitHub release**,
as a self-contained executable per platform, and it is downloaded
without having Bun or Node installed on the target machine.

The npm tarball is still **packaged and tested** in CI, but only to check
that the package is fine:

```bash
bun run validate:package   # npm pack + clean install + smoke
```

`validate:package` is not ceremony: it installs the tarball in a
temporary directory **without Bun or Node in the target's PATH**, links
the binary and generates a collection. It is what checks the README's
promise — "they do not need Bun or Node installed" — before somebody who
downloads it checks it for you.

What there is **not** is an `npm publish`. Publishing to npm is
irreversible: a published version cannot be taken back. A repository that
has not shipped once has nothing to gain from a `latest` `dist-tag` that
everybody installing without `--tag` gets.

---

## When something fails

**The workflow produces an empty installer.** Almost always the sidecar
did not arrive: Tauri looks for `binaries/apisrc-<target-triple>` and
without that suffix it fails with a "no such file" that points at a path
that does exist. `desktop:build` compiles it and places it in the same
step for exactly that reason.

**The `.AppImage` does not come out in the container.** It is expected:
`linuxdeploy` mounts it with FUSE, and inside a container it does not
start even with `/dev/fuse`, `SYS_ADMIN` and AppArmor open — it was
tested. On a CI runner it does come out. That is why `docker:installers`
asks only for `deb`.

**Rust complains about `edition2024` or about a minimum version.** The
Tauri dependency tree bumps it every few months and the error shows up
as a failure of a transitive dependency, without mentioning Tauri. The
version is pinned in `.docker/Dockerfile` with the history of why it was
bumped each time.

---

## Sidecar naming

`Tanit` (the desktop app, `productName`) embeds `apisrc-<target-triple>` (the CLI
binary, renamed from `expostman-<...>`). The naming asymmetry is by design:

- **App brand**: Tanit (user-facing).
- **Sidecar binary**: `apisrc-<target-triple>` (matches the CLI bin name we publish to npm).

When you build the Tauri bundle, the sidecar must be a renamed copy of the CLI
binary available at `bin/apisrc` (not `bin/tanit-*`). See `tauri.conf.json`
under `bundle.externalBin` for the exact pattern.
