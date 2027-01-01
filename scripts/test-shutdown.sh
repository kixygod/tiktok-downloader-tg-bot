#!/usr/bin/env bash
# Run against built images with disposable databases and no external network.
set -euo pipefail
bot_image=${1:?pass bot image}
worker_image=${2:?pass worker image}
net="shutdown-test-$$"
docker network create --internal "$net" >/dev/null
cleanup() {
  docker rm -fv "$net-client" "$net-bot" "$net-worker" "$net-db" "$net-redis" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null
}
trap cleanup EXIT

docker run -d --network "$net" --name "$net-db" --network-alias db \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
docker run -d --network "$net" --name "$net-redis" --network-alias redis redis:7-alpine >/dev/null
docker run -d --network "$net" --name "$net-bot" --network-alias bot \
  -e DATABASE_URL=postgres://postgres@db/postgres -e REDIS_URL=redis://redis \
  -e BOT_TOKEN=test -e DASHBOARD_BASIC_AUTH=test:test "$bot_image" node -e '
    const { Api } = require("grammy");
    Api.prototype.getMe = async () => ({ id: 1, is_bot: true, username: "test" });
    Api.prototype.deleteWebhook = async () => true;
    Api.prototype.getUpdates = async () => {
      await new Promise(resolve => setTimeout(resolve, 100));
      return [];
    };
    require("./dist/index.js");
  ' >/dev/null

docker run -d --network "$net" --name "$net-worker" \
  -e TELEGRAM_BOT_TOKEN=test -e REDIS_URL=redis://redis "$worker_image" node -e '
    const { Api } = require("grammy");
    Api.prototype.sendChatAction = Api.prototype.deleteMessage = async () => true;
    Api.prototype.sendVideo = async () => {
      console.log("upload started");
      await new Promise(resolve => setTimeout(resolve, 4000));
    };
    require("./dist/index.js");
  ' >/dev/null

for i in {1..30}; do
  if docker logs "$net-bot" 2>&1 | grep 'Bot polling started' >/dev/null &&
     docker logs "$net-worker" 2>&1 | grep 'Worker started successfully' >/dev/null; then
    break
  fi
  sleep 1
done
docker logs "$net-worker" 2>&1 | grep 'Worker started successfully' >/dev/null
docker logs "$net-bot" 2>&1 | grep 'Bot polling started' >/dev/null
# Stop during an upload. The real worker must finish the job and report its stats.
docker exec "$net-worker" node -e '
  const { Queue } = require("bullmq");
  const url = "https://example.org/test";
  const key = require("node:crypto").createHash("sha256").update(url).digest("hex").slice(0,32);
  require("node:fs").writeFileSync("/tmp/downloads/cache/" + key + ".mp4", "test");
  const q = new Queue("tiktok", { connection: { host: "redis" } });
  q.add("download", {url, chatId: 1, messageId: 7, ackMessageId: 8}, {jobId: "1:7:1"})
    .then(() => q.close());
'
for i in {1..20}; do
  if docker logs "$net-worker" 2>&1 | grep 'upload started' >/dev/null; then break; fi
  sleep 0.2
done
docker logs "$net-worker" 2>&1 | grep 'upload started' >/dev/null
docker stop -t 15 "$net-worker" >/dev/null
test "$(docker exec "$net-db" psql -U postgres -Atc "SELECT status FROM jobs")" = cached
test "$(docker exec "$net-redis" redis-cli zcard bull:tiktok:completed)" = 1

docker run -d --network "$net" --name "$net-client" "$worker_image" sleep 60 >/dev/null
docker exec "$net-client" curl -fsS -u test:test http://bot:3000/api/queue >/dev/null
# Keep an authenticated event stream open so Fastify must drain it on SIGTERM.
docker exec "$net-client" sh -c 'curl --max-time 40 -fNs -u test:test http://bot:3000/api/admin/events >/tmp/events' &
stream=$!
for i in {1..10}; do
  if docker exec "$net-client" grep -q connected /tmp/events 2>/dev/null; then break; fi
  sleep 1
done
docker exec "$net-client" grep -q connected /tmp/events
docker stop -t 15 "$net-bot" >/dev/null
wait "$stream"
for role in bot worker; do
  code=$(docker inspect -f '{{.State.ExitCode}}' "$net-$role")
  echo "$role exit=$code"
  test "$code" = 0
done
