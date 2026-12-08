# SBOM and provenance — what is published with each release

Every Tanit release publishes three transparency documents:

| Document | File | What it is for |
| --- | --- | --- |
| **SBOM** | `Tanit_<version>-<os>-<arch>.cdx.json` | Saying **what the binary carries**: components, versions, hashes and the dependency graph. |
| **Provenance** | `Tanit_<version>-<os>-<arch>.provenance.json` | Saying **where the build came from**: the SLSA statement, in clear text. |
| **Attestation** | `Tanit_<version>-<os>-<arch>.intoto.jsonl` | The same thing, **signed**: the DSSE envelope with the Ed25519 signature over the payload. |

There is a set per platform, because the binaries are different. All
three are published **next to the installers**, in the same release, and
the publishing **fails closed** if any of them is missing.

---

## Who consumes this

| Consumer | What it needs | Where it finds it |
| --- | --- | --- |
| The security team of whoever deploys Tanit | To know what is inside the binary that goes to production | The `.cdx.json` of its platform |
| A vulnerability scanner (Dependency-Track, Grype, Trivy, OpenSCAP) | An inventory with purls and hashes | The `.cdx.json`: it can be uploaded as it is |
| A supply chain auditor | Evidence that the binary is the one built from the commit it says | The `.intoto.jsonl` plus the `release-manifest.json` |
| The updater | To know that the installer it offers is the one the SBOM describes | The mutual validation between the updater manifest and the SBOM |
| The team that answers an incident | "does this carry the vulnerable version of X?" | A query to the SBOM, with no download |

The SBOM is published **in the release**, not in a separate service: it
is a versioned asset next to the binaries it describes, and that is why
it can be downloaded, archived and audited years later.

---

## The format: CycloneDX 1.6

