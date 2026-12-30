# FIX 2026-12-30: Kiểm tra kiểu tĩnh, quyền truy cập `private`, trùng tên lớp & liên kết Java online

## Nhóm 1 — Kiểm tra kiểu tĩnh & thông báo lỗi kiểu `javac` (ĐÃ XONG)
- Thêm `checkAssign(from, to, node)` trong `public/js/compiler/java/parts/g1.js` (bỏ qua `dyn`/`Object` để giữ tương thích generic): báo lỗi `incompatible types: <A> cannot be converted to <B>` cho gán `null` vào kiểu nguyên thủy, gán `String`/class vào kiểu nguyên thủy, gán số/`String` vào `boolean`, gán kiểu nguyên thủy vào `String`, lệch số chiều mảng, và gán giữa 2 class không kế thừa.
- Gọi `checkAssign` tại `g2.js` (`assignE`) và `g5.js` (`cond()`, `declList()`, `case 'return'`).

## Nhóm 2 — Trùng tên lớp giữa các package & kiểm tra quyền truy cập (ĐÃ XONG)
- `public/js/compiler/java/parts/g1.js`: lưu cờ `priv`/`prot`/`pub` trên `fields` và `methods` trong `reg()`; thêm `isNestedIn()` và `checkAccess(mem, kind, node)` báo lỗi `<name> has private access in <owner>`.
- `public/js/compiler/java/parts/g2.js` & `g3.js`: gọi `checkAccess` khi truy cập trường `static` và gọi phương thức.
- `public/js/compiler/java/link.js`: phát hiện và báo lỗi rõ khi 2 file khác nhau cùng khai báo trùng tên lớp (`duplicate class: ...`).

## Nhóm 3 — Liên kết nhiều file cho chế độ xem code trên mạng (ĐÃ XONG)
- `controllers/code.controller.js`: thêm `javaOnlineFiles(parsed, content)` quét các `import` trong file Java đang xem, tải tối đa 10 file `.java` cùng thư mục qua `remoteSource.siblingOf`, và truyền `onlineFiles` vào `renderEditor` khi `lang.key === 'java'`.

## File đã sửa / tạo
- `public/js/compiler/java/parts/g1.js`
- `public/js/compiler/java/parts/g2.js`
- `public/js/compiler/java/parts/g3.js`
- `public/js/compiler/java/parts/g5.js`
- `public/js/compiler/java/compiler.js` (sinh lại từ `parts/`)
- `public/js/compiler/java/link.js`
- `controllers/code.controller.js`
- `docs/fix-log/FIX-2026-12-30-java-type-check-link-online.md`

## Kiểm thử
- `node --check` trên `compiler.js`, `link.js`, `controllers/code.controller.js`: OK
- `node test/compiler/java.js`: 54 pass, 0 fail
- `node test/compiler/java-extra.js`: 18 pass, 0 fail
- `node test/compiler/java-concurrent.js`: 12 pass, 0 fail
- `node test/java-link.js`: OK

## Kiểm tra lại (2026-12-30): sửa lỗi của nhóm 2 + 3
- Nhóm 3 không chạy: `onlineFiles` bị renderEditor bỏ qua, trình duyệt không dùng. Nay truyền `javaOnline` qua payload; lấy cả thư mục + package import (tối đa 40 file / 1MB / 8 thư mục).
- `editor.pug` chưa nạp `link.js` → web không liên kết được nhiều file.
- `private`: lọt đọc/ghi field instance, constructor, field của cha, method ref; báo oan lớp lồng anh em và overload public/private.
- `Integer x = null` gán qua lại / toán tử ba ngôi ném NullPointerException sai.
- `duplicate class` không bao giờ chạy (`f.types` không tồn tại).
- File: parts/g1-g4.js (+compiler.js), link.js, editor.pug, codeEditor.js, code.controller.js, test/java-link.js, test/java-online.js (mới).
- Chưa thử trên trình duyệt và GitHub thật (test giả lập).
