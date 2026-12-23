// Giao diện kiểu RStudio chạy R thật (webR = R biên dịch sang WebAssembly) ngay trong trình duyệt
const WEBR = 'https://webr.r-wasm.org/v0.6.1/';
const P = JSON.parse(document.getElementById('rPayload').textContent);
const $ = (id) => document.getElementById(id);
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const WORK = '/tmp/work/';
const SHOWN = 200000;      // số ký tự tối đa mỗi khối trên Console
// dừng chờ lệnh / ngắt R cần SharedArrayBuffer; có nơi trang đã cô lập mà vẫn không có
const canBlock = () => window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined';
const KEPT = 600000;       // phần cuối console gửi vào lịch sử (máy chủ chỉ nhận request < 4.4MB)

const cm = CodeMirror($('rEditor'), {
  value: P.content, mode: 'r', lineNumbers: true, matchBrackets: true, autoCloseBrackets: true, indentUnit: 2,
  readOnly: !!P.online, foldGutter: true, gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter'],
  extraKeys: {
    'Ctrl-Enter': () => runSelection(), 'Cmd-Enter': () => runSelection(),
    'Shift-Ctrl-Enter': () => run(cm.getValue()), F5: () => run(cm.getValue()),
    'Ctrl-S': () => save(), 'Cmd-S': () => save(),
    'Ctrl-/': 'toggleComment', 'Cmd-/': 'toggleComment', 'Ctrl-Space': 'autocomplete'
  }
});

let snapshot = null;      // bản lưu biến gần nhất, dùng khi phải khởi động lại R
let kept = [];            // bản sao file trong thư mục làm việc, phòng khi R treo hẳn (không đọc lại được)
let abort = null;         // bỏ lần chạy đang treo
// R treo thì mọi lời gọi vào nó không bao giờ trả về: phải có hạn chờ
const within = (ms, p) => Promise.race([p, new Promise((ok, no) => setTimeout(() => no(new Error('R is not responding')), ms))]);
let seen = 0;             // số dòng output đã hiện lúc đang dừng
let live = [];            // nội dung các dòng đó (để ghi lịch sử)
let env = [];           // Environment sau lần chạy, lưu kèm lịch sử
let stopping = false;   // người dùng vừa bấm Stop
let asking = false;       // R đang dừng ở browser()/debug() chờ lệnh
let webR, shelter, busy = true, saved = P.content, plots = [], at = -1, known = {};

function print(text, cls) {
  const c = $('rOut');
  c.append(el('div', { className: cls || '', textContent: text }));
  c.parentElement.scrollTop = c.parentElement.scrollHeight;
}
function setBusy(b, label) {
  busy = b;
  $('rStatus').textContent = label || (b ? 'Running…' : 'Ready');
  ['rRun', 'rSource'].forEach((id) => { $(id).disabled = b; });
  $('rStop').disabled = !b;
}
function tab(name) {
  const btn = document.querySelector('[data-tab="' + name + '"]'), pane = btn.closest('.rs-pane');
  pane.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b === btn));
  pane.querySelectorAll('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== name; });
  if (name === 'Viewer' && window.Plotly) document.querySelectorAll('.js-plotly-plot').forEach((g) => Plotly.Plots.resize(g));
}
document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => tab(b.dataset.tab); });

// Khởi động lại R sau sự cố: giữ file trong thư mục làm việc (biến trong Environment thì mất)
async function restart() {
  setBusy(true, 'Restarting R session…');
  let files = kept;
  try { files = await within(5000, workFiles()); } catch (e) { /* không đọc được thì dùng bản sao lần trước */ }
  try { webR.close(); } catch (e) { /* đã hỏng sẵn */ }
  print('R encountered a fatal error. The session was terminated.\n\nRestarting R session...', 'warn');
  await boot(files);
  if (busy) return;
  let back = false;
  if (snapshot) {
    try {
      await webR.FS.writeFile('/tmp/mnha_snap.rds', snapshot);
      back = await webR.evalRBoolean('.mnha$recover("/tmp/mnha_snap.rds")');
    } catch (e) { /* bản lưu hỏng thì thôi */ }
  }
  print(back ? 'Workspace and packages restored to the state before the last run.' : 'Workspace could not be restored. Your script and files are unchanged.', 'warn');
  refresh();
}

