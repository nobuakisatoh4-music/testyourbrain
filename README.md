# じゃんけんネーションズ

国別対抗のじゃんけんゲームです。Cloudflare Workers と Durable Object 1つで動きます（無料プランで可）。

- `public/` … ゲームの画面（index.html, app.js）
- `src/worker.js` … 対戦サーバー（相手さがし、勝敗判定、レート、国別ランキング）
- `wrangler.toml` … Cloudflare の設定

## 公開のしかた
1. このフォルダの中身を GitHub のリポジトリにアップロードする。
2. Cloudflare の「Workers & Pages」→「作成」→「Import a repository」でこのリポジトリを選び、デプロイする（ビルドコマンドは空のまま、デプロイコマンドは `npx wrangler deploy`）。
3. Worker「janken」→「Settings」→「Domains & Routes」→「Add」→「Custom domain」で `janken.nobuakisato.com` を追加する。

## 手元で動かす
```
npm install
npm run dev
```
