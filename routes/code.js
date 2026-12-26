// routes/code.js — mount ở /code (menu chính ở '/' do server.js gắn)
const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/code.controller');
const html = require('../controllers/html.controller');
const files = require('../controllers/files.controller');
const { attachUser, requireAuth } = require('../middleware/auth');
const { requireMediaUploader, requireFileUploader } = require('../middleware/uploadAuth');
const { requireLocalData } = require('../services/connect/locality');

router.use(attachUser);
router.use(requireAuth);          // chỉ cần đăng nhập

// phiên chạy (đặt TRƯỚC /:lang)
router.get('/session/:sid', ctrl.poll);
router.post('/session/:sid/input', ctrl.input);
router.post('/session/:sid/stop', ctrl.stop);

router.get('/cpp/iso-check', ctrl.isoCheck);          // tự kiểm tra C++ WASM trên Chrome/Safari (đặt TRƯỚC /:lang)
router.get('/emu8086/engine.js', ctrl.emuEngine);      // bộ máy emu8086 chạy ở trình duyệt (mỗi người một máy ảo riêng, không cần phiên trên máy chủ)

// Packet Tracer: tải nguyên byte; giới hạn dưới 4 MB của nền tảng.
router.put('/cisco/binary', express.raw({ type: () => true, limit: '3mb' }), ctrl.ciscoUpload);
router.get('/cisco/binary', ctrl.ciscoDownload);

// HTML + CSS (đặt TRƯỚC /:lang; các thao tác chung như folder/save/delete rơi xuống route chung bên dưới)
const raw = express.raw({ type: () => true, limit: '4mb' });          // phần/đoạn tải lên ≤ 3.5MB (Vercel giới hạn 4.5MB)
router.get('/html', html.files);
router.get('/html/edit', html.edit);
router.get('/html/player', html.player);
router.get('/html/online', html.online);
router.get('/html/online/folder', html.onlineFolder);
router.get('/html/online/player', html.onlinePlayer);
router.post('/html/file', html.createFile);
router.post('/html/preview-token', html.previewToken);
router.post('/html/upload/init', requireMediaUploader, html.uploadInit);
router.post('/html/upload/local/init', requireLocalData, requireMediaUploader, html.uploadLocalInit);
router.post('/html/upload/node-fail', requireMediaUploader, html.uploadNodeFail);
router.put('/html/upload/part', requireLocalData, requireMediaUploader, raw, html.uploadPart);
router.post('/html/upload/finish', requireLocalData, requireMediaUploader, html.uploadFinish);
router.put('/html/upload/seg', requireLocalData, requireMediaUploader, raw, html.uploadSeg);
router.post('/html/upload/commit', requireLocalData, requireMediaUploader, html.uploadCommit);
router.put('/html/save/part', raw, html.savePart);
router.post('/html/save/finish', html.saveFinish);
router.get('/html/raw', html.raw);
router.get('/html/online/raw', html.onlineRaw);
router.post('/html/media/delete', html.mediaDelete);
router.post('/html/media/visibility', html.mediaVisibility);

// Lưu trữ file (Office / PDF / ảnh) — đặt TRƯỚC /:lang. Phần file đi qua web kết nối giống ảnh/âm thanh/video.
router.get('/files', files.page);
router.get('/files/download', files.download);                    // phiếu ký trong ?t= (localhost / web dữ liệu); web kết nối dùng /api/node/files/download
router.post('/files/open', files.open);
router.post('/files/download-token', files.downloadToken);
router.post('/files/upload/init', requireFileUploader, files.uploadInit);
router.post('/files/upload/local/init', requireLocalData, requireFileUploader, files.uploadLocalInit);
router.put('/files/upload/part', requireLocalData, requireFileUploader, raw, files.uploadPart);
router.post('/files/upload/finish', requireLocalData, requireFileUploader, files.uploadFinish);
router.post('/files/upload/commit', requireLocalData, requireFileUploader, files.uploadCommit);
router.post('/files/visibility', files.visibility);
router.get('/files/search', files.search);
router.get('/files/tree', files.tree);                          // cả cây thư mục (gồm thư mục con) để tải thư mục mẹ thành .zip
router.post('/files/folder/share', files.shareFolder);
router.post('/files/folder/password', files.folderPassword);       // đặt / đổi / xoá mật khẩu chia sẻ (băm một chiều)
// Video nhúng (link) + nhóm chia sẻ riêng — controllers/video.controller.js, services/code/videoStore.js
const videos = require('../controllers/video.controller');
router.get('/videos/list', videos.list);
router.post('/videos/add', videos.add);
router.post('/videos/update', videos.update);
router.post('/videos/delete', videos.remove);
router.post('/videos/folder-acl', videos.folderAcl);
router.get('/videos/groups', videos.groups);
router.post('/videos/groups/save', videos.saveGroup);
router.post('/videos/groups/delete', videos.deleteGroup);
router.post('/files/folder', files.createFolder);
router.post('/files/folder/delete', files.removeFolder);
router.post('/files/folder/rename', files.renameFolder);
router.post('/files/rename', files.rename);
router.post('/files/delete', files.remove);

