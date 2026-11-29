# Link Tracker: ghi IP và thiết bị người click

Khi có người mở link `https://<domain>/t/<id>`, server ghi lại **thời gian, IP công cộng, User-Agent (thiết bị)** rồi chuyển ngay (302) sang URL đích, ví dụ facebook.com. Người click chỉ thấy trang đích hiện ra.

## ⚠️ Giới hạn cần biết trước

| # | Giới hạn | Hệ quả |
|---|---|---|
| 1 | Chỉ ghi được **IP công cộng** của mạng | Mọi máy dùng chung WiFi nhà đều ra **cùng 1 IP**, nên hệ thống **không phân biệt được ai trong nhà**. Muốn đoán người thì xem thêm cột *Thiết bị* (iPhone hay Samsung, model nào). |
| 2 | Người click dùng **4G/5G hoặc VPN** | IP thuộc nhà mạng hoặc máy chủ VPN, **không phản ánh vị trí thực**. IP 4G của Viettel/Vina/Mobi dùng chung cho hàng nghìn thuê bao (CGNAT). |
| 3 | **Không biết tài khoản Facebook nào** click | Chỉ biết thiết bị/IP đã mở link. Link có thể bị chuyển tiếp cho người khác. |
| 4 | **Bot xem trước** của Facebook/Messenger/Zalo | Khi dán link vào tin nhắn, máy chủ Facebook tự mở link để tạo ảnh xem trước. Dòng này có IP của Facebook và được đánh dấu **BOT xem trước** (nền xám), nên **bỏ qua**. |
| 5 | IP nhà **thay đổi** | Viettel/VNPT/FPT cấp IP động, khởi động lại modem là đổi IP. Phải lưu IP nhà **ngay thời điểm gửi link** và kiểm tra lại sau đó. |
| 6 | **Không có giá trị pháp lý** | Đây chỉ là dữ liệu tham khảo cá nhân. Muốn xác minh chính thức phải qua cơ quan công an, họ mới có quyền yêu cầu nhà mạng/Meta cung cấp dữ liệu. |
| 7 | Vị trí theo IP chỉ **ước lượng** | Thường chỉ đúng tới cấp tỉnh/thành, có khi lệch sang tỉnh khác. Không dùng để xác định địa chỉ nhà. |

> IP và thông tin thiết bị là **dữ liệu cá nhân** theo Nghị định 13/2023/NĐ-CP. Chỉ dùng cho mục đích tự kiểm tra, không công khai, không chia sẻ, và xoá log khi xong việc.

---

## 1. Chạy thử trên máy (tuỳ chọn)

```bash
cd link-tracker
npm install
ADMIN_USER=cuong ADMIN_PASS=matkhau_manh PORT=3000 npm start
```
- Admin: http://localhost:3000/admin
- Link mẫu: http://localhost:3000/t/demo01

## 2. Deploy miễn phí lên Render.com (khuyên dùng)

1. Đăng nhập https://render.com bằng tài khoản GitHub.
2. **New → Web Service**, chọn repo `app-keo-dien-ac`, nhánh có code này.
3. Điền:
   - **Root Directory:** `link-tracker`
   - **Runtime:** Node · **Build Command:** `npm install` · **Start Command:** `npm start`
   - **Instance Type:** Free
4. Mục **Environment Variables** → *Add Environment Variable*:

   | Key | Value |
   |---|---|
   | `ADMIN_USER` | tên đăng nhập admin, ví dụ `cuong` |
   | `ADMIN_PASS` | mật khẩu **≥ 12 ký tự**, không dùng lại mật khẩu khác |
   | `DEFAULT_TARGET` | `https://facebook.com` (trang chuyển tới khi id lạ) |
   | `HOME_IP` | (tuỳ chọn) IP nhà, nhiều IP cách nhau bằng dấu phẩy |
   | `LINKS_JSON` | (tuỳ chọn) xem mục 4 |

5. Bấm **Create Web Service** và chờ khoảng 2–3 phút. Domain public hiện ở đầu trang, dạng `https://link-tracker-xxxx.onrender.com`.
6. Thử: mở `https://link-tracker-xxxx.onrender.com/admin` và đăng nhập.

> Cách nhanh hơn: repo đã có sẵn file `render.yaml` ở thư mục gốc. Vào **New → Blueprint**, chọn repo, rồi nhập `ADMIN_USER`/`ADMIN_PASS` khi được hỏi.

**Lưu ý free tier Render:**
- Server **ngủ sau 15 phút** không có truy cập. Lần click đầu tiên phải chờ khoảng 30–50 giây mới chuyển trang (vẫn ghi log bình thường), nên người click có thể thấy chậm.
- **Ổ đĩa bị xoá** mỗi lần server khởi động lại hoặc deploy lại, mất cả log lẫn các link tạo qua web. Vì vậy:
  - Xem `/admin` và bấm **Tải log** ngay sau khi có click.
  - Khai báo link cố định qua biến `LINKS_JSON` (mục 4), vì link khai báo kiểu này không bị mất.

## 3. Phương án khác: Railway

1. https://railway.app → **New Project → Deploy from GitHub repo**, chọn repo.
2. Vào service → **Settings → Root Directory** = `link-tracker`.
3. **Variables**: thêm `ADMIN_USER`, `ADMIN_PASS`, `DEFAULT_TARGET` giống bảng trên.
4. **Settings → Networking → Generate Domain** để lấy domain dạng `xxx.up.railway.app`.
5. Muốn log **không bị mất**: thêm **Volume** gắn vào `/data`, rồi đặt biến `DATA_DIR=/data`.

