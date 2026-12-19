// test/video-folder.js — video nhúng (link) trong thư mục + giới hạn xem: mật khẩu → đăng nhập/nhóm/email → xem. Chạy: node -r ./test/_stubs.js test/video-folder.js
process.env.SESSION_ENC_KEY = 'k'.repeat(40);
const R = require('path').join(__dirname, '..') + '/';
const assert = require('assert');
const crypto = require('crypto');
const files = new Map(), sha = new Map();
const fakeGh = {
  isConfigured: true, owner: 'o', repo: 'r', branch: 'main',
  async getRepoTree() { return { files: new Map([...files.keys()].map((k) => [k, sha.get(k) || 's'])), truncated: false }; },
  async readJsonFile(p) { return files.has(p) ? JSON.parse(files.get(p).toString()) : null; },
  async readJsonFileWithSha(p) { return files.has(p) ? { data: JSON.parse(files.get(p).toString()), sha: sha.get(p) } : null; },
  async writeJsonFileIfSha(p, d, s) { if ((files.has(p) ? sha.get(p) : null) !== (s || null)) throw Object.assign(new Error('conflict'), { code: 'SHA_CONFLICT' }); files.set(p, Buffer.from(JSON.stringify(d))); sha.set(p, crypto.randomBytes(4).toString('hex')); },
  async writeBinaryFile(p, b) { files.set(p, b); },
  async commitFiles(ch) { for (const c of ch) if (c.remove) { files.delete(c.path); sha.delete(c.path); } }
};
const gp = require.resolve(R + 'services/githubService.js');
require.cache[gp] = { id: gp, filename: gp, loaded: true, exports: fakeGh };
const embed = require(R + 'services/code/videoEmbed');
const fs = require(R + 'services/code/fileStore');
const vs = require(R + 'services/code/videoStore');

