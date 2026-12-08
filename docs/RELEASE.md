# RELEASE — signing, notarizing and verifying the installers

How the Tanit desktop app is published with **identity**: every installer
that comes out of a release says who signed it, with which key and with
which digest, and there is a command that checks it again from the file.

This does not replace [DESKTOP-PUBLISH.md](DESKTOP-PUBLISH.md), which
explains how a version is shipped. What goes here is what happens
**after** compiling: the signature, the notarization, the verification
and the credentials that are needed.

---

## Publication channels

| Channel | Version | GitHub release |
|---|---|---|
| Alpha | `0.1.0-alpha.1` | prerelease |
| Beta | `0.2.0` | prerelease |
| RC | `0.9.0-rc.1` | prerelease |
| Stable | `1.0.0` | normal |

The explicit suffix keeps the channel of the versions that use it.
A 0.x version without a suffix uses the beta channel. From 1.0.0, a
version without a suffix uses the stable channel. The release gate
reports that channel both to the workflow that creates the release and to
the one that builds the desktop.

The self-contained executables are attached to the prerelease. The
publishing of the desktop installers stays subject to the stable channel
and to the signature validations. [Certification status](BETA.md).

### `main` is where a version is cut

- `develop` is where the work happens.
- `main` is where a version **ships**. Every PR from `develop` to `main`
  is a version that gets cut.

That is why the tag goes on `main`, and that is why the workflow that
cuts the release is triggered with the tag.

### The version lives in four files

| File | What it is for |
|---|---|
| `package.json` | What describes the product. |
| `packages/contracts/constants/cli/cli-version.constant.ts` | What `apisrc --version` prints. |
| `packages/desktop/tauri.conf.json` | What the installers put. |
| `packages/desktop/Cargo.toml` | What the sidecar carries inside the app. |

`bun run lint:release-channel` says whether the first three match,
whether the version is semver and which channel it belongs to. `bun run
lint:product-metadata` adds the fourth, and
`tests/scripts-gates/release-version.spec.ts` checks the four together
with the channel and the existence of the CHANGELOG notes. It all lives
in the `lint` chain, so a PR that bumps one and forgets another does not
pass.

## The cycle of a release

It is the same one as in `yampdf`, and for the same reasons: they are the
rules that make a release repeatable.

1. `develop` is where the work happens. `main` is where a version
   **ships**, and **only** there.
2. When `develop` is ready for a release, a **PR from `develop` to
   `main`** is opened.
3. The PR has to pass **all** the validations before being merged.
4. The merge into `main` happens through that PR. **`main` never
   receives direct commits.**
5. The version tag is created **only on `main`**, on top of the merge
   commit.
6. After tagging, `develop` is **rehydrated** from `main` (merging
   `main` into `develop`, never with a reset).
7. **Without explicit authorization from the owner nothing is
   published**: neither on npm, nor the binaries, nor the installers.

Point 4 has a reason that is not about style: the `lint:proposals` gate
audits the history and demands that every `shippedIn` of a closed
proposal be an **ancestor of HEAD**. A squash flattens the history and
those commits stop being ancestors: the gate fails with unreachable
references and the branch stays red. That is why the merge is a **merge
commit**, and that is why the tag goes on top of that commit.

Point 6 is closed by the machine on its own: `rehydrate-develop.yml` is
triggered on every `push` to `main` and opens the PR that brings `main`
back to `develop`.

### One version, one package

Tanit publishes **one** npm package and **one** GitHub release. There
are no per-component versions because there are no components that are
published separately: `packages/` are internal folders of the same
package, the desktop application is private, and the DelendAI plugin
carries the version of the runtime it talks to, not the one of the
product.

The `yampdf` model — one version per component, with its compatibility
matrix — exists because there four independent artifacts go to four
different registries and each one is certified against the core.
Copying it here without that structure would be writing bookkeeping
that describes nothing.

