# Ghi chú cho AI
## ⛔ BẮT BUỘC KHI GIAO KẾT QUẢ: LUÔN ĐƯA FILE ZIP FULL
- (Nhắc lại, lần 2026-12-18 từng lỡ chỉ đưa bản vá nên bị chủ dự án nhắc): đóng đúng lệnh `cd <thư mục cha của repo/> && zip -qr repository-mnha-fix-<nội-dung>.zip repo -x '*/node_modules/*' -x '*/.env'`, rồi `present_files`. Chủ dự án có thêm repo thứ hai `luyen-thi-cntt-utc-mnha.zip` (thư mục gốc `temp/`, đọc `temp/AI-NOTES.md`) dùng CHUNG `public/js/pptxPlayer.js` — sửa file này thì chép bản y hệt sang đó và đưa luôn zip đó.
- Sau MỖI lần sửa (dù chỉ 1 dòng), PHẢI đưa lại **file zip ĐẦY ĐỦ toàn bộ repo** (cùng cấu trúc như file người dùng tải lên: thư mục gốc `repo/`, đủ mọi thư mục/file). **KHÔNG** chỉ đưa các file đã sửa, không đưa patch/diff, không bắt người dùng tự chép đè.
- Zip full phải gồm cả bản `CLAUDE.md` này (giữ nguyên mục này) để lần sau AI khác cũng biết. Đặt tên có ngày/nội dung, vd `repository-mnha-fix-<nội-dung>.zip`.
- Ghi tóm tắt thay đổi vào file `docs/fix-log/FIX-<ngày>-<nội-dung>.md` (hoặc mục mới trong file cùng ngày) bên trong zip — KHÔNG để file FIX ở thư mục gốc; liệt kê file đã đụng tới. Bắt đầu việc mới: đọc `docs/fix-log/` (file ngày mới nhất) để biết lần sửa trước.
- Trước khi đóng zip: chạy `node --check` cho mọi file JS đã sửa; không đưa `node_modules`, `.env` thật.

## ⚙️ QUY TRÌNH LÀM VIỆC TIẾT KIỆM TOKEN (chủ dự án hay sắp hết token — BẮT BUỘC theo)
- Việc đang làm dở / lộ trình: đọc `docs/HANDOVER-NEXT.md` trước (có sẵn danh sách API còn thiếu và prompt mẫu). Chỉ đọc thêm `SUPPLEMENTS-JAVA.md` + 2 file mới nhất trong `docs/fix-log/`. KHÔNG đọc cả repo.
- Mỗi lượt làm ĐÚNG MỘT nhóm tính năng; viết test trước (`test/compiler/java-diff/tNN_*.java` so với `java` thật, hoặc `test/compiler/sql.js`), sửa, chạy test liên quan, cuối lượt chạy tất cả 1 lần.
- Java compiler/runtime là FILE SINH RA: sửa trong `public/js/compiler/java/parts/*.js` (c*=parser, g*=codegen, rt*=runtime, rt7 = regex+java.time; thêm rt8 thì phải thêm vào `scripts/build-java-compiler.sh` trước rt9) rồi chạy `bash scripts/build-java-compiler.sh`. Không sửa tay `compiler.js`/`runtime.js`.
- Thêm lớp JDK mới = (1) cài trong `rtN.js` và gán `$.Ten = ...`, (2) thêm tên vào danh sách `JDK` (và `RT_EX` nếu là exception) ở `parts/c2.js`, (3) exception mới thêm vào bảng ở `rt1.js` (`['Ten','Cha','gói']`), (4) test so với JDK thật.
- Đọc code bằng `grep -n ... | cut -c1-200` / `sed -n a,bp`; các file parts có dòng rất dài. Không cat cả file, không viết lại file, không giải thích dài; câu trả lời cuối ≤ 10 dòng.
- Khi sắp hết token: dừng ngay việc dở, ghi `docs/fix-log`, cập nhật `docs/HANDOVER-NEXT.md` (đã xong gì / còn gì), đóng zip FULL, `present_files`, và in lại prompt tiếp tục (mẫu ở cuối `docs/HANDOVER-NEXT.md`).

Đọc mục "QUY TẮC BẮT BUỘC" ở đầu `CODE.md` trước khi sửa: luôn hiện số giây chạy + lịch sử có giây cho mọi lệnh chạy (kể cả ngôn ngữ mới), không đụng đường chạy nhanh của `public/js/cppJs.js`, và môi trường code mới phải có nút/chức năng thu gọn code (mục 3; thường tự có, xem ghi chú đầu `public/js/foldKit.js`).


