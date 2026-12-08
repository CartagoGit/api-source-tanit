# CI

## Branch protection

The gate [scripts/gates/branch-protection.script.ts](../scripts/gates/branch-protection.script.ts) checks the real GitHub policy for **the two branches the policy declares** — the integration one and the release one — and for any `release/*` branch that exists in the repository. The names are not written in the script: they come from `development.branches` in [delendai.config.json](../delendai.config.json), and if the block is missing the gate **refuses to start** instead of protecting some invented names — a gate that assumes its own expectation passes whatever it finds.

The validation demands two things:

1. `protected=true`
2. `required_status_checks.contexts` contains the checks the policy declares in `development.integration.requiredChecks` — today, one: `ci-summary`

Besides that, each branch is compared with **the number of approvals its role calls for**:

| Branch | Approvals | Where it comes from |
| --- | --- | --- |
| Integration (`develop`) | `development.integration.requiredApprovals` | it integrates on its own |
| Release (`main`) | `development.integration.releaseRequiredApprovals` | it is where a version is cut: the gate stays closed until somebody has looked |

A release branch protected with **fewer** approvals than the policy declares is a branch through which a version can ship without anybody having looked at it; the gate fails and states both numbers — the ones the branch asks for and the ones the policy declares. The comparison is per branch, not per repository: `develop` and `main` are the same repository with two different jobs, and they do not have the same gate. The `release/*` branches follow the integration count: they are not the cut branch, they are another gate.

> This is not hypothetical: `main` was red because it demanded linear history while the policy declares `mergeMethod: "merge"`. A squash flattens the history and leaves out of the tree the commits that `lint:proposals` audits, so `shippedIn` stop being ancestors of `HEAD` and the gate fails with 166 unreachable references. The gate now compares, on each branch, the linear history, the force-push and the deletion against what the policy declares, and the merge method against what **the repository** declares — which is where that switch lives. When they diverge, the message says **what** diverges and **what to do**: protect the branch — or the repository, which is where the merge method lives — with the policy, or change the policy.

The `ci-summary` job uses [scripts/gates/ci-summary.script.ts](../scripts/gates/ci-summary.script.ts)
and returns `exit 1` when any required job ends in `failure`, `cancelled` or `skipped`.
There is also the workflow [ci-summary.yml](../.github/workflows/ci-summary.yml), which keeps a
visible check for the final conclusion of the `validate` workflow.

### When it runs

The `branch-protection` job of the [validate.yml](../.github/workflows/validate.yml) workflow is no longer tied to `develop`: it runs on any push to a branch. Watching a single branch left the others unwatched: a badly protected release branch found out on promotion day, when it was already too late to fix it without broken history.

The workflow is triggered on `main` and on `develop`, so the gate does run on the branch where a version is cut. The two facts go together and both have their test: if the list of branches the gate decides to look at left out the release one, the gate would stop looking at it; and if the job's `if` went back to looking only at `develop`, the gate would not reach `main`. In both cases the CI would stay green while the release branch stayed unwatched.

## The branch cycle: develop → main → develop

There are two branches with two different jobs. `develop` is where the work
happens; `main` is where a version is cut. And the work goes **in both
directions**:

```
develop ──promotion──▶ main ──rehydration──▶ develop
```

The **promotion** is a PR from `develop` to `main`, and it is a decision that
gets reviewed: `main` asks for one approval, and that is why the
auto-approval bot gives it when the PR is signed by the owner and the
validation is green.

The **rehydration** was the missing piece. Without it, `main` keeps commits
that `develop` does not have, and the next promotion collides:
`requireLatestIntegration` — the `strict` of the required checks — demands
that the branch being promoted **contains** the branch it is promoted
towards. The symptom was a promotion PR in `dirty` with no explanation, and
a red `main` because the squash of the previous promotion had left out of
the tree the commits that `lint:proposals` audits.

The [rehydrate-develop.yml](../.github/workflows/rehydrate-develop.yml)
workflow closes the cycle on its own: it triggers on every `push` to
`main`, and if `develop` does not contain `main`, it prepares a branch,
merges `main` into it with a merge commit, opens a PR against `develop` and
turns on the auto-merge.

Three decisions that are not obvious:

- **It is a PR, not a push.** `develop` is a protected branch: a direct
  push is rejected with *"Changes must be made through a pull
  request"*. And the auto-merge does not need approval here, because
  `develop` asks for **zero** approvals: all it needs is for `ci-summary`
  to be green.

