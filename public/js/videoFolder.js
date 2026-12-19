// public/js/videoFolder.js — "Video nhúng (link)" của thư mục đang mở ở /code/files + "Chia sẻ riêng" (nhóm / email).
//   API: /code/videos/{list,add,update,delete,folder-acl,groups,groups/save,groups/delete}  (controllers/video.controller.js)
//   Link cho người xem: /v?u=<user_id>&d=<thư mục>[&v=<mã video>]  — mật khẩu → đăng nhập + đúng email/nhóm → xem.
(function () {
    'use strict';
    var root = document.getElementById('vdPanel'); if (!root) return;
    var dir = root.dataset.dir || '', uid = root.dataset.uid || '';
    var $ = function (id) { return document.getElementById(id); };
    var S = { videos: [], acl: null, groups: [], hasPass: false };
    var origin = location.origin;

    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function api(method, url, body) {
        var o = { method: method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
        if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
        return fetch(url, o).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (j) {
                if (!r.ok) throw new Error(j.error || ('Lỗi ' + r.status));
                return j;
            });
        });
    }
    function link(id) { return origin + '/v?u=' + encodeURIComponent(uid) + '&d=' + encodeURIComponent(dir) + (id ? '&v=' + encodeURIComponent(id) : ''); }
    function copy(text, btn) {
        var done = function () { if (btn) { var t = btn.textContent; btn.textContent = 'Đã chép ✓'; setTimeout(function () { btn.textContent = t; }, 1500); } };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { prompt('Sao chép link:', text); });
        else prompt('Sao chép link:', text);
    }
    function aclText(a) {
        if (!a) return '';
        var g = (a.groups || []).length, e = (a.emails || []).length;
        return [g ? g + ' nhóm' : '', e ? e + ' email' : ''].filter(Boolean).join(' + ');
    }
    function say(el, t, err) { el.textContent = t || ''; el.className = (el.className || '').replace(/ ?text-(red|gray)-\d+/g, '') + (err ? ' text-red-600' : ' text-gray-500'); }

    // ---------------------------------------------------------------- danh sách
    // giống file ảnh: video chỉ có link dùng được khi đã Công khai (hoặc đã đặt nhóm / email)
    function shared(v) { return v.public || !!(v.acl && aclText(v.acl)) || !!(S.acl && aclText(S.acl)); }
    function render() {
        var rows = $('vdRows'), has = S.videos.length > 0;
        var anyShared = S.videos.some(function (v) { return shared(v); });
        rows.classList.toggle('hidden', !has);
        $('vdOpen').classList.toggle('hidden', !anyShared); $('vdCopy').classList.toggle('hidden', !anyShared);
        if (has) $('vdOpen').href = link('');
        var sh = $('vdShare'); sh.textContent = S.acl ? '👥 Đang giới hạn: ' + aclText(S.acl) : '👥 Chia sẻ riêng';
        sh.className = 'px-3 py-1.5 rounded-lg bg-white border text-sm font-medium ' + (S.acl ? 'border-amber-300 text-amber-700 hover:bg-amber-50' : 'border-gray-300 hover:bg-gray-50');
        rows.innerHTML = S.videos.map(function (v, i) {
            return '<li class="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm" data-id="' + esc(v.id) + '">' +
                '<span class="text-gray-400 w-5 text-right">' + (i + 1) + '</span>' +
                '<span class="flex-1 min-w-[8rem] break-all text-gray-900">' + esc(v.title) + '</span>' +
                '<span class="text-xs rounded-full px-2 py-0.5 bg-slate-100 text-slate-600">' + esc(v.kind === 'yt' ? 'YouTube' : (v.host || 'Nhúng')) + '</span>' +
                '<button type="button" data-act="vis" title="' + (v.public ? 'Đang công khai — bấm để chuyển về riêng tư' : 'Đang riêng tư — bấm để công khai') + '" class="text-xs rounded-full px-2.5 py-0.5 border ' + (v.public ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-gray-300 bg-gray-50 text-gray-600') + '">' + (v.public ? 'Công khai' : 'Riêng tư') + '</button>' +
                (v.hasPass ? '<span class="text-xs rounded-full px-2 py-0.5 border border-amber-300 text-amber-700">🔒 mật khẩu</span>' : '') +
                (v.acl && aclText(v.acl) ? '<span class="text-xs rounded-full px-2 py-0.5 border border-amber-300 text-amber-700">👥 ' + esc(aclText(v.acl)) + '</span>' : '') +
                '<button type="button" class="text-xs text-gray-500 hover:text-gray-800" data-act="up" title="Lên"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
                '<button type="button" class="text-xs text-gray-500 hover:text-gray-800" data-act="down" title="Xuống"' + (i === S.videos.length - 1 ? ' disabled' : '') + '>▼</button>' +
                (shared(v) ? '<a class="text-xs text-emerald-700 hover:underline" target="_blank" rel="noopener" href="' + esc(link(v.id)) + '">Mở link</a>' +
                '<button type="button" class="text-xs text-emerald-700 hover:underline" data-act="copy">Sao chép link</button>' : '') +
                '<button type="button" class="text-xs text-indigo-600 hover:underline" data-act="edit">Sửa</button>' +
                '<button type="button" class="text-xs text-red-500 hover:underline" data-act="del">Xoá</button></li>';
        }).join('');
    }
    rootDelegate();
    function rootDelegate() {
        $('vdRows').addEventListener('click', function (e) {
            var b = e.target.closest('button[data-act]'); if (!b) return;
            var li = b.closest('li'), id = li.dataset.id, v = S.videos.filter(function (x) { return x.id === id; })[0]; if (!v) return;
            var act = b.dataset.act;
            if (act === 'copy') copy(link(id), b);
            else if (act === 'vis') api('POST', '/code/videos/update', { dir: dir, id: id, public: !v.public }).then(load).catch(function (er) { alert(er.message); });
            else if (act === 'edit') openEdit(v);
            else if (act === 'up' || act === 'down') api('POST', '/code/videos/update', { dir: dir, id: id, move: act }).then(load).catch(function (er) { alert(er.message); });
            else if (act === 'del') { if (confirm('Xoá video "' + v.title + '"?')) api('POST', '/code/videos/delete', { dir: dir, id: id }).then(load).catch(function (er) { alert(er.message); }); }
        });
    }
    function load() {
        return api('GET', '/code/videos/list?dir=' + encodeURIComponent(dir)).then(function (j) { S.videos = j.videos || []; S.acl = j.acl || null; S.groups = j.groups || []; S.hasPass = !!j.hasPass; render(); })
            .catch(function (e) { $('vdInfo').textContent = 'Không tải được danh sách video: ' + e.message; });
    }
    $('vdCopy').onclick = function () { copy(link(''), this); };

    // ---------------------------------------------------------------- thêm / sửa video
    var editing = null, editAcl;       // editAcl: undefined = không đổi, null = bỏ, object = đặt
    function box(show) { $('vdEditBox').classList.toggle('hidden', !show); }
    function openEdit(v) {
        editing = v || null; editAcl = undefined;
        $('vdEditTitle').textContent = v ? 'Sửa video' : 'Thêm video';
        $('vdTitleIn').value = v ? v.title : ''; $('vdLinkIn').value = ''; $('vdPwIn').value = ''; $('vdPwRemove').checked = false;
        $('vdLinkIn').placeholder = v ? 'Để trống = giữ link cũ (link được mã hoá, không hiện lại)' : 'https://www.youtube.com/watch?v=…';
        $('vdLinkHint').textContent = v ? 'Dán link mới nếu muốn đổi video.' : 'YouTube dùng trình phát riêng (che logo / link YouTube). Vimeo, Google Drive, link https khác nhúng trực tiếp; trang không cho nhúng sẽ báo lỗi ở khung phát.';
        $('vdEditExtra').classList.toggle('hidden', !v);
        $('vdEditAclNote').textContent = v && v.acl && aclText(v.acl) ? 'Đang giới hạn: ' + aclText(v.acl) : '';
        say($('vdEditMsg'), ''); box(true); $('vdTitleIn').focus();
    }
    $('vdAdd').onclick = function () { openEdit(null); };
    $('vdEditCancel').onclick = function () { box(false); };
    $('vdEditSave').onclick = function () {
        var link = $('vdLinkIn').value.trim(), btn = $('vdEditSave');
        if (!editing && !link) { say($('vdEditMsg'), 'Hãy dán link video hoặc mã nhúng.', true); return; }
        var body = { dir: dir, title: $('vdTitleIn').value };
        if (link) body.link = link;
        var url = '/code/videos/add';
        if (editing) {
            url = '/code/videos/update'; body.id = editing.id;
            if ($('vdPwIn').value) body.password = $('vdPwIn').value; else if ($('vdPwRemove').checked) body.removePassword = true;
            if (editAcl !== undefined) body.acl = editAcl;
        }
        btn.disabled = true; say($('vdEditMsg'), 'Đang lưu…');
        api('POST', url, body).then(function () { box(false); btn.disabled = false; return load(); }).catch(function (e) { btn.disabled = false; say($('vdEditMsg'), e.message, true); });
    };

    // ---------------------------------------------------------------- chia sẻ riêng (nhóm / email) — dùng cho thư mục và cho từng video
    var aclFor = null;        // { title, acl, onSave(acl|null) }
    var picked = {}, grpEdit = null;
    function aclOpen(opt) {
        aclFor = opt; picked = {}; grpEdit = null;
        (opt.acl && opt.acl.groups || []).forEach(function (g) { picked[g] = true; });
        $('vdAclEmails').value = ((opt.acl && opt.acl.emails) || []).join('\n');
        $('vdAclTitle').textContent = opt.title; say($('vdAclMsg'), ''); grpReset();
        $('vdAclBox').classList.remove('hidden');
        api('GET', '/code/videos/groups').then(function (j) { S.groups = j.groups || []; renderGroups(); }).catch(function () { renderGroups(); });
    }
    function renderGroups() {
        var el = $('vdGroups');
        if (!S.groups.length) { el.innerHTML = '<div class="px-3 py-3 text-xs text-gray-500">Chưa có nhóm nào — tạo nhóm bên dưới.</div>'; return; }
        el.innerHTML = S.groups.map(function (g) {
            return '<div class="flex items-center gap-2 px-3 py-2 text-sm" data-g="' + esc(g.id) + '"><label class="flex items-center gap-2 flex-1 min-w-0 cursor-pointer"><input type="checkbox" data-pick' + (picked[g.id] ? ' checked' : '') + '>' +
                '<span class="truncate">' + esc(g.name) + '</span><span class="text-xs text-gray-500">' + g.emails.length + ' email</span></label>' +
                '<button type="button" class="text-xs text-indigo-600 hover:underline" data-gact="edit">Sửa</button><button type="button" class="text-xs text-red-500 hover:underline" data-gact="del">Xoá</button></div>';
        }).join('');
    }
    $('vdGroups').addEventListener('click', function (e) {
        var row = e.target.closest('[data-g]'); if (!row) return;
        var id = row.dataset.g, g = S.groups.filter(function (x) { return x.id === id; })[0];
        if (e.target.matches('[data-pick]')) { if (e.target.checked) picked[id] = true; else delete picked[id]; return; }
        var a = e.target.closest('[data-gact]'); if (!a || !g) return;
        if (a.dataset.gact === 'edit') { grpEdit = g; $('vdGrpName').value = g.name; $('vdGrpEmails').value = g.emails.join('\n'); $('vdGrpHead').textContent = 'Sửa nhóm "' + g.name + '"'; $('vdGrpSave').textContent = 'Cập nhật nhóm'; $('vdGrpCancel').classList.remove('hidden'); }
        else if (confirm('Xoá nhóm "' + g.name + '"? Thư mục / video đang dùng nhóm này sẽ không còn ai xem qua nhóm đó.')) {
            api('POST', '/code/videos/groups/delete', { id: id }).then(function () { delete picked[id]; S.groups = S.groups.filter(function (x) { return x.id !== id; }); renderGroups(); load(); }).catch(function (er) { alert(er.message); });
        }
    });
    function grpReset() { grpEdit = null; $('vdGrpName').value = ''; $('vdGrpEmails').value = ''; $('vdGrpHead').textContent = 'Tạo nhóm mới'; $('vdGrpSave').textContent = 'Lưu nhóm'; $('vdGrpCancel').classList.add('hidden'); say($('vdGrpMsg'), ''); }
    $('vdGrpCancel').onclick = grpReset;
    $('vdGrpSave').onclick = function () {
        var btn = this; btn.disabled = true; say($('vdGrpMsg'), 'Đang lưu…');
        api('POST', '/code/videos/groups/save', { id: grpEdit ? grpEdit.id : undefined, name: $('vdGrpName').value, emails: $('vdGrpEmails').value })
            .then(function (j) {
                btn.disabled = false;
                var i = -1; S.groups.forEach(function (g, k) { if (g.id === j.group.id) i = k; });
                if (i >= 0) S.groups[i] = j.group; else { S.groups.push(j.group); picked[j.group.id] = true; }
                grpReset(); renderGroups(); say($('vdGrpMsg'), 'Đã lưu nhóm.');
            }).catch(function (e) { btn.disabled = false; say($('vdGrpMsg'), e.message, true); });
    };
    function aclValue() {
        return { groups: Object.keys(picked), emails: $('vdAclEmails').value.split(/[\s,;]+/).filter(Boolean) };
    }
    $('vdAclClose').onclick = function () { $('vdAclBox').classList.add('hidden'); aclFor = null; };
    $('vdAclSave').onclick = function () {
        var v = aclValue(), btn = this;
        if (!v.groups.length && !v.emails.length) { say($('vdAclMsg'), 'Chưa chọn nhóm hay email nào — bấm "Bỏ giới hạn" nếu muốn cho mọi người xem.', true); return; }
        btn.disabled = true; say($('vdAclMsg'), 'Đang lưu…');
        Promise.resolve(aclFor.onSave(v)).then(function () { btn.disabled = false; $('vdAclBox').classList.add('hidden'); aclFor = null; }).catch(function (e) { btn.disabled = false; say($('vdAclMsg'), e.message, true); });
    };
    $('vdAclClear').onclick = function () {
        if (!confirm('Bỏ giới hạn? Ai có link (và mật khẩu nếu có) đều xem được.')) return;
        Promise.resolve(aclFor.onSave(null)).then(function () { $('vdAclBox').classList.add('hidden'); aclFor = null; }).catch(function (e) { say($('vdAclMsg'), e.message, true); });
    };

    $('vdShare').onclick = function () {
        aclOpen({
            title: '👥 Chia sẻ riêng cả thư mục' + (dir ? ' "' + dir + '"' : ''), acl: S.acl,
            onSave: function (v) { return (v ? api('POST', '/code/videos/folder-acl', { dir: dir, acl: v }) : api('POST', '/code/videos/folder-acl', { dir: dir, clear: true })).then(load); }
        });
    };
    $('vdEditAcl').onclick = function () {
        if (!editing) return;
        aclOpen({
            title: '👥 Giới hạn xem riêng video "' + editing.title + '"', acl: editAcl !== undefined ? editAcl : editing.acl,
            onSave: function (v) { editAcl = v; $('vdEditAclNote').textContent = v ? 'Sẽ giới hạn: ' + aclText(v) + ' (bấm Lưu)' : 'Sẽ bỏ giới hạn (bấm Lưu)'; }
        });
    };
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        if (!$('vdAclBox').classList.contains('hidden')) $('vdAclClose').click(); else if (!$('vdEditBox').classList.contains('hidden')) box(false);
    });

    load();
})();
