# FIX 2026-12-04 — C++ trên web: gọi hàm lớp cha / lớp con

## Lỗi
- `Diem::nhap();` trong lớp con → `error: expected unqualified-id before '::' token` (g++ chạy bình thường).
- Constructor lớp cha không tự chạy khi tạo đối tượng lớp con; mảng đối tượng không chạy constructor.

## Cách sửa (public/js/cppJs.js)
- Hỗ trợ `Cha::ham()`, `obj.Cha::ham()`, `p->Cha::ham()`.
- Gọi không tiền tố tới phương thức kế thừa: tìm ngược chuỗi lớp cha (`findMethod`).
- Tự gọi constructor mặc định lớp cha (`initBase`); mảng đối tượng `T a[n]`, `new T[n]` chạy constructor.

## File đụng tới
- public/js/cppJs.js
- test/cpp-js.js (thêm 2 ca, kết quả đối chiếu g++)
- docs/fix-log/FIX-2026-12-04-cpp-ham-cha-con.md

## Kiểm tra
- `node test/cpp-js.js`, `cpp-fast`, `cpp-errors`, `cpp-wasm`: đạt.
- `test/cpp-includes.js` không chạy được ở môi trường sửa (lỗi cả trên bản gốc).

## Chưa hỗ trợ
- Định nghĩa phương thức ngoài lớp (`void A::show(){...}`).
