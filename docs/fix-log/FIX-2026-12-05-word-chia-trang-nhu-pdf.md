# FIX-2026-12-05 — Xem Word chia TRANG THẬT như PDF (giống cách Claude/Word/LibreOffice hiển thị)

## Lỗi
Trình xem Word (`/code/files` → Xem Word, trang công khai `/f`) trước đây dựng **một tờ giấy dài liên tục**:
- không chia trang; ngắt trang (`<hr class="word-pagebreak">`) chỉ là đường kẻ đứt;
- đầu trang chỉ hiện 1 lần ở đầu tài liệu, chân trang 1 lần ở cuối, watermark lát nền;
- `OOP_2015.docx` (11 đề, mỗi đề 1 trang A4) hiện dính liền nhau; "Tải PDF" cũng không lặp đầu/chân trang.

## Cách sửa (đối chiếu với LibreOffice → PDF: `OOP_2015.docx` = 11 trang A4, `2026_Bài_tập_ôn_thi.docx` = 4 trang Letter — web nay ra đúng số trang đó)
Chia trang bằng CSS nhiều cột, không cần thư viện:
1. Nội dung nằm trong khối nhiều cột cao đúng bằng vùng chữ của trang (`column-fill:auto`) → trình duyệt tự ngắt dòng / đoạn / hàng bảng ở cuối cột; mỗi cột = 1 trang. `<hr.word-pagebreak>` = `break-after:column` (ngắt trang cứng đúng chỗ).
2. Mỗi tờ giấy (`.mn-page`, đúng khổ giấy trong file Word) chứa 1 bản sao khối đó dịch ngang để chỉ lộ đúng cột của nó, kèm **đầu trang, chân trang, watermark vẽ lại ở MỌI trang** (đầu/chân trang cao hơn lề thì đẩy vùng chữ như Word) và chữ nhỏ "repository-mnha" dưới mỗi trang.
3. Tài liệu dài: chỉ dựng nội dung các trang gần vùng đang nhìn (IntersectionObserver), trang xa được gỡ bớt (> 30 trang) → 65 trang vẫn mượt.
4. **Tải PDF** dùng chính bộ chia trang này (`@page{margin:0}`, mỗi tờ = 1 trang in) → PDF in ra giống hệt khi xem, đầu/chân trang/watermark lặp từng trang.
5. Dự phòng: nếu chia trang lỗi thì tự quay về bản một-tờ-dài cũ (`mode:'flow'` / `'flow-print'`).

Bộ chuyển `services/word/docxToHtml.js`:
- đọc thêm `pgMar header/footer` → `page.headerPx/footerPx` (khoảng cách mép giấy tới đầu/chân trang);
- hỗ trợ `w:pageBreakBefore` ("ngắt trang trước đoạn").

## File đụng tới
- `services/word/docxToHtml.js` (sửa)
- `scripts/docxView.template.js` (sửa: `paginate`, `buildPaged`, `printPdf`, `render`) → `public/js/docxView.js` (SINH LẠI: `node scripts/build-docx-view.js`)
- `test/docx-view.browser.js` (cập nhật: kiểm tra 11 trang, đầu/chân trang/watermark ở mọi trang, PDF đúng số trang)
- `docs/fix-log/FIX-2026-12-05-word-chia-trang-nhu-pdf.md` (file này)

## Kiểm tra
`node test/run.js docx` (docx-fidelity + docx-view.browser) đạt; `files-controller` đạt. `test/word.js` lỗi sẵn có (module Word cũ chưa gắn `LANGS.word`), không liên quan.

## Giới hạn còn lại
- Tab theo tab-stop của Footer (vd dòng "LinkFB" trong chân trang OOP_2015) vẫn xuống dòng hơi khác LibreOffice.
- Một header/footer cho cả tài liệu (chưa hỗ trợ "trang đầu khác", trang chẵn/lẻ, nhiều section).
- Ngắt dòng của phông thay thế có thể lệch vài chữ so với Word nên đôi khi chỗ ngắt trang tự nhiên lệch 1–2 dòng.
