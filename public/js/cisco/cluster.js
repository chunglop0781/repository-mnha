/* New Cluster / Move Object / Back và sửa PDU. Cluster lưu trong annots của file .net (nên có Undo và được lưu). */
(function () {
    'use strict';
    var U = window.CiscoUI, S = window.CiscoSim;
    if (!U || !S) return;
    var $ = function (id) { return document.getElementById(id); }, cur = '';
    var el = function (tag, attrs) { var n = U.el(tag, attrs); n.append.apply(n, [].slice.call(arguments, 2).filter(function (x) { return x != null; })); return n; };
    var N = function () { return U.getNet(); };
    var data = function () { var a = N().annots; a.clusters = a.clusters || []; a.member = a.member || {}; return a; };
    var find = function (id) { return data().clusters.filter(function (c) { return c.id === id; })[0]; };

    // vị trí hiển thị của thiết bị ở mức đang xem: chính nó, cụm chứa nó, hoặc null (nằm ngoài mức này)
    function rep(devId) {
        var lv = data().member[devId] || '';
        if (lv === cur) return N().devs[devId];
        for (var c = find(lv), i = 0; c && i < 50; c = find(c.parent), i++) if (c.parent === cur) return c;
        return null;
    }
    function sync() {
        var a = data();
        if (cur && !find(cur)) cur = '';
        Object.keys(N().devs).forEach(function (id) { if (a.member[id] === undefined || (a.member[id] && !find(a.member[id]))) a.member[id] = cur; });
    }
    function go(id) { cur = id; $('ptPanel').hidden = true; U.draw(); U.status(cur ? 'Đang ở trong ' + find(cur).name + '. Bấm Back để ra ngoài.' : 'Đang ở mức Root.'); }

    function modal(title, nodes, ok, okLabel) {
        var old = document.querySelector('.pt-modal'); if (old) old.remove();
        var m = el('div', { className: 'pt-modal' }), box = el('div', { className: 'pt-modal-box' }), body = el('div', { className: 'pt-modal-body' }), msg = el('p', { className: 'pt-msg' });
        nodes.forEach(function (n) { body.append(n); });
        if (ok) body.append(msg, el('button', { type: 'button', className: 'pt-pbtn pt-ok', onclick: function () { var err = ok(); if (err) msg.textContent = err; else m.remove(); } }, okLabel || 'OK'));
        box.append(el('div', { className: 'pt-modal-h' }, title), el('button', { className: 'pt-modal-x', type: 'button', onclick: function () { m.remove(); } }, '✕'), body);
        m.append(box); $('ptApp').append(m);
    }
    // mọi đối tượng (thiết bị + cụm) đang hiện ở mức này
    function objects() {
        var a = data();
        return Object.keys(N().devs).filter(function (id) { return (a.member[id] || '') === cur; }).map(function (id) { return { id: id, name: N().devs[id].name }; })
            .concat(a.clusters.filter(function (c) { return c.parent === cur; }).map(function (c) { return { id: c.id, name: c.name, cluster: c }; }));
    }
    function put(o, target) { if (o.cluster) o.cluster.parent = target; else data().member[o.id] = target; }

    function newCluster() {
        sync();
        var list = objects(); if (!list.length) return U.status('Chưa có gì để gom thành cụm.');
        var checks = list.map(function (o) { var i = el('input', { type: 'checkbox' }); i.checked = U.getSel() === o.id; var l = el('label', { className: 'pt-row' }); l.append(i, el('span', null, o.name)); return { o: o, i: i, l: l }; });
        var n = 0; while (data().clusters.some(function (c) { return c.name === 'Cluster' + n; })) n++;
        var name = el('input', { className: 'pt-input', value: 'Cluster' + n });
        modal('New Cluster', [name].concat(checks.map(function (c) { return c.l; })), function () {
            var picked = checks.filter(function (c) { return c.i.checked; }).map(function (c) { return c.o; });
            if (!picked.length) return 'Chọn ít nhất một đối tượng.';
            var pos = picked.map(function (o) { return o.cluster || N().devs[o.id]; }), avg = function (k) { return Math.round(pos.reduce(function (s, p) { return s + p[k]; }, 0) / pos.length); };
            var c = { id: 'c' + Date.now().toString(36), name: name.value.trim() || 'Cluster' + n, parent: cur, x: avg('x'), y: avg('y') };
            data().clusters.push(c); picked.forEach(function (o) { put(o, c.id); });
            U.touch(); U.draw(); U.status('Đã tạo ' + c.name + '. Bấm vào cụm để vào trong.');
        }, 'Tạo cụm');
    }

    function moveObject() {
        sync();
        var all = objects(); if (!all.length) return U.status('Không có đối tượng nào để chuyển.');
        var obj = el('select', { className: 'pt-select' }), dst = el('select', { className: 'pt-select' });
        all.forEach(function (o) { obj.add(new Option(o.name, o.id)); });
        if (all.some(function (o) { return o.id === U.getSel(); })) obj.value = U.getSel();
        var inside = function (id, root) { for (var c = find(id), i = 0; c && i < 50; c = find(c.parent), i++) if (c.id === root) return true; return false; };
        var fill = function () {
            dst.textContent = '';
            [{ id: '', name: 'Root' }].concat(data().clusters).forEach(function (c) { if (c.id !== cur && !inside(c.id, obj.value)) dst.add(new Option(c.name, c.id)); });
        };
        obj.onchange = fill; fill();
        modal('Move Object', [el('label', null, 'Đối tượng ', obj), el('label', null, 'Chuyển tới ', dst)], function () {
            if (!dst.options.length) return 'Chưa có nơi nào để chuyển tới. Hãy tạo cụm trước.';
            put(all.filter(function (o) { return o.id === obj.value; })[0], dst.value); U.touch(); U.draw(); U.status('Đã chuyển đối tượng.');
        }, 'Chuyển');
    }

    function clickCluster(c) {
        var t = U.getTool();
        if (t === 'del') {      // xoá cụm = giải tán, giữ lại thiết bị
            var a = data(); Object.keys(a.member).forEach(function (id) { if (a.member[id] === c.id) a.member[id] = c.parent; });
            a.clusters.forEach(function (x) { if (x.parent === c.id) x.parent = c.parent; });
            a.clusters = a.clusters.filter(function (x) { return x.id !== c.id; }); U.touch(); U.draw(); return U.status('Đã giải tán ' + c.name + ' (thiết bị vẫn còn).');
        }
        if (t === 'wire' || t === 'ping' || t === 'complex' || t === 'inspect') {      // chọn thiết bị nằm trong cụm
            var rows = Object.keys(N().devs).filter(function (id) { return rep(id) === c; }).map(function (id) {
                return el('button', { type: 'button', className: 'pt-port-btn', onclick: function () { document.querySelector('.pt-modal').remove(); U.clickDev(N().devs[id]); } }, N().devs[id].name);
            });
            return modal('Thiết bị trong ' + c.name, rows);
        }
        go(c.id);
    }
    function drawClusters(canvas) {
        Array.prototype.slice.call(canvas.querySelectorAll('.pt-cluster')).forEach(function (n) { n.remove(); });
        canvas.classList.toggle('in-cluster', !!cur); $('ptWBack').disabled = !cur;
        document.querySelector('.pt-root').textContent = cur ? find(cur).name : 'Root';
        data().clusters.filter(function (c) { return c.parent === cur; }).forEach(function (c) {
            var n = el('div', { className: 'pt-dev pt-cluster' }); n.style.left = c.x + 'px'; n.style.top = c.y + 'px';
            n.append(el('img', { src: '/img/cisco/cloud.svg', alt: 'cluster', draggable: false }), el('span', { className: 'pt-dev-lbl' }, c.name));
            n.onpointerdown = function (e) {
                e.preventDefault(); var x = e.clientX, y = e.clientY, ox = c.x, oy = c.y, moved = false, z = U.getZoom();
                var mv = function (m) { if (!moved && Math.abs(m.clientX - x) + Math.abs(m.clientY - y) < 4) return; moved = true; c.x = Math.max(50, Math.round(ox + (m.clientX - x) / z)); c.y = Math.max(40, Math.round(oy + (m.clientY - y) / z)); U.draw(); };
                var up = function () { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); if (moved) U.touch(); else clickCluster(c); };
                document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
            };
            n.onclick = function (e) { e.stopPropagation(); };
            canvas.appendChild(n);
        });
    }

    // ---------- sửa PDU ----------
    function firePdu(row) {
        var a = N().devs[row.srcId], b = N().devs[row.dstId];
        if (!a || !b) return U.status('Thiết bị của PDU này đã bị xoá.');
        var ips = N().l3ifs(b).filter(function (i) { return i.ip; }).map(function (i) { return i.ip; });
        var ip = ips.indexOf(row.dstIp) >= 0 ? row.dstIp : ips[0], start = N().events.length, t0 = performance.now();
        var r = ip ? N().echo(a, ip, { queue: true, ttl: row.ttl }) : { ok: false, err: 'noip' };
        row.src = a.name; row.dst = b.name; row.ok = r.ok; row.err = r.err; row.sec = ((performance.now() - t0) / 1000).toFixed(3);
        U.renderPdu(); U.draw(); U.play(start);
        U.status(a.name + ' → ' + b.name + ': ' + (r.ok ? 'Thành công' : 'Thất bại (' + r.err + ')'));
    }
    function editPdu(row) {
        var src = el('select', { className: 'pt-select' }), dst = el('select', { className: 'pt-select' }), ttl = el('input', { className: 'pt-input', type: 'number', min: 1, max: 255, value: row.ttl || 128 });
        Object.keys(N().devs).forEach(function (id) { var d = N().devs[id]; if (N().l3ifs(d).some(function (i) { return i.ip; })) { src.add(new Option(d.name, id)); dst.add(new Option(d.name, id)); } });
        src.value = row.srcId; dst.value = row.dstId;
        modal('Edit PDU #' + row.num, [el('label', null, 'Nguồn ', src), el('label', null, 'Đích ', dst), el('label', null, 'TTL ', ttl)], function () {
            if (!src.value || !dst.value) return 'Chọn thiết bị nguồn và đích (phải có địa chỉ IP).';
            var t = +ttl.value; if (!(t >= 1 && t <= 255 && t === Math.floor(t))) return 'TTL là số nguyên từ 1 đến 255.';
            if (row.dstId !== dst.value) row.dstIp = null;
            row.srcId = src.value; row.dstId = dst.value; row.ttl = t; firePdu(row);
        }, 'Lưu và gửi lại');
    }

    Object.assign(U, { rep: rep, sync: sync, drawClusters: drawClusters, editPdu: editPdu, firePdu: firePdu });
    $('ptWBack').onclick = function () { var c = find(cur); if (c) go(c.parent); };
    $('ptWCluster').onclick = newCluster; $('ptWMove').onclick = moveObject;
    U.draw();
})();
