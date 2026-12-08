# The signed updater

How Tanit Desktop updates itself and why it can be trusted.

The updater does not download: **it decides whether what was downloaded
can be installed**. Everything below describes what is checked, in which
order, and what happens when something does not match.

---

## 1. The chain of trust

```
  release (CI)                     endpoint (HTTPS)                installed app
       │                                  │                              │
       │  scripts/release/                │                              │
       │   build-update-manifest.mjs      │                              │
       │        │                         │                              │
       │        ├─ signs the manifest ─────┼──► latest.json  +  .sig      │
       │        └─ signs each installer    │                              │
       │                                  │                              │
       │                                  ▼                              ▼
       │                        packages/desktop/src/updater.rs
       │                        (verifies signature, hash, version and platform)
```

Three implementations of the same rules, with different tools:

| Place | What it does | With what |
|---|---|---|
| [packages/desktop/src/updater.rs](../packages/desktop/src/updater.rs) | The client: it decides and aborts | `ring` (Ed25519), `sha2` |
| [scripts/release/build-update-manifest.mjs](../scripts/release/build-update-manifest.mjs) | It builds and signs the manifest | `openssl` |
| [scripts/release/verify-update.sh](../scripts/release/verify-update.sh) | It verifies, without the client | `openssl`, `jq` |

It is not duplication by accident: it is what makes a bug in one of
them not hide behind the other two, and what lets an auditor verify a
release **without the app**.

The shared contract —the field names, the abort codes and the
constants— lives in
[packages/contracts/interfaces/release/updater.interface.ts](../packages/contracts/interfaces/release/updater.interface.ts)
and in
[packages/contracts/constants/release/updater.constant.ts](../packages/contracts/constants/release/updater.constant.ts).
The test [tests/desktop/updater-contract.rs](../tests/desktop/updater-contract.rs)
compares the client with that contract, so the three cannot drift apart
without the test saying so.

---

## 2. The initialization contract

The updater is initialized with an **explicit** contract. There are no
implicit values hidden in the client:

| Field | What it is | Default |
|---|---|---|
| `endpoint` | Where the manifest is read from | `https://updates.tanit.dev/latest.json` |
| `publicKeyId` | Which public key is expected | `tanit-updater-v1` |
| `publicKeyPath` | Where the versioned key lives | `packages/desktop/keys/tanit-updater-public-key-v1.pem` |
| `currentVersion` | The installed version | the one of the package (`tauri.conf.json`) |
| `timeoutMs` | Maximum time of one request | `15000` |
| `retry` | Attempts, initial wait, ceiling and multiplier | `3`, `500 ms`, `4000 ms`, `2` |

The environment can **bound** the behaviour, never change its policy:

- `TANIT_UPDATE_ENDPOINT` — another endpoint (always HTTPS: the client
  aborts before requesting anything if it is not).
- `TANIT_UPDATE_TIMEOUT_MS` — another maximum time.
- `TANIT_UPDATE_MAX_ATTEMPTS` — other attempts.

**The private key never enters the app, nor the repository, nor the
build logs.** In the repository there is only the public key, which
grants no power: it only allows verification.

---

## 3. The manifest

The manifest travels over HTTPS and **travels signed**. Without a
signature there is no manifest.

```json
{
  "schema": "tanit.update.manifest/v1",
  "version": "0.2.0",
  "minimumSupportedVersion": "0.1.0",
  "generatedAt": "2026-10-29T00:00:00.000Z",
  "publicKeyId": "tanit-updater-v1",
  "signatureAlgorithm": "ed25519",
  "targets": [
    {
      "os": "linux",
      "arch": "x64",
      "bundle": "deb",
      "url": "https://updates.tanit.dev/releases/0.2.0/linux/x64/deb/Tanit_0.2.0_amd64.deb",
      "sha256": "…",
      "signature": "…",
      "size": 91523104
    }
  ],
  "provenance": {
    "source": "release-desktop",
    "workflow": "release-desktop.yml",
    "commit": "…",
    "builtAt": "2026-10-29T00:00:00.000Z"
  }
}
```