- **The tree does not change.** `main` has nothing that `develop` does not
  already have: its commit is a squash of commits that `develop` keeps in
  its history, and after a promotion with a merge commit its tree is the
  tree `develop` had at that moment. The merge uses the `ours` strategy:
  it takes the tree of `develop` and records `main` as second parent. What
  is recovered is the **lineage**, which is what was being lost. Before
  merging, the workflow **checks** that the tree of `main` exists in the
  history of `develop`; if it does not exist — somebody rewrote `main` by
  force — the workflow stops with the reason instead of bringing in
  content that was missing without anybody looking at it.

- **The workflow ends green when the cycle is closed**, not when the PR
  exists. It waits for the PR to be integrated, deletes the single-use
  branch and checks the invariant again. A green that only meant "I
  opened a PR" would lie about what the workflow promises.

`tests/cli/rehydrate-develop.spec.ts` watches the three things that can
break silently: that it stops triggering, that it pushes where it must
not, and that it passes without having rehydrated anything.
### The workflow YAML

A workflow with broken YAML **does not fail where you can see it**. GitHub
runs it with the **file name** instead of its own, loses its trigger
filters — it starts running on every push of every branch — and dies with
a syntax error in a log nobody reads. The `ci-summary` stays green: the
workflow that was supposed to do a job merely does not do it, and nothing
in the repository says that is happening.

The gate [scripts/gates/lint-workflows.script.ts](../scripts/gates/lint-workflows.script.ts)
checks that **all** the workflows parse and that they have `name`,
`on` and `jobs`. Without `name`, GitHub shows the file name and the
workflow goes unnoticed; without `on`, it never triggers; without
`jobs`, it does nothing.

It happened with `rehydrate-develop.yml`: the body of the pull request went
in an argument with quotes and its continuation was **not** indented,
so YAML read it as new keys. The workflow ran on every push of every branch
and never rehydrated anything. The gate that already watched the
`ci-summary` did not see it, because the `ci-summary` was green: the
broken workflow did not take part in it.

### What the repo runs has to be declared

`bunx <tool>` uses the local binary if it finds one; if not, **it downloads
it from the registry**. The second one is what breaks reproducibility: the
lockfile stops deciding what runs, and the gate starts depending on the
day.

It happened with `typescript`. The project did not declare it — it only
appeared as a `peerDependency` of three Angular packages — so `bunx tsc`
downloaded **7.0.2**, and the typecheck failed with a `TS2321` in
`vitest.config.ts` that was not about the types: the compiler was another
one, not the one in the lockfile. In CI, where `bun install
--frozen-lockfile` leaves the hoisted link, 5.9.3 was used and everything
passed. The same repo, the same commit, two verdicts.

The gate [scripts/gates/lint-bun-ci.script.ts](../scripts/gates/lint-bun-ci.script.ts)
demands of every tool the repo invokes by name:

- **that it is declared** in `package.json` — otherwise `bunx` downloads it
  from the registry and the lockfile stops deciding what runs;
- **that the version is the one the lockfile pins** — `package.json` and
  `bun.lock` have to ask for the same thing, or `bun install
  --frozen-lockfile` fails;
- and, for the compiler, **that the version is exact**: with a range
  (`^5.9.3`), a `bun update` changes the verdict of the typecheck without
  a single line of the repo changing. Pinned, the verdict belongs to the
  code.

A tool the gate does not know about is reported: the decision "this tool
comes with package X" is written down in `BINARY_TO_PACKAGE`, and not
guessed.

## Ruleset

The manual `integration-delendai` workflow can create or update the ruleset
`develop-required-checks` through `gh api`. It requires the secret `REPO_ADMIN_TOKEN` with
repository administration permission. Without that secret it only emits a warning and does not change GitHub.

To promote the protection: run `integration-delendai` with `workflow_dispatch`, verify
`bun run ci:branch-protection` and confirm that the branches the policy declares demand the check the policy names. In an emergency
(secret rotation or infrastructure incident), an administrator can use the ruleset's temporary
bypass, document the reason and remove it immediately after the fix.

If the protection is missing, if checks are missing, or if the branch or the API answer `404`, the gate fails with an explicit message.

## Dependabot

[`.github/dependabot.yml`](../.github/dependabot.yml) is the configuration
of the dependencies that **update on their own**. Three decisions that are
not obvious:

**It watches both branches.** Every entry declares
`target-branch: [main, develop]`. Without that, Dependabot opens its PRs
against the default branch — `main` — and `develop` freezes: a bump that
reaches `main` takes a whole release to come back. And it is not a matter
of style: the dependency graph that feeds the **alerts** is built from the
default branch, so a vulnerability fixed in `develop` keeps blinking on the
security tab until the fix reaches `main`.

