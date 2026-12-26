// Nhận lời thoại trực tiếp qua Zoom RTMS (giao thức V2): 1 kết nối điều khiển + 1 kết nối lời thoại.
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { chuKyRtms } from './zoom.js';

export const TIENG_VIET = 36;
const CUA_SO_NOI_LAI = { dieuKhien: 60_000, loiThoai: 30_000 };
const IM_LANG_TOI_DA = 65_000;

const chonWss = (s) => (Array.isArray(s) ? s : String(s || '').split(',')).map((u) => u.trim()).find((u) => /^wss?:\/\//.test(u));
export const laMayZoom = (u) => { try { const x = new URL(u); return x.protocol === 'wss:' && x.hostname.endsWith('.zoom.us'); } catch { return false; } };

/** Sự kiện: 'san_sang', 'cau' {khoa, ten, text, t}, 'noi_lai', 'ket_thuc' {loi} */
export class LuongZoom extends EventEmitter {
  constructor({ uuid, streamId, serverUrls, clientId, clientSecret, choPhep = laMayZoom, cho = 1000 }) {
    super();
    Object.assign(this, { uuid, streamId, clientId, clientSecret, choPhep, cho });
    this.url = { dieuKhien: chonWss(serverUrls), loiThoai: null };
    this.ws = {};
    this.lan = { dieuKhien: 0, loiThoai: 0 };
    this.matLuc = {};
    this.hen = {};
    this.imLang = {};
    this.xong = false;
  }

  batDau() { this.#noi('dieuKhien'); return this; }

  #noi(ten) {
    if (this.xong) return;
    const url = this.url[ten];
    if (!url || !this.choPhep(url)) return this.#ket(`Zoom gửi địa chỉ máy chủ không hợp lệ (${ten})`);
    const ws = new WebSocket(url, { handshakeTimeout: 15_000 });
    this.ws[ten]?.removeAllListeners();
    this.ws[ten]?.on('error', () => {});
    this.ws[ten]?.terminate();
    this.ws[ten] = ws;
    const chung = {
      protocol_version: 2, meeting_uuid: this.uuid, rtms_stream_id: this.streamId,
      signature: chuKyRtms(this.clientId, this.clientSecret, this.uuid, this.streamId)
    };
    ws.on('open', () => {
      this.#canhIm(ten);
      ws.send(JSON.stringify(ten === 'dieuKhien'
        ? { msg_type: 1, ...chung, sequence: Math.floor(Math.random() * 1e6), buffer_data: false }
        : { msg_type: 3, ...chung, media_type: 8, media_params: { transcript: { content_type: 5, src_language: TIENG_VIET, enable_lid: false } } }));
    });
    ws.on('message', (d) => {
      this.#canhIm(ten);
      let m;
      try { m = JSON.parse(d.toString('utf8')); } catch { return; }
      this.#nhan(ten, m);
    });
    ws.on('error', () => {}); // luôn kèm 'close'
    ws.on('close', () => this.#mat(ten));
  }

  #canhIm(ten) {
    clearTimeout(this.imLang[ten]);
    this.imLang[ten] = setTimeout(() => this.ws[ten]?.terminate(), IM_LANG_TOI_DA);
  }

  #mat(ten) {
    clearTimeout(this.imLang[ten]);
    if (this.xong) return;
    this.matLuc[ten] ??= Date.now();
    // Kết nối lời thoại cần kết nối điều khiển còn sống; nó được mở lại sau khi điều khiển bắt tay xong.
    if (ten === 'loiThoai' && this.ws.dieuKhien?.readyState !== WebSocket.OPEN) return;
    if (Date.now() - this.matLuc[ten] > CUA_SO_NOI_LAI[ten]) return this.#ket('Mất kết nối với Zoom, không nối lại được');
    this.emit('noi_lai');
    clearTimeout(this.hen[ten]);
    this.hen[ten] = setTimeout(() => this.#noi(ten), Math.min(10_000, this.cho * 2 ** this.lan[ten]++));
  }

  #on(ten) { this.lan[ten] = 0; delete this.matLuc[ten]; }

  #nhan(ten, m) {
    switch (m.msg_type) {
      case 2:
        if (m.status_code) return this.#ket(`Zoom từ chối kết nối (mã ${m.status_code}${m.reason ? `: ${m.reason}` : ''})`);
        this.#on('dieuKhien');
        this.url.loiThoai = chonWss(m.media_server?.server_urls?.transcript);
        if (!this.url.loiThoai) return this.#ket('Zoom không mở luồng lời thoại: kiểm tra quyền meeting:read:meeting_transcript của app');
        if (this.ws.loiThoai?.readyState !== WebSocket.OPEN) {
          clearTimeout(this.hen.loiThoai);
          this.#noi('loiThoai');
        }
        break;
      case 4:
        if (m.status_code) return this.#ket(`Zoom từ chối luồng lời thoại (mã ${m.status_code}${m.reason ? `: ${m.reason}` : ''})`);
        this.#on('loiThoai');
        this.#gui('dieuKhien', { msg_type: 7, rtms_stream_id: this.streamId });
        this.emit('san_sang');
        break;
      case 8:
        if (m.state === 4) this.#ket();
        break;
      case 9:
        if (m.state === 5) this.#ket();
        break;
      case 12:
        this.#gui(ten, { msg_type: 13, timestamp: m.timestamp });
        break;
      case 17: {
        const c = m.content && typeof m.content === 'object' ? m.content : m;
        const nguoi = c.user_id ?? c.channel_id ?? '';
        this.emit('cau', {
          khoa: c.sentence_id != null ? `${this.streamId}:${nguoi}:${c.sentence_id}` : null,
          ten: c.user_name || '', text: c.data ?? c.text ?? (typeof m.content === 'string' ? m.content : ''),
          t: c.start_time ?? c.timestamp ?? null
        });
        break;
      }
    }
  }

  #gui(ten, m) { if (this.ws[ten]?.readyState === WebSocket.OPEN) this.ws[ten].send(JSON.stringify(m)); }

  #ket(loi = null) {
    if (this.xong) return;
    this.xong = true;
    for (const t of ['dieuKhien', 'loiThoai']) {
      clearTimeout(this.hen[t]);
      clearTimeout(this.imLang[t]);
      this.ws[t]?.close();
    }
    this.emit('ket_thuc', { loi });
  }

  dong() { this.#ket(); }
}
