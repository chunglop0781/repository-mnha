# Ứng dụng "Lập trình" (emu8086 + C++ + Java + Python + SQL)

Menu chính ở `/`, các trang code ở `/code/...` · chỉ cần đăng nhập, không có bước duyệt.

## QUY TẮC BẮT BUỘC (AI sửa repo sau này KHÔNG được bỏ/sửa; thêm code/ngôn ngữ mới cũng tự làm, không cần người dùng nhắc)
1. **Hiện số giây chạy**: mọi lệnh chạy (emu8086, C++, Java, Python, SQL; ở trình duyệt hay máy chủ) phải hiện thời gian chạy ở dòng "Chạy xong ..., 1.23 s" (`secTag`/`fmtMs` trong `public/js/codeEditor.js`) và gửi `durationMs`/`runMs` (kèm `steps`, `waitMs` nếu có) lên `/code/<lang>/client-result` để **lịch sử chạy** (`public/js/codeHistory.js`, `perfText`) hiện đủ giây như C++.
2. **Đường chạy nhanh của `public/js/cppJs.js`** (`fastPlan` / `runFastLoop` / `fExpr` / `fStmt`): vòng lặp trong cùng chỉ gồm số học, mảng/vector số nguyên, if/break/continue/return được biên dịch thành closure đồng bộ; có nhật ký hoàn tác nên gặp giá trị lạ thì hoàn tác 1 vòng rồi chạy đường chậm gốc → kết quả luôn y hệt. Giữ nguyên khi thêm tính năng; `opts.noFast=true` tắt để đối chiếu. Chương trình mẫu đếm phép toán (n tới 5120) chạy ~3 giây thay vì quá 60 giây.
3. **Thu gọn code (gấp/mở khối) phải có ở MỌI môi trường code** (C++, Java, Python, SQL, HTML… và môi trường mới sau này): nút "Thu gọn tất cả / Mở rộng tất cả" + mũi tên ▾ ở lề số dòng + Ctrl+Shift+[ / ]. Phần này được gắn TỰ ĐỘNG cho mọi `LANGS` trong `config/codeConfig.js` (`views/code/editor.pug` và `public/js/codeEditor.js` dùng chung — ĐỪNG khoá nút bằng `lang.key === ...`). Thêm môi trường mới: ngôn ngữ dùng `{ }` → không phải làm gì (mặc định gấp theo `{ }`, trừ `.txt`); cần cách dò riêng (thụt lề, BEGIN/END…) → thêm 1 dòng vào `LANG_FOLD` (+ hàm `scanXxx`) trong `public/js/foldKit.js` và test ở `test/fold-kit.js`; không cần gấp → ghi vào `NO_FOLD`. `node test/run.js fold-kit` duyệt toàn bộ `LANGS` và báo lỗi nếu có môi trường chưa được xử lý.

## Lưu trữ GitHub (repo cấu hình bằng GITHUB_*, riêng hoặc dùng chung với dự án khác đều được)
- Code:    `{user_id}/codes/{emu8086|cpp|java|python|sql}/[thư-mục/...]/file`   (thư mục chỉ tạo được ở đây; thư mục rỗng giữ bằng `.keep`)
- Kết quả: `{user_id}/result/{emu8086|cpp|java|python|sql}/{timestamp}.json`   (mỗi lần chạy, kể cả lỗi dịch/lỗi chạy)
- Database SQL: `{user_id}/codes/sql-db/[thư-mục/...]/<tên-file-sql>/{_schema.json, <bảng>.csv}`   (mỗi file .sql một database; mỗi bảng một CSV; xem/xoá thủ công ở `/code/sql/db`)

## Emu8086 (services/emu8086/)
Viết lại từ đặc tả 8086 bằng Node.js (không dùng mã của emu8086): assembler.js (cú pháp emu8086: .MODEL/.DATA/.CODE,
ORG, DB/DW/DD/DUP, EQU, PROC, SEGMENT...) + machine.js (CPU, cờ, MUL/DIV, dịch/xoay, chuỗi, INT 21h/10h/16h/1Ah/20h).
Khi chương trình cần nhập (INT 21h AH=01/07/08/0A, INT 16h AH=00) máy dừng ở trạng thái `waiting` → giao diện hiện ô nhập ngang.

## C++ (services/code/cppRunner.js)
g++ (đổi bằng biến `CPP_COMPILER`, vd MinGW của Dev-C++ trên Windows). Thư mục chạy tạm chứa main.cpp + các file .txt
cùng thư mục → `freopen("input.txt","r",stdin)` / `freopen("output.txt","w",stdout)` chạy như Dev-C++.
File .txt chương trình ghi ra được hiện dưới khung kết quả (nút "Lưu vào thư mục"), và nằm trong JSON kết quả.

## Triển khai
- Cần máy chủ chạy liên tục có g++ (VPS/Render/Railway/Docker). KHÔNG chạy được trên Vercel serverless.
- Chạy code lạ là rủi ro: cppRunner chỉ có lớp bảo vệ nông (ulimit, bỏ biến môi trường, chặn vài hàm, unshare -rn nếu có).
  Nên chạy cả app trong container không có secret, hoặc đưa cppRunner vào nsjail/firejail/Docker riêng.

## C++ chạy trong trình duyệt (Vercel) — CPP_RUN_MODE=browser
> **HIỆN TẠI (đã chốt): `config/codeConfig.js` ghi cứng `FORCE_CPP_MODE='browser'` và trang soạn C++ nạp `public/js/cppJs.js` — trình thông dịch C++ viết bằng JavaScript thuần (KHÔNG dùng clang/WASM).**
> Vì vậy trang C++ không cần COOP/COEP/SharedArrayBuffer, chạy giống nhau trên Chrome/Edge/Firefox/Safari/iPhone (`renderEditor` truyền `coep=null`). `cppWasm.js`, `cppShims.js`, các đoạn về COEP/Safari/vendor-wasmer bên dưới chỉ còn dùng cho trang tự kiểm tra `/code/cpp/iso-check`; `codeEditor.js` gọi `(window.CppJs || window.CppWasm).start(...)` cùng giao diện `{code, files, onOut, onStatus, onCompiled}` → `{done, send, endInput, stop}`.
> - `cppJs.js` hỗ trợ: `cin/cout/scanf/printf/getline`, `freopen` với .txt cùng thư mục, struct/class (kế thừa, virtual, constructor), con trỏ + `new/delete`, con trỏ cấp 2 (`N** pp = &head`), STL thường dùng, lambda/`std::function`, khởi tạo ngoặc nhọn (`N a{1,nullptr}`, `new N{...}`, `P p{1,2}`), `try/catch/throw` (kể cả `throw;`, `catch(...)`, `runtime_error/invalid_argument/out_of_range/...` + `what()`; `.at()` ném `out_of_range`; ngoại lệ không bắt → in `terminate called...`, mã thoát 134).
> - Quy tắc dễ lỗi (ĐỪNG sửa lại): `&biến` trả **con trỏ tới chính biến** khi biến đó là con trỏ (`ty.ptr>0`, hoặc trường con trỏ của struct — `lval.fty`); chỉ khi biến là struct/đối tượng thì `&obj` là chính đối tượng. `continue` trong `switch` phải truyền ra vòng lặp ngoài.
> - Test: `node test/cpp-js.js` (19 chương trình mẫu, chạy offline), `node checkfix.js`.
> - **Báo lỗi kiểu g++**: lỗi cú pháp/ngữ nghĩa in `file:dòng:cột: error: ...` + dòng code + `^~~~`; lỗi chạy in như terminal (`Floating point exception / Segmentation fault / Aborted (core dumped)`, mã 136/139/134). Lỗi mới → ném `diag(msg, line, col, {tok, notes, fix, fn})` (compile) hoặc `fault('SIGSEGV', line, chi tiết)` (runtime); ngoại lệ chuẩn bắt được → `cppThrow('out_of_range', 'đúng chữ libstdc++')`. Test: `node test/cpp-errors.js`. Thêm chương trình lỗi mới → thêm 1 dòng vào mảng `cases` của `test/cpp-js.js`.
> - Cũng hỗ trợ: `noexcept` / `override` / `final` (bỏ qua ở `stripSpecifiers`), gọi constructor lớp cha `B() : A(3) {}`, lớp kế thừa `std::exception` / `runtime_error`... (`what()`, catch theo lớp cha), `std::thread/jthread`, `mutex`, `lock_guard/unique_lock/scoped_lock`, `atomic<T>` (chạy như `T`, có `load/store/fetch_add/fetch_sub/exchange`), `this_thread::sleep_for`, `chrono::milliseconds(n)`, `ref(x)`.
> - **Thread chạy TUẦN TỰ ngay lúc tạo** (1 luồng, không chờ thật) → kết quả là một thứ tự lên lịch hợp lệ của g++; chương trình cần luồng chờ nhau (condition_variable, producer–consumer vòng chờ) sẽ không chạy đúng.
> - Chưa hỗ trợ (báo lỗi rõ khi gặp): `condition_variable`, `std::async/future`, template phức tạp. Cần chạy đúng như g++ thì dùng runner (`CPP_RUNNER_URL`, đặt `FORCE_CPP_MODE=null`).

