# FIX-2026-12-13 — Xem Word: thêm chế độ "Chuẩn Word" (ngoài dạng HTML mặc định) + Tải PDF theo chế độ đó

## Vấn đề
File Word do Claude/Word viết (vd `HuongDan_Cau7_Don_hinh.docx`: bảng ma trận là bảng lồng nhau, viền do từng ô quyết định) hiện sai ở trình xem: mọi ô bị kẻ viền xám, ô lồng nhau thành bảng có khung, không căn giữa dọc, giãn dòng/khoảng cách đoạn lệch → 13 trang thay vì ~9 như Word/LibreOffice; "Tải PDF" in ra y như vậy.

## Cách làm
- `services/word/docxToHtml.js`: `convertDocx(buf, { fidelity })`. Khi `fidelity` bật, bảng dựng bằng `renderTableFaithful`:
  viền theo `tblBorders` → style bảng (`TableGrid`, `tblStylePr` firstRow/lastRow/band…) → `tcBorders` của ô ("none" của ô thắng, vẽ bằng `hidden`);
  lề ô `tblCellMar`/`tcMar`; tô màu `shd`; `vAlign`; độ rộng cột theo `tblGrid` (bảng rộng hơn vùng chữ được thu theo tỉ lệ, ô lồng nhau thu theo ô cha);
  căn bảng `jc`/`tblInd`; chiều cao hàng; gộp ô dọc `vMerge` → `rowspan`; run/para của style bảng áp vào chữ trong ô.
  Giãn dòng "đơn" của Word = 1 × chiều cao tự nhiên của phông (Times/Arial ≈1,15; Calibri ≈1,22) thay vì `line-height:1`.
  Chế độ mặc định cũ (`fidelity` tắt) KHÔNG đổi.
- `scripts/docxView.template.js` → `public/js/docxView.js` (sinh lại: `node scripts/build-docx-view.js`):
  - `render()` có thanh **Hiển thị: Mặc định | Chuẩn Word** (nhớ lựa chọn trong localStorage, mặc định = Chuẩn Word); `setFidelity(bool)` đổi chế độ không tải lại file.
  - `printPdf()` / nút **Tải PDF** in đúng chế độ đang xem (gọi lẻ không có chế độ thì lấy chế độ đã nhớ) → PDF giống hệt màn hình.
  - CSS riêng cho chế độ chuẩn (bỏ margin đoạn 10px, giãn dòng 1,5, màu/cỡ tiêu đề của trình soạn).
  - Khung cắt trang rộng thêm 8px hai bên + 4px dưới để viền ngoài của bảng không bị cắt; hàng đầu bảng không bị bỏ lẻ cuối trang.
- Các nơi dùng (`fileStorage.js`, `filePublic.js`) không phải sửa: thanh chế độ nằm trong `DocxView.render`.

## Kết quả đối chiếu LibreOffice
- `HuongDan_Cau7_Don_hinh.docx`: Mặc định 13 trang → Chuẩn Word 8 trang (LibreOffice 9, khác do phông thay thế); ma trận, bảng đơn hình, ô vàng khớp.
- `OOP_2015.docx`: 11 trang = LibreOffice (đầu/chân trang, watermark, bảng tiêu đề đủ viền).

## File đụng tới
`services/word/docxToHtml.js`, `scripts/docxView.template.js`, `public/js/docxView.js` (sinh lại), `test/docx-word-mode.browser.js` (MỚI), `test/fixtures/cau7-huongdan.docx` (MỚI), file này.

## Kiểm tra
`node test/docx-fidelity.js`, `node test/docx-view.browser.js`, `node test/docx-word-mode.browser.js` đều đạt (cần playwright).

## Giới hạn
Không phải LibreOffice: phông thay thế (Cambria → Liberation Serif…) làm số trang/ngắt dòng có thể lệch 1 trang ở tài liệu dài; hình đặt tự do/WMF phức tạp vẫn như trước.
