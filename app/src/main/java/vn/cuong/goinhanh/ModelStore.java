package vn.cuong.goinhanh;

import android.content.Context;
import java.io.*;
import java.net.*;
import java.util.zip.*;

/** Tải bộ nhận giọng tiếng Việt (khoảng 32 MB) một lần, sau đó chạy không cần mạng. */
final class ModelStore {
    static final String NAME = "vosk-model-small-vn-0.4";
    static final String URL_ZIP = "https://alphacephei.com/vosk/models/" + NAME + ".zip";

    interface Progress { void at(long mb); }

    static File dir(Context c) { return new File(c.getFilesDir(), NAME); }
    static boolean ready(Context c) { return new File(c.getFilesDir(), NAME + ".ok").exists(); }

    static void download(Context c, Progress p) throws IOException {
        File root = c.getFilesDir();
        String base = root.getCanonicalPath() + File.separator;
        HttpURLConnection h = (HttpURLConnection) new URL(URL_ZIP).openConnection();
        h.setConnectTimeout(20000); h.setReadTimeout(30000);
        if (h.getResponseCode() != 200) throw new IOException("Máy chủ trả mã " + h.getResponseCode());
        long total = 0, last = -1; int files = 0; byte[] buf = new byte[65536];
        try (ZipInputStream z = new ZipInputStream(new BufferedInputStream(h.getInputStream()))) {
            for (ZipEntry e; (e = z.getNextEntry()) != null; ) {
                File f = new File(root, e.getName());
                if (!f.getCanonicalPath().startsWith(base + NAME)) throw new IOException("File nén không hợp lệ");
                if (e.isDirectory()) { f.mkdirs(); continue; }
                f.getParentFile().mkdirs();
                try (OutputStream o = new FileOutputStream(f)) {
                    for (int n; (n = z.read(buf)) > 0; ) {
                        o.write(buf, 0, n); total += n;
                        if (total >> 20 != last) p.at(last = total >> 20);
                    }
                }
                files++;
            }
        } finally { h.disconnect(); }
        if (files == 0) throw new IOException("File tải về bị rỗng");
        new File(root, NAME + ".ok").createNewFile();
    }
}
