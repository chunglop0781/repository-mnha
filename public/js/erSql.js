// public/js/erSql.js — Logic quản lý file & trình vẽ sơ đồ ER SQL
(function () {
    const app = document.getElementById('erSqlApp');
    if (!app) return;

    const currentDir = app.dataset.dir || '';
    const API = '/code/er-sql';
    const onlineUrl = app.dataset.online || '';        // trang xem trên mạng: chỉ xem
    const readOnly = !!onlineUrl;

    // DOM elements
    const toastEl = document.getElementById('erToast');
    const fileManager = document.getElementById('erFileManager');
    const editorSection = document.getElementById('erEditorSection');
    const btnToggleView = document.getElementById('btnToggleView');
    const fileNameInput = document.getElementById('erFileName');
    const tablesLayer = document.getElementById('erTablesLayer');
    const svgLayer = document.getElementById('erSvgLayer');
    const sidebarTables = document.getElementById('erSidebarTables');
    const sidebarRels = document.getElementById('erSidebarRels');
    const inspector = document.getElementById('erInspector');
    const inspTableName = document.getElementById('inspTableName');
    const inspCols = document.getElementById('inspCols');

    // Modals
    const ddlModal = document.getElementById('erDdlModal');
    const ddlModalTitle = document.getElementById('erDdlModalTitle');
    const ddlText = document.getElementById('erDdlText');
    const btnDdlApply = document.getElementById('btnDdlApply');
    const relModal = document.getElementById('erRelModal');
    const relFromTable = document.getElementById('relFromTable');
    const relFromCol = document.getElementById('relFromCol');
    const relToTable = document.getElementById('relToTable');
    const relToCol = document.getElementById('relToCol');
    const relType = document.getElementById('relType');

    // State
    let state = { tables: [], relations: [] };
    let selectedTableId = null;
    let inEditor = false;
    // file .sql đang mở có câu lệnh mà sơ đồ không giữ được (INSERT, VIEW…) → hỏi trước khi ghi đè
    let lossyFile = '';

    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

    function uid(prefix) {
        return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    }

    function showToast(msg, type = 'info') {
        toastEl.textContent = msg;
        toastEl.className = 'mt-4 rounded-xl px-4 py-2.5 text-sm font-medium ' + (
            type === 'error' ? 'bg-red-50 text-red-700 border border-red-200'
            : type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
        );
        clearTimeout(showToast._t);
        showToast._t = setTimeout(() => toastEl.classList.add('hidden'), 3500);
    }

    async function postJson(url, body) {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(body || {})
        });
        const data = await res.json().catch(() => ({ ok: false, error: 'Phản hồi không hợp lệ' }));
        if (!res.ok || !data.ok) throw new Error(data.error || 'Thao tác thất bại');
        return data;
    }

    function setMode(editor) {
        inEditor = !!editor;
        fileManager.classList.toggle('hidden', inEditor);
        editorSection.classList.toggle('hidden', !inEditor);
        btnToggleView.textContent = inEditor ? 'Về Danh sách file' : 'Chuyển sang Trình vẽ';
        if (inEditor) { render(); requestAnimationFrame(() => requestAnimationFrame(viewer.fit)); }
    }

    btnToggleView.addEventListener('click', () => setMode(!inEditor));
    document.getElementById('btnBackToFiles').addEventListener('click', () => {
        window.location.href = currentDir ? `${API}?dir=${encodeURIComponent(currentDir)}` : API;
    });

    // ========== QUẢN LÝ FILE & THƯ MỤC ==========
    const btnCopyFolderLink = document.getElementById('btnCopyFolderLink');
    if (btnCopyFolderLink) btnCopyFolderLink.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(document.getElementById('ghFolderLink').href); showToast('Đã sao chép link thư mục', 'ok'); }
        catch (_) { showToast('Không sao chép được, hãy copy trên link', 'error'); }
    });

    const searchInput = document.getElementById('erSearch');
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            const q = searchInput.value.trim().toLowerCase();
            document.querySelectorAll('.er-list-row').forEach((row) => {
                const name = (row.dataset.name || '').toLowerCase();
                row.style.display = !q || name.includes(q) ? '' : 'none';
            });
        });
    }

    document.getElementById('btnNewFolder').addEventListener('click', async () => {
        const name = prompt('Nhập tên thư mục mới:');
        if (!name || !name.trim()) return;
        try {
            await postJson(`${API}/folder`, { dir: currentDir, name: name.trim() });
            window.location.reload();
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    const btnRenFolder = document.getElementById('btnRenFolder');
    if (btnRenFolder) {
        btnRenFolder.addEventListener('click', async () => {
            const curName = currentDir.split('/').pop();
            const name = prompt('Tên mới cho thư mục:', curName);
            if (!name || !name.trim() || name.trim() === curName) return;
            try {
                const r = await postJson(`${API}/folder/rename`, { dir: currentDir, name: name.trim() });
                window.location.href = `${API}?dir=${encodeURIComponent(r.dir)}`;
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    }

    const btnDelFolder = document.getElementById('btnDelFolder');
    if (btnDelFolder) {
        btnDelFolder.addEventListener('click', async () => {
            if (!confirm(`Xoá thư mục "${currentDir}" và toàn bộ sơ đồ bên trong?`)) return;
            try {
                const r = await postJson(`${API}/folder/delete`, { dir: currentDir });
                window.location.href = r.parent ? `${API}?dir=${encodeURIComponent(r.parent)}` : API;
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    }

    document.querySelectorAll('[data-ren-folder]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const rel = btn.dataset.renFolder;
            const cur = rel.split('/').pop();
            const name = prompt('Tên mới cho thư mục:', cur);
            if (!name || !name.trim() || name.trim() === cur) return;
            try {
                await postJson(`${API}/folder/rename`, { dir: rel, name: name.trim() });
                window.location.reload();
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    });

    document.querySelectorAll('[data-del-folder]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const rel = btn.dataset.delFolder;
            if (!confirm(`Xoá thư mục "${rel}"?`)) return;
            try {
                await postJson(`${API}/folder/delete`, { dir: rel });
                window.location.reload();
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    });

    document.querySelectorAll('[data-ren-file]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const file = btn.dataset.renFile;
            const name = prompt('Tên mới cho sơ đồ (.ersql.json hoặc .sql):', file);
            if (!name || !name.trim() || name.trim() === file) return;
            try {
                await postJson(`${API}/rename`, { dir: currentDir, file, name: name.trim() });
                window.location.reload();
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    });

    document.querySelectorAll('[data-del-file]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const file = btn.dataset.delFile;
            if (!confirm(`Xoá file sơ đồ "${file}"?`)) return;
            try {
                await postJson(`${API}/delete`, { dir: currentDir, file });
                window.location.reload();
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    });

    function openContent(file, content) {
        fileNameInput.value = file;
        let note = '';
        lossyFile = '';
        if (file.toLowerCase().endsWith('.sql')) {
            state = parseSqlDdl(content);
            note = skippedNote(state);
            if (state.ignored || state.missing.length) lossyFile = file;
        } else {
            const parsed = JSON.parse(content || '{}');
            state = {
                quote: parsed.quote,
                chen: parsed.chen,
                relNames: parsed.relNames,
                tables: Array.isArray(parsed.tables) ? parsed.tables : [],
                relations: Array.isArray(parsed.relations) ? parsed.relations : []
            };
        }
        selectedTableId = state.tables[0] ? state.tables[0].id : null;
        setMode(true);
        showToast(`Đã mở ${file}${note}`, 'ok');
    }

    // ========== XEM SƠ ĐỒ TỪ LINK TRÊN MẠNG (GitHub / GitLab) ==========
    async function openOnline(url) {
        try {
            showToast('Đang tải từ link…');
            const res = await fetch(`${API}/online?url=${encodeURIComponent(url)}`, { headers: { Accept: 'application/json' } });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) throw new Error(data.error || 'Không tải được link');
            openContent(data.file, data.content);
        } catch (err) {
            showToast(err.message, 'error');
        }
    }
    const btnCopyShare = document.getElementById('btnCopyShare');
    if (btnCopyShare) btnCopyShare.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(window.location.href); showToast('Đã sao chép link', 'ok'); }
        catch (_) { showToast('Không sao chép được, hãy copy trên thanh địa chỉ', 'error'); }
    });

    document.querySelectorAll('[data-open-file]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const file = btn.dataset.openFile;
            try {
                const res = await fetch(`${API}/load?dir=${encodeURIComponent(currentDir)}&file=${encodeURIComponent(file)}`, {
                    headers: { Accept: 'application/json' }
                });
                const data = await res.json();
                if (!res.ok || !data.ok) throw new Error(data.error || 'Không mở được file');
                openContent(data.file, data.content);
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    });

    document.getElementById('btnNewDiagram').addEventListener('click', () => {
        fileNameInput.value = 'so-do-moi.ersql.json';
        lossyFile = '';
        state = { tables: [], relations: [] };
        selectedTableId = null;
        setMode(true);
    });

    document.getElementById('inputUploadSql').addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        const lower = f.name.toLowerCase();
        if (!lower.endsWith('.sql') && !lower.endsWith('.ersql.json')) {
            showToast('Chỉ được tải lên file sơ đồ SQL (.sql hoặc .ersql.json)', 'error');
            e.target.value = '';
            return;
        }
        try {
            const text = await f.text();
            await postJson(`${API}/save`, { dir: currentDir, file: f.name, content: text });
            window.location.reload();
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    // ========== LƯU SƠ ĐỒ ==========
    document.getElementById('btnSaveDiagram').addEventListener('click', async () => {
        let name = (fileNameInput.value || '').trim();
        if (!name) {
            name = prompt('Nhập tên file sơ đồ:', 'so-do-er.ersql.json');
            if (!name || !name.trim()) return;
            fileNameInput.value = name.trim();
        }
        const isSql = name.toLowerCase().endsWith('.sql');
        if (name === lossyFile && !confirm(`"${name}" có nội dung mà sơ đồ không giữ được (INSERT, VIEW, chú thích…). Ghi đè sẽ mất phần đó. Vẫn lưu?`)) return;
        if (isSql && state.tables.some((t) => t.weak || t.columns.some((c) => c.mv))
            && !confirm('File .sql không lưu được "Thực thể yếu" và "Đa trị". Muốn giữ các hình viền đôi hãy lưu dạng .ersql.json. Vẫn lưu .sql?')) return;
        const content = isSql ? generateSqlDdl() : JSON.stringify(state, null, 2);
        try {
            const r = await postJson(`${API}/save`, { dir: currentDir, file: name, content });
            fileNameInput.value = r.file;
            showToast(`Đã lưu ${r.file}`, 'ok');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    // ========== SAMPLE & AUTO LAYOUT ==========
    function loadSample() {
        state = {
            tables: [
                {
                    id: 't_lop', name: 'LOP', x: 80, y: 80,
                    columns: [
                        { id: 'c_lop_1', name: 'ma_lop', type: 'VARCHAR(20)', pk: true, fk: false, uq: true },
                        { id: 'c_lop_2', name: 'ten_lop', type: 'NVARCHAR(100)', pk: false, fk: false, uq: false },
                        { id: 'c_lop_3', name: 'khoa', type: 'NVARCHAR(100)', pk: false, fk: false, uq: false }
                    ]
                },
                {
                    id: 't_sv', name: 'SINH_VIEN', x: 420, y: 80,
                    columns: [
                        { id: 'c_sv_1', name: 'ma_sv', type: 'VARCHAR(20)', pk: true, fk: false, uq: true },
                        { id: 'c_sv_2', name: 'ho_ten', type: 'NVARCHAR(120)', pk: false, fk: false, uq: false },
                        { id: 'c_sv_3', name: 'ngay_sinh', type: 'DATE', pk: false, fk: false, uq: false },
                        { id: 'c_sv_4', name: 'ma_lop', type: 'VARCHAR(20)', pk: false, fk: true, uq: false }
                    ]
                },
                {
                    id: 't_mh', name: 'MON_HOC', x: 80, y: 340,
                    columns: [
                        { id: 'c_mh_1', name: 'ma_mh', type: 'VARCHAR(20)', pk: true, fk: false, uq: true },
                        { id: 'c_mh_2', name: 'ten_mh', type: 'NVARCHAR(120)', pk: false, fk: false, uq: false },
                        { id: 'c_mh_3', name: 'so_tin_chi', type: 'INT', pk: false, fk: false, uq: false }
                    ]
                },
                {
                    id: 't_diem', name: 'DIEM', x: 420, y: 340,
                    columns: [
                        { id: 'c_d_1', name: 'ma_sv', type: 'VARCHAR(20)', pk: true, fk: true, uq: false },
                        { id: 'c_d_2', name: 'ma_mh', type: 'VARCHAR(20)', pk: true, fk: true, uq: false },
                        { id: 'c_d_3', name: 'diem_so', type: 'FLOAT', pk: false, fk: false, uq: false }
                    ]
                }
            ],
            relations: [
                { id: 'r_1', fromTable: 't_lop', fromCol: 'ma_lop', toTable: 't_sv', toCol: 'ma_lop', type: '1:N' },
                { id: 'r_2', fromTable: 't_sv', fromCol: 'ma_sv', toTable: 't_diem', toCol: 'ma_sv', type: '1:N' },
                { id: 'r_3', fromTable: 't_mh', fromCol: 'ma_mh', toTable: 't_diem', toCol: 'ma_mh', type: '1:N' }
            ]
        };
        selectedTableId = state.tables[0].id;
        render();
        showToast('Đã nạp sơ đồ mẫu Quản lý sinh viên', 'ok');
    }

    document.getElementById('btnLoadSample').addEventListener('click', loadSample);

    // mẫu minh hoạ đủ 1-1, 1-N, M-N, thực thể yếu, thuộc tính đa trị
    const COMPANY_SQL = `
        CREATE TABLE PhongBan (MaPhong CHAR(5) PRIMARY KEY, TenPhong NVARCHAR(50), TruongPhong CHAR(5) UNIQUE REFERENCES NhanVien(MaNV));
        CREATE TABLE DuAn (MaDuAn CHAR(5) PRIMARY KEY, TenDuAn NVARCHAR(80), DiaDiem NVARCHAR(80), MaPhong CHAR(5) REFERENCES PhongBan(MaPhong));
        CREATE TABLE NhanVien (MaNV CHAR(5) PRIMARY KEY, TenNV NVARCHAR(80), Luong INT, DiaChi NVARCHAR(100), SoThich NVARCHAR(100), MaPhong CHAR(5) REFERENCES PhongBan(MaPhong));
        CREATE TABLE ThanNhan (MaNV CHAR(5) REFERENCES NhanVien(MaNV), Ten NVARCHAR(50), GioiTinh NVARCHAR(5), NgaySinh DATE, MoiQuanHe NVARCHAR(30), PRIMARY KEY (MaNV, Ten));
        CREATE TABLE ThamGia (MaNV CHAR(5) REFERENCES NhanVien(MaNV), MaDuAn CHAR(5) REFERENCES DuAn(MaDuAn), PRIMARY KEY (MaNV, MaDuAn));`;
    function loadCompany() {
        state = parseSqlDdl(COMPANY_SQL);
        const table = (n) => state.tables.find((t) => t.name === n);
        table('ThanNhan').weak = true;
        table('NhanVien').columns.find((c) => c.name === 'SoThich').mv = true;
        state.relations.forEach((r) => { if (r.fromCol === 'MaNV' && r.toCol === 'TruongPhong') r.type = '1:1'; });
        state.relNames = {
            'r:NhanVien:PhongBan:TruongPhong': 'quản lý', 'r:PhongBan:DuAn:MaPhong': 'giám sát',
            'r:PhongBan:NhanVien:MaPhong': 'giám sát', 'r:NhanVien:ThanNhan:MaNV': 'Có', 'j:ThamGia': 'tham gia'
        };
        selectedTableId = state.tables[0].id;
        render();
        requestAnimationFrame(() => requestAnimationFrame(viewer.fit));
        showToast('Đã nạp mẫu Công ty', 'ok');
    }
    document.getElementById('btnLoadCompany').addEventListener('click', loadCompany);

    function autoLayout() {
        if (viewer.view.mode === 'chen') delete state.chen;
        else ErSqlDdl.layout(state);
        render();
        viewer.fit();
    }
    document.getElementById('btnAutoLayout').addEventListener('click', autoLayout);

    // ========== THÊM BẢNG & CHỈNH SỬA ==========
    document.getElementById('btnAddTable').addEventListener('click', () => {
        const name = prompt('Tên bảng mới:', `BANG_${state.tables.length + 1}`);
        if (!name || !name.trim()) return;
        const t = {
            id: uid('t'),
            name: name.trim(),
            x: 80 + (state.tables.length % 4) * 280,
            y: 80 + Math.floor(state.tables.length / 4) * 220,
            columns: [
                { id: uid('c'), name: 'id', type: 'INT', pk: true, fk: false, uq: true }
            ]
        };
        state.tables.push(t);
        selectedTableId = t.id;
        render();
    });

    document.getElementById('btnDeleteTable').addEventListener('click', () => {
        if (!selectedTableId) return;
        state.tables = state.tables.filter((t) => t.id !== selectedTableId);
        state.relations = state.relations.filter((r) => r.fromTable !== selectedTableId && r.toTable !== selectedTableId);
        selectedTableId = state.tables[0] ? state.tables[0].id : null;
        render();
    });

    inspTableName.addEventListener('input', () => {
        const t = state.tables.find((x) => x.id === selectedTableId);
        if (!t) return;
        t.name = inspTableName.value;
        renderCanvasAndSidebarLists();
    });

    document.getElementById('inspWeak').addEventListener('change', (e) => {
        const t = state.tables.find((x) => x.id === selectedTableId);
        if (!t) return;
        t.weak = e.target.checked;
        renderCanvasAndSidebarLists();
    });

    document.getElementById('btnAddCol').addEventListener('click', () => {
        const t = state.tables.find((x) => x.id === selectedTableId);
        if (!t) return;
        t.columns.push({ id: uid('c'), name: `col_${t.columns.length + 1}`, type: 'VARCHAR(100)', pk: false, fk: false, uq: false });
        render();
    });

    // ========== MODAL QUAN HỆ ==========
    function fillColSelect(sel, tableId) {
        sel.innerHTML = '';
        const t = state.tables.find((x) => x.id === tableId);
        if (!t) return;
        t.columns.forEach((c) => {
            const opt = document.createElement('option');
            opt.value = c.name;
            opt.textContent = c.name;
            sel.appendChild(opt);
        });
    }

    document.getElementById('btnAddRel').addEventListener('click', () => {
        if (state.tables.length < 2) {
            showToast('Cần ít nhất 2 bảng để tạo quan hệ', 'error');
            return;
        }
        [relFromTable, relToTable].forEach((sel, idx) => {
            sel.innerHTML = '';
            state.tables.forEach((t, ti) => {
                const opt = document.createElement('option');
                opt.value = t.id;
                opt.textContent = t.name;
                if (idx === 1 && ti === 1) opt.selected = true;
                sel.appendChild(opt);
            });
        });
        fillColSelect(relFromCol, relFromTable.value);
        fillColSelect(relToCol, relToTable.value);
        relModal.classList.remove('hidden');
    });

    relFromTable.addEventListener('change', () => fillColSelect(relFromCol, relFromTable.value));
    relToTable.addEventListener('change', () => fillColSelect(relToCol, relToTable.value));
    document.getElementById('btnCloseRelModal').addEventListener('click', () => relModal.classList.add('hidden'));
    document.getElementById('btnCancelRel').addEventListener('click', () => relModal.classList.add('hidden'));
    document.getElementById('btnConfirmRel').addEventListener('click', () => {
        state.relations.push({
            id: uid('r'),
            fromTable: relFromTable.value,
            fromCol: relFromCol.value,
            toTable: relToTable.value,
            toCol: relToCol.value,
            type: relType.value || '1:N'
        });
        relModal.classList.add('hidden');
        render();
    });

    // ========== NHẬP / XUẤT SQL DDL ==========
    const generateSqlDdl = () => ErSqlDdl.generate(state);
    const parseSqlDdl = (sql) => ErSqlDdl.parse(sql);
    const skippedNote = (p) => (p.missing.length ? `. Thiếu bảng được tham chiếu: ${[...new Set(p.missing)].join(', ')}` : '')
        + (p.ignored ? `. Bỏ qua ${p.ignored} câu lệnh không phải cấu trúc bảng` : '');

    document.getElementById('btnImportDdl').addEventListener('click', () => {
        ddlModalTitle.textContent = 'Nhập SQL DDL (CREATE TABLE ...)';
        ddlText.value = '';
        btnDdlApply.classList.remove('hidden');
        ddlModal.classList.remove('hidden');
    });

    document.getElementById('btnExportDdl').addEventListener('click', () => {
        ddlModalTitle.textContent = 'Xuất SQL DDL';
        ddlText.value = generateSqlDdl();
        btnDdlApply.classList.add('hidden');
        ddlModal.classList.remove('hidden');
    });

    document.getElementById('btnCloseDdlModal').addEventListener('click', () => ddlModal.classList.add('hidden'));
    document.getElementById('btnDdlCopy').addEventListener('click', async () => {
        await navigator.clipboard.writeText(ddlText.value);
        showToast('Đã sao chép SQL', 'ok');
    });
    document.getElementById('btnDdlDownload').addEventListener('click', () => {
        const base = (fileNameInput.value || 'so-do-er').replace(/\.(ersql\.json|sql)$/i, '');
        downloadText(`${base}.sql`, ddlText.value, 'text/sql');
    });
    btnDdlApply.addEventListener('click', () => {
        const parsed = parseSqlDdl(ddlText.value);
        if (!parsed.tables.length) {
            showToast('Không tìm thấy câu lệnh CREATE TABLE hợp lệ', 'error');
            return;
        }
        state = parsed;
        selectedTableId = state.tables[0].id;
        ddlModal.classList.add('hidden');
        render();
        showToast(`Đã tạo sơ đồ gồm ${state.tables.length} bảng và ${state.relations.length} quan hệ${skippedNote(parsed)}`, 'ok');
    });

    function downloadText(filename, text, mime) {
        const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }

    document.getElementById('btnDownloadJson').addEventListener('click', () => {
        const name = (fileNameInput.value || 'so-do-er.ersql.json').endsWith('.ersql.json')
            ? (fileNameInput.value || 'so-do-er.ersql.json')
            : `${fileNameInput.value}.ersql.json`;
        downloadText(name, JSON.stringify(state, null, 2), 'application/json');
    });

    // ========== RENDER ==========
    // Đường nối vuông góc đi trong khe giữa các bảng; hai đầu dùng ký hiệu chân chim (crow's foot)
    function renderRelations() {
        svgLayer.innerHTML = '';
        const ns = 'http://www.w3.org/2000/svg';
        const boxes = new Map(state.tables.map((t) => {
            const el = document.getElementById(`card_${t.id}`);
            return [t.id, { t, el, x: t.x, y: t.y, w: el ? el.offsetWidth : 240, h: el ? el.offsetHeight : 100 }];
        }));
        const all = [...boxes.values()];
        const rowY = (b, col) => {
            const i = b.t.columns.findIndex((c) => c.name === col);
            const row = b.el && i >= 0 ? b.el.querySelectorAll('.er-col-row')[i] : null;
            return b.y + (row ? row.offsetTop + row.offsetHeight / 2 : b.h / 2);
        };
        const hClear = (y, x1, x2) => !all.some((b) => y > b.y - 6 && y < b.y + b.h + 6 && Math.max(x1, x2) > b.x + 1 && Math.min(x1, x2) < b.x + b.w - 1);
        const vClear = (x, y1, y2) => !all.some((b) => x > b.x - 6 && x < b.x + b.w + 6 && Math.max(y1, y2) > b.y && Math.min(y1, y2) < b.y + b.h);
        // các đoạn dọc đã dùng, để hai đường không đè lên nhau
        const used = [];
        const channel = (x, dir, y1, y2) => {
            const taken = (v) => used.some((u) => Math.abs(u.x - v) < 9 && Math.max(y1, y2) > u.lo && Math.min(y1, y2) < u.hi);
            let v = x;
            for (let k = 0; k < 8 && (taken(v) || !vClear(v, y1, y2)); k++) v += dir * 10;
            used.push({ x: v, lo: Math.min(y1, y2), hi: Math.max(y1, y2) });
            return v;
        };
        const add = (tag, attrs) => {
            const node = document.createElementNS(ns, tag);
            Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
            svgLayer.appendChild(node);
            return node;
        };
        // đầu "một": hai vạch; đầu "nhiều": chân chim. d = hướng đi ra khỏi bảng
        const marker = (x, y, d, many) => add('path', {
            class: 'er-rel-mark',
            d: many ? `M ${x} ${y - 7} L ${x + 12 * d} ${y} L ${x} ${y + 7}`
                : `M ${x + 7 * d} ${y - 6} v 12 M ${x + 12 * d} ${y - 6} v 12`
        });

        state.relations.forEach((r) => {
            const a = boxes.get(r.fromTable);
            const b = boxes.get(r.toTable);
            if (!a || !b) return;
            const y1 = rowY(a, r.fromCol);
            const y2 = rowY(b, r.toCol);
            let d1 = 1;
            let d2 = -1;
            if (a !== b && b.x + b.w + 30 < a.x) { d1 = -1; d2 = 1; }
            else if (a === b || b.x < a.x + a.w + 30) { d2 = 1; }
            const x1 = d1 > 0 ? a.x + a.w : a.x;
            const x2 = d2 > 0 ? b.x + b.w : b.x;
            const s1 = x1 + 24 * d1;
            const s2 = x2 + 24 * d2;
            let pts;
            if (d1 === d2) {
                const c = channel(d1 > 0 ? Math.max(s1, s2) : Math.min(s1, s2), d1, y1, y2);
                pts = [[x1, y1], [c, y1], [c, y2], [x2, y2]];
            } else if (hClear(y1, x1, s2)) {
                const c = channel(s2, d2, y1, y2);
                pts = [[x1, y1], [c, y1], [c, y2], [x2, y2]];
            } else if (hClear(y2, s1, x2)) {
                const c = channel(s1, d1, y1, y2);
                pts = [[x1, y1], [c, y1], [c, y2], [x2, y2]];
            } else {
                // hai hàng đều bị bảng khác chắn → đi qua hành lang ngang còn trống gần nhất
                const free = all.flatMap((k) => [k.y - 18, k.y + k.h + 18]).filter((y) => y > 4 && hClear(y, s1, s2))
                    .sort((p, q) => Math.abs(p - y1) + Math.abs(p - y2) - Math.abs(q - y1) - Math.abs(q - y2));
                const yc = free.length ? free[0] : Math.max(...all.map((k) => k.y + k.h)) + 18;
                const c1 = channel(s1, d1, y1, yc);
                const c2 = channel(s2, d2, yc, y2);
                pts = [[x1, y1], [c1, y1], [c1, yc], [c2, yc], [c2, y2], [x2, y2]];
            }

            const path = add('path', { d: 'M ' + pts.map((p) => p.join(' ')).join(' L '), class: 'er-rel-path' });
            const title = document.createElementNS(ns, 'title');
            title.textContent = `${a.t.name}.${r.fromCol} → ${b.t.name}.${r.toCol} (${r.type || '1:N'})`;
            path.appendChild(title);
            path.addEventListener('click', () => {
                if (readOnly) return;
                if (confirm(`Xoá quan hệ ${title.textContent}?`)) {
                    state.relations = state.relations.filter((x) => x.id !== r.id);
                    render();
                }
            });
            marker(x1, y1, d1, r.type === 'N:M');
            marker(x2, y2, d2, r.type !== '1:1');
        });
    }

    function renderCanvasAndSidebarLists() {
        tablesLayer.innerHTML = '';
        sidebarTables.innerHTML = '';
        state.tables.forEach((t) => {
            // Sidebar item
            const li = document.createElement('li');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'w-full text-left px-2.5 py-1.5 rounded-lg font-mono text-xs ' + (
                t.id === selectedTableId ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-gray-700 hover:bg-gray-50'
            );
            btn.textContent = `${t.name} (${t.columns.length})`;
            btn.addEventListener('click', () => { selectedTableId = t.id; render(); });
            li.appendChild(btn);
            sidebarTables.appendChild(li);

            // Card on canvas
            const card = document.createElement('div');
            card.id = `card_${t.id}`;
            card.className = 'er-table-card' + (t.weak ? ' weak' : '') + (t.id === selectedTableId ? ' selected' : '');
            card.style.left = `${t.x}px`;
            card.style.top = `${t.y}px`;

            const header = document.createElement('div');
            header.className = 'er-table-header';
            header.innerHTML = `<span>${esc(t.name)}</span><span class="text-xs opacity-75">⠿</span>`;
            card.appendChild(header);

            const ul = document.createElement('ul');
            ul.className = 'er-table-cols';
            t.columns.forEach((c) => {
                const row = document.createElement('li');
                row.className = 'er-col-row';
                let badges = '';
                if (c.pk) badges += '<span class="er-badge er-badge-pk">PK</span>';
                if (c.fk) badges += '<span class="er-badge er-badge-fk">FK</span>';
                if (c.uq && !c.pk) badges += '<span class="er-badge er-badge-uq">UQ</span>';
                if (c.mv) badges += '<span class="er-badge er-badge-uq">Đa trị</span>';
                row.innerHTML = `<span class="truncate">${badges}${esc(c.name)}</span><span class="er-col-type">${esc(c.type)}</span>`;
                ul.appendChild(row);
            });
            card.appendChild(ul);

            card.addEventListener('mousedown', () => {
                if (selectedTableId !== t.id) {
                    selectedTableId = t.id;
                    renderInspector();
                    document.querySelectorAll('.er-table-card').forEach((el) => el.classList.remove('selected'));
                    card.classList.add('selected');
                }
            });

            // Drag & drop
            header.addEventListener('mousedown', (e) => {
                e.preventDefault();
                const startX = e.clientX;
                const startY = e.clientY;
                const origX = t.x;
                const origY = t.y;
                const onMove = (ev) => {
                    t.x = Math.max(10, origX + (ev.clientX - startX) / viewer.view.zoom);
                    t.y = Math.max(10, origY + (ev.clientY - startY) / viewer.view.zoom);
                    card.style.left = `${t.x}px`;
                    card.style.top = `${t.y}px`;
                    renderRelations();
                };
                const onUp = () => {
                    window.removeEventListener('mousemove', onMove);
                    window.removeEventListener('mouseup', onUp);
                    fitCanvas();
                };
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', onUp);
            });

            tablesLayer.appendChild(card);
        });

        // Sidebar relations
        sidebarRels.innerHTML = '';
        state.relations.forEach((r) => {
            const fromT = state.tables.find((t) => t.id === r.fromTable);
            const toT = state.tables.find((t) => t.id === r.toTable);
            if (!fromT || !toT) return;
            const li = document.createElement('li');
            li.className = 'flex items-center justify-between gap-2 bg-gray-50 rounded-lg px-2 py-1';
            li.innerHTML = `<span class="font-mono truncate">${esc(fromT.name)}.${esc(r.fromCol)} → ${esc(toT.name)}.${esc(r.toCol)} (${esc(r.type)})</span>`;
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'text-red-500 hover:text-red-700 font-bold';
            del.textContent = '×';
            del.addEventListener('click', () => {
                state.relations = state.relations.filter((x) => x.id !== r.id);
                render();
            });
            li.appendChild(del);
            sidebarRels.appendChild(li);
        });

        requestAnimationFrame(() => {
            if (viewer.view.mode === 'chen') return viewer.renderChen();
            fitCanvas();
            renderRelations();
        });
    }

    function fitCanvas() {
        let w = 2400, h = 1600;
        state.tables.forEach((t) => {
            const el = document.getElementById(`card_${t.id}`);
            w = Math.max(w, t.x + 340);
            h = Math.max(h, t.y + (el ? el.offsetHeight : 100) + 100);
        });
        viewer.resize(w, h);
    }

    function renderInspector() {
        const t = state.tables.find((x) => x.id === selectedTableId);
        if (!t) {
            inspector.classList.add('hidden');
            return;
        }
        inspector.classList.remove('hidden');
        inspTableName.value = t.name;
        document.getElementById('inspWeak').checked = !!t.weak;
        inspCols.innerHTML = '';
        t.columns.forEach((c) => {
            const wrap = document.createElement('div');
            wrap.className = 'p-2 rounded-lg border border-gray-200 bg-gray-50 space-y-1.5';
            wrap.innerHTML = `
                <div class="flex items-center gap-1.5">
                    <input type="text" value="${esc(c.name)}" class="col-name flex-1 min-w-0 px-2 py-1 rounded border border-gray-300 text-xs font-mono bg-white">
                    <input type="text" value="${esc(c.type)}" class="col-type w-24 px-2 py-1 rounded border border-gray-300 text-xs font-mono bg-white">
                    <button type="button" class="col-del text-red-500 hover:text-red-700 text-sm px-1">&times;</button>
                </div>
                <div class="flex items-center gap-3 text-[11px] text-gray-700">
                    <label class="inline-flex items-center gap-1"><input type="checkbox" class="col-pk" ${c.pk ? 'checked' : ''}> PK</label>
                    <label class="inline-flex items-center gap-1"><input type="checkbox" class="col-fk" ${c.fk ? 'checked' : ''}> FK</label>
                    <label class="inline-flex items-center gap-1"><input type="checkbox" class="col-uq" ${c.uq ? 'checked' : ''}> UQ</label>
                    <label class="inline-flex items-center gap-1" title="Thuộc tính đa trị: elip viền đôi ở dạng ER (Chen)"><input type="checkbox" class="col-mv" ${c.mv ? 'checked' : ''}> Đa trị</label>
                </div>
            `;
            wrap.querySelector('.col-name').addEventListener('input', (e) => {
                state.relations.forEach((r) => {
                    if (r.fromTable === t.id && r.fromCol === c.name) r.fromCol = e.target.value;
                    if (r.toTable === t.id && r.toCol === c.name) r.toCol = e.target.value;
                });
                c.name = e.target.value;
                renderCanvasAndSidebarLists();
            });
            wrap.querySelector('.col-type').addEventListener('input', (e) => { c.type = e.target.value; renderCanvasAndSidebarLists(); });
            wrap.querySelector('.col-pk').addEventListener('change', (e) => { c.pk = e.target.checked; renderCanvasAndSidebarLists(); });
            wrap.querySelector('.col-fk').addEventListener('change', (e) => { c.fk = e.target.checked; renderCanvasAndSidebarLists(); });
            wrap.querySelector('.col-uq').addEventListener('change', (e) => { c.uq = e.target.checked; renderCanvasAndSidebarLists(); });
            wrap.querySelector('.col-mv').addEventListener('change', (e) => { c.mv = e.target.checked; renderCanvasAndSidebarLists(); });
            wrap.querySelector('.col-del').addEventListener('click', () => {
                t.columns = t.columns.filter((x) => x.id !== c.id);
                state.relations = state.relations.filter((r) => !(r.fromTable === t.id && r.fromCol === c.name) && !(r.toTable === t.id && r.toCol === c.name));
                render();
            });
            inspCols.appendChild(wrap);
        });
    }

    function render() {
        renderCanvasAndSidebarLists();
        renderInspector();
    }

    const viewer = ErView({ state: () => state, render });
    if (readOnly) openOnline(onlineUrl);
})();
