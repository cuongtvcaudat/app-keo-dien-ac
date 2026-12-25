package vn.cuong.goinhanh;

import android.content.Context;
import android.database.Cursor;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import java.util.*;

final class ContactStore {
    static final int MAX = 600;

    /** Mỗi người một số: số mặc định, rồi tới số di động. Người có gắn sao được lấy trước. */
    static List<NameMatcher.Contact> load(Context c) {
        List<NameMatcher.Contact> out = new ArrayList<>();
        Set<Long> seen = new HashSet<>();
        String[] cols = {Phone.CONTACT_ID, Phone.DISPLAY_NAME, Phone.NUMBER};
        String order = Phone.STARRED + " DESC, " + Phone.IS_SUPER_PRIMARY + " DESC, ("
                + Phone.TYPE + "=" + Phone.TYPE_MOBILE + ") DESC";
        try (Cursor q = c.getContentResolver().query(Phone.CONTENT_URI, cols, null, null, order)) {
            while (q != null && q.moveToNext() && out.size() < MAX) {
                String name = q.getString(1), num = q.getString(2);
                if (name == null || num == null || !seen.add(q.getLong(0))) continue;
                NameMatcher.Contact x = new NameMatcher.Contact(name, num);
                if (!x.key.isEmpty()) out.add(x);
            }
        }
        return out;
    }
}