async function workFiles(limit = Infinity) {
  const dir = await webR.FS.lookupPath(WORK.slice(0, -1)), files = [];
  let size = 0;
  for (const [n, f] of Object.entries(dir.contents || {})) {
    if (f.isFolder || n === 'Rplots.pdf') continue;
    const data = await webR.FS.readFile(WORK + n);
    if ((size += data.length) <= limit) files.push([n, data]);
  }
  return files;
}
async function keepVars() {
  try { kept = await workFiles(5 * 1024 * 1024); } catch (e) { /* giữ bản sao cũ */ }
  try {
    snapshot = (await webR.evalRBoolean('.mnha$snapshot("/tmp/mnha_snap.rds")')) ? await webR.FS.readFile('/tmp/mnha_snap.rds') : null;
  } catch (e) { snapshot = null; }
}

// một dòng output của R: \x02 = lỗi, \x03 = dòng lệnh in lại lúc đang sink() (đánh dấu ở rPrelude.R)
function styled(o) {
  const mark = o.type === 'stderr' && (o.data[0] === '\x02' || o.data[0] === '\x03') ? o.data[0] : '';
  return { mark, data: mark ? o.data.slice(1) : o.data, cls: mark === '\x02' ? 'err' : mark === '\x03' || o.type !== 'stderr' ? '' : 'warn' };
}

async function listen(r) {
  for (;;) {
    let m;
    try { m = await r.read(); } catch (e) { return; }
    if (m.type === 'closed' || r !== webR) return;
    if (m.type === 'mnha-out') {   // output in ra trước điểm dừng
      for (const o of m.data) {
        const { data, cls } = styled(o);
        if (data.includes('\f')) { $('rOut').replaceChildren(); live = []; }
        const line = data.slice(data.lastIndexOf('\f') + 1);
        if (line) { print(line, cls); live.push(line); }
      }
      seen += m.data.length;
      continue;
    }
    if (m.type === 'mnha-plot') { $('rPlot').replaceChildren(toCanvas(m.data)); tab('Plots'); continue; }
    if (m.type !== 'mnha-ask') continue;
    if (m.data) print(m.data, 'warn');
    setAsking(true);
  }
}
function setAsking(on) {
  asking = on;
  $('rPrompt').textContent = on ? 'Browse>' : '>';
  $('rStatus').textContent = on ? 'Debugging: n = next, c = continue, Q = stop' : 'Running…';
  if (on) $('rInput').focus();
}
function reply(line) {
  print('Browse> ' + line);
  setAsking(false);
  webR.writeConsole(line);
}

async function boot(files = []) {
  setBusy(true, 'Starting R session…');
  try {
    const { WebR } = await import(WEBR + 'webr.mjs');
    webR = new WebR({ baseUrl: WEBR });
    const ready = webR.init();
    // Safari (require-corp) có thể chặn file của webR mà không báo lỗi: quá lâu thì coi như hỏng
    await (P.coep === 'require-corp' ? Promise.race([ready, new Promise((ok, no) => setTimeout(() => no(new Error('timed out')), 90000))]) : ready);
    shelter = await new webR.Shelter();
    const prelude = await (await fetch('/js/rPrelude.R')).text();
    await webR.evalRVoid(prelude);
    // dừng chờ lệnh được hay không tuỳ trình duyệt (cần SharedArrayBuffer)
    if (canBlock()) await webR.evalRVoid('base::assign("can_ask", TRUE, envir = .mnha)');   // không tạo biến .mnha ở globalenv
    listen(webR);
    // banner giống R thật
    print(await webR.evalRString('base::paste0("\\n", R.version.string, " -- \\"", R.version$nickname, "\\"\\nCopyright (C) ", R.version$year, " The R Foundation for Statistical Computing\\nPlatform: ", R.version$platform, "\\n\\nR is free software and comes with ABSOLUTELY NO WARRANTY.\\nYou are welcome to redistribute it under certain conditions.\\nType \'license()\' or \'licence()\' for distribution details.\\n")'));
    for (const f of P.siblings || []) await webR.FS.writeFile(WORK + f.name, new TextEncoder().encode(f.content));
    for (const [n, data] of files) await webR.FS.writeFile(WORK + n, data);
    setBusy(false);
    refresh();
  } catch (e) {
    if (P.coep === 'require-corp') {   // tải lại không cô lập: R vẫn chạy, chỉ không tạm dừng được
      const url = new URL(location.href);
      url.searchParams.set('coep', 'off');
      return location.replace(url);
    }
    setBusy(true, 'R failed to start'); print('Unable to start R: ' + e.message + '. Check your network connection and reload the page.', 'err'); }
}

