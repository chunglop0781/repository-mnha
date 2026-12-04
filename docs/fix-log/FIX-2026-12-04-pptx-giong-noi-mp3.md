# FIX-2026-12-04 — PowerPoint có giọng nói: nút loa phát mp3 NHÚNG + nút "📝 Ghi chú"

## Tính năng
- Title của hình: `tts:{"t":"Didja","mp3":"audio/p_did_you.mp3","lang":"en-US","r":0.9}` → bấm hình phát đúng tệp mp3 nằm trong `.pptx` (`ppt/audio/…`); thiếu tệp / lỗi → tự đọc `t` bằng giọng trình duyệt như cũ. `seq` cũng hỗ trợ `mp3` từng phần tử.
- `pptxView.js`: nút **📝 Ghi chú** trên thanh công cụ mở bảng hướng dẫn làm pptx có giọng nói (Esc / bấm lại để đóng).
- `docs/pptx-voice/make_audio.py`: sinh mp3 (edge-tts, hoặc Azure có IPA thật) rồi nhúng vào `.pptx` (khai báo mp3 trong `[Content_Types].xml` + relationship audio cho từng slide để gói không có tệp mồ côi). Chạy được lại nhiều lần (idempotent).

## File đụng tới
- `public/js/pptxPlayer.js` — thêm `Zip.audioUrl`, `playUrl/speakText/canTts` trong Speech, `attachSpeak` gắn `_src`. (Bản y hệt ở Luyện thi CNTT UTC.)
- `public/js/pptxView.js` — nút + bảng Ghi chú.
- `docs/pptx-voice/make_audio.py` (mới; CLIPS hiện là của bài "Linking Sounds", sửa bảng CLIPS cho bài khác).
- `test/pptx-audio.browser.js`, `test/fixtures/voice-deck.pptx` (mới; mp3 trong fixture là tiếng bíp).

## Kiểm tra
`node --check` các JS đã sửa; `node test/pptx-audio.browser.js` và `node test/pptx-view.browser.js` đạt (Chromium thật).
Lưu ý: edge-tts ≥ 6 chỉ nhận văn bản, KHÔNG nhận SSML/IPA → engine mặc định đọc chữ "viết lại theo cách đọc"; muốn IPA thật dùng `--engine azure`.
