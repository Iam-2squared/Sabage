# Sabage V2 — Online free-for-all
ログインしていつでも参加できる3D雪だるま対人戦。公開先: https://sabage.yosuke-gw.workers.dev/
- 黒い専用画面で期生・出席番号を選択し、KGS個人PINでログイン後START。独自登録なし。
- BOT・縮小・試合終了なし。死亡後はキルした相手を5秒間観戦（SKIPで即時ランダム復活）。右上のキルフィードに直近のキルを表示。
- 左上は接続中の人数、右上は累計キル上位5名（オフラインも含む）と自分のキル数。キルはKGS内部IDに紐づけてSQLite Durable Objectへ永続保存。
- 172m四方のオンラインフィールド。既存の遮蔽物・二つの多段要塞に加え、4つの人工施設区画（倉庫・鉄骨架台・コンテナ・コンクリート壁）と48個の登れない連続氷壁で外周を閉鎖、10秒ごとの青クリスタル、シールド0〜100、無限弾薬、射撃反動、スコープを維持。
- 左スティック（外周でダッシュ）、右スワイプ、FIRE、JUMP、SCOPE。PCはW/A/S/Dで前/左/後/右、Shift+移動でダッシュ、Spaceでジャンプ、マウス移動で視点、左クリック長押しで射撃、右クリックでスコープ切替。STARTでマウスを捕捉（ESCで解除、フィールドをクリックして再捕捉）。捕捉不可のブラウザでも画面内でマウス移動による視点操作が可能。
- 画面上中央の半円レーダー：自分は水色、敵は赤。前方は半円内、後方は下の帯、45mを超える敵は外周へ縮尺を圧縮。視点に追従し、死亡中の敵は非表示。
- 1アカウントにつき1接続。初期上限20人。同じ共有フィールド。通信切断時はSTARTから再接続。
- 本番はKGS専用認証のCookieが必須。PIN・トークン・秘密キーをログやGitへ記録しない。サーバーが移動・ダメージ・キルを確定。クライアントの自己申告値は使わない。
- 開発用V1ローカルモードは旧操作の回帰テスト専用。本番にフォールバックしない。
## 開発
Node24、npm。 `npm ci`、`npm test`、`npm run build`、`npm run test:browser`。
`npm run check:deploy` は既存cf CLIと互換の固定バージョンのViteプラグインを一時導入し、Workerとアセットの公開前ビルドを行う。続けて `npm run test:online` で合成KGS認証・ローカルWorker・2人のWebSocket通信を検証する。
公開は既存Cloudflare Workers Builds (main)。`npm run deploy` は検証済みBuild Outputを使用する。専用KGS連携シークレットはCloudflare側に設定する。
[設計・制約](docs/ONLINE.md) / [V1の検証履歴](docs/verification.md)

ランキングの表示名はKGS認証済みの参加者名のみ。既存キルは保持し、旧参加者の名前は次回入場時に紐づける。

モバイルFIRE長押し中、円の外へのドラッグで射撃を継続しながら照準を動かせる。円内では照準は動かさず、指を離すと射撃終了。AMMO HUDは非表示（弾薬無制限は維持）。自分が当てた実ダメージを敵の頭上に約0.9秒表示し、シールドを削った攻撃は青、HPのみは灰色。

対戦中はKGS認証済みの表示名を雪だるまの頭上に表示（自分は水色、相手は白）。スコープ中は自分の名前を非表示、遮蔽物の裏・画面外・死亡中・100m超の名前も非表示。ダメージ数は名前より上に表示。名前はDOM描画で追加WebGLドローなし。

射撃：125mの固定射程制限を撤廃。弾道は緩やかに下がる（水平に近い射撃で50m約6cm、100m約25cm、200m約1m）。着弾判定は引き続き即時・サーバー管理。地面や壁で止まり、距離によるダメージ減衰なし。

GLACIER SKY VAULT 初版（マップ8）：172m四方の地上に氷河洞窟・研究施設・中央基地・凍結河川・雪丘・工業施設を配置。地上＋16mの浮島3個＋40mの浮島2個。28mの経路は上層への移動区間。外周氷壁は180〜245m。浮島・地形の固体形状とサーバー衝突判定を共有し、既存の移動・射撃・認証・統計を保持。

左上のPLAYERSをタップすると、現在アリーナに接続中のKGS表示名一覧を確認できます（本人をYOUで表示、5人ずつページ切替）。死亡・観戦中の接続者も含み、退出者は自動で消えます。再タップまたは一覧外のタップで閉じます。PCはESCでマウス捕捉を解除してクリックできます。

Map 9 quality pass: more substantial connected terrain and roofed approaches, asymmetric floating ice courses, world-scale ice/metal textures, faceted glacier bands, static ground tint and baked contact shadows. No real-time shadow passes or extra simulation bodies.

Map 10: three large, open, playable multi-storey facilities (24×16m command centre, 18×18m research station, 20×18m industrial warehouse), real floors, upper windows, roof access via exterior stairs, differentiated materials. Existing islands and network systems remain.

Map 11: four 32×32m four-storey facilities attached to both glacier walls at each field corner; sixteen inward-facing exterior stair flights and accessible roofs. A 34.3m striped lighthouse with 72 real spiral treads, six turns and an observation deck at 28.8m. Scattered industrial clusters removed; central floating routes retained.

