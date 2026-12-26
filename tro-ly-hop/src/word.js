// Đọc bảng đầu việc trong file Word, cập nhật tại chỗ (giữ định dạng gốc), và lập biên bản.
import JSZip from 'jszip';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import {
  AlignmentType, BorderStyle, Document, Packer, PageOrientation, Paragraph, Table, TableCell, TableRow, TextRun, WidthType
} from 'docx';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const TRUONG = ['phuTrach', 'han', 'tienDo', 'ketLuan'];
const TEN_COT = { phuTrach: 'Người phụ trách', han: 'Thời hạn', tienDo: 'Tiến độ', ketLuan: 'Kết luận' };

export const boDau = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();

// Thứ tự quan trọng: "Nội dung kết luận" phải ra ketLuan, "Người thực hiện công việc" phải ra phuTrach.
const MAU_COT = [
  ['stt', /^(stt|tt|so tt|so thu tu)\.?$/],
  ['ketLuan', /ket luan|chi dao|ghi chu/],
  ['phuTrach', /phu trach|nguoi thuc hien|don vi thuc hien|chu tri|dau moi/],
  ['tienDo', /tien do|trang thai|tinh trang|ket qua/],
  ['han', /\bhan\b|thoi gian|deadline|ngay hoan thanh/],
  ['noiDung', /noi dung|dau viec|cong viec|hang muc|nhiem vu/]
];

const con = (nut, ten) => Array.from(nut.childNodes).filter((c) => c.namespaceURI === W && c.localName === ten);

function chuTrong(nut) {
  return con(nut, 'p').map((p) => {
    let s = '';
    const duyet = (x) => {
      for (const c of Array.from(x.childNodes)) {
        if (c.namespaceURI === W && c.localName === 't') s += c.textContent;
        else if (c.namespaceURI === W && ['br', 'cr'].includes(c.localName)) s += '\n';
        else if (c.namespaceURI === W && c.localName === 'tab') s += ' ';
        else if (c.namespaceURI === W && ['del', 'pPr', 'rPr'].includes(c.localName)) continue;
        else if (c.childNodes) duyet(c);
      }
    };
    duyet(p);
    return s;
  }).join('\n').trim();
}

/** Các ô của một dòng, đánh số theo cột lưới để ô gộp không làm lệch cột. */
function oCuaDong(tr) {
  const o = new Map();
  let cot = 0;
  for (const tc of con(tr, 'tc')) {
    o.set(cot, tc);
    const pr = con(tc, 'tcPr')[0];
    const span = pr && con(pr, 'gridSpan')[0];
    cot += span ? Number(span.getAttributeNS(W, 'val')) || 1 : 1;
  }
  return o;
}

function timBang(xml) {
  const kq = [];
  const bang = Array.from(xml.getElementsByTagNameNS(W, 'tbl'));
  bang.forEach((tbl) => {
    const dong = con(tbl, 'tr');
    for (let i = 0; i < Math.min(dong.length, 4); i++) {
      const cot = {};
      for (const [viTri, tc] of oCuaDong(dong[i])) {
        const ten = boDau(chuTrong(tc));
        if (!ten || ten.length > 60) continue;
        const hop = MAU_COT.find(([k, re]) => !(k in cot) && re.test(ten));
        if (hop) cot[hop[0]] = viTri;
      }
      if ('noiDung' in cot && TRUONG.some((k) => k in cot)) {
        kq.push({ dong, dauDe: i, cot });
        break;
      }
    }
  });
  return kq;
}

async function mo(buf) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buf);
  } catch {
    throw new Error('File không phải Word .docx (nếu là .doc cũ, anh mở bằng Word rồi lưu lại thành .docx)');
  }
  const f = zip.file('word/document.xml');
  if (!f) throw new Error('File không phải Word .docx');
  return { zip, xml: new DOMParser().parseFromString(await f.async('string'), 'text/xml') };
}

export async function docDauViec(buf) {
  const { xml } = await mo(buf);
  const bang = timBang(xml);
  if (!bang.length) {
    throw new Error('Không thấy bảng đầu việc. Bảng cần dòng tiêu đề có cột "Nội dung công việc" và ít nhất một cột: Người phụ trách, Thời hạn, Tiến độ, Kết luận. Anh tải file mẫu để xem.');
  }
  const viec = [];
  const thieu = new Set();
  bang.forEach(({ dong, dauDe, cot }, b) => {
    for (const k of TRUONG) if (!(k in cot)) thieu.add(k);
    for (let d = dauDe + 1; d < dong.length; d++) {
      const o = oCuaDong(dong[d]);
      const lay = (k) => (k in cot && o.has(cot[k]) ? chuTrong(o.get(cot[k])) : '');
      if (o.size < 2 || !lay('noiDung')) continue; // dòng trống hoặc dòng tiêu đề nhóm
      const v = { id: `V${viec.length + 1}`, viTri: [b, d], stt: lay('stt'), noiDung: lay('noiDung') };
      for (const k of TRUONG) v[k] = lay(k);
      v.goc = Object.fromEntries(TRUONG.map((k) => [k, v[k]]));
      Object.assign(v, { trangThai: 'chua_ban', danChung: [], khoa: {} });
      viec.push(v);
    }
  });
  const canhBao = [...thieu].map((k) => `File Word không có cột "${TEN_COT[k]}": thông tin này chỉ có trong biên bản, không ghi được vào file.`);
  return { viec, canhBao };
}

