package vn.cuong.goinhanh;

import java.text.Normalizer;
import java.util.*;

/** Tách lệnh "<tên gọi> gọi cho <người>" và tìm người trong danh bạ. Không phụ thuộc Android. */
public final class NameMatcher {
    public static final class Contact {
        public final String name, number, key;
        public Contact(String name, String number) { this.name = name; this.number = number; this.key = norm(name); }
    }
    public static final class Result {
        public final boolean isCommand; public final String spoken; public final List<Contact> hits;
        Result(boolean c, String s, List<Contact> h) { isCommand = c; spoken = s; hits = h; }
    }

    private NameMatcher() {}

    /** Chữ thường, dạng dựng sẵn, bỏ số và ký hiệu. */
    public static String norm(String s) {
        if (s == null) return "";
        return Normalizer.normalize(s, Normalizer.Form.NFC).toLowerCase(Locale.ROOT)
                .replaceAll("[^\\p{L}]+", " ").trim();
    }

    public static Result parse(String heard, String wake, List<Contact> contacts) {
        String t = " " + norm(heard.replace("[unk]", " ")) + " ";
        String w = " " + norm(wake) + " ";
        int i = w.trim().isEmpty() ? -1 : t.lastIndexOf(w);
        if (i < 0) return new Result(false, "", Collections.emptyList());
        String rest = t.substring(i + w.length() - 1);
        String who;
        if (rest.startsWith(" gọi cho ")) who = rest.substring(9).trim();
        else if (rest.startsWith(" gọi ")) who = rest.substring(5).trim();
        else return new Result(false, "", Collections.emptyList());
        return new Result(true, who, find(who, contacts));
    }

    /** Khớp trọn tên được ưu tiên; sau đó mới tới tên có chứa phần đã nói. */
    static List<Contact> find(String who, List<Contact> contacts) {
        List<Contact> exact = new ArrayList<>(), part = new ArrayList<>();
        if (who.isEmpty()) return exact;
        for (Contact c : contacts) {
            if (c.key.equals(who)) exact.add(c);
            else if ((" " + c.key + " ").contains(" " + who + " ")) part.add(c);
        }
        return exact.isEmpty() ? part : exact;
    }

    public static boolean isCancel(String heard) {
        String t = " " + norm(heard) + " ";
        return t.contains(" thôi ") || t.contains(" hủy ") || t.contains(" huỷ ");
    }

    /** Số khẩn cấp phải do người dùng tự bấm. */
    public static boolean isEmergency(String number) {
        String n = number.replaceAll("[^0-9]", "");
        return Arrays.asList("112", "113", "114", "115", "911").contains(n);
    }

    /** Danh sách cụm từ cho bộ nhận giọng: chỉ nghe lệnh và tên trong danh bạ nên chính xác hơn. */
    public static String grammar(String wake, List<Contact> contacts) {
        LinkedHashSet<String> p = new LinkedHashSet<>();
        p.add(norm(wake)); p.add(norm(wake) + " gọi cho"); p.add("gọi cho"); p.add("gọi");
        p.add("thôi"); p.add("hủy");
        for (Contact c : contacts) {
            if (c.key.isEmpty()) continue;
            p.add(c.key);
            String[] a = c.key.split(" ");
            p.add(a[0]); p.add(a[a.length - 1]);
        }
        StringBuilder b = new StringBuilder("[");
        for (String s : p) if (!s.isEmpty()) b.append('"').append(s).append("\",");
        return b.append("\"[unk]\"]").toString();
    }
}
