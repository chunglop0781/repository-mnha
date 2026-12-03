// routes/connect.js — /connect trên WEB CHÍNH (quản lý web dữ liệu).
// Chỉ admin mặc định: role=admin + userKey=null (admin tổ chức / student / client đều bị chặn).
'use strict';
const express = require('express');
const c = require('../controllers/connect.controller');
const { requireDefaultAdmin } = require('../middleware/uploadAuth');

const router = express.Router();

router.use(requireDefaultAdmin);
router.get('/', c.index);
router.post('/check', c.check);
router.post('/github/webhook', c.githubWebhook);
router.post('/add', c.add);
router.post('/node/:id/rename', c.rename);
router.post('/node/:id/toggle', c.toggle);
router.post('/node/:id/remove', c.remove);
router.post('/node/:id/key', c.setKey);
router.post('/node/:id/vercel', c.vercel);
router.post('/github-app', c.githubAppSave);
router.post('/github-app/test', c.githubAppTest);
router.post('/github-app/clear', c.githubAppClear);

// Chuyển dữ liệu người dùng cũ <user_id>/… → data-rieng/<user_id>/… NGAY TRONG repo dữ liệu (GITHUB_REPO + -1, -2…).
//   /connect/migrate-data-rieng          → chạy thử (chỉ đếm)      /connect/migrate-data-rieng?apply=1 → chuyển thật (chạy lại được; hết giờ thì chạy tiếp)
router.get('/migrate-data-rieng', async (req, res) => {
    return res.status(410).type('text').send('Đã vô hiệu: gốc repo là dữ liệu web CHÍNH, data-rieng/ là dữ liệu web RIÊNG (tách biệt) — không chuyển giữa hai nơi. Xem data-rieng/README.md mục "HAI WEB".');
    const clean = (v) => String(v || '').trim().replace(/^["']|["']$/g, '');
    const owner = clean(process.env.GITHUB_OWNER), repo = clean(process.env.GITHUB_REPO), token = clean(process.env.GITHUB_TOKEN);
    if (!owner || !repo || !token) return res.status(503).type('text').send('Thiếu GITHUB_OWNER / GITHUB_REPO / GITHUB_TOKEN trên máy chủ.');
    const lines = [];
    try {
        const { Octokit } = require('@octokit/rest');
        // Octokit MỚI, không gắn hook tiền tố → thấy đúng cấu trúc thật trên GitHub
        const octokit = new Octokit({ auth: token, userAgent: 'repository-mnha-migrate', request: { timeout: 20000, fetch: require('../utils/githubErrors').octokitFetch(20000) } });
        const dir = clean(process.env.ACCOUNT_DIR) || 'data-rieng', apply = req.query.apply === '1';
        const r = await require('../scripts/migrate-data-rieng').migrate({
            octokit, owner, repo, branch: clean(process.env.GITHUB_BRANCH) || 'main', dir, apply,
            deadline: Date.now() + 40 * 1000, log: (m) => lines.push(m)
        });
        lines.push('', apply ? (r.partial ? 'CHƯA XONG — tải lại trang này để chuyển tiếp.' : r.errors ? `CÓ ${r.errors} repo lỗi (xem dòng ❌ ở trên) — các repo còn lại đã chuyển.` : `XONG (${r.moved} file).`) : 'Mới chạy thử. Thêm ?apply=1 vào địa chỉ để chuyển thật.');
    } catch (e) { lines.push('❌ ' + e.message); }
    res.type('text').send(lines.join('\n'));
});

module.exports = router;
