import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { docDanhSach, Kho, themNguoi } from './kho.js';
import { docLoiThoai } from './loithoai.js';
import { boDau, demThanhPhan, docDauViec, taoFileMau, TRUONG } from './word.js';
import { goiClaude } from './ai.js';
import { kiemChuKy, laySoPhong, traLoiXacMinh, Zoom } from './zoom.js';
import { DieuPhoi } from './dieuphoi.js';

const GOC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Hai ứng dụng tách riêng: `rieng` chỉ cho máy này, `congKhai` chỉ nhận tín hiệu Zoom. */
export function taoUngDung({ kho, zoom, dp, congRieng }) {
  const boc = (f) => (req, res) => f(req, res).catch((e) => { if (!res.headersSent) res.status(400).json({ loi: e.message }); });

  // ----- Cổng công khai -----
  const congKhai = express();
  congKhai.disable('x-powered-by');
  congKhai.post('/zoom/webhook', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    if (!kiemChuKy(zoom.secretToken, req.headers, raw)) return res.sendStatus(401);
    let b;
    try { b = JSON.parse(raw); } catch { return res.sendStatus(400); }
    if (b.event === 'endpoint.url_validation') return res.json(traLoiXacMinh(zoom.secretToken, String(b.payload?.plainToken)));
    res.sendStatus(200); // trả lời ngay, chậm là Zoom gửi lặp
    dp.suKienZoom(b.event, b.payload).catch((e) => console.error('Lỗi xử lý tín hiệu Zoom:', e));
  });
  congKhai.get('/zoom/callback', (req, res) => {
    zoom.nhanCallback(String(req.query.code || ''), String(req.query.state || ''))
      .then(() => res.type('text').send('Đã kết nối Zoom. Anh đóng trang này và quay lại bảng điều khiển.'))
      .catch((e) => res.status(400).type('text').send(e.message));
  });

  // ----- Bảng điều khiển -----
  const rieng = express();
  rieng.disable('x-powered-by');
  rieng.use((req, res, next) => {
    // Chặn trang web lạ điều khiển bảng này qua trình duyệt của anh.
    if (![`localhost:${congRieng()}`, `127.0.0.1:${congRieng()}`].includes(req.headers.host)) return res.sendStatus(403);
    if (req.method !== 'GET' && req.headers['x-tro-ly'] !== '1') return res.sendStatus(403);
    res.set({ 'cache-control': 'no-store', 'x-frame-options': 'DENY' });
    next();
  });
  rieng.use(express.json({ limit: '30mb' }));
  rieng.use(express.static(path.join(GOC, 'public')));

  const xem = (h) => ({ ...h, demDuHop: demThanhPhan(h.thanhPhan, h.tongTrieuTap), dangPhanTich: dp.viecAI.has(h.id), coBienBan: fs.existsSync(kho.duongDan(h.id, 'bien-ban.docx')) });
  rieng.param('id', (req, res, next, id) => {
    req.hop = kho.lay(id);
    if (req.hop) next();
    else res.status(404).json({ loi: 'Không thấy cuộc họp' });
  });

  rieng.get('/api/he-thong', (req, res) => res.json({ cauHinhZoom: zoom.daCauHinh, dangNhapZoom: zoom.daDangNhap }));
  rieng.get('/zoom/dang-nhap', (req, res) => (zoom.daCauHinh ? res.redirect(zoom.linkDangNhap()) : res.status(400).type('text').send('Chưa điền cấu hình Zoom trong file .env')));
  rieng.get('/api/file-mau.docx', boc(async (req, res) => res.attachment('mau-dau-viec.docx').send(await taoFileMau('(Tên cuộc họp)', ['Ví dụ: Thi công trạm A', 'Ví dụ: Nghiệm thu trạm B']))));

  rieng.get('/api/hop', (req, res) => res.json(kho.tatCa().map(({ id, ten, trangThai, taoLuc }) => ({ id, ten, trangThai, taoLuc }))));
  rieng.post('/api/hop', boc(async (req, res) => {
    const { ten, chuTri, link, dsViec, docx, hinhThuc, thanhPhan } = req.body;
    if (!ten?.trim()) throw new Error('Chưa nhập tên cuộc họp');
    const soPhong = laySoPhong(link || '');
    if (link?.trim() && !soPhong) throw new Error('Không đọc được số phòng từ link Zoom. Link đúng có dạng https://zoom.us/j/1234567890');
    const file = docx ? Buffer.from(docx, 'base64') : await taoFileMau(ten.trim(), String(dsViec || '').split('\n').map((s) => s.trim()).filter(Boolean));
    const { viec, canhBao } = await docDauViec(file);
    const h = kho.tao({ ten: ten.trim(), chuTri: chuTri?.trim(), soPhong, hinhThuc: hinhThuc === 'truc_tiep' ? 'truc_tiep' : 'zoom', thanhPhan: docDanhSach(thanhPhan), viec, canhBao }, file);
    await dp.xuatWord(h);
    res.json(xem(h));
  }));
  rieng.get('/api/hop/:id', (req, res) => res.json(xem(req.hop)));
  rieng.get('/api/hop/:id/su-kien', (req, res) => {
    res.set({ 'content-type': 'text/event-stream', connection: 'keep-alive' });
    let hen = null;
    const gui = () => { hen = null; res.write(`data: ${JSON.stringify(xem(req.hop))}\n\n`); };
    const nghe = (h) => { if (h?.id === req.hop.id) hen ??= setTimeout(gui, 300); };
    kho.on('doi', nghe);
    gui();
    req.on('close', () => { clearTimeout(hen); kho.off('doi', nghe); });
  });

  rieng.post('/api/hop/:id/vao-hop', boc(async (req, res) => { await dp.vaoHop(req.hop); res.json({}); }));
  rieng.post('/api/hop/:id/ket-thuc', boc(async (req, res) => {
    dp.ketThuc(req.hop).catch(() => {}); // lỗi AI hiện trên trang
    res.json({});
  }));
  rieng.post('/api/hop/:id/nghe', boc(async (req, res) => {
    dp.themTuMay(req.hop, Array.isArray(req.body.cau) ? req.body.cau.slice(0, 500) : [], req.body.nhap);
    res.json({});
  }));
  rieng.post('/api/hop/:id/loi-thoai', boc(async (req, res) => {
    const ds = docLoiThoai(String(req.body.noiDung || ''));
    if (!ds.length) throw new Error('Không đọc được câu nào');
    const h = req.hop;
    if (req.body.thayThe) {
      if (h.trangThai === 'dang_hop') throw new Error('Kết thúc cuộc họp trước rồi mới thay lời thoại');
      if (dp.viecAI.has(h.id)) throw new Error('Claude Code đang đọc lời thoại, đợi xong rồi thay');
      // Số thứ tự câu đổi hết nên các căn cứ cũ không còn đúng.
      Object.assign(h, { loiThoai: [], daXuLy: 0, suaTu: null });
      for (const v of [...h.viec, ...h.ketLuanChung, ...h.thanhPhan]) v.danChung = [];
    }
    for (const c of ds) h.loiThoai.push({ n: h.loiThoai.length + 1, khoa: null, t: null, ...c });
    kho.luu(h);
    dp.phanTich(h.id, true).catch(() => {});
    res.json({ soCau: ds.length });
  }));
  rieng.post('/api/hop/:id/phan-tich', boc(async (req, res) => {
    if (!req.hop.loiThoai.length) throw new Error('Chưa có lời thoại để phân tích');
    dp.phanTich(req.hop.id, true).catch(() => {});
    res.json({});
  }));

  rieng.patch('/api/hop/:id', boc(async (req, res) => {
    const h = req.hop;
    if (['zoom', 'truc_tiep'].includes(req.body.hinhThuc)) h.hinhThuc = req.body.hinhThuc;
    const tong = req.body.tongTrieuTap;
    if (Number.isInteger(tong) && tong >= 0 && tong < 10_000) { h.tongTrieuTap = tong; h.khoa.tongTrieuTap = true; }
    if (typeof req.body.tomTat === 'string') { h.tomTat = req.body.tomTat.trim(); h.khoa.tomTat = true; }
    if (typeof req.body.ketLuanChung === 'string') {
      h.ketLuanChung = req.body.ketLuanChung.split('\n').map((s) => s.trim()).filter(Boolean)
        .map((noiDung) => ({ noiDung, danChung: h.ketLuanChung.find((k) => k.noiDung === noiDung)?.danChung ?? [] }));
      h.khoa.ketLuanChung = true;
    }
    await dp.xuatWord(h);
    res.json(xem(h));
  }));
  rieng.post('/api/hop/:id/thanh-phan', boc(async (req, res) => {
    const ds = docDanhSach(req.body.ten);
    if (!ds.length) throw new Error('Chưa nhập tên người dự họp');
    // Đang điểm danh theo lời thì người thêm tay vào chung danh sách đó, không biến nó thành danh sách triệu tập.
    const conLai = req.hop.thanhPhan.filter((p) => !p.xoa);
    const theoLoi = conLai.length > 0 && conLai.every((p) => p.ngoaiDs);
    for (const ten of ds) {
      const p = req.hop.thanhPhan.find((x) => boDau(x.ten) === boDau(ten)) || themNguoi(req.hop, ten);
      Object.assign(p, { xoa: false, ngoaiDs: theoLoi, tay: true });
    }
    await dp.xuatWord(req.hop);
    res.json(xem(req.hop));
  }));
  rieng.patch('/api/hop/:id/thanh-phan/:pid', boc(async (req, res) => {
    const p = req.hop.thanhPhan.find((x) => x.id === req.params.pid);
    if (!p) throw new Error('Không thấy người này');
    if (['chua_ro', 'co_mat', 'vang'].includes(req.body.trangThai)) { p.trangThai = req.body.trangThai; p.khoa = true; }
    if (typeof req.body.ghiChu === 'string') { p.ghiChu = req.body.ghiChu.trim().slice(0, 300); p.khoa = true; }
    if (req.body.xoa === true) p.xoa = true;
    await dp.xuatWord(req.hop);
    res.json(xem(req.hop));
  }));
  rieng.patch('/api/hop/:id/viec/:vid', boc(async (req, res) => {
    const v = req.hop.viec.find((x) => x.id === req.params.vid);
    if (!v) throw new Error('Không thấy đầu việc');
    for (const k of TRUONG) if (typeof req.body[k] === 'string') { v[k] = req.body[k].trim(); v.khoa[k] = true; }
    if (['chua_ban', 'dang_ban', 'da_chot'].includes(req.body.trangThai)) { v.trangThai = req.body.trangThai; v.khoa.trangThai = true; }
    if (req.body.xoa === true && !v.viTri) v.xoa = true;
    await dp.xuatWord(req.hop);
    res.json(xem(req.hop));
  }));

  const tenFile = { 'tai-lieu': 'Danh sach dau viec', 'bien-ban': 'Bien ban hop' };
  rieng.get('/api/hop/:id/:loai(tai-lieu|bien-ban).docx', (req, res) => {
    const f = kho.duongDan(req.hop.id, `${req.params.loai}.docx`);
    if (!fs.existsSync(f)) return res.status(404).json({ loi: 'File chưa được tạo' });
    res.download(f, `${tenFile[req.params.loai]} - ${boDau(req.hop.ten).replace(/[^a-z0-9 ._-]/g, ' ').slice(0, 80).trim()}.docx`, { dotfiles: 'allow' });
  });

  rieng.use((e, req, res, next) => (res.headersSent ? next(e) : res.status(e.status || 500).json({ loi: e.type === 'entity.too.large' ? 'File quá lớn (tối đa khoảng 20 MB)' : e.message })));
  return { rieng, congKhai };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const e = process.env;
  const thuMuc = path.join(GOC, 'data');
  const kho = new Kho(thuMuc);
  const zoom = new Zoom({
    clientId: e.ZOOM_CLIENT_ID, clientSecret: e.ZOOM_CLIENT_SECRET, secretToken: e.ZOOM_SECRET_TOKEN,
    publicUrl: e.PUBLIC_URL, fileToken: path.join(thuMuc, 'zoom-token.json')
  });
  const dp = new DieuPhoi({
    kho, zoom,
    hoiAI: (yc) => goiClaude(yc, { bin: e.CLAUDE_BIN || 'claude', model: e.CLAUDE_MODEL || 'sonnet' }),
    chuKyMs: Math.max(20, Number(e.CHU_KY_GIAY) || 60) * 1000,
    dauBienBan: { donVi: e.DON_VI, donViCapTren: e.DON_VI_CAP_TREN }
  });
  const congRieng = Number(e.PORT) || 3000;
  const congCong = Number(e.PUBLIC_PORT) || 3001;
  const { rieng, congKhai } = taoUngDung({ kho, zoom, dp, congRieng: () => congRieng });
  rieng.listen(congRieng, '127.0.0.1', () => console.log(`Bảng điều khiển: http://localhost:${congRieng}`));
  if (zoom.daCauHinh) congKhai.listen(congCong, '127.0.0.1', () => console.log(`Cổng nhận tín hiệu Zoom: ${congCong} (đưa ra internet qua ${zoom.publicUrl})`));
  else console.log('Chưa cấu hình Zoom: dùng được chế độ dán lời thoại hoặc tải file .vtt');
}