What is copied is the **criterion**: the version is not written by
intuition, a rule that can be read decides it. Today that rule is a
person; the pending work is to leave it in a deterministic engine, like
the one of `yampdf`, with its written policy and its tests.

### What there is not: npm

Tanit is **not published on npm**. The distribution is the GitHub
release: the self-contained executable, which needs neither Bun nor Node
on the target machine, and the desktop installers.

It is not a decision of today: publishing on npm is irreversible — a
published version cannot be taken back — and a repository that has not
shipped once has nothing to gain from a `latest` `dist-tag` that
everybody installing without `--tag` gets.

### The release notes come from the CHANGELOG

The CHANGELOG section of that version **is** the release notes.
`scripts/release/release-notes.mjs` extracts it, and the workflow that
cuts the release **stops** if it does not find it: a release without
notes is a release that says "there is nothing".

---

## The policy, in two sentences

1. **A release is reproducible in identity, not bit for bit.** Two
   builds of the same commit do not give the same installer — the dates,
   the link order and the compressed identifiers change — but the
   **signature** and the **digest** that are published describe exactly
   the bytes that were attached. The identity is what is reproduced; the
   bytes are not.
2. **No unsigned target is published.** If a credential is missing, if a
   verifier does not accept the artifact or if there is a file left in
   the staging that the manifest does not describe, the release does not
   ship. An unsigned artifact attached to a signed release is worse than
   not publishing.

---

## `release.sign`: the lever that decides

The policy lives in [delendai.config.json](../delendai.config.json), in
`plugins.tanit.options.release.sign`:

```json
{
  "plugins": {
    "tanit": {
      "options": {
        "release": { "sign": false }
      }
    }
  }
}
```

It is not at the root of the file because the root is validated by the
delendai host with its own schema: a key the host does not know is
reported as an incident on **every** boot. The options of the `tanit`
plugin — which belongs to this repository — are their natural place, and
the host validates them against the schema of the plugin itself.

| `release.sign` | What happens |
|---|---|
| `false` (the default) | The installers are built and **not** signed. The workflow uploads the artifacts as CI artifacts and **publishes nothing**. It is the development mode: you do not need an Apple or a Microsoft certificate to compile. |
| `true` | The installers are signed, notarized and verified with the native tool of their platform. The publishing **fails closed** if a credential is missing, if a target is not signed or if a verifier does not accept the artifact. |

With `release.sign=true`, the workflow **audits the credentials before
building**. If one is missing, the job dies there: an unsigned artifact
never comes into existence for somebody to upload by mistake.

```bash
# What is missing, if anything is missing?
bun scripts/release/prepare-artifacts.mjs --check-credentials --os linux
```

The audit says **which variable is missing**, never what its value is. A
CI log is a public place.

---

## The matrix

| Platform | Architecture | Format | How it is signed |
|---|---|---|---|
| macOS | x64 | `.app` (compressed) and `.dmg` | `codesign` with hardened runtime + `notarytool` + `stapler`; the `.dmg` is built **after** stapling |
| macOS | arm64 | `.app` (compressed) and `.dmg` | same |
| Windows | x64 | `.msi` and `.exe` (NSIS) | Authenticode SHA-256 with RFC 3161 timestamp |
| Linux | x64 | `.deb` and `.AppImage` | `SHA256SUMS` + detached GPG signatures |

Every installer is built **on its own platform**: a `.dmg` does not come
out of Linux, and a `.msi` does not come out of macOS. There is no
cross-build.

---

## The secrets, by provider

None of these values is in the repository, and none of them is printed
in a log. What the repository keeps is the **name** of each variable,
which is what has to be audited.

### Apple (macOS)

