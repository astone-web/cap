/* 帳號與後台的資料層。介面見 docs/API.md。
   AST_CONFIG.api 有填網址 → 打 Google Apps Script（正式站）；沒填 → 資料存在這台裝置（預覽版）。 */
(function () {
  'use strict';
  const cfg = window.AST_CONFIG || {};
  const SKEY = 'ast-cap-session-v1', DBKEY = 'ast-cap-db-v1', SITEKEY = 'ast-cap-site-v1';
  const ls = {
    get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const nowText = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${today()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const cleanName = s => String(s == null ? '' : s).replace(/[\s\u3000]+/g, ' ').trim();
  const emptySum = () => ({ xp: 0, done: 0, redo: 0, m2: 0, m3: 0, tests: 0 });

  // ---------- 預覽版：資料放在這台裝置 ----------
  const mem = { db: null };
  function db() {
    if (!mem.db) mem.db = ls.get(DBKEY) || { students: [], teachers: [], prog: {}, tests: {}, seq: { s: 0, t: 0 } };
    return mem.db;
  }
  const commit = () => { ls.set(DBKEY, mem.db); };
  async function sha(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  const pubT = t => ({ id: t.id, name: t.name, role: t.role, campus: t.campus, active: t.active });
  // 開放科目：代號或中文都收，整理成固定順序；五科全選或空白都存成 []（全部開放）
  const SUBS = [['chinese', '國文'], ['english', '英語'], ['math', '數學'], ['science', '自然'], ['social', '社會']];
  const SUB_ALIAS = { '英文': 'english', '國語': 'chinese', '理化': 'science', '生物': 'science', '地科': 'science', '地理': 'social', '歷史': 'social', '公民': 'social' };
  // 預覽版的網站設定（正式站存在試算表「設定」分頁）。預覽版進站用的是打包時固定的那一組，這裡的通關密碼只是讓主任試操作。
  const conf = () => { const d = db(); return d.conf || (d.conf = { siteCode: 'ast', defaultPin: '1234' }); };
  const subsNorm = v => {
    const list = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[、,，;；\s\/|]+/), on = {};
    list.forEach(x => { x = String(x || '').trim(); if (SUB_ALIAS[x]) on[SUB_ALIAS[x]] = 1; SUBS.forEach(q => { if (x === q[0] || x === q[1]) on[q[0]] = 1; }); });
    const out = SUBS.map(q => q[0]).filter(k => on[k]);
    return out.length === SUBS.length ? [] : out;
  };
  const pubS = s => ({ id: s.id, name: s.name, cls: s.cls, campus: s.campus, pin: s.pin, active: s.active, created: s.created, sum: s.sum || emptySum(), last: s.last || '', subs: s.subs || [] });
  // 同屆：從班級文字看年級，國三 9、國二 8、國一 7、看不出來 0。後端 Code.gs 的 gradeOf_ 是同一套規則，要改兩邊一起改。
  function gradeOf(cls) {
    const s = String(cls == null ? '' : cls).replace(/[\uFF10-\uFF19]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[\s\u3000]/g, '');
    for (const [g, a, b] of [[9, '三', '九'], [8, '二', '八'], [7, '一', '七']]) {
      const n = g - 6;
      if (s.includes('國' + a) || s.includes('國' + n) || s.includes('初' + a)) return g;
      if (s.includes(b + '年') || s.includes(b + '上') || s.includes(b + '下') || s.includes(a + '年')) return g;
      if (s[0] === b) return g;
      if (new RegExp('^[' + g + n + '](年|班|[-－_]|$|\\d{2}(班|$))').test(s)) return g;
    }
    return 0;
  }
  // 某一屆啟用中的學生依經驗值排名，同分同名次（1、2、2、4）
  function ranking(list, grade) {
    const out = list.filter(s => s.active && gradeOf(s.cls) === grade)
      .map(s => ({ id: s.id, seq: +String(s.id).replace(/\D/g, '') || 0, name: s.name, cls: s.cls || '', campus: s.campus || '', xp: Math.max(0, (s.sum && s.sum.xp) || 0) }))
      .sort((a, b) => (b.xp - a.xp) || (a.seq - b.seq));
    let pos = 0, prev = -1;
    out.forEach((x, i) => { if (x.xp !== prev) { pos = i + 1; prev = x.xp; } x.pos = pos; });
    out.grade = grade;
    return out;
  }
  function rankBrief(list, id) {
    const i = list.findIndex(x => x.id === id);
    if (i < 0) return { grade: list.grade, pos: 0, total: list.length, up: 0 };
    const ahead = list.slice(0, i).reverse().find(x => x.xp > list[i].xp);
    return { grade: list.grade, pos: list[i].pos, total: list.length, up: ahead ? ahead.xp - list[i].xp : 0 };
  }
  const myRank = s => rankBrief(ranking(db().students, gradeOf(s.cls)), s.id);
  function newPin(d, name, skipId) {
    for (let i = 0; i < 400; i++) {
      const pin = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
      if (!/^(\d)\1{3}$/.test(pin) && pin !== '1234' && !d.students.some(s => s.id !== skipId && s.name === name && s.pin === pin)) return pin;
    }
    return String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  }
  function who(token) {
    const m = /^local\.([st]\d+)$/.exec(token || '');
    if (!m) return null;
    const d = db(), id = m[1];
    const u = id[0] === 's' ? d.students.find(s => s.id === id) : d.teachers.find(t => t.id === id);
    if (!u || !u.active) return null;
    return { u, role: id[0] === 's' ? 'student' : u.role };
  }
  const local = {
    async ping() { return { ok: true, v: 6, hasTeacher: db().teachers.length > 0, site: false }; },
    async setup(p) {
      const d = db(), name = cleanName(p.name);
      if (d.teachers.length) return { ok: false, error: 'setup_closed' };
      if (!name) return { ok: false, error: 'bad_name' };
      if (String(p.password || '').length < 6) return { ok: false, error: 'weak_password' };
      const salt = Math.random().toString(36).slice(2, 12);
      const t = { id: 't' + (++d.seq.t), name, role: 'admin', campus: p.campus || '', active: true, salt, hash: await sha(salt + p.password) };
      d.teachers.push(t); commit();
      return { ok: true, token: 'local.' + t.id, user: pubT(t), pass: '' };
    },
    async login(p) {
      const d = db(), name = cleanName(p.name);
      if (p.role === 'teacher') {
        for (const t of d.teachers) {
          if (t.name === name && t.hash === await sha(t.salt + String(p.password || ''))) {
            if (!t.active) return { ok: false, error: 'inactive' };
            return { ok: true, token: 'local.' + t.id, user: pubT(t), pass: '' };
          }
        }
        return { ok: false, error: 'bad_login' };
      }
      const s = d.students.find(x => x.name === name && x.pin === String(p.pin || ''));
      if (!s) return { ok: false, error: 'bad_login' };
      if (!s.active) return { ok: false, error: 'inactive' };
      s.last = nowText(); commit();
      return { ok: true, token: 'local.' + s.id, user: pubS(s), rank: myRank(s), pass: '', progress: d.prog[s.id] || { xp: 0, q: {} }, tests: d.tests[s.id] || [] };
    },
    async me(p) {
      const w = who(p.token);
      if (!w) return { ok: false, error: 'auth' };
      const d = db();
      if (w.role === 'student') return { ok: true, user: pubS(w.u), rank: myRank(w.u), pass: '', progress: d.prog[w.u.id] || { xp: 0, q: {} }, tests: d.tests[w.u.id] || [] };
      return { ok: true, user: pubT(w.u), pass: '' };
    },
    async saveProgress(p) {
      const w = who(p.token);
      if (!w || w.role !== 'student') return { ok: false, error: 'auth' };
      const d = db();
      d.prog[w.u.id] = { xp: p.progress.xp || 0, q: p.progress.q || {} };
      w.u.sum = Object.assign(emptySum(), p.sum || {}); w.u.last = nowText(); commit();
      return { ok: true, rank: myRank(w.u) };
    },
    async rank(p) {
      const w = who(p.token);
      if (!w) return { ok: false, error: 'auth' };
      const stu = w.role === 'student', grade = stu ? gradeOf(w.u.cls) : (p.grade == null ? 9 : (parseInt(p.grade, 10) || 0));
      const list = ranking(db().students, grade), mine = stu ? list.findIndex(x => x.id === w.u.id) : -1;
      const pub = (x, i) => Object.assign({ pos: x.pos, name: x.name, cls: x.cls, campus: x.campus, xp: x.xp }, i === mine ? { me: true } : {});
      const out = { ok: true, grade, total: list.length, top: (stu ? list.slice(0, 30) : list).map(pub) };
      if (stu) {
        out.me = rankBrief(list, w.u.id);
        if (mine >= 30) { const from = Math.max(30, mine - 2); out.near = list.slice(from, mine + 3).map((x, k) => pub(x, from + k)); }
      }
      return out;
    },
    async 'students.list'(p) {
      const w = who(p.token);
      if (!w || w.role === 'student') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const d = db();
      return { ok: true, defaultPin: conf().defaultPin, students: d.students.map(s => {
        const o = pubS(s), last = (d.tests[s.id] || []).slice().sort((a, b) => a.k - b.k).pop();
        o.test = last ? { k: last.k, title: last.title, right: last.right, total: last.total, day: last.day } : null;
        return o;
      }) };
    },
    async 'students.add'(p) {
      const w = who(p.token);
      if (!w || w.role === 'student') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const d = db(), added = [], errors = [];
      (p.items || []).forEach((it, i) => {
        const name = cleanName(it.name);
        if (!name) return errors.push({ i, error: 'bad_name' });
        let pin = it.pin == null || it.pin === '' ? '' : String(it.pin);
        if (pin && !/^\d{4,8}$/.test(pin)) return errors.push({ i, error: 'bad_pin' });
        if (pin && d.students.some(s => s.name === name && s.pin === pin)) return errors.push({ i, error: 'dup' });
        const def = conf().defaultPin;
        if (!pin) pin = def && !d.students.some(s => s.name === name && s.pin === def) ? def : newPin(d, name);   // 預設密碼；沒設、或同名的人用掉了才另外產生
        const s = { id: 's' + (++d.seq.s), name, cls: cleanName(it.cls), campus: cleanName(it.campus), pin, active: true, created: today(), sum: emptySum(), last: '',
          subs: w.role === 'admin' && it.subs != null ? subsNorm(it.subs) : [] };
        d.students.push(s); added.push(pubS(s));
      });
      commit();
      return { ok: true, added, errors };
    },
    async 'students.update'(p) {
      const w = who(p.token);
      if (!w || w.role === 'student') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const d = db(), s = d.students.find(x => x.id === p.id), pt = p.patch || {};
      if (!s) return { ok: false, error: 'not_found' };
      const name = pt.name != null ? cleanName(pt.name) : s.name, pin = pt.pin != null ? String(pt.pin) : s.pin;
      if (!name) return { ok: false, error: 'bad_name' };
      if (!/^\d{4,8}$/.test(pin)) return { ok: false, error: 'bad_pin' };
      if (pt.subs != null && w.role !== 'admin') return { ok: false, error: 'forbidden' };
      if (d.students.some(x => x.id !== s.id && x.name === name && x.pin === pin)) return { ok: false, error: 'dup' };
      s.name = name; s.pin = pin;
      if (pt.cls != null) s.cls = cleanName(pt.cls);
      if (pt.campus != null) s.campus = cleanName(pt.campus);
      if (pt.active != null) s.active = !!pt.active;
      if (pt.subs != null) s.subs = subsNorm(pt.subs);
      commit();
      return { ok: true, student: pubS(s) };
    },
    async 'students.subs'(p) {
      const w = who(p.token);
      if (!w || w.role !== 'admin') return { ok: false, error: w ? 'forbidden' : 'auth' };
      if (!Array.isArray(p.ids)) return { ok: false, error: 'bad_request' };
      const d = db(), subs = subsNorm(p.subs);
      let n = 0;
      d.students.forEach(s => { if (p.ids.includes(s.id)) { s.subs = subs; n++; } });
      commit();
      return { ok: true, n };
    },
    async 'students.remove'(p) {
      const w = who(p.token);
      if (!w || w.role === 'student') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const d = db(), i = d.students.findIndex(x => x.id === p.id);
      if (i < 0) return { ok: false, error: 'not_found' };
      d.students.splice(i, 1); delete d.prog[p.id]; delete d.tests[p.id]; commit();
      return { ok: true };
    },
    async 'students.get'(p) {
      const w = who(p.token);
      if (!w || w.role === 'student') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const d = db(), s = d.students.find(x => x.id === p.id);
      if (!s) return { ok: false, error: 'not_found' };
      return { ok: true, student: pubS(s), progress: d.prog[s.id] || { xp: 0, q: {} }, tests: d.tests[s.id] || [] };
    },
    async 'tests.add'(p) {
      const w = who(p.token);
      if (!w || w.role === 'student') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const d = db(), s = d.students.find(x => x.id === p.studentId);
      if (!s) return { ok: false, error: 'not_found' };
      const list = d.tests[s.id] || (d.tests[s.id] = []);
      const t = Object.assign({}, p.test, { k: list.reduce((m, x) => Math.max(m, x.k), 0) + 1, by: w.u.name });
      list.push(t);
      if (p.sum) s.sum = Object.assign(emptySum(), p.sum);
      commit();
      return { ok: true, test: t };
    },
    async 'tests.remove'(p) {
      const w = who(p.token);
      if (!w || w.role === 'student') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const d = db(), s = d.students.find(x => x.id === p.studentId);
      if (!s) return { ok: false, error: 'not_found' };
      d.tests[s.id] = (d.tests[s.id] || []).filter(x => x.k !== p.k);
      if (p.sum) s.sum = Object.assign(emptySum(), p.sum);
      commit();
      return { ok: true };
    },
    async 'teachers.list'(p) {
      const w = who(p.token);
      if (!w || w.role !== 'admin') return { ok: false, error: w ? 'forbidden' : 'auth' };
      return { ok: true, teachers: db().teachers.map(pubT) };
    },
    async 'teachers.add'(p) {
      const w = who(p.token);
      if (!w || w.role !== 'admin') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const d = db(), name = cleanName(p.name);
      if (!name) return { ok: false, error: 'bad_name' };
      if (String(p.password || '').length < 6) return { ok: false, error: 'weak_password' };
      if (d.teachers.some(t => t.name === name)) return { ok: false, error: 'dup' };
      const salt = Math.random().toString(36).slice(2, 12);
      const t = { id: 't' + (++d.seq.t), name, role: p.role === 'admin' ? 'admin' : 'teacher', campus: cleanName(p.campus), active: true, salt, hash: await sha(salt + p.password) };
      d.teachers.push(t); commit();
      return { ok: true, teacher: pubT(t) };
    },
    async 'teachers.update'(p) {
      const w = who(p.token);
      if (!w || w.role !== 'admin') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const d = db(), t = d.teachers.find(x => x.id === p.id), pt = p.patch || {};
      if (!t) return { ok: false, error: 'not_found' };
      const admins = d.teachers.filter(x => x.role === 'admin' && x.active);
      const losing = t.role === 'admin' && t.active && ((pt.role && pt.role !== 'admin') || pt.active === false);
      if (losing && admins.length <= 1) return { ok: false, error: 'forbidden' };
      if (pt.name != null) { const n = cleanName(pt.name); if (!n) return { ok: false, error: 'bad_name' }; if (d.teachers.some(x => x.id !== t.id && x.name === n)) return { ok: false, error: 'dup' }; t.name = n; }
      if (pt.password != null) { if (String(pt.password).length < 6) return { ok: false, error: 'weak_password' }; t.salt = Math.random().toString(36).slice(2, 12); t.hash = await sha(t.salt + pt.password); }
      if (pt.role != null) t.role = pt.role === 'admin' ? 'admin' : 'teacher';
      if (pt.campus != null) t.campus = cleanName(pt.campus);
      if (pt.active != null) t.active = !!pt.active;
      commit();
      return { ok: true, teacher: pubT(t) };
    },
    async 'teachers.remove'(p) {
      const w = who(p.token);
      if (!w || w.role !== 'admin') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const d = db(), i = d.teachers.findIndex(x => x.id === p.id);
      if (i < 0) return { ok: false, error: 'not_found' };
      const t = d.teachers[i];
      if (t.id === w.u.id) return { ok: false, error: 'forbidden' };
      if (t.role === 'admin' && d.teachers.filter(x => x.role === 'admin' && x.active).length <= 1) return { ok: false, error: 'forbidden' };
      d.teachers.splice(i, 1); commit();
      return { ok: true };
    },
    async 'settings.get'(p) {
      const w = who(p.token);
      if (!w || w.role !== 'admin') return { ok: false, error: w ? 'forbidden' : 'auth' };
      return Object.assign({ ok: true }, conf());
    },
    async 'settings.set'(p) {
      const w = who(p.token);
      if (!w || w.role !== 'admin') return { ok: false, error: w ? 'forbidden' : 'auth' };
      const hasSite = p.siteCode != null, hasPin = p.defaultPin != null;
      if (!hasSite && !hasPin) return { ok: false, error: 'bad_request' };
      const code = hasSite ? String(p.siteCode).replace(/[\s\u3000]/g, '') : '';
      const pin = hasPin ? String(p.defaultPin).replace(/[\uFF10-\uFF19]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[\s\u3000]/g, '') : '';
      if (hasSite && code && !/^[0-9A-Za-z\u4e00-\u9fff]{2,20}$/.test(code)) return { ok: false, error: 'bad_site_code' };
      if (hasPin && pin && !/^\d{4,8}$/.test(pin)) return { ok: false, error: 'bad_pin' };
      const c = conf();
      if (hasSite) c.siteCode = code;
      if (hasPin) c.defaultPin = pin;
      commit();
      return Object.assign({ ok: true }, c);
    }
  };

  // ---------- 正式站：Google Apps Script ----------
  async function remote(action, params, keepalive) {
    try {
      const res = await fetch(cfg.api, {
        method: 'POST', redirect: 'follow', keepalive: !!keepalive,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action }, params))
      });
      return await res.json();
    } catch (e) {
      return { ok: false, error: 'network' };
    }
  }

  const api = {
    mode: cfg.api ? 'remote' : 'local',
    gradeOf, ranking,
    token: (ls.get(SKEY) || {}).token || '',
    // 通關密碼：這台裝置打對過一次就記住，登入時自動帶上；主任改了之後伺服器會說不對，再請使用者重打
    site() { const v = ls.get(SITEKEY); return (v && typeof v.code === 'string') ? v.code : ''; },
    setSite(code) { const v = ls.get(SITEKEY) || {}; v.code = String(code || '').trim(); ls.set(SITEKEY, v); },
    siteOn(flag) { const v = ls.get(SITEKEY) || {}; if (flag === undefined) return v.on; v.on = !!flag; ls.set(SITEKEY, v); return v.on; },
    async call(action, params, keepalive) {
      const p = Object.assign({ token: api.token }, params || {});
      if (action === 'login' && api.mode === 'remote' && p.siteCode === undefined) p.siteCode = api.site();
      const r = api.mode === 'remote' ? await remote(action, p, keepalive)
        : (local[action] ? await local[action](p) : { ok: false, error: 'bad_request' });
      if (r && r.ok && r.token) { api.token = r.token; ls.set(SKEY, { token: r.token }); }
      return r || { ok: false, error: 'server' };
    },
    logout() { api.token = ''; ls.del(SKEY); },
    message(r) {
      return ({
        bad_login: '姓名或密碼不對，再確認一次。', locked: `試太多次了，請等 ${Math.ceil(((r && r.wait) || 300) / 60)} 分鐘再試。`,
        inactive: '這個帳號已經停用，請找老師。', auth: '登入過期了，請重新登入。', forbidden: '這個帳號沒有這個權限。',
        not_found: '找不到這筆資料，可能已經被刪掉。', dup: '已經有同名又同密碼的人，請換一個密碼。', bad_pin: '密碼要是 4 到 8 位數字。',
        bad_name: '姓名不能空白。', weak_password: '老師密碼至少 6 碼。', setup_closed: '主任帳號已經建立過了，請直接登入。',
        network: '連不上伺服器，請檢查網路後再試。', bad_request: '這個功能目前不能用。',
        bad_site: '通關密碼不對，請問班上老師。', bad_site_code: '通關密碼要 2 到 20 個字，只能用英文、數字或中文。'
      })[(r && r.error) || ''] || '出了點問題，請再試一次。';
    }
  };
  window.AstApi = api;
})();
