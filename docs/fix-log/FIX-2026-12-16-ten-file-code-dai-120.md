# 2026-12-16 — nới độ dài tên file code: 60 → 120 ký tự

**Lỗi:** đặt tên `00_db_1821.Find_Customers_With_Positive_Revenue_this_Year(ver_2).sql` bị báo "Tên file không hợp lệ" vì phần tên (không đuôi) dài 64 > 60.

**Cách làm:** nâng giới hạn phần tên file (không đuôi) lên 120 ký tự; mọi quy tắc khác giữ nguyên (chữ, số, `- _ . , ( )` và dấu cách giữa các từ, không bắt đầu/kết thúc bằng dấu chấm, không có `..`). Tên **thư mục** vẫn tối đa 60 (`NAME_RE`). Mọi đường lưu (file, đổi tên, database SQL `codes/sql-db/<tên-file>/`) đều đi qua `cleanFileName` → `FILE_STEM_RE` nên cùng nhận giới hạn mới.

**File đã đụng tới:**
- `config/codeConfig.js` (`FILE_STEM_RE`: `{1,60}` → `{1,120}`)
- `services/code/includeResolver.js` (`SEG` và regex `"x.txt|cpp"`: 60 → 120, để `#include "tên dài.h"` vẫn tìm được)
- `services/code/cppRunner.js` (tên header/đoạn đường dẫn: 60 → 120)
- `test/code-name-length.js` (mới)

**Kiểm tra:** `node test/run.js code-name-length` · đã chạy thêm `code`, `cpp-includes`, `sql`, `integration` đều đạt. Không đụng timing `secTag/fmtMs`, `codeHistory.js`, `cppJs.js`.
