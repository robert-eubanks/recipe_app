#!/bin/sh
set -e
# Runs as root only long enough to make the data volume writable by "node".
if [ "$(id -u)" = "0" ]; then
  chown -R node:node "${DATA_DIR:-/data}"
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
