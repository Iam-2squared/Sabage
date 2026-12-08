# Sabage V2 — Online free-for-all
ログインしていつでも参加できる3D雪だるま対人戦。公開先: https://sabage.yosuke-gw.workers.dev/
- 黒い専用画面で期生・出席番号を選択し、KGS個人PINでログイン後START。独自登録なし。
- BOT・縮小・試合終了なし。死亡から1.5秒後にランダム復活。
- 左上は接続中の人数、右上は累計キル上位5名（オフラインも含む）と自分のキル数。キルはKGS内部IDに紐づけてSQLite Durable Objectへ永続保存。
- 96個の登れる障害物（段差付き高台・コの字型遮蔽・独立壁）、10秒ごとの青クリスタル、シールド0〜100、無限弾薬、射撃反動、スコープを維持。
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
