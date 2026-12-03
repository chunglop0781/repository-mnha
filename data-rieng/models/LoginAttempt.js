// data-rieng/models/LoginAttempt.js — thay models/LoginAttempt.js: login-attempts.json trong repo tài khoản.
// Chỉ ghi khi có lần đăng nhập SAI (và khi xoá bộ đếm lúc đăng nhập đúng nếu đang có) — đăng nhập đúng bình thường không tạo commit.
'use strict';
const { getDb, Query, dt } = require('../store');

const alive = (r) => r && new Date(r.expiresAt).getTime() > Date.now();
const sweep = (d) => { for (const [k, r] of Object.entries(d.attempts)) if (!alive(r)) delete d.attempts[k]; };
const toDoc = (r) => r && ({ ...r, firstAttemptAt: dt(r.firstAttemptAt), lastAttemptAt: dt(r.lastAttemptAt), lockedAt: dt(r.lockedAt), lockedUntil: dt(r.lockedUntil), expiresAt: dt(r.expiresAt) });
const iso = (v) => (v instanceof Date ? v.toISOString() : v);
const setAll = (rec, src) => { for (const [k, v] of Object.entries(src || {})) rec[k] = iso(v); };

const LoginAttempt = {
    findOne(f = {}) {
        return new Query(async () => {
            const r = (await getDb().read('login-attempts', { fresh: true })).attempts[f.key];
            return alive(r) ? toDoc(r) : null;
        });
    },
    async deleteOne(f = {}) {
        if (!(await getDb().read('login-attempts', { fresh: true })).attempts[f.key]) return { deletedCount: 0 };
        await getDb().mutate('login-attempts', (d) => { delete d.attempts[f.key]; sweep(d); }, 'xoá bộ đếm');
        return { deletedCount: 1 };
    },
    /** Hỗ trợ $inc.count + $set + $setOnInsert + upsert (đúng phần loginThrottleService dùng). */
    findOneAndUpdate(f = {}, update = {}) {
        return new Query(async () => {
            let out = null;
            await getDb().mutate('login-attempts', (d) => {
                sweep(d);
                let r = d.attempts[f.key];
                if (!r) { r = d.attempts[f.key] = { key: f.key, count: 0, lockedAt: null, lockedUntil: null }; setAll(r, update.$setOnInsert); }
                r.count = (r.count || 0) + ((update.$inc && Number(update.$inc.count)) || 0);
                setAll(r, update.$set);
                out = toDoc(r);
            }, 'ghi nhận đăng nhập sai');
            return out;
        });
    },
    /** updateOne({ key, lockedAt: null }, { $set }) → { modifiedCount }  (chỉ request đặt được lockedAt mới thành công). */
    async updateOne(f = {}, update = {}) {
        let n = 0;
        await getDb().mutate('login-attempts', (d) => {
            n = 0;
            const r = d.attempts[f.key];
            if (!r || (f.lockedAt === null && r.lockedAt)) return;
            setAll(r, update.$set); n = 1;
        }, 'khoá thiết bị');
        return { modifiedCount: n, matchedCount: n };
    }
};

module.exports = LoginAttempt;
