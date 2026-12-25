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
    static volatile String lastHeard = "";

    private volatile boolean alive;
    private volatile boolean speaking;
    private volatile long speakEnds;
    private boolean ttsOk;
    private TextToSpeech tts;
    private PowerManager.WakeLock wake;
    private Thread worker;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        if (i != null && STOP.equals(i.getAction())) { stopSelf(); return START_NOT_STICKY; }
        if (alive) return START_NOT_STICKY;
        try {
            Notification n = notification();
            if (Build.VERSION.SDK_INT >= 30) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(1, n);
        } catch (RuntimeException e) {
            status = "Không bật được: hãy mở app rồi bấm Bật";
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
        return START_NOT_STICKY;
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
                long deadline = 0;
                boolean wasSpeaking = false;
                while (alive) {
                    // Nhường micro khi đang có cuộc gọi (kể cả Zalo).
                    if (am.getMode() != AudioManager.MODE_NORMAL) {
                        pending = null;
                        if (mic != null) { mic.release(); mic = null; rec.reset(); }
                        status = "Tạm nghỉ vì đang có cuộc gọi";
                        SystemClock.sleep(700);
                        continue;
                    }
                    if (mic == null) {
                        mic = openMic();
                        if (mic == null) { status = "Micro đang bận, đang thử lại"; SystemClock.sleep(1500); continue; }
                        status = "Đang nghe (" + contacts.size() + " người)";
                    }
                    int n = mic.read(buf, 0, buf.length);
                    if (n < 0) { mic.release(); mic = null; continue; }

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
                    NameMatcher.Result r = NameMatcher.parse(text, wakeName, contacts);
                    if (!r.isCommand) continue;
                    lastHeard = text;
                    if (r.spoken.isEmpty()) say("Anh muốn gọi cho ai? Nói lại cả câu giúp em");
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
            status = "Lỗi: " + e.getMessage();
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

    private void say(String s) {
        status = s;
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
        getSystemService(TelecomManager.class).placeCall(Uri.fromParts("tel", c.number, null), b);
        status = "Đã gọi " + c.name;
    }
}
