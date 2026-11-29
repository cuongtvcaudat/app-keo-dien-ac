'use strict';
/**
 * Link Tracker — ghi IP + thiết bị của người click, rồi redirect 302.
 * Routes:
 *   GET  /t/:id              ghi log click → 302 tới target của link
 *   GET  /admin              bảng các lần click (basic auth)
 *   GET  /admin/ip           IP của người đang xem + IP server (basic auth)
 *   POST /admin/home-ip      lưu IP nhà để tô màu dòng trùng (basic auth)
 *   GET  /admin/create?target=URL[&note=...]  tạo link mới (basic auth)
 *   GET  /admin/export       tải file log JSONL (basic auth)
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const UAParser = require('ua-parser-js');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const LINKS_FILE = path.join(DATA_DIR, 'links.json');
const LOG_FILE = path.join(DATA_DIR, 'clicks.jsonl');
const GEO_CACHE_FILE = path.join(DATA_DIR, 'geo-cache.json');
const HOME_FILE = path.join(DATA_DIR, 'home.json');
const DEFAULT_TARGET = process.env.DEFAULT_TARGET || 'https://facebook.com';
const ADMIN_USER = process.env.ADMIN_USER || '';
const ADMIN_PASS = process.env.ADMIN_PASS || '';

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- tiện ích file JSON ----------
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

// Link có thể khai báo thêm qua biến môi trường LINKS_JSON (sống sót khi Render xoá ổ đĩa)
// Ví dụ: LINKS_JSON={"a1b2c3":{"target":"https://facebook.com","note":"test"}}
function loadLinks() {
  const fromFile = readJson(LINKS_FILE, {});
  let fromEnv = {};
  if (process.env.LINKS_JSON) {
    try { fromEnv = JSON.parse(process.env.LINKS_JSON); } catch (e) { console.error('LINKS_JSON sai định dạng:', e.message); }
  }
  return { ...fromEnv, ...fromFile };
}
if (!fs.existsSync(LINKS_FILE)) {
  writeJson(LINKS_FILE, { demo01: { target: DEFAULT_TARGET, note: 'Link mẫu', created: new Date().toISOString() } });
}

function newId() {
  // 6 ký tự hex ngẫu nhiên, ví dụ a1b2c3 (16^6 ≈ 16,7 triệu tổ hợp)
  const links = loadLinks();
  let id;
  do { id = crypto.randomBytes(3).toString('hex'); } while (links[id]);
  return id;
}

function isValidTarget(url) {
  try { const u = new URL(url); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
}

// ---------- xác định IP client ----------
// Sau proxy (Render/Railway/Cloudflare), IP thật nằm trong header.
// Ưu tiên header do hạ tầng tự gắn (khó giả mạo hơn), rồi tới phần tử đầu của X-Forwarded-For.
function clientIp(req) {
  const h = req.headers;
  const xff = (h['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  const ip = h['true-client-ip'] || h['cf-connecting-ip'] || h['x-real-ip'] || xff[0] || req.socket.remoteAddress || '';
  return { ip: ip.replace(/^::ffff:/, ''), xffChain: xff };
}

// Bot xem trước link (Facebook/Messenger/Zalo...) — IP của bot là IP máy chủ Facebook, KHÔNG phải người dùng
const BOT_RE = /facebookexternalhit|facebot|facebookcatalog|meta-externalagent|zalo|telegrambot|twitterbot|slackbot|discordbot|whatsapp|googlebot|bingbot|skypeuripreview|linkedinbot|bot|crawler|spider|preview/i;

// ---------- ghi log click ----------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

app.get('/t/:id', (req, res) => {
  const links = loadLinks();
  const link = links[req.params.id];
  const target = link ? link.target : DEFAULT_TARGET;
  const { ip, xffChain } = clientIp(req);
  const ua = req.get('user-agent') || '';
  const h = req.headers;

  // Chỉ lưu những header phục vụ nhận dạng thiết bị — KHÔNG lưu cookie, authorization, v.v.
  const entry = {
    time: new Date().toISOString(),
    id: req.params.id,
    known: Boolean(link),
    ip,
    xff: xffChain,
    ua,
    bot: BOT_RE.test(ua),
    headers: {
      'accept-language': h['accept-language'] || null,
      referer: h['referer'] || null,
      'sec-ch-ua-platform': h['sec-ch-ua-platform'] || null,
      'sec-ch-ua-mobile': h['sec-ch-ua-mobile'] || null,
      'sec-ch-ua-model': h['sec-ch-ua-model'] || null,
    },
  };
  try { fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n'); } catch (e) { console.error('Lỗi ghi log:', e.message); }
  console.log('[click]', entry.time, entry.id, entry.ip, entry.bot ? '(bot)' : '');

  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  res.redirect(302, target);
});

app.get('/', (req, res) => res.status(404).send('Not found'));
app.get('/healthz', (req, res) => res.send('ok'));

// ---------- basic auth cho /admin ----------
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function basicAuth(req, res, next) {
  if (!ADMIN_USER || !ADMIN_PASS) {
    return res.status(503).send('Chưa đặt biến môi trường ADMIN_USER / ADMIN_PASS — trang admin bị khoá.');
  }
  const [scheme, encoded] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Basic' && encoded) {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const i = decoded.indexOf(':');
    const u = decoded.slice(0, i), p = decoded.slice(i + 1);
    if (i > 0 && safeEqual(u, ADMIN_USER) && safeEqual(p, ADMIN_PASS)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="admin", charset="UTF-8"');
  res.status(401).send('Cần đăng nhập');
}
app.use('/admin', basicAuth, (req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Robots-Tag', 'noindex'); next(); });
app.use(express.urlencoded({ extended: false }));

// ---------- tra vị trí IP (ip-api.com, miễn phí, 15 batch/phút) ----------
const geoCache = readJson(GEO_CACHE_FILE, {});
function isPrivateIp(ip) {
  return !ip || ip === '::1' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|fc|fd|fe80)/i.test(ip);
}
async function lookupGeo(ips) {
  const need = [...new Set(ips)].filter(ip => !geoCache[ip] && !isPrivateIp(ip)).slice(0, 100);
  if (need.length) {
    try {
      const r = await fetch('http://ip-api.com/batch?fields=status,query,country,regionName,city,isp,org,as,mobile,proxy,hosting&lang=vi', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(need),
        signal: AbortSignal.timeout(5000),
      });
      if (r.ok) {
        for (const g of await r.json()) if (g.status === 'success') geoCache[g.query] = { ...g, at: Date.now() };
        writeJson(GEO_CACHE_FILE, geoCache);
      }
    } catch (e) { console.error('ip-api lỗi:', e.message); }
  }
  return geoCache;
}

// ---------- so khớp IP nhà ----------
function ipPrefix(ip) {
  // IPv4: so nguyên địa chỉ. IPv6: so 4 nhóm đầu (/64) — các máy cùng mạng nhà thường chung /64.
  if (!ip) return '';
  if (ip.includes(':')) return ip.toLowerCase().split(':').slice(0, 4).join(':');
  return ip;
}
function homeIps() {
  const fromEnv = (process.env.HOME_IP || '').split(',').map(s => s.trim()).filter(Boolean);
  const saved = readJson(HOME_FILE, { ips: [] }).ips || [];
  return [...new Set([...fromEnv, ...saved])];
}

// ---------- HTML ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(title, body) {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title><style>
body{font-family:system-ui,Segoe UI,Roboto,sans-serif;margin:0;padding:16px;background:#f6f7f9;color:#1d2330}
h1{font-size:20px;margin:0 0 12px} a{color:#0b5bd3}
nav a{margin-right:14px;font-weight:600}
.card{background:#fff;border:1px solid #dde1e7;border-radius:8px;padding:12px;margin:12px 0}
table{border-collapse:collapse;width:100%;background:#fff;font-size:13px}
th,td{border:1px solid #dde1e7;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#eef1f5;position:sticky;top:0}
tr.home td{background:#ffe9b3} tr.bot td{color:#8a8f98;background:#f3f3f3}
.tag{display:inline-block;padding:1px 6px;border-radius:4px;font-size:11px;font-weight:700;margin:1px 2px 1px 0}
.t-home{background:#f5a623;color:#fff}.t-bot{background:#9aa1ab;color:#fff}.t-mob{background:#3b82f6;color:#fff}.t-vpn{background:#d0021b;color:#fff}.t-host{background:#7b61ff;color:#fff}
code{background:#eef1f5;padding:1px 4px;border-radius:3px;word-break:break-all}
.wrap{overflow-x:auto} input[type=text],input[type=url]{padding:6px;width:min(420px,100%)} button{padding:6px 12px}
small{color:#5b6270}
</style></head><body><nav><a href="/admin">Bảng click</a><a href="/admin/ip">IP của tôi</a><a href="/admin/export">Tải log</a></nav>${body}</body></html>`;
}

function readClicks() {
  if (!fs.existsSync(LOG_FILE)) return [];
  return fs.readFileSync(LOG_FILE, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

function deviceText(ua, ch) {
  const r = new UAParser(ua).getResult();
  const dev = [r.device.vendor, r.device.model].filter(Boolean).join(' ') || (ch['sec-ch-ua-model'] || '').replace(/"/g, '');
  const os = [r.os.name, r.os.version].filter(Boolean).join(' ');
  const br = [r.browser.name, r.browser.version && r.browser.version.split('.')[0]].filter(Boolean).join(' ');
  const inApp = /FBAN|FBAV|FB_IAB|FBIOS/.test(ua) ? 'Trong app Facebook' : /Messenger|MESSENGER/.test(ua) ? 'Trong app Messenger' : /Zalo/i.test(ua) ? 'Trong app Zalo' : '';
  const type = r.device.type === 'mobile' ? 'Điện thoại' : r.device.type === 'tablet' ? 'Máy tính bảng' : 'Máy tính/Khác';
  return { type, dev, os, br, inApp };
}

app.get('/admin', async (req, res) => {
  const clicks = readClicks().reverse();
  const geo = await lookupGeo(clicks.map(c => c.ip));
  const home = homeIps().map(ipPrefix);
  const links = loadLinks();
  const base = `${req.protocol}://${req.get('host')}`;

  const rows = clicks.map(c => {
    const g = geo[c.ip];
    const d = deviceText(c.ua, c.headers || {});
    const isHome = home.includes(ipPrefix(c.ip));
    const tags = [
      isHome && '<span class="tag t-home">TRÙNG IP NHÀ</span>',
      c.bot && '<span class="tag t-bot">BOT xem trước</span>',
      g?.mobile && '<span class="tag t-mob">Mạng di động</span>',
      g?.proxy && '<span class="tag t-vpn">VPN/Proxy</span>',
      g?.hosting && '<span class="tag t-host">Máy chủ/Datacenter</span>',
    ].filter(Boolean).join('');
    const loc = isPrivateIp(c.ip) ? '<small>IP nội bộ (chạy local)</small>' : g ? `${esc([g.city, g.regionName, g.country].filter(Boolean).join(', '))}<br><small>${esc(g.isp)} · ${esc(g.as)}</small>` : '<small>chưa tra được</small>';
    const when = new Date(c.time).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    return `<tr class="${isHome ? 'home' : ''} ${c.bot ? 'bot' : ''}">
<td>${esc(when)}</td><td><code>${esc(c.id)}</code>${c.known ? '' : '<br><small>(id lạ)</small>'}</td>
<td><code>${esc(c.ip)}</code>${c.xff && c.xff.length > 1 ? `<br><small>chuỗi: ${esc(c.xff.join(' → '))}</small>` : ''}<br>${tags}</td>
<td>${loc}</td>
<td><b>${esc(d.type)}</b> ${esc(d.dev)}<br>${esc(d.os)} · ${esc(d.br)}${d.inApp ? `<br><small>${esc(d.inApp)}</small>` : ''}<br><small>Ngôn ngữ: ${esc(c.headers?.['accept-language'] || '-')}</small></td>
<td><small style="word-break:break-all">${esc(c.ua)}</small></td></tr>`;
  }).join('');

  const linkRows = Object.entries(links).map(([id, l]) => {
    const n = clicks.filter(c => c.id === id && !c.bot).length;
    return `<tr><td><code>${esc(base)}/t/${esc(id)}</code></td><td>${esc(l.note || '')}</td><td><small>${esc(l.target)}</small></td><td>${n}</td></tr>`;
  }).join('');

  res.send(page('Link Tracker — Admin', `
<h1>Bảng các lần click (${clicks.length})</h1>
<div class="card"><b>IP nhà đã lưu:</b> ${homeIps().map(i => `<code>${esc(i)}</code>`).join(' ') || '<small>chưa có — vào tab “IP của tôi” bằng WiFi nhà để lưu</small>'}
<br><small>Dòng nền vàng = trùng IP nhà. Dòng xám = bot xem trước link (bỏ qua, không phải người thật).</small></div>
<div class="wrap"><table><thead><tr><th>Thời gian (giờ VN)</th><th>Link</th><th>IP</th><th>Vị trí ước lượng / Nhà mạng</th><th>Thiết bị</th><th>User-Agent đầy đủ</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6">Chưa có click nào.</td></tr>'}</tbody></table></div>
<h1 style="margin-top:24px">Các link</h1>
<div class="card"><form action="/admin/create" method="get">
<input type="url" name="target" placeholder="URL đích, ví dụ https://facebook.com/..." required>
<input type="text" name="note" placeholder="Ghi chú (gửi cho ai)">
<button>Tạo link mới</button></form></div>
<div class="wrap"><table><thead><tr><th>Link theo dõi</th><th>Ghi chú</th><th>Chuyển tới</th><th>Click người (trừ bot)</th></tr></thead><tbody>${linkRows}</tbody></table></div>`));
});

app.get('/admin/create', (req, res) => {
  const target = String(req.query.target || '');
  if (!isValidTarget(target)) return res.status(400).send(page('Lỗi', '<h1>URL đích không hợp lệ</h1><p>Phải bắt đầu bằng http:// hoặc https://</p>'));
  const id = newId();
  const fileLinks = readJson(LINKS_FILE, {});
  fileLinks[id] = { target, note: String(req.query.note || '').slice(0, 200), created: new Date().toISOString() };
  writeJson(LINKS_FILE, fileLinks);
  const url = `${req.protocol}://${req.get('host')}/t/${id}`;
  if (req.query.format === 'json') return res.json({ id, url, target });
  res.send(page('Đã tạo link', `<h1>Đã tạo link</h1><div class="card"><p>Link theo dõi:</p><p><code>${esc(url)}</code></p>
<p><small>Chuyển tới: ${esc(target)}</small></p><p><a href="/admin">← Về bảng</a></p></div>`));
});

app.get('/admin/ip', async (req, res) => {
  const { ip } = clientIp(req);
  let serverIp = 'không lấy được';
  try { serverIp = (await (await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(5000) })).json()).ip; } catch {}
  const g = (await lookupGeo([ip]))[ip];
  res.send(page('IP của tôi', `
<h1>IP công cộng</h1>
<div class="card"><p><b>IP của thiết bị đang mở trang này:</b> <code>${esc(ip)}</code></p>
${g ? `<p><small>${esc([g.city, g.regionName, g.country].filter(Boolean).join(', '))} · ${esc(g.isp)}</small></p>` : ''}
<p><small>Mở trang này bằng điện thoại/máy tính đang bắt <b>WiFi nhà</b> (tắt 4G, tắt VPN) → đây chính là IP nhà.</small></p>
<form method="post" action="/admin/home-ip"><input type="hidden" name="ip" value="${esc(ip)}"><button>Lưu IP này làm IP nhà</button></form>
<form method="post" action="/admin/home-ip" style="margin-top:8px"><input type="hidden" name="clear" value="1"><button>Xoá danh sách IP nhà</button></form></div>
<div class="card"><p><b>IP của server tracker:</b> <code>${esc(serverIp)}</code></p>
<p><small>Đây là IP máy chủ Render/Railway, <b>không dùng để so sánh</b> — chỉ để kiểm tra server có mạng ra ngoài.</small></p></div>`));
});

app.post('/admin/home-ip', (req, res) => {
  const cur = readJson(HOME_FILE, { ips: [] });
  if (req.body.clear) cur.ips = [];
  else if (req.body.ip && !cur.ips.includes(req.body.ip)) cur.ips.push(String(req.body.ip).slice(0, 64));
  writeJson(HOME_FILE, cur);
  res.redirect(303, '/admin');
});

app.get('/admin/export', (req, res) => {
  if (!fs.existsSync(LOG_FILE)) return res.status(404).send('Chưa có log');
  res.download(LOG_FILE, `clicks-${new Date().toISOString().slice(0, 10)}.jsonl`);
});

app.listen(PORT, () => {
  console.log(`Link tracker chạy tại http://localhost:${PORT}`);
  console.log(`Dữ liệu lưu tại: ${DATA_DIR}`);
  if (!ADMIN_USER || !ADMIN_PASS) console.warn('CẢNH BÁO: chưa đặt ADMIN_USER/ADMIN_PASS → /admin bị khoá.');
});
