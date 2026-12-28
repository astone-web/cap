/* 老師後台：學生名單、弱點檢測卷、老師帳號。資料都走 AstApi（見 api.js）。
   這個檔案用到 index.html 主程式裡的 $、esc、show、state、pid、summaryOf、rankOf、levelOf、renderWeak、testIndex。 */
(function () {
  'use strict';
  const CAMPUS = ['龜山校', '北大校'];
  const S = { students: [], teachers: [], loaded: false, filter: { campus: '', cls: '', q: '' }, edit: '', sure: '', added: [], addMsg: '', tab: 'students', pw: '' };
  const api = (a, p) => AstApi.call(a, p);
  const opt = (v, t, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`;
  const isAdmin = () => state.user && state.user.role === 'admin';
  const dayText = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const errText = r => AstApi.message(r);
  const byName = (a, b) => (a.cls || '').localeCompare(b.cls || '', 'zh-Hant') || a.name.localeCompare(b.name, 'zh-Hant');

  S.ensureStudents = async function (force) {
    if (S.loaded && !force) return { ok: true };
    const r = await api('students.list');
    if (r.ok) { S.students = r.students; S.loaded = true; }
    return r;
  };
  // 把一張答案卡的結果記到學生帳號：每題記到它在歷屆裡的原題底下
  S.saveTest = async function (id, paper, answers) {
    const g = await api('students.get', { id });
    if (!g.ok) return g;
    let right = 0;
    const items = paper.items.map((it, i) => { const ok = answers[i] === it.ans ? 1 : 0; right += ok; return [pid(it.year, it.exam, it.id), answers[i] || '', ok]; });
    const test = { code: paper.code, title: paper.title, right, total: paper.items.length, day: dayText(), items };
    const k = (g.tests || []).reduce((m, x) => Math.max(m, x.k), 0) + 1;
    const sum = summaryOf((g.progress && g.progress.xp) || 0, (g.progress && g.progress.q) || {}, (g.tests || []).concat([Object.assign({ k }, test)]));
    const res = await api('tests.add', { studentId: id, test, sum });
    if (res.ok) { res.name = g.student.name; S.loaded = false; }
    return res;
  };

  function tabsHTML() {
    const tabs = [['students', '學生名單', '#staff'], ['scan', '弱點檢測卷', '#staff-scan']];
    if (isAdmin()) tabs.push(['teachers', '老師帳號', '#staff-teachers']);
    return tabs.map(t => `<a class="chip" href="${t[2]}" aria-current="${S.tab === t[0]}">${t[1]}</a>`).join('');
  }

  // ---------- 學生名單 ----------
  function studentsHTML() {
    const f = S.filter, all = S.students.slice().sort(byName);
    const campuses = [...new Set(CAMPUS.concat(all.map(s => s.campus).filter(Boolean)))];
    const l1 = all.filter(s => !f.campus || s.campus === f.campus);
    const classes = [...new Set(l1.map(s => s.cls).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    const list = l1.filter(s => (!f.cls || s.cls === f.cls) && (!f.q || s.name.includes(f.q)));
    const row = s => {
      const sum = s.sum || {}, rk = rankOf(levelOf(sum.xp || 0));
      if (S.edit === s.id) return `<tr class="editing"><td><input data-e="cls" value="${esc(s.cls)}" aria-label="班級" size="6"></td>
        <td><input data-e="name" value="${esc(s.name)}" aria-label="姓名" size="6"></td>
        <td><input data-e="pin" value="${esc(s.pin)}" aria-label="4 位數密碼" inputmode="numeric" maxlength="4" size="4"></td>
        <td colspan="4"><select data-e="campus" aria-label="分校">${campuses.map(c => opt(c, c, s.campus)).join('')}</select></td>
        <td class="act"><button type="button" class="mini" data-act="save" data-id="${s.id}">儲存</button><button type="button" class="mini" data-act="cancel">取消</button></td></tr>`;
      return `<tr class="${s.active ? '' : 'off'}"><td>${esc(s.cls || '')}<small>${esc(s.campus || '')}</small></td>
        <td><a href="#staff-student-${s.id}">${esc(s.name)}</a></td><td class="num pin">${esc(s.pin)}</td>
        <td><span class="rank" style="--rc:${rk.color}"><i></i>${rk.name}</span><small>${sum.xp || 0} 經驗</small></td>
        <td class="num">${sum.done || 0}</td><td class="num${sum.redo ? ' warn' : ''}">${sum.redo || 0}</td><td class="num">${sum.tests || 0}</td>
        <td class="act"><a class="mini" href="#staff-student-${s.id}">看狀況</a><button type="button" class="mini" data-act="edit" data-id="${s.id}">編輯</button>
        <button type="button" class="mini" data-act="toggle" data-id="${s.id}">${s.active ? '停用' : '啟用'}</button>
        <button type="button" class="mini${S.sure === s.id ? ' danger' : ''}" data-act="del" data-id="${s.id}">${S.sure === s.id ? '確定刪除' : '刪除'}</button></td></tr>`
        + (s.last ? '' : '');
    };
    const sheet = list.map(s => [s.campus, s.cls, s.name, s.pin].join('\t')).join('\n');
    const addedHTML = S.added.length ? `<div class="addedbox"><p class="hint">剛建立 ${S.added.length} 位。把密碼抄給學生，或從下面複製整份名單。</p>
      <ul class="pins">${S.added.map(s => `<li><span>${esc(s.cls || '')} ${esc(s.name)}</span><b>${esc(s.pin)}</b></li>`).join('')}</ul></div>` : '';
    return `<section class="sec"><h2>新增學生<span>一行一位，密碼自動產生</span></h2>
      <div class="addform"><select id="adCampus" aria-label="分校">${campuses.map(c => opt(c, c, S.lastCampus || campuses[0])).join('')}</select>
      <input id="adCls" type="text" placeholder="班級，例如 國三A" aria-label="班級" value="${esc(S.lastCls || '')}">
      <textarea id="adNames" rows="5" aria-label="學生姓名，一行一位" placeholder="一行寫一位學生的姓名&#10;想自己指定密碼，就在姓名後面加逗號和 4 位數字"></textarea>
      <button type="button" class="btn" data-act="add">建立帳號</button></div>
      <p class="hint" role="status">${esc(S.addMsg)}</p>${addedHTML}</section>
    <section class="sec"><h2>學生名單<span>共 ${all.length} 位，目前顯示 ${list.length} 位</span></h2>
      <div class="filters"><select data-f="campus" aria-label="分校">${opt('', '全部分校', f.campus)}${campuses.map(c => opt(c, c, f.campus)).join('')}</select>
      <select data-f="cls" aria-label="班級">${opt('', '全部班級', f.cls)}${classes.map(c => opt(c, c, f.cls)).join('')}</select>
      <input data-f="q" type="search" placeholder="找姓名" aria-label="找姓名" value="${esc(f.q)}"></div>
      ${list.length ? `<div class="tablewrap"><table class="stu"><thead><tr><th>班級</th><th>姓名</th><th>密碼</th><th>等級</th><th>作答</th><th>待訂正</th><th>檢測</th><th>操作</th></tr></thead>
      <tbody>${list.map(row).join('')}</tbody></table></div>
      <details class="copybox"><summary>整份名單，可以複製貼到 Excel 或 LINE</summary><textarea readonly rows="6" aria-label="名單文字">${esc('分校\t班級\t姓名\t密碼\n' + sheet)}</textarea></details>`
      : `<p class="wk-empty">${all.length ? '這個條件下沒有學生。' : '還沒有學生。在上面輸入姓名，按「建立帳號」，每個人會拿到一組 4 位數密碼。'}</p>`}
      <p class="hint">學生用「姓名＋4 位數密碼」登入。同名的學生密碼不會重複。停用的帳號不能登入，紀錄還留著；刪除會連練功和檢測紀錄一起清掉。</p></section>`;
  }
  async function addStudents() {
    const campus = $('adCampus').value, cls = $('adCls').value.trim();
    const lines = $('adNames').value.split(/\n/).map(x => x.trim()).filter(Boolean);
    S.lastCampus = campus; S.lastCls = cls;
    if (!lines.length) { S.addMsg = '先在框裡寫學生姓名，一行一位。'; return draw(); }
    const items = lines.map(l => { const m = l.split(/[,，\t]/).map(x => x.trim()); return { name: m[0], pin: m[1] || '', cls, campus }; });
    const r = await api('students.add', { items });
    if (!r.ok) { S.addMsg = errText(r); return draw(); }
    S.added = r.added; S.loaded = false;
    const bad = (r.errors || []).map(e => `「${items[e.i].name || '空白'}」${errText(e)}`);
    S.addMsg = bad.length ? `有 ${bad.length} 位沒建立：${bad.join(' ')}` : '';
    await S.ensureStudents(true);
    draw();
  }
  async function studentAct(act, id, tr) {
    S.addMsg = '';
    if (act === 'edit') { S.edit = id; S.sure = ''; return draw(); }
    if (act === 'cancel') { S.edit = ''; return draw(); }
    if (act === 'save') {
      const patch = {};
      tr.querySelectorAll('[data-e]').forEach(el => { patch[el.dataset.e] = el.value.trim(); });
      const r = await api('students.update', { id, patch });
      if (!r.ok) { S.addMsg = errText(r); return draw(); }
      S.edit = '';
    } else if (act === 'toggle') {
      const s = S.students.find(x => x.id === id);
      const r = await api('students.update', { id, patch: { active: !s.active } });
      if (!r.ok) { S.addMsg = errText(r); return draw(); }
    } else if (act === 'del') {
      if (S.sure !== id) { S.sure = id; return draw(); }
      const r = await api('students.remove', { id });
      if (!r.ok) { S.addMsg = errText(r); return draw(); }
      S.sure = ''; S.added = S.added.filter(x => x.id !== id);
    }
    await S.ensureStudents(true);
    draw();
  }

  // ---------- 弱點檢測卷 ----------
  // 正式站的 PDF 有加密，點了才解開（index.html 的 a[data-pdf]）；預覽版直接連檔案
  const pdfLink = (path, label) => state.manifest.enc
    ? `<a class="btn ghost" href="#" data-pdf="${esc(path)}">${label}</a>`
    : `<a class="btn ghost" href="${esc(path)}" target="_blank" rel="noopener">${label}</a>`;
  function scanHTML() {
    const papers = state.manifest.papers || [], subs = state.manifest.subs || {};
    const order = ['chinese', 'english', 'math', 'physchem', 'bio', 'earth', 'geo', 'hist', 'civ', ''];
    let h = `<section class="sec"><h2>弱點檢測卷<span>題目取自 111～115 年會考</span></h2>
      <p class="hint" style="margin:0 0 14px">每一份有「題目卷」和「詳解本」兩個 PDF，分開印。題目卷最後一頁是答案卡；詳解本寫完再發。數學、英語、自然另外有「穩 B 必會題」，收的是難度標成基本題的題目。</p>
      <ol class="flow"><li data-n="01">印出題目卷，最後一頁是答案卡</li><li data-n="02">學生作答、畫卡</li><li data-n="03">把答案卡拍照或掃描上傳</li><li data-n="04">選學生，記到他的帳號</li></ol>`;
    for (const sk of order) {
      const ps = papers.filter(p => (p.sub || '') === sk).sort((a, b) => a.code - b.code);
      if (!ps.length) continue;
      h += `<h3 class="wk-sub">${esc(subs[sk] || '樣卷')}</h3><div class="plist">` + ps.map(p =>
        `<div class="pitem"><div><b>${esc(p.title)}</b><small>${p.items.length} 題　卷號 ${p.code}</small></div>
         <div class="pbtns">${p.pdf ? pdfLink(p.pdf, '題目卷') : ''}${p.sol ? pdfLink(p.sol, '詳解本') : ''}<a class="btn" href="#exam-${p.code}">掃描對答</a></div></div>`).join('') + '</div>';
    }
    return h + `<p class="hint">國文和英語的會考題大多不分冊，所以照能力出卷。題數不到 20 題的冊別，是五年會考在那一冊只考了那麼多題；超過 25 題的冊別分成 A、B、C 卷。</p></section>`;
  }

  // ---------- 老師帳號 ----------
  function teachersHTML() {
    const rows = S.teachers.map(t => `<tr class="${t.active ? '' : 'off'}"><td>${esc(t.name)}</td><td>${t.role === 'admin' ? '主任（全部權限）' : '老師'}</td><td>${esc(t.campus || '')}</td>
      <td class="act">${S.pw === t.id ? `<input data-pw type="text" placeholder="新密碼，至少 6 碼" aria-label="新密碼" size="12"><button type="button" class="mini" data-tact="pwsave" data-id="${t.id}">儲存</button><button type="button" class="mini" data-tact="pwcancel">取消</button>`
        : `<button type="button" class="mini" data-tact="pw" data-id="${t.id}">重設密碼</button>`}
      <button type="button" class="mini" data-tact="toggle" data-id="${t.id}">${t.active ? '停用' : '啟用'}</button>
      <button type="button" class="mini${S.sure === t.id ? ' danger' : ''}" data-tact="del" data-id="${t.id}">${S.sure === t.id ? '確定刪除' : '刪除'}</button></td></tr>`).join('');
    return `<section class="sec"><h2>新增老師<span>只有主任看得到這一頁</span></h2>
      <div class="addform"><input id="tName" type="text" placeholder="姓名" aria-label="姓名">
      <input id="tPw" type="text" placeholder="密碼，至少 6 碼" aria-label="密碼" autocomplete="off">
      <select id="tRole" aria-label="權限"><option value="teacher">老師</option><option value="admin">主任（全部權限）</option></select>
      <select id="tCampus" aria-label="分校">${CAMPUS.map(c => opt(c, c, '')).join('')}</select>
      <button type="button" class="btn" data-tact="add">建立老師帳號</button></div><p class="hint" role="status">${esc(S.addMsg)}</p></section>
    <section class="sec"><h2>老師帳號<span>共 ${S.teachers.length} 位</span></h2>
      <div class="tablewrap"><table class="stu"><thead><tr><th>姓名</th><th>權限</th><th>分校</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="hint">老師可以管理學生名單、登錄弱點檢測。主任另外可以新增和停用老師。老師密碼不會顯示，忘記了由主任重設。</p></section>`;
  }
  async function teacherAct(act, id, tr) {
    S.addMsg = '';
    let r = { ok: true };
    if (act === 'add') r = await api('teachers.add', { name: $('tName').value, password: $('tPw').value, role: $('tRole').value, campus: $('tCampus').value });
    else if (act === 'pw') { S.pw = id; return draw(); }
    else if (act === 'pwcancel') { S.pw = ''; return draw(); }
    else if (act === 'pwsave') { r = await api('teachers.update', { id, patch: { password: tr.querySelector('[data-pw]').value } }); if (r.ok) S.pw = ''; }
    else if (act === 'toggle') { const t = S.teachers.find(x => x.id === id); r = await api('teachers.update', { id, patch: { active: !t.active } }); }
    else if (act === 'del') { if (S.sure !== id) { S.sure = id; return draw(); } r = await api('teachers.remove', { id }); S.sure = ''; }
    if (!r.ok) S.addMsg = r.error === 'forbidden' ? '至少要留一位主任，也不能刪掉自己。' : errText(r);
    const l = await api('teachers.list');
    if (l.ok) S.teachers = l.teachers;
    draw();
  }

  function draw() {
    $('stTabs').innerHTML = tabsHTML();
    const keep = S.tab === 'students' && $('adNames') ? $('adNames').value : '';
    $('stBody').innerHTML = S.tab === 'scan' ? scanHTML() : S.tab === 'teachers' ? teachersHTML() : studentsHTML();
    if (keep && S.addMsg && $('adNames')) $('adNames').value = keep;
  }
  window.renderStaff = async function (tab, arg) {
    if (tab === 'student') return viewStudent(arg);
    S.tab = tab === 'teachers' && isAdmin() ? 'teachers' : tab === 'scan' ? 'scan' : 'students';
    S.edit = ''; S.sure = ''; S.pw = ''; S.addMsg = '';
    state.view = null;
    $('stFoot').textContent = AstApi.mode === 'local' ? '預覽版：名單和紀錄都存在這台裝置上。正式站會存進 Google 試算表，每位老師和學生用自己的帳號登入。' : '資料存在亞斯大的 Google 試算表。';
    show('staff');
    draw();
    if (S.tab === 'students') { const r = await S.ensureStudents(true); if (!r.ok) S.addMsg = errText(r); draw(); }
    if (S.tab === 'teachers') { const r = await api('teachers.list'); if (r.ok) S.teachers = r.teachers; else S.addMsg = errText(r); draw(); }
  };
  // 老師看某位學生：借用「我的弱點」那一頁，換成這位學生的資料
  async function viewStudent(id) {
    const g = await api('students.get', { id });
    if (!g.ok) { location.hash = '#staff'; return; }
    const q = (g.progress && g.progress.q) || {}, tests = g.tests || [];
    state.view = { q, tests, ix: testIndex(tests), student: g.student, xp: (g.progress && g.progress.xp) || 0, readonly: true };
    renderWeak();
  }
  S.removeTest = async function (k) {
    const v = state.view;
    if (!v || !v.student) return;
    const rest = v.tests.filter(t => t.k !== k);
    const r = await api('tests.remove', { studentId: v.student.id, k, sum: summaryOf(v.xp, v.q, rest) });
    if (r.ok) { S.loaded = false; viewStudent(v.student.id); }
  };

  document.addEventListener('click', e => {
    const b = e.target.closest('#stBody [data-act]'), t = e.target.closest('#stBody [data-tact]');
    if (b) { if (b.dataset.act === 'add') addStudents(); else studentAct(b.dataset.act, b.dataset.id, b.closest('tr')); }
    else if (t) teacherAct(t.dataset.tact, t.dataset.id, t.closest('tr'));
  });
  const onFilter = e => {
    const el = e.target.closest('#stBody [data-f]');
    if (!el) return;
    S.filter[el.dataset.f] = el.value;
    if (el.dataset.f === 'campus') S.filter.cls = '';
    if (el.dataset.f === 'q' && e.type === 'input') {
      const pos = el.selectionStart; draw();
      const n = document.querySelector('#stBody [data-f="q"]'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (err) {}
    } else if (el.dataset.f !== 'q') draw();
  };
  document.addEventListener('change', onFilter);
  document.addEventListener('input', onFilter);
  window.Staff = S;
})();
