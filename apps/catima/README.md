# <img src="assets/icon.png" width="44" alt=""> Catima Oxide

[English](README.en.md) | **日本語**

[Catima](https://github.com/CatimaLoyalty/Android)の会員証管理を[oxide-native](../../README.ja.md)で作り直した非公式アプリです。npmとcrates.ioの公開版0.2.19を使います。

[Androidの操作動画(34秒、MP4)](docs/demo.mp4?raw=true) | [横画面で絞り込みとQR提示(18秒、MP4)](docs/demo-wide.mp4?raw=true)

<p>
  <img src="docs/cards.png" width="225" alt="お気に入りと残高を表示するカード一覧">
  <img src="docs/detail.png" width="225" alt="会員番号、ポイント、メモと編集操作">
  <img src="docs/qr.png" width="225" alt="店頭で提示するQRコード">
</p>

[ダークモード](docs/dark.png) | [横向きの一覧](docs/cards-wide.png) | [横向きの提示](docs/landscape.png) | [Code 128](docs/linear.png) | [PDFから読み取る](docs/pdf.png)

## 試す

[Android用コンテナ](../../README.ja.md#カウンターを動かす)でエミュレーターを起動し、Metroを停止します。コンテナ内のリポジトリのルートから実行します。

```sh
cd apps/catima
npm ci
npm run android
```

「カードを追加」で店名とカード番号を入力し、バーコード形式を選んで保存します。[カメラ](docs/camera.png)、画像、保存した写真からも読み取れます。コードの提示中は最長5分間、画面を明るくしてスリープを防ぎます。

読み上げ機能で見出しへ移動すると、カードの詳細とコードの提示画面では店名を確認できます。

入力中に結果が絞り込まれます。検索キーを押すと、結果を残したままキーボードが閉じます。横向きでは検索欄の右に結果が並び、回転しても続けて入力できます。

キーボードの「次へ」で入力欄を移動します。店名やカード番号が空のまま次へ進むと、欄の見出しに未入力と表示します。空行を含むメモを保存し、バックアップから復元できます。カードの詳細でメモを長押しすると、Androidでは選択した範囲、iOSではメモ全体をコピーできます。

「写真・アイコン」で表面、裏面、アイコンを選ぶと写真を確認できます。差し替えや削除はカードを保存したときに反映します。

[見本のカード8枚](test/demo.csv)と[3ページのPDF](test/demo.pdf)を試すには、同じディレクトリから端末に転送します。

```sh
adb -e push test/demo.csv test/demo.pdf /sdcard/Download/
```

- 「メニュー」→「ファイルから取り込む」で`demo.csv`を選び、件数を確認して取り込みます。
- 「メニュー」→「PDFから読取」で`demo.pdf`を選ぶと、重複を除いた2つのコードから選べます。
- 店名、番号、メモ、グループを検索できます。ひらがなとカタカナ、英数字の全角と半角、番号の区切りを区別せずに探せます。残高は手動で変更します。

[MacでのiOSビルド](../../README.ja.md#iosで動かす)には、このディレクトリで`npm ci`の後に`npm run ios`を使います。

## カードの共有

[「共有」](docs/share.png)でリンクを送るか、共有用QRコードを相手の端末で読み取ります。メモと残高は選んだ場合だけ含まれます。リンクとQRコードから会員番号を取得できるため、共有先を確認してください。

AndroidのAPKでは、ほかのアプリで共有先にCatima Oxideを選べます。共有リンク、画像、PDF、バックアップ、PKPassに対応します。ファイルは1つずつ、カード一覧を開いて共有してください。リンクは「メニュー」→「共有リンクを貼り付け」からも取り込めます。

[Codabarの読み取り例](docs/scan.png)では、会員番号に`102345`、バーコードの値に両端の記号を含む`B102345D`が入ります。

Code 39は読み取り機の設定で同じバーが標準の`+X`にも拡張の`x`にも読めます。登録時に元のカードと番号を照合してください。

## 保存と復元

実行中に画面が作り直されても、編集中の会員証と選択済みの写真は残ります。アプリを終了する前にカードを保存してください。

カード、グループ、写真は端末のSQLiteに保存します。「メニュー」→「ZIPを保存」でバックアップできます。Androidでは保存先に専用のフォルダーを選んでください。通常のZIPは暗号化されません。

- CatimaのCSVとZIP、FidMeのZIP、Voucher VaultのJSON、PKPassを取り込めます。PKPassの署名や有効性は確認しません。
- AndroidでZIPの中身が開く場合は、ZIPを長押しして「開く」を選びます。
- iOSの「ファイル」からCSV、ZIP、JSONをこのアプリで開くと、保存前に内容を確認できます。PNG、JPEG、PDFではコードを読み取ります。元のファイルは残ります。
- 取り込み時は既存カードを残し、同じ内容のカードは重複させずにグループを統合します。写真や残高が異なるカードは別々に残します。
- AndroidとiOSのリリース版では本家が再圧縮した写真を画素で照合します。419万画素を超える写真やiOSで透明な部分のある写真など、照合できない場合はファイルが異なれば両方残します。
- カードや写真が多いと「ZIPを保存」で[複数のZIPに分けて保存](docs/backup.png)できます。復元時は同じ日時のZIPをすべて取り込んでください。パスワードはZIPごとに設定します。「ZIPを共有」は1ファイルまでです。
- ZIPは1ファイルあたり展開前後とも64MB、CSVは4MB、写真は1枚12MBまでです。保存したカードの読み込みに失敗した場合は、上書きを防ぐため保存を停止します。

## 端末による違い

| 機能 | AndroidのAPK | iOSのリリース版 | AndroidのExpo Go | iOSのExpo Go |
| --- | --- | --- | --- | --- |
| カメラ | [ZXing](modules/catima-scanner/) | 端末による | 端末による | 端末による |
| 画像と保存した写真の読取 | ZXing | [Vision](modules/catima-scanner/ios/) | 端末による | QRコードのみ |
| PDFの読取 | 対応 | 対応 | 非対応 | 非対応 |
| Catimaのパスワード付きZIP | [保存と復元](modules/catima-backup/) | 非対応 | 非対応 | 非対応 |
| 他のアプリから書類を開く | 1ファイルずつ | 1ファイルずつ | 非対応 | 非対応 |
| 共有リンクの受信 | 対応 | 非対応 | 非対応 | 非対応 |

画像とPDFは32MBまでです。PDFは暗号化されていない20ページ以内のものを選んでください。同じ形式と値のコードは最初のページにまとめ、最大32件から選べます。

コードの提示は[13形式](src/wallet.rs)に対応します。MAXICODE、RSS_14、RSS_EXPANDEDや未対応の文字コードは、番号と形式を保持して取り込みます。腕時計との連携はありません。

## 開発

[画面と操作](src/lib.rs)、[レイアウト](src/ui.rs)、[カード管理](src/wallet.rs)はRustで実装しています。[端末との連携](lib/device.js)と[コードの描画](lib/presentation.js)にはExpoとFabricを使います。oxide-nativeの内部APIを参照しているため、更新時は互換性を確認してください。

開発中の再読み込みで会員証や下書きを引き継げないときは、元の画面で編集を続けられます。変更を保存し、復元処理を直してから再度読み込んでください。

```sh
npm run check
npx expo prebuild --platform android --no-clean --no-install
(cd android && ./gradlew --max-workers 1 -PreactNativeArchitectures=x86_64 \
  :catima-backup:lintDebug :catima-scanner:lintDebug \
  :catima-backup:testDebugUnitTest :catima-scanner:testDebugUnitTest)
```

エミュレーターでカード未登録のAPKを起動し、ファイル受信、写真の照合、画像とPDFの読み取り、登録、残高変更、再起動、回転、提示、共有、保管、削除を確認します。

```sh
node test/android.mjs --share --files --photos --codes --pdf --rotate --formats --keyboard
```

`--files`はCSVの取り消し、画像の読み取り、ZIPから復元した写真の読み取りを確認します。`--formats`は13形式を提示画面から読み戻します。`--large`を付けると写真付きカードの保存時間と再起動後の表示を確認し、36件で分割保存を試せる状態にします。

AndroidのAPKでは`--files`で[本家v2.46.1で保存した見本](test/demo-protected.zip)も開きます。架空のカード14件、3グループ、写真3枚を含みます。見本専用のパスワードは`StorySample26`です。

仮想カメラを試すには、エミュレーターを停止し、リポジトリのルートから`OXIDE_CAMERA_IMAGE=apps/catima/test/camera.png node containers/emulator.mjs`で起動します。

[別のAndroidイメージ](../../CONTRIBUTING.md#exercise-the-android-apps)を使う場合は、起動コマンドの末尾にイメージ名を渡します。Android7から10では、コードが枠に収まるように`OXIDE_CAMERA_IMAGE=apps/catima/test/camera-legacy.png`を指定します。

カード未登録のAPKを開き、このディレクトリで実行します。`--rotate`を付けると縦横の両方で会員番号`000314159`を読み取ります。

```sh
adb -e shell pm grant dev.oxidenative.catima android.permission.CAMERA
node test/android.mjs --camera --rotate
```

Expo Goでは`npm start -- --android --localhost --port 8081 --max-workers 1`で起動し、別のターミナルで`node test/android.mjs --expo-go --files --rotate`を実行します。画像の読み取りにはスキャナーが使える端末が必要です。[iOSのUIテスト](../../CONTRIBUTING.md#exercise-the-ios-apps)はMacで実行します。

本家の見本15件を使う場合は、`npm run check`の後に`node test/compatibility.mjs /path/to/Catima`を実行します。引数には下記の参照版を展開したディレクトリを指定します。

### 本家との往復を試す

両アプリでカード未登録の状態から始めます。最終利用日時が変わるため、書き出すまでカードの詳細を開かないでください。

1. `node test/exchange.mjs make /tmp/sample.zip`で見本を作り、移植版に取り込みます。
2. 移植版でZIPを保存し、本家で取り込みます。AndroidのAPKではパスワード付きでも試せます。
3. 本家でパスワードなしのZIPを保存し、PCにコピーします。
4. `node test/exchange.mjs verify /tmp/returned.zip`で14枚の内容、3グループと所属、写真3枚の画素を照合します。

## ライセンス

このディレクトリは[GPL-3.0-or-later](LICENSE)です。[Catimaの参照版](https://github.com/CatimaLoyalty/Android/tree/291ce79b70fceabc73042bf7613fb13060af00fc)の画面と[データ形式](https://github.com/CatimaLoyalty/Android/tree/291ce79b70fceabc73042bf7613fb13060af00fc/docs)をもとにしています。
