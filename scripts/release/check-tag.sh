#!/usr/bin/env bash
# Decides whether a version tag may be built, and whether its keys are guarded by an approval.
# Usage: check-tag.sh v1.2.3
source "$(dirname "$0")/../ci/common.sh"
tag=$1
fail() { echo "::error::$1"; exit 1; }

version=$(node -p "require('./app.json').expo.version")
[ "$tag" = "v$version" ] || fail "The tag is $tag, but app.json says version $version"

commit=$(git rev-parse "$tag^{commit}")
git merge-base --is-ancestor "$commit" origin/main || fail "$tag is not on the main branch"

passed=$(gh api "repos/$GITHUB_REPOSITORY/commits/$commit/check-runs?check_name=All%20checks%20passed" \
  --jq '[.check_runs[] | select(.app.slug == "github-actions")] | max_by(.started_at) | .conclusion')
[ "$passed" = success ] || fail "CI has not passed for $tag (result: ${passed:-none})"

# GitHub creates a missing environment by itself, without any protection. So a job must not use the
# environment before this confirms that a person has to approve it.
reviewers=$(gh api "repos/$GITHUB_REPOSITORY/environments/release" \
  --jq '[.protection_rules[] | select(.type == "required_reviewers") | .reviewers[]] | length' \
  2> /dev/null) || reviewers=0
if [ "$reviewers" -gt 0 ]; then
  echo "approval=true" >> "$GITHUB_OUTPUT"
else
  echo "approval=false" >> "$GITHUB_OUTPUT"
  echo "The \"release\" environment has no required reviewer, so nothing is signed. See docs/release.md." |
    tee -a "$GITHUB_STEP_SUMMARY"
fi
