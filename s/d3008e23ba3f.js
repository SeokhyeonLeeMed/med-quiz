(function () {
  "use strict";

  const app = document.getElementById("app");
  let SUBJECTS = [], GRADES = [];
  const SUBJ = {};

  function loadData(files, done) {
    let i = 0;
    const failed = [];
    (function next() {
      if (i >= files.length) return done(failed);
      const f = files[i++];
      const s = document.createElement("script");
      s.src = "data/" + f;
      s.onload = next;
      s.onerror = function () { failed.push(f); next(); };
      document.body.appendChild(s);
    })();
  }
  function imgURL(path) { return window.QUIZ_IMG ? window.QUIZ_IMG(path) : Promise.resolve(path); }
  function hydrate(root) {
    (root || document).querySelectorAll("img[data-img]").forEach(function (im) {
      const p = im.getAttribute("data-img");
      im.removeAttribute("data-img");
      imgURL(p).then(function (u) { im.src = u; }, function () { im.alt = "이미지를 불러오지 못했다"; });
    });
  }
  function koWeek(s) { return String(s == null ? "" : s).replace(/주차/g, "주 차"); }
  window.QUIZ_KOWEEK = koWeek;
  function setHTML(html) { app.classList.remove("wide"); app.innerHTML = koWeek(html); hydrate(app); }

  let BANK = [];
  const BY_ID = {};
  const DOCS = {};

  const KEY = {
    hist: "mq_history_v1",
    meta: "mq_meta_v1",
    settings: "mq_settings_v1",
    current: "mq_current_v1",
    sessions: "mq_sessions_v1",
    sessDel: "mq_sessions_del_v1",
    reading: "mq_reading_v1",
    marks: "mq_marks_v1",
    histMirror: "mq_history_mirror_v1",
    sessMirror: "mq_sessions_mirror_v1",
    oldHist: "bcq_history_v1",
    oldCurrent: "bcq_current_v1"
  };
  const IDBK = { hist: "hist", sessions: "sessions" };
  function scopeTo(user) {
    if (!user) return;
    const sfx = "@" + user.provider + ":" + user.uid;
    ["hist", "meta", "current", "sessions", "sessDel", "histMirror", "sessMirror", "reading", "marks"].forEach(function (k) { KEY[k] = KEY[k] + sfx; });
    IDBK.hist += sfx; IDBK.sessions += sfx;
  }
  const CIRCLED = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
  const PICKLAB = ["가", "나", "다", "라", "마", "바", "사", "아", "자", "차"];
  function optLab(q, di) { return q && q.t === "pick" ? PICKLAB[di] : CIRCLED[di]; }

  function load(k, def) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function save(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {  }
  }
  function remove(k) { try { localStorage.removeItem(k); } catch (e) {  } }
  let settings = Object.assign({ shuffleOpts: true, shuffleQs: false, grade: null, subject: null }, load(KEY.settings, {}));
  function saveSettings() { save(KEY.settings, settings); }
  function localMeta() { return load(KEY.meta, { resetAt: 0 }); }

  const IDB = (function () {
    let dbp = null;
    function open() {
      if (dbp) return dbp;
      dbp = new Promise(function (res, rej) {
        try {
          const rq = indexedDB.open("mq_store", 1);
          rq.onupgradeneeded = function () { rq.result.createObjectStore("kv"); };
          rq.onsuccess = function () { res(rq.result); };
          rq.onerror = function () { rej(rq.error); };
        } catch (e) { rej(e); }
      });
      return dbp;
    }
    function put(k, v) {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          const tx = db.transaction("kv", "readwrite");
          tx.objectStore("kv").put(JSON.stringify(v), k);
          tx.oncomplete = res; tx.onerror = function () { rej(tx.error); };
        });
      }).catch(function () {  });
    }
    function get(k) {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          const rq = db.transaction("kv").objectStore("kv").get(k);
          rq.onsuccess = function () { res(rq.result ? JSON.parse(rq.result) : null); };
          rq.onerror = function () { rej(rq.error); };
        });
      }).catch(function () { return null; });
    }
    return { put: put, get: get };
  })();

  function rawHistory() {
    let v = null;
    try { v = localStorage.getItem(KEY.hist); } catch (e) {  }
    let arr = null;
    if (v) { try { arr = JSON.parse(v); } catch (e) { arr = null; } }
    if (!Array.isArray(arr)) {
      if (v) { try { localStorage.setItem("mq_history_corrupt_" + Date.now(), v); } catch (e) {  } }
      const m = load(KEY.histMirror, null);
      arr = Array.isArray(m) ? m : [];
    }
    return arr;
  }
  function history() { return rawHistory(); }
  function saveHistory(h, allowShrink) {
    let out = h;
    if (!allowShrink) {
      const cur = rawHistory();
      if (cur.length > h.length) {
        const map = {};
        cur.concat(h).forEach(function (x) { if (x && x.id) map[x.id] = map[x.id] || x; });
        out = Object.keys(map).map(function (k) { return map[k]; }).sort(function (x, y) { return x.ts - y.ts; });
      }
    }
    save(KEY.hist, out); save(KEY.histMirror, out); IDB.put(IDBK.hist, out);
    return out;
  }

  function migrate() {
    const old = load(KEY.oldHist, null);
    if (!old || !old.length) return;
    const h = history();
    const seen = {};
    h.forEach(function (a) { seen[a.id] = 1; });
    old.forEach(function (a) {
      if (!a || seen[a.id]) return;
      const qid = a.quizId === "MIX" ? "MIX:bcl" : "bcl-" + a.quizId;
      h.push({ id: a.id, quizId: qid, mode: a.mode, ts: a.ts, durSec: a.durSec, score: a.score, total: a.total, items: [], legacy: true });
    });
    h.sort(function (x, y) { return x.ts - y.ts; });
    saveHistory(h);
    remove(KEY.oldHist);
    remove(KEY.oldCurrent);
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(s) {
    return esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/\^([−\-]?[0-9A-Za-zΔ]+)/g, "<sup>$1</sup>").replace(/\n/g, "<br>");
  }
  const NL = String.fromCharCode(10);
  function stemOf(t) { const k = t.indexOf(NL); return k < 0 ? t : t.slice(0, k); }
  function bogiOf(t) { const k = t.indexOf(NL); return k < 0 ? "" : t.slice(k + 1); }
  function figMark(lines) {
    for (let i = 0; i < lines.length; i++) { const t = lines[i].trim(); if (t === "[그림]" || t === "[표]") return i; }
    return -1;
  }
  function shuffle(a, rnd) {
    a = a.slice();
    rnd = rnd || Math.random;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function range(n) { return Array.from({ length: n }, function (_, i) { return i; }); }
  function fixedOrder(key, n) {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    const a = range(n);
    for (let i = n - 1; i > 0; i--) {
      h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
      const j = h % (i + 1);
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function qByKey(key) {
    const k = key.lastIndexOf("#");
    const qz = BY_ID[key.slice(0, k)];
    const idx = +key.slice(k + 1);
    return qz && qz.questions[idx] ? { quiz: qz, q: qz.questions[idx], idx: idx } : null;
  }
  function isExam(qz) { return qz && qz.kind === "exam"; }
  function qType(q) { return q.t || "mc"; }
  function answerSet(q) { return Array.isArray(q.a) ? q.a : [q.a]; }
  function isRight(q, ans) {
    if (ans === undefined || ans === null) return false;
    if (ans === "ok") return true;
    if (ans === "bad") return false;
    const set = answerSet(q);
    if (Array.isArray(ans)) return ans.length === set.length && ans.every(function (x) { return set.indexOf(x) >= 0; });
    return set.length === 1 && set[0] === ans;
  }
  function normAns(x) {
    return String(x || "").normalize("NFKC").toLowerCase().replace(/\*\*|__|[`"'“”‘’「」]/g, "").replace(/\s+/g, "").replace(/[.。]+$/, "");
  }
  function ansCandidates(h) {
    const base = String(h || "").replace(/\((?:추정|Claude 보완|서술형)\)/g, "").trim();
    const out = [base, base.replace(/\([^()]*\)/g, " ").trim()];
    const m = base.match(/^([^()]+)\(([^()]+)\)$/);
    if (m) m[2].split(/\s*,\s*/).forEach(function (x) { if (/[A-Za-z가-힣]/.test(x)) out.push(x); });
    return out.map(normAns).filter(Boolean);
  }
  function ansMatch(q, typed) {
    const t = normAns(typed);
    return !!t && ansCandidates(q.h).indexOf(t) >= 0;
  }
  function qNumLabel(r) { return isExam(r.quiz) ? (r.q.label || r.q.n) + "번" : (r.idx + 1) + "번"; }
  function isMix(id) { return id.indexOf("MIX:") === 0; }
  function isRev(id) { return id.indexOf("REV:") === 0; }
  const SRC_TAG = /^〔([^〕]*)〕\s*/;
  function qStem(q) { return String(q.q || "").replace(SRC_TAG, ""); }
  function figsHTML(q, cap) {
    if (!q.figs || !q.figs.length) return "";
    return '<div class="figs">' + q.figs.map(function (src) {
      return '<button type="button" class="thumb figimg" data-src="' + esc(src) + '" data-cap="' + esc(cap) + '" title="크게 보기">' +
        '<img data-img="' + esc(src) + '" alt="' + esc(cap) + '"></button>';
    }).join("") + "</div>";
  }
  function plainStemHTML(q, numHTML, cap) {
    const st = qStem(q), rest = bogiOf(st) ? bogiOf(st).split(NL) : [], mk = figMark(rest);
    const pre = (mk < 0 ? rest : rest.slice(0, mk)).join(NL).trim(), post = mk < 0 ? "" : rest.slice(mk + 1).join(NL).trim();
    return '<p class="qtext">' + numHTML + fmt(stemOf(st)) + "</p>" + (pre ? '<div class="bogi">' + fmt(pre) + "</div>" : "") +
      figsHTML(q, cap) + (post ? '<div class="bogi">' + fmt(post) + "</div>" : "");
  }
  function examShort(qz) {
    const t = String(qz.title || "").replace(/ \(Claude 보완\)$/, "");
    let m = t.match(/^(\d{4})학년도\s*\d학기\s*(중간|기말)고사\s*(.*)$/);
    if (m) return m[1] + " " + m[2] + (m[3] ? " " + m[3] : "");
    m = t.match(/^기출문제집\(v\d{4}\)\s*([\d·]+)\./);
    if (m) return "기출문제집 " + m[1] + "단원";
    return t;
  }
  const okPf = function (pf) { return pf && !/미상/.test(pf) ? pf : null; };
  const segKey = function (sid, s) { return sid + "|" + String(s).replace(/\s+/g, "").replace(/—Claude보완$/, ""); };
  let exSrcIdx = null;
  function exSrcIndex() {
    if (exSrcIdx && Object.keys(exSrcIdx).length) return exSrcIdx;
    exSrcIdx = {};
    BANK.forEach(function (qz) {
      if (!qz.exset) return;
      qz.questions.forEach(function (q) {
        (q.srcs || []).forEach(function (x) {
          const k = segKey(qz.subjectId, x.s), cur = exSrcIdx[k];
          if (x.pf && (!cur || (cur.est && !x.est))) exSrcIdx[k] = { pf: x.pf, est: !!x.est };
        });
      });
    });
    return exSrcIdx;
  }
  function segHTML(label, pf, est) {
    return esc(label) + ', <span class="pf' + (pf ? "" : " none") + '"' +
      (est ? ' title="2025학년도 시험은 교수 표시가 없어 2026 담당 교수님이 냈다고 추정했습니다"' : "") + ">" +
      (pf ? esc(pf) + " 교수님" + (est ? "(추정)" : "") : "교수 표시 없음") + "</span>";
  }
  const SRC_EQ = '<span class="eq"> = </span>';
  function srcLine(r, lec) {
    const q = r.q, qz = r.quiz;
    if (SUBJ[qz.subjectId] && SUBJ[qz.subjectId].noProf && q.srcs && q.srcs.length) return q.srcs.map(function (x) { return esc(String(x.s).replace(/ — Claude 보완$/, "")); }).join(SRC_EQ);
    if (q.srcs && q.srcs.length) return q.srcs.map(function (x) { return segHTML(String(x.s).replace(/ — Claude 보완$/, ""), x.pf, x.est); }).join(SRC_EQ);
    const m = String(q.q || "").match(SRC_TAG);
    if (m) return m[1].split(/\s*=\s*/).map(function (x) {
      const f = exSrcIndex()[segKey(qz.subjectId, x)];
      return segHTML(x.replace(/ — Claude 보완$/, ""), okPf(q.pf) || (f && f.pf), !okPf(q.pf) && f && f.est);
    }).join(SRC_EQ);
    if (isExam(qz)) {
      const label = examShort(qz) + " " + qNumLabel(r);
      let pf = okPf(q.pf), est = false;
      if (!pf) { const f = exSrcIndex()[segKey(qz.subjectId, label)]; if (f) { pf = f.pf; est = f.est; } }
      return segHTML(label, pf, est);
    }
    if (lec) return segHTML(qz.week + " " + qz.title + " " + qNumLabel(r), qz.prof || null, false);
    return "";
  }
  function mixRange(id) {
    const p = id.split(":"), s = SUBJ[p[1]];
    return p[2] && s && s.mixRanges ? s.mixRanges.filter(function (r) { return r.key === p[2]; })[0] || null : null;
  }
  function mixCount(id) { return mixQuizzes(id).reduce(function (n, qz) { return n + qz.questions.length; }, 0); }
  function weekNum(qz) { const m = String(qz.week || "").match(/(\d+)/); return m ? +m[1] : 0; }
  function mixQuizzes(id) {
    const r = mixRange(id);
    return lectureQuizzes(subjectOf(id)).filter(function (qz) { return !qz.exsetOf && (!r || (weekNum(qz) >= r.from && weekNum(qz) <= r.to)); });
  }
  function quizMeta(id) {
    if (isRev(id)) return { id: id, subjectId: subjectOf(id), week: "", title: "복습 세트" };
    if (isMix(id)) {
      const s = SUBJ[subjectOf(id)] || { name: subjectOf(id) }, r = mixRange(id);
      return { id: id, subjectId: subjectOf(id), week: s.name, title: r ? r.label + " 랜덤 20문제" : "과목 전체 랜덤 20문제" };
    }
    return BY_ID[id] || { id: id, subjectId: id.split("-")[0], week: "", title: id + " (삭제된 퀴즈)" };
  }
  function subjectOf(id) { return isMix(id) || isRev(id) ? id.split(":")[1] : id.split("-")[0]; }
  function pct(a) { return a.total ? Math.round(a.score / a.total * 100) : 0; }
  function fmtDate(ts) {
    const d = new Date(ts);
    const p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "." + p(d.getMonth() + 1) + "." + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    const m = Math.floor(sec / 60), s = sec % 60;
    return m ? m + "분 " + s + "초" : s + "초";
  }
  function refInfo(quiz, p) {
    let id = quiz.id, page = p;
    if (typeof p === "string" && p.indexOf(":") > 0) {
      const sp = p.split(":");
      id = sp[0].indexOf("-") > 0 ? sp[0] : quiz.subjectId + "-" + sp[0];
      page = +sp[1];
    }
    const qz = BY_ID[id] || DOCS[id];
    const sid = id.split("-")[0], lec = (qz && qz.imgLec) || id.slice(sid.length + 1);
    const pp = String(page).padStart(2, "0");
    const subjName = SUBJ[sid] ? SUBJ[sid].name : sid;
    const exam = isExam(qz);
    const rn = !qz && SUBJ[sid] && SUBJ[sid].refNames ? SUBJ[sid].refNames[lec] : null;
    return {
      src: "img/" + sid + "/" + lec + "/p" + pp + ".jpg",
      label: (qz ? (exam ? "시험지" : (qz.label || qz.week)) : rn || lec) + " p." + page,
      long: (sid !== quiz.subjectId ? subjName + " " : "") + (qz ? (exam ? "기출 " + qz.title : qz.week + " " + String(qz.title).replace(/ \d+회$/, "")) : rn || lec) + " " + page + "쪽"
    };
  }
  function thumbHTML(ref, cap) {
    return '<button type="button" class="thumb" data-src="' + esc(ref.src) + '" data-cap="' + esc(cap || ref.long) + '" title="크게 보기">' +
      '<img loading="lazy" data-img="' + esc(ref.src) + '" alt="' + esc(ref.long) + '">' +
      '<span class="cap">' + esc(ref.label) + "</span></button>";
  }
  function setNav(which) {
    document.getElementById("navHistory").classList.toggle("active", which === "history");
    const ad = document.getElementById("navAdmin");
    if (ad) ad.classList.toggle("active", which === "admin");
  }
  function modeLabel(m) { return m === "wrong" ? "틀린 문항" : m === "star" ? "★ 문항" : m === "mix" ? "랜덤" : m === "review" ? "복습" : "전체"; }

  function subjectsOfGrade(g) { return SUBJECTS.filter(function (s) { return s.grade === g; }); }
  function quizzesOfSubject(sid) { return BANK.filter(function (q) { return q.subjectId === sid; }); }
  function lectureQuizzes(sid) { return quizzesOfSubject(sid).filter(function (q) { return !isExam(q); }); }
  function examQuizzes(sid) { return quizzesOfSubject(sid).filter(isExam); }
  function hasData(sid) { return quizzesOfSubject(sid).length > 0; }
  const DEFAULT_GRADE = "의예2";
  function ensureSelection() {
    const gradesWithData = GRADES.filter(function (g) { return subjectsOfGrade(g).some(function (s) { return hasData(s.id); }); });
    if (settings.subject && SUBJ[settings.subject] && hasData(settings.subject)) settings.grade = SUBJ[settings.subject].grade;
    if (!settings.grade || gradesWithData.indexOf(settings.grade) < 0) settings.grade = gradesWithData.indexOf(DEFAULT_GRADE) >= 0 ? DEFAULT_GRADE : (gradesWithData[0] || GRADES[0]);
    const subs = subjectsOfGrade(settings.grade).filter(function (s) { return hasData(s.id); });
    if (!settings.subject || !subs.some(function (s) { return s.id === settings.subject; })) settings.subject = subs.length ? subs[0].id : null;
    saveSettings();
  }

  function attemptsOf(quizId) { return history().filter(function (a) { return a.quizId === quizId; }); }
  function fullAttempts(quizId) { return attemptsOf(quizId).filter(function (a) { return a.mode !== "wrong" && a.mode !== "star"; }); }
  function lastAttempt(quizId) {
    const h = attemptsOf(quizId).filter(function (a) { return !a.legacy; });
    return h.length ? h[h.length - 1] : null;
  }

  let sessions = {};
  let sessDel = {};
  let session = null;
  let repairDirty = false;
  let reading = {};
  function rdOf(id) { return reading[id] || { seen: [], passes: 0, full: false, last: 1, upd: 0 }; }
  function rdPut(id, r) { r.upd = Date.now(); reading[id] = r; save(KEY.reading, reading); Sync.progressDirty(); }
  function rdPass(id, dv) {
    const r = Object.assign({}, rdOf(id));
    r.passes = Math.max(0, (r.passes || 0) + dv);
    rdPut(id, r);
    return r.passes;
  }

  let marks = { star: {}, wex: {} };
  function isStar(key) { const x = marks.star[key]; return !!(x && x.on); }
  function setStar(keys, on) {
    const t = Date.now();
    keys.forEach(function (k) { marks.star[k] = { on: on ? 1 : 0, t: t }; });
    save(KEY.marks, marks); Sync.progressDirty();
  }
  function excludeWrong(keys) {
    const t = Date.now();
    keys.forEach(function (k) { marks.wex[k] = { at: t, t: t }; });
    save(KEY.marks, marks); Sync.progressDirty();
  }
  function starKeysOf(quizId) {
    const qz = BY_ID[quizId];
    return qz ? qz.questions.map(function (_, i) { return quizId + "#" + i; }).filter(isStar) : [];
  }
  function qStats(h) {
    const st = {};
    (h || history()).forEach(function (a) {
      (a.items || []).forEach(function (it) {
        const x = st[it.key] || (st[it.key] = { seen: 0, wrong: 0, wts: [], lastWrong: 0 });
        x.seen++;
        if (!it.correct) { x.wrong++; x.wts.push(a.ts); x.lastWrong = a.ts; }
      });
    });
    return st;
  }
  function wexAt(key) { return (marks.wex[key] && marks.wex[key].at) || 0; }
  function inWrong(key, x) { return !!x && x.wrong > 0 && x.lastWrong > wexAt(key); }
  let rvPer = null;
  function ymd(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function ymdDate(s) { const m = String(s).split("-"); return new Date(+m[0], +m[1] - 1, +m[2]); }
  function period() {
    if (!rvPer) { const t = new Date(); rvPer = { from: ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 6)), to: ymd(t) }; }
    const e = ymdDate(rvPer.to);
    return { from: rvPer.from, to: rvPer.to, a: ymdDate(rvPer.from).getTime(), b: new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1).getTime() };
  }
  function setPeriod(which, v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
    period();
    rvPer[which] = v;
    if (rvPer.from > rvPer.to) rvPer[which === "from" ? "to" : "from"] = v;
  }
  function wrongAt(key, x, P) {
    let t = 0;
    if (x && x.wrong) { const ex = wexAt(key); x.wts.forEach(function (w) { if (w >= P.a && w < P.b && w > ex && w > t) t = w; }); }
    return t;
  }
  function cntMatch(x, c) { return !!x && (c === "one" ? x.wrong === 1 : c === "many" ? x.wrong >= 2 : true); }
  function reviewPool(st, P) {
    P = P || period();
    const out = {};
    Object.keys(st).forEach(function (k) { if (wrongAt(k, st[k], P) && qByKey(k)) out[k] = 1; });
    Object.keys(marks.star).forEach(function (k) { if (isStar(k) && qByKey(k)) out[k] = 1; });
    return Object.keys(out);
  }

  const COMBO_FAMS = [["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ"], ["가", "나", "다", "라", "마"], ["I", "II", "III", "IV", "V"], ["A", "B", "C", "D", "E"], ["a", "b", "c", "d", "e"]];
  function comboInfo(q) {
    if (!q || !q.o || !q.o.length || qType(q) !== "mc") return null;
    for (let f = 0; f < COMBO_FAMS.length; f++) {
      const F = COMBO_FAMS[f];
      if (!q.o.every(function (o) { return /^[^,\s]+(, [^,\s]+)*$/.test(o) && String(o).split(", ").every(function (l) { return F.indexOf(l) >= 0; }); })) continue;
      const stem = [], stm = [];
      String(q.q).split(NL).forEach(function (l) {
        const m = l.match(/^(\S+)\. (.*)$/);
        if (m && F.indexOf(m[1]) >= 0) stm.push({ l: m[1], text: m[2] }); else if (!stm.length) stem.push(l);
      });
      if (stm.length < 2) continue;
      return { L: F.slice(0, stm.length), stem: stem, stm: stm };
    }
    return null;
  }
  function isComboQ(q) { return !!comboInfo(q); }
  function makeVariant(q, rnd) {
    const pv = poolVariant(q, rnd);
    if (pv) return pv;
    const info = q.sx ? comboInfo(q) : null;
    if (!info) return null;
    const L = info.L, N = L.length, stem = info.stem, stm = info.stm;
    if (stm.some(function (x, i) { return x.l !== L[i]; })) return null;
    const sxBy = {}; q.sx.forEach(function (x) { sxBy[x[0]] = x; });
    if (!L.every(function (l) { return sxBy[l]; })) return null;
    const corr = q.o[q.a].split(",").map(function (x) { return x.trim(); });
    let perm = range(N);
    for (let t = 0; t < 30; t++) { perm = shuffle(range(N), rnd); if (perm.some(function (p, i) { return p !== i; })) break; }
    const ns = perm.map(function (p, i) { return { l: L[i], old: L[p], text: stm[p].text }; });
    const cm = ns.reduce(function (m, x, i) { return m | (corr.indexOf(x.old) >= 0 ? 1 << i : 0); }, 0);
    const pool = []; for (let m = 1; m < (1 << N); m++) if (m !== cm) pool.push(m);
    const masks = [cm].concat(shuffle(pool, rnd).slice(0, 4));
    const idxs = function (m) { const r = []; for (let i = 0; i < N; i++) if (m & (1 << i)) r.push(i); return r; };
    masks.sort(function (a, b) {
      const A = idxs(a), B = idxs(b);
      if (A.length !== B.length) return A.length - B.length;
      for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) return A[i] - B[i];
      return 0;
    });
    return {
      q: stem.concat(ns.map(function (x) { return x.l + ". " + x.text; })).join(NL),
      o: masks.map(function (m) { return idxs(m).map(function (i) { return L[i]; }).join(", "); }),
      a: masks.indexOf(cm),
      sx: ns.map(function (x) { const o = sxBy[x.old]; return [x.l, o[1], o[2], o[3], o[4]]; })
    };
  }
  function poolVariant(q, rnd) {
    if (!q.xo || !q.xo.length || qType(q) !== "mc" || q.keep || q.sx) return null;
    const wrong = q.o.filter(function (_, i) { return i !== q.a; }).concat(q.xo.map(function (x) { return x[0]; }));
    return { pool: 1, o: [q.o[q.a]].concat(shuffle(wrong, rnd).slice(0, q.o.length - 1)), a: 0 };
  }
  function applyVariant(q, v) {
    if (!v) return q;
    if (v.pool) {
      const eOf = function (t) {
        const i = q.o.indexOf(t);
        if (i >= 0) return q.e[i];
        const x = (q.xo || []).find(function (y) { return y[0] === t; });
        return x ? [x[1], x[2], x[3]] : ["이 선지는 그 뒤에 고쳐져 해설을 보일 수 없습니다.", null, null];
      };
      return Object.assign({}, q, { o: v.o, a: v.a, e: v.o.map(eOf) });
    }
    return Object.assign({}, q, { q: v.q, o: v.o, a: v.a, sx: v.sx });
  }
  function qv(key, holder) {
    const r = qByKey(key);
    const v = r && holder && holder.variants && holder.variants[key];
    return v ? { quiz: r.quiz, q: applyVariant(r.q, v), idx: r.idx } : r;
  }
  function orderFor(r, k, n) {
    return isExam(r.quiz) || isComboQ(r.q) || qType(r.q) === "pick" || r.q.keep ? range(n) : (settings.shuffleOpts ? shuffle(range(n)) : fixedOrder(k, n));
  }
  function fpOf(key) {
    const r = qByKey(key);
    if (!r) return "";
    const s = JSON.stringify([r.q.q, r.q.o]);
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  function saveSessions() {
    save(KEY.sessions, sessions); save(KEY.sessMirror, sessions); save(KEY.sessDel, sessDel);
    if (Object.keys(sessions).length || Object.keys(sessDel).length) IDB.put(IDBK.sessions, { sessions: sessions, del: sessDel });
  }
  function loadSessions() {
    let m = load(KEY.sessions, null);
    if (!m || typeof m !== "object" || Array.isArray(m)) m = load(KEY.sessMirror, null);
    if (!m || typeof m !== "object" || Array.isArray(m)) m = {};
    const old = load(KEY.current, null);
    if (old && old.keys) {
      old.id = old.id || ("s" + (old.start || Date.now()));
      old.upd = old.upd || old.start || Date.now();
      if (!m[old.id]) m[old.id] = old;
    }
    remove(KEY.current);
    sessions = m; sessDel = load(KEY.sessDel, {});
    reading = load(KEY.reading, {}) || {};
    marks = load(KEY.marks, null) || {};
    marks.star = marks.star || {}; marks.wex = marks.wex || {};
    saveSessions();
  }
  function repairSession(s) {
    if (!s || !Array.isArray(s.keys)) return null;
    s.answers = s.answers || {}; s.sel = s.sel || {}; s.reveal = s.reveal || {}; s.orders = s.orders || {}; s.fp = s.fp || {};
    const keys = s.keys.filter(function (k) { return qByKey(k); });
    s.keys.forEach(function (k) {
      if (keys.indexOf(k) < 0) { delete s.answers[k]; delete s.sel[k]; delete s.reveal[k]; delete s.orders[k]; delete s.fp[k]; }
    });
    if (keys.length !== s.keys.length) repairDirty = true;
    if (!keys.length) return null;
    const chk = s.chk || s.start || 0;
    keys.forEach(function (k) {
      const r = qByKey(k), n = r.q.o.length, cur = fpOf(k);
      const stale = (s.fp[k] && s.fp[k] !== cur) || (r.q.rev && r.q.rev > chk);
      const badOrder = !Array.isArray(s.orders[k]) || s.orders[k].length !== n;
      if (stale || badOrder) {
        if (s.answers[k] !== undefined) s.redo = (s.redo || 0) + 1;
        repairDirty = true;
        delete s.answers[k]; delete s.sel[k]; delete s.reveal[k];
        s.orders[k] = orderFor(r, k, n);
        s.variants = s.variants || {}; delete s.variants[k];
        if (settings.shuffleOpts) { const v = makeVariant(r.q); if (v) s.variants[k] = v; }
      }
      if (isComboQ(r.q) && s.answers[k] === undefined && s.orders[k].some(function (v, i) { return v !== i; })) { s.orders[k] = range(n); repairDirty = true; }
      s.fp[k] = cur;
    });
    s.dropped = (s.dropped || 0) + (s.keys.length - keys.length);
    s.keys = keys;
    s.pos = Math.max(0, Math.min(s.pos || 0, keys.length - 1));
    s.chk = Date.now();
    return s;
  }
  function sessionList() {
    const out = [];
    Object.keys(sessions).forEach(function (id) {
      const s = repairSession(sessions[id]);
      if (s) { s.id = id; out.push(s); }
    });
    out.sort(function (a, b) { return (b.upd || 0) - (a.upd || 0); });
    if (repairDirty) { repairDirty = false; saveSessions(); }
    return out;
  }
  function dropSession(id) {
    delete sessions[id]; sessDel[id] = Date.now();
    saveSessions(); Sync.progressDirty();
  }

  function startQuiz(quizId, mode, opts) {
    opts = opts || {};
    let keys;
    if (opts.keys) {
      keys = opts.keys.filter(function (k) { return qByKey(k); });
      if (!keys.length) return renderHome();
      if (mode !== "review" && settings.shuffleQs) keys = shuffle(keys);
    } else if (isMix(quizId)) {
      const all = [];
      mixQuizzes(quizId).forEach(function (qz) { qz.questions.forEach(function (_, i) { all.push(qz.id + "#" + i); }); });
      keys = shuffle(all).slice(0, 20);
      mode = "mix";
    } else if (mode === "wrong") {
      const last = lastAttempt(quizId);
      keys = last ? last.items.filter(function (it) { return !it.correct && qByKey(it.key); }).map(function (it) { return it.key; }) : [];
      if (!keys.length) return renderHome();
      if (settings.shuffleQs) keys = shuffle(keys);
    } else {
      keys = range(BY_ID[quizId].questions.length).map(function (i) { return quizId + "#" + i; });
      if (settings.shuffleQs) keys = shuffle(keys);
      mode = "full";
    }
    const orders = {};
    keys.forEach(function (k) {
      const r = qByKey(k);
      const n = r.q.o.length;
      orders[k] = orderFor(r, k, n);
    });
    const fp = {}, variants = {};
    keys.forEach(function (k) {
      fp[k] = fpOf(k);
      if (settings.shuffleOpts) { const v = makeVariant(qByKey(k).q); if (v) variants[k] = v; }
    });
    const now = Date.now();
    session = { id: "s" + now + Math.random().toString(36).slice(2, 6), quizId: quizId, mode: mode, keys: keys, orders: orders, fp: fp, variants: variants, answers: {}, sel: {}, reveal: {}, passed: {}, grade: opts.grade === "end" ? "end" : "instant", pos: 0, start: now, upd: now, chk: now };
    persist();
    renderQuiz();
    window.scrollTo({ top: 0 });
  }

  function sessionValid() {
    return !!(session && session.keys && session.keys.length && session.keys.every(function (k) { return qByKey(k); }));
  }
  function persist() {
    if (!session) return;
    session.upd = Date.now();
    sessions[session.id] = session; delete sessDel[session.id];
    saveSessions(); Sync.progressDirty();
  }

  function isEnd(s) { s = s || session; return !!s && s.grade === "end"; }
  function choose(displayIdx) {
    const key = session.keys[session.pos];
    const end = isEnd();
    if (!end && session.answers[key] !== undefined) return;
    const r = qv(key, session);
    const orig = session.orders[key][displayIdx];
    const t = qType(r.q);
    if (t === "self") return;
    session.passed = session.passed || {};
    if (t === "multi" || t === "pick") {
      session.sel = session.sel || {};
      const cur = session.sel[key] || [];
      const i = cur.indexOf(orig);
      if (i >= 0) cur.splice(i, 1); else cur.push(orig);
      session.sel[key] = cur;
      if (end) {
        if (cur.length) { session.answers[key] = cur.slice().sort(function (a, b) { return a - b; }); delete session.passed[key]; }
        else delete session.answers[key];
      }
      persist(); renderQuiz();
      return;
    }
    if (end && session.answers[key] === orig) delete session.answers[key];
    else { session.answers[key] = orig; delete session.passed[key]; }
    persist(); renderQuiz(!end);
  }
  function submitMulti() {
    const key = session.keys[session.pos];
    const cur = (session.sel && session.sel[key]) || [];
    if (!cur.length || session.answers[key] !== undefined) return;
    session.answers[key] = cur.slice().sort(function (a, b) { return a - b; });
    if (session.passed) delete session.passed[key];
    persist(); renderQuiz(true);
  }
  function revealSelf() {
    const key = session.keys[session.pos];
    session.reveal = session.reveal || {};
    session.reveal[key] = true;
    persist(); renderQuiz(true);
  }
  function typedNow() {
    const el = document.getElementById("selfAns");
    return el ? { key: el.dataset.key, v: el.value } : null;
  }
  function selfSubmit() {
    const key = session.keys[session.pos];
    const tv = typedNow();
    const v = tv ? tv.v : "";
    if (!v.trim() || session.answers[key] !== undefined) return;
    const r = qv(key, session);
    session.typed = session.typed || {}; session.auto = session.auto || {};
    session.typed[key] = v;
    session.reveal = session.reveal || {}; session.reveal[key] = true;
    if (ansMatch(r.q, v)) { session.answers[key] = "ok"; session.auto[key] = true; if (session.passed) delete session.passed[key]; }
    persist(); renderQuiz(true);
  }
  function captureTyped() {
    if (!session || !isEnd()) return;
    const tv = typedNow();
    if (!tv) return;
    const key = tv.key;
    if (!key || session.keys.indexOf(key) < 0) return;
    const r = qv(key, session), v = tv.v;
    session.typed = session.typed || {}; session.auto = session.auto || {};
    session.typed[key] = v;
    if (session.answers[key] === "bad" || (session.answers[key] === "ok" && !session.auto[key])) return;
    if (v.trim()) {
      const okk = ansMatch(r.q, v);
      session.answers[key] = okk ? "ok" : "pending";
      if (okk) session.auto[key] = true; else delete session.auto[key];
      if (session.passed) delete session.passed[key];
    } else { delete session.answers[key]; delete session.auto[key]; }
    persist();
  }
  function gradeSelf(ok) {
    const key = session.keys[session.pos];
    if (session.answers[key] !== undefined) return;
    session.answers[key] = ok ? "ok" : "bad";
    if (session.passed) delete session.passed[key];
    persist(); renderQuiz();
  }

  function unansweredIdx() {
    return session.keys.map(function (k, i) { return session.answers[k] === undefined ? i : -1; }).filter(function (i) { return i >= 0; });
  }
  function nextTarget() {
    if (session.pos < session.keys.length - 1) return session.pos + 1;
    const u = unansweredIdx().filter(function (i) { return i !== session.pos; });
    return u.length ? u[0] : null;
  }
  function moveTo(i) {
    captureTyped();
    session.pos = i;
    persist();
    renderQuiz();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function go(delta) {
    captureTyped();
    if (delta < 0) { if (session.pos > 0) moveTo(session.pos - 1); return; }
    const key = session.keys[session.pos];
    if (session.answers[key] === undefined) { session.passed = session.passed || {}; session.passed[key] = true; }
    const t = nextTarget();
    if (t === null) { persist(); return finishAsk(); }
    moveTo(t);
  }
  function jump(i) {
    if (!session || i === session.pos || i < 0 || i >= session.keys.length) return;
    moveTo(i);
  }
  function finishAsk() {
    captureTyped();
    const n = unansweredIdx().length;
    if (n || isEnd()) {
      const msg = (n ? "답하지 않은 문항이 " + n + "개 있습니다. 답하지 않은 문항은 틀린 것으로 셉니다." + NL + NL : "") +
        (isEnd() ? "답안을 제출하고 채점할까요?" : "이대로 끝내고 결과를 볼까요?");
      if (!confirm(msg)) return;
    }
    if (session.keys.some(function (k) { return session.answers[k] === "pending"; })) return renderSelfGradeAll();
    finish();
  }
  function renderSelfGradeAll() {
    setNav("");
    const keys = session.keys.filter(function (k) { return session.answers[k] === "pending" || (session.sg && session.sg[k]); });
    session.sg = session.sg || {};
    keys.forEach(function (k) { session.sg[k] = true; });
    persist();
    const left = keys.filter(function (k) { return session.answers[k] === "pending"; }).length;
    let html = '<h1 class="ov-t">주관식 채점</h1>' +
      '<p class="sub">모범 답안과 다른 답 ' + keys.length + "개입니다.</p>" +
      '<div class="stack sg-list">' + keys.map(function (k) {
        const r = qv(k, session), i = session.keys.indexOf(k), a = session.answers[k];
        return '<div class="card sg-item" id="sg-' + (i + 1) + '">' +
          '<div class="rq"><b>' + (i + 1) + ".</b> " + fmt(stemOf(qStem(r.q).replace("[공통 지문] ", ""))) + "</div>" +
          '<dl class="sg-dl"><dt>내 답</dt><dd class="myans">' + esc((session.typed || {})[k] || "") + "</dd>" +
          "<dt>모범 답안</dt><dd>" + fmt(r.q.h || "") + "</dd></dl>" +
          '<details class="sg-ex"><summary>해설 보기</summary><div class="explain">' + explanationHTML(k, session.orders[k], null, r) + "</div></details>" +
          '<div class="sg-btns">' +
            '<button class="btn' + (a === "ok" ? " primary" : "") + '" data-act="sgset" data-key="' + esc(k) + '" data-v="ok">맞혔다</button>' +
            '<button class="btn' + (a === "bad" ? " primary" : "") + '" data-act="sgset" data-key="' + esc(k) + '" data-v="bad">틀렸다</button>' +
          "</div></div>";
      }).join("") + "</div>" +
      '<div class="ov-acts"><button class="btn" data-act="sgback">답안으로 돌아가기</button><span></span>' +
        '<button class="btn primary" data-act="sgdone"' + (left ? " disabled" : "") + ">" + (left ? "남은 채점 " + left + "개" : "결과 보기") + "</button></div>";
    setHTML(html);
  }

  function finish() {
    const items = session.keys.map(function (k) {
      const r = qv(k, session);
      const ch = session.answers[k];
      const it = { key: k, chosen: ch === undefined || ch === "pending" ? null : ch, order: session.orders[k], correct: isRight(r.q, ch) };
      if (session.typed && session.typed[k] && session.typed[k].trim()) { it.typed = session.typed[k]; if (session.auto && session.auto[k]) it.auto = true; }
      if (session.variants && session.variants[k]) it.variant = session.variants[k];
      return it;
    });
    const attempt = {
      id: "a" + Date.now() + Math.random().toString(36).slice(2, 6),
      quizId: session.quizId,
      mode: session.mode,
      grade: session.grade || "instant",
      ts: Date.now(),
      durSec: (Date.now() - session.start) / 1000,
      score: items.filter(function (i) { return i.correct; }).length,
      total: items.length,
      items: items
    };
    const h = history(); h.push(attempt); saveHistory(h);
    dropSession(session.id);
    session = null;
    Sync.request();
    renderResult(attempt.id);
    window.scrollTo({ top: 0 });
  }

  function explanationHTML(key, order, chosenOrig, rOverride) {
    const r = rOverride || qByKey(key);
    if (isExam(r.quiz)) return examExplanationHTML(r, chosenOrig);
    const q = r.q;
    let html = lectureExplanationHTML(r, order, chosenOrig);
    if (q.note) html = '<div class="xnote">' + fmt(q.note) + "</div>" + html;
    if (q.tg && q.tg.length) html += '<div class="together"><b>함께 알기</b><ul>' + q.tg.map(function (t) { return "<li>" + fmt(t) + "</li>"; }).join("") + "</ul></div>";
    return html;
  }
  function quoteHTML(ref, ex, extra) {
    if (!ex[1]) return '<blockquote class="ex-quote none"><span class="src">강의록 근거 없음</span>2026 강의록에서 다루지 않은 내용입니다.</blockquote>';
    return '<blockquote class="ex-quote"><span class="src">강의노트 ' + esc(ref.long) + (extra || "") + "</span>" + fmt(ex[2]) + "</blockquote>";
  }
  function lectureExplanationHTML(r, order, chosenOrig) {
    const q = r.q;
    let html = "";
    if (q.c) html += '<div class="concept"><b>기본 개념</b>' + fmt(q.c) + "</div>";
    if (q.sx) return html + comboExplanationHTML(r, order, chosenOrig);
    if (qType(q) === "self") {
      html = '<div class="exam-ans"><b>모범 답안</b> ' + fmt(q.h || "") + "</div>" + html + '<div class="ex-list">';
      (q.e || []).forEach(function (ex) {
        const ref = refInfo(r.quiz, ex[1]);
        const noImg = r.quiz.noImg || !ex[1];
        html += '<div class="ex' + (noImg ? " noimg" : "") + ' is-correct"><div><div class="ex-item is-correct">' +
          '<div class="ex-why">' + fmt(ex[0]) + "</div>" +
          quoteHTML(ref, ex) + "</div></div>" +
          (noImg ? "" : thumbHTML(ref, ref.long + " — " + ex[2])) + "</div>";
      });
      return html + "</div>";
    }
    const ansSet = answerSet(q);
    const chosenSet = Array.isArray(chosenOrig) ? chosenOrig : (typeof chosenOrig === "number" ? [chosenOrig] : []);
    const noImg = !!r.quiz.noImg;
    const groups = [], bySrc = {};
    order.forEach(function (orig, di) {
      const ref = refInfo(r.quiz, q.e[orig][1]);
      const none = !q.e[orig][1];
      const gk = noImg || none ? "o" + orig : ref.src;
      if (!bySrc[gk]) { bySrc[gk] = { ref: ref, items: [], none: none }; groups.push(bySrc[gk]); }
      bySrc[gk].items.push({ orig: orig, di: di });
    });
    html += '<div class="ex-list">';
    groups.forEach(function (g) {
      const hasCorrect = g.items.some(function (it) { return ansSet.indexOf(it.orig) >= 0; });
      const hasChosenWrong = g.items.some(function (it) { return chosenSet.indexOf(it.orig) >= 0 && ansSet.indexOf(it.orig) < 0; });
      let body = "";
      const quotes = [];
      const many = g.items.length > 1;
      g.items.forEach(function (it) {
        const ex = q.e[it.orig];
        const isCorrect = ansSet.indexOf(it.orig) >= 0;
        const isChosen = chosenSet.indexOf(it.orig) >= 0;
        let pills = isCorrect ? '<span class="pill ok">정답</span>' : '<span class="pill bad">오답</span>';
        if (isChosen) pills += '<span class="pill mine">내 선택</span>';
        body += '<div class="ex-item' + (isCorrect ? " is-correct" : (isChosen ? " is-chosen-wrong" : "")) + '">' +
          '<div class="ex-head">' + optLab(q, it.di) + " " + pills + "</div>" +
          '<div class="ex-opt">' + fmt(q.o[it.orig]) + "</div>" +
          '<div class="ex-why">' + fmt(ex[0]) + "</div>" +
          quoteHTML(g.ref, ex, many ? " (" + optLab(q, it.di) + " 근거)" : "") + "</div>";
        if (quotes.indexOf(ex[2]) < 0) quotes.push(ex[2]);
      });
      html += '<div class="ex' + (many ? " grouped" : "") + (noImg || g.none ? " noimg" : "") + (hasCorrect ? " is-correct" : (hasChosenWrong ? " is-chosen-wrong" : "")) + '">' +
        "<div>" + body + "</div>" +
        (noImg || g.none ? "" : thumbHTML(g.ref, g.ref.long + " — " + quotes.join(" / "))) +
        "</div>";
    });
    return html + "</div>";
  }

  function comboExplanationHTML(r, order, chosenOrig) {
    const q = r.q, noImg = !!r.quiz.noImg;
    const stm = {};
    const info = comboInfo(q);
    (info ? info.stm : []).forEach(function (x) { stm[x.l] = x.text; });
    const split = function (s) { return s.split(",").map(function (x) { return x.trim(); }); };
    const ansDi = order.indexOf(q.a);
    let html = '<div class="sx-sum"><b>정답</b> ' + CIRCLED[ansDi] + " " + esc(q.o[q.a]);
    const chosen = typeof chosenOrig === "number" ? split(q.o[chosenOrig]) : null;
    if (typeof chosenOrig === "number") {
      const cd = order.indexOf(chosenOrig);
      html += ' <span class="pill mine">내 선택 ' + CIRCLED[cd] + " " + esc(q.o[chosenOrig]) + "</span>";
    }
    html += "</div>";
    const groups = [], bySrc = {};
    q.sx.forEach(function (s, i) {
      const ref = refInfo(r.quiz, s[3]);
      const gk = noImg ? "s" + i : ref.src;
      if (!bySrc[gk]) { bySrc[gk] = { ref: ref, items: [] }; groups.push(bySrc[gk]); }
      bySrc[gk].items.push(s);
    });
    html += '<div class="ex-list">';
    groups.forEach(function (g) {
      const many = g.items.length > 1;
      let body = "", quotes = [], anyWrongPick = false;
      g.items.forEach(function (s) {
        const l = s[0], truth = s[1];
        const picked = chosen ? chosen.indexOf(l) >= 0 : null;
        const miss = picked !== null && picked !== truth;
        if (miss) anyWrongPick = true;
        let pills = truth ? '<span class="pill ok">옳음</span>' : '<span class="pill bad">틀림</span>';
        if (picked !== null) pills += '<span class="pill mine">' + (picked ? "내 선택에 포함" : "내 선택에서 빠짐") + "</span>";
        body += '<div class="ex-item' + (truth ? " is-correct" : "") + (miss ? " is-chosen-wrong" : "") + '">' +
          '<div class="ex-head">' + esc(l) + " " + pills + "</div>" +
          '<div class="ex-opt">' + fmt(stm[l] || "") + "</div>" +
          '<div class="ex-why">' + fmt(s[2]) + "</div>" +
          '<blockquote class="ex-quote"><span class="src">강의노트 ' + esc(g.ref.long) + (many ? " (" + esc(l) + " 근거)" : "") + "</span>" +
            fmt(s[4]) + "</blockquote></div>";
        if (quotes.indexOf(s[4]) < 0) quotes.push(s[4]);
      });
      html += '<div class="ex' + (many ? " grouped" : "") + (noImg ? " noimg" : "") + (anyWrongPick ? " is-chosen-wrong" : "") + '">' +
        "<div>" + body + "</div>" +
        (noImg ? "" : thumbHTML(g.ref, g.ref.long + " — " + quotes.join(" / "))) +
        "</div>";
    });
    return html + "</div>";
  }

  function examExplanationHTML(r, chosen) {
    const q = r.q;
    const set = answerSet(q);
    const chosenArr = Array.isArray(chosen) ? chosen : (typeof chosen === "number" ? [chosen] : []);
    let html = '<div class="exam-ans"><b>정답</b> ' + fmt(q.h) + "</div>";
    let inList = false;
    function closeList() { if (inList) { html += "</ul>"; inList = false; } }
    (q.x || []).forEach(function (line) {
      const t = line.trim();
      let m;
      if ((m = t.match(/^#\s*(.*)$/))) { closeList(); html += '<h4 class="xh">' + fmt(m[1]) + "</h4>"; return; }
      if ((m = t.match(/^-\s+(.*)$/))) { if (!inList) { html += '<ul class="xl">'; inList = true; } html += "<li>" + fmt(m[1]) + "</li>"; return; }
      closeList();
      if ((m = t.match(/^→\s*(.*)$/))) { html += '<div class="xfix">→ ' + fmt(m[1]) + "</div>"; return; }
      if ((m = t.match(/^!\s*(.*)$/))) { html += '<div class="xwarn">' + fmt(m[1]) + "</div>"; return; }
      if ((m = t.match(/^\+\s*(.*)$/))) { html += '<div class="xplus">' + fmt(m[1]) + "</div>"; return; }
      const ci = CIRCLED.indexOf(t.charAt(0));
      if (ci >= 0) {
        const cls = set.indexOf(ci) >= 0 && qType(q) !== "self" ? " ok" : (chosenArr.indexOf(ci) >= 0 ? " bad" : "");
        html += '<div class="xopt' + cls + '">' + fmt(t) + "</div>";
        return;
      }
      html += '<p class="xp">' + fmt(t) + "</p>";
    });
    closeList();
    const ref = refInfo(r.quiz, q.p || 1);
    html += '<div class="xsrc">' + thumbHTML(ref, "원본 시험지 " + ref.long) +
      '<div class="hint">원본 시험지 ' + esc(ref.long) + (r.quiz.note ? "<br>" + esc(r.quiz.note) : "") + "</div></div>";
    return '<div class="exam-x">' + html + "</div>";
  }

  const BOGI_LINE = /^(?:[ㄱ-ㅎ]|[가나다라마바사아자차카타파하]|[A-Ha-h]|IV|V|I{1,3})[.)]\s|^\([가나다라마바사아자차카타파하]\)\s/;
  function examStemHTML(r, num) {
    const q = r.q;
    const lines = qStem(q).split(NL);
    let out = "", first = true, para = [], figShown = false, box = [];
    function flush() {
      if (!para.length) return;
      const txt = para.join(NL);
      out += first ? '<p class="qtext"><span class="qn">' + num + ".</span> " + fmt(txt) + "</p>" : '<p class="qmore">' + fmt(txt) + "</p>";
      first = false; para = [];
    }
    function flushBox() { if (box.length) { out += '<div class="bogi">' + fmt(box.join(NL)) + "</div>"; box = []; } }
    lines.forEach(function (ln) {
      const t = ln.trim();
      if (t && BOGI_LINE.test(t)) { flush(); box.push(t); return; }
      flushBox();
      if (!t) { flush(); return; }
      if (t.indexOf("[공통 지문]") === 0) { flush(); out += '<div class="shared">' + fmt(t.replace("[공통 지문]", "").trim()) + "</div>"; return; }
      if (t.charAt(0) === "|") {
        flush();
        out += '<div class="bogi">' + fmt(t.replace(/^\|\s*|\s*\|$/g, "").split(" / ").join(NL)) + "</div>";
        return;
      }
      if (t === "[그림]" || t === "[표]") {
        flush();
        if (q.figs && q.figs.length) {
          if (!figShown) {
            out += '<div class="figs">' + q.figs.map(function (src) {
              return '<button type="button" class="thumb figimg" data-src="' + esc(src) + '" data-cap="' + esc(num + "번 그림") + '" title="크게 보기">' +
                '<img data-img="' + esc(src) + '" alt="' + esc(num + "번 그림") + '"></button>';
            }).join("") + "</div>";
            figShown = true;
          }
          return;
        }
        const ref = refInfo(r.quiz, q.p || 1);
        out += '<div class="figline">' + thumbHTML(ref, "원본 시험지 " + ref.long) + '<span class="hint">그림과 표는 원본 시험지에서 확인</span></div>';
        return;
      }
      para.push(t);
    });
    flush(); flushBox();
    return out;
  }


  const DOCKIND = {
    lecture: { name: "강의록 원본", suffix: "강의록", order: 0 },
    lecsupp: { name: "기출 보완판", suffix: "기출 보완판", order: 1 },
    guide: { name: "슬라이드 해설", suffix: "슬라이드 해설", order: 2 },
    transcript: { name: "녹음본 정리", suffix: "녹음본 정리", order: 3 }
  };
  function docKind(d) { return DOCKIND[d.kind] || DOCKIND.lecsupp; }
  function docsOf(sid, kind) {
    return (window.QUIZ_DOCS || []).filter(function (d) {
      return d.subjectId === sid && (!kind || (d.kind || "lecsupp") === kind);
    });
  }
  function downloadDoc(id, btn) {
    const d = (window.QUIZ_DOCS || []).filter(function (x) { return x.id === id; })[0];
    if (!d) return;
    const subj = SUBJ[d.subjectId] ? SUBJ[d.subjectId].name + " " : "";
    const fname = d.file || (d.src ? String(d.src).split("/").pop() : "");
    const name = fname || koWeek(subj + d.week + " " + d.title.replace(/\s*:\s*/g, " - ").replace(/[\\/*?"<>|]/g, " ") + " (" + docKind(d).suffix + (d.label ? " " + d.label.replace(/[\\/*?"<>|:]/g, " ") : "") + ").pdf");
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = "받는 중";
    const p = window.QUIZ_DOC ? window.QUIZ_DOC(d.id) : Promise.resolve(encodeURI(d.src));
    p.then(function (url) {
      const a = document.createElement("a");
      a.href = url; a.download = name; a.rel = "noopener";
      document.body.appendChild(a); a.click(); a.remove();
    }, function (e) { alert("PDF를 받지 못했습니다: " + (e && e.message || e)); })
      .then(function () { btn.disabled = false; btn.textContent = label; });
  }

  function examRank(qz) {
    const t = qz.title || "";
    let m = t.match(/^(\d{4})학년도\s*(\d)학기\s*(중간|기말)?/);
    if (m) return +m[1] * 1000 + +m[2] * 100 + (m[3] === "기말" ? 20 : m[3] === "중간" ? 10 : 0) + (/대비/.test(t) ? 0 : 5);
    m = t.match(/\(v(\d{4})\)/) || t.match(/(\d{4})/);
    return m ? +m[1] * 1000 : 0;
  }

  function fmtDay(ts) {
    const d = new Date(ts), now = new Date();
    return (d.getFullYear() !== now.getFullYear() ? d.getFullYear() + "년 " : "") + (d.getMonth() + 1) + "월 " + d.getDate() + "일";
  }
  function updDay(s) { const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? +m[2] + "월 " + +m[3] + "일" : String(s); }
  function sizeTxt(kb) { return kb ? (kb >= 1024 ? (kb / 1024).toFixed(1) + "MB" : kb + "KB") : ""; }
  function isFull(a) { return a.mode !== "wrong" && a.mode !== "star"; }

  function viewCtx() {
    const h = history(), att = {}, sess = {};
    h.forEach(function (a) { if (isFull(a)) (att[a.quizId] = att[a.quizId] || []).push(a); });
    sessionList().forEach(function (s) { if (!sess[s.quizId]) sess[s.quizId] = s; });
    return { h: h, att: att, sess: sess, st: null };
  }
  function statsOf(V) { return V.st || (V.st = qStats(V.h)); }

  function profNames(qz) { return String((qz && qz.prof) || "").split(/\s*·\s*/).filter(Boolean).join(", "); }
  function roundLabel(qz) { const m = String(qz.title).match(/(\d+회)$/) || String(qz.title).match(/\((CBT 반영(?: \d+회)?)\)$/); return m ? m[1] : ""; }
  function topicOf(t) { return String(t).replace(/ \([^)]*\)$/, "").replace(/ (?:\d+회|기출)$/, ""); }
  function exsetLabel(qz) { return qz.exScope === "prof" || qz.exScope === "allmine" ? profNames(qz) + " 교수" : qz.exScope === "all" ? "전체 범위" : "기출"; }
  function exsetMLabel(qz) { return qz.exScope === "prof" || qz.exScope === "allmine" ? "교수 기출" : qz.exScope === "all" ? "전체 기출" : "기출"; }

  function tile(V, id, lab, mlab, n, full) {
    const s = V.sess[id], fa = V.att[id] || [], last = fa[fa.length - 1];
    let cls = "tile", r, d = "";
    if (s) { cls += " go"; r = '<span class="r">' + Object.keys(s.answers).length + " / " + s.keys.length + "</span>"; d = "푸는 중"; }
    else if (last) {
      const p = pct(last);
      r = '<span class="r' + (p >= 80 ? " ok" : p < 60 ? " lo" : "") + '">' + last.score + " / " + last.total + "</span>";
      d = fmtDay(last.ts);
    } else r = '<span class="r no">' + n + "문항</span>";
    const l = mlab && mlab !== lab ? '<span class="dlab">' + esc(lab) + '</span><span class="mlab">' + esc(mlab) + "</span>" : esc(lab);
    return '<button type="button" class="' + cls + '" data-act="start" data-id="' + esc(id) + '"' + (full ? ' title="' + esc(koWeek(full)) + '"' : "") + ">" +
      '<span class="l">' + l + "</span>" + r + (d ? '<span class="d">' + d + "</span>" : "") + "</button>";
  }

  function gradesWithData() { return GRADES.filter(function (g) { return subjectsOfGrade(g).some(function (s) { return hasData(s.id); }); }); }
  function reviewCount(V) { return reviewPool(statsOf(V)).length; }
  function newsCount() {
    const ups = window.QUIZ_UPDATES || [], seen = load("mq_upd_seen", "");
    const lim = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    return ups.filter(function (u) { return u.d > seen && u.d >= lim; }).length;
  }
  function sideHTML(V, active) {
    let h = "";
    gradesWithData().forEach(function (g) {
      const subs = subjectsOfGrade(g).filter(function (s) { return hasData(s.id); });
      const terms = subs.map(function (s) { return s.term; }).filter(function (t, i, a) { return t && a.indexOf(t) === i; });
      h += '<div class="g">' + esc(g + (terms.length === 1 ? " " + terms[0] : "")) + "</div>" + subs.map(function (s) {
        return '<button type="button" data-subject="' + s.id + '" class="' + (active === s.id ? "on" : "") + '">' + esc(s.name) + "</button>";
      }).join("");
    });
    const nr = reviewCount(V), nn = newsCount();
    h += "<hr>" +
      '<button type="button" data-act="review" class="' + (active === "review" ? "on" : "") + '">복습 (오답·★)' + (nr ? '<span class="n">' + nr + "</span>" : "") + "</button>" +
      '<button type="button" data-act="news" class="' + (active === "news" ? "on" : "") + '">새 소식' + (nn ? '<span class="n">' + nn + "</span>" : "") + "</button>";
    return '<nav class="side" aria-label="과목">' + h + "</nav>";
  }
  function mselHTML(V, active) {
    const g = settings.grade;
    const subs = subjectsOfGrade(g).filter(function (s) { return hasData(s.id); });
    const nr = reviewCount(V), nn = newsCount();
    return '<div class="msel"><select data-msel="grade" aria-label="학년">' + gradesWithData().map(function (x) {
        return "<option" + (x === g ? " selected" : "") + ">" + esc(x) + "</option>";
      }).join("") + "</select>" +
      '<select data-msel="subject" aria-label="과목">' + (SUBJ[active] ? "" : '<option value="" selected>과목</option>') + subs.map(function (s) {
        return '<option value="' + s.id + '"' + (s.id === active ? " selected" : "") + ">" + esc(s.name) + "</option>";
      }).join("") + "</select></div>" +
      '<div class="mlinks"><button type="button" data-act="review" class="' + (active === "review" ? "on" : "") + '">복습' + (nr ? ' <span class="n">' + nr + "</span>" : "") + "</button>" +
      '<button type="button" data-act="news" class="' + (active === "news" ? "on" : "") + '">새 소식' + (nn ? ' <span class="n">' + nn + "</span>" : "") + "</button></div>";
  }
  function setShell(V, active, main) {
    setHTML('<div class="shell">' + sideHTML(V, active) + '<div class="main">' + mselHTML(V, active) + main + "</div></div>");
    app.classList.add("wide");
  }

  const openLec = {};
  function docLine(d) {
    return '<div class="f"><span>' + esc(docKind(d).name + (d.label ? " " + d.label : "")) + '</span><span class="n">' + (d.pages ? d.pages + "쪽" : "") + "</span>" +
      '<span class="n">' + sizeTxt(d.kb) + '</span><button type="button" class="btn sm" data-act="doc" data-id="' + esc(d.id) + '">받기</button></div>';
  }
  function rdCell(d) {
    if (!d) return '<td class="rdc"></td>';
    const r = rdOf(d.id), id = esc(d.id);
    return '<td class="rdc"><span class="ml">회독</span><span class="rd">' +
      '<button type="button" class="btn sq" data-act="rdpass" data-id="' + id + '" data-v="-1" aria-label="회독 줄이기">−</button>' +
      '<b data-rd="' + id + '">' + (r.passes || 0) + "</b>" +
      '<button type="button" class="btn sq" data-act="rdpass" data-id="' + id + '" data-v="1" aria-label="회독 늘리기">+</button></span>' +
      '<span class="n" data-rdd="' + id + '">' + (r.passes && r.upd ? fmtDay(r.upd) : "") + "</span></td>";
  }
  function weekRow(V, g) {
    const docs = g.docs.slice().sort(function (a, b) { return docKind(a).order - docKind(b).order; });
    const lec = docs.filter(function (d) { return d.kind === "lecture"; })[0] || null;
    const topics = g.map(function (q) { return topicOf(q.title); }).filter(function (t, i, a) { return a.indexOf(t) === i; });
    const mixed = topics.length > 1;
    const first = g[0];
    const title = lec ? lec.title : first ? (mixed ? topics.join(", ") : topicOf(first.title)) : docs[0].title;
    const prof = String((lec && lec.prof) || (first && first.prof) || (docs[0] && docs[0].prof) || "").split(/\s*·\s*/).filter(Boolean).join(", ");
    const prac = g.filter(function (q) { return !q.exset; });
    const exs = g.filter(function (q) { return q.exset; }).sort(function (a, b) { return (a.exsetOf ? 0 : 1) - (b.exsetOf ? 0 : 1); });
    const pt = prac.map(function (q) {
      const rl = roundLabel(q), lab = mixed ? topicOf(q.title) : rl || "연습 문제";
      return tile(V, q.id, lab, mixed ? lab : rl ? "연습 " + rl : "연습 문제", q.questions.length, q.week + " " + q.title);
    }).join("");
    const et = exs.map(function (q) {
      return tile(V, q.id, mixed ? topicOf(q.title) : exsetLabel(q), mixed ? topicOf(q.title) : exsetMLabel(q), q.questions.length, q.week + " " + q.title);
    }).join("");
    const open = !!openLec[g.key];
    const lecCell = docs.length
      ? '<button type="button" class="lec' + (open ? " open" : "") + '" data-act="lec" data-g="' + esc(g.key) + '" aria-expanded="' + open + '">' +
          '<span class="tt">' + esc(title) + '<span class="dlc">자료 ' + docs.length + "</span></span>" +
          '<span class="pf"><span>' + esc(prof) + "</span></span></button>" +
        '<div class="panel"' + (open ? "" : " hidden") + ">" + docs.map(docLine).join("") + "</div>"
      : '<div class="lec"><span class="tt">' + esc(title) + '</span><span class="pf"><span>' + esc(prof) + "</span></span></div>";
    return '<tr><td class="w">' + (weekNum(g) || "") + '</td><td class="lc">' + lecCell + "</td>" +
      rdCell(lec) +
      '<td class="tc"><div class="tiles">' + pt + '</div></td><td class="tc"><div class="tiles">' + et + "</div></td></tr>";
  }
  function weekTable(V, groups) {
    return '<table class="t wk"><thead><tr><th>주 차</th><th>강의</th><th class="rdc">회독</th><th>연습 문제</th><th>기출</th></tr></thead><tbody>' +
      groups.map(function (g) { return weekRow(V, g); }).join("") + "</tbody></table>";
  }
  function rangeName(r) { return String(r.label || "").replace(/고사 범위$/, " 범위"); }
  function weeksSpan(ws) {
    ws = ws.filter(Boolean);
    if (!ws.length) return "";
    const a = Math.min.apply(null, ws), b = Math.max.apply(null, ws);
    return (a === b ? a : a + "~" + b) + "주 차";
  }
  function subjectHTML(V, subj) {
    const sid = subj.id;
    const lq = lectureQuizzes(sid), eq = examQuizzes(sid), dl = docsOf(sid);
    const groups = [], byKey = {};
    const gkey = function (x) { return x.week + (x.part ? "#" + x.part : ""); };
    const grp = function (x) {
      const k = gkey(x);
      if (!byKey[k]) { byKey[k] = []; byKey[k].key = k; byKey[k].week = x.week; byKey[k].docs = []; groups.push(byKey[k]); }
      return byKey[k];
    };
    lq.forEach(function (qz) { grp(qz).push(qz); });
    dl.forEach(function (d) { grp(d).docs.push(d); });
    groups.sort(function (a, b) { return weekNum(a) - weekNum(b); });
    const ranges = subj.mixRanges || [];
    const mid = ranges.filter(function (r) { return r.key === "mid"; })[0];
    const isMid = function (g) { return !!mid && weekNum(g) >= mid.from && weekNum(g) <= mid.to; };
    const numbered = groups.filter(function (g) { return weekNum(g) > 0; });
    const extra = groups.filter(function (g) { return !weekNum(g); });
    const mainG = numbered.filter(function (g) { return !isMid(g); }), midG = numbered.filter(isMid);

    const prac = lq.filter(function (q) { return !q.exset; });
    const done = prac.filter(function (q) { return (V.att[q.id] || []).length; }).length;
    let sc = 0, tot = 0;
    lq.concat(eq).forEach(function (q) { const a = V.att[q.id]; if (a && a.length) { sc += a[a.length - 1].score; tot += a[a.length - 1].total; } });
    const lastTs = V.h.filter(function (a) { return subjectOf(a.quizId) === sid; }).reduce(function (m, a) { return Math.max(m, a.ts); }, 0);
    const fin = ranges.filter(function (r) { return r.key !== "mid"; })[0];
    const lecDocs = dl.filter(function (d) { return d.kind === "lecture"; });
    const rdIn = function (r) { return lecDocs.filter(function (d) { const w = weekNum(d); return !r || (w >= r.from && w <= r.to); }); };
    const finDocs = rdIn(fin), midDocs = mid ? rdIn(mid) : [];
    const avgRd = finDocs.length ? finDocs.reduce(function (n, d) { return n + (rdOf(d.id).passes || 0); }, 0) / finDocs.length : null;
    const finSpan = fin ? weeksSpan(numbered.filter(function (g) { return weekNum(g) >= fin.from && weekNum(g) <= fin.to; }).map(weekNum)) : "";
    let html = '<div class="shead"><div><h1>' + esc(subj.name) + '</h1><div class="gap">' +
        "<span>" + esc(subj.grade + " " + subj.term) + "</span>" +
        (finSpan ? "<span>" + esc(rangeName(fin)) + " " + finSpan + "</span>" : "") +
        (lastTs ? "<span>마지막 풀이 " + fmtDay(lastTs) + "</span>" : "") + "</div></div>" +
      '<div class="stat">' +
        (prac.length ? "<div><b>" + done + " / " + prac.length + "</b>푼 연습 세트</div>" : "") +
        '<div title="세트마다 가장 최근 응시를 문항 수만큼 반영"><b>' + (tot ? Math.round(sc / tot * 100) + "%" : "-") + "</b>정답률</div>" +
        (avgRd !== null ? '<div' + (fin ? ' title="' + esc(rangeName(fin)) + ' 강의록만 셈"' : "") + '><b data-avgrd="' +
          esc(finDocs.map(function (d) { return d.id; }).join(",")) + '">' + avgRd.toFixed(1) + "</b>평균 회독</div>" : "") + "</div></div>";

    if (mainG.length) html += '<div class="hd"><h2>주 차별</h2></div>' + weekTable(V, mainG);
    if (midG.length) {
      html += '<details class="fold" id="foldMid"' + (load("mq_fold_mid", false) ? " open" : "") + ">" +
        "<summary><b>" + esc(rangeName(mid)) + '</b><span class="hint">' + weeksSpan(midG.map(weekNum)) + "</span>" +
        (midDocs.length ? '<span class="hint">평균 회독 <b data-avgrd="' + esc(midDocs.map(function (d) { return d.id; }).join(",")) + '">' +
          (midDocs.reduce(function (n, d) { return n + (rdOf(d.id).passes || 0); }, 0) / midDocs.length).toFixed(1) + "</b></span>" : "") +
        "</summary>" + weekTable(V, midG) + "</details>";
    }

    const rows = [];
    const rowOf = function (label, span) { let r = rows.filter(function (x) { return x.label === label; })[0]; if (!r) { r = { label: label, span: span, tiles: [] }; rows.push(r); } return r; };
    const mixIds = ranges.length ? ranges.slice().sort(function (a, b) { return (a.key === "mid") - (b.key === "mid"); }).map(function (r) { return "MIX:" + sid + ":" + r.key; }) : ["MIX:" + sid];
    mixIds.forEach(function (id) {
      const n = mixCount(id);
      if (!n) return;
      const r = mixRange(id);
      rowOf(r ? rangeName(r) : "전체 범위", weeksSpan(mixQuizzes(id).map(weekNum))).tiles.push(tile(V, id, "랜덤 20문제", "", Math.min(20, n), quizMeta(id).title));
    });
    extra.forEach(function (g) {
      const w = koWeek(g.week);
      const r = ranges.filter(function (x) { return w.indexOf(rangeName(x).split(" ")[0]) === 0; })[0];
      const row = r ? rowOf(rangeName(r), "") : rowOf(w, "");
      g.forEach(function (q) { row.tiles.push(tile(V, q.id, topicOf(q.title), "", q.questions.length, q.week + " " + q.title)); });
    });
    if (rows.length) {
      html += '<div class="hd"><h2>범위 종합</h2></div><table class="t rng"><tbody>' + rows.map(function (r) {
        return '<tr><td class="rn">' + esc(r.label) + (r.span ? ' <span class="hint">' + r.span + "</span>" : "") + '</td><td><div class="tiles">' + r.tiles.join("") + "</div></td></tr>";
      }).join("") + "</tbody></table>";
    }

    if (eq.length) {
      const eg = [], byBase = {};
      eq.forEach(function (qz) { const k = qz.base || qz.id; if (!byBase[k]) { byBase[k] = []; eg.push(byBase[k]); } byBase[k].push(qz); });
      eg.sort(function (a, b) { return examRank(b[0]) - examRank(a[0]); });
      html += '<div class="hd"><h2>기출 시험</h2></div><table class="t rng"><tbody>' + eg.map(function (g) {
        return '<tr><td class="rn">' + esc(String(g[0].title).replace(/ \(Claude 보완\)$/, "")) + '</td><td><div class="tiles">' +
          g.map(function (q) { return tile(V, q.id, q.ver || "기출", "", q.questions.length, q.title); }).join("") + "</div></td></tr>";
      }).join("") + "</tbody></table>";
    }
    if (!mainG.length && !midG.length && !rows.length && !eq.length) html += '<p class="empty">아직 문항이 없습니다.</p>';
    return html;
  }

  function rdStats() {
    Array.prototype.forEach.call(app.querySelectorAll("[data-avgrd]"), function (el) {
      const ids = String(el.dataset.avgrd || "").split(",").filter(Boolean);
      if (ids.length) el.textContent = (ids.reduce(function (n, id) { return n + (rdOf(id).passes || 0); }, 0) / ids.length).toFixed(1);
    });
  }

  let page = "home";
  function renderHome() {
    page = "home";
    setNav("home");
    ensureSelection();
    const subj = SUBJ[settings.subject];
    const V = viewCtx();
    setShell(V, subj ? subj.id : "", subj ? subjectHTML(V, subj) : '<p class="empty">아직 과목이 없습니다.</p>');
    const fm = document.getElementById("foldMid");
    if (fm) fm.addEventListener("toggle", function () { save("mq_fold_mid", fm.open); });
  }

  function renderNews() {
    page = "news";
    setNav("");
    const ups = window.QUIZ_UPDATES || [];
    if (ups.length) save("mq_upd_seen", ups[0].d);
    const V = viewCtx();
    setShell(V, "news", "<h1>새 소식</h1>" + (ups.length ? ups.map(function (u) {
      return '<div class="news-day"><h2>' + esc(updDay(u.d)) + "</h2><ul>" + u.items.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul></div>";
    }).join("") : '<p class="empty">새 소식이 없습니다.</p>'));
  }

  let ovCtx = null;
  function srcSummary(qs) {
    const seen = [], add = function (x) { if (x && seen.indexOf(x) < 0) seen.push(x); };
    qs.forEach(function (q) {
      String(q.src || (String(q.q || "").match(SRC_TAG) || [])[1] || "").split(/\s*[=≈]\s*/).forEach(function (seg) {
        const m = seg.match(/^(20\d\d(?:-[12])? (?:중간|기말)|20\d\d 인터넷문제|기출문제집|★ (?:중간|기말) 정리)/);
        if (m) add(m[1].replace(/^★ /, ""));
      });
    });
    return seen.sort(function (a, b) {
      const key = function (s) { const m = s.match(/(20\d\d)(?:-([12]))?/); return m ? +m[1] * 10 + (+m[2] || 0) : 0; };
      return key(b) - key(a) || (a < b ? -1 : 1);
    });
  }
  function starBtn(key) {
    const on = isStar(key);
    return '<button type="button" class="star' + (on ? " on" : "") + '" data-act="star" data-key="' + esc(key) + '" aria-pressed="' + on + '">' + (on ? "★" : "☆") + "</button>";
  }
  function renderOverview(quizId) {
    const mix = isMix(quizId);
    if (!mix && !BY_ID[quizId]) return renderHome();
    page = "";
    setNav("");
    const qz = BY_ID[quizId], meta = quizMeta(quizId), subj = SUBJ[subjectOf(quizId)] || { name: "" };
    const exam = !mix && isExam(qz);
    let qs = [];
    if (mix) mixQuizzes(quizId).forEach(function (z) { qs = qs.concat(z.questions); }); else qs = qz.questions;
    const n = mix ? Math.min(20, qs.length) : qs.length;
    const V = viewCtx();
    const fa = V.att[quizId] || [];
    const ex = V.sess[quizId] || null;
    const last = mix ? null : lastAttempt(quizId);
    const wrongKs = last ? last.items.filter(function (i) { return !i.correct && qByKey(i.key); }).map(function (i) { return i.key; }) : [];
    const starKs = mix ? [] : starKeysOf(quizId);
    ovCtx = { quizId: quizId, ex: ex, wrong: wrongKs, star: starKs };

    const crumb = [subj.name];
    if (mix) { crumb.push(weeksSpan(mixQuizzes(quizId).map(weekNum))); crumb.push(mixQuizzes(quizId).length + "개 세트"); }
    else if (exam) crumb.push("기출 시험");
    else {
      crumb.push(weekNum(qz) ? weekNum(qz) + "주 차" : koWeek(qz.week));
      if (qz.prof) crumb.push(profNames(qz));
      if (qz.exset) crumb.push(qz.exScope === "prof" ? "이번 교수 출제만" : qz.exScope === "all" ? "다른 교수 출제 포함" : qz.exScope === "allmine" ? "모두 이번 교수 출제" : "주 차별 기출");
    }
    const srcs = mix ? [] : srcSummary(qs);
    if (srcs.length) crumb.push("출처 " + srcs.join(", "));

    const cnt = {};
    qs.forEach(function (q) { const k = isComboQ(q) ? "combo" : qType(q); cnt[k] = (cnt[k] || 0) + 1; });
    const kinds = [["mc", "한 개 고르기"], ["combo", "조합형"], ["multi", "여러 개 고르기"], ["pick", "모두 고르기"], ["self", "주관식"]]
      .filter(function (k) { return cnt[k[0]]; }).map(function (k) { return k[1] + " " + cnt[k[0]]; }).join(", ");
    const lastF = fa[fa.length - 1], firstF = fa[0];
    const bestF = fa.reduce(function (m, a) { return !m || pct(a) > pct(m) ? a : m; }, null);
    const g = settings.gradeMode === "end" ? "end" : "instant";
    const noShuffle = exam;

    let html = '<div class="crumb">' + crumb.map(function (c) { return "<span>" + esc(c) + "</span>"; }).join("") + "</div>" +
      '<h1 class="ov-t">' + esc(mix ? meta.title : qz.title) + "</h1>" +
      '<div class="ovstat">' +
        "<div><b>" + n + "문항</b>" + esc(mix ? "범위 안에서 무작위" : kinds) + "</div>" +
        "<div><b>" + fa.length + "회</b>응시</div>" +
        "<div><b>" + (lastF ? lastF.score + " / " + lastF.total : "-") + "</b>최근" + (lastF ? " (" + fmtDay(lastF.ts) + ")" : "") + "</div>" +
        "<div><b>" + (bestF ? bestF.score : "-") + "</b>최고" + (fa.length > 1 ? ' <span class="muted">첫 응시 ' + firstF.score + "</span>" : "") + "</div>" +
      "</div>" +
      '<div class="optg">' +
        '<div class="k">채점</div><div role="radiogroup" aria-label="채점">' +
          '<label class="ck"><input type="radio" name="ovGrade" value="instant"' + (g === "instant" ? " checked" : "") + ">문항마다 바로</label>" +
          '<label class="ck"><input type="radio" name="ovGrade" value="end"' + (g === "end" ? " checked" : "") + ">끝까지 풀고 한 번에</label></div>" +
        '<div class="k">섞기</div><div' + (noShuffle ? ' title="기출은 해설이 선지 번호를 가리켜 섞지 않습니다"' : "") + ">" +
          '<label class="ck"><input type="checkbox" id="setOpts"' + (settings.shuffleOpts && !noShuffle ? " checked" : "") + (noShuffle ? " disabled" : "") + ">선지 순서</label>" +
          '<label class="ck"><input type="checkbox" id="setQs"' + ((settings.shuffleQs || mix) && !noShuffle ? " checked" : "") + (noShuffle || mix ? " disabled" : "") + ">문제 순서</label></div>" +
      "</div>" +
      (!mix && qz.note ? '<details class="ov-note"><summary>세트 설명</summary><p>' + esc(qz.note) + "</p></details>" : "");
    if (fa.length) {
      const weak = mix ? [] : weakQuestions(quizId, 5);
      html += '<div class="two"><div><div class="sh">점수 추이</div><div class="chartbox">' + chartSVG(fa) + "</div></div>" +
        (weak.length ? '<div class="weak"><div class="sh">자주 틀린 문항</div>' + weak.map(function (w) {
          const r = qByKey(w.key);
          return '<div class="r"><span class="c">' + w.s.wrong + " / " + w.s.seen + '</span><span class="wt">' + esc(qNumLabel(r).replace(/번$/, "")) + ". " +
            fmt(stemOf(qStem(r.q).replace("[공통 지문] ", ""))) + "</span>" + starBtn(w.key) + "</div>";
        }).join("") + "</div>" : "<div></div>") + "</div>";
    }
    html += '<details class="ov-how"><summary>풀이 방법</summary><ul>' +
      "<li>답안 표기란의 번호를 누르면 그 문항으로 갑니다.</li>" +
      "<li>답하지 않고 넘긴 문항은 점선 칸으로 남고, 끝낼 때 틀린 것으로 셉니다.</li>" +
      "<li>S 키나 ☆ 단추를 누르면 ★로 바뀝니다. ★ 문항은 복습에서 모아 풉니다.</li>" +
      (cnt.self ? "<li>주관식은 모범 답안과 같으면 맞힘, 다르면 해설을 보고 직접 채점합니다.</li>" : "") +
      "</ul></details>" +
      (ex && (ex.redo || ex.dropped) ? '<p class="ov-note">' + [ex.redo ? "문항이 바뀌어 " + ex.redo + "개는 다시 풀어야 합니다." : "",
        ex.dropped ? "없어진 문항 " + ex.dropped + "개는 뺐습니다." : ""].filter(Boolean).join(" ") + "</p>" : "") +
      '<div class="ov-acts"><button class="btn" data-act="home">목록으로</button>' +
        '<button class="btn" data-act="print" data-id="' + esc(quizId) + '">인쇄</button><span></span>' +
        (starKs.length ? '<button class="btn" data-act="ovrun" data-mode="star">★ ' + starKs.length + "문제</button>" : "") +
        (wrongKs.length ? '<button class="btn" data-act="ovrun" data-mode="wrong">틀린 ' + wrongKs.length + "문제</button>" : "") +
        (ex ? '<button class="btn" data-act="discard" data-id="' + ex.id + '" data-ov="' + esc(quizId) + '">버리기</button><button class="btn" data-act="begin">새로 시작</button><button class="btn primary" data-act="continue" data-id="' + ex.id + '">이어 풀기 ' + Object.keys(ex.answers).length + " / " + ex.keys.length + "</button>"
          : '<button class="btn primary wide-btn" data-act="begin">' + (mix ? "시작" : "전체 시작") + "</button>") +
      "</div>";
    setHTML(html);
    const so = document.getElementById("setOpts"), sq = document.getElementById("setQs");
    if (so) so.onchange = function (e) { settings.shuffleOpts = e.target.checked; saveSettings(); };
    if (sq) sq.onchange = function (e) { settings.shuffleQs = e.target.checked; saveSettings(); };
    Array.prototype.forEach.call(document.querySelectorAll('input[name="ovGrade"]'), function (el) {
      el.onchange = function () { settings.gradeMode = el.value; saveSettings(); };
    });
    window.scrollTo({ top: 0 });
  }
  function gradeNow() {
    const el = document.querySelector('input[name="ovGrade"]:checked');
    return el ? el.value : settings.gradeMode === "end" ? "end" : "instant";
  }
  function beginFromOverview() {
    if (!ovCtx) return renderHome();
    if (ovCtx.ex) dropSession(ovCtx.ex.id);
    startQuiz(ovCtx.quizId, isMix(ovCtx.quizId) ? "mix" : "full", { grade: gradeNow() });
  }
  function runFromOverview(mode) {
    if (!ovCtx) return renderHome();
    startQuiz(ovCtx.quizId, mode, { grade: gradeNow(), keys: mode === "star" ? ovCtx.star : ovCtx.wrong });
  }

  function renderQuiz(justAnswered) {
    if (!sessionValid()) { session = null; return renderHome(); }
    setNav("");
    const key = session.keys[session.pos];
    const r = qv(key, session);
    const q = r.q;
    const exam = isExam(r.quiz);
    const t = qType(q);
    const order = session.orders[key];
    const chosen = session.answers[key];
    const answered = chosen !== undefined;
    const end = isEnd();
    const graded = answered && !end;
    const revealed = t === "self" && session.reveal && session.reveal[key];
    const sel = (session.sel && session.sel[key]) || [];
    const passed = session.passed || {};
    const meta = quizMeta(session.quizId);
    const subjName = SUBJ[subjectOf(session.quizId)] ? SUBJ[subjectOf(session.quizId)].name : "";
    const total = session.keys.length;
    const doneN = Object.keys(session.answers).length;
    const correctN = session.keys.filter(function (k) { return session.answers[k] !== undefined && isRight(qv(k, session).q, session.answers[k]); }).length;

    const qmap = '<aside class="qmap" aria-label="답안 표기란"><div class="qmap-h"><span>답안 표기란</span><span>' + doneN + "/" + total + "</span></div>" +
      '<div class="qmap-grid">' + session.keys.map(function (k, i) {
        const a = session.answers[k];
        const st = a === undefined ? (passed[k] ? "pass" : "") : end ? "done" : (isRight(qv(k, session).q, a) ? "ok" : "bad");
        const c = st + (i === session.pos ? " cur" : "");
        const tip = a === undefined ? (passed[k] ? " 넘김" : "") : end ? " 답함" : st === "ok" ? " 맞힘" : " 틀림";
        return '<button type="button" class="' + c.trim() + '" data-act="jump" data-pos="' + i + '" title="' + (i + 1) + "번" + tip + '">' + (i + 1) + "</button>";
      }).join("") + "</div>" +
      '<div class="qmap-f"><button type="button" class="btn small' + (end ? " primary" : "") + '" data-act="finish">' + (end ? "답안 제출" : "끝내고 결과 보기") + "</button></div></aside>";

    const mixOrWrong = isMix(session.quizId) || isRev(session.quizId) || session.mode === "wrong" || session.mode === "star";
    const from = srcLine(r, mixOrWrong);
    const showSrc = exam || !!from;
    const num = session.pos + 1;
    const starOn = isStar(key);
    let html =
      '<div class="qhead"><div class="qh-l"><b>' + esc(isMix(session.quizId) || isRev(session.quizId) ? meta.title : (exam ? "" : (weekNum(meta) ? weekNum(meta) + "주 차 " : meta.week + " ")) + meta.title) + "</b>" +
        '<span class="hint">' + esc(subjName) + "</span>" +
        (session.mode === "full" || session.mode === "mix" ? "" : '<span class="badge">' + modeLabel(session.mode) + "</span>") +
        (end ? '<span class="badge">한 번에 채점</span>' : "") + "</div>" +
      '<div class="qh-r"><span>' + num + " / " + total + "</span><span>" + (end ? "답함 " + doneN : "맞힘 " + correctN + " / " + doneN) + "</span></div></div>" +
      '<div class="progress"><i style="width:' + (doneN / total * 100) + '%"></i></div>' +
      '<div class="qwrap">' + qmap +
      '<div class="card qcard"><button type="button" class="qstar' + (starOn ? " on" : "") + '" data-act="star" data-key="' + esc(key) + '" aria-pressed="' + starOn + '" title="S 키">' + (starOn ? "★" : "☆") + "</button>" +
        (showSrc ? '<div class="qsrc">' +
          (from ? '<span class="from"><b>출처</b> ' + from + "</span>" : "") +
          (q.alt ? ' <span class="badge alt">Claude 보완</span>' : "") +
          (t === "multi" ? ' <span class="badge">' + answerSet(q).length + "개 고르기</span>" : "") +
          (t === "pick" ? ' <span class="badge">모두 고르기</span>' : "") +
          (t === "self" ? ' <span class="badge">주관식</span>' : "") + "</div>" : "");

    if (exam) html += examStemHTML(r, esc(String(r.q.label || r.q.n)));
    if (exam && q.notes && q.notes.length) html += '<div class="xnote">' + q.notes.map(function (n) { return "<div>" + fmt(n) + "</div>"; }).join("") + "</div>";
    if (!exam) html += plainStemHTML(q, '<span class="qn">' + num + ".</span> ", num + "번 그림");

    if (q.o.length) {
      const set = answerSet(q);
      const chosenArr = Array.isArray(chosen) ? chosen : (typeof chosen === "number" ? [chosen] : []);
      html += '<div class="opts">' + order.map(function (orig, di) {
        let cls = "opt", tag = "";
        const shown = graded || revealed;
        if (t === "self") {
          cls += " static";
        } else if (shown) {
          if (set.indexOf(orig) >= 0) { cls += " correct"; tag = "정답"; }
          else if (chosenArr.indexOf(orig) >= 0) { cls += " wrong"; tag = "내 선택"; }
          else cls += " dim";
        } else if ((t === "multi" || t === "pick") && sel.indexOf(orig) >= 0) {
          cls += " sel"; tag = "선택";
        } else if (end && chosenArr.indexOf(orig) >= 0) {
          cls += " sel"; tag = "선택";
        }
        const disabled = graded || t === "self";
        return '<button type="button" class="' + cls + '" data-opt="' + di + '"' + (disabled ? " disabled" : "") + ">" +
          '<span class="num">' + (t === "pick" ? PICKLAB[di] : di + 1) + '</span><span class="otext">' + fmt(q.o[orig]) + "</span>" +
          (tag ? '<span class="tag">' + tag + "</span>" : "") + "</button>";
      }).join("") + "</div>";
    }

    if (!end && t === "multi" && !answered) {
      html += '<div class="actions"><button class="btn primary" data-act="submit"' + (sel.length ? "" : " disabled") + ">" +
        "제출 (" + sel.length + "/" + answerSet(q).length + "개 선택)</button></div>";
    }
    if (!end && t === "pick" && !answered) {
      html += '<div class="actions"><button class="btn primary" data-act="submit"' + (sel.length ? "" : " disabled") + ">" +
        "제출 (" + sel.length + "개 선택)</button></div>";
    }
    if (end && (t === "multi" || t === "pick")) {
      html += '<p class="hint qsel">' + (t === "multi" ? sel.length + " / " + answerSet(q).length + "개 선택" : sel.length + "개 선택") + "</p>";
    }
    const typed = (session.typed || {})[key] || "";
    if (t === "self" && !revealed && !(end && (chosen === "bad" || (chosen === "ok" && !(session.auto || {})[key])))) {
      html += '<div class="selfin"><label for="selfAns">내 답</label>' +
        '<textarea id="selfAns" data-key="' + esc(key) + '" rows="2" placeholder="Enter 제출, Shift+Enter 줄바꿈">' + esc(typed) + "</textarea>" +
        (end ? '<p class="hint">모범 답안과 다르면 답안을 제출할 때 해설을 보고 직접 채점합니다.</p>'
          : '<div class="actions"><button class="btn primary" data-act="selfsubmit">제출</button><button class="btn" data-act="reveal">모르겠음</button></div>' +
            '<p class="hint">모범 답안과 같으면 맞힘, 다르면 해설을 보고 직접 채점합니다.</p>') +
        "</div>";
    }
    if (revealed && typed.trim()) html += '<div class="myans-line"><b>내 답</b> <span class="myans">' + esc(typed) + "</span></div>";

    const target = nextTarget();
    const rightLabel = target === null ? (end ? "답안 제출" : answered ? "결과 보기" : "끝내기") : "다음";
    const rightPrimary = true;
    const navHTML = '<div class="qnav">' +
      '<button class="btn" data-act="prev"' + (session.pos === 0 ? " disabled" : "") + ">이전</button>" +
      '<span class="hint keys">' + (t === "self" ? "<span>← 이전</span><span>→ 다음</span>" : "<span>1–9 선택</span><span>Enter 다음</span>") + "<span>S ★</span></span>" +
      '<button class="btn' + (rightPrimary ? " primary" : "") + '" data-act="next">' + rightLabel + "</button>" +
      "</div>";
    html += navHTML;

    if (graded && t !== "self") {
      const ok = isRight(q, chosen);
      const right = answerSet(q).slice().sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); }).map(function (o) { return optLab(q, order.indexOf(o)); }).join(", ");
      html += '<div class="verdict ' + (ok ? "ok" : "bad") + '" id="verdict">' +
        (ok ? "정답입니다." : "오답입니다. 정답은 " + right + (t === "pick" ? "입니다." : "번입니다.")) + "</div>" +
        '<div class="explain">' + explanationHTML(key, order, chosen, r) + "</div>";
    }
    if (revealed) {
      html += '<div class="explain" id="verdict">' + explanationHTML(key, order, null, r) + "</div>";
      const auto = (session.auto || {})[key];
      html += answered
        ? '<div class="verdict ' + (chosen === "ok" ? "ok" : "bad") + '">' + (auto ? "정답입니다. 모범 답안과 같습니다." : "스스로 채점: " + (chosen === "ok" ? "맞혔다" : "틀렸다")) + "</div>"
        : '<div class="selfgrade"><span>' + (typed.trim() ? "모범 답안과 다릅니다. 직접 채점하세요." : "내 답은?") + '</span><button class="btn" data-act="selfok">맞혔다</button><button class="btn" data-act="selfbad">틀렸다</button>' +
          "</div>";
    }

    if (graded || revealed) html += navHTML;
    html += "</div></div>";

    setHTML(html);
    const opts = app.querySelector(".opts");
    if (opts) {
      opts.classList.add("nohover");
      const on = function () { opts.classList.remove("nohover"); app.removeEventListener("mousemove", on); };
      app.addEventListener("mousemove", on);
    }
    const sa = document.getElementById("selfAns");
    if (sa) {
      sa.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (isEnd()) go(1); else selfSubmit(); }
      });
      sa.addEventListener("change", captureTyped);
    }
    const curCell = app.querySelector(".qmap-grid .cur");
    if (curCell) {
      const g = curCell.parentNode;
      if (g.scrollHeight > g.clientHeight) g.scrollTop = curCell.offsetTop - g.clientHeight / 2;
      if (g.scrollWidth > g.clientWidth) g.scrollLeft = curCell.offsetLeft - g.clientWidth / 2;
    }
    if (justAnswered) {
      const v = document.getElementById("verdict");
      if (v) v.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function answerText(r, order, ch, it) {
    const ty = it && it.typed ? "「" + esc(it.typed) + "」 " : "";
    if (ch === null || ch === undefined) return ty ? ty + "(채점 안 함)" : "없음";
    if (ch === "ok") return ty + (it && it.auto ? "(모범 답안과 같음)" : "(스스로 채점: 맞힘)");
    if (ch === "bad") return ty + "(스스로 채점: 틀림)";
    const arr = Array.isArray(ch) ? ch : [ch];
    return arr.map(function (o) { return optLab(r.q, order.indexOf(o)) + " " + fmt(r.q.o[o] || ""); }).join(", ");
  }

  function reviewList(att) {
    if (att.legacy) return '<p class="empty">옛 판 문항으로 푼 기록이라 점수만 남아 있습니다.</p>';
    const showSrc = isMix(att.quizId) || isRev(att.quizId) || att.mode === "wrong" || att.mode === "star";
    return '<div class="stack">' + att.items.map(function (it, i) {
      const r = qv(it.key, it.variant ? { variants: { [it.key]: it.variant } } : null);
      if (!r) return "";
      const stale = !it.variant && !!(r.q.rev && r.q.rev > att.ts);
      const order = stale ? range(r.q.o.length) : (it.order || range(r.q.o.length));
      const exam = isExam(r.quiz);
      const rightTxt = exam || qType(r.q) === "self" ? fmt(r.q.h || "") : answerText(r, order, r.q.a);
      const src = showSrc ? srcLine(r, true) : "";
      return '<details class="card review-item"' + (it.correct ? "" : " open") + ">" +
        '<summary><span class="mark ' + (it.correct ? "ok" : "bad") + '">' + (it.correct ? "○" : "✕") + "</span>" +
          '<div class="ri"><div class="rq">' + (i + 1) + ". " + fmt(stemOf(qStem(r.q).replace("[공통 지문] ", ""))) + "</div>" +
          (src ? '<div class="ra from"><b>출처</b> ' + src + "</div>" : "") +
          '<div class="ra"><span>내 답 ' + (stale ? "(문항이 고쳐져 예전 선택을 보이지 못함)" : answerText(r, order, it.chosen, it)) + "</span>" +
            (it.correct ? "" : "<span>정답 " + rightTxt + "</span>") + "</div></div>" + starBtn(it.key) + "</summary>" +
        '<div class="explain">' + explanationHTML(it.key, order, stale ? null : it.chosen, r) + "</div>" +
      "</details>";
    }).join("") + "</div>";
  }

  function setTitle(id) {
    if (isMix(id)) return quizMeta(id).title;
    if (isRev(id)) return "복습 세트";
    const qz = BY_ID[id];
    if (!qz) return quizMeta(id).title;
    return isExam(qz) ? qz.title : (weekNum(qz) ? weekNum(qz) + "주 차 " : koWeek(qz.week) + " ") + qz.title;
  }
  function startKeys(quizId, what, keys) {
    const grade = settings.gradeMode === "end" ? "end" : "instant";
    if (BY_ID[quizId]) startQuiz(quizId, what, { keys: keys, grade: grade });
    else startQuiz("REV:" + subjectOf(quizId), "review", { keys: keys, grade: grade });
  }
  function renderResult(attemptId) {
    page = "";
    setNav("");
    const h = history();
    const att = h.filter(function (a) { return a.id === attemptId; })[0];
    if (!att) return renderHome();
    const subjName = SUBJ[subjectOf(att.quizId)] ? SUBJ[subjectOf(att.quizId)].name : "";
    const p = pct(att);
    let deltaHTML = "";
    if (isFull(att) && !isRev(att.quizId)) {
      const prev = h.filter(function (a) { return a.quizId === att.quizId && isFull(a) && a.ts < att.ts; });
      if (prev.length) {
        const d = p - pct(prev[prev.length - 1]);
        deltaHTML = '<span class="delta ' + (d > 0 ? "up" : d < 0 ? "down" : "same") + '">' + (d > 0 ? "+" + d : d) + "%p</span>" +
          ' <span class="hint">지난번 ' + pct(prev[prev.length - 1]) + "%</span>";
      } else deltaHTML = '<span class="delta same">첫 응시</span>';
    }
    const wrongN = att.legacy ? 0 : att.items.filter(function (i) { return !i.correct && qByKey(i.key); }).length;
    const starN = att.legacy ? 0 : att.items.filter(function (i) { return isStar(i.key) && qByKey(i.key); }).length;
    const crumb = [subjName, setTitle(att.quizId)];
    if (att.mode !== "full" && att.mode !== "mix") crumb.push(modeLabel(att.mode));
    crumb.push(fmtDate(att.ts));
    setHTML(
      '<div class="crumb">' + crumb.map(function (c) { return "<span>" + esc(koWeek(c)) + "</span>"; }).join("") +
        (att.legacy ? '<span class="legacy">옛 판 문항</span>' : "") + "</div>" +
      '<h1 class="ov-t">결과</h1>' +
      '<div class="card score-hero"><dl class="score-dl">' +
        '<div><dt>점수</dt><dd class="big">' + att.score + " / " + att.total + "</dd></div>" +
        "<div><dt>정답률</dt><dd>" + p + "%</dd></div>" +
        "<div><dt>소요 시간</dt><dd>" + fmtDur(att.durSec) + "</dd></div>" +
        (deltaHTML ? "<div><dt>지난번 대비</dt><dd>" + deltaHTML + "</dd></div>" : "") +
        "</dl>" +
        '<div class="actions">' +
          (wrongN ? '<button class="btn" data-act="again" data-att="' + att.id + '" data-what="wrong">틀린 ' + wrongN + "문제</button>" : "") +
          (starN ? '<button class="btn" data-act="again" data-att="' + att.id + '" data-what="star">★ ' + starN + "문제</button>" : "") +
          (BY_ID[att.quizId] ? '<button class="btn primary" data-act="start" data-id="' + att.quizId + '">전체 다시 풀기</button>'
            : isMix(att.quizId) ? '<button class="btn primary" data-act="start" data-id="' + att.quizId + '">새 랜덤 20문제</button>'
            : isRev(att.quizId) ? '<button class="btn primary" data-act="rbuild">복습 세트 만들기</button>' : "") +
          '<span class="sp"></span><button class="btn" data-act="history">기록</button>' +
          '<button class="btn" data-act="home">목록으로</button>' +
        "</div></div>" +
      "<h2>문항별 확인</h2>" +
      reviewList(att));
  }

  function chartSVG(atts) {
    const W = 560, H = 160, L = 30, R = 16, T = 18, B = 26;
    const same = atts.every(function (a) { return a.total === atts[0].total; });
    const max = same ? atts[0].total || 1 : 100;
    const val = function (a) { return same ? a.score : pct(a); };
    const n = atts.length;
    const xs = function (i) { return n === 1 ? (L + W - R) / 2 : L + 24 + i * (W - L - R - 48) / (n - 1); };
    const ys = function (v) { return T + (max - v) / max * (H - T - B); };
    const md = function (ts) { const d = new Date(ts); return (d.getMonth() + 1) + "/" + d.getDate(); };
    let s = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="점수 추이">';
    [max, Math.round(max / 2), 0].forEach(function (v) {
      s += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + ys(v) + '" y2="' + ys(v) + '"/>' +
        '<text x="' + (L - 6) + '" y="' + (ys(v) + 4) + '" text-anchor="end">' + v + (same ? "" : "%") + "</text>";
    });
    s += '<path class="ln" d="' + atts.map(function (a, i) { return (i ? "L" : "M") + xs(i).toFixed(1) + " " + ys(val(a)).toFixed(1); }).join(" ") + '"/>';
    const lab = n <= 12;
    atts.forEach(function (a, i) {
      const x = xs(i).toFixed(1), y = ys(val(a)).toFixed(1);
      s += '<circle class="pt' + (a.legacy ? " legacy" : "") + '" cx="' + x + '" cy="' + y + '" r="3.5"><title>' +
        fmtDate(a.ts) + "  " + a.score + " / " + a.total + " (" + pct(a) + "%)" + (a.legacy ? "  옛 판 문항" : "") + "</title></circle>";
      if (lab) s += '<text class="v" x="' + x + '" y="' + (+y - 8) + '" text-anchor="middle">' + val(a) + "</text>";
      if (lab || i === 0 || i === n - 1) s += '<text x="' + x + '" y="' + (H - 6) + '" text-anchor="middle">' + md(a.ts) + "</text>";
    });
    return s + "</svg>";
  }

  function weakQuestions(quizId, k) {
    const stat = {};
    history().forEach(function (a) {
      (a.items || []).forEach(function (it) {
        if (it.key.slice(0, it.key.lastIndexOf("#")) !== quizId || !qByKey(it.key)) return;
        stat[it.key] = stat[it.key] || { seen: 0, wrong: 0 };
        stat[it.key].seen++;
        if (!it.correct) stat[it.key].wrong++;
      });
    });
    return Object.keys(stat).filter(function (x) { return stat[x].wrong > 0; })
      .sort(function (a, b) { return stat[b].wrong / stat[b].seen - stat[a].wrong / stat[a].seen || stat[b].wrong - stat[a].wrong; })
      .slice(0, k || 3).map(function (x) { return { key: x, s: stat[x] }; });
  }

  const THEMES = [["auto", "자동"], ["light", "라이트"], ["dark", "다크"]];
  function curTheme() { const t = document.documentElement.getAttribute("data-theme"); return t === "light" || t === "dark" ? t : "auto"; }
  function setTheme(t) {
    if (t === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.setAttribute("data-theme", t);
    try { if (t === "auto") localStorage.removeItem("mq_theme"); else localStorage.setItem("mq_theme", t); } catch (e) {  }
  }

  const GF = "https://fonts.googleapis.com/css2?family=";
  const FONTS = [
    { id: "plex", name: "IBM Plex Sans KR", css: '"IBM Plex Sans KR",-apple-system,"Segoe UI","Apple SD Gothic Neo","Malgun Gothic",sans-serif', url: GF + "IBM+Plex+Sans+KR:wght@400;500;700&display=swap" },
    { id: "noto", name: "Noto Sans", css: '"Noto Sans","Noto Sans KR",-apple-system,"Segoe UI",sans-serif', url: GF + "Noto+Sans:wght@400;500;700&family=Noto+Sans+KR:wght@400;500;700&display=swap" },
    { id: "malgun", name: "맑은 고딕", css: '"Malgun Gothic","맑은 고딕","Apple SD Gothic Neo",-apple-system,sans-serif' },
    { id: "system", name: "시스템 기본", css: '-apple-system,BlinkMacSystemFont,"Segoe UI","Apple SD Gothic Neo","Malgun Gothic",sans-serif' },
    { id: "pretendard", name: "Pretendard", css: '"Pretendard Variable",Pretendard,sans-serif', url: "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" },
    { id: "nanum", name: "나눔고딕", css: '"Nanum Gothic",NanumGothic,sans-serif', url: GF + "Nanum+Gothic:wght@400;700&display=swap" },
    { id: "gothica1", name: "Gothic A1", css: '"Gothic A1",sans-serif', url: GF + "Gothic+A1:wght@400;500;700&display=swap" },
    { id: "notokr", name: "Noto Sans KR", css: '"Noto Sans KR",sans-serif', url: GF + "Noto+Sans+KR:wght@400;500;700&display=swap" }
  ];
  const FONT_DEF = { ui: "plex", q: "malgun" };
  function fontById(id, fb) {
    return FONTS.find(function (f) { return f.id === id; }) ||
      FONTS.find(function (f) { return f.id === fb; }) || FONTS[0];
  }
  const fontSaved = load("mq_font", null);
  let fontPref = Object.assign({}, FONT_DEF, fontSaved && fontSaved.user ? { ui: fontSaved.ui, q: fontSaved.q } : {});
  function ensureWebFont(list) {
    const want = list.map(function (f) { return f.url; }).filter(Boolean);
    Array.prototype.forEach.call(document.querySelectorAll("link[data-mqfont]"), function (l) {
      if (want.indexOf(l.getAttribute("data-mqfont")) < 0) l.remove();
    });
    want.forEach(function (u) {
      if (document.querySelector('link[data-mqfont="' + u + '"]')) return;
      const l = document.createElement("link");
      l.rel = "stylesheet"; l.setAttribute("data-mqfont", u); l.href = u;
      document.head.appendChild(l);
    });
  }
  function applyFonts(byUser) {
    const ui = fontById(fontPref.ui, FONT_DEF.ui), q = fontById(fontPref.q, FONT_DEF.q);
    const r = document.documentElement;
    r.style.setProperty("--font", ui.css);
    r.style.setProperty("--qfont", q.css);
    ensureWebFont([ui, q]);
    if (byUser) save("mq_font", { user: true, ui: ui.id, q: q.id, uiCss: ui.css, qCss: q.css, uiUrl: ui.url || null, qUrl: q.url || null });
  }
  function setupSettings() {
    const b = document.getElementById("navSettings");
    if (!b || document.getElementById("setPop")) return;
    const pop = document.createElement("div");
    pop.className = "setpop"; pop.id = "setPop"; pop.hidden = true;
    pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "사이트 설정");
    const opts = function (sel) {
      return FONTS.map(function (f) { return '<option value="' + f.id + '"' + (f.id === sel ? " selected" : "") + ">" + esc(f.name) + "</option>"; }).join("");
    };
    const paint = function () {
      const t = curTheme();
      pop.innerHTML = '<div class="sp-g"><span>화면 모드</span><div class="seg">' + THEMES.map(function (x) {
          return '<button type="button" data-th="' + x[0] + '" class="' + (x[0] === t ? "on" : "") + '">' + x[1] + "</button>";
        }).join("") + "</div>" +
        '<label for="spUi">글꼴</label><select id="spUi">' + opts(fontPref.ui) + "</select>" +
        '<label for="spQ">문제 글꼴</label><select id="spQ">' + opts(fontPref.q) + "</select></div>" +
        '<p class="sp-note">이 기기에만 적용됩니다.</p>';
      Array.prototype.forEach.call(pop.querySelectorAll("[data-th]"), function (x) { x.onclick = function () { setTheme(x.dataset.th); paint(); }; });
      pop.querySelector("#spUi").onchange = function (e) { fontPref.ui = e.target.value; applyFonts(true); };
      pop.querySelector("#spQ").onchange = function (e) { fontPref.q = e.target.value; applyFonts(true); };
    };
    const place = function () {
      const bar = document.querySelector(".topbar"), r = b.getBoundingClientRect();
      pop.style.top = (bar ? bar.getBoundingClientRect().bottom : 46) + "px";
      pop.style.right = r.width ? Math.max(8, window.innerWidth - r.right) + "px" : "8px";
    };
    const close = function () {
      pop.hidden = true; b.setAttribute("aria-expanded", "false"); b.classList.remove("active");
      document.removeEventListener("mousedown", onOut, true);
      window.removeEventListener("resize", place);
    };
    const onOut = function (e) { if (!pop.contains(e.target) && e.target !== b) close(); };
    b.onclick = function () {
      if (!pop.hidden) return close();
      paint(); place(); pop.hidden = false; b.setAttribute("aria-expanded", "true"); b.classList.add("active");
      document.addEventListener("mousedown", onOut, true);
      window.addEventListener("resize", place);
    };
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !pop.hidden) close(); });
    document.body.appendChild(pop);
  }
  function setupMenu() {
    const mb = document.getElementById("navMenu");
    if (!mb || document.getElementById("mMenu")) return;
    const menu = document.createElement("div");
    menu.className = "mmenu"; menu.id = "mMenu"; menu.hidden = true;
    const close = function () { menu.hidden = true; mb.setAttribute("aria-expanded", "false"); document.removeEventListener("mousedown", onOut, true); };
    const onOut = function (e) { if (!menu.contains(e.target) && e.target !== mb) close(); };
    mb.onclick = function () {
      if (!menu.hidden) return close();
      menu.innerHTML = "";
      Array.prototype.forEach.call(document.querySelectorAll(".topnav .hide-m"), function (src) {
        if (src.hidden) return;
        const x = document.createElement("button");
        x.type = "button"; x.textContent = src.dataset.menu || src.textContent;
        x.onclick = function () { close(); src.click(); };
        menu.appendChild(x);
      });
      const bar = document.querySelector(".topbar");
      menu.style.top = (bar ? bar.getBoundingClientRect().bottom : 46) + "px";
      menu.hidden = false; mb.setAttribute("aria-expanded", "true");
      document.addEventListener("mousedown", onOut, true);
    };
    document.body.appendChild(menu);
  }
  applyFonts();
  setupSettings();
  setupMenu();

  function addAdminNav() {
    if (!window.QuizAuth || !window.QuizAuth.isAdmin() || document.getElementById("navAdmin")) return;
    const b = document.createElement("button");
    b.type = "button"; b.id = "navAdmin"; b.className = "navbtn hide-m"; b.textContent = "관리";
    b.onclick = function () { renderAdmin("users"); };
    const nav = document.querySelector(".topnav"), h = document.getElementById("navHistory");
    nav.insertBefore(b, h || null);
  }
  function fmtTs(v) { return v ? fmtDate(new Date(v).getTime()) : ""; }
  async function renderAdmin(tab) {
    const QA = window.QuizAuth;
    if (!QA || !QA.isAdmin()) return renderHome();
    tab = tab || "users";
    page = "";
    setNav("admin");
    const tabs = [["users", "사용자"], ["requests", "찾기 요청"], ["prints", "인쇄 기록"], ["changes", "사이트 수정 기록"]];
    setHTML("<h1>관리</h1>" + '<div class="filters"><div class="seg">' +
      tabs.map(function (t) { return '<button type="button" data-act="admin" data-tab="' + t[0] + '" class="' + (t[0] === tab ? "on" : "") + '">' + t[1] + "</button>"; }).join("") +
      '</div></div><div id="adminBody"><p class="sub">불러오는 중</p></div>');
    const body = document.getElementById("adminBody");
    if (tab === "changes") {
      const ch = window.QUIZ_CHANGES || [];
      body.innerHTML = ch.length ? '<div class="stack">' + ch.map(function (c) {
        return '<div class="card chg"><b>' + esc(fmtTs(c.t)) + "</b>" + (c.summary ? ' <span class="hint">' + esc(c.summary) + "</span>" : "") +
          '<ul class="xl">' + (c.items || []).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div>";
      }).join("") + "</div>" : '<p class="empty">아직 기록이 없습니다.</p>';
      return;
    }
    let out = "";
    const provs = QA.providers();
    for (const p of provs) {
      if (provs.length > 1) out += "<h2>" + esc(QA.names[p]) + " 계정</h2>";
      let sess = null;
      try { sess = await QA.admin.session(p); } catch (e) { sess = null; }
      if (!sess) {
        out += '<form class="card adm-login" data-prov="' + p + '"><p class="hint">이 방식의 관리자 계정으로도 로그인해야 합니다.</p>' +
          '<input name="id" placeholder="아이디" autocomplete="username"> <input name="pw" type="password" placeholder="비밀번호" autocomplete="current-password"> ' +
          '<button class="btn small primary" type="submit">로그인</button> <span class="hint adm-msg"></span></form>';
        continue;
      }
      try {
        if (tab === "users") {
          let auto = null;
          try { auto = await QA.admin.getAutoApprove(p); } catch (e) { auto = null; }
          out += '<div class="adm-auto"><label class="ck"><input type="checkbox" data-auto="' + p + '"' + (auto ? " checked" : "") + (auto === null ? " disabled" : "") + ">새 가입자 자동 승인</label>" +
            '<span class="hint">' + (auto === null ? "설정을 불러오지 못했습니다." : auto ? "가입하면 바로 문항을 볼 수 있습니다." : "가입한 사람은 관리자가 승인해야 문항을 볼 수 있습니다.") + "</span></div>";
          const us = await QA.admin.listUsers(p);
          const rank = function (u) { return u.withdrawn ? 2 : u.approved ? 1 : 0; };
          us.sort(function (a, b) { return rank(a) - rank(b); });
          out += '<div class="table-wrap"><table class="t"><thead><tr><th>아이디</th><th>이름</th><th>가입</th><th>상태</th><th></th></tr></thead><tbody>' +
            us.map(function (u) {
              const self = u.uid === sess.uid;
              return "<tr><td>" + esc(u.loginId) + (u.isAdmin ? ' <span class="badge">관리자</span>' : "") + "</td><td>" + esc(u.name) + "</td><td>" + esc(fmtTs(u.created)) + "</td>" +
                "<td>" + (u.purged ? "탈퇴 (기록 삭제됨)" : u.withdrawn ? "탈퇴" + (typeof u.withdrawn === "string" ? ' <span class="hint">' + esc(fmtTs(u.withdrawn)) + "</span>" : "") : u.approved ? "승인됨" : "<b>승인 대기</b>") + "</td><td>" +
                (self || u.purged ? "" : u.withdrawn
                  ? '<button class="btn sm" type="button" data-purge="' + p + '" data-uid="' + esc(u.uid) + '" data-who="' + esc(u.loginId) + '">기록 삭제</button>'
                  : '<button class="btn sm' + (u.approved ? "" : " primary") + '" type="button" data-ap="' + p + '" data-uid="' + esc(u.uid) + '" data-v="' + (u.approved ? "0" : "1") + '">' + (u.approved ? "승인 취소" : "승인") + "</button>") +
                "</td></tr>";
            }).join("") + "</tbody></table></div>";
        } else if (tab === "requests") {
          const rs = await QA.admin.listRequests(p);
          out += rs.length ? '<div class="table-wrap"><table class="t"><thead><tr><th>받은 날</th><th>아이디</th><th>이름</th><th>연락받을 곳</th><th></th></tr></thead><tbody>' +
            rs.map(function (r) {
              return '<tr data-req="' + esc(r.id) + '"><td>' + esc(fmtTs(r.at)) + "</td><td>" + (r.kind === "id" ? '<span class="muted">(아이디 찾기)</span>' : esc(r.loginId || "")) + "</td>" +
                "<td>" + esc(r.name) + "</td><td>" + esc(r.contact) + "</td><td class=\"acts\">" +
                (r.kind === "pw" ? '<button class="btn sm primary" type="button" data-code="' + p + '" data-id="' + esc(r.id) + '">코드 만들기</button>'
                  : '<button class="btn sm" type="button" data-findid="' + p + '" data-name="' + esc(r.name) + '">아이디 보기</button>') +
                '<button class="btn sm" type="button" data-close="' + p + '" data-id="' + esc(r.id) + '">닫기</button></td></tr>';
            }).join("") + "</tbody></table></div>" : '<p class="empty">받은 요청이 없습니다.</p>';
        } else {
          const ls = await QA.admin.listPrintLogs(p);
          out += ls.length ? '<div class="table-wrap"><table class="t"><thead><tr><th>시각</th><th>아이디</th><th>이름</th><th>문서</th><th>방식</th><th>판</th></tr></thead><tbody>' +
            ls.map(function (l) {
              return "<tr><td>" + esc(fmtTs(l.at)) + "</td><td>" + esc(l.loginId) + "</td><td>" + esc(l.name) + "</td><td>" + esc(l.title || l.quizId) + " " + (l.kind === "key" ? "해설지" : "문제지") + "</td>" +
                "<td>" + (l.fmt === "docx" ? "Word 파일" : l.fmt === "pdf" ? "PDF" : "인쇄") + "</td><td>" + esc(l.code || "") + "</td></tr>";
            }).join("") + "</tbody></table></div>" : '<p class="empty">인쇄 기록이 없습니다.</p>';
        }
      } catch (e) { out += '<p class="hint">불러오지 못했습니다: ' + esc(e && e.message || e) + "</p>"; }
    }
    body.innerHTML = out;
    const fail = function (b, what) { return function (e) { alert(what + "지 못했습니다: " + (e && e.message || e)); b.disabled = false; }; };
    body.querySelectorAll("[data-ap]").forEach(function (b) {
      b.onclick = function () {
        b.disabled = true;
        QA.admin.setApproved(b.dataset.ap, b.dataset.uid, b.dataset.v === "1").then(function () { renderAdmin(tab); }, fail(b, "바꾸"));
      };
    });
    body.querySelectorAll("[data-auto]").forEach(function (c) {
      c.onchange = function () {
        const v = c.checked;
        if (v && !confirm("새 가입자 자동 승인을 켤까요? 켜면 누구나 가입만 하면 바로 모든 문항을 볼 수 있습니다.")) { c.checked = false; return; }
        c.disabled = true;
        QA.admin.setAutoApprove(c.dataset.auto, v).then(function () { renderAdmin(tab); }, function (e) { alert("바꾸지 못했습니다: " + (e && e.message || e)); c.checked = !v; c.disabled = false; });
      };
    });
    body.querySelectorAll("[data-purge]").forEach(function (b) {
      b.onclick = function () {
        if (!confirm("탈퇴한 " + b.dataset.who + " 님의 응시 기록을 지웁니다. 되돌릴 수 없습니다.\n(계정은 막힌 채 남아 이 아이디로 다시 가입할 수 없습니다. 인쇄 기록은 남습니다.)")) return;
        b.disabled = true;
        QA.admin.purge(b.dataset.purge, b.dataset.uid).then(function () { renderAdmin(tab); }, fail(b, "지우"));
      };
    });
    body.querySelectorAll("[data-code]").forEach(function (b) {
      b.onclick = function () {
        b.disabled = true;
        QA.admin.makeResetCode(b.dataset.code, b.dataset.id).then(function (code) {
          const tr = b.closest("tr"), c = String(code);
          tr.insertAdjacentHTML("afterend", '<tr class="x"><td colspan="5">재설정 코드 <b class="rcode">' + esc(c.slice(0, 4) + " " + c.slice(4)) + "</b>" +
            '<span class="muted">한 번만 쓸 수 있고 24시간 뒤 사라집니다. 이 화면을 벗어나면 다시 볼 수 없습니다.</span></td></tr>');
          b.textContent = "코드 보냄";
        }, fail(b, "만들"));
      };
    });
    body.querySelectorAll("[data-findid]").forEach(function (b) {
      b.onclick = function () {
        b.disabled = true;
        QA.admin.listUsers(b.dataset.findid).then(function (us) {
          const hit = us.filter(function (u) { return u.name === b.dataset.name && !u.withdrawn; }).map(function (u) { return u.loginId; });
          b.closest("tr").insertAdjacentHTML("afterend", '<tr class="x"><td colspan="5">' + (hit.length ? "이 이름의 아이디 <b>" + esc(hit.join(", ")) + "</b>" : '<span class="muted">이 이름으로 가입한 계정이 없습니다.</span>') + "</td></tr>");
        }, fail(b, "찾"));
      };
    });
    body.querySelectorAll("[data-close]").forEach(function (b) {
      b.onclick = function () {
        b.disabled = true;
        QA.admin.closeRequest(b.dataset.close, b.dataset.id).then(function () { renderAdmin(tab); }, fail(b, "닫"));
      };
    });
    body.querySelectorAll(".adm-login").forEach(function (f) {
      f.onsubmit = async function (e) {
        e.preventDefault();
        const m = f.querySelector(".adm-msg"); m.textContent = "로그인 중";
        try { await QA.admin.signIn(f.dataset.prov, f.id.value.trim().toLowerCase(), f.pw.value); renderAdmin(tab); }
        catch (err) { m.textContent = String(err && err.message || err); }
      };
    });
  }

  const recOpen = {};
  function recTitle(id) {
    const qz = BY_ID[id];
    if (qz && qz.exset && qz.exScope && qz.exScope !== "none") return "기출 " + exsetLabel(qz);
    return qz ? qz.title : setTitle(id);
  }
  function scoreCls(a) { const p = pct(a); return p >= 80 ? " ok" : p < 60 ? " lo" : ""; }
  function renderHistory() {
    page = "history";
    setNav("history");
    ensureSelection();
    const f = settings.rec = Object.assign({ subj: settings.subject || "all", sort: "recent", week: "all", type: "all" }, settings.rec || {});
    const h = history(), by = {};
    h.forEach(function (a) { (by[a.quizId] = by[a.quizId] || []).push(a); });
    let rows = Object.keys(by).map(function (id) {
      const all = by[id], full = all.filter(isFull), base = full.length ? full : all;
      const last = base[base.length - 1];
      const best = base.reduce(function (m, a) { return pct(a) > pct(m) ? a : m; }, base[0]);
      const qz = BY_ID[id];
      return {
        id: id, all: all, last: last, best: best, lastTs: all[all.length - 1].ts, sid: subjectOf(id),
        wk: qz && !isExam(qz) ? weekNum(qz) : 0, n: base.length,
        type: isMix(id) ? "mix" : isRev(id) ? "rev" : qz && (isExam(qz) || qz.exset) ? "ex" : "lec",
        wrong: last.legacy ? null : last.items.filter(function (i) { return !i.correct; }).length
      };
    }).filter(function (r) { return f.subj === "all" || r.sid === f.subj; });
    const weeks = rows.map(function (r) { return r.wk; }).filter(function (w, i, a) { return w && a.indexOf(w) === i; }).sort(function (a, b) { return a - b; });
    rows = rows.filter(function (r) { return (f.type === "all" || r.type === f.type) && (f.week === "all" || r.wk === +f.week); });
    rows.sort(f.sort === "week" ? function (a, b) { return (a.wk || 999) - (b.wk || 999) || (a.id < b.id ? -1 : 1); }
      : f.sort === "low" ? function (a, b) { return pct(a.last) - pct(b.last) || b.lastTs - a.lastTs; }
      : function (a, b) { return b.lastTs - a.lastTs; });
    const seg = function (k, list) {
      return '<div class="seg">' + list.map(function (x) {
        return '<button type="button" data-act="rec" data-k="' + k + '" data-v="' + x[0] + '" class="' + (f[k] === x[0] ? "on" : "") + '">' + x[1] + "</button>";
      }).join("") + "</div>";
    };
    const subs = SUBJECTS.filter(function (s) { return hasData(s.id) || by["MIX:" + s.id]; });
    let html = "<h1>기록</h1>" +
      '<div class="filters"><select data-rec="subj" aria-label="과목"><option value="all">전체 과목</option>' + subs.map(function (s) {
          return '<option value="' + s.id + '"' + (f.subj === s.id ? " selected" : "") + ">" + esc(s.name) + "</option>";
        }).join("") + "</select>" +
        seg("sort", [["recent", "최근 푼 순"], ["week", "주 차 순"], ["low", "점수 낮은 순"]]) +
        '<select data-rec="week" aria-label="주 차"><option value="all">주 차 전체</option>' + weeks.map(function (w) {
          return '<option value="' + w + '"' + (String(f.week) === String(w) ? " selected" : "") + ">" + w + "주 차</option>";
        }).join("") + "</select>" +
        seg("type", [["all", "전체"], ["lec", "연습"], ["ex", "기출"], ["mix", "랜덤"]]) + "</div>";
    if (!rows.length) html += '<p class="empty">' + (h.length ? "고른 조건에 맞는 기록이 없습니다." : "아직 푼 기록이 없습니다.") + "</p>";
    else {
      html += '<div class="table-wrap"><table class="t rec"><thead><tr><th>마지막</th><th>주 차</th><th>세트</th><th class="num">응시</th><th class="num">최근</th><th class="num">최고</th><th class="num">틀린 문항</th><th></th></tr></thead><tbody>' +
        rows.map(function (r) {
          const open = !!recOpen[r.id];
          let s = '<tr class="' + (open ? "x" : "") + '"><td>' + fmtDay(r.lastTs) + "</td><td>" + (r.wk || "") + "</td>" +
            "<td>" + esc(koWeek(recTitle(r.id))) + (f.subj === "all" && SUBJ[r.sid] ? ' <span class="hint">' + esc(SUBJ[r.sid].name) + "</span>" : "") + "</td>" +
            '<td class="num">' + r.n + '</td><td class="num sc' + scoreCls(r.last) + '">' + r.last.score + " / " + r.last.total + '</td><td class="num">' + r.best.score + "</td>" +
            '<td class="num">' + (r.wrong === null ? "" : r.wrong) + "</td>" +
            '<td><button type="button" class="lnk" data-act="recopen" data-id="' + esc(r.id) + '" aria-expanded="' + open + '">' + (open ? "접기" : "펼치기") + "</button></td></tr>";
          if (open) {
            s += '<tr class="x"><td></td><td></td><td colspan="5"><table class="sub"><tbody>' + r.all.slice().reverse().map(function (a) {
                return "<tr><td>" + fmtDate(a.ts) + '</td><td class="sc' + scoreCls(a) + '">' + a.score + " / " + a.total + "</td><td>" + fmtDur(a.durSec) + "</td>" +
                  "<td>" + (a.mode === "full" || a.mode === "mix" ? "" : modeLabel(a.mode)) + (a.legacy ? ' <span class="legacy">옛 판 문항</span>' : "") + "</td>" +
                  '<td><button type="button" class="lnk" data-act="view" data-id="' + a.id + '">보기</button></td></tr>';
              }).join("") + "</tbody></table></td>" +
              "<td>" + (BY_ID[r.id] || isMix(r.id) ? '<button type="button" class="btn sm" data-act="start" data-id="' + esc(r.id) + '">개요</button>' : "") + "</td></tr>";
          }
          return s;
        }).join("") + "</tbody></table></div>";
    }
    html += '<div class="footer-tools">' +
      '<button class="btn sm" data-act="export">기록 내보내기</button>' +
      '<label class="btn sm">기록 가져오기<input type="file" id="importFile" accept="application/json,.json" hidden></label>' +
      '<button class="btn sm" data-act="reset">기록 초기화</button>' +
      (Sync.enabled() ? "" : '<span class="hint">이 브라우저에만 저장됩니다. 기기를 바꾸기 전에 내보내 두세요.</span>') + "</div>";
    setHTML(html);
    document.getElementById("importFile").onchange = importHistory;
  }

  function qWeekKey(r) { return isExam(r.quiz) ? "x" : String(weekNum(r.quiz)); }
  let bankOrder = null;
  function qOrd(k) {
    if (!bankOrder) { bankOrder = {}; BANK.forEach(function (z, i) { bankOrder[z.id] = i; }); }
    const r = qByKey(k);
    return (bankOrder[r.quiz.id] || 0) * 1000 + r.idx;
  }
  function weekSort(a, b) {
    const wa = qWeekKey(qByKey(a)), wb = qWeekKey(qByKey(b));
    const na = wa === "x" ? 999 : +wa, nb = wb === "x" ? 999 : +wb;
    return na - nb || qOrd(a) - qOrd(b);
  }
  function srcShort(r) {
    const qz = r.quiz;
    if (isExam(qz)) return examShort(qz) + " " + qNumLabel(r) + (qz.ver && /보완/.test(qz.ver) ? " (Claude 보완)" : "");
    if (qz.exset) return (qz.exScope && qz.exScope !== "none" ? "기출 " + exsetLabel(qz) : topicOf(qz.title) + " 기출") + " " + qNumLabel(r);
    return "연습 " + (roundLabel(qz) || topicOf(qz.title)) + " " + qNumLabel(r);
  }
  function qDetailHTML(key) {
    const r = qByKey(key), q = r.q, order = range(q.o.length), t = qType(q);
    let h = isExam(r.quiz) ? examStemHTML(r, esc(String(q.label || q.n)))
      : plainStemHTML(q, "", "그림");
    if (q.o.length && t !== "self") {
      const set = answerSet(q);
      h += '<div class="opts">' + order.map(function (o, di) {
        return '<div class="opt static' + (set.indexOf(o) >= 0 ? " correct" : "") + '"><span class="num">' + (t === "pick" ? PICKLAB[di] : di + 1) + '</span><span class="otext">' + fmt(q.o[o]) + "</span>" +
          (set.indexOf(o) >= 0 ? '<span class="tag">정답</span>' : "") + "</div>";
      }).join("") + "</div>";
    }
    return '<div class="qdetail">' + h + '<div class="explain">' + explanationHTML(key, order, null, r) + "</div></div>";
  }
  let rvSel = {}, rvUndo = null, rvSubj = "all";
  const rvOpen = {};
  function rvState() {
    const f = settings.rv = Object.assign({ w: 1, s: 1, week: "all", cnt: "all", sort: "date" }, settings.rv || {});
    if (typeof f.cnt !== "string") f.cnt = "all";
    delete f.subj;
    return f;
  }
  let subjOrd = null;
  function subjIds() {
    const ids = [];
    GRADES.forEach(function (g) { subjectsOfGrade(g).forEach(function (x) { if (ids.indexOf(x.id) < 0) ids.push(x.id); }); });
    SUBJECTS.forEach(function (x) { if (ids.indexOf(x.id) < 0) ids.push(x.id); });
    return ids;
  }
  function sOrd(sid) {
    if (!subjOrd) { subjOrd = {}; subjIds().forEach(function (id, i) { subjOrd[id] = i; }); }
    return sid in subjOrd ? subjOrd[sid] : 999;
  }
  function rvSortFn(sort) {
    const wk = function (a, b) { return sOrd(a.r.quiz.subjectId) - sOrd(b.r.quiz.subjectId) || weekSort(a.key, b.key); };
    if (sort === "week") return wk;
    if (sort === "count") return function (a, b) { return ((b.s && b.s.wrong) || 0) - ((a.s && a.s.wrong) || 0) || b.lw - a.lw || wk(a, b); };
    return function (a, b) { return b.lw - a.lw || wk(a, b); };
  }
  function mdOf(d) { return (d.getMonth() + 1) + "월 " + d.getDate() + "일"; }
  function rvSummary(h, P) {
    const nd = Math.round((P.b - P.a) / 864e5), bd = nd <= 31 ? 1 : nd <= 217 ? 7 : 30, nb = Math.ceil(nd / bd);
    const by = {}, z = function () { const x = []; for (let i = 0; i < nb; i++) x.push(0); return x; };
    h.forEach(function (a) {
      if (a.ts < P.a || a.ts >= P.b) return;
      const d = new Date(a.ts), bi = Math.floor(Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - P.a) / 864e5) / bd);
      (a.items || []).forEach(function (it) {
        const qz = BY_ID[it.key.slice(0, it.key.lastIndexOf("#"))];
        if (!qz) return;
        const o = by[qz.subjectId] || (by[qz.subjectId] = { n: 0, w: 0, bn: z(), bw: z() });
        o.n++; o.bn[bi]++;
        if (!it.correct) { o.w++; o.bw[bi]++; }
      });
    });
    return { by: by, nb: nb, bd: bd, unit: bd === 1 ? "날마다" : bd === 7 ? "주마다" : "30일마다" };
  }
  function barPath(x, y, w, h) {
    const r = Math.min(2, w / 2, h), f = function (v) { return +v.toFixed(2); };
    return "M" + f(x) + " " + f(y + h) + "V" + f(y + r) + "Q" + f(x) + " " + f(y) + " " + f(x + r) + " " + f(y) + "H" + f(x + w - r) +
      "Q" + f(x + w) + " " + f(y) + " " + f(x + w) + " " + f(y + r) + "V" + f(y + h) + "Z";
  }
  function sparkSVG(o, S, max, P, name) {
    const W = 168, H = 28, cw = W / S.nb, bw = Math.max(1, Math.min(22, cw - 2)), d0 = ymdDate(P.from);
    let s = '<svg class="spark" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(name + " " + S.unit + " 오답") + '">' +
      '<line class="base" x1="0" x2="' + W + '" y1="' + (H - 0.5) + '" y2="' + (H - 0.5) + '"/>';
    for (let i = 0; i < S.nb; i++) {
      const v = o ? o.bw[i] : 0, n = o ? o.bn[i] : 0, x0 = i * cw;
      const ds = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i * S.bd);
      let de = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + (i + 1) * S.bd - 1);
      if (ymd(de) > P.to) de = ymdDate(P.to);
      if (v) { const bh = Math.max(2, v / max * (H - 3)); s += '<path class="bar" d="' + barPath(x0 + (cw - bw) / 2, H - bh, bw, bh) + '"/>'; }
      s += '<rect class="hit" x="' + x0.toFixed(2) + '" y="0" width="' + cw.toFixed(2) + '" height="' + H + '"><title>' +
        (S.bd === 1 || ymd(ds) === ymd(de) ? mdOf(ds) : mdOf(ds) + " ~ " + mdOf(de)) + "  오답 " + v + " / 풀이 " + n + "</title></rect>";
    }
    return s + "</svg>";
  }
  function rvPeriodHTML() {
    const P = period();
    return '<span class="fg"><span class="fl">기간</span><span class="dates"><input type="date" data-rvp="from" value="' + P.from + '" max="' + P.to + '" aria-label="시작 날짜"><span>~</span>' +
      '<input type="date" data-rvp="to" value="' + P.to + '" min="' + P.from + '" aria-label="끝 날짜"></span></span>';
  }
  function rvCntHTML(cur, act) {
    return '<span class="fg"><span class="fl">오답 횟수</span><div class="seg">' + [["all", "전체"], ["one", "1회"], ["many", "2회 이상"]].map(function (o) {
      return '<button type="button" data-act="' + act + '" data-k="' + o[0] + '" class="' + (cur === o[0] ? "on" : "") + '" aria-pressed="' + (cur === o[0]) + '">' + o[1] + "</button>";
    }).join("") + "</div></span>";
  }
  function renderReview() {
    page = "review";
    setNav("");
    const V = viewCtx(), st = statsOf(V), f = rvState(), P = period();
    if (rvSubj !== "all" && !SUBJ[rvSubj]) rvSubj = "all";
    const one = rvSubj !== "all";
    const pool = reviewPool(st, P).map(function (k) {
      const r = qByKey(k), s = st[k], lw = wrongAt(k, s, P);
      return { key: k, r: r, s: s, lw: lw, w: !!lw && cntMatch(s, f.cnt), star: isStar(k) };
    });
    const tg = function (act, k, on, label) { return '<button type="button" data-act="' + act + '" data-k="' + k + '" class="' + (on ? "on" : "") + '" aria-pressed="' + !!on + '">' + label + "</button>"; };
    const revS = sessionList().filter(function (s) { return isRev(s.quizId); });
    let main = "<h1>복습</h1>" + revS.map(function (s) {
      return '<div class="rv-resume"><span>풀던 복습 세트</span><span>' + (SUBJ[subjectOf(s.quizId)] ? esc(SUBJ[subjectOf(s.quizId)].name) : "") + "</span><span>" + Object.keys(s.answers).length + " / " + s.keys.length + "</span>" +
        '<span class="sp"></span><button class="btn sm" data-act="discard" data-id="' + s.id + '">버리기</button><button class="btn sm primary" data-act="resume" data-id="' + s.id + '">이어 풀기</button></div>';
    }).join("");
    main += '<div class="filters">' + rvPeriodHTML() + rvCntHTML(f.cnt, "rvc") +
      '<span class="sp"></span><button class="btn primary" data-act="rbuild">복습 세트 만들기</button></div>';

    const S = rvSummary(V.h, P), starBy = {};
    pool.forEach(function (x) { if (x.star) starBy[x.r.quiz.subjectId] = (starBy[x.r.quiz.subjectId] || 0) + 1; });
    const sids = one ? [rvSubj] : subjIds().filter(function (id) { return (S.by[id] && S.by[id].n) || starBy[id]; });
    let max = 1;
    SUBJECTS.forEach(function (x) { if (S.by[x.id]) S.by[x.id].bw.forEach(function (v) { if (v > max) max = v; }); });
    if (sids.length) {
      main += '<div class="table-wrap"><table class="t rvs"><thead><tr><th>과목</th><th class="num">풀이</th><th class="num">오답</th><th class="num">오답률</th><th class="tr">' + S.unit + " 오답</th><th class=\"num\">★</th></tr></thead><tbody>" +
        sids.map(function (id) {
          const o = S.by[id], nm = SUBJ[id] ? SUBJ[id].name : id;
          return "<tr" + (one ? "" : ' data-act="rvsubj" data-sid="' + id + '"') + '><td class="sj">' + (one ? esc(nm) : '<button type="button" class="lnk" data-act="rvsubj" data-sid="' + id + '">' + esc(nm) + "</button>") + "</td>" +
            '<td class="num">' + (o ? o.n : 0) + '</td><td class="num">' + (o ? o.w : 0) + '</td><td class="num">' + (o && o.n ? Math.round(o.w / o.n * 100) + "%" : "") + "</td>" +
            '<td class="tr">' + sparkSVG(o, S, max, P, nm) + '</td><td class="num">' + (starBy[id] || "") + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    } else main += '<p class="empty">이 기간에 푼 문항이 없습니다.</p>';

    let rows, scopeAll;
    const sortHTML = '<span class="fg"><span class="fl">정렬</span><div class="seg">' + tg("rvsort", "date", f.sort === "date", "틀린 날") + tg("rvsort", "count", f.sort === "count", "틀린 횟수") + tg("rvsort", "week", f.sort === "week", "주 차") + "</div></span>";
    if (!one) {
      rows = pool.filter(function (x) { return x.w; });
      main += '<div class="hd"><h2>오답 ' + rows.length + "문항</h2>" + sortHTML + "</div>";
    } else {
      scopeAll = pool.filter(function (x) { return x.r.quiz.subjectId === rvSubj; });
      const wks = scopeAll.map(function (x) { return qWeekKey(x.r); }).filter(function (w, i, a) { return a.indexOf(w) === i; })
        .sort(function (a, b) { return (a === "x" ? 999 : +a) - (b === "x" ? 999 : +b); });
      if (f.week !== "all" && wks.indexOf(f.week) < 0) f.week = "all";
      const scope = scopeAll.filter(function (x) { return f.week === "all" || qWeekKey(x.r) === f.week; });
      const nW = scope.filter(function (x) { return x.w; }).length, nS = scope.filter(function (x) { return x.star; }).length;
      rows = scope.filter(function (x) { return (f.w && x.w) || (f.s && x.star); });
      main += '<div class="hd"><h2>' + esc(SUBJ[rvSubj].name) + '<button type="button" class="lnk" data-act="rvsubj" data-sid="all">전체 과목</button></h2>' + sortHTML + "</div>" +
        '<div class="filters"><div class="seg multi">' + tg("rvk", "w", f.w, "오답 " + nW) + tg("rvk", "s", f.s, "★ " + nS) + "</div>" +
        '<select data-rv="week" aria-label="주 차"><option value="all">주 차 전체</option>' + wks.map(function (w) {
          return '<option value="' + w + '"' + (f.week === w ? " selected" : "") + ">" + (w === "x" ? "기출 시험" : w + "주 차") + "</option>";
        }).join("") + "</select></div>";
    }
    rows.sort(rvSortFn(f.sort));
    Object.keys(rvSel).forEach(function (k) { if (!rows.some(function (x) { return x.key === k; })) delete rvSel[k]; });
    if (rvUndo) main += '<div class="undo">오답에서 ' + rvUndo.keys.length + '문항을 뺐습니다. <button type="button" class="lnk" data-act="rvundo">되돌리기</button></div>';
    if (!rows.length) main += '<p class="empty">' + (one ? (scopeAll.length ? "고른 조건에 맞는 문항이 없습니다." : "이 과목은 이 기간에 틀린 문항과 ★ 문항이 없습니다.") : "이 기간에 틀린 문항이 없습니다.") + "</p>";
    else {
      const nsel = Object.keys(rvSel).length;
      main += '<div class="table-wrap"><table class="t rv"><thead><tr><th class="cb"><input type="checkbox" data-rvall aria-label="모두 고르기"' + (nsel && nsel === rows.length ? " checked" : "") + "></th>" +
        '<th class="wc">주 차</th><th>문항</th><th class="num">틀림</th><th class="ld">마지막 오답</th><th>★</th><th class="xc"></th></tr></thead><tbody>' +
        rows.map(function (x) {
          const k = x.key, open = !!rvOpen[k];
          return '<tr class="qrow' + (open ? " open" : "") + '"><td class="cb"><input type="checkbox" data-rvsel="' + esc(k) + '"' + (rvSel[k] ? " checked" : "") + ' aria-label="고르기"></td>' +
            '<td class="wc">' + (isExam(x.r.quiz) ? "기출" : weekNum(x.r.quiz) || "") + "</td>" +
            '<td class="stem"><button type="button" class="qx" data-act="rvopen" data-key="' + esc(k) + '" aria-expanded="' + open + '"><span class="s1">' + fmt(stemOf(qStem(x.r.q).replace("[공통 지문] ", ""))) + "</span>" +
              '<span class="src">' + (!one && SUBJ[x.r.quiz.subjectId] ? esc(SUBJ[x.r.quiz.subjectId].name) + " " : "") + esc(koWeek(srcShort(x.r))) + "</span></button></td>" +
            '<td class="num badw">' + (x.s && x.s.wrong ? x.s.wrong + "회" : "") + "</td>" +
            '<td class="ld">' + (x.lw ? fmtDay(x.lw) : "") + "</td>" +
            "<td>" + starBtn(k) + "</td>" +
            '<td class="xc">' + (x.lw ? '<button type="button" class="btn sm" data-act="rvunwrong" data-key="' + esc(k) + '">오답에서 빼기</button>' : "") + "</td></tr>" +
            (open ? '<tr class="qdet"><td></td><td colspan="6">' + qDetailHTML(k) + "</td></tr>" : "");
        }).join("") + "</tbody></table></div>" +
        '<div class="bulk"><span class="hint" id="rvN">' + nsel + "개 선택</span>" +
          '<button type="button" class="btn sm" data-act="rvbulk" data-op="unwrong"' + (nsel ? "" : " disabled") + ">선택한 문항 오답에서 빼기</button>" +
          '<button type="button" class="btn sm" data-act="rvbulk" data-op="star"' + (nsel ? "" : " disabled") + ">선택한 문항에 ★</button>" +
          '<button type="button" class="btn sm" data-act="rvbulk" data-op="solve"' + (nsel ? "" : " disabled") + ">선택한 문항 풀기</button></div>";
    }
    setShell(V, "review", main);
  }
  function rvRefreshBulk() {
    const n = Object.keys(rvSel).length, el = document.getElementById("rvN");
    if (el) el.textContent = n + "개 선택";
    Array.prototype.forEach.call(app.querySelectorAll("[data-act=rvbulk]"), function (b) { b.disabled = !n; });
  }
  function rvExclude(keys) {
    rvUndo = { keys: keys, prev: keys.map(function (k) { return (marks.wex[k] && marks.wex[k].at) || 0; }) };
    excludeWrong(keys);
    keys.forEach(function (k) { delete rvSel[k]; });
    renderReview();
  }
  function rvSolve(keys) {
    if (!keys.length) return;
    const sids = keys.map(function (k) { return qByKey(k).quiz.subjectId; });
    startQuiz("REV:" + sids[0], "review", { keys: keys, grade: settings.gradeMode === "end" ? "end" : "instant" });
  }

  let rbKeys = null;
  function rbState() {
    settings.rb = Object.assign({ w: 1, s: 1, cnt: "all", subj: settings.subject, off: {}, src: { lec: 1, ex: 1 }, order: "week", n: 30 }, settings.rb || {});
    if (typeof settings.rb.cnt !== "string") settings.rb.cnt = "all";
    if (!SUBJ[settings.rb.subj]) settings.rb.subj = settings.subject;
    return settings.rb;
  }
  function rbAll(st, b) {
    return reviewPool(st).filter(function (k) { return qByKey(k).quiz.subjectId === b.subj; });
  }
  function rbWrong(st, k, b) { return !!wrongAt(k, st[k], period()) && cntMatch(st[k], b.cnt); }
  function rbCands(st, b) {
    return rbAll(st, b).filter(function (k) {
      const r = qByKey(k), ex = isExam(r.quiz) || !!r.quiz.exset;
      if (b.off[qWeekKey(r)] || !b.src[ex ? "ex" : "lec"]) return false;
      return (b.w && rbWrong(st, k, b)) || (b.s && isStar(k));
    });
  }
  function rbPick(st, b) {
    let c = rbCands(st, b);
    if (b.n && c.length > b.n) c = shuffle(c).slice(0, b.n);
    if (b.order === "all") return shuffle(c);
    c.sort(weekSort);
    if (b.order === "inweek") {
      const out = [], by = {};
      c.forEach(function (k) { const w = qWeekKey(qByKey(k)); if (!by[w]) { by[w] = []; out.push(by[w]); } by[w].push(k); });
      return [].concat.apply([], out.map(function (g) { return shuffle(g); }));
    }
    return c;
  }
  function renderBuild() {
    page = "";
    setNav("");
    const V = viewCtx(), st = statsOf(V), b = rbState();
    const allK = rbAll(st, b);
    const wks = allK.map(function (k) { return qWeekKey(qByKey(k)); }).filter(function (w, i, a) { return a.indexOf(w) === i; })
      .sort(function (x, y) { return (x === "x" ? 999 : +x) - (y === "x" ? 999 : +y); });
    const c = rbCands(st, b);
    const cw = c.filter(function (k) { return rbWrong(st, k, b); }).length, cs = c.filter(isStar).length;
    const both = c.filter(function (k) { return isStar(k) && rbWrong(st, k, b); }).length;
    const take = b.n ? Math.min(b.n, c.length) : c.length;
    const ck = function (attr, on, label) { return '<label class="ck"><input type="checkbox" ' + attr + (on ? " checked" : "") + ">" + label + "</label>"; };
    const subs = SUBJECTS.filter(function (s) { return reviewPool(st).some(function (k) { return qByKey(k).quiz.subjectId === s.id; }) || s.id === b.subj; });
    setHTML('<h1 class="ov-t">복습 세트 만들기</h1>' +
      '<div class="optg">' +
        '<div class="k">종류</div><div>' + ck('data-rb="w"', b.w, "오답") + ck('data-rb="s"', b.s, "★") + "</div>" +
        '<div class="k">기간</div><div class="filters">' + rvPeriodHTML().replace(/<span class="fl">기간<\/span>/, "") + "</div>" +
        '<div class="k">오답 횟수</div><div>' + [["all", "전체"], ["one", "1회"], ["many", "2회 이상"]].map(function (o) {
            return '<label class="ck"><input type="radio" name="rbc" data-rbc="' + o[0] + '"' + (b.cnt === o[0] ? " checked" : "") + ">" + o[1] + "</label>";
          }).join("") + "</div>" +
        '<div class="k">범위</div><div><select data-rb="subj" aria-label="과목">' + subs.map(function (s) {
            return '<option value="' + s.id + '"' + (s.id === b.subj ? " selected" : "") + ">" + esc(s.name) + "</option>";
          }).join("") + "</select>" +
          wks.map(function (w) { return ck('data-rbw="' + w + '"', !b.off[w], w === "x" ? "기출 시험" : w); }).join("") +
          (wks.length > 1 ? '<button type="button" class="lnk" data-act="rbweeks" data-v="1">모두</button><button type="button" class="lnk" data-act="rbweeks" data-v="0">없음</button>' : "") + "</div>" +
        '<div class="k">출처</div><div>' + ck('data-rbs="lec"', b.src.lec, "연습 문제") + ck('data-rbs="ex"', b.src.ex, "기출") + "</div>" +
        '<div class="k">순서</div><div>' + [["week", "주 차 순"], ["inweek", "주 차 내 섞기"], ["all", "전체 섞기"]].map(function (o) {
            return '<label class="ck"><input type="radio" name="rbo" data-rbo="' + o[0] + '"' + (b.order === o[0] ? " checked" : "") + ">" + o[1] + "</label>";
          }).join("") + "</div>" +
        '<div class="k">문항 수</div><div><select data-rb="n" aria-label="문항 수">' + [10, 20, 30, 50, 100, 0].map(function (n) {
            return '<option value="' + n + '"' + (b.n === n ? " selected" : "") + ">" + (n ? n : "전체") + "</option>";
          }).join("") + "</select></div>" +
      "</div>" +
      '<div class="count"><div class="gap"><b>' + c.length + "문항 중 " + take + "문항</b><span>오답 " + cw + "</span><span>★ " + cs + "</span><span>겹침 " + both + "</span></div>" +
        '<span class="acts"><button class="btn" data-act="rbview"' + (take ? "" : " disabled") + '>문항만 보기</button><button class="btn primary" data-act="rbrun"' + (take ? "" : " disabled") + ">풀기</button></span></div>" +
      '<div class="ov-acts"><button class="btn" data-act="review" data-keep="1">복습으로</button></div>');
  }
  function renderBuildView() {
    page = "";
    setNav("");
    const V = viewCtx(), st = statsOf(V), b = rbState();
    rbKeys = { sid: b.subj, keys: rbPick(st, b) };
    setHTML('<div class="crumb"><span>' + esc(SUBJ[b.subj] ? SUBJ[b.subj].name : "") + "</span><span>" + rbKeys.keys.length + "문항</span></div>" +
      '<h1 class="ov-t">복습 세트 문항</h1><div class="stack">' + rbKeys.keys.map(function (k, i) {
        const r = qByKey(k);
        return '<details class="card review-item"><summary><span class="mark">' + (i + 1) + '</span><div class="ri"><div class="rq">' + fmt(stemOf(qStem(r.q).replace("[공통 지문] ", ""))) + "</div>" +
          '<div class="ra">' + esc(koWeek(srcShort(r))) + "</div></div>" + starBtn(k) + "</summary>" + qDetailHTML(k) + "</details>";
      }).join("") + "</div>" +
      '<div class="ov-acts"><button class="btn" data-act="rbuild">돌아가기</button><button class="btn" data-act="rbprint">인쇄</button><span></span>' +
        '<button class="btn primary" data-act="rbrunkeys">풀기</button></div>');
    window.scrollTo({ top: 0 });
  }

  function mergeAttempts(a, b, resetAt) {
    const map = {};
    a.concat(b).forEach(function (x) { if (x && x.id && x.ts > (resetAt || 0)) map[x.id] = map[x.id] || x; });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (x, y) { return x.ts - y.ts; });
  }

  const Sync = (function () {
    let busy = false, again = false, lastOk = 0, state = "off", msg = "";
    function store() { return window.QUIZ_STORE || null; }
    function enabled() { return !!store(); }
    function chip() {
      const el = document.getElementById("syncChip");
      if (!el) return;
      el.hidden = !enabled() || state !== "err";
      el.className = "sync-chip " + state;
      el.textContent = "저장 실패, 다시 시도";
      el.title = msg || "";
    }
    function set(s, m) { state = s; msg = m || ""; chip(); }
    function readJSON(path) { return store().read(path); }
    function writeJSON(path, data, sha) { return store().write(path, data, sha); }
    async function listMonths() {
      return (await store().list("history/")).map(function (p) { return p.replace(/^history\//, "").replace(/\.json$/, ""); });
    }
    function monthOf(ts) { const d = new Date(ts); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); }

    async function run() {
      const meta = await readJSON("meta.json");
      const remoteReset = (meta.data && meta.data.resetAt) || 0;
      const lm = localMeta();
      const resetAt = Math.max(remoteReset, lm.resetAt || 0);
      const months = await listMonths();
      const remote = {};
      let remoteAll = [];
      for (const m of months) {
        const r = await readJSON("history/" + m + ".json");
        remote[m] = r;
        remoteAll = remoteAll.concat(r.data || []);
      }
      const local = history();
      const merged = mergeAttempts(local, remoteAll, resetAt);
      saveHistory(merged, true);
      save(KEY.meta, { resetAt: resetAt });
      const remoteIds = {};
      remoteAll.forEach(function (a) { remoteIds[a.id] = 1; });
      const need = {};
      merged.forEach(function (a) { if (!remoteIds[a.id]) need[monthOf(a.ts)] = 1; });
      for (const m of Object.keys(need)) {
        for (let tries = 0; tries < 4; tries++) {
          const cur = tries === 0 && remote[m] ? remote[m] : await readJSON("history/" + m + ".json");
          const mine = merged.filter(function (a) { return monthOf(a.ts) === m; });
          const data = mergeAttempts(cur.data || [], mine, resetAt);
          if (await writeJSON("history/" + m + ".json", data, cur.sha, "기록 " + m + " (" + data.length + "건)")) break;
        }
      }
      if (resetAt > remoteReset) {
        for (let tries = 0; tries < 4; tries++) {
          const cur = tries === 0 ? meta : await readJSON("meta.json");
          if (await writeJSON("meta.json", { resetAt: resetAt }, cur.sha, "기록 초기화")) break;
        }
      }
      const progChanged = await syncProgress();
      return merged.length !== local.length || progChanged;
    }

    let pBusy = false, pAgain = false, pTimer = null;
    function sig(o) { return Object.keys(o || {}).sort().map(function (id) { return id + ":" + ((o[id] && o[id].upd) || 0); }).join(","); }
    function delSig(o) { return Object.keys(o || {}).sort().map(function (id) { return id + ":" + o[id]; }).join(","); }
    function rSig(o) { return Object.keys(o || {}).sort().map(function (id) { return id + ":" + ((o[id] && o[id].upd) || 0); }).join(","); }
    function mSig(m) {
      m = m || {};
      const one = function (o) { return Object.keys(o || {}).sort().map(function (k) { return k + ":" + ((o[k] && o[k].t) || 0); }).join(","); };
      return one(m.star) + "|" + one(m.wex);
    }
    function mergeProgress(remote) {
      const rs = (remote && remote.sessions) || {}, rd = (remote && remote.del) || {}, rr = (remote && remote.reading) || {};
      const rm = (remote && remote.marks) || {};
      let changed = false;
      ["star", "wex"].forEach(function (part) {
        const src = rm[part] || {}, dst = marks[part] = marks[part] || {};
        Object.keys(src).forEach(function (k) {
          if (src[k] && (!dst[k] || (src[k].t || 0) > (dst[k].t || 0))) { dst[k] = src[k]; changed = true; }
        });
      });
      Object.keys(rr).forEach(function (id) {
        if (rr[id] && (!reading[id] || (rr[id].upd || 0) > (reading[id].upd || 0))) { reading[id] = rr[id]; changed = true; }
      });
      Object.keys(rd).forEach(function (id) { if ((sessDel[id] || 0) < rd[id]) { sessDel[id] = rd[id]; changed = true; } });
      Object.keys(rs).forEach(function (id) {
        const r = rs[id], l = sessions[id];
        if (!r || !Array.isArray(r.keys) || (sessDel[id] || 0) >= (r.upd || 0)) return;
        if (!l || (r.upd || 0) > (l.upd || 0)) { sessions[id] = r; changed = true; }
      });
      Object.keys(sessions).forEach(function (id) { if ((sessDel[id] || 0) >= (sessions[id].upd || 0)) { delete sessions[id]; changed = true; } });
      return changed;
    }
    async function syncProgress() {
      if (!enabled()) return false;
      if (pBusy) { pAgain = true; return false; }
      pBusy = true;
      let changedLocal = false;
      try {
        const keep = Date.now() - 90 * 86400000;
        for (let tries = 0; tries < 4; tries++) {
          const cur = await readJSON("progress.json");
          if (mergeProgress(cur.data)) { changedLocal = true; }
          Object.keys(sessDel).forEach(function (id) { if (sessDel[id] < keep) delete sessDel[id]; });
          if (changedLocal) { saveSessions(); save(KEY.reading, reading); save(KEY.marks, marks); }
          const same = cur.data && sig(cur.data.sessions) === sig(sessions) && delSig(cur.data.del) === delSig(sessDel) && rSig(cur.data.reading) === rSig(reading) && mSig(cur.data.marks) === mSig(marks);
          if (same) break;
          if (await writeJSON("progress.json", { sessions: sessions, del: sessDel, reading: reading, marks: marks }, cur.sha, "진행 " + Object.keys(sessions).length + "건")) break;
        }
      } catch (e) {  }
      pBusy = false;
      if (pAgain) { pAgain = false; syncProgress(); }
      return changedLocal;
    }
    function progressDirty() {
      if (!enabled()) return;
      clearTimeout(pTimer);
      pTimer = setTimeout(function () { syncProgress(); }, 12000);
    }
    function flushProgress() {
      if (!enabled()) return;
      clearTimeout(pTimer);
      syncProgress();
    }

    function request(onChange) {
      if (!enabled()) return;
      if (busy) { again = true; return; }
      busy = true; set("busy");
      run().then(function (changed) {
        lastOk = Date.now(); set("ok");
        if (changed && onChange) onChange();
      }, function (err) {
        set("err", String(err && err.message || err));
      }).then(function () {
        busy = false;
        if (again) { again = false; request(onChange); }
      });
    }
    return { enabled: enabled, request: request, chip: chip, progressDirty: progressDirty, flushProgress: flushProgress };
  })();

  function exportHistory() {
    const blob = new Blob([JSON.stringify({ version: 2, exported: new Date().toISOString(), history: history() }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "강의퀴즈_기록_" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function importHistory(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = function () {
      try {
        const data = JSON.parse(rd.result);
        let incoming = Array.isArray(data) ? data : data.history;
        if (!Array.isArray(incoming)) throw new Error("형식 오류");
        if (!data.version || data.version < 2) {
          incoming = incoming.map(function (a) {
            if (!a || /-|:/.test(a.quizId)) return a;
            return { id: a.id, quizId: a.quizId === "MIX" ? "MIX:bcl" : "bcl-" + a.quizId, mode: a.mode, ts: a.ts, durSec: a.durSec, score: a.score, total: a.total, items: [], legacy: true };
          });
        }
        const cur = history();
        const before = cur.length;
        const merged = mergeAttempts(cur, incoming.filter(function (a) { return a && Array.isArray(a.items); }), localMeta().resetAt);
        saveHistory(merged);
        alert("기록 " + (merged.length - before) + "건을 가져왔습니다.");
        Sync.request();
        renderHistory();
      } catch (err) {
        alert("가져오지 못했습니다: " + err.message);
      }
    };
    rd.readAsText(f);
  }

  function toggleStar(key) {
    const on = !isStar(key);
    setStar([key], on);
    Array.prototype.forEach.call(document.querySelectorAll('[data-act="star"][data-key="' + (window.CSS && CSS.escape ? CSS.escape(key) : key) + '"]'), function (b) {
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
      b.textContent = on ? "★" : "☆";
    });
  }
  function goSubject(sid) {
    if (!SUBJ[sid]) return;
    settings.subject = sid; settings.grade = SUBJ[sid].grade; saveSettings();
    renderHome(); window.scrollTo({ top: 0 });
  }
  app.addEventListener("click", function (e) {
    const thumb = e.target.closest(".thumb");
    if (thumb) { openLightbox(thumb.dataset.src, thumb.dataset.cap); return; }
    const opt = e.target.closest("button[data-opt]");
    if (opt && !opt.disabled) { choose(+opt.dataset.opt); return; }
    const sb = e.target.closest("[data-subject]");
    if (sb && !sb.disabled) return goSubject(sb.dataset.subject);
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const act = b.dataset.act, id = b.dataset.id;
    if (act === "star") { e.preventDefault(); return toggleStar(b.dataset.key); }
    if (act === "admin") return renderAdmin(b.dataset.tab);
    if (act === "lec") {
      const g = b.dataset.g, on = !openLec[g];
      openLec[g] = on;
      b.classList.toggle("open", on); b.setAttribute("aria-expanded", on);
      if (b.nextElementSibling) b.nextElementSibling.hidden = !on;
      return;
    }
    if (act === "rdpass") {
      const n = rdPass(id, +b.dataset.v);
      Array.prototype.forEach.call(app.querySelectorAll('[data-rd="' + id + '"]'), function (el) { el.textContent = n; });
      Array.prototype.forEach.call(app.querySelectorAll('[data-rdd="' + id + '"]'), function (el) { el.textContent = n ? fmtDay(Date.now()) : ""; });
      rdStats();
      return;
    }
    if (act === "start") renderOverview(id);
    else if (act === "print") { if (window.QuizPrint) window.QuizPrint.open(id); }
    else if (act === "doc") downloadDoc(id, b);
    else if (act === "begin") beginFromOverview();
    else if (act === "ovrun") runFromOverview(b.dataset.mode);
    else if (act === "again") {
      const att = history().filter(function (a) { return a.id === b.dataset.att; })[0];
      if (!att) return;
      const keys = att.items.filter(function (i) { return qByKey(i.key) && (b.dataset.what === "star" ? isStar(i.key) : !i.correct); }).map(function (i) { return i.key; });
      startKeys(att.quizId, b.dataset.what, keys);
    }
    else if (act === "continue" || act === "resume") {
      const rs = sessionList().filter(function (x) { return x.id === id; })[0];
      if (rs) { session = rs; renderQuiz(); window.scrollTo({ top: 0 }); } else renderHome();
    }
    else if (act === "finish") finishAsk();
    else if (act === "next") go(1);
    else if (act === "prev") go(-1);
    else if (act === "jump") jump(+b.dataset.pos);
    else if (act === "submit") submitMulti();
    else if (act === "reveal") revealSelf();
    else if (act === "selfsubmit") selfSubmit();
    else if (act === "sgset") {
      if (session && session.answers[b.dataset.key] !== undefined) { session.answers[b.dataset.key] = b.dataset.v; if (session.auto) delete session.auto[b.dataset.key]; persist(); renderSelfGradeAll(); }
    }
    else if (act === "sgback") { renderQuiz(); window.scrollTo({ top: 0 }); }
    else if (act === "sgdone") finish();
    else if (act === "selfok") gradeSelf(true);
    else if (act === "selfbad") gradeSelf(false);
    else if (act === "discard") {
      if (confirm("풀던 세트를 버릴까요? 되돌릴 수 없습니다.")) {
        dropSession(id);
        if (session && session.id === id) session = null;
        if (b.dataset.ov) renderOverview(b.dataset.ov); else rerender(true);
      }
    }
    else if (act === "history") renderHistory();
    else if (act === "home") renderHome();
    else if (act === "view") renderResult(id);
    else if (act === "export") exportHistory();
    else if (act === "reset") {
      if (confirm("모든 과목의 응시 기록을 지울까요? " + (Sync.enabled() ? "다른 기기의 기록도 함께 지워집니다. " : "") + "되돌릴 수 없습니다. 먼저 내보내 두기를 권합니다.")) {
        saveHistory([], true); save(KEY.meta, { resetAt: Date.now() }); Sync.request(); renderHistory();
      }
    }
    else if (act === "news") { renderNews(); window.scrollTo({ top: 0 }); }
    else if (act === "rec") { settings.rec[b.dataset.k] = b.dataset.v; saveSettings(); renderHistory(); }
    else if (act === "recopen") { recOpen[id] = !recOpen[id]; renderHistory(); }
    else if (act === "review") { if (!b.dataset.keep) rvSubj = "all"; rvUndo = null; renderReview(); window.scrollTo({ top: 0 }); }
    else if (act === "rvsubj") { rvSubj = b.dataset.sid; rvState().week = "all"; saveSettings(); rvSel = {}; rvUndo = null; renderReview(); window.scrollTo({ top: 0 }); }
    else if (act === "rvk") { const f = rvState(); f[b.dataset.k] = f[b.dataset.k] ? 0 : 1; saveSettings(); rvUndo = null; renderReview(); }
    else if (act === "rvc") { rvState().cnt = b.dataset.k; saveSettings(); rvUndo = null; renderReview(); }
    else if (act === "rvsort") { rvState().sort = b.dataset.k; saveSettings(); renderReview(); }
    else if (act === "rvopen") { rvOpen[b.dataset.key] = !rvOpen[b.dataset.key]; renderReview(); }
    else if (act === "rvunwrong") rvExclude([b.dataset.key]);
    else if (act === "rvundo") {
      if (rvUndo) {
        const t = Date.now();
        rvUndo.keys.forEach(function (k, i) { marks.wex[k] = { at: rvUndo.prev[i], t: t }; });
        save(KEY.marks, marks); Sync.progressDirty();
      }
      rvUndo = null; renderReview();
    }
    else if (act === "rvbulk") {
      const keys = Array.prototype.map.call(app.querySelectorAll("[data-rvsel]"), function (c) { return c.dataset.rvsel; }).filter(function (k) { return rvSel[k]; });
      if (!keys.length) return;
      const op = b.dataset.op;
      if (op === "unwrong") rvExclude(keys.filter(function (k) { return inWrong(k, qStats(history())[k]); }));
      else if (op === "star") { setStar(keys, true); rvSel = {}; renderReview(); }
      else if (op === "solve") { rvSel = {}; rvSolve(keys); }
    }
    else if (act === "rbuild") {
      if (page === "review" && rvSubj !== "all") { const r = rbState(); if (r.subj !== rvSubj) { r.subj = rvSubj; r.off = {}; saveSettings(); } }
      renderBuild(); window.scrollTo({ top: 0 });
    }
    else if (act === "rbweeks") {
      const r = rbState(), st = qStats(history());
      r.off = {};
      if (b.dataset.v === "0") rbAll(st, r).forEach(function (k) { r.off[qWeekKey(qByKey(k))] = 1; });
      saveSettings(); renderBuild();
    }
    else if (act === "rbview") renderBuildView();
    else if (act === "rbrun") {
      const r = rbState(), keys = rbPick(qStats(history()), r);
      if (keys.length) startQuiz("REV:" + r.subj, "review", { keys: keys, grade: settings.gradeMode === "end" ? "end" : "instant" });
    }
    else if (act === "rbrunkeys") {
      if (rbKeys && rbKeys.keys.length) startQuiz("REV:" + rbKeys.sid, "review", { keys: rbKeys.keys, grade: settings.gradeMode === "end" ? "end" : "instant" });
    }
    else if (act === "rbprint") {
      if (rbKeys && window.QuizPrint && window.QuizPrint.openSet) window.QuizPrint.openSet("REV:" + rbKeys.sid, { title: "복습 세트", sid: rbKeys.sid, keys: rbKeys.keys });
    }
  });
  app.addEventListener("change", function (e) {
    const el = e.target, d = el.dataset;
    if (d.msel === "grade") { settings.grade = el.value; settings.subject = null; ensureSelection(); renderHome(); return; }
    if (d.msel === "subject") { if (el.value) goSubject(el.value); return; }
    if (d.rec) { settings.rec[d.rec] = el.value; if (d.rec === "subj") settings.rec.week = "all"; saveSettings(); renderHistory(); return; }
    if (d.rvp) { setPeriod(d.rvp, el.value); rvUndo = null; if (page === "review") renderReview(); else renderBuild(); return; }
    if (d.rv) { rvState()[d.rv] = el.value; saveSettings(); rvUndo = null; renderReview(); return; }
    if (d.rvsel !== undefined) { if (el.checked) rvSel[d.rvsel] = 1; else delete rvSel[d.rvsel]; rvRefreshBulk(); return; }
    if (d.rvall !== undefined) {
      Array.prototype.forEach.call(app.querySelectorAll("[data-rvsel]"), function (c) { c.checked = el.checked; if (el.checked) rvSel[c.dataset.rvsel] = 1; else delete rvSel[c.dataset.rvsel]; });
      rvRefreshBulk(); return;
    }
    const r = settings.rb ? rbState() : null;
    if (!r) return;
    if (d.rb === "w" || d.rb === "s") r[d.rb] = el.checked ? 1 : 0;
    else if (d.rb === "subj") { r.subj = el.value; r.off = {}; }
    else if (d.rb === "n") r.n = +el.value;
    else if (d.rbc) r.cnt = d.rbc;
    else if (d.rbw) { r.off = Object.assign({}, r.off); if (el.checked) delete r.off[d.rbw]; else r.off[d.rbw] = 1; }
    else if (d.rbs) { r.src = Object.assign({}, r.src); r.src[d.rbs] = el.checked ? 1 : 0; }
    else if (d.rbo) r.order = d.rbo;
    else return;
    saveSettings(); renderBuild();
  });

  document.getElementById("homeBtn").onclick = function () { renderHome(); window.scrollTo({ top: 0 }); };
  document.getElementById("navHistory").onclick = function () { renderHistory(); window.scrollTo({ top: 0 }); };
  const chipEl = document.getElementById("syncChip");
  if (chipEl) chipEl.onclick = function () { Sync.request(rerender); };

  const lb = document.getElementById("lightbox");
  function openLightbox(src, cap) {
    const im = document.getElementById("lbImg");
    im.removeAttribute("src");
    imgURL(src).then(function (u) { im.src = u; });
    document.getElementById("lbCap").textContent = koWeek(cap || "");
    lb.hidden = false;
  }
  function closeLightbox() { lb.hidden = true; document.getElementById("lbImg").removeAttribute("src"); }
  document.getElementById("lbClose").onclick = closeLightbox;
  lb.addEventListener("click", function (e) { if (e.target === lb) closeLightbox(); });

  document.addEventListener("keydown", function (e) {
    if (!lb.hidden) { if (e.key === "Escape") closeLightbox(); return; }
    if (!session || !document.querySelector(".qcard")) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = session.keys[session.pos];
    const r = qByKey(key);
    const t = qType(r.q);
    const answered = session.answers[key] !== undefined;
    const end = isEnd();
    if (e.key === "s" || e.key === "S") { e.preventDefault(); toggleStar(key); }
    else if (/^[1-9]$/.test(e.key) && (end || !answered) && t !== "self") {
      const n = +e.key - 1;
      if (n < session.orders[key].length) { e.preventDefault(); choose(n); }
    } else if (e.key === "Enter" && !end && !answered && (t === "multi" || t === "pick")) {
      e.preventDefault(); submitMulti();
    } else if (e.key === "Enter" && !answered && t === "self" && !(session.reveal && session.reveal[key])) {
      e.preventDefault(); revealSelf();
    } else if ((e.key === "Enter" && answered) || e.key === "ArrowRight") {
      e.preventDefault(); go(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault(); go(-1);
    }
  });

  function rerender(force) {
    if (!force && document.querySelector(".qcard")) return;
    if (page === "history") renderHistory();
    else if (page === "review") renderReview();
    else if (page === "news") renderNews();
    else if (page === "home") renderHome();
    else if (force) renderHome();
  }

  function adoptLegacy() {
    const FLAG = "mq_legacy_adopted_v1";
    if (load(FLAG, null)) return;
    let old = load("mq_history_v1", null);
    if (!Array.isArray(old)) old = load("mq_history_mirror_v1", []);
    const oldSess = load("mq_sessions_v1", null) || {};
    const n = (old || []).length, ns = Object.keys(oldSess).length;
    if (!n && !ns) return;
    if (confirm("이 브라우저에 로그인 전 응시 기록 " + n + "건" + (ns ? "과 풀던 퀴즈 " + ns + "개" : "") + "가 있습니다. 지금 로그인한 계정으로 옮길까요? (취소하면 옮기지 않고 다시 묻지 않습니다)")) {
      saveHistory(mergeAttempts(rawHistory(), old, 0), true);
      const curSess = load(KEY.sessions, null) || {};
      save(KEY.sessions, Object.assign({}, oldSess, curSess));
      save(KEY.sessDel, Object.assign({}, load("mq_sessions_del_v1", {}), load(KEY.sessDel, {})));
    }
    save(FLAG, Date.now());
  }

  function init(failed) {
    scopeTo(window.QUIZ_USER);
    if (window.QUIZ_USER) adoptLegacy();
    SUBJECTS = window.QUIZ_SUBJECTS || [];
    GRADES = window.QUIZ_GRADES || [];
    SUBJECTS.forEach(function (s) { SUBJ[s.id] = s; });
    BANK = window.QUIZ_BANK || [];
    BANK.forEach(function (qz) {
      BY_ID[qz.id] = qz;
      (qz.docs || []).forEach(function (d) {
        DOCS[qz.subjectId + "-" + d.lec] = { week: qz.week, title: d.title, label: qz.week + " " + d.title.split(" (")[0] };
      });
    });
    migrate();
    { const hh = rawHistory(); if (hh.length) saveHistory(hh); }
    loadSessions();
    renderHome();
    addAdminNav();
    Sync.chip();
    Sync.request(rerender);
    Promise.all([IDB.get(IDBK.hist), IDB.get(IDBK.sessions)]).then(function (r) {
      let changed = false;
      if (Array.isArray(r[0]) && r[0].length) {
        const cur = history();
        const merged = mergeAttempts(cur, r[0], localMeta().resetAt);
        if (merged.length > cur.length) { saveHistory(merged); changed = true; }
      }
      if (r[1] && r[1].sessions) {
        const dels = r[1].del || {};
        Object.keys(dels).forEach(function (id) { if ((sessDel[id] || 0) < dels[id]) { sessDel[id] = dels[id]; changed = true; } });
        Object.keys(r[1].sessions).forEach(function (id) {
          const x = r[1].sessions[id];
          if (!x || !Array.isArray(x.keys) || (sessDel[id] || 0) >= (x.upd || 0)) return;
          if (!sessions[id] || (x.upd || 0) > (sessions[id].upd || 0)) { sessions[id] = x; changed = true; }
        });
      }
      if (changed) { saveSessions(); rerender(); }
    });
    window.addEventListener("pagehide", function () { Sync.flushProgress(); });
    if (failed && failed.length) {
      app.insertAdjacentHTML("afterbegin", '<div class="notice">불러오지 못한 데이터 파일: ' + esc(failed.join(", ")) + "</div>");
    }
    document.addEventListener("visibilitychange", function () { if (document.hidden) Sync.flushProgress(); else Sync.request(rerender); });
  }
  window.QuizApp = {
    quiz: function (id) { return BY_ID[id]; },
    subject: function (id) { return SUBJ[id]; },
    doc: function (id) { return DOCS[id]; },
    settings: function () { return settings; },
    refInfo: refInfo, isComboQ: isComboQ, makeVariant: makeVariant, applyVariant: applyVariant, shuffle: shuffle, range: range,
    fixedOrder: fixedOrder, imgURL: imgURL, stemOf: stemOf, bogiOf: bogiOf,
    lectureQuizzes: lectureQuizzes, isExam: isExam, mixQuizzes: mixQuizzes, quizMeta: quizMeta, qByKey: qByKey
  };
  if (window.QUIZ_BOOT) window.QUIZ_BOOT(function () { init([]); });
  else loadData(window.QUIZ_FILES || [], init);
})();
