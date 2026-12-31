# Thêm ngôn ngữ lập trình mới + danh sách cần test thêm

> Thêm ngôn ngữ / trình dịch mới hoặc test mới: ghi tiếp vào cuối file này.

## Quy tắc bắt buộc (ngôn ngữ nào cũng theo)
1. Hiện số giây chạy ở dòng "Chạy xong", gửi `durationMs`/`runMs` lên `/code/<lang>/client-result`.
2. Ngắt sau **60 giây chạy** như Java (`JAVA_TIME_LIMIT_MS || 60000`), in `TimeoutError: ...`. Không tính tải, biên dịch, chờ nhập.
3. Có nút Dừng, nhập từng dòng ở khung kết quả, Ctrl+D = EOF, giới hạn kết quả in ra.
4. Thu gọn code (CODE.md mục 3); màu theo VS Code (CLAUDE.md).
5. Không đụng đường chạy nhanh của `cppJs.js`.
6. Code chạy trong Worker (tốt nhất trong iframe sandbox); không chạy code người khác ("online") ở nơi đọc được cookie.

## Các bước thêm ngôn ngữ
1. Đăng ký ở `config/codeConfig.js` (`LANGS`).
2. Viết runner trong `public/js/compiler/<lang>/`, giao diện `start(...) -> {done, send, endInput, stop}` hoặc `run(opts) -> {inputs, stop}` (mẫu: `compiler/latest/index.js`, `compiler/python/brython.js`).
3. Nạp script ở `views/code/editor.pug`, nối ở `public/js/codeEditor.js` (`run()`).
4. Ghim đúng phiên bản thư viện, ghi giấy phép. Viết test trong `test/`, ghi `docs/fix-log/`.

## Java: luôn báo lỗi khi đang gõ (BẮT BUỘC giữ)
Giữ số dòng, thêm dấu đỏ `!` ở lề + gạch lượn sóng đỏ dưới chỗ sai (kiểu NetBeans). Code: `public/js/javaLint.js`. Sửa trình dịch / trình soạn thảo / thêm chức năng Java đều không được làm mất.

## Trình dịch đang có
| Ngôn ngữ | Mặc định | Tuỳ chọn (nút "Trình dịch") |
|---|---|---|
| C++ | `cppJs.js` (nhẹ, chạy ngay) | — (đã bỏ Clang vì quá nặng; đừng thêm lại trình dịch nặng cho C++) |
| Java | `compiler/java` | JDK 25 (CheerpJ 5.1, CDN) · TeaVM javac 25 (tự host) · OpenJDK 27 (WjASM v0.1.0, tự host) |
| Python | Brython 3.15.1 (asyncio: compiler riêng) | — |

- CheerpJ miễn phí cho cá nhân / giáo dục / phi thương mại, phải tải từ CDN của họ.
- TeaVM: file ở `public/vendor/teavm-java/` (tạo bằng `scripts/vendor-teavm-java.js`, Apache-2.0 + GPLv2 Classpath). 
- OpenJDK 27: `public/vendor/jdk27/` = java.js, java.wasm, jdk.bundle.gz từ github.com/Scorbutics/WjASM/releases/tag/v0.1.0 (kiểm bằng SHA256SUMS), jvm-host.js từ github.com/uhvesta/browser-jvm. GPLv2 + Classpath.
- Python: Brython 3.15.1 (mặc định) · Pyodide 314.0.8 = CPython 3.14.2 (`public/vendor/pyodide/`, MPL-2.0).

## Cần test thêm
- [ ] **JDK 25 chưa chạy thật lần nào** (môi trường sửa không tải được). Thử: hello world, Scanner, lỗi biên dịch, exception, nhiều file + package, lặp vô hạn (60 s), nút Dừng, iPhone/Safari.
- [ ] Báo lỗi khi gõ dùng trình JS, chưa bắt hết như javac (vd. gọi sai tên phương thức của đối tượng `s.foo()`).
- [ ] Python: `numpy`, `pandas`, `matplotlib`, `sqlite3`, `tkinter`, `turtle` chưa chạy.
- [ ] Python: `except*` bắt lỗi chưa đúng như Python thật (lỗi của Brython).
- [ ] Cisco: `sleep` đặt trong `__init__`, `lambda`, hàm có decorator hoặc generator sẽ không chờ.
- [ ] Python: lần chạy đầu phải tải khoảng 6 MB nên hơi chậm.
