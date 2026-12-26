# Trợ lý họp Zoom

Trước họp nạp file Word đầu việc → trong họp trợ lý nghe lời thoại từng người → Claude Code chạy ngầm rút kết luận của chủ trì → tự cập nhật file Word và lập biên bản họp.

Chưa làm: nối sang web theo dõi tiến độ.

## Cài một lần (Windows)

Mở **PowerShell** (bấm phím Windows, gõ `powershell`, Enter), dán lệnh này rồi Enter:

```powershell
irm https://raw.githubusercontent.com/cuongtvcaudat/app-keo-dien-ac/claude/keen-cray-vyo84d/tro-ly-hop/cai-dat.ps1 | iex
```

Lệnh tự tải app, Node.js riêng cho app, Claude Code (hỏi đăng nhập một lần) và tạo biểu tượng **Tro ly hop** trên màn hình chính. Không cần quyền quản trị. Chạy lại lệnh này để cập nhật, dữ liệu cũ giữ nguyên. App nằm ở `%LOCALAPPDATA%\TroLyHop`. Cần có sẵn Google Chrome 135 trở lên.

Máy khác Windows: `npm install`, `npm start`, rồi mở địa chỉ trên bằng Chrome.

## Cách dùng chính: nghe họp ngay trên máy (không tốn thêm phí)

Không cần mua RTMS, không cần chủ phòng bấm cho phép trong Zoom, dùng được cả với họp do người khác tạo.

1. Tạo cuộc họp trong app: nạp file Word hoặc gõ đầu việc, ghi tên chủ trì.
2. Báo mọi người biết cuộc họp có ghi lời thoại.
3. Vào họp Zoom trên máy đó như bình thường.
4. Bấm **Nghe họp trên máy này** → chọn **Toàn bộ màn hình** → bật **Chia sẻ cả âm thanh hệ thống** → Chia sẻ. App chỉ lấy tiếng, không lưu hình.
5. Thấy vạch "Tiếng Zoom" nhảy và chữ hiện ra là được. Giữ trang mở đến hết họp.
6. Bấm **Kết thúc và lập biên bản**, đọc lại rồi tải file.

Micro của app độc lập với nút tắt tiếng của Zoom: muốn nói riêng thì bấm **Tắt micro** trong app.

### Họp trực tiếp tại phòng

Khi tạo cuộc họp, chọn hình thức **Họp trực tiếp tại phòng**. Đặt máy gần người nói, bấm **Nghe họp trên máy này**, cho phép micro. Không cần chia sẻ màn hình. Biên bản ghi "Hình thức: Họp trực tiếp". Một micro thu chung nên không biết chắc ai nói: chủ trì nên gọi tên khi giao việc.

### Điểm danh

Không cần nhập trước. Đầu buổi, chủ trì gọi từng tên, chờ trả lời rồi nhắc lại ("Hùng có mặt", "Tuấn vắng, có phép"), và nói tổng số nếu muốn biết còn thiếu bao nhiêu ("triệu tập 12 người"). Trợ lý tự lập danh sách, điền Có mặt, Vắng hoặc Chưa xác nhận (không nghe thấy trả lời) và ghi vào biên bản. Nếu nhập sẵn **Thành phần triệu tập** khi tạo cuộc họp thì trợ lý chỉ ra được cả người quên gọi tên. Sửa tay được. Trợ lý nhận ra người qua tên được gọi, không nhận ra giọng nói.

### Muốn biên bản có đúng tên người nói

Cách nghe trên máy không biết chắc ai đang nói, trợ lý đoán qua xưng hô. Nếu phòng họp có bật phụ đề và cho phép lưu: trước khi rời họp, bấm **Save transcript** trong Zoom. File nằm trong `Documents\Zoom`. Sau khi kết thúc, tải file đó vào mục **Dán lời thoại**, đánh dấu **Thay toàn bộ lời thoại đang có**: app lập lại biên bản theo bản có tên.

## Cách nâng cao, trả phí: nghe qua Zoom RTMS

Có tên người nói ngay trong lúc họp, không cần bật chia sẻ âm thanh. Không bắt buộc.

### Vì sao không phải là một "người" trong danh sách tham dự

Bộ Meeting SDK của Zoom ghi rõ không hỗ trợ bot và trợ lý ghi biên bản, và chỉ sang **RTMS**. Với RTMS, trợ lý chạy dưới dạng ứng dụng trong cuộc họp: Zoom hiện biểu tượng ứng dụng đang hoạt động và gửi lời thoại kèm tên người nói.

