// Nghe họp ngay trên máy: lấy tiếng máy tính (và micro), đưa vào bộ nhận giọng nói miễn phí của Chrome.
/* exported BoNghe */
const NGUON = { zoom: 'Người trong Zoom', mic: 'Micro máy này' };

class BoNghe {
  /** goiCau(text, ten): nhận câu hoàn chỉnh. bao({chuTam, muc, loi, canhBao, dung}): cập nhật màn hình. */
  constructor({ goiCau, bao }) { Object.assign(this, { goiCau, bao, chay: false, nl: { zoom: 0, mic: 0 }, tam: '', lanLoi: 0 }); }

  static kiemTra() {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!R) return 'Trình duyệt này không nhận được giọng nói. Mở trang bằng Google Chrome trên máy tính.';
    // Bản cũ bỏ qua tham số và âm thầm nghe micro thay vì nghe Zoom, nên phải chặn trước.
    const m = /Chrome\/(\d+)/.exec(navigator.userAgent);
    if (!m || Number(m[1]) < 135 || /Edg\/|OPR\//.test(navigator.userAgent)) return 'Cần Google Chrome bản 135 trở lên trên máy tính. Vào menu Trợ giúp > Giới thiệu về Chrome để cập nhật.';
    return '';
  }

  async batDau({ zoom, mic }) {
    const loi = BoNghe.kiemTra();
    if (loi) throw new Error(loi);
    this.luong = [];
    this.am = new AudioContext();
    try {
      const dich = this.am.createMediaStreamDestination();
      this.do = {};
      if (zoom) {
        const s = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: 1, displaySurface: 'monitor' }, systemAudio: 'include', monitorTypeSurfaces: 'include', selfBrowserSurface: 'exclude',
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false }
        }).catch((e) => { throw new Error(e.name === 'NotAllowedError' ? 'Anh chưa chọn màn hình để chia sẻ. Bấm lại, chọn "Toàn bộ màn hình" (Entire screen) và bật "Chia sẻ cả âm thanh hệ thống" (Also share system audio).' : `Không lấy được tiếng máy tính: ${e.message}`); });
        this.luong.push(s);
        const t = s.getAudioTracks()[0];
        if (!t) throw new Error('Chưa có âm thanh. Bấm lại, chọn "Toàn bộ màn hình" (Entire screen) và nhớ bật công tắc "Chia sẻ cả âm thanh hệ thống" (Also share system audio) ở góc dưới.');
        t.onended = () => this.dung('Đã ngừng chia sẻ âm thanh nên trợ lý không nghe được nữa. Bấm "Nghe họp trên máy này" để nghe tiếp.');
        this.#noi('zoom', s, dich);
      }
      if (mic) {
        try {
          const s = await navigator.mediaDevices.getUserMedia({ audio: zoom ? { echoCancellation: true, noiseSuppression: true } : { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
          this.luong.push(s);
          this.#noi('mic', s, dich);
          // Họp trực tiếp chỉ có micro: rút micro ra là mất hết lời, phải báo ngay.
          if (!zoom) s.getAudioTracks()[0].onended = () => this.dung('Micro bị ngắt nên trợ lý không nghe được nữa. Kiểm tra micro rồi bấm "Nghe họp trên máy này" để nghe tiếp.');
        } catch (e) {
          if (!zoom) throw new Error('Không mở được micro. Cho phép micro ở biểu tượng cạnh thanh địa chỉ rồi bấm lại.');
          this.bao({ canhBao: 'Không mở được micro: trợ lý nghe được người trong Zoom, nhưng không nghe được giọng của anh.' });
        }
      }
      await this.am.resume();
      this.track = dich.stream.getAudioTracks()[0];
    } catch (e) { this.#don(); throw e; }
    this.chay = true;
    this.coTieng = 0;
    this.im = Object.fromEntries(Object.keys(this.do).map((k) => [k, { tu: Date.now(), daCo: false }]));
    this.dangBaoIm = '';
    this.dongHo = setInterval(() => this.#do(), 250);
    this.#nhanDang();
  }

  #noi(ten, luong, dich) {
    const a = this.am.createAnalyser();
    a.fftSize = 16384;
    this.am.createMediaStreamSource(luong).connect(a);
    a.connect(dich);
    this.do[ten] = { a, b: new Float32Array(a.fftSize) };
  }

  /** Loa hoặc micro bị tắt trong Windows thì tín hiệu bằng 0 tuyệt đối: báo ngay từ đầu buổi thay vì để mất cả cuộc họp. */
  #kiemIm(muc) {
    const luc = Date.now();
    for (const [k, i] of Object.entries(this.im)) if (muc[k] > (k === 'mic' ? 1e-5 : 5e-4) || (k === 'mic' && this.micTat)) { i.tu = luc; i.daCo = true; }
    // Zoom im hẳn khi không ai nói là bình thường, nên chỉ báo khi chưa từng có tiếng.
    const { zoom, mic } = this.im;
    let b = '';
    if (zoom && !zoom.daCo && luc - zoom.tu > 20_000) b = 'Chưa nghe thấy tiếng từ máy tính. Kiểm tra loa Windows có đang tắt tiếng không (biểu tượng loa góc phải dưới) và trong Zoom đã có người nói chưa.';
    // Khi họp Zoom, bộ lọc ồn làm micro im hẳn lúc anh không nói, nên cũng chỉ báo khi chưa từng có tín hiệu.
    else if (mic && luc - mic.tu > (zoom ? 60_000 : 20_000) && !(zoom && mic.daCo)) b = 'Micro không có tín hiệu. Kiểm tra micro có bị tắt hoặc bị rút ra không.';
    if (b !== this.dangBaoIm) { this.dangBaoIm = b; this.bao({ canhBao: b }); }
  }

  tatMic(tat) { this.micTat = tat; this.#batTatMic(tat); }
  #batTatMic(tat) { this.luong?.forEach((s) => { if (!s.getVideoTracks().length) s.getAudioTracks().forEach((t) => { t.enabled = !tat; }); }); }

  #do() {
    const muc = {};
    for (const [k, { a, b }] of Object.entries(this.do)) {
      a.getFloatTimeDomainData(b);
      let s = 0;
      for (const x of b) s += x * x;
      muc[k] = Math.sqrt(s / b.length);
      this.nl[k] += muc[k] ** 2;
    }
    if (Math.max(...Object.values(muc)) > 0.01) this.coTieng++;
    this.bao({ muc });
    this.#kiemIm(muc);
    // Có tiếng nói khoảng 40 giây mà không ra chữ nào: bộ nhận dạng bị kẹt, khởi động lại.
    if (this.coTieng > 160) { this.coTieng = 0; this.r?.abort(); this.bao({ canhBao: 'Có tiếng nhưng chưa ra chữ, đang khởi động lại bộ nhận giọng nói.' }); }
  }

  /** Bên nào to hơn hẳn thì ghi bên đó; không rõ thì để trống, không đoán. */
  #nguon() {
    const { zoom, mic } = this.nl;
    this.nl = { zoom: 0, mic: 0 };
    if (!this.do.zoom) return '';
    if (!this.do.mic || zoom > mic * 4) return NGUON.zoom;
    return mic > zoom * 4 ? NGUON.mic : '';
  }

  #cau(t) { const s = t.trim(); if (s) this.goiCau(s, this.#nguon()); }

  #nhanDang() {
    if (!this.chay) return;
    const r = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
    this.r = r;
    Object.assign(r, { lang: 'vi-VN', continuous: true, interimResults: true });
    const luc = Date.now();
    r.onresult = (e) => {
      this.coTieng = 0;
      this.lanLoi = 0;
      let tam = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) this.#cau(e.results[i][0].transcript);
        else tam += e.results[i][0].transcript;
      }
      this.tam = tam;
      this.bao({ chuTam: tam, canhBao: this.dangBaoIm });
    };
    r.onerror = (e) => {
      if (['not-allowed', 'service-not-allowed'].includes(e.error)) this.loi = 'Chrome chưa cho phép nhận giọng nói. Cho phép micro ở biểu tượng cạnh thanh địa chỉ rồi bấm lại.';
      else if (e.error === 'language-not-supported') this.loi = 'Chrome trên máy này không hỗ trợ nhận giọng nói tiếng Việt.';
      else if (e.error === 'network') { this.lanLoi++; this.bao({ canhBao: 'Không tới được dịch vụ nhận giọng nói của Google, đang thử lại. Kiểm tra mạng hoặc tường lửa cơ quan.' }); }
    };
    r.onend = () => {
      if (this.r !== r) return;
      // Phiên kết thúc giữa câu: giữ lại phần đã nghe thay vì bỏ mất.
      this.#cau(this.tam);
      this.tam = '';
      if (this.xongDung) return this.xongDung();
      if (this.loi) { const l = this.loi; this.loi = ''; return this.dung(l); }
      if (!this.chay) return;
      // Chrome tự ngắt sau một lúc; mở lại ngay để khỏi mất lời, chỉ giãn ra khi lỗi liên tiếp.
      if (Date.now() - luc > 1000 && !this.lanLoi) this.#nhanDang();
      else setTimeout(() => this.#nhanDang(), Math.min(10_000, 500 * 2 ** this.lanLoi));
    };
    try { r.start(this.track); } catch (e) { this.dung(`Không bật được bộ nhận giọng nói: ${e.message}`); }
  }

  /** Dừng theo ý người dùng: đợi bộ nhận dạng trả nốt mấy giây cuối, thường là câu chốt của chủ trì. */
  dungEm() {
    if (!this.chay) return Promise.resolve();
    return (this.dangDung ??= (async () => {
      const r = this.r;
      if (r) {
        const xong = new Promise((ok) => { this.xongDung = ok; });
        this.bao({ canhBao: 'Đang ghi nốt câu cuối...' });
        try { r.stop(); } catch { this.xongDung(); }
        await Promise.race([xong, new Promise((ok) => setTimeout(ok, 5000))]);
      }
      this.dung();
    })());
  }

  dung(loi = '') {
    if (!this.chay) return;
    this.chay = false;
    this.#cau(this.tam);
    this.tam = '';
    const r = this.r;
    this.r = null;
    if (r) { r.onresult = null; r.abort(); } // câu đang dở đã được giữ ở trên
    this.#don();
    this.bao({ dung: true, loi, chuTam: '' });
  }

  #don() {
    clearInterval(this.dongHo);
    this.luong?.forEach((s) => s.getTracks().forEach((t) => { t.onended = null; t.stop(); }));
    this.am?.close();
  }
}
