# 2026-12-19 — Video nhúng (link) trong thư mục + chia sẻ riêng theo nhóm / email

**Tính năng**: thêm video bằng link/mã nhúng vào thư mục "Lưu trữ file"; trình phát chép từ luyen-thi-cntt-utc-mnha; giới hạn xem bằng mật khẩu → (đăng nhập + nhóm/email) → xem.

## File mới
- `services/code/videoEmbed.js` (đọc link / iframe), `services/code/videoStore.js` (video, nhóm, acl, cổng kiểm quyền)
- `controllers/video.controller.js` (API của chủ + trang /v + /v/unlock + /v/play)
- `views/video/watch.pug`, `public/js/videoFolder.js`, `public/js/videoYtPlayer.js` (chép), `public/js/videoViewer.js` (chép + 2 chỗ nhỏ), `public/css/videos.css`
- `test/video-folder.js`

## File sửa
- `services/code/fileStore.js`: `mutateManifest` giữ sổ khi còn `videos`/`acl`; `list()` trả `videoCount`/`hasAcl`; export thêm `mutateManifest, verifyAccessToken, scryptHex, PASS_MIN, PASS_MAX, ACCESS_TTL_MS`.
- `views/code/storage.pug` (khung video + 3 modal), `routes/code.js` (`/code/videos/*`), `server.js` (`/v`, `/v/unlock`, `/v/play`).
- `controllers/auth.controller.js` + `views/auth/login.pug`: nhận `next=/v?…` (chỉ đúng dạng này) để đăng nhập xong quay lại trang video; đăng xuất ở trang "từ chối" cũng quay lại trang đó.
- `CODE.md` (mục mới).

## Kiểm tra
- `node -r ./test/_stubs.js test/video-folder.js`; `node test/run.js` (toàn bộ); thử qua Express giả (khách → mật khẩu → đăng nhập → đúng/sai email → /v/play).
- CHƯA thử trên GitHub / trình duyệt / YouTube thật (sandbox không có mạng tới đó).
