// Đăng nhập Zoom (OAuth), kiểm chữ ký webhook, bật/tắt trợ lý trong cuộc họp.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { ghiFile } from './kho.js';

const bang = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const hmac = (khoa, chu) => crypto.createHmac('sha256', khoa).update(chu).digest('hex');

export function kiemChuKy(bi_mat, headers, raw, bayGio = Date.now()) {
  const ts = headers['x-zm-request-timestamp'];
  const ck = headers['x-zm-signature'];
  if (!bi_mat || !ts || !ck || !(Math.abs(bayGio / 1000 - Number(ts)) <= 300)) return false;
  return bang(ck, `v0=${hmac(bi_mat, `v0:${ts}:${raw}`)}`);
}
export const traLoiXacMinh = (bi_mat, plainToken) => ({ plainToken, encryptedToken: hmac(bi_mat, plainToken) });
export const chuKyRtms = (cid, secret, uuid, stream) => hmac(secret, `${cid},${uuid},${stream}`);

/** Lấy số phòng từ link mời hoặc từ dãy số "123 4567 8901". */
export function laySoPhong(s = '') {
  const m = /\/(?:j|s|w)\/(\d{9,11})(?!\d)/.exec(s) || /\/wc\/(?:join\/)?(\d{9,11})(?!\d)/.exec(s);
  if (m) return m[1];
  const so = s.replace(/[\s-]/g, '');
  return /^\d{9,11}$/.test(so) ? so : '';
}

const LOI = {
  3000: 'Cuộc họp chưa bắt đầu. Đợi chủ phòng mở họp rồi bấm lại.',
  4927: 'Cuộc họp chưa bắt đầu. Đợi chủ phòng mở họp rồi bấm lại.',
  2310: 'Zoom từ chối: thường do tài khoản Zoom miễn phí, hoặc chưa mua RTMS.',
  2312: 'Tài khoản Zoom của anh chưa có mặt trong cuộc họp. Vào họp bằng đúng tài khoản đã kết nối rồi bấm lại.',
  2308: 'Zoom chỉ cho chủ phòng hoặc chủ phòng thay thế bật trợ lý ở cuộc họp này.',
  2309: 'Zoom chỉ cho chủ phòng hoặc chủ phòng thay thế bật trợ lý ở cuộc họp này.',
  13262: 'App chưa được quản trị viên Zoom cho phép lấy nội dung họp.',
  13267: 'Mục "Share realtime meeting content with apps" đang tắt trong cài đặt Zoom.',
  13273: 'Cuộc họp này không hỗ trợ RTMS.'
};
export const LY_DO_TU_CHOI = {
  1: 'Yêu cầu bị từ chối theo chính sách của Zoom hoặc chủ phòng.',
  2: 'Tài khoản Zoom đã kết nối chưa có mặt trong cuộc họp.',
  3: 'Chủ phòng đã từ chối trợ lý.',
  4: 'Gói RTMS hết hạn hoặc chưa bật.',
  5: 'Tài khoản Zoom chưa đặt số luồng RTMS đồng thời.',
  6: 'Máy chủ Zoom lỗi, bấm "Cho trợ lý vào họp" lại.'
};

export class Zoom {
  constructor({ clientId, clientSecret, secretToken, publicUrl, fileToken, oauth = 'https://zoom.us/oauth', api = 'https://api.zoom.us/v2' }) {
    Object.assign(this, { clientId, clientSecret, secretToken, fileToken, oauth, api });
    this.publicUrl = (publicUrl || '').replace(/\/$/, '');
    this.state = new Map();
    this.dangLamMoi = null;
    this.token = fs.existsSync(fileToken) ? JSON.parse(fs.readFileSync(fileToken, 'utf8')) : null;
  }
  get daCauHinh() { return Boolean(this.clientId && this.clientSecret && this.secretToken && this.publicUrl); }
  get daDangNhap() { return Boolean(this.token); }
  get redirect() { return `${this.publicUrl}/zoom/callback`; }

  linkDangNhap() {
    const s = crypto.randomBytes(24).toString('base64url');
    this.state.set(s, Date.now() + 600_000);
    return `${this.oauth}/authorize?${new URLSearchParams({ response_type: 'code', client_id: this.clientId, redirect_uri: this.redirect, state: s })}`;
  }

  async #layToken(thamSo) {
    const r = await fetch(`${this.oauth}/token`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(thamSo),
      signal: AbortSignal.timeout(20_000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      if (thamSo.grant_type === 'refresh_token' && [400, 401].includes(r.status)) {
        this.token = null;
        fs.rmSync(this.fileToken, { force: true });
        throw new Error('Phiên Zoom đã hết hạn. Bấm "Kết nối Zoom" để đăng nhập lại.');
      }
      throw new Error(`Không đăng nhập được Zoom: ${j.reason || j.error || r.status}`);
    }
    this.token = { access: j.access_token, refresh: j.refresh_token, het: Date.now() + (j.expires_in - 60) * 1000 };
    ghiFile(this.fileToken, JSON.stringify(this.token), 0o600);
  }

  async nhanCallback(code, state) {
    const han = this.state.get(state);
    this.state.delete(state);
    if (!code || !han || han < Date.now()) throw new Error('Link đăng nhập đã hết hạn. Mở lại bảng điều khiển và bấm "Kết nối Zoom".');
    await this.#layToken({ grant_type: 'authorization_code', code, redirect_uri: this.redirect });
  }

  async #access() {
    if (!this.token) throw new Error('Chưa kết nối tài khoản Zoom.');
    if (Date.now() >= this.token.het) {
      // Refresh token chỉ dùng một lần, nên các lời gọi cùng lúc phải chung một lượt làm mới.
      this.dangLamMoi ??= this.#layToken({ grant_type: 'refresh_token', refresh_token: this.token.refresh }).finally(() => { this.dangLamMoi = null; });
      await this.dangLamMoi;
    }
    return this.token.access;
  }

  async dieuKhien(soPhong, action) {
    const r = await fetch(`${this.api}/live_meetings/${soPhong}/rtms_app/status`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${await this.#access()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ action, settings: { client_id: this.clientId } }),
      signal: AbortSignal.timeout(20_000)
    });
    if (r.ok) return;
    const j = await r.json().catch(() => ({}));
    if (r.status === 404 && !LOI[j.code]) throw new Error('Không thấy cuộc họp đang mở với số phòng này.');
    throw new Error(LOI[j.code] || `Zoom báo lỗi ${j.code || r.status}: ${j.message || ''}`);
  }
}