- The **signature** of the manifest goes **outside** (`latest.json.sig`,
  in base64). If it were a field inside, the client would have to parse
  a document it does not yet know whether to trust in order to decide
  whether to trust it.
- The **signature** of each installer goes **inside** the target: it is
  the one that attests the bytes that are going to be installed.
- The **hash** and the **signature** go together: a hash without a
  signature says "it has not changed", a signature without a hash says
  "somebody signed it". Together they say "somebody signed it and it
  has not changed".
- The **provenance** goes inside the signed manifest, so it is not a
  note: it is part of what the signature covers.

### Who produces the manifest

Nobody writes the manifest by hand: the release pipeline writes it, in
the `publish` job of
[.github/workflows/release-desktop.yml](../.github/workflows/release-desktop.yml),
after the installers of the four platforms are built, signed and
verified:

1. The **private** key comes out of the CI secret (`TANIT_UPDATER_KEY`),
   is materialized in a temporary file with `600` permissions and is
   deleted when it finishes. It is never in the repo nor in the logs.
2. `scripts/release/build-update-manifest.mjs` walks the artifacts the
   release manifest already describes, **recalculates** its SHA-256 and
   its size, signs each installer and signs the manifest. The base of
   the URLs is the one of the release assets.
3. `scripts/release/verify-update.sh` verifies the manifest with the
   public key of the repo, **without** the client: if the key of the
   secret is not the one of the repo, or if an artifact does not match,
   the job **fails closed** and nothing is published.
4. `latest.json` and `latest.json.sig` are attached to the release,
   next to the installers.

The endpoint the client reads (`https://updates.tanit.dev/latest.json`)
is an infrastructure name that **does not exist yet**: publishing it is
the work of whoever mounts the CDN that serves those attachments. What
does exist and is tested is the complete signing and verification
cycle.

---

## 4. What is checked and in which order

**Before downloading** (the manifest):

1. The endpoint is HTTPS. Without HTTPS nothing is requested.
2. The manifest parses and its `schema` is the expected one.
3. The manifest declares **the same key** as the contract.
4. The **signature** of the manifest verifies against the public key.
5. The offered version is **later** than the installed one.
6. The installed app is still supported by the manifest.
7. There is a target for **this platform**, and its URL is HTTPS.

**After downloading, before installing** (the installer):

8. The **hash** of the installer matches the one the manifest says.
9. The **signature** of the installer verifies.

If something fails, the updater **aborts**. There is no unsigned mode,
there is no download over HTTP and there is no "install anyway and warn
later". The abort has three things: a stable **code**, a **message** the
person sees, and a **security** event when the reason is a substitution
attempt.

The desktop contracts check that the real commands verify the signed
manifest, pin the approved version before downloading and verify the
hash and the signature before writing. The console verifier test alters
only the installer signature and signs the manifest again: a correct
hash is not enough.

### The abort codes

| Code | What happened | Security event? |
|---|---|---|
| `update.endpoint.missing` | There is no configured endpoint | no |
| `update.endpoint.not_https` | The endpoint or the target URL is not HTTPS | no |
| `update.endpoint.unavailable` | The endpoint did not answer | no |
| `update.manifest.missing` | The manifest did not arrive | no |
| `update.manifest.invalid` | The manifest is not valid or fields are missing | no |
| `update.manifest.schema_mismatch` | The manifest is of another schema | no |
| `update.public_key.invalid` | The public key is not a usable Ed25519 key | **yes** |
| `update.public_key.mismatch` | The manifest declares another key | **yes** |
| `update.signature.invalid` | The signature does not verify | **yes** |
| `update.version.not_newer` | The version is not later | no |
| `update.version.below_minimum` | The app is older than supported | no |
| `update.target.unsupported` | There is no installer for this platform | no |
| `update.download.failed` | The download failed | no |
| `update.hash.mismatch` | The hash does not match | **yes** |
| `update.size.mismatch` | The size does not match | **yes** |

