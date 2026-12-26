# 2026-12-26 — Sửa "Vẽ sơ đồ ER SQL"

- Đọc SQL: viết lại (public/js/erSqlParse.js). MySQL/SQL Server/ALTER TABLE/REFERENCES/chú thích/tên tiếng Việt đọc được.
- Xuất SQL: khoá ngoại nhiều cột, bảng cha trước, giữ NOT NULL/DEFAULT/IDENTITY/CHECK/UNIQUE.
- Trình vẽ: chặn chèn HTML từ tên bảng/cột; đường nối bám cột; bố cục không chồng; đổi/xoá cột cập nhật quan hệ; hỏi trước khi ghi đè .sql có INSERT/VIEW.
- Lưu file: chuyển từ ổ đĩa (data-rieng/er-sql, Vercel chỉ đọc) sang GitHub {uid}/codes/er-sql qua codeStore. File cũ lưu trên máy không được tự chuyển.
- File: controllers/erSql.controller.js, config/codeConfig.js, public/js/erSql.js, public/js/erSqlParse.js, public/css/er-sql.css, views/code/er-sql.pug, test/er-sql.js
- Hình vẽ: đường nối vuông góc né bảng, ký hiệu chân chim, xếp bảng con gần bảng cha.
- Thêm: dạng ER (Chen), thu phóng, kéo lướt, toàn màn hình, in sơ đồ một trang A4 (public/js/erChen.js, erView.js).
- Sửa: giao diện tối làm tên cột trắng trên nền trắng (.er-table-card color).
- Thêm: xem sơ đồ từ link GitHub/GitLab (/code/er-sql?url=…, route /er-sql/online, file ≤ 4MB).
- Trang xem trên mạng giống emu8086: `/code/er-sql/online` (xem tệp chỉ đọc, đọc thư mục, tải file / tải tất cả zip). Link cũ `?url=` tự chuyển sang trang này.
- Dạng Chen: hình viền đôi cho thực thể yếu, quan hệ xác định, thuộc tính đa trị; khoá bộ phận gạch đứt (public/js/erChen.js, erSql.js).
- Dạng Chen có 2 kiểu ký hiệu (Màu · chân chim / Đen trắng · 1–N–M, đường đôi tham gia toàn phần); nút Mẫu Công ty.