Mặc định tự bật khi có biến `VERCEL` (đặt `CPP_RUN_MODE=server|browser` để ép). Trình duyệt tải Wasmer JS SDK (unpkg) + gói `clang/clang`
(vài chục MB, cache lại), dịch `main.cpp` → wasm rồi chạy; `cin` nhập qua ô nhập, `freopen` dùng các .txt cùng thư mục (nạp qua `/code/cpp/siblings`).
- `public/js/cppShims.js`: header giả `bits/stdc++.h`, `conio.h`, `windows.h` và `system("pause"/"cls")` (không đổi số dòng code người dùng).
- `public/js/cppWasm.js`: tải SDK, dịch, chạy. Cờ clang ở đầu file (`CLANG_ARGS`, `LINK_ARGS`) — chỉnh nếu clang báo thiếu libc++.
- Trang sửa code C++ gửi COOP `same-origin` + COEP (cần cho SDK). Kết quả lưu qua `POST /code/cpp/client-result`.
- **Chrome/Edge/Firefox ↔ Safari/iOS** (`utils/isolation.js`): Chrome/Edge/Firefox dùng COEP `credentialless`; **Safari (macOS) và mọi trình duyệt trên iPhone/iPad** (WebKit) chưa hỗ trợ nên dùng `require-corp`
  (khi đó `layout.pug` gắn `crossorigin="anonymous"` cho script Tailwind/Lucide từ CDN). Đoán theo User-Agent; đoán sai thì client (`cppWasm.js`) tự xin lại trang với `?coep=rc` đúng 1 lần
  (ép tay: `?coep=rc` / `?coep=cl`). Response có `Vary: User-Agent`.
- **Tự host SDK** (khuyên dùng, không phụ thuộc unpkg, cùng origin nên `require-corp` không bị CDN chặn): `node scripts/vendor-wasmer.js` → `public/vendor/wasmer/`, redeploy là tự dùng
  (`WASMER_SDK_URL` ép nguồn khác). `server.js` gắn COEP + cache cho `/vendor/**` vì Worker nạp từ URL thật phải tự mang COEP.
- **Tối ưu**: tải trước SDK+clang khi trình duyệt rảnh (bỏ qua nếu Tiết kiệm dữ liệu/2G) · cache bản dịch `main.wasm` theo nội dung code + header đi kèm (bộ nhớ + Cache Storage `mnha-wasm-v1`, giữ 6 bản, sống qua tải lại trang;
  lỗi dịch không cache; file `.txt` không làm mất cache) · ghi file thư mục ảo song song · emu8086: lát chạy tự chỉnh ≈12ms + nhường bằng MessageChannel (`public/js/perfKit.js`).
- **Tự kiểm tra trên trình duyệt thật**: mở `/code/cpp/iso-check` (cần đăng nhập) trên Chrome và Safari → bảng môi trường (crossOriginIsolated, SharedArrayBuffer…) + dịch thử 3 lần (lạnh / trúng cache / code khác) + báo cáo để gửi lại.
- Test: `node test/isolation.js`, `test/perf-kit.js`, `test/cpp-wasm.js` (chạy nguyên `cppWasm.js` với SDK giả), `node -r ./test/_stubs.js test/code-isolation.js`, `test/emu-pump.js`.
- Giới hạn: không `std::thread`, không exception (wasi-libc++), nút Dừng chỉ ngừng hiển thị, hết 60 giây tự dừng.

## C++ kiểu OnlineGDB: runner riêng + web ở Vercel (khuyên dùng) — `runner/`
Web chính chỉ **chuyển yêu cầu** sang dịch vụ `runner/server.js` (Docker có g++, dùng lại `cppRunner.js`) → vẫn nhập `cin` tương tác từng dòng, `freopen` với .txt.
1. Deploy runner (Render: New → Blueprint, chọn repo, dùng `render.yaml`; hoặc `docker build -f runner/Dockerfile .` ở Railway/Fly/VPS). Đặt `CPP_RUNNER_KEY` (≥ 16 ký tự).
2. Trên Vercel đặt `CPP_RUNNER_URL=https://<runner>` và `CPP_RUNNER_KEY=<cùng khoá>` rồi redeploy.
- Khi có `CPP_RUNNER_URL` thì không dùng g++ cục bộ/WASM. Runner kiểm khoá + `x-uid` (người dùng chỉ đọc/nhập/dừng phiên của mình); kết quả vẫn lưu GitHub từ web chính (runner không cần secret GitHub).
- Gói free của Render ngủ sau ~15 phút không dùng → lần chạy đầu có thể chờ ~30–60 giây. Runner chạy code lạ: chỉ có ulimit + chặn vài hàm (xem cppRunner.js), nên để container không chứa secret nào khác.
- Runner đang ngủ (Render free): mở trang C++ → web gửi vài yêu cầu `/code/cpp/warmup` thưa dần để đánh thức; bấm Chạy mà runner chưa thức → trình duyệt tự thử lại (mỗi lúc 1 yêu cầu, giãn 4–8 giây, tối đa ~3 phút, nút Dừng hủy ngay). Máy chủ thăm dò `/health` trước khi gửi lệnh chạy thật nên không sinh phiên chạy thừa.

## Java + Python + SQL (chạy trong trình duyệt)
- Java (`.java`) và Python (`.py`): `public/js/sourceJs.js` chuyển một tập con cú pháp phổ biến sang JavaScript rồi chạy trong iframe sandbox. Có thể xem JavaScript sau dịch ngay dưới khung kết quả.
- Java hỗ trợ lớp `Main`, `main`, khai báo biến kiểu cơ bản, `System.out.print/println`, `Scanner` với `nextInt/nextDouble/nextLine` (hộp nhập), `if/else`, vòng lặp JS tương thích. Python hỗ trợ gán biến, `print`, `input`, `if/elif/else`, `while`, `for ... in range(...)`, `True/False/None`, `and/or/not`.
- Đây là bộ chuyển cú pháp mức cơ bản, **không phải JDK/JVM hoặc CPython đầy đủ**; không hỗ trợ thư viện chuẩn, OOP/collections nâng cao, hàm/lớp Python, generics Java hay toàn bộ cú pháp hai ngôn ngữ. Cú pháp ngoài tập con có thể không chạy đúng.
- SQL (`.sql`) chạy bằng engine SQL viết tay (`public/js/compiler/sql/index.js`, phương ngữ SQLite). **Database chỉ lưu ở GitHub `codes/sql-db/` dạng CSV** (`public/js/sqlDb.js`): trước mỗi lần chạy trình soạn khôi phục database từ đó (không lấy được thì không chạy, tránh ghi đè bằng bản rỗng), chạy xong thành công thì ghi lại (1 commit, bỏ qua nếu không đổi). CSV: chuỗi luôn trong "…", số để trần, NULL = ô trống; `_schema.json` giữ kiểu cột/khoá/index/view/rowid. Trình duyệt KHÔNG còn giữ bản tạm (engine không ghi localStorage, tự xoá khoá cũ `mnha-sql-db-v2:*`). Trang `/code/sql/db` (nút "Xem database" ở `/code/sql`) liệt kê database, xem từng bảng dạng lưới, xoá thủ công; trình soạn không còn nút xoá database. File `.sql` và lịch sử kết quả vẫn lưu ở `codes/sql` và `result/sql` — xoá database không ảnh hưởng lịch sử. Đổi tên file .sql thì database cũ không đi theo (xoá thủ công ở trang xem).
- Cả ba ngôn ngữ có thư mục/file riêng, dùng chung thao tác lưu, tải file, lịch sử và kết quả như các ngôn ngữ hiện có. Chạy ở trình duyệt, không cần cài Java/Python/SQLite trên server. SQL.js cần kết nối CDN khi tải thư viện lần đầu.
- Test chuyển cú pháp: `node test/source-js.js`.

