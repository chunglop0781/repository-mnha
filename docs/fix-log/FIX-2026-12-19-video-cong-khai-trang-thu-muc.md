# 2026-12-19 (lần 2) — Video chia sẻ như file ảnh + hiện trong link thư mục

**Lỗi / yêu cầu**: video chưa có Công khai / Riêng tư như file ảnh, và trang "Chia sẻ thư mục" (/f/d) không hiện video.

## Sửa
- `services/code/fileStore.js`: `setVisibility` ("tất cả") gồm cả `videos`; `publicFolder` trả `videos` (công khai hoặc có nhóm/email) và đếm vào thư mục con.
- `controllers/files.controller.js`: trang /f/d liệt kê video (🎬 → `/v?u=&d=&v=`); truyền `videoCount` cho trang storage.
- `services/code/videoStore.js`: `public` của video, `isShared`, `sharedEntries`; `controllers/video.controller.js`: /v, /v/unlock, /v/play chỉ cho người khác khi video đã chia sẻ.
- `public/js/videoFolder.js`, `views/code/storage.pug`: nhãn Công khai/Riêng tư từng video, link chỉ hiện khi đã chia sẻ, nút "Công khai tất cả" hiện cả khi thư mục chỉ có video.
- `test/video-folder.js` thêm các ca mới; `CODE.md` cập nhật.

Lưu ý: video đã thêm TRƯỚC bản này đang ở trạng thái Riêng tư — bấm "Công khai" từng video (hoặc "Công khai tất cả").