### Điều kiện

| Điều kiện | Ghi chú |
|---|---|
| Tài khoản Zoom trả phí | Tài khoản Basic (miễn phí) bị từ chối |
| Đã mua RTMS (Zoom Developer Pack) | Tính theo phút họp. Xem giá hiện hành trên trang Zoom trước khi mua |
| Anh có mặt trong cuộc họp bằng đúng tài khoản đã kết nối | Bắt buộc |
| Họp do người khác tạo | Anh phải có tên trong lời mời, và chủ phòng phải bấm cho phép |

### Cài đặt một lần

1. Cài [ngrok](https://ngrok.com), lấy tên miền cố định trong tài khoản, chạy: `ngrok http --url=TEN-MIEN 3001`
   Chỉ mở cổng **3001**. Không mở cổng 3000: đó là bảng điều khiển, không có mật khẩu.
2. Vào [marketplace.zoom.us](https://marketplace.zoom.us) → Develop → Build App → **General App** → **User-managed**.
   - OAuth Redirect URL: `https://TEN-MIEN/zoom/callback`
   - Scopes: `meeting:read:meeting_transcript`, `meeting:update:participant_rtms_app_status`
3. Sao chép `.env.example` thành `.env`, điền Client ID, Client Secret, Secret Token (mục Features → Access), `PUBLIC_URL=https://TEN-MIEN`, rồi `npm start`.
4. Quay lại app Zoom, bật Event Subscription với địa chỉ `https://TEN-MIEN/zoom/webhook`, bấm Validate, chọn các sự kiện `meeting.rtms_started`, `meeting.rtms_stopped`, `rtms.request_status`.
5. Quản trị viên Zoom: Account Settings → Zoom Apps → bật RTMS và cho phép app này.
6. Trên bảng điều khiển bấm **Kết nối Zoom**.

### Mỗi cuộc họp

1. Tạo cuộc họp, nạp file Word, dán link Zoom, ghi tên chủ trì đúng như tên hiển thị trong Zoom.
2. Báo mọi người biết cuộc họp có ghi lời thoại.
3. Vào họp Zoom, bấm **Cho trợ lý vào họp**.
4. Đầu việc cập nhật khoảng mỗi phút. Ô nào sửa tay thì trợ lý không ghi đè.
5. Bấm **Kết thúc và lập biên bản**, đọc lại rồi tải file. Bấm **Căn cứ** để xem câu nói gốc của từng kết luận.

## File Word đầu việc

Bảng cần dòng tiêu đề có cột **Nội dung công việc** (hoặc Đầu việc, Hạng mục) và ít nhất một cột: Người phụ trách, Thời hạn, Tiến độ, Kết luận. Định dạng gốc được giữ. Có nút tải file mẫu.

Chương trình cập nhật một bản sao trên máy, file gốc của anh không bị sửa. Tải bản mới bằng nút **Tải file đầu việc**.

## Lưu ý

- **Phải đọc lại biên bản trước khi ký.** Nhận dạng tiếng Việt có thể sai tên riêng, số liệu.
- Khi nghe trên máy, âm thanh được Chrome gửi tới Google để nhận giọng nói; lời thoại dạng chữ được gửi tới Claude. Kiểm tra quy định bảo mật đơn vị trước khi dùng cho họp nội bộ nhạy cảm.
- Claude Code dùng hạn mức gói Claude của anh. Hết hạn mức thì lời thoại vẫn được lưu, phân tích sẽ thử lại sau.
- "Thứ Sáu tuần này" được tính theo ngày trợ lý bắt đầu nghe; nếu chỉ dán lời thoại thì tính theo ngày tạo cuộc họp.
- Câu có chữ "không" cần đọc kỹ: máy có thể nghe tên Hùng thành "không". App nhắc ở từng đầu việc, bấm **Căn cứ** để xem câu gốc.
- App báo khi loa hoặc micro không có tiếng, giữ phần đang nói dở mỗi 5 giây, và đợi ghi nốt câu cuối khi bấm kết thúc.
- Dữ liệu nằm trong `data/`, khoá nằm trong `.env`. Cả hai không được đưa lên git (repo này công khai).

## Kiểm thử

`npm test` chạy với máy chủ Zoom giả lập: chữ ký, nối luồng, rớt mạng, Zoom gửi lặp, sửa câu, ghi Word.
