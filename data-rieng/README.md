# data-rieng — backend tài khoản riêng (repo `repository-mnha-account`)

Thư mục này gần như chỉ thêm file mới; file cũ chỉ có **1 dòng** thêm ở `server.js` (nạp `data-rieng/hook`, không làm gì nếu không có `ACCOUNT_REPO`). Có `ACCOUNT_REPO` trong env thì tài khoản chuyển sang repo GitHub riêng; không có thì `node data-rieng/start.js` chạy y hệt `node server.js` cũ (MongoDB).

## Bật
1. Tạo repo **private** `hunganhcodeserver/repository-mnha-account` (nhánh `main`, có ít nhất 1 commit).
2. Thêm vào `.env` (xem `data-rieng/.env.example`): `ACCOUNT_REPO` (+ `ACCOUNT_GITHUB_TOKEN`) để nối repo tài khoản; giữ `MONGODB_URI` nếu muốn lưu số liệu mức sử dụng.
3. Tạo admin chính: `ADMIN_PASSWORD='…≥8 ký tự' node data-rieng/seed-admin.js`
4. Chạy bằng **cách nào cũng được** (`npm start`, `node server.js`, Vercel…): `server.js` có 1 dòng nạp `data-rieng/hook`, thấy `ACCOUNT_REPO` là tự chuyển tài khoản sang repo GitHub riêng. Console phải in dòng `🗂️  data-rieng: tài khoản ở GitHub …` — không thấy dòng đó là chưa bật (kiểm tra `.env` có `ACCOUNT_REPO` và đang chạy đúng thư mục). `node data-rieng/start.js` vẫn dùng được (hoặc `npm test` không bị ảnh hưởng; test riêng: `node -r ./test/_stubs.js data-rieng/test/account-store.js`).

## Lưu gì, ở đâu (trong repo tài khoản, thư mục `data-rieng/`)
| File | Nội dung |
|---|---|
| `users.json` | tài khoản: tên, email, **mật khẩu băm bcrypt một chiều (cost 12)**, role/status… |
| `otps.json` | OTP đăng ký — mã được **mã hoá AES-256-GCM** (`SESSION_ENC_KEY`), tự hết hạn sau 10 phút |
| `login-attempts.json` | bộ đếm đăng nhập sai (5 lần → khoá 60 giây); đăng nhập đúng bình thường **không** tạo commit |

Commit message không chứa email/tên. Session vẫn ở `cookies/index.json` của repo dữ liệu chính như cũ; code, file, media… **giữ nguyên** ở repo dữ liệu chính.

## Admin quản lý chính — cố định
`hunganh.okokok.0@gmail.com` luôn là `role=admin`, `status=approved`, `userKey=null` (admin mặc định → dùng được `/connect`, web dữ liệu, tải file). Email khác không thể giữ role admin. Quy tắc tải lên (`canUploadFiles`, `canUploadMedia`) **không đổi**: admin và student đã duyệt tải file; client/pending thì không.

## Mức sử dụng (số liệu)
Giữ nguyên cách cũ: đếm cứ cộng vào **MongoDB** (`MONGODB_URI`), hết ngày code cũ tự chốt đẩy sang GitHub (file tuần `usage/week-N`). **Tài khoản không dùng MongoDB.** Không đặt `MONGODB_URI` thì tắt lưu mức sử dụng, `/connect` chỉ kiểm tra kết nối.

## Sửa lỗi code — để cả bản chính lẫn bản riêng đều dùng được
- `data-rieng` không sao chép code, chỉ **bọc** `server.js`: sửa controller / view / service ở thư mục gốc là cả hai bản cùng nhận.
- Nếu sửa cách code gọi `User` / `OTP` / `LoginAttempt` (hàm mới, bộ lọc mới, trường mới trong `models/*.js`) thì **sửa luôn** `data-rieng/models/*.js` (+ `store.js` nếu cần) rồi chạy `node -r ./test/_stubs.js data-rieng/test/account-store.js` và `npm test`.
- Đổi schema `models/User.js` thì đổi cả `toDoc`/`create` trong `data-rieng/models/User.js` (trường mới phải có giá trị mặc định khi đọc bản ghi cũ).
- Admin cố định `hunganh.okokok.0@gmail.com` nằm ở `data-rieng/config.js` (`ADMIN_EMAIL`).

## Lưu ý triển khai
- Trên Vercel, ô Value của Environment Variables điền **không có dấu ngoặc kép**: `https://github.com/hunganhcodeserver/repository-mnha-account` (code đã tự bỏ ngoặc kép nếu lỡ dán). Sau khi thêm/sửa biến phải **Redeploy**. Lỗi `FUNCTION_INVOCATION_FAILED` → vào Deployments → Logs xem dòng `❌ data-rieng:`.
- Mọi web (chính + web dữ liệu) dùng chung cùng `ACCOUNT_*`, `SESSION_ENC_KEY`.
- Vercel: giữ nguyên entry cũ, chỉ cần thêm biến `ACCOUNT_REPO`, `ACCOUNT_GITHUB_TOKEN` (và `MONGODB_URI` cho số liệu) rồi redeploy.
- Tài khoản đã lỡ tạo ở MongoDB **không** tự chuyển sang repo mới: đăng ký lại, hoặc với admin chính dùng `seed-admin.js`.
- Muốn cắt lịch sử commit repo tài khoản: chạy `scripts/prune-history.js` với `GITHUB_REPO=repository-mnha-account` (cron cũ chỉ cắt repo dữ liệu).

