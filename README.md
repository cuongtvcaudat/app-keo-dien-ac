# Gọi Nhanh (bản 0.2, chỉ gọi điện thoại thường)

Nói "trợ lý ơi, gọi cho Bình". App đọc "Đang gọi Bình", chờ 2,5 giây rồi gọi. Nói "thôi" để hủy.

## Dựng file cài (APK)
- Android Studio: mở thư mục này, chờ đồng bộ, chọn Build > Build APK(s). Nếu được hỏi, dùng Gradle 8.9 và JDK 17.
- Hoặc GitHub: đẩy lên một kho riêng, tab Actions tự dựng, tải GoiNhanh-apk.

## Dùng lần đầu
Bấm lần lượt nút 1, 2, 3 trong app rồi bấm Bật. Khởi động lại máy thì phải mở app bấm Bật lại.

## Tình trạng
Đã kiểm thử phần tách lệnh và tìm tên. Bản 0.1 đã cài và gọi được một lần trên máy Oppo; bản 0.2 xử lý lỗi app bị tắt sau đó, chưa thử lại trên máy.