## HTML + CSS (`/code/html`) — viết, xem trang, tải ảnh/âm thanh/video (mã hoá, cắt m3u8)
Lưu ở `<user_id>/codes/html/...` trên GitHub. Tạo được `.html .htm .css .js .json .svg .txt`; html nhúng css/js/ảnh/âm thanh/video **cùng thư mục** bằng đường dẫn tương đối.
- **Soạn code ⇄ View** (`controllers/html.controller.js`, `views/code/html-editor.pug`, `public/js/htmlEditor.js`): tab *Code* vừa khít màn hình (thanh trên + code + thanh link GitHub ở dưới); tab *View* hiện trang trong iframe tự cao theo nội dung → cuộn hết trang mới tới thanh link GitHub/GitLab. Bấm View tự lưu (nếu có sửa). Lỗi tải tài nguyên (vd ảnh không giải mã được) hiện ở khung đỏ phía trên.
- **Xem trang** = `GET /preview/<token>/<đường-dẫn>` (`services/code/previewServer.js`): iframe `sandbox` (không cookie, origin "null"), quyền đọc nằm trong token HMAC (`previewToken.js`, 12 giờ) → gắn TRƯỚC session trong `server.js`. Tự chèn `previewShim.js` (đo chiều cao, bắt lỗi, gắn hls.js khi cần, **nút ⬇ Tải** khi rê chuột vào ảnh/âm thanh/video, link ngoài mở tab mới).
- **Ảnh**: tải lên có mã hoá (mặc định) hoặc không (≤ 3.5MB). Khi xem: file bắt đầu bằng `MNHAENC1` mới giải mã (ở Node), còn lại trả nguyên; mã hoá mà giải mã lỗi → HTTP 422 + "Không giải mã được …" (hiện ở khung lỗi).
- **Âm thanh/video ≤ 23MB**: mã hoá trực tiếp, giữ đuôi; Node giải mã khi phát, hỗ trợ Range (tua).
- **Âm thanh/video > 23MB** (`public/js/tsMux.js` + `mediaUpload.js` + `mediaService.js`): trình duyệt **đọc từng lát** file gốc, cắt đoạn **MPEG-TS** (video H.264) hoặc **fMP4** (video codec thế hệ mới) ≤ 3.5MB (video cắt ở keyframe), gửi từng đoạn lên để mã hoá, cứ 8 đoạn ghi 1 lô + `index.m3u8` + đánh dấu tiến độ vào `mnha-media.json` (cùng thư mục). Đứt thì chọn lại đúng file để làm tiếp.
  - Âm thanh (`.mp3 .aac .m4a`): từng đoạn `.ts` mã hoá 2 chiều trực tiếp (`MNHAENC1`); Node giải mã từng đoạn khi phát.
  - Video (`.mp4 .m4v .mov`, mp4 thường — không phải mp4 phân mảnh sẵn): đoạn mã hoá **AES-128 chuẩn HLS (DRM)**; khoá lưu trong json đã bọc mã hoá 2 chiều, Node trả `key.bin` đã mở khoá.
    - **H.264 + AAC/MP3** → đoạn `.ts` (MPEG-TS), như trước.
    - **Codec thế hệ mới: H.265/HEVC (`hvc1`/`hev1`), AV1 (`av01`), VP9 (`vp09`)** (+ AAC/MP3/Opus/FLAC; H.264 + Opus cũng đi đường này) → đoạn **fMP4** `.m4s` (moof+mdat) + `init.mp4`. **Không chuyển mã**: chép nguyên mẫu nén, chỉ bọc lại, nên file lớn vẫn cắt được ngay trong trình duyệt. Lý do dùng fMP4: HLS chỉ cho AV1 trong fMP4, MPEG-TS không có AV1. `init.mp4` (chỉ cấu hình codec, không có hình) lưu base64 trong `mnha-media.json` (`init`, `codecs`) và Node trả ở `…/_media/<id>/init.mp4`; playlist có `#EXT-X-MAP` đặt **trước** `#EXT-X-KEY` nên init không bị mã hoá còn các đoạn `.m4s` vẫn AES-128. Tải về (`?dl=1`) = init + các đoạn = **mp4 phân mảnh** phát được.
    - **GOP quá nặng** (keyframe thưa / bitrate cao, nặng hơn 1 đoạn 3.5MB): tự chia tiếp ở ranh giới khung hình, không bắt nén lại. Phát liên tục bình thường; chỉ khi tua vào giữa một GOP bị chia thì hình có thể khựng/vỡ tới keyframe kế. Chỉ báo lỗi khi **một khung hình đơn lẻ** đã vượt giới hạn.
    - Phát được hay không còn tuỳ **trình duyệt/thiết bị** (AV1/HEVC cần decoder; Chrome/Edge/Firefox mới phát AV1, Safari cần chip có AV1, HEVC cần phần cứng hỗ trợ). Không hỗ trợ: ProRes, AC-3/E-AC-3 và codec khác — báo lỗi ngay lúc chọn file, trước khi tải lên.
  - Tên gốc (vd `phim.mp4`) được **khai báo là m3u8** trong json. Khi html gọi tên gốc: (1) có file trực tiếp → đọc thẳng; (2) không có → tra json, trả playlist m3u8 → hls.js (Safari phát thẳng).
  - Tải về (`?dl=1`): giữ **đuôi lúc tải lên**; media nhỏ → file gốc đã giải mã; media đã cắt → giải mã các đoạn rồi ghép thành luồng **mpegts** mang đuôi gốc (VLC/ffmpeg mở được).
  - Giới hạn: H.265/VP9/AV1, mp4 phân mảnh, mkv/webm > 23MB chưa cắt được (báo lỗi nói rõ cách xử lý); một GOP quá lớn (bitrate rất cao) cũng báo lỗi trước khi tải lên.
- **Trình phát** (`/code/html/player?dir=&file=`, `views/code/html-player.pug`, `public/js/mediaPlayer.js`): danh sách + trình phát ảnh/âm thanh/video của thư mục, nút Tải về, tự phát tiếp.
- **Xem code trên mạng** (`/code/html/online`): *Xem code* — dán link file GitHub/GitLab (repo công khai) → tab Code (chỉ đọc) và tab View (kèm css/js/ảnh/media cùng repo); *Xem thư mục* — dán link thư mục/repo → liệt kê file & thư mục con (API công khai của GitHub/GitLab, **không gửi token**; có thể bị giới hạn số lần/giờ), mở trang, xem code, hoặc trình phát. Ảnh mã hoá bởi trang này giải mã được nhờ cùng `MEDIA_ENC_KEY`; nếu không → báo lỗi.
- **Biến môi trường**: `MEDIA_ENC_KEY` (khoá chủ mã hoá media; mặc định suy từ `SESSION_ENC_KEY` — ĐỔI KHOÁ = ảnh/video đã mã hoá không giải mã được nữa), `MEDIA_MAX_BYTES` (mặc định 2GB/file), `HLSJS_URL` (nguồn hls.js, mặc định jsDelivr).
- **Lưu ý**: GitHub khuyến nghị repo < 1GB (hard limit mỗi file 100MB; mỗi đoạn chỉ ~3.5MB nên không chạm) — video rất nặng làm repo phình nhanh. Muốn kiểm tra: `npm test` (có test cắt TS bằng ffmpeg thật, mã hoá/giải mã, tải lên làm tiếp, xem từ GitHub giả).

### Trình duyệt TỰ giải mã (đỡ Fast Origin Transfer của Vercel) — `MEDIA_DIRECT`, `MEDIA_RAW_BASE`
Trước đây mọi byte media đi GitHub → hàm Vercel (giải mã bằng Node) → trình duyệt, kể cả tải về. Giờ: file mã hoá nằm công khai trong repo (repo PHẢI public), trình duyệt tải **thẳng từ `raw.githubusercontent.com`** và giải mã bằng WebCrypto; máy chủ chỉ trả **khoá nhỏ của từng file** sau khi kiểm quyền.
- **Ba lớp khoá** (`services/code/keyService.js` là cửa duy nhất): *khoá chủ* (`MEDIA_ENC_KEY`) không bao giờ ra khỏi máy chủ · *khoá file* riêng từng file (ảnh/âm thanh/video ≤ 23MB: HKDF(khoá chủ, salt trong header `MNHAENC1`) — file cũ dùng được ngay, không phải chuyển; m3u8: khoá AES-128 riêng của lần tải lên, bọc 2 chiều trong `mnha-media.json`) · dữ liệu mã hoá công khai. Lộ 1 khoá file ⇒ không suy ra khoá chủ, không mở được file khác.
- **Xem**: `GET /preview/<token>/…/__key/<tên>` → `{mode:'direct', key, raw}` (file ≤ 23MB; trình duyệt tải `raw`, giải mã AES-256-GCM từng khối → blob) · `{mode:'plain', raw}` (ảnh thường) · `{mode:'hls'}` (m3u8). Playlist m3u8 có đoạn trỏ thẳng GitHub raw, `key.bin` do máy chủ trả → hls.js tự giải mã AES-128; `backBufferLength` 20s nên xem đến đâu xả bộ đệm cũ đến đó. Trang HTML: `src` tương đối tới ảnh/âm thanh/video được đổi thành `data-mnha-src`, `previewShim` giải mã rồi mới gắn `src` (cả `el.src = …` do JS của trang gán).
- **Tải về** (`MnhaMedia.download`): tải/giải mã từng đoạn (tối đa 3 đoạn cùng lúc), ghi xuống bộ nhớ tạm của trình duyệt (OPFS, đuôi `.mnhapart`) và bỏ khỏi RAM ngay; đủ thì đổi tên về **đuôi gốc** rồi lưu (m3u8 = MPEG-TS ghép / mp4 phân mảnh như trước). Không có OPFS thì gom trong RAM tới 400MB, quá thì quay về tải qua máy chủ. Nút Tải trong iframe sandbox (origin `null`, không ghi đĩa được) gửi `postMessage` cho trang cha (`htmlEditor.js`, chỉ khi người dùng vừa bấm) để trang cha tải.
- **Kiểm quyền** (`authorize`): token `own` → chỉ file của chính người đó · token `web` → chỉ trong repo của app và đúng thư mục của chủ link (`token.uid`), file chủ đã **tắt công khai** thì người khác bị 403 (cả ở `__key`, `key.bin` lẫn đường giải mã dự phòng ở Node — tắt công khai giờ là riêng tư thật, kể cả khi nhúng vào HTML) · repo lạ/uid khác/ngoài `{uid}/codes/html` → 403. Xin khoá giới hạn 600 lần/10 phút/token, phản hồi `no-store`, trong trình duyệt khoá import `extractable:false` và chỉ nằm trong RAM.
- **Phiếu xem**: khi xem file công khai của người khác, máy chủ ghi vào `{uid_người_xem}/keys/index.json` (+ file đánh dấu `.mnha-keys`) chủ link + thư mục + thời điểm. Chỉ ghi định danh, KHÔNG ghi khoá; ghi lỗi thì bỏ qua.
- **Đường dự phòng** (CSS `url()`, `fetch()` của trang, `MEDIA_DIRECT=off`, repo private, âm thanh m3u8 tải lên trước đây dùng `MNHAENC1` từng đoạn): vẫn giải mã ở Node, nhưng luôn qua `keyService.allowDecrypt`. Trình duyệt gặp lỗi raw (vd 404 vì repo private) cũng tự quay về đường này.
- **Safari / iPhone**: trình phát kiểm codec TRƯỚC (`__key` trả `codecs`; `MediaSource`/`ManagedMediaSource`/`canPlayType`) — thiết bị không giải mã được (vd **AV1** trên iPhone trước 15 Pro / Mac trước M3) thì báo rõ lý do + gợi ý tải về / nén lại H.264·H.265, không quay mãi. Codec được hỗ trợ: hls.js trước (đoạn tải thẳng GitHub bằng XHR), lỗi nặng/không có MSE → phát native bằng playlist master `?master=1` (có `CODECS`, cần cho fMP4 H.265/AV1), chờ tối đa 9s. Không có đường nào tự động đi qua máy chủ (`?proxy=1` vẫn còn ở máy chủ nhưng trình phát không dùng).
- **Giới hạn thật**: người đã đăng nhập và được quyền xem một file vẫn lấy được khoá/bản giải mã của chính file đó bằng DevTools (trình duyệt phải phát được). Thiệt hại chỉ nằm trong file họ được xem. Repo public ⇒ mọi file khác trong repo (code, kết quả chạy, `cookies/index.json` đã mã hoá) cũng công khai; GitHub khuyến nghị repo < 1GB và `raw` có giới hạn tần suất.
- Test: `node -r ./test/_stubs.js test/html-keys.js` (khoá, kiểm quyền, phiếu xem, playlist, giải mã WebCrypto, ghi đè HTML).

