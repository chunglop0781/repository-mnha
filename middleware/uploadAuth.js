// middleware/uploadAuth.js — quyền tải ảnh / âm thanh / video.
//
//   • Web chính: chỉ tài khoản ĐÃ ĐƯỢC DUYỆT (hoặc admin) mới được tải lên.
//     client status pending/rejected → chặn với đúng câu:
//       "Tài khoản bị ... vì vậy hãy nhắn quản trị viên để mở tính năng này."
//   • Web dữ liệu (DATA_NODE=on): nhận yêu cầu từ trình duyệt bằng PHIẾU TẢI LÊN
//     (services/connect/uploadToken.js) thay cho cookie — phiếu do web chính ký,
//     gắn uid + uploadId + tên file + thư mục, hết hạn sau 2 giờ.
'use strict';
const uploadToken = require('../services/connect/uploadToken');

const isDefaultAdmin = (u) => !!u && u.role === 'admin' && !u.userKey;

function uploadDenyMessage(user) {
    const st = user && user.status;
    const reason = st === 'rejected' ? 'bị từ chối'
        : st === 'pending' ? 'chưa được duyệt'
            : st === 'disabled' ? 'bị vô hiệu hoá'
                : 'chưa được cấp quyền tải lên';
    return `Tài khoản ${reason} vì vậy hãy nhắn quản trị viên để mở tính năng này.`;
}

/** Chỉ admin mặc định (role=admin, userKey=null) — dùng cho web dữ liệu + trang /connect. */
function requireDefaultAdmin(req, res, next) {
    if (!req.user) {
        if (req.method !== 'GET' || (req.headers.accept || '').includes('json')) return res.status(401).json({ error: 'Chưa đăng nhập' });
        if (req.session) req.session.returnTo = req.originalUrl;
        return res.redirect('/auth/login');
    }
    if (isDefaultAdmin(req.user)) return next();
    if (req.method !== 'GET' || (req.headers.accept || '').includes('json')) {
        return res.status(403).json({ error: 'Chỉ quản trị viên mặc định (role=admin, không thuộc tổ chức) được dùng trang này.' });
    }
    return res.status(403).render('error', {
        title: 'Không có quyền', message: 'Chỉ quản trị viên mặc định (role=admin, không thuộc tổ chức) được dùng trang này.',
        statusCode: 403, user: req.user
    });
}

/** Tài khoản được tải ảnh? (mọi tài khoản đã đăng nhập) */
function canUploadMedia(user) {
    return !!user;      // mở quyền: mọi tài khoản đã đăng nhập (kể cả chưa duyệt) đều được tải ảnh lên
}

/**
 * "Lưu trữ file" (Word/Excel/PowerPoint/PDF/ảnh): CHỈ admin và student đã được duyệt được tải lên.
 * Tài khoản client (chưa duyệt), pending, rejected, disabled → không tải lên được (vẫn xem được danh sách, link công khai, tải file đã có).
 * (Quy tắc riêng của Lưu trữ file — ảnh/âm thanh/video của dạng code HTML vẫn theo canUploadMedia ở trên.)
 */
function canUploadFiles(user) {
    if (!user) return false;
    if (user.status === 'disabled' || user.status === 'rejected') return false;
    if (user.role === 'admin') return true;
    return user.role === 'student' && user.status === 'approved';
}
function filesDenyMessage(user) {
    if (user && user.role === 'client') return 'Tài khoản chưa được duyệt nên chưa tải file lên được — hãy nhắn quản trị viên để được duyệt (admin và student mới được tải file lên).';
    return uploadDenyMessage(user);
}
function requireFileUploader(req, res, next) {
    if (canUploadFiles(req.user)) return next();
    const msg = filesDenyMessage(req.user);
    const json = req.method !== 'GET' || req.xhr || (req.headers.accept || '').includes('json');
    if (json) return res.status(403).json({ error: msg, code: 'UPLOAD_NOT_ALLOWED' });
    return res.status(403).render('error', { title: 'Chưa được tải lên', message: msg, statusCode: 403, user: req.user });
}

function requireMediaUploader(req, res, next) {
    if (canUploadMedia(req.user)) return next();
    const msg = uploadDenyMessage(req.user);
    const json = req.method !== 'GET' || req.xhr || (req.headers.accept || '').includes('json');
    if (json) return res.status(403).json({ error: msg, code: 'UPLOAD_NOT_ALLOWED' });
    return res.status(403).render('error', { title: 'Chưa được tải lên', message: msg, statusCode: 403, user: req.user });
}

function tokenOf(req) {
    const h = req.headers && (req.headers['x-mnha-upload'] || req.headers.authorization);
    if (h) {
        const m = /^Bearer\s+(.+)$/i.exec(String(h));
        return m ? m[1] : String(h);
    }
    return String((req.body && req.body.token) || (req.query && req.query.token) || '');
}

/** Xác thực phiếu tải lên: phiếu phải được ký bằng ĐÚNG khoá kết nối của web này (sai khoá → từ chối, không nhận file). */
async function nodeUploadAuth(req, res, next) {
    let key;
    try { key = await require('../connect/vercel').ownKey(req); }
    catch (e) { return res.status(409).json({ error: 'Web dữ liệu chưa có khoá kết nối: ' + e.message, code: 'NO_KEY' }); }
    const tok = tokenOf(req);
    const p = uploadToken.verify(tok, key);
    if (!p) return res.status(401).json({ error: 'Sai khoá hoặc phiếu tải lên không hợp lệ/đã hết hạn — hãy tải lại từ web chính.', code: 'BAD_KEY' });
    const dir = req.body && req.body.dir != null ? req.body.dir : req.query.dir;
    const name = req.body && req.body.name != null ? req.body.name : req.query.name;
    const uploadId = req.body && req.body.uploadId != null ? req.body.uploadId : req.query.uploadId;
    if (!uploadToken.matches(p, { dir, name, uploadId })) {
        return res.status(403).json({ error: 'Phiếu tải lên không khớp với file/thư mục đang gửi.' });
    }
    req.mediaUid = p.uid;
    req.upload = p;
    return require('../data-rieng/prefix').runRieng(p.rg === 1, next);      // phiếu của web riêng → mọi ghi/đọc GitHub trong request này đi vào data-rieng/
}

module.exports = {
    isDefaultAdmin, canUploadMedia, uploadDenyMessage, canUploadFiles, filesDenyMessage, requireFileUploader,
    requireDefaultAdmin, requireMediaUploader, nodeUploadAuth, tokenOf
};