function ghiO(tc, chu) {
  const xml = tc.ownerDocument;
  const cacP = con(tc, 'p');
  const p = cacP[0] || tc.appendChild(xml.createElementNS(W, 'w:p'));
  cacP.slice(1).forEach((x) => tc.removeChild(x));
  const r0 = Array.from(p.getElementsByTagNameNS(W, 'r'))[0];
  const pPr = con(p, 'pPr')[0];
  // Ô trống không có run: lấy định dạng chữ từ dấu ngắt đoạn.
  const rPr = (r0 && con(r0, 'rPr')[0]) || (pPr && con(pPr, 'rPr')[0]);
  const rPrMoi = rPr ? rPr.cloneNode(true) : null;
  Array.from(p.childNodes).forEach((c) => { if (c !== pPr) p.removeChild(c); });
  const r = p.appendChild(xml.createElementNS(W, 'w:r'));
  if (rPrMoi) r.appendChild(rPrMoi);
  String(chu).split('\n').forEach((d, i) => {
    if (i) r.appendChild(xml.createElementNS(W, 'w:br'));
    const t = r.appendChild(xml.createElementNS(W, 'w:t'));
    t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    t.appendChild(xml.createTextNode(sachXml(d)));
  });
}

// Ký tự điều khiển làm Word báo file hỏng.
// eslint-disable-next-line no-control-regex
const sachXml = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');

/** Luôn dựng lại từ file gốc + trạng thái hiện tại, nên chạy bao nhiêu lần kết quả cũng như nhau. */
export async function capNhatWord(goc, viec) {
  const { zip, xml } = await mo(goc);
  const bang = timBang(xml);
  for (const v of viec) {
    if (!v.viTri) continue;
    const { dong, cot } = bang[v.viTri[0]];
    const o = oCuaDong(dong[v.viTri[1]]);
    for (const k of TRUONG) {
      if (v[k] !== v.goc[k] && k in cot && o.has(cot[k])) ghiO(o.get(cot[k]), v[k]);
    }
  }
  const moi = viec.filter((v) => !v.viTri && !v.xoa);
  if (moi.length && bang.length) {
    const b = bang.length - 1;
    const { dong, dauDe, cot } = bang[b];
    const cuoi = viec.filter((v) => v.viTri?.[0] === b).at(-1);
    const mau = dong[cuoi ? cuoi.viTri[1] : Math.min(dauDe + 1, dong.length - 1)];
    // File mẫu chưa có việc nào: dòng trống đầu tiên được dùng làm khuôn rồi bỏ đi.
    const boMau = !cuoi && mau !== dong[dauDe];
    const mauGoc = mau.cloneNode(true);
    let truoc = mau;
    let so = Number.parseInt(cuoi?.stt, 10) || viec.filter((v) => v.viTri).length;
    for (const v of moi) {
      const tr = mauGoc.cloneNode(true);
      for (const x of [tr, ...Array.from(tr.getElementsByTagName('*'))]) {
        for (const a of Array.from(x.attributes || [])) if (/paraId|textId/.test(a.name)) x.removeAttribute(a.name);
      }
      Array.from(tr.getElementsByTagNameNS(W, 'vMerge')).forEach((x) => x.parentNode.removeChild(x));
      const o = oCuaDong(tr);
      const giaTri = { ...v, stt: String(++so) };
      for (const [viTri, tc] of o) {
        const k = Object.keys(cot).find((c) => cot[c] === viTri);
        if (k === 'stt' && tc.getElementsByTagNameNS(W, 'numPr').length) continue; // Word tự đánh số
        ghiO(tc, k ? giaTri[k] : '');
      }
      truoc.parentNode.insertBefore(tr, truoc.nextSibling);
      truoc = tr;
    }
    if (boMau) mau.parentNode.removeChild(mau);
  }
  zip.file('word/document.xml', new XMLSerializer().serializeToString(xml));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ---------- Tạo file mới ----------
const FONT = 'Times New Roman';
const chu = (text, o = {}) => new TextRun({ text: sachXml(text), font: FONT, size: 26, ...o });
const doan = (text, o = {}, r = {}) => new Paragraph({ spacing: { before: 60, after: 60 }, ...o, children: Array.isArray(text) ? text : [chu(text, r)] });
const giua = { alignment: AlignmentType.CENTER };

function bangMoi(tieuDe, rong, dong) {
  const o = (text, w, dam, canGiua) => new TableCell({
    width: { size: w, type: WidthType.DXA },
    margins: { top: 40, bottom: 40, left: 80, right: 80 },
    children: String(text ?? '').split('\n').map((d) => new Paragraph({ ...(canGiua ? giua : {}), children: [chu(d, { size: 24, bold: dam })] }))
  });
  return new Table({
    columnWidths: rong,
    width: { size: rong.reduce((a, b) => a + b), type: WidthType.DXA },
    rows: [
      new TableRow({ tableHeader: true, children: tieuDe.map((t, i) => o(t, rong[i], true, true)) }),
      ...dong.map((d) => new TableRow({ cantSplit: true, children: d.map((t, i) => o(t, rong[i], false, i === 0)) }))
    ]
  });
}

const trang = (ngang) => ({
  page: {
    size: { width: 11906, height: 16838, orientation: ngang ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
    margin: { top: 1134, bottom: 1134, left: ngang ? 1134 : 1701, right: 1134 }
  }
});

export function taoFileMau(ten, dsViec = []) {
  const dong = (dsViec.length ? dsViec : ['']).map((v, i) => [dsViec.length ? String(i + 1) : '', v, '', '', '', '']);
  return Packer.toBuffer(new Document({
    sections: [{
      properties: trang(true),
      children: [
        doan('DANH SÁCH ĐẦU VIỆC HỌP', giua, { bold: true, size: 28 }),
        doan(ten, giua, { italics: true }),
        bangMoi(['STT', 'Nội dung công việc', 'Người phụ trách', 'Thời hạn', 'Tiến độ', 'Kết luận của chủ trì'],
          [700, 4600, 2000, 1500, 2700, 3070], dong)
      ]
    }]
  }));
}

const NHAN = { chua_ban: 'Chưa bàn', dang_ban: 'Đã bàn, chưa chốt', da_chot: 'Đã chốt' };
const ngayGio = (ms) => new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', day: '2-digit', month: '2-digit', year: 'numeric'
}).formatToParts(ms).reduce((a, p) => ({ ...a, [p.type]: p.value }), {});
const vietGio = (ms) => { const p = ngayGio(ms); return `${p.hour} giờ ${p.minute}, ngày ${p.day}/${p.month}/${p.year}`; };

