#!/bin/sh
set -eu
cd /workspace
umask 077
export PORT=8080 NODE_ENV=production ROOM_DIR=/workspace/rooms
exec node --max-old-space-size=144 /workspace/sifang.cjs
