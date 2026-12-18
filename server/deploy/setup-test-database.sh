#!/usr/bin/env bash
set -euo pipefail
umask 077

DB_NAME=commissire_test
DB_ROLE=commissaire_test_app
SERVER_ENV=/etc/commissaire-test/test.env
REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
SQL_DIR="$REPO_ROOT/server/sql"

[[ "$(uname -s)" == Linux ]] || { echo "This script is for the Linux TEST host only." >&2; exit 2; }
[[ ${EUID} -eq 0 ]] || { echo "Run as root on the approved TEST host." >&2; exit 2; }
command -v psql >/dev/null
command -v sudo >/dev/null
command -v openssl >/dev/null
[[ -d "$SQL_DIR" ]] || { echo "Missing migrations: $SQL_DIR" >&2; exit 2; }
[[ -f "$SQL_DIR/014-trial-access.sql" ]] || { echo "Expected migration 014 is missing; refusing to create a stale TEST schema." >&2; exit 2; }

sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d postgres -Atc \
  "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" | grep -q '^1$' && {
  echo "$DB_NAME already exists; this script never resets an existing database." >&2
  exit 2
}
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d postgres -Atc \
  "SELECT 1 FROM pg_roles WHERE rolname = '$DB_ROLE'" | grep -q '^1$' && {
  echo "$DB_ROLE already exists; inspect it manually before proceeding." >&2
  exit 2
}

if ! id commissaire-test >/dev/null 2>&1; then
  useradd --system --group --home-dir /nonexistent --shell /usr/sbin/nologin commissaire-test
fi

DB_PASSWORD=$(openssl rand -hex 32)
JWT_SECRET=$(openssl rand -hex 48)
SHARE_SECRET=$(openssl rand -hex 48)
STAGE=$(mktemp -d /run/commissaire-test-db.XXXXXX)
trap 'rm -rf -- "$STAGE"' EXIT

cat >"$STAGE/create.sql" <<SQL
CREATE ROLE $DB_ROLE LOGIN PASSWORD '$DB_PASSWORD'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 10;
CREATE DATABASE $DB_NAME OWNER $DB_ROLE TEMPLATE template0 ENCODING 'UTF8';
SQL
chmod 600 "$STAGE/create.sql"
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d postgres -f "$STAGE/create.sql"

shopt -s nullglob
migrations=("$SQL_DIR"/[0-9][0-9][0-9]-*.sql)
for migration in "${migrations[@]}"; do
  [[ "$(basename "$migration")" == 000-* ]] && continue
  { printf 'SET ROLE %s;\n' "$DB_ROLE"; cat "$migration"; } |
    sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d "$DB_NAME"
done

install -d -o root -g commissaire-test -m 0750 /etc/commissaire-test
cat >"$STAGE/test.env" <<EOF
NODE_ENV=production
DEPLOYMENT_ENV=test
HOST=127.0.0.1
PORT=5100
DATABASE_URL=postgresql://${DB_ROLE}:${DB_PASSWORD}@127.0.0.1:5432/${DB_NAME}
JWT_ACCESS_SECRET=${JWT_SECRET}
SHARE_LINK_SECRET=${SHARE_SECRET}
APP_URL=https://test.commissaire.us
CORS_ORIGINS=https://test.commissaire.us
GOOGLE_CLIENT_IDS=
MAIL_TRANSPORT=log
SMTP_URL=
SMS_ENABLED=false
TRIAL_ACCESS_ENABLED=false
TRIAL_LINK_ISSUERS=
LOG_LEVEL=info
DB_POOL_MAX=10
EOF
install -o root -g commissaire-test -m 0640 "$STAGE/test.env" "$SERVER_ENV"

echo "Created an empty $DB_NAME from checked-in migrations and installed $SERVER_ENV."
echo "No production database was read, copied, reset, or modified by this script."
echo "This script does not install releases, enable NGINX, start services, or reload/restart any service."
