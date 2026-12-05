# FIX-2026-12-05 — Đọc file Word (vd OOP_2015.docx) đúng như Word

Đối chiếu `OOP_2015.docx` giữa Word/LibreOffice và bản xem trên web (`/code/files` → Xem Word, trang `/f`, Tải PDF). Văn bản đã đủ (khớp pandoc, kể cả chỗ có thay đổi theo dõi `w:ins/w:del`); lệch nằm ở định dạng.

## Lỗi đã sửa (`services/word/docxToHtml.js`)
1. **Đoạn không ghi `pStyle` không dùng style mặc định "Normal"** → rơi về `docDefaults` (after=10pt, giãn dòng 1,15) trong khi Normal của file là after=0, giãn dòng đơn ⇒ mọi đoạn bị dãn. Nay luôn áp style mặc định của file.
2. **Dấu đầu dòng "-" bị đổi thành chấm tròn** → nay đọc `lvlText` (gạch, vòng tròn, vuông, ký tự Symbol/Wingdings F0xx…) và giữ đúng ký tự.
3. **Thụt lề danh sách** lấy từ `numbering.xml` (`w:ind left/hanging`, mức con = chênh so với mức 0) thay vì cố định 30px/24px. Khoảng cách giữa các mục theo spacing của đoạn + `contextualSpacing` (List Paragraph), không còn margin 3px/10px cứng của CSS.
4. **Cỡ chữ/phông của số thứ tự và bullet** theo định dạng dấu ¶ (`pPr/rPr`) như Word; dòng trống cũng đúng chiều cao.
5. **Phông `.VnTime`, VNI-…, Times/Arial/Courier… không có trên máy xem** → thêm danh sách phông thay thế cùng kiểu (Times New Roman / Arial / Courier New) thay vì rơi về sans-serif mặc định.
6. **Công thức MathType (đối tượng OLE/VML `position:absolute`)** bị chèn thẳng vào đầu dòng của đoạn chứa nó. Word đặt nó cách lề `margin-left`, cách đỉnh đoạn `margin-top` (ở file mẫu: ngay sau "S=" ở dòng dưới). Nay dựng thành khối nổi đúng toạ độ. Với mục danh sách, khối neo đặt ngay đầu `<li>` (trước đây gắn nhầm vào mục kế tiếp).

## File đụng tới
- `services/word/docxToHtml.js` (sửa) → `public/js/docxView.js` (sinh lại bằng `node scripts/build-docx-view.js`)
- `test/docx-fidelity.js` (MỚI) — kiểm tra 6 điểm trên; `test/docx-view.browser.js` vẫn chạy đạt

## Bổ sung (lần 2): đọc đủ đầu trang / chân trang / watermark
- `convertDocx` nay trả thêm `header`, `footer`, `watermark` (đọc `w:headerReference/w:footerReference` loại default, kèm file rels riêng của từng phần nên link trong chân trang vẫn bấm được; watermark = `v:textpath string=…` kèm màu, độ mờ, góc xoay, kích thước).
- Trình xem (`scripts/docxView.template.js` → `public/js/docxView.js`): header ở đầu tờ, footer cuối nội dung, watermark là lát nền SVG lặp theo chiều cao từng trang (xem) / phần tử cố định lặp mọi trang (in PDF).
- Test: `test/docx-view.browser.js` kiểm tra header + footer + link + watermark với `test/fixtures/oop-header-footer.docx` (chính file OOP_2015.docx).
- Giới hạn: trang trong bản xem là liên tục nên header/footer chỉ hiện một lần cho cả tài liệu (không lặp từng trang như Word); `wordStore`/trình soạn vẫn không ghi lại header/footer khi lưu.

## Chưa làm (cần quyết định)
- Chữ "14 / 11": không tìm thấy chuỗi này trong `OOP_2015.docx` → cần file/ảnh chụp cụ thể.
