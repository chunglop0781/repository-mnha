// data-rieng/store.js — tạo (lười) kết nối tới repo tài khoản; test thay bằng setDb(giả).
'use strict';
const cfg = require('./config');

let _db = null;
function getDb() {
    if (_db) return _db;
    const c = cfg.load();
    if (!c) throw new Error('Chưa đặt ACCOUNT_REPO — chế độ data-rieng chưa bật.');
    if (!c.token) throw new Error('Thiếu ACCOUNT_GITHUB_TOKEN (hoặc GITHUB_TOKEN) có quyền ghi repo ' + c.owner + '/' + c.repo);
    const gh = require('../services/githubService').createClient({ token: c.token, owner: c.owner, repo: c.repo, branch: c.branch });
    // Khi prefix.js đang bật, thư mục con (c.dir) đã được thêm vào MỌI request tới repo tài khoản → dir '' để khỏi nhân đôi; tắt split thì giữ c.dir.
    const prefixed = !!require('../utils/githubErrors').__dataRiengPrefix;
    _db = require('./db').createDb({ gh, dir: prefixed ? '' : c.dir, cacheMs: c.cacheMs, staleMs: c.staleMs });
    return _db;
}
const setDb = (d) => { _db = d; };

/** Kết quả truy vấn kiểu mongoose: await được, có .select() / .lean() (chỉ cần đúng phần repo này dùng). */
class Query {
    constructor(run) { this._run = run; this.opts = { pw: false }; }
    select(s) { if (/\+password/.test(String(s || ''))) this.opts.pw = true; return this; }
    lean() { return this; }
    then(a, b) { return this._run(this.opts).then(a, b); }
    catch(b) { return this.then(undefined, b); }
}

const newId = () => require('crypto').randomBytes(12).toString('hex');   // 24 hex như ObjectId → đường dẫn {user_id}/… không đổi dạng
const dt = (v) => (v ? new Date(v) : null);

module.exports = { getDb, setDb, Query, newId, dt };
