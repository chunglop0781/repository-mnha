// config/codeConfig.js — ứng dụng "Lập trình": ngôn ngữ được hỗ trợ + giới hạn
'use strict';
// Đuôi file tải lên (ảnh / âm thanh / video) cho dạng 'web' (html). File văn bản sửa được nằm ở `exts`.
const ASSET_EXTS = {
    image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico'],
    audio: ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus'],
    video: ['mp4', 'm4v', 'mov', 'webm', 'ogv', 'mkv']
};
// Đuôi được phép TẢI LÊN: chỉ ảnh. (ASSET_EXTS vẫn giữ audio/video để xem/xoá các file đã tải trước đây.)
const UPLOAD_EXTS = { image: ASSET_EXTS.image, audio: [], video: [] };
// ★ THÊM MÔI TRƯỜNG CODE MỚI vào LANGS bên dưới → nút "Thu gọn tất cả / Mở rộng tất cả", mũi tên ▾ ở lề số dòng và Ctrl+Shift+[ / ] được gắn TỰ ĐỘNG
//   (views/code/editor.pug + public/js/codeEditor.js dùng chung, không phải sửa gì). Cách dò khối nằm ở public/js/foldKit.js:
//     • ngôn ngữ dùng ngoặc { } → không cần làm gì (mặc định gấp theo { }, trừ file .txt);
//     • ngôn ngữ cần cách dò riêng (thụt lề, BEGIN/END...) → thêm 1 dòng vào LANG_FOLD trong foldKit.js (+ test ở test/fold-kit.js);
//     • không cần gấp (như emu8086) → ghi vào NO_FOLD trong foldKit.js.
//   Test `node test/run.js fold-kit` sẽ báo lỗi nếu ngôn ngữ mới chưa được xử lý đúng.
// ★ Màu code của môi trường mới: tra trên mạng theme/grammar của VS Code rồi tô y chang (xem CLAUDE.md, public/js/vsTextmate.js).
const LANGS = {
    emu8086: {
        key: 'emu8086', name: 'Emu8086 (Assembly 8086)', icon: 'cpu',
        description: 'Viết và chạy hợp ngữ 8086 như phần mềm emu8086, ngay trên web.',
        runExt: 'asm', exts: ['asm'], editorMode: 'asm',
        template: ['; Emu8086 - Hello', '.model small', '.stack 100h', '.data', "msg db 'Hello, MNHA!$'", '.code', 'main proc', '    mov ax, @data', '    mov ds, ax', '    lea dx, msg', '    mov ah, 9', '    int 21h', '    mov ah, 4ch', '    int 21h', 'main endp', 'end main', ''].join('\n')
    },
    cpp: {
        key: 'cpp', name: 'C++ (Dev-C++)', icon: 'terminal',
        description: 'Viết và chạy C/C++ như Dev-C++ (file .cpp hoặc .c, có scanf/printf); tạo được file .txt (freopen) và header .h/.hpp (#include "..." cùng thư mục).',
        runExt: 'cpp', runExts: ['cpp', 'c'], exts: ['cpp', 'c', 'txt', 'h', 'hpp', 'hh', 'hxx', 'inl', 'ipp', 'tpp'], editorMode: 'cpp',
        template: ['#include <bits/stdc++.h>', 'using namespace std;', '', 'int main() {', '    // freopen("input.txt", "r", stdin);', '    // freopen("output.txt", "w", stdout);', '    int a, b;', '    cout << "Nhap a, b: ";', '    cin >> a >> b;', '    cout << "Tong = " << a + b << endl;', '    return 0;', '}', ''].join('\n')
    },
    java: {
        key: 'java', name: 'Java', icon: 'coffee',
        description: 'Java browser transpiler: hỗ trợ class đơn giản, constructor, field, method, kế thừa đơn và main; tính năng Java/JVM nâng cao sẽ báo cảnh báo.',
        runExt: 'java', exts: ['java', 'txt'], editorMode: 'java',
        template: ['// Java → JavaScript: class, constructor, field, method, main', 'class Student {', '    private String name;', '    public Student(String name) { this.name = name; }', '    public String getName() { return this.name; }', '}', 'public class Main {', '    public static void main(String[] args) {', '        Student s = new Student("Mai");', '        System.out.println("Hello " + s.getName());', '    }', '}', ''].join('\n')
    },
    python: {
        key: 'python', name: 'Python', icon: 'code',
        description: 'Python browser transpiler: hỗ trợ function, if/elif/else, vòng lặp, range, class cơ bản, __init__, self và list append; các ngữ nghĩa Python nâng cao sẽ báo cảnh báo.',
        runExt: 'py', exts: ['py', 'txt'], editorMode: 'python',
        template: ['# Python → JavaScript: function, class, __init__, method, for/range', 'class Student:', '    def __init__(self, name):', '        self.name = name', '    def greet(self):', '        print("Hello", self.name)', '', 'def total(values):', '    result = 0', '    for value in values:', '        result = result + value', '    return result', '', 's = Student("Mai")', 's.greet()', 'print("Total =", total([1, 2, 3]))', ''].join('\n')
    },
    sql: {
        key: 'sql', name: 'SQL', icon: 'database',
        description: 'SQL relational engine chạy cục bộ; hỗ trợ JOIN, GROUP BY/HAVING, IN/EXISTS subquery, CTE đơn, transaction/savepoint snapshot và unique index cơ bản; không phải SQLite engine đầy đủ.',
        runExt: 'sql', exts: ['sql', 'txt'], editorMode: 'sql',
        template: ['-- MNHA Offline SQL: JOIN, GROUP BY, subquery, index', 'DROP TABLE IF EXISTS sinh_vien;', 'DROP TABLE IF EXISTS lop;', 'CREATE TABLE lop (id INTEGER, ten TEXT);', 'CREATE TABLE sinh_vien (id INTEGER, ten TEXT, lop_id INTEGER, diem REAL);', "INSERT INTO lop VALUES (1, 'CNTT'), (2, 'ATTT');", "INSERT INTO sinh_vien VALUES (1, 'An', 1, 9.5), (2, 'Binh', 1, 8.0), (3, 'Lan', 2, 9.0);", 'CREATE INDEX idx_sv_lop ON sinh_vien(lop_id);', 'SELECT sv.ten, l.ten AS lop, sv.diem FROM sinh_vien sv LEFT JOIN lop l ON sv.lop_id = l.id ORDER BY sv.diem DESC;', 'SELECT lop_id, COUNT(*) AS si_so, AVG(diem) AS diem_tb FROM sinh_vien GROUP BY lop_id HAVING COUNT(*) >= 1;', "SELECT ten FROM sinh_vien WHERE lop_id IN (SELECT id FROM lop WHERE ten = 'CNTT');", ''].join('\n')
    },
    r: {
        key: 'r', name: 'R (RStudio)', icon: 'sigma',
        description: 'R thật (WebAssembly) chạy trên trình duyệt với giao diện kiểu RStudio: console, biến, đồ thị, cài gói.',
        runExt: 'r', exts: ['r', 'txt', 'csv'], editorMode: 'text',
        template: ['data(swiss)', 'summary(swiss)', 'hist(swiss$Fertility, col = "green", main = "Fertility")', ''].join('\n')
    },
    cisco: {
        key: 'cisco', name: 'Cisco Packet Tracer', icon: 'network',
        description: 'Vẽ sơ đồ mạng, cấu hình bằng CLI và ping ngay trên web (file .net); lưu kèm .pkt, .pka và ghi chú .txt trên GitHub.',
        runExt: 'net', exts: ['net', 'txt', 'pkt', 'pka'], editorMode: 'text',
        template: '{"v":1,"devices":[],"links":[]}\n'
    },
    html: {
        key: 'html', name: 'HTML + CSS', icon: 'layout-template', kind: 'web',
        description: 'Viết HTML/CSS/JS và xem trang ngay (Code ⇄ View); tải ảnh lên (có mã hoá) để nhúng vào trang. Xem được cả trang HTML trên GitHub/GitLab kèm CSS, JS, ảnh cùng thư mục.',
        runExt: 'html', runExts: ['html', 'htm'],
        maxFileBytes: 50 * 1024 * 1024,     // html chỉ để soạn/xem (không chạy trên runner) → gần như không giới hạn: lưu/đọc theo từng phần ≤ 3MB (Vercel chặn request/response > 4.5MB); trần 50MB vì GitHub 100MB/file + Vercel 60s
        exts: ['html', 'htm', 'css', 'js', 'json', 'svg', 'txt'], editorMode: 'html',
        assetExts: ASSET_EXTS,
        template: ['<!DOCTYPE html>', '<html lang="vi">', '<head>', '  <meta charset="UTF-8">', '  <meta name="viewport" content="width=device-width, initial-scale=1">', '  <title>Trang của tôi</title>', '  <!-- CSS riêng: tạo file style.css cùng thư mục rồi bỏ comment dòng dưới -->', '  <!-- <link rel="stylesheet" href="style.css"> -->', '  <style>', '    body { font-family: system-ui, sans-serif; margin: 0; padding: 24px; background: #f8fafc; color: #0f172a; }', '    h1 { color: #4f46e5; }', '  </style>', '</head>', '<body>', '  <h1>Xin chào, MNHA!</h1>', '  <p>Sửa code ở tab Code, bấm View để xem trang.</p>', '  <!-- Ảnh đã tải lên (cùng thư mục) nhúng như bình thường: -->', '  <!-- <img src="anh.png" alt="" width="300"> -->', '</body>', '</html>', ''].join('\n')
    },
    // Sơ đồ ER SQL: trang riêng /code/er-sql, chỉ mượn codeStore để lưu lên GitHub (disabled = ẩn khỏi trang soạn code chung)
    'er-sql': {
        key: 'er-sql', name: 'Sơ đồ ER SQL', disabled: true,
        runExt: 'json', exts: ['sql', 'json'], editorMode: 'text', template: ''
    }
};

