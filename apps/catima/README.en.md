# <img src="assets/icon.png" width="44" alt=""> Catima Oxide

**English** | [日本語](README.md)

This unofficial [Catima](https://github.com/CatimaLoyalty/Android) port stores loyalty cards, balances and photos on your phone. The app uses the published npm and crates.io packages for [oxide-native 0.2.23](../../README.md). Its interface is in Japanese.

[Android demo (34s MP4)](docs/demo.mp4?raw=true) | [Filter cards and show a QR code in landscape (18s MP4)](docs/demo-wide.mp4?raw=true)

<p>
  <img src="docs/cards.png" width="225" alt="Wallet with favorites and balances">
  <img src="docs/detail.png" width="225" alt="Membership number, points and notes">
  <img src="docs/qr.png" width="225" alt="QR code for checkout">
</p>

[Dark mode](docs/dark.png) | [Landscape list](docs/cards-wide.png) | [Landscape barcode](docs/landscape.png) | [Code 128](docs/linear.png) | [PDF scan](docs/pdf.png)

## Try the sample cards

Start the [Android container and emulator](../../README.md#run-the-counter) and stop Metro. Run these commands from the repository root inside the container.

```sh
cd apps/catima
npm ci
npm run android
adb -e push test/demo.csv test/demo.pdf /sdcard/Download/
```

1. Open **メニュー** and tap **ファイルから取り込む**. Select [demo.csv](test/demo.csv) and confirm eight cards in three groups with **取り込む**.
2. Tap **★ こもれび書店** and then **QRコード を表示**. The display stays awake at full brightness for up to five minutes. Tap **閉じる** to return to the card.
3. Return to the list with **戻る**. Open **メニュー**, tap **PDFから読取** and select [demo.pdf](test/demo.pdf) to try picking one of the two distinct codes on its three pages.

For iOS, follow the [Mac setup](../../README.md#run-on-ios) and run `npm ci` and `npm run ios` in this directory.

Use heading navigation in your screen reader to find the store name on a card or its barcode screen.

Results update as you type. Tap Search to hide the keyboard and keep your results. You can keep typing as you rotate the phone. In landscape the search box stays next to the results.

Use Next on the keyboard to move between fields. If you leave the store name or card number blank, its label marks the missing value. In the note field, Return starts a new line. Backups preserve blank lines. Touch and hold the note on the card detail screen to copy selected text on Android or the whole note on iOS.

Open **写真・アイコン** to preview the front, back or icon. Replacing or removing a photo takes effect when you save the card.

## Backups and sharing

The app keeps an unfinished card and its selected photos in memory when the screen is recreated. Save the card before quitting.

Cards and photos live in a local SQLite database. Choose **ZIPを保存** in **メニュー** to save a backup. On Android, choose a dedicated folder. Backups are unencrypted by default. For [split backups](docs/backup.png), import every ZIP with the same timestamp. Set a password for each part if you enable **パスワード付き**.

- Import Catima CSV or ZIP, FidMe ZIP, Voucher Vault JSON and PKPass. The app does not verify pass signatures. Each ZIP is limited to 64 MB before and after extraction, each CSV to 4 MB and each photo to 12 MB.
- If the Android file picker shows the contents of a ZIP, go back, press and hold the ZIP file, then tap **Open**.
- In iOS Files, open a CSV, ZIP or JSON file in the app to preview it before saving. Open a PNG, JPEG or PDF to scan codes. The original stays in Files.
- Imports retain existing cards, combine group memberships and keep separate cards when balances or photos differ. Android and iOS release builds compare pixels in photos recompressed by Catima. They keep both files if comparison fails, including photos over 4,194,304 pixels and images with transparency on iOS.
- Use [共有](docs/share.png) to send a link or display a QR code. Anyone with the link or code can read the membership number. Balances and notes are opt-in.

## Platform support

All builds display [13 barcode formats](src/wallet.rs). Watch integration is unavailable.

For Code 39, the same bars can read as `+X` in standard mode or `x` in extended mode. Check the scanned number against the original card.

| Feature | Android APK | iOS release | Android Expo Go | iOS Expo Go |
| --- | --- | --- | --- | --- |
| Camera | [ZXing](modules/catima-scanner/) | Device dependent | Device dependent | Device dependent |
| Scan images and saved photos | ZXing | [Vision](modules/catima-scanner/ios/) | Device dependent | QR only |
| Scan PDFs | Yes | Yes | No | No |
| Password-protected Catima ZIP | [Save and restore](modules/catima-backup/) | No | No | No |
| Open documents from other apps | One file at a time | One file at a time | No | No |
| Receive shared links | Yes | No | No | No |

Images and PDFs can be up to 32 MB. Choose an unencrypted PDF with at most 20 pages. You can pick from up to 32 distinct codes. Repeated codes with the same format and value appear under their first page.

## Development

Rust drives [navigation](src/lib.rs), [layout](src/ui.rs) and [card management](src/wallet.rs). JavaScript handles [device features](lib/device.js) and [presentation](lib/presentation.js). The app uses internal oxide-native APIs. Check compatibility when upgrading.

If a hot reload cannot restore your cards or draft, you can keep editing on the current screen. Save your changes and fix the restore code before reloading.

Run `npm run check` in this directory. Follow the [Android module checks](README.md#開発) for Kotlin changes. With an empty wallet on the emulator, run the matching UI test.

```sh
node test/android.mjs --share --files --photos --codes --pdf --rotate --formats --keyboard
```

On the Android APK, `--files` also opens a [sample exported by Catima v2.46.1](test/demo-protected.zip). It contains 14 fictional cards, three groups and three images. The sample password is `StorySample26`.

To test the [camera](docs/camera.png), stop the emulator and run `OXIDE_CAMERA_IMAGE=apps/catima/test/camera.png node containers/emulator.mjs` from the repository root.

For [another Android image](../../CONTRIBUTING.md#exercise-the-android-apps), append the image name to the command. On Android 7 through 10, set `OXIDE_CAMERA_IMAGE=apps/catima/test/camera-legacy.png` to keep the entire code in frame.

Open the APK with an empty wallet and run these commands in this directory. With `--rotate`, the test scans `000314159` in both portrait and landscape.

```sh
adb -e shell pm grant dev.oxidenative.catima android.permission.CAMERA
node test/android.mjs --camera --rotate
```

For Expo Go, start `npm start -- --android --localhost --port 8081 --max-workers 1`. In another terminal, run `node test/android.mjs --expo-go --files --rotate`. The image tests require a working scanner. See the [iOS simulator tests](../../CONTRIBUTING.md#exercise-the-ios-apps) for Mac instructions.

To run the 15 upstream fixtures after `npm run check`, pass the extracted reference source to `node test/compatibility.mjs /path/to/Catima`.

### Round trip with Catima

Start with empty test wallets in both apps. Leave card details closed until you finish exporting. Opening a card updates its last-used time.

1. Run `node test/exchange.mjs make /tmp/sample.zip` and import the sample into the port.
2. Export a ZIP from the port and import it into Catima. The Android APK also supports password-protected exports.
3. Export from Catima without a password and copy the ZIP back to your computer.
4. Run `node test/exchange.mjs verify /tmp/returned.zip` to compare 14 cards, membership in three groups and every pixel of three images.

## License

This directory uses [GPL-3.0-or-later](LICENSE). The port follows [Catima's interface](https://github.com/CatimaLoyalty/Android/tree/291ce79b70fceabc73042bf7613fb13060af00fc) and [data formats](https://github.com/CatimaLoyalty/Android/tree/291ce79b70fceabc73042bf7613fb13060af00fc/docs).