(async () => {
  // ---- phân tích link
  const yt = embed.parse('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s');
  assert(yt.ok && yt.kind === 'yt' && yt.youtubeId === 'dQw4w9WgXcQ' && yt.start === 90, 'youtube watch + t=');
  assert.strictEqual(embed.parse('youtu.be/dQw4w9WgXcQ').youtubeId, 'dQw4w9WgXcQ');
  assert.strictEqual(embed.parse('https://www.youtube.com/shorts/dQw4w9WgXcQ').youtubeId, 'dQw4w9WgXcQ');
  assert(!embed.parse('https://www.youtube.com/watch?v=abc').ok, 'mã YouTube sai');
  assert.strictEqual(embed.parse('https://vimeo.com/123456789').src, 'https://player.vimeo.com/video/123456789');
  assert.strictEqual(embed.parse('https://drive.google.com/file/d/AbC_1-x/view?usp=sharing').src, 'https://drive.google.com/file/d/AbC_1-x/preview');
  const ifr = embed.parse('<iframe src="https://player.vimeo.com/video/1?h=ab" width="640" height="360" title="Bài 1"></iframe>');
  assert(ifr.ok && ifr.kind === 'embed' && ifr.title === 'Bài 1');
  assert(!embed.parse('<iframe src="https://a.com/x" onload="x()"></iframe>').ok, 'chặn onload');
  assert(!embed.parse('<iframe srcdoc="x" src="https://a.com/x"></iframe>').ok, 'chặn srcdoc');
  assert(!embed.parse('http://a.com/x').ok, 'chặn http');
  assert(!embed.parse('https://127.0.0.1/x').ok && !embed.parse('https://localhost/x').ok, 'chặn IP / nội bộ');
  assert(!embed.parse('<iframe src="https://a.com/1"></iframe><iframe src="https://a.com/2"></iframe>').ok, 'chỉ 1 iframe');

  // ---- thêm video, link được mã hoá trong json
  const U = 'u1', D = 'lop/bai1';
  const v1 = await vs.addVideo(U, D, { title: 'Bài 1', link: 'https://youtu.be/dQw4w9WgXcQ' });
  const v2 = await vs.addVideo(U, D, { title: 'Bài 2', link: 'https://vimeo.com/123456789' });
  const mp = `${U}/codes/files/${D}/mnha-files.json`;
  assert(files.has(mp), 'sổ thư mục được tạo dù chưa có file');
  assert(!files.get(mp).toString().includes('dQw4w9WgXcQ') && !files.get(mp).toString().includes('video/123456789'), 'link không nằm rõ trong json');
  const L = await vs.listFolder(U, D);
  assert.deepStrictEqual(L.videos.map((v) => v.title), ['Bài 1', 'Bài 2']);
  assert(!JSON.stringify(L).includes('dQw4w9WgXcQ'), 'danh sách cho chủ không có link');
  await vs.updateVideo(U, D, v2.id, { move: 'up' });
  assert.deepStrictEqual((await vs.listFolder(U, D)).videos.map((v) => v.title), ['Bài 2', 'Bài 1'], 'đổi thứ tự');
  const f0 = await vs.load(U, D);
  assert.strictEqual(vs.open(f0.entries.find((e) => e.id === v1.id)).youtubeId, 'dQw4w9WgXcQ');

  const guest = { uid: '', email: '', cookies: {} };
  const as = (uid, email, cookies) => ({ uid, email, cookies: cookies || {} });
  const f = () => vs.load(U, D);
  const st = async (viewer, id) => { const x = await f(); return vs.access(U, x.segs, id ? x.entries.find((e) => e.id === id) : null, viewer); };

  // ---- chưa giới hạn: khách xem được
  assert.strictEqual((await st(guest)).state, 'ok');

  // ---- nhóm + email
  const g = await vs.saveGroup(U, { name: 'Lớp A', emails: 'An@Gmail.com, binh@x.vn\nan@gmail.com' });
  assert.deepStrictEqual(g.emails, ['an@gmail.com', 'binh@x.vn'], 'chuẩn hoá + bỏ trùng');
  await assert.rejects(() => vs.saveGroup(U, { name: 'lớp a', emails: '' }), /trùng tên/);
  await assert.rejects(() => vs.saveGroup(U, { name: 'X', emails: 'khong-phai-email' }), /Email không hợp lệ/);
  await vs.setFolderAcl(U, D, { groups: [g.id], emails: ['rieng@x.com'] });
  assert.strictEqual((await st(guest)).state, 'login', 'khách → bắt đăng nhập');
  assert.strictEqual((await st(as('a', 'AN@gmail.com'))).state, 'ok', 'email trong nhóm (không phân biệt hoa thường)');
  assert.strictEqual((await st(as('b', 'rieng@x.com'))).state, 'ok', 'email riêng');
  const den = await st(as('c', 'la@x.com'));
  assert.strictEqual(den.state, 'denied'); assert.strictEqual(den.email, 'la@x.com');
  assert.strictEqual((await st(as(U, 'chu@x.com'))).state, 'ok', 'chủ luôn xem được');
  // thư mục con kế thừa giới hạn của cha
  await vs.addVideo(U, 'lop/bai1/phu', { title: 'Phụ', link: 'https://youtu.be/dQw4w9WgXcQ' });
  const sub = await vs.load(U, 'lop/bai1/phu');
  assert.strictEqual((await vs.access(U, sub.segs, null, guest)).state, 'login', 'thư mục con kế thừa');
  // xoá nhóm → mã nhóm mồ côi không cấp quyền; email riêng vẫn còn
  await vs.deleteGroup(U, g.id);
  assert.strictEqual((await st(as('a', 'an@gmail.com'))).state, 'denied');
  assert.strictEqual((await st(as('b', 'rieng@x.com'))).state, 'ok');
  await vs.setFolderAcl(U, D, null);
  assert.strictEqual((await st(guest)).state, 'ok', 'bỏ giới hạn');

  // ---- mật khẩu thư mục TRƯỚC, rồi mới đến đăng nhập
  await fs.setFolderPassword(U, D, 'matkhau1');
  await vs.setFolderAcl(U, D, { groups: [], emails: ['rieng@x.com'] });
  let r = await st(guest);
  assert(r.state === 'password' && r.scope === 'folder', 'mật khẩu hỏi trước đăng nhập');
  assert.strictEqual(await fs.unlock(U, D, 'sai-roi'), null);
  const ok = await fs.unlock(U, D, 'matkhau1');
  const cookies = { [ok.name]: ok.token };
  assert.strictEqual((await st(as('', '', cookies))).state, 'login', 'đã qua mật khẩu nhưng chưa đăng nhập → đăng nhập ngay tại trang');
  assert.strictEqual((await st(as('b', 'rieng@x.com', cookies))).state, 'ok', 'mật khẩu đúng + email đúng → xem');
  assert.strictEqual((await st(as('c', 'la@x.com', cookies))).state, 'denied', 'mật khẩu đúng nhưng email sai → từ chối');
  assert.strictEqual((await st(as('b', 'rieng@x.com'))).state, 'password', 'đúng email nhưng chưa nhập mật khẩu → vẫn hỏi mật khẩu');
  assert.strictEqual((await st(as(U, 'chu@x.com'))).state, 'ok', 'chủ không cần mật khẩu');
  await fs.setFolderPassword(U, D, null); await vs.setFolderAcl(U, D, null);

  // ---- mật khẩu / nhóm RIÊNG của từng video (cấp "file")
  await vs.updateVideo(U, D, v1.id, { password: 'video-pw' });
  assert.strictEqual((await st(guest)).state, 'ok', 'cả thư mục vẫn mở');
  assert.strictEqual((await st(guest, v1.id)).state, 'password');
  const x = await f(), e1 = x.entries.find((e) => e.id === v1.id), e2 = x.entries.find((e) => e.id === v2.id);
  assert.strictEqual((await vs.entryAccess(U, x.segs, e1, guest)).state, 'password');
  assert.strictEqual((await vs.entryAccess(U, x.segs, e2, guest)).state, 'ok');
  assert.strictEqual(vs.unlockVideo(U, x.segs, e1, 'sai'), null);
  const vu = vs.unlockVideo(U, x.segs, e1, 'video-pw');
  assert.strictEqual((await st(guest, v1.id)).state, 'password', 'chưa có cookie');
  assert.strictEqual((await st(as('', '', { [vu.name]: vu.token }), v1.id)).state, 'ok');
  assert.strictEqual((await st(as('', '', { [vu.name]: vu.token + 'x' }), v1.id)).state, 'password', 'phiếu giả');
  await vs.updateVideo(U, D, v1.id, { removePassword: true, acl: { emails: ['hs@x.com'], groups: [] } });
  assert.strictEqual((await st(guest, v1.id)).state, 'login');
  assert.strictEqual((await st(as('h', 'hs@x.com'), v1.id)).state, 'ok');
  assert.strictEqual((await st(as('h', 'khac@x.com'), v1.id)).state, 'denied');
  assert.strictEqual((await st(guest, v2.id)).state, 'ok', 'video khác không bị ảnh hưởng');
  await assert.rejects(() => vs.updateVideo(U, D, v1.id, { acl: { emails: [], groups: ['khong-ton-tai'] } }), /không còn tồn tại/);

  // ---- Công khai / Riêng tư như file ảnh (mặc định riêng tư)
  const fx = await f();
  assert.strictEqual((await vs.sharedEntries(fx, false)).length, 1, 'chỉ video có acl riêng (v1) được coi là đã chia sẻ');
  await vs.updateVideo(U, D, v1.id, { acl: null });
  assert.strictEqual((await vs.sharedEntries(await f(), false)).length, 0, 'mặc định riêng tư → người khác không thấy');
  assert.strictEqual((await vs.sharedEntries(await f(), true)).length, 2, 'chủ thấy hết');
  await vs.updateVideo(U, D, v2.id, { public: true });
  assert.deepStrictEqual((await vs.sharedEntries(await f(), false)).map((e) => e.id), [v2.id], 'Công khai → hiện');
  await vs.setFolderAcl(U, D, { groups: [], emails: ['z@x.com'] });
  assert.strictEqual((await vs.sharedEntries(await f(), false)).length, 2, 'thư mục có nhóm/email → coi là đã chia sẻ (kèm đăng nhập)');
  await vs.setFolderAcl(U, D, null);
  await fs.setVisibility(U, D, null, true);
  assert.strictEqual((await vs.sharedEntries(await f(), false)).length, 2, '"Công khai tất cả" cũng bật video');
  await fs.setFolderShared(U, D, true);
  const pf = await fs.publicFolder(U, D);
  assert.deepStrictEqual(pf.videos.map((v) => v.title).sort(), ['Bài 1', 'Bài 2'], 'trang thư mục chia sẻ (/f/d) liệt kê video');
  await fs.setVisibility(U, D, null, false);
  await fs.setFolderShared(U, D, false);

  // ---- mã thư mục trong URL trình phát
  const fid = vs.fidOf(U, D); assert.deepStrictEqual(vs.parseFid(fid), { uid: U, dir: D });
  assert.deepStrictEqual(vs.parseFid(vs.fidOf(U, '')), { uid: U, dir: '' });
  assert.strictEqual(vs.parseFid('../x~abc'), null);

  // ---- xoá hết video + không còn giới hạn → sổ thư mục bị bỏ (không để rác)
  await vs.removeVideo(U, D, v1.id); await vs.removeVideo(U, D, v2.id);
  assert(!files.has(mp), 'sổ trống bị xoá');
  await assert.rejects(() => vs.removeVideo(U, D, 'nope'), /Không tìm thấy video/);
  console.log('video-folder: tất cả đạt');
})().catch((e) => { console.error(e); process.exit(1); });
