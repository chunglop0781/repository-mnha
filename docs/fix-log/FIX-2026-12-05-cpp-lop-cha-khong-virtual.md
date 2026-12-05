# FIX 2026-12-05 — C++: gọi hàm lớp cha đúng chuẩn (không virtual theo kiểu khai báo)

Lỗi: trình thông dịch `cppJs.js` luôn chọn phương thức theo kiểu THẬT của đối tượng, nên `QLH* p = &dienTu; p->xuat();`,
`QLH& r = dienTu;`, `QLH a = dienTu;` (cắt lớp) gọi nhầm `DIENTU::xuat()` thay vì `QLH::xuat()` như g++.

Sửa (public/js/cppJs.js):
- Parser ghi cờ `virt` cho phương thức khai báo `virtual` (pure = virt).
- `methodIsVirtual` / `resolveMethod` / `staticStructOf`: hàm không virtual chọn theo kiểu khai báo (con trỏ, tham chiếu, biến, vector<QLH*>), hàm virtual (kể cả ghi đè) vẫn theo kiểu thật.
- Gọi không qualify bên trong hàm lớp cha (`who();` trong `A::callBoth`) chọn theo lớp chứa hàm đang chạy.
- `sliceIfDerived`: gán/khởi tạo/truyền tham số theo giá trị lớp cha từ đối tượng lớp con → cắt bỏ phần lớp con.
- Biến/tham số tham chiếu lưu thêm `sty` (kiểu khai báo).

Test: thêm 2 ca vào `test/cpp-js.js` (đối chiếu g++); `cpp-js`, `cpp-errors`, `cpp-fast` đều đạt.
File đụng tới: public/js/cppJs.js, test/cpp-js.js, docs/fix-log/FIX-2026-12-05-cpp-lop-cha-khong-virtual.md

## Bổ sung: báo nhầm "TRÀN BỘ NHỚ — hàm nhap() gọi lại chính nó" (public/js/memScan.js)
`DIENTU::nhap(){ QLH::nhap(); ... }` bị bộ quét trước khi chạy coi là đệ quy vô hạn (regex `\bnhap\(` khớp cả `QLH::nhap(`).
Sửa: bỏ qua lời gọi có qualifier (`X::ham(`, `obj.ham(`, `p->ham(`) ở C++; Python bỏ qua `super().ham(`, `Cha.ham(self)`, `obj.ham(` (vẫn bắt `self.ham()`/`ham()`). Java vốn đã đúng.
Test mới: test/mem-scan-recursion.js (đạt). File đụng tới thêm: public/js/memScan.js, test/mem-scan-recursion.js
