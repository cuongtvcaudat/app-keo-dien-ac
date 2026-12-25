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

    /** armed = vừa nghe tên gọi ở câu trước, nên câu này chỉ cần "gọi cho ...". */
    public static Result parse(String heard, String wake, List<Contact> contacts, boolean armed) {
        Result no = new Result(false, "", Collections.emptyList());
        List<String> t = words(heard), w = words(wake);
        int g = t.lastIndexOf("gọi");
        if (g < 0 || w.isEmpty()) return no;
        if (!armed && !endsWith(t.subList(0, g), w)) return no;
        int from = g + 1;
        if (from < t.size() && t.get(from).equals("cho")) from++;
        String who = String.join(" ", t.subList(from, t.size()));
        return new Result(true, who, find(who, contacts));
    }

    /** Câu vừa nghe kết thúc bằng tên gọi, tức là người nói đang ngắt hơi trước khi ra lệnh. */
    public static boolean endsWithWake(String heard, String wake) {
        List<String> w = words(wake);
        return !w.isEmpty() && endsWith(words(heard), w);
    }

    private static List<String> words(String s) {
        String n = norm(s.replace("[unk]", " "));
        return n.isEmpty() ? Collections.emptyList() : Arrays.asList(n.split(" "));
    }

    /** Tên gọi nằm ở cuối đoạn; tên từ 3 tiếng trở lên được phép nghe sót một tiếng. */
    private static boolean endsWith(List<String> t, List<String> w) {
        List<String> tail = t.subList(Math.max(0, t.size() - w.size() - 1), t.size());
        int need = w.size() >= 3 ? w.size() - 1 : w.size();
        int[][] d = new int[tail.size() + 1][w.size() + 1];
        for (int a = 1; a <= tail.size(); a++) for (int b = 1; b <= w.size(); b++)
            d[a][b] = tail.get(a - 1).equals(w.get(b - 1)) ? d[a - 1][b - 1] + 1 : Math.max(d[a - 1][b], d[a][b - 1]);
        return d[tail.size()][w.size()] >= need;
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
