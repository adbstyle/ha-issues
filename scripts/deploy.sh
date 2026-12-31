#!/usr/bin/env bash
# Kopiert die Integration über die App «File editor» nach Home Assistant
# (~/.claude/bin/ha-file.py). Startet HA nicht neu; vorher ein Backup machen.
set -euo pipefail
cd "$(dirname "$0")/.."
HAF="${HA_FILE:-$HOME/.claude/bin/ha-file.py}"

files=$(find custom_components/family_tasks -type f ! -name '*.pyc' ! -path '*/__pycache__/*' ! -path '*/brand/*' | sort) # brand/ ist binär: das Store-Icon fehlt auf diesem Weg
for d in $(printf '%s\n' $files | xargs -n1 dirname | sort -u); do
  p="/homeassistant"
  IFS=/ read -ra parts <<< "$d"
  for part in "${parts[@]}"; do
    p="$p/$part"
    "$HAF" mkdir "$p" >/dev/null || true # vorhandene Ordner sind in Ordnung
  done
done
for f in $files; do
  out=$("$HAF" put "/homeassistant/$f" "$f")
  if [[ "$out" == *'"error": true'* ]]; then echo "FEHLER $f: $out" >&2; exit 1; fi
  echo "kopiert: /homeassistant/$f"
done