// File .txt TRẮNG (tạo mới hoặc lưu khi chưa nhập gì) được ghi tạm dòng này (xuống dòng + gợi ý) thay vì file rỗng.
// Khi chạy code, file chỉ chứa đúng dòng này được nạp như file RỖNG (siblingTextFiles).
const EMPTY_TXT_PLACEHOLDER = '\nhap-du-lieu-input-vao-day';
const LIMITS = {
    MAX_FILE_BYTES: 23 * 1024 * 1024,   // file > 1MB được trình duyệt gửi theo từng phần (Vercel chặn request > 4.5MB)
    MAX_FILES_PER_DIR_SYNC: 30,       // số file .txt cùng thư mục được nạp vào thư mục chạy
    MAX_OUT_FILE_BYTES: 512 * 1024,   // file .txt do chương trình ghi ra (output.txt...)
    MAX_RSS_BYTES: 400 * 1024 * 1024, // RAM thật của chương trình vượt mức này → dừng, báo tràn bộ nhớ (không còn giới hạn thời gian chạy)
    IDLE_INPUT_MS: 5 * 60 * 1000,     // chờ nhập quá lâu → dừng
    COMPILE_MS: 25 * 1000,
    MAX_CONSOLE_BYTES: 1024 * 1024,
    MAX_SESSIONS_PER_USER: 5,
    ONLINE_OUT_DIR: 'tren-mang',      // file .txt chương trình ghi ra khi chạy code "xem trên mạng" → tự lưu vào codes/cpp/tren-mang/
    ONLINE_OUT_MAX_FILES: 10
};
// Chạy C++ ở đâu: 'server' (g++ trên máy chủ) | 'browser' (clang WebAssembly ngay trong trình duyệt).
// Mặc định: trên Vercel (không có g++) → 'browser'; chỗ khác → 'server'. Ép bằng biến môi trường CPP_RUN_MODE.
// CPP_RUNNER_URL (+ CPP_RUNNER_KEY): trỏ tới dịch vụ runner/ (Docker có g++) → web chính chỉ chuyển yêu cầu sang đó (giống OnlineGDB).
const CPP_RUNNER_URL = process.env.CPP_RUNNER_URL || '';
const CPP_RUNNER_KEY = process.env.CPP_RUNNER_KEY || '';
// ★ ĐANG GHI CỨNG 'browser' (chạy clang WASM trong trình duyệt), BỎ QUA biến môi trường và CPP_RUNNER_URL.
//   Muốn quay lại như cũ (theo env / runner g++): đổi FORCE_CPP_MODE thành null.
const FORCE_CPP_MODE = 'browser';
const CPP_RUN_MODE = FORCE_CPP_MODE || process.env.CPP_RUN_MODE || (CPP_RUNNER_URL ? 'server' : (process.env.VERCEL ? 'browser' : 'server'));
const NAME_RE = /^(?!\.)(?!.*\.\.)[A-Za-z0-9_\-().,]{1,60}(?<!\.)$/;   // tên thư mục: chữ, số, - _ . , và dấu ngoặc ( ); không bắt đầu/kết thúc bằng dấu chấm, không có ".." — vd "Bai 1.5(N02)"
const FILE_STEM_RE = /^(?=.{1,120}$)(?!\.)(?!.*\.\.)[A-Za-z0-9_\-.,()]+(?: [A-Za-z0-9_\-.,()]+)*(?<!\.)$/;   // tên file (không đuôi, tối đa 120 ký tự): chữ, số, - _ . , ( ) và dấu cách giữa các từ; không bắt đầu/kết thúc bằng dấu chấm, không có ".." — vd "Nhap day ki tu, dem so lan v1.2"

