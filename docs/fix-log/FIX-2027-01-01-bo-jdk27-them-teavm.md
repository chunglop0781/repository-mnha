# Trình dịch Java + Python mới

- Java (nút "Trình dịch"): JS mặc định → JDK 25 (CheerpJ) → TeaVM (javac 25) → OpenJDK 27 (javac + HotSpot thật, bản dựng WjASM v0.1.0, ~44 MB tải lần đầu).
- Python: Brython 3.15.1 → CPython 3.14.2 (Pyodide 314.0.8, ~13 MB). Chạy 1 file, chỉ thư viện chuẩn.
- C++: giữ `cppJs.js` (không thêm Clang).
- TeaVM: `Scanner` đọc theo dòng được tự chèn; thiếu `new PrintWriter("file")`, `System.setIn`.
- Cần COOP/COEP: cookie `mnha_teavm` (Java), `mnha_pyodide` (Python) → đổi trình dịch xong tải lại trang.

File: `public/vendor/{teavm-java,jdk27,pyodide}/`, `scripts/vendor-teavm-java.js`, `public/js/compiler/latest/index.js`, `public/js/codeEditor.js`, `controllers/code.controller.js`, `views/code/editor.pug`, `vercel.json`, `test/latest-compilers.js`, `docs/THEM-NGON-NGU.md`; xoá `scripts/vendor-jdk27.js`.

Kiểm tra: `node test/latest-compilers.js`; Chromium (trang thử có COOP/COEP) cho TeaVM, OpenJDK 27, CPython: nhập, EOF, lỗi, vòng lặp vô hạn. OpenJDK 27 chậm ở vòng lặp nặng (300 triệu lần ≈ 11 s; TeaVM ≈ 0,8 s). Chưa thử trên web thật, Safari, Firefox; JDK 25 chưa chạy thật.

## Nạp sẵn + test đa trình duyệt
- Mở trang là nạp sẵn trình dịch đang chọn (TeaVM / OpenJDK 27 / CPython); `vercel.json` cho cache file trình dịch.
- Firefox 162: TeaVM, OpenJDK 27, CPython đạt. WebKitGTK 2.52 (bật JSC_useSharedArrayBuffer): TeaVM, CPython đạt; OpenJDK 27 bị OOM (~3,6 GB, máy 3,9 GB; -Xmx256m không đỡ) → ẩn trên iPhone/iPad, Safari Mac không nạp sẵn + cảnh báo.
- JDK 25 (CheerpJ): KHÔNG tự host (giấy phép chỉ cho tải từ CDN của họ). Chưa test được. Web thật + Safari thật: chưa test.
