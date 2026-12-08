#!/usr/bin/env bash
set -euo pipefail

tag="v${version:?release version required}"
dir=${1:?release directory required}
tmp=$(mktemp -d)
trap 'rm -rf -- "${tmp}"' EXIT

release_info() {
	gh api --paginate 'repos/{owner}/{repo}/releases?per_page=100' |
		jq -cs --arg tag "${tag}" '[.[][] | select(.tag_name == $tag)] |
			if length > 1 then error("Multiple releases for " + $tag) else .[0] end'
}

release=$(release_info)
if [[ "${release}" == null ]]; then
	gh release create "${tag}" --title "${tag}" --verify-tag --generate-notes --draft --prerelease="${prerelease}"
	release=$(release_info)
fi
id=$(jq -er '.id' <<<"${release}")
if [[ "$(jq -r '.prerelease' <<<"${release}")" != "${prerelease}" ]]; then
	echo "The ${tag} GitHub Release has a different prerelease flag" >&2
	exit 1
fi

assets=(action.mjs SHA256SUMS)
missing=()
starters=()
check_assets() {
	local metadata name asset asset_id
	metadata=$(gh api --paginate "repos/{owner}/{repo}/releases/${id}/assets?per_page=100" | jq -cs 'add')
	for name in "${assets[@]}"; do
		asset=$(jq -ce --arg name "${name}" '[.[] | select(.name == $name)] |
			if length > 1 then error("Duplicate asset " + $name) else .[0] // {} end' <<<"${metadata}")
		case "$(jq -r '.state // "missing"' <<<"${asset}")" in
			missing) missing+=("${dir}/${name}") ;;
			starter)
				[[ "$(jq -r '.size' <<<"${asset}")" == 0 ]] || return 1
				starters+=("$(jq -er '.id' <<<"${asset}")")
				missing+=("${dir}/${name}")
				;;
			uploaded)
				asset_id=$(jq -er '.id' <<<"${asset}")
				gh api -H 'Accept: application/octet-stream' "repos/{owner}/{repo}/releases/assets/${asset_id}" > "${tmp}/${name}"
				if ! cmp -s -- "${tmp}/${name}" "${dir}/${name}"; then
					echo "The ${tag} GitHub Release has different bytes for ${name}; refusing to overwrite it" >&2
					return 1
				fi
				;;
			*) echo "Unexpected asset state for ${name}" >&2; return 1 ;;
		esac
	done
}

check_assets
if (( ${#missing[@]} )); then
	for asset_id in "${starters[@]}"; do
		gh api --method DELETE "repos/{owner}/{repo}/releases/assets/${asset_id}"
	done
	gh release upload "${tag}" "${missing[@]}"
	missing=()
	starters=()
	check_assets
	if (( ${#missing[@]} )); then
		echo "The ${tag} GitHub Release still has missing or incomplete assets" >&2
		exit 1
	fi
fi
if [[ "$(jq -r '.draft' <<<"${release}")" == true ]]; then
	gh api --method PATCH "repos/{owner}/{repo}/releases/${id}" -F draft=false --silent
fi
