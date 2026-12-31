// Nén brotli/gzip cho thư viện Python tự host khi chạy bằng Express (local/Render). Trên Vercel CDN tự nén, không đi qua đây.
// Nén một lần rồi giữ trong RAM; file đổi (mtime) thì nén lại.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');

const TYPES = { '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm' };
const ENC = {
    br: promisify(zlib.brotliCompress),
    gzip: promisify(zlib.gzip),
};
const OPTS = { br: { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }, gzip: { level: 6 } };
const cache = new Map();

module.exports = function vendorCompress(publicDir, setHeaders) {
    const root = path.join(publicDir, 'vendor') + path.sep;
    return async function (req, res, next) {
        if (req.method !== 'GET' || req.headers.range || !/^\/vendor\/(brython|pyodide)\/[\w./-]+$/.test(req.path)) return next();
        const file = path.join(publicDir, req.path), type = TYPES[path.extname(file)];
        const accept = String(req.headers['accept-encoding'] || '');
        const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
        if (!type || !enc || !file.startsWith(root)) return next();
        try {
            const st = await fs.promises.stat(file);
            if (st.size < 1024) return next();
            const key = enc + file;
            let hit = cache.get(key);
            if (!hit || hit.mtime !== st.mtimeMs) {
                hit = { mtime: st.mtimeMs, body: fs.promises.readFile(file).then((b) => ENC[enc](b, OPTS[enc])) };
                cache.set(key, hit);
                hit.body.catch(() => cache.delete(key));
            }
            const body = await hit.body;
            res.setHeader('Content-Type', type);
            res.setHeader('Content-Encoding', enc);
            res.setHeader('Vary', 'Accept-Encoding');
            res.setHeader('ETag', `W/"${st.size}-${Math.floor(st.mtimeMs)}-${enc}"`);
            setHeaders(res, file);
            if (req.fresh) return res.status(304).end();
            res.setHeader('Content-Length', body.length);
            res.end(body);
        } catch (e) { next(); }
    };
};
