import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import JSZip from 'jszip';
import { Kho } from '../src/kho.js';
import { docLoiThoai } from '../src/loithoai.js';
import { capNhatWord, docDauViec, taoBienBan, taoFileMau } from '../src/word.js';
import { ghepKetQua, taoYeuCau, timClaude } from '../src/ai.js';
import { chuKyRtms, laySoPhong, Zoom } from '../src/zoom.js';
import { laMayZoom } from '../src/rtms.js';
import { DieuPhoi } from '../src/dieuphoi.js';
import { taoUngDung } from '../src/server.js';

const doi = async (f, ms = 5000) => { const h = Date.now() + ms; while (!f()) { if (Date.now() > h) throw new Error(`Quá hạn chờ: ${f}`); await new Promise((r) => setTimeout(r, 15)); } };
const tam = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tlh-'));
const xmlCua = async (b) => (await JSZip.loadAsync(b)).file('word/document.xml').async('string');

test('số phòng Zoom', () => {
  assert.equal(laySoPhong('https://us02web.zoom.us/j/81234567890?pwd=1'), '81234567890');
  assert.equal(laySoPhong('812 3456 7890'), '81234567890');
  assert.equal(laySoPhong('https://zoom.us/my/abc'), '');
  assert.ok(laMayZoom('wss://rtms-sin1.zoom.us/x'));
  assert.ok(!laMayZoom('wss://zoom.us.evil.com/x') && !laMayZoom('ws://a.zoom.us'));
});

test('đọc lời thoại vtt và dán tay', () => {
  assert.deepEqual(docLoiThoai('WEBVTT\r\n\r\n1\r\n00:00:01.000 --> 00:00:03.000\r\nAnh A: Xong 80%\r\n\r\n2\r\n00:00:04.000 --> 00:00:05.000\r\nTốt\r\n'),
    [{ ten: 'Anh A', text: 'Xong 80%' }, { ten: '', text: 'Tốt' }]);
  assert.deepEqual(docLoiThoai('Chị B: Họp lúc 8:30 nhé'), [{ ten: 'Chị B', text: 'Họp lúc 8:30 nhé' }]);
});

test('Word: đọc, cập nhật đúng ô, thêm việc mới, chạy lại cho kết quả như cũ', async () => {
  const goc = await taoFileMau('Họp', ['Trạm A', 'Trạm B']);
  const { viec, canhBao } = await docDauViec(goc);
  assert.deepEqual(viec.map((v) => [v.id, v.stt, v.noiDung]), [['V1', '1', 'Trạm A'], ['V2', '2', 'Trạm B']]);
  assert.deepEqual(canhBao, []);
  viec[1].tienDo = 'Xong 80% <b>&\nchờ vật tư';
  viec.push({ id: 'M1', viTri: null, noiDung: 'Việc mới', phuTrach: 'An', han: '', tienDo: '', ketLuan: 'Làm ngay' });
  viec.push({ id: 'M2', viTri: null, xoa: true, noiDung: 'Đã bỏ', phuTrach: '', han: '', tienDo: '', ketLuan: '' });
  const ra = await capNhatWord(goc, viec);
  const lai = (await docDauViec(ra)).viec;
  assert.equal(lai.length, 3);
  assert.equal(lai[0].tienDo, '');
  assert.equal(lai[1].tienDo, 'Xong 80% <b>&\nchờ vật tư');
  assert.deepEqual([lai[2].stt, lai[2].noiDung, lai[2].phuTrach, lai[2].ketLuan], ['3', 'Việc mới', 'An', 'Làm ngay']);
  assert.equal(await xmlCua(ra), await xmlCua(await capNhatWord(goc, viec)));
});

test('Word: file mẫu trống nhận việc mới, file không có bảng thì báo lỗi', async () => {
  const goc = await taoFileMau('Họp');
  assert.equal((await docDauViec(goc)).viec.length, 0);
  const lai = (await docDauViec(await capNhatWord(goc, [{ id: 'M1', viTri: null, noiDung: 'X', phuTrach: '', han: '', tienDo: '', ketLuan: '' }]))).viec;
  assert.deepEqual(lai.map((v) => [v.stt, v.noiDung]), [['1', 'X']]);
  const z = new JSZip();
  z.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>');
  await assert.rejects(docDauViec(await z.generateAsync({ type: 'nodebuffer' })), /Không thấy bảng/);
  await assert.rejects(docDauViec(Buffer.from('abc')), /không phải Word/);
});

