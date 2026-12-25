package vn.cuong.goinhanh;

import static org.junit.Assert.*;
import java.util.*;
import org.junit.Test;

public class NameMatcherTest {
    static final List<NameMatcher.Contact> C = Arrays.asList(
            new NameMatcher.Contact("Bình Văn Phòng", "0900000001"), new NameMatcher.Contact("Mai", "0900000002"),
            new NameMatcher.Contact("Mai Cửa Hàng", "0900000003"), new NameMatcher.Contact("Sơn 2", "0900000004"),
            new NameMatcher.Contact("Sơn Miền Tây", "0900000005"), new NameMatcher.Contact("Anh Bìnhh", "0900000006"));
    static NameMatcher.Result p(String s) { return NameMatcher.parse(s, "Trợ lý ơi", C, false); }
    static String one(String s) { NameMatcher.Result r = p(s); assertEquals(s, 1, r.hits.size()); return r.hits.get(0).number; }

    @Test public void partOfName() { assertEquals("0900000001", one("trợ lý ơi gọi cho bình")); }
    @Test public void fullName() { assertEquals("0900000003", one("trợ lý ơi gọi cho mai cửa hàng")); }
    @Test public void exactWins() { assertEquals("0900000002", one("trợ lý ơi gọi mai")); }
    @Test public void noiseBefore() { assertEquals("0900000001", one("[unk] bình trợ lý ơi gọi cho bình văn phòng [unk]")); }
    @Test public void digitsIgnored() { assertEquals("0900000004", one("trợ lý ơi gọi cho sơn")); }
    @Test public void needsWake() { assertFalse(p("gọi cho bình").isCommand); }
    @Test public void needsVerb() { assertFalse(p("trợ lý ơi bình").isCommand); }
    @Test public void unknown() { assertTrue(p("trợ lý ơi gọi cho nam").hits.isEmpty()); }
    @Test public void ambiguous() {
        List<NameMatcher.Contact> d = Arrays.asList(new NameMatcher.Contact("Nam A", "1"), new NameMatcher.Contact("Nam B", "2"));
        assertEquals(2, NameMatcher.parse("trợ lý ơi gọi cho nam", "trợ lý ơi", d, false).hits.size());
    }
    @Test public void noName() { NameMatcher.Result r = p("trợ lý ơi gọi cho"); assertTrue(r.isCommand); assertTrue(r.hits.isEmpty()); assertEquals("", r.spoken); }
    @Test public void cancel() { assertTrue(NameMatcher.isCancel("thôi")); assertFalse(NameMatcher.isCancel("bình")); }
    @Test public void emergency() { assertTrue(NameMatcher.isEmergency("113")); assertFalse(NameMatcher.isEmergency("0900000113")); }
    @Test public void decomposed() { assertEquals("0900000001", one(java.text.Normalizer.normalize("trợ lý ơi gọi cho bình văn phòng", java.text.Normalizer.Form.NFD))); }
    @Test public void pauseAfterWake() {
        assertTrue(NameMatcher.endsWithWake("trợ lý ơi", "trợ lý ơi"));
        assertFalse(p("trợ lý ơi").isCommand);
        assertEquals(1, NameMatcher.parse("gọi cho bình", "trợ lý ơi", C, true).hits.size());
    }
    @Test public void oneWakeWordMissed() { assertEquals("0900000001", one("trợ lý gọi cho bình")); }
    @Test public void twoMissed() { assertFalse(p("ơi gọi cho bình").isCommand); }
    @Test public void shortWakeStrict() { assertFalse(NameMatcher.parse("mận gọi cho bình", "mận ơi", C, false).isCommand); }
    @Test public void wakeFarBefore() { assertFalse(p("trợ lý ơi bình mai sơn nam gọi cho bình").isCommand); }
}
