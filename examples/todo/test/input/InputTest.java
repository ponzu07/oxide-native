package dev.oxidenative.input;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.Editable;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.BaseInputConnection;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.widget.EditText;
import android.widget.TextView;
import java.util.concurrent.Callable;
import java.util.concurrent.FutureTask;

public final class InputTest extends Instrumentation {
    private static final String TITLE = "図書館📚";
    private String stage;
    private Activity app;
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
            else throw new AssertionError("不明な操作 " + stage);
            result.putString("stream", progress + "\n入力検証完了 " + stage);
            finish(Activity.RESULT_OK, result);
        } catch (Throwable error) {
            result.putString("stream", progress + "\n" + android.util.Log.getStackTraceString(error));
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    private void createTask() throws Exception {
        await("タスクはまだありません");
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
        tap("追加");
        await(TITLE);
        verify("", 0, -1, -1);
        progress.append("\n入力エラーの解除と絞り込み中も変換範囲とカーソルを保持。絵文字の前に挿入して保存");
    }

    private void editTask() throws Exception {
        await(TITLE);
        focus();
        onMain(() -> ime.commitText("次の本", 1));
        verify("次の本", 3, -1, -1);
        tap("編集");
        await("編集中");
        verify(TITLE, TITLE.length(), -1, -1);
        tap("取消");
        await("編集");
        verify("次の本", 3, -1, -1);
        tap("編集");
        await("編集中");
        focus();
        check(onMain(() -> ime.setSelection(2, 3)), "文字を選択できません");
        onMain(() -> ime.commitText("室", 1));
        verify("図書室📚", 3, -1, -1);
        tap("保存");
        await("図書室📚");
        verify("次の本", 3, -1, -1);
        tap("削除");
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
        long end = SystemClock.uptimeMillis() + 3000;
        while (!onMain(() -> field.hasFocus())) {
            check(SystemClock.uptimeMillis() < end, "入力欄にフォーカスが移りません");
            SystemClock.sleep(50);
        }
        ime = onMain(() -> field.onCreateInputConnection(new EditorInfo()));
        check(ime != null, "入力を開始できません");
    }

    private void tap(String name) throws Exception {
        Rect box = new Rect();
        await(name, box);
        long start = SystemClock.uptimeMillis();
        for (int action : new int[] {MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
            MotionEvent event = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action,
                box.exactCenterX(), box.exactCenterY(), 0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            sendPointerSync(event);
            event.recycle();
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
