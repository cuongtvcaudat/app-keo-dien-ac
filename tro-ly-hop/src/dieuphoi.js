// Điều phối: lời thoại vào -> phân tích theo chu kỳ -> ghi file Word và biên bản.
import fs from 'node:fs';
import { ghiFile } from './kho.js';
import { ghepKetQua, taoYeuCau } from './ai.js';
import { capNhatWord, taoBienBan, taoFileMau } from './word.js';
import { LuongZoom } from './rtms.js';
import { laySoPhong, LY_DO_TU_CHOI } from './zoom.js';

const CHO_ZOOM_MS = 90_000;

export class DieuPhoi {
  constructor({ kho, zoom, hoiAI, chuKyMs = 60_000, dauBienBan = {}, tuyChonLuong = {} }) {
    Object.assign(this, { kho, zoom, hoiAI, chuKyMs, dauBienBan, tuyChonLuong });
    this.luong = new Map(); // streamId -> { luong, hopId }
    this.viecAI = new Map(); // hopId -> Promise (chạy lần lượt trong từng cuộc họp)
    this.nghi = new Map(); // hopId -> { den, lan } sau khi AI lỗi
    this.ghiWord = new Map();
    for (const h of kho.tatCa()) {
      kho.chotNhap(h); // máy tắt đột ngột giữa câu
      if (['dang_hop', 'cho_zoom'].includes(h.trangThai)) {
        h.thongBao = 'Chương trình vừa khởi động lại. Bấm nút nghe họp để nghe tiếp.';
        h.trangThai = 'chuan_bi';
        kho.luu(h);
      }
    }
    this.dongHo = setInterval(() => this.nhip(), chuKyMs);
    this.dongHo.unref();
  }

  nhip() {
    for (const h of this.kho.tatCa()) {
      if (h.trangThai !== 'dang_hop' || h.daXuLy >= h.loiThoai.length || this.viecAI.has(h.id)) continue;
      if ((this.nghi.get(h.id)?.den ?? 0) > Date.now()) continue;
      this.phanTich(h.id, false).catch(() => {}); // lỗi đã ghi vào h.loiAI
    }
  }

  phanTich(id, tatCa) {
    const p = (this.viecAI.get(id) ?? Promise.resolve()).catch(() => {}).then(() => this.#chay(id, tatCa));
    this.viecAI.set(id, p);
    const don = () => {
      if (this.viecAI.get(id) === p) this.viecAI.delete(id);
      this.kho.emit('doi', this.kho.lay(id));
    };
    p.then(don, don);
    this.kho.emit('doi', this.kho.lay(id));
    return p;
  }

  async #chay(id, tatCa) {
    const h = this.kho.lay(id);
    const den = h.loiThoai.length;
    if (!den || (!tatCa && h.daXuLy >= den)) return;
    h.suaTu = null;
    try {
      const kq = await this.hoiAI(taoYeuCau(h, tatCa));
      const bo = ghepKetQua(h, kq, tatCa, den);
      if (bo) console.log(`Bỏ ${bo} mục AI đưa ra không có câu căn cứ`);
      h.daXuLy = Math.min(den, (h.suaTu ?? Infinity) - 1);
      h.loiAI = '';
      this.nghi.delete(id);
    } catch (e) {
      const lan = (this.nghi.get(id)?.lan ?? 0) + 1;
      this.nghi.set(id, { lan, den: Date.now() + Math.min(600_000, this.chuKyMs * 2 ** (lan - 1)) });
      h.loiAI = e.message;
      this.kho.luu(h);
      throw e;
    }
    this.kho.luu(h);
    await this.xuatWord(h);
  }

