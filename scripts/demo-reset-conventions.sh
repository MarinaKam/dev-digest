#!/usr/bin/env bash
# Reset the Conventions Extractor data of one repo in the LOCAL dev database,
# so a demo recording starts from the empty state ("No conventions extracted yet").
#
# Deletes only that repo's rows in `conventions` and `convention_scans`.
# Skills, agents, reviews and every other repo stay untouched.
#
# Usage: ./scripts/demo-reset-conventions.sh <repo-id>
#   repo id: GET http://localhost:3001/repos
set -euo pipefail

CONTAINER="devdigest-postgres"   # docker-compose.yml container_name
DB_USER="devdigest"
DB_NAME="devdigest"

repo_id="${1:-}"
if [[ ! "$repo_id" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]]; then
  echo "usage: $0 <repo-id>   (a repo uuid from GET /repos)" >&2
  exit 2
fi

if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "container $CONTAINER is not running; start the stack with ./scripts/dev.sh" >&2
  exit 1
fi

# The id goes in as a psql variable (:'repo' quotes it), never spliced into SQL text.
docker exec -i "$CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -v repo="$repo_id" <<'SQL'
begin;
delete from convention_scans where repo_id = :'repo';
delete from conventions where repo_id = :'repo';
commit;
SQL
