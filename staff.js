/* 老師後台：學生名單、弱點檢測卷、老師帳號。資料都走 AstApi（見 api.js）。
   這個檔案用到 index.html 主程式裡的 $、esc、show、state、pid、summaryOf、rankOf、levelOf、renderWeak、testIndex、SUBS5、subsText。 */
(function () {
  'use strict';
  const CAMPUS = ['龜山校', '北大校'];
  // 國三的班級全亞斯大統一：龜山校是國三A，北大校是國三B。
  // 班級沒填、只寫到年級（國三、九年級）、或寫了國三A／國三B 但跟分校對不上，都照分校改；其他寫法（國二A、903、國三C）照原樣留著。
  const CLS_BY_CAMPUS = { '龜山校': '國三A', '北大校': '國三B' };
  const normCampus = c => { const t = String(c == null ? '' : c).trim(); return /龜山/.test(t) ? '龜山校' : /北大/.test(t) ? '北大校' : t; };
  const unifyCls = (cls, campus) => {
    const raw = String(cls == null ? '' : cls).trim(), u = CLS_BY_CAMPUS[normCampus(campus)];
    const c = raw.replace(/[\s\u3000]/g, '').replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).toUpperCase();
    if (!u) return raw;
    return !c || /^(國中?三(年級)?|國3|九年級?|9年級?|三年級|初三)班?$/.test(c) || /^(國中?三|國3|九年級?|9年級?)[AB]班?$/.test(c) ? u : raw;
  };
  const S = { students: [], teachers: [], loaded: false, filter: { campus: '', cls: '', q: '' }, edit: '', sure: '', added: [], addMsg: '', tab: 'students', pw: '', imp: null, addSubs: [], bulkSubs: [], conf: null };
  const api = (a, p) => AstApi.call(a, p);
  const opt = (v, t, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`;
  const isAdmin = () => state.user && state.user.role === 'admin';
  const dayText = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const errText = r => AstApi.message(r);
  const byName = (a, b) => (a.cls || '').localeCompare(b.cls || '', 'zh-Hant') || a.name.localeCompare(b.name, 'zh-Hant');

  S.ensureStudents = async function (force) {
    if (S.loaded && !force) return { ok: true };
    const r = await api('students.list');
    if (r.ok) { S.students = r.students; S.defPin = r.defaultPin || ''; S.loaded = true; }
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
    if (isAdmin()) tabs.push(['teachers', '老師帳號', '#staff-teachers'], ['settings', '網站設定', '#staff-settings']);
    return tabs.map(t => `<a class="chip" href="${t[2]}" aria-current="${S.tab === t[0]}">${t[1]}</a>`).join('');
  }

  // ---------- 學生名單 ----------
  // 開放科目的勾選框。cur 是代號陣列，空的代表五科全開。
  const subBoxes = (attrs, cur, dis) => `<span class="subbox" ${attrs}>` + SUBS5.map(p =>
    `<label><input type="checkbox" value="${p[0]}"${(!cur || !cur.length || cur.includes(p[0])) ? ' checked' : ''}${dis ? ' disabled' : ''}>${p[1]}</label>`).join('') + '</span>';
  // 讀勾選結果：五科全勾回 []（全部開放），一科都沒勾回 null（不接受）
  const readBoxes = root => {
    if (!root) return [];
    const on = [...root.querySelectorAll('input[type=checkbox]')].filter(x => x.checked).map(x => x.value);
    return on.length === 0 ? null : on.length === SUBS5.length ? [] : on;
  };
  const NO_SUB = '開放科目至少要勾一科。要讓學生完全不能用，請按「停用」。';
  function visible() {
    const f = S.filter, all = S.students.slice().sort(byName);
    const campuses = [...new Set(CAMPUS.concat(all.map(s => s.campus).filter(Boolean)))];
    const l1 = all.filter(s => !f.campus || s.campus === f.campus);
    const classes = [...new Set(l1.map(s => s.cls).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    const list = l1.filter(s => (!f.cls || s.cls === f.cls) && (!f.q || s.name.includes(f.q)));
    return { all, campuses, classes, list };
  }
  // 匯入時「只匯入國三」用：班級、年級都沒寫的也算國三（會照分校填國三A／國三B）；其餘跟排行榜用同一套年級判斷
  const isG9 = r => !(r.grade || r.cls) || AstApi.gradeOf(clsOf(r)) === 9 || /國三|國3|九年|9年|九上|九下/.test(r.grade + ' ' + r.cls) || /^(9|九)$/.test(r.grade) || /^9\d{2}$|^9[-－]|^九/.test(r.cls);
  const clsOf = r => r.grade && r.cls && !r.cls.includes(r.grade) ? r.grade + r.cls : (r.cls || r.grade);   // 年級和班級分兩欄時接起來
  const impRows = () => !S.imp ? [] : (S.imp.g9 && S.imp.only9 ? S.imp.rows.filter(isG9) : S.imp.rows);
  // ---- 需要注意的學生：把原因一條一條列出來 ----
  const daysSince = t => { const d = new Date(String(t).replace(' ', 'T')); return isNaN(d) ? null : Math.floor((Date.now() - d.getTime()) / 86400000); };
  const WATCH_RULES = ['帳號開通滿 3 天還沒登入過', '超過 7 天沒上線', '最近一次弱點檢測答對不到六成', '錯題本累積 10 題以上還沒訂正', '開通滿 7 天，作答不到 10 題'];
  function watchOf(s) {
    if (!s.active) return [];
    const sum = s.sum || {}, why = [], age = s.created ? daysSince(s.created) : null, idle = s.last ? daysSince(s.last) : null;
    if (!s.last) { if (age != null && age >= 3) why.push([3, `帳號開通 ${age} 天了，還沒登入過`]); }
    else if (idle != null && idle >= 7) why.push([2, `已經 ${idle} 天沒上線（最後一次 ${String(s.last).slice(0, 10)}）`]);
    if (s.test && s.test.total && s.test.right / s.test.total < 0.6) why.push([3, `最近一次檢測「${s.test.title}」答對 ${s.test.right}／${s.test.total}，不到六成${s.test.day ? '（' + s.test.day + '）' : ''}`]);
    if ((sum.redo || 0) >= 10) why.push([2, `錯題本有 ${sum.redo} 題還沒訂正`]);
    if (s.last && age != null && age >= 7 && (sum.done || 0) < 10) why.push([1, `開通 ${age} 天，只作答了 ${sum.done || 0} 題`]);
    return why;
  }
  function watchHTML() {
    if (!S.loaded) return '';
    const f = S.filter;
    const rows = S.students.filter(s => !f.campus || s.campus === f.campus).map(s => ({ s, why: watchOf(s) })).filter(x => x.why.length)
      .sort((a, b) => b.why.reduce((m, w) => m + w[0], 0) - a.why.reduce((m, w) => m + w[0], 0) || byName(a.s, b.s));
    return `<section class="sec watch"><h2>需要注意的學生<span>${rows.length ? `${f.campus ? f.campus + ' ' : ''}共 ${rows.length} 位` : '目前沒有'}</span></h2>
      ${rows.length ? `<div class="watchlist">${rows.map(x => `<div class="witem"><div><a href="#staff-student-${x.s.id}"><b>${esc(x.s.name)}</b></a><small>${esc(x.s.campus || '')} ${esc(x.s.cls || '')}</small></div>
        <ul>${x.why.map(w => `<li>${esc(w[1])}</li>`).join('')}</ul><a class="mini" href="#staff-student-${x.s.id}">看狀況</a></div>`).join('')}</div>`
        : `<p class="wk-empty">${S.students.length ? '名單上的學生目前都沒有碰到下面的條件。' : '還沒有學生。'}</p>`}
      <p class="hint">列入的條件：${WATCH_RULES.join('；')}。停用的帳號不列。點學生姓名可以看他每個單元的狀況。</p></section>`;
  }
  // 匯入預覽上的班級：沒寫就用表單上的；有寫的照「龜山校＝國三A、北大校＝國三B」換過再顯示
  function impCls(r) {
    const c = clsOf(r);
    if (!c) return '（用上面選的）';
    if (r.campus) return unifyCls(c, r.campus);
    return unifyCls(c, CAMPUS[0]) !== String(c).trim() ? '國三A 或國三B（看上面選的分校）' : c;
  }
  function importHTML() {
    const m = S.imp;
    if (!m) return '';
    const rows = impRows(), n9 = m.rows.filter(isG9).length;
    const head = m.rows.length
      ? `<p><b>${esc(m.source)}</b>　讀到 ${m.rows.length} 位學生${m.header ? '' : '（沒有標題列，照「姓名、班級、分校、密碼、開放科目」的順序讀）'}</p>`
      : `<p><b>${esc(m.source)}</b>　讀不到學生姓名。第一列請寫欄位名稱，至少要有「姓名」這一欄。</p>`;
    const g9 = m.g9 ? `<label class="subbox"><span><input type="checkbox" id="impG9"${m.only9 ? ' checked' : ''}></span>只匯入國三（${n9} 位）</label>` : '';
    const show = rows.slice(0, 8);
    const table = show.length ? `<table><thead><tr><th>姓名</th><th>班級</th><th>分校</th><th>密碼</th>${isAdmin() ? '<th>開放科目</th>' : ''}</tr></thead><tbody>${show.map(r =>
      `<tr><td>${esc(r.name)}</td><td>${esc(impCls(r))}</td><td>${esc(normCampus(r.campus) || '（用上面選的）')}</td><td>${esc(r.pin || (S.defPin ? '預設 ' + S.defPin : '自動產生'))}</td>${isAdmin() ? `<td>${esc(r.subs || '（用上面勾的）')}</td>` : ''}</tr>`).join('')}</tbody></table>
      ${rows.length > show.length ? `<p class="hint">只列出前 ${show.length} 位，其餘 ${rows.length - show.length} 位會一起建立。</p>` : ''}` : '';
    return `<div class="impbox">${head}${g9}${table}
      <div class="improw">${rows.length ? `<button type="button" class="btn" data-act="impgo">建立這 ${rows.length} 位的帳號</button>` : ''}<button type="button" class="mini" data-act="impno">取消</button></div></div>`;
  }
  function studentsHTML() {
    const f = S.filter, { all, campuses, classes, list } = visible(), admin = isAdmin();
    const row = s => {
      const sum = s.sum || {}, rk = rankOf(levelOf(sum.xp || 0));
      if (S.edit === s.id) return `<tr class="editing"><td><input data-e="cls" value="${esc(s.cls)}" aria-label="班級" size="6"></td>
        <td><input data-e="name" value="${esc(s.name)}" aria-label="姓名" size="6"></td>
        <td><input data-e="pin" value="${esc(s.pin)}" aria-label="密碼，4 到 8 位數字" inputmode="numeric" maxlength="8" size="8"></td>
        <td colspan="5"><select data-e="campus" aria-label="分校">${campuses.map(c => opt(c, c, s.campus)).join('')}</select>${admin ? '<div>' + subBoxes('data-subs aria-label="開放科目"', s.subs) + '</div>' : ''}</td>
        <td class="act"><button type="button" class="mini" data-act="save" data-id="${s.id}">儲存</button><button type="button" class="mini" data-act="cancel">取消</button></td></tr>`;
      return `<tr class="${s.active ? '' : 'off'}"><td>${esc(s.cls || '')}<small>${esc(s.campus || '')}</small></td>
        <td><a href="#staff-student-${s.id}">${esc(s.name)}</a></td><td class="num pin">${esc(s.pin)}</td>
        <td><span class="rank" style="--rc:${rk.color}"><i></i>${rk.name}</span><small>${sum.xp || 0} 經驗</small></td>
        <td class="num">${sum.done || 0}</td><td class="num${sum.redo ? ' warn' : ''}">${sum.redo || 0}</td><td class="num">${sum.tests || 0}</td>
        <td>${esc(subsText(s.subs))}</td>
        <td class="act"><a class="mini" href="#staff-student-${s.id}">看狀況</a><button type="button" class="mini" data-act="edit" data-id="${s.id}">編輯</button>
        <button type="button" class="mini" data-act="toggle" data-id="${s.id}">${s.active ? '停用' : '啟用'}</button>
        <button type="button" class="mini${S.sure === s.id ? ' danger' : ''}" data-act="del" data-id="${s.id}">${S.sure === s.id ? '確定刪除' : '刪除'}</button></td></tr>`;
    };
    const sheet = list.map(s => [s.campus, s.cls, s.name, s.pin, subsText(s.subs)].join('\t')).join('\n');
    const addedHTML = S.added.length ? `<div class="addedbox"><p class="hint">剛建立 ${S.added.length} 位。把密碼抄給學生，或從下面複製整份名單。</p>
      ${S.defPin && S.added.some(s => s.pin !== S.defPin) ? `<p class="hint">密碼不是 ${esc(S.defPin)} 的，是自己指定的，或是跟別人同名所以另外給了一組。</p>` : ''}<ul class="pins">${S.added.map(s => `<li><span>${esc(s.cls || '')} ${esc(s.name)}</span><b>${esc(s.pin)}</b></li>`).join('')}</ul></div>` : '';
    return `${watchHTML()}<section class="sec"><h2>新增學生<span>貼上姓名，或匯入名單檔</span></h2>
      <div class="addform"><select id="adCampus" aria-label="分校">${campuses.map(c => opt(c, c, S.lastCampus || campuses[0])).join('')}</select>
      <input id="adCls" type="text" placeholder="班級，例如 國三A" aria-label="班級" value="${esc(S.lastCls == null ? (CLS_BY_CAMPUS[S.lastCampus || campuses[0]] || '國三') : S.lastCls)}">
      ${admin ? `<div class="subbox" id="adSubs"><span>開放科目</span>${subBoxes('', S.addSubs)}</div>` : ''}
      <textarea id="adNames" rows="5" aria-label="學生姓名，一行一位" placeholder="一行寫一位學生的姓名&#10;想自己指定密碼，就在姓名後面加逗號和 4 到 8 位數字&#10;也可以直接從 Excel 把整塊名單複製貼上"></textarea>
      <div class="improw"><button type="button" class="btn" data-act="add">建立帳號</button>
      <button type="button" class="btn ghost" data-act="pick">匯入名單檔（Excel、CSV）</button>
      <button type="button" class="mini" data-act="tpl">下載範本</button>
      <input type="file" id="adFile" accept=".xlsx,.xls,.csv,.txt" hidden aria-label="名單檔"></div></div>
      <p class="hint">國三的班級全亞斯大統一：龜山校是國三A，北大校是國三B。選了分校會自動帶入，匯入名單時班級沒寫或只寫「國三」，也會照分校填。</p>
      <p class="hint" role="status">${esc(S.addMsg)}</p>${importHTML()}${addedHTML}</section>
    <section class="sec"><h2>學生名單<span>共 ${all.length} 位，目前顯示 ${list.length} 位</span></h2>
      <div class="filters"><select data-f="campus" aria-label="分校">${opt('', '全部分校', f.campus)}${campuses.map(c => opt(c, c, f.campus)).join('')}</select>
      <select data-f="cls" aria-label="班級">${opt('', '全部班級', f.cls)}${classes.map(c => opt(c, c, f.cls)).join('')}</select>
      <input data-f="q" type="search" placeholder="找姓名" aria-label="找姓名" value="${esc(f.q)}"></div>
      ${admin && list.length ? `<div class="bulkrow" id="bkRow"><span>把目前顯示的 ${list.length} 位，開放科目一起設成</span>${subBoxes('id="bkSubs"', S.bulkSubs)}
        <button type="button" class="mini${S.sure === 'bulk' ? ' danger' : ''}" data-act="bulk">${S.sure === 'bulk' ? `確定套用到 ${list.length} 位` : '套用'}</button></div>` : ''}
      ${list.length ? `<div class="tablewrap"><table class="stu"><thead><tr><th>班級</th><th>姓名</th><th>密碼</th><th>等級</th><th>作答</th><th>待訂正</th><th>檢測</th><th>開放科目</th><th>操作</th></tr></thead>
      <tbody>${list.map(row).join('')}</tbody></table></div>
      <details class="copybox"><summary>整份名單，可以複製貼到 Excel 或 LINE</summary><textarea readonly rows="6" aria-label="名單文字">${esc('分校\t班級\t姓名\t密碼\t開放科目\n' + sheet)}</textarea></details>`
      : `<p class="wk-empty">${all.length ? '這個條件下沒有學生。' : '還沒有學生。在上面貼上姓名或匯入名單檔。' + (S.defPin ? `新學生的密碼預設是 ${S.defPin}。` : '每個人會拿到一組 4 位數密碼。')}</p>`}
      <p class="hint">學生用「姓名＋密碼」登入。${S.defPin ? `新學生的密碼預設是 ${esc(S.defPin)}，${isAdmin() ? '要換預設值，到「網站設定」改；' : '要換預設值請找主任；'}` : '新學生的密碼自動產生 4 位數；'}想個別指定，在姓名後面加逗號和 4 到 8 位數字，或按「編輯」改。同名的學生密碼不能一樣，第二位會自動換一組。${admin ? '開放科目由主任設定，沒開放的科目學生點不進去；老師新增的學生先五科全開。' : '開放科目由主任設定。'}停用的帳號不能登入，紀錄還留著；刪除會連練功和檢測紀錄一起清掉。</p></section>`;
  }

  // ---- 名單檔：Excel、CSV、從試算表貼上的表格，都先變成二維陣列再找欄位 ----
  const HEADS = { name: ['姓名', '學生姓名', '學生', '名字', '中文姓名'], cls: ['班級', '班別', '年班'], grade: ['年級', '年段'], campus: ['分校', '校區', '校別'], pin: ['密碼', '登入密碼', 'PIN'], subs: ['開放科目', '科目', '補習科目', '報名科目'] };
  function tableToRows(tbl) {
    tbl = tbl.map(r => r.map(c => String(c == null ? '' : c).trim())).filter(r => r.some(c => c));
    let hi = -1, map = {};
    for (let i = 0; i < Math.min(5, tbl.length) && hi < 0; i++) {
      const m = {};
      tbl[i].forEach((c, j) => { const k = c.replace(/\s/g, '').toUpperCase(); for (const h in HEADS) if (m[h] == null && HEADS[h].includes(k)) m[h] = j; });
      if (m.name != null) { hi = i; map = m; }
    }
    if (hi < 0) map = { name: 0, cls: 1, campus: 2, pin: 3, subs: 4 };
    const rows = [];
    tbl.slice(hi + 1).forEach(r => {
      const g = k => map[k] != null ? (r[map[k]] || '') : '';
      const name = g('name');
      if (!name) return;
      let pin = g('pin').replace(/\.0+$/, '');
      if (/^\d{1,3}$/.test(pin)) pin = ('0000' + pin).slice(-4);   // Excel 把 0042 存成 42 的情況
      rows.push({ name, cls: g('cls'), grade: g('grade'), campus: g('campus'), pin, subs: g('subs') });
    });
    return { rows, header: hi >= 0 };
  }
  function parseCSV(text) {
    const first = text.split(/\r?\n/, 1)[0] || '';
    const sep = (first.match(/\t/g) || []).length >= (first.match(/,/g) || []).length && first.includes('\t') ? '\t' : ',';
    const out = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && cell === '') q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); out.push(row); }
    return out;
  }
  const loadXLSX = () => window.XLSX ? Promise.resolve() : new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload = () => ok(); s.onerror = () => no(new Error('xlsx'));
    document.head.appendChild(s);
  });
  async function readRoster(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    if ((buf[0] === 0x50 && buf[1] === 0x4b) || (buf[0] === 0xd0 && buf[1] === 0xcf)) {      // xlsx 是 zip，xls 是 OLE
      await loadXLSX();
      const wb = XLSX.read(buf, { type: 'array' });
      return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    }
    let text = new TextDecoder('utf-8').decode(buf);
    if (text.includes('\uFFFD')) { try { text = new TextDecoder('big5').decode(buf); } catch (e) {} }   // 舊版 Excel 存的 CSV 是 Big5
    return parseCSV(text.replace(/^\uFEFF/, ''));
  }
  function setImport(tbl, source) {
    const t = tableToRows(tbl);
    const n9 = t.rows.filter(isG9).length;
    S.imp = { rows: t.rows, header: t.header, source, g9: n9 > 0 && n9 < t.rows.length, only9: true };
    S.added = []; S.addMsg = '';
  }
  async function pickFile(file) {
    if (!file) return;
    S.addMsg = '讀取中…'; draw();
    try { setImport(await readRoster(file), file.name); }
    catch (e) { S.imp = null; S.addMsg = e && e.message === 'xlsx' ? '讀 Excel 的元件載入不了，請檢查網路，或把檔案另存成 CSV 再匯入。' : '這個檔案讀不出來，請確認是 Excel 或 CSV 檔。'; }
    draw();
  }
  function downloadTemplate() {
    const csv = '\uFEFF姓名,班級,分校,密碼,開放科目\r\n王小明,國三A,龜山校,,\r\n陳小華,國三A,龜山校,,數學、自然\r\n林大同,國三B,北大校,,國文、英語、數學\r\n';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = '學生名單範本.csv';
    document.body.appendChild(a); a.click(); a.remove();
  }
  // 送出一批學生。超過 200 位就分批送。
  async function sendStudents(items) {
    const added = [], bad = [];
    for (let i = 0; i < items.length; i += 200) {
      const part = items.slice(i, i + 200);
      const r = await api('students.add', { items: part });
      if (!r.ok) return { ok: false, r, added };
      added.push(...r.added);
      (r.errors || []).forEach(e => bad.push(`「${part[e.i].name || '空白'}」${errText(e)}`));
    }
    return { ok: true, added, bad };
  }
  async function finishAdd(res) {
    if (!res.ok) { S.addMsg = (res.added.length ? `已建立 ${res.added.length} 位，後面的沒送出去：` : '') + errText(res.r); S.added = res.added; }
    else { S.added = res.added; S.addMsg = res.bad.length ? `有 ${res.bad.length} 位沒建立：${res.bad.join(' ')}` : ''; }
    S.loaded = false;
    await S.ensureStudents(true);
    draw();
  }
  function formDefaults() {
    const campus = $('adCampus').value, cls = $('adCls').value.trim();
    S.lastCampus = campus; S.lastCls = cls;
    const subs = isAdmin() ? readBoxes($('adSubs')) : undefined;
    if (subs) S.addSubs = subs;
    return { campus, cls, subs };
  }
  async function addStudents() {
    const d = formDefaults(), text = $('adNames').value;
    if (d.subs === null) { S.addMsg = NO_SUB; return draw(); }
    if (text.includes('\t')) { setImport(parseCSV(text), '貼上的表格'); $('adNames').value = ''; return draw(); }   // 從 Excel 貼上的整塊名單
    const lines = text.split(/\n/).map(x => x.trim()).filter(Boolean);
    if (!lines.length) { S.addMsg = '先在框裡寫學生姓名，一行一位。'; return draw(); }
    const items = lines.map(l => { const m = l.split(/[,，]/).map(x => x.trim()); const it = { name: m[0], pin: m[1] || '', cls: unifyCls(d.cls, d.campus), campus: d.campus }; if (d.subs) it.subs = d.subs; return it; });
    S.imp = null;
    await finishAdd(await sendStudents(items));
  }
  async function importGo() {
    const d = formDefaults();
    if (d.subs === null) { S.addMsg = NO_SUB; return draw(); }
    const items = impRows().map(r => {
      const campus = normCampus(r.campus) || d.campus;
      const it = { name: r.name, pin: r.pin, cls: unifyCls(clsOf(r) || d.cls, campus), campus };
      if (isAdmin()) it.subs = r.subs ? r.subs : d.subs;
      return it;
    });
    S.imp = null; S.addMsg = `建立中，共 ${items.length} 位…`; draw();
    await finishAdd(await sendStudents(items));
  }
  async function bulkSubs() {
    const subs = readBoxes($('bkSubs'));
    if (subs === null) { S.addMsg = NO_SUB; S.sure = ''; return draw(); }
    S.bulkSubs = subs;
    if (S.sure !== 'bulk') { S.sure = 'bulk'; return draw(); }
    S.sure = '';
    const ids = visible().list.map(s => s.id);
    const r = await api('students.subs', { ids, subs });
    S.addMsg = r.ok ? `已把 ${r.n} 位的開放科目設成：${subsText(subs)}。` : errText(r);
    await S.ensureStudents(true);
    draw();
  }
  async function studentAct(act, id, tr) {
    S.addMsg = '';
    if (act === 'pick') { $('adFile').value = ''; return $('adFile').click(); }
    if (act === 'tpl') return downloadTemplate();
    if (act === 'impno') { S.imp = null; return draw(); }
    if (act === 'impgo') return importGo();
    if (act === 'bulk') return bulkSubs();
    if (act === 'edit') { S.edit = id; S.sure = ''; return draw(); }
    if (act === 'cancel') { S.edit = ''; return draw(); }
    if (act === 'save') {
      const patch = {};
      tr.querySelectorAll('[data-e]').forEach(el => { patch[el.dataset.e] = el.value.trim(); });
      if ('cls' in patch && 'campus' in patch) patch.cls = unifyCls(patch.cls, patch.campus);   // 換分校時，國三A／國三B 跟著換
      const box = tr.querySelector('[data-subs]');
      if (box) { const subs = readBoxes(box); if (subs === null) { S.addMsg = NO_SUB; return draw(); } patch.subs = subs; }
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
    const item = p => `<div class="pitem"><div><b>${esc(p.title)}</b><small>${p.items.length} 題　卷號 ${p.code}</small></div>
         <div class="pbtns">${p.pdf ? pdfLink(p.pdf, '題目卷') : ''}${p.sol ? pdfLink(p.sol, '詳解本') : ''}<a class="btn" href="#exam-${p.code}">掃描對答</a></div></div>`;
    // 累積範圍卷（book 8）：跨冊、自然還跨生物和理化，另外排在最前面
    const range = papers.filter(p => p.book === 8).sort((a, b) => a.code - b.code);
    if (range.length) h += `<h3 class="wk-sub">累積範圍卷</h3>
      <p class="hint" style="margin:0 0 12px">第 1～2 冊、第 1～3 冊、第 1～4 冊各一張，暑假用來看國一、國二的內容哪裡還沒補起來。自然的 1～2 冊是生物，1～3、1～4 冊加上理化。</p>
      <div class="plist">${range.map(item).join('')}</div>`;
    for (const sk of order) {
      const ps = papers.filter(p => p.book !== 8 && (p.sub || '') === sk).sort((a, b) => a.code - b.code);
      if (!ps.length) continue;
      h += `<h3 class="wk-sub">${esc(subs[sk] || '樣卷')}</h3><div class="plist">` + ps.map(item).join('') + '</div>';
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

  // ---------- 網站設定（主任）：通關密碼、學生預設密碼 ----------
  function settingsHTML() {
    const c = S.conf;
    if (!c) return `<section class="sec"><h2>網站設定<span>只有主任看得到這一頁</span></h2><p class="hint" role="status">${esc(S.addMsg || '讀取中…')}</p></section>`;
    return `<section class="sec"><h2>通關密碼<span>只有主任看得到這一頁</span></h2>
      <div class="addform"><input id="cfSite" type="text" value="${esc(c.siteCode)}" maxlength="20" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="空白＝不設通關密碼" aria-label="通關密碼">
      <button type="button" class="btn" data-xact="site">儲存通關密碼</button></div>
      <p class="hint">${c.siteCode ? `現在的通關密碼是 ${esc(c.siteCode)}。` : '現在沒有設通關密碼，打開網站會直接到登入頁。'}進網站要先打這一組，過了才到登入頁，全補習班共用。可以用 2 到 20 個英文、數字或中文，不分大小寫。清空再按儲存，就不設這一關。</p>
      <p class="hint">改了之後，每台手機和電腦下次登入都要打新的那一組，已經登入的人不受影響。忘記的話，打開試算表「設定」分頁的「通關密碼」那一列就看得到。${AstApi.mode === 'local' ? '預覽版進站用的是固定的那一組，這裡改了只是讓你試操作，正式站改了馬上生效。' : ''}</p></section>
    <section class="sec"><h2>學生預設密碼</h2>
      <div class="addform"><input id="cfPin" type="text" inputmode="numeric" value="${esc(c.defaultPin)}" maxlength="8" autocomplete="off" placeholder="空白＝每人自動產生" aria-label="學生預設密碼">
      <button type="button" class="btn" data-xact="pin">儲存預設密碼</button></div>
      <p class="hint">${c.defaultPin ? `現在是 ${esc(c.defaultPin)}。` : '現在沒有設，新學生每人自動產生一組 4 位數。'}新增學生時沒有另外指定密碼，就用這一組。要 4 到 8 位數字。清空再按儲存，就改成每人自動產生一組 4 位數。只影響之後新增的學生，原本學生的密碼不會變。</p></section>
    <p class="hint" id="cfMsg" role="status">${esc(S.addMsg)}</p>`;
  }
  async function settingsAct(act) {
    $('cfMsg').textContent = '儲存中…';
    const r = await api('settings.set', act === 'site' ? { siteCode: $('cfSite').value } : { defaultPin: $('cfPin').value });
    if (!r.ok) { if ($('cfMsg')) $('cfMsg').textContent = errText(r); return; }   // 沒存成功：留著剛剛打的字讓他改
    S.conf = { siteCode: r.siteCode || '', defaultPin: r.defaultPin || '' };
    S.defPin = S.conf.defaultPin; S.loaded = false;
    if (act === 'site' && AstApi.mode === 'remote') { AstApi.setSite(S.conf.siteCode); AstApi.siteOn(!!S.conf.siteCode); }   // 這台裝置直接記新的，主任自己不用重打
    S.addMsg = act === 'site' ? (S.conf.siteCode ? `通關密碼改成 ${S.conf.siteCode} 了，記得告訴學生和老師。` : '通關密碼拿掉了，打開網站會直接到登入頁。')
      : (S.conf.defaultPin ? `預設密碼改成 ${S.conf.defaultPin} 了。` : '預設密碼拿掉了，之後的新學生每人自動產生一組。');
    if (S.tab === 'settings') draw();
  }

  function draw() {
    $('stTabs').innerHTML = tabsHTML();
    const keep = S.tab === 'students' && $('adNames') ? $('adNames').value : '';
    $('stBody').innerHTML = S.tab === 'scan' ? scanHTML() : S.tab === 'teachers' ? teachersHTML() : S.tab === 'settings' ? settingsHTML() : studentsHTML();
    if (keep && S.addMsg && $('adNames')) $('adNames').value = keep;
  }
  window.renderStaff = async function (tab, arg) {
    if (tab === 'student') return viewStudent(arg);
    S.tab = (tab === 'teachers' || tab === 'settings') && isAdmin() ? tab : tab === 'scan' ? 'scan' : 'students';
    if (S.tab === 'settings') S.conf = null;
    S.edit = ''; S.sure = ''; S.pw = ''; S.addMsg = '';
    state.view = null;
    $('stFoot').textContent = AstApi.mode === 'local' ? '預覽版：名單和紀錄都存在這台裝置上。正式站會存進 Google 試算表，每位老師和學生用自己的帳號登入。' : '資料存在亞斯大的 Google 試算表。';
    show('staff');
    draw();
    if (S.tab === 'students') { const r = await S.ensureStudents(true); if (!r.ok) S.addMsg = errText(r); draw(); }
    if (S.tab === 'teachers') { const r = await api('teachers.list'); if (r.ok) S.teachers = r.teachers; else S.addMsg = errText(r); draw(); }
    if (S.tab === 'settings') { const r = await api('settings.get'); if (r.ok) S.conf = { siteCode: r.siteCode || '', defaultPin: r.defaultPin || '' }; else S.addMsg = errText(r); if (S.tab === 'settings') draw(); }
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
    const b = e.target.closest('#stBody [data-act]'), t = e.target.closest('#stBody [data-tact]'), x = e.target.closest('#stBody [data-xact]');
    if (x) settingsAct(x.dataset.xact);
    else if (b) { if (b.dataset.act === 'add') addStudents(); else studentAct(b.dataset.act, b.dataset.id, b.closest('tr')); }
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
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'adFile') pickFile(t.files && t.files[0]);
    else if (t.id === 'adCampus' && $('adCls')) $('adCls').value = unifyCls($('adCls').value, t.value);   // 選分校，班級自動帶國三A／國三B
    else if (t.id === 'impG9' && S.imp) { S.imp.only9 = t.checked; draw(); }
    else if (t.closest && t.closest('#adSubs')) { const v = readBoxes($('adSubs')); if (v) S.addSubs = v; }
    else if (t.closest && t.closest('#bkSubs') && S.sure === 'bulk') { S.sure = ''; S.bulkSubs = readBoxes($('bkSubs')) || S.bulkSubs; draw(); }
  });
  S.unifyCls = unifyCls;
  window.Staff = S;
})();