## ⛔ HAI WEB — cùng code, cùng repo dữ liệu, HAI BỘ DỮ LIỆU TÁCH BIỆT (CẤM SỬA sai mô hình này)

| | Web CHÍNH | Web RIÊNG |
|---|---|---|
| Địa chỉ | https://repository-mnha.vercel.app/ | https://repository-mnha-1.vercel.app/ |
| `ACCOUNT_REPO` | không có | có (`repository-mnha-account`) |
| Tài khoản (DB) | MongoDB | repo GitHub `repository-mnha-account` |
| Code/file người dùng, repo chính | `repository-mnha-database/<user_id>/codes/…` (GỐC) | `repository-mnha-database/data-rieng/<user_id>/codes/…` |
| File lớn, repo xoay vòng | `repository-mnha-database-1/<user_id>/codes/files/…` (GỐC) | `repository-mnha-database-1/data-rieng/<user_id>/codes/files/…` |
| Hook `data-rieng/prefix.js` | KHÔNG cài | cài (tự thêm `data-rieng/`) |

- **Cách hoạt động lưu của hai web Y HỆT nhau** (cùng code, cùng đường dẫn logic `<user_id>/codes/…`). Chỉ khác: (1) nơi lưu tài khoản/DB, (2) tiền tố `data-rieng/` do `prefix.js` thêm ở tầng Octokit. Sửa lỗi/tính năng ở code dùng chung là cả hai nhận; **không viết đường dẫn `data-rieng/` thủ công ở bất kỳ chỗ nào**.
- Thấy `<user_id>/codes/files/…/mnha-files.json` ở GỐC repo = dữ liệu của web CHÍNH, **bình thường, không phải lỗi**. Thấy ở `data-rieng/` = dữ liệu web RIÊNG.
- **Web riêng tuyệt đối KHÔNG đọc/ghi/xoá file ở gốc repo.** Không có "tương thích dữ liệu cũ", không tự chuyển gốc → `data-rieng/`, không dọn "bản thừa ở gốc". Cây thư mục: `<user_id>/…` ở gốc bị ẩn khỏi web riêng; 404 ở `data-rieng/` là 404 thật (không thử lại ở gốc). Đã vô hiệu `scripts/migrate-data-rieng.js` và `/connect/migrate-data-rieng` (hai bộ dữ liệu không được trộn).
- Chỉ đường dẫn bắt đầu bằng `<user_id>` (24 hex) được thêm tiền tố. `v-s/*` (sổ web kết nối, GitHub App, Cloudflare), `usage/*`, `github/repos/*`, `cookies/*`, `data-rieng/users.json`… ở GỐC, dùng chung cả hai web.
- Áp cho repo dữ liệu `GITHUB_REPO` và các repo xoay vòng `-1, -2…` cùng chủ. Không áp cho repo tài khoản.
- Link `github.com/.../blob|tree/...` và `raw.githubusercontent.com/...` dựng bằng `pathFor()` (`data-rieng/prefix.js`) nên web riêng tự ra link có `data-rieng/`, web chính ra link ở gốc. Nếu tự đặt `MEDIA_RAW_BASE` thì web riêng thêm `/data-rieng` vào cuối.
- Tắt tiền tố (web riêng lưu ở gốc như web chính): `ACCOUNT_DATA_SPLIT=off` — chỉ dùng khi chủ ý, vì sẽ trộn với dữ liệu web chính.
- Thấy file của web riêng xuất hiện ở GỐC repo = có đường ghi GitHub đi vòng qua Octokit đã gắn hook (Octokit tạo mới không qua `githubErrors.attachRateLimitGuard`, hoặc gọi `fetch` thẳng `api.github.com`). Sửa bằng cách cho đường đó đi qua hook / `pathFor`, rồi chạy `node data-rieng/test/prefix.js`.
- **Web dữ liệu (DATA_NODE=on) ghi hộ web riêng**: upload/tải về của web riêng đi qua web dữ liệu (Vercel khác, không phải web riêng). Phiếu ký (`services/connect/uploadToken.js`, phiếu tải về trong `fileStore.signDownload`) mang cờ `rg=1` khi do web riêng cấp; web dữ liệu thấy `rg=1` thì chạy request trong `prefix.runRieng(true, …)` (AsyncLocalStorage) nên MỌI ghi/đọc GitHub của request đó vào `data-rieng/`; phiếu không có `rg` → ở gốc (web chính). Web dữ liệu KHÔNG bao giờ bật tiền tố toàn cục. Thấy file web riêng ở gốc sau khi up = phiếu thiếu `rg` hoặc node chưa deploy bản này → đừng gỡ cơ chế này, đừng "dọn" gốc.