### Cloudflare R2 cho video / âm thanh — thay GitHub media đang khoá

Ảnh vẫn đi GitHub (`mediaRepo.facade()`); **video/âm thanh mới** đi Cloudflare R2. Khi R2 lỗi, đoạn/file + `m3u8` được ghi sang **repo GitHub dự phòng** (tài khoản khác, token riêng). Media cũ không có `storage` vẫn đọc GitHub như trước.

- **Cấu hình** (`services/connect/cloudflare.js`): `v-s/cloudflare.json` (đổi bằng `CLOUDFLARE_INDEX_PATH`), lưu qua `/connect` (admin mặc định). Access Key, Secret và token dự phòng mã hoá AES-256-GCM bằng `services/connect/crypto.js` với AAD `cloudflare|accessKeyId`, `cloudflare|secretAccessKey`, `cloudflare|fallbackToken`; khoá lấy từ `CONNECT_ENC_KEY` (fallback `SESSION_ENC_KEY`). `runtime()` trả `{ storage, fallback, direct, error }`; storage ghi vào manifest **không chứa khoá**.
- **Chọn kho** (`mediaService.targetFor`): ảnh → `github`; video/âm thanh → `cloudflare` nếu đủ cấu hình, ngược lại `github-fallback`, cuối cùng mới về đường GitHub cũ. `CLOUDFLARE_REQUIRED=on` → 503 thay vì ghi GitHub khi chưa cấu hình.
- **Direct (≤ 23MB)**: mã hoá `MNHAENC1` (salt trong entry `enc.salt`), ghi 1 object R2 tại đúng đường dẫn gốc; lỗi ghi → file trong repo dự phòng. Đọc/giải mã theo `storage`; `keyService` trả URL trực tiếp qua `cloudflare.urlFor` (public/presign) hoặc để trình duyệt đi qua `/preview`.
- **HLS (> 23MB)**: đoạn `.ts`/`.m4s` mã hoá AES-128-CBC, `index.m3u8` + tiến độ + khoá bọc trong `mnha-media.json` ở repo chính. Entry có `storage`; khi lẫn kho, `segStorage[i]` ghi kho của từng đoạn. R2 lỗi từng đoạn → đoạn đó sang dự phòng (client nhận `notice`); không đoạn nào lên R2 → chuyển `storage` sang `github-fallback`; R2 lỗi ghi `m3u8` → ghi `m3u8` dự phòng. Đoạn/m3u8 dự phòng được commit theo từng lô nên đứt mạng vẫn làm tiếp được.
- **Đọc/phát** (`previewServer`): `ownSource` đọc object R2/repo dự phòng theo `storage`/`segStorage`; playlist do máy chủ dựng lại mỗi lần xem, mỗi đoạn trỏ `cloudflare.urlFor` (public, presign 6 giờ, hoặc `null` → `/preview`). `MEDIA_DIRECT=off` buộc mọi thứ qua máy chủ. `key.bin` luôn qua máy chủ sau kiểm quyền.
- **Xoá/ghi đè**: `purgeEntry` xoá object/prefix trên R2 (`deletePrefix`) hoặc repo dự phòng (`fallbackRemovePrefix`) trước khi ghi bản mới/xoá media.
- **Biến môi trường**: `CLOUDFLARE_INDEX_PATH` (mặc định `v-s/cloudflare.json`), `CLOUDFLARE_REQUIRED` (`off`; `on` = bắt buộc R2/dự phòng cho video/âm thanh), `GITHUB_FALLBACK_TOKEN` (tuỳ chọn, dự phòng khi token chưa lưu trong json), `MEDIA_DIRECT`, `MEDIA_RAW_BASE`.
- **Bảo mật**: object trên R2/repo dự phòng là bản mã hoá; manifest/summary không chứa khoá thật. Đổi `MEDIA_ENC_KEY`/`CONNECT_ENC_KEY` = mất khả năng đọc media/khoá đã lưu.
- Hướng dẫn người dùng + xử lý lỗi: `guide/connect-cloudflare.md`. Test: `node -r ./test/_stubs.js test/cloudflare.js` (ảnh→GitHub, direct/HLS→R2, R2 lỗi→dự phòng, đọc media cũ, purge, không lộ khoá).

## Emu8086 chạy TRONG TRÌNH DUYỆT (nhiều người / nhiều tab chạy cùng lúc) — ĐÃ CHỐT, đừng đưa về phiên trên máy chủ
- Trước đây emu8086 giữ phiên trong RAM của 1 instance Vercel → request sau rơi sang instance khác → "Phiên chạy không còn". Giờ mỗi người có **máy ảo riêng trong tab của mình**, không có phiên trên máy chủ nên không giới hạn số người chạy cùng lúc.
- `GET /code/emu8086/engine.js` (`ctrl.emuEngine`) gói NGUYÊN `services/emu8086/assembler.js` + `machine.js` thành `window.Emu8086 = { Machine, AsmError, assemble }` (không nhân đôi mã). Trang sửa emu8086 nạp script này trước `codeEditor.js`.
- `public/js/codeEditor.js` (`runEmuBrowser`, `emuPump`, `emuSend`, `emuFinish`, `emuStop`): dịch + chạy từng lát 100000 lệnh rồi nhường trình duyệt; phím gõ / ô nhập dòng đưa thẳng vào `Machine.feed`. Xong thì `POST /code/emu8086/client-result` chỉ để **lưu lịch sử** (`user_id/result/emu8086/`, cùng định dạng cũ + `runIn:'browser'`).
- Không nạp được `engine.js` → tự lùi về cách cũ (phiên trên máy chủ, `/code/:lang/run`); `MAX_SESSIONS_PER_USER` = 5 áp cho đường lùi này và C++.
- Test: `node -r ./test/_stubs.js test/emu-browser.js` (5 máy ảo độc lập chạy xen kẽ, không lẫn dữ liệu).

