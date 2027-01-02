/* Xoá JDK 25 và TeaVM còn sót sau khi chép bản mới đè lên thư mục cũ (chép đè không tự xoá file).
 *   node scripts/xoa-jdk-cu.js          xoá
 *   node scripts/xoa-jdk-cu.js --thu    chỉ liệt kê, không xoá
 */
'use strict';
const fs = require('fs'), path = require('path');
const OLD = ['public/vendor/jdk25', 'public/vendor/teavm-java', 'scripts/vendor-teavm-java.js'];

function run(dry) {
    const root = path.join(__dirname, '..');
    let n = 0;
    for (const rel of OLD) {
        const p = path.join(root, rel);
        if (!fs.existsSync(p)) { console.log('không có   ' + rel); continue; }
        if (!dry) fs.rmSync(p, { recursive: true, force: true });
        console.log((dry ? 'sẽ xoá     ' : 'đã xoá     ') + rel); n++;
    }
    console.log(n ? (dry ? 'Chạy lại không có --thu để xoá.' : 'Xong. Nếu dùng git: git add -A rồi commit và push.') : 'Không còn gì để xoá.');
}

module.exports = { OLD };
if (require.main === module) run(process.argv.includes('--thu'));
