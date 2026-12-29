# shellcheck shell=bash
# Sourced by backup.sh and restore-drill.sh, which define die() before calling restic_env.
# Secrets come from the repo's .env (Daniel's call Nov 19), read through the same helper the MCP servers use.
SECRET="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/tools/secret-exec/helios-secret-exec.sh"
printf -v PW_CMD 'bash %q --get restic-password' "$SECRET"
kc() { bash "$SECRET" --get "$1" 2>/dev/null; }

restic_env() {
  RESTIC_REPOSITORY=$(kc restic-repo) || die ".env line RESTIC_REPO missing"
  kc restic-password >/dev/null || die ".env line RESTIC_PASSWORD missing"
  if B2_ACCOUNT_ID=$(kc b2-account-id) && B2_ACCOUNT_KEY=$(kc b2-account-key); then
    export B2_ACCOUNT_ID B2_ACCOUNT_KEY
  elif [[ $RESTIC_REPOSITORY == b2:* ]]; then
    die "b2: repo needs .env lines B2_ACCOUNT_ID and B2_ACCOUNT_KEY"
  fi
  export RESTIC_REPOSITORY RESTIC_PASSWORD_COMMAND="$PW_CMD"
}
