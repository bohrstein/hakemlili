#!/usr/bin/env bash
# Writes the local Supabase stack's settings into apps/web/.env.local and apps/share/.env.local
# (docs/engineering/setup.md, "A local stack"). Local only: it refuses a stack that is not on this machine, and the keys
# `supabase status` prints are that stack's own, not a real project's. A variable already set in a file is left alone;
# the vault key is made once and shared by both apps. It prints the names it writes, never a value.
set -euo pipefail
cd "$(dirname "$0")/.."

status=$(supabase status -o env 2>/dev/null) || { echo "No local stack: run the 'supabase start' line of docs/engineering/setup.md first." >&2; exit 1; }
value() { printf '%s\n' "$status" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" | head -1; }
url=$(value API_URL)
# The CLI calls the public key ANON_KEY, newer versions PUBLISHABLE_KEY.
anon=$(value ANON_KEY)
anon=${anon:-$(value PUBLISHABLE_KEY)}
if [ -z "$url" ] || [ -z "$anon" ]; then echo "supabase status gave no API_URL or public key." >&2; exit 1; fi
case "$url" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "Not a local stack; refusing." >&2; exit 1 ;; esac

vault=""
for file in apps/web/.env.local apps/share/.env.local; do
  if [ -f "$file" ]; then vault=${vault:-$(sed -n 's/^HAKEMLI_VAULT_KEY=//p' "$file" | head -1)}; fi
done
vault=${vault:-$(openssl rand -base64 32)}

put() {
  local file=$1 name=$2 val=$3
  touch "$file"
  if grep -q "^$name=." "$file"; then return 0; fi
  { grep -v "^$name=" "$file" || true; printf '%s=%s\n' "$name" "$val"; } > "$file.tmp"
  mv "$file.tmp" "$file"
  echo "$file: $name"
}

put apps/web/.env.local NEXT_PUBLIC_SUPABASE_URL "$url"
put apps/web/.env.local NEXT_PUBLIC_SUPABASE_ANON_KEY "$anon"
put apps/web/.env.local HAKEMLI_APP_ORIGIN http://localhost:3030
put apps/web/.env.local HAKEMLI_SHARE_ORIGIN http://localhost:3031
put apps/web/.env.local HAKEMLI_VAULT_KEY "$vault"
put apps/share/.env.local HAKEMLI_SUPABASE_URL "$url"
put apps/share/.env.local HAKEMLI_SUPABASE_ANON_KEY "$anon"
put apps/share/.env.local HAKEMLI_APP_ORIGIN http://localhost:3030
put apps/share/.env.local HAKEMLI_SHARE_ORIGIN http://localhost:3031
put apps/share/.env.local HAKEMLI_VAULT_KEY "$vault"
echo "Done. Restart 'pnpm dev' if it is running."
