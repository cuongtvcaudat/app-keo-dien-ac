package vn.cuong.goinhanh;

import android.content.*;

final class Prefs {
    static SharedPreferences sp(Context c) { return c.getSharedPreferences("goinhanh", Context.MODE_PRIVATE); }
    static String wake(Context c) { return sp(c).getString("wake", "trợ lý ơi"); }
    /** Người dùng đang muốn app nghe; dùng để bật lại khi bị máy tắt. */
    static boolean on(Context c) { return sp(c).getBoolean("on", false); }
    static void setOn(Context c, boolean v) { sp(c).edit().putBoolean("on", v).commit(); }
    static boolean speaker(Context c) { return sp(c).getBoolean("speaker", true); }
}
