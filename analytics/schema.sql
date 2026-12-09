CREATE TABLE IF NOT EXISTS arena_totals (
  id INTEGER PRIMARY KEY CHECK(id=1), lifetime_players INTEGER NOT NULL,
  peak_concurrent INTEGER NOT NULL, updated_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS play_sessions (
  session_id TEXT PRIMARY KEY, player_key TEXT NOT NULL,
  started_ms INTEGER NOT NULL, ended_ms INTEGER NOT NULL, closed INTEGER NOT NULL DEFAULT 0,
  CHECK(ended_ms >= started_ms), CHECK(closed IN (0,1))
);

CREATE INDEX IF NOT EXISTS play_sessions_end ON play_sessions(ended_ms);

CREATE VIEW IF NOT EXISTS analytics_daily AS
WITH RECURSIVE days(day,start_ms) AS (
 SELECT date('now','+9 hours','-29 days'),CAST(strftime('%s','now','+9 hours','start of day','-29 days','-9 hours') AS INTEGER)*1000
 UNION ALL SELECT date(day,'+1 day'),start_ms+86400000 FROM days WHERE day<date('now','+9 hours')
)
SELECT day AS date_jst, COUNT(DISTINCT s.player_key) AS unique_players,
 COUNT(CASE WHEN s.started_ms>=d.start_ms AND s.started_ms<d.start_ms+86400000 THEN 1 END) AS sessions_started,
 ROUND(COALESCE(SUM(MAX(0,MIN(s.ended_ms,d.start_ms+86400000)-MAX(s.started_ms,d.start_ms))),0)/3600000.0,3) AS play_hours
FROM days d LEFT JOIN play_sessions s ON s.started_ms<d.start_ms+86400000 AND s.ended_ms>=d.start_ms GROUP BY d.day;

CREATE VIEW IF NOT EXISTS analytics_hourly AS
WITH RECURSIVE hours(start_ms,n) AS (
 SELECT CAST(strftime('%s','now','+9 hours','start of day','-6 days','-9 hours') AS INTEGER)*1000,0
 UNION ALL SELECT start_ms+3600000,n+1 FROM hours WHERE n<167
)
SELECT CAST(strftime('%H',h.start_ms/1000,'unixepoch','+9 hours') AS INTEGER) AS hour_jst,
 COUNT(DISTINCT s.player_key) AS unique_players_7d,
 ROUND(COALESCE(SUM(MAX(0,MIN(s.ended_ms,h.start_ms+3600000)-MAX(s.started_ms,h.start_ms))),0)/3600000.0,3) AS play_hours_7d
FROM hours h LEFT JOIN play_sessions s ON s.started_ms<h.start_ms+3600000 AND s.ended_ms>=h.start_ms
GROUP BY hour_jst;

CREATE VIEW IF NOT EXISTS analytics_summary AS
WITH bounds AS (
 SELECT CAST(strftime('%s','now','+9 hours','start of day','-9 hours') AS INTEGER)*1000 AS today,
 CAST(strftime('%s','now','+9 hours','start of day','-6 days','-9 hours') AS INTEGER)*1000 AS week
), per_player AS (
 SELECT player_key, COUNT(*) AS visits FROM play_sessions GROUP BY player_key
)
SELECT
 MAX(COALESCE((SELECT lifetime_players FROM arena_totals WHERE id=1),0), COUNT(DISTINCT player_key)) AS lifetime_unique_players,
 COUNT(DISTINCT CASE WHEN ended_ms >= today THEN player_key END) AS today_unique_players,
 COUNT(DISTINCT CASE WHEN ended_ms >= week THEN player_key END) AS last_7_days_unique_players,
 COUNT(*) AS recorded_sessions,
 ROUND(COALESCE(SUM(ended_ms-started_ms),0)/3600000.0,3) AS total_play_hours,
 ROUND(COALESCE(SUM(ended_ms-started_ms),0)/60000.0/NULLIF(COUNT(DISTINCT player_key),0),2) AS average_minutes_per_player,
 ROUND(COALESCE(SUM(ended_ms-started_ms),0)/60000.0/NULLIF(COUNT(*),0),2) AS average_minutes_per_session,
 ROUND(COALESCE(SUM(MAX(0,ended_ms-MAX(started_ms,today))),0)/3600000.0,3) AS today_play_hours,
 COALESCE((SELECT peak_concurrent FROM arena_totals WHERE id=1),0) AS peak_concurrent_players,
 ROUND(100.0*(SELECT COUNT(*) FROM per_player WHERE visits>=2)/NULLIF((SELECT COUNT(*) FROM per_player),0),1) AS repeat_player_percent,
 (SELECT datetime(updated_ms/1000,'unixepoch','+9 hours') FROM arena_totals WHERE id=1) AS last_sync_jst
FROM play_sessions CROSS JOIN bounds;
