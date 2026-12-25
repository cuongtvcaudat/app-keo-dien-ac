package vn.cuong.goinhanh;

import android.content.*;

final class Prefs {
    static SharedPreferences sp(Context c) { return c.getSharedPreferences("goinhanh", Context.MODE_PRIVATE); }
    static String wake(Context c) { return sp(c).getString("wake", "trợ lý ơi"); }
    static boolean speaker(Context c) { return sp(c).getBoolean("speaker", true); }
}