test('Word: ô gộp không làm lệch cột, thiếu cột thì cảnh báo', async () => {
  const o = (t, s = 1) => `<w:tc><w:tcPr>${s > 1 ? `<w:gridSpan w:val="${s}"/>` : ''}</w:tcPr><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  const d = (...c) => `<w:tr>${c.join('')}</w:tr>`;
  const z = new JSZip();
  z.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl>${d(o('TT'), o('Hạng mục', 2), o('Tình trạng'))}${d(o('I. NHÓM', 4))}${d(o('1'), o('Kéo cáp', 2), o('50%'))}${d(o('2'), o('Đổ móng'), o('phụ'), o('10%'))}</w:tbl></w:body></w:document>`);
  const goc = await z.generateAsync({ type: 'nodebuffer' });
  const { viec, canhBao } = await docDauViec(goc);
  assert.deepEqual(viec.map((v) => [v.noiDung, v.tienDo]), [['Kéo cáp', '50%'], ['Đổ móng', '10%']]);
  assert.equal(canhBao.length, 3);
  viec[0].tienDo = '90%';
  const ra = await capNhatWord(goc, viec);
  assert.deepEqual((await docDauViec(ra)).viec.map((v) => v.tienDo), ['90%', '10%']);
  assert.match(await xmlCua(ra), /<w:rPr><w:b\/><\/w:rPr><w:t[^>]*>90%/);
});

