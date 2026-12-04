// test/files-rename-folder.js — "Lưu trữ file": đổi tên thư mục (kèm thư mục con, phần mã hoá _data, file R2), 1 commit, vẫn tải về giải mã được
process.env.SESSION_ENC_KEY = 'k'.repeat(40);
const R = require('path').join(__dirname, '..') + '/';
const assert = require('assert');
const crypto = require('crypto');
const files = new Map(), sha = new Map(), repoOf = new Map();
let commits = 0;
const shaOfBuf = (b) => 'sha:' + crypto.createHash('sha1').update(b).digest('hex');
const put = (p, b) => { files.set(p, b); sha.set(p, shaOfBuf(b)); repoOf.set(p, 'main'); };
const fakeGh = {
  isConfigured: true, owner: 'o', repo: 'r', branch: 'main',
  async getRepoTree() { return { files: new Map([...files.keys()].map((k) => [k, sha.get(k)])), truncated: false }; },
  async readJsonFile(p) { return files.has(p) ? JSON.parse(files.get(p).toString()) : null; },
  async readJsonFileWithSha(p) { return files.has(p) ? { data: JSON.parse(files.get(p).toString()), sha: sha.get(p) } : null; },
  async writeJsonFileIfSha(p, d) { put(p, Buffer.from(JSON.stringify(d))); },
  async writeBinaryFile(p, b) { put(p, b); },
  async writeBinaryFileBig(p, b) { put(p, b); },
  async readBinaryFileLarge(p) { return files.get(p) || null; },
  async commitFiles(ch) {
    commits++;
    const byS = new Map([...files].map(([k, v]) => [sha.get(k), v]));
    for (const c of ch) if (c.remove) { files.delete(c.path); sha.delete(c.path); repoOf.delete(c.path); }
    for (const c of ch) if (!c.remove) put(c.path, byS.get(c.sha));
  },
  async repoFor(p) { return { repo: repoOf.get(p) || 'main' }; },
  repoForSync(p) { return { owner: 'o', repo: 'r', branch: 'main' }; }
};
const gp = require.resolve(R + 'services/githubService.js');
require.cache[gp] = { id: gp, filename: gp, loaded: true, exports: fakeGh };
// R2 giả
const r2 = new Map();
const cfp = require.resolve(R + 'services/connect/cloudflare.js');
const realCf = require(cfp);
Object.assign(realCf, {
  listObjects: async (st, prefix) => [...r2].filter(([k]) => k.startsWith(prefix)).map(([key, b]) => ({ key, size: b.length })),
  getObject: async (st, key) => r2.get(key) || null,
  putObject: async (st, key, b) => { r2.set(key, Buffer.from(b)); },
  deleteObject: async (st, key) => { r2.delete(key); }
});
const fs = require(R + 'services/code/fileStore');
const { FILES } = require(R + 'config/codeConfig');
const { enc } = require('./_enc');

async function upload(uid, dir, name, buf, lm) {
  const init = await fs.init(uid, { dir, name, size: buf.length, lastModified: lm });
  await fs.putPart(uid, { dir, name: init.name, uploadId: init.uploadId, i: 0, n: 1 }, await enc(init, buf, 0));
  await fs.finish(uid, { dir, name, uploadId: init.uploadId, size: buf.length, lastModified: lm });
}
async function download(uid, dir, name) {
  const o = await fs.open(uid, dir, name); const out = [];
  for (let i = 0; i < o.parts; i++) out.push(await o.readPart(i));
  return Buffer.concat(out);
}

(async () => {
  const uid = 'u1', ROOT = `${uid}/${FILES.ROOT}/`;
  const a = crypto.randomBytes(5000), b = crypto.randomBytes(7000);
  await fs.mkdir(uid, '', 'bai1');
  await upload(uid, 'bai1', 'a.pdf', a, 1);
  await fs.mkdir(uid, 'bai1', 'con');
  await upload(uid, 'bai1/con', 'b.docx', b, 2);
  await fs.setVisibility(uid, 'bai1', 'a.pdf', true);
  await fs.mkdir(uid, '', 'bai2');
  // file giả ở R2 trong thư mục con
  const m = await fs.readManifest(uid, ['bai1', 'con']);
  const e = m.files['b.docx'];
  const r2Key = `${ROOT}bai1/con/_data/${e.id}/0001.bin`;
  const gitPart = files.get(r2Key);
  files.delete(r2Key); sha.delete(r2Key);
  r2.set(r2Key, gitPart);
  await fs.readManifest(uid, ['bai1', 'con']);
  const mp = `${ROOT}bai1/con/${FILES.MANIFEST}`;
  const mj = JSON.parse(files.get(mp).toString()); mj.files['b.docx'].storage = { provider: 'cloudflare', bucket: 'x' }; put(mp, Buffer.from(JSON.stringify(mj)));

  commits = 0;
  const r = await fs.renameFolder(uid, 'bai1', 'bai_moi');
  assert.strictEqual(r.dir, 'bai_moi'); assert.strictEqual(commits, 1); assert.strictEqual(r.r2, 1);
  assert(![...files.keys()].some((k) => k.startsWith(ROOT + 'bai1/')), 'không còn đường dẫn cũ');
  assert(![...r2.keys()].some((k) => k.startsWith(ROOT + 'bai1/')), 'R2 cũ đã xoá');
  assert(r2.has(`${ROOT}bai_moi/con/_data/${e.id}/0001.bin`), 'R2 đã chuyển');
  // tải về giải mã đúng sau khi đổi tên (file GitHub); chế độ công khai giữ nguyên
  assert.deepStrictEqual(await download(uid, 'bai_moi', 'a.pdf'), a);
  const l = await fs.list(uid, 'bai_moi');
  assert.deepStrictEqual(l.folders, ['con']); assert.strictEqual(l.files[0].public, true);
  assert.deepStrictEqual((await fs.list(uid, '')).folders.sort(), ['bai2', 'bai_moi']);
  // thư mục lồng nhau: chỉ đổi đoạn cuối
  assert.strictEqual((await fs.renameFolder(uid, 'bai_moi/con', 'cap2')).dir, 'bai_moi/cap2');
  // lỗi
  await assert.rejects(() => fs.renameFolder(uid, 'bai_moi', 'bai2'), /Đã có thư mục/);
  await assert.rejects(() => fs.renameFolder(uid, 'bai_moi', '../x'), /Tên thư mục/);
  await assert.rejects(() => fs.renameFolder(uid, 'bai_moi', 'a/b'), /không chứa|Tên thư mục/);
  await assert.rejects(() => fs.renameFolder(uid, 'bai_moi', '_data'), /dành riêng/);
  await assert.rejects(() => fs.renameFolder(uid, '', 'x'), /thư mục gốc/);
  await assert.rejects(() => fs.renameFolder(uid, 'khong_co', 'x'), /Không tìm thấy/);
  assert.strictEqual((await fs.renameFolder(uid, 'bai2', 'bai2')).moved, 0);
  console.log('files rename-folder OK');
})().catch((e) => { console.error(e); process.exit(1); });
