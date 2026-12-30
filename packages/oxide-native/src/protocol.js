'use strict';

// Rustに送る操作の番号。タッチ操作は開始、移動、終了、取り消しの順。
exports.DOWN = 0;
exports.MOVE = 1;
exports.UP = 2;
exports.CANCEL = 3;
exports.CHANGE = 4;
exports.SUBMIT = 5;
exports.END_REACHED = 6;
exports.REMOUNT = 7;
exports.BACK = 8;

// 保存対象に変更がない場合だけ描画差分の先頭に付く。空の差分でも保存内容は変わり得る。
exports.SKIP_STORE = 4;
// スクロール通知の第3引数でも、読み取れる差分の番号をRustに知らせる。
exports.APPEND_ROWS = 6;
// 戻る操作を処理し、表示は変わらなかった。保存の要否は引き続き調べる。
exports.BACK_HANDLED = 8;