// ---- Tải lên ảnh / âm thanh / video cho dạng 'web' (html) — xem services/code/mediaService.js
// Vercel chỉ nhận body ≤ 4.5MB/request nên file được gửi theo từng PHẦN ≤ PART_BYTES; mọi phần đều được mã hoá ở server trước khi lên GitHub.
//   • file ≤ DIRECT_MAX  : mã hoá trực tiếp thành 1 file cùng tên (ghép các phần ở request cuối).
//   • âm thanh/video > DIRECT_MAX : trình duyệt CẮT thành các đoạn MPEG-TS ≤ SEG_MAX_BYTES (m3u8 + .ts, xem public/js/tsMux.js),
//     server mã hoá từng đoạn .ts, tên gốc (vd song.mp3) khai báo là m3u8 trong mnha-media.json.
const MEDIA = {
    DIRECT_MAX: 23 * 1024 * 1024,
    PART_BYTES: 3.5 * 1024 * 1024,
    SEG_MAX_BYTES: 3.5 * 1024 * 1024,
    SEG_AUDIO_SEC: 10,
    SEG_VIDEO_SEC: 6,
    MAX_FILE_BYTES: (Number(process.env.MEDIA_MAX_BYTES) > 0 ? Number(process.env.MEDIA_MAX_BYTES) : 2 * 1024 * 1024 * 1024),
    MANIFEST: 'mnha-media.json',   // cùng thư mục với file gốc: { files: { "song.mp3": {...playlist, khoá DRM đã mã hoá...} } }
    HIDDEN_DIR: '_media',          // nơi chứa m3u8 + đoạn đã mã hoá (ẩn khỏi danh sách file)
    DIRECT: process.env.MEDIA_DIRECT !== 'off',     // trình duyệt tải file mã hoá thẳng từ GitHub raw rồi tự giải mã (off = mọi thứ qua máy chủ như trước)
    PREVIEW_TTL_MS: 12 * 60 * 60 * 1000,
    HLSJS_URL: process.env.HLSJS_URL || 'https://cdn.jsdelivr.net/npm/hls.js@1.5.20/dist/hls.min.js',
    HLS_AUDIO_EXTS: ['mp3', 'aac', 'm4a'],     // âm thanh > DIRECT_MAX cắt được
    HLS_VIDEO_EXTS: ['mp4', 'm4v', 'mov']      // video > DIRECT_MAX cắt được (H.264 → TS; H.265/AV1/VP9 → fMP4; âm thanh AAC/MP3/Opus/FLAC; mp4 thường — không phân mảnh sẵn)
};
const mediaKind = (name) => {
    const e = String(name || '').split('.').pop().toLowerCase();
    for (const k of Object.keys(ASSET_EXTS)) if (ASSET_EXTS[k].includes(e)) return k;
    return null;
};