| Variable | What it is for |
|---|---|
| `TANIT_SIGN_APPLE_IDENTITY` | The Developer ID Application used to sign. |
| `TANIT_SIGN_APPLE_TEAM_ID` | The team id; it goes into the signature receipt. |
| `TANIT_SIGN_NOTARY_PROFILE` | The keychain profile with the `notarytool` credentials. |
| `TANIT_SIGN_ENTITLEMENTS` | Optional: path to the entitlements file. By default, `packages/desktop/entitlements/Tanit.entitlements.plist`. |
| `TANIT_SIGN_KEYCHAIN` | Optional: the keychain where the certificate is. |

The `notarytool` profile is stored **once** at the beginning of the job:

```bash
xcrun notarytool store-credentials "tanit-notary" \
  --apple-id "$APPLE_ID" --team-id "$TEAM_ID" --password "$APPLE_PASSWORD"
```

### Microsoft (Windows)

| Variable | What it is for |
|---|---|
| `TANIT_SIGN_WINDOWS_THUMBPRINT` | The thumbprint of the Code Signing EV certificate. |
| `TANIT_SIGN_WINDOWS_TIMESTAMP_URL` | The URL of the RFC 3161 TSA. |
| `TANIT_SIGN_WINDOWS_TRUSTED_SIGNING_ACCOUNT` | Optional: the Azure Trusted Signing account, if it is used instead of a certificate in the store. |
| `TANIT_SIGN_WINDOWS_CERTIFICATE` | Optional: a `.pfx` to import into the runner's store. |
| `TANIT_SIGN_WINDOWS_CERTIFICATE_PASSWORD` | The password of that `.pfx`. |

### GnuPG (Linux)

| Variable | What it is for |
|---|---|
| `TANIT_SIGN_GPG_KEY_ID` | The identifier (or the fingerprint) of the signing key. |
| `TANIT_SIGN_GPG_KEYRING` | The **path of the keyring file that is imported** for signing: the exported keyring of the release (the key with its secret part). |
| `TANIT_SIGN_GPG_PASSPHRASE` | Optional: the password of the key, if it has one. |

`TANIT_SIGN_GPG_KEYRING` **is a path, not a name**: the script imports
that file into its own ephemeral keyring, and **never** uses the
runner's default keyring. Depending on the default keyring means
depending on the runner coming prepared, and a hosted runner does not
come prepared: the key is not there, the script dies and no `.deb` is
signed — without anything failing visibly.

In CI, the secret `TANIT_SIGN_GPG_KEYRING` carries the exported keyring
in base64 (or in plain text, if it is an ASCII-armored key). The
workflow writes it to a file in `${RUNNER_TEMP}` and passes **the path**
in the variable; the secret never reaches the command line, and the
passphrase travels through a descriptor (`--passphrase-fd`), not as an
argument: in `ps` anybody would see it.

The keyring **published** with the release contains **only public
keys**, and it is the one that verifies for whoever downloads. Without
it, a signature cannot be told apart from an attacker's: that is why the
verification never uses the keyring of the person verifying.

---

## The commands

### Measuring

It writes the ephemeral manifest from what is in the staging:

```bash
bun scripts/release/prepare-artifacts.mjs --stage <staging>
```

The manifest says, per artifact: semver version, `os`, `arch`, bundle,
relative path, SHA-256, signature, signer, key id and the SBOM and
provenance references. It is ephemeral on purpose: it is regenerated on
every release and a script that **recalculates everything** from the
files verifies it.

The dry-run materializes the eight artifacts of the matrix with fixture
content, and **really signs** the Linux ones with an ephemeral GPG key
generated at that moment, in a temporary directory and without network:

```bash
bun scripts/release/prepare-artifacts.mjs --dry-run --stage <staging>
```

The macOS and Windows ones cannot be signed on a Linux machine: the
manifest says it with `signature: null` instead of faking a signature,
and their verifiers fail closed — which is the right thing. The Linux
one really verifies, against the published keyring.

`--production` is what the publishing job uses: it fails closed if
`release.sign` is not enabled, if some target of the matrix is missing
or if some artifact goes unsigned.