// Tự cài gói được gọi bằng library(), require() hoặc pkg::
async function ensurePackages(code) {
  const names = await (await webR.evalR('.mnha$pkgs(code)', { env: { code } })).toArray();
  const failed = [];
  for (const n of names) {
    if (await webR.evalRBoolean('base::nzchar(base::system.file(package = "' + n + '"))')) continue;
    setBusy(true, 'Installing package ' + n + '…');
    await webR.installPackages([n], { quiet: true }).catch(() => {});
    if (!(await webR.evalRBoolean('base::nzchar(base::system.file(package = "' + n + '"))'))) failed.push(n);
  }
  return failed;
}

async function run(code) {
  if (busy || !code.trim()) return;
  const t0 = performance.now();
  let text = '', error = null;
  const images = [];
  setBusy(true);
  let broken = false, threw = false;
  seen = 0; live = []; stopping = false;
  try {
    const failed = await ensurePackages(code);
    if (failed.length) {
      error = failed.map((n) => 'Warning in install.packages :\n  package ‘' + n + '’ is not available for this version of R').join('\n');
      print(error, 'err'); text += error + '\n';
    }
    setBusy(true);
    // truyền nguyên chuỗi rồi tách trong R (mảng rỗng không chuyển sang R được)
    await webR.evalRVoid('.mnha$stdin(txt)', { env: { txt: $('rStdin').value } });
    const box = $('rPlot').getBoundingClientRect();
    const stopped = new Promise((ok, no) => { abort = () => no(new Error('R is not responding')); });
    const r = await Promise.race([stopped, shelter.captureR('.mnha$run(.code)', {
      env: { '.code': code }, captureStreams: true, captureConditions: false,
      captureGraphics: { width: Math.max(400, Math.round(box.width)), height: Math.max(300, Math.round(box.height)), bg: 'white' }
    })]);
    // gộp các dòng liền nhau cùng màu rồi mới vẽ: vẽ từng dòng thì vòng lặp in vài chục nghìn dòng làm đơ trang
    const groups = [];
    const streams = r.output.filter((o) => o.type === 'stdout' || o.type === 'stderr');
    // những dòng đã hiện lúc đang dừng thì không in lần nữa
    const shown = await webR.evalRNumber('.mnha$sent');
    text += live.length ? live.join('\n') + '\n' : '';
    for (const o of streams.slice(shown)) {
      let { mark, data, cls } = styled(o);
      if (mark === '\x02') error = error || data.slice(0, 2000);
      // cat("\014") / system("cls"): xoá Console như RStudio
      if (data.includes('\f')) {
        groups.length = 0; $('rOut').replaceChildren(); text = '';
        data = data.slice(data.lastIndexOf('\f') + 1);
        if (!data) continue;
      }
      if (groups.length && groups[groups.length - 1].cls === cls) groups[groups.length - 1].lines.push(data);
      else groups.push({ cls, lines: [data] });
    }
    for (const g of groups) {
      const all = g.lines.join('\n');
      text += all + '\n';
      print(all.length > SHOWN ? '[ ' + (all.length - SHOWN) + ' characters omitted ]\n' + all.slice(-SHOWN) : all, g.cls);
    }
    const hint = /could not find function "(\w+)"/.exec(error || '');
    if (/nested too deeply/.test(error || '')) print('Note: R in the browser allows less recursion than desktop RStudio. Check the stopping condition or use a loop.', 'warn');
    if (hint && hint[1] === 'describeBy') print('Note: add library(psych) before calling describeBy().', 'warn');
    // ảnh đầu là hình cũ được dựng lại: không đổi thì bỏ, vẽ thêm lên thì thay đúng ảnh đó
    let shots = r.images.map(toCanvas), changed = [];
    if (shots.length && plots.length && await webR.evalRBoolean('base::isTRUE(.mnha$replayed)')) {
      const first = shots.shift(), last = plots[plots.length - 1];
      if (first.toDataURL() !== last.toDataURL()) { plots[plots.length - 1] = first; changed.push(first); }
    }
    plots.push(...shots); changed.push(...shots);
    if (changed.length) { showPlot(plots.length - 1); tab('Plots'); images.push(...changed.slice(0, 30).map(thumb)); }
    await viewers();
    if (seen) showPlot(at < 0 ? 0 : at);   // bỏ hình xem tạm lúc đang dừng
  } catch (e) {
    // bấm Stop: RStudio chỉ ngắt, không in lỗi
    if (!(stopping && /non-local transfer/.test(e.message))) { error = e.message || 'unknown R failure'; print('Error: ' + error, 'err'); }
    // tràn ngăn xếp của trình duyệt làm hỏng R: mọi lệnh sau đều lỗi nếu không khởi động lại
    broken = /call stack|too much recursion|unknown source|memory access|unreachable|out of bounds|call_indirect/i.test(e.message);
    threw = true;   // R có thể đã hỏng: giữ bản lưu biến của lần trước
    // lỗi của chính R đã được .mnha$run bắt lại; lọt ra tới đây thì thử xem R còn dùng được không (có lúc hỏng mà thông báo trống)
    if (/not responding/.test(e.message) || !e.message) broken = true;
    if (!broken) broken = !(await within(3000, webR.evalRBoolean('base::nchar(base::paste0("a", "b")) == 2L')).catch(() => false));
  }
  finally { abort = null; if (!broken) await within(5000, shelter.purge()).catch(() => {}); }
  const ms = performance.now() - t0;
  print('Completed in ' + (ms / 1000).toFixed(2) + ' s', 'meta');
  $('rHist').append(el('pre', { textContent: code, title: 'Send to Console', onclick: () => { $('rInput').value = code; } }));
  if (broken) await restart();
  else { if (!threw) await keepVars(); setBusy(false); await refresh(); }
  api('/code/r/client-result', { file: P.file, dir: P.dir, origin: P.online && P.online.origin, source: code.slice(0, 200000), console: text.slice(-KEPT), error, exitCode: error ? 1 : 0, images, env, durationMs: ms, runMs: ms }).catch(() => {});
}

