# Umami tự host cho Dalat Sports Hub

Thống kê truy cập **miễn phí, mã nguồn mở, không dùng cookie** — dữ liệu nằm trên server của anh, không gửi đi Google. Umami tự băm (hash) IP theo ngày, **không lưu IP thô**, nên nhẹ về pháp lý.

Gồm 2 phần:
- **Server Umami** (thư mục này) — anh tự dựng bằng Docker.
- **Script trong web** (`dalat-sports/index.html`) — đã gắn sẵn, chỉ cần điền 2 giá trị.

---

## A. Dựng server Umami (làm 1 lần)

Cần một **VPS/server có Docker** (anh làm hạ tầng nên phần này quen). Umami cần kèm 1 CSDL PostgreSQL — `docker-compose.yml` đã gồm sẵn cả hai.

```bash
cd analytics-umami
cp .env.example .env
# Đổi 2 giá trị trong .env cho ngẫu nhiên:
#   DB_PASSWORD, APP_SECRET   (tạo chuỗi:  openssl rand -base64 32)
nano .env

docker compose up -d          # kéo image và chạy nền
docker compose ps             # kiểm tra 2 dịch vụ "running"
```

- Mở `http://<ip-server>:3000`
- Đăng nhập lần đầu: **admin / umami** → vào *Settings → Profile* **đổi mật khẩu ngay**.

### Gắn tên miền + HTTPS (khuyên dùng)
Đặt sau nginx để có `https://analytics.tenanh.com` thay vì IP:3000.

```nginx
server {
    server_name analytics.tenanh.com;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
Chạy `certbot --nginx -d analytics.tenanh.com` để cấp SSL miễn phí.

> **Không có VPS?** Dựng Umami trên **Railway**: New Project → Deploy from GitHub → thêm service **PostgreSQL** → đặt biến `DATABASE_URL`, `DATABASE_TYPE=postgresql`, `APP_SECRET`. Railway cấp domain sẵn. (Railway hết credit dùng thử thì ~5$/tháng.)

## B. Thêm website vào Umami → lấy mã

1. Trong Umami: **Settings → Websites → Add website**.
2. Name: `Dalat Sports Hub`, Domain: tên miền web anh đang chạy (ví dụ `dalat-sports.vercel.app`).
3. Lưu xong, mở website đó → **Edit** → copy **Website ID** (dạng `xxxxxxxx-xxxx-...`).

## C. Bật script trong web

Mở `dalat-sports/index.html`, tìm dòng:

```js
window.__UMAMI = { url: '', websiteId: '' };
```

Điền vào:

```js
window.__UMAMI = {
  url: 'https://analytics.tenanh.com',               // server Umami ở bước A
  websiteId: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'   // mã ở bước B
};
```

Commit + đẩy lên (Vercel tự deploy lại). Xong. Chưa điền thì script tự tắt, web vẫn chạy.

## D. Xem báo cáo

Vào server Umami, chọn website **Dalat Sports Hub**:

| Mục | Cho biết |
|---|---|
| **Overview** | Số lượt xem, số khách, theo ngày/giờ |
| **Realtime** | Ai đang online ngay lúc này |
| **Pages** | Trang/màn hình nào được xem nhiều (đã bắt được cả route `#/vdv`, `#/hopdong`...) |
| **Referrers** | Khách đến từ đâu (Google, Facebook, link trực tiếp) |
| **Devices / Browsers / OS** | Máy tính hay điện thoại, trình duyệt, hệ điều hành |
| **Countries / Regions** | Vị trí ước lượng theo IP |

---

## Giới hạn (giống mọi công cụ analytics)

- Cho biết **khách nói chung** (bao nhiêu, ở đâu, máy gì), **không cho biết danh tính** một người cụ thể.
- Vị trí theo IP chỉ **ước lượng** (cấp tỉnh/thành), 4G/VPN sẽ lệch.
- Umami không dùng cookie và không lưu IP thô, nhưng IP vẫn là dữ liệu cá nhân theo **NĐ 13/2023/NĐ-CP**: nên để một dòng ở web *"Trang có thống kê truy cập ẩn danh"*. Script đã bật `data-do-not-track` để tôn trọng trình duyệt nào bật "Do Not Track".

## Dừng / xoá

```bash
docker compose down            # dừng, giữ dữ liệu
docker compose down -v         # dừng và XOÁ sạch dữ liệu thống kê
```
