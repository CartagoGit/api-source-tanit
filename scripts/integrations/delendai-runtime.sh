#!/usr/bin/env bash
# Optional development integration: links and verifies the DelendAI install
# the optional integration runs against.
#
# The adjacent JSON pin names the version and the commit that install must
# have; an install that is a git checkout is also held to the pinned commit.
# The install lives in the channel's version directory
# ($HOME/.local/share/delendai/<version>), and $DELENDAI_RUNTIME_DIR names
# another, as the CI checkout does.
#
# The **git guard** is the runtime's own business and is installed by the
# runtime itself (`delendai guard install`), which points the hooks at the
# entry point that runs the command. Pointing them at another install by hand
# is what made `work enter` fail with "Could not create <ref>": the hook that
# refused the ref was judging with the other installation's template.
#
#   bash scripts/integrations/delendai-runtime.sh --link --verify
set -euo pipefail
project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
pin_file="$project_dir/scripts/integrations/delendai-runtime.json"
pin_commit="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).commit)' "$pin_file")"
pin_version="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).version)' "$pin_file")"
channel_dir="${DELENDAI_CHANNEL_DIR:-$HOME/.local/share/delendai}"
# The runtime the integration links against: the pinned version of the channel.
runtime_dir="${DELENDAI_RUNTIME_DIR:-${DELENDAI_PATH:-$channel_dir/$pin_version}}"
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
if [[ "$link" == true ]]; then
  mkdir -p "$(dirname -- "$core_link")"
  [[ ! -e "$core_link" || -L "$core_link" ]] || fail 'core dependency is a directory; replace it explicitly before linking.'
  ln -sfn "$runtime_real/packages/core" "$core_link"
fi
resolved_core="$(realpath "$core_link" 2>/dev/null || true)"
[[ "$resolved_core" == "$(realpath "$runtime_real/packages/core")" ]] || fail 'integration core does not resolve to the pinned runtime; run this script with --link.'
# The guard and the commands: one installation. The runtime installs its own
# hooks and points them at the entry point that runs the command, so the hook
# and the command can never judge by different rules.
#
# An environment without the command has no guard to check: the CI job that
# builds the pinned runtime does not install the CLI, and the absence of a
# command is not a broken runtime. It is said out loud, not hidden, and it
# does not fail the verification.
if is_git_repo "$project_dir"; then
  guard_cmd="$(command -v delendai || true)"
  if [[ -z "$guard_cmd" ]]; then
    printf 'DelendAI %s: the delendai command is not on PATH; the git guard was not checked.\n' "$pin_version" >&2
  else
    if [[ "$link" == true ]]; then
      "$guard_cmd" guard install >/dev/null || fail 'the runtime could not install its git guard.'
    fi
    # The verdict is the runtime's: a hook that is not installed, or that runs
    # another install than the command, is a guard that would judge by other
    # rules than the one that writes the ref.
    guard_report="$("$guard_cmd" guard status --json 2>&1 || true)"
    guard_problem="$(printf '%s' "$guard_report" | bun -e '
let report;
try { report = JSON.parse(await Bun.stdin.text()); } catch { console.log("the runtime did not report the state of the git guard"); process.exit(0); }
const hooks = report.hooks ?? [];
const broken = hooks.filter((hook) => hook.state !== "installed");
if (broken.length === 0) process.exit(0);
console.log(broken.map((hook) => `${hook.hook}: ${hook.state}${hook.reason === undefined ? "" : ` — ${hook.reason}`}`).join("; "));
')"
    [[ -z "$guard_problem" ]] || fail "the git guard is not in place: $guard_problem"
  fi
fi
if [[ "$verify" == true ]]; then
  printf 'DelendAI %s\n' "$identity"
fi
