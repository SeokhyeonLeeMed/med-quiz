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
  function imgURL(path) {
    if (String(path).indexOf("edit:") === 0) return window.QuizAuth.editImage(path.slice(5));
    return window.QUIZ_IMG ? window.QUIZ_IMG(path) : Promise.resolve(path);
  }
  function hydrate(root) {
    (root || document).querySelectorAll("img[data-img]").forEach(function (im) {
      const p = im.getAttribute("data-img");
      im.removeAttribute("data-img");
      imgURL(p).then(function (u) { im.src = u; }, function () { im.alt = "이미지를 불러오지 못했다"; });
    });
  }
  function koWeek(s) { return String(s == null ? "" : s).replace(/주차/g, "주 차"); }
  window.QUIZ_KOWEEK = koWeek;
  function setHTML(html) { app.classList.remove("wide", "lbw", "subpage"); app.innerHTML = koWeek(html); hydrate(app); }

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
    if (!qz && window.QuizLabel) return window.QuizLabel.qOf(key);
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
    if (q.lbl && window.QuizLabel) return window.QuizLabel.match(q, typed);
    const t = normAns(typed);
    return !!t && ansCandidates(q.h).indexOf(t) >= 0;
  }
  function qNumLabel(r) { return isExam(r.quiz) ? (r.q.label || r.q.n) + "번" : (r.idx + 1) + "번"; }
  function isMix(id) { return id.indexOf("MIX:") === 0; }
  function isRev(id) { return id.indexOf("REV:") === 0; }
  function isLbl(id) { return String(id).indexOf("LBL:") === 0; }
  const SRC_TAG = /^〔([^〕]*)〕\s*/;
  function qStem(q) { return String(q.q || "").replace(SRC_TAG, ""); }
  function figNo(text, map) {
    const s = String(text), re = /사진\s*(\d+(?:-\d+)?)/g, JOSA = { "은": "는", "는": "은", "이": "가", "가": "이", "을": "를", "를": "을", "과": "와", "와": "과" };
    let out = "", last = 0, m;
    while ((m = re.exec(s))) {
      if (!Object.prototype.hasOwnProperty.call(map, m[1])) continue;
      out += s.slice(last, m.index) + "사진 " + map[m[1]];
      let end = re.lastIndex, no = map[m[1]], x;
      const grp = m[1].indexOf("-") > 0 ? m[1].split("-")[0] : "";
      while (grp && (x = s.slice(end).match(/^(\s*[,~]\s*)((?:\d+-)?\d+)(?![\d.])/))) {
        const k = x[2].indexOf("-") > 0 ? x[2] : grp + "-" + x[2];
        if (!Object.prototype.hasOwnProperty.call(map, k)) break;
        no = map[k]; out += x[1] + no; end += x[0].length;
      }
      const rest = s.slice(end), d = +no.slice(-1), jong = "013678".indexOf(String(d)) >= 0, j = rest.match(/^(은|는|이|가|을|를|과|와)(?=[\s,.)]|$)/), ro = rest.match(/^으?로(?=[\s,.)]|$)/);
      if (j) { const has = "은이을과".indexOf(j[1]) >= 0; out += has === jong ? j[1] : JOSA[j[1]]; end += 1; }
      else if (ro) { out += "036".indexOf(String(d)) >= 0 ? "으로" : "로"; end += ro[0].length; }
      last = end; re.lastIndex = end;
    }
    return out + s.slice(last);
  }
  function figHeads(q) {
    let h = "";
    return q.figs.map(function (_, i) { const m = String(q.caps && q.caps[i] || "").match(/^사진\s*(\d+)/); if (m) h = m[1]; return h; });
  }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
  function figCount(q) { return q.figs && q.figs.length ? uniq(figHeads(q)).length : 0; }
  function figQ(q, n) {
    if (!q.figs || !q.figs.length || !n) return q;
    const hs = figHeads(q), at = {};
    const caps = hs.map(function (h) {
      const k = hs.filter(function (x) { return x === h; }).length;
      at[h] = (at[h] || 0) + 1;
      return "사진 " + (n + uniq(hs).indexOf(h)) + (k > 1 ? "-" + at[h] : "");
    });
    if (!q.caps) return Object.assign({}, q, { caps: caps });
    if (q.caps.join() === caps.join()) return q;
    const map = {}, f = function (t) { return typeof t === "string" ? figNo(t, map) : t; };
    q.caps.forEach(function (c, i) { map[String(c).replace(/^사진\s*/, "")] = (caps[i] || caps[0]).slice(3); });
    return Object.assign({}, q, { caps: caps, q: f(q.q), o: (q.o || []).map(f), x: q.x && q.x.map(f) });
  }
  let figMemo = { keys: null, len: 0, map: null };
  function figNums(keys) {
    if (figMemo.keys === keys && figMemo.len === keys.length) return figMemo.map;
    const map = {}; let n = 1;
    keys.forEach(function (k) { const r = qByKey(k); if (r && r.q.figs && r.q.figs.length && !map[k]) { map[k] = n; n += figCount(r.q); } });
    figMemo = { keys: keys, len: keys.length, map: map };
    return map;
  }
  function figIn(r, key, keys, any) {
    if (!r || !r.q.figs || !(r.q.caps || any || r.quiz.kj)) return r;
    const q = figQ(r.q, figNums(keys)[key]);
    return q === r.q ? r : { quiz: r.quiz, q: q, idx: r.idx };
  }
  function figBtn(src, cap) {
    return '<button type="button" class="thumb figimg" data-src="' + esc(src) + '" data-cap="' + esc(cap) + '" title="크게 보기">' +
      '<img data-img="' + esc(src) + '" alt="' + esc(cap) + '"><span class="cap">' + esc(cap) + "</span></button>";
  }
  function figsHTML(q, cap) {
    if (!q.figs || !q.figs.length) return "";
    return '<div class="figs' + (q.caps && q.figs.length > 1 ? " many" : "") + '">' + q.figs.map(function (src, i) {
      const cp = q.caps && q.caps[i];
      if (cp) return figBtn(src, cp);
      return '<button type="button" class="thumb figimg" data-src="' + esc(src) + '" data-cap="' + esc(cap) + '" title="크게 보기">' +
        '<img data-img="' + esc(src) + '" alt="' + esc(cap) + '"></button>';
    }).join("") + "</div>";
  }
  function plainStemHTML(q, numHTML, cap) {
    if (q.lbl && window.QuizLabel) return '<p class="qtext">' + numHTML + esc(q.q) + "</p>" + window.QuizLabel.stemFig(q);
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
  function srcSegs(r, lec) {
    const q = r.q, qz = r.quiz;
    const cut = function (x) { return String(x).replace(/ — Claude 보완$/, ""); };
    if (qz.kind === "label") return lec ? [{ label: srcShort(r), plain: true }] : [];
    if (SUBJ[qz.subjectId] && SUBJ[qz.subjectId].noProf && q.srcs && q.srcs.length) return q.srcs.map(function (x) { return { label: cut(x.s), plain: true }; });
    if (q.srcs && q.srcs.length) return q.srcs.map(function (x) { return { label: cut(x.s), pf: x.pf, est: !!x.est }; });
    const m = String(q.q || "").match(SRC_TAG);
    if (m) return m[1].split(/\s*=\s*/).map(function (x) {
      const f = exSrcIndex()[segKey(qz.subjectId, x)];
      return { label: cut(x), pf: okPf(q.pf) || (f && f.pf) || null, est: !!(!okPf(q.pf) && f && f.est) };
    });
    if (qz.kj) return [{ label: "기초의학종합평가 " + qNumLabel(r) + (q.of ? ", 원래 사진 " + q.of : ""), plain: true }];
    if (isExam(qz)) {
      const label = examShort(qz) + " " + qNumLabel(r);
      let pf = okPf(q.pf), est = false;
      if (!pf) { const f = exSrcIndex()[segKey(qz.subjectId, label)]; if (f) { pf = f.pf; est = f.est; } }
      return [{ label: label, pf: pf, est: est }];
    }
    if (lec) return [{ label: qz.week + " " + qz.title + " " + qNumLabel(r), pf: qz.prof || null, est: false }];
    return [];
  }
  function srcLine(r, lec) {
    return srcSegs(r, lec).map(function (x) { return x.plain ? esc(x.label) : segHTML(x.label, x.pf, x.est); }).join(SRC_EQ);
  }
  function mixRange(id) {
    const p = id.split(":"), s = SUBJ[p[1]];
    return p[2] && s && s.mixRanges ? s.mixRanges.filter(function (r) { return r.key === p[2]; })[0] || null : null;
  }
  function mixCount(id) { return mixQuizzes(id).reduce(function (n, qz) { return n + liveQs(qz).length; }, 0); }
  function weekNum(qz) { const m = String(qz.week || "").match(/(\d+)/); return m ? +m[1] : 0; }
  function mixQuizzes(id) {
    const r = mixRange(id);
    return lectureQuizzes(subjectOf(id)).filter(function (qz) { return !qz.exsetOf && (!r || (weekNum(qz) >= r.from && weekNum(qz) <= r.to)); });
  }
  function quizMeta(id) {
    if (isRev(id)) return { id: id, subjectId: subjectOf(id), week: "", title: "복습 세트" };
    if (isLbl(id)) return { id: id, subjectId: subjectOf(id), week: "", title: window.QuizLabel ? window.QuizLabel.title(id) : id };
    if (isMix(id)) {
      const s = SUBJ[subjectOf(id)] || { name: subjectOf(id) }, r = mixRange(id);
      return { id: id, subjectId: subjectOf(id), week: s.name, title: r ? r.label + " 랜덤 20문제" : "과목 전체 랜덤 20문제" };
    }
    return BY_ID[id] || { id: id, subjectId: id.split("-")[0], week: "", title: id + " (삭제된 퀴즈)" };
  }
  function subjectOf(id) { return isMix(id) || isRev(id) || isLbl(id) ? id.split(":")[1] : id.split("-")[0]; }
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
    const qz = BY_ID[id] || DOCS[id] || ED.quiz[id];
    const sid = id.split("-")[0], lec = (qz && qz.imgLec) || id.slice(sid.length + 1);
    const pp = String(page).padStart(2, "0");
    const subjName = SUBJ[sid] ? SUBJ[sid].name : sid;
    const exam = isExam(qz);
    const rn = !qz && SUBJ[sid] && SUBJ[sid].refNames ? SUBJ[sid].refNames[lec] : null;
    const full = (sid !== quiz.subjectId ? subjName + " " : "") + (qz ? (exam ? "기출 " + qz.title : qz.week + " " + String(qz.title).replace(/ \d+회$/, "")) : rn || lec) + " " + page + "쪽";
    const alone = qz && !exam && sid === quiz.subjectId && qz.week && !qz.part && !DOCS[id] && !quiz.part && !(quiz.docs && quiz.docs.length > 1);
    return {
      short: alone ? qz.week + " " + page + "쪽" : full,
      src: "img/" + sid + "/" + lec + "/p" + pp + ".jpg",
      label: (qz ? (exam ? "시험지" : (qz.label || qz.week)) : rn || lec) + " p." + page,
      long: full
    };
  }
  function thumbHTML(ref, cap) {
    return '<button type="button" class="thumb" data-src="' + esc(ref.src) + '" data-cap="' + esc(cap || ref.long) + '" title="크게 보기">' +
      '<img loading="lazy" data-img="' + esc(ref.src) + '" alt="' + esc(ref.long) + '">' +
      '<span class="cap">' + esc(ref.label) + "</span></button>";
  }
  function setNav(which) {
    const ad = document.getElementById("navAdmin");
    if (ad) ad.classList.toggle("active", which === "admin");
  }
  function modeLabel(m) { return m === "wrong" ? "틀린 문항" : m === "star" ? "★ 문항" : m === "mix" ? "랜덤" : m === "review" ? "복습" : "전체"; }

  function subjectsOfGrade(g) { return SUBJECTS.filter(function (s) { return s.grade === g; }); }
  function quizzesOfSubject(sid) { return BANK.filter(function (q) { return q.subjectId === sid; }); }
  function lectureQuizzes(sid) { return quizzesOfSubject(sid).filter(function (q) { return !isExam(q); }); }
  function examQuizzes(sid) { return quizzesOfSubject(sid).filter(isExam); }
  function hasData(sid) { return quizzesOfSubject(sid).length > 0 || docsOf(sid).length > 0 || !!(window.QuizLabel && window.QuizLabel.has(sid)); }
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

  let marks = { star: {}, wex: {}, srs: {}, cfg: {}, paper: {} };
  const MARK_PARTS = ["star", "wex", "srs", "cfg", "paper"];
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
    return qz ? liveIdx(qz).map(function (i) { return quizId + "#" + i; }).filter(isStar) : [];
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
    Object.keys(st).forEach(function (k) { if (wrongAt(k, st[k], P) && qByKey(k) && !isOff(k)) out[k] = 1; });
    Object.keys(marks.star).forEach(function (k) { if (isStar(k) && qByKey(k) && !isOff(k)) out[k] = 1; });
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
    const s = v ? { quiz: r.quiz, q: applyVariant(r.q, v), idx: r.idx } : r;
    return holder && holder.keys ? figIn(s, key, holder.keys, isRev(holder.quizId) || isMix(holder.quizId)) : s;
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
    MARK_PARTS.forEach(function (p) { marks[p] = marks[p] || {}; });
    saveSessions();
  }
  function repairSession(s) {
    if (s && isLbl(s.quizId)) return window.QuizLabel ? window.QuizLabel.repair(s) : s;
    if (!s || !Array.isArray(s.keys)) return null;
    s.answers = s.answers || {}; s.sel = s.sel || {}; s.reveal = s.reveal || {}; s.orders = s.orders || {}; s.fp = s.fp || {};
    const keys = s.keys.filter(function (k) { return qByKey(k) && !isOff(k); });
    s.keys.forEach(function (k) {
      if (keys.indexOf(k) < 0) { delete s.answers[k]; delete s.sel[k]; delete s.reveal[k]; delete s.orders[k]; delete s.fp[k]; }
    });
    if (keys.length !== s.keys.length) repairDirty = true;
    if (!keys.length) return null;
    const chk = s.chk || s.start || 0;
    keys.forEach(function (k) {
      const r = qByKey(k), n = r.q.o.length, cur = fpOf(k);
      const stale = (s.fp[k] && s.fp[k] !== cur && s.fp[k] !== r.q.ofp) || (r.q.rev && r.q.rev > chk);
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
      keys = opts.keys.filter(function (k) { return qByKey(k) && !isOff(k); });
      if (!keys.length) return renderHome();
      if (mode !== "review" && settings.shuffleQs) keys = shuffle(keys);
    } else if (isMix(quizId)) {
      const all = [];
      mixQuizzes(quizId).forEach(function (qz) { liveIdx(qz).forEach(function (i) { all.push(qz.id + "#" + i); }); });
      keys = shuffle(all).slice(0, 20);
      mode = "mix";
    } else if (mode === "wrong") {
      const last = lastAttempt(quizId);
      keys = last ? last.items.filter(function (it) { return !it.correct && qByKey(it.key) && !isOff(it.key); }).map(function (it) { return it.key; }) : [];
      if (!keys.length) return renderHome();
      if (settings.shuffleQs) keys = shuffle(keys);
    } else {
      keys = liveIdx(BY_ID[quizId]).map(function (i) { return quizId + "#" + i; });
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
    if (q.alt && q.altNote) html = altBoxHTML(q.altNote) + html;
    if (q.tg && q.tg.length) html += '<div class="together"><b>함께 알기</b><ul>' + q.tg.map(function (t) { return "<li>" + fmt(t) + "</li>"; }).join("") + "</ul></div>";
    return html;
  }
  function quoteHTML(ref, ex) {
    if (!ex[1] && ex[2] === "") return "";
    if (!ex[1]) return '<blockquote class="ex-quote none"><span class="src">강의록 근거 없음</span>2026 강의록에서 다루지 않은 내용입니다.</blockquote>';
    return '<blockquote class="ex-quote"><span class="src" title="' + esc(koWeek(ref.long)) + '">강의노트 ' + esc(ref.short) + "</span>" + fmt(ex[2]) + "</blockquote>";
  }
  function briefOf(t) {
    const x = String(t || "").replace(/^\s*정답\s*[.。]\s*/, "").replace(/\*\*/g, "").replace(/\s+/g, " ");
    const m = x.match(/^.{8,}?[가-힣)][.。](?=\s|$)/);
    return m ? m[0] : x;
  }
  function exItemHTML(cls, head, opt, why, quote, open) {
    return '<details class="ex-item' + cls + '"' + (open || settings.exAll ? " open" : "") + '><summary><span class="ex-head">' + head + '</span><span class="ex-opt">' + opt + '</span><span class="ex-brief">' + fmt(briefOf(why)) + "</span></summary>" +
      '<div class="ex-why">' + fmt(why) + "</div>" + quote + "</details>";
  }
  const EX_BAR = function () { return '<div class="ex-bar"><button type="button" class="lnk" data-act="exall">' + (settings.exAll ? "모두 접기" : "모두 펼치기") + "</button></div>"; };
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
    const rank = function (it) { return chosenSet.indexOf(it.orig) >= 0 ? 0 : ansSet.indexOf(it.orig) >= 0 ? 1 : 2; };
    const byRank = function (x, y) { return rank(x) - rank(y) || x.di - y.di; };
    groups.forEach(function (g) { g.items.sort(byRank); });
    groups.sort(function (x, y) { return byRank(x.items[0], y.items[0]); });
    html += EX_BAR() + '<div class="ex-list">';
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
        body += exItemHTML(isCorrect ? " is-correct" : (isChosen ? " is-chosen-wrong" : ""), optLab(q, it.di) + " " + pills, fmt(q.o[it.orig]), ex[0], quoteHTML(g.ref, ex), isCorrect || isChosen);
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
    html += EX_BAR() + '<div class="ex-list">';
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
        body += exItemHTML((truth ? " is-correct" : "") + (miss ? " is-chosen-wrong" : ""), esc(l) + " " + pills, fmt(stm[l] || ""), s[2], quoteHTML(g.ref, [s[2], s[3], s[4]]), miss);
        if (quotes.indexOf(s[4]) < 0) quotes.push(s[4]);
      });
      html += '<div class="ex' + (many ? " grouped" : "") + (noImg ? " noimg" : "") + (anyWrongPick ? " is-chosen-wrong" : "") + '">' +
        "<div>" + body + "</div>" +
        (noImg ? "" : thumbHTML(g.ref, g.ref.long + " — " + quotes.join(" / "))) +
        "</div>";
    });
    return html + "</div>";
  }

  function altBoxHTML(t) { return '<div class="xalt"><b>Claude 보완</b>' + fmt(t) + "</div>"; }
  function examExplanationHTML(r, chosen) {
    const q = r.q;
    const set = answerSet(q);
    const chosenArr = Array.isArray(chosen) ? chosen : (typeof chosen === "number" ? [chosen] : []);
    let html = '<div class="exam-ans"><b>정답</b> ' + fmt(q.h) + "</div>";
    let inList = false;
    function closeList() { if (inList) { html += "</ul>"; inList = false; } }
    (q.x || []).forEach(function (line, li) {
      const t = line.trim();
      let m;
      if (q.alt && li === 0 && (m = t.match(/^!\s*(.*)$/))) { html += altBoxHTML(m[1]); return; }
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
    if (r.quiz.kj) return '<div class="exam-x">' + html + '<div class="xsrc"><div class="hint">' + esc(r.quiz.note) + "</div></div></div>";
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
            out += '<div class="figs' + (q.caps && q.figs.length > 1 ? " many" : "") + '">' + q.figs.map(function (src, fi) {
              if (q.caps && q.caps[fi]) return figBtn(src, q.caps[fi]);
              const cap = num + "번 그림";
              return '<button type="button" class="thumb figimg" data-src="' + esc(src) + '" data-cap="' + esc(cap) + '" title="크게 보기">' +
                '<img data-img="' + esc(src) + '" alt="' + esc(cap) + '"></button>';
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
    transcript: { name: "녹음본 정리", suffix: "녹음본 정리", order: 3 },
    etc: { name: "기타 자료", suffix: "자료", order: 4 }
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
    const lt = btn.querySelector(".r") || btn, label = lt.textContent;
    btn.disabled = true; lt.textContent = "받는 중";
    const p = d.up ? edFileURL(d.up) : window.QUIZ_DOC ? window.QUIZ_DOC(d.id) : Promise.resolve(encodeURI(d.src));
    p.then(function (url) {
      const a = document.createElement("a");
      a.href = url; a.download = name; a.rel = "noopener";
      document.body.appendChild(a); a.click(); a.remove();
    }, function (e) { alert("파일을 받지 못했습니다: " + (e && e.message || e)); })
      .then(function () { btn.disabled = false; lt.textContent = label; });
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
      '<span class="l">' + l + tagHTML(BY_ID[id]) + "</span>" + r + (d ? '<span class="d">' + d + "</span>" : "") + "</button>";
  }

  function gradesWithData() { return GRADES.filter(function (g) { return subjectsOfGrade(g).some(function (s) { return hasData(s.id); }); }); }
  function reviewCount(V) { return srsOn() ? srsOf(V).today.length : reviewPool(statsOf(V)).length; }
  function newsCount() {
    const ups = window.QUIZ_UPDATES || [], seen = load("mq_upd_seen", "");
    const lim = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    return ups.filter(function (u) { return u.d > seen && u.d >= lim; }).length;
  }
  function sideHTML(V, active) {
    let h = "";
    gradesWithData().forEach(function (g) {
      const subs = subjectsOfGrade(g).filter(function (s) { return hasData(s.id); });
      const terms = subs.map(function (s) { return s.term; }).filter(function (t, i, a) { return a.indexOf(t) === i; });
      terms.forEach(function (tm) {
        h += '<div class="g">' + esc(g + (tm ? " " + tm : "")) + "</div>" + subs.filter(function (s) { return s.term === tm; }).map(function (s) {
          return '<button type="button" data-subject="' + s.id + '" class="' + (active === s.id ? "on" : "") + '">' + esc(s.name) + tagHTML(s) + "</button>";
        }).join("");
      });
    });
    const nr = reviewCount(V), nn = newsCount();
    const rec = '<button type="button" data-act="history" class="' + (active === "history" ? "on" : "") + '">기록</button>';
    h += "<hr>" +
      '<button type="button" data-act="review" class="' + (active === "review" ? "on" : "") + '">복습 (오답·★)' + (nr ? '<span class="n">' + nr + "</span>" : "") + "</button>" + rec +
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
        return '<option value="' + s.id + '"' + (s.id === active ? " selected" : "") + ">" + esc(s.name) + (s.tag ? " (" + esc(s.tag) + ")" : "") + "</option>";
      }).join("") + "</select></div>" +
      '<div class="mlinks"><button type="button" data-act="review" class="' + (active === "review" ? "on" : "") + '">복습' + (nr ? ' <span class="n">' + nr + "</span>" : "") + "</button>" +
      '<button type="button" data-act="history" class="' + (active === "history" ? "on" : "") + '">기록</button>' +
      '<button type="button" data-act="news" class="' + (active === "news" ? "on" : "") + '">새 소식' + (nn ? ' <span class="n">' + nn + "</span>" : "") + "</button></div>";
  }
  function setShell(V, active, main) {
    setHTML('<div class="shell">' + sideHTML(V, active) + '<div class="main">' + mselHTML(V, active) + main + "</div></div>");
    app.classList.add("wide");
  }
  function setSub(active, main) {
    setShell(viewCtx(), active, main);
    app.classList.add("subpage");
  }

  const openLec = {};
  function docName(d) { return d.kind === "etc" && d.label ? d.label : docKind(d).name + (d.label ? " " + d.label : ""); }
  function docTile(d, full) { return '<button type="button" class="tile" data-act="doc" data-id="' + esc(d.id) + '" title="' + esc(d.title) + ' 받기"><span class="l">' + esc(full ? d.title : docName(d)) + tagHTML(d) + '</span><span class="r no">' + (sizeTxt(d.kb) || "받기") + "</span></button>"; }
  function docLine(d, full) {
    return '<div class="f"><span>' + (full ? esc(d.title) + tagHTML(d) + ' <span class="hint">' + esc(docName(d)) + "</span>" : esc(docName(d)) + tagHTML(d)) + '</span><span class="n">' + (d.pages ? d.pages + "쪽" : "") + "</span>" +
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
    const sid = (g[0] || g.docs[0]).subjectId;
    const cols = colList(sid, "wk"), all = laySort(sid, g.docs.slice().sort(function (a, b) { return docKind(a).order - docKind(b).order; })), docs = all.filter(function (d) { return !colOf(d, cols, true); });
    const lec = all.filter(function (d) { return d.kind === "lecture"; })[0] || null;
    const topics = rowTopics(g);
    const mixed = topics.length > 1;
    const first = g[0];
    const title = lec ? lec.title : first ? (mixed ? topics.join(", ") : topicOf(first.title)) : all[0].title;
    const prof = String((lec && lec.prof) || (first && first.prof) || (all[0] && all[0].prof) || "").split(/\s*·\s*/).filter(Boolean).join(", ");
    const wt = function (q) {
      const rl = roundLabel(q), lab = tileLab(q, topics);
      return tile(V, q.id, lab, exCol(q) ? (!mixed && q.exset && lab === exsetLabel(q) ? exsetMLabel(q) : lab) : mixed || lab !== (rl || "연습 문제") ? lab : rl ? "연습 " + rl : "연습 문제", liveQs(q).length, q.week + " " + q.title);
    };
    const open = !!openLec[g.key];
    const lecCell = docs.length
      ? '<button type="button" class="lec' + (open ? " open" : "") + '" data-act="lec" data-g="' + esc(g.key) + '" aria-expanded="' + open + '">' +
          '<span class="tt">' + esc(title) + '<span class="dlc">자료 ' + docs.length + "</span></span>" +
          '<span class="pf"><span>' + esc(prof) + "</span></span></button>" +
        '<div class="panel"' + (open ? "" : " hidden") + ">" + docs.map(function (d) { return docLine(d); }).join("") + "</div>"
      : '<div class="lec"><span class="tt">' + esc(title) + '</span><span class="pf"><span>' + esc(prof) + "</span></span></div>";
    return '<tr><td class="w">' + (weekNum(g) || "") + '</td><td class="lc">' + lecCell + "</td>" + cols.map(function (c) {
      if (c.id === "rd") return rdCell(lec);
      let zs = laySort(sid, g.filter(function (q) { return colOf(q, cols) === c.id; }).sort(function (a, b) { return exCol(a) && exCol(b) ? (a.exsetOf ? 0 : 1) - (b.exsetOf ? 0 : 1) : 0; }));
      return '<td class="tc"><div class="tiles">' + zs.map(wt).join("") + all.filter(function (d) { return colOf(d, cols, true) === c.id; }).map(function (d) { return docTile(d, true); }).join("") + "</div></td>";
    }).join("") + "</tr>";
  }
  function weekTable(V, groups) {
    const cols = groups.length ? colList((groups[0][0] || groups[0].docs[0]).subjectId, "wk") : [];
    return '<table class="t wk' + (cols.length > 3 ? " many" : "") + '"><thead><tr><th>주 차</th><th>강의</th>' + cols.map(function (c) { return "<th" + (c.id === "rd" ? ' class="rdc"' : "") + ">" + esc(c.name) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      groups.map(function (g) { return weekRow(V, g); }).join("") + "</tbody></table>";
  }
  function rangeName(r) { return String(r.label || "").replace(/고사 범위$/, " 범위"); }
  function weeksSpan(ws) {
    ws = ws.filter(Boolean);
    if (!ws.length) return "";
    const a = Math.min.apply(null, ws), b = Math.max.apply(null, ws);
    return (a === b ? a : a + "~" + b) + "주 차";
  }
  function colLab(q, sec) { return q.lab || (sec === "rng" ? topicOf(q.title) : "") || q.ver || (sec === "exam" && isExam(q) && !q.made ? "기출" : q.title); }
  function colTable(V, sid, sec, head, rows) {
    const num = numSec(sec), auto = function (r, id) { return r.auto && r.auto[id] || ""; }; let no = 0;
    const cols = colList(sid, sec), lec = function (r) { return r.d.filter(function (d) { return d.kind === "lecture"; })[0]; };
    const zs = function (r, id) { return laySort(sid, r.z.filter(function (q) { return colOf(q, cols) === id; })); }, ds = function (r, id) { return r.d.filter(function (d) { return colOf(d, cols, true) === id; }); };
    const C = cols.filter(function (c) { return rows.some(function (r) { return c.id === "rd" ? lec(r) : COL_AUTO.test(c.id) ? auto(r, c.id) : zs(r, c.id).length || ds(r, c.id).length; }); }), name = rows.some(function (r) { return r.label || ds(r, "").length; });
    return '<table class="t wk cols' + (num ? "" : " nn") + (sec === "lb" ? " lbu" : sec === "rng" ? " rng" : "") + (C.length > 3 ? " many" : "") + '"><thead><tr>' + (num ? "<th>번호</th>" : "") + (name ? "<th>" + head + "</th>" : "") + C.map(function (c) { return "<th" + (c.id === "rd" ? ' class="rdc"' : "") + ">" + esc(c.name) + "</th>"; }).join("") + "</tr></thead><tbody>" + rows.map(function (r) {
      const sp = (r.span ? ' <span class="hint">' + r.span + "</span>" : ""), sb = r.sub ? '<span class="pf"><span>' + esc(r.sub) + "</span></span>" : "";
      const k = sid + ":" + sec + ":" + r.key, open = !!openLec[k], dn = ds(r, "");
      return "<tr>" + (num ? '<td class="w">' + (r.all ? "" : ++no) + "</td>" : "") + (name ? '<td class="lc rn">' + (dn.length
        ? '<button type="button" class="lec' + (open ? " open" : "") + '" data-act="lec" data-g="' + esc(k) + '" aria-expanded="' + open + '"><span class="tt">' + esc(r.label) + sp + '<span class="dlc">자료 ' + dn.length + '</span></span>' + sb + '</button><div class="panel"' + (open ? "" : " hidden") + ">" +
          dn.map(function (d) { return docLine(d, true); }).join("") + "</div>"
        : '<div class="lec"><span class="tt">' + esc(r.label) + sp + "</span>" + sb + "</div>") + "</td>" : "") + C.map(function (c) {
          return c.id === "rd" ? rdCell(lec(r)) : '<td class="tc c-' + (c.id === "ex" ? "ex" : COL_AUTO.test(c.id) ? "ph" : "x") + '"><div class="tiles">' + (COL_AUTO.test(c.id) ? auto(r, c.id) : zs(r, c.id).map(function (q) { return tile(V, q.id, colLab(q, sec), "", liveQs(q).length, q.title); }).join("") + ds(r, c.id).map(function (d) { return docTile(d, true); }).join("")) + "</div></td>";
        }).join("") + "</tr>";
    }).join("") + "</tbody></table>";
  }
  function examTable(V, sid, sec) {
    const zs = quizzesOfSubject(sid).filter(function (q) { return secOf(q) === sec; }), ds = laySort(sid, docsOf(sid).filter(function (d) { return secOf(d, true) === sec; })), by = {}, rows = [], N = {}, U = {}, sd = function (k) { if (!by[k]) { by[k] = []; by[k].key = k; rows.push(by[k]); } return by[k]; };
    colList(sid, sec).forEach(function (c) { N[c.id] = c.name; });
    if (sec === "lb") lbUnits(sid, V, N).forEach(function (u) { U[u.key] = u; sd(u.key); });
    if (sec === "kj") zs.sort(function (a, b) { return secRank(sec, a, "") - secRank(sec, b, ""); });
    zs.forEach(function (q) { sd(secKey(q)).push(q); });
    ds.forEach(function (d) { const k = d.at || ""; if (k.charAt(0) === "=") sd(k); });
    rows.forEach(function (g) { g.head = secHead(g, g.key); });
    rows.sort(function (a, b) { return secRank(sec, a.head, a.key, sid) - secRank(sec, b.head, b.key, sid); });
    return docsHTML(ds.filter(function (d) { return !by[d.at]; })) + (rows.length ? colTable(V, sid, sec, sec === "exam" ? "시험" : "단원", rowSort(sid, sec, rows, function (g) { return g.key; }).map(function (g) {
      const n = sec === "kj" && g.head ? photoCount(g.head) : 0, u = U[g.key];
      return u ? { key: g.key, label: secLabel(sid, sec, g.head, g.key), sub: u.sub, all: u.all, z: g, d: ds.filter(function (d) { return d.at === g.key; }), auto: u.auto } : { key: g.key, label: secLabel(sid, sec, g.head, g.key), z: g, d: ds.filter(function (d) { return d.at === g.key; }),
        auto: { ph: n ? '<button type="button" class="tile" data-act="photos" data-id="' + esc(g.head.id) + '" title="' + esc(g.head.title) + ' 사진"><span class="l">' + esc(N.ph) + '</span><span class="r no">' + n + "장</span></button>" : "" } };
    })) : "");
  }
  function docsHTML(l) {
    return l.length ? '<div class="wk docs">' + l.map(function (d) { return '<div class="f"><span>' + esc((d.week ? koWeek(d.week) + " " : "") + d.title) + "</span>" + docLine(d).replace(/^<div class="f">/, ""); }).join("") + "</div>" : "";
  }
  function customHTML(V, sid, sec) {
    const at = function (doc) { return function (x) { return secOf(x, doc) === sec; }; }, zs = quizzesOfSubject(sid).filter(at(false)), ds = laySort(sid, docsOf(sid).filter(at(true))), rows = [], by = {};
    zs.forEach(function (z) { const w = z.week || ""; if (!by[w]) { by[w] = []; rows.push(w); } by[w].push(z); });
    rows.sort(function (a, b) { return (weekNum({ week: a }) || 999) - (weekNum({ week: b }) || 999); });
    const inRow = function (d) { return !!d.week && !!by[d.week]; };
    return docsHTML(ds.filter(function (d) { return !inRow(d); })) + (rows.length ? colTable(V, sid, sec, "이름", rowSort(sid, sec, rows, function (w) { return w; }).map(function (w) { return { key: w, label: koWeek(w), z: by[w], d: ds.filter(function (d) { return inRow(d) && d.week === w; }) }; })) : "");
  }
  function rngMix(sid) {
    const s = SUBJ[sid], rs = s && s.mixRanges || []; if (!s || s.kind === "label") return [];
    return (rs.length ? rs.slice().sort(function (a, b) { return (a.key === "mid") - (b.key === "mid"); }).map(function (r) { return "MIX:" + sid + ":" + r.key; }) : ["MIX:" + sid]).map(function (id) {
      const n = mixCount(id), r = mixRange(id); return n ? { id: id, n: n, label: r ? rangeName(r) : "전체 범위", span: weeksSpan(mixQuizzes(id).map(weekNum)) } : null;
    }).filter(Boolean);
  }
  function subjectHTML(V, subj) {
    const sid = subj.id;
    const label = subj.kind === "label", lq = lectureQuizzes(sid), eq = examQuizzes(sid), dl = docsOf(sid), S = {};
    const groups = [], byKey = {};
    const gkey = function (x) { return x.week + (x.part ? "#" + x.part : ""); };
    const grp = function (x) {
      const k = gkey(x);
      if (!byKey[k]) { byKey[k] = []; byKey[k].key = k; byKey[k].week = x.week; byKey[k].docs = []; groups.push(byKey[k]); }
      return byKey[k];
    };
    lq.concat(eq).forEach(function (qz) { if (secOf(qz) === "wk") grp(qz).push(qz); });
    dl.forEach(function (d) { if (secOf(d, true) === "wk") grp(d).docs.push(d); });
    groups.sort(function (a, b) { return weekNum(a) - weekNum(b); });
    const ranges = subj.mixRanges || [];
    const mid = ranges.filter(function (r) { return r.key === "mid"; })[0];
    const isMid = function (g) { return !!mid && weekNum(g) >= mid.from && weekNum(g) <= mid.to; };
    const numbered = groups, extra = [];
    lq.concat(eq).forEach(function (q) { if (secOf(q) !== "rng") return; const w = q.week || ""; let g = extra.filter(function (x) { return x.week === w; })[0]; if (!g) { g = []; g.week = w; extra.push(g); } g.push(q); });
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
    let html = '<div class="shead"><div><h1>' + esc(subj.name) + tagHTML(subj) + '</h1><div class="gap">' +
        "<span>" + esc(subj.grade + " " + subj.term) + "</span>" +
        (finSpan ? "<span>" + esc(rangeName(fin)) + " " + finSpan + "</span>" : "") +
        (lastTs ? "<span>마지막 풀이 " + fmtDay(lastTs) + "</span>" : "") + "</div></div>" +
      '<div class="stat">' +
        (prac.length ? "<div><b>" + done + " / " + prac.length + "</b>푼 연습 세트</div>" : "") +
        '<div title="세트마다 가장 최근 응시를 문항 수만큼 반영"><b>' + (tot ? Math.round(sc / tot * 100) + "%" : "-") + "</b>정답률</div>" +
        (avgRd !== null ? '<div' + (fin ? ' title="' + esc(rangeName(fin)) + ' 강의록만 셈"' : "") + '><b data-avgrd="' +
          esc(finDocs.map(function (d) { return d.id; }).join(",")) + '">' + avgRd.toFixed(1) + "</b>평균 회독</div>" : "") + "</div></div>";

    S.wk = mainG.length ? weekTable(V, mainG) : "";
    if (midG.length) {
      S.wk += '<details class="fold" id="foldMid"' + (load("mq_fold_mid", false) ? " open" : "") + ">" +
        "<summary><b>" + esc(rangeName(mid)) + '</b><span class="hint">' + weeksSpan(midG.map(weekNum)) + "</span>" +
        (midDocs.length ? '<span class="hint">평균 회독 <b data-avgrd="' + esc(midDocs.map(function (d) { return d.id; }).join(",")) + '">' +
          (midDocs.reduce(function (n, d) { return n + (rdOf(d.id).passes || 0); }, 0) / midDocs.length).toFixed(1) + "</b></span>" : "") +
        "</summary>" + weekTable(V, midG) + "</details>";
    }

    const rows = [], mx = colList(sid, "rng").filter(function (c) { return c.id === "mix"; })[0];
    const rowOf = function (label, span) { let r = rows.filter(function (x) { return x.label === label; })[0]; if (!r) { r = { key: label, label: label, span: span, z: [], d: [], auto: {} }; rows.push(r); } return r; };
    const rowW = function (week) { const w = koWeek(week), r = ranges.filter(function (x) { return w.indexOf(rangeName(x).split(" ")[0]) === 0; })[0]; return rowOf(r ? rangeName(r) : w, ""); };
    if (mx) rngMix(sid).forEach(function (m) { rowOf(m.label, m.span).auto.mix = tile(V, m.id, mx.name, "", Math.min(20, m.n), quizMeta(m.id).title); });
    extra.forEach(function (g) { g.forEach(function (q) { rowW(g.week).z.push(q); }); });
    const rd = laySort(sid, dl.filter(function (d) { return secOf(d, true) === "rng"; }));
    rd.forEach(function (d) { if (d.week) rowW(d.week).d.push(d); });
    S.rng = docsHTML(rd.filter(function (d) { return !d.week; })) + (rows.length ? colTable(V, sid, "rng", "범위", rows) : "");

    if (label) S.lb = examTable(V, sid, "lb");
    S.exam = examTable(V, sid, "exam"); S.kj = examTable(V, sid, "kj"); S.doc = customHTML(V, sid, "doc");
    const secs = secList(sid).map(function (s) { const h = s.own ? customHTML(V, sid, s.id) : S[s.id]; return h ? (s.id === "wk" && !mainG.length ? "" : '<div class="hd"><h2>' + esc(s.name) + "</h2></div>") + h : ""; }).join("");
    if (label) return secs;
    html += secs;
    if (!secs) html += '<p class="empty">아직 문항이 없습니다.</p>';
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
    ensureSelection(); route(routePath(settings.subject || ""));
    page = "home";
    setNav("home");
    const subj = SUBJ[settings.subject];
    const V = viewCtx();
    setShell(V, subj ? subj.id : "", edNoticeHTML() + (subj ? (subj.kind === "label" && window.QuizLabel ? window.QuizLabel.homeHTML(V, subj) + subjectHTML(V, subj) : subjectHTML(V, subj)) : '<p class="empty">아직 과목이 없습니다.</p>'));
    const fm = document.getElementById("foldMid");
    if (fm) fm.addEventListener("toggle", function () { save("mq_fold_mid", fm.open); });
  }

  function renderNews() {
    route("news"); page = "news";
    setNav("");
    const ups = window.QUIZ_UPDATES || [];
    if (ups.length) save("mq_upd_seen", ups[0].d);
    const V = viewCtx();
    setShell(V, "news", "<h1>새 소식</h1>" + (ups.length ? ups.map(function (u) {
      return '<div class="news-day"><h2>' + esc(updDay(u.d)) + "</h2><ul>" + u.items.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul></div>";
    }).join("") : '<p class="empty">새 소식이 없습니다.</p>'));
  }

  const PAPER_MAX = 40, PAPER_QS = 3000;
  function paperTrim() {
    let n = 0, q = 0;
    Object.keys(marks.paper).sort(function (a, b) { return marks.paper[b].t - marks.paper[a].t; }).forEach(function (k) {
      n++; q += (marks.paper[k].k || []).length;
      if (n > 1 && (n > PAPER_MAX || q > PAPER_QS)) delete marks.paper[k];
    });
  }
  function paperSave(p) {
    marks.paper[p.code + "|" + p.id] = { t: Date.now(), id: p.id, ti: p.ti, k: p.k };
    paperTrim();
    save(KEY.marks, marks); Sync.progressDirty();
  }
  function paperOf(code, id) { return marks.paper[code + "|" + id] || null; }
  function papersOf(code) {
    return Object.keys(marks.paper).filter(function (k) { return k.split("|")[0] === code; }).map(function (k) { return marks.paper[k]; })
      .sort(function (a, b) { return b.t - a.t; });
  }

  function photoList(keys) {
    const out = [];
    keys.forEach(function (k, i) {
      const r = figIn(qByKey(k), k, keys, true);
      if (!r || !r.q.figs) return;
      r.q.figs.forEach(function (src, fi) { out.push({ src: src, cap: r.q.caps[fi], n: +r.q.caps[fi].match(/\d+/)[0], q: i + 1 }); });
    });
    return out;
  }
  function photoCount(qz) { return liveQs(qz).reduce(function (n, q) { return n + (q.figs ? q.figs.length : 0); }, 0); }

  let ph = null;
  function unitKeys(id) { return liveIdx(BY_ID[id]).map(function (i) { return id + "#" + i; }); }
  function openPhotos(id) {
    const qz = BY_ID[id];
    if (!qz) return renderHome();
    ph = { unit: id, sid: qz.subjectId, title: qz.title, keys: unitKeys(id), code: "", note: "" };
    renderPhotos(); window.scrollTo({ top: 0 });
  }
  function openPhotoSet(sid, title, keys) {
    ph = { unit: "", sid: sid, title: title, keys: keys, code: "", note: "" };
    renderPhotos(); window.scrollTo({ top: 0 });
  }
  function photoPaper(p, code) {
    const qz = BY_ID[p.id], k = p.k.filter(function (x) { return qByKey(x); });
    ph = { unit: qz ? p.id : "", sid: qz ? qz.subjectId : k.length ? qByKey(k[0]).quiz.subjectId : ph.sid, title: qz ? qz.title : p.ti, keys: p.k, code: code, note: "" };
  }
  function photoCode(v) {
    const code = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, ""), unit = ph.unit;
    ph.note = "";
    if (!code) { if (unit) { ph.keys = unitKeys(unit); ph.code = ""; } return renderPhotos(); }
    if (code.length !== 4) { ph.note = "판 번호는 네 글자입니다. 문제지 오른쪽 아래에 적혀 있습니다."; ph.typed = code; return renderPhotos(); }
    const own = unit && paperOf(code, unit), any = own || papersOf(code)[0];
    if (any) {
      photoPaper(any, code);
      if (unit && !own) ph.note = "이 판 번호로 인쇄한 '" + any.ti + "' 문제지의 사진입니다.";
    } else if (unit && window.QuizPrint) {
      ph.keys = window.QuizPrint.unitKeys(unit, code); ph.code = code;
      ph.note = "이 계정의 인쇄 기록에 없는 판 번호입니다. 다른 계정에서 이 단원을 섞어 인쇄한 문제지라면 아래 차례가 맞습니다. 번호를 잘못 넣지 않았는지, 문제지의 첫 사진과 같은지 확인해 주세요. 복습 세트는 인쇄한 계정에서만 열립니다.";
    } else {
      ph.note = "이 계정의 인쇄 기록에 없는 판 번호입니다. 복습 세트는 인쇄한 계정에서만 열 수 있고, 최근에 인쇄한 " + PAPER_MAX + "장까지 남습니다."; ph.typed = code;
    }
    renderPhotos();
  }
  function renderPhotos() {
    route(routePath("photos", ph.unit || "set") + (ph.code ? "/" + ph.code : "")); page = "photos";
    setNav("");
    const L = ph.list = photoList(ph.keys), nums = L.filter(function (x, i) { return !i || L[i - 1].n !== x.n; });
    const val = ph.typed || ph.code; ph.typed = "";
    setSub(ph.sid, '<div class="crumb"><span>' + esc(SUBJ[ph.sid] ? SUBJ[ph.sid].name : "") + "</span><span>사진 " + L.length + "장</span>" + (ph.code ? "<span>판 " + esc(ph.code) + "</span>" : "") + "</div>" +
      '<h1 class="ov-t">' + esc(ph.title) + " 사진</h1>" +
      '<form class="ph-code" id="phCode"><label for="phIn">판 번호</label><input id="phIn" type="text" maxlength="4" spellcheck="false" autocomplete="off" autocapitalize="characters" value="' + esc(val) + '">' +
        '<button class="btn sm">보기</button>' + (ph.code && ph.unit ? '<button type="button" class="btn sm" data-act="phorig">원래 순서</button>' : "") +
        '<span class="hint">문제를 섞은 문제지나 복습 세트는 오른쪽 아래의 판 번호를 넣습니다.</span></form>' +
      (ph.note ? '<p class="ph-note" role="status">' + esc(ph.note) + "</p>" : "") +
      (L.length ? '<div class="ph-nums" aria-label="사진 번호">' + nums.map(function (x) {
          return '<button type="button" data-act="phgo" data-i="' + L.indexOf(x) + '" aria-label="사진 ' + x.n + '">' + x.n + "</button>";
        }).join("") + "</div>" +
        '<div class="ph-grid">' + L.map(function (x, i) {
          return '<button type="button" class="ph-c" id="ph-' + i + '" data-act="phopen" data-i="' + i + '"><span class="ph-i"><img data-lazy="' + esc(x.src) + '" alt="' + esc(x.cap) + '"></span>' +
            '<span class="ph-t"><b>' + esc(x.cap) + "</b><span>문제 " + x.q + "번</span></span></button>";
        }).join("") + "</div>"
        : '<p class="empty">사진이 있는 문항이 없습니다.</p>') +
      '<div class="ov-acts"><button class="btn" data-act="home">목록으로</button></div>');
    const put = function (im) { const p = im.dataset.lazy; if (!p) return; delete im.dataset.lazy; imgURL(p).then(function (u) { im.src = u; }, function () { im.alt = "이미지를 불러오지 못했습니다"; }); };
    const ims = Array.prototype.slice.call(app.querySelectorAll("img[data-lazy]"));
    if (window.IntersectionObserver) {
      const io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); put(e.target); } }); }, { rootMargin: "800px 0px" });
      ims.forEach(function (im) { io.observe(im); });
    } else ims.forEach(put);
    document.getElementById("phCode").addEventListener("submit", function (e) { e.preventDefault(); photoCode(document.getElementById("phIn").value); });
  }

  let lbAt = -1;
  function lbNav() {
    let nav = document.getElementById("lbNav");
    if (!nav) {
      nav = document.createElement("div"); nav.id = "lbNav"; nav.className = "lb-nav";
      nav.innerHTML = '<button type="button" data-d="-1">이전</button><form><label>사진 <input type="text" inputmode="numeric" maxlength="3" autocomplete="off" aria-label="사진 번호로 가기"></label><button>가기</button></form><button type="button" data-d="1">다음</button>';
      document.querySelector("#lightbox .lb-inner").appendChild(nav);
      nav.addEventListener("click", function (e) { const b = e.target.closest("[data-d]"); if (b) lbGo(lbAt + +b.dataset.d); });
      nav.querySelector("form").addEventListener("submit", function (e) {
        e.preventDefault();
        const inp = nav.querySelector("input"), i = ph.list.findIndex(function (x) { return x.n === +inp.value; });
        if (i >= 0) { inp.blur(); lbGo(i); } else inp.select();
      });
      let x0 = null, y0 = 0;
      const box = document.getElementById("lightbox");
      box.addEventListener("touchstart", function (e) { x0 = lbAt >= 0 && e.touches.length === 1 && !(window.visualViewport && visualViewport.scale > 1.05) ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
      box.addEventListener("touchend", function (e) {
        if (x0 === null) return;
        const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) lbGo(lbAt + (dx < 0 ? 1 : -1));
      }, { passive: true });
    }
    return nav;
  }
  function lbGo(i) {
    if (!ph || !ph.list[i]) return;
    const x = ph.list[i], nav = lbNav();
    openLightbox(x.src, x.cap + "  (문제 " + x.q + "번)");
    lbAt = i; nav.hidden = false;
    const im = document.getElementById("lbImg");
    im.onload = function () { im.style.width = lbAt < 0 ? "" : Math.round(Math.min(im.naturalWidth * 1.8, window.innerWidth * 0.94, window.innerHeight * 0.78 * im.naturalWidth / im.naturalHeight)) + "px"; };
    nav.querySelector("[data-d='-1']").disabled = i === 0;
    nav.querySelector("[data-d='1']").disabled = i === ph.list.length - 1;
    nav.querySelector("input").value = x.n;
    if (ph.list[i + 1]) imgURL(ph.list[i + 1].src).then(function (u) { new Image().src = u; }, function () {});
  }
  function photoClick(act, b) {
    if (act === "photos") return openPhotos(b.dataset.id);
    if (act === "phset") return openPhotoSet(rbKeys.sid, (SUBJ[rbKeys.sid] ? SUBJ[rbKeys.sid].name + " " : "") + "복습 세트", rbKeys.keys);
    if (act === "phorig") return photoCode("");
    if (act === "phopen") return lbGo(+b.dataset.i);
    if (act === "phgo") {
      const el = document.getElementById("ph-" + b.dataset.i);
      el.scrollIntoView({ behavior: "smooth", block: "start" }); el.focus({ preventScroll: true });
    }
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
    if (isLbl(quizId)) return window.QuizLabel ? window.QuizLabel.overview(quizId) : renderHome();
    const mix = isMix(quizId);
    if (!mix && !BY_ID[quizId]) return renderHome();
    route(routePath("set", quizId)); page = "";
    setNav("");
    const qz = BY_ID[quizId], meta = quizMeta(quizId), subj = SUBJ[subjectOf(quizId)] || { name: "" };
    const exam = !mix && isExam(qz);
    let qs = [];
    if (mix) mixQuizzes(quizId).forEach(function (z) { qs = qs.concat(liveQs(z)); }); else qs = liveQs(qz);
    const n = mix ? Math.min(20, qs.length) : qs.length;
    const V = viewCtx();
    const fa = V.att[quizId] || [];
    const ex = V.sess[quizId] || null;
    const last = mix ? null : lastAttempt(quizId);
    const wrongKs = last ? last.items.filter(function (i) { return !i.correct && qByKey(i.key) && !isOff(i.key); }).map(function (i) { return i.key; }) : [];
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
      '<h1 class="ov-t">' + esc(mix ? meta.title : qz.title) + tagHTML(qz) + "</h1>" +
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
        '<button class="btn" data-act="print" data-id="' + esc(quizId) + '">인쇄</button>' + "<span></span>" +
        (starKs.length ? '<button class="btn" data-act="ovrun" data-mode="star">★ ' + starKs.length + "문제</button>" : "") +
        (wrongKs.length ? '<button class="btn" data-act="ovrun" data-mode="wrong">틀린 ' + wrongKs.length + "문제</button>" : "") +
        (ex ? '<button class="btn" data-act="discard" data-id="' + ex.id + '" data-ov="' + esc(quizId) + '">버리기</button><button class="btn" data-act="begin">새로 시작</button><button class="btn primary" data-act="continue" data-id="' + ex.id + '">이어 풀기 ' + Object.keys(ex.answers).length + " / " + ex.keys.length + "</button>"
          : '<button class="btn primary wide-btn" data-act="begin">' + (mix ? "시작" : "전체 시작") + "</button>") +
      "</div>";
    setSub(subjectOf(quizId), html);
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
    route("quiz/" + session.id);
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

    if (exam) html += examStemHTML(r, esc(String(r.quiz.kj ? num : r.q.label || r.q.n)));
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
    const keys = att.items.map(function (it) { return it.key; });
    return '<div class="stack">' + att.items.map(function (it, i) {
      const r = qv(it.key, { keys: keys, quizId: att.quizId, variants: it.variant ? { [it.key]: it.variant } : null });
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
  function askNote() {
    if (!srsOn()) return "";
    const n = srsOf(viewCtx()).ask.length;
    return n ? '<div class="rv-resume"><span>14일 뒤에도 맞힌 문항이 ' + n + '개 있습니다. 졸업할지 정해 주세요.</span><span class="sp"></span><button class="btn sm" data-act="rvtab" data-v="today">정하기</button></div>' : "";
  }
  function renderResult(attemptId) {
    page = "";
    setNav("");
    const h = history();
    const att = h.filter(function (a) { return a.id === attemptId; })[0];
    if (!att) return renderHome();
    route("result/" + att.id);
    if (isLbl(att.quizId)) return window.QuizLabel ? window.QuizLabel.result(att) : renderHome();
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
    setSub(isRev(att.quizId) ? "review" : subjectOf(att.quizId),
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
      askNote() +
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
    try { localStorage.setItem("mq_theme", t);  } catch (e) {  }
  }

  const GF = "https://fonts.googleapis.com/css2?family=";
  const FONTS = [
    { id: "pretendard", name: "Pretendard", css: '"Pretendard Variable",Pretendard,-apple-system,"Segoe UI","Apple SD Gothic Neo","Malgun Gothic",sans-serif', url: "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" },
    { id: "plex", name: "IBM Plex Sans KR", css: '"IBM Plex Sans KR",-apple-system,"Segoe UI","Apple SD Gothic Neo","Malgun Gothic",sans-serif', url: GF + "IBM+Plex+Sans+KR:wght@400;500;700&display=swap" },
    { id: "noto", name: "Noto Sans", css: '"Noto Sans","Noto Sans KR",-apple-system,"Segoe UI",sans-serif', url: GF + "Noto+Sans:wght@400;500;700&family=Noto+Sans+KR:wght@400;500;700&display=swap" },
    { id: "malgun", name: "맑은 고딕", css: '"Malgun Gothic","맑은 고딕","Apple SD Gothic Neo",-apple-system,sans-serif' },
    { id: "system", name: "시스템 기본", css: '-apple-system,BlinkMacSystemFont,"Segoe UI","Apple SD Gothic Neo","Malgun Gothic",sans-serif' },
    { id: "nanum", name: "나눔고딕", css: '"Nanum Gothic",NanumGothic,sans-serif', url: GF + "Nanum+Gothic:wght@400;700&display=swap" },
    { id: "gothica1", name: "Gothic A1", css: '"Gothic A1",sans-serif', url: GF + "Gothic+A1:wght@400;500;700&display=swap" },
    { id: "notokr", name: "Noto Sans KR", css: '"Noto Sans KR",sans-serif', url: GF + "Noto+Sans+KR:wght@400;500;700&display=swap" }
  ];
  const FONT_DEF = { ui: "pretendard", q: "pretendard" };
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
  if ((fontSaved && fontSaved.user) || !(load("mq_site", null) || {}).ui) applyFonts();
  setupSettings();
  setupMenu();

  function addAdminNav() {
    if (!window.QuizAuth || !window.QuizAuth.isAdmin() || document.getElementById("navAdmin")) return;
    const b = document.createElement("button");
    b.type = "button"; b.id = "navAdmin"; b.className = "navbtn hide-m"; b.textContent = "관리";
    b.onclick = function () { renderAdmin("home"); };
    const nav = document.querySelector(".topnav"), h = document.getElementById("navSettings");
    nav.insertBefore(b, h || null);
  }
  function fmtTs(v) { return v ? fmtDate(new Date(v).getTime()) : ""; }
  async function renderAdmin(tab, force) {
    const QA = window.QuizAuth;
    if (!QA || !QA.isAdmin()) return renderHome();
    tab = tab || "home";
    if (edDirty && !force && !confirm("저장하지 않은 내용을 버리고 옮길까요?")) { const s = document.getElementById("admSel"); if (s) s.value = (document.querySelector(".adm .side .on") || {}).dataset.tab; return; }
    route("admin/" + tab + (tab === "sets" ? "/" + edSid() : ""));
    const y = window.scrollY, same = force && document.querySelector('.adm .side .on[data-tab="' + tab + '"]');
    const body = admShell(tab, tab === "sets" ? { title: "", html: edSubjSel("sid", edSid()) } : { title: admName(tab) }, '<p class="empty">불러오는 중</p>');
    if (ED_TABS[tab]) { ED_TABS[tab](body); window.scrollTo(0, same ? y : 0); return; }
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
          out += '<div class="adm-auto"><label class="sw"><input type="checkbox" data-auto="' + p + '"' + (auto ? " checked" : "") + (auto === null ? " disabled" : "") + "><i></i>새 가입자 자동 승인</label>" +
            '<span class="hint">' + (auto === null ? "설정을 불러오지 못했습니다." : auto ? "가입하면 바로 문항을 볼 수 있습니다." : "가입한 사람은 관리자가 승인해야 문항을 볼 수 있습니다.") + "</span></div>";
          const us = await QA.admin.listUsers(p);
          const rank = function (u) { return u.withdrawn ? 2 : u.approved ? 1 : 0; };
          us.sort(function (a, b) { return rank(a) - rank(b); });
          admCnt.users = us.filter(function (u) { return rank(u) === 0; }).length;
          out += '<div class="find"><input data-find placeholder="아이디나 이름"><span class="cnt">승인됨 ' + us.filter(function (u) { return rank(u) === 1; }).length + "명, 대기 " + admCnt.users + '명</span></div><div class="table-wrap"><table class="t"><thead><tr><th>아이디</th><th>이름</th><th>가입</th><th>상태</th><th></th></tr></thead><tbody>' +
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
          const rs = await QA.admin.listRequests(p); admCnt.requests = rs.length;
          out += rs.length ? '<div class="table-wrap"><table class="t"><thead><tr><th>받은 날</th><th>아이디</th><th>이름</th><th>연락받을 곳</th><th></th></tr></thead><tbody>' +
            rs.map(function (r) {
              return '<tr data-req="' + esc(r.id) + '"><td>' + esc(fmtTs(r.at)) + "</td><td>" + (r.kind === "id" ? '<span class="muted">(아이디 찾기)</span>' : esc(r.loginId || "")) + "</td>" +
                "<td>" + esc(r.name) + "</td><td>" + esc(r.contact) + "</td><td class=\"acts\">" +
                (r.kind === "pw" ? '<button class="btn sm primary" type="button" data-code="' + p + '" data-id="' + esc(r.id) + '">코드 만들기</button>'
                  : '<button class="btn sm" type="button" data-findid="' + p + '" data-name="' + esc(r.name) + '">아이디 보기</button>') +
                '<button class="btn sm" type="button" data-close="' + p + '" data-id="' + esc(r.id) + '">닫기</button></td></tr>';
            }).join("") + "</tbody></table></div>" : '<p class="empty">받은 요청이 없습니다. 로그인 화면의 아이디 찾기와 비밀번호 찾기에서 보낸 요청이 여기에 모입니다.</p>';
        } else {
          const ls = await QA.admin.listPrintLogs(p);
          out += ls.length ? '<div class="table-wrap"><table class="t"><thead><tr><th>시각</th><th>아이디</th><th>이름</th><th>문서</th><th>방식</th><th>판</th></tr></thead><tbody>' +
            ls.map(function (l) {
              return "<tr><td>" + esc(fmtTs(l.at)) + "</td><td>" + esc(l.loginId) + "</td><td>" + esc(l.name) + "</td><td>" + esc(l.title || l.quizId) + " " + (l.kind === "key" ? "해설지" : "문제지") + "</td>" +
                "<td>" + (l.fmt === "docx" ? "Word 파일" : l.fmt === "pdf" ? "PDF" : "인쇄") + "</td><td>" + esc(l.code || "") + "</td></tr>";
            }).join("") + "</tbody></table></div>" : '<p class="empty">인쇄 기록이 없습니다.</p>';
        }
      } catch (e) { out += tab === "requests" && /PGRST20[25]|schema cache/.test((e && e.code || "") + " " + (e && e.message || "")) ? '<div class="notice">찾기 요청을 받을 자리가 서버에 아직 없습니다. 지금은 로그인 화면에서 아이디 찾기와 비밀번호 찾기를 보내도 여기에 오지 않습니다. 퀴즈 폴더의 _tools/auth/account_help.sql을 Supabase SQL Editor에 붙여 넣고 Run을 누르면 켜집니다.</div>' : '<p class="hint">불러오지 못했습니다: ' + esc(e && e.message || e) + "</p>"; }
    }
    if (!body.isConnected) return;
    body.innerHTML = out;
    document.querySelectorAll("[data-cnt]").forEach(function (e) { e.textContent = admCnt[e.dataset.cnt] || ""; });
    body.querySelectorAll("[data-find]").forEach(function (i) {
      i.oninput = function () { const w = i.value.trim().toLowerCase(); i.parentElement.nextElementSibling.querySelectorAll("tbody tr").forEach(function (r) { r.hidden = !!w && (r.cells[0].textContent + " " + r.cells[1].textContent).toLowerCase().indexOf(w) < 0; }); };
    });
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

  const ED = { rows: {}, err: "", missing: false, subj: {}, quiz: {}, q0: {}, docs: null, news: null, map: {}, state: {} };
  function edKeyNorm(s) { return String(s == null ? "" : s).replace(SRC_TAG, "").replace(/\s+/g, ""); }
  const ED_VIS = [["all", "모두에게 공개"], ["me", "나에게만 보이기"], ["none", "모두에게 숨기기"]];
  function edVisDef(id) { return id.indexOf("subj:") === 0 && window.QUIZ_VIS && !window.QUIZ_VIS.open(id.slice(5)) ? "me" : "all"; }
  function edVis(id) { const d = edData(id) || {}; return d.vis || (d.hide ? "none" : edVisDef(id)); }
  function edVisPut(id, o, v) {
    delete o.hide; delete o.vis; delete o.k;
    const lock = id.indexOf("subj:") === 0 && window.QUIZ_VIS && window.QUIZ_VIS.key(id.slice(5));
    if (lock || v !== edVisDef(id)) o.vis = v;
    if (lock && v === "all") o.k = lock;
    return o;
  }
  function edSame(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function edData(id) { return ED.rows[id] ? ED.rows[id].data : null; }
  function edSim(a, b) {
    const set = function (s) { const r = {}; for (let i = 0; i < s.length - 1; i++) r[s.substr(i, 2)] = 1; return r; };
    const A = set(edKeyNorm(a)), B = set(edKeyNorm(b)), ka = Object.keys(A), nb = Object.keys(B).length;
    if (!ka.length || !nb) return 0;
    return 2 * ka.filter(function (k) { return B[k]; }).length / (ka.length + nb);
  }
  function edFind(qs, idx, was) {
    if (!was) return qs[idx] ? idx : -1;
    const same = function (q) { return q && edKeyNorm(q.q) === edKeyNorm(was.q) && edSame(q.o, was.o); };
    if (same(qs[idx])) return idx;
    const j = qs.findIndex(same);
    if (j >= 0) return j;
    if (qs[idx] && (edSame(qs[idx].o, was.o) && was.o.length ? edSim(qs[idx].q, was.q) > 0.3 : edSim(qs[idx].q, was.q) > 0.6)) return idx;
    return -1;
  }
  const ED_SECS = [["wk", "주 차별"], ["doc", "자료"], ["rng", "범위 종합"], ["exam", "기출 시험"], ["kj", "기초의학종합평가"]];
  function layOf(sid) { return edData("quiz:" + sid + "-LAY") || {}; }
  function secBase(sid) { return (ED.subj[sid] || {}).kind === "label" ? [["lb", "단원별"]].concat(ED_SECS) : ED_SECS; }
  function fixSec(s) { return s === "exam" || s === "kj" || s === "lb"; }
  function numSec(s) { return s === "kj" || s === "lb"; }
  function lbUnits(sid, V, names) { return (ED.subj[sid] || {}).kind === "label" && window.QuizLabel ? window.QuizLabel.units(sid, V, names) : []; }
  function secList(sid) {
    const B = secBase(sid), l = (layOf(sid).cats || []).map(function (c) { const b = B.filter(function (x) { return x[0] === c.id; })[0]; return { id: c.id, name: c.n || (b ? b[1] : "분류"), own: !b }; });
    B.forEach(function (b, i) { if (!l.some(function (c) { return c.id === b[0]; })) l.splice(b[0] === "lb" ? 0 : l.length, 0, { id: b[0], name: b[1], own: false }); });
    return l;
  }
  function secOf(x, doc) {
    const s = x.sec, w = weekNum(x);
    if (s && (s === "wk" ? w : secBase(x.subjectId).some(function (b) { return b[0] === s; }) || (layOf(x.subjectId).cats || []).some(function (c) { return c.id === s; }))) return s;
    return doc ? (w ? "wk" : "doc") : x.kj ? "kj" : isExam(x) ? "exam" : w ? "wk" : "rng";
  }
  function secKey(z) { return z.at || z.base || z.id; }
  function secHead(l, k) { return l.filter(function (z) { return z.id === k; })[0] || l.filter(function (z) { return !z.at; })[0] || l[0]; }
  function secLabel(sid, sec, z, k) {
    const n = (layOf(sid).names || {})[sec + ":" + k]; if (n) return n;
    return secName0(sid, sec, z, k);
  }
  function secName0(sid, sec, z, k) {
    const u = sec === "lb" && lbUnits(sid).filter(function (x) { return x.key === k; })[0]; if (u) return u.title;
    return k.charAt(0) === "=" ? k.slice(1) : sec === "kj" && z.unit || String(z.title).replace(/ \(Claude 보완\)$/, "");
  }
  function secRank(sec, z, k, sid) {
    const own = k.charAt(0) === "=";
    if (sec === "lb") { const u = lbUnits(sid), i = u.findIndex(function (x) { return x.key === k; }); return i < 0 ? 1e5 : u[i].all ? 1e6 : i; }
    return sec === "kj" ? (own || z.ord === undefined ? 1e6 : z.ord) : -examRank(own ? { title: k.slice(1) } : z);
  }
  function rowSort(sid, sec, rows, key) {
    const o = (layOf(sid).rows || {})[sec]; if (!o) return rows;
    const n = function (r) { const i = o.indexOf(key(r)); return i < 0 ? 1e6 : i; };
    return rows.map(function (r, i) { return [r, i]; }).sort(function (a, b) { return n(a[0]) - n(b[0]) || a[1] - b[1]; }).map(function (x) { return x[0]; });
  }
  function laySort(sid, l) {
    const o = layOf(sid).ord; if (!o) return l;
    const n = function (x) { return o[x.id] === undefined ? 1e6 : o[x.id]; };
    return l.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return n(a[0]) - n(b[0]) || a[1] - b[1]; }).map(function (x) { return x[0]; });
  }
  function exCol(z) { return z.col === "ex" || z.col !== "pr" && (!!z.exset || isExam(z)); }
  const ED_COLS = { rd: "회독", learn: "학습", ind: "indication", loc: "위치 찾기", dd: "땡시", mix: "랜덤 20문제", pr: "연습 문제", ex: "기출", ph: "사진" }, COL_AUTO = /^(rd|ph|mix|learn|ind|loc|dd)$/;
  const COL_SEC = { kj: "rd pr ex ph", lb: "rd learn ind loc dd pr ex", rng: "rd mix pr ex" };
  function colBase(sec) { return (COL_SEC[sec] || "rd pr ex").split(" ").map(function (id) { return { id: id, name: ED_COLS[id], own: false }; }); }
  function colList(sid, sec) {
    const b = colBase(sec), c = (layOf(sid).cols || {})[sec]; if (!c) return b;
    return c.map(function (x) { const y = b.filter(function (z) { return z.id === x.id; })[0]; return y || x.id.charAt(0) === "x" ? { id: x.id, name: x.n || (y ? y.name : "칸"), own: !y } : null; }).filter(Boolean);
  }
  function tagHTML(x) { return x && x.tag ? ' <span class="beta">' + esc(x.tag) + "</span>" : ""; }
  function subjTag0(s) { return s.beta ? "베타" : s.tag || ""; }
  function colPut(cols) { return cols.filter(function (c) { return !COL_AUTO.test(c.id); }); }
  function colOf(x, cols, doc) {
    const l = colPut(cols), has = function (id) { return l.some(function (c) { return c.id === id; }); };
    if (doc) return x.col && has(x.col) ? x.col : "";
    const d = exCol(x) ? "ex" : "pr"; return has(x.col) ? x.col : has(d) ? d : l.length ? l[0].id : d;
  }
  function rowTopics(l) {
    const own = function (z) { return z.made || z.title !== (ED.meta0[z.id] || z).title; }, b = l.filter(function (z) { return !own(z); });
    return (b.length ? b : l).map(function (z) { return topicOf(z.title); }).filter(function (t, i, a) { return a.indexOf(t) === i; });
  }
  function tileLab(z, topics) {
    if (z.lab) return z.lab;
    const t = topicOf(z.title);
    if (topics.indexOf(t) < 0) return z.title;
    return topics.length > 1 ? t : z.exset ? exsetLabel(z) : isExam(z) ? z.ver || "기출" : roundLabel(z) || "연습 문제";
  }

  function edMore(qid) { return (edData("new:" + qid) || {}).more || []; }
  function edOrigQs(qz) { return ED.q0[qz.id] || (ED.q0[qz.id] = qz.questions.slice()); }

  function edApplyQs(only) {
    const by = {};
    Object.keys(ED.rows).forEach(function (id) {
      const m = id.match(/^q:(.+)#(\d+)$/);
      if (m) (by[m[1]] = by[m[1]] || []).push({ id: id, idx: +m[2], d: ED.rows[id].data });
    });
    Object.keys(ED.quiz).forEach(function (qid) {
      if (only && only.indexOf(qid) < 0) return;
      const qz = ED.quiz[qid], list = by[qid];
      if (qz.made || (!list && !ED.q0[qid] && !edMore(qid).length)) return;
      const src = edOrigQs(qz), more = edMore(qid);
      qz.questions = src.concat(more); qz.off = null;
      more.forEach(function (q, k) { if (q.del) { qz.off = qz.off || {}; qz.off[src.length + k] = 1; } });
      (list || []).forEach(function (r) {
        const j = edFind(src, r.idx, r.d.was);
        ED.state[r.id] = { at: j, changed: j >= 0 && Object.keys(r.d.set || {}).some(function (f) { return r.d.was && f in r.d.was && !edSame(src[j][f], r.d.was[f]); }) };
        if (j < 0) return;
        qz.questions[j] = Object.assign({}, src[j], r.d.set || {});
        Object.keys(r.d.set || {}).forEach(function (f) { if (r.d.set[f] === null) delete qz.questions[j][f]; });
        if (r.d.off) { qz.off = qz.off || {}; qz.off[j] = 1; }
      });
    });
    Object.keys(by).forEach(function (qid) { if (!ED.quiz[qid]) by[qid].forEach(function (r) { ED.state[r.id] = { at: -1 }; }); });
  }
  function liveIdx(qz) { const r = range(qz.questions.length); return qz.off ? r.filter(function (i) { return !qz.off[i]; }) : r; }
  function liveQs(qz) { return qz.off ? liveIdx(qz).map(function (i) { return qz.questions[i]; }) : qz.questions; }
  function isOff(key) { const r = qByKey(key); return !!(r && r.quiz && r.quiz.off && r.quiz.off[r.idx]); }

  function edPick(o, d, keys) { keys.forEach(function (k) { if (d && d[k] !== undefined && d[k] !== null && d[k] !== "") o[k] = d[k]; }); }
  function edUndash(o) { ["week", "part", "sec", "at", "prof", "label", "note", "col", "tag"].forEach(function (k) { if (o[k] === "-") o[k] = ""; }); }
  const ED_META = ["title", "week", "prof", "note", "part", "sec", "at", "lab", "col", "tag"];
  function edNewQuiz(id, d) {
    const s = ED.subj[d.subjectId];
    if (!s) return null;
    let off = null; (d.questions || []).forEach(function (q, k) { if (q.del) { off = off || {}; off[k] = 1; } });
    return { off: off, part: d.part, sec: d.sec, at: d.at, col: d.col, id: id, grade: s.grade, term: s.term, subject: s.name, subjectId: s.id, lec: id.slice(s.id.length + 1), week: d.week || "직접 만든 세트", title: d.title || "새 세트",
      prof: d.prof || "", note: d.note || "", file: "", noImg: true, made: true, questions: d.questions || [] };
  }
  function edMeta(z) { const o = {}; ED_META.forEach(function (k) { o[k] = z[k]; }); return o; }
  function edApplyAll() {
    ED.subj0 = ED.subj0.filter(function (s) { return !s.made || ED.rows["subj:" + s.id]; });
    Object.keys(ED.subj).forEach(function (id) { if (!ED.subj0.some(function (s) { return s.id === id; })) delete ED.subj[id]; });
    Object.keys(ED.rows).forEach(function (rid) {
      const d = ED.rows[rid].data, id = rid.slice(5); if (rid.indexOf("subj:") || !d.made || ED.subj[id]) return;
      ED.subj0.push({ id: id, grade: d.grade, term: d.term || "", name: d.name || "새 과목", made: true }); ED.subj[id] = { id: id };
    });
    SUBJECTS = ED.subj0.map(function (s) {
      const d = edData("subj:" + s.id) || {}, o = ED.subj[s.id];
      Object.keys(o).forEach(function (k) { if (!(k in s)) delete o[k]; });
      Object.assign(o, s); edPick(o, d, ["name", "grade", "term"]); o.tag = d.tag === undefined ? subjTag0(s) : d.tag === "-" ? "" : d.tag; if (d.mid !== undefined) o.mixRanges = d.mid ? [{ key: "mid", label: "중간고사 범위", from: 1, to: d.mid }, { key: "final", label: "기말고사 범위", from: d.mid + 1, to: 99 }] : [];
      o.vis = edVis("subj:" + s.id); o.hidden = o.vis === "none";
      return o;
    }).filter(function (s) { return !s.hidden; });
    Object.keys(SUBJ).forEach(function (k) { delete SUBJ[k]; });
    SUBJECTS.forEach(function (s) { SUBJ[s.id] = s; });
    Object.keys(ED.quiz).forEach(function (id) { if (ED.quiz[id].made && !ED.rows["new:" + id]) delete ED.quiz[id]; });
    Object.keys(ED.rows).forEach(function (rid) {
      if (rid.indexOf("new:") !== 0) return;
      const id = rid.slice(4), z = edNewQuiz(id, ED.rows[rid].data);
      if (z) { ED.quiz[id] = ED.quiz[id] ? Object.assign(ED.quiz[id], z) : z; ED.meta0[id] = edMeta(z); }
    });
    Object.keys(BY_ID).forEach(function (k) { delete BY_ID[k]; });
    BANK = Object.keys(ED.quiz).map(function (id) {
      const qz = ED.quiz[id], d = edData("quiz:" + id) || {};
      Object.assign(qz, ED.meta0[id]); edPick(qz, d, ED_META); edUndash(qz); qz.del = d.del || 0;
      if (SUBJ[qz.subjectId]) qz.subject = SUBJ[qz.subjectId].name;
      qz.vis = edVis("quiz:" + id); qz.hidden = qz.vis === "none";
      return qz;
    }).filter(function (qz) { return !qz.hidden && SUBJ[qz.subjectId] && liveIdx(qz).length; });
    BANK.forEach(function (qz) {
      BY_ID[qz.id] = qz;
      (qz.docs || []).forEach(function (d) { DOCS[qz.subjectId + "-" + d.lec] = { week: qz.week, title: d.title, label: qz.week + " " + d.title.split(" (")[0] }; });
    });
    exSrcIdx = null;
    window.QUIZ_DOCS = edDocList().filter(function (x) { return !x.hidden; });
    window.QUIZ_UPDATES = edNews();
  }
  function edDocBase(id) { return ED.docs.filter(function (x) { return x.id === id; })[0]; }
  function edDocList() {
    const one = function (o, d) {
      edPick(o, d, ["title", "week", "prof", "kind", "label", "part", "sec", "at", "col", "tag"]); edUndash(o); o.del = d && d.del || 0; o.vis = edVis("doc:" + o.id); o.hidden = o.vis === "none";
      if (d && d.up) { o.up = d.up; o.file = d.up.name; o.kb = d.up.kb; o.pages = d.up.pages; }
      return o;
    };
    return ED.docs.map(function (x) { return one(Object.assign({}, x), edData("doc:" + x.id)); }).concat(Object.keys(ED.rows).filter(function (k) { return k.indexOf("doc:") === 0 && ED.rows[k].data.made && ED.subj[ED.rows[k].data.subjectId]; }).map(function (k) {
      const d = ED.rows[k].data;
      return one({ id: k.slice(4), made: true, subjectId: d.subjectId, kind: d.kind, label: d.label, part: d.part, week: d.week || "", prof: d.prof || "", title: d.title }, d);
    }));
  }
  const edFiles = {};
  function edFileURL(up) {
    const k = up.parts.join();
    if (!edFiles[k]) {
      edFiles[k] = Promise.all(up.parts.map(function (p) { return window.QUIZ_PART ? window.QUIZ_PART(p) : window.QuizAuth.filePart(p); })).then(function (bs) { return URL.createObjectURL(new Blob(bs, { type: up.type })); });
      edFiles[k].catch(function () { delete edFiles[k]; });
    }
    return edFiles[k];
  }
  function edNews() {
    const d = edData("news") || {}, ed = d.ed || {}, out = [];
    const day = function (x) { let u = out.filter(function (y) { return y.d === x; })[0]; if (!u) { u = { d: x, items: [] }; out.push(u); } return u; };
    (d.add || []).forEach(function (a) { day(a.d).items.push(a.t); });
    ED.news.forEach(function (u) { const t = u.items.map(function (i) { return ed[i] === undefined ? i : ed[i]; }).filter(Boolean); if (t.length) { const x = day(u.d); x.items = x.items.concat(t); } });
    return out.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
  }
  function edInit(bank, subjects) {
    const E = window.QUIZ_EDITS || {};
    ED.err = E.error || ""; ED.missing = !!E.missing;
    (E.rows || []).forEach(function (r) { ED.rows[r.id] = { data: r.data, ver: r.ver, at: r.at }; });
    ED.subj0 = subjects.map(function (s) { return Object.assign({}, s); });
    subjects.forEach(function (s) { ED.subj[s.id] = Object.assign({}, s); });
    ED.meta0 = {};
    bank.forEach(function (qz) { ED.quiz[qz.id] = qz; ED.meta0[qz.id] = edMeta(qz); });
    ED.docs = window.QUIZ_DOCS || [];
    ED.news = (window.QUIZ_UPDATES || []).map(function (u) { return { d: u.d, items: u.items.map(function (i) { return i.t || i; }) }; });
    edApplyQs(); edApplyAll();
    edSite(edData("pub")); edTextsOn();
  }

  function edSite(d) {
    d = d || {};
    (d.fonts || []).forEach(function (f) {
      if (!f || !f.name || FONTS.some(function (x) { return x.id === f.id; })) return;
      FONTS.push({ id: f.id, name: f.name, css: '"' + String(f.name).replace(/["\\;{}<>]/g, "") + '",sans-serif', url: /^https:\/\//.test(f.url || "") ? f.url : undefined });
    });
    FONT_DEF.ui = d.ui && FONTS.some(function (f) { return f.id === d.ui; }) ? d.ui : "pretendard";
    FONT_DEF.q = d.q && FONTS.some(function (f) { return f.id === d.q; }) ? d.q : "pretendard";
    const mine = load("mq_font", null);
    fontPref = Object.assign({}, FONT_DEF, mine && mine.user ? { ui: mine.ui, q: mine.q } : {});
    applyFonts();
    const nm = d.name || "KU MedQ", bt = document.querySelector(".brand-text");
    if (bt) bt.textContent = nm;
    document.title = nm;
    const gh = document.querySelector(".gate-box h1");
    if (gh) {
      gh.textContent = nm;
      let gn = document.querySelector(".gate-note");
      if (!gn && d.login) { gn = document.createElement("p"); gn.className = "gate-note"; gh.insertAdjacentElement("afterend", gn); }
      if (gn) { if (d.login) gn.textContent = d.login; else gn.remove(); }
    }
    let mode = null; try { mode = localStorage.getItem("mq_theme"); } catch (e) {  }
    if (!mode) { if (d.theme === "light" || d.theme === "dark") document.documentElement.setAttribute("data-theme", d.theme); else document.documentElement.removeAttribute("data-theme"); }
    const css = edColorCss(d);
    let st = document.getElementById("edColor");
    if (css && !st) { st = document.createElement("style"); st.id = "edColor"; document.head.appendChild(st); }
    if (st) st.textContent = css;
    const ui = fontById(FONT_DEF.ui), q = fontById(FONT_DEF.q);
    save("mq_site", { name: d.name || "", theme: d.theme || "", css: css, login: d.login || "", ui: ui.css, q: q.css, urls: [ui.url, q.url].filter(Boolean) });
  }
  function edOnColor(c) { return (parseInt(c.substr(1, 2), 16) * 299 + parseInt(c.substr(3, 2), 16) * 587 + parseInt(c.substr(5, 2), 16) * 114) / 1000 > 150 ? "#101820" : "#ffffff"; }
  function edColorCss(d) {
    const ok = function (c) { return /^#[0-9a-f]{6}$/i.test(c || ""); };
    const v = function (c) { return "--accent:" + c + ";--on-accent:" + edOnColor(c) + ";--accent-soft:color-mix(in srgb," + c + " 12%,var(--surface));"; };
    let s = "";
    if (ok(d.accent)) s += ":root:root{" + v(d.accent) + "}";
    const dk = ok(d.accentDark) ? v(d.accentDark) : ok(d.accent) ? "--accent:#7aa6df;--on-accent:#0f1620;--accent-soft:#1b2939;" : "";
    if (dk) s += '@media (prefers-color-scheme:dark){:root:root:not([data-theme="light"]){' + dk + '}}:root:root[data-theme="dark"]{' + dk + "}";
    return s;
  }

  const ED_RAW = ".qtext,.qmore,.bogi,.opts,.ex-list,.concept,.exam-x,.together,.xnote,.shared,.sx-sum,.ed,.lblayer,.adm,textarea,script,style";
  const edOrigText = new WeakMap(), edSetText = new WeakMap();
  let edObs = null;
  function edTpl(s) { let n = 0; return s.replace(/\d+/g, function () { return "{" + (++n) + "}"; }); }
  function edLookup(s) {
    const t = String(s), core = t.trim(), M = ED.map;
    if (!core) return null;
    let to = M["=" + core];
    if (to === undefined && /\d/.test(core)) {
      to = M["#" + edTpl(core)];
      if (to !== undefined) { const nums = core.match(/\d+/g); to = to.replace(/\{(\d+)\}/g, function (m, i) { return nums[i - 1] === undefined ? "" : nums[i - 1]; }); }
    }
    return to === undefined ? null : t.replace(core, function () { return to; });
  }
  function edTx(s) { const r = edLookup(s); return r === null ? s : r; }
  function edNode(n) {
    const p = n.parentElement;
    if (!p || p.closest(ED_RAW)) return;
    const src = edSetText.get(n) === n.data ? edOrigText.get(n) : n.data, r = edLookup(src), to = r === null ? src : r;
    if (to === n.data) return;
    edOrigText.set(n, src); edSetText.set(n, to); n.data = to;
  }
  const ED_ATTR = ["title", "placeholder", "aria-label"];
  function edWalk(root) {
    if (root.nodeType === 3) return edNode(root);
    if (root.nodeType !== 1 || root.closest(ED_RAW)) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode())) edNode(n);
    [root].concat(Array.prototype.slice.call(root.querySelectorAll("[title],[placeholder],[aria-label]"))).forEach(function (el) {
      ED_ATTR.forEach(function (a) { const v = el.getAttribute(a), r = v ? edLookup(v) : null; if (r !== null && r !== v && !el.closest(ED_RAW)) el.setAttribute(a, r); });
    });
  }
  const edNative = { confirm: window.confirm.bind(window), alert: window.alert.bind(window) };
  function edTextsOn() {
    ED.map = Object.assign({}, (edData("texts") || {}).map || {});
    const has = Object.keys(ED.map).length > 0;
    if (has && !edObs) {
      edObs = new MutationObserver(function (ms) {
        ms.forEach(function (m) { if (m.type === "characterData") edNode(m.target); else Array.prototype.forEach.call(m.addedNodes, edWalk); });
      });
      edObs.observe(document.body, { childList: true, subtree: true, characterData: true });
      window.confirm = function (s) { return edNative.confirm(edTx(s)); };
      window.alert = function (s) { return edNative.alert(edTx(s)); };
    }
    if (edObs) edWalk(document.body);
  }

  function edNoticeHTML() {
    const d = edData("notice");
    if (!d || !d.text || (d.to && d.to < ymd(new Date()))) return "";
    return '<div class="sitenote">' + fmt(d.text) + "</div>";
  }

  function edSaveRow(id, data, sid) {
    const cur = ED.rows[id];
    return window.QuizAuth.admin.saveEdit(id, data, cur ? cur.ver : 0, sid).then(function (ver) {
      if (data === null) delete ED.rows[id]; else ED.rows[id] = { data: JSON.parse(JSON.stringify(data)), ver: ver, at: new Date().toISOString() };
      if (id.indexOf("q:") === 0) { delete ED.state[id]; edApplyQs([id.slice(2).replace(/#\d+$/, "")]); }
      else if (id === "pub") edSite(data);
      else if (id === "texts") edTextsOn();
      else if (id.indexOf("img:") !== 0) { if (id.indexOf("new:") === 0) edApplyQs([id.slice(4)]); edApplyAll(); }
      SEC = null;
      return ver;
    }, function (e) {
      const m = String(e && e.message || e);
      throw new Error(/edit conflict/.test(m) ? "다른 곳에서 먼저 고쳤습니다. 새로고침한 뒤 다시 고쳐 주세요." : /not admin/.test(m) ? "관리자 계정이 아닙니다." : m);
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
    route("history"); page = "history";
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
        type: isMix(id) ? "mix" : isRev(id) ? "rev" : isLbl(id) ? "fig" : qz && (isExam(qz) || qz.exset) ? "ex" : "lec",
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
        seg("type", [["all", "전체"], ["lec", "연습"], ["ex", "기출"], ["mix", "랜덤"], ["rev", "복습"], ["fig", "그림"]]) + "</div>";
    if (!rows.length) html += '<p class="empty">' + (h.length ? "고른 조건에 맞는 기록이 없습니다." : "아직 푼 기록이 없습니다.") + "</p>";
    else {
      html += '<div class="table-wrap"><table class="t rec"><thead><tr><th>마지막</th><th>주 차</th><th>세트</th><th class="num">응시</th><th class="num">최근</th><th class="num">최고</th><th class="num">틀린 문항</th><th></th></tr></thead><tbody>' +
        rows.map(function (r) {
          const open = !!recOpen[r.id];
          let s = '<tr class="' + (open ? "x" : "") + '"><td>' + fmtDay(r.lastTs) + "</td><td>" + (r.wk || "") + "</td>" +
            "<td>" + esc(koWeek(recTitle(r.id))) + (f.subj === "all" && SUBJ[r.sid] ? ' <span class="hint">' + esc(SUBJ[r.sid].name) + "</span>" : "") + "</td>" +
            '<td class="num">' + r.n + '</td><td class="num sc' + scoreCls(r.last) + '">' + r.last.score + " / " + r.last.total + '</td><td class="num">' + r.best.score + " / " + r.best.total + "</td>" +
            '<td class="num">' + (r.wrong === null ? "" : r.wrong) + "</td>" +
            '<td><button type="button" class="lnk" data-act="recopen" data-id="' + esc(r.id) + '" aria-expanded="' + open + '">' + (open ? "접기" : "펼치기") + "</button></td></tr>";
          if (open) {
            s += '<tr class="x"><td></td><td></td><td colspan="5"><table class="sub"><tbody>' + r.all.slice().reverse().map(function (a) {
                return "<tr><td>" + fmtDate(a.ts) + '</td><td class="sc' + scoreCls(a) + '">' + a.score + " / " + a.total + "</td><td>" + fmtDur(a.durSec) + "</td>" +
                  "<td>" + (a.mode === "full" || a.mode === "mix" ? "" : modeLabel(a.mode)) + (a.legacy ? ' <span class="legacy">옛 판 문항</span>' : "") + "</td>" +
                  '<td><button type="button" class="lnk" data-act="view" data-id="' + a.id + '">보기</button></td></tr>';
              }).join("") + "</tbody></table></td>" +
              "<td>" + (BY_ID[r.id] || isMix(r.id) || (isLbl(r.id) && hasData(r.sid)) ? '<button type="button" class="btn sm" data-act="start" data-id="' + esc(r.id) + '">개요</button>' : "") + "</td></tr>";
          }
          return s;
        }).join("") + "</tbody></table></div>";
    }
    html += '<div class="footer-tools">' +
      '<button class="btn sm" data-act="export">기록 내보내기</button>' +
      '<label class="btn sm">기록 가져오기<input type="file" id="importFile" accept="application/json,.json" hidden></label>' +
      '<button class="btn sm" data-act="reset">기록 초기화</button>' +
      (Sync.enabled() ? "" : '<span class="hint">이 브라우저에만 저장됩니다. 기기를 바꾸기 전에 내보내 두세요.</span>') + "</div>";
    setShell(viewCtx(), "history", html);
    document.getElementById("importFile").onchange = importHistory;
  }

  const ADM = [["", [["home", "관리 홈"]]], ["내용", [["sets", "과목과 세트"], ["files", "자료 관리"], ["qs", "문항 찾기"], ["vis", "공개 범위"], ["news2", "새 소식"]]],
    ["사이트", [["site", "이름과 디자인"], ["notice", "공지"], ["texts", "화면 문구"]]], ["사용자", [["users", "계정"], ["requests", "찾기 요청"]]],
    ["기록", [["edits", "고친 내역"], ["prints", "인쇄 기록"], ["changes", "게시 기록"]]]];
  function admName(t) { let n = "관리"; ADM.forEach(function (g) { g[1].forEach(function (x) { if (x[0] === t) n = x[1]; }); }); return n; }
  const ED_TABS = { home: edTabHome, site: edTabSite, notice: edTabNotice, texts: edTabTexts, sets: edTabSets, vis: edTabVis, files: edTabFiles, qs: edTabQs, news2: edTabNews, edits: edTabLog };
  const edUI = { sid: "", q: "", max: 30 };
  let edDirty = false;
  const admCnt = { users: 0, requests: 0, at: 0 };
  function admShell(tab, head, inner) {
    page = ""; setNav("admin"); edDirty = false;
    const n = function (t) { return '<span class="n" data-cnt="' + t + '">' + (admCnt[t] || "") + "</span>"; };
    setHTML('<div class="shell adm"><nav class="side" aria-label="관리">' + ADM.map(function (g) {
      return (g[0] ? '<div class="g">' + g[0] + "</div>" : "") + g[1].map(function (x) {
        return '<button type="button" data-act="admin" data-tab="' + x[0] + '" class="' + (x[0] === tab ? "on" : "") + '">' + x[1] + (x[0] === "users" || x[0] === "requests" ? n(x[0]) : "") + "</button>";
      }).join("");
    }).join("") + '<hr><button type="button" data-act="home">사이트로 돌아가기</button></nav><div class="main"><div class="msel"><select id="admSel" aria-label="관리 메뉴">' +
      ADM.map(function (g) { const o = g[1].map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === tab ? " selected" : "") + ">" + x[1] + "</option>"; }).join(""); return g[0] ? '<optgroup label="' + g[0] + '">' + o + "</optgroup>" : o; }).join("") + "</select></div>" +
      (head.back ? '<button type="button" class="lnk adm-back" id="admBack">' + esc(head.back[0]) + "</button>" : "") +
      '<div class="adm-h"><div><h1>' + (head.html || esc(head.title)) + "</h1>" + (head.sub ? '<div class="gap">' + head.sub + "</div>" : "") + '</div><div class="acts" id="admActs">' + (head.acts || "") + "</div></div>" +
      '<div id="adminBody" class="ed">' + (inner || "") + "</div></div></div>");
    app.classList.add("wide");
    document.getElementById("admSel").onchange = function (e) { renderAdmin(e.target.value); };
    if (head.back) document.getElementById("admBack").onclick = head.back[1];
    admCount();
    return document.getElementById("adminBody");
  }
  function admActs(html) { document.getElementById("admActs").innerHTML = koWeek(html); }
  function admCount(force) {
    const QA = window.QuizAuth, paint = function () {
      Array.prototype.forEach.call(document.querySelectorAll("[data-cnt]"), function (e) { e.textContent = admCnt[e.dataset.cnt] || ""; });
    };
    if (!force && Date.now() - admCnt.at < 60000) return Promise.resolve();
    admCnt.at = Date.now();
    return Promise.all(QA.providers().map(async function (p) {
      if (!await QA.admin.session(p)) return [0, 0];
      const us = await QA.admin.listUsers(p), rs = await QA.admin.listRequests(p).catch(function () { return []; });
      return [us.filter(function (u) { return !u.approved && !u.withdrawn; }).length, rs.length];
    })).then(function (r) { admCnt.users = r.reduce(function (a, x) { return a + x[0]; }, 0); admCnt.requests = r.reduce(function (a, x) { return a + x[1]; }, 0); paint(); }).catch(function () { admCnt.at = 0; });
  }
  function edWarn() {
    if (ED.missing) return '<div class="notice">수정 내용을 둘 서버 표가 아직 없습니다. 퀴즈 폴더의 _tools/auth/site_edits.sql을 Supabase SQL Editor에 붙여 넣고 Run을 누르면 저장할 수 있습니다.</div>';
    return ED.err ? '<div class="notice">고친 내용을 불러오지 못했습니다. 새로고침한 뒤 고쳐 주세요. (' + esc(ED.err) + ")</div>" : "";
  }

  function edIn(name, val, ph, cls) { return '<input name="' + name + '" value="' + esc(val == null ? "" : val) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + (cls ? ' class="' + cls + '"' : "") + ">"; }
  function edTa(name, val, rows) { return '<textarea name="' + name + '" rows="' + (rows || Math.min(16, Math.max(2, String(val || "").split(NL).length + Math.floor(String(val || "").length / 70)))) + '">' + esc(val == null ? "" : val) + "</textarea>"; }
  function edSel(name, opts, cur) { return '<select name="' + name + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select>"; }
  function edSw(name, on, text) { return '<label class="sw"><input type="checkbox" name="' + name + '"' + (on ? " checked" : "") + "><i></i>" + text + "</label>"; }
  function edFl(name, inner, hint) { return '<div class="fl"><div class="k">' + name + "</div>" + inner + (hint ? '<p class="hint">' + hint + "</p>" : "") + "</div>"; }
  function edSubjSel(name, cur, all) {
    const gs = [], by = {};
    edSubjList().forEach(function (s) { const g = s.grade + " " + (s.term || ""); if (!by[g]) { by[g] = []; gs.push(g); } by[g].push(s); });
    return '<select name="' + name + '" aria-label="과목">' + (all ? '<option value="">' + all + "</option>" : "") + gs.map(function (g) {
      return '<optgroup label="' + esc(g) + '">' + by[g].map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === cur ? " selected" : "") + ">" + esc(s.name + edVisTag(s)) + "</option>"; }).join("") + "</optgroup>";
    }).join("") + "</select>";
  }
  function edVisTag(x) { return x.vis === "none" ? " (숨김)" : x.vis === "me" ? " (나만)" : ""; }
  function edVisSel(id) { return edFl("공개 범위", edSel("vis", ED_VIS, edVis(id))); }
  function edToast(t, bad) {
    let e = document.getElementById("edToast"); if (e) e.remove();
    e = document.createElement("div"); e.id = "edToast"; e.className = "edtoast ed" + (bad ? " bad" : ""); e.setAttribute("role", "status"); e.textContent = t;
    document.body.appendChild(e); setTimeout(function () { e.remove(); }, bad ? 6000 : 2200);
  }
  function edRun(btn, msg, work, after, done) {
    btn.disabled = true; if (msg) { msg.textContent = "저장 중"; msg.className = "ed-msg"; }
    return Promise.resolve().then(work).then(function (r) { btn.disabled = false; if (msg) msg.textContent = ""; if (after) after(r); edToast(done || "저장했습니다."); },
      function (e) { btn.disabled = false; const t = String(e && e.message || e); if (msg) { msg.textContent = t; msg.className = "ed-msg bad"; } else edToast(t, true); });
  }
  function edBar(extra) { return '<div class="savebar" hidden><span class="ed-msg">저장하지 않은 내용이 있습니다.</span>' + (extra || "") + '<button type="button" class="btn" data-x="undo">취소</button><button type="submit" class="btn primary">저장</button></div>'; }
  function edWatch(f, on) {
    const bar = f.querySelector(".savebar"), up = function () { edDirty = true; bar.hidden = false; if (on) on(); };
    f.addEventListener("input", up); f.addEventListener("change", up);
    return up;
  }
  function edBox(title, inner, save, done, opt) {
    let ov = document.getElementById("edOv"); if (ov) ov.remove();
    const from = document.activeElement;
    ov = document.createElement("div"); ov.id = "edOv"; ov.className = "edov ed";
    ov.innerHTML = '<form class="edbox" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="edbox-h"><h2>' + esc(title) + '</h2><button type="button" class="btn sm" data-x="no">닫기</button></div><div class="edbox-b">' + inner +
      '</div><div class="edbox-f">' + (opt && opt.foot || "") + '<span class="ed-msg"></span><button type="submit" class="btn primary">' + (opt && opt.ok || "저장") + "</button></div></form>";
    document.body.appendChild(ov);
    const f = ov.querySelector("form"), close = function () { ov.remove(); if (from && from.isConnected) from.focus({ preventScroll: true }); };
    f.edClose = close;
    ov.querySelector("[data-x=no]").onclick = close;
    ov.onmousedown = function (e) { if (e.target === ov && ![].some.call(f.elements, function (x) { return x.type === "checkbox" ? x.checked !== x.defaultChecked : x.defaultValue !== undefined && x.value !== x.defaultValue; })) close(); };
    ov.onkeydown = function (e) { e.stopPropagation(); if (e.key === "Escape") close(); };
    f.onsubmit = function (e) { e.preventDefault(); edRun(f.querySelector("[type=submit]"), f.querySelector(".ed-msg"), function () { return save(f); }, function (r) { close(); if (done) done(r); }); };
    const t = f.querySelector("textarea[name=to],input:not([type]),textarea"); if (t && window.innerWidth > 760) t.focus();
    return f;
  }
  function edOn(el, fn) {
    el.onclick = function (e) { const b = e.target.closest("[data-x]"); if (b && el.contains(b) && !b.disabled) fn(b.dataset.x, b, e); };
    el.onkeydown = function (e) { if (e.key === "Enter" && e.target.matches("tr[data-x]")) { e.preventDefault(); e.target.click(); } };
  }

  function edTabHome(body) {
    const go = [["files", "강의록과 자료 올리기, 지우기"], ["qs", "문항 찾아 고치기"], ["sets", "주 차, 분류, 세트 고치기"], ["vis", "공개 범위 바꾸기"], ["news2", "새 소식 쓰기"], ["notice", "공지 띄우기"], ["texts", "화면 문구 바꾸기"], ["site", "사이트 이름, 글꼴, 색"], ["users", "가입 승인"]];
    const ids = edRowIds().slice(0, 6);
    body.innerHTML = edWarn() + '<div id="admTodo"></div><div class="hd"><h2>바로 가기</h2></div><div class="admgo">' + go.map(function (g) { return '<button type="button" data-act="admin" data-tab="' + g[0] + '">' + g[1] + "</button>"; }).join("") + "</div>" +
      '<div class="hd"><h2>최근에 고친 것</h2>' + (ids.length ? '<button type="button" class="lnk" data-act="admin" data-tab="edits">모두 보기</button>' : "") + "</div>" +
      (ids.length ? '<table class="t"><tbody>' + ids.map(function (id) { return '<tr><td class="when">' + esc(fmtTs(ED.rows[id].at)) + "</td><td>" + esc(edRowName(id)) + "</td></tr>"; }).join("") + "</tbody></table>" : '<p class="empty">고친 것이 없습니다.</p>');
    const todo = function () {
      const b = document.getElementById("admTodo"); if (!b) return;
      const l = [["users", admCnt.users, "승인을 기다리는 계정", "명"], ["requests", admCnt.requests, "아이디·비밀번호 찾기 요청", "건"]].filter(function (x) { return x[1]; });
      b.innerHTML = l.length ? '<div class="hd first"><h2>할 일</h2></div><table class="t"><tbody>' + l.map(function (x) { return "<tr><td>" + x[2] + " <b>" + x[1] + x[3] + '</b></td><td class="acts"><button type="button" class="btn sm primary" data-act="admin" data-tab="' + x[0] + '">보기</button></td></tr>'; }).join("") + "</tbody></table>" : "";
    };
    todo(); admCount(true).then(todo);
  }

  function edTabSite(body) {
    const d = Object.assign({}, edData("pub") || {}), DEF = { accent: "#23508f", accentDark: "#7aa6df" };
    const fo = function () { return FONTS.map(function (f) { return [f.id, f.name]; }); };
    body.innerHTML = edWarn() + '<form class="edf2"><div class="edf2-l">' +
      edFl("사이트 이름", edIn("name", d.name || "", "KU MedQ")) +
      '<div class="two">' + edFl("화면 글꼴", edSel("ui", fo(), FONT_DEF.ui)) + edFl("문제 글꼴", edSel("q", fo(), FONT_DEF.q)) + "</div>" +
      '<p class="hint">각자 사이트 설정에서 고른 글꼴이 있으면 그 글꼴로 보입니다.</p>' +
      '<details class="ed-more"><summary>목록에 없는 글꼴 넣기</summary><div class="two">' + edFl("글꼴 이름", edIn("fname", "", "예: Nanum Myeongjo")) + edFl("CSS 주소", edIn("furl", "", "https://fonts.googleapis.com/…")) + '</div><button type="button" class="btn sm" data-x="addfont">글꼴 넣기</button>' +
      (d.fonts || []).map(function (f, i) { return '<div class="ed-row"><span>' + esc(f.name) + '</span><button type="button" class="lnk" data-x="delfont" data-i="' + i + '">빼기</button></div>'; }).join("") + "</details>" +
      edFl("처음 여는 화면", edSel("theme", [["", "기기 설정대로"], ["light", "라이트"], ["dark", "다크"]], d.theme || "")) +
      '<div class="two">' + [["accent", "강조색"], ["accentDark", "다크 모드 강조색"]].map(function (c) {
        return edFl(c[1], '<div class="ed-row"><input type="color" name="' + c[0] + '" value="' + esc(d[c[0]] || DEF[c[0]]) + '"><button type="button" class="lnk" data-x="defcolor" data-k="' + c[0] + '">원래 색으로</button></div>');
      }).join("") + "</div></div>" +
      '<div class="edf2-r"><div class="k">미리 보기</div><div class="pvs" data-pv="light"></div><div class="pvs dk" data-pv="dark"></div></div>' + edBar() + "</form>";
    const f = body.querySelector("form");
    const collect = function () {
      const o = { fonts: d.fonts || [] }; if (d.login) o.login = d.login;
      ["name", "theme"].forEach(function (k) { const v = f.elements[k].value.trim(); if (v) o[k] = v; });
      o.ui = f.elements.ui.value; o.q = f.elements.q.value;
      ["accent", "accentDark"].forEach(function (k) { if (f.elements[k].value !== DEF[k]) o[k] = f.elements[k].value; });
      return o;
    };
    const pv = function () {
      const ui = fontById(f.elements.ui.value), q = fontById(f.elements.q.value), nm = f.elements.name.value.trim() || "KU MedQ";
      ensureWebFont([fontById(fontPref.ui), fontById(fontPref.q), ui, q]);
      Array.prototype.forEach.call(body.querySelectorAll(".pvs"), function (b) {
        const c = f.elements[b.dataset.pv === "dark" ? "accentDark" : "accent"].value;
        b.style.setProperty("--accent", c); b.style.fontFamily = ui.css; b.style.setProperty("--on-accent", edOnColor(c));
        b.innerHTML = '<div class="bar">' + esc(nm) + '</div><div class="in"><p style=\'font-family:' + q.css.replace(/'/g, "") + '\'><b>1.</b> Glycolysis에서 속도를 조절하는 효소로 옳은 것은?</p><span class="b">시작</span><span class="l">목록으로</span></div>';
      });
    };
    pv(); const touch = edWatch(f, pv);
    f.onsubmit = function (e) { e.preventDefault(); edRun(f.querySelector("[type=submit]"), f.querySelector(".ed-msg"), function () { return edSaveRow("pub", collect()); }, function () { renderAdmin("site", true); }); };
    edOn(f, function (x, b) {
      if (x === "undo") return renderAdmin("site", true);
      if (x === "defcolor") { f.elements[b.dataset.k].value = DEF[b.dataset.k]; return touch(); }
      if (x === "addfont") {
        const nm = f.elements.fname.value.trim(), u = f.elements.furl.value.trim();
        if (!nm) return edToast("글꼴 이름을 적어 주세요.", true);
        if (u && !/^https:\/\//.test(u)) return edToast("주소는 https://로 시작해야 합니다.", true);
        d.fonts = (d.fonts || []).concat({ id: "x" + Date.now().toString(36), name: nm, url: u });
      } else if (x === "delfont") d.fonts = d.fonts.filter(function (_, i) { return i !== +b.dataset.i; });
      else return;
      edRun(b, null, function () { return edSaveRow("pub", collect()); }, function () { renderAdmin("site", true); });
    });
  }

  function edTabNotice(body) {
    const d = edData("pub") || {}, n = edData("notice") || {};
    body.innerHTML = edWarn() + '<form class="edform one">' + edFl("과목 화면 위 공지", edTa("notice", n.text || "", 4)) + edFl("내리는 날", '<input type="date" name="to" value="' + esc(n.to || "") + '">', "비우면 지울 때까지 보입니다.") +
      edFl("로그인 화면 안내", edTa("login", d.login || "", 3), "로그인하지 않은 사람에게도 보입니다.") + edBar() + "</form>";
    const f = body.querySelector("form"); edWatch(f);
    edOn(f, function (x) { if (x === "undo") renderAdmin("notice", true); });
    f.onsubmit = function (e) {
      e.preventDefault();
      edRun(f.querySelector("[type=submit]"), f.querySelector(".ed-msg"), async function () {
        const t = f.elements.notice.value.trim(), nx = t ? { text: t, to: f.elements.to.value || "" } : null, lg = f.elements.login.value.trim();
        if (!edSame(nx, edData("notice"))) await edSaveRow("notice", nx);
        if (lg !== (d.login || "")) { const o = Object.assign({}, d); if (lg) o.login = lg; else delete o.login; await edSaveRow("pub", o); }
      }, function () { renderAdmin("notice", true); });
    };
  }

  function edTabTexts(body) {
    const M = (edData("texts") || {}).map || {}, ks = Object.keys(M);
    const show = function (k) { return k.slice(1); };
    admActs('<button type="button" class="btn" id="edNewText">직접 적기</button><button type="button" class="btn primary" id="edPickOn">화면에서 골라 고치기</button>');
    document.getElementById("edPickOn").onclick = edPickOn;
    document.getElementById("edNewText").onclick = function () { edTextBox("", null, function () { renderAdmin("texts", true); }); };
    body.innerHTML = edWarn() + (ks.length ? '<table class="t rows"><thead><tr><th>원래 문구</th><th>고친 문구</th><th></th></tr></thead><tbody>' + ks.map(function (k, i) {
      return '<tr data-x="ed" data-i="' + i + '" tabindex="0"><td>' + esc(show(k)) + "</td><td>" + esc(M[k] || "(빈칸)") + '</td><td class="acts"><button type="button" class="btn sm" data-x="del" data-i="' + i + '">원래대로</button></td></tr>';
    }).join("") + "</tbody></table>" : '<div class="blank"><p>고친 문구가 없습니다.</p><p class="hint">사이트를 열어 고칠 글자를 누르면 바꿀 수 있습니다. 확인 창처럼 누를 수 없는 글은 직접 적습니다.</p></div>');
    edOn(body, function (x, b) {
      const k = ks[+b.dataset.i];
      if (x === "ed") edTextBox(show(k), k, function () { renderAdmin("texts", true); });
      else edRun(b, null, function () { const m = Object.assign({}, M); delete m[k]; return edSaveRow("texts", Object.keys(m).length ? { map: m } : null); }, function () { location.reload(); });
    });
  }
  function edTextBox(src, key, done) {
    const M = (edData("texts") || {}).map || {}, core = String(src).trim();
    const k0 = key || (M["=" + core] !== undefined ? "=" + core : /\d/.test(core) && M["#" + edTpl(core)] !== undefined ? "#" + edTpl(core) : null);
    const num = k0 ? k0.charAt(0) === "#" : /\d/.test(core);
    edBox("문구 고치기", edFl("원래 문구", core ? '<p class="ed-src">' + esc(core) + "</p>" : edTa("src", "", 2)) +
      edFl("고친 문구", edTa("to", k0 ? M[k0] : num ? edTpl(core) : core, 3), num ? "{1}, {2}에는 바뀌는 숫자가 들어갑니다." : "") +
      (num && !k0 ? '<label class="ck"><input type="checkbox" name="tpl" checked>숫자가 달라도 같은 문구로 보기</label>' : ""),
      async function (f) {
        const from = core || f.elements.src.value.trim(); let to = f.elements.to.value.trim();
        if (!from) throw new Error("원래 문구를 적어 주세요.");
        let k = k0;
        if (!k) {
          const tpl = f.elements.tpl && f.elements.tpl.checked;
          k = tpl ? "#" + edTpl(from) : "=" + from;
          if (f.elements.tpl && !tpl) { const nums = from.match(/\d+/g); to = to.replace(/\{(\d+)\}/g, function (m, i) { return nums[i - 1] || ""; }); }
        }
        const m = Object.assign({}, M); m[k] = to;
        if (k === "=" + to || k === "#" + to) delete m[k];
        await edSaveRow("texts", Object.keys(m).length ? { map: m } : null);
      }, done);
  }
  let edPicking = false;
  function edPickOn() {
    if (document.getElementById("edBar")) return;
    const bar = document.createElement("div"); bar.id = "edBar"; bar.className = "edbar ed";
    const paint = function () {
      bar.innerHTML = '<div class="seg"><button type="button" data-x="on" class="' + (edPicking ? "on" : "") + '">글자 고르기</button><button type="button" data-x="off" class="' + (edPicking ? "" : "on") + '">화면 옮기기</button></div><span>' + (edPicking ? "고칠 글자를 누르세요" : "평소처럼 눌러 이동하세요") + '</span><button type="button" class="btn sm" data-x="end">끝내기</button>';
      document.body.classList.toggle("edpick", edPicking);
    };
    edPicking = true; paint(); document.body.appendChild(bar); renderHome();
    document.addEventListener("click", edPickClick, true);
    edOn(bar, function (x) {
      if (x !== "end") { edPicking = x === "on"; paint(); return; }
      edPicking = false; paint(); bar.remove(); document.removeEventListener("click", edPickClick, true); renderAdmin("texts");
    });
  }
  function edPickClick(e) {
    if (!edPicking || e.target.closest(".ed,.shell.adm")) return;
    e.preventDefault(); e.stopPropagation();
    const t = e.target;
    if (session && t.closest(".qcard") && t.closest(ED_RAW)) return edQuestion(session.keys[session.pos], function () { renderQuiz(); });
    const st = t.closest("[data-act=start]");
    if (st && ED.quiz[st.dataset.id]) return edSetBox(st.dataset.id, function () { renderHome(); });
    const sb = t.closest("[data-subject]");
    if (sb && ED.subj[sb.dataset.subject]) return edSubjBox(sb.dataset.subject, function () { renderHome(); });
    let n = null;
    const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
    if (r && r.startContainer.nodeType === 3 && t.contains(r.startContainer)) n = r.startContainer;
    if (!n || !n.data.trim()) { const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); while ((n = w.nextNode()) && !n.data.trim()); }
    const src = n ? (edSetText.get(n) === n.data && edOrigText.get(n)) || n.data : t.getAttribute("placeholder") || t.getAttribute("title") || "";
    if (!String(src).trim()) return;
    edTextBox(src, null, function () { edWalk(document.body); if (page) rerender(true); });
  }

  function edSubjList() { return ED.subj0.map(function (s) { return ED.subj[s.id]; }); }
  function edSid() { if (!ED.subj[edUI.sid]) edUI.sid = ED.subj[settings.subject] ? settings.subject : ED.subj0[0].id; return edUI.sid; }
  function edSetsOf(sid) { return Object.keys(ED.quiz).map(function (k) { return ED.quiz[k]; }).filter(function (z) { return z.subjectId === sid; }); }
  function edNEd(id) { return Object.keys(ED.rows).filter(function (k) { return k.indexOf("q:" + id + "#") === 0; }).length; }
  function edTabVis(body) {
    const gs = [], by = {}, again = function () { renderAdmin("vis", true); };
    edSubjList().forEach(function (s) { if (!by[s.grade]) { by[s.grade] = []; gs.push(s.grade); } by[s.grade].push(s); });
    const late = function (s) { return s.vis !== "all" && window.QUIZ_VIS && window.QUIZ_VIS.open(s.id); };
    body.innerHTML = edWarn() + gs.map(function (g, i) {
      const l = by[g], same = l.every(function (s) { return s.vis === l[0].vis; });
      return '<div class="hd vis-h"><h2>' + esc(g) + '</h2><label>학년 전체 <select data-g="' + i + '">' + (same ? "" : '<option value="" selected>과목마다 다름</option>') +
        ED_VIS.map(function (o) { return '<option value="' + o[0] + '"' + (same && l[0].vis === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + '</select></label></div><table class="t vis"><tbody>' +
        l.map(function (s) { return "<tr><td>" + esc(s.name) + (late(s) ? ' <span class="hint">지금은 화면에서만 가려집니다. 다음 게시 때 파일도 잠깁니다.</span>' : "") + '</td><td class="acts"><select data-s="' + esc(s.id) + '" aria-label="' + esc(s.name) + ' 공개 범위">' +
          ED_VIS.map(function (o) { return '<option value="' + o[0] + '"' + (s.vis === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></td></tr>"; }).join("") + "</tbody></table>";
    }).join("") + '<p class="hint">세트나 자료 하나만 바꾸려면 과목과 세트에서 그 세트나 자료를 눌러 고릅니다. 이때는 다른 계정의 화면에서만 가려지고 파일은 잠기지 않습니다. 다른 계정에는 사이트를 다시 열 때 반영됩니다.</p>';
    body.onchange = function (e) {
      const t = e.target, v = t.value, l = t.dataset.g !== undefined ? by[gs[+t.dataset.g]] : [ED.subj[t.dataset.s]]; if (!v) return;
      const ch = l.filter(function (s) { return s.vis !== v; }), who = t.dataset.g !== undefined ? gs[+t.dataset.g] + " 과목 " + ch.length + "개" : l[0].name;
      if (!ch.length) return;
      if (v === "all" && !confirm(who + ": 승인된 모든 계정에 공개할까요?")) return again();
      edRun(t, null, async function () { for (const s of ch.map(function (x) { return x.id; })) { const o = edVisPut("subj:" + s, Object.assign({}, edData("subj:" + s)), v); await edSaveRow("subj:" + s, Object.keys(o).length ? o : null); } }, again, "바꿨습니다.").then(function () { if (t.isConnected) again(); });
    };
  }
  const ED_PART = 24 * 1048576, ED_MAXF = 300 * 1048576;
  const edUp = { list: [], pre: null, busy: false };
  function edSquash(s) { return String(s || "").replace(/Ⅰ/g, "I").replace(/Ⅱ/g, "II").replace(/[\s_\-–—:.,()]/g, "").toLowerCase(); }
  function edParse(name, pre) {
    const p = pre || {}, base = name.replace(/\.[^.]+$/, ""), o = { sid: p.sid || (edUI.fsid === undefined ? edSid() : edUI.fsid), week: p.week || "", wk: p.wk || "", sec: p.sec || "", at: p.at || "", part: p.part, title: p.title || "", prof: p.prof || "", kind: "", label: "" };
    let ps = base.split("_").map(function (x) { return x.trim(); }).filter(Boolean);
    const si = ps.findIndex(function (x) { return edSubjList().some(function (s) { return edSquash(s.name) === edSquash(x); }); });
    if (si >= 0) { if (!p.sid) o.sid = edSubjList().filter(function (s) { return edSquash(s.name) === edSquash(ps[si]); })[0].id; ps.splice(si, 1); }
    const wi = ps.findIndex(function (x) { return /\d+\s*주\s*차/.test(x); });
    if (wi >= 0) { if (!o.week) o.week = ps[wi].match(/(\d+)\s*주\s*차/)[1]; const rest = ps[wi].replace(/\d+\s*주\s*차/, "").trim(); if (rest) ps[wi] = rest; else ps.splice(wi, 1); }
    if (!o.prof && ps.length > 1 && /^[가-힣]{2,4}(\s?교수(님)?)?$/.test(ps[ps.length - 1])) o.prof = ps.pop().replace(/\s?교수(님)?$/, "");
    if (!o.title) o.title = ps.join(" ").replace(/\s*\((강의록|기출 ?보완판?|슬라이드 해설|녹음본 정리)\)\s*$/, "");
    o.kind = /보완/.test(base) ? "lecsupp" : /녹음/.test(base) ? "transcript" : /슬라이드 ?해설/.test(base) ? "guide" : /\.(pdf|pptx?)$/i.test(name) ? "lecture" : "etc";
    return o;
  }
  function edCands(u) { return edDocs().filter(function (d) { return d.subjectId === u.sid && String(weekNum(d) || "") === String(u.week || "") && (d.kind || "lecsupp") === u.kind; }); }
  function edGuessTo(u) { const c = edCands(u), s = c.filter(function (d) { return edSquash(d.title) === edSquash(u.title); })[0]; return s ? s.id : ""; }
  function edSetTo(u, id) { u.to = id; const d = id && edDocList().filter(function (x) { return x.id === id; })[0]; if (d) { u.title = d.title; u.prof = d.prof || ""; u.label = d.label || ""; u.own = false; } }
  function edFname(u) {
    const ext = (u.file.name.match(/\.[^.]+$/) || [""])[0], s = ED.subj[u.sid];
    if (u.kind !== "lecture" || !s || (!u.touched && /^[^_]+_\d+주차_[^_]+(_[^_]+)?\.\w+$/.test(u.file.name))) return u.file.name;
    return [s.name, u.week ? u.week + "주차" : "", u.title, String(u.prof || "").split(/\s*·\s*/).join(", ")].filter(Boolean).join("_").replace(/[\\/*?"<>|:]/g, "-") + ext;
  }
  function edKinds() {
    const own = edDocList().filter(function (d) { return d.kind === "etc" && d.label; }).map(function (d) { return d.label; }).filter(function (t, i, a) { return a.indexOf(t) === i; }).sort();
    return Object.keys(DOCKIND).filter(function (k) { return k !== "etc"; }).map(function (k) { return [k, DOCKIND[k].name]; }).concat(own.map(function (t) { return ["etc:" + t, t]; }), [["etc", "직접 적기"]]);
  }
  function edKindOf(v) { return v.indexOf("etc:") ? { kind: v } : { kind: "etc", label: v.slice(4) }; }
  function edTabFiles(body) {
    const sid = edUI.fsid === undefined ? edSid() : edUI.fsid, pre = edUp.pre;
    const ds = edDocs().filter(function (d) { return !sid || d.subjectId === sid; }).sort(function (a, b) { return a.subjectId === b.subjectId ? (weekNum(a) || 99) - (weekNum(b) || 99) || docKind(a).order - docKind(b).order : 0; });
    const where = pre && ED.subj[pre.sid] ? ED.subj[pre.sid].name + (pre.week ? " " + pre.week + "주 차" : "") + (pre.title ? " " + pre.title : "") : "";
    body.innerHTML = koWeek(edWarn() + '<label class="drop" id="edDrop"><input type="file" multiple><b>파일을 여기에 끌어다 놓거나 눌러서 고르세요</b><span>' + (where ? esc(where) + '에 올립니다 <button type="button" class="lnk" data-x="nopre">다른 곳에 올리기</button>' : "PDF, PPT, Word, 한글, 그림, 압축 파일. 한 파일에 300MB까지") + '</span></label><div id="edQ"></div>' +
      '<div class="hd"><h2>올라와 있는 자료</h2>' + edSubjSel("fsid", sid, "모든 과목") + "</div>" +
      (ds.length ? '<table class="t rows"><thead><tr>' + (sid ? "" : "<th>과목</th>") + '<th>주 차</th><th>종류</th><th>제목</th><th class="hm">교수</th><th class="hm num">크기</th><th></th></tr></thead><tbody>' + ds.map(function (d) {
        return '<tr class="' + (d.hidden ? "off" : "") + '" data-x="doc" data-id="' + esc(d.id) + '" tabindex="0">' + (sid ? "" : "<td>" + esc((ED.subj[d.subjectId] || {}).name) + "</td>") + '<td class="n">' + (weekNum(d) || "") + "</td><td>" + esc(docName(d)) + "</td><td>" + esc(d.title) + (d.hidden ? ' <span class="tag">숨김</span>' : "") + (d.up ? ' <span class="tag on">' + (d.made ? "직접 올림" : "파일 바꿈") + "</span>" : "") + '</td><td class="hm">' + esc(d.prof) + '</td><td class="hm num">' + sizeTxt(d.kb) + '</td><td class="acts"><button type="button" class="lnk" data-x="doc" data-id="' + esc(d.id) + '">수정</button><button type="button" class="lnk" data-x="del" data-id="' + esc(d.id) + '">삭제</button></td></tr>';
      }).join("") + "</tbody></table>" : '<div class="blank"><p>올라와 있는 자료가 없습니다.</p></div>'));
    const drop = document.getElementById("edDrop"), again = function () { renderAdmin("files", true); };
    edDropZone(drop);
    body.querySelector("[name=fsid]").onchange = function (e) { edUI.fsid = e.target.value; if (e.target.value) edUI.sid = e.target.value; edUp.pre = null; again(); };
    edOn(body, function (x, b, e) { if (x === "nopre") { e.preventDefault(); edUp.pre = null; again(); } else if (x === "doc") edDocBox(b.dataset.id, again); else if (x === "del") edTrash([["doc", b.dataset.id]], b, again); });
    edUpPaint();
  }
  function edUpAdd(fs) {
    Array.prototype.forEach.call(fs, function (file) {
      const u = Object.assign({ file: file, id: Math.random().toString(36).slice(2), st: "" }, edParse(file.name, edUp.pre));
      edSetTo(u, edGuessTo(u)); if (file.size > ED_MAXF) u.st = "300MB가 넘어 올릴 수 없습니다."; edUp.list.push(u);
    });
    edUpPaint();
  }
  function edDropZone(drop) {
    drop.querySelector("input").onchange = function (e) { edUpAdd(e.target.files); e.target.value = ""; };
    ["dragenter", "dragover"].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.add("on"); }); });
    ["dragleave", "drop"].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.remove("on"); }); });
    drop.addEventListener("drop", function (e) { edUpAdd(e.dataTransfer.files); });
  }
  function edUpPaint() {
    const q = document.getElementById("edQ"); if (!q) return;
    if (!edUp.list.length) { q.innerHTML = ""; return; }
    const wait = edUp.list.filter(function (u) { return !u.done; });
    q.innerHTML = '<div class="hd"><h2>올릴 파일</h2></div>' + edUp.list.map(function (u) {
      const c = edCands(u);
      return '<div class="upf' + (u.done ? " done" : "") + '" data-u="' + u.id + '"><div class="upf-h"><b>' + esc(u.file.name) + '</b><span class="hint">' + sizeTxt(Math.max(1, Math.round(u.file.size / 1024))) + '</span><span class="ed-msg' + (u.bad ? " bad" : "") + '">' + esc(u.st) + "</span>" + (u.done || edUp.busy ? "" : '<button type="button" class="lnk" data-x="rm">빼기</button>') + '</div><div class="bar"' + (u.pct === undefined ? " hidden" : "") + '><i style="width:' + (u.pct || 0) + '%"></i></div>' +
        (u.done ? "" : '<div class="upf-g"><label>과목' + edSubjSel("sid", u.sid, "고르기") + '</label><label>주 차<input type="number" name="week" min="1" max="30" value="' + esc(u.week) + '"></label><label>종류' + edSel("kind", edKinds(), u.own ? "etc:" + u.label : u.kind) + "</label>" + (u.kind === "etc" && !u.own ? "<label>종류 이름" + edIn("label", u.label, "예: 필기, 과제 안내") + "</label>" : "") +
        '<label class="w2">제목' + edIn("title", u.title) + "</label><label>교수" + edIn("prof", u.prof) + "</label>" +
        (u.sid && !u.to ? '<label class="w2">위치<select name="pl"><option value="">주 차에 맞춰</option>' + edPlaceOpts(u.sid, { sec: u.sec, week: u.wk, part: u.part, at: u.at, pl: u.pl }, true, false, true).h + "</select></label>" + (u.pl ? "<label>" + edStarPh(JSON.parse(u.pl)[0]) + edIn("pn", u.pn || "") + "</label>" : "") : "") +
        (c.length ? '<label class="w2">올리는 방법' + edSel("to", [["", "새 자료로 더하기"]].concat(c.map(function (d) { return [d.id, "지금 있는 '" + d.title + (d.label ? " " + d.label : "") + "' 파일 바꾸기"]; })), u.to) + "</label>" : "") + "</div>" + '<p class="hint" data-fn>받을 때 이름: ' + esc(edFname(u)) + "</p>") + "</div>";
    }).join("") + (wait.length ? '<div class="ed-row end"><button type="button" class="btn primary" data-x="go"' + (edUp.busy ? " disabled" : "") + ">" + (edUp.busy ? "올리는 중" : wait.length + "개 올리기") + "</button></div>" : "");
    const of = function (el) { const r = el.closest("[data-u]"); return r && edUp.list.filter(function (u) { return u.id === r.dataset.u; })[0]; };
    if (edUp.busy) Array.prototype.forEach.call(q.querySelectorAll("input,select"), function (x) { x.disabled = true; });
    q.oninput = function (e) { const u = of(e.target); if (!u) return; u[e.target.name] = e.target.value; u.touched = 1; e.target.closest("[data-u]").querySelector("[data-fn]").textContent = "받을 때 이름: " + edFname(u); };
    q.onchange = function (e) { const u = of(e.target); if (!u) return; const k = e.target.name; u[k] = e.target.value;
      if (k === "pl") { const v = u.pl ? JSON.parse(u.pl) : ["", "", "", ""], st = v[1] === "*"; if (!st) u.pl = ""; u.sec = st ? "" : v[0]; u.wk = st ? "" : v[1]; u.part = v[2] || undefined; u.at = v[3]; }
      if (k === "kind") { const o = edKindOf(u.kind); u.own = !!o.label; u.kind = o.kind; if (u.own) u.label = o.label; else if (u.kind === "etc") u.label = ""; }
      if (k === "to") edSetTo(u, u.to); else if (/^(sid|week|kind)$/.test(k)) { if (k !== "kind") u.part = undefined; if (k === "sid") u.sec = u.at = u.wk = u.pl = ""; edSetTo(u, edGuessTo(u)); }
      if (/^(sid|week|kind|to|pl)$/.test(k)) { edUpPaint(); const b = document.querySelector('[data-u="' + u.id + '"]'), n = b && (k === "pl" ? b.querySelector("[name=pn]") : k === "kind" ? b.querySelector("[name=label]") : null); if (n) n.focus(); } };
    edOn(q, function (x, b, e) { e.stopPropagation(); if (x === "rm") { const u = of(b); edUp.list = edUp.list.filter(function (v) { return v !== u; }); edUpPaint(); } else if (x === "go") edUpGo(); });
  }
  async function edUpGo() {
    const l = edUp.list.filter(function (u) { return !u.done && u.file.size <= ED_MAXF; });
    for (const u of l) { u.bad = false; u.st = !u.sid ? "과목을 골라 주세요." : !String(u.title).trim() ? "제목을 적어 주세요." : u.pl && !u.to && !String(u.pn || "").trim() ? "위치에 새로 만들 이름을 적어 주세요." : u.kind === "etc" && !u.to && !String(u.label || "").trim() ? "종류 이름을 적어 주세요." : ""; if (u.st) u.bad = true; }
    if (l.some(function (u) { return u.bad; })) { edUpPaint(); return l.filter(function (u) { return u.bad; }).length; }
    const bye = function (e) { e.preventDefault(); e.returnValue = ""; };
    edUp.busy = true; window.addEventListener("beforeunload", bye); edUpPaint();
    for (const u of l) {
      try {
        const up = await edPutFile(u.file, edFname(u), function (p, t) { u.pct = p; u.st = t; edUpPaint(); }, u.sid);
        const old = u.to ? edData("doc:" + u.to) : null;
        if (u.pl && !u.to) { const p = await edPlaceMake(u.sid, edStar(JSON.parse(u.pl)[0], String(u.pn).trim())); u.sec = p.sec; u.wk = p.week; u.part = undefined; u.at = p.at; }
        const wk = u.sec && u.wk ? u.wk : u.week ? u.week + "주차" : u.wk || "", prof = String(u.prof || "").trim(), title = String(u.title).trim();
        if (u.to) {
          const base = edDocBase(u.to), o = Object.assign({}, old, { up: up });
          if (base) { if (title !== base.title) o.title = title; if (prof && prof !== base.prof) o.prof = prof; } else Object.assign(o, { title: title, prof: prof });
          await edSaveRow("doc:" + u.to, o);
          if (old && old.up) edDropFile(old.up);
        } else {
          const o = { made: 1, subjectId: u.sid, week: wk, title: title, prof: prof, kind: u.kind, up: up };
          if (u.sec) o.sec = u.sec; if (u.sec && u.at) o.at = u.at; if (u.label) o.label = String(u.label).trim(); const pt = u.part || !u.sec && edPartOf(u); if (pt) o.part = pt;
          await edSaveRow("doc:" + u.sid + "-F" + Date.now().toString(36).toUpperCase(), o);
        }
        u.done = true; u.pct = undefined; u.st = u.to ? "바꿨습니다." : "올렸습니다.";
      } catch (e) { u.bad = true; u.pct = undefined; u.st = edFileErr(e); }
      edUpPaint();
    }
    edUp.busy = false; window.removeEventListener("beforeunload", bye);
    const bad = edUp.list.filter(function (u) { return !u.done; });
    if (!bad.length) { const n = l.length; edUp.list = []; edToast(n + "개를 올렸습니다."); } else edUpPaint();
    if (document.getElementById("edDrop")) renderAdmin("files", true);
    return bad.length;
  }
  function edPartOf(u) {
    const l = edSetsOf(u.sid).concat(edDocs().filter(function (d) { return d.subjectId === u.sid; })).filter(function (x) { return x.part && String(weekNum(x)) === String(u.week); });
    const hit = l.filter(function (x) { return edSquash(topicOf(x.title)) === edSquash(u.title); })[0] || l.filter(function (x) { return u.prof && x.prof === u.prof; })[0];
    return hit ? hit.part : undefined;
  }
  function edFileErr(e) {
    const m = String(e && e.message || e);
    return /bucket not found|not_found/i.test(m) ? "서버에 파일을 둘 곳이 없습니다. _tools/auth/site_files.sql을 Supabase SQL Editor에서 실행해 주세요." : /row-level security|unauthorized|403/i.test(m) ? "올릴 권한이 없습니다. 관리자 계정인지, site_files.sql을 실행했는지 확인해 주세요." : /exceeded|quota|too large|413/i.test(m) ? "서버 저장 공간이나 파일 크기 한도를 넘었습니다." : "올리지 못했습니다: " + m;
  }
  async function edPutFile(file, name, tick, sid) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7), n = Math.max(1, Math.ceil(file.size / ED_PART)), parts = [];
    const pages = /\.pdf$/i.test(file.name) ? await edPages(file) : null;
    try {
      for (let i = 0; i < n; i++) {
        tick(Math.round((i + 0.3) / n * 100), n > 1 ? "올리는 중 " + (i + 1) + " / " + n : "올리는 중");
        let u8 = new Uint8Array(await file.slice(i * ED_PART, (i + 1) * ED_PART).arrayBuffer());
        if (window.QUIZ_SEAL) u8 = await window.QUIZ_SEAL(u8, sid);
        await window.QuizAuth.admin.filePut(id + "-" + i, u8); parts.push(id + "-" + i);
      }
    } catch (e) { edDropFile({ parts: parts }); throw e; }
    const o = { name: name, kb: Math.max(1, Math.round(file.size / 1024)), type: file.type || "application/octet-stream", parts: parts, at: new Date().toISOString() };
    if (pages) o.pages = pages;
    return o;
  }
  function edDropFile(up) { if (up && up.parts && up.parts.length) window.QuizAuth.admin.fileDel(up.parts).catch(function () {  }); }
  let edLib = null;
  function edPages(file) {
    if (!edLib) edLib = window.PDFLib ? Promise.resolve() : new Promise(function (ok, no) { const s = document.createElement("script"); s.src = "vendor/pdf-lib.min.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    return edLib.then(async function () { return (await window.PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false })).getPageCount(); }).catch(function () { edLib = null; return null; });
  }
  function edDocBox(id, done) {
    const d = edDocList().filter(function (x) { return x.id === id; })[0], r = edData("doc:" + id) || {}, base = edDocBase(id);
    let pick = null;
    const f = edBox("자료 수정", '<div class="fcard"><div><b>' + esc(d.file || (d.src ? String(d.src).split("/").pop() : d.title)) + '</b><span class="hint">' + [d.pages ? d.pages + "쪽" : "", sizeTxt(d.kb)].filter(Boolean).join(", ") + '</span></div><div class="ed-row"><button type="button" class="btn sm" data-x="get">받아 보기</button><label class="btn sm">파일 바꾸기<input type="file" hidden></label>' + (base && r.up ? '<button type="button" class="lnk" data-x="orig">원래 파일로</button>' : "") + '</div><p class="hint" data-new></p></div>' +
      edFl("제목", edIn("title", d.title)) + edPlaceSel(d.subjectId, d, true) + ED_COLFL + '<div class="two">' + edFl("종류", edSel("kind", edKinds(), d.kind === "etc" && d.label ? "etc:" + d.label : d.kind || "lecsupp")) + edFl("교수", edIn("prof", d.prof)) + "</div>" + '<div data-lab>' + edFl("자료 이름", edIn("label", d.label || ""), "종류 옆에 붙습니다.") + "</div>" + edTagFl(d.tag) + edVisSel("doc:" + id),
      async function (g) {
        const msg = g.querySelector(".ed-msg"), E = g.elements, t = E.title.value.trim(), kd = edKindOf(E.kind.value), lb = kd.label || E.label.value.trim(); if (!t) throw new Error("제목을 적어 주세요.");
        const up = pick ? await edPutFile(pick, pick.name, function (p, t) { msg.textContent = t; }, d.subjectId).catch(function (e) { throw new Error(edFileErr(e)); }) : null;
        if (kd.kind === "etc" && !lb) throw new Error("종류 이름을 적어 주세요.");
        const o = Object.assign({ title: t, prof: E.prof.value.trim(), label: lb, tag: E.tag.value.trim() }, edColGet(g, d, true), edPlacePatch(await edPlaceMake(d.subjectId, edPlaceGet(g)), "doc", d)); if (kd.kind !== (d.kind || "lecsupp")) o.kind = kd.kind; if (up) o.up = up;
        await edPatch("doc", id, o, E.vis.value);
        if (up && r.up) edDropFile(r.up);
      }, done, { foot: '<button type="button" class="lnk bad" data-x="rm">자료 삭제</button>' });
    edPlaceWire(f); edColWire(f, d.subjectId, d, true);
    const lab = f.querySelector("[data-lab]"), kv = function () { const v = f.elements.kind.value, own = v === "etc"; lab.hidden = v.indexOf("etc:") === 0; lab.querySelector(".k").textContent = own ? "종류 이름" : "자료 이름"; lab.querySelector(".hint").textContent = own ? "예: 필기, 과제 안내" : "종류 옆에 붙습니다."; };
    f.elements.kind.addEventListener("change", function () { if (f.elements.kind.value.indexOf("etc") !== 0 && d.kind === "etc") f.elements.label.value = ""; kv(); if (f.elements.kind.value === "etc") { f.elements.label.value = ""; f.elements.label.focus(); } }); kv();
    f.querySelector("[type=file]").onchange = function (e) { pick = e.target.files[0] || null; f.querySelector("[data-new]").textContent = pick ? "저장하면 " + pick.name + " 파일로 바뀝니다." : ""; };
    edOn(f, function (x, b) {
      if (x === "get") downloadDoc(d, b);
      else if (x === "orig") { if (confirm("올린 파일을 지우고 원래 파일로 되돌릴까요?")) edRun(b, f.querySelector(".ed-msg"), async function () { const o = Object.assign({}, r); delete o.up; await edSaveRow("doc:" + id, Object.keys(o).length ? o : null); edDropFile(r.up); }, function () { f.edClose(); done(); }); }
      else if (x === "rm") edTrash([["doc", id]], b, function () { f.edClose(); done(); });
      else if (x === "no") f.edClose();
    });
  }

  function edRowIdOf(qid, i) {
    const hit = Object.keys(ED.state).filter(function (id) { return id.indexOf("q:" + qid + "#") === 0 && ED.state[id].at === i && ED.rows[id]; })[0];
    return hit || "q:" + qid + "#" + i;
  }
  function edQLines(list, setName) {
    return '<table class="t rows edq"><tbody>' + list.map(function (r) {
      const z = ED.quiz[r.id], q = z.questions[r.i], off = z.off && z.off[r.i], ed = !!Object.keys((edData(edRowIdOf(r.id, r.i)) || {}).set || {}).length || (!z.made && r.i >= edOrigQs(z).length);
      const a = qType(q) === "self" ? "주관식" : answerSet(q).filter(function (k) { return k !== undefined; }).map(function (k) { return optLab(q, k); }).join("");
      return '<tr class="' + (off ? "off" : "") + '" data-x="q" data-k="' + esc(r.id + "#" + r.i) + '" tabindex="0"><td class="n">' + (r.i + 1) + "</td><td>" + (setName ? '<span class="hint">' + esc((ED.subj[z.subjectId] || {}).name + " " + z.title + (z.ver && z.title.indexOf(z.ver) < 0 ? " " + z.ver : "")) + "</span>" : "") +
        '<div class="cl">' + fmt(stemOf(qStem(q))) + '</div></td><td class="tg">' + (off ? '<span class="tag">지움</span>' : "") + (ed ? '<span class="tag on">' + (!z.made && r.i >= edOrigQs(z).length ? "더함" : "고침") + "</span>" : "") + '</td><td class="an">' + esc(a) + "</td>" + (setName ? "" : '<td class="acts"><button type="button" class="lnk" data-x="q" data-k="' + esc(r.id + "#" + r.i) + '">수정</button><button type="button" class="lnk" data-x="qoff" data-i="' + r.i + '">' + (off ? "되살리기" : "삭제") + "</button></td>") + "</tr>";
    }).join("") + "</tbody></table>";
  }
  function edSetView(id) {
    const z = ED.quiz[id];
    if (z.del) return renderAdmin("sets", true);
    edUI.sid = z.subjectId; route(routePath("admin", "set", id));
    const again = function () { const y = window.scrollY; edSetView(id); window.scrollTo(0, y); };
    const body = admShell("sets", { title: z.title, back: [(ED.subj[z.subjectId] || {}).name, function () { renderAdmin("sets"); }],
      sub: [koWeek(z.week), z.prof, liveIdx(z).length + "문항", z.ver && z.title.indexOf(z.ver) < 0 ? z.ver : ""].filter(Boolean).map(function (x) { return "<span>" + esc(x) + "</span>"; }).join("") + (z.hidden ? '<span class="tag">숨김</span>' : ""),
      acts: (z.questions.length && BY_ID[id] ? '<button type="button" class="btn" data-act="start" data-id="' + esc(id) + '">사이트에서 보기</button>' : "") + '<button type="button" class="btn" id="edSetCfg">세트 설정</button><button type="button" class="btn" id="edImp">문항 올리기</button><button type="button" class="btn primary" id="edAdd">문항 쓰기</button>' },
      z.questions.length ? edQLines(range(z.questions.length).map(function (i) { return { id: id, i: i }; })) : '<div class="blank"><p>아직 문항이 없습니다.</p><p class="hint">문항을 쓰거나 올리면 과목 화면에 세트가 보입니다.</p></div>');
    document.getElementById("edSetCfg").onclick = function () { edSetBox(id, again); };
    document.getElementById("edAdd").onclick = function () { edMadeQ(id, -1, again); };
    document.getElementById("edImp").onclick = function () { edImport(id, again); };
    edOn(body, function (x, b) { if (x === "qoff") edQOff(id, +b.dataset.i, b, again); else edQuestion(b.dataset.k, again); });
    window.scrollTo(0, 0);
  }
  function edQOff(id, i, btn, done) {
    const z = ED.quiz[id], off = z.off && z.off[i], n0 = z.made ? 0 : edOrigQs(z).length;
    edRun(btn, null, function () {
      if (i >= n0) return edPutQs(id, function (qs) { const q = qs[i - n0] = Object.assign({}, qs[i - n0]); if (off) delete q.del; else q.del = 1; return qs; });
      const rid = edRowIdOf(id, i), q = edOrigQs(z)[i], d = Object.assign({ was: { q: q.q, o: q.o }, set: {} }, edData(rid));
      if (off) delete d.off; else d.off = 1;
      return edSaveRow(rid, off && !Object.keys(d.set).length ? null : d);
    }, done, off ? "되살렸습니다." : "지웠습니다.");
  }
  function edTabQs(body) {
    if (!edUI.qs) edUI.qs = "";
    body.innerHTML = koWeek(edWarn() + '<form class="find">' + edSubjSel("qs", edUI.qs, "모든 과목") + edIn("q", edUI.q, "발문, 선지, 해설에 든 말", "wide") + '<button class="btn primary" type="submit">찾기</button></form><div id="edRes"></div>');
    const f = body.querySelector("form"), res = body.querySelector("#edRes");
    const find = function () {
      const w = edUI.q.toLowerCase().replace(/\s+/g, "");
      if (w.length < 2) {
        const seen = history().slice().reverse().map(function (a) { return a.quizId; }).concat(sessionList().map(function (s) { return s.quizId; })).filter(function (x, i, a) { return ED.quiz[x] && a.indexOf(x) === i; }).slice(0, 8);
        res.innerHTML = w ? '<p class="empty">두 글자 이상 적어 주세요.</p>' : seen.length ? '<div class="hd"><h2>최근에 푼 세트</h2></div><table class="t rows"><tbody>' + seen.map(function (x) { return '<tr data-x="set" data-id="' + esc(x) + '" tabindex="0"><td>' + esc((ED.subj[ED.quiz[x].subjectId] || {}).name) + "</td><td>" + esc(koWeek(ED.quiz[x].title)) + "</td></tr>"; }).join("") + "</tbody></table>" : "";
        return;
      }
      const hit = [];
      Object.keys(ED.quiz).forEach(function (id) {
        const z = ED.quiz[id]; if (z.del || (edUI.qs && z.subjectId !== edUI.qs)) return;
        z.questions.forEach(function (q, i) { if (JSON.stringify([q.q, q.o, q.c, q.e, q.x, q.sx, q.h, q.tg, q.note]).toLowerCase().replace(/\s+/g, "").replace(/\*\*/g, "").indexOf(w) >= 0) hit.push({ id: id, i: i }); });
      });
      res.innerHTML = koWeek('<p class="cnt">' + hit.length + "문항</p>" + (hit.length ? edQLines(hit.slice(0, edUI.max), true) : "") + (hit.length > edUI.max ? '<button type="button" class="btn more" data-x="more">더 보기</button>' : ""));
    };
    f.onsubmit = function (e) { e.preventDefault(); edUI.q = f.elements.q.value.trim(); edUI.qs = f.elements.qs.value; edUI.max = 30; find(); };
    edOn(res, function (x, b) {
      if (x === "more") { edUI.max += 60; return find(); }
      if (x === "set") return edSetView(b.dataset.id);
      const y = window.scrollY;
      edQuestion(b.dataset.k, function () { renderAdmin("qs", true); window.scrollTo(0, y); });
    });
    find(); if (window.innerWidth > 760) f.elements.q.focus({ preventScroll: true });
  }

  const edPageStr = function (p) { return p == null ? "" : String(p); };
  const edPageVal = function (s) { s = String(s).trim(); return !s ? null : /^\d+$/.test(s) ? +s : s; };
  function edTwins(qid, i) {
    const q = ED.quiz[qid].questions[i], k = edKeyNorm(q.q), out = [];
    Object.keys(ED.quiz).forEach(function (id) {
      ED.quiz[id].questions.forEach(function (x, j) { if ((id !== qid || j !== i) && edSame(x.o, q.o) && edKeyNorm(x.q) === k && qType(x) === qType(q)) out.push({ id: id, i: j }); });
    });
    return out;
  }
  function edQuestion(key, back) {
    const m = key.match(/^(.+)#(\d+)$/);
    if (!m || !ED.quiz[m[1]]) return alert("그림 빈칸 문항은 여기에서 고칠 수 없습니다.");
    const qid = m[1], i = +m[2], z = ED.quiz[qid];
    if (!z.questions[i]) return edSetView(qid);
    if (z.made || i >= edOrigQs(z).length) return edMadeQ(qid, i, back);
    route(routePath("admin", "q", qid, i));
    const rid = edRowIdOf(qid, i), row = edData(rid) || {}, q = z.questions[i], src = edOrigQs(z)[i];
    edEditor(z, q, {
      title: z.title + " " + (z.kind === "exam" ? (q.label || q.n) : i + 1) + "번", off: !!row.off, edited: !!ED.rows[rid], twins: edTwins(qid, i), back: back, nav: edNav(qid, i, back),
      save: async function (nq, off, twins) {
        const put = async function (tq, tid, fields, base) {
          const d = edData(tid) || {}, o = ED.quiz[tq.id], orig = edOrigQs(o)[tq.i], set = {}, was = { q: orig.q, o: orig.o };
          Object.keys(fields).forEach(function (f) { if (!edSame(fields[f], orig[f] === undefined ? null : orig[f])) { set[f] = fields[f]; was[f] = orig[f] === undefined ? null : orig[f]; } });
          const has = Object.keys(set).length || off;
          const nd = has ? { was: was, set: set } : null; if (nd && off) nd.off = 1;
          if (nd || ED.rows[tid]) { if (!edSame(nd, d)) await edSaveRow(tid, nd); }
        };
        const flat = {};
        ED_FIELDS.forEach(function (f) { const v = nq[f] === undefined ? null : nq[f]; if (v !== null || src[f] !== undefined || (row.set && f in row.set)) flat[f] = v; });
        const before = q;
        await put({ id: qid, i: i }, rid, flat);
        const ch = ED_FIELDS.filter(function (f) { return f in flat && !edSame(flat[f], before[f] === undefined ? null : before[f]); });
        for (const t of twins) {
          const tz = ED.quiz[t.id], tq = tz.questions[t.i], all = {};
          ED_FIELDS.forEach(function (f) { if (tq[f] !== undefined) all[f] = tq[f]; });
          ch.forEach(function (f) {
            if (f === "q") { const tag = String(tq.q).match(SRC_TAG); all.q = (tag ? tag[0].trim() + " " : "") + qStem({ q: flat.q }); }
            else if (f === "a") { const arr = [].concat(flat.a); all.a = Array.isArray(tq.a) ? arr : arr[0]; if (tq.h !== undefined && qType(tq) !== "self") all.h = edAnsText(tq, arr); }
            else if (edSame(tq[f] === undefined ? null : tq[f], before[f] === undefined ? null : before[f])) all[f] = flat[f];
          });
          await put(t, edRowIdOf(t.id, t.i), all);
        }
        edTouchSession([key].concat(twins.map(function (t) { return t.id + "#" + t.i; })));
      },
      reset: function () { return edSaveRow(rid, null).then(function () { edTouchSession([key]); }); }
    });
  }
  function edNav(qid, i, back) {
    const n = ED.quiz[qid].questions.length, to = function (j) { return j < 0 || j >= n ? null : function () { edQuestion(qid + "#" + j, back); }; };
    return [to(i - 1), to(i + 1)];
  }
  const ED_FIELDS = ["q", "o", "a", "h", "t", "c", "e", "sx", "xo", "x", "note", "notes", "altNote", "tg", "pf", "figs", "caps"];
  function edAnsText(q, arr) { return arr.slice().sort(function (a, b) { return a - b; }).map(function (n) { return qType(q) === "pick" ? PICKLAB[n] : CIRCLED[n]; }).join(qType(q) === "pick" ? ", " : ""); }
  function edTouchSession(keys) {
    if (!session) return;
    keys.forEach(function (k) {
      if (session.keys.indexOf(k) < 0) return;
      const r = qByKey(k), v = r && settings.shuffleOpts ? makeVariant(r.q) : null;
      if (!r) return;
      ["answers", "sel", "reveal"].forEach(function (p) { if (session[p]) delete session[p][k]; });
      if (session.variants) { delete session.variants[k]; if (v) session.variants[k] = v; }
      session.orders[k] = orderFor(r, k, r.q.o.length); session.fp[k] = fpOf(k);
    });
    persist();
  }

  function edEditor(z, q, C) {
    const own = !!C.own;
    const t = own ? "mc" : qType(q), set = answerSet(q), exam = z.kind === "exam", F = (q.figs || []).slice(), CP = q.caps ? q.caps.slice() : null;
    const evid = function (p, e) { const pg = edPageStr(e[1]); return '<details class="evd"><summary>근거' + (pg ? " " + esc(pg) + (/^\d+$/.test(pg) ? "쪽" : "") : e[2] ? "" : " 없음") + '</summary><div class="ed-ev"><label>쪽' + edIn(p + "p", pg, "") + "</label><label>강의록 인용" + edTa(p + "t", e[2] || "", 1) + "</label></div></details>"; };
    const sec = function (n, inner) { return inner ? '<section class="es"><h2>' + n + "</h2>" + inner + "</section>" : ""; };
    const withE = q.e && !q.sx && t !== "self", hasO = q.o && q.o.length;
    let h = edFl("발문", edTa("q", q.q), exam || F.length ? "[그림]만 적은 줄에 그림이 들어갑니다." : "");
    h += edFl("그림", '<div class="ed-figs"></div><label class="btn sm">그림 넣기<input type="file" accept="image/*" hidden></label>');
    if (hasO) {
      const ty = own || (Array.isArray(q.a) && (t === "multi" || t === "pick")) ? "checkbox" : "radio";
      h += edFl("선지", q.o.map(function (o, k) {
        return '<div class="eo"><label class="ck"><input type="' + ty + '" name="a" value="' + k + '"' + (set.indexOf(k) >= 0 ? " checked" : "") + '><b>' + optLab(q, k) + '</b><span>정답</span></label><div>' + edTa("o" + k, o, 1) +
          (withE ? '<label class="ex">해설' + edTa("e" + k + "w", q.e[k][0]) + "</label>" + evid("e" + k, q.e[k]) : "") + "</div></div>";
      }).join(""), own ? "정답을 둘 이상 표시하면 여러 개 고르기 문항이 됩니다. 쓰지 않는 선지는 비워 두세요." : "");
    }
    if (own) h += edFl("주관식 모범 답안", edTa("h", q.h, 2), "선지를 모두 비우면 주관식 문항이 됩니다.");
    if (t === "self") h += edFl("모범 답안", edTa("h", q.h));
    let x = "";
    if (q.c !== undefined) x += edFl("기본 개념", edTa("c", q.c));
    if (q.sx) x += edFl("보기 해설", q.sx.map(function (s, k) {
      return '<div class="eo"><label class="ck"><input type="checkbox" name="s' + k + 'v"' + (s[1] ? " checked" : "") + "><b>" + esc(s[0]) + "</b><span>옳음</span></label><div>" + edTa("s" + k + "w", s[2]) + evid("s" + k, [s[2], s[3], s[4]]) + "</div></div>";
    }).join(""));
    else if (q.e && !(withE && hasO)) x += edFl("해설", q.e.map(function (e, k) { return edTa("e" + k + "w", e[0]) + evid("e" + k, e); }).join(""));
    if (q.x) x += edFl("해설", '<div class="tools">' + [["**", "굵게"], ["# ", "소제목"], ["- ", "글머리"], ["→ ", "고친 문장"], ["+ ", "함께 알기"], ["! ", "주의"]].map(function (b) { return '<button type="button" class="btn sm" data-x="ins" data-v="' + b[0] + '">' + b[1] + "</button>"; }).join("") + "</div>" + edTa("x", q.x.join(NL), Math.min(28, q.x.length + 6)), "①~⑤로 시작하는 줄은 그 선지의 해설입니다.");
    if (q.xo) x += '<details class="ed-more"><summary>오답 후보 ' + q.xo.length + '개</summary><p class="hint">풀 때마다 오답을 여기에서도 뽑습니다.</p>' + q.xo.map(function (o, k) {
      return '<div class="eo one"><div><label class="ex">선지' + edTa("x" + k + "o", o[0], 1) + '</label><label class="ex">해설' + edTa("x" + k + "w", o[1]) + "</label>" + evid("x" + k, [o[1], o[2], o[3]]) + "</div></div>";
    }).join("") + "</details>";
    if (q.alt && q.altNote) x += edFl("보완 내용", edTa("altNote", q.altNote));
    if (!exam) x += edFl("함께 알기", edTa("tg", (q.tg || []).join(NL), Math.max(2, (q.tg || []).length + 1)), "한 줄에 하나씩 적습니다.");
    let g = exam ? edFl("발문 아래 안내 글", edTa("notes", (q.notes || []).join(NL), 1)) : edFl("해설 위 안내 글", edTa("note", q.note || "", 1));
    if (exam && !z.kj) g += edFl("출제 교수", edIn("pf", q.pf || ""));
    if (C.twins && C.twins.length) g += '<label class="ck"><input type="checkbox" name="twins" checked>똑같은 문항이 있는 세트 ' + C.twins.length + '곳도 함께 고치기</label><p class="hint">' + C.twins.map(function (y) { return esc(koWeek(ED.quiz[y.id].week + " " + ED.quiz[y.id].title) + (ED.quiz[y.id].ver ? " " + ED.quiz[y.id].ver : "") + " " + (y.i + 1) + "번"); }).join(", ") + "</p>";
    if (!own) g += edSw("show", !C.off, "사이트에 보이기");
    const nb = function (k, n) { return C.nav ? '<button type="button" class="btn" data-nav="' + k + '"' + (C.nav[k] ? "" : " disabled") + ">" + n + "</button>" : ""; };
    admShell("sets", { title: C.title, back: ["목록으로", function () { back(); }], acts: nb(0, "이전 문항") + nb(1, "다음 문항") + (C.edited ? '<button type="button" class="btn" id="edReset">원래 문항으로</button>' : "") + (C.del ? '<button type="button" class="btn" id="edDel">문항 지우기</button>' : "") },
      edWarn() + '<form class="edform two-p"><div class="ep-l">' + sec("문제", h) + sec("해설", x) + sec("그 밖", g) + '</div><div class="ep-r"><div class="k">미리 보기</div><div class="ed-pv"></div></div>' + edBar() + "</form>");
    window.scrollTo(0, 0);
    const f = app.querySelector(".edform"), msg = f.querySelector(".ed-msg"), V = function (n) { return f.elements[n] ? f.elements[n].value.replace(/\r/g, "").replace(/\s+$/, "") : ""; },
      U = function (n) { const x = f.elements[n]; return !x || x.value === x.defaultValue; };
    let tm = 0;
    const touch = edWatch(f, function () { clearTimeout(tm); tm = setTimeout(function () { pv(); }, 250); });
    const leave = function (go) { if (!edDirty || confirm("고치던 내용을 버리고 옮길까요?")) { edDirty = false; go(); } };
    const back = function () { leave(C.back); };
    const figs = function () {
      const box = f.querySelector(".ed-figs");
      box.innerHTML = F.map(function (s, k) { return '<span><img data-img="' + esc(s) + '" alt=""><button type="button" class="lnk" data-x="rmfig" data-i="' + k + '">빼기</button></span>'; }).join("");
      hydrate(box);
    };
    figs();
    f.querySelector("[type=file]").onchange = function (e) {
      const file = e.target.files[0]; if (!file) return; e.target.value = "";
      f.querySelector(".savebar").hidden = false; msg.textContent = "그림 넣는 중"; msg.className = "ed-msg";
      edImage(file, z.subjectId).then(function (id) { F.push(id); if (CP) CP.push("그림 " + F.length); figs(); msg.textContent = "저장하지 않은 내용이 있습니다."; touch(); }, function (er) { msg.textContent = String(er && er.message || er); msg.className = "ed-msg bad"; });
    };
    const read = function () {
      const n = Object.assign({}, q), lines = function (v) { return v.split(NL).map(function (x) { return x.replace(/\s+$/, ""); }).filter(function (x) { return x.trim(); }); };
      const ev = function (p, old) { const tx = V(p + "t"); return [U(p + "p") ? old[1] : edPageVal(V(p + "p")), U(p + "t") ? old[0] : tx]; };
      const ex = function (p, w, old) { const r = ev(p, [old[2], old[1]]); return [w, r[0] === undefined ? null : r[0], r[1] === undefined ? null : r[1]]; };
      const T = function (nm, old) { return U(nm) ? old : V(nm); };
      n.q = T("q", q.q);
      if (q.o && q.o.length) {
        n.o = q.o.map(function (o, k) { return U("o" + k) ? o : V("o" + k).trim(); });
        const on = Array.prototype.filter.call(f.querySelectorAll("[name=a]"), function (x) { return x.checked; }).map(function (x) { return +x.value; });
        if (!edSame(on, set.slice().sort(function (a, b) { return a - b; }))) { n.a = Array.isArray(q.a) ? on : on[0]; if (exam && t !== "self") n.h = edAnsText(q, on); }
      }
      if (t === "self") n.h = T("h", q.h);
      if (q.c !== undefined) n.c = T("c", q.c);
      if (f.elements.altNote) n.altNote = T("altNote", q.altNote);
      if (q.sx) n.sx = q.sx.map(function (s, k) { const r = ex("s" + k, T("s" + k + "w", s[2]), [s[2], s[3], s[4]]); return [s[0], f.elements["s" + k + "v"].checked === !!s[1] ? s[1] : !s[1], r[0], r[1], r[2]]; });
      else if (q.e) n.e = q.e.map(function (e, k) { return ex("e" + k, T("e" + k + "w", e[0]), e); });
      if (q.xo) n.xo = q.xo.map(function (x, k) { const r = ex("x" + k, T("x" + k + "w", x[1]), [x[1], x[2], x[3]]); return [U("x" + k + "o") ? x[0] : V("x" + k + "o").trim(), r[0], r[1], r[2]]; });
      if (q.x && !U("x")) n.x = lines(V("x"));
      const opt = function (k, v) { if (v && v.length) n[k] = v; else if (q[k] !== undefined && q[k] !== null && q[k].length) n[k] = Array.isArray(q[k]) ? [] : ""; };
      if (!U("tg")) opt("tg", lines(V("tg")));
      if (!U("note")) opt("note", V("note"));
      if (!U("notes")) opt("notes", lines(V("notes")));
      if (!U("pf")) opt("pf", V("pf").trim());
      if (F.length || q.figs) { n.figs = F.slice(); if (CP) n.caps = CP.slice(); }
      if (exam && F.length && !edSame(F, q.figs || []) && !/^\s*\[(그림|표)\]\s*$/m.test(n.q)) n.q += NL + "[그림]";
      if (own) {
        const use = range(n.o.length).filter(function (k) { return n.o[k]; }), on = Array.prototype.filter.call(f.querySelectorAll("[name=a]"), function (x) { return x.checked; }).map(function (x) { return +x.value; });
        n.o = use.map(function (k) { return n.o[k]; });
        if (n.e) n.e = (use.length ? use : [0]).map(function (k) { return n.e[k]; });
        const a = on.map(function (k) { return use.indexOf(k); }).filter(function (k) { return k >= 0; });
        delete n.t; delete n.h;
        if (!use.length) { n.t = "self"; n.h = V("h"); n.a = []; }
        else if (a.length > 1) { n.t = "multi"; n.a = a; }
        else n.a = a[0];
        if (exam && use.length) { n.a = a; n.h = edAnsText({}, a); }
      }
      return n;
    };
    const check = function (n) {
      if (!n.q.trim()) return "발문이 비어 있습니다.";
      if (own && n.t === "self" && !n.h.trim()) return "선지나 모범 답안을 적어 주세요.";
      if (n.o && n.o.length) {
        if (own && n.o.length < 2) return "선지를 둘 이상 적어 주세요.";
        if (n.o.some(function (x) { return !x; })) return "빈 선지가 있습니다.";
        if (n.o.some(function (x, k) { return n.o.indexOf(x) !== k; })) return "같은 선지가 둘 있습니다.";
        if (qType(n) !== "self" && (n.a === undefined || (Array.isArray(n.a) && !n.a.length))) return "정답을 표시해 주세요.";
        if (n.xo) { const w = n.xo.map(function (x) { return x[0]; }); if (w.some(function (x, k) { return !x || w.indexOf(x) !== k || n.o.indexOf(x) >= 0; })) return "오답 후보가 비었거나 다른 선지와 같습니다."; }
      }
      if (n.sx) {
        const ok = n.sx.filter(function (s) { return s[1]; }).map(function (s) { return s[0]; }).join(", ");
        if (ok !== n.o[n.a]) return "옳은 보기(" + (ok || "없음") + ")와 정답 선지(" + n.o[n.a] + ")가 다릅니다.";
      }
      return "";
    };
    const pv = function () {
      if (!f.isConnected) return;
      const n = read(), r = { quiz: z, q: n, idx: 0 }, bad = check(n), box = f.querySelector(".ed-pv");
      box.innerHTML = koWeek((bad ? '<div class="notice">' + esc(bad) + "</div>" : "") + '<div class="card qcard">' + (exam ? examStemHTML(r, "1") : plainStemHTML(n, '<span class="qn">1.</span> ', "그림")) +
        (n.o && n.o.length ? '<div class="opts">' + n.o.map(function (o, k) { return '<button type="button" class="opt' + (answerSet(n).indexOf(k) >= 0 ? " correct" : "") + '" disabled><span class="num">' + (t === "pick" ? PICKLAB[k] : k + 1) + '</span><span class="otext">' + fmt(o) + "</span></button>"; }).join("") + "</div>" : "") +
        (bad ? "" : '<div class="explain">' + explanationHTML("", range((n.o || []).length), undefined, r) + "</div>") + "</div>");
      Array.prototype.forEach.call(box.querySelectorAll("details.ex-item"), function (d) { d.open = true; });
      hydrate(box);
    };
    pv();
    f.onsubmit = function (e) {
      e.preventDefault();
      edRun(f.querySelector("[type=submit]"), msg, async function () {
        const n = read(), bad = check(n); if (bad) throw new Error(bad);
        await C.save(n, !!(f.elements.show && !f.elements.show.checked), f.elements.twins && f.elements.twins.checked ? C.twins : []);
      }, function () { edDirty = false; C.back(); });
    };
    const top = document.getElementById("admActs"), by = function (id, ask, work, done) {
      const b = document.getElementById(id); if (b) b.onclick = function () { if (confirm(ask)) edRun(b, null, work, function () { edDirty = false; C.back(); }, done); };
    };
    by("edReset", "고친 것을 버리고 원래 문항으로 되돌릴까요?", C.reset, "되돌렸습니다."); by("edDel", "이 문항을 지울까요?", C.del, "지웠습니다.");
    top.onclick = function (e) { const b = e.target.closest("[data-nav]"); if (b && C.nav[+b.dataset.nav]) leave(C.nav[+b.dataset.nav]); };
    edOn(f, function (x, b) {
      if (x === "rmfig") { F.splice(+b.dataset.i, 1); if (CP) CP.splice(+b.dataset.i, 1); figs(); touch(); }
      else if (x === "undo") { edDirty = false; edEditor(z, q, C); }
      else if (x === "ins") {
        const ta = f.elements.x, v = ta.value, s = ta.selectionStart, e = ta.selectionEnd, m = b.dataset.v;
        if (m === "**") ta.setRangeText("**" + v.slice(s, e) + "**", s, e, "select");
        else { const ls = v.lastIndexOf(NL, s - 1) + 1; ta.setRangeText(m, ls, ls, "end"); }
        ta.focus(); touch();
      }
    });
  }
  function edMadeQ(id, i, back) {
    const z = ED.quiz[id], n0 = z.made ? 0 : edOrigQs(z).length, exam = isExam(z), old = i < 0 ? {} : z.questions[i];
    route(routePath("admin", "q", id, i < 0 ? "new" : i));
    const m = Math.max(5, (old.o || []).length);
    const q = Object.assign(exam ? { n: z.questions.length + 1, x: [] } : { c: "" }, old, { q: old.q || "", a: old.a === undefined ? [] : old.a });
    q.o = range(m).map(function (k) { return (old.o || [])[k] || ""; }); if (!exam) q.e = range(m).map(function (k) { return (old.e || [])[k] || ["", null, ""]; });
    const put = function (fn) { return edPutQs(id, fn).then(function () { if (i >= 0) edTouchSession([id + "#" + i]); }); };
    edEditor(z, q, {
      own: true, title: z.title + (i < 0 ? " 새 문항" : " " + (i + 1) + "번"), back: back, nav: i < 0 ? null : edNav(id, i, back),
      save: function (n) { return put(function (qs) { if (i < 0) qs.push(n); else qs[i - n0] = n; return qs; }); },
      del: i < 0 || old.del ? null : function () { return put(function (qs) { qs[i - n0] = Object.assign({}, qs[i - n0], { del: 1 }); return qs; }); }
    });
  }
  function edImage(file, sid) {
    return createImageBitmap(file).then(function (bm) {
      let k = Math.min(1, 1600 / Math.max(bm.width, bm.height)), url = "";
      for (let ql = 0.88; ; ql -= 0.12) {
        const c = document.createElement("canvas"); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
        const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bm, 0, 0, c.width, c.height);
        url = c.toDataURL("image/jpeg", ql);
        if (url.length < 1200000) break;
        if (ql < 0.6) { k *= 0.75; ql = 0.88; }
      }
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      return edSaveRow("img:" + id, { url: url }, sid).then(function () { return "edit:" + id; });
    }, function () { throw new Error("그림 파일을 읽지 못했습니다."); });
  }

  function edTabNews(body) {
    const d = edData("news") || {}, add = d.add || [], ed = d.ed || {}, base = [], again = function () { renderAdmin("news2", true); };
    ED.news.forEach(function (u) { u.items.forEach(function (t) { base.push({ d: u.d, t: t }); }); });
    const all = add.map(function (a, i) { return { k: "mine", i: i, d: a.d, t: a.t }; }).concat(base.slice(0, edUI.nmax || 40).map(function (b, i) { const v = ed[b.t]; return { k: "base", i: i, d: b.d, t: v || b.t, off: v === "" }; }))
      .sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
    let last = "";
    body.innerHTML = edWarn() + '<table class="t rows"><tbody>' + all.map(function (r) {
      const day = r.d === last ? "" : updDay(r.d); last = r.d;
      return '<tr class="' + (r.off ? "off" : "") + '" data-x="' + r.k + '" data-i="' + r.i + '" tabindex="0"><td class="when">' + day + "</td><td>" + esc(r.t) + (r.off ? ' <span class="tag">숨김</span>' : "") + "</td></tr>";
    }).join("") + "</tbody></table>" + (base.length > (edUI.nmax || 40) ? '<button type="button" class="btn more" data-x="more">더 보기</button>' : "");
    const save = function (a, e) { return edSaveRow("news", a.length || Object.keys(e).length ? { add: a, ed: e } : null); };
    const mine = function (i) {
      const o = i >= 0 ? add[i] : { d: ymd(new Date()), t: "" };
      const f = edBox(i >= 0 ? "새 소식 고치기" : "새 소식 쓰기", edFl("날짜", '<input type="date" name="d" value="' + esc(o.d) + '">') + edFl("내용", edTa("to", o.t, 5)), function (g) {
        const t = g.elements.to.value.trim().replace(/\s+/g, " "), a = add.slice(), day = g.elements.d.value || o.d;
        if (!t) throw new Error("내용을 적어 주세요.");
        if (i >= 0) a[i] = { d: day, t: t }; else a.unshift({ d: day, t: t });
        return save(a, ed);
      }, again, { foot: i >= 0 ? '<button type="button" class="lnk bad" data-x="rm">지우기</button>' : "" });
      if (i >= 0) f.querySelector("[data-x=rm]").onclick = function (e) { edRun(e.target, f.querySelector(".ed-msg"), function () { return save(add.filter(function (_, k) { return k !== i; }), ed); }, function () { f.edClose(); again(); }, "지웠습니다."); };
    };
    admActs('<button type="button" class="btn primary" id="edNews">새 소식 쓰기</button>');
    document.getElementById("edNews").onclick = function () { mine(-1); };
    edOn(body, function (x, b) {
      const i = +b.dataset.i;
      if (x === "more") { edUI.nmax = (edUI.nmax || 40) + 60; return again(); }
      if (x === "mine") return mine(i);
      const o = base[i], cur = ed[o.t];
      edBox("새 소식 고치기", edFl("내용", edTa("to", cur || o.t, 5)) + edSw("show", cur !== "", "사이트에 보이기"), function (f) {
        const m = Object.assign({}, ed), t = f.elements.to.value.trim().replace(/\s+/g, " ");
        if (!f.elements.show.checked || !t) m[o.t] = ""; else if (t === o.t) delete m[o.t]; else m[o.t] = t;
        return save(add, m);
      }, again);
    });
  }

  function edRowIds() { return Object.keys(ED.rows).filter(function (id) { return id.indexOf("img:") !== 0; }).sort(function (a, b) { return String(ED.rows[b].at).localeCompare(String(ED.rows[a].at)); }); }
  function edRowName(id) {
    const m = id.match(/^(\w+)(?::(.*))?$/), k = m[1], v = m[2] || "", z = function (q) { return ED.quiz[q] ? (ED.subj[ED.quiz[q].subjectId] || {}).name + " " + koWeek(ED.quiz[q].title) : q; };
    if (k === "q") { const p = v.match(/^(.+)#(\d+)$/); return z(p[1]) + " " + (+p[2] + 1) + "번"; }
    if (k === "doc") { const d = edDocList().filter(function (x) { return x.id === v; })[0]; return (d && d.del ? "지운 자료 " : "자료 ") + (d ? (ED.subj[d.subjectId] || {}).name + " " + d.title : v); }
    return k === "pub" ? "이름과 디자인" : k === "notice" ? "공지" : k === "texts" ? "화면 문구" : k === "news" ? "새 소식" : k === "subj" ? "과목 " + (ED.subj[v] || { name: v }).name : k === "quiz" ? (/-LAY$/.test(v) ? "분류와 차례 " + (ED.subj[v.slice(0, -4)] || { name: v }).name : (((ED.rows[id] || {}).data || {}).del ? "지운 세트 " : "세트 ") + z(v)) : k === "new" ? (ED.quiz[v] && !ED.quiz[v].made ? "더한 문항 " : "직접 만든 세트 ") + z(v) : id;
  }
  function edTabLog(body) {
    const old = edUI.log === "old", ids = edRowIds(), again = function () { renderAdmin("edits", true); };
    const st = function (id) { const s = ED.state[id]; return !s ? "" : s.at < 0 ? "문항을 찾지 못해 적용되지 않음" : s.changed ? "원본도 그 뒤에 바뀜" : ""; };
    admActs('<button type="button" class="btn" id="edDl">내려받기</button>');
    document.getElementById("edDl").onclick = function () {
      const a = document.createElement("a"), o = {}; Object.keys(ED.rows).forEach(function (k) { o[k] = ED.rows[k].data; });
      a.href = URL.createObjectURL(new Blob([JSON.stringify(o, null, 1)], { type: "application/json" })); a.download = "medq-edits-" + ymd(new Date()) + ".json"; a.click();
    };
    body.innerHTML = edWarn() + '<div class="seg"><button type="button" data-x="now" class="' + (old ? "" : "on") + '">지금 적용된 것 ' + ids.length + '</button><button type="button" data-x="old" class="' + (old ? "on" : "") + '">지난 기록</button></div><div id="edLog">' + (old ? '<p class="empty">불러오는 중</p>' :
      ids.length ? '<table class="t"><tbody>' + ids.map(function (id) {
        return '<tr><td class="when">' + esc(fmtTs(ED.rows[id].at)) + "</td><td>" + esc(edRowName(id)) + (st(id) ? ' <b class="bad">' + st(id) + "</b>" : "") + '</td><td class="acts">' + (id.indexOf("q:") === 0 && ED.state[id] && ED.state[id].at >= 0 ? '<button type="button" class="btn sm" data-x="open" data-id="' + esc(id) + '">열기</button>' : "") +
          (/"parts"/.test(JSON.stringify(ED.rows[id].data)) ? '<button type="button" class="btn sm" data-x="file" data-id="' + esc(id) + '">열기</button>' : '<button type="button" class="btn sm" data-x="undo" data-id="' + esc(id) + '">원래대로</button>') + "</td></tr>";
      }).join("") + "</tbody></table>" : '<div class="blank"><p>고친 것이 없습니다.</p></div>') + "</div>";
    let log = [];
    edOn(body, function (x, b) {
      const id = b.dataset.id;
      if (x === "now" || x === "old") { edUI.log = x; again(); }
      else if (x === "open") { const p = id.slice(2).match(/^(.+)#\d+$/)[1]; edQuestion(p + "#" + ED.state[id].at, again); }
      else if (x === "file") edDocBox(id.slice(4), again);
      else if (x === "undo") { if (confirm(edRowName(id) + ": 고친 것을 버리고 원래대로 되돌릴까요?")) edRun(b, null, function () { return edSaveRow(id, null); }, again, "되돌렸습니다."); }
      else if (x === "back") {
        const r = log[+b.dataset.i]; if (!confirm(edRowName(r.id) + ": 이때 고치기 전 값으로 되돌릴까요?")) return;
        edRun(b, null, async function () {
          const up = r.data && r.data.up;
          if (up && !await edFileURL(up).then(function () { return true; }, function () { return false; })) throw new Error("그때 올린 파일이 지워져 되돌릴 수 없습니다.");
          return edSaveRow(r.id, r.data);
        }, again, "되돌렸습니다.");
      }
    });
    if (old) window.QuizAuth.admin.editLog().then(function (rs) {
      log = rs; const box = body.querySelector("#edLog"); if (!box) return;
      box.innerHTML = rs.length ? '<table class="t"><tbody>' + rs.map(function (r, i) {
        return '<tr><td class="when">' + esc(fmtTs(r.at)) + "</td><td>" + esc(edRowName(r.id)) + '</td><td class="acts"><button type="button" class="btn sm" data-x="back" data-i="' + i + '">' + (r.data === null ? "고치기 전 원본으로" : "이전 값으로") + "</button></td></tr>";
      }).join("") + "</tbody></table>" : '<p class="empty">기록이 없습니다.</p>';
    }, function () { const box = body.querySelector("#edLog"); if (box) box.innerHTML = '<p class="empty">기록을 불러오지 못했습니다.</p>'; });
  }
  function edDocs() { return edDocList().filter(function (d) { return !d.del; }); }
  function edRid(k, id) { return k === "doc" ? "doc:" + id : "quiz:" + id; }
  function edItem(k, id) { return k === "doc" ? edDocList().filter(function (d) { return d.id === id; })[0] : ED.quiz[id]; }
  function edItemName(k, x) { return k === "doc" ? docName(x) : x.lab || x.title; }
  function edPatch(k, id, patch, vis) {
    const rid = edRid(k, id), o = Object.assign({}, edData(rid)), base = k === "doc" ? edDocBase(id) : ED.meta0[id];
    Object.keys(patch).forEach(function (f) {
      const v = patch[f], b = base ? base[f] : undefined;
      if (k === "doc" && !base) { if (v === "" || v === undefined) delete o[f]; else o[f] = v; }
      else if (v === undefined || v === (b || "") || (typeof v === "string" && v === koWeek(b || ""))) delete o[f];
      else o[f] = v === "" ? "-" : v;
    });
    if (vis) { if (o.del) o.pv = vis; else edVisPut(rid, o, vis); }
    const nx = Object.keys(o).length ? o : null;
    return edSame(nx, edData(rid)) ? Promise.resolve() : edSaveRow(rid, nx);
  }
  function edLaySave(sid, fn) {
    const o = JSON.parse(JSON.stringify(layOf(sid))); fn(o);
    ["cats", "weeks"].forEach(function (k) { if (o[k] && !o[k].length) delete o[k]; }); ["ord", "names", "rows", "cols"].forEach(function (k) { if (o[k] && !Object.keys(o[k]).length) delete o[k]; });
    const nx = Object.keys(o).length ? o : null;
    return edSame(nx, edData("quiz:" + sid + "-LAY")) ? Promise.resolve() : edSaveRow("quiz:" + sid + "-LAY", nx);
  }

  function edGroups(sid) {
    const secs = secList(sid).map(function (s) { return Object.assign({ rows: [] }, s); }), at = {};
    secs.forEach(function (s) { at[s.id] = s; });
    const row = function (sec, key, x) { let r = sec.rows.filter(function (y) { return y.key === key; })[0]; if (!r) { r = { key: key, sec: sec.id, week: x.week || "", part: x.part || "", z: [], d: [] }; sec.rows.push(r); } return r; };
    const wkey = function (x) { return (x.week || "") + (x.part ? "#" + x.part : ""); };
    if (at.lb) lbUnits(sid).forEach(function (u) { const r = row(at.lb, u.key, {}); r.unit = true; r.sub = u.sub; r.all = u.all; });
    edSetsOf(sid).filter(function (z) { return !z.del; }).forEach(function (z) { const s = secOf(z); row(at[s], fixSec(s) ? secKey(z) : wkey(z), z).z.push(z); });
    edDocs().filter(function (d) { return d.subjectId === sid; }).forEach(function (d) { const s = at[secOf(d, true)]; row(s, !fixSec(s.id) ? wkey(d) : (d.at || "").charAt(0) === "=" || s.rows.some(function (r) { return r.key === d.at && (r.z.length || r.unit); }) ? d.at : "", d).d.push(d); });
    (layOf(sid).weeks || []).forEach(function (w) { const k = wkey(w); if (!at.wk.rows.some(function (r) { return r.key === k; })) { const r = row(at.wk, k, w); r.empty = true; r.title = w.t; r.prof = w.p; } });
    rngMix(sid).forEach(function (m) { let r = at.rng.rows.filter(function (x) { return koWeek(x.week) === m.label; })[0]; if (!r) r = row(at.rng, m.label, { week: m.label }); r.unit = true; r.sub = "랜덤 20문제"; });
    secs.forEach(function (s) {
      s.rows.forEach(function (r) {
        r.z = laySort(sid, r.z); r.d.sort(function (a, b) { return docKind(a).order - docKind(b).order; }); r.d = laySort(sid, r.d);
        r.topics = rowTopics(r.z);
        const l = r.d.filter(function (d) { return d.kind === "lecture"; })[0], one = l || r.z[0] || r.d[0];
        if (one) { r.title = l ? l.title : r.topics.length ? r.topics.join(", ") : one.title; r.prof = String(one.prof || ""); }
        const fx = fixSec(s.id), hd = fx ? secHead(r.z, r.key) : null;
        r.label = !fx ? r.week : r.key ? secLabel(sid, s.id, hd, r.key) : ""; r.rank = fx && r.key ? secRank(s.id, hd, r.key, sid) : -1e9;
      });
      if (fixSec(s.id)) s.rows.sort(function (a, b) { return a.rank - b.rank; });
      else s.rows.sort(function (a, b) { return (weekNum(a) || 999) - (weekNum(b) || 999); });
      if (s.id !== "wk" && s.id !== "rng") s.rows = rowSort(sid, s.id, s.rows, function (r) { return r.key; });
    });
    return secs;
  }

  function edTabSets(body) {
    const sid = edSid(), secs = edGroups(sid), again = function () { renderAdmin("sets", true); }, pick = edUI.pick, R = [];
    admActs('<button type="button" class="btn" data-g="newsubj">새 과목</button><button type="button" class="btn" data-g="subj">과목 설정</button><button type="button" class="btn" data-g="cats">분류</button><button type="button" class="btn" data-g="week">새 주 차</button><button type="button" class="btn" data-g="files">자료 올리기</button><button type="button" class="btn primary" data-g="new">새 세트</button>');
    const vtag = function (x) { return x.vis === "none" ? '<span class="tag">숨김</span>' : x.vis === "me" ? '<span class="tag">나만</span>' : ""; };
    const line = function (k, x, name, info) {
      const key = k + ":" + x.id;
      return '<div class="it' + (x.hidden ? " off" : "") + '">' + (pick ? '<input type="checkbox" data-pick="' + esc(key) + '" aria-label="' + esc(name) + ' 고르기"' + (pick[key] ? " checked" : "") + ">" : "") +
        '<button type="button" class="nm" data-x="' + k + '" data-id="' + esc(x.id) + '" title="' + esc(k === "doc" ? x.title : koWeek(x.title)) + '">' + esc(name) + "</button>" + tagHTML(x) + '<span class="hint">' + info + "</span>" + vtag(x) +
        (pick ? "" : '<span class="ac"><button type="button" class="lnk" data-x="' + (k === "doc" ? "doc" : "cfg") + '" data-id="' + esc(x.id) + '">수정</button><button type="button" class="lnk" data-x="del" data-k="' + k + '" data-id="' + esc(x.id) + '">삭제</button></span>') + "</div>";
    };
    const dl = function (d, full) { return line("doc", d, full ? d.title + " " + edItemName("doc", d) : edItemName("doc", d), sizeTxt(d.kb)); };
    const zl = function (z, lab) { const n = edNEd(z.id), m = liveIdx(z).length; return line("set", z, lab, m + "문항" + (n ? ", 고침 " + n : "")); };
    const add = function (x, i, t, col) { return pick ? "" : '<button type="button" class="lnk add" data-x="' + x + '" data-i="' + i + '"' + (col ? ' data-col="' + col + '"' : "") + ">" + t + "</button>"; };
    let h = edWarn(), on = pick || !secs.some(function (s) { return s.rows.length; });
    secs.forEach(function (s) {
      if (!s.rows.length && !s.own && s.id !== "wk") return;
      const si = R.push({ sec: s.id, week: "", part: "", z: [], d: [] }) - 1;
      h += '<div class="hd"><h2>' + esc(s.name) + "</h2>" + (s.id !== "wk" ? add("up", si, "자료 올리기") + add("addset", si, "세트 만들기") + (s.id !== "rng" && s.rows.filter(function (r) { return r.key; }).length > 1 ? add("rows", si, "줄 차례") : "") : "") + add("cols", si, "칸 나눔") + (on ? "" : '<button type="button" class="lnk" data-x="pickon">여러 개 고르기</button>') + "</div>"; on = true;
      if (!s.rows.length) { h += '<p class="empty">' + (s.id === "wk" ? "아직 주 차가 없습니다." : "비어 있습니다. 세트나 자료의 수정에서 위치를 여기로 고르면 옮겨집니다.") + "</p>"; return; }
      const wk = s.id === "wk", cs = colList(sid, s.id), C = colPut(cs), num = numSec(s.id); let no = 0;
      h += '<table class="t wk aw' + (wk ? "" : num ? " cols" : " cols nn") + '" style="--n:' + (C.length + 1) + '"><thead><tr>' + (wk ? "<th>주 차</th>" : num ? "<th>번호</th>" : "") + "<th>" + ({ wk: "강의", rng: "범위", exam: "시험", kj: "단원", lb: "단원" }[s.id] || "이름") + "</th><th>자료</th>" + C.map(function (c) { return "<th>" + esc(c.name) + "</th>"; }).join("") + "</tr></thead><tbody>" + s.rows.map(function (r) {
        const i = R.push(r) - 1, own = wk || r.key || !fixSec(s.id), it = r.z.length + r.d.length, ed = own && (it || !r.unit || s.id === "lb"), rm = own && (!r.unit || (it && s.id !== "lb"));
        const col = function (id) { return r.z.filter(function (z) { return colOf(z, cs) === id; }).map(function (z) { return zl(z, wk ? tileLab(z, r.topics) : colLab(z, s.id)); }).join("") + (id ? docs(id) : ""); }, docs = function (id) { return r.d.filter(function (d) { return colOf(d, cs, true) === id; }).map(function (d) { return dl(d, !wk || !!id); }).join(""); };
        return '<tr data-drop="' + i + '">' + (wk ? '<td class="w">' + (weekNum(r) || "") + "</td>" : num ? '<td class="w">' + (r.key && !r.all ? ++no : "") + "</td>" : "") + '<td class="lc' + (wk ? "" : " rn") + '"><div class="lec"><span class="tt">' + esc(wk ? r.title || "제목 없음" : koWeek(r.label || "")) + "</span>" + (wk ? '<span class="pf"><span>' + esc(String(r.prof || "").split(/\s*·\s*/).join(", ")) + "</span></span>" : r.sub ? '<span class="pf"><span>' + esc(r.sub) + "</span></span>" : "") + "</div>" +
          (pick || !ed ? "" : '<span class="ac"><button type="button" class="lnk" data-x="row" data-i="' + i + '">수정</button>' + (rm ? '<button type="button" class="lnk" data-x="delrow" data-i="' + i + '">삭제</button>' : "") + "</span>") + "</td>" +
          '<td class="ic">' + docs("") + add("up", i, "올리기") + "</td>" + C.map(function (c) { return '<td class="ic">' + col(c.id) + (own ? add("addset", i, c.id === "ex" ? "기출 세트 만들기" : "세트 만들기", c.id) : "") + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody></table>";
    });
    if (ED.subj[sid].kind === "label") h += '<p class="hint">학습, indication, 위치 찾기, 땡시의 문항은 그림에서 저절로 만들어지고 여기에서 고칠 수 없습니다.</p>';
    const gone = edSetsOf(sid).filter(function (z) { return z.del; }).map(function (z) { return ["set", z]; }).concat(edDocList().filter(function (d) { return d.del && d.subjectId === sid; }).map(function (d) { return ["doc", d]; })).sort(function (a, b) { return b[1].del - a[1].del; });
    if (gone.length) h += '<details class="fold" id="edGone"' + (edUI.gone ? " open" : "") + "><summary><b>지운 것</b><span class=\"hint\">" + gone.length + '개</span></summary><table class="t"><tbody>' + gone.map(function (g) {
      return '<tr><td class="when">' + fmtDay(g[1].del) + "</td><td>" + (g[0] === "doc" ? "자료" : "세트") + "</td><td>" + esc(koWeek((g[1].week ? g[1].week + " " : "") + g[1].title)) + (g[0] === "doc" ? " " + esc(edItemName("doc", g[1])) : g[1].ver ? " " + esc(g[1].ver) : "") + '</td><td class="acts"><button type="button" class="btn sm" data-x="back" data-k="' + g[0] + '" data-id="' + esc(g[1].id) + '">되살리기</button>' +
        (g[1].made ? '<button type="button" class="btn sm" data-x="purge" data-k="' + g[0] + '" data-id="' + esc(g[1].id) + '">완전히 지우기</button>' : "") + "</td></tr>";
    }).join("") + "</tbody></table></details>";
    h += pick ? '<div class="savebar edpk"><span class="ed-msg" id="edPkN"></span><button type="button" class="btn" data-x="mvall">옮기기</button><button type="button" class="btn" data-x="visall">공개 범위</button><button type="button" class="btn" data-x="tagall">이름 옆 표시</button><button type="button" class="btn" data-x="delall">삭제</button><button type="button" class="btn" data-x="pickoff">끝내기</button></div>'
      : "";
    body.innerHTML = koWeek(h);
    const gn = document.getElementById("edGone"); if (gn) gn.addEventListener("toggle", function () { edUI.gone = gn.open; });
    app.querySelector("[name=sid]").onchange = function (e) { edUI.sid = e.target.value; edUI.pick = null; renderAdmin("sets", true); };
    document.getElementById("admActs").onclick = function (e) {
      const b = e.target.closest("[data-g]"); if (!b) return;
      const g = b.dataset.g;
      if (g === "newsubj") edSubjBox("", again); else if (g === "subj") edSubjBox(sid, again); else if (g === "cats") edCatBox(sid, again); else if (g === "week") edWeekBox(sid, again); else if (g === "files") edUpBox({ sid: sid }, again); else edNewSet(sid);
    };
    const picked = function () { return Object.keys(pick || {}).map(function (k) { const i = k.indexOf(":"); return [k.slice(0, i), k.slice(i + 1)]; }).filter(function (p) { return edItem(p[0], p[1]); }); };
    const pn = function () { const e = document.getElementById("edPkN"), n = picked().length; if (!e) return; e.textContent = n ? n + "개 골랐습니다." : "옮기거나 지울 것을 고르세요."; Array.prototype.forEach.call(body.querySelectorAll(".edpk .btn:not([data-x=pickoff])"), function (b) { b.disabled = !n; }); };
    pn();
    body.onchange = function (e) { const k = e.target.dataset.pick; if (!k) return; if (e.target.checked) pick[k] = 1; else delete pick[k]; pn(); };
    edOn(body, function (x, b) {
      const id = b.dataset.id, r = R[+b.dataset.i], fin = function () { edUI.pick = null; again(); };
      if (x === "set") edSetView(id);
      else if (x === "cfg") edSetBox(id, again);
      else if (x === "doc") edDocBox(id, again);
      else if (x === "del") edTrash([[b.dataset.k, id]], b, again);
      else if (x === "row") edRowBox(sid, r, again);
      else if (x === "rows") edRowsBox(sid, r.sec, again);
      else if (x === "cols") edColsBox(sid, r.sec, again);
      else if (x === "delrow") edRowDel(sid, r, b, again);
      else if (x === "up") edUpBox(edPreOf(sid, r), again);
      else if (x === "addset") edNewSet(sid, r, b.dataset.col);
      else if (x === "back") edRun(b, null, function () { return edRestore(b.dataset.k, id); }, again, "되살렸습니다.");
      else if (x === "purge") edPurge(b.dataset.k, id, b, again);
      else if (x === "pickon") { edUI.pick = {}; again(); }
      else if (x === "pickoff") fin();
      else if (x === "delall") edTrash(picked(), b, fin);
      else if (x === "mvall") edMoveBox(sid, picked(), fin);
      else if (x === "tagall") edBox("이름 옆 표시", edTagFl("", picked().length + "개에 똑같이 붙입니다. 비우면 떼어 냅니다."), async function (f) { for (const p of picked()) await edPatch(p[0], p[1], { tag: f.elements.tag.value.trim() }); }, fin);
      else if (x === "visall") edBox("공개 범위", edFl(picked().length + "개의 공개 범위", edSel("vis", ED_VIS, "all")), async function (f) { for (const p of picked()) await edPatch(p[0], p[1], {}, f.elements.vis.value); }, fin);
    });
    const over = function (e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, "Files") >= 0 && e.target.closest("tr[data-drop]"); };
    body.ondragover = function (e) { const t = over(e); if (!t) return; e.preventDefault(); if (!t.classList.contains("drop-on")) { Array.prototype.forEach.call(body.querySelectorAll(".drop-on"), function (x) { x.classList.remove("drop-on"); }); t.classList.add("drop-on"); } };
    body.ondragleave = function (e) { const t = e.target.closest("tr[data-drop]"); if (t && !t.contains(e.relatedTarget)) t.classList.remove("drop-on"); };
    body.ondrop = function (e) { const t = over(e); if (!t) return; e.preventDefault(); t.classList.remove("drop-on"); edUpBox(edPreOf(sid, R[+t.dataset.drop]), again, e.dataTransfer.files); };
  }

  function edTagFl(v, hint) { return edFl("이름 옆 표시", '<input name="tag" maxlength="8" list="edTags" value="' + esc(v || "") + '" placeholder="없음"><datalist id="edTags"><option>베타</option><option>새 자료</option><option>수정 중</option></datalist>', hint || "예: 베타. 비우면 붙이지 않습니다."); }

  function edTrash(l, btn, done) {
    if (!l.length) return;
    const one = l.length === 1 && edItem(l[0][0], l[0][1]);
    if (!confirm((one ? "'" + koWeek(one.title) + (l[0][0] === "doc" ? " " + edItemName("doc", one) : one.ver && one.title.indexOf(one.ver) < 0 ? " " + one.ver : "") + "'" : l.length + "개") + "을(를) 지울까요? 이 화면 아래 '지운 것'에서 되살릴 수 있습니다.")) return;
    edRun(btn, null, async function () {
      for (const p of l) { const rid = edRid(p[0], p[1]), o = Object.assign({}, edData(rid)), v = edVis(rid); if (o.del) continue; edVisPut(rid, o, "none"); o.pv = v; o.del = Date.now(); await edSaveRow(rid, o); }
    }, done, "지웠습니다.");
  }
  function edRestore(k, id) {
    const rid = edRid(k, id), o = Object.assign({}, edData(rid)), v = o.pv || "all";
    delete o.del; delete o.pv; edVisPut(rid, o, v);
    return edSaveRow(rid, Object.keys(o).length ? o : null);
  }
  function edPurge(k, id, btn, done) {
    const x = edItem(k, id);
    if (!confirm("'" + x.title + "'" + (k === "doc" ? " 자료를 파일까지" : " 세트를 문항까지") + " 완전히 지울까요? 되돌릴 수 없습니다.")) return;
    edRun(btn, null, async function () {
      if (k === "doc") { const up = (edData("doc:" + id) || {}).up; await edSaveRow("doc:" + id, null); edDropFile(up); }
      else { if (ED.rows["quiz:" + id]) await edSaveRow("quiz:" + id, null); await edSaveRow("new:" + id, null); }
    }, done, "지웠습니다.");
  }

  function edPlaceOpts(sid, x, doc, both, up) {
    const secs = edGroups(sid), cur = x && (up ? x.sec : secOf(x, doc)), V = function (a) { return esc(JSON.stringify(a)); }, S = ED.subj[sid]; let hit = false;
    const fix = fixSec;
    const key = !x || !fix(cur) ? "" : doc ? (secs.some(function (s) { return s.id === cur && s.rows.some(function (r) { return r.key === x.at; }); }) ? x.at : "") : secKey(x) || ".";
    const star = function (a, name) { const v = JSON.stringify(a), on = !!x && x.pl === v; if (on) hit = true; return '<option value="' + esc(v) + '"' + (on ? " selected" : "") + ">" + name + "</option>"; };
    const opt = function (a, name) {
      const on = !hit && !!x && !x.pl && a[0] === cur && (fix(cur) ? a[3] === key : a[1] === (x.week || "") && a[2] === (x.part || "")); if (on) hit = true;
      return '<option value="' + V(a) + '"' + (on ? " selected" : "") + ">" + esc(koWeek(name)) + "</option>";
    };
    const h = secs.map(function (s) {
      let o = "";
      if (up && s.id === "wk") return "";
      if (fix(s.id)) {
        o = opt([s.id, "", "", doc && !both ? "" : "."], both ? "따로" : doc ? "맨 위에 따로" : "이 세트만 한 줄");
        s.rows.forEach(function (r) { if (r.key) o += opt([s.id, "", "", r.key], r.label); });
        o += star([s.id, "*", "", ""], "새 줄");
      } else {
        const ws = s.rows.filter(function (r) { return s.id === "wk" || r.week; }).map(function (r) { return [r.week, r.part, s.id === "wk" ? r.week + " " + (r.title || "") : r.week]; });
        if (s.id === "rng") (S.mixRanges || []).forEach(function (r) { const n = rangeName(r); if (!ws.some(function (w) { return w[0] === n; })) ws.push([n, "", n]); });
        ws.forEach(function (w) { o += opt([s.id, w[0], w[1], ""], w[2]); });
        if (s.id !== "wk") o += opt([s.id, "", "", ""], "줄 이름 없음");
        o += star([s.id, "*", "", ""], s.id === "wk" ? "새 주 차" : "새 줄");
      }
      return '<optgroup label="' + esc(koWeek(s.name)) + '">' + o + "</optgroup>";
    }).join("") + star(["+", "*", "", ""], "새 분류");
    return { h: h, hit: hit };
  }
  function edPlaceSel(sid, x, doc, both) {
    const p = edPlaceOpts(sid, x, doc, both);
    return edFl("위치", '<select name="place">' + (x && p.hit ? "" : '<option value="" selected>고르기</option>') + p.h + '</select><input name="pw" class="pw" hidden>');
  }
  function edStarPh(sec) { return sec === "wk" ? "주 차(숫자)" : sec === "+" ? "분류 이름" : numSec(sec) ? "단원 이름" : sec === "exam" ? "시험 이름" : "줄 이름"; }
  function edStar(sec, t) {
    if (!t) throw new Error(edStarPh(sec).replace(/ 이름$/, "") + (sec === "wk" ? "를 적어 주세요." : " 이름을 적어 주세요."));
    if (sec === "+") return { cat: t };
    return fixSec(sec) ? { sec: sec, week: "", part: "", at: "=" + t } : { sec: sec, week: t, part: "", at: "" };
  }
  async function edPlaceMake(sid, p) {
    if (!p || !p.cat) return p;
    const l = edCatList(sid), same = l.filter(function (c) { return c.n.trim() === p.cat; })[0], c = same || { id: "c" + Date.now().toString(36), n: p.cat, own: true };
    if (!same) { l.push(c); await edCatSave(sid, l); }
    return { sec: c.id, week: "", part: "", at: "" };
  }
  function edPlaceWire(f) {
    const s = f.elements.place, i = f.elements.pw;
    const up = function () { const v = s.value ? JSON.parse(s.value) : []; i.hidden = v[1] !== "*"; i.placeholder = edStarPh(v[0]); };
    s.addEventListener("change", function () { up(); if (!i.hidden) i.focus(); }); up();
  }
  function edPlaceGet(f, need) {
    const s = f.elements.place, d = Array.prototype.filter.call(s.options, function (o) { return o.defaultSelected; })[0];
    if (!s.value) { if (need) throw new Error("위치를 골라 주세요."); return null; }
    if (!need && d && d.value === s.value) return null;
    const v = JSON.parse(s.value);
    if (v[1] !== "*") return { sec: v[0], week: v[1], part: v[2], at: v[3] || "" };
    const t = f.elements.pw.value.trim();
    if (v[0] !== "wk") return edStar(v[0], t);
    const n = +(t.match(/^(\d{1,2})\s*(주\s*차)?$/) || [])[1]; if (!n) throw new Error("주 차를 숫자로 적어 주세요.");
    return { sec: "wk", week: n + "주차", part: "", at: "" };
  }
  function edPlacePatch(p, k, x) {
    if (!p) return {};
    if (!fixSec(p.sec)) return { sec: p.sec, week: p.week, part: p.part, at: "" };
    const o = { sec: p.sec, at: p.at }, home = k === "set" ? x.base || x.id : "";
    if (o.at === ".") o.at = k === "set" ? x.id : "";
    if (o.at === home) o.at = "";
    if (k === "doc" && !weekNum(x)) { o.week = ""; o.part = ""; }
    return o;
  }
  function edMoveBox(sid, l, done) {
    const doc = l.some(function (p) { return p[0] === "doc"; }), set = l.some(function (p) { return p[0] === "set"; });
    const f = edBox(l.length + "개 옮기기", edPlaceSel(sid, null, doc, doc && set) + ED_COLFL, async function (g) { const p = await edPlaceMake(sid, edPlaceGet(g, true)), v = g.elements.col.value; for (const x of l) await edPatch(x[0], x[1], Object.assign(edPlacePatch(p, x[0], edItem(x[0], x[1])), v ? { col: v === "-" ? "" : v } : {})); }, done, { ok: "옮기기" });
    edPlaceWire(f); edColWire(f, sid, null, doc && !set, [["", "그대로"]].concat(doc && !set ? [["-", "이름 아래"]] : []));
  }

  const ED_COLFL = '<div data-colw>' + edFl("표의 칸", '<select name="col"></select>') + "</div>";
  function edColWire(f, sid, x, doc, head, start) {
    const s = f.elements.col, w = f.querySelector("[data-colw]"), pl = f.elements.place, sec0 = x ? secOf(x, doc) : "";
    const paint = function () {
      const p = pl && pl.value ? JSON.parse(pl.value)[0] : "", sec = p || sec0, cs = colList(sid, sec), l = sec ? colPut(cs) : [];
      const o = (head || (doc ? [["", "이름 아래"]] : [])).concat(l.map(function (c) { return [c.id, c.name]; })), v = s.options.length ? s.value : start || (x ? colOf(x, cs, doc) : "");
      s.innerHTML = o.map(function (y) { return '<option value="' + esc(y[0]) + '">' + esc(y[1]) + "</option>"; }).join("");
      s.value = o.some(function (y) { return y[0] === v; }) ? v : x ? colOf(x, cs, doc) : o.length ? o[0][0] : ""; w.hidden = !l.length; s.dataset.was = x ? colOf(x, cs, doc) : "";
    };
    if (pl) pl.addEventListener("change", paint);
    paint();
  }
  function edColGet(f, x, doc) {
    const s = f.elements.col; if (f.querySelector("[data-colw]").hidden || s.value === s.dataset.was) return {};
    return { col: !doc && s.value === (x.exset || isExam(x) ? "ex" : "pr") ? "" : s.value };
  }
  function edColsBox(sid, sec, done) {
    const s = secList(sid).filter(function (x) { return x.id === sec; })[0], base = colBase(sec), l = colList(sid, sec).map(function (c) { return { id: c.id, n: c.name }; }), g = ED.subj[sid].grade, was = (layOf(sid).cols || {})[sec];
    const mates = s.own ? [] : edSubjList().filter(function (x) { return x.grade === g && x.id !== sid && secBase(x.id).some(function (b) { return b[0] === sec; }); });
    const save = async function (v, all) { for (const id of [sid].concat(all ? mates.map(function (x) { return x.id; }) : [])) await edLaySave(id, function (o) { o.cols = o.cols || {}; if (v) o.cols[sec] = v; else delete o.cols[sec]; }); };
    const f = edBox(s.name + " 칸 나눔", '<p class="hint">표에 이 차례로 놓입니다. 모든 줄에서 비어 있는 칸은 과목 화면에 나오지 않습니다.' + (sec === "wk" ? " 주 차별 표는 비어 있어도 나옵니다." : "") + '</p><div class="ords"></div>' + edFl("새 칸", '<div class="ed-row"><input name="cn" placeholder="예: 개념서, 쪽지시험"><button type="button" class="btn sm" data-c="add">더하기</button></div>', "세트나 자료의 수정에서 '표의 칸'으로 넣습니다.") +
      (mates.length ? '<label class="ck"><input type="checkbox" name="all">' + esc(sec === "lb" ? g + "의 그림 빈칸 과목" : g + " 과목") + " 모두에 똑같이 적용</label>" : "") + (was ? '<p><button type="button" class="lnk" data-c="def">원래대로</button></p>' : ""), function () {
      add(); l.forEach(function (c) { c.n = c.n.trim(); });
      if (l.some(function (c) { return !c.n; })) throw new Error("이름이 비어 있는 칸이 있습니다.");
      if (l.some(function (c, i) { return l.some(function (d, j) { return j < i && d.n === c.n; }); })) throw new Error("이름이 같은 칸이 있습니다.");
      if (!colPut(l).length) throw new Error("세트를 넣을 칸이 하나는 있어야 합니다.");
      const same = l.length === base.length && l.every(function (c, i) { return c.id === base[i].id && c.n === base[i].name; });
      return save(same ? null : l.map(function (c) { const b = base.filter(function (x) { return x.id === c.id; })[0]; return b && b.name === c.n ? { id: c.id } : { id: c.id, n: c.n }; }), f.elements.all && f.elements.all.checked);
    }, done);
    const box = f.querySelector(".ords"), paint = edOrder(box, l, function (c, i) { return '<input value="' + esc(c.n) + '" aria-label="칸 이름"><button type="button" class="lnk" data-c="rm" data-i="' + i + '">삭제</button>'; });
    box.edRead = function (i, el) { l[i].n = el.value; };
    const add = function () { const v = f.elements.cn.value.trim(); if (!v) return; const b = base.filter(function (x) { return x.name === v && !l.some(function (c) { return c.id === x.id; }); })[0]; l.push({ id: b ? b.id : "x" + Date.now().toString(36) + l.length, n: v }); f.elements.cn.value = ""; paint(); };
    f.elements.cn.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); add(); } };
    f.addEventListener("click", function (e) {
      const b = e.target.closest("[data-c]"); if (!b) return;
      if (b.dataset.c === "add") return add();
      if (b.dataset.c === "def") return edRun(b, f.querySelector(".ed-msg"), function () { return save(null, f.elements.all && f.elements.all.checked); }, function () { f.edClose(); done(); });
      const c = l[+b.dataset.i], cs = colList(sid, sec), gr = edGroups(sid).filter(function (x) { return x.id === sec; })[0], n = COL_AUTO.test(c.id) ? 0 : gr.rows.reduce(function (m, r) { return m + r.z.filter(function (z) { return colOf(z, cs) === c.id; }).length + r.d.filter(function (d) { return colOf(d, cs, true) === c.id; }).length; }, 0);
      if (n && !confirm("'" + c.n + "' 칸에 든 " + n + "개 가운데 세트는 남은 첫 칸으로, 자료는 이름 아래로 옮겨 보입니다. 칸을 지울까요?")) return;
      l.splice(+b.dataset.i, 1); paint();
    });
  }

  function edSubjBox(sid, done) {
    const nw = !sid, all = edSubjList(), base = nw ? { id: "", name: "", grade: settings.grade || GRADES[0], term: "", made: true } : ED.subj0.filter(function (s) { return s.id === sid; })[0], d = nw ? {} : edData("subj:" + sid) || {}, now = nw ? base : ED.subj[sid], mid = (now.mixRanges || []).filter(function (r) { return r.key === "mid"; })[0], m0 = mid ? mid.to : 0;
    const f = edBox(nw ? "새 과목" : "과목 설정", edFl("과목 이름", edIn("name", d.name || base.name)) + '<div class="two">' + edFl("학년", edSel("grade", GRADES.map(function (g) { return [g, g]; }), now.grade)) + edFl("학기", '<input name="term" list="edTerms" value="' + esc(now.term || "") + '" placeholder="예: 1학기"><datalist id="edTerms">' + all.map(function (s) { return s.term; }).filter(function (t, i, a) { return t && a.indexOf(t) === i; }).map(function (t) { return "<option>" + esc(t) + "</option>"; }).join("") + "</datalist>") + "</div>" + edTagFl(nw ? "" : now.tag) +
      (nw ? edFl("공개 범위", edSel("vis", ED_VIS, "me"), "자료나 세트를 넣기 전까지는 관리 화면에만 보입니다.") : edVisSel("subj:" + sid)) +
      (base.kind === "label" ? "" : edFl("중간고사 마지막 주 차", '<input type="number" name="mid" min="0" max="30" value="' + (m0 || "") + '">', "이 주 차까지 중간고사 범위로 묶고 랜덤 20문제도 나눕니다. 비우면 나누지 않습니다.")),
      async function (f) {
        const o = Object.assign({}, d), n = f.elements.name.value.trim(), g = f.elements.grade.value, t = f.elements.term.value.trim(), b = (base.mixRanges || []).filter(function (r) { return r.key === "mid"; })[0];
        if (!n) throw new Error("과목 이름을 적어 주세요.");
        if (all.some(function (s) { return s.id !== sid && s.name === n && s.grade === g; })) throw new Error("이 학년에 같은 이름의 과목이 있습니다.");
        if (base.made) { o.made = 1; o.name = n; o.grade = g; o.term = t; }
        else { const put = function (k, v) { if (v !== (base[k] || "")) o[k] = v; else delete o[k]; }; put("name", n); put("grade", g); if (t) put("term", t); else delete o.term; }
        const tg = f.elements.tag.value.trim(); if (tg === subjTag0(base)) delete o.tag; else o.tag = tg || "-";
        if (f.elements.mid) { const v = +f.elements.mid.value || 0; if (v === (b ? b.to : 0)) delete o.mid; else o.mid = v; }
        if (nw) { sid = "u" + Date.now().toString(36); if (window.QUIZ_VIS && window.QUIZ_VIS.make) await window.QUIZ_VIS.make(sid); edUI.sid = sid; edUI.pick = null; }
        edVisPut("subj:" + sid, o, f.elements.vis.value);
        return edSaveRow("subj:" + sid, Object.keys(o).length ? o : null);
      }, done, nw ? { ok: "만들기" } : base.made ? { foot: '<button type="button" class="lnk bad" data-x="rm">과목 삭제</button>' } : null);
    edOn(f, function (x, b) {
      if (x === "no") return f.edClose();
      if (x !== "rm") return;
      const n = edSetsOf(sid).length + edDocList().filter(function (d) { return d.subjectId === sid; }).length, msg = f.querySelector(".ed-msg");
      if (n) { msg.className = "ed-msg bad"; msg.textContent = "세트와 자료 " + n + "개를 먼저 완전히 지워 주세요."; return; }
      if (!confirm("'" + now.name + "' 과목을 지울까요?")) return;
      edRun(b, msg, async function () { if (edData("quiz:" + sid + "-LAY")) await edSaveRow("quiz:" + sid + "-LAY", null); await edSaveRow("subj:" + sid, null); }, function () { f.edClose(); edUI.sid = ""; done(); }, "지웠습니다.");
    });
  }
  function edOrder(box, l, html) {
    const paint = function () { box.innerHTML = l.map(function (x, i) { return '<div class="ordl"><span class="oi">' + html(x, i) + '</span><button type="button" class="btn sm" data-mv="-1" data-i="' + i + '"' + (i ? "" : " disabled") + ' aria-label="위로">▲</button><button type="button" class="btn sm" data-mv="1" data-i="' + i + '"' + (i + 1 < l.length ? "" : " disabled") + ' aria-label="아래로">▼</button></div>'; }).join(""); };
    paint();
    box.addEventListener("input", function (e) { const i = e.target.closest(".ordl"); if (i && box.edRead) box.edRead(Array.prototype.indexOf.call(box.children, i), e.target); });
    box.addEventListener("click", function (e) {
      const b = e.target.closest("[data-mv]"); if (!b) return;
      const i = +b.dataset.i, j = i + +b.dataset.mv; l.splice(j, 0, l.splice(i, 1)[0]); paint();
      const n = box.querySelector('[data-mv="' + b.dataset.mv + '"][data-i="' + j + '"]'); if (n && !n.disabled) n.focus();
    });
    return paint;
  }
  function edCatList(sid) { return secList(sid).map(function (s) { return { id: s.id, n: s.name, own: s.own }; }); }
  function edCatSave(sid, l) {
    const B = secBase(sid), def = function (id) { return (B.filter(function (b) { return b[0] === id; })[0] || [])[1]; }, same = l.length === B.length && l.every(function (c, i) { return c.id === B[i][0] && c.n.trim() === B[i][1]; });
    return edLaySave(sid, function (o) { o.cats = same ? [] : l.map(function (c) { const n = c.n.trim(); return n === def(c.id) ? { id: c.id } : { id: c.id, n: n }; }); });
  }
  function edRowsBox(sid, sec, done) {
    const s = edGroups(sid).filter(function (x) { return x.id === sec; })[0], l = s.rows.filter(function (r) { return r.key; });
    const f = edBox(s.name + " 줄 차례", '<div class="ords"></div>' + ((layOf(sid).rows || {})[sec] ? '<p><button type="button" class="lnk" data-c="def">원래 차례로</button></p>' : ""), function () {
      return edLaySave(sid, function (o) { o.rows = o.rows || {}; o.rows[sec] = l.map(function (r) { return r.key; }); });
    }, done);
    edOrder(f.querySelector(".ords"), l, function (r) { return esc(koWeek(r.label)); });
    const b = f.querySelector("[data-c=def]"); if (b) b.onclick = function () { edRun(b, f.querySelector(".ed-msg"), function () { return edLaySave(sid, function (o) { delete o.rows[sec]; }); }, function () { f.edClose(); done(); }); };
  }
  function edCatBox(sid, done) {
    const l = edCatList(sid);
    const f = edBox("분류", '<p class="hint">과목 화면에 이 차례로 보입니다. 비어 있는 분류는 다른 사람에게 보이지 않습니다.</p><div class="ords"></div>' + edFl("새 분류", '<div class="ed-row"><input name="cn" placeholder="예: 쪽지시험, 실습 자료"><button type="button" class="btn sm" data-c="add">더하기</button></div>'), function () {
      const cn = f.elements.cn.value.trim(); if (cn) l.push({ id: "c" + Date.now().toString(36), n: cn, own: true });
      if (l.some(function (c) { return !c.n.trim(); })) throw new Error("이름이 비어 있는 분류가 있습니다.");
      return edCatSave(sid, l);
    }, done);
    const box = f.querySelector(".ords"), paint = edOrder(box, l, function (c) { return '<input value="' + esc(c.n) + '" aria-label="분류 이름">' + (c.own ? '<button type="button" class="lnk" data-c="rm" data-id="' + c.id + '">삭제</button>' : ""); });
    box.edRead = function (i, el) { l[i].n = el.value; };
    const add = function () { const v = f.elements.cn.value.trim(); if (!v) return; l.push({ id: "c" + Date.now().toString(36), n: v, own: true }); f.elements.cn.value = ""; paint(); };
    f.elements.cn.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); add(); } };
    f.addEventListener("click", function (e) {
      const b = e.target.closest("[data-c]"); if (!b) return;
      if (b.dataset.c === "add") return add();
      const i = l.findIndex(function (c) { return c.id === b.dataset.id; }), n = edSetsOf(sid).concat(edDocList()).filter(function (x) { return x.sec === l[i].id && x.subjectId === sid; }).length;
      if (n && !confirm("이 분류에 든 " + n + "개는 원래 자리로 돌아갑니다. 분류를 지울까요?")) return;
      l.splice(i, 1); paint();
    });
  }
  function edWeekBox(sid, done) {
    edBox("새 주 차", '<div class="two">' + edFl("주 차", '<input type="number" name="week" min="1" max="30">') + edFl("교수", edIn("prof", "")) + "</div>" + edFl("강의 제목", edIn("title", "")) + '<p class="hint">자료나 세트를 넣기 전까지는 관리 화면에만 보입니다.</p>', function (f) {
      const n = +f.elements.week.value, t = f.elements.title.value.trim(); if (!(n >= 1 && n <= 30)) throw new Error("주 차를 1에서 30까지의 숫자로 적어 주세요.");
      if (!t) throw new Error("강의 제목을 적어 주세요.");
      const w = { week: n + "주차", t: t, p: f.elements.prof.value.trim() };
      if (edGroups(sid).filter(function (s) { return s.id === "wk"; })[0].rows.some(function (r) { return r.week === w.week; })) w.part = "p" + Date.now().toString(36);
      return edLaySave(sid, function (o) { o.weeks = (o.weeks || []).concat(w); });
    }, done, { ok: "만들기" });
  }
  function edRowBox(sid, r, done) {
    const wk = r.sec === "wk", fx = fixSec(r.sec), l = r.d.map(function (d) { return ["doc", d]; }).concat(r.z.map(function (z) { return ["set", z]; })), key0 = l.map(function (x) { return x[1].id; }).join();
    const f = edBox(wk ? "주 차 수정" : "줄 수정", (wk ? '<div class="two">' + edFl("주 차", '<input type="number" name="week" min="1" max="30" value="' + weekNum(r) + '">') + edFl("교수", edIn("prof", r.prof)) + "</div>" + edFl("강의 제목", edIn("title", r.title), l.length ? "제목이 같은 자료와 세트의 이름도 함께 바뀝니다." : "") : edFl("줄 이름", edIn("week", fx ? r.label : r.week))) +
      (l.length > 1 ? edFl("차례", '<div class="ords"></div>') : ""), async function () {
      const E = f.elements, v = E.week.value.trim(), p = {}; let part = r.part;
      if (wk) {
        const n = +v; if (!(n >= 1 && n <= 30)) throw new Error("주 차를 1에서 30까지의 숫자로 적어 주세요."); if (!E.title.value.trim()) throw new Error("강의 제목을 적어 주세요.");
        if (n !== weekNum(r)) { p.week = n + "주차"; part = edGroups(sid).filter(function (s) { return s.id === "wk"; })[0].rows.some(function (x) { return x.week === p.week; }) ? "p" + Date.now().toString(36) : ""; p.part = part; }
      } else if (fx) {
        if (!v) throw new Error("줄 이름을 적어 주세요.");
        if (v !== r.label && r.key.charAt(0) === "=") p.at = "=" + v;
      } else if (v !== r.week) p.week = v;
      const t = wk ? E.title.value.trim() : "", pf = wk ? E.prof.value.trim() : "";
      for (const x of l) {
        const o = Object.assign({}, p), y = x[1];
        if (wk && t !== r.title && r.topics.length < 2) { if (y.title === r.title) o.title = t; else if (topicOf(y.title) === topicOf(r.title) || topicOf(y.title) === r.topics[0]) o.title = t + y.title.slice(topicOf(y.title).length); }
        if (wk && pf !== r.prof && String(y.prof || "") === r.prof) o.prof = pf;
        if (Object.keys(o).length) await edPatch(x[0], y.id, o);
      }
      await edLaySave(sid, function (o) {
        if (fx && v !== r.label && !p.at) { const k = r.sec + ":" + r.key, hd = secHead(r.z, r.key); o.names = o.names || {}; if (v === secName0(sid, r.sec, hd, r.key)) delete o.names[k]; else o.names[k] = v; }
        const od = (o.rows || {})[r.sec], nk = fx ? p.at : p.week; if (od && nk) { const i = od.indexOf(r.key); if (i >= 0) od[i] = nk; }
        (o.weeks || []).forEach(function (w) { if (wk && w.week === r.week && (w.part || "") === r.part) { w.t = t; w.p = pf; if (p.week) { w.week = p.week; if (part) w.part = part; else delete w.part; } } });
        if (l.map(function (x) { return x[1].id; }).join() !== key0) { o.ord = o.ord || {}; l.forEach(function (x, i) { o.ord[x[1].id] = i; }); }
      });
    }, done);
    const box = f.querySelector(".ords"); if (box) edOrder(box, l, function (x) { return esc(koWeek(x[0] === "doc" ? edItemName("doc", x[1]) : wk ? tileLab(x[1], r.topics) + (exCol(x[1]) ? " (기출)" : "") : x[1].lab || x[1].title)); });
  }
  function edRowDel(sid, r, btn, done) {
    const l = r.d.map(function (d) { return ["doc", d.id]; }).concat(r.z.map(function (z) { return ["set", z.id]; }));
    if (l.length && !confirm("이 줄의 " + [r.d.length ? "자료 " + r.d.length + "개" : "", r.z.length ? "세트 " + r.z.length + "개" : ""].filter(Boolean).join(", ") + "를 모두 지울까요? '지운 것'에서 되살릴 수 있습니다.")) return;
    edRun(btn, null, async function () {
      for (const p of l) { const rid = edRid(p[0], p[1]), o = Object.assign({}, edData(rid)), v = edVis(rid); edVisPut(rid, o, "none"); o.pv = v; o.del = Date.now(); await edSaveRow(rid, o); }
      await edLaySave(sid, function (o) { o.weeks = (o.weeks || []).filter(function (w) { return !(w.week === r.week && (w.part || "") === r.part); }); });
    }, done, "지웠습니다.");
  }

  function edNewSet(sid, r, col) {
    const x = r ? { subjectId: sid, sec: r.sec, week: r.week, part: r.part, at: fixSec(r.sec) ? r.key || "" : "" } : null;
    const f = edBox("새 세트", edFl("제목", edIn("title", r && r.sec === "wk" && r.title ? r.title + " " + (r.z.filter(function (z) { return colOf(z, colList(sid, "wk")) === col; }).length + 1) + "회" : "")) + edPlaceSel(sid, x, false) + ED_COLFL + edFl("교수", edIn("prof", r && r.prof || "")), async function (f) {
      const t = f.elements.title.value.trim(); if (!t) throw new Error("제목을 적어 주세요.");
      const p = await edPlaceMake(sid, edPlaceGet(f)) || (x ? { sec: x.sec, week: x.week, part: x.part, at: x.at } : { sec: "", week: "", part: "", at: "" }), nid = sid + "-U" + Date.now().toString(36).toUpperCase(), o = { subjectId: sid, title: t, week: p.week, prof: f.elements.prof.value.trim(), questions: [] };
      if (p.sec) o.sec = p.sec; if (p.part) o.part = p.part; if (p.at && p.at !== ".") o.at = p.at; if (!f.querySelector("[data-colw]").hidden && f.elements.col.value !== "pr") o.col = f.elements.col.value;
      await edSaveRow("new:" + nid, o);
      return nid;
    }, function (nid) { edSetView(nid); }, { ok: "만들기" });
    edPlaceWire(f); edColWire(f, sid, null, false, null, col || (r && (r.sec === "exam" || r.sec === "kj") ? "ex" : "pr"));
  }
  function edSetBox(id, done) {
    const z = ED.quiz[id], wk = secOf(z) === "wk", rowz = edGroups(z.subjectId).reduce(function (a, s) { return a.concat(s.rows); }, []).filter(function (r) { return r.z.indexOf(z) >= 0; })[0];
    const f = edBox("세트 수정", '<div class="fcard"><div><b>' + liveIdx(z).length + '문항</b></div><div class="ed-row"><button type="button" class="btn sm" data-x="qs">문항 보기</button><button type="button" class="btn sm" data-x="imp">문항 올리기</button></div></div>' +
      edFl("제목", edIn("title", z.title)) + edPlaceSel(z.subjectId, z, false) + '<div class="two">' + edFl("칸에 보일 이름", edIn("lab", z.lab || "", rowz && wk ? tileLab(z, rowz.topics) : z.ver || "")) + edFl("교수", edIn("prof", z.prof)) + "</div>" +
      ED_COLFL + edTagFl(z.tag) + edFl("세트 설명", edTa("note", z.note || "", 2), "시작하기 전 화면에 보입니다.") + edVisSel("quiz:" + id),
      async function (g) {
        const E = g.elements, o = { prof: E.prof.value.trim(), note: E.note.value.trim(), lab: E.lab.value.trim(), tag: E.tag.value.trim() };
        if (!E.title.value.trim()) throw new Error("제목을 적어 주세요."); o.title = E.title.value.trim();
        return edPatch("set", id, Object.assign(o, edColGet(g, z), edPlacePatch(await edPlaceMake(z.subjectId, edPlaceGet(g)), "set", z)), E.vis.value);
      }, done, { foot: '<button type="button" class="lnk bad" data-x="rm">세트 삭제</button>' });
    edPlaceWire(f); edColWire(f, z.subjectId, z);
    edOn(f, function (x, b) {
      if (x === "no") return f.edClose();
      if (x === "rm") return edTrash([["set", id]], b, function () { f.edClose(); edUI.sid = z.subjectId; renderAdmin("sets", true); });
      f.edClose(); edSetView(id); if (x === "imp") edImport(id, function () { edSetView(id); });
    });
  }

  function edPreOf(sid, r) { return !r ? { sid: sid } : { sid: sid, sec: r.sec === "wk" ? "" : r.sec, at: fixSec(r.sec) ? r.key || "" : "", name: r.sec === "wk" ? "" : [secList(sid).filter(function (s) { return s.id === r.sec; })[0].name, r.label].filter(Boolean).join(" "), week: r.sec === "wk" ? String(weekNum(r) || "") : "", wk: r.sec === "wk" || fixSec(r.sec) ? "" : r.week, part: r.part, title: r.sec === "wk" ? r.title || "" : "", prof: r.sec === "wk" ? r.prof || "" : "" }; }
  function edUpBox(pre, done, files) {
    edUp.list = []; edUp.pre = pre;
    const s = ED.subj[pre.sid], where = s.name + (pre.week ? " " + pre.week + "주 차" : pre.name ? " " + pre.name : "") + (pre.title ? " " + pre.title : "");
    const f = edBox("자료 올리기", '<p class="ed-src">' + esc(koWeek(where)) + '</p><label class="drop"><input type="file" multiple><b>파일을 끌어다 놓거나 눌러서 고르세요</b><span>한 파일에 300MB까지</span></label><div id="edQ"></div>', function () {
      if (!edUp.list.length) throw new Error("올릴 파일을 골라 주세요.");
      return edUpGo().then(function (n) { edUp.pre = null; if (n) throw new Error(n + "개를 올리지 못했습니다."); });
    }, function () { edUp.list = []; done(); }, { ok: "올리기" });
    f.classList.add("wide"); edDropZone(f.querySelector(".drop"));
    if (files) edUpAdd(files);
  }

  const ED_CIRC = "①②③④⑤⑥⑦⑧⑨⑩";
  function edParseQs(text) {
    const qs = [], key = {}; let q = null, st = "";
    const push = function (f, t) { if (t.trim()) q[f] = q[f] ? q[f] + NL + t.trim() : t.trim(); };
    const opts = function (s) {
      const m = s.split(/(?=[①-⑩])/).filter(function (x) { return x.trim(); });
      m.forEach(function (x) { q.o.push(x.replace(/^[①-⑩]\s*/, "").trim()); });
    };
    String(text).replace(/\r/g, "").split("\n").forEach(function (raw) {
      const s = raw.replace(/\u00a0/g, " ").trim(); let m;
      if (!s) return;
      const pairs = s.replace(/^(정답|답)\s*[:：]?/, "").match(/\d{1,3}\s*[.):\-]?\s*[①-⑩]/g);
      if (pairs && pairs.length > 1 && !(q && st === "o" && /^[①-⑩]/.test(s))) { pairs.forEach(function (p) { const x = p.match(/^(\d+).*?([①-⑩])$/); key[+x[1]] = [ED_CIRC.indexOf(x[2])]; }); return; }
      if ((m = s.match(/^(?:문제\s*|문\s*|Q\s*)?(\d{1,3})\s*[.．]\s*(\D.*|)$/i)) && (!q || +m[1] === q.n + 1 || (st !== "x" && +m[1] > q.n && +m[1] < q.n + 4))) { q = { n: +m[1], q: "", o: [], x: "", c: "", tg: "", a: null, h: "" }; qs.push(q); st = "q"; push("q", m[2]); return; }
      if (!q) return;
      if ((m = s.match(/^\[?(?:정답|답)\]?\s*[:：.]?\s*(.+)$/)) && st !== "x") {
        const v = m[1].trim(), c = v.match(/[①-⑩]/g), d = q.o.length && /^[1-9](\s*,\s*[1-9])*(번)?$/.test(v) ? v.match(/\d/g) : null;
        if (c && q.o.length) q.a = c.map(function (x) { return ED_CIRC.indexOf(x); }); else if (d) q.a = d.map(function (x) { return +x - 1; }); else q.h = v;
        st = "a"; return;
      }
      if ((m = s.match(/^\[?(?:해설|풀이|설명)\]?\s*[:：.]?\s*(.*)$/))) { st = "x"; push("x", m[1]); return; }
      if ((m = s.match(/^\[?(?:기본 개념|개념)\]?\s*[:：]\s*(.*)$/))) { st = "c"; push("c", m[1]); return; }
      if ((m = s.match(/^\[?함께 알기\]?\s*[:：]\s*(.*)$/))) { st = "tg"; push("tg", m[1]); return; }
      if (st === "q" || st === "o") {
        if (/^[①-⑩]/.test(s)) { st = "o"; return opts(s); }
        if ((m = s.match(/^\(?([1-9])\)\s*(.+)$/)) && +m[1] === q.o.length + 1) { st = "o"; q.o.push(m[2].trim()); return; }
        if (st === "o") { q.o[q.o.length - 1] += " " + s; return; }
        return push("q", s);
      }
      if (st === "a") st = "x";
      push(st, s);
    });
    qs.forEach(function (x) { if (!x.a && key[x.n]) x.a = key[x.n]; });
    return qs;
  }
  function edQProblem(x) { return !x.q ? "발문 없음" : x.o.length === 1 ? "선지가 하나뿐" : x.o.some(function (o, i) { return !o || x.o.indexOf(o) !== i; }) ? "빈 선지나 같은 선지" : x.o.length ? (!x.a || !x.a.length ? "정답 없음" : x.a.some(function (a) { return a < 0 || a >= x.o.length; }) ? "정답 번호가 선지에 없음" : "") : !x.h ? "선지와 답 없음" : ""; }
  function edQOf(x, exam, n) {
    const l = x.x ? x.x.split(NL) : [], a = (x.a || []).slice().sort(function (p, q) { return p - q; });
    if (exam) { const r = { n: n, q: x.q, o: x.o, a: a, h: x.o.length ? a.map(function (k) { return CIRCLED[k]; }).join("") : x.h, x: (x.c ? ["# 기본 개념"].concat(x.c.split(NL)) : []).concat(l, x.tg ? x.tg.split(NL).map(function (t) { return "+ " + t; }) : []) }; if (!x.o.length) r.t = "self"; else if (a.length > 1) r.t = "multi"; return r; }
    const e = (x.o.length ? x.o : [0]).map(function () { return ["", null, ""]; }), rest = []; let k = -1;
    l.forEach(function (s) { const c = ED_CIRC.indexOf(s.charAt(0)); if (c >= 0 && c < x.o.length) { k = c; e[k][0] = s.slice(1).trim(); } else if (k >= 0) e[k][0] += NL + s; else rest.push(s); });
    if (rest.length) { const t = a.length ? a[0] : 0; e[t][0] = rest.join(NL) + (e[t][0] ? NL + e[t][0] : ""); }
    const r = { q: x.q, o: x.o, a: a.length === 1 ? a[0] : a, c: x.c, e: e };
    if (!x.o.length) { r.t = "self"; r.h = x.h; r.a = []; } else if (a.length > 1) r.t = "multi";
    if (x.tg) r.tg = x.tg.split(NL);
    return r;
  }
  async function edDocxText(file) {
    const u = new Uint8Array(await file.arrayBuffer()), v = new DataView(u.buffer); let p = u.length - 22;
    while (p >= 0 && v.getUint32(p, true) !== 0x06054b50) p--;
    if (p < 0) throw new Error("docx 파일을 읽지 못했습니다.");
    let c = v.getUint32(p + 16, true);
    for (let i = v.getUint16(p + 10, true); i > 0; i--) {
      const nl = v.getUint16(c + 28, true), nm = new TextDecoder().decode(u.subarray(c + 46, c + 46 + nl));
      if (nm === "word/document.xml") {
        const at = v.getUint32(c + 42, true), s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u.subarray(s, s + v.getUint32(c + 20, true));
        const xml = await new Response(v.getUint16(c + 10, true) ? new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")) : new Blob([raw])).text();
        return Array.prototype.map.call(new DOMParser().parseFromString(xml, "application/xml").getElementsByTagName("w:p"), function (w) {
          return Array.prototype.map.call(w.getElementsByTagName("*"), function (n) { return n.nodeName === "w:t" ? n.textContent : n.nodeName === "w:br" ? "\n" : n.nodeName === "w:tab" ? " " : ""; }).join("");
        }).join("\n");
      }
      c += 46 + nl + v.getUint16(c + 30, true) + v.getUint16(c + 32, true);
    }
    throw new Error("docx 파일에 본문이 없습니다.");
  }
  function edImport(id, done) {
    const z = ED.quiz[id], ex = ["1. 발문", "① 선지", "② 선지", "정답: ②", "해설: 해설 글"].join("\n");
    const f = edBox("문항 올리기", '<p class="impf"><label class="btn sm">txt, docx 파일 고르기<input type="file" accept=".txt,.docx" hidden></label></p>' + edFl("또는 붙여 넣기", '<textarea name="to" rows="14" placeholder="' + esc(ex) + '"></textarea>', "그림은 올린 뒤 문항 수정에서 넣습니다. Word의 자동 번호는 파일에 글자로 들어 있지 않으니, 문항을 못 찾으면 붙여 넣으세요.") + '<div class="imp"></div>', function () {
      const l = edParseQs(f.elements.to.value), bad = l.filter(edQProblem);
      if (!l.length) throw new Error("문항을 찾지 못했습니다.");
      if (bad.length) throw new Error("고칠 문항이 " + bad.length + "개 있습니다.");
      const n = z.questions.length;
      return edPutQs(id, function (qs) { return qs.concat(l.map(function (x, i) { return edQOf(x, isExam(z), n + i + 1); })); });
    }, done, { ok: "올리기" });
    f.classList.add("wide");
    const show = function () {
      const l = edParseQs(f.elements.to.value), box = f.querySelector(".imp"), bad = l.filter(edQProblem); f.querySelector(".ed-msg").textContent = "";
      box.innerHTML = f.elements.to.value.trim() ? "<p><b>" + l.length + "문항</b>" + (bad.length ? ', <span class="bad">고칠 문항 ' + bad.length + "개</span>" : "") + "</p>" + (l.length ? '<table class="t"><tbody>' + bad.concat(l.filter(function (x) { return bad.indexOf(x) < 0; })).slice(0, 60).map(function (x) {
        const w = edQProblem(x); return '<tr><td class="n">' + x.n + '</td><td><div class="cl">' + esc(x.q.split(NL)[0]) + "</div></td><td>" + (w ? '<span class="bad">' + w + "</span>" : x.o.length ? "선지 " + x.o.length + ", 정답 " + x.a.map(function (k) { return CIRCLED[k]; }).join("") : "주관식") + "</td></tr>";
      }).join("") + "</tbody></table>" : "") : "";
    };
    f.elements.to.addEventListener("input", show);
    f.querySelector("[type=file]").onchange = function (e) {
      const file = e.target.files[0], msg = f.querySelector(".ed-msg"); if (!file) return; e.target.value = "";
      (/\.docx$/i.test(file.name) ? edDocxText(file) : file.text()).then(function (t) { f.elements.to.value = t.trim(); msg.textContent = ""; show(); }, function (er) { msg.textContent = String(er && er.message || er); msg.className = "ed-msg bad"; });
    };
  }
  function edPutQs(id, fn) {
    const rid = "new:" + id, d = edData(rid) || {}, k = ED.quiz[id].made ? "questions" : "more", o = Object.assign({}, d); o[k] = fn((d[k] || []).slice());
    return edSaveRow(rid, o[k].length || k === "questions" ? o : null);
  }
  const SRS_STEPS = [1, 3, 7, 14], SRS_N = [5, 10, 15, 20, 30];
  function cfg(k, def) { const x = marks.cfg[k]; return x && x.v !== undefined ? x.v : def; }
  function setCfg(k, v) { marks.cfg[k] = { v: v, t: Date.now() }; save(KEY.marks, marks); Sync.progressDirty(); }
  function srsOn() { return !!cfg("srs", 1); }
  function srsN() { return cfg("srsN", 10); }
  function dayOf(ts) { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function addDays(day, n) { const d = new Date(day); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); }
  function examDay(sid) { const v = cfg("exam:" + sid, ""); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? ymdDate(v).getTime() : 0; }
  function srsState(ev, wex, exam) {
    let s = null;
    const due = function (day, step) {
      let d = addDays(day, SRS_STEPS[step]);
      if (exam) { const last = addDays(exam, -1); if (day < last && d > last) d = last; }
      return d;
    };
    ev.forEach(function (e) {
      if (e.ts <= wex) return;
      const day = dayOf(e.ts), inTime = !!s && day >= s.due;
      if (!e.ok) s = { step: 0, due: due(day, 0), last: inTime ? day : (s ? s.last : 0), ask: 0, wrongTs: e.ts };
      else if (inTime) {
        if (s.step === 3) s.ask = e.ts;
        s.step = Math.min(3, s.step + 1); s.due = due(day, s.step); s.last = day;
      }
    });
    return s;
  }
  function srsAll(h, st) {
    const ev = {}, today = dayOf(Date.now()), list = [], ask = [];
    let done = 0;
    h.slice().sort(function (a, b) { return a.ts - b.ts; }).forEach(function (a) {
      (a.items || []).forEach(function (it) { if (st[it.key] && st[it.key].wrong) (ev[it.key] = ev[it.key] || []).push({ ts: a.ts, ok: !!it.correct }); });
    });
    Object.keys(ev).forEach(function (k) {
      if (!inWrong(k, st[k])) return;
      const r = isOff(k) ? null : qByKey(k);
      if (!r) return;
      const ex = examDay(r.quiz.subjectId);
      if (ex && today > ex) return;
      const s = srsState(ev[k], wexAt(k), ex), m = marks.srs[k];
      if (!s) return;
      if (s.last === today) done++;
      if (m && m.g && m.at > s.wrongTs) return;
      if (s.ask && !(m && m.at >= s.ask)) ask.push({ key: k, r: r, s: s });
      if (s.due <= today) list.push({ key: k, r: r, s: s, n: st[k].wrong, late: Math.round((today - s.due) / 864e5) });
    });
    list.sort(function (a, b) { return (b.n * 3 + b.late) - (a.n * 3 + a.late) || sOrd(a.r.quiz.subjectId) - sOrd(b.r.quiz.subjectId) || weekSort(a.key, b.key); });
    return { today: list.slice(0, Math.max(0, srsN() - done)), late: list.length, done: done, ask: ask };
  }
  function srsOf(V) { return V.srs || (V.srs = srsAll(V.h, statsOf(V))); }
  function srsDecide(key, g) { const t = Date.now(); marks.srs[key] = { g: g ? 1 : 0, at: t, t: t }; save(KEY.marks, marks); Sync.progressDirty(); }
  function stemLine(r) { return fmt(stemOf(qStem(r.q).replace("[공통 지문] ", ""))); }
  function srcOf(r) { return (SUBJ[r.quiz.subjectId] ? esc(SUBJ[r.quiz.subjectId].name) + " " : "") + esc(koWeek((/^\d/.test(r.quiz.week || "") ? r.quiz.week + " " : "") + srcShort(r))); }

  function todayHTML(V) {
    const S = srsOf(V), n = S.today.length;
    let h = "";
    if (S.ask.length) {
      h += '<div class="gask"><div class="sh">14일 뒤에도 맞힌 문항입니다. 오늘 복습에서 졸업할까요?</div>' + S.ask.slice(0, 10).map(function (x) {
        return '<div class="r"><span class="wt">' + stemLine(x.r) + '<span class="src">' + srcOf(x.r) + "</span></span>" +
          '<button type="button" class="btn sm" data-act="srsg" data-key="' + esc(x.key) + '" data-v="1">졸업</button>' +
          '<button type="button" class="btn sm" data-act="srsg" data-key="' + esc(x.key) + '" data-v="0">계속 복습</button></div>';
      }).join("") + "</div>";
    }
    h += '<div class="count"><div class="gap"><b>' + (n ? "오늘 " + n + "문항" : S.done ? "오늘 복습을 마쳤습니다" : "오늘 볼 문항이 없습니다") + "</b>" +
      (S.done ? "<span>오늘 푼 것 " + S.done + "</span>" : "") + (S.late > n ? "<span>다음 날로 넘어갈 것 " + (S.late - n) + "</span>" : "") + "</div>" +
      '<span class="acts"><button class="btn primary" data-act="srsrun"' + (n ? "" : " disabled") + ">풀기</button></span></div>";
    if (n) {
      h += '<table class="t td"><tbody>' + S.today.map(function (x) {
        const open = !!rvOpen[x.key];
        return '<tr class="qrow' + (open ? " open" : "") + '"><td class="stem"><button type="button" class="qx" data-act="rvopen" data-key="' + esc(x.key) + '" aria-expanded="' + open + '"><span class="s1">' + stemLine(x.r) + '</span><span class="src">' + srcOf(x.r) + "</span></button></td>" +
          '<td class="num badw">' + x.n + '회</td><td class="ld">' + SRS_STEPS[x.s.step] + "일 간격</td></tr>" +
          (open ? '<tr class="qdet"><td colspan="3">' + qDetailHTML(x.key) + "</td></tr>" : "");
      }).join("") + "</tbody></table>";
    }
    const st = statsOf(V), sids = subjIds().filter(function (id) {
      return Object.keys(st).some(function (k) { const r = st[k].wrong && qByKey(k); return r && r.quiz.subjectId === id; });
    });
    h += '<details class="ov-how srsset"' + (settings.srsSet ? " open" : "") + '><summary>오늘 복습 설정</summary><div class="optg">' +
      '<div class="k">하루 문항</div><div><select data-srs="n" aria-label="하루 문항 수">' + SRS_N.map(function (x) { return '<option value="' + x + '"' + (x === srsN() ? " selected" : "") + ">" + x + "문항</option>"; }).join("") + "</select></div>" +
      '<div class="k">시험일</div><div class="dates srsex">' + (sids.length ? sids.map(function (id) {
        return "<label>" + esc(SUBJ[id].name) + ' <input type="date" data-srs="exam" data-sid="' + id + '" value="' + esc(cfg("exam:" + id, "")) + '"></label>';
      }).join("") : '<span class="hint">틀린 문항이 생기면 과목마다 정할 수 있습니다.</span>') + "</div>" +
      '<div class="k">간격</div><div>틀리면 1일 뒤, 맞힐 때마다 3일, 7일, 14일 뒤에 나옵니다. 시험일을 넣으면 시험 전날까지 한 번 더 나오고, 시험이 끝난 과목은 빠집니다.</div>' +
      '<div class="k">끄기</div><div><button type="button" class="btn sm" data-act="srson" data-v="0">오늘 복습 끄기</button></div></div></details>';
    return h;
  }

  const WEAK_MIN = 4, WEAK_PCT = 0.6;
  function secTable(id, maxPage) {
    const T = (window.QUIZ_SECTIONS || {})[id];
    if (T) return T;
    if (maxPage <= 12) return [[1, ""]];
    const n = Math.min(6, Math.ceil(maxPage / 12)), out = [];
    for (let i = 0; i < n; i++) out.push([Math.floor(i * maxPage / n) + 1, ""]);
    return out;
  }
  function pageRef(quiz, p) {
    if (p === null || p === undefined || p === "") return null;
    const m = String(p).match(/^(?:([^:]+):)?(\d+)$/);
    if (!m) return null;
    return { id: m[1] ? (m[1].indexOf("-") > 0 ? m[1] : quiz.subjectId + "-" + m[1]) : quiz.id, p: +m[2] };
  }
  function qPage(quiz, q) {
    if (q.sx) {
      const c = {}; let best = null;
      q.sx.forEach(function (s) { const r = pageRef(quiz, s[3]); if (!r) return; const k = r.id + ":" + r.p; c[k] = (c[k] || 0) + 1; if (!best || c[k] > c[best.id + ":" + best.p]) best = r; });
      return best;
    }
    const e = q.e || [], a = answerSet(q)[0], main = e[typeof a === "number" ? a : 0];
    if (main && main[1]) return pageRef(quiz, main[1]);
    const any = e.filter(function (x) { return x && x[1]; })[0];
    return any ? pageRef(quiz, any[1]) : null;
  }
  let SEC = null;
  function secIndex() {
    if (SEC) return SEC;
    const refs = [], max = {};
    BANK.forEach(function (qz) {
      if (isExam(qz)) return;
      qz.questions.forEach(function (q, i) {
        const r = qz.off && qz.off[i] ? null : qPage(qz, q);
        if (!r) return;
        refs.push([qz.id + "#" + i, r]); max[r.id] = Math.max(max[r.id] || 0, r.p);
      });
    });
    SEC = { of: {}, by: {} };
    refs.forEach(function (x) {
      const r = x[1], T = secTable(r.id, max[r.id]);
      let i = 0;
      while (i + 1 < T.length && T[i + 1][0] <= r.p) i++;
      const k = r.id + "/" + i;
      const o = SEC.by[k] || (SEC.by[k] = { k: k, sid: r.id.split("-")[0], id: r.id, from: T[i][0], to: i + 1 < T.length ? T[i + 1][0] - 1 : max[r.id], name: T[i][1], keys: [] });
      o.keys.push(x[0]); SEC.of[x[0]] = k;
    });
    return SEC;
  }
  function secWhere(o) {
    const qz = BY_ID[o.id] || DOCS[o.id], w = qz ? koWeek(qz.week) : o.id.split("-")[1];
    return (SUBJ[o.sid] ? SUBJ[o.sid].name + " " : "") + w + " " + (o.to > o.from ? o.from + "~" + o.to : o.from) + "쪽";
  }
  function secName(o) {
    const qz = BY_ID[o.id] || DOCS[o.id];
    return o.name || (qz ? topicOf(qz.title) : o.id);
  }
  function weakRows(h) {
    const X = secIndex(), last = {}, by = {}, today = dayOf(Date.now());
    h.slice().sort(function (a, b) { return a.ts - b.ts; }).forEach(function (a) { (a.items || []).forEach(function (it) { if (X.of[it.key]) last[it.key] = !!it.correct; }); });
    Object.keys(last).forEach(function (k) {
      const o = X.by[X.of[k]], ex = examDay(o.sid);
      if (ex && today > ex) return;
      const w = by[o.k] || (by[o.k] = { o: o, n: 0, ok: 0, wrong: [] });
      w.n++; if (last[k]) w.ok++; else w.wrong.push(k);
    });
    return Object.keys(by).map(function (k) { return by[k]; });
  }
  function weakHTML(V) {
    const all = weakRows(V.h), sid = settings.weakSubj || "all", every = !!settings.weakAll;
    const sids = subjIds().filter(function (id) { return all.some(function (w) { return w.o.sid === id; }); });
    let rows = all.filter(function (w) { return sid === "all" || sids.indexOf(sid) < 0 || w.o.sid === sid; });
    const weak = rows.filter(function (w) { return w.n >= WEAK_MIN && w.ok / w.n < WEAK_PCT; })
      .sort(function (a, b) { return a.ok / a.n - b.ok / b.n || b.n - a.n; });
    rows = every ? rows.slice().sort(function (a, b) { return sOrd(a.o.sid) - sOrd(b.o.sid) || weekSort(a.o.keys[0], b.o.keys[0]) || (a.o.id < b.o.id ? -1 : a.o.id > b.o.id ? 1 : a.o.from - b.o.from); }) : weak.slice(0, 5);
    const tg = function (v, on, label) { return '<button type="button" data-act="weakall" data-v="' + v + '" class="' + (on ? "on" : "") + '" aria-pressed="' + on + '">' + label + "</button>"; };
    let h = '<div class="filters"><select data-weak="subj" aria-label="과목"><option value="all">전체 과목</option>' + sids.map(function (id) {
        return '<option value="' + id + '"' + (sid === id ? " selected" : "") + ">" + esc(SUBJ[id].name) + "</option>";
      }).join("") + '</select><div class="seg">' + tg(0, !every, "약한 단원") + tg(1, every, "푼 단원 모두") + "</div></div>";
    if (!rows.length) return h + '<p class="empty">' + (all.length ? "약한 단원이 없습니다. " : "") + WEAK_MIN + "문항 이상 푼 단원 가운데 정답률이 60%보다 낮은 곳이 나옵니다.</p>";
    h += '<div class="table-wrap"><table class="t wku"><thead><tr><th>단원</th><th class="num">맞힘</th><th class="num">정답률</th><th></th></tr></thead><tbody>' + rows.map(function (w) {
      const p = Math.round(w.ok / w.n * 100), low = w.n >= WEAK_MIN && w.ok / w.n < WEAK_PCT;
      return '<tr><td><b>' + esc(secName(w.o)) + '</b><span class="src">' + esc(secWhere(w.o)) + "</span></td>" +
        '<td class="num">' + w.ok + " / " + w.n + '</td><td class="num' + (low ? " badw" : "") + '">' + p + "%</td>" +
        '<td class="acts">' + (w.wrong.length ? '<button type="button" class="btn sm" data-act="weakrun" data-k="' + esc(w.o.k) + '" data-v="wrong">틀린 ' + w.wrong.length + "문항</button>" : "") +
        '<button type="button" class="btn sm" data-act="weakrun" data-k="' + esc(w.o.k) + '" data-v="all">전체 ' + w.o.keys.length + "문항</button></td></tr>";
    }).join("") + "</tbody></table></div>";
    return h + '<p class="lbnote">문항마다 가장 최근 답으로 셉니다. 근거 쪽이 없는 기출 시험은 들어가지 않습니다.</p>';
  }
  function weakRun(k, what) {
    const o = secIndex().by[k];
    if (!o) return;
    const w = what === "wrong" ? weakRows(history()).filter(function (x) { return x.o.k === k; })[0] : null;
    rvSolve((w ? w.wrong : o.keys).slice());
  }

  function qWeekKey(r) { return isExam(r.quiz) ? "x" : r.quiz.kind === "label" ? "l" : String(weekNum(r.quiz)); }
  function wkName(w, short) { return w === "x" ? "기출 시험" : w === "l" ? "그림" : short ? w : w + "주 차"; }
  function wkNum(w) { return w === "x" ? 999 : w === "l" ? 998 : +w; }
  let bankOrder = null;
  function qOrd(k) {
    if (!bankOrder) { bankOrder = {}; BANK.forEach(function (z, i) { bankOrder[z.id] = i; }); }
    const r = qByKey(k);
    return (bankOrder[r.quiz.id] || 0) * 1000 + r.idx;
  }
  function weekSort(a, b) {
    const wa = qWeekKey(qByKey(a)), wb = qWeekKey(qByKey(b));
    const na = wkNum(wa), nb = wkNum(wb);
    return na - nb || qOrd(a) - qOrd(b);
  }
  function srcShort(r) {
    const qz = r.quiz;
    if (qz.kind === "label") return window.QuizLabel ? window.QuizLabel.src(r) : "";
    if (qz.kj) return "기초의학종합평가 " + qNumLabel(r) + (qz.ver === "Claude 보완" ? " (Claude 보완)" : "");
    if (isExam(qz)) return examShort(qz) + " " + qNumLabel(r) + (qz.ver && /보완/.test(qz.ver) ? " (Claude 보완)" : "");
    if (qz.exset) return (qz.exScope && qz.exScope !== "none" ? "기출 " + exsetLabel(qz) : topicOf(qz.title) + " 기출") + " " + qNumLabel(r);
    return "연습 " + (roundLabel(qz) || topicOf(qz.title)) + " " + qNumLabel(r);
  }
  function qDetailHTML(key, keys) {
    const r = keys ? figIn(qByKey(key), key, keys, true) : qByKey(key), q = r.q, order = range(q.o.length), t = qType(q);
    let h = isExam(r.quiz) ? examStemHTML(r, esc(String(keys ? keys.indexOf(key) + 1 : r.quiz.kj ? q.n : q.label || q.n)))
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
  let rvTab = "today", rvMax = 30;
  const rvOpen = {};
  function rvState() {
    const f = settings.rv = Object.assign({ w: 1, s: 1, week: "all", cnt: "all", sort: "date", ty: "all" }, settings.rv || {});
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
        const rq = qByKey(it.key), qz = rq && rq.quiz;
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
    route("review/" + rvTab + (rvSubj !== "all" ? "/" + rvSubj : ""));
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
    const tab = !srsOn() && rvTab === "today" ? "all" : rvTab;
    main += '<div class="filters rvtabs"><div class="seg">' + [["today", "오늘 복습"], ["weak", "약한 단원"], ["all", "전체 오답"]].filter(function (x) { return x[0] !== "today" || srsOn(); }).map(function (x) {
      return '<button type="button" data-act="rvtab" data-v="' + x[0] + '" class="' + (tab === x[0] ? "on" : "") + '" aria-pressed="' + (tab === x[0]) + '">' + x[1] + "</button>";
    }).join("") + '</div><span class="sp"></span>' + (srsOn() ? "" : '<button type="button" class="btn sm" data-act="srson" data-v="1">오늘 복습 켜기</button>') + "</div>";
    if (tab !== "all") return setShell(V, "review", main + (tab === "today" ? todayHTML(V) : weakHTML(V)));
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
      const allW = pool.filter(function (x) { return x.w; }), isFig = function (x) { return x.r.quiz.kind === "label"; };
      const nF = allW.filter(isFig).length, ty = nF && nF < allW.length ? f.ty : "all";
      rows = allW.filter(function (x) { return ty === "all" || (ty === "fig") === isFig(x); });
      main += '<div class="hd"><h2>오답 ' + rows.length + "문항</h2>" + sortHTML + "</div>" +
        (nF && nF < allW.length ? '<div class="filters"><div class="seg">' + tg("rvty", "all", ty === "all", "전체 " + allW.length) + tg("rvty", "q", ty === "q", "강의 문제 " + (allW.length - nF)) + tg("rvty", "fig", ty === "fig", "그림 " + nF) + "</div></div>" : "");
    } else {
      scopeAll = pool.filter(function (x) { return x.r.quiz.subjectId === rvSubj; });
      const wks = scopeAll.map(function (x) { return qWeekKey(x.r); }).filter(function (w, i, a) { return a.indexOf(w) === i; })
        .sort(function (a, b) { return wkNum(a) - wkNum(b); });
      if (f.week !== "all" && wks.indexOf(f.week) < 0) f.week = "all";
      const scope = scopeAll.filter(function (x) { return f.week === "all" || qWeekKey(x.r) === f.week; });
      const nW = scope.filter(function (x) { return x.w; }).length, nS = scope.filter(function (x) { return x.star; }).length;
      rows = scope.filter(function (x) { return (f.w && x.w) || (f.s && x.star); });
      main += '<div class="hd"><h2>' + esc(SUBJ[rvSubj].name) + '<button type="button" class="lnk" data-act="rvsubj" data-sid="all">전체 과목</button></h2>' + sortHTML + "</div>" +
        '<div class="filters"><div class="seg multi">' + tg("rvk", "w", f.w, "오답 " + nW) + tg("rvk", "s", f.s, "★ " + nS) + "</div>" +
        '<select data-rv="week" aria-label="주 차"><option value="all">주 차 전체</option>' + wks.map(function (w) {
          return '<option value="' + w + '"' + (f.week === w ? " selected" : "") + ">" + wkName(w) + "</option>";
        }).join("") + "</select></div>";
    }
    rows.sort(rvSortFn(f.sort));
    Object.keys(rvSel).forEach(function (k) { if (!rows.some(function (x) { return x.key === k; })) delete rvSel[k]; });
    if (rvUndo) main += '<div class="undo">오답에서 ' + rvUndo.keys.length + '문항을 뺐습니다. <button type="button" class="lnk" data-act="rvundo">되돌리기</button></div>';
    if (!rows.length) main += '<p class="empty">' + (one ? (scopeAll.length ? "고른 조건에 맞는 문항이 없습니다." : "이 과목은 이 기간에 틀린 문항과 ★ 문항이 없습니다.") : "이 기간에 틀린 문항이 없습니다.") + "</p>";
    else {
      const nsel = Object.keys(rvSel).length;
      main += '<div class="table-wrap"><table class="t rv"><thead><tr><th class="cb"><input type="checkbox" data-rvall aria-label="모두 고르기"' + (nsel && nsel === Math.min(rvMax, rows.length) ? " checked" : "") + "></th>" +
        '<th class="wc">주 차</th><th>문항</th><th class="num">틀림</th><th class="ld">마지막 오답</th><th>★</th><th class="xc"></th></tr></thead><tbody>' +
        rows.slice(0, rvMax).map(function (x) {
          const k = x.key, open = !!rvOpen[k];
          return '<tr class="qrow' + (open ? " open" : "") + '"><td class="cb"><input type="checkbox" data-rvsel="' + esc(k) + '"' + (rvSel[k] ? " checked" : "") + ' aria-label="고르기"></td>' +
            '<td class="wc">' + (isExam(x.r.quiz) ? "기출" : x.r.quiz.kind === "label" ? "그림" : weekNum(x.r.quiz) || "") + "</td>" +
            '<td class="stem"><button type="button" class="qx" data-act="rvopen" data-key="' + esc(k) + '" aria-expanded="' + open + '"><span class="s1">' + fmt(stemOf(qStem(x.r.q).replace("[공통 지문] ", ""))) + "</span>" +
              '<span class="src">' + (!one && SUBJ[x.r.quiz.subjectId] ? esc(SUBJ[x.r.quiz.subjectId].name) + " " : "") + esc(koWeek(srcShort(x.r))) + "</span></button></td>" +
            '<td class="num badw">' + (x.s && x.s.wrong ? x.s.wrong + "회" : "") + "</td>" +
            '<td class="ld">' + (x.lw ? fmtDay(x.lw) : "") + "</td>" +
            "<td>" + starBtn(k) + "</td>" +
            '<td class="xc">' + (x.lw ? '<button type="button" class="btn sm" data-act="rvunwrong" data-key="' + esc(k) + '">오답에서 빼기</button>' : "") + "</td></tr>" +
            (open ? '<tr class="qdet"><td></td><td colspan="6">' + qDetailHTML(k) + "</td></tr>" : "");
        }).join("") + "</tbody></table></div>" +
        (rows.length > rvMax ? '<button type="button" class="btn rvmore" data-act="rvmore">30개 더 보기 (' + rvMax + " / " + rows.length + ")</button>" : "") +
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
    route("review/make"); page = "";
    setNav("");
    const V = viewCtx(), st = statsOf(V), b = rbState();
    const allK = rbAll(st, b);
    const wks = allK.map(function (k) { return qWeekKey(qByKey(k)); }).filter(function (w, i, a) { return a.indexOf(w) === i; })
      .sort(function (x, y) { return wkNum(x) - wkNum(y); });
    const c = rbCands(st, b);
    const cw = c.filter(function (k) { return rbWrong(st, k, b); }).length, cs = c.filter(isStar).length;
    const both = c.filter(function (k) { return isStar(k) && rbWrong(st, k, b); }).length;
    const take = b.n ? Math.min(b.n, c.length) : c.length;
    const ck = function (attr, on, label) { return '<label class="ck"><input type="checkbox" ' + attr + (on ? " checked" : "") + ">" + label + "</label>"; };
    const subs = SUBJECTS.filter(function (s) { return reviewPool(st).some(function (k) { return qByKey(k).quiz.subjectId === s.id; }) || s.id === b.subj; });
    setSub("review", '<h1 class="ov-t">복습 세트 만들기</h1>' +
      '<div class="optg">' +
        '<div class="k">종류</div><div>' + ck('data-rb="w"', b.w, "오답") + ck('data-rb="s"', b.s, "★") + "</div>" +
        '<div class="k">기간</div><div class="filters">' + rvPeriodHTML().replace(/<span class="fl">기간<\/span>/, "") + "</div>" +
        '<div class="k">오답 횟수</div><div>' + [["all", "전체"], ["one", "1회"], ["many", "2회 이상"]].map(function (o) {
            return '<label class="ck"><input type="radio" name="rbc" data-rbc="' + o[0] + '"' + (b.cnt === o[0] ? " checked" : "") + ">" + o[1] + "</label>";
          }).join("") + "</div>" +
        '<div class="k">범위</div><div><select data-rb="subj" aria-label="과목">' + subs.map(function (s) {
            return '<option value="' + s.id + '"' + (s.id === b.subj ? " selected" : "") + ">" + esc(s.name) + "</option>";
          }).join("") + "</select>" +
          wks.map(function (w) { return ck('data-rbw="' + w + '"', !b.off[w], wkName(w, true)); }).join("") +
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
    route("review/items"); page = "";
    setNav("");
    const V = viewCtx(), st = statsOf(V), b = rbState();
    rbKeys = { sid: b.subj, keys: rbPick(st, b) };
    setSub("review", '<div class="crumb"><span>' + esc(SUBJ[b.subj] ? SUBJ[b.subj].name : "") + "</span><span>" + rbKeys.keys.length + "문항</span></div>" +
      '<h1 class="ov-t">복습 세트 문항</h1><div class="stack">' + rbKeys.keys.map(function (k, i) {
        const r = figIn(qByKey(k), k, rbKeys.keys, true);
        return '<details class="card review-item"><summary><span class="mark">' + (i + 1) + '</span><div class="ri"><div class="rq">' + fmt(stemOf(qStem(r.q).replace("[공통 지문] ", ""))) + "</div>" +
          '<div class="ra">' + esc(koWeek(srcShort(r))) + "</div></div>" + starBtn(k) + "</summary>" + qDetailHTML(k, rbKeys.keys) + "</details>";
      }).join("") + "</div>" +
      '<div class="ov-acts"><button class="btn" data-act="rbuild">돌아가기</button><button class="btn" data-act="rbprint">인쇄</button>' + (photoList(rbKeys.keys).length ? '<button class="btn" data-act="phset">사진</button>' : "") + "<span></span>" +
        '<button class="btn primary" data-act="rbrunkeys">풀기</button></div>');
    window.scrollTo({ top: 0 });
  }

  let routeCur = null, routeN = 0, routing = false;
  try { window.history.scrollRestoration = "manual"; } catch (e) {  }
  function routePath() { return Array.prototype.map.call(arguments, function (x) { return encodeURIComponent(x).replace(/%3A/g, ":"); }).join("/"); }
  function route(path) {
    const h = "#/" + path, H = window.history, was = routeCur || "";
    if (h === was) return;
    routeCur = h;
    const swap = routing || !was || (/^#\/quiz\//.test(was) && /^#\/(set|result)\//.test(h)) || (/^#\/admin\/q\//.test(was) && /^#\/admin\/(set|q)\//.test(h)) || (/^#\/fig\//.test(was) && /^#\/fig\//.test(h)) || (/^#\/photos\//.test(was) && was.split("/")[2] === h.split("/")[2] && /^#\/photos\//.test(h));
    try {
      if (swap) return H.replaceState({ n: routeN, y: (H.state || {}).y || 0 }, "", h);
      H.replaceState({ n: routeN, y: window.scrollY }, "", was);
      H.pushState({ n: ++routeN, y: 0 }, "", h);
    } catch (e) {  }
  }
  function routeGo(hash) {
    const p = String(hash || "").replace(/^#\/?/, "").split("/").map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } }), a = p[0], id = p[1] || "";
    routing = true; routeCur = routeCur || "#/";
    try {
      if (a === "set") renderOverview(id);
      else if (a === "quiz") {
        const s = sessionList().filter(function (x) { return x.id === id; })[0];
        if (!s) renderHome(); else if (isLbl(s.quizId)) { if (window.QuizLabel) window.QuizLabel.resume(s); else renderHome(); } else { session = s; renderQuiz(); }
      }
      else if (a === "result") renderResult(id);
      else if (a === "fig" && window.QuizLabel) window.QuizLabel.figure(id);
      else if (a === "photos") { if (BY_ID[id]) { openPhotos(id); if (p[2]) photoCode(p[2]); } else if (ph && !ph.unit) renderPhotos(); else renderReview(); }
      else if (a === "review") {
        if (id === "make") renderBuild(); else if (id === "items") { if (rbKeys) renderBuildView(); else renderBuild(); }
        else { rvTab = id || "today"; rvSubj = p[2] || "all"; renderReview(); }
      }
      else if (a === "history") renderHistory();
      else if (a === "news") renderNews();
      else if (a === "admin") {
        if (!window.QuizAuth || !window.QuizAuth.isAdmin()) renderHome();
        else if (id === "set" && ED.quiz[p[2]]) edSetView(p[2]);
        else if (id === "q" && ED.quiz[p[2]] && p[3] === "new") edMadeQ(p[2], -1, function () { edSetView(p[2]); });
        else if (id === "q" && ED.quiz[p[2]]) edQuestion(p[2] + "#" + p[3], function () { edSetView(p[2]); });
        else { if (id === "sets" && ED.subj[p[2]]) edUI.sid = p[2]; renderAdmin(/^(set|q)$/.test(id) ? "sets" : id || "home", true); }
      }
      else { if (SUBJ[a]) { settings.subject = a; settings.grade = SUBJ[a].grade; saveSettings(); } renderHome(); }
    } finally { routing = false; }
  }
  function routeCloseTop() {
    const f = document.querySelector("#edOv form");
    if (f) { f.edClose(); return true; }
    if (!document.getElementById("lightbox").hidden) { closeLightbox(); return true; }
    if (window.QuizPrint && window.QuizPrint.closeTop && window.QuizPrint.closeTop()) return true;
    return !!(window.QuizAuth && window.QuizAuth.closeTop && window.QuizAuth.closeTop());
  }
  window.addEventListener("popstate", function (e) {
    if (routeCur === null) return;
    const h = window.location.hash || "#/", st = e.state || { n: routeN + 1, y: 0 }, back = st.n < routeN;
    if (routeCloseTop() || (edDirty && !confirm("저장하지 않은 내용을 버리고 옮길까요?"))) { window.history.pushState({ n: routeN, y: window.scrollY }, "", routeCur); return; }
    edDirty = false; routeN = st.n;
    if (h === routeCur) { if (back && st.n > 0) window.history.back(); return; }
    if (session && document.querySelector(".qcard")) { captureTyped(); persist(); }
    if (window.QuizLabel && window.QuizLabel.pause) window.QuizLabel.pause();
    routeCur = h; routeGo(h);
    window.scrollTo(0, st.y || 0);
  });
  window.addEventListener("pagehide", function () { if (routeCur !== null) try { window.history.replaceState({ n: routeN, y: window.scrollY }, "", routeCur); } catch (e) {  } });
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
      return MARK_PARTS.map(function (p) { return one(m[p]); }).join("|");
    }
    function mergeProgress(remote) {
      const rs = (remote && remote.sessions) || {}, rd = (remote && remote.del) || {}, rr = (remote && remote.reading) || {};
      const rm = (remote && remote.marks) || {};
      let changed = false;
      MARK_PARTS.forEach(function (part) {
        const src = rm[part] || {}, dst = marks[part] = marks[part] || {};
        Object.keys(src).forEach(function (k) {
          if (src[k] && (!dst[k] || (src[k].t || 0) > (dst[k].t || 0))) { dst[k] = src[k]; changed = true; }
        });
      });
      paperTrim();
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
    if (act.indexOf("lb") === 0 && window.QuizLabel) return window.QuizLabel.click(act, b, e);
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
    if (act === "photos" || act.indexOf("ph") === 0) return photoClick(act, b);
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
      if (rs && isLbl(rs.quizId)) { if (window.QuizLabel) window.QuizLabel.resume(rs); else renderHome(); }
      else if (rs) { session = rs; renderQuiz(); window.scrollTo({ top: 0 }); } else renderHome();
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
    else if (act === "history") { renderHistory(); window.scrollTo({ top: 0 }); }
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
    else if (act === "exall") {
      const on = settings.exAll = !settings.exAll;
      saveSettings();
      const box = b.closest(".explain") || app;
      Array.prototype.forEach.call(box.querySelectorAll("details.ex-item"), function (d) { d.open = on || d.matches(".is-correct:not(.sx), .is-chosen-wrong"); });
      Array.prototype.forEach.call(app.querySelectorAll("[data-act=exall]"), function (x) { x.textContent = on ? "모두 접기" : "모두 펼치기"; });
    }
    else if (act === "rvtab") { rvTab = b.dataset.v; rvMax = 30; rvUndo = null; renderReview(); window.scrollTo({ top: 0 }); }
    else if (act === "rvmore") { rvMax += 30; renderReview(); }
    else if (act === "srsrun") rvSolve(srsOf(viewCtx()).today.map(function (x) { return x.key; }));
    else if (act === "srsg") { srsDecide(b.dataset.key, b.dataset.v === "1"); renderReview(); }
    else if (act === "srson") { setCfg("srs", b.dataset.v === "1" ? 1 : 0); rvTab = b.dataset.v === "1" ? "today" : "all"; renderReview(); window.scrollTo({ top: 0 }); }
    else if (act === "weakall") { settings.weakAll = b.dataset.v === "1"; saveSettings(); renderReview(); }
    else if (act === "weakrun") weakRun(b.dataset.k, b.dataset.v);
    else if (act === "review") { if (b.dataset.keep) rvTab = "all"; else { rvSubj = "all"; rvTab = "today"; } rvMax = 30; rvUndo = null; renderReview(); window.scrollTo({ top: 0 }); }
    else if (act === "rvsubj") { rvSubj = b.dataset.sid; rvState().week = "all"; saveSettings(); rvSel = {}; rvUndo = null; renderReview(); window.scrollTo({ top: 0 }); }
    else if (act === "rvk") { const f = rvState(); f[b.dataset.k] = f[b.dataset.k] ? 0 : 1; saveSettings(); rvUndo = null; renderReview(); }
    else if (act === "rvc") { rvState().cnt = b.dataset.k; saveSettings(); rvUndo = null; renderReview(); }
    else if (act === "rvsort") { rvState().sort = b.dataset.k; saveSettings(); renderReview(); }
    else if (act === "rvty") { rvState().ty = b.dataset.k; saveSettings(); renderReview(); }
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
    if (d.srs) { settings.srsSet = 1; if (d.srs === "n") setCfg("srsN", +el.value); else setCfg("exam:" + d.sid, el.value); renderReview(); return; }
    if (d.weak) { settings.weakSubj = el.value; saveSettings(); renderReview(); return; }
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
  const chipEl = document.getElementById("syncChip");
  if (chipEl) chipEl.onclick = function () { Sync.request(rerender); };

  const lb = document.getElementById("lightbox");
  let lbSeq = 0;
  function openLightbox(src, cap) {
    const im = document.getElementById("lbImg"), my = ++lbSeq;
    im.removeAttribute("src");
    imgURL(src).then(function (u) { if (my === lbSeq) im.src = u; });
    im.style.width = "";
    lbAt = -1; if (document.getElementById("lbNav")) lbNav().hidden = true;
    document.getElementById("lbCap").textContent = koWeek(cap || "");
    lb.hidden = false;
  }
  function closeLightbox() { lb.hidden = true; document.getElementById("lbImg").removeAttribute("src"); }
  document.getElementById("lbClose").onclick = closeLightbox;
  lb.addEventListener("click", function (e) { if (e.target === lb) closeLightbox(); });

  document.addEventListener("keydown", function (e) {
    if (!lb.hidden) {
      if (e.key === "Escape") closeLightbox();
      else if (lbAt >= 0 && e.target.tagName !== "INPUT" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); lbGo(lbAt + (e.key === "ArrowLeft" ? -1 : 1)); }
      return;
    }
    if (!session || !document.querySelector(".qcard") || document.querySelector(".lbq, .edform, #edOv")) return;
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
    GRADES = window.QUIZ_GRADES || [];
    edInit(window.QUIZ_BANK || [], window.QUIZ_SUBJECTS || []);
    migrate();
    { const hh = rawHistory(); if (hh.length) saveHistory(hh); }
    loadSessions();
    { const st = window.history.state || {}; routeN = st.n || 0; routeGo(window.location.hash); if (st.y) window.scrollTo(0, st.y); }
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
    fixedOrder: fixedOrder, imgURL: imgURL, stemOf: stemOf, bogiOf: bogiOf, qStem: qStem, srcSegs: srcSegs,
    lectureQuizzes: lectureQuizzes, isExam: isExam, mixQuizzes: mixQuizzes, quizMeta: quizMeta, qByKey: qByKey,
    esc: esc, pct: pct, fmtDay: fmtDay, fmtDate: fmtDate, fmtDur: fmtDur, setHTML: setHTML, setSub: setSub, hydrate: hydrate, setNav: setNav,
    setPage: function (p) { page = p; }, route: function () { route(routePath.apply(null, arguments)); }, viewCtx: viewCtx, tile: tile, history: history, saveHistory: saveHistory,
    syncRequest: function () { Sync.request(); }, saveSettings: saveSettings, renderHome: renderHome,
    isStar: isStar, chartSVG: chartSVG, liveIdx: liveIdx,
    figQ: figQ, figCount: figCount, paperSave: paperSave, paperOf: paperOf, papersOf: papersOf,
    site: edSite,
    saveSess: function (s) { s.upd = Date.now(); sessions[s.id] = s; delete sessDel[s.id]; saveSessions(); Sync.progressDirty(); },
    dropSess: function (id) { if (sessions[id]) dropSession(id); }
  };
  if (window.QUIZ_BOOT) window.QUIZ_BOOT(function () { init([]); });
  else loadData(window.QUIZ_FILES || [], init);
})();