const NHAN_DU = { co_mat: 'Có mặt', vang: 'Vắng', chua_ro: 'Chưa xác nhận' };
export function demThanhPhan(ds, tong = 0) {
  const nguoi = ds.filter((p) => !p.xoa);
  const trong = nguoi.filter((p) => !p.ngoaiDs);
  const dem = (l, t) => l.filter((p) => p.trangThai === t).length;
  if (!trong.length) {
    if (!nguoi.length) return tong ? `Triệu tập ${tong}` : '';
    const moi = nguoi.filter((p) => !p.duThay); // người dự thay không tính vào số triệu tập
    const thieu = tong - moi.length, thay = dem(nguoi.filter((p) => p.duThay), 'co_mat');
    return [tong ? `Triệu tập ${tong}` : `Điểm danh ${moi.length} người`, `có mặt ${dem(moi, 'co_mat')}`, `vắng ${dem(moi, 'vang')}`, `chưa xác nhận ${dem(moi, 'chua_ro')}`, thay ? `dự thay ${thay}` : '', thieu > 0 ? `chưa nhắc tên ${thieu}` : ''].filter(Boolean).join(', ');
  }
  const ngoai = dem(nguoi.filter((p) => p.ngoaiDs), 'co_mat');
  return [`Triệu tập ${trong.length}`, `có mặt ${dem(trong, 'co_mat')}`, `vắng ${dem(trong, 'vang')}`, `chưa xác nhận ${dem(trong, 'chua_ro')}`, ngoai ? `ngoài danh sách ${ngoai}` : ''].filter(Boolean).join(', ');
}