**It does not watch the examples nor the fixtures, and there is a test
that prevents it.** Their `package.json` files are samples: 50+ projects
that nobody installs. The dependency graph **does not allow exclusions** —
it scans them all — so the only thing that can be done is for those
manifests to **declare the version a real project would declare today**.
`tests/cli/dependabot.spec.ts` holds it with its floor table: if a sample
manifest goes back to a version with open alerts, the test **fails on the
commit**, instead of waiting for GitHub to rebuild the graph days later and
on another branch. A Dependabot PR over an example never arrives first.

**Consequence:** fixing a vulnerability in `develop` does **not** close the
alert; the fix on `main` does. That is why promoting `develop` to `main` is
also a security operation.

## The releases

`develop` is where the work happens. `main` is where **a version ships**:
every PR from `develop` to `main` cuts a version. That is why the tag goes
on `main`, and that is why the release workflows only trigger from there.

| Workflow | When | What it does |
|---|---|---|
| `release-cut` | On pushing a `v*.*.*` tag | Creates the GitHub release. It checks that the tag says the same as the repo version, pulls the notes out of the CHANGELOG and marks the release as prerelease if the channel says so. |
| `release-binaries` | On pushing the same tag | Builds the self-contained executable per platform and attaches it. |
| `release-desktop` | On pushing the same tag | Builds the native installers per platform. With `release.sign=false` — the case today — it builds them but publishes nothing. |

**All three listen to the tag, not to the `release` event.** It is not a
detail: `release-cut` creates the release with `GITHUB_TOKEN`, and **the
events fired by `GITHUB_TOKEN` itself do not create new runs**. With the
workflows listening to `release: [published, prereleased]`, the release was
created fine — with its notes and its prerelease mark — and **nobody
attached the binaries**: the release came out empty, with no check failing
and not one line of the log saying so. The tag is pushed by a person, and
GitHub always fires that.

`tests/release/release-workflows.spec.ts` watches the rule.

**The channel is decided by the version prefix**, not by the workflow.
`lint:release-channel` is the source: `release-cut` **asks** with
`--print-channel` instead of deciding on its own. If the workflow decided
by itself, one day it would get out of sync with the gate and a stable
release would end up marked as an alpha.

**The notes come from the CHANGELOG.** The section of the version **is** the
release notes; `scripts/release/release-notes.mjs` extracts it and
`release-cut` **stops** if it does not find it. A release without notes is
a release that says "there is nothing".

**All three start at the same time.** The release is created by
`release-cut`, so the other two **wait for it to exist** before touching
it. Without the wait, attaching is an error of form ("release not found")
and not of content.

**There is no npm publishing.** The distribution is the GitHub release: the
self-contained executable, which needs neither Bun nor Node on the target
machine. Publishing to npm is irreversible, and there was no decision
behind doing it.

## The auto-approval

`main` demands **one approval** and `enforce_admins` is on: neither the
author of the PR nor an administrator can skip it. That is well put — it
is the gate that separates a release from an oversight — but in a
one-person project it becomes a formality: you have to press a button to
approve yourself. And GitHub **does not** allow approving your own PR
(`Can not approve your own pull request`): that is a platform rule, not
configuration.

The [auto-approve.yml](../.github/workflows/auto-approve.yml) workflow
solves it with **another identity**: `github-actions[bot]`, which is not the
author of the PR. The approval **is not** blind; it only happens when:

1. the author is the owner of the repository (`github.repository_owner`,
   `CartagoGit` by default), and
2. the `ci-summary` check — the one that summarizes all the validation
   jobs — has ended in `success`.

A PR from somebody else still needs a real human approval. The workflow
also turns on the auto-merge with a **merge commit**, on both branches.

> **Why merge and never squash.** The policy declared in
> `delendai.config.json` is `mergeMethod: "merge"`. It is not a matter of
> style: the `lint:proposals` gate demands that every `shippedIn` of a
> closed proposal be an **ancestor of HEAD** — it is the audit that the
> closing evidence is in the history. A squash flattens the history and
> those commits stop being ancestors: the gate fails with 166 unreachable
> `shippedIn` and the branch goes red. That is why the first promotion —
> which was done with squash — left `main` red, and the alpha was cut
> from a branch that was no longer green.
>
> The auto-merge is turned on through **GraphQL**
> (`enablePullRequestAutoMerge`, with `mergeMethod: MERGE` and the
> `expectedHeadOid` guard) and not through
> `github.rest.pulls.enableAutoMerge`: that method **does not exist** in
> the Octokit version that `github-script@v9` brings, and the call died
> with "enableAutoMerge is not a function". The PR was left approved and
> without auto-merge, waiting for a human who was not needed.