// Ctrl+Enter: chạy vùng chọn, hoặc trọn câu lệnh bắt đầu ở dòng con trỏ
async function runSelection() {
  if (busy) return;
  if (cm.somethingSelected()) return run(cm.getSelection());
  const [a, b] = await (await webR.evalR('.mnha$block(code, line)', { env: { code: cm.getValue(), line: cm.getCursor().line + 1 } })).toArray();
  const last = Math.min(b - 1, cm.lastLine());
  const code = cm.getRange({ line: a - 1, ch: 0 }, { line: last, ch: cm.getLine(last).length });
  cm.setCursor(Math.min(last + 1, cm.lastLine()), 0);
  run(code);
}

function toCanvas(bitmap) {
  const c = el('canvas', { width: bitmap.width, height: bitmap.height });
  c.getContext('2d').drawImage(bitmap, 0, 0);
  return c;
}
function thumb(c) {
  const k = Math.min(1, 640 / c.width), t = el('canvas', { width: c.width * k, height: c.height * k });
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', 0.8);
}
function showPlot(i) {
  at = Math.max(0, Math.min(i, plots.length - 1));
  $('rPlot').replaceChildren(...(plots[at] ? [plots[at]] : []));
  $('rPlotNo').textContent = plots.length ? (at + 1) + '/' + plots.length : '';
}
function download(name, blob) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('rPrev').onclick = () => showPlot(at - 1);
$('rNext').onclick = () => showPlot(at + 1);
$('rExport').onclick = () => plots[at] && plots[at].toBlob((b) => download('plot-' + (at + 1) + '.png', b));
$('rZoom').onclick = () => plots[at] && $('rPlot').requestFullscreen();
$('rClearPlots').onclick = async () => {
  if (busy) return;
  plots = []; showPlot(0);
  await webR.evalRVoid('.mnha$forget()');
};

// View(), help() và plotly do R ghi ra /tmp/mnha
async function viewers() {
  const dir = await webR.FS.lookupPath('/tmp/mnha');
  for (const name of Object.keys(dir.contents || {}).sort()) {
    const body = new TextDecoder().decode(await webR.FS.readFile('/tmp/mnha/' + name));
    await webR.FS.unlink('/tmp/mnha/' + name);
    if (name.endsWith('.help')) { $('rHelp').textContent = body; tab('Help'); continue; }
    const box = el('div', {});
    $('rViewer').replaceChildren(box); tab('Viewer');
    if (name.endsWith('.table')) box.innerHTML = body;   // ô đã được thoát HTML ở rPrelude.R
    else {
      if (!window.Plotly) await new Promise((ok, no) => document.head.append(el('script', { src: 'https://cdn.plot.ly/plotly-2.35.2.min.js', crossOrigin: 'anonymous', onload: ok, onerror: no })));
      const fig = JSON.parse(body);
      Plotly.newPlot(box, fig.data, fig.layout, { responsive: true });
    }
  }
}