test('ghép kết quả AI: bỏ mục không căn cứ, giữ ô sửa tay', async () => {
  const kho = new Kho(tam());
  const goc = await taoFileMau('Họp', ['A']);
  const h = kho.tao({ ten: 'Họp', ...(await docDauViec(goc)) }, goc);
  kho.themCau(h, { khoa: 'k1', ten: 'X', text: 'câu 1' });
  h.viec[0].han = '01/01/2027';
  h.viec[0].khoa.han = true;
  const muc = { phu_trach: 'An', han: '02/02/2027', tien_do: '', ket_luan: 'OK', trang_thai: 'da_chot' };
  const bo = ghepKetQua(h, { cap_nhat: [{ id: 'V1', ...muc, dan_chung: [1, 99] }, { id: 'V9', ...muc, dan_chung: [1] }], viec_moi: [{ noi_dung: 'Bịa', ...muc, dan_chung: [50] }], ket_luan_chung: [{ noi_dung: 'Chung', dan_chung: [1] }, { noi_dung: 'Bịa', dan_chung: [] }], tom_tat: 'T' }, true);
  assert.equal(bo, 2);
  assert.equal(h.viec.length, 1);
  assert.deepEqual([h.viec[0].phuTrach, h.viec[0].han, h.viec[0].ketLuan, h.viec[0].danChung], ['An', '01/01/2027', 'OK', [1]]);
  assert.deepEqual(h.ketLuanChung.map((k) => k.noiDung), ['Chung']);
  h.daXuLy = 1;
  kho.themCau(h, { khoa: 'k1', text: 'câu 1 sửa' });
  assert.equal(h.loiThoai.length, 1);
  assert.equal(h.daXuLy, 0);
  assert.match(taoYeuCau(h, false), /#1 X: câu 1 sửa/);
  assert.ok((await taoBienBan(h)).length > 1000);
});

test('trọn luồng: webhook có chữ ký, RTMS giả lập, rớt mạng, AI, file Word', async (t) => {
  const thuMuc = tam();
  const kho = new Kho(thuMuc);
  const lenh = [];
  const api = http.createServer((q, s) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { lenh.push([q.method, q.url, b && JSON.parse(b).action]); s.statusCode = 204; s.end(); }); });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const fileToken = path.join(thuMuc, 'tok.json');
  fs.writeFileSync(fileToken, JSON.stringify({ access: 'a', refresh: 'r', het: Date.now() + 1e7 }));
  const zoom = new Zoom({ clientId: 'cid', clientSecret: 'sec', secretToken: 'tok', publicUrl: 'https://x', fileToken, api: `http://127.0.0.1:${api.address().port}` });

  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await doi(() => wss.address());
  const goc = `ws://127.0.0.1:${wss.address().port}`;
  const nhan = [];
  let thoai = null;
  let dieuKhien = null;
  wss.on('connection', (ws, rq) => ws.on('message', (d) => {
    const m = JSON.parse(d);
    nhan.push(m);
    if (m.msg_type === 1) { dieuKhien = ws; ws.send(JSON.stringify({ msg_type: 2, status_code: 0, media_server: { server_urls: { transcript: `srt://x,${goc}/t` } } })); }
    if (m.msg_type === 3) { assert.equal(rq.url, '/t'); thoai = ws; ws.send(JSON.stringify({ msg_type: 4, status_code: 0 })); ws.send(JSON.stringify({ msg_type: 12, timestamp: 7 })); }
  }));
  const cauNoi = (id, data, attribute) => thoai.send(JSON.stringify({ msg_type: 17, content: { user_id: 5, user_name: 'Chủ trì', sentence_id: id, data, attribute } }));

  const hoi = [];
  const dp = new DieuPhoi({
    kho, zoom, chuKyMs: 1e6, tuyChonLuong: { choPhep: () => true, cho: 20 },
    hoiAI: async (yc) => { hoi.push(yc); return { cap_nhat: [{ id: 'V1', phu_trach: 'An', han: '', tien_do: '80%', ket_luan: 'Xong trước thứ Sáu', trang_thai: 'da_chot', dan_chung: [1] }], viec_moi: [], ket_luan_chung: [], tom_tat: 'Tóm tắt' }; }
  });
  let cong;
  const { rieng, congKhai } = taoUngDung({ kho, zoom, dp, congRieng: () => cong });
  const s1 = rieng.listen(0, '127.0.0.1');
  const s2 = congKhai.listen(0, '127.0.0.1');
  await doi(() => s1.address() && s2.address());
  cong = s1.address().port;
  t.after(() => { s1.closeAllConnections(); s1.close(); s2.closeAllConnections(); s2.close(); api.closeAllConnections(); api.close(); wss.clients.forEach((c) => c.terminate()); wss.close(); clearInterval(dp.dongHo); });

  const goi = (u, method, body, headers = { 'x-tro-ly': '1' }) => fetch(`http://127.0.0.1:${cong}${u}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await goi('/api/hop', 'POST', { ten: 'x' }, {})).status, 403);
  const tao = await (await goi('/api/hop', 'POST', { ten: 'Giao ban', link: 'https://zoom.us/j/81234567890', dsViec: 'Trạm A\nTrạm B' })).json();
  const h = kho.lay(tao.id);
  assert.equal(h.viec.length, 2);
  assert.equal((await goi(`/api/hop/${h.id}/vao-hop`, 'POST', {})).status, 200);
  assert.deepEqual(lenh[0], ['PATCH', '/live_meetings/81234567890/rtms_app/status', 'start']);
  assert.equal(h.trangThai, 'cho_zoom');

  const webhook = (event, payload, sai) => {
    const body = JSON.stringify({ event, payload });
    const ts = String(Math.floor(Date.now() / 1000));
    const ck = crypto.createHmac('sha256', sai ? 'khac' : 'tok').update(`v0:${ts}:${body}`).digest('hex');
    return fetch(`http://127.0.0.1:${s2.address().port}/zoom/webhook`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-zm-request-timestamp': ts, 'x-zm-signature': `v0=${ck}` } });
  };
  assert.equal((await fetch(`http://127.0.0.1:${s2.address().port}/api/hop`)).status, 404); // cổng công khai không lộ dữ liệu
  const p = { meeting_uuid: 'u==', rtms_stream_id: 's1', server_urls: goc };
  assert.equal((await webhook('meeting.rtms_started', p, true)).status, 401);
  assert.deepEqual(await (await webhook('endpoint.url_validation', { plainToken: 'q' })).json(), { plainToken: 'q', encryptedToken: crypto.createHmac('sha256', 'tok').update('q').digest('hex') });
  await webhook('meeting.rtms_started', p);
  await webhook('meeting.rtms_started', p); // Zoom gửi lặp
  await doi(() => h.thongBao === 'Trợ lý đang nghe.');
  assert.equal(nhan.filter((m) => m.msg_type === 1).length, 1);
  const bt = nhan.find((m) => m.msg_type === 3);
  assert.equal(bt.signature, chuKyRtms('cid', 'sec', 'u==', 's1'));
  assert.deepEqual(bt.media_params.transcript, { content_type: 5, src_language: 36, enable_lid: false });
  await doi(() => nhan.some((m) => m.msg_type === 13 && m.timestamp === 7) && nhan.some((m) => m.msg_type === 7));

  cauNoi(0, 'Trạm A xong tám mươi');
  await doi(() => h.loiThoai.length === 1);
  dp.nhip();
  await doi(() => h.viec[0].tienDo === '80%' && !dp.viecAI.has(h.id));
  assert.equal((await docDauViec(fs.readFileSync(kho.duongDan(h.id, 'tai-lieu.docx')))).viec[0].tienDo, '80%');
  cauNoi(0, 'Trạm A xong tám mươi phần trăm', 2);
  await doi(() => h.daXuLy === 0);
  assert.equal(h.loiThoai.length, 1);

  const cu = thoai;
  dieuKhien.terminate(); cu.terminate(); // rớt mạng cả hai kết nối
  await doi(() => thoai !== cu && h.thongBao === 'Trợ lý đang nghe.');
  cauNoi(1, 'Kết luận: xong trước thứ Sáu');
  await doi(() => h.loiThoai.length === 2);

  await webhook('meeting.rtms_stopped', { rtms_stream_id: 's1' });
  await doi(() => h.tomTat === 'Tóm tắt' && !dp.viecAI.has(h.id));
  assert.equal(h.trangThai, 'ket_thuc');
  assert.match(hoi.at(-1), /Cuộc họp đã xong/);
  const bb = await fetch(`http://127.0.0.1:${cong}/api/hop/${h.id}/bien-ban.docx`);
  assert.equal(bb.status, 200);
  assert.match(await xmlCua(Buffer.from(await bb.arrayBuffer())), /Xong trước thứ Sáu/);
  assert.equal(new Kho(thuMuc).lay(h.id).loiThoai.length, 2); // còn nguyên sau khởi động lại
});