#### Why `update.size.mismatch` is a security event

The size goes **inside** the signed manifest, so a size that does not
match means the downloaded bytes are not the ones that were signed. It
might look like it widens the "substitution attempt" set — the same
altered bytes produce both —, but taking it out of that set would be a
**discount on the alarm that the attacker controls**:

- `verify_artifact_hash` checks the size **before** the hash. If the
  size does not match, the hash is never checked.
- The console verifier (`scripts/release/verify-update.sh`) does
  **the same, in the same order**: first the size, then the digest.
  That is why it can emit `update.size.mismatch` and it is not a dead
  code: the two implementations are equivalent and a truncated
  installer produces the same code in both.
- If the size mismatch were an "operational problem", an attacker who
  **truncated** the installer would cause an abort classified as
  operational: the app would keep working, there would be no security
  event and the security log would have nothing in it.
- With both mismatches as a security event, the same truncation leaves
  the same trace as an installer of a different size.

The rule that is followed is: **the classification of an abort cannot
depend on what the attacker did**. That is why the size and the hash
are the two security events of the installer. The list lives in
[updater.constant.ts](../packages/contracts/constants/release/updater.constant.ts)
(`UPDATE_SECURITY_EVENT_CODES`) and in
[`UpdateRejection::is_security_event`](../packages/desktop/src/updater.rs),
and
[tests/desktop/updater-contract.rs](../tests/desktop/updater-contract.rs)
pins that both sides say the same thing.

### Who calls the updater and who sees the event

Three pieces, and all three exist:

| Piece | What it does | Where |
|---|---|---|
| The boot check | On boot, the app asks whether there is an update, in the background and without blocking the window | [main.rs](../packages/desktop/src/main.rs) (`setup`) |
| The command | The webview can ask for it again | `check_for_updates`, `download_update`, `update_status` |
| The security event consumer | It writes the event in the app log | [update_log.rs](../packages/desktop/src/update_log.rs) |

The app emits two Tauri events:

- `tanit://update-status` — the result of the check, what the interface
  sees.
- `tanit://update-security-event` — **only** when the reason is a
  substitution attempt.

The security event **does not stay in the event**: it is written to a
file, one line per event, in JSON, in the app's log directory
(`update-security.log`). The format is JSON because what is read later
is read by a machine:

```json
{"timestamp":"2026-10-29T10:15:00Z","event":"update.security","code":"update.signature.invalid","message":"The update manifest signature does not verify. Nothing is downloaded and nothing is installed.","version":"0.1.0","endpoint":"https://updates.tanit.dev/latest.json"}
```

What is **not** there yet: a surface in the Angular interface that
shows the message to the person. The event and the message reach the
webview, and the event is persisted in the log; painting it in the
window is the app's work, not this piece's. It is noted as such in the
proposal of the slice.

---

## 5. Key rotation

The public key is **versioned**: the identifier goes in the file name
(`tanit-updater-public-key-v1.pem`) and the manifest declares with
which key it was signed.

### Rotating

> **What the code supports today is a *cutting* rotation.** There is no
> compatible mode: the client has **one** key and **one** identifier
> (`UpdaterContract.public_key_id` and `UpdaterContract.public_key_pem`),
> and it aborts with `update.public_key.mismatch` as soon as the
> manifest declares another identifier. What follows is the real
> procedure, with the exact order; §5.1 explains why the cut is
> unavoidable and how it is minimized.

1. Generate the new pair **outside the repository**:
   ```bash
   openssl genpkey -algorithm ed25519 -out updater-v2.pem
   openssl pkey -in updater-v2.pem -pubout -out tanit-updater-public-key-v2.pem
   ```
2. Publish the new key in the repo as
   `packages/desktop/keys/tanit-updater-public-key-v2.pem`. Publishing
   the key changes **nothing** in the client: it only adds a file.
