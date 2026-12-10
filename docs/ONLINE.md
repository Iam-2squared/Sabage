# Sabage V2 online
Production only: login via dedicated KGS identity bridge, then START joins a shared continuous arena; no bots, match timer, shrinking zone or result. Server simulates controls and collisions, damage, crystal pickups, respawn, and persists totals by immutable account ID. Client never submits HP, positions or kills. 20 simultaneous accounts, one connection per account; 5-second live killer spectate with victim-only skip, 8-second recent kill feed (up to five events), 20 Hz snapshots, idle disconnect and periodic identity revalidation. No PIN or token in logs, browser JS or URL. KGS secret provisioned privately on both Workers. Existing V1 local simulation remains available for development regression tests; no production local fallback. Actual network latency, concurrent physical phones, KGS valid-user login, resource quota and deployment must be verified before claiming full production readiness.

KGS is accessed via a same-account Worker service binding plus an independent secret. Two synthetic accounts and actual local WebSocket/SQLite Durable Object are exercised by scripts/test-online.mjs; the real KGS PIN database is not used in CI. Production smoke verifies unauthenticated gating without submitting credentials.

Map v3: 172 x 172 playable field, 144 interior solid cover pieces (including 2 nested five-level fortresses, 38 clustered cover pieces), 48 continuous non-climbable glacier boundary segments, decorative faceted peaks. Server hard-clamps movement at the inner boundary, independently of elevation and wall checks. Spawns and crystals cover the expanded square, avoid solid geometry; same durable object ID and kill database. Older map clients must reload.

Map version 7 retains the 59-component second tier at 16m and extends two routes through 28m and 40m traverses. Four ground shelters and two shelters per elevated tier use open doors and solid stepped snow roofs; they provide physical cover, not invulnerability. Perimeter walls are 49–58m high, above the fourth tier. Shared finite obstacle volumes, sparse shooting gaps, existing instanced render batches and collision broad phase remain. Map 6 is rejected; storage and movement timing are unchanged.

Rendering uses a presentation-only 100ms remote interpolation buffer and up to 120ms collision-aware local visual prediction. The server still owns motion, hits, HP and respawn. Prediction settles on stale packets; death and respawn never interpolate across the arena. Small mipmapped procedural snow/ice color maps preserve mesh batching, pixel ratio and map geometry; no extra rendering passes. Real mobile FPS and RTT remain device/network dependent.


Map 8 — GLACIER SKY VAULT initial iteration: 172m square, six ground districts, five tapered floating islands (three at 16m, two at 40m), 28m transit routes rather than a third island floor, 180–245m perimeter ice. Existing sprint/jump routes, broad-phase grid, finite collision volumes and static material batches are retained. No new physics or real-time shadows. Map 7 clients must reload; persistent kills, sessions and authentication are unchanged. Device frame pacing and visual quality require real-device review before a performance claim.

Map 9: additional shared terrain and island collision boxes; map 8 clients must reload. Static cliff facade above 5m is decorative and recedes outside the playable boundary; actual collision boxes remain authoritative. Device FPS and visual comparison are not yet measured.

Map 10: shared finite solids for three buildings, seven walkable stair flights, real windows and roofs. Map 9 clients must reload. Static merged meshes and existing spatial collision grid remain; no new dynamic objects. The larger collision count is bounded by a 560-obstacle regression limit (formerly 450); actual device frame pacing requires measurement.

Map 11 uses the same collision volumes for corner facilities and the lighthouse. Map 10 clients reload. Static batching, spatial grid, and existing movement/shot validation are preserved. No new dynamic physics or shadow passes. Actual device FPS remains unmeasured.

Map 12: shared position-derived ladder at (60.8,-18), 6m/s, existing forward/back input; no extra network fields. At the top walk onto the balcony; to descend re-enter the hatch and move back. Static ladder visuals are merged, not collision bodies. Map 11 clients reload. Device frame pacing not yet measured.

Map 14: client/server share revised hit spheres and movement hull (radius .74m, body height 3.03m); existing muzzle height 1.72m and damage unchanged. Visual hat and branches are not damageable. Name and damage labels move above hat. Map 13 clients reload; actual mobile FPS and visual fidelity remain unmeasured.

Map 15: larger shared fort hulls and room partitions; map 14 clients must reload. Retain the main entrance count, all 16 stair flights and two island tiers. Art meshes add no dynamic objects or real-time shadow passes. Mobile FPS remains unmeasured.

Map 16: optional weapon field in client inputs, validated to assault/pump/sniper. Server owns damage, pellet count, range and cooldown; switching cannot reset cooldown. Replicated actor weapon drives static batched held models. Map 15 clients reload.

Map 17: scope flag valid only with sniper; explicit firstPerson input keeps camera convergence aligned for other weapons. Shot weapon/impact metadata drives pooled visual effects; no extra network messages or simulation projectile objects. Map 16 clients reload.

Map 19: optional validated sneak input, replicated actor posture and local prediction. Shared movement and compressed collision/hit regions; map 18 clients reload. No extra dynamic meshes.