## Trình soạn code — tính năng DÙNG CHUNG cho MỌI ngôn ngữ (`public/js/editorKit.js`)
Áp dụng cho emu8086, C++, HTML/CSS/JS và mọi dạng code thêm sau này (trang nào có `<textarea>` soạn code đều gọi `EditorKit.attach(textarea, { lang, file, readOnly })`;
dạng mới chỉ cần thêm 1 nhánh trong `cfgFor()`: dấu chú thích, độ thụt, có tự đóng ngoặc hay không).
- **Ctrl + /** (hoặc nút *Chú thích (Ctrl+/)* trên thanh trên): chú thích / bỏ chú thích các dòng đang chọn — `//` (C++, JS), `;` (emu8086), `<!-- -->` (HTML, SVG), `/* */` (CSS). Có dòng chưa chú thích → chú thích hết; tất cả đã chú thích → bỏ. `.txt` không có chú thích.
- **Tự đóng ngoặc**: gõ `(` `[` `{` `"` `'` (và `` ` `` ở .js) → tự thêm ký tự đóng; gõ ký tự đóng thì nhảy qua; Backspace giữa cặp xoá cả cặp; bôi đen rồi gõ `(` → bọc lại; không đóng khi đứng trước chữ khác hoặc dấu nháy sau chữ (don't). Gõ `}` ở dòng chỉ có khoảng trắng → tự lùi 1 cấp.
- **Enter**: giữ độ thụt của dòng trên (đã Tab rồi xuống dòng thì tự căn như cũ). Enter giữa `{|}` (cũng `( )`, `[ ]`, và `<div>|</div>` ở HTML) → `}` nằm ở dòng dưới, con trỏ ở dòng giữa đã thụt vào 1 cấp. Dòng kết thúc bằng `{` mà chưa có `}` → dòng sau thụt thêm 1 cấp.
- **Tab / Shift+Tab**: thụt / lùi 1 cấp (4 dấu cách; HTML/CSS/JS 2 dấu cách); chọn nhiều dòng thì áp cho tất cả các dòng.
- Không can thiệp khi đang gõ tiếng Việt bằng bộ gõ (IME), khi trang chỉ-xem (code trên mạng), hay phím có Ctrl/Alt (trừ Ctrl+/). File dữ liệu `.txt` của C++ không tự đóng ngoặc.
- Logic là hàm thuần có test: `node test/run.js editor`.

## Gấp / mở khối code (`public/js/foldKit.js`) — C++, Java, Python, SQL, HTML
- Rê chuột vào lề số dòng → hiện mũi tên ▾ cạnh các dòng mở khối; bấm để thu gọn, dòng đã thu gọn hiện ▸ và dạng `int main() { … }`. Bấm vào phần … cũng mở lại được.
- Phím: Ctrl+Shift+[ thu gọn khối tại con trỏ, Ctrl+Shift+] mở khối tại con trỏ. Nút "Thu gọn tất cả" / "Mở rộng tất cả" trên thanh trên (có ở mọi môi trường; `codeEditor.js` tự ẩn nút nếu ngôn ngữ/đuôi đó không gấp).
- Số dòng luôn là số dòng thật. Lưu / chạy / so sánh "chưa lưu" đều dùng `fold.getText()` (code đầy đủ), KHÔNG đọc thẳng `ed.value`. Gõ/xoá đụng vào dòng thu gọn thì khối tự mở trước, không mất code ẩn.
- Khối gấp được theo ngôn ngữ: **C++** `{ }`, `/* */` · **Java** `{ }`, `/* */`, text block `"""` · **Python** theo thụt lề (def/class/if/else/for/while/try/with…), ngoặc `( [ {` nhiều dòng, chuỗi `"""` nhiều dòng · **SQL** `( )` nhiều dòng, cả câu lệnh nhiều dòng (tới `;`/`DELIMITER`), `BEGIN…END`, `CASE…END`, `IF/WHILE/LOOP/REPEAT … END …`, `/* */` (`BEGIN;` giao dịch không phải khối) · **HTML/CSS/JS/JSON** thẻ, `{ } [ ] ( )`, `<!-- -->`.
- Không gấp: file `.txt` (dữ liệu) và emu8086 (`NO_FOLD`). Ngôn ngữ MỚI chưa đăng ký riêng → mặc định gấp theo `{ }`. `FoldKit.attach` phải gắn TRƯỚC `EditorKit.attach`. Quy tắc thêm môi trường mới: xem mục 3 của "QUY TẮC BẮT BUỘC" ở đầu file này.
- Test: `node test/run.js fold` (test/fold-kit.js, test/fold-kit-dom.js).

## Database SQL MẪU — thư mục "Example" có logo riêng (🎓 + nhãn "Có sẵn") — ĐỪNG gộp với thư mục của người dùng
- Dữ liệu mẫu nằm trong repo: `public/sql-samples/Example/<tên-file-sql>/{_schema.json, <bảng>.csv}` (cùng định dạng `codes/sql-db`; nằm trong `public/` để Vercel `includeFiles` luôn mang theo). Hiện có `SQL_2_database_MySQL_Workbench` (15 bảng Northwind + stops/route) và `test123` (users, products, categories, product_images, messages). **Thêm mẫu mới = thả thêm 1 thư mục vào đây**, không cần sửa code.
- `services/code/sqlSamples.js`: `list()` / `read(file)` / `isSampleDir(dir)`. Khoá nội bộ của thư mục mẫu là dir **`@Example`** (có `@` nên không bao giờ trùng thư mục `Example` do người dùng tự tạo — `cleanDir` không cho `@`). Tên hiển thị vẫn là "Example".
- `GET /code/sql/db/list` trả mẫu (`sample:true`) trước, rồi database của người dùng. `GET /code/sql/db/load?dir=@Example&file=x.sql` đọc từ đĩa (không qua GitHub). **Chỉ đọc**: `/save` và `/delete` với `@Example` → 403; `SqlDb.save` (client) bỏ qua, trả `{saved:false, readonly:true}`.
- `POST /code/sql/db/clone {from:'@Example', file, name, dir?}` → chép mẫu thành database của người dùng (409 nếu tên đã có). Bản sao là database thường: biểu tượng 📁/🗄 như mọi thư mục người dùng tự tạo, sửa/xoá được.
- Giao diện (`public/js/sqlDbTree.js`): thư mục mẫu luôn nằm đầu cây, biểu tượng 🎓 + nhãn cam "Có sẵn", file mẫu có nhãn "Mẫu"; thư mục người dùng tự tạo (kể cả tên "Example") dùng 📁/📂. Trang `/code/sql/db`: database mẫu không có nút "Xoá", thay bằng "Sao chép về database của tôi". Tab "Database chạy" của trình soạn SQL tick được database mẫu để JOIN/chạy chung; **sao chép khi ghi (copy-on-write)**: nếu lần chạy làm đổi database mẫu (DELETE/UPDATE/INSERT/DROP…), `SqlDbPick.save` chép NGUYÊN database mẫu đó (trạng thái sau khi chạy) sang database của file đang chạy (vd `test123.sql`) và lưu ở đó, ghi `schema.db.overrides:['@Example|test123.sql']`; mẫu gốc không bao giờ bị ghi. Lần chạy sau `SqlDbPick.load` thấy file đã giữ bản sao → bỏ bản mẫu gốc (nên bảng đã DROP không "sống lại"). Chạy chỉ đọc (SELECT) thì không sinh bản sao. Database của file đang chạy phải được tick, nếu không thay đổi trên mẫu bị bỏ (có ghi chú). `toFiles`/`fromFiles` (`sqlDb.js`) mang theo `overrides`; database chỉ còn `overrides` vẫn không bị coi là trống.
- Test: `node test/sql-samples.js`.

## File .txt trắng
GitHub lưu được file rỗng nhưng Contents API trả `content` rỗng → trước đây `readBinaryFile` coi là "quá lớn" → **lỗi 500** khi mở/chạy (vd `/code/cpp/edit?...&file=input2.txt`). Đã sửa 2 lớp:
1. `readBinaryFile` / `readBinaryFileLarge`: `size === 0` → trả Buffer rỗng.
2. `.txt` trắng được ghi tạm `EMPTY_TXT_PLACEHOLDER` = xuống dòng + `hap-du-lieu-input-vao-day` (config/codeConfig.js) khi tạo/lưu; mở file `.txt` đang trắng (kể cả file rỗng cũ) cũng hiện dòng này. Khi **chạy**, file chỉ chứa đúng dòng gợi ý được nạp như file RỖNG (`siblingTextFiles`). File chương trình ghi ra (output.txt…) giữ nguyên, không thêm dòng gợi ý.

## Thư mục: Đổi tên, link chia sẻ (mọi dạng code, kể cả html)
- Nút **Đổi tên** (thư mục đang xem, và từng thư mục con trong danh sách) → `POST /code/:lang/rename-folder {dir, name}`; chỉ đổi đoạn cuối của đường dẫn, tên theo luật thư mục (chữ, số, `-`, `_`); báo lỗi nếu trùng tên. Làm bằng **1 commit** (chuyển sha blob sang đường dẫn mới + xoá đường dẫn cũ, `codeStore.renameFolder`) nên ảnh/media mã hoá (`_media`, `mnha-media.json`) đi theo nguyên vẹn. Lịch sử kết quả cũ vẫn ghi tên thư mục cũ.
- Thanh **Link GitHub của thư mục này** (kiểu `…/tree/<nhánh>/<user_id>/codes/<lang>/<thư mục>`) + nút Sao chép, giống thanh chia sẻ file code. Repo riêng tư thì chỉ chủ repo mở được link.
- JS dùng chung: `public/js/folderTools.js`.

## Đọc thư mục trên mạng (emu8086, C++) — `/code/:lang/online/folder?url=`
Trang *Xem code trên mạng* có 2 ô: **Xem tệp code** (dán link file, như cũ) và **Đọc thư mục** (dán link thư mục/repo GitHub·GitLab công khai). Danh sách chỉ hiện file **liên quan tới dạng code** (`LANGS[lang].exts`: C++ = `.cpp .txt .h .hpp …`, emu8086 = `.asm`; file khác chỉ được đếm "đã ẩn N file"), thư mục con vẫn hiện để đi sâu. Bấm tên file → mở như *Xem tệp code* (chỉ xem, chạy được). Trang xem code trên mạng có nút **Đọc thư mục** dẫn tới thư mục chứa file đó. Dùng API công khai, không gửi token (có thể bị giới hạn số lần/giờ). HTML vẫn dùng *Xem thư mục* riêng (`/code/html/online/folder`).
- **Đổi tên file** (nút "Đổi tên" cạnh từng file code/.txt): `POST /code/:lang/rename-file {dir, file, name}`; không gõ đuôi thì giữ đuôi cũ; trùng tên thì báo lỗi; 1 commit giữ nguyên nội dung (`codeStore.renameFile`). Ảnh/âm thanh/video của HTML chưa có nút đổi tên.

### Bật / tắt công khai ảnh · âm thanh · video (HTML)
- Ở **trình phát của tôi** (`/code/html/player?dir=...&file=...`) mỗi file có nút **Đang công khai / Đang riêng tư** (`POST /code/html/media/visibility {dir, name, public}`).
- Tắt công khai: tên file được ghi vào `private: [...]` trong `mnha-media.json` (cùng thư mục); ảnh chưa mã hoá **bị mã hoá ngay** (repo công khai nên bản rõ vẫn tải thẳng được; âm thanh/video vốn luôn mã hoá). Ghi đè ảnh cùng tên lúc đang riêng tư cũng luôn mã hoá. Bật lại công khai: giữ bản đã mã hoá (máy chủ tự giải mã khi phát).
- Trang **Xem thư mục trên mạng** + trình phát trên mạng không liệt kê file riêng tư (các file còn lại hiện bình thường). Tắt công khai CHỈ ẩn khỏi danh sách/trình phát: nhúng vào html (`<img src>`, `<video src>`...) vẫn chạy bình thường, cả khi xem trang qua link trên mạng.
- Thư mục chỉ có media đã cắt m3u8 (danh sách file rỗng vì `mnha-media.json`/`_media` bị ẩn) vẫn đọc manifest để hiện video và nút trình phát.
- **Giới hạn file**: dạng HTML gần như không giới hạn (trần **50MB**, vì GitHub 100MB/file và Vercel 60s). Vercel chặn request/response > 4.5MB nên file lớn được **lưu theo phần** (`PUT /code/html/save/part` ≤ 3.5MB mỗi phần + `POST /code/html/save/finish`, biên nhận HMAC) và **tải riêng** (`GET /code/html/raw`, `/code/html/online/raw`, ghi từng khúc) thay vì nhúng vào trang; preview file lớn cũng ghi từng khúc. Code HTML KHÔNG mã hoá — chỉ ảnh/âm thanh/video. Các dạng code khác (C++, emu8086) vẫn 200KB.

## Web kết nối (nhiều Vercel + tải media dự phòng)
Web chính (`https://repository-mnha.vercel.app`) có thể dùng **nhiều Vercel project cùng codebase** làm "web dữ liệu"
để nhận ảnh / âm thanh / video. Mỗi web dữ liệu tự đăng ký vào `v-s/index.json` của repo GitHub chính; web chính chọn
web còn sống, ký phiếu để trình duyệt gửi **thẳng** file lên web đó, và tự chuyển web khi lỗi.

### 1. Dựng một web dữ liệu
- Tạo Vercel project mới từ **cùng repo/mã nguồn**, ví dụ domain `https://repository-mnha-data-1.vercel.app`.
- `.env` phải **GIỐNG HỆT** web chính ở mọi biến bí mật; chỉ đổi 4 biến:
```
DATA_NODE=on
NODE_ID=repository-mnha-data-1
NODE_URL=https://repository-mnha-data-1.vercel.app
NODE_NAME=Web dữ liệu 1
```
- Web chính để `DATA_NODE=off` (hoặc bỏ trống). Mẫu đầy đủ ở `.env.example` và ngay trên trang `/connect`.
- Các biến phải giống: `MONGODB_URI`, `SESSION_SECRET`, `SESSION_ENC_KEY`, `MEDIA_ENC_KEY`, `CONNECT_ENC_KEY`,
  `CONNECT_HMAC_KEY`, `GITHUB_TOKEN`, `GITHUB_MEDIA_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`.
  Khác khoá → không giải mã được khoá kết nối / không xác thực được phiếu tải / không đọc được media đã mã hoá.
- Deploy lại sau khi sửa env. Kiểm tra nhanh: `GET https://<web-dữ-liệu>/api/node/health` → `{"ok":true,"id":"..."}`.
- File `connect/vercel/index.js` chỉ hoạt động khi `DATA_NODE=on`; `server.js` mount `/api/node/*` và trang `/connect`
  riêng cho web dữ liệu. Web chính dùng các module trong `services/connect/`.

### 2. Đăng nhập và khoá kết nối (connection key)
- Web dữ liệu **chỉ cho admin mặc định** đăng nhập: `role === 'admin' && userKey == null`. Admin tổ chức, student,
  client đều bị chặn; đăng ký / OTP cũng bị tắt trên web dữ liệu (`controllers/auth.controller.js`).
- **Lần đầu** admin mặc định đăng nhập, `connect/vercel.onAdminLogin` gọi `ensureRegistered()`:
  - Nếu web chưa có trong `v-s/index.json`: sinh khoá ngẫu nhiên 32 byte (64 ký tự hex), **mã hoá 2 chiều**
    AES-256-GCM (AAD gắn với id web) rồi ghi `keyEnc`; bản rõ chỉ giữ trong session để hiện **đúng một lần**.
  - Nếu đã có: giữ nguyên khoá cũ, chỉ cập nhật tên/URL.
- Trang `/connect` của web dữ liệu hiện khoá đầy đủ **một lần** sau khi tạo (đọc xong xoá khỏi session); các lần sau chỉ
  hiện `keyHint` (4 ký tự cuối). Nút **Đổi khoá** (`POST /connect/rotate-key`) tạo khoá mới — web chính tự dùng khoá mới
  ở lần kiểm tra kế tiếp. Mất khoá thì đổi khoá mới, không xem lại được.
- Khoá **không bao giờ** gửi cho client/trình duyệt thường và không đi qua URL/log. Nó chỉ dùng server-server để ký
  yêu cầu `POST /api/node/status`; request chỉ mang HMAC + timestamp, không mang khoá.

### 3. Sổ đăng ký `v-s/index.json`
```json
{
  "v": 1,
  "nodes": [{
    "id": "repository-mnha-data-1",
    "url": "https://repository-mnha-data-1.vercel.app",
    "name": "Web dữ liệu 1",
    "enabled": true,
    "keyEnc": "v1.<iv>.<tag>.<ciphertext>",
    "keyHint": "a1b2",
    "createdAt": "2026-...",
    "health": { "ok": true, "ms": 123, "error": null, "statusOk": true, "version": "..." },
    "vercel": { "fastDataTransfer": 0, "fastOriginTransfer": 0, "updatedAt": "2026-..." }
  }],
  "updatedAt": "2026-..."
}
```
- `id` lấy từ host đã chuẩn hoá (`registry.idForUrl`): `https://repository-mnha-data-1.vercel.app` →
  `repository-mnha-data-1`, khớp `NODE_ID` và `usage.nodeId()`.
- Mọi thao tác ghi đều qua `registry.mutate()`: đọc kèm SHA → sửa → ghi kèm SHA, tự đọc lại và thử lại khi xung đột,
  nên nhiều web dữ liệu đăng ký cùng lúc vẫn an toàn.
- Đây là **nguồn duy nhất** cho: danh sách web, thứ tự tải lên (cũ → mới), khoá ký kiểm tra trạng thái, số liệu Vercel
  nhập tay. File nằm trong repo chính; lộ file cũng không lấy được khoá nếu không có `CONNECT_ENC_KEY`.

### 4. Trang `/connect` của web chính
Chỉ admin mặc định dùng được (`routes/connect.js` gắn `requireDefaultAdmin`).
- Thêm web bằng URL gốc (không kèm đường dẫn); **Kiểm tra** duyệt lần lượt **cũ → mới**, lưu `health` và trạng thái.
- Đổi tên / bật-tắt / xoá web; dán khoá kết nối thủ công (nếu web đã tạo khoá mà chưa tự đăng ký); nhập số liệu Vercel.
- **Fast Data Transfer** ≈ dữ liệu trình duyệt ⇄ web (bytes vào + ra). **Fast Origin Transfer** ≈ dữ liệu web ⇄ GitHub
  (đọc + ghi qua `githubService`). Vercel không có API công khai cho 2 chỉ số này, nên app **tự đo xấp xỉ** theo request
  và ghi vào `v-s/usage.json`; số chính thức của Vercel do admin nhập tay và cộng thêm. Trang ghi rõ đây là số ước lượng.
- Mỗi web có một ô `.env` mẫu **giống hệt nhau**, chỉ khác 4 dòng `DATA_NODE` / `NODE_ID` / `NODE_URL` / `NODE_NAME`.

### 5. Luồng tải media và chuyển web dự phòng
1. Người dùng bấm Tải lên → `POST /code/html/upload/init` (đã qua `requireMediaUploader`).
2. Web chính gọi `nodes.pickForUpload()`: đọc các web đang bật trong `v-s/index.json`, duyệt **tuần tự cũ → mới**,
   kiểm tra `GET /api/node/health` (timeout 4 giây, cache 60 giây). Web đầu tiên OK là **primary**, các web còn lại là
   **candidates**. Web lỗi bị tạm nghỉ 90 giây (`nodes.markFailed` qua `POST /code/html/upload/node-fail`).
3. Web chính trả `mode:'node'` kèm `node`, `candidates`, `uploadId`, `token`, `ttl` và `checks`. `token` là phiếu HMAC
   (`services/connect/uploadToken.js`), hạn 2 giờ (`UPLOAD_TOKEN_TTL_MS`), gắn chặt `uid + uploadId + tên file + thư mục`.
4. Trình duyệt (`public/js/mediaUpload.js`) gửi file **trực tiếp** tới web dữ liệu, hiện "Web: &lt;tên&gt; — tiến trình";
   không quay lại web chính nên không tốn thêm một lần Fast Origin Transfer.
5. Endpoint trên web dữ liệu: `POST /api/node/media/init`, `PUT /part`, `POST /finish`, `PUT /seg`,
   `POST /commit`, `POST /visibility`, `POST /delete`. Xác thực bằng header `X-MNHA-Upload: Bearer <token>`
   (hoặc `Authorization`, body/query `token`) — **không dùng cookie**; phiếu phải khớp đúng `dir`/`name`/`uploadId`.
6. Web đang dùng lỗi giữa chừng → trình duyệt báo web chính cho web đó nghỉ, rồi thử candidate kế tiếp với cùng
   `uploadId` (web mới ký lại phiếu nếu cần, đọc `mnha-media.json` để làm tiếp đoạn đã có). Hết candidate → lỗi rõ ràng.
7. Không có web nào hoạt động:
   - `CONNECT_FALLBACK_LOCAL=on` (mặc định) và `CONNECT_REQUIRED` khác `on`: tải lên máy chủ chính, kèm thông báo
     "… Tạm thời tải lên máy chủ chính."
   - `CONNECT_FALLBACK_LOCAL=off` hoặc `CONNECT_REQUIRED=on`: HTTP 503 `NO_NODE` với câu
     "Chưa có web kết nối nào. Hãy vào /connect thêm web dữ liệu trước khi tải ảnh / âm thanh / video lên."

### 6. Chặn tài khoản chưa duyệt tải media
- Chỉ chặn **tải ảnh / âm thanh / video** (`middleware/uploadAuth.js` → `requireMediaUploader` gắn vào các route
  `/code/html/upload/*`). Sửa code, tạo thư mục, chạy code, xem file… vẫn dùng bình thường.
- Được tải: admin mặc định, admin tổ chức, student, client có `status='approved'`. Bị chặn: `pending`, `rejected`,
  `disabled`, hoặc client chưa được duyệt.
- Thông báo đúng dạng: **"Tài khoản bị … vì vậy hãy nhắn quản trị viên để mở tính năng này."**
  (`chưa được duyệt` / `bị từ chối` / `bị vô hiệu hoá` / `chưa được cấp quyền tải lên`).
- Trang HTML ẩn khu vực tải lên với tài khoản bị chặn; API trả 403 kèm `code: 'UPLOAD_NOT_ALLOWED'`.

### 7. Tự xoay vòng repo media (~500MB)
- Bật mặc định bằng `MEDIA_REPO_POOL=on`; `services/connect/mediaRepo.js` bọc `githubService` và định tuyến:
  - `mnha-media.json`, `v-s/`, `cookies/`, `*/keys/*` → **luôn ở repo chính** (một nguồn duy nhất).
  - File/đoạn media → repo **đang dùng** trong `v-s/media-repos.json`.
- Khi repo đang dùng đạt `MEDIA_REPO_LIMIT_BYTES` (mặc định 500MB), app tạo repo mới
  `<GITHUB_MEDIA_REPO_PREFIX>-N` (mặc định `repository-mnha-media-1`, `-2`…) bằng `GITHUB_MEDIA_TOKEN`
  (cần quyền tạo repo; có thể dùng chính `GITHUB_TOKEN`), ghi vào `v-s/media-repos.json` rồi ghi tiếp.
  `MEDIA_REPO_PRIVATE=on` nếu muốn repo mới ở chế độ riêng tư.
- Khi **đọc**, app gộp cây thư mục + blob của repo chính và **tất cả** repo media, nên media cũ vẫn phát/tải bình thường.
  Xoá file thì tìm đúng repo đang chứa file đó.
- Chỉ đường dẫn hệ thống thay đổi thì **không** tạo repo mới / không xoay vòng.
- `MEDIA_REPO_POOL=off` → quay lại hành vi cũ (mọi thứ trong repo chính), hữu ích khi chạy test hoặc repo nhỏ.

### 8. Biến môi trường liên quan
| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `DATA_NODE` | `off` | `on` = web dữ liệu (khóa đăng nhập thường, mở `/api/node/*`). |
| `NODE_ID` / `NODE_URL` / `NODE_NAME` | — | Danh tính web dữ liệu; `NODE_ID` nên trùng id trong `v-s/index.json`. |
| `CONNECT_INDEX_PATH` | `v-s/index.json` | Sổ đăng ký web. |
| `CONNECT_USAGE_PATH` | `v-s/usage.json` | Bộ đếm lưu lượng theo ngày (giữ 62 ngày). |
| `CONNECT_ENC_KEY` | — | Khoá mã hoá khoá kết nối (≥ 32 ký tự); fallback `SESSION_ENC_KEY`. |
| `CONNECT_HMAC_KEY` | — | Khoá ký phiếu tải lên; fallback `CONNECT_ENC_KEY` → `MEDIA_ENC_KEY` → `SESSION_ENC_KEY`. |
| `CONNECT_PROBE_TIMEOUT_MS` | `4000` | Thời gian chờ kiểm tra một web. |
| `UPLOAD_TOKEN_TTL_MS` | `7200000` | Hạn phiếu tải lên (2 giờ). |
| `CONNECT_FALLBACK_LOCAL` | `on` | Không có web → tải lên máy chủ chính. |
| `CONNECT_REQUIRED` | `off` | `on` = bắt buộc có web, không fallback. |
| `MAIN_URL` | `https://repository-mnha.vercel.app` | Địa chỉ web chính, hiện trong `.env` mẫu. |
| `MEDIA_REPO_POOL` | (bật khi `on`) | Bật xoay vòng repo media. |
| `MEDIA_REPO_LIMIT_BYTES` | `524288000` | Ngưỡng xoay vòng (~500MB). |
| `MEDIA_REPO_INDEX_PATH` | `v-s/media-repos.json` | Danh sách repo media + repo đang dùng. |
| `GITHUB_MEDIA_TOKEN` | — | Token tạo repo mới; mặc định dùng `GITHUB_TOKEN`. |
| `GITHUB_MEDIA_OWNER` | `GITHUB_OWNER` | Chủ repo media. |
| `GITHUB_MEDIA_REPO_PREFIX` | `<GITHUB_REPO>-media` | Tiền tố tên repo mới. |
| `MEDIA_REPO_PRIVATE` | `off` | Repo media mới là private. |

### 9. Kiểm thử
```
node test/run.js                 # toàn bộ test (tự tìm test/*.js)
node test/html-upload-client.js  # riêng phần chọn web / phiếu tải ở trình duyệt
```
Test dùng `githubService` giả qua `require.cache`, không gọi GitHub thật. Các test cũ vẫn chạy với
`MEDIA_REPO_POOL` tắt để giữ nguyên hành vi mặc định.

### 10. Dữ liệu chỉ đi qua web kết nối (web chính chỉ lo giao diện + backend)
- Web chính trên mạng (vd `https://repository-mnha.vercel.app`) **không nhận và không phát dữ liệu** ảnh / âm thanh / video: tải lên đi thẳng tới web kết nối (mục 5); **xem và tải xuống** cũng dùng địa chỉ `<web-kết-nối>/preview/<token>/…` (cùng khoá `.env`, nên token của web chính dùng được).
- Không có web kết nối nào hoạt động → lỗi `NO_NODE` rõ ràng (trang trình phát báo lỗi, tab View báo lỗi). **Không còn tự lùi về web chính**; `CONNECT_FALLBACK_LOCAL` không còn tác dụng với web chính.
- Các route ghi dữ liệu trực tiếp lên máy chủ (`/code/html/upload/local/init|part|finish|seg|commit`) chỉ mở ở **localhost** và **web dữ liệu**; ở web chính trả 403 `DATA_ON_NODE` (`services/connect/locality.js`).
- **localhost** (không phải Vercel) tự nối dữ liệu với chính localhost, không cần web kết nối.
- Mọi trang có nhãn `Web kết nối: <tên> (<id>)` trên thanh đầu (`GET /api/connect-info`, `public/js/connectBadge.js`); trình phát và nút Tải ghi rõ đang xem / tải qua web nào.
- Chưa đổi: xoá media đã cắt và bật/tắt công khai (`/code/html/media/delete|visibility`) vẫn gọi web chính (chỉ sửa danh sách mnha-media.json, không chuyển file).



## Nhiều repo GitHub dữ liệu (services/githubPool.js)

- `GITHUB_REPO=repository-mnha-database` là repo chính. Khi đạt `GITHUB_REPO_LIMIT_MB` (mặc định 200MB), server tự tạo `repository-mnha-database-1`, rồi `-2`, `-3`… và ghi tiếp vào repo mới nhất.
- **Quy tắc chọn repo (ĐÃ CHỐT — Claude sau này KHÔNG sửa lại quy tắc này):**
  - **File CHỮ (code) luôn ở repo chính**: `.asm .inc .c .cc .cpp .cxx .h .hh .hpp .hxx .inl .ipp .tpp .java .py .r .rmd .net .sql .txt .html .htm .css .js .mjs .json .svg .md .xml .csv` và `.keep` — kể cả html/css/js của dạng HTML. Danh sách nằm ở `isText()` trong `services/githubPool.js`; dạng code mới có đuôi chữ khác thì thêm vào `TEXT_EXT_RE` ở đó.
  - **Chỉ file TẢI LÊN** (ảnh, âm thanh, video, docx, pdf…) và đoạn media đã cắt trong `_media/` mới sang repo phụ `-1`, `-2`… (file mới → repo đang dùng; file đã có → ghi đè đúng repo đang chứa nó).
  - Dữ liệu hệ thống (`v-s/`, `cookies/`, `*/keys/*`, `mnha-media.json`, `*.json`) vẫn luôn ở repo chính như trước.
  - File chữ **cũ** đang nằm ở repo phụ (từ trước khi chốt quy tắc) vẫn đọc được; lần lưu kế tiếp sẽ ghi sang repo chính (bản ở repo chính được ưu tiên khi đọc), còn xoá thì xoá cả bản cũ sót ở repo phụ. Không có bước chuyển hàng loạt.
  - Link chia sẻ **thư mục** trỏ về repo chứa file chữ của thư mục (repo chính) nếu có; thư mục chỉ có file tải lên thì trỏ repo phụ chứa chúng.
  - **Chuyển code cũ (.java .py .sql .r .rmd .net và .asm .inc của emu8086) về repo chính**: file lưu trước khi có đuôi java/py/sql trong quy tắc (hoặc .asm/.inc lưu thời repo chính chưa ghim file chữ) nằm ở repo phụ. Chạy `npm run migrate:code-to-main` (xem trước) rồi `node scripts/migrate-code-to-main.js --yes` (chạy thật; `--ext=java,py,sql,asm,inc,r,rmd,net` mặc định; `--all` = mọi file chữ). Chép sang repo chính trước, thành công mới xoá bản phụ; chạy lại nhiều lần không sao. Logic ở `services/githubMigrateCode.js`.
  - Test: `node test/github-pool.js` (mục "FILE CHỮ … luôn ở repo chính").
- Đọc thì gộp mọi repo.
- Sổ các repo đã tạo: `github/repos/index.json` (repo chính): `id`, tên repo, ngày tạo. **Không lưu dung lượng.**
- Dung lượng lấy từ webhook `push` của GitHub (`repository.size`), giữ trong RAM; instance chưa nhận webhook thì hỏi API GitHub một lần. Hiện từng repo ở trang **Web kết nối**.
- Webhook push (`<MAIN_URL>/api/github/webhook`) được **tự gắn** cho repo chính và mọi repo `-1`, `-2`… khi web khởi động (chỉ web chính, 1 lần/tiến trình); secret **tự sinh** (HMAC từ `SESSION_ENC_KEY`/`GITHUB_TOKEN`…, mọi instance ra cùng giá trị) — không cần đặt `GITHUB_WEBHOOK_SECRET` (đặt thì dùng giá trị đó). Cần token có quyền `admin:repo_hook`. Tắt: `GITHUB_WEBHOOK_AUTO=off`.
- Tắt: `GITHUB_REPO_POOL=off`. Test: `node test/github-pool.js`.

## Emu8086 chạy ở TRÌNH DUYỆT (đã chốt — nhiều người chạy cùng lúc)
Lỗi cũ: "Phiên chạy không còn…" — phiên emu8086 nằm trong RAM của 1 instance Vercel; request kế tiếp rơi vào instance khác → mất phiên, người khác phải chờ/chạy lại. **Không giữ phiên trên máy chủ nữa.**
- `GET /code/emu8086/engine.js` (`controllers/code.controller.js` → `emuEngine`) ghép `services/emu8086/assembler.js` + `machine.js` thành `window.Emu8086 = { Machine, AsmError, assemble }` — dùng lại đúng mã đó, KHÔNG nhân đôi; sửa emulator chỉ sửa ở `services/emu8086/`.
- `public/js/codeEditor.js` (`runEmuBrowser`, `emuPump`, `emuSend`, `emuFinish`): mỗi tab tự tạo `new Emu8086.Machine(code)`, chạy từng lô 100000 lệnh rồi nhường trình duyệt, nhập phím/dòng gọi thẳng `feed()`. Quá 240 giây (không tính lúc chờ nhập) thì dừng.
- Kết thúc → `POST /code/emu8086/client-result` chỉ để LƯU lịch sử (`{user}/result/emu8086/{ts}.json`, cùng dạng trường như trước + `runIn:'browser'`). Máy chủ không chạy emu8086 trong luồng này; `/code/emu8086/run` + `sessions` vẫn còn làm đường dự phòng nếu `engine.js` không tải được.
- C++ không đổi (runner Render / WASM). Test: `node -r ./test/_stubs.js test/emu-browser.js`.


## Video nhúng (link) trong thư mục "Lưu trữ file" + chia sẻ riêng theo nhóm / email (`/v`)
- **Thêm video**: ở `/code/files?dir=…` có khung "🎬 Video nhúng (link)": dán link YouTube / Vimeo / Google Drive / link https bất kỳ hoặc mã `<iframe>` (`services/code/videoEmbed.js`, luật như `videoEmbedService` của luyen-thi). Lưu trong CÙNG `mnha-files.json` của thư mục, khoá `videos` (link mã hoá 2 chiều `mc.wrapBytes`, mở json trên GitHub không thấy link). Thư mục chỉ có video vẫn giữ được sổ (`mutateManifest` không xoá sổ khi còn `videos` / `acl`).
- **Trình phát = CHÉP NGUYÊN từ luyen-thi-cntt-utc-mnha** (`public/js/videoYtPlayer.js` giống từng byte; `videoViewer.js` chỉ khác 2 chỗ nhỏ có chú thích; `public/css/videos.css` bỏ phần form). Muốn đổi trình phát thì sửa bản luyen-thi rồi chép sang, đừng sửa riêng ở đây. YouTube: trang KHÔNG chứa mã video, chỉ lấy khi bấm ▶ ở `GET /v/play/:fid/:video`. Link xem: `/v?u=<user_id>&d=<thư mục>[&v=<mã video>]` (gắn SAU session trong `server.js` để biết ai đăng nhập).
- **Thứ tự kiểm tra** (`services/code/videoStore.js access()`): (1) mật khẩu thư mục (`pass` sẵn có — nút "Đặt mật khẩu chia sẻ") rồi mật khẩu riêng của video → (2) quyền truy cập: thư mục/video KHÔNG đặt nhóm/email thì bỏ qua; CÓ thì hiện form đăng nhập ngay tại trang (`/auth/login` nhận `next=/v?…`), đúng email hoặc email nằm trong nhóm được chọn mới xem, sai thì từ chối → (3) xem. Chủ thư mục luôn xem được. Giới hạn của thư mục (`acl`) kế thừa xuống thư mục con (lấy cái gần nhất có người).
- **Nhóm chia sẻ**: `{user_id}/video-groups/index.json`; thêm email thoải mái (không cần đã có tài khoản; so khớp email lúc đăng nhập). Xoá nhóm → mã nhóm mồ côi không cấp quyền nữa. Chủ quản lý ngay ở modal "👥 Chia sẻ riêng" (thư mục) hoặc "Giới hạn xem riêng video" (từng video).
- Phiếu mật khẩu video là cookie `vpw_*` ký HMAC (như `fpw_*` của thư mục), đổi mật khẩu → mất hiệu lực.
- **Công khai / Riêng tư giống file ảnh**: video mặc định RIÊNG TƯ (chỉ chủ xem; người khác vào /v thấy 404 chung). Nhãn "Công khai" từng video, nút "Công khai tất cả / Riêng tư tất cả" của thư mục (`fileStore.setVisibility`, gồm cả video), hoặc đặt nhóm/email cho video/thư mục (`videoStore.isShared`) thì link mới dùng được. Trang "Chia sẻ thư mục" `/f/d` (`fileStore.publicFolder` → `videos`) liệt kê video đã chia sẻ (🎬, ghi "cần đăng nhập" nếu giới hạn theo nhóm/email) và đếm vào thư mục con.
- Chưa làm: trang /v chỉ liệt kê video của CHÍNH thư mục (không duyệt thư mục con); link `.mp4` trực tiếp chưa nhúng bằng thẻ <video>; không kiểm tra lại quyền từng giây trong lúc đang phát.
- Test: `node -r ./test/_stubs.js test/video-folder.js`.
