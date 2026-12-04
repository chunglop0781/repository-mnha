# FIX-2026-12-03 — Cho phép dấu "." và "," trong tên file / thư mục

Lỗi: `Tên file không hợp lệ (chữ, số, "-", "_" và dấu cách; đuôi cho phép: .asm)` khi tên có dấu phẩy / dấu chấm
(vd `Nhap_day_ki_tu_va_mot_ki_tu,_dem_so_lan_ki_tu_xuat_hien.asm`); thư mục cũng không nhập được dấu chấm.

## Quy tắc tên mới
- Thư mục (`NAME_RE`): chữ, số, `- _ . , ( )`, tối đa 60 ký tự.
- Tên file không đuôi (`FILE_STEM_RE`): như trên + dấu cách giữa các từ.
- Cấm: bắt đầu/kết thúc bằng dấu chấm, chứa `..`, tên `.`/`..` (chặn path traversal; `.keep` vẫn là file hệ thống).
- `codeStore.cleanFileName`: đuôi toàn số (vd `Bai 1.5`) coi là một phần tên → tự thêm đuôi mặc định (`Bai 1.5.asm`).

## File đã sửa
config/codeConfig.js, services/code/codeStore.js, services/code/fileStore.js, services/code/cppRunner.js,
services/code/includeResolver.js, controllers/code.controller.js,
public/js/{folderTools,fileStorage,htmlFiles,codeFiles,wordFiles}.js, CLAUDE.md