# Bản chính + bản riêng (data-rieng)
Repo có 2 cách chạy: bản chính (`node server.js`, tài khoản ở MongoDB) và bản riêng (`ACCOUNT_REPO` trong .env — `server.js` nạp `data-rieng/hook` ở dòng đầu, mọi cách chạy đều nhận; tài khoản ở repo GitHub `repository-mnha-account`, số liệu mức sử dụng vẫn ở MongoDB). Khi sửa lỗi / thêm tính năng, sửa ở code dùng chung để CẢ HAI cùng nhận; nếu đụng cách gọi `models/User|OTP|LoginAttempt` thì sửa kèm `data-rieng/models/*` và chạy `data-rieng/test/account-store.js`. Chi tiết: `data-rieng/README.md`.

## ⛔ HAI WEB, HAI BỘ DỮ LIỆU — CẤM SỬA sai (chi tiết: `data-rieng/README.md` mục "HAI WEB")
- `repository-mnha.vercel.app` (web CHÍNH, MongoDB) lưu code/file Ở GỐC repo: `repository-mnha-database/<user_id>/codes/…` và `repository-mnha-database-1/<user_id>/codes/files/…`.
- `repository-mnha-1.vercel.app` (web RIÊNG, `ACCOUNT_REPO`) lưu ở `…/repository-mnha-database/data-rieng/<user_id>/codes/…` và `…-1/data-rieng/<user_id>/codes/files/…`.
- Cách hoạt động lưu của hai web GIỐNG HỆT (cùng code); chỉ khác nơi lưu DB (tài khoản) và tiền tố `data-rieng/`. Code luôn dùng đường dẫn logic `<user_id>/codes/…`; **không bao giờ tự ghép `data-rieng/`** — chỉ `data-rieng/prefix.js` (hook Octokit) làm việc đó; dựng link GitHub thì dùng `pathFor()`.
- File `<user_id>/…/mnha-files.json` ở GỐC repo là dữ liệu web CHÍNH, không phải lỗi. Web riêng **không đọc/ghi/xoá gốc repo**, không chuyển/dọn/"tương thích" gốc ↔ `data-rieng/`. Đừng thêm lại cơ chế đó, đừng bật `migrate-data-rieng`.
- **Web dữ liệu (DATA_NODE=on) ghi hộ web riêng**: upload/tải về của web riêng đi qua web dữ liệu (Vercel khác, không phải web riêng). Phiếu ký (`services/connect/uploadToken.js`, phiếu tải về trong `fileStore.signDownload`) mang cờ `rg=1` khi do web riêng cấp; web dữ liệu thấy `rg=1` thì chạy request trong `prefix.runRieng(true, …)` (AsyncLocalStorage) nên MỌI ghi/đọc GitHub của request đó vào `data-rieng/`; phiếu không có `rg` → ở gốc (web chính). Web dữ liệu KHÔNG bao giờ bật tiền tố toàn cục. Thấy file web riêng ở gốc sau khi up = phiếu thiếu `rg` hoặc node chưa deploy bản này → đừng gỡ cơ chế này, đừng "dọn" gốc.

## Màu code: giống VS Code (theme Dark 2026)
- Thêm ngôn ngữ mới (hoặc sửa màu) → **tìm trên mạng** theme và grammar chính thức của VS Code (`github.com/microsoft/vscode`: `extensions/theme-defaults/themes/`, `extensions/<ngôn ngữ>/syntaxes/`) rồi tô màu y chang. Không đoán theo trí nhớ.
- Theme đổi theo phiên bản VS Code: nếu tệp tải về khác ảnh chụp của chủ repo thì theo ảnh chụp.
- Code: `public/js/vsTextmate.js` (engine VS Code), `scripts/vendor-vscode.js` (tải theme + grammar vào `public/vendor/vscode/`). Ngôn ngữ mới: thêm vào hai file này, chạy script. Test: `node test/run.js vs-textmate`.

Thêm ngôn ngữ / trình dịch mới hoặc test mới: đọc và ghi tiếp vào `docs/THEM-NGON-NGU.md`.
**Java: luôn báo lỗi ngay khi đang gõ** (giữ số dòng + dấu đỏ ở lề + gạch lượn sóng, `public/js/javaLint.js`) — không được bỏ.
