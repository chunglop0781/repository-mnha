# Cisco: tải file .net — hỏi .net hay .pkt

- Danh sách file: bấm "Tải" ở file `.net` hiện hộp chọn. Chọn `.pkt` thì đổi trên trình duyệt bằng `ptExport.js` (bài gốc `.pka` thì ra `.pka`, có báo trước; mục không đổi được cũng báo trước khi tải).
- `ptExport.js`: xuất thêm dây console (`eRollOver`).
- Kiểm tra trên Chromium: sơ đồ tự vẽ, bài mở từ .pkt, bài chưa mở lần nào; nhập lại file vừa xuất. Chưa mở bằng Packet Tracer thật.

File: `public/js/cisco/netDownload.js` (mới), `public/js/cisco/ptExport.js`, `views/code/{files,cisco}.pug`.