### Signing

```bash
# macOS: first the signature, then the notarization
bash scripts/release/sign-macos.sh <artifact>...
bash scripts/release/notarize-macos.sh <artifact>...

# Windows
pwsh scripts/release/sign-windows.ps1 <artifact>...

# Linux: checksums, detached signatures and published keyring
bash scripts/release/sign-linux.sh --stage <staging> --os linux --arch x64
```

### The macOS order is not free

The macOS `.dmg` is built **after** stapling the bundle, and it is not
a matter of style:

1. `sign-macos.sh` signs the `.app` — hardened runtime, minimal
   entitlements, secure timestamp.
2. `notarize-macos.sh` sends it to `notarytool` with `--wait`, checks
   that Apple accepts it, staples it and **compresses** the already
   stapled bundle. What is published is that `.app.zip`.
3. `package-dmg.sh` builds the `.dmg` image **with the bundle already
   stapled inside**.
4. `sign-macos.sh` signs the image.
5. `notarize-macos.sh` notarizes and staples the image.

The reverse order does not work: Tauri builds the `.app` and the `.dmg`
in the same step, so its `.dmg` carries an **unsigned** bundle inside,
and Apple rejects that image — the notarization looks inside the
`.dmg`, and an unsigned bundle inside is unsigned code.

```bash
# 3. the `.dmg`, with the stapled bundle inside
bash scripts/release/package-dmg.sh \
  --app <bundle.app> \
  --output <image.dmg>
```

> **What this script does not reproduce:** the `.dmg` that Tauri produces
> has its own background and icon. `package-dmg.sh` uses `hdiutil` and
> mounts a UDZO image with the bundle and a link to `/Applications`,
> which is what the user does when dragging, but without the background.
> It is an **aesthetic** difference, not one of trust: the content and
> the signature are the same. If Tauri's `.dmg` is needed, it has to be
> built with the stapled bundle inside, not with the one that comes out
> of `cargo tauri build`.

### Verifying

```bash
bash scripts/release/verify-signature.sh \
  --manifest <staging>/release-manifest.json \
  --stage <staging> \
  --mode full
```

`--mode full` also runs the **native** check of each platform: Gatekeeper
and `codesign` on macOS, Authenticode on Windows, `gpg --verify` against
the published keyring on Linux. If the native tool is not there, it
**fails**: a verification that skips its check because it does not have
the tool is not a verification.

`--mode portable` recalculates digests, receipts and coverage, and says
that the native check was skipped. It is for inspecting a staging from
another machine; **not** for publishing.

The verifier **writes nothing** in the staging it verifies: the
signature receipt is written by whoever signs, with the digest of the
already signed bytes. A verifier that rewrites the receipt it is
verifying stops verifying.

### What gets attached to the release

The list of what is published is **not** in the workflow: it is in a
script, and the workflow asks for the list instead of having its own:

```bash
bun scripts/release/publish-gate.mjs --stage <staging> --list
```

The gate fails closed if a target of the matrix is missing, if an
artifact goes unsigned, if an artifact the manifest describes is not
attached, if something the manifest does not describe is attached, if
two assets have the same name — the action that uploads them names them
by their `basename` and overwrites the one that was already there — or
if the attached manifest is not the merged one.

And also if the **transparency** is missing: the SBOM, the provenance
and the signed attestation. A release that is published and cannot be
audited is not published. The three are built by
`scripts/release/build-sbom.mjs` and checked by
`scripts/release/verify-sbom.mjs` before the workflow attaches
anything; [`docs/SBOM.md`](SBOM.md) explains what they are and how an
auditor revalidates them.

Whoever wants to check an already published artifact, on their machine:

