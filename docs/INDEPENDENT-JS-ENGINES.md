# MNHA independent JavaScript engines

## Kiến trúc

Hai engine chạy độc lập trong JavaScript ở trình duyệt và được kết nối qua `window.MNHAEngines`:

- `public/js/engines/java.js`: adapter Java, gọi Java compiler và Java runtime hiện có (`JavaCompiler` + `JavaRuntime` + `JavaJs`).
- `public/js/engines/sql.js`: adapter SQL, gọi parser/evaluator riêng (`SqlJs`) và lớp dịch phương ngữ (`SqlEngines`).
- `public/js/engines/index.js`: facade thống nhất `MNHAEngines.runJava(...)`, `MNHAEngines.runSql(...)`, `MNHAEngines.status()`.
- `views/code/editor.pug`: nạp các adapter sau khi nạp compiler/runtime lõi.

Đây là engine riêng của MNHA, viết bằng JavaScript, không yêu cầu Java/JDK hoặc MySQL Server để khởi chạy trong browser. Không thay thế hoặc giả vờ là JVM/MySQL thật.

## API

```js
// Java (trả về kết quả đồng bộ)
const result = MNHAEngines.runJava(javaSource, stdinArray, { dir: 'src/demo' });
// result: { engine, ok, stdout, stderr, error, js, durationMs, warnings }

// SQL (hoàn tất qua callback)
MNHAEngines.runSql(sqlSource, {
  dialect: 'mysql', // hoặc 'sqlite'
  log: (text, kind, meta) => { /* cập nhật terminal/editor */ },
  done: result => { /* { engine, ok, error, durationMs } */ }
});

// Kiểm tra giới hạn thực tế
MNHAEngines.status();
```

## Giới hạn cần công khai

| Hạng mục | Engine JavaScript MNHA |
|---|---|
| Java compile/run | Compiler Java → JavaScript riêng; không phải `javac` |
| JDK API | Chỉ các API đã được cài đặt trong JavaRuntime |
| Reflection | Một phần metadata `Class`; không tương đương reflection JVM đầy đủ |
| Thread | Mô phỏng đồng bộ/cooperative; không có thread OS hoặc parallel execution |
| File I/O | Không có filesystem host; cần virtual filesystem riêng nếu bổ sung |
| SQL MySQL | Dịch cú pháp MySQL sang engine MNHA; không phải MySQL Server |
| SQLite | Có thể dùng SQLite WASM ở nhánh SQLite |
| ACID | Không cam kết durability/locking/isolations như MySQL/InnoDB |

Các capability được công bố bằng `MNHAEngines.status()` để giao diện có thể hiển thị chính xác, không đánh dấu các tính năng mô phỏng thành native.

## Kiểm thử

```bash
npm run test:js-engines
node test/compiler/sql.js
```

`test:js-engines` smoke-test việc đăng ký facade, chạy Java qua JavaScript engine và kiểm tra các capability không bị khai báo sai. Bộ SQL hiện có được chạy riêng bằng `test/compiler/sql.js`.
