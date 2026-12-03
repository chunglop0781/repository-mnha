// Web DỮ LIỆU (DATA_NODE=on): tiền tố data-rieng/ chỉ áp theo từng request (phiếu rg=1 do web riêng ký); phiếu của web chính → ghi ở gốc.
'use strict';
const assert = require('assert');
const prefix = require('../prefix');
const px = prefix.install({ owner: 'Acme', repo: 'db', dir: 'data-rieng', scoped: true });
const U = '6b0e8aa6ed3efd44d8782840';
const o = { owner: 'acme', repo: 'db-1', url: '/repos/{owner}/{repo}/contents/{path}', path: `${U}/codes/files/test/mnha-files.json`, headers: {} };
const run = (flag) => prefix.runRieng(flag, async () => { const x = { ...o }; px.request(x); await new Promise((r) => setImmediate(r)); const y = { ...o }; px.request(y); return [x.path, y.path, prefix.isRieng()]; });
(async () => {
    assert.strictEqual(prefix.isRieng(), false, 'ngoài phạm vi: không tiền tố');
    let [a, b, f] = await run(true);
    assert.strictEqual(a, `data-rieng/${U}/codes/files/test/mnha-files.json`); assert.strictEqual(b, a); assert.strictEqual(f, true);
    [a, b, f] = await run(false);
    assert.strictEqual(a, o.path); assert.strictEqual(f, false);
    const x = { ...o }; px.request(x); assert.strictEqual(x.path, o.path, 'không có phạm vi → ở gốc (web chính)');
    // hai request song song không lẫn nhau
    const [r1, r2] = await Promise.all([run(true), run(false)]);
    assert.strictEqual(r1[0].startsWith('data-rieng/'), true); assert.strictEqual(r2[0], o.path);
    // phiếu: cờ rg nằm trong chữ ký
    process.env.CONNECT_HMAC_KEY = 'k'.repeat(40);
    const ut = require('../../services/connect/uploadToken');
    const t = ut.sign({ uid: U, uploadId: 'u1', rg: 1 }, 'nodekey');
    assert.strictEqual(ut.verify(t, 'nodekey').rg, 1);
    const forged = Buffer.from(JSON.stringify({ ...ut.verify(t, 'nodekey'), rg: 0 })).toString('base64url') + '.' + t.split('.')[1];
    assert.strictEqual(ut.verify(forged, 'nodekey'), null, 'sửa cờ → chữ ký sai');
    assert.strictEqual(ut.verify(ut.sign({ uid: U, uploadId: 'u1' }, 'nodekey'), 'nodekey').rg, 0);
    console.log('✓ web dữ liệu: tiền tố theo từng request + cờ rg trong phiếu ký');
})().catch((e) => { console.error(e); process.exit(1); });
