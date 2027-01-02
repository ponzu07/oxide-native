# oxide-nativeの公開手順

タグをプッシュするとテストと配布内容の検証だけが走ります。npmとcrates.ioへの公開は手動です。

## 公開前の確認

タグを作る前にリポジトリ直下で版番号を指定します。たとえば次のコマンドは本体のnpmとCargo、ロックファイル、導入と公開の手順を更新します。

```sh
node scripts/set-version.mjs 0.3.0
```

Catimaの依存先は別途、公開済みの版に更新します。

公開するタグのクリーンな作業ツリーで[開発コンテナ](../README.ja.md#カウンターを動かす)を起動し、リポジトリ直下で実行します。タグ名は対象のバージョンに合わせてください。

```sh
npm ci
npm run check
npm run check:release -- v0.2.30
```

配布物は`target/package/`に出力されます。npmとcrates.ioの公開を予行し、npmの公開予定の内容が検証用の配布物と一致するか確認します。両方の配布物を一時ディレクトリに導入し、ToDoとCatimaのテスト、AndroidとiOSのプロジェクト再生成、ネイティブモジュールのコード生成も実行します。

GitHubでリポジトリを公開したら、[共有画像](assets/social-preview.jpg)を[Social preview](https://github.com/ponzu07/oxide-native/settings)に設定します。

## 初回の配布

以下のコマンドはパッケージを一般公開します。公開を決めてから、使い捨ての開発コンテナで配布先ごとに実行します。認証情報はリポジトリに保存しません。

```sh
cargo login --registry crates-io
cargo publish --locked --package oxide-native --registry crates-io
```

```sh
npm login --registry=https://registry.npmjs.org/
npm publish --workspace packages/oxide-native --access public --ignore-scripts
```

初回の配布後に[npm](https://docs.npmjs.com/trusted-publishers/)と[crates.io](https://crates.io/docs/trusted-publishing)の両方でTrusted Publishingを設定します。GitHubの所有者は`ponzu07`、リポジトリは`oxide-native`、ワークフローは`publish.yml`、環境は`release`です。npmでは`npm publish`を許可し、設定から2日以内にGitHub Actionsで次のバージョンを公開します。

## 次回以降の配布

テスト済みのタグで[Publish](../.github/workflows/publish.yml)を実行します。配布先に`dry-run`を選ぶと検証だけを実行できます。

```sh
gh workflow run publish.yml --ref v0.2.30 -f registry=crates.io
gh workflow run publish.yml --ref v0.2.30 -f registry=npm
```

## 配布の確認

公開ジョブが成功しても、npmで処理が続くことがあります。タグを取得した作業ツリーで次のコマンドを実行します。

```sh
node scripts/check-published.mjs
```

npmの既定版とcrates.ioの指定版の配布ファイルを、それぞれ登録されたハッシュと照合します。両方に合格すると終了コードは0です。

反映待ちや通信エラーのときは、時間を置いて確認だけをやり直します。公開自体が失敗した場合は、失敗した配布先だけ再実行します。