  /** Ghi lần lượt, để hai lần ghi sát nhau không đè bản cũ lên bản mới. */
  xuatWord(h) {
    const p = (this.ghiWord.get(h.id) ?? Promise.resolve()).then(async () => {
      try {
        const goc = fs.readFileSync(this.kho.duongDan(h.id, 'goc.docx'));
        const taiLieu = await capNhatWord(goc, h.viec);
        const bienBan = await taoBienBan(h, this.dauBienBan);
        ghiFile(this.kho.duongDan(h.id, 'tai-lieu.docx'), taiLieu);
        ghiFile(this.kho.duongDan(h.id, 'bien-ban.docx'), bienBan);
        h.loiWord = '';
      } catch (e) {
        h.loiWord = ['EBUSY', 'EPERM', 'EACCES'].includes(e.code)
          ? 'Chưa ghi được file Word vì file đang mở trong Word. Đóng file lại, lần cập nhật sau sẽ ghi.'
          : `Chưa ghi được file Word: ${e.message}`;
      }
      this.kho.luu(h);
    });
    this.ghiWord.set(h.id, p);
    return p;
  }

  async vaoHop(h) {
    if (!h.soPhong) throw new Error('Cuộc họp chưa có link hoặc số phòng Zoom.');
    if (this.#luongCua(h.id)) throw new Error('Trợ lý đang ở trong cuộc họp này rồi.');
    const truoc = h.trangThai;
    // Đặt trước khi gọi: tín hiệu bắt đầu của Zoom có thể tới trước khi lệnh này trả về.
    h.trangThai = 'cho_zoom';
    h.thongBao = 'Đã gửi yêu cầu. Nếu Zoom hỏi, chủ phòng bấm cho phép.';
    this.kho.luu(h);
    try {
      await this.zoom.dieuKhien(h.soPhong, 'start');
    } catch (e) {
      if (h.trangThai === 'cho_zoom') Object.assign(h, { trangThai: truoc, thongBao: e.message });
      this.kho.luu(h);
      throw e;
    }
    setTimeout(() => {
      if (h.trangThai !== 'cho_zoom') return;
      h.thongBao = 'Zoom chưa phản hồi. Kiểm tra: anh đã vào họp bằng đúng tài khoản, có tên trong lời mời, chủ phòng đã bấm cho phép.';
      this.kho.luu(h);
    }, CHO_ZOOM_MS).unref();
  }

  /** Lời thoại do trình duyệt trên máy này nghe được. */
  themTuMay(h, cau, nhap = null) {
    if (this.#luongCua(h.id)) throw new Error('Trợ lý đang nghe qua Zoom rồi.');
    if (h.trangThai !== 'dang_hop') {
      Object.assign(h, { trangThai: 'dang_hop', ngheMay: true, batDau: h.batDau ?? Date.now(), ketThuc: null, thongBao: '' });
      this.kho.luu(h);
    }
    const khoaMay = (k) => `may:${String(k).slice(0, 60)}`;
    for (const c of cau) {
      // khoa do trình duyệt đặt: gửi lại khi rớt mạng không bị ghi hai lần.
      const khoa = khoaMay(c.khoa);
      if (h.nhap?.khoa === khoa) h.nhap = null;
      else this.kho.chotNhap(h); // câu dở của lần nghe trước, không còn được chốt
      this.kho.themCau(h, { khoa, ten: String(c.ten || '').slice(0, 60), text: String(c.text || '').slice(0, 5000), t: Date.now() });
    }
    if (nhap?.khoa && String(nhap.text || '').trim()) {
      const khoa = khoaMay(nhap.khoa);
      if (h.loiThoai.some((c) => c.khoa === khoa)) return; // bản nháp tới trễ hơn câu đã chốt
      if (h.nhap && h.nhap.khoa !== khoa) this.kho.chotNhap(h);
      h.nhap = { khoa, ten: '', text: String(nhap.text).slice(0, 5000), t: Date.now() };
      this.kho.luu(h);
    }
  }

  #luongCua(hopId) { return [...this.luong.values()].find((x) => x.hopId === hopId); }

  #timHop(p) {
    const ds = this.kho.tatCa();
    const so = String(p.meeting_id ?? '');
    return ds.find((h) => h.uuidZoom && h.uuidZoom === p.meeting_uuid)
      || (so && ds.find((h) => h.soPhong === so && h.trangThai !== 'ket_thuc'))
      // Zoom không phải lúc nào cũng gửi số phòng: khi đó chỉ ghép nếu có đúng một cuộc đang chờ.
      || (!so && ds.filter((h) => h.trangThai === 'cho_zoom').length === 1 && ds.find((h) => h.trangThai === 'cho_zoom'))
      || null;
  }

  async suKienZoom(event, payload = {}) {
    const p = payload.object?.rtms_stream_id || payload.object?.meeting_id ? { ...payload, ...payload.object } : payload;
    if (event === 'meeting.rtms_started') return this.#zoomBatDau(p);
    if (event === 'meeting.rtms_stopped') this.luong.get(p.rtms_stream_id)?.luong.dong();
    if (event === 'rtms.request_status' && LY_DO_TU_CHOI[p.status]) {
      const h = this.#timHop(p);
      if (h?.trangThai === 'cho_zoom') {
        Object.assign(h, { trangThai: 'chuan_bi', thongBao: LY_DO_TU_CHOI[p.status] });
        this.kho.luu(h);
      }
    }
  }

  async #zoomBatDau(p) {
    if (!p.rtms_stream_id || this.luong.has(p.rtms_stream_id)) return; // Zoom gửi lặp
    const muc = { luong: null, hopId: null };
    this.luong.set(p.rtms_stream_id, muc);
    let h = this.#timHop(p);
    if (!h) {
      const ten = `Cuộc họp Zoom ${p.meeting_id ?? ''}`.trim();
      h = this.kho.tao({ ten, soPhong: laySoPhong(String(p.meeting_id ?? '')) }, await taoFileMau(ten));
    }
    muc.hopId = h.id;
    const l = new LuongZoom({
      uuid: p.meeting_uuid, streamId: p.rtms_stream_id, serverUrls: p.server_urls,
      clientId: this.zoom.clientId, clientSecret: this.zoom.clientSecret, ...this.tuyChonLuong
    });
    muc.luong = l;
    Object.assign(h, { uuidZoom: p.meeting_uuid, trangThai: 'dang_hop', batDau: h.batDau ?? Date.now(), ketThuc: null, thongBao: 'Đang nối vào cuộc họp...' });
    this.kho.luu(h);
    const bao = (s) => { h.thongBao = s; this.kho.luu(h); };
    l.on('san_sang', () => bao('Trợ lý đang nghe.'));
    l.on('noi_lai', () => bao('Mất kết nối, đang nối lại...'));
    l.on('cau', (c) => this.kho.themCau(h, c));
    l.on('ket_thuc', ({ loi }) => {
      this.luong.delete(p.rtms_stream_id);
      if (loi) {
        Object.assign(h, { trangThai: 'chuan_bi', thongBao: `${loi}. Bấm "Cho trợ lý vào họp" để thử lại.` });
        this.kho.luu(h);
      } else this.chotHop(h).catch(() => {});
    });
    l.batDau();
  }

  /** Kết thúc: rà lại toàn bộ lời thoại rồi lập biên bản. */
  async chotHop(h) {
    this.kho.chotNhap(h);
    Object.assign(h, { trangThai: 'ket_thuc', ketThuc: h.batDau ? h.ketThuc ?? Date.now() : null, thongBao: '' });
    this.kho.luu(h);
    if (h.loiThoai.length) await this.phanTich(h.id, true);
    else await this.xuatWord(h);
  }

  async ketThuc(h) {
    const l = this.#luongCua(h.id);
    if (!l) return this.chotHop(h);
    // Tắt luồng phía Zoom để không bị tính phí tiếp.
    let loi = '';
    if (h.soPhong && this.zoom.daDangNhap) await this.zoom.dieuKhien(h.soPhong, 'stop').catch((e) => { loi = e.message; });
    l.luong.dong(); // tự gọi chotHop
    if (loi) {
      h.thongBao = `Đã ngừng nghe, nhưng chưa tắt được trợ lý phía Zoom (${loi}). Tắt app trong cửa sổ Zoom để khỏi tính phí.`;
      this.kho.luu(h);
    }
  }
}