export function taoBienBan(hop, { donVi = '', donViCapTren = '' } = {}) {
  const khongVien = Object.fromEntries(['top', 'bottom', 'left', 'right', 'insideHorizontal', 'insideVertical'].map((k) => [k, { style: BorderStyle.NONE, size: 0, color: 'auto' }]));
  const haiCot = (trai, phai) => new Table({
    columnWidths: [3500, 5571], width: { size: 9071, type: WidthType.DXA }, borders: khongVien,
    rows: [new TableRow({ children: [trai, phai].map((c, i) => new TableCell({ width: { size: [3500, 5571][i], type: WidthType.DXA }, borders: khongVien, children: c })) })]
  });
  const duHop = hop.thanhPhan.filter((p) => !p.xoa);
  const coDs = duHop.some((p) => !p.ngoaiDs);
  const viec = hop.viec.filter((v) => !v.xoa);
  const cu = viec.filter((v) => v.viTri);
  const moi = viec.filter((v) => !v.viTri);
  const nguoiNoi = [...new Set(hop.loiThoai.map((c) => c.ten).filter((t) => t && !['Người trong Zoom', 'Micro máy này'].includes(t)))];
  const muc = (t) => doan(t, { spacing: { before: 200, after: 80 }, keepNext: true }, { bold: true });
  const chuaChot = viec.filter((v) => v.trangThai !== 'da_chot').length;
  const rong = [760, 2000, 1300, 1450, 1500, 2061];
  const cot = ['STT', 'Nội dung', 'Phụ trách', 'Thời hạn', 'Tiến độ', 'Kết luận'];
  const dongViec = (v, i) => [String(i + 1), v.noiDung, v.phuTrach, v.han, v.tienDo,
    [v.ketLuan, v.trangThai !== 'da_chot' ? `(${NHAN[v.trangThai]})` : ''].filter(Boolean).join('\n')];

  return Packer.toBuffer(new Document({
    sections: [{
      properties: trang(false),
      children: [
        haiCot(
          [doan(donViCapTren.toUpperCase(), giua, { size: 24 }), doan(donVi.toUpperCase(), giua, { bold: true, size: 24 })],
          [doan('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', giua, { bold: true, size: 22 }), doan('Độc lập - Tự do - Hạnh phúc', giua, { bold: true, underline: {} })]
        ),
        doan('BIÊN BẢN HỌP', { ...giua, spacing: { before: 300, after: 0 } }, { bold: true, size: 30 }),
        doan(hop.ten, { ...giua, spacing: { before: 0, after: 240 } }, { bold: true }),
        doan(`Thời gian bắt đầu: ${hop.batDau ? vietGio(hop.batDau) : '........................'}`),
        doan(`Thời gian kết thúc: ${hop.ketThuc ? vietGio(hop.ketThuc) : '........................'}`),
        doan(`Hình thức: ${hop.hinhThuc === 'truc_tiep' ? 'Họp trực tiếp' : 'Họp trực tuyến qua Zoom'}`),
        doan(`Chủ trì: ${hop.chuTri || '........................'}`),
        // Họp trực tiếp không biết tên từng người nói: đã có bảng thành phần thì bỏ dòng trống này.
        ...(nguoiNoi.length || !duHop.length ? [doan(`Người phát biểu: ${nguoiNoi.join(', ') || '........................'}`)] : []),
        ...(duHop.length ? [
          doan(`Thành phần tham dự: ${demThanhPhan(duHop, hop.tongTrieuTap)}.`, { keepNext: true }),
          bangMoi(['STT', 'Họ tên', 'Tham dự', 'Ghi chú'], [760, 3700, 1700, 2911], duHop.map((p, i) => [String(i + 1), p.ten, NHAN_DU[p.trangThai], [p.ngoaiDs && coDs ? 'Ngoài danh sách' : '', p.ghiChu].filter(Boolean).join('. ')]))
        ] : []),
        muc('I. TÓM TẮT NỘI DUNG'),
        ...(hop.tomTat || '........................').split('\n').map((d) => doan(d, { alignment: AlignmentType.JUSTIFIED })),
        muc('II. TIẾN ĐỘ VÀ KẾT LUẬN TỪNG ĐẦU VIỆC'),
        cu.length ? bangMoi(cot, rong, cu.map(dongViec)) : doan('Không có đầu việc chuẩn bị trước.'),
        muc('III. CÔNG VIỆC PHÁT SINH TRONG CUỘC HỌP'),
        moi.length ? bangMoi(cot, rong, moi.map(dongViec)) : doan('Không có.'),
        muc('IV. KẾT LUẬN CHUNG CỦA CHỦ TRÌ'),
        ...(hop.ketLuanChung.length ? hop.ketLuanChung.map((k, i) => doan(`${i + 1}. ${k.noiDung}`, { alignment: AlignmentType.JUSTIFIED })) : [doan('........................')]),
        ...(chuaChot ? [doan(`Còn ${chuaChot} đầu việc chưa có kết luận chốt.`, {}, { italics: true })] : []),
        doan('', { spacing: { before: 200 } }),
        haiCot([doan('THƯ KÝ', giua, { bold: true }), doan('(Ký, ghi rõ họ tên)', giua, { italics: true })],
          [doan('CHỦ TRÌ', giua, { bold: true }), doan('(Ký, ghi rõ họ tên)', giua, { italics: true })])
      ]
    }]
  }));
}