async function refresh() {
  const vars = await (await webR.evalR('.mnha$env()')).toArray();
  env = vars;
  $('rEnv').replaceChildren(...(vars.length ? vars.map((v) => {
    const [n, d] = v.split('\t');
    return el('tr', { title: 'View', onclick: () => run('View(`' + n + '`)') }, el('th', { textContent: n }), el('td', { textContent: d }));
  }) : [el('tr', {}, el('td', { textContent: 'Environment is empty' }))]));
  const dir = await webR.FS.lookupPath(WORK.slice(0, -1));
  $('rFiles').replaceChildren(...Object.keys(dir.contents || {}).filter((n) => n !== 'Rplots.pdf' && !dir.contents[n].isFolder).map((n) => el('li', {}, el('button', {
    textContent: n + ' ⤓', title: 'Download', onclick: async () => download(n, new Blob([await webR.FS.readFile(WORK + n)]))
  }), ...(!P.online && /\.(r|csv|txt)$/i.test(n) ? [el('button', {
    textContent: 'Save to GitHub', onclick: async (ev) => {
      try { await api('/code/r/save', { dir: P.dir, file: n, content: new TextDecoder().decode(await webR.FS.readFile(WORK + n)) }); ev.target.textContent = 'Saved ✓'; }
      catch (e) { alert('Could not save: ' + e.message); }
    }
  })] : []))));
  const pk = await (await webR.evalR('base::sort(base::.packages())')).toArray();
  $('rPkgs').replaceChildren(...pk.map((n) => el('li', { textContent: n })));
}

$('rUpload').onchange = async (ev) => {
  if (busy) return;
  for (const f of ev.target.files) await webR.FS.writeFile(WORK + f.name, new Uint8Array(await f.arrayBuffer()));
  ev.target.value = ''; refresh();
};
$('rInstall').onkeydown = (ev) => {
  const n = ev.target.value.trim();
  if (ev.key !== 'Enter' || !/^[A-Za-z][\w.]*$/.test(n)) return;
  ev.target.value = ''; run('install.packages("' + n + '")\nlibrary(' + n + ')');
};

const past = []; let pi = 0;
$('rInput').onkeydown = (ev) => {
  const i = ev.target;
  if (ev.key === 'Enter' && asking) { const c = i.value; i.value = ''; reply(c); }
  else if (ev.key === 'Enter' && !busy && i.value.trim()) { past.push(i.value); pi = past.length; const c = i.value; i.value = ''; run(c); }
  else if (ev.key === 'ArrowUp' && pi > 0) { i.value = past[--pi]; ev.preventDefault(); }
  else if (ev.key === 'ArrowDown') { pi = Math.min(pi + 1, past.length); i.value = past[pi] || ''; }
  else if (ev.key === 'l' && ev.ctrlKey) { $('rOut').replaceChildren(); ev.preventDefault(); }
};

async function api(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error || j.message || 'HTTP ' + res.status);
  return j;
}
async function save() {
  if (P.online) return;
  const content = cm.getValue();
  try { await api('/code/r/save', { dir: P.dir, file: P.file, content }); saved = content; $('rDirty').hidden = true; }
  catch (e) { alert('Could not save: ' + e.message); }
}
cm.on('change', () => { $('rDirty').hidden = cm.getValue() === saved; });
window.onbeforeunload = () => (!P.online && cm.getValue() !== saved ? true : undefined);

if ($('rSave')) $('rSave').onclick = save;
$('rRun').onclick = runSelection;
$('rSource').onclick = () => run(cm.getValue());
$('rStop').onclick = () => {
  stopping = true;
  if (asking) reply('Q');
  else if (canBlock()) {
    webR.interrupt();
    const run = abort;
    // vẫn chạy sau 5 giây: R đã treo (hoặc đang kẹt trong một phép tính không ngắt được)
    if (run) setTimeout(() => { if (abort === run && !asking && confirm('R is not responding to your request to interrupt. Terminate and restart the R session? (Workspace is restored to the state before this run.)')) run(); }, 5000);
  }
  else if (confirm('Stopping will reload the page and clear the Environment. Continue?')) location.reload();
};
$('rFold').onclick = () => cm.execCommand('foldAll');
$('rUnfold').onclick = () => cm.execCommand('unfoldAll');
$('rClear').onclick = () => $('rOut').replaceChildren();
$('rBroom').onclick = async () => { if (!busy) { await webR.evalRVoid('base::rm(list = base::ls(envir = base::globalenv()), envir = base::globalenv())'); snapshot = null; refresh(); } };
boot();