test('đăng nhập Zoom: state một lần, làm mới token chung một lượt, báo lỗi tiếng Việt', async (t) => {
  const goiToken = [];
  let ma = null;
  const s = http.createServer((q, r) => {
    let b = '';
    q.on('data', (d) => { b += d; });
    q.on('end', () => {
      if (q.url === '/oauth/token') {
        goiToken.push(Object.fromEntries(new URLSearchParams(b)));
        r.end(JSON.stringify({ access_token: `a${goiToken.length}`, refresh_token: `r${goiToken.length}`, expires_in: 3600 }));
      } else {
        assert.equal(q.headers.authorization, `Bearer a${goiToken.length}`);
        r.statusCode = ma ? 400 : 204;
        r.end(ma ? JSON.stringify({ code: ma, message: 'x' }) : '');
      }
    });
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.closeAllConnections(); s.close(); });
  const g = `http://127.0.0.1:${s.address().port}`;
  const fileToken = path.join(tam(), 'z.json');
  const z = new Zoom({ clientId: 'c', clientSecret: 's', secretToken: 't', publicUrl: 'https://x/', fileToken, oauth: `${g}/oauth`, api: g });
  await assert.rejects(z.dieuKhien('123456789', 'start'), /Chưa kết nối/);
  const st = new URL(z.linkDangNhap()).searchParams.get('state');
  await assert.rejects(z.nhanCallback('code', 'gia'), /hết hạn/);
  await z.nhanCallback('code', st);
  await assert.rejects(z.nhanCallback('code', st), /hết hạn/);
  assert.equal(goiToken[0].redirect_uri, 'https://x/zoom/callback');
  z.token.het = 0;
  await Promise.all([z.dieuKhien('123456789', 'start'), z.dieuKhien('123456789', 'start')]);
  assert.equal(goiToken.length, 2);
  assert.equal(goiToken[1].refresh_token, 'r1');
  assert.equal(JSON.parse(fs.readFileSync(fileToken)).refresh, 'r2');
  ma = 2312;
  await assert.rejects(z.dieuKhien('123456789', 'start'), /chưa có mặt/);
});

