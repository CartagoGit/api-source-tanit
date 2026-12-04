#!/usr/bin/env bash
# Optional development integration: links and verifies the DelendAI install
# that the machine's global `delendai` command runs, the stable channel at
# ~/.local/share/delendai/stable ($DELENDAI_DEV_RUNTIME_DIR names another).
# The adjacent JSON pin names the version and the commit the optional
# integration links against; that runtime is the pinned version of the same
# channel ($DELENDAI_RUNTIME_DIR names another, as the CI checkout does), and
# an install that is a git checkout is also held to the pinned commit.
#
# Two runtimes, two jobs:
#
#   - the **pinned** runtime is what the integration links against, so the
#     plugin keeps running against the core and the contracts it declares;
#   - the **development** runtime is what the `delendai` command runs, and the
#     git guard has to run it too: the guard refuses a ref whose shape the
#     runtime would not name, so both must be the same installation and read
#     the same `delendai.config.json`.
#
# The guard is installed by the runtime itself (`delendai guard install`),
# which points the hooks at the entry point that runs the command. Pointing
# them at another install by hand is what made `work enter` fail with
# "Could not create <ref>": the hook that refused the ref was judging with
# the other installation's template.
#
#   bash scripts/integrations/delendai-runtime.sh --link --verify
set -euo pipefail
project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
pin_file="$project_dir/scripts/integrations/delendai-runtime.json"
pin_commit="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).commit)' "$pin_file")"
pin_version="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).version)' "$pin_file")"
pin_channel="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).channel ?? "stable")' "$pin_file")"
channel_dir="${DELENDAI_CHANNEL_DIR:-$HOME/.local/share/delendai}"
# The runtime the integration links against: the pinned version of the channel.
runtime_dir="${DELENDAI_RUNTIME_DIR:-${DELENDAI_PATH:-$channel_dir/$pin_version}}"
# The runtime the commands run, and the one the git guard must run as well.
dev_dir="${DELENDAI_DEV_RUNTIME_DIR:-$channel_dir/$pin_channel}"
fail() { printf 'DelendAI %s: %s\n' "$pin_version" "$1" >&2; exit 1; }
is_git_repo() { git -C "$1" rev-parse --git-dir >/dev/null 2>&1; }
link=false
verify=false
for runtime_arg in "$@"; do
  case "$runtime_arg" in
    --link) link=true ;;
    --verify) verify=true ;;
    *) fail "unknown argument $runtime_arg; use --link and/or --verify." ;;
  esac
done
[[ -f "$runtime_dir/packages/core/package.json" ]] || fail "runtime missing at $runtime_dir; see integrations/delendai/README.md for installation."
runtime_real="$(realpath "$runtime_dir")"
identity="$pin_version"
if [[ "$(git -C "$runtime_real" rev-parse --show-toplevel 2>/dev/null || true)" == "$runtime_real" ]]; then
  actual_commit="$(git -C "$runtime_real" rev-parse HEAD)"
  [[ "$actual_commit" == "$pin_commit" ]] || fail "expected commit $pin_commit; found $actual_commit."
  [[ -z "$(git -C "$runtime_real" status --porcelain --untracked-files=no)" ]] || fail 'runtime has tracked changes; restore its immutable installation.'
  identity="$pin_version $actual_commit"
fi
actual_version="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).version)' "$runtime_real/packages/core/package.json")"
[[ "$actual_version" == "$pin_version" ]] || fail "core version differs: $actual_version."
core_link="$project_dir/integrations/delendai/node_modules/@delendai/core"
contracts_link="$project_dir/integrations/delendai/node_modules/@delendai/contracts"
if [[ "$link" == true ]]; then
  mkdir -p "$(dirname -- "$core_link")"
  [[ ! -e "$core_link" || -L "$core_link" ]] || fail 'core dependency is a directory; replace it explicitly before linking.'
  ln -sfn "$runtime_real/packages/core" "$core_link"
  # The contracts come from the same runtime as the core. A sibling checkout
  # would move under the project on its own, and the project does not depend
  # on a checkout that is not this one.
  [[ ! -e "$contracts_link" || -L "$contracts_link" ]] || fail 'contracts dependency is a directory; replace it explicitly before linking.'
  ln -sfn "$runtime_real/packages/contracts" "$contracts_link"
fi
resolved_core="$(realpath "$core_link" 2>/dev/null || true)"
[[ "$resolved_core" == "$(realpath "$runtime_real/packages/core")" ]] || fail 'integration core does not resolve to the pinned runtime; run this script with --link.'
resolved_contracts="$(realpath "$contracts_link" 2>/dev/null || true)"
[[ "$resolved_contracts" == "$(realpath "$runtime_real/packages/contracts")" ]] || fail 'integration contracts do not resolve to the pinned runtime; run this script with --link.'
# The guard and the commands: one installation. The runtime installs its own
# hooks and points them at the entry point that runs the command, so the hook
# and the command can never judge by different rules.
if is_git_repo "$project_dir"; then
  guard_cmd="$(command -v delendai || true)"
  [[ -n "$guard_cmd" ]] || fail 'the delendai command is not on PATH; the git guard runs it.'
  if [[ "$link" == true ]]; then
    "$guard_cmd" guard install >/dev/null || fail 'the runtime could not install its git guard.'
  fi
  # The verdict is the runtime's: a hook that is not installed, or that runs
  # another install than the command, is a guard that would judge by other
  # rules than the one that writes the ref.
  guard_report="$("$guard_cmd" guard status 2>&1 || true)"
  guard_problem="$(printf '%s' "$guard_report" | bun -e '
const text = await Bun.stdin.text();
const start = text.indexOf("{");
if (start < 0) { console.log("the runtime did not report the state of the git guard"); process.exit(0); }
let report; try { report = JSON.parse(text.slice(start)); } catch { console.log("the runtime did not report the state of the git guard"); process.exit(0); }
const hooks = report.hooks ?? [];
const broken = hooks.filter((hook) => hook.state !== "installed");
if (broken.length === 0) process.exit(0);
console.log(broken.map((hook) => `${hook.hook}: ${hook.state}${hook.reason === undefined ? "" : ` — ${hook.reason}`}`).join("; "));
')"
  [[ -z "$guard_problem" ]] || fail "the git guard is not in place: $guard_problem"
fi
if [[ "$verify" == true ]]; then
  printf 'DelendAI %s\n' "$identity"
fi
