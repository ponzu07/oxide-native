package dev.oxidenative.input;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Intent;
import android.database.DatabaseUtils;
import android.database.sqlite.SQLiteDatabase;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.Editable;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.inputmethod.BaseInputConnection;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.widget.EditText;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;

public final class InputTest extends Instrumentation {
    private static final String TITLE = "図書館📚";
    private String stage;
    private Activity app;
    private CompletableFuture<Activity> nextActivity;
    private EditText field;
    private InputConnection ime;
    private final StringBuilder progress = new StringBuilder();

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        stage = arguments == null ? null : arguments.getString("stage");
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            String id = getTargetContext().getPackageName();
            check("dev.oxidenative.todo".equals(id), "ToDo以外は操作できません");
            Intent launch = getTargetContext().getPackageManager().getLaunchIntentForPackage(id);
            app = startActivitySync(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            field = (EditText) await(null);
            if ("create".equals(stage)) createTask();
            else if ("edit".equals(stage)) editTask();
            else if ("list".equals(stage)) loadMore();
            else if ("pages".equals(stage)) turnPages();
            else if ("last".equals(stage)) checkLastTask();
            else if ("overlap".equals(stage)) finishTypingDuringPress();
            else if ("draft".equals(stage)) recreateWhileTyping();
            else if ("storage".equals(stage) || "resume".equals(stage)) recreateDuringWriteFailure(false);
            else if ("recovered".equals(stage)) confirmSavedTask(RETRY_TITLE);
            else if ("conflict".equals(stage)) recreateDuringWriteFailure(true);
            else if ("external".equals(stage)) confirmSavedTask(EXTERNAL_TITLE);
            else throw new AssertionError("不明な操作 " + stage);
            result.putString("stream", progress + "\n入力検証完了 " + stage);
            finish(Activity.RESULT_OK, result);
        } catch (Throwable error) {
            result.putString("stream", progress + "\n" + android.util.Log.getStackTraceString(error));
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    @Override public void callActivityOnResume(Activity activity) {
        super.callActivityOnResume(activity);
        // エラー通知を閉じた元の画面の再開は数えない。
        if (nextActivity != null && activity != app && activity.getClass() == app.getClass()) {
            nextActivity.complete(activity);
        }
    }

    private Activity recreateApp() throws Exception {
        CompletableFuture<Activity> next = new CompletableFuture<>();
        try {
            runOnMainSync(() -> {
                nextActivity = next;
                app.recreate();
            });
            return next.get(20, TimeUnit.SECONDS);
        } finally {
            runOnMainSync(() -> nextActivity = null);
        }
    }

    private void recreateWhileTyping() throws Exception {
        await("タスクはまだありません");
        tap("未完了");
        await("未完了のタスクはありません");
        focus();
        onMain(() -> ime.commitText("図書📚", 1));
        onMain(() -> ime.setSelection(2, 2));
        onMain(() -> ime.setComposingText("かん", 1));
        verify("図書かん📚", 4, 2, 4);
        app = recreateApp();
        field = (EditText) await(null);
        String draft = onMain(() -> field.getText().toString());
        check("図書かん📚".equals(draft), "画面の再作成で下書きが変わりました [" + draft + "]");
        await("未完了のタスクはありません");
        focus();
        check(onMain(() -> ime.setSelection(2, 4)), "入力中の文字を選択できません");
        check(onMain(() -> ime.commitText("館", 1)), "再作成後に入力できません");
        verify(TITLE, 3, -1, -1);
        tap("追加");
        await(TITLE);
        tap(TITLE + "を削除");
        tap("すべて");
        await("タスクはまだありません");
        progress.append("\n画面を作り直しても入力途中の日本語、絵文字と絞り込みを維持。編集再開と追加を確認");
    }

    private static final String RETRY_TITLE = "保存の再試行📚";

    private static final String EXTERNAL_TITLE = "別の接続で追加";

    private final CompletableFuture<Void> stopped = new CompletableFuture<>();

    @Override public void callActivityOnStop(Activity activity) {
        super.callActivityOnStop(activity);
        if (activity == app) stopped.complete(null);
    }

    private void reopenTask(SQLiteDatabase db) throws Exception {
        String count = "SELECT count(*) FROM storage WHERE key = ? AND instr(value, ?) > 0";
        String[] args = {"oxide-todo.tasks.v1", RETRY_TITLE};
        check(DatabaseUtils.longForQuery(db, count, args) == 0, "復帰前に保存済みです");
        android.os.ParcelFileDescriptor command = getUiAutomation().executeShellCommand(
                "am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER " +
                "-n dev.oxidenative.todo/.MainActivity");
        try (java.io.InputStream result = new android.os.ParcelFileDescriptor.AutoCloseInputStream(command)) {
            byte[] data = new byte[512];
            while (result.read(data) > 0) {}
        }
        long end = SystemClock.uptimeMillis() + 12000;
        while (SystemClock.uptimeMillis() < end) {
            if (onMain(() -> app.hasWindowFocus()) && DatabaseUtils.longForQuery(db, count, args) == 1) {
                progress.append("\nアプリに戻り、追加の操作なしで失敗したタスク1件を保存");
                return;
            }
            SystemClock.sleep(100);
        }
        throw new AssertionError("復帰後の保存が確認できません");
    }

    private void recreateDuringWriteFailure(boolean external) throws Exception {
        boolean resume = "resume".equals(stage);
        await("タスクはまだありません");
        String path = getTargetContext().getFilesDir() + "/SQLite/ExpoSQLiteStorage";
        try (SQLiteDatabase db = SQLiteDatabase.openDatabase(path, null, SQLiteDatabase.OPEN_READWRITE)) {
            // 検証用のタスクを含む書き込みだけを失敗させる。
            db.execSQL("CREATE TRIGGER oxide_test_write BEFORE INSERT ON storage " +
                "WHEN NEW.key = 'oxide-todo.tasks.v1' AND instr(NEW.value, '" + RETRY_TITLE + "') > 0 " +
                "BEGIN SELECT RAISE(ABORT, 'test write failure'); END");
            try {
                focus();
                onMain(() -> ime.commitText(RETRY_TITLE, 1));
                tap("追加");
                dismissWriteError();
                await(RETRY_TITLE);
                if (resume) {
                    check(onMain(() -> app.moveTaskToBack(true)), "アプリが背面に移動しません");
                    stopped.get(15, TimeUnit.SECONDS);
                    progress.append("\n保存失敗の通知を閉じてアプリを背面に移動");
                } else if (!external) {
                    app = recreateApp();
                    await(RETRY_TITLE);
                    progress.append("\n保存に失敗したタスクを画面の再作成後も表示");
                }
            } finally {
                db.execSQL("DROP TRIGGER oxide_test_write");
            }
            if (resume) {
                reopenTask(db);
                return;
            }
            if (external) {
                String json = "[{\"title\":\"" + EXTERNAL_TITLE + "\",\"done\":false}]";
                String key = "oxide-todo.tasks.v1";
                db.execSQL("INSERT OR REPLACE INTO storage (key, value) VALUES (?, ?)", new Object[]{key, json});
                // 絞り込みで保存を再試行させ、画面と端末の内容を別々に確認する。
                tap("完了");
                await("完了したタスクはありません");
                String saved = DatabaseUtils.stringForQuery(db,
                    "SELECT value FROM storage WHERE key = ?", new String[]{key});
                check(json.equals(saved), "再試行が外部の変更を上書きしました");
                app = recreateApp();
                await(EXTERNAL_TITLE);
                await("残り 1 件");
                progress.append("\n別の接続から保存したタスクを再試行後も維持し、画面に反映");
                return;
            }
        }
        tap("完了");
        await("完了したタスクはありません");
        tap("すべて");
        await(RETRY_TITLE);
    }

    private void dismissWriteError() {
        UiAutomation reader = getUiAutomation();
        String ok = getTargetContext().getString(android.R.string.ok);
        long end = SystemClock.uptimeMillis() + 10000;
        do {
            AccessibilityNodeInfo root = reader.getRootInActiveWindow();
            if (root != null && !root.findAccessibilityNodeInfosByText("タスクを保存できません").isEmpty()) {
                for (AccessibilityNodeInfo button : root.findAccessibilityNodeInfosByText(ok)) {
                    if (button.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return;
                }
            }
            SystemClock.sleep(100);
        } while (SystemClock.uptimeMillis() < end);
        throw new AssertionError("保存失敗の通知を確認できません");
    }

    private void confirmSavedTask(String title) throws Exception {
        await(title);
        await("残り 1 件");
        tap(title + "を削除");
        await("タスクはまだありません");
        progress.append("\n保存の再試行後にアプリを再起動して1件を復元 ").append(title);
    }

    private void finishTypingDuringPress() throws Exception {
        await("タスクはまだありません");
        focus();
        onMain(() -> ime.commitText("図書", 1));
        verify("図書", 2, -1, -1);
        tap("追加", "館📚");
        await(TITLE);
        await("残り 1 件");
        verify("", 0, -1, -1);
        tap(TITLE + "を編集");
        await("編集中");
        focus();
        check(onMain(() -> ime.setSelection(TITLE.length(), TITLE.length())), "末尾へ移動できません");
        verify(TITLE, TITLE.length(), -1, -1);
        tap("保存", "へ行く");
        await(TITLE + "へ行く");
        await("残り 1 件");
        progress.append("\n追加と保存のタップ中に届いた末尾の入力を1回だけ反映");
        toggleTask(TITLE + "へ行く");
        selectFilter("完了", "完了したタスクはありません");
        selectFilter("すべて", TITLE + "へ行く");
        progress.append("\n一覧が空になるときと戻るときに選んだ絞り込みのフォーカスを維持");
        tap(TITLE + "へ行くを削除");
        await("タスクはまだありません");
    }

    private void selectFilter(String label, String result) throws Exception {
        View filter = await(label);
        check(onMain(filter::requestFocusFromTouch), "絞り込みにフォーカスできません " + label);
        sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);
        await(result);
        check(onMain(() -> filter == find(root(), label) && filter.isFocused() && filter.isSelected()),
            "選んだ絞り込みからフォーカスが外れました " + label);
    }

    private void toggleTask(String title) throws Exception {
        String label = title + "を完了";
        View button = await(label);
        check(onMain(button::requestFocusFromTouch), "完了ボタンにフォーカスできません");
        sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);
        await("残り 0 件");
        check(onMain(() -> button == find(root(), label) && button.isFocused()),
            "完了にした項目からフォーカスが外れました");
        toggleWithAccessibility(label);
        check(onMain(() -> button == find(root(), label) && button.isFocused()),
            "未完了に戻した項目からフォーカスが外れました");
        progress.append("\n完了を切り替えてもキーボードと読み上げのフォーカスを維持");
    }

