# Ghi chú cho AI
## ⛔ BẮT BUỘC KHI GIAO KẾT QUẢ: LUÔN ĐƯA FILE ZIP FULL
- (Nhắc lại, lần 2026-12-18 từng lỡ chỉ đưa bản vá nên bị chủ dự án nhắc): đóng đúng lệnh `cd <thư mục cha của repo/> && zip -qr repository-mnha-fix-<nội-dung>.zip repo -x '*/node_modules/*' -x '*/.env'`, rồi `present_files`. Chủ dự án có thêm repo thứ hai `luyen-thi-cntt-utc-mnha.zip` (thư mục gốc `temp/`, đọc `temp/AI-NOTES.md`) dùng CHUNG `public/js/pptxPlayer.js` — sửa file này thì chép bản y hệt sang đó và đưa luôn zip đó.
- Sau MỖI lần sửa (dù chỉ 1 dòng), PHẢI đưa lại **file zip ĐẦY ĐỦ toàn bộ repo** (cùng cấu trúc như file người dùng tải lên: thư mục gốc `repo/`, đủ mọi thư mục/file). **KHÔNG** chỉ đưa các file đã sửa, không đưa patch/diff, không bắt người dùng tự chép đè.
- Zip full phải gồm cả bản `CLAUDE.md` này (giữ nguyên mục này) để lần sau AI khác cũng biết. Đặt tên có ngày/nội dung, vd `repository-mnha-fix-<nội-dung>.zip`.
- Ghi tóm tắt thay đổi vào file `docs/fix-log/FIX-<ngày>-<nội-dung>.md` (hoặc mục mới trong file cùng ngày) bên trong zip — KHÔNG để file FIX ở thư mục gốc; liệt kê file đã đụng tới. Bắt đầu việc mới: đọc `docs/fix-log/` (file ngày mới nhất) để biết lần sửa trước.
- Trước khi đóng zip: chạy `node --check` cho mọi file JS đã sửa; không đưa `node_modules`, `.env` thật.

Đọc mục "QUY TẮC BẮT BUỘC" ở đầu `CODE.md` trước khi sửa: luôn hiện số giây chạy + lịch sử có giây cho mọi lệnh chạy (kể cả ngôn ngữ mới), và không đụng đường chạy nhanh của `public/js/cppJs.js`.


# Bản chính + bản riêng (data-rieng)
Repo có 2 cách chạy: bản chính (`node server.js`, tài khoản ở MongoDB) và bản riêng (`ACCOUNT_REPO` trong .env — `server.js` nạp `data-rieng/hook` ở dòng đầu, mọi cách chạy đều nhận; tài khoản ở repo GitHub `repository-mnha-account`, số liệu mức sử dụng vẫn ở MongoDB). Khi sửa lỗi / thêm tính năng, sửa ở code dùng chung để CẢ HAI cùng nhận; nếu đụng cách gọi `models/User|OTP|LoginAttempt` thì sửa kèm `data-rieng/models/*` và chạy `data-rieng/test/account-store.js`. Chi tiết: `data-rieng/README.md`.

## ⛔ HAI WEB, HAI BỘ DỮ LIỆU — CẤM SỬA sai (chi tiết: `data-rieng/README.md` mục "HAI WEB")
- `repository-mnha.vercel.app` (web CHÍNH, MongoDB) lưu code/file Ở GỐC repo: `repository-mnha-database/<user_id>/codes/…` và `repository-mnha-database-1/<user_id>/codes/files/…`.
- `repository-mnha-1.vercel.app` (web RIÊNG, `ACCOUNT_REPO`) lưu ở `…/repository-mnha-database/data-rieng/<user_id>/codes/…` và `…-1/data-rieng/<user_id>/codes/files/…`.
- Cách hoạt động lưu của hai web GIỐNG HỆT (cùng code); chỉ khác nơi lưu DB (tài khoản) và tiền tố `data-rieng/`. Code luôn dùng đường dẫn logic `<user_id>/codes/…`; **không bao giờ tự ghép `data-rieng/`** — chỉ `data-rieng/prefix.js` (hook Octokit) làm việc đó; dựng link GitHub thì dùng `pathFor()`.
- File `<user_id>/…/mnha-files.json` ở GỐC repo là dữ liệu web CHÍNH, không phải lỗi. Web riêng **không đọc/ghi/xoá gốc repo**, không chuyển/dọn/"tương thích" gốc ↔ `data-rieng/`. Đừng thêm lại cơ chế đó, đừng bật `migrate-data-rieng`.
- **Web dữ liệu (DATA_NODE=on) ghi hộ web riêng**: upload/tải về của web riêng đi qua web dữ liệu (Vercel khác, không phải web riêng). Phiếu ký (`services/connect/uploadToken.js`, phiếu tải về trong `fileStore.signDownload`) mang cờ `rg=1` khi do web riêng cấp; web dữ liệu thấy `rg=1` thì chạy request trong `prefix.runRieng(true, …)` (AsyncLocalStorage) nên MỌI ghi/đọc GitHub của request đó vào `data-rieng/`; phiếu không có `rg` → ở gốc (web chính). Web dữ liệu KHÔNG bao giờ bật tiền tố toàn cục. Thấy file web riêng ở gốc sau khi up = phiếu thiếu `rg` hoặc node chưa deploy bản này → đừng gỡ cơ chế này, đừng "dọn" gốc.
