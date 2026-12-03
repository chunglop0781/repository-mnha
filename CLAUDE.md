# Ghi chú cho AI
Đọc mục "QUY TẮC BẮT BUỘC" ở đầu `CODE.md` trước khi sửa: luôn hiện số giây chạy + lịch sử có giây cho mọi lệnh chạy (kể cả ngôn ngữ mới), và không đụng đường chạy nhanh của `public/js/cppJs.js`.


# Bản chính + bản riêng (data-rieng)
Repo có 2 cách chạy: bản chính (`node server.js`, tài khoản ở MongoDB) và bản riêng (`ACCOUNT_REPO` trong .env — `server.js` nạp `data-rieng/hook` ở dòng đầu, mọi cách chạy đều nhận; tài khoản ở repo GitHub `repository-mnha-account`, số liệu mức sử dụng vẫn ở MongoDB). Khi sửa lỗi / thêm tính năng, sửa ở code dùng chung để CẢ HAI cùng nhận; nếu đụng cách gọi `models/User|OTP|LoginAttempt` thì sửa kèm `data-rieng/models/*` và chạy `data-rieng/test/account-store.js`. Chi tiết: `data-rieng/README.md`.

## QUY TẮC LƯU DỮ LIỆU NGƯỜI DÙNG: code cứ lưu BÌNH THƯỜNG, GitHub tự thêm `/data-rieng`
- Trong code (controller/service/client) **luôn dùng đường dẫn logic không tiền tố**: `<user_id>/codes/files/test/mnha-files.json`. **KHÔNG tự ghép `data-rieng/` vào đường dẫn** và không sửa từng chỗ lưu.
- Trên GitHub, đường dẫn THẬT của dữ liệu người dùng (`<user_id>` = 24 ký tự hex) luôn là `data-rieng/<user_id>/…`, ví dụ:
  `…/repository-mnha-database/blob/main/data-rieng/77b246fd056c0df6f5a9e554/codes/files/test/mnha-files.json`
  (không phải `…/blob/main/77b246fd056c0df6f5a9e554/…`). Việc thêm/cắt `data-rieng/` làm ở MỘT chỗ: `data-rieng/prefix.js` (hook Octokit) — muốn đổi cách lưu thì sửa ở đó.
- Dựng LINK github.com / raw.githubusercontent.com thì bọc đường dẫn bằng `require('./data-rieng/prefix').pathFor(repo, path)` (xem `fileStore.treeUrl`, `codeStore`, `keyService.rawUrl`).
- Chỉ `<user_id>/…` được thêm tiền tố; `v-s/*`, `usage/*`, `github/*`, `cookies/*`, `data-rieng/users.json`… vẫn ở GỐC repo.
- File cũ còn ở gốc (`<user_id>/…`): ĐỌC vẫn thấy (404 ở data-rieng/ → thử gốc); **GHI/ĐÈ luôn vào `data-rieng/` và xoá bản gốc cùng commit** → mỗi lần lưu (kể cả `mnha-files.json`) tự chuyển dần. Xoá file cũ thì xoá tại chỗ ở gốc.
- Thấy file mới xuất hiện ở gốc repo (không có `data-rieng/`) = có đường ghi GitHub đi vòng qua Octokit đã gắn hook (client Octokit tạo mới không qua `githubErrors.attachRateLimitGuard`, hoặc gọi `fetch` thẳng `api.github.com`, hoặc `ACCOUNT_DATA_SPLIT=off`). Sửa bằng cách cho đường đó đi qua hook / `pathFor`, rồi chạy `node data-rieng/test/prefix.js`.
- Dọn dữ liệu cũ ở gốc: `npm run migrate:data-rieng -- --apply` hoặc `/connect/migrate-data-rieng?apply=1`.