Railway chỉ cho dùng thử miễn phí (credit $5), hết credit thì phải trả phí. Bù lại server không ngủ và có ổ đĩa lâu dài.

| | Render free | Railway |
|---|---|---|
| Chi phí | 0đ | Credit dùng thử, sau đó khoảng $5/tháng |
| Ngủ khi rảnh | Có (15 phút) | Không |
| Giữ log khi restart | Không | Có (nếu gắn Volume) |

## 4. Tạo link theo dõi

**Cách 1, trên web:** vào `/admin`, mục *Các link*, nhập URL đích và ghi chú, bấm **Tạo link mới**. Link có dạng `https://<domain>/t/a1b2c3` (6 ký tự ngẫu nhiên).

**Cách 2, qua URL:** `https://<domain>/admin/create?target=https://facebook.com/...&note=gui_nick_X`

**Cách 3, cố định (không mất khi Render restart):** đặt biến môi trường
```
LINKS_JSON={"k7m2q9":{"target":"https://facebook.com","note":"gửi nick ẩn danh"}}
```
Nên dùng mỗi link cho **một người nhận** để biết chính xác ai đã click.

**Mẹo:** đặt URL đích là một trang có nội dung hợp lý với tin nhắn (bài báo, bài đăng). Người nhận sẽ chỉ thấy trang đó.

## 5. Quy trình sử dụng và cách đọc kết quả

### Bước 1: Lưu IP nhà (làm ngay trước khi gửi link)
1. Dùng điện thoại hoặc máy tính **đang bắt WiFi nhà**, **tắt 4G và VPN**.
2. Mở `https://<domain>/admin/ip`. Dòng *IP của thiết bị đang mở trang này* chính là IP nhà. Bấm **Lưu IP này làm IP nhà**.
3. Đối chiếu thêm: mở https://www.whatsmyip.org trên cùng máy, số IP phải giống nhau.
4. Nếu nhà có 2 mạng (ví dụ Viettel + FPT) thì lưu cả hai.

> Trang `/admin/ip` có hiện thêm *IP của server tracker*. Đó là IP máy chủ Render, **không dùng để so sánh**.

### Bước 2: Gửi link cho tài khoản ẩn danh
Gửi link `/t/<id>` qua Messenger. Messenger sẽ tạo ngay 1–2 dòng **BOT xem trước** (nền xám). Đây là máy chủ Facebook, chưa phải người click.

### Bước 3: Đọc bảng `/admin`

| Cột | Ý nghĩa | Cách đọc |
|---|---|---|
| **Thời gian (giờ VN)** | Lúc link được mở | Đối chiếu với giờ người trong nhà đang online hay đang làm gì |
| **Link** | id của link | Biết link nào (gửi cho ai) được mở. *(id lạ)* = ai đó gõ id không tồn tại |
| **IP** | IP công cộng của người click | Nhãn **TRÙNG IP NHÀ** (nền vàng) = mở từ mạng nhà mình. *chuỗi* = các IP proxy trung gian |
| **Vị trí ước lượng / Nhà mạng** | Tỉnh/thành và ISP (từ ip-api.com) | Nhãn **Mạng di động** = 4G/5G, vị trí không tin được. **VPN/Proxy** hoặc **Máy chủ/Datacenter** = đang che IP |
| **Thiết bị** | Loại máy, hãng/model, hệ điều hành, trình duyệt | *Trong app Facebook/Messenger* = bấm từ trong app. Model máy (ví dụ Samsung SM-A546E) giúp đối chiếu với điện thoại của từng người trong nhà. iPhone **không** tiết lộ model cụ thể |
| **User-Agent đầy đủ** | Chuỗi gốc trình duyệt gửi lên | Dùng khi cần soi kỹ phiên bản app/hệ điều hành |

### Bước 4: Kết luận thế nào

| Kết quả | Diễn giải |
|---|---|
| Dòng người thật (không phải bot) **trùng IP nhà** | Link được mở **từ mạng WiFi nhà**: có thể là người trong nhà, nhưng cũng có thể là khách đang dùng WiFi nhà. Xem thêm cột thiết bị và giờ. |
| IP khác, nhãn **Mạng di động** | Mở bằng 4G. Không kết luận được, người trong nhà vẫn có thể đang dùng 4G. |
| IP khác, tỉnh khác, nhà mạng cố định | Khả năng cao **không phải** từ mạng nhà ở thời điểm đó. |
| Chỉ có dòng BOT | Người nhận **chưa bấm** link. |
| Nhãn **VPN/Proxy** | Người click đang che IP, nên không có kết luận. |

Muốn tăng độ tin cậy thì gửi link vào nhiều thời điểm khác nhau. Nếu nhiều lần đều trùng IP nhà và trùng loại máy với một người cụ thể, khả năng mới đáng kể.

## 6. Bảo mật và dọn dẹp

- `/admin` bắt buộc đăng nhập (Basic Auth). Nếu thiếu `ADMIN_USER`/`ADMIN_PASS` thì trang bị khoá.
- Log chỉ lưu: thời gian, IP, User-Agent, ngôn ngữ trình duyệt, referer, client-hints. **Không lưu cookie**, không lưu header xác thực.
- Xong việc: tải log về nếu cần, rồi **xoá service** trên Render/Railway để huỷ toàn bộ dữ liệu.

## Cấu trúc file

```
link-tracker/
├── server.js        # toàn bộ ứng dụng
├── package.json     # express, ua-parser-js
└── data/            # tự tạo khi chạy
    ├── links.json   # danh sách link
    ├── clicks.jsonl # log click (mỗi dòng 1 JSON)
    ├── home.json    # IP nhà đã lưu
    └── geo-cache.json
```
