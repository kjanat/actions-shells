#!/usr/bin/env bash
set -euo pipefail

: "${version:?release version required}"
: "${prerelease:?prerelease flag required}"
: "${GITHUB_OUTPUT:?GitHub output file required}"
[[ "${version}" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)(-[0-9A-Za-z.-]+)?$ ]] || exit 1
major=${BASH_REMATCH[1]}
minor=${BASH_REMATCH[2]}
source=$(git rev-parse HEAD)
refs=$(git ls-remote origin refs/heads/actions "refs/tags/v${version}" "refs/tags/v${major}" "refs/tags/v${major}.${minor}")
remote_oid() { awk -v ref="$1" '$2 == ref { print $1 }' <<<"${refs}"; }

index_dir=$(mktemp -d)
trap 'rm -rf "${index_dir}"' EXIT
export GIT_INDEX_FILE="${index_dir}/index"
git --work-tree="${1:-release}" add -A
tree=$(git write-tree)
unset GIT_INDEX_FILE

version_tag=$(remote_oid "refs/tags/v${version}")
if [[ -n "${version_tag}" ]]; then
	git fetch --no-tags origin "refs/tags/v${version}"
	published=$(git rev-parse --verify "FETCH_HEAD^{commit}")
	published_tree=$(git rev-parse "${published}^{tree}")
	published_source=$(git rev-parse "${published}^1")
	if [[ "${published_tree}" == "${tree}" && "${published_source}" == "${source}" ]]; then
		echo "v${version} already holds this build of ${source}"
		echo "commit=${published}" >>"${GITHUB_OUTPUT}"
		exit 0
	fi
	echo "v${version} already exists with a different build or source" >&2
	exit 1
fi

parents=(-p "${source}")
previous=$(remote_oid refs/heads/actions)
if [[ -n "${previous}" ]]; then
	git fetch --no-tags origin "${previous}"
	previous_source=$(git rev-parse "${previous}^1")
	git merge-base --is-ancestor "${previous_source}" "${source}"
	parents+=(-p "${previous}")
fi

if [[ "${prerelease}" != true ]]; then
	latest=$(git tag --list --sort=-version:refname | sed -nE '/^v[0-9]+\.[0-9]+\.[0-9]+$/p' | head -n 1)
	newest=$(printf '%s\n' "${latest#v}" "${version}" | sort -V | tail -n 1)
	if [[ -n "${latest}" && "${newest}" != "${version}" ]]; then
		echo "refusing to move stable aliases backwards from ${latest}" >&2
		exit 1
	fi
fi

commit=$(git commit-tree "${tree}" "${parents[@]}" -m "actions-shells v${version}" -m "Built from ${source}.")
git tag -a "v${version}" -m "actions-shells v${version}" "${commit}"
leases=("--force-with-lease=refs/heads/actions:${previous}" "--force-with-lease=refs/tags/v${version}:")
push_refs=("${commit}:refs/heads/actions" "refs/tags/v${version}")
if [[ "${prerelease}" != true ]]; then
	for alias in "v${major}.${minor}" "v${major}"; do
		git tag -f -a "${alias}" -m "actions-shells ${alias} -> v${version}" "${commit}"
		leases+=("--force-with-lease=refs/tags/${alias}:$(remote_oid "refs/tags/${alias}")")
		push_refs+=("refs/tags/${alias}")
	done
fi
git push --atomic "${leases[@]}" origin "${push_refs[@]}"
echo "commit=${commit}" >>"${GITHUB_OUTPUT}"
