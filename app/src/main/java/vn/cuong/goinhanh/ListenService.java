package vn.cuong.goinhanh;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.media.*;
import android.net.Uri;
import android.os.*;
import android.speech.tts.*;
import android.telecom.TelecomManager;
import java.util.*;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;

/** Nghe micro liên tục, xử lý ngay trên máy, không gửi âm thanh đi đâu. */
public class ListenService extends Service {
    static final String STOP = "stop";
    static final int RATE = 16000;
    static final long CANCEL_MS = 2500;
    static volatile boolean running;
    static volatile String status = "Đang tắt";
    static final long ARMED_MS = 7000;
    static final int SILENT_READS = 50; // 5 giây toàn số 0: micro đang bị app khác giữ
    private static final ArrayDeque<String> LOG = new ArrayDeque<>();

    /** Nhật ký ngắn hiện trong app, chỉ nằm trong bộ nhớ, không ghi ra file. */
    static void log(String s) {
        synchronized (LOG) {
            LOG.addFirst(new java.text.SimpleDateFormat("HH:mm:ss", Locale.ROOT).format(new Date()) + "  " + s);
            while (LOG.size() > 12) LOG.removeLast();
        }
    }
    static String logText() { synchronized (LOG) { return String.join("\n", LOG); } }

    private volatile boolean alive;
    private volatile boolean speaking;
    private volatile long speakEnds;
    private boolean ttsOk;
    private TextToSpeech tts;
    private PowerManager.WakeLock wake;
    private Thread worker;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        if (i != null && STOP.equals(i.getAction())) { Prefs.setOn(this, false); stopSelf(); return START_NOT_STICKY; }
        if (alive) return START_STICKY;
        try {
            Notification n = notification();
            if (Build.VERSION.SDK_INT >= 30) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(1, n);
        } catch (RuntimeException e) {
            // Android không cho tự mở micro khi app chạy ngầm, nên chỉ nhắc người dùng chạm để bật lại.
            status = "Bị máy tắt, mở app để bật lại";
            log("Không tự bật lại được: " + e.getClass().getSimpleName());
            remind();
            stopSelf();
            return START_NOT_STICKY;
        }
        alive = running = true;
        wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "goinhanh:nghe");
        wake.acquire();
        tts = new TextToSpeech(this, s -> {
            if (s != TextToSpeech.SUCCESS) return;
            ttsOk = tts.setLanguage(new Locale("vi", "VN")) >= TextToSpeech.LANG_AVAILABLE;
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String u) {}
                @Override public void onDone(String u) { speaking = false; }
                @Override public void onError(String u) { speaking = false; }
            });
        });
        worker = new Thread(this::loop, "nghe");
        worker.start();
        getSystemService(NotificationManager.class).cancel(2);
        return START_STICKY;
    }

    @Override public void onDestroy() {
        alive = running = false;
        if (worker != null) {
            status = "Đang tắt";
            try { worker.join(1500); } catch (InterruptedException ignored) {}
        }
        if (tts != null) tts.shutdown();
        if (wake != null && wake.isHeld()) wake.release();
        super.onDestroy();
    }

    private void remind() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("nhac", "Nhắc khi app bị tắt", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent open = PendingIntent.getActivity(this, 2, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        nm.notify(2, new Notification.Builder(this, "nhac").setSmallIcon(android.R.drawable.sym_action_call)
                .setContentTitle("Gọi Nhanh bị máy tắt").setContentText("Chạm để nghe lệnh trở lại")
                .setContentIntent(open).setAutoCancel(true).build());
    }

    private Notification notification() {
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel("nghe", "Đang nghe lệnh gọi", NotificationManager.IMPORTANCE_LOW));
        int f = PendingIntent.FLAG_IMMUTABLE;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), f);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, ListenService.class).setAction(STOP), f);
        return new Notification.Builder(this, "nghe").setSmallIcon(android.R.drawable.sym_action_call)
                .setContentTitle("Gọi Nhanh đang nghe").setContentText("Nói: " + Prefs.wake(this) + ", gọi cho ...")
                .setContentIntent(open).setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "Tắt", stop).build()).build();
    }

    private void loop() {
        AudioRecord mic = null;
        try {
            status = "Đang nạp bộ nhận giọng...";
            String wakeName = Prefs.wake(this);
            List<NameMatcher.Contact> contacts = ContactStore.load(this);
            AudioManager am = getSystemService(AudioManager.class);
            try (Model model = new Model(ModelStore.dir(this).getAbsolutePath());
                 Recognizer rec = new Recognizer(model, RATE, NameMatcher.grammar(wakeName, contacts))) {
                short[] buf = new short[RATE / 10];
                NameMatcher.Contact pending = null;
                long deadline = 0, armedUntil = 0;
                int silent = 0;
                boolean paused = false;
                boolean wasSpeaking = false;
                while (alive) {
                    // Nhường micro khi đang có cuộc gọi (kể cả Zalo).
                    if (am.getMode() != AudioManager.MODE_NORMAL) {
                        pending = null; armedUntil = 0;
                        if (mic != null) { mic.release(); mic = null; rec.reset(); }
                        status = "Tạm nghỉ: đang có cuộc gọi hoặc app khác đang đàm thoại";
                        if (!paused) { paused = true; log("Tạm nghỉ (chế độ âm thanh " + am.getMode() + ")"); }
                        SystemClock.sleep(700);
                        continue;
                    }
                    if (paused) { paused = false; log("Hết cuộc gọi, nghe lại"); }
                    if (mic == null) {
                        mic = openMic();
                        if (mic == null) { status = "Micro đang bận, đang thử lại"; SystemClock.sleep(1500); continue; }
                        status = "Đang nghe (" + contacts.size() + " người)";
                        silent = 0;
                    }
                    int n = mic.read(buf, 0, buf.length);
                    if (n < 0) { log("Micro lỗi " + n + ", mở lại"); mic.release(); mic = null; SystemClock.sleep(300); continue; }
                    boolean zero = true;
                    for (int k = 0; k < n; k++) if (buf[k] != 0) { zero = false; break; }
                    silent = zero ? silent + 1 : 0;
                    if (silent >= SILENT_READS) {
                        log("Micro bị app khác giữ, đang mở lại");
                        mic.release(); mic = null; rec.reset();
                        SystemClock.sleep(1000);
                        continue;
                    }

                    // Bỏ âm thanh lúc máy đang nói để không tự nghe chính mình.
                    if (speaking && SystemClock.elapsedRealtime() < speakEnds) { wasSpeaking = true; continue; }
                    speaking = false;
                    if (wasSpeaking) {
                        wasSpeaking = false; rec.reset();
                        if (pending != null) deadline = SystemClock.elapsedRealtime() + CANCEL_MS;
                    }

                    boolean end = rec.acceptWaveForm(buf, n);
                    if (pending != null) {
                        String t = end ? new JSONObject(rec.getResult()).optString("text")
                                       : new JSONObject(rec.getPartialResult()).optString("partial");
                        if (NameMatcher.isCancel(t)) {
                            pending = null; rec.reset(); say("Đã hủy");
                        } else if (SystemClock.elapsedRealtime() >= deadline) {
                            NameMatcher.Contact c = pending;
                            pending = null; rec.reset();
                            mic.release(); mic = null;
                            call(c);
                            SystemClock.sleep(3000);
                        }
                        continue;
                    }
                    if (!end) continue;
                    String text = new JSONObject(rec.getResult()).optString("text");
                    if (!text.replace("[unk]", "").trim().isEmpty()) log("Nghe: " + text);
                    boolean armed = SystemClock.elapsedRealtime() < armedUntil;
                    NameMatcher.Result r = NameMatcher.parse(text, wakeName, contacts, armed);
                    if (!r.isCommand) {
                        if (NameMatcher.endsWithWake(text, wakeName)) {
                            armedUntil = SystemClock.elapsedRealtime() + ARMED_MS;
                            status = "Dạ, anh gọi cho ai?";
                            beep();
                        }
                        continue;
                    }
                    // Chưa rõ người thì cho nói lại "gọi cho ..." mà không cần nhắc tên gọi.
                    armedUntil = r.hits.size() == 1 ? 0 : SystemClock.elapsedRealtime() + 2 * ARMED_MS;
                    if (r.spoken.isEmpty()) say("Gọi cho ai?");
                    else if (r.hits.isEmpty()) say("Không tìm thấy " + r.spoken);
                    else if (r.hits.size() > 1) {
                        StringBuilder b = new StringBuilder("Có " + r.hits.size() + " người trùng tên: ");
                        for (int k = 0; k < Math.min(3, r.hits.size()); k++) b.append(r.hits.get(k).name).append(", ");
                        say(b + "nói lại tên đầy đủ");
                    } else if (NameMatcher.isEmergency(r.hits.get(0).number)) say("Số khẩn cấp, anh tự bấm gọi");
                    else {
                        pending = r.hits.get(0);
                        deadline = SystemClock.elapsedRealtime() + CANCEL_MS;
                        say("Đang gọi " + pending.name);
                    }
                }
            }
        } catch (Throwable e) {
            status = "Lỗi: " + e;
            log(status);
            worker = null; // giữ lại dòng báo lỗi khi dịch vụ dừng
            stopSelf();
        } finally {
            if (mic != null) mic.release();
        }
    }

    @SuppressLint("MissingPermission")
    private AudioRecord openMic() {
        int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        AudioRecord a = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE,
                AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, RATE));
        if (a.getState() != AudioRecord.STATE_INITIALIZED) { a.release(); return null; }
        a.startRecording();
        if (a.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) { a.release(); return null; }
        return a;
    }

    private void beep() {
        try {
            ToneGenerator t = new ToneGenerator(AudioManager.STREAM_MUSIC, 80);
            t.startTone(ToneGenerator.TONE_PROP_BEEP, 120);
            new Handler(Looper.getMainLooper()).postDelayed(t::release, 400);
        } catch (RuntimeException ignored) {}
    }

    private void say(String s) {
        status = s;
        log(s);
        if (!ttsOk) return;
        speakEnds = SystemClock.elapsedRealtime() + 10000; // phòng khi máy đọc bị treo
        speaking = true;
        if (tts.speak(s, TextToSpeech.QUEUE_FLUSH, null, "u") != TextToSpeech.SUCCESS) speaking = false;
    }

    private void call(NameMatcher.Contact c) {
        if (checkSelfPermission(Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
            say("Chưa cấp quyền gọi điện"); return;
        }
        Bundle b = new Bundle();
        b.putBoolean(TelecomManager.EXTRA_START_CALL_WITH_SPEAKERPHONE, Prefs.speaker(this));
        try {
            getSystemService(TelecomManager.class).placeCall(Uri.fromParts("tel", c.number, null), b);
            log("Đã ra lệnh gọi " + c.name);
        } catch (RuntimeException e) { log("Gọi lỗi: " + e.getMessage()); }
    }
}
