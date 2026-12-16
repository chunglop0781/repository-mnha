// public/js/bigSave.js — lưu file chữ lớn theo từng phần 3MB (PUT save/part rồi POST save/finish)
window.MnhaBigSave = function (lang, dir, file, data) {
    'use strict';
    var CHUNK = 3 * 1024 * 1024, blob = data instanceof Blob ? data : new Blob([data]);
    var id = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    var n = Math.max(1, Math.ceil(blob.size / CHUNK)), done = [];
    var q = 'dir=' + encodeURIComponent(dir) + '&file=' + encodeURIComponent(file) + '&uploadId=' + id + '&n=' + n;
    function read(r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Lỗi ' + r.status); return j; }); }
    function next(i) {
        if (i >= n) return fetch('/code/' + lang + '/save/finish', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ dir: dir, file: file, uploadId: id, parts: done }) }).then(read);
        return fetch('/code/' + lang + '/save/part?' + q + '&i=' + i, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' }, body: blob.slice(i * CHUNK, (i + 1) * CHUNK) })
            .then(read).then(function (j) { done.push({ i: i, sha: j.sha, size: j.size, receipt: j.receipt }); return next(i + 1); });
    }
    return next(0);
};
