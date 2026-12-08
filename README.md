# 碁録（kifulog.tsumego.jp）

あちこちの対局場で打った囲碁の対局をまとめて、棋力の推移を見るためのサイト。

- **対局の集約**: OGS は公開APIから自動同期。野狐・東洋囲碁・PlayGo.gg は SGF を取り込む。
  リアル対局は[スマート棋譜](https://kifu.tsumego.jp)で記録し、「対局管理へ送る」で戻ってくる
- **AI解析**: ブラウザで KataGo（b10、スマート棋譜から移植）を動かし、各局面を 1 回ずつ評価する軽量解析。
  自分の着手の前後で減った目数を「損失」とし、1手あたりの平均損失から 0.1 段単位の推定棋力に換算する
- **ダッシュボード**: 局数ベース（期間ベースにも切り替え可）の推定棋力・勝率の推移、条件別の勝率、
  損しやすい局面など。集計対象（対局場・直近N局/日付・盤面・持ち時間・詳細条件）は名前を付けて保存できる
- **アカウント**: パスキーでログイン。メールアドレスや氏名は預からない。復旧はリカバリーコード、
  別系列の端末はログイン済み端末で出すコードで追加。希望者は Google ログインを紐付けられる（識別子のハッシュだけ保存）
- **端末間同期**: 端末内（IndexedDB）に控えを持ち、変更は outbox からサーバーへ送る。オフラインでも見られる

## 構成

Vue 3 + Vite（画面）、Vercel Functions（`api/`）、Neon Postgres。スマート棋譜と同じ。

```
src/
├── lib/            # 画面に依存しない処理（テストあり）
│   ├── sgf.ts / board.ts / importSgf.ts / decode.ts   SGF の読み書き・盤面・取り込み
│   ├── ogs.ts      OGS の同期          kifuLab.ts  スマート棋譜との連携
│   ├── analysis.ts 局面の評価 → 1手ごとの損失   browserAnalysis.ts  ブラウザの軽量解析
│   ├── skill.ts    推定棋力の換算（換算表は暫定）  stats.ts / filter.ts  集計と集計対象
│   ├── db.ts       端末内の控え（Dexie）と outbox   sync.ts  サーバーとの同期
│   └── demo.ts     動作確認用のサンプルデータ
├── analysis/       # KataGo の入力特徴量・推論・Worker（スマート棋譜から移植）
├── composables/ components/ views/ router.ts App.vue
api/
├── auth/[action].ts  # 認証まわり一式（パスキー・リカバリー・端末追加・Google・退会）
├── sync.ts           # 端末間同期（GET 変更の取得 / POST 変更の送信）
└── _lib/             # db（Neon）・schema・http・auth・passkeys・google・sync
public/models/        # KataGo のネットワーク（ONNX）
scripts/dev-api.ts    # Vercel を使わずに api/ を動かす開発用サーバー
```

## 開発

```sh
npm install
# Postgres を用意して API を起動（テーブルは初回に自動で作られる）
DATABASE_URL=postgres://… npm run dev:api     # http://localhost:3000
npm run dev                                   # http://localhost:5173（/api は 3000 へ流す）
```

- AI解析（onnxruntime-web の wasm）は開発サーバーでは読み込めないことがある。試すときは
  `npm run build && npm run preview` を使う（preview も /api を 3000 へ流す）
- スマート棋譜から戻す連携を手元で試すには、スマート棋譜側の `VITE_TAIKYOKU_ORIGINS` に
  `http://localhost:5173` を足し、こちらの `VITE_KIFU_LAB_ORIGIN` を向けたいスマート棋譜の URL にする

## テスト

```sh
npm test            # lib と、Node の onnxruntime-web で動かすブラウザ解析
npm run test:db     # API（ローカルの Postgres が要る。TEST_DATABASE_URL で指定）
```

## デプロイ（Vercel）

環境変数は `.env.example` を参照。最低限 `DATABASE_URL`（Neon 連携で自動）と `APP_ORIGIN=https://kifulog.tsumego.jp`。
Google ログインを使う場合は `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`（scope は openid のみ）。