    private void toggleWithAccessibility(String label) throws Exception {
        UiAutomation reader = getUiAutomation();
        AccessibilityServiceInfo service = reader.getServiceInfo();
        int flags = service.flags;
        try {
            service.flags |= AccessibilityServiceInfo.FLAG_REQUEST_TOUCH_EXPLORATION_MODE;
            reader.setServiceInfo(service);
            // タッチ探索がアプリに反映される前は、入力フォーカスがあっても読み上げに移れない。
            AccessibilityManager manager = getTargetContext().getSystemService(AccessibilityManager.class);
            long end = SystemClock.uptimeMillis() + 5000;
            while (!manager.isTouchExplorationEnabled() && SystemClock.uptimeMillis() < end) {
                SystemClock.sleep(50);
            }
            check(manager.isTouchExplorationEnabled(), "タッチ探索が有効になりません");
            AccessibilityNodeInfo task = awaitFocus(reader, AccessibilityNodeInfo.FOCUS_INPUT, label, true);
            if (!task.isAccessibilityFocused()) task.performAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS);
            check(task.equals(awaitFocus(reader, AccessibilityNodeInfo.FOCUS_ACCESSIBILITY, label, true)),
                "完了したタスクに読み上げのフォーカスを移せません");
            check(task.performAction(AccessibilityNodeInfo.ACTION_CLICK),
                "読み上げから完了状態を切り替えられません");
            await("残り 1 件");
            check(task.equals(awaitFocus(reader, AccessibilityNodeInfo.FOCUS_ACCESSIBILITY, label, false)),
                "未完了に戻した項目から読み上げのフォーカスが外れました");
        } finally {
            service.flags = flags;
            reader.setServiceInfo(service);
        }
    }

    private AccessibilityNodeInfo awaitFocus(UiAutomation reader, int type, String label, boolean checked) {
        // サービス接続直後は、画面にフォーカスがあっても読み上げ側に届いていないことがある。
        long end = SystemClock.uptimeMillis() + 5000;
        do {
            AccessibilityNodeInfo task = reader.findFocus(type);
            if (task != null && task.refresh() && label.equals(String.valueOf(task.getContentDescription())) &&
                hasCheckedState(task, checked)) return task;
            SystemClock.sleep(100);
        } while (SystemClock.uptimeMillis() < end);
        throw new AssertionError("フォーカス中のタスクの完了状態を確認できません " + label);
    }

    @SuppressWarnings("deprecation")
    private static boolean hasCheckedState(AccessibilityNodeInfo task, boolean expected) {
        if (!task.isCheckable()) return false;
        if (Build.VERSION.SDK_INT < 36) return task.isChecked() == expected;
        return task.getChecked() == (expected ? AccessibilityNodeInfo.CHECKED_STATE_TRUE
                                             : AccessibilityNodeInfo.CHECKED_STATE_FALSE);
    }

    private void addTasks(int count) throws Exception {
        await("タスクはまだありません");
        for (int i = 0; i < count; i++) {
            String title = "用事" + i;
            focus();
            check(onMain(() -> ime.commitText(title, 1)), "入力できません " + title);
            check(onMain(() -> ime.performEditorAction(EditorInfo.IME_ACTION_DONE)), "確定できません " + title);
            await(title);
        }
    }

    private void scrollToEnd() throws Exception {
        View more = await("さらに表示");
        onMain(() -> {
            View view = more;
            while (!(view instanceof ScrollView) && view.getParent() instanceof View) {
                view = (View) view.getParent();
            }
            check(view instanceof ScrollView, "スクロール領域が見つかりません");
            ScrollView list = (ScrollView) view;
            // 同じフレーム内で位置が続けて変わっても、最後のスクロールで続きを読み込む。
            list.scrollTo(0, 1);
            list.scrollTo(0, list.getChildAt(0).getHeight());
            return null;
        });
    }

    private void turnPages() throws Exception {
        addTasks(101);
        await("1 / 2");
        View first = await("用事100を編集");
        focus();
        check(onMain(() -> ime.commitText("入力途中", 1)), "下書きを入力できません");
        for (int i = 61; i > 0; i -= 20) {
            scrollToEnd();
            await("用事" + i);
            check(onMain(() -> first == find(root(), "用事100を編集")), "先頭のボタンが変わりました");
        }
        check(onMain(() -> find(root(), "用事0") == null && find(root(), "さらに表示") == null),
            "100件を超えて表示しています");
        tap("次のページ");
        await("用事0を編集");
        check(onMain(() -> find(root(), "用事100") == null), "前のページが残っています");
        verify("入力途中", 4, -1, -1);
        tap("用事0を削除");
        await("用事100");
        tap("元に戻す");
        await("2 / 2");
        tap("用事0を完了");
        await("残り 100 件");
        tap("前のページ");
        await("用事100");
        verify("入力途中", 4, -1, -1);
        progress.append("\n101件目の削除、取り消し、完了とページ移動中の下書きを確認");
    }

    private void checkLastTask() throws Exception {
        await("用事100");
        await("残り 100 件");
        tap("完了");
        await("用事0");
        check(onMain(() -> find(root(), "用事100") == null && find(root(), "次のページ") == null),
            "絞り込みが反映されていません");
        progress.append("\n再起動後に101件目の完了と絞り込みを確認");
    }

    private void loadMore() throws Exception {
        addTasks(21);
        View first = await("用事20を編集");
        check(onMain(() -> find(root(), "用事0") == null), "初回から全件を表示しています");
        scrollToEnd();
        await("用事0");
        check(onMain(() -> first == find(root(), "用事20を編集")), "追加表示で先頭のボタンを作り直しました");
        check(onMain(() -> find(root(), "さらに表示")) == null, "末尾に表示ボタンが残っています");
        tap("完了");
        await("完了したタスクはありません");
        tap("すべて");
        await("さらに表示");
        for (int i = 20; i >= 0; i--) {
            tap("用事" + i + "を削除");
            await("残り " + i + " 件");
        }
        await("タスクはまだありません");
        progress.append("\n初回の20件とスクロール後の21件目を確認。絞り込みを戻して先頭から削除");
    }

    private void checkHeading() throws Exception {
        if (Build.VERSION.SDK_INT < 28) return;
        // 横向きなどで見出しを省いているときは、本文だけを確認する。
        boolean shown = onMain(() -> find(root(), "マイタスク") != null);
        UiAutomation reader = getUiAutomation();
        long end = SystemClock.uptimeMillis() + 5000;
        do {
            AccessibilityNodeInfo root = reader.getRootInActiveWindow();
            if (root != null) {
                List<AccessibilityNodeInfo> titles = root.findAccessibilityNodeInfosByText("マイタスク");
                List<AccessibilityNodeInfo> messages = root.findAccessibilityNodeInfosByText("タスクはまだありません");
                if ((!shown || !titles.isEmpty()) && !messages.isEmpty()) {
                    check(!messages.get(0).isHeading(), "空の一覧の案内が見出しになっています");
                    if (shown) {
                        check(titles.size() == 1 && titles.get(0).isHeading(), "画面名を見出しで探せません");
                        progress.append("\n画面名は見出し、空の一覧の案内は本文");
                    }
                    return;
                }
            }
            SystemClock.sleep(100);
        } while (SystemClock.uptimeMillis() < end);
        throw new AssertionError("読み上げ用の画面名と案内が見つかりません");
    }

    private void createTask() throws Exception {
        await("タスクはまだありません");
        checkHeading();
        tap("追加");
        await("タスク名を入力してください");
        focus();
        onMain(() -> ime.setComposingText("と", 1));
        verify("と", 1, 0, 1);
        check(onMain(() -> find(root(), "タスク名を入力してください")) == null,
            "入力後もエラーが残っています");
        onMain(() -> ime.setComposingText("としょ", 1));
        verify("としょ", 3, 0, 3);
        onMain(() -> ime.setComposingText("図書", 1));
        verify("図書", 2, 0, 2);
        onMain(() -> ime.commitText("図書", 1));
        verify("図書", 2, -1, -1);
        onMain(() -> ime.commitText("📚", 1));
        verify("図書📚", 4, -1, -1);
        onMain(() -> ime.setSelection(2, 2));
        onMain(() -> ime.setComposingText("かん", 1));
        verify("図書かん📚", 4, 2, 4);
        tap("未完了");
        await("未完了のタスクはありません");
        verify("図書かん📚", 4, 2, 4);
        onMain(() -> ime.commitText("館", 1));
        verify(TITLE, 3, -1, -1);
        await("未完了のタスクはありません");
        check(onMain(() -> ime.performEditorAction(EditorInfo.IME_ACTION_DONE)), "決定キーで追加できません");
        await(TITLE);
        verify("", 0, -1, -1);
        progress.append("\n変換中の文字とカーソルを保持。変換の確定後に決定キーで追加");
    }

    private void editTask() throws Exception {
        await(TITLE);
        focus();
        onMain(() -> ime.commitText("次の本", 1));
        verify("次の本", 3, -1, -1);
        tap(TITLE + "を編集");
        await("編集中");
        verify(TITLE, TITLE.length(), -1, -1);
        tap("取消");
        await(TITLE + "を編集");
        verify("次の本", 3, -1, -1);
        runOnMainSync(() -> field.clearFocus());
        check(onMain(() -> !field.hasFocus()), "編集前に入力欄から離れられません");
        tap(TITLE + "を編集");
        await("編集中");
        connectKeyboard();
        verify(TITLE, TITLE.length(), -1, -1);
        check(onMain(() -> ime.setSelection(2, 3)), "文字を選択できません");
        onMain(() -> ime.commitText("室", 1));
        verify("図書室📚", 3, -1, -1);
        check(onMain(() -> ime.performEditorAction(EditorInfo.IME_ACTION_DONE)), "決定キーで保存できません");
        await("図書室📚");
        verify("次の本", 3, -1, -1);
        tap("図書室📚を削除");
        await("タスクはまだありません");
        progress.append("\n再起動後に日本語と絵文字を復元。範囲選択、置換、編集取り消し、下書きの復帰と削除を確認");
    }

    private void verify(String text, int cursor, int start, int end) throws Exception {
        SystemClock.sleep(350);
        onMain(() -> {
            check(field == find(root(), null), "入力欄が置き換わりました");
            Editable value = field.getText();
            int a = BaseInputConnection.getComposingSpanStart(value);
            int b = BaseInputConnection.getComposingSpanEnd(value);
            int l = field.getSelectionStart(), r = field.getSelectionEnd();
            progress.append("\n").append(text).append(" 選択 ").append(l).append("..").append(r)
                .append(" 変換 ").append(a).append("..").append(b);
            check(text.contentEquals(value), "入力内容が異なります");
            check(l == cursor && r == cursor, "カーソル位置が異なります");
            check(a == start && b == end, "変換範囲が異なります");
            return null;
        });
    }

    private void focus() throws Exception {
        // 別のキーボードを開くと、テストの変換を端末側が確定してしまう。
        runOnMainSync(() -> field.setShowSoftInputOnFocus(false));
        tap(null);
        connectKeyboard();
    }

    private void connectKeyboard() throws Exception {
        long end = SystemClock.uptimeMillis() + 3000;
        while (!onMain(() -> field.hasFocus())) {
            check(SystemClock.uptimeMillis() < end, "入力欄にフォーカスが移りません");
            SystemClock.sleep(50);
        }
        ime = onMain(() -> field.onCreateInputConnection(new EditorInfo()));
        check(ime != null, "入力を開始できません");
    }

    private void tap(String name) throws Exception {
        tap(name, null);
    }

    private void tap(String name, String lastInput) throws Exception {
        Rect box = new Rect();
        await(name, box);
        long start = SystemClock.uptimeMillis();
        for (int action : new int[] {MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
            MotionEvent event = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action,
                box.exactCenterX(), box.exactCenterY(), 0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            sendPointerSync(event);
            event.recycle();
            if (action == MotionEvent.ACTION_DOWN && lastInput != null) {
                check(onMain(() -> ime.commitText(lastInput, 1)), "タップ中の入力に失敗しました");
            }
            SystemClock.sleep(70);
        }
    }

    private View root() { return app.getWindow().getDecorView(); }

    private View await(String name) throws Exception {
        return await(name, null);
    }

    private View await(String name, Rect box) throws Exception {
        long end = SystemClock.uptimeMillis() + 25000;
        do {
            View view = onMain(() -> {
                View target = app.hasWindowFocus() ? find(root(), name) : null;
                if (box == null) return target;
                // 起動時にステータスバーの分だけ移動するため、位置が安定してから押す。
                Rect current = new Rect();
                if (target != null && target.getGlobalVisibleRect(current) && current.equals(box)) {
                    return target;
                }
                box.set(current);
                return null;
            });
            if (view != null) return view;
            SystemClock.sleep(120);
        } while (SystemClock.uptimeMillis() < end);
        throw new AssertionError("画面に見つかりません " + name);
    }

    private static View find(View view, String name) {
        if (!view.isShown()) return null;
        if (name == null) {
            if (view instanceof EditText) return view;
        } else if (name.equals(String.valueOf(view.getContentDescription())) ||
                (view instanceof TextView && !(view instanceof EditText)
                 && name.contentEquals(((TextView) view).getText()))) {
            return view;
        }
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0; i < group.getChildCount(); i++) {
                View found = find(group.getChildAt(i), name);
                if (found != null) return found;
            }
        }
        return null;
    }

    private <T> T onMain(Callable<T> action) throws Exception {
        FutureTask<T> task = new FutureTask<>(action);
        runOnMainSync(task);
        return task.get();
    }

    private static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
    }
}
