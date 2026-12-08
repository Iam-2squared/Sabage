# Sabage V1

移動・射撃・生存に絞った、スマートフォン横画面優先の3D TPSバトルロイヤル。

**V1はあなた1人＋BOT19体のローカル対戦です。オンライン対人戦ではありません。**
STARTを押すと即座に開始します。ログイン・ロビー・外部アセット・データ保存はありません。

公開先: https://sabage.yosuke-gw.workers.dev

## 操作

| 操作 | スマートフォン | PC |
| --- | --- | --- |
| 視点 | **右半分**をスワイプ | マウス（クリックでポインターロック、非対応時はドラッグ） |
| 移動 | **左下**のスティック | WASD |
| 射撃 | 右側のFIREを長押し | 左クリック長押し |
| 加速 | スティックを外周まで引く（内側で解除） | Shift長押し |
| ジャンプ | FIREの下のJUMP | Space |
| スコープ | SCOPEで拡大／解除 | Q |

左移動・右視点・射撃の同時マルチタッチに対応。EscでPCのポインターロックを解除します。
スマートフォンの回転ロックを解除し横画面で開いてください。画面遷移はSTART・BATTLE・RESULTのみです。

## ルール

- 全20体のソロ戦。白い3段の雪だるま、あなたはミント色、BOTはコーラル色の襟。
- 射撃時は銃と視点の反動、被弾時はHPバーと視点の揺れ。効果音はSTARTから有効化。場外の連続演出は間引く。
- ジャンプは高さ・カメラ・命中判定に反映。射撃ごとに自キャラが約0.24m後退する（壁で停止）。
- 青いクリスタルを地面で拾うとシールド+10、上限100、初期0。初期32個、その後10秒ごとに最大12個をランダム配置（安全地帯内・最大90個、狭い終盤は空き場所に応じる）。BOTも拾える。銃撃はシールドから消費し、余剰がHPへ。場外はHPに直接ダメージ。
- HP100。上段の球に命中すると52ダメージ、中・下段は26ダメージ。
- 弾薬無制限、リロードなし。FIRE長押しで連射（間隔0.17秒）。スコープ時は視野角30°、通常66°。
- カメラ中央の照準で狙い、銃口からの遮蔽も判定します。障害物越しには命中しません。
- 平坦なフィールドに48個の箱・壁。ジャンプしながら接近すると登れ、上で立つ・再ジャンプ・降りることができます。通常歩行・反動では壁を貫通しません。
- 安全地帯は中心固定、半径64m。18秒後から連続縮小し、160秒で6m、185秒で消失。
- ミントの境界線の外は紫色。場外では継続ダメージ、時間とともに増加します。
- BOT同士も戦い、遮蔽・移動・安全地帯への退避を行います。
- 最後の1体で勝利。死亡した瞬間の生存人数から順位を確定し、以後固定します。
- バックグラウンドではローカル試合を停止し、戻ったときに再開します。

## 開発と検証

Node.js 22.12以降（推奨24）、npm。Three.js + TypeScript + Vite。

```sh
npm ci
npm run dev
npm test
npm run build
npm run check:deploy
```

ブラウザ検証:

```sh
npx playwright install chromium
npm run test:browser
npm run test:public
```

`/usr/bin/chromium`がある場合はそれを使います。別の実行ファイルは`PLAYWRIGHT_CHROMIUM_PATH`で指定できます。
開発ビルド限定の`window.__SABAGE__`をテストで利用します。公開ビルドには含まれません。
ロジックと検証内容は[検証記録](docs/verification.md)を参照してください。

## Cloudflare公開・GitHub連携

Cloudflare Workers Static Assetsで`dist`を配信。サーバー上で試合を実行せず、WebSocket・DB・Durable ObjectsはV1では使用しません。
`cloudflare.config.ts`に専用Worker `sabage`を定義しています。他のWorkerは対象外です。

Cloudflare Workers Buildsで`Iam-2squared/Sabage`の`main`に連携します。

- ビルド: `npm ci && npm test && npm run build && npm run check:deploy`
- 公開: `npm run deploy`
- 手動公開も`npm run build && npm run deploy`。Cloudflareの認証が必要です。認証情報はリポジトリに含めません。
- `cf` CLIを固定し、静的ディレクトリのデプロイを使用。Wranglerやサーバーランタイムは追加していません。

2026-12-08確認: 静的アセットのリクエストは無料・無制限、無料枠は1バージョン20,000ファイル／各25MiBまで。
Workers Builds無料枠は月3,000分・同時1ビルド。新規有料契約・プラン変更・課金機能は使用しません。
枠はアカウント共通です。

- [Static Assetsの課金仕様](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- [Workers Buildsの無料枠](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/)

## V1の範囲・制限

- オンライン対人戦は未実装。今後実装する場合はWorker + 試合単位のDurable Object + WebSocketでサーバーが状態と命中・勝敗を管理する構成を検討します。現在のクライアント側判定を対人戦の権威には使えません。
- BOTの簡易的な迂回には限界があります。複雑な経路探索や地形はありません。
- 現物のiOS/Android端末とSafariでの実機検証は未実施です。Chromiumの横画面・タッチエミュレーションで検証しています。
- 歩行アニメーション・設定画面・アカウント等は追加していません。
- WebGL対応ブラウザが必要です。コンテキスト喪失時は再読み込みしてください。
