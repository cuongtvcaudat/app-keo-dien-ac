// Lưu mỗi cuộc họp trong một thư mục: data/hop/<id>/{hop.json, goc.docx, tai-lieu.docx, bien-ban.docx}
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

export function ghiFile(file, noiDung, mode) {
  const tam = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tam, noiDung, mode ? { mode } : undefined);
  try {
    fs.renameSync(tam, file);
  } catch (e) {
    fs.rmSync(tam, { force: true });
    throw e;
  }
}

/** Thành phần dự họp. ngoaiDs: người nghe thấy khi điểm danh, không phải do anh nhập trước. */
export function themNguoi(hop, ten, ngoaiDs = false) {
  const so = Math.max(0, ...hop.thanhPhan.map((p) => Number(p.id.slice(1)))) + 1;
  const p = { id: `P${so}`, ten, ngoaiDs, duThay: false, trangThai: 'chua_ro', ghiChu: '', danChung: [], khoa: false }; // chua_ro | co_mat | vang
  hop.thanhPhan.push(p);
  return p;
}
export const docDanhSach = (s) => String(s || '').split('\n').map((d) => d.replace(/^\s*(\d+[.)]|[-•])\s*/, '').trim().slice(0, 150)).filter(Boolean).slice(0, 300);

export class Kho extends EventEmitter {
  constructor(thuMuc) {
    super();
    this.setMaxListeners(0);
    this.goc = path.join(thuMuc, 'hop');
    fs.mkdirSync(this.goc, { recursive: true });
    this.ds = new Map();
    for (const id of fs.readdirSync(this.goc)) {
      const f = path.join(this.goc, id, 'hop.json');
      if (!fs.existsSync(f)) continue;
      try {
        const hop = JSON.parse(fs.readFileSync(f, 'utf8'));
        hop.thanhPhan ??= []; // cuộc họp tạo trước khi có phần điểm danh
        this.ds.set(id, hop);
      } catch (e) {
        console.error(`Bỏ qua cuộc họp ${id}: hop.json hỏng (${e.message})`);
      }
    }
  }

  duongDan(id, ten) { return path.join(this.goc, id, ten); }
  lay(id) { return this.ds.get(id); }
  tatCa() { return [...this.ds.values()].sort((a, b) => b.taoLuc - a.taoLuc); }

  tao({ ten, chuTri = '', soPhong = '', hinhThuc = 'zoom', thanhPhan = [], viec = [], canhBao = [] }, docx) {
    const id = crypto.randomUUID();
    const hop = {
      id, ten, chuTri, soPhong, hinhThuc /* zoom | truc_tiep */, uuidZoom: '', taoLuc: Date.now(), batDau: null, ketThuc: null,
      trangThai: 'chuan_bi', // chuan_bi | cho_zoom | dang_hop | ket_thuc
      thongBao: '', loiAI: '', loiWord: '', canhBao,
      viec, thanhPhan: [], tongTrieuTap: 0, loiThoai: [], nhap: null, daXuLy: 0, suaTu: null,
      ketLuanChung: [], tomTat: '', khoa: {}
    };
    for (const ten of thanhPhan) themNguoi(hop, ten);
    fs.mkdirSync(path.join(this.goc, id), { recursive: true });
    fs.writeFileSync(this.duongDan(id, 'goc.docx'), docx);
    this.ds.set(id, hop);
    this.luu(hop);
    return hop;
  }

  /** Câu đang nói dở (chưa chốt) được giữ riêng; khi không còn ai chốt nó nữa thì ghi thành câu thật. */
  chotNhap(hop) {
    const n = hop.nhap;
    if (!n) return;
    hop.nhap = null;
    if (!hop.loiThoai.some((c) => c.khoa === n.khoa)) this.themCau(hop, n);
    else this.luu(hop);
  }

  luu(hop) {
    ghiFile(this.duongDan(hop.id, 'hop.json'), JSON.stringify(hop));
    this.emit('doi', hop);
  }

  /** Thêm một câu, hoặc sửa câu cũ khi Zoom gửi bản nhận dạng lại (cùng khoá). */
  themCau(hop, { khoa = null, ten = '', text, t = null }) {
    text = String(text ?? '').trim();
    if (!text) return;
    const cu = khoa && hop.loiThoai.find((c) => c.khoa === khoa);
    if (cu) {
      if (cu.text === text) return;
      cu.text = text;
      // Câu đã phân tích mà bị sửa thì phải đọc lại từ câu đó.
      hop.suaTu = Math.min(hop.suaTu ?? Infinity, cu.n);
      hop.daXuLy = Math.min(hop.daXuLy, cu.n - 1);
    } else {
      hop.loiThoai.push({ n: hop.loiThoai.length + 1, khoa, ten, text, t });
    }
    this.luu(hop);
  }
}