> The owner is read from `github.repository_owner` and not from `env`,
> because the `env` context **does not exist** in `jobs.<job_id>.if`:
> there is only `github`, `needs`, `vars` and `inputs` there. With `env`
> the comparison never matched and the workflow did nothing, silently.
> It used to be read from `vars.OWNER`, and the repository **declares no
> variable at all**: the reference had nothing to hold on to.

### The event policy: why the bot did not start

GitHub **blocks `pull_request_target` in public repositories by
default**. A workflow that uses it **never starts**: it does not fail, it
does not put any check in red, it does not show up in the checks list. The
run annotation says it literally — *"GitHub restricts
`pull_request_target` on public repositories by default. To allow the
event trigger, configure an Actions policy"* — and the effect is visible
from the outside: the PR stays waiting for an approval that never comes,
with `ci-summary` green.

Measured on 2026-12-07: of the 100 `auto-approve` runs GitHub has
registered, 43 end in `startup_failure`, and the first one is from
2026-12-04 — three days after the default policy moved from `evaluate` to
`active`. The workflow was no longer looking at `vars.OWNER` for
anything: the trigger was right, and the event would not fire.

The policy lives in the GitHub repository, not in a commit: it is host
configuration. What does live in the repo is the **declaration** of what
the repository allows,
[`.github/actions-policy.json`](../.github/actions-policy.json), and two
things feed off it:

- `bun run lint:actions-event-policy` — checks **without network** that the
  declaration is in `active`, that it allows `pull_request_target` and
  that it covers every workflow that uses it. It is a `lint` gate, so it
  runs on every push and locally: a gate that needs a token is a gate
  nobody runs.
- `bun run ci:actions-policy` — applies the declaration against the real
  repository. It is **idempotent**: applying it twice leaves a single
  policy.

`tests/scripts-gates/actions-event-policy.spec.ts` watches the four
things that can break without anybody noticing: a missing declaration, a
declaration that does not allow the event, a workflow with the event left
out of the coverage, and applying the policy twice leaving two policies.

### The workflow that runs is the default branch one

A workflow that fires `pull_request_target` **is loaded in the context of
the default branch** of the repository — here `main`, the release one —
and not in the context of the PR's base branch. GitHub's documentation
says it this way: for `pull_request_target`, `GITHUB_REF` is the default
branch.

Measured on 2026-12-07 in PRs #366 and #370 — both with base
`develop` — both runs downloaded `actions/github-script@v7`, and `v7` only
exists in the copy on `main` (`develop` declares `v9` since
2026-12-01).

The consequence is that **the auto-approval bot runs the copy on
`main`**. With the old copy the bot approved the PR (that works) but the
auto-merge step died in red: GitHub rejects the mutation with
`Pull request is in unstable status` — the PR is `unstable` because the
check of the bot itself is still running — and the guard that captures
that refusal only existed in `develop`.

`bun run lint:default-branch-workflow` **reports** that divergence: it
compares, with `git show`, the copy of the default branch and the one of
the integration branch of every workflow with `pull_request_target`, and
names the file and the branches involved. It does not fail, because while
the promotion has not reached `main` failing would leave `develop` red for
a cause that cannot be fixed from `develop`; with `--strict` it does fail.

The underlying fix is the **promotion to `main`**, which is what brings the
current copy of the workflow and, on the way, the dependencies without
security advisories. `main` does not accept a partial fix: its own tree
fails the security audit because of the critical `cross-spawn` `7.0.6`
advisory, and its `package.json` does not reference the files that
`develop` has.

`tests/cli/auto-approve.spec.ts` watches the four things that can break
without anybody noticing: that it stops looking at the author, that it
stops waiting for the validation, that the merge stops being a squash, and
that the auto-merge is requested through the REST endpoint.

## Real execution

To actually query GitHub these environment variables are needed:

- `GITHUB_TOKEN`
- `GITHUB_REPOSITORY` in the `owner/repo` format

Example:

```bash
GITHUB_TOKEN=... \
GITHUB_REPOSITORY=CartagoGit/api-source-tanit \
bun run scripts/gates/branch-protection.script.ts
```
