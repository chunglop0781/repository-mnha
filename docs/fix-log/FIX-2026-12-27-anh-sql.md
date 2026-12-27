# Hiện ảnh trong bảng kết quả SQL (27/12/2026)

## Thay đổi
- `public/js/sqlGrid.js`: ô nhị phân `0x…` chứa ảnh BMP, JPG, PNG, GIF (kể cả ảnh bọc header OLE như Northwind)
  được hiện thành hình. Bấm vào ảnh (hoặc Enter) để xem lớn; bấm lại hoặc Esc để đóng.
  Ô không phải ảnh giữ nguyên dạng chữ.
- `public/css/code.css`: ảnh căn giữa ô, tối đa 160×110, giữ tỉ lệ; các ô cùng hàng căn giữa theo chiều dọc.
- `controllers/code.controller.js`: khi lưu lịch sử, không cắt ô `0x…` ở 2000 ký tự nếu tổng bảng còn trong 1 MB.

## Đã thử
- Vẽ 17 ảnh lấy từ `northwind.sql` bằng Chromium: cả 17 ảnh hiện được.
- `node --check` hai file JS đã sửa: không lỗi.

## Chưa thử
- Chưa chạy trọn luồng trên web thật (gõ lệnh SELECT, lưu, mở lại lịch sử).

## Lưu ý
- Lịch sử đã lưu trước bản này có thể giữ ảnh bị cắt: chạy lại câu lệnh để lưu mới.
- Nếu tổng kết quả vượt 1 MB thì lịch sử vẫn lưu như cũ (ảnh không hiện khi mở lại).
- Ảnh Northwind gốc ít màu nên trông hơi rỗ, không phải lỗi hiển thị.
