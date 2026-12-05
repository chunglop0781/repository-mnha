# FIX-2026-12-05 — Word: Xem trên web + 2 nút tải (.docx / PDF) + chân trang "repository-mnha"

## Tính năng
- **Lưu trữ file** (`/code/files`): file `.docx/.docm/.dotx/.dotm` có nút **Xem Word**, **Tải .docx**, **Tải PDF**; cửa sổ xem có nút **Tải .docx** + **Tải PDF**. Các đuôi Word đời cũ (`.doc .rtf .odt`) vẫn chỉ có **Tải**.
- **Trang công khai `/f`**: Word `.docx` (≤ 25MB) tự hiện; header có **Tải .docx** + **Tải PDF**.
- **Chân trang** nhỏ "repository-mnha": dưới tờ giấy khi xem; ở mọi trang của PDF (`@page { @bottom-center }`). File .docx tải về KHÔNG bị chèn chân trang.
- **Tải PDF** = hộp thoại In của trình duyệt (chọn "Lưu dưới dạng PDF") với `@page size` + lề lấy đúng từ file Word. Tên PDF gợi ý = tên file.
- Bộ chuyển docx→HTML chạy ở trình duyệt (dữ liệu không rời máy), dùng lại `services/word/*` qua bản sinh tự động `public/js/docxView.js`.

## Sửa lỗi bộ chuyển (`services/word/docxToHtml.js`)
- Khoảng cách đoạn bị đổi đơn vị sai (twips÷15 rồi ghi "pt" → dày hơn ~33% so với Word) → nay twips÷20 = pt.
- Trước đây bỏ qua `spacing before` và `line`; nay xuất `margin-top` và `line-height` (auto = line/240, exact/atLeast = pt). Kết quả: file mẫu `math-textbox.docx` ra 9 trang, trùng LibreOffice (trước đó 11).

## File đụng tới
- `public/js/docxView.js` (MỚI, sinh tự động), `scripts/docxView.template.js` (MỚI), `scripts/build-docx-view.js` (MỚI)
- `services/word/docxToHtml.js` — sửa khoảng cách đoạn / giãn dòng
- `views/code/storage.pug`, `public/js/fileStorage.js` — nút Xem Word / Tải .docx / Tải PDF trong danh sách và cửa sổ xem
- `controllers/files.controller.js`, `public/js/filePublic.js` — trang công khai `/f`
- `test/docx-view.browser.js` (MỚI), `test/files-controller.js` (cập nhật), `README.md`

## Lưu ý
- Module "Word (DOCX)" cũ (`controllers/word.controller.js`, `/code/word`, `/w`) KHÔNG được gắn route trong repo này nên không đụng tới.
- Tải PDF là in từ HTML, không phải LibreOffice: gần giống Word nhưng có thể lệch nhẹ ở bảng phức tạp, công thức .wmf, hình đặt tự do.