3. Put the **private** key in the CI secret store
   (`TANIT_UPDATER_KEY`). Never in the repository.
4. Change the default `publicKeyId` and the `publicKeyPath` in
   [updater.constant.ts](../packages/contracts/constants/release/updater.constant.ts)
   and in `packages/desktop/src/updater.rs`, and publish a release of
   the app with that change. **That release is downloaded by hand**: the
   updater of the previous version only accepts manifests signed with
   the old key, and this new build only accepts the new one.
5. Wait for the fleet to be on that release (the automatic channel
   keeps serving the manifest of the old key, and it is the one that
   carries it there).
6. Publish a new manifest signed with the **new** key from that moment
   on. The clients that have not updated yet stop being able to update
   themselves and get `update.public_key.mismatch`.

The rule that cannot be skipped: **the active key is not overwritten
in silence**. Changing the key file without changing the identifier
breaks the updates in flight without anybody noticing.

### 5.1 Why the cut is unavoidable

The manifest is signed with **one** key and the client verifies with
**one** key. At every moment the two have to be the same, or the client
aborts. Hence the arithmetic:

| Moment | Manifest signed with | Client v1 | Client v2 |
|---|---|---|---|
| Before rotating | v1 | works | does not exist |
| Release with the v2 key, manifest still on v1 | v1 | works | **aborts** (`mismatch`) |
| Manifest on v2 | v2 | **aborts** (`mismatch`) | works |

The middle row is what makes the cut unavoidable: at some point there
are clients with the old key and clients with the new one, and only one
of the two groups can talk to the channel. Accepting both keys at once
—a list of keys in the contract, and the client trying each one— is
what would make the change transparent, and **it is not implemented**:
the contract has a `publicKeyId` and a `publicKeyPem`, not a list.

The order of §5 (publish the key, cut the release with the new key,
**wait** for the migration, and only then change the manifest) is the
one that minimizes the cut: while the manifest stays on the old key,
the old group keeps updating; when it changes, only the ones that did
not reach the new release are left without a channel, and those are
warned about or attended by hand.

> **Operational notice:** the public key `tanit-updater-v1` that is in
> the repository today **has no private half anywhere**: the one used to
> generate it was destroyed. With the current state of the repository,
> the first publishable manifest is the one signed with a **new** key —
> that is, the first rotation in history — or with the private half of
> `v1`, which has to be provisioned in the CI secret store. See §3
> ("Who produces the manifest").

### If the key is compromised

1. Publish a new key (v2) and update the client.
2. Publish a new manifest signed with v2.
3. Revoke v2 as soon as the whole fleet has moved to v3.
4. The manifests signed with the compromised key are rejected from that
   moment on: it is exactly the behaviour an attacker wants not to have.

---

## 6. Manifest compatibility

- The `schema` (`tanit.update.manifest/v1`) changes **when the shape
  changes**. A client that sees another schema aborts with
  `update.manifest.schema_mismatch`: it does not try to understand it
  halfway.
- The `signatureAlgorithm` only admits `ed25519`. If another one is
  added someday, it is added as a new value and the old client aborts.
- `minimumSupportedVersion` is the **policy of the manifest**, not of
  the client: it says from which version the manifest still knows how to
  talk to the clients. If the installed app is older, the updater aborts
  with `update.version.below_minimum` and says that the release has to
  be downloaded by hand.
- New fields are **added**; old ones are not removed within the same
  schema. Removing a field is a schema change.

---

## 7. Independent verification

An auditor does not need the app. With `openssl` and `jq`:

```bash
# 1. The signature of the manifest
base64 -d latest.json.sig > /tmp/manifest.sig
openssl pkeyutl -verify -pubin -inkey tanit-updater-public-key-v1.pem \
  -rawin -in latest.json -sigfile /tmp/manifest.sig

# 2. The hash of the installer
sha256sum Tanit_0.2.0_amd64.deb
# and compare it with the .sha256 of the manifest target

# 3. The signature of the installer
jq -r '.targets[] | select(.os=="linux" and .arch=="x64" and .bundle=="deb") | .signature' \
  latest.json | base64 -d > /tmp/artifact.sig
openssl pkeyutl -verify -pubin -inkey tanit-updater-public-key-v1.pem \
  -rawin -in Tanit_0.2.0_amd64.deb -sigfile /tmp/artifact.sig
```

