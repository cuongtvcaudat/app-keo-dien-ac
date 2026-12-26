import { chromium } from 'playwright';
const wav = process.argv[2];
const b = await chromium.launch({ channel: 'chrome', headless: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage();
p.on('pageerror', (e) => console.log('pageerror', e.message));
console.log('Chrome', b.version());
await p.goto('http://localhost:3000');
await p.fill('[name=ten]', 'Thử giọng'); await p.fill('[name=dsViec]', 'Đổ móng trạm A'); await p.click('text=Tạo cuộc họp'); await p.waitForSelector('#viec tr');
// Máy CI không có tiếng hệ thống: phát file giọng nói vào đúng đường "tiếng Zoom" của app.
await p.evaluate(() => { navigator.mediaDevices.getDisplayMedia = async () => { const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); const c = document.createElement('canvas'); c.getContext('2d'); s.addTrack(c.captureStream(1).getVideoTracks()[0]); return s; }; });
await p.uncheck('#co-mic'); await p.click('#nghe');
const phien = []; 
for (let i = 0; i < 100; i++) { await p.waitForTimeout(1000); if (i % 10 === 0) console.log(i, JSON.stringify(await p.evaluate(() => ({ tam: document.querySelector('#chu-tam').textContent, muc: document.querySelector('#muc-zoom').value, cb: canhBaoNghe, loi: document.querySelector('#loi').textContent, chay: boNghe?.chay, n: hop.loiThoai.length })))); }
const kq = await p.evaluate(() => hop.loiThoai.map((c) => `${c.ten}: ${c.text}`));
console.log(kq.join('\n')); await b.close(); process.exit(kq.length ? 0 : 1);