// ---- Lưu trữ file (/code/files) — chỉ nhận file Office / PDF / ảnh. Xem services/code/fileStore.js
// File được CHIA thành các phần ≤ PART_BYTES (Vercel chặn request > 4.5MB), mỗi phần mã hoá riêng rồi ghi thành 1 file `NNNN.bin`
// trong {uid}/codes/files/[thư-mục]/_data/<mã>/. File .bin KHÔNG phải file chữ nên nhóm repo (services/githubPool.js) ghi vào repo đang dùng:
// repo đầy → tự tạo repo kế (…-1, -2, …) và các phần tiếp theo ghi sang repo đó, đúng thứ tự repo được tạo. Danh sách phần nằm ở mnha-files.json (repo chính).
const FILE_EXTS = {
    word: ['doc', 'docx', 'dot', 'dotx', 'docm', 'rtf', 'odt'],
    excel: ['xls', 'xlsx', 'xlsm', 'xlsb', 'xlt', 'xltx', 'ods'],
    powerpoint: ['ppt', 'pptx', 'pps', 'ppsx', 'pptm', 'pot', 'potx', 'odp'],
    office: ['vsd', 'vsdx', 'pub', 'mpp', 'one'],           // Visio, Publisher, Project, OneNote
    pdf: ['pdf'],
    text: ['txt', 'csv'],                                           // xem + SỬA ngay trên web (UTF-8)
    image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'tif', 'tiff', 'heic']
};
const FILES = {
    ROOT: 'codes/files',
    MANIFEST: 'mnha-files.json',     // cùng thư mục với file: { files: { "Báo cáo.docx": { id, size, parts:[{i,size,repo}], ... } } }
    DATA_DIR: '_data',               // nơi chứa các phần đã mã hoá (ẩn khỏi danh sách thư mục)
    PART_BYTES: 3.5 * 1024 * 1024,
    MAX_FILE_BYTES: (Number(process.env.FILES_MAX_BYTES) > 0 ? Number(process.env.FILES_MAX_BYTES) : 200 * 1024 * 1024),
    MAX_NAME: 120,
    TEXT_EDIT_MAX: 2 * 1024 * 1024,   // file .txt lớn hơn mức này không mở sửa trên web (chỉ tải về)
    EXTS: FILE_EXTS,
    DOWNLOAD_TTL_MS: 30 * 60 * 1000
};
const fileKind = (name) => {
    const e = String(name || '').split('.').pop().toLowerCase();
    for (const k of Object.keys(FILE_EXTS)) if (FILE_EXTS[k].includes(e)) return k;
    return null;
};
module.exports = { FILES, FILE_EXTS, fileKind, EMPTY_TXT_PLACEHOLDER, LANGS, LIMITS, NAME_RE, FILE_STEM_RE, CPP_RUN_MODE, CPP_RUNNER_URL, CPP_RUNNER_KEY, ASSET_EXTS, UPLOAD_EXTS, MEDIA, mediaKind };