```bash
# Linux: the signature is verified against the published keyring
gpg --no-default-keyring --keyring tanit-release-keyring.gpg \
  --verify Tanit_0.2.0_x64.deb.sig Tanit_0.2.0_x64.deb

# And the checksums
cd checksums && sha256sum -c SHA256SUMS

# macOS
codesign --verify --deep --strict --verbose=2 Tanit.app
spctl --assess --type install --verbose=2 Tanit.app
xcrun stapler validate Tanit.app

# Windows
signtool verify /pa /all /v Tanit_0.2.0_x64_en-US.msi
```

---

## Key rotation

The rotation is **not** done on the fly, and the active key is not
overwritten: a key that changes without leaving a trace stops being
able to verify the old releases.

| What rotates | When | Who | What has to be redone |
|---|---|---|---|
| Apple certificate | Before it expires, or if it is suspected to be compromised | Whoever administers the Apple Developer account | Re-notarize and re-sign the installers that are still being distributed, and publish the new keyring. |
| Microsoft certificate (EV) | Before it expires, or on any suspicion of exposure | Whoever administers the Azure account | Re-sign the `.msi` and the `.exe` with the new thumbprint. |
| GPG key of the release | Yearly, or on any suspicion of exposure | Whoever administers the keyring | Export the **new** public key to the published keyring, re-sign the artifacts and publish the keyring with **both** keys during the support window. |

During the rotation window, the published keyring contains **both**
keys: the old releases keep verifying and the new ones verify with the
new key. The old key is removed when nobody needs it anymore.

An **exposed** certificate or key is revoked, not rotated: and the
releases signed with them stop being trustworthy. That has to be said in
the release notes, not hidden.

---

## Troubleshooting

**"the credentials are incomplete"**
A variable that the provider declares mandatory is missing. The message
says **which one**. You look in the repository secrets, not on the
machine: the secrets reach the job through `secrets.*`, not through the
environment of whoever launched it.

**"codesign could not verify what it just signed"**
The signature was applied and does not verify. It is usually the
certificate — it expires, or it is not the Developer ID — or a binary
inside the `.app` that carries another signature. `codesign --verify
--deep --strict --verbose=4` says which of the two it is.

**"notarytool did not accept"**
Apple rejected the artifact. The status comes in the output of
`notarytool`: `Invalid` is usually an unsigned binary inside or one
without the hardened runtime; `Rejected` is an account problem.

**"stapler could not staple"**
The ticket did not get stapled inside the artifact. It is checked with
`xcrun stapler validate`. If the artifact is an `.app`, it has to be
**compressed again** after being stapled: the published `.app.zip` has
to be the one that carries the ticket inside.

**"the detached signature does not verify against the published keyring"**
The signature does not verify against the published keyring. Either the
keyring does not contain the key that signed — the wrong keyring was
published — or the artifact changed after being signed. In both cases,
**nothing** is published: it is signed again and measured again.

**"hdiutil could not build the image"**
The macOS image could not be built. It is usually an `.app` that was
half copied: `package-dmg.sh` needs the **complete** bundle and with
its execution permissions intact, because `hdiutil -srcfolder` copies
the files as they are.

**"the staging holds a file the manifest does not describe"**
A file was left over. Almost always it is an artifact from an earlier
run. It is deleted from the staging and measured again: a file that is
not in the manifest cannot be published, because nobody knows whether it
is signed.

**"the digest does not match the manifest"**
The artifact changed after being measured. Either it was touched by
hand, or the signed one is not the one that is going to be published. It
is signed again and measured again.

---

## What this document does **not** cover

- The signed **updater**: it is another slice ([i00003 S3](delendai/proposals/done/infras/i00003-release-industrial-desktop-ci-por-plataforma-signing-notarization-secure-updater-firmado-sbom-cyclonedx-checksums-firmados.md)), and it is not touched here.
- The CycloneDX **SBOM** and the provenance *attestation*: another slice
  too.
- The **channels** (alpha, beta, stable), the *staged rollout* and the
  *downgrade*: the first contract is stable semver.
