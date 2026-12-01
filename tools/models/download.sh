#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 2 && $# != 3 ]]; then echo 'Usage: download.sh <repo> <file> [commit]' >&2; exit 2; fi
repo=$1
file=$2
if [[ ! "$repo" =~ ^[a-zA-Z0-9_.][a-zA-Z0-9_.-]*/[a-zA-Z0-9_.][a-zA-Z0-9_.-]*$ || "$repo" == *'..'* || ! "$file" =~ ^[A-Za-z0-9._][A-Za-z0-9_./-]*\.gguf$ || "$file" == *'..'* ]]; then
  echo 'Invalid model repo or file' >&2; exit 2
fi
revision=main
# A model added from chat passes the commit Helios pinned when it was added.
if [[ $# == 3 ]]; then
  if [[ ! "$3" =~ ^[0-9a-f]{40}$ ]]; then echo 'Invalid commit' >&2; exit 2; fi
  revision=$3
fi
[[ $# == 3 ]] || case "$repo" in
  huihui-ai/Huihui-Qwen3.5-122B-A10B-abliterated-GGUF) revision=5d378336d96a1e40b5458b566bb5556ab44b64c2 ;;
  unsloth/Qwen3.8-Flash-Next-GGUF) revision=f5d175de2cf7f720d45d6064019a81fcf056e986 ;;
  unsloth/Qwen3-Coder-Next-GGUF) revision=ce09c67b53bc8739eef83fe67b2f5d293c270632 ;;
esac
files=("$file")
if [[ "$file" =~ ^(.*)-([0-9]{5})-of-([0-9]{5})\.gguf$ ]]; then
  prefix=${BASH_REMATCH[1]}
  count=$((10#${BASH_REMATCH[3]}))
  if (( count < 1 || count > 1024 )); then echo 'Invalid shard count' >&2; exit 2; fi
  files=()
  for ((i=1; i<=count; i++)); do
    printf -v shard '%s-%05d-of-%05d.gguf' "$prefix" "$i" "$count"
    files+=("$shard")
  done
fi
# Repo subdirectories avoid collisions between repositories with identically named weights.
exec hf download "$repo" "${files[@]}" --revision "$revision" --local-dir "${HELIOS_MODELS_DIR:-$HOME/Helios/Models}/$repo"
