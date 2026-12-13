#!/bin/bash
set -euo pipefail
cd /app
: "${PANEL_PASSWORD:?Set PANEL_PASSWORD to a random ASCII secret of at least 16 characters}"
export DB_NAME=bosphoroute_istanbul DB_USER=panel
export DB_PASSWORD=$(python3.11 -c 'import secrets;print(secrets.token_hex(24))')
work=$(mktemp -d /tmp/bospho.XXXXXXXX)
export DB_SOCKET="$work/mysql.sock" PUBLIC_DEMO=1
opts=(--no-defaults --datadir="$work/data" --socket="$DB_SOCKET" --pid-file="$work/mysql.pid"
      --skip-networking --mysqlx=OFF --skip-log-bin --performance-schema=OFF
      --innodb-buffer-pool-size=48M --innodb-redo-log-capacity=16M
      --innodb-flush-log-at-trx-commit=2 --innodb-log-buffer-size=4M
      --max-connections=24 --table-open-cache=128 --key-buffer-size=1M
      --temptable-max-ram=8M --secure-file-priv=NULL)
mysqld "${opts[@]}" --initialize-insecure
mysqld "${opts[@]}" &
db=$!
trap 'kill "$db" ${web:-} 2>/dev/null || true' EXIT
trap 'exit 0' TERM INT
client=(mysql --no-defaults --socket="$DB_SOCKET" -uroot --default-character-set=utf8mb4)
for i in {1..90}; do
  if "${client[@]}" -e 'SELECT 1' >/dev/null 2>&1; then break; fi
  kill -0 "$db"
  sleep 1
done
"${client[@]}" < istanbul_schema.sql >/dev/null
"${client[@]}" < istanbul_demo.sql >/dev/null
"${client[@]}" < fleet_history.sql >/dev/null
"${client[@]}" < simulation.sql >/dev/null
"${client[@]}" <<SQL
CREATE USER 'panel'@'localhost' IDENTIFIED BY '$DB_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE ON bosphoroute_istanbul.* TO 'panel'@'localhost';
ALTER USER 'root'@'localhost' ACCOUNT LOCK;
SQL
python3.11 -m uvicorn server:app --host 0.0.0.0 --port "${PORT:-10000}" --limit-concurrency 20 &
web=$!
wait -n "$db" "$web"
