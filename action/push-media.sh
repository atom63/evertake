#!/usr/bin/env bash
# Pushes this run's comment media to the media branch, one folder per pull request: pr-<n>/<run>/. Earlier runs of
# the same pull request are removed, so the branch holds only the latest media of each pull request.
set -euo pipefail
: "${MEDIA_BRANCH:?}" "${TOKEN:?}" "${REPO:?}" "${SERVER:?}" "${EVERTAKE_ROOT:?}" "${EVERTAKE_MEDIA_FOLDER:?}"
work="$EVERTAKE_ROOT/media"
rm -rf "$work" && mkdir -p "$work" && cd "$work"
git init -q
git config user.name "evertake"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
remote="${SERVER/https:\/\//https://x-access-token:${TOKEN}@}/$REPO.git"
git remote add origin "$remote"
for attempt in 1 2 3 4; do
  if git fetch -q --depth=1 origin "$MEDIA_BRANCH" 2>/dev/null; then
    git checkout -q -B "$MEDIA_BRANCH" FETCH_HEAD
  else
    # A retry after a failed push may already have made the branch here: start it again.
    git checkout -q --detach 2>/dev/null || true
    git branch -D "$MEDIA_BRANCH" >/dev/null 2>&1 || true
    git checkout -q --orphan "$MEDIA_BRANCH"
    git rm -rq --cached . 2>/dev/null || true
    printf '# evertake media\n\nGIFs and videos for pull request comments, written by the evertake action. Safe to delete.\n' > README.md
  fi
  pr_dir="${EVERTAKE_MEDIA_FOLDER%%/*}"
  rm -rf "$pr_dir"
  mkdir -p "$EVERTAKE_MEDIA_FOLDER"
  find "$EVERTAKE_ROOT/pr" -maxdepth 1 -type f \( -name '*.gif' -o -name '*.mp4' -o -name '*.jpg' -o -name '*.png' \) \
    -exec cp {} "$EVERTAKE_MEDIA_FOLDER/" \;
  # Vercel builds every branch, and this one has no app. It reads the setting from the project's root directory, which is
  # the repository's or has a vercel.json of its own.
  git -C "$GITHUB_WORKSPACE" ls-files vercel.json '*/vercel.json' | { cat; echo vercel.json; } | while read -r file; do
    mkdir -p "$(dirname "$file")"
    echo '{ "git": { "deploymentEnabled": false } }' > "$file"
  done
  git add -A
  git commit -q -m "media: $EVERTAKE_MEDIA_FOLDER" || { echo "no media to push"; exit 0; }
  if git push -q origin "HEAD:refs/heads/$MEDIA_BRANCH"; then
    echo "✓ media: $MEDIA_BRANCH/$EVERTAKE_MEDIA_FOLDER"
    exit 0
  fi
  echo "push rejected; retrying"
  sleep $((attempt * 2))
  git reset -q --hard
done
echo "could not push media to $MEDIA_BRANCH" >&2
exit 1
