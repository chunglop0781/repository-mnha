# Ghi chú cho AI
Đọc mục "QUY TẮC BẮT BUỘC" ở đầu `CODE.md` trước khi sửa: luôn hiện số giây chạy + lịch sử có giây cho mọi lệnh chạy (kể cả ngôn ngữ mới), và không đụng đường chạy nhanh của `public/js/cppJs.js`.


# Bản chính + bản riêng (data-rieng)
Repo có 2 cách chạy: bản chính (`node server.js`, tài khoản ở MongoDB) và bản riêng (`ACCOUNT_REPO` trong .env — `server.js` nạp `data-rieng/hook` ở dòng đầu, mọi cách chạy đều nhận; tài khoản ở repo GitHub `repository-mnha-account`, số liệu mức sử dụng vẫn ở MongoDB). Khi sửa lỗi / thêm tính năng, sửa ở code dùng chung để CẢ HAI cùng nhận; nếu đụng cách gọi `models/User|OTP|LoginAttempt` thì sửa kèm `data-rieng/models/*` và chạy `data-rieng/test/account-store.js`. Chi tiết: `data-rieng/README.md`.

## ⛔ HAI WEB, HAI BỘ DỮ LIỆU — CẤM SỬA sai (chi tiết: `data-rieng/README.md` mục "HAI WEB")
- `repository-mnha.vercel.app` (web CHÍNH, MongoDB) lưu code/file Ở GỐC repo: `repository-mnha-database/<user_id>/codes/…` và `repository-mnha-database-1/<user_id>/codes/files/…`.
- `repository-mnha-1.vercel.app` (web RIÊNG, `ACCOUNT_REPO`) lưu ở `…/repository-mnha-database/data-rieng/<user_id>/codes/…` và `…-1/data-rieng/<user_id>/codes/files/…`.
- Cách hoạt động lưu của hai web GIỐNG HỆT (cùng code); chỉ khác nơi lưu DB (tài khoản) và tiền tố `data-rieng/`. Code luôn dùng đường dẫn logic `<user_id>/codes/…`; **không bao giờ tự ghép `data-rieng/`** — chỉ `data-rieng/prefix.js` (hook Octokit) làm việc đó; dựng link GitHub thì dùng `pathFor()`.
- File `<user_id>/…/mnha-files.json` ở GỐC repo là dữ liệu web CHÍNH, không phải lỗi. Web riêng **không đọc/ghi/xoá gốc repo**, không chuyển/dọn/"tương thích" gốc ↔ `data-rieng/`. Đừng thêm lại cơ chế đó, đừng bật `migrate-data-rieng`.