Or, with the verifier of the repo, which does the same and also checks
the version, the platform and that the URL is HTTPS:

```bash
scripts/release/verify-update.sh \
  --manifest latest.json \
  --signature latest.json.sig \
  --public-key packages/desktop/keys/tanit-updater-public-key-v1.pem \
  --key-id tanit-updater-v1 \
  --platform linux/x64/deb \
  --current-version 0.1.0 \
  --stage <staging>
```

It exits with `0` if everything matches and with `1` if something does
not match, saying **what** did not match.

---

## 8. Rollback

### What it means here

The updater **does not downgrade**. A manifest that offers an older or
equal version is rejected with `update.version.not_newer`, always and
deterministically. There is no "leave me behind" switch: that decision
is not in the client, because a client that can go back is a client an
attacker can use to go back.

### If a release goes wrong

A rollback **of the release** is done by publishing another release,
with a **higher** version and the content fixed. The new manifest is
the one that is served, and the clients that check for updates move to
that version.

Procedure:

1. Fix the problem and build a new release with a higher version
   (`0.2.1`, for example). The same version is **not** republished: the
   current manifest is already signed and published, and the clients
   that downloaded it do not read it again.
2. Sign the manifest again with the active key.
3. Verify with `verify-update.sh` before publishing.
4. Publish. The clients that check for updates will see the new version.

### If the manifest is wrong

- **Invalid signature**: the client aborts and installs nothing.
  Publish a new manifest signed correctly; the bad one can be taken
  off the endpoint, but it is not needed: the client already rejects
  it.
- **Hash that does not match**: same as above. It is also a security
  event: you have to look at **what** was published.
- **Wrong key**: `update.public_key.mismatch`. Either it is published
  with the key the client expects, or the client is updated (see §5).

### If the endpoint goes down

The app stays on the installed version and says so. The retries
(3 by default, with a growing wait) absorb a transient failure; from
then on, the message is "the update server could not be contacted" and
it can be retried by hand. It **never** downloads without a signature to
"carry on in the meantime".

---

## 9. Reproducing it locally

Without network, without an account and without private keys in the
repository:

```bash
# The client contract, with local fixtures
cargo test --test updater_contract --manifest-path packages/desktop/Cargo.toml

# The complete cycle: build, sign and verify
bunx vitest run --project cli tests/release/updater.spec.ts
```

The key the tests use is generated in the test itself with `openssl`
and its private half is deleted with the temporary directory. The only
versioned thing is the public key.

---

## 10. What this document does not cover

- **The installation itself**: the updater leaves the verified installer
  in the downloads folder. That the system installs it, and with which
  permissions, is up to the operating system.
- **The channels**: there is no alpha, no beta, no staged rollout. The
  contract is stable semver.
- **The release signature**: the per-platform signature (codesign,
  Authenticode, GPG) belongs to [i00003 S2](RELEASE.md) and is
  different from the updater signature. They are two layers: the one of
  the operating system and the one of the update channel.
- **The interface surface**: the abort message reaches the webview and
  the security event stays in the log, but there is **no** screen yet in
  the Angular app that shows it to the person. That consumer is the
  app's work, not this piece's.
- **The publishing of the endpoint**: the name
  `https://updates.tanit.dev/latest.json` is the agreed destination;
  serving it (the CDN, the `latest.json` and its `.sig` at the root) is
  infrastructure that is not mounted yet.
- **The private key of `tanit-updater-v1`**: it does not exist anywhere
  (see the notice in §5). The pipeline is wired and tested, but the
  first real manifest requires provisioning the key in the CI secret
  store or rotating the key.
