# Xem nội dung .pkt/.pka trên web (2026-12-30)
- Mới: public/js/cisco/pka.js (giải mã trên trình duyệt), public/js/cisco/pkaView.js (hộp xem).
- Sửa: views/code/files.pug (nút "Xem"), docs/CISCO-PACKET-TRACER.md.
- Đã thử: .pka (PT 8.1.1) và .pkt (PT 9.0); file hỏng, cụt, rác; giao diện trên Chromium; 83 test của repo đạt. Chưa thử trên bản deploy thật.
- Chỉ xem: đề bài (chữ), dây nối, IP, running-config. Không chấm điểm, không hiện đáp án.
- Giả định: sơ đồ đang làm là PACKETTRACER5 cuối cùng trong file.

## Sửa tiếp cùng ngày
- LỖI NẶNG đã sửa: .pka có 3 sơ đồ [0] đang làm, [1] ban đầu, [2] ĐÁP ÁN. Giả định "lấy sơ đồ cuối" ở trên là SAI (hiện đáp án). Nay luôn lấy sơ đồ đầu; đáp án bị cắt ngay trong pka.js (PKA.extract).
- Nhanh hơn: giải mã trong Web Worker (có dự phòng), Twofish không cấp phát, chỉ phân tích phần cần xem, nhớ đệm theo ETag, script thêm ?v=2.
- Đã thử 281 file công khai (PT 7.2.2 đến 9.0.1): giải mã giống hệt bản cũ; hộp xem mở được hết trên Chromium.
- Thêm định dạng đời cũ (XOR + zlib, gặp ở PT 5.3.2); script ?v=3.
- Đã thử app chạy thật trong máy với MongoDB 8, Tailwind Play 3.4.10, GitHub API GIẢ: đăng nhập, tải 6 file (PT 5.3.2 đến 9.0.0), xem, chặn người khác. Chưa thử Vercel + GitHub thật.
- Hộp xem vẽ sơ đồ (biểu tượng img/cisco, dây, cổng, IP, ghi chú).
- 6 bài mẫu ở public/examples/cisco (tạo bằng scripts/make-cisco-examples.py, pktlib). CHƯA mở thử bằng Packet Tracer thật.
