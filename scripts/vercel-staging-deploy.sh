#!/bin/bash
# Staging (Preview) deploy of the web or the API, always from a clean worktree of HEAD.
#   scripts/vercel-staging-deploy.sh web|api [--production]
# Why: the Vercel CLI ignores .gitignore, so a deploy from the main checkout uploads every local file (keys, .env, builds).
# Guards: fixed project list, never creates a project, never --prod without --production AND LOUVAIO_ALLOW_PROD=yes.
set -euo pipefail

target="${1:-}"; prod=""; [ "${2:-}" = "--production" ] && prod="yes"
case "$target" in
  web) project="praise-app-m7tn"; alias_host="louvaio-staging-web.vercel.app" ;;
  api) project="praise-app";      alias_host="louvaio-staging-api.vercel.app" ;;
  *) echo "usage: $0 web|api [--production]" >&2; exit 2 ;;
esac
if [ -n "$prod" ] && [ "${LOUVAIO_ALLOW_PROD:-}" != "yes" ]; then
  echo "refused: --production also needs LOUVAIO_ALLOW_PROD=yes (and the owner's explicit authorization)" >&2; exit 3
fi

repo="$(git rev-parse --show-toplevel)"
head="$(git -C "$repo" rev-parse HEAD)"
work="$(mktemp -d "${TMPDIR:-/tmp}/louvaio-deploy.XXXXXX")"
cleanup() { git -C "$repo" worktree remove --force "$work/wt" >/dev/null 2>&1 || true; git -C "$repo" worktree prune; rm -rf "$work"; }
trap cleanup EXIT

# The project must already exist: `vercel link --project <missing>` would create one.
( cd "$repo" && vercel project inspect "$project" >/dev/null 2>&1 ) || { echo "refused: project $project not found (this script never creates projects)" >&2; exit 4; }

git -C "$repo" worktree add -q --detach "$work/wt" "$head"
cd "$work/wt"
[ -z "$(git status --porcelain)" ] || { echo "refused: worktree is not clean" >&2; exit 5; }
[ ! -e .vercel ] || { echo "refused: unexpected .vercel in a fresh worktree" >&2; exit 5; }
[ -f .vercelignore ] || { echo "refused: .vercelignore missing at the root of $head (commit it first)" >&2; exit 5; }

vercel link --yes --project "$project" >/dev/null 2>&1 || { echo "refused: link failed" >&2; exit 6; }
rm -f .env.local   # `vercel link` writes an OIDC token here
linked="$(sed -n 's/.*"projectName":"\([^"]*\)".*/\1/p' .vercel/project.json)"
[ "$linked" = "$project" ] || { echo "refused: linked to '$linked', expected '$project'" >&2; exit 6; }

flags="--yes"; [ -n "$prod" ] && flags="--yes --prod"
url="$(vercel deploy $flags 2>&1 | grep -oE 'https://[a-z0-9-]+-henriquecesarths-projects\.vercel\.app' | head -1)"
[ -n "$url" ] || { echo "deploy produced no URL" >&2; exit 7; }
echo "deployed: $url (project $linked, commit $head)"

# Names of the uploaded files (the API lists them as a tree): nothing sensitive may be there, and mobile/ and docs/ must be empty.
id="$(vercel inspect "$url" 2>&1 | sed -n 's/.*\(dpl_[A-Za-z0-9]*\).*/\1/p' | head -1)"
if [ -n "$id" ]; then
  report="$(vercel api "/v6/deployments/$id/files" 2>/dev/null | python3 -c '
import sys, json, re
raw = sys.stdin.read()
tree = json.loads(raw[raw.find("["):])
names = []
def walk(nodes, prefix=""):
    for node in nodes:
        path = prefix + "/" + node["name"] if prefix else node["name"]
        if node.get("type") == "directory": walk(node.get("children", []), path)
        else: names.append(path)
walk(tree)
names = [n.split("/", 1)[1] if "/" in n else n for n in names]
bad = [n for n in names if re.search(r"\.env|\.jks|keystore|key\.properties|google-services|service-account|adminsdk|\.pem|\.p12|^(mobile|docs)/", n, re.I)]
print("files=%d blocked_or_sensitive=%d" % (len(names), len(bad)))
for n in bad[:10]: print("  " + n)
sys.exit(1 if bad else 0)
' 2>&1)" || { echo "WARNING: uploaded names include blocked or sensitive files; review deployment $id now" >&2; echo "$report" >&2; }
  echo "uploaded names: $report"
else
  echo "WARNING: could not read the deployment id; uploaded names NOT checked" >&2
fi

sleep 20
vercel alias set "$url" "$alias_host" 2>&1 | tail -1
