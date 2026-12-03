// data-rieng/db.js — "database" JSON trong repo tài khoản: <dir>/users.json, otps.json, login-attempts.json
// • Đọc: cache ngắn trong RAM; GitHub chập chờn thì dùng tạm bản cũ (≤ staleMs).
// • Ghi: gh.updateJsonFile (đọc → sửa → ghi cùng SHA, tự thử lại khi lệch SHA) nên nhiều instance Vercel ghi cùng lúc không đè nhau.
// • Mỗi process ghi tuần tự (hàng đợi) để khỏi tự xung đột SHA với chính mình.
'use strict';

const SHAPES = { users: 'users', otps: 'otps', 'login-attempts': 'attempts' };

function createDb({ gh, dir = 'data-rieng', cacheMs = 10000, staleMs = 10 * 60 * 1000 }) {
    const cache = new Map();            // name → { at, data }
    const queue = new Map();            // name → Promise (hàng đợi ghi)
    const pathOf = (name) => (dir ? `${dir}/${name}.json` : `${name}.json`);   // dir rỗng: tiền tố do prefix.js thêm ở tầng Octokit
    const empty = (name) => ({ v: 1, updatedAt: new Date().toISOString(), [SHAPES[name]]: {} });
    const norm = (name, d) => {
        const x = d && typeof d === 'object' ? d : empty(name);
        if (!x[SHAPES[name]] || typeof x[SHAPES[name]] !== 'object') x[SHAPES[name]] = {};
        return x;
    };

    async function load(name) {
        const p = pathOf(name);
        let d = await gh.readJsonFile(p);
        if (!d) {
            d = empty(name);
            try { await gh.writeJsonFile(p, d, 'data-rieng: khởi tạo ' + name); }
            catch (e) { const again = await gh.readJsonFile(p); if (!again) throw e; d = again; }   // instance khác vừa tạo
        }
        return norm(name, d);
    }

    /** fresh=true: bỏ qua cache (dùng cho OTP / đếm đăng nhập sai — cần đúng giữa các instance). */
    async function read(name, { fresh = false } = {}) {
        const c = cache.get(name);
        if (!fresh && c && Date.now() - c.at < cacheMs) return c.data;
        try {
            const data = await load(name);
            cache.set(name, { at: Date.now(), data });
            return data;
        } catch (e) {
            if (c && Date.now() - c.at < staleMs) { console.warn(`[data-rieng] không đọc được ${name}.json (${e.message}) — dùng bản trong RAM`); return c.data; }
            throw e;
        }
    }

    /** fn(data) sửa data tại chỗ, trả kết quả. fn ném lỗi → không ghi gì. Hết hạn (expiresAt) do fn tự dọn. */
    function mutate(name, fn, message) {
        const run = async () => {
            await read(name, { fresh: true });              // đảm bảo file đã tồn tại (updateJsonFile không tự tạo)
            const out = {};
            await gh.updateJsonFile(pathOf(name), (cur) => {
                const d = norm(name, cur);
                out.result = fn(d);                         // có thể chạy lại khi GitHub báo lệch SHA → fn phải thuần theo d
                d.updatedAt = new Date().toISOString();
                out.data = d;
                return d;
            }, 'data-rieng: ' + (message || name));         // KHÔNG đưa email/tên vào commit message
            cache.set(name, { at: Date.now(), data: out.data });
            return out.result;
        };
        const prev = queue.get(name) || Promise.resolve();
        const next = prev.then(run, run);
        queue.set(name, next.catch(() => {}));
        return next;
    }

    const reset = () => { cache.clear(); };
    return { read, mutate, reset, pathOf };
}

module.exports = { createDb };