Map 12: lighthouse moved off the river to (58,-18), narrower shaft, same 34.3m overall height. Real ladder: forward climbs, backward descends, neutral holds; walk off at the top. Four forts have 32/29/26/23m stepped floors, projecting balconies, varied stair axes/positions, and roof equipment.

Stylized world art pass (map protocol 12 unchanged): removed ladder HUD text; cohesive roads, central plaza, facility markings and signs, quieter material maps, faceted ice, shaped roof vents and beacon cap. Existing collision surfaces retained (ice side facet recess ≤0.18m; rooftop embellishments are visual only). No new real-time lights, shadows or post-processing. Device FPS and art direction require real-device review.

Map 14: rounded three-lobe snowman rebuilt from shared hit spheres (radii 0.87/0.57/0.43m), wider movement hull, taller head, tall hat, broad red scarf and slender wooden arms. Hats, arms and gun are decorative, not damage targets. One main entry per corner fort; exterior-stair forts retain one service entry and necessary upper landings. Other former lower openings are solid; side upper windows have high sills.

Map 15: each glacier corner fort grows from 32×32m to 40×40m, with four floors stepping 40/37/34/31m. Added interior partition clusters, differentiated stone/wood/paint colors, opaque window reveals, broad fascias and rooftop gables. The cave and snow ridge are relocated to avoid larger footprints. Existing ladder, islands and player collision remain. Architectural detail is merged and the gables are visual-only above the solid roof hut.

Map 16: staggered internal stairs alternate two lanes, larger floor openings and cleared roof exits. Three selectable weapons (assault/pump/sniper) on touch or keys 1–3, with user-provided resized HUD images and server-controlled damage/rate. Compact left HUD. Actual device performance remains unmeasured.

Map 17: sniper-only scope, straight assault/pump rays and shallow sniper arc. Three instanced cosmetic batches for moving warm tracers, muzzle flashes and hit bursts (blue for shields). Hits remain immediate/server authoritative. Empty sky visuals limited to 450m. Device FPS unmeasured.

Map 19: walk 6.3m/s, sprint 10.2m/s, sneak 3.2m/s. Tap the joystick centre or press C to toggle sneak. Shared 80% height posture, ceiling-safe standing and hit volumes; no radar changes. Melted lower skirt and both twig arms reach forward. Existing recoil-free firing. Mobile FPS unmeasured.

Jump art pass: immediate elastic compression on takeoff, brief stretch and soft landing compression/recovery. Existing 7.2 initial vertical speed, gravity, jump timing, hitboxes, movement and aim remain unchanged. Per-actor transforms reuse existing batches; optional jump/landing counters sync across snapshots (map protocol 19 unchanged).

Fire look: 2px initial touch slop instead of the entire FIRE button radius; continuous drag aiming anywhere after activation. Unscoped touch sensitivity during firing +40%, including separate look finger. Normal touch, scoped and desktop mouse sensitivity unchanged. No server protocol change.

Map 21 pump tuning: 5 pellets, 32 body / 44 head each at <=5m (160/220 max raw volley), linear falloff to 25% at 20m then zero at 28m. Existing .85s cooldown and spread retained. All pellets resolve against the same pre-damage target state, preventing same-volley penetration. Assault/sniper unchanged.

PC weapon switching: mouse wheel down cycles assault → pump → sniper → assault, up reverses. No switching animation/cooldown; local HUD changes immediately and the model updates on the next frame. Existing server input cadence and shot cooldown are unchanged. Scroll inside chat and presence UI is not intercepted.

Map 22: fourth weapon (rocket launcher), key 4 / touch / mouse wheel; user-provided 56px HUD image and original low-poly held model. Arcade balance: 110 direct damage, up to 80 splash within 4 game metres, 2.4s shared shot cooldown, no self-damage, no headshot bonus or scope. Cover blocks splash, server resolves hits immediately; moving tracer and burst are cosmetic. Existing weapons and persistent stats are unchanged. Physical-device balance and FPS are unmeasured.

Rocket art pass (game protocol unchanged): layered olive launcher with collar rings, grips, side panels and painted shark motif; visible cosmetic projectile, smoke trail and expanding impact smoke/fire/sparks. Fixed shared instanced batches; no new gameplay geometry, damage, cooldown, lighting or external assets. Device FPS and visual review remain unmeasured.

Map 23: rocket splash radius 7 game metres (was 4), expanded cosmetic fire/smoke. Damage maxima and intervals unchanged. All weapon frames display the shared firing cooldown as a clockwise gray perimeter; selected green rim returns when the authoritative gate clears. Server sends per-player remaining/duration, switching cannot reset the gate, and local dev uses the same simulation clock. Physical-device visual and balance review remain unmeasured.

Map 24: stronger shared jump, launch speed 9.4 → 11.8m/s, gravity unchanged (14m/s²). Open-ground rise approximately 4.9m versus 3.1m; airtime approximately 1.68s. Same collision, ceiling, mantle, no-air-jump and no-fall-damage rules, animation and horizontal speeds. Updated local, online, route and touch regression coverage. Real-device playability remains to be reviewed.

Map 25: jump launch speed 13m/s, gravity unchanged; about 6m rise and 1.85s airtime on open ground at 10ms simulation steps. User-selected height supersedes the unpublished 8m proposal. Preserve ceiling collision, grounded-only jump, mantle rule and horizontal movement; updated regression checks for higher jump and landing timing.
