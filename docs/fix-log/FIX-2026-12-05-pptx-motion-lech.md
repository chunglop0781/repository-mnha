# FIX 2026-12-05 — PPTX: hiệu ứng đường đi (motion path) bị lệch giữa chừng
- Triệu chứng: slide có shape đi từ 2 đường trở lên (vd. HeapSort slide 6: nút/ô mảng đổi chỗ nhiều lần) — giữa mỗi lần đổi chỗ, shape văng lệch (tới ~350px), có lúc bay lên sát tiêu đề.
- Nguyên nhân: `pptxPlayer.js` › `_playStep` chạy animation đường đi với `composite: 'add'` → cộng chồng lên `translate` của lần di chuyển trước. Trạng thái cuối (`_applyEnd`) vốn đúng vì đặt tuyệt đối.
- Cách sửa: `composite: 'replace'` (đường đi `origin="layout"` là toạ độ tuyệt đối). Chỉ 1 dòng trong `public/js/pptxPlayer.js`; bản ở Luyện thi CNTT UTC sửa y hệt.
- Kiểm tra: Chromium headless, HeapSort.pptx slide 6, lệch giữa đường 347px → 3px; 53 slide hiện/ẩn từng bước khớp XML.