test('AI lỗi thì giữ nguyên dữ liệu, giãn thời gian thử lại', async (t) => {
  const kho = new Kho(tam());
  const goc = await taoFileMau('H', ['A']);
  const h = kho.tao({ ten: 'H', ...(await docDauViec(goc)) }, goc);
  let lan = 0;
  const dp = new DieuPhoi({ kho, zoom: {}, chuKyMs: 1e6, hoiAI: async () => { lan++; throw new Error('hết lượt'); } });
  t.after(() => clearInterval(dp.dongHo));
  h.trangThai = 'dang_hop';
  kho.themCau(h, { ten: 'X', text: 'a' });
  dp.nhip();
  await doi(() => h.loiAI === 'hết lượt' && !dp.viecAI.has(h.id));
  dp.nhip();
  assert.equal(lan, 1);
  assert.equal(h.daXuLy, 0);
  assert.equal(h.viec[0].tienDo, '');
});

test('file Save transcript của Zoom có tên người nói', () => {
  const mong = [{ ten: 'Chị Lan', text: 'Xong rồi ạ còn thép' }, { ten: 'Anh B', text: 'Tốt' }];
  assert.deepEqual(docLoiThoai('[Chị Lan] 09:00:12\nXong rồi ạ\ncòn thép\n\n[Anh B] 09:00:20\nTốt\n'), mong);
  assert.deepEqual(docLoiThoai('Chị Lan  09:00:12 AM\nXong rồi ạ\ncòn thép\nAnh B 09:00:20\nTốt'), mong);
});

test('tìm Claude Code trên Windows', () => {
  const env = { USERPROFILE: 'C:\\U', APPDATA: 'C:\\A' };
  const thu = (f) => timClaude('claude', { nen: 'win32', env, co: (x) => x.endsWith(f) });
  assert.deepEqual(thu('.local\\bin\\claude.exe'), ['C:\\U\\.local\\bin\\claude.exe']);
  assert.equal(thu('cli.js')[0], process.execPath);
  assert.deepEqual(thu('khong'), ['claude']);
  assert.deepEqual(timClaude('claude', { nen: 'linux' }), ['claude']);
});

test('nghe trên máy: gửi lại không bị trùng câu', async (t) => {
  const kho = new Kho(tam());
  const goc = await taoFileMau('H', ['A']);
  const h = kho.tao({ ten: 'H', ...(await docDauViec(goc)) }, goc);
  const dp = new DieuPhoi({ kho, zoom: {}, chuKyMs: 1e6, hoiAI: async () => ({}) });
  t.after(() => clearInterval(dp.dongHo));
  dp.themTuMay(h, []);
  assert.equal(h.trangThai, 'dang_hop');
  dp.themTuMay(h, [{ khoa: 'p:1', text: 'một', ten: 'Người trong Zoom' }]);
  dp.themTuMay(h, [{ khoa: 'p:1', text: 'một' }, { khoa: 'p:2', text: 'hai' }]);
  assert.deepEqual(h.loiThoai.map((c) => c.text), ['một', 'hai']);
});

test('họp trực tiếp: biên bản và yêu cầu AI ghi đúng hình thức, họp cũ vẫn là Zoom', async () => {
  const kho = new Kho(tam());
  const goc = await taoFileMau('H', ['A']);
  const h = kho.tao({ ten: 'H', hinhThuc: 'truc_tiep', ...(await docDauViec(goc)) }, goc);
  kho.themCau(h, { khoa: 'k1', text: 'câu 1' });
  assert.match(await xmlCua(await taoBienBan(h)), /Hình thức: Họp trực tiếp</);
  assert.match(taoYeuCau(h, true), /họp trực tiếp, một micro/);
  delete h.hinhThuc;
  assert.match(await xmlCua(await taoBienBan(h)), /Hình thức: Họp trực tuyến qua Zoom</);
  assert.doesNotMatch(taoYeuCau(h, true), /họp trực tiếp/);
});