The document is [CycloneDX](https://cyclonedx.org/) JSON in version
**1.6**. The fields a verifier has to find:

| Field | What it is |
| --- | --- |
| `bomFormat` | `"CycloneDX"`. |
| `specVersion` | `"1.6"`. |
| `serialNumber` | `urn:uuid:<uuid>`, unique per document. |
| `version` | The version of the **document**, not of the product. |
| `metadata.timestamp` | When it was generated. |
| `metadata.component` | The root component: the desktop window. |
| `metadata.supplier` | Who is responsible for the software, when it is known. |
| `metadata.lifecycles` | `build`: the document describes the result of a build. |
| `components[]` | Everything the binary carries. |
| `dependencies[]` | The graph: who depends on whom. |

Every component carries a `bom-ref`, which is its stable identity
inside the document, and a `purl` when it has one. The `bom-ref`s are:

| Class | Shape | Example |
| --- | --- | --- |
| Release artifact | `file:<path>` | `file:linux/x64/deb/Tanit_1.0.0_x64.deb` |
| Rust crate | `pkg:cargo/<name>@<version>` | `pkg:cargo/ring@0.17.14` |
| npm package | `pkg:npm/<name>@<version>` | `pkg:npm/zod@4.6.7` |
| Product | `pkg:generic/tanit-<piece>@<version>` | `pkg:generic/tanit-apisrc@1.0.0` |
| Native library | `pkg:generic/<name>` | `pkg:generic/libwebkit2gtk-4.1` |

### What it contains

- **Tanit Desktop**: the root component, with its version.
- **The `apisrc` sidecar**: the binary that goes inside the installer and
  talks with the user's project. It is half of the product.
- **The Rust graph**: the crates that really go into the window binary,
  taken from `packages/desktop/Cargo.lock`, with their resolved version
  and the checksum of the `.crate`. The ones in `[build-dependencies]`
  and `[dev-dependencies]` — `tauri-build` and company — are **not**
  declared: they are resolved in the lockfile like any other, but they
  do not travel inside the product, and declaring them would be saying
  that the binary carries a crate compiler inside.
- **The build tools**, declared as what they are: `patchelf` is used by
  the Linux runner to rewrite the ELF of the binary, it does not go
  inside the product, and the SBOM says so with the property
  `tanit:build-tool: not packaged`.
- **The Bun graph**: the packages that really go into the sidecar.
  `bun build --compile` puts inside the transitive closure of the CLI's
  runtime dependencies — `zod`, `@babel/parser` and `@babel/types` —,
  and that is what the SBOM lists. The 1070 entries of the lockfile
  include the Angular compiler and the test runner, which do not travel
  in the binary: an SBOM that listed them would be saying that a
  TypeScript compiler is being distributed.
- **The native libraries** the app links against the system, per
  platform.

### What it never contains

Secrets, private keys, private certificates, credentials and temporary
files. It is not a courtesy: if one of those files is in the staging,
**the release stops**. A staging with a private key inside is a staging
that publishes a private key, and an SBOM that does not mention it does
not prevent it: it only hides the evidence.

The patterns are in
[`packages/contracts/constants/release/sbom.constant.ts`](../packages/contracts/constants/release/sbom.constant.ts)
and cover keys (`.pem`, `.key`, `.p12`, `.pfx`, `id_ed25519`),
credentials (`.env`, `.netrc`, `*credential*`, `*secret*`, `*token*`)
and temporaries (`.tmp`, `.partial`, `*~`, `.swp`).

### The honest limit

The native libraries are the least precise part of the document: the
list comes from what the app **links** against the system, not from a
scan of the signed binary, and its version is `system` because the
number comes from the operating system. A scan of the binary would give
the same set with a worse resolution, and it would not tell a system
library apart from a packaged one. The crates and the npm packages, on
the other hand, come from the lockfiles: they are exact.

---

## Common queries

The document is JSON: `jq` is enough, and there is nothing to install.

**What does the binary carry?**

````bash
jq -r '.components[] | "\(.name)@\(.version)"' Tanit_1.0.0-linux-x64.cdx.json
````

**Which version of a given dependency does it carry?**

````bash
jq -r '.components[] | select(.name == "ring") | .version' Tanit_1.0.0-linux-x64.cdx.json
````

**Is there any dependency with a given version?** (to cross-check with
a CVE advisory)

````bash
jq -r --arg v "0.17.14" '.components[] | select(.version == $v) | .name' Tanit_1.0.0-linux-x64.cdx.json
````

**What does the sidecar depend on?**

````bash
jq -r --arg ref "pkg:generic/tanit-apisrc@1.0.0" \
  '.dependencies[] | select(.ref == $ref) | .dependsOn[]' Tanit_1.0.0-linux-x64.cdx.json
````

**What dependencies does a given component have?**

````bash
jq -r --arg ref "pkg:cargo/ring@0.17.14" \
  '.dependencies[] | select(.ref == $ref) | .dependsOn[]' Tanit_1.0.0-linux-x64.cdx.json
````

**Do the SBOM hashes match the ones in the release manifest?**

````bash
jq -r '.artifacts[] | "\(.sha256)  \(.path)"' release-manifest.json
jq -r '.components[] | select(."bom-ref" | startswith("file:")) |
  "\(.hashes[0].content)  \(."bom-ref" | ltrimstr("file:"))"' Tanit_1.0.0-linux-x64.cdx.json
````

The two lists have to match **file by file**. The verifier checks it,
and fails if they do not.

---

## The correlation with the manifest and with the checksums

The three documents of a release talk about the same bytes, and each one
anchors them in its own way:

| Document | What it anchors | How it anchors |
| --- | --- | --- |
| `release-manifest.json` | The final artifact | Recalculated SHA-256, plus the signature of its platform |
| `SHA256SUMS` (Linux) | The artifacts of the platform | `sha256sum`, and the file goes signed with GPG |
| The SBOM | The components | SHA-256 of the artifacts, SHA-512 of the npm tarballs, the lockfile checksum on the crates |
| The attestation | The SBOM and the artifacts | The SLSA statement declares them as *subjects*, with their digest |

The rule is that **the hash is recalculated, not copied**: the manifest
measures it over the file, the SBOM verifier measures it again, and the
attestation declares it as a signed subject. If two of the three do not
match, there is a file that changed after being signed, and the release
does not ship.

### The mutual validation with the updater

The manifest the updater offers (`latest.json`, signed with Ed25519)
says, per target, the SHA-256 of the installer. The SBOM verifier
compares that hash with the one of the artifact in the release manifest
and with the one of the SBOM component:

```
latest.json (S3) ──sha256──► release-manifest.json (S2) ──sha256──► SBOM (S4)
```

If the three do not say the same thing, the updater is offering
something the SBOM does not describe, and the client would install a
binary nobody has audited.

### The attestation and the provenance

The **provenance** is the SLSA statement in clear text: it is read,
indexed and compared without tools. The **attestation** is the same
statement inside a DSSE envelope, with the signature on top.

The signature is Ed25519 over the DSSE PAE (`DSSEv1 <len> <type> <len>
<payload>`), which is what `actions/attest-build-provenance` and
`cosign` sign. The private key lives in the CI secret store and comes
out of it for a moment; the public key is the one that verifies.

The *subjects* of the statement are the **SBOM** and the **artifacts**.
That is why an attestation from another build does not serve here: its
subject is another SBOM, with another digest, and the verifier says so.

### The published provenance is cross-checked against the signed one

The release publishes **both**: the statement in clear text
(`.provenance.json`) and the same statement inside the signed envelope
(`.intoto.jsonl`). Publishing both without checking that they say the
same thing is publishing two versions of the truth, and only one of them
is signed.

The verifier demands it: the published provenance has to match the
signed payload in the `predicateType`, in the **subjects with their
digests**, in the `builder.id` and in the **commit**. If somebody edits
the `.provenance.json` in clear text — to change the commit, the builder
or a digest — the release does not ship.

### The chain controls and the tests that tie them

A security control is worth what its test is worth. If the verifier
stops checking the signature and the suite stays green, the control does
not exist: the only thing it says is that nobody has looked at it.

That is why **every** control of `verify-sbom.mjs`, `build-sbom.mjs` and
`publish-gate.mjs` has a test that starts from the real output of the
builder —the staging, the SBOM, the provenance and the real
attestation— and breaks it through a single path. The tests live in
`tests/release/sbom.spec.ts`: the section "every control of the SBOM
verifier is tied to a test" walks them one by one, and the section "the
whole release" ties the ones that can only be checked with the four
SBOMs of the release.

The rule that applies is simple: **the guard has to fall when the
control is removed**. To check it, the control is neutralized — and it
is looked at whether the test that ties it turns red — in one of these
three ways, depending on how it is written:

| How the control is written | How it is neutralized |
| --- | --- |
| `requireThat(condition, message)` | The condition becomes `true`: the control no longer checks anything. |
| `problems.push(message)` | The statement disappears: the problem stops existing. |
| `throw new ReleaseError(message)` | The statement becomes `void 0`: the script no longer refuses to go on. |

A control that can be deleted without anything breaking is not tied: the
test that ties it has to turn red.

#### How the fixture is broken through a single path

An edited SBOM changes its digest, and then the attestation stops
describing it: the only failure would be "the attestation is from
another build" and the control that is being tested would never be
seen. That is why the mutations **sign again** the attestation with the
fixture's key — which is born and dies with the test, in a temporary
directory — so that the link still holds and the only problem is the one
of the mutation.

#### The controls that depend on the environment

Two controls cannot be triggered with the fixture: they need the broken
repo or an absent `openssl`. Both are triggered without touching the
repo:

- **A fake repo root**: the root helper looks for `package.json` and
  `delendai.config.json` by walking up from the script itself, so a copy
  of the sources with those two markers **is** a repo. In the copy, the
  desktop `Cargo.toml` can be a directory — which cannot be read —, or
  the `bun.lock` may declare no runtime dependency at all.
- **A `PATH` without `openssl`**: the signature can neither be checked
  nor verified. The verifier has to say so and stop, not carry on as if
  the attestation were signed.

#### The controls that have no test

| Control | Why not |
| --- | --- |
| `the SBOM could not be read` (the second read) | The SBOM has already been read and parsed; making the second read fail requires a race. |
| `there is no SBOM to verify` | It is defensive: to reach it the SBOM has to have failed before, and then there is already a problem that is reported. |

And two more that the **semantics of the publishing patterns** make
unreachable: the gate attaching two `release-manifest.json` — the merged
one and one per platform —, and attaching a manifest that is not the
merged one. The publishing patterns only let a `release-manifest.json`
— the merged one — reach the list, so the two cases cannot be built. The
control exists; what cannot be done is triggering it.

---

## The attestation key

The attestation is signed with **Ed25519**. There are two halves of
that key, and only one is published:

| Half | Where | What it is |
| --- | --- | --- |
| **The private one** | The GitHub secret `TANIT_ATTESTATION_KEY` | It signs the attestation on the runner. It does not leave it: the script asks for it **by path**, writes it to a temporary file with closed permissions and deletes it when it finishes. |
| **The public one** | [`packages/desktop/keys/tanit-release-attestation-v1.pub.pem`](../packages/desktop/keys/tanit-release-attestation-v1.pub.pem), versioned **and attached to every release** | What verifies the attestation. Without it, whoever downloads the release has nothing to check it with. |

The public key is attached **by its path**, not by a pattern: the
publishing gate (`scripts/release/publish-gate.mjs`) takes it from the
repository — where the release tag versions it — and adds it to the list
of assets the release action uploads. It is not looked for in the
staging with a glob, and on purpose: a copy in the staging would be
uploaded with the same name as the versioned one and would overwrite it
when attached — four copies per platform, the same `basename` four
times —, and besides that the manifest does not describe it, so it
would be an asset nobody has audited. The published key is the
versioned one, and only that one.

The key identifier is `tanit-release-attestation-v1`, and it is the
`keyid` each DSSE envelope carries. It is not the GPG key of the
release — that one signs the `SHA256SUMS` of Linux — nor the one of
the updater — that one signs the manifest the updater installs. The
three are separated in [`SECURITY.md`](../SECURITY.md), §4.5.

### CI fails closed if the secret is not the published key

The pipeline checks that the public key that comes out of the secret is
**the same** as the one versioned in the repo, comparing the DER of the
two. If they are not, the job dies with a message that says what to do.

It is not a detail: if the secret were a different key, the published
attestation would be signed with a key that is not in any public place,
and nobody — neither the CI nor an auditor — could verify it.

### The rotation of the attestation key

The rotation is a **visible** act, not a silent file change:

1. The new pair is generated:
   `openssl genpkey -algorithm ed25519 -out v2.key`.
2. The new **public** key is published, versioned, with its new
   identifier: `packages/desktop/keys/tanit-release-attestation-v2.pub.pem`,
   and `SBOM_DEFAULT_KEY_ID` becomes `tanit-release-attestation-v2`.
3. The **private** one is stored in the secret `TANIT_ATTESTATION_KEY`
   (the secret's file is **not** versioned, never).
4. CI checks that the new secret matches the new public key and fails
   closed while it does not.
5. The two public keys coexist: v1 stays published and verifies the
   attestations of the old releases, and v2 signs the new ones.

The identifier goes in the `keyid` of each envelope, so an old
attestation is still attributable to the key it was signed with.

---

## Retention

| Document | Retention | Why |
| --- | --- | --- |
| SBOM, provenance and attestation | **Forever**, next to the release | They are the evidence of what was published. A release without an SBOM cannot be audited five years later. |
| `release-manifest.json` | Forever | It is the measurement of what was attached. |
| `SHA256SUMS` and its signature | Forever | They are the proof of the Linux checksums. |
| Attestation public key | Forever, versioned | Without the public key, an attestation from three years ago cannot be verified. |

The release they are part of is the one that is kept. While the release
exists on the hosting, the SBOM exists with it.

The attestation key is **rotated with a version**: the new one has
another identifier (`tanit-release-attestation-v1` → `-v2`) and the two
public keys coexist until the first one stops serving to verify.

---

## Revalidation: the auditor's procedure

This is the path whoever receives a `Tanit_1.0.0-linux-x64.deb` and
wants to know what it is and where it comes from follows. Everything is
local: no network and no accounts.

### 1. Gather the five documents

From the release: the installer, the `release-manifest.json`, the
`Tanit_1.0.0-linux-x64.cdx.json`, the
`Tanit_1.0.0-linux-x64.provenance.json` and the
`Tanit_1.0.0-linux-x64.intoto.jsonl`. And the attestation public key:
`tanit-release-attestation-v1.pub.pem`, which the release attaches and
which is also versioned in the repository, in the release tag.

### 2. Check the hash of the installer

````bash
sha256sum Tanit_1.0.0_x64.deb
jq -r '.artifacts[] | select(.path | endswith(".deb")) | .sha256' release-manifest.json
````

The two values have to be equal. If they are not, the binary you have
is not the one that was published: stop.

### 3. Verify the whole SBOM

````bash
bun scripts/release/verify-sbom.mjs \
  --sbom Tanit_1.0.0-linux-x64.cdx.json \
  --attestation Tanit_1.0.0-linux-x64.intoto.jsonl \
  --provenance Tanit_1.0.0-linux-x64.provenance.json \
  --stage <the staging with the release files> \
  --manifest release-manifest.json \
  --public-key tanit-release-attestation-v1.pub.pem \
  --key-id tanit-release-attestation-v1 \
  --require-provenance
````

The verifier **recalculates** the hashes from the staging, checks the
schema, that the mandatory components are there, that the graph is
complete, that the attestation signature verifies, that the `keyid` is
the expected one, that the provenance is from this build and that the
**published** provenance is the same as the **signed** one. It exits
with code 0 if everything matches and with code 1, explaining what does
not, if not.

### 3 bis. Verify the signature without the verifier

If you only want to check that the attestation is signed by the
published key, the DSSE PAE is redone by hand:

````bash
# The payload of the envelope, and the PAE that was signed.
jq -r '.payload' Tanit_1.0.0-linux-x64.intoto.jsonl | base64 -d > statement.json
jq -r '.signatures[0].sig' Tanit_1.0.0-linux-x64.intoto.jsonl | base64 -d > sig.bin

printf 'DSSEv1 %s %s %s ' \
  "$(printf '%s' 'application/vnd.in-toto+json' | wc -c)" \
  'application/vnd.in-toto+json' \
  "$(wc -c < statement.json)" > pae.bin
cat statement.json >> pae.bin

openssl pkeyutl -verify -rawin -pubin \
  -inkey tanit-release-attestation-v1.pub.pem \
  -in pae.bin -sigfile sig.bin
````

The `Signature Verified Successfully` output is the proof that the
attestation was signed by the published key.

### 4. Check the platform signature

On Linux, the GPG signature of the `SHA256SUMS` and the one of each
artifact are verified against the keyring published in the release
itself:

````bash
gpg --no-default-keyring --keyring tanit-release-keyring.gpg --verify SHA256SUMS.sig SHA256SUMS
````

On macOS, `codesign --verify --strict` and the stapled notarization
ticket; on Windows, `Get-AuthenticodeSignature`. What matters is that
the `signer` and the `keyId` the manifest says are the ones that appear
in the binary.

### 5. Correlate with the updater manifest

If the release updated the installer, the `latest.json` the client
consumes says the same SHA-256 per target. The SBOM verifier checks it
on its own only when it is given `--update-manifest`.

### 6. Read the SBOM

With the queries above: what it carries, which versions, which graph.

### 7. Check the coverage

An SBOM that does not declare a dependency the binary does carry is an
incomplete SBOM. The verifier checks it against the sources — the
desktop `Cargo.toml` and the sidecar's runtime roots —, so an SBOM
missing a direct dependency does not pass. An SBOM can be incomplete at
the tail of the graph (a transitive dependency nobody declares), and no
tool detects that without analyzing the binary.

---

## What this SBOM does **not** say

- **It does not say the code is safe.** It says what is there. The
  judgement belongs to whoever audits.
- **It is not a signature.** The signature is in the attestation, and
  the SBOM is what the attestation signs.
- **It does not replace the platform verification.** The SBOM does not
  check that the `.msi` is signed by Microsoft; the manifest says that
  and `verify-signature.sh` checks it.
- **It does not cover the native libraries with their version.** The
  system ones are versioned by the operating system, not by the release.

---

## What this SBOM **does** do

A binary of a Tanit release carries in front of it a verifiable
inventory of its content, a signed provenance that says where it came
from, and a verifier that **fails closed** when any of that does not
match. The publishing of the release depends on the three of them being
there and on the verifier accepting them: it is not an attached
document, it is a condition for publishing.

---

## See also

- [`docs/RELEASE.md`](RELEASE.md) — the release pipeline, the signatures
  and the credentials.
- [`docs/UPDATER.md`](UPDATER.md) — the signed updater and the manifest
  it consumes.
- [`SECURITY.md`](../SECURITY.md) — the threat model, the private report
  and the supported versions.
