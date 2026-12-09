# Sabage Analytics — Cloudflare D1

Open the Cloudflare dashboard, select D1 → sabage-analytics → Console. This database is available only to authorized Cloudflare account users. No public analytics API is added.

```sql
SELECT * FROM analytics_summary;
SELECT * FROM analytics_daily ORDER BY date_jst DESC;
SELECT * FROM analytics_hourly ORDER BY hour_jst;
```

Summary: lifetime distinct players from the existing arena totals table (including players before analytics launch), today's and last seven JST calendar days' unique players, recorded joins, total play hours, mean per player and per connection, today hours, maximum simultaneous connections since instrumentation, returning player percentage (at least two recorded connections), and last sync in JST. Daily and hour-of-day views show the most recent 30 and 7 calendar days respectively. Past session durations are unavailable.

A session starts only after authenticated arena admission, not on lobby/page load. End time is the last accepted gameplay input/heartbeat, capped by expiry/close, rather than time spent actively moving or shooting. Reconnects count as new sessions but not new unique players. Each identity receives a stable random key in private Durable Object storage. D1 receives no user names, raw member IDs, IPs, tokens, chat or positions. Local outbox checkpoints every 60 seconds, close events flush promptly; D1 sync is asynchronous, idempotent, and independent of game simulation. A failed sync retains data for retry when the arena is active or its lobby is queried. An abrupt Worker restart can lose up to the last checkpoint interval. There is no fabricated historical time. An old open row may be stale after an abrupt restart; reports use recorded end timestamps, not the closed flag.

`schema.sql` defines the three admin SQL views and tables. Apply it to the named D1 database before deployment. Integration test uses a separate local Miniflare D1 database, never production. No ranking or authentication data is changed.