// Database SQL (CSV ở codes/sql-db) — đặt TRƯỚC /:lang
router.get('/sql/db', ctrl.sqlDbPage);
router.get('/sql/db/list', ctrl.sqlDbList);
router.get('/sql/db/load', ctrl.sqlDbLoad);
router.post('/sql/db/save', ctrl.sqlDbSave);
router.post('/sql/db/delete', ctrl.sqlDbDelete);
router.post('/sql/db/clone', ctrl.sqlDbClone);

// Vẽ sơ đồ ER SQL — đặt TRƯỚC /:lang (quản lý như lưu trữ file, chỉ lưu sơ đồ SQL)
const erSql = require('../controllers/erSql.controller');
router.get('/er-sql', erSql.page);
router.get('/er-sql/list', erSql.list);
router.get('/er-sql/load', erSql.load);
router.get('/er-sql/online', erSql.online);                   // xem sơ đồ từ link GitHub/GitLab (trang hoặc JSON, không lưu)
const erOnline = (req, res, next) => { req.erOnline = true; next(); };
router.get('/er-sql/online/folder', erOnline, ctrl.onlineFolder);
router.get('/er-sql/online/tree', erOnline, ctrl.onlineTree);
router.get('/er-sql/online/download', erOnline, ctrl.onlineDownload);
router.post('/er-sql/save', erSql.save);
router.post('/er-sql/delete', erSql.remove);
router.post('/er-sql/rename', erSql.rename);
router.post('/er-sql/folder', erSql.createFolder);
router.post('/er-sql/folder/rename', erSql.renameFolder);
router.post('/er-sql/folder/delete', erSql.removeFolder);

router.get('/:lang', ctrl.files);
router.get('/:lang/edit', ctrl.edit);
router.get('/:lang/warmup', ctrl.warmup);
router.get('/:lang/siblings', ctrl.siblings);
router.post('/:lang/siblings', ctrl.siblingsPost);
router.post('/:lang/client-result', ctrl.saveClientResult);
router.get('/:lang/history', ctrl.history);
router.get('/sql/online/raw', ctrl.onlineSqlRaw);
router.get('/:lang/online', ctrl.online);
router.get('/:lang/online/folder', ctrl.onlineFolder);
router.get('/:lang/online/tree', ctrl.onlineTree);           // cả cây thư mục trên mạng (gồm thư mục con) để tải thành .zip
router.get('/:lang/online/download', ctrl.onlineDownload);    // tải 1 file từ link GitHub/GitLab về máy      // đọc thư mục trên mạng (chỉ file liên quan tới dạng code)
router.get('/:lang/results', ctrl.results);
router.get('/:lang/results/:ts', ctrl.resultOne);
router.post('/:lang/folder', ctrl.createFolder);
router.post('/:lang/rename-folder', ctrl.renameFolder);
router.post('/:lang/rename-file', ctrl.renameFile);      // đổi tên thư mục (cả html)
router.post('/:lang/file', ctrl.createFile);
router.post('/:lang/save', ctrl.save);
router.put('/:lang/save/part', raw, ctrl.savePart);      // file lớn: gửi từng phần rồi ghép (html đã có route riêng ở trên)
router.post('/:lang/save/finish', ctrl.saveFinish);
router.post('/:lang/upload-text', ctrl.uploadText);      // tải file văn bản (cpp, txt, h...) lên thư mục; trùng tên → ghi đè
router.get('/:lang/tree', ctrl.tree);                    // cả cây thư mục (gồm thư mục con) để tải thư mục mẹ thành .zip
router.get('/:lang/download', ctrl.download);            // tải 1 file văn bản về máy
router.post('/:lang/delete', ctrl.remove);
router.post('/:lang/run', ctrl.run);
router.post('/:lang/compile', ctrl.compile);
router.post('/:lang/save-output', ctrl.saveOutputFile);

module.exports = router;
