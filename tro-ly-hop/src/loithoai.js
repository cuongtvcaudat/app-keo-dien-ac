// Đọc lời thoại dán tay hoặc file .vtt/.txt tải từ Zoom.
const MOC = /^(?:\d+:)?\d{1,2}:\d{2}[.,]\d{3}\s+-->/;

// Zoom "Save transcript": "[Tên] 09:00:12" (hoặc "Tên 09:00:12") rồi nội dung ở các dòng sau.
const DAU_ZOOM = /^(?:\[([^\]]{1,60})\]|([^:.,;!?\[\]]{1,60}?))\s+\d{1,2}:\d{2}:\d{2}(?:\s*[AP]M)?$/i;

export function docLoiThoai(vanBan) {
  const dau = vanBan.replace(/^\uFEFF/, '').split(/\r?\n/).map((s) => s.trim());
  if (dau.filter((s) => DAU_ZOOM.test(s)).length) {
    const ds = [];
    for (const s of dau) {
      const m = DAU_ZOOM.exec(s);
      if (m) ds.push({ ten: (m[1] || m[2]).trim(), text: '' });
      else if (s) { if (!ds.length) ds.push({ ten: '', text: '' }); ds.at(-1).text += `${ds.at(-1).text ? ' ' : ''}${s}`; }
    }
    return ds.filter((c) => c.text);
  }
  const kq = [];
  const laVtt = /^\uFEFF?WEBVTT/.test(vanBan);
  let sauMoc = false;
  for (const dong of vanBan.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const s = dong.trim();
    if (!s) { sauMoc = false; continue; }
    if (MOC.test(s)) { sauMoc = true; continue; }
    if (laVtt && !sauMoc) continue; // tiêu đề, số thứ tự, ghi chú
    const v = /^<v\s+([^>]+)>(.*?)(?:<\/v>)?$/.exec(s);
    // Tên người nói: tối đa 60 ký tự, không chứa dấu câu, theo sau là ": "
    const m = v || /^([^:.,;!?]{1,60}):\s+(.+)$/.exec(s);
    if (m) kq.push({ ten: m[1].trim(), text: m[2].trim() });
    else kq.push({ ten: '', text: s });
  }
  return kq;
}
