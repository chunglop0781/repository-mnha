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

## Code + file người dùng nằm dưới data-rieng/ của repo DỮ LIỆU (prefix.js)

Repo tài khoản (`ACCOUNT_REPO`, vd `repository-mnha-account`) chỉ chứa tài khoản: `data-rieng/users.json`, `otps.json`, `login-attempts.json`.
Code, tài liệu, file người dùng nằm ở repo **dữ liệu** (`GITHUB_REPO`, vd `repository-mnha-database`, và các repo xoay vòng `-1, -2…`):

```
repository-mnha-database/data-rieng/6b0e8aa6ed3efd44d8782840/codes/cpp/...
repository-mnha-database-1/data-rieng/6ab3d694415010bf620349e5/codes/files/...
```

- Làm ở tầng Octokit (`prefix.js`): code cũ vẫn dùng `"<user_id>/codes/..."`; request ra GitHub tự thêm `data-rieng/`, cây thư mục trả về tự cắt đi.
- **Chỉ đường dẫn bắt đầu bằng `<user_id>` (24 hex)** được thêm tiền tố. `v-s/*` (sổ web kết nối, GitHub App, Cloudflare), `usage/*`, `github/repos/*`, `cookies/*`… vẫn ở GỐC repo dữ liệu → web kết nối và số đếm dùng chung như trước.
- Link `github.com/.../blob|tree/...` và `raw.githubusercontent.com/...` tự có `data-rieng/`. Nếu bạn tự đặt `MEDIA_RAW_BASE` thì thêm `/data-rieng` vào cuối.
- Tắt: `ACCOUNT_DATA_SPLIT=off` (file người dùng ở gốc repo như trước).
- **Dữ liệu cũ ở gốc** (`<user_id>/…`) bị ẩn cho đến khi chuyển. Chuyển tại chỗ (không tải lại nội dung, chạy lại được):
  ```
  npm run migrate:data-rieng            # chạy thử: đếm file cần chuyển (cả repo -1, -2…)
  npm run migrate:data-rieng -- --apply # chuyển thật: <user_id>/… → data-rieng/<user_id>/…
  ```
  Cần `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_TOKEN` (repo dữ liệu) trong `.env`.
  Hoặc ngay trên web (đăng nhập admin mặc định): mở `/connect/migrate-data-rieng` (chạy thử) rồi `/connect/migrate-data-rieng?apply=1` (chuyển thật). Mỗi lần chạy tối đa ~40 giây; chưa xong thì tải lại trang để chuyển tiếp.

**Tương thích dữ liệu cũ:** file `<user_id>/…` còn ở gốc repo (chưa chuyển) vẫn hiện trên web và được đọc/xoá tại chỗ; **ghi/đè thì luôn vào `data-rieng/` (xoá bản gốc cùng commit)**, nên `mnha-files.json` và mọi file cũ tự chuyển dần mỗi lần lưu; file mới luôn vào `data-rieng/`. Nếu cùng một file có ở cả hai nơi, bản trong `data-rieng/` thắng. Đọc 404 ở `data-rieng/` sẽ tự thử lại ở gốc. Chuyển hết sang `data-rieng/` là tuỳ chọn (cho gọn), không bắt buộc để web chạy đúng.
