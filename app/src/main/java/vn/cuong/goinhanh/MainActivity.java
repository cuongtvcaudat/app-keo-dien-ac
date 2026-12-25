package vn.cuong.goinhanh;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.*;
import android.provider.Settings;
import android.widget.*;
import java.util.*;

public class MainActivity extends Activity {
    private TextView status;
    private EditText wake;
    private Button toggle, model;
    private boolean downloading;
    private String note = "";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override public void run() { refresh(); ui.postDelayed(this, 500); }
    };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        LinearLayout v = new LinearLayout(this);
        v.setOrientation(LinearLayout.VERTICAL);
        v.setPadding(pad, pad, pad, pad);
        status = text(v, 20);
        text(v, 16).setText("Tên gọi trợ lý (từ 2 tiếng trở lên):");
        wake = new EditText(this);
        wake.setSingleLine(true);
        wake.setText(Prefs.wake(this));
        v.addView(wake);
        CheckBox sp = new CheckBox(this);
        sp.setText("Tự bật loa ngoài khi gọi");
        sp.setChecked(Prefs.speaker(this));
        sp.setOnCheckedChangeListener((x, on) -> Prefs.sp(this).edit().putBoolean("speaker", on).apply());
        v.addView(sp);
        button(v, "1. Cấp quyền").setOnClickListener(x -> requestPermissions(perms(), 1));
        model = button(v, "2. Tải bộ nhận giọng (32 MB)");
        model.setOnClickListener(x -> download());
        button(v, "3. Tắt tối ưu pin cho app").setOnClickListener(x ->
                startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)));
        toggle = button(v, "Bật");
        toggle.setOnClickListener(x -> toggle());
        ScrollView s = new ScrollView(this);
        s.setFitsSystemWindows(true);
        s.addView(v);
        setContentView(s);
    }

    @Override protected void onResume() { super.onResume(); ui.post(tick); }
    @Override protected void onPause() { ui.removeCallbacks(tick); super.onPause(); }

    private TextView text(LinearLayout v, int size) {
        TextView t = new TextView(this); t.setTextSize(size); v.addView(t); return t;
    }
    private Button button(LinearLayout v, String s) {
        Button b = new Button(this); b.setText(s); b.setTextSize(18); v.addView(b); return b;
    }
    private String[] perms() {
        List<String> p = new ArrayList<>(Arrays.asList(Manifest.permission.RECORD_AUDIO,
                Manifest.permission.CALL_PHONE, Manifest.permission.READ_CONTACTS));
        if (Build.VERSION.SDK_INT >= 33) p.add(Manifest.permission.POST_NOTIFICATIONS);
        return p.toArray(new String[0]);
    }
    private boolean granted() {
        for (String p : new String[]{Manifest.permission.RECORD_AUDIO, Manifest.permission.CALL_PHONE,
                Manifest.permission.READ_CONTACTS})
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
        return true;
    }

    private void toggle() {
        Intent i = new Intent(this, ListenService.class);
        if (ListenService.running) { stopService(i); return; }
        String w = NameMatcher.norm(wake.getText().toString());
        if (!w.contains(" ")) note = "Tên gọi cần từ 2 tiếng trở lên để khỏi gọi nhầm";
        else if (!granted()) note = "Chưa cấp đủ quyền, bấm nút 1";
        else if (!ModelStore.ready(this)) note = "Chưa có bộ nhận giọng, bấm nút 2";
        else {
            note = "";
            Prefs.sp(this).edit().putString("wake", w).apply();
            startForegroundService(i);
        }
    }

    private void download() {
        if (downloading) return;
        downloading = true;
        note = "Đang tải...";
        new Thread(() -> {
            String done;
            try {
                ModelStore.download(getApplicationContext(), mb -> ui.post(() -> note = "Đã tải và giải nén " + mb + " MB"));
                done = "Đã có bộ nhận giọng";
            } catch (Exception e) { done = "Tải lỗi: " + e.getMessage(); }
            String d = done;
            ui.post(() -> { note = d; downloading = false; });
        }).start();
    }

    private void refresh() {
        String heard = ListenService.lastHeard;
        status.setText(ListenService.status + (heard.isEmpty() ? "" : "\nVừa nghe: " + heard) + (note.isEmpty() ? "" : "\n" + note));
        toggle.setText(ListenService.running ? "Tắt" : "Bật");
        model.setEnabled(!downloading && !ModelStore.ready(this));
    }
}
