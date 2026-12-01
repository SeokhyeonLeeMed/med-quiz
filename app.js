(function () {
  "use strict";

  const app = document.getElementById("app");
  let SUBJECTS = [], GRADES = [];
  const SUBJ = {};

  // ---------- data loading ----------
  // 로컬(file://): data/*.js를 script 태그로 읽는다.
  // 배포(GitHub Pages): boot.js가 암호를 풀어 window.QUIZ_*를 채운 뒤 콜백을 부른다.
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
  // 이미지 주소 풀기: 배포판은 암호화된 파일을 풀어 blob 주소를 돌려준다
  function imgURL(path) { return window.QUIZ_IMG ? window.QUIZ_IMG(path) : Promise.resolve(path); }
  function hydrate(root) {
    (root || document).querySelectorAll("img[data-img]").forEach(function (im) {
      const p = im.getAttribute("data-img");
      im.removeAttribute("data-img");
      imgURL(p).then(function (u) { im.src = u; }, function () { im.alt = "이미지를 불러오지 못했다"; });
    });
  }
  // 사이트의 모든 "주차" 표현은 "주 차"로 보인다(2026-11-25 사용자 지시, 한글 맞춤법: 차례를 나타내는 의존명사 '차'는 띄어 쓴다).
  // 데이터·원고는 기출 빌드가 다시 만드는 파일이 많아 그대로 두고, 화면·파일 이름으로 내보내는 길목에서 바꾼다(print.js도 같다).
  function koWeek(s) { return String(s == null ? "" : s).replace(/주차/g, "주 차"); }
  window.QUIZ_KOWEEK = koWeek;
  function setHTML(html) { app.innerHTML = koWeek(html); hydrate(app); LS.sync(); }

  let BANK = [];
  const BY_ID = {};
  // 듣기 평가(2026-12-01, data/cc/listen.js의 window.QUIZ_LISTEN): 학습지 곡 목록 화면(renderListen)과 듣기 퀴즈.
  // 듣기 퀴즈는 QUIZ_BANK에 넣지 않고(검사 도구·인쇄·랜덤 20문제에 섞이지 않게) BY_ID에만 둔다(kind "listen")
  let LISTEN = [];
  const LBY = {};
  // 한 주차에 PDF가 여러 개면 quiz.docs에 적고, 이미지 폴더(lec)별 이름을 여기에 모은다
  const DOCS = {};

  const KEY = {
    hist: "mq_history_v1",
    meta: "mq_meta_v1",
    settings: "mq_settings_v1",
    current: "mq_current_v1",
    sessions: "mq_sessions_v1",      // 풀던 퀴즈들 {세션 id: 세션}
    sessDel: "mq_sessions_del_v1",   // 지운 세션 {id: 시각} (다른 기기에서 되살아나지 않게)
    lsSeen: "mq_ls_seen_v1",         // 듣기 목록에서 들은 곡 {곡 키: 시각} (2026-12-01)
    reading: "mq_reading_v1",        // 슬라이드 읽기 기록 {강의록 id: {seen, passes, full, last, upd}} (2026-12-01, progress.json으로 동기화)
    histMirror: "mq_history_mirror_v1",
    sessMirror: "mq_sessions_mirror_v1",
    oldHist: "bcq_history_v1",
    oldCurrent: "bcq_current_v1"
  };
  // 계정마다 기록을 따로 둔다(같은 브라우저에서 여러 계정을 써도 섞이지 않게). 로그인 전(로컬판)은 예전 키 그대로
  const IDBK = { hist: "hist", sessions: "sessions" };
  function scopeTo(user) {
    if (!user) return;
    const sfx = "@" + user.provider + ":" + user.uid;
    ["hist", "meta", "current", "sessions", "sessDel", "histMirror", "sessMirror", "reading", "lsSeen"].forEach(function (k) { KEY[k] = KEY[k] + sfx; });
    IDBK.hist += sfx; IDBK.sessions += sfx;
  }
  const CIRCLED = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
  // "가~마 중 옳은 것을 모두 고르시오"(번호 선지 없음) 문항: t "pick" — 제시문을 여러 개 골라 제출, 고른 묶음이 정답과 같아야 정답
  const PICKLAB = ["가", "나", "다", "라", "마", "바", "사", "아", "자", "차"];
  function optLab(q, di) { return q && q.t === "pick" ? PICKLAB[di] : CIRCLED[di]; }

  // ---------- storage ----------
  function load(k, def) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function save(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ }
  }
  function remove(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  let settings = Object.assign({ shuffleOpts: true, shuffleQs: false, grade: null, subject: null }, load(KEY.settings, {}));
  function saveSettings() { save(KEY.settings, settings); }
  function localMeta() { return load(KEY.meta, { resetAt: 0 }); }

  // ---------- 기록·진행 보존 ----------
  // 응시 기록과 풀던 퀴즈는 localStorage 한 곳에만 두지 않는다: 같은 내용을 복사본 키와 IndexedDB에도 쓰고,
  // 주 저장소가 비었거나 깨졌거나 줄어들면 복사본에서 되살린다. (GitHub 동기화가 켜져 있으면 거기서도 가져온다)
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
      }).catch(function () { /* IndexedDB를 못 쓰면 localStorage 복사본만 쓴다 */ });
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
    try { v = localStorage.getItem(KEY.hist); } catch (e) { /* ignore */ }
    let arr = null;
    if (v) { try { arr = JSON.parse(v); } catch (e) { arr = null; } }
    if (!Array.isArray(arr)) {
      if (v) { try { localStorage.setItem("mq_history_corrupt_" + Date.now(), v); } catch (e) { /* ignore */ } }
      const m = load(KEY.histMirror, null);
      arr = Array.isArray(m) ? m : [];
    }
    return arr;
  }
  function history() { return rawHistory(); }
  // 기록을 저장한다. 지우기·원격 초기화가 아니면 이미 있던 기록을 줄이지 않는다.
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

  // 이전 버전(생화학실습 단일 사이트) 기록 옮기기: 점수만 보존, 문항이 바뀌어 문항별 기록은 버림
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

  // ---------- helpers ----------
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // 10^6, 2^−ΔCt 같은 지수 표기 → 위첨자, **굵게**, 줄바꿈 → <br>
  function fmt(s) {
    return esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/\^([−\-]?[0-9A-Za-zΔ]+)/g, "<sup>$1</sup>").replace(/\n/g, "<br>");
  }
  const NL = String.fromCharCode(10);
  // ㄱㄴㄷ 보기형 문항: 첫 줄은 발문, 나머지는 보기 상자로
  function stemOf(t) { const k = t.indexOf(NL); return k < 0 ? t : t.slice(0, k); }
  function bogiOf(t) { const k = t.indexOf(NL); return k < 0 ? "" : t.slice(k + 1); }
  // rnd: 0~1 난수 함수. 인쇄(print.js)는 판 번호로 만든 난수를 넘겨 같은 판이면 같은 순서가 나오게 한다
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
  // 섞기를 끈 경우: 문항마다 늘 같은 순서(원본 순서는 정답 위치가 치우쳐 있어 그대로 쓰지 않음)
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
  // 답 판정: 숫자(단일), 배열(복수), "ok"/"bad"(스스로 채점)
  function isRight(q, ans) {
    if (ans === undefined || ans === null) return false;
    if (ans === "ok") return true;
    if (ans === "bad") return false;
    const set = answerSet(q);
    if (Array.isArray(ans)) return ans.length === set.length && ans.every(function (x) { return set.indexOf(x) >= 0; });
    return set.length === 1 && set[0] === ans;
  }
  // 주관식(t "self") 직접 입력(2026-11-25 사용자 지시: "완전 같으면 맞다고 하고, 다르면 알아서 채점하라고").
  // 모범 답안(q.h)과 **똑같을 때만** 자동으로 맞힘. 같다고 보는 차이는 띄어쓰기·대소문자·전각/반각(NFKC, ①→1)·
  // 따옴표·굵게 표시·끝의 마침표뿐이다. 비교 후보: 모범 답안 전체 / 괄호 부분을 뺀 것 /
  // 답이 "본말(다른 이름, 줄임말)" 한 덩어리면 괄호 안의 이름 하나하나. "(추정)"·"(Claude 보완)"·"(서술형)" 꼬리표는 먼저 지운다.
  // 다르면 해설을 보이고 스스로 채점한다(한 번에 채점이면 답안 제출 때 '주관식 채점' 화면에서).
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
    if (q.lsn) return listenMatch(q, typed);
    const t = normAns(typed);
    return !!t && ansCandidates(q.h).indexOf(t) >= 0;
  }
  // 듣기 퀴즈 채점(2026-12-01 사용자 지시: 모두 주관식). 답은 "작곡가\n곡명"으로 적어 둔다.
  // 작곡가가 별칭(spec comps) 중 하나와, 곡명이 학습지 표기나 미리 정해 둔 다른 표기(spec ans) 중 하나와 같으면 맞힘.
  // 같다고 보는 차이: 띄어쓰기·대소문자·문장부호·악센트(ü=u)·♭=flat·Mt/Mvt/Movement. 다르면 모범 답안을 보고 스스로 채점한다
  function normLs(x) {
    return String(x || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").normalize("NFKC").toLowerCase()
      .replace(/♭/g, "flat").replace(/ß/g, "ss")
      .replace(/\b(?:movements?|mvts?|movt|mov|mt)\b/g, "mt")
      .replace(/[^a-z0-9가-힣]+/g, "");
  }
  function listenMatch(q, typed) {
    const p = String(typed || "").split(NL);
    const c = normLs(p[0]), t = normLs(p.slice(1).join(" "));
    if (!c || !t) return false;
    return q.lsc.map(normLs).indexOf(c) >= 0 && [q.lsn.title].concat(q.lsn.ans || []).map(normLs).indexOf(t) >= 0;
  }
  function typedShow(s) { return String(s || "").split(NL).filter(function (x) { return x.trim(); }).join(" / "); }
  function qNumLabel(r) { return isExam(r.quiz) ? (r.q.label || r.q.n) + "번" : (r.idx + 1) + "번"; }
  function isMix(id) { return id.indexOf("MIX:") === 0; }
  // 발문 앞 〔출처〕(주차별 기출 세트·기출 모음): 데이터에는 그대로 두고(풀던 세션의 문항 지문 fp가 바뀌지 않게) 화면에서만 떼어
  // 문항 위 작은 출처 줄에 보인다(2026-11-25 사용자 지시: 어디 기출인지·어느 교수 출제인지가 문제 속에 섞여 보이지 않게).
  // 출처 조각마다 출제 교수(q.srcs, _tools/exset_prof.cjs)를 붙인다. 추정이면 "(추정)", 모르면 "교수 표시 없음"
  const SRC_TAG = /^〔([^〕]*)〕\s*/;
  function qStem(q) { return String(q.q || "").replace(SRC_TAG, ""); }
  // 출처 줄 양식(2026-11-25 사용자 지시: 시험 세트·주차별 기출·기출 모음·랜덤/오답 다시의 표기를 하나로):
  //   "출처 2025 중간 12번 · 이지연 교수님", 같은 문항이 여러 해에 나왔으면 " = "로 잇는다.
  //   시험 이름은 examShort(“2025학년도 2학기 중간고사” → “2025 중간”, “기출문제집(v2021) 7. …” → “기출문제집 7단원”).
  //   교수: 문항 pf → (없으면) 주차별 기출 세트가 같은 문항에 붙인 판정(추정 포함) → 그래도 없으면 "교수 표시 없음". "미상"도 표시 없음.
  //   강의 연습 문제는 랜덤·오답 다시에서만 "1주차 제목 3번 · 교수님"으로 보인다.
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
    return esc(label) + ' · <span class="pf' + (pf ? "" : " none") + '"' +
      (est ? ' title="2025학년도 시험은 교수 표시가 없어 2026 담당 교수님이 냈다고 추정했습니다"' : "") + ">" +
      (pf ? esc(pf) + " 교수님" + (est ? "(추정)" : "") : "교수 표시 없음") + "</span>";
  }
  const SRC_EQ = '<span class="eq"> = </span>';
  // r: qByKey 결과. lec: 강의 연습 문제도 출처를 보일지(랜덤·오답 다시)
  function srcLine(r, lec) {
    const q = r.q, qz = r.quiz;
    // 출제 교수를 따지지 않는 과목(생명과학의세계처럼 여러 교수가 나눠 가르치고 기출에 교수 표시가 없는 과목, QUIZ_SUBJECTS의 noProf): 출처만 보인다(2026-12-01)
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
  // 랜덤 20문제: "MIX:과목"(전체) 또는 "MIX:과목:범위"(과목의 mixRanges — 예: 중간·기말, 2026-11-11)
  function mixRange(id) {
    const p = id.split(":"), s = SUBJ[p[1]];
    return p[2] && s && s.mixRanges ? s.mixRanges.filter(function (r) { return r.key === p[2]; })[0] || null : null;
  }
  // 랜덤 범위 표시: "1~7주차" / "8주차부터" / "전체 범위"
  function mixWeeks(id) {
    const r = mixRange(id);
    return !r ? "전체 범위" : r.to >= 99 ? r.from + "주차부터" : r.from + "~" + r.to + "주차";
  }
  function mixCount(id) { return mixQuizzes(id).reduce(function (n, qz) { return n + qz.questions.length; }, 0); }
  function weekNum(qz) { const m = String(qz.week || "").match(/(\d+)/); return m ? +m[1] : 0; }
  function mixQuizzes(id) {
    const r = mixRange(id);
    return lectureQuizzes(subjectOf(id)).filter(function (qz) { return !qz.exsetOf && (!r || (weekNum(qz) >= r.from && weekNum(qz) <= r.to)); });
  }
  function quizMeta(id) {
    if (isMix(id)) {
      const s = SUBJ[subjectOf(id)] || { name: subjectOf(id) }, r = mixRange(id);
      return { id: id, subjectId: subjectOf(id), week: s.name, title: r ? r.label + " 랜덤 20문제" : "과목 전체 랜덤 20문제" };
    }
    return BY_ID[id] || { id: id, subjectId: id.split("-")[0], week: "", title: id + " (삭제된 퀴즈)" };
  }
  function subjectOf(id) { return isMix(id) ? id.split(":")[1] : id.split("-")[0]; }
  // 듣기 퀴즈: 곡 하나 = 주관식 문항 하나(q.lsn = 곡, q.lsc = 작곡가 별칭). 문항 글은 모두 같고, 들려줄 영상·구간은 세션마다 뽑는다(session.clips)
  function isListen(qz) { return !!qz && qz.kind === "listen"; }
  function listenQuiz(L) {
    const s = SUBJ[L.subjectId] || {};
    return {
      id: L.id, kind: "listen", subjectId: L.subjectId, grade: s.grade || "", term: s.term || "", week: L.title, title: "무작위 20곡", prof: "",
      questions: L.items.map(function (it) {
        return { t: "self", q: "이 곡의 작곡가와 곡명을 쓰시오.", o: [], a: [], c: "", e: [],
          h: it.comp + " · " + it.title + (it.detail ? " (" + it.detail + ")" : ""), lsn: it, lsc: [it.comp].concat(L.comps[it.comp] || []) };
      })
    };
  }
  // 들려줄 것 뽑기: 학습지 영상과 다른 연주자 영상 가운데 하나, 그 영상의 3분 구간 [s, e]에서 20초(앞 2초는 건너뜀). avoid: 재생이 안 된 영상
  const LS_DUR = 20;
  // noEmbed: 소유자가 다른 사이트에서 재생을 막아 둔 영상(학습지 링크라도) — 퀴즈에는 쓰지 않는다
  function lsPlayable(it) { return it.v.filter(function (v) { return !v.noEmbed; }); }
  function pickClip(it, avoid) {
    const ok = lsPlayable(it);
    const vs = ok.filter(function (v) { return v.id !== avoid; });
    const pool = vs.length ? vs : ok.length ? ok : it.v;
    const v = pool[Math.floor(Math.random() * pool.length)];
    const lo = v.s + 2, hi = Math.max(lo, v.e - LS_DUR);
    return { id: v.id, s: Math.round((lo + Math.random() * (hi - lo)) * 2) / 2, d: LS_DUR };
  }
  function lsClip(key) {   // 지금 세션에서 이 곡에 들려줄 것(없으면 뽑아 둔다 — 예전 세션 대비)
    session.clips = session.clips || {};
    if (!session.clips[key]) { session.clips[key] = pickClip(qByKey(key).q.lsn); persist(); }
    return session.clips[key];
  }
  function lsStudyOf(it) { return it.v.filter(function (v) { return v.study; })[0] || it.v[0]; }
  // 사이트 안에서 들려줄 학습 영상: 학습지 영상, 그것이 막혀 있으면 첫 번째 다른 연주
  function lsStudyPlay(it) { const st = lsStudyOf(it); return st.noEmbed ? (lsPlayable(it)[0] || st) : st; }
  function lsVideoOf(it, id) { return it.v.filter(function (v) { return v.id === id; })[0] || null; }
  function fmtClock(x) { x = Math.max(0, Math.floor(x || 0)); return Math.floor(x / 60) + ":" + String(x % 60).padStart(2, "0"); }
  function ytURL(id, s) { return "https://www.youtube.com/watch?v=" + encodeURIComponent(id) + (s ? "&t=" + Math.floor(s) + "s" : ""); }
  function lsSpan(v) { return fmtClock(v.s) + "–" + fmtClock(v.e); }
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
  // 쪽 표기: 숫자 = 같은 강의, "W3:17" = 같은 과목 다른 강의, "mg-W3:17" = 다른 과목
  function refInfo(quiz, p) {
    let id = quiz.id, page = p;
    if (typeof p === "string" && p.indexOf(":") > 0) {
      const sp = p.split(":");
      id = sp[0].indexOf("-") > 0 ? sp[0] : quiz.subjectId + "-" + sp[0];
      page = +sp[1];
    }
    const qz = BY_ID[id] || DOCS[id];
    const sid = id.split("-")[0], lec = (qz && qz.imgLec) || id.slice(sid.length + 1);   // 기출 보완판은 원본의 시험지 그림을 쓴다
    const pp = String(page).padStart(2, "0");
    const subjName = SUBJ[sid] ? SUBJ[sid].name : sid;
    const exam = isExam(qz);
    // 강의록이 아닌 근거 자료(생명과학의세계 정리본 등)는 과목의 refNames에 적은 이름으로 보인다(2026-12-01)
    const rn = !qz && SUBJ[sid] && SUBJ[sid].refNames ? SUBJ[sid].refNames[lec] : null;
    return {
      src: "img/" + sid + "/" + lec + "/p" + pp + ".jpg",
      label: (qz ? (exam ? "시험지" : (qz.label || qz.week)) : rn || lec) + " p." + page,
      long: (sid !== quiz.subjectId ? subjName + " " : "") + (qz ? (exam ? "기출 " : qz.week + " ") + qz.title : rn || lec) + " · " + page + "쪽"
    };
  }
  function thumbHTML(ref, cap) {
    return '<button type="button" class="thumb" data-src="' + esc(ref.src) + '" data-cap="' + esc(cap || ref.long) + '" title="크게 보기">' +
      '<img loading="lazy" data-img="' + esc(ref.src) + '" alt="' + esc(ref.long) + '">' +
      '<span class="cap">' + esc(ref.label) + "</span></button>";
  }
  function setNav(which) {
    document.getElementById("navHome").classList.toggle("active", which === "home");
    document.getElementById("navHistory").classList.toggle("active", which === "history");
    const lb = document.getElementById("navLec");
    if (lb) lb.classList.toggle("active", which === "lec");
    const ad = document.getElementById("navAdmin");
    if (ad) ad.classList.toggle("active", which === "admin");
  }
  function modeLabel(m) { return m === "wrong" ? "오답 다시" : m === "mix" ? "랜덤" : "전체"; }

  function subjectsOfGrade(g) { return SUBJECTS.filter(function (s) { return s.grade === g; }); }
  function quizzesOfSubject(sid) { return BANK.filter(function (q) { return q.subjectId === sid; }); }
  function lectureQuizzes(sid) { return quizzesOfSubject(sid).filter(function (q) { return !isExam(q); }); }
  function examQuizzes(sid) { return quizzesOfSubject(sid).filter(isExam); }
  function hasData(sid) { return quizzesOfSubject(sid).length > 0; }
  function ensureSelection() {
    const gradesWithData = GRADES.filter(function (g) { return subjectsOfGrade(g).some(function (s) { return hasData(s.id); }); });
    if (!settings.grade || gradesWithData.indexOf(settings.grade) < 0) settings.grade = gradesWithData[0] || GRADES[0];
    const subs = subjectsOfGrade(settings.grade).filter(function (s) { return hasData(s.id); });
    if (!settings.subject || !subs.some(function (s) { return s.id === settings.subject; })) settings.subject = subs.length ? subs[0].id : null;
    saveSettings();
  }

  // ---------- attempts ----------
  function attemptsOf(quizId) { return history().filter(function (a) { return a.quizId === quizId; }); }
  function fullAttempts(quizId) { return attemptsOf(quizId).filter(function (a) { return a.mode !== "wrong"; }); }
  function lastAttempt(quizId) {
    const h = attemptsOf(quizId).filter(function (a) { return !a.legacy; });
    return h.length ? h[h.length - 1] : null;
  }

  // ---------- session ----------
  // 풀던 퀴즈는 여러 개를 동시에 보관한다(새 퀴즈를 시작해도 이전 진행이 사라지지 않는다).
  // 문항이 바뀌거나 사라져도 남은 문항의 진행은 살린다. GitHub 동기화가 켜져 있으면 다른 기기에서도 이어 풀 수 있다.
  let sessions = {};      // id -> 세션
  let sessDel = {};       // id -> 지운 시각
  let session = null;     // 지금 푸는 세션
  let repairDirty = false;
  // 슬라이드 읽기 기록(2026-12-01 사용자 지시: "슬라이드 읽은 수 체크 + 회독 수 직접 수정"). 강의록(lecnotes.js의 kind "lecture") id마다
  // { seen: [이번 회독에서 본 쪽…], passes: 회독 수, full: 이번 회독을 다 읽음, last: 마지막으로 본 쪽, upd: 고친 시각 }.
  // 계정별 브라우저 저장(KEY.reading) + 풀던 퀴즈와 같은 progress.json으로 다른 기기와 맞춘다(강의록마다 upd가 늦은 쪽이 이긴다)
  let reading = {};
  function rdOf(id) { return reading[id] || { seen: [], passes: 0, full: false, last: 1, upd: 0 }; }
  function rdPut(id, r) { r.upd = Date.now(); reading[id] = r; save(KEY.reading, reading); Sync.progressDirty(); }
  // 한 쪽을 읽음으로: 이번 회독을 다 읽으면 회독 +1(full). 다 읽은 뒤 다시 읽기 시작하면 새 회독으로 표시를 비운다. 돌려주는 값: 회독을 막 마쳤는가
  function rdMark(d, page) {
    const r = Object.assign({}, rdOf(d.id));
    r.seen = (r.seen || []).slice();
    if (r.full) { r.seen = []; r.full = false; }
    if (r.seen.indexOf(page) >= 0) return false;
    r.seen.push(page); r.seen.sort(function (a, b) { return a - b; });
    let done = false;
    if (r.seen.length >= d.pages) { r.passes = (r.passes || 0) + 1; r.full = true; done = true; }
    rdPut(d.id, r);
    return done;
  }
  function rdText(d) {
    const r = rdOf(d.id), n = r.full ? d.pages : (r.seen || []).length;
    return "읽음 " + n + "/" + d.pages + "쪽 · " + (r.passes || 0) + "회독";
  }

  // 조합형 보기 글자(2026-11-05: 기출을 뺀 모든 조합형에 같은 규칙 — ㄱㄴㄷㄹ·가나다라·I II III IV·ABCD·abcd)
  const COMBO_FAMS = [["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ"], ["가", "나", "다", "라", "마"], ["I", "II", "III", "IV", "V"], ["A", "B", "C", "D", "E"], ["a", "b", "c", "d", "e"]];
  // 선지가 모두 "가, 나"처럼 한 종류 글자의 조합이고 발문에 그 글자의 보기 줄("가. …")이 둘 이상 있으면 조합형이다.
  // 돌려주는 값: { L: 보기 글자들, stem: 보기 앞 줄들, stm: [{l, text}] }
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
  // 조합형 선지는 개수→글자 오름차순으로 저장되어 있으므로 섞지 않고 저장된 순서대로 보인다
  function isComboQ(q) { return !!comboInfo(q); }
  // 조합형 문항을 풀 때마다 새로 만든다(선지 순서 섞기가 켜져 있을 때): 보기 문장을 섞어 글자를 다시 붙이고,
  // 정답 조합이 정해지면 나머지 선지 4개는 정답을 뺀 모든 조합에서 무작위로 뽑아 개수 오름차순·글자 오름차순으로 정렬한다.
  // 보기별 해설(sx)은 문장에 붙어 다니므로 글자만 바꾼다. 기출은 복기한 실제 선지를 지키므로 sx가 없어 여기서 빠진다.
  function makeVariant(q, rnd) {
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
  // 세션(또는 응시 항목)에 저장된 변형을 입힌 문항
  function qv(key, holder) {
    const r = qByKey(key);
    const v = r && holder && holder.variants && holder.variants[key];
    return v ? { quiz: r.quiz, q: Object.assign({}, r.q, { q: v.q, o: v.o, a: v.a, sx: v.sx }), idx: r.idx } : r;
  }
  function orderFor(r, k, n) {
    // 가~마 고르기형(pick)과 "가, 나, 다"처럼 순서가 정해진 보기 조합(keep)도 순서를 지킨다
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
    // 비어 있는 상태로 IndexedDB 복사본을 덮어쓰지 않는다(복구 전에 지워지는 것을 막는다)
    if (Object.keys(sessions).length || Object.keys(sessDel).length) IDB.put(IDBK.sessions, { sessions: sessions, del: sessDel });
  }
  function loadSessions() {
    let m = load(KEY.sessions, null);
    if (!m || typeof m !== "object" || Array.isArray(m)) m = load(KEY.sessMirror, null);
    if (!m || typeof m !== "object" || Array.isArray(m)) m = {};
    const old = load(KEY.current, null);   // 예전 방식(하나만 저장)에서 옮기기
    if (old && old.keys) {
      old.id = old.id || ("s" + (old.start || Date.now()));
      old.upd = old.upd || old.start || Date.now();
      if (!m[old.id]) m[old.id] = old;
    }
    remove(KEY.current);
    sessions = m; sessDel = load(KEY.sessDel, {});
    reading = load(KEY.reading, {}) || {};
    saveSessions();
  }
  // 문항이 사라졌거나 바뀐 세션을 고친다: 남은 문항의 답은 살리고, 바뀐 문항은 답을 비워 다시 풀게 한다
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
      // 아직 답하지 않은 조합형 문항은 정렬된 순서로 고정한다(예전에 섞여 저장된 순서를 바로잡는다)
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

  // 시험 시작(개요 화면의 '시작'에서 부른다, 2026-11-25). opts.grade: "instant" 문항마다 바로 채점(기본) / "end" 끝까지 풀고 한 번에 채점
  function startQuiz(quizId, mode, opts) {
    opts = opts || {};
    let keys;
    if (isMix(quizId)) {
      const all = [];
      mixQuizzes(quizId).forEach(function (qz) { qz.questions.forEach(function (_, i) { all.push(qz.id + "#" + i); }); });
      keys = shuffle(all).slice(0, 20);
      mode = "mix";
    } else if (isListen(BY_ID[quizId]) && mode !== "wrong") {
      // 듣기 퀴즈: 개요 화면에서 고른 작곡가의 곡 가운데 무작위 20곡
      const off = settings.lsOff || [];
      keys = BY_ID[quizId].questions.map(function (q, i) { return off.indexOf(q.lsn.comp) < 0 ? quizId + "#" + i : null; }).filter(Boolean);
      if (!keys.length) return renderOverview(quizId, "full");
      keys = shuffle(keys).slice(0, 20);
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
      // 기출은 해설이 ①②… 번호로 선지를 가리키고, 조합형은 개수·글자 순으로 정렬해 두었으므로 원래 순서를 지킨다
      orders[k] = orderFor(r, k, n);
    });
    // 같은 퀴즈를 풀던 기록은 개요 화면이 '이어 풀기'로 보여 준다(새로 시작해도 풀던 기록은 홈 화면에 남는다)
    const fp = {}, variants = {};
    keys.forEach(function (k) {
      fp[k] = fpOf(k);
      if (settings.shuffleOpts) { const v = makeVariant(qByKey(k).q); if (v) variants[k] = v; }
    });
    const now = Date.now();
    session = { id: "s" + now + Math.random().toString(36).slice(2, 6), quizId: quizId, mode: mode, keys: keys, orders: orders, fp: fp, variants: variants, answers: {}, sel: {}, reveal: {}, passed: {}, grade: opts.grade === "end" ? "end" : "instant", pos: 0, start: now, upd: now, chk: now };
    if (isListen(BY_ID[quizId])) {   // 곡마다 들려줄 영상·20초 구간(이어 풀기·결과 보기에서도 같은 것)
      session.clips = {};
      keys.forEach(function (k) { session.clips[k] = pickClip(qByKey(k).q.lsn); });
    }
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

  // 한 번에 채점(grade "end")이면 제출 전까지 답을 바꿀 수 있다(같은 선지를 다시 누르면 지운다). 여러 개 고르기는 고른 묶음이 곧 답이다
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
  // 바로 채점: 입력한 답을 제출 → 모범 답안과 같으면 맞힘(auto), 다르면 해설과 함께 스스로 채점 단추
  // 지금 화면의 주관식 입력: 보통은 #selfAns 하나, 듣기 퀴즈는 작곡가(#lsAnsC)·곡명(#lsAnsT) 두 칸 → "작곡가\n곡명"
  function typedNow() {
    const c = document.getElementById("lsAnsC");
    if (c) { const t = document.getElementById("lsAnsT"); return { key: c.dataset.key, v: c.value.trim() + NL + (t ? t.value.trim() : "") }; }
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
  // 한 번에 채점: 입력란의 글을 답안으로 적어 둔다(다른 문항으로 갈 때·입력란을 벗어날 때). 같으면 "ok", 다르면 "pending"(제출 때 스스로 채점)
  function captureTyped() {
    if (!session || !isEnd()) return;
    const tv = typedNow();
    if (!tv) return;
    const key = tv.key;
    if (!key || session.keys.indexOf(key) < 0) return;
    const r = qv(key, session), v = tv.v;
    session.typed = session.typed || {}; session.auto = session.auto || {};
    session.typed[key] = v;
    if (session.answers[key] === "bad" || (session.answers[key] === "ok" && !session.auto[key])) return;   // 이미 스스로 채점한 답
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

  // 문항 이동(2026-11-25): 답하지 않아도 '다음'으로 넘어갈 수 있다(넘긴 문항은 passed에 적어 답안 표기란에 점선 칸으로 보인다. 'PASS'라는 말은 쓰지 않는다).
  // 마지막 문항 다음은 아직 답하지 않은 첫 문항으로 돌아가고, 남은 문항이 없으면 끝내기(채점)로 간다.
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
  // 답안 표기란에서 고른 문항으로 간다(어느 칸이든 갈 수 있다)
  function jump(i) {
    if (!session || i === session.pos || i < 0 || i >= session.keys.length) return;
    moveTo(i);
  }
  // 끝내기·답안 제출: 답하지 않은 문항이 있거나 한 번에 채점이면 한 번 묻는다. 답하지 않은 문항은 틀린 것으로 센다
  function finishAsk() {
    captureTyped();
    const n = unansweredIdx().length;
    if (n || isEnd()) {
      const msg = (n ? "답하지 않은 문항이 " + n + "개 있습니다. 답하지 않은 문항은 틀린 것으로 셉니다." + NL + NL : "") +
        (isEnd() ? "답안을 제출하고 채점할까요?" : "이대로 끝내고 결과를 볼까요?");
      if (!confirm(msg)) return;
    }
    // 한 번에 채점: 모범 답안과 다른 주관식 답은 결과 전에 스스로 채점한다
    if (session.keys.some(function (k) { return session.answers[k] === "pending"; })) return renderSelfGradeAll();
    finish();
  }
  // 주관식 채점 화면(한 번에 채점의 답안 제출 뒤): 내 답 · 모범 답안 · 해설(펼치기) · 맞혔다/틀렸다
  function renderSelfGradeAll() {
    setNav("");
    const keys = session.keys.filter(function (k) { return session.answers[k] === "pending" || (session.sg && session.sg[k]); });
    session.sg = session.sg || {};
    keys.forEach(function (k) { session.sg[k] = true; });
    persist();
    const left = keys.filter(function (k) { return session.answers[k] === "pending"; }).length;
    let html = '<p class="ov-kicker">답안 제출</p><h1>주관식 채점</h1>' +
      '<p class="sub">모범 답안과 똑같지 않은 주관식 답 ' + keys.length + "개입니다. 해설을 보고 직접 채점하면 결과가 나옵니다.</p>" +
      '<div class="stack sg-list">' + keys.map(function (k) {
        const r = qv(k, session), i = session.keys.indexOf(k), a = session.answers[k];
        r.clip = (session.clips || {})[k];
        return '<div class="card sg-item">' +
          '<div class="rq"><b>' + (i + 1) + ".</b> " + fmt(stemOf(qStem(r.q).replace("[공통 지문] ", ""))) + "</div>" +
          '<dl class="sg-dl"><dt>내 답</dt><dd class="myans">' + esc(r.q.lsn ? typedShow((session.typed || {})[k]) : (session.typed || {})[k] || "") + "</dd>" +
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
      if (session.clips && session.clips[k]) it.clip = session.clips[k];   // 듣기 퀴즈: 들려준 영상·구간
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

  // ---------- rendering: explanations ----------
  // 주차별 기출 세트(2026-11-10): 문항 메모(note), 함께 알기(tg), 강의록 근거가 없는 선지(쪽 null)
  function explanationHTML(key, order, chosenOrig, rOverride) {
    const r = rOverride || qByKey(key);
    if (r.q.lsn) return listenExplainHTML(r);
    if (isExam(r.quiz)) return examExplanationHTML(r, chosenOrig);
    const q = r.q;
    let html = lectureExplanationHTML(r, order, chosenOrig);
    if (q.note) html = '<div class="xnote">' + fmt(q.note) + "</div>" + html;
    if (q.tg && q.tg.length) html += '<div class="together"><b>함께 알기</b><ul>' + q.tg.map(function (t) { return "<li>" + fmt(t) + "</li>"; }).join("") + "</ul></div>";
    return html;
  }
  // 듣기 퀴즈 해설: 정답 · 이번에 들은 영상(연주자·구간) · 학습지 영상. 문제 화면(r.inQuiz)에서는 가린 영상을 걷어 보거나
  // 학습지 영상으로 바꿔 듣는 단추, 결과·채점 화면에서는 YouTube로 여는 링크만 둔다
  function listenExplainHTML(r) {
    const it = r.q.lsn, c = r.clip, st = lsStudyOf(it), pv = c ? lsVideoOf(it, c.id) : null;
    const rows = [["정답", "<b>" + esc(it.comp) + " · " + esc(it.title) + "</b>" + (it.detail ? ' <span class="hint">' + esc(it.detail) + "</span>" : "")]];
    if (c && pv) rows.push(["이번에 들은 것", esc(pv.by) + " · " + (pv.study ? "학습지 영상" : "다른 연주자 영상") + " · " + fmtClock(c.s) + "부터 " + c.d + "초"]);
    rows.push(["학습지 영상", esc(st.by) + " · " + lsSpan(st) + (it.noLink ? " · 학습지에 링크가 없는 곡이라 따로 고른 영상" : "") +
      (st.noEmbed ? " · 사이트 안에서는 재생이 막혀 있어 YouTube에서 엽니다" : "")]);
    return '<dl class="ov-dl ls-dl">' + rows.map(function (x) { return "<dt>" + x[0] + "</dt><dd>" + x[1] + "</dd>"; }).join("") + "</dl>" +
      '<div class="actions ls-acts">' +
        (r.inQuiz && c ? '<button class="btn small" data-act="lsshow">이번 영상 보기</button>' +
          (pv && pv.study || st.noEmbed ? "" : '<button class="btn small" data-act="lsstudy">학습지 영상 듣기</button>') : "") +
        (c ? '<a class="btn small" href="' + esc(ytURL(c.id, c.s)) + '" target="_blank" rel="noopener">이번 영상 YouTube에서 열기</a>' : "") +
        (!c || c.id !== st.id ? '<a class="btn small" href="' + esc(ytURL(st.id, st.s)) + '" target="_blank" rel="noopener">학습지 영상 YouTube에서 열기</a>' : "") +
      "</div>";
  }
  // 근거 인용 칸: 쪽이 없으면(2026 강의록에 없는 내용) 인용·사진 없이 안내만
  function quoteHTML(ref, ex, extra) {
    if (!ex[1]) return '<blockquote class="ex-quote none"><span class="src">강의록 근거 없음</span>2026 강의록에서 다루지 않은 내용입니다.</blockquote>';
    return '<blockquote class="ex-quote"><span class="src">강의노트 ' + esc(ref.long) + (extra || "") + "</span>" + fmt(ex[2]) + "</blockquote>";
  }
  function lectureExplanationHTML(r, order, chosenOrig) {
    const q = r.q;
    let html = "";
    if (q.c) html += '<div class="concept"><b>기본 개념</b>' + fmt(q.c) + "</div>";
    if (q.sx) return html + comboExplanationHTML(r, order, chosenOrig);
    // 단답형(t "self"): 모범 답안(h)과 해설 항목(e)만 있다. 선지가 없으므로 e를 차례로 보인다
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
    // 정답이 여럿일 수 있다(고르기형 pick: a가 배열, 고른 것도 배열)
    const ansSet = answerSet(q);
    const chosenSet = Array.isArray(chosenOrig) ? chosenOrig : (typeof chosenOrig === "number" ? [chosenOrig] : []);
    // 근거 슬라이드가 같은 선지는 한 칸으로 묶고 사진은 하나만 보여 준다.
    // 슬라이드 사진이 없는 과목(noImg)은 선지마다 따로 두고 원문 인용만 보여 준다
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
      // 각 선지의 근거(강의노트 원문)는 그 선지 해설 바로 아래에 둔다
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
          quoteHTML(g.ref, ex, many ? " · " + optLab(q, it.di) + " 근거" : "") + "</div>";
        if (quotes.indexOf(ex[2]) < 0) quotes.push(ex[2]);
      });
      html += '<div class="ex' + (many ? " grouped" : "") + (noImg || g.none ? " noimg" : "") + (hasCorrect ? " is-correct" : (hasChosenWrong ? " is-chosen-wrong" : "")) + '">' +
        "<div>" + body + "</div>" +
        (noImg || g.none ? "" : thumbHTML(g.ref, g.ref.long + " — " + quotes.join(" / "))) +
        "</div>";
    });
    return html + "</div>";
  }

  // 조합형(ㄱㄴㄷㄹ·가나다라·I II III IV·ABCD): 선지 번호가 아니라 보기 하나하나를 해설하고, 슬라이드도 보기별로 연결한다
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
          '<blockquote class="ex-quote"><span class="src">강의노트 ' + esc(g.ref.long) + (many ? " · " + esc(l) + " 근거" : "") + "</span>" +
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

  // 기출 해설 원고(expl) 한 줄씩: # 소제목, - 글머리, ①… 선지, → 고친 문장, ! 주의, + 함께 알기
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

  // 기출 발문: [공통 지문], | 표 |, [그림] 줄을 따로 그린다
  // 보기 줄: ㄱ. 가. A. a) I. (가) 로 시작하는 줄. 이어지는 보기 줄은 보기 상자 하나에 담는다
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
        // 해설지에 정리해 둔 그림이 있으면 그 그림만 보여 준다(한 번만). 없으면 원본 시험지 쪽을 보여 준다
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
        out += '<div class="figline">' + thumbHTML(ref, "원본 시험지 " + ref.long) + '<span class="hint">그림·표는 원본 시험지에서 확인 (눌러서 크게 보기)</span></div>';
        return;
      }
      para.push(t);
    });
    flush(); flushBox();
    return out;
  }

  // ---------- views ----------
  function sparkSVG(vals, w, h) {
    if (!vals.length) return "";
    w = w || 120; h = h || 30;
    const n = vals.length;
    const pts = vals.map(function (v, i) {
      return [n === 1 ? w / 2 : 4 + i * (w - 8) / (n - 1), h - 3 - v / 100 * (h - 6)];
    });
    const d = pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
    const last = pts[pts.length - 1];
    return '<svg class="spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '">' +
      '<path d="' + d + '" fill="none" stroke="var(--accent)" stroke-width="2"/>' +
      '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="3" fill="var(--accent)"/></svg>';
  }

  function quizCard(meta, n) {
    const fa = fullAttempts(meta.id);
    const last = lastAttempt(meta.id);
    const best = fa.reduce(function (m, a) { return Math.max(m, pct(a)); }, 0);
    const wrongN = last ? last.items.filter(function (i) { return !i.correct; }).length : 0;
    const mix = isMix(meta.id);
    const exam = isExam(meta);
    let extra = "";
    if (exam) {
      const nSelf = meta.questions.filter(function (q) { return qType(q) === "self"; }).length;
      if (nSelf) extra = "<span>스스로 채점 " + nSelf + "</span>";
    }
    return '<div class="card quiz-card' + (mix ? " special" : "") + (exam ? " exam" : "") + '">' +
      '<div class="wk">' + esc(mix ? mixWeeks(meta.id) : meta.week + (meta.prof ? " · " + meta.prof : "")) + "</div>" +
      '<div class="ttl">' + esc(meta.title) + "</div>" +
      '<div class="meta"><span>' + n + "문항</span>" + extra +
        (fa.length
          ? "<span>응시 <b>" + fa.length + "</b>회</span><span>최근 <b>" + pct(fa[fa.length - 1]) + "%</b></span><span>최고 <b>" + best + "%</b></span>"
          : "<span>아직 응시 기록 없음</span>") +
      "</div>" +
      '<div class="row">' +
        "<div>" + sparkSVG(fa.map(pct)) + "</div>" +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">' +
          (!mix && wrongN ? '<button class="btn small" data-act="wrong" data-id="' + meta.id + '">틀린 ' + wrongN + "문제</button>" : "") +
          '<button class="btn small" data-act="print" data-id="' + meta.id + '" title="문제지·해설지 인쇄">인쇄</button>' +
          '<button class="btn small primary" data-act="start" data-id="' + meta.id + '">' + (fa.length ? "다시 풀기" : "시작") + "</button>" +
        "</div>" +
      "</div>" +
    "</div>";
  }

  // 한 주차에 회차(1회·2회…)가 여럿이면 카드 하나에 묶는다
  // 기출은 판(복기 원본 / Claude 보완)을 한 카드에 묶는다
  // docs(2026-12-01 사용자 지시 "강의록은 별도 탭이 아니라 과목 선택에서 — 주 차 칸에 함께"): 그 주 차의 강의록·기출 보완판·슬라이드 해설을
  // 카드 맨 위 줄들로 보인다(docRowsHTML). 문제 세트가 없고 강의록만 있는 주 차도 카드가 생긴다(list가 비어 있음)
  function weekGroupCard(list, exam, docs) {
    docs = docs || [];
    const first = list[0];
    const hd = docs.filter(function (d) { return d.kind === "lecture"; })[0] || docs[0];
    // 한 주 차에 주제가 다른 세트가 여럿이면(생명과학의세계 5주 차 '면역과 알레르기 기출'·'바이러스 감염과 백신 기출', 2026-12-01)
    // 카드 제목에 주제를 모두 적고, 줄마다 세트 제목을 그대로 보인다(회차·CBT·교수 구분 꼬리는 떼고 비교)
    const topicOf = function (t) { return String(t).replace(/ \([^)]*\)$/, "").replace(/ (?:\d+회|기출)$/, ""); };
    const topics = exam || !list.length ? [] : list.map(function (q) { return topicOf(q.title); }).filter(function (t, i, a) { return a.indexOf(t) === i; });
    const mixed = topics.length > 1;
    const base = !first ? hd.title : exam ? first.title.replace(/ \(Claude 보완\)$/, "") : mixed ? topics.join(" · ") : first.title.replace(/ (?:\d+회|기출)$/, "");
    // 이번 교수만 세트는 다른 교수 포함 세트 바로 앞에 둔다
    list = list.slice().sort(function (a, b) {
      const ka = a.exsetOf ? 1 : a.exset ? 2 : 0, kb = b.exsetOf ? 1 : b.exset ? 2 : 0;
      return ka - kb;
    });
    const rows = list.map(function (meta) {
      const fa = fullAttempts(meta.id);
      const last = lastAttempt(meta.id);
      const best = fa.reduce(function (m, a) { return Math.max(m, pct(a)); }, 0);
      const wrongN = last ? last.items.filter(function (i) { return !i.correct; }).length : 0;
      const m = meta.title.match(/(\d+회|기출)$/) || meta.title.match(/\((CBT 반영(?: \d+회)?)\)$/);
      // 주차별 기출 세트(2026-11-25): 이번 주차 교수만 / 다른 교수 포함 / 모두 이번 교수
      const pn = String(meta.prof || "").split(/\s*·\s*/).filter(Boolean).join("·");
      const exLab = !meta.exset ? null : meta.exScope === "prof" ? "기출 · " + pn + " 교수님" : meta.exScope === "all" && list.some(function (x) { return x.exsetOf === meta.id; }) ? "기출 · 다른 교수 포함" :
        meta.exScope === "allmine" ? "기출 · " + pn + " 교수님" : "기출";   // "… 기출": 주차별 기출 세트(2026-11-10)   // "… (CBT 반영)"·"… (CBT 반영 2회)" 세트(2026-10-27, 회차 2026-11-03)
      return '<div class="round">' +
        '<div class="round-info"><b>' + esc(exam ? meta.ver || meta.title : mixed ? meta.title : exLab || (m ? m[1] : "연습 문제")) + "</b>" +
          '<span class="meta"><span>' + meta.questions.length + "문항</span>" +
          (fa.length ? "<span>응시 <b>" + fa.length + "</b>회</span><span>최근 <b>" + pct(fa[fa.length - 1]) + "%</b></span><span>최고 <b>" + best + "%</b></span>" : "<span>응시 기록 없음</span>") +
          "</span>" + (fa.length ? sparkSVG(fa.map(pct)) : "") + "</div>" +
        '<div class="round-btns">' +
          (wrongN ? '<button class="btn small" data-act="wrong" data-id="' + meta.id + '">틀린 ' + wrongN + "문제</button>" : "") +
          '<button class="btn small" data-act="print" data-id="' + meta.id + '" title="문제지·해설지 인쇄">인쇄</button>' +
          '<button class="btn small primary" data-act="start" data-id="' + meta.id + '">' + (fa.length ? "다시 풀기" : "시작") + "</button>" +
        "</div>" +
      "</div>";
    }).join("");
    const w = first || hd;
    return '<div class="card quiz-card group' + (exam ? " exam" : "") + '">' +
      '<div class="wk">' + esc(w.week + (w.prof ? " · " + w.prof : "")) + "</div>" +
      '<div class="ttl">' + esc(base) + "</div>" + docRowsHTML(docs) + rows + "</div>";
  }
  // 주 차 카드의 강의록 줄: 강의록(원본) → 기출 보완판 → 슬라이드 해설. 강의록은 'PDF 받기'와 '슬라이드 보기'(사이트 안에서 넘겨 보며 읽은 쪽·회독 수를 센다)
  function docRowsHTML(docs) {
    return docs.slice().sort(function (a, b) { return docKind(a).order - docKind(b).order; }).map(function (d) {
      const k = docKind(d), sl = d.kind === "lecture" && d.pages;
      const r = sl ? rdOf(d.id) : null, started = r && ((r.seen || []).length || r.passes);
      const pc = r ? (r.full ? 100 : Math.round((r.seen || []).length / d.pages * 100)) : 0;
      return '<div class="round doc-row">' +
        '<div class="round-info"><b>' + esc(k.name) + "</b>" + (d.label ? '<span class="lab">' + esc(d.label) + "</span>" : "") +
          '<span class="meta">' + k.meta(d) + (sl ? "<span>" + esc(rdText(d)) + "</span>" : "") + "</span>" +
          (sl ? '<span class="rd-bar" title="' + esc(rdText(d)) + '"><i style="width:' + pc + '%"></i></span>' : "") + "</div>" +
        '<div class="round-btns"><button class="btn small" data-act="doc" data-id="' + esc(d.id) + '">PDF 받기</button>' +
          (sl ? '<button class="btn small primary" data-act="slides" data-id="' + esc(d.id) + '">' + (started ? "이어 읽기" : "슬라이드 보기") + "</button>" : "") +
        "</div></div>";
    }).join("");
  }

  // 과목 화면의 듣기 평가 카드: 듣기 목록(학습) 한 줄 + 듣기 퀴즈(응시 기록·틀린 곡 다시·시작) 한 줄
  function listenCardHTML(L) {
    const n = L.items.length;
    const seen = load(KEY.lsSeen, {});
    const nSeen = L.items.filter(function (it) { return seen[it.k]; }).length;
    const fa = fullAttempts(L.id), last = lastAttempt(L.id);
    const best = fa.reduce(function (m, a) { return Math.max(m, pct(a)); }, 0);
    const wrongN = last ? last.items.filter(function (i) { return !i.correct; }).length : 0;
    return '<div class="card quiz-card group">' +
      '<div class="wk">' + esc(L.title) + "</div>" +
      '<div class="ttl">Listening List · ' + n + "곡</div>" +
      '<div class="round"><div class="round-info"><b>듣기 목록</b><span class="meta"><span>' + n + "곡</span><span>학습지 링크 지점부터 3분</span>" +
        "<span>들은 곡 <b>" + nSeen + "</b>/" + n + "</span></span></div>" +
        '<div class="round-btns"><button class="btn small primary" data-act="lstudy" data-id="' + esc(L.id) + '">열기</button></div></div>' +
      '<div class="round"><div class="round-info"><b>듣기 퀴즈</b><span class="meta"><span>무작위 20곡 · 주관식</span>' +
        (fa.length ? "<span>응시 <b>" + fa.length + "</b>회</span><span>최근 <b>" + pct(fa[fa.length - 1]) + "%</b></span><span>최고 <b>" + best + "%</b></span>" : "<span>응시 기록 없음</span>") +
        "</span>" + (fa.length ? sparkSVG(fa.map(pct)) : "") + "</div>" +
        '<div class="round-btns">' +
          (wrongN ? '<button class="btn small" data-act="wrong" data-id="' + esc(L.id) + '">틀린 ' + wrongN + "곡</button>" : "") +
          '<button class="btn small primary" data-act="start" data-id="' + esc(L.id) + '">' + (fa.length ? "다시 풀기" : "시작") + "</button>" +
        "</div></div>" +
    "</div>";
  }

  // 받는 PDF(data/docs.js + data/lecnotes.js). 2026-12-01부터 과목 화면의 주 차 카드(docRowsHTML)에서 받는다('강의록' 탭은 없앴다 — 사용자 지시).
  // 종류(kind): "lecture" 강의 원본(2026-11-25) / "lecsupp" 기출 보완판(강의록 여백에 기출을 붙인 판) / "guide" 슬라이드 해설(2026-11-11).
  // 게시본은 boot.js의 QUIZ_DOC(id)가 docs/<id>.bin을 풀어 blob URL을 준다. 로컬판은 src 파일을 바로 연다.
  const DOCKIND = {
    lecture: { name: "강의록", suffix: "강의록", order: 0,
      meta: function (d) { return d.kb ? "<span>" + (d.kb >= 1024 ? (d.kb / 1024).toFixed(1) + "MB" : d.kb + "KB") + "</span>" : ""; } },
    lecsupp: { name: "기출 보완판", suffix: "기출 보완판", order: 1,
      meta: function (d) { return "<span>기출 " + d.n + "문항</span><span>강의록 " + d.pages + "쪽</span>"; } },
    guide: { name: "슬라이드 해설", suffix: "슬라이드 해설", order: 2,
      meta: function (d) { return "<span>슬라이드 " + d.slides + "장</span><span>해설 " + d.pages + "쪽</span>"; } }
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
    const name = koWeek(subj + d.week + " " + d.title.replace(/\s*:\s*/g, " - ").replace(/[\\/*?"<>|]/g, "·") + " (" + docKind(d).suffix + (d.label ? " · " + d.label.replace(/[\\/*?"<>|:]/g, "·") : "") + ").pdf");
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = "받는 중…";
    const p = window.QUIZ_DOC ? window.QUIZ_DOC(d.id) : Promise.resolve(encodeURI(d.src));
    p.then(function (url) {
      const a = document.createElement("a");
      a.href = url; a.download = name; a.rel = "noopener";
      document.body.appendChild(a); a.click(); a.remove();
    }, function (e) { alert("PDF를 받지 못했습니다: " + (e && e.message || e)); })
      .then(function () { btn.disabled = false; btn.textContent = label; });
  }

  // 기출 목록은 최신 시험부터: 연도 → 학기 → 기말·중간 → (같은 시험이면) 실제 시험, 대비 모음 순. 문제집(v2021)은 그 해로 친다.
  function examRank(qz) {
    const t = qz.title || "";
    let m = t.match(/^(\d{4})학년도\s*(\d)학기\s*(중간|기말)?/);
    if (m) return +m[1] * 1000 + +m[2] * 100 + (m[3] === "기말" ? 20 : m[3] === "중간" ? 10 : 0) + (/대비/.test(t) ? 0 : 5);
    m = t.match(/\(v(\d{4})\)/) || t.match(/(\d{4})/);
    return m ? +m[1] * 1000 : 0;
  }

  // 최근 사이트 업데이트(data/updates.js, 배포 때 d.bin에 함께 들어간다) — 홈 화면 카드
  function updatesHTML() {
    const ups = (window.QUIZ_UPDATES || []).slice(0, 6);
    if (!ups.length) return "";
    const day = function (s) { const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? +m[2] + "월 " + +m[3] + "일" : String(s); };
    const one = function (u) {
      return '<div class="upd-day"><span class="upd-date">' + esc(day(u.d)) + "</span><ul>" +
        u.items.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul></div>";
    };
    // 2026-12-01 사용자 지시: 작게 접어 두고 '펼치기'로 연다 — 접힌 모습은 날짜·건수 한 줄. 연 상태는 이 브라우저에 기억한다(mq_upd_open)
    return '<details class="card updates" id="updBox"' + (load("mq_upd_open", false) ? " open" : "") + ">" +
      '<summary class="upd-sum"><b>최근 업데이트</b><span class="hint">' + esc(day(ups[0].d)) + " · " + ups[0].items.length + '건</span><span class="upd-tog"></span></summary>' +
      '<div class="upd-body">' + one(ups[0]) +
      (ups.length > 1 ? '<details class="upd-prev"><summary>이전 업데이트</summary>' + ups.slice(1).map(one).join("") + "</details>" : "") + "</div></details>";
  }

  function pickerHTML() {
    const gradeBtns = GRADES.map(function (g) {
      const ok = subjectsOfGrade(g).some(function (s) { return hasData(s.id); });
      return '<button type="button" data-grade="' + esc(g) + '" class="' + (g === settings.grade ? "on" : "") + '"' + (ok ? "" : " disabled title=\"아직 문항 없음\"") + ">" + esc(g) + "</button>";
    }).join("");
    const subjBtns = subjectsOfGrade(settings.grade).map(function (s) {
      const nl = lectureQuizzes(s.id).length, ne = examQuizzes(s.id).length, nd = docsOf(s.id).length;
      return '<button type="button" data-subject="' + s.id + '" class="' + (s.id === settings.subject ? "on" : "") + '"' + (nl + ne + nd ? "" : " disabled") + ">" +
        esc(s.name) + "</button>";
    }).join("");
    return '<div class="picker">' +
      '<div class="picker-row"><span class="picker-label">학년</span><div class="seg">' + gradeBtns + "</div></div>" +
      '<div class="picker-row"><span class="picker-label">과목</span><div class="seg">' + (subjBtns || '<span class="hint">이 학년은 아직 과목이 없다.</span>') + "</div></div>" +
      "</div>";
  }

  function renderHome() {
    setNav("home");
    ensureSelection();
    const subj = SUBJ[settings.subject];
    const locked = !!window.QUIZ_LOCKED;
    let html = "<h1>과목 선택</h1>" +
      pickerHTML() + updatesHTML();
    if (locked) {
      const u = window.QuizAuth && window.QuizAuth.user();
      html += '<div class="card resume"><div>' + (u ? "<b>승인 대기 중</b> — 관리자가 승인하면 자동으로 문항이 열립니다." : "사이트 이용을 위해 로그인해주시기 바랍니다.") + "</div>" +
        '<div><button class="btn small primary" data-act="login">' + (u ? "지금 확인" : "로그인") + "</button></div></div>";
    }

    if (!locked) sessionList().forEach(function (s) {
      const m = quizMeta(s.quizId);
      const answered = Object.keys(s.answers).length;
      const sname = SUBJ[subjectOf(s.quizId)] ? SUBJ[subjectOf(s.quizId)].name + " · " : "";
      const note = (s.redo ? " · 문항이 바뀐 " + s.redo + "개는 다시 풀어야 한다" : "") + (s.dropped ? " · 없어진 문항 " + s.dropped + "개는 뺐다" : "");
      html += '<div class="card resume"><div><b>풀던 퀴즈</b> — ' + esc(sname + (isMix(s.quizId) ? m.title : m.week + " " + m.title)) +
        " (" + modeLabel(s.mode) + ", " + answered + "/" + s.keys.length + " 답함" + (s.upd ? ", " + fmtDate(s.upd) + " 마지막" : "") + ")" + esc(note) + "</div>" +
        '<div style="display:flex;gap:6px"><button class="btn small" data-act="discard" data-id="' + s.id + '">버리기</button>' +
        '<button class="btn small primary" data-act="resume" data-id="' + s.id + '">이어 풀기</button></div></div>';
    });

    // 선지·문제 섞기와 채점 방식은 시험 개요 화면에서 고른다(2026-11-25)

    if (subj) {
      const lq = lectureQuizzes(subj.id), eq = examQuizzes(subj.id);
      html += "<h2>" + esc(subj.name) + ' <span class="badge">' + esc(subj.grade + " " + subj.term) + "</span></h2>";
      // 듣기 평가(2026-12-01): 학습지 곡 목록(듣기 목록)과 듣기 퀴즈를 연습 문제 위에 둔다
      const lz = LISTEN.filter(function (L) { return L.subjectId === subj.id; });
      if (lz.length) html += '<h3 class="sec" style="margin-top:0">듣기 평가 <span class="hint">학습지 곡 목록 · YouTube로 재생</span></h3>' +
        '<div class="quiz-grid">' + lz.map(listenCardHTML).join("") + "</div>";
      // 받는 PDF(기출+강의록·슬라이드 해설·강의 원본)는 2026-12-01부터 주 차 카드 안에 있다('강의록' 탭 없음).
      // 연습 문제(2026-11-25 사용자 지시 "중간고사 범위에 해당하는 예제 박스는 폴더로 숨겨서 기말에 집중"):
      // 기말 범위 주 차와 기말 랜덤을 위에 펼쳐 두고, 중간 범위(과목 mixRanges의 "mid", 1~7주 차) 주 차와 중간 랜덤은
      // 접힌 폴더(details#foldMid) 안에 둔다. 폴더를 연 상태는 이 브라우저에 기억한다(mq_fold_mid).
      // 주 차 카드(2026-12-01): 연습 문제와 그 주 차의 강의록(data/lecnotes.js·docs.js)을 한 카드에. 주 차 순서
      const dl = docsOf(subj.id);
      if (lq.length || dl.length) {
        const groups = [], byWeek = {};
        const grp = function (w) {
          if (!byWeek[w]) { byWeek[w] = []; byWeek[w].week = w; byWeek[w].docs = []; groups.push(byWeek[w]); }
          return byWeek[w];
        };
        lq.forEach(function (qz) { grp(qz.week).push(qz); });
        dl.forEach(function (d) { grp(d.week).docs.push(d); });
        groups.sort(function (a, b) { return weekNum(a) - weekNum(b); });
        const mid = (subj.mixRanges || []).filter(function (r) { return r.key === "mid"; })[0];
        const isMid = function (g) { return !!mid && weekNum(g) >= mid.from && weekNum(g) <= mid.to; };
        const card = function (g) { return g.length > 1 || g.docs.length ? weekGroupCard(g, false, g.docs) : quizCard(g[0], g[0].questions.length); };
        const mixCards = function (ids) {
          return ids.map(function (id) { return { id: id, n: mixCount(id) }; }).filter(function (x) { return x.n > 0; })
            .map(function (x) { return quizCard(quizMeta(x.id), Math.min(20, x.n)); }).join("");
        };
        const mixIds = subj.mixRanges ? subj.mixRanges.map(function (r) { return "MIX:" + subj.id + ":" + r.key; }) : ["MIX:" + subj.id];
        const midMix = mixIds.filter(function (id) { return /:mid$/.test(id); }), restMix = mixIds.filter(function (id) { return !/:mid$/.test(id); });
        const fin = groups.filter(function (g) { return !isMid(g); }), md = groups.filter(isMid);
        const finHTML = fin.map(card).join("") + mixCards(restMix);
        html += '<h3 class="sec"' + (lz.length ? "" : ' style="margin-top:0"') + '>강의록·연습 문제 <span class="hint">주차마다 강의록(PDF 받기·슬라이드 보기)과 문항</span></h3>' +
          (finHTML ? '<div class="quiz-grid">' + finHTML + "</div>" : '<p class="empty">기말고사 범위의 강의록·연습 문제는 아직 없습니다.</p>');
        if (md.length) {
          html += '<details class="fold" id="foldMid"' + (load("mq_fold_mid", false) ? " open" : "") + ">" +
            '<summary><b>중간고사 범위</b><span class="hint">' + mid.from + "~" + mid.to + "주차 · " + md.length + "개 주차 · 강의록·랜덤 포함</span></summary>" +
            '<div class="quiz-grid">' + md.map(card).join("") + mixCards(midMix) + "</div></details>";
        }
      }
      if (eq.length) {
        html += '<h3 class="sec">기출 문제 <span class="hint">해설지 원고 기반 · 서술형·복기 실패 문항은 해설을 보고 스스로 채점</span></h3>' +
          '<div class="quiz-grid">' + (function () {
            const groups = [], byBase = {};
            eq.forEach(function (qz) { const k = qz.base || qz.id; if (!byBase[k]) { byBase[k] = []; groups.push(byBase[k]); } byBase[k].push(qz); });
            groups.sort(function (a, b) { return examRank(b[0]) - examRank(a[0]); });   // 최신 기출부터(같은 순위는 원래 순서)
            return groups.map(function (g) { return g.length > 1 ? weekGroupCard(g, true) : quizCard(g[0], g[0].questions.length); }).join("");
          })() + "</div>";
      }
    }

    if (!locked) html += '<div class="footer-tools">' +
      '<button class="btn small" data-act="export">기록 내보내기 (JSON)</button>' +
      '<label class="btn small" style="cursor:pointer">기록 가져오기<input type="file" id="importFile" accept="application/json,.json" hidden></label>' +
      '<button class="btn small" data-act="reset">기록 초기화</button>' +
      '<span class="hint">' + (Sync.enabled() ? "응시 기록은 서버에 자동 저장되어 다른 기기에서도 연동됩니다." : "응시 기록은 이 브라우저에 저장됩니다. 브라우저를 바꾸기 전에 내보내 두세요.") + "</span>" +

      "</div>";

    setHTML(html);
    const fm = document.getElementById("foldMid");
    if (fm) fm.addEventListener("toggle", function () { save("mq_fold_mid", fm.open); });
    const ub = document.getElementById("updBox");
    if (ub) ub.addEventListener("toggle", function () { save("mq_upd_open", ub.open); });
    if (locked) return;
    document.getElementById("importFile").onchange = importHistory;
  }

  // ---------- 시험 개요(2026-11-25 사용자 지시) ----------
  // 목록의 '시작'·'틀린 N문제'·결과 화면의 '다시 풀기'는 바로 시작하지 않고 이 화면을 먼저 보인다.
  // 문항 구성·출처·출제·응시 기록·풀이 방법을 설명하고, 채점 방식(바로 채점 / 한 번에 채점)과 섞기를 고른 뒤 '시작'.
  // 같은 퀴즈를 풀던 기록이 있으면 '이어 풀기'와 '새로 시작'을 함께 보인다(예전의 확인 창을 대신한다).
  let ovCtx = null;
  function srcSummary(qs) {
    const seen = [], add = function (x) { if (x && seen.indexOf(x) < 0) seen.push(x); };
    qs.forEach(function (q) {
      String(q.src || (String(q.q || "").match(SRC_TAG) || [])[1] || "").split(/\s*[=≈]\s*/).forEach(function (seg) {
        const m = seg.match(/^(20\d\d (?:중간|기말)|20\d\d 인터넷문제|기출문제집|★ (?:중간|기말) 정리)/);
        if (m) add(m[1].replace(/^★ /, ""));
      });
    });
    return seen.sort(function (a, b) {
      const ya = +(a.match(/20\d\d/) || [0])[0], yb = +(b.match(/20\d\d/) || [0])[0];
      return yb - ya || (a < b ? -1 : 1);
    });
  }
  function renderOverview(quizId, mode) {
    const mix = isMix(quizId);
    if (!mix && !BY_ID[quizId]) return renderHome();
    setNav("");
    const qz = BY_ID[quizId], meta = quizMeta(quizId);
    const subjName = SUBJ[subjectOf(quizId)] ? SUBJ[subjectOf(quizId)].name : "";
    const exam = !mix && isExam(qz);
    const lsq = !mix && isListen(qz);   // 듣기 퀴즈(2026-12-01)
    let qs, n;
    if (mix) { qs = []; mixQuizzes(quizId).forEach(function (z) { qs = qs.concat(z.questions); }); n = Math.min(20, qs.length); }
    else if (mode === "wrong") {
      const last = lastAttempt(quizId);
      qs = last ? last.items.filter(function (it) { return !it.correct && qByKey(it.key); }).map(function (it) { return qByKey(it.key).q; }) : [];
      if (!qs.length) return renderHome();
      n = qs.length;
    } else if (lsq) {
      const off = settings.lsOff || [];
      qs = qz.questions.filter(function (q) { return off.indexOf(q.lsn.comp) < 0; });
      n = Math.min(20, qs.length);
    } else { qs = qz.questions; n = qs.length; }
    ovCtx = { quizId: quizId, mode: mix || (lsq && mode !== "wrong") ? "mix" : mode === "wrong" ? "wrong" : "full" };

    const cnt = { mc: 0, multi: 0, pick: 0, self: 0 };
    qs.forEach(function (q) { cnt[qType(q)] = (cnt[qType(q)] || 0) + 1; });
    const kinds = [["mc", "한 개 고르기"], ["multi", "여러 개 고르기"], ["pick", "모두 고르기"], ["self", "주관식"]]
      .filter(function (k) { return cnt[k[0]]; }).map(function (k) { return k[1] + " " + cnt[k[0]]; });
    const fa = fullAttempts(quizId);
    const best = fa.reduce(function (m, a) { return Math.max(m, pct(a)); }, 0);
    const srcs = mix ? [] : srcSummary(qs);
    const ex = sessionList().filter(function (s) {
      const k = Object.keys(s.answers).length;
      return s.quizId === quizId && s.mode === ovCtx.mode && k > 0 && k < s.keys.length;
    })[0];

    const rows = [];
    if (lsq) {
      // 듣기 퀴즈: 곡 수 · 범위(작곡가 고르기) · 듣는 방식
      const L = LBY[quizId], off = settings.lsOff || [], comps = [];
      L.items.forEach(function (it) { if (comps.indexOf(it.comp) < 0) comps.push(it.comp); });
      rows.push(["문항", '<span id="ovN">' + (mode === "wrong" ? "지난번에 틀린 " + n : "무작위 " + n) + "곡</span> · 주관식(작곡가·곡명 입력)"]);
      if (mode !== "wrong") rows.push(["범위", '<span class="ls-comps">' + comps.map(function (c) {
        const k = L.items.filter(function (it) { return it.comp === c; }).length;
        return '<label><input type="checkbox" class="lsoff" value="' + esc(c) + '"' + (off.indexOf(c) < 0 ? " checked" : "") + "> " + esc(c) + " " + k + "</label>";
      }).join("") + "</span>"]);
      rows.push(["듣기", "곡마다 학습지 영상과 다른 연주자 영상 가운데 하나를 골라, 학습지 구간(링크 지점부터 3분)에 해당하는 부분에서 " + LS_DUR + "초를 무작위로 들려줍니다. 영상은 답을 낼 때까지 가려 둡니다."]);
    } else
    rows.push(["문항", (mix ? "범위 안에서 무작위 " + n : mode === "wrong" ? "지난번에 틀린 " + n : n) + "문항" + (mix ? "" : " (" + kinds.join(" · ") + ")")]);
    if (mix) rows.push(["범위", esc(mixWeeks(quizId)) + " · " + mixQuizzes(quizId).length + "개 세트(연습 문제·주차별 기출)에서 뽑습니다"]);
    if (!mix && qz.prof) rows.push(["강의", esc(qz.week + " · " + qz.prof + " 교수님")]);
    if (!mix && qz.exset) {
      const pn = String(qz.prof || "").split(/\s*·\s*/).filter(Boolean).join("·");
      rows.push(["출제", qz.exScope === "prof" ? "2026 담당 " + esc(pn) + " 교수님이 낸 문항만" :
        qz.exScope === "allmine" ? "모두 2026 담당 " + esc(pn) + " 교수님 출제" :
        qz.exScope === "all" ? "다른 교수님 출제 문항까지 모두(문항마다 출처 옆에 출제 교수 표시)" : "교수별로 나누지 않음"]);
    }
    if (srcs.length) rows.push(["출처", esc(srcs.join(" · "))]);
    rows.push(["시간", "제한 없음 · 걸린 시간은 결과에 남습니다"]);
    rows.push(["응시 기록", fa.length ? "응시 " + fa.length + "회 · 최근 " + pct(fa[fa.length - 1]) + "% · 최고 " + best + "%" : "처음 응시"]);

    const g = settings.gradeMode === "end" ? "end" : "instant";
    const noShuffle = exam;   // 기출 시험은 해설이 ①② 번호를 가리켜 섞지 않는다
    const how = [
      "답안 표기란의 번호를 누르면 어느 문항으로든 갈 수 있습니다.",
      "모르는 문항은 답하지 않고 '다음'으로 넘어갔다가 나중에 돌아와 풀 수 있습니다. 넘긴 문항은 답안 표기란에 점선 칸으로 표시됩니다.",
      "마지막 문항 다음에는 아직 답하지 않은 문항으로 돌아갑니다. 답안 표기란 아래 단추로 언제든 끝낼 수 있고, 답하지 않은 문항은 틀린 것으로 셉니다."
    ];
    if (lsq) how.unshift("'재생'을 누르면 " + LS_DUR + "초를 들려줍니다. '처음부터'로 몇 번이든 다시 들을 수 있습니다.",
      "작곡가와 곡명을 입력합니다. 학습지 표기와 같으면(띄어쓰기·대소문자·문장부호 무시) 맞힘으로 채점하고, 다르면 모범 답안을 보고 직접 채점합니다. 한 번에 채점이면 답안을 제출할 때 채점합니다.",
      "답을 낸 뒤에는 가려 둔 영상을 보거나 학습지 영상으로 바꿔 들을 수 있습니다.");
    else if (cnt.self) how.push("주관식은 답을 직접 입력합니다. 모범 답안과 똑같으면(띄어쓰기·대소문자 무시) 맞힘으로 채점하고, 다르면 해설을 보고 직접 채점합니다. 한 번에 채점이면 답안을 제출할 때 채점합니다.");

    let html = '<p class="ov-kicker">시험 개요</p>' +
      "<h1>" + esc(mix ? subjName + " " + meta.title : (exam ? "" : meta.week + " ") + meta.title) + "</h1>" +
      '<p class="sub">' + esc(subjName) + (mix ? "" : " · " + esc(qz.grade + " " + qz.term)) + " · " + modeLabel(ovCtx.mode) + "</p>" +
      '<dl class="ov-dl">' + rows.map(function (r) { return "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>"; }).join("") + "</dl>" +
      (!mix && qz.note ? '<details class="ov-note"><summary>세트 설명</summary><p>' + esc(qz.note) + "</p></details>" : "") +
      '<h2 class="ov-h">풀이 방법</h2><ul class="ov-how">' + how.map(function (h) { return "<li>" + h + "</li>"; }).join("") + "</ul>" +
      '<h2 class="ov-h">설정</h2>' +
      '<div class="ov-set" role="radiogroup" aria-label="채점 방식">' +
        '<label class="ov-opt"><input type="radio" name="ovGrade" value="instant"' + (g === "instant" ? " checked" : "") + ">" +
          "<span><b>문항마다 바로 채점</b><small>답을 고르면 바로 정답과 해설이 나옵니다.</small></span></label>" +
        '<label class="ov-opt"><input type="radio" name="ovGrade" value="end"' + (g === "end" ? " checked" : "") + ">" +
          "<span><b>끝까지 풀고 한 번에 채점</b><small>답안을 제출할 때까지 정답을 보이지 않고, 그 전에는 답을 바꿀 수 있습니다.</small></span></label>" +
      "</div>" +
      (lsq ? '<p class="hint ov-chk">곡과 영상, ' + LS_DUR + "초 구간은 풀 때마다 새로 뽑습니다.</p>" :
      '<div class="ov-chk">' +
        '<label><input type="checkbox" id="setOpts"' + (settings.shuffleOpts ? " checked" : "") + (noShuffle ? " disabled" : "") + "> 선지 순서 섞기</label>" +
        '<label><input type="checkbox" id="setQs"' + (settings.shuffleQs ? " checked" : "") + (noShuffle || mix ? " disabled" : "") + "> 문제 순서 섞기</label>" +
        (noShuffle ? '<span class="hint">기출 시험은 섞지 않습니다.</span>' : mix ? '<span class="hint">랜덤 문제는 늘 섞입니다.</span>' : "") +
      "</div>") +
      (ex ? '<p class="ov-resume">풀던 기록이 있습니다: ' + Object.keys(ex.answers).length + "/" + ex.keys.length + " 답함 · " +
        (isEnd(ex) ? "한 번에 채점" : "바로 채점") + (ex.upd ? " · " + fmtDate(ex.upd) + " 마지막" : "") + ". 이어 풀면 그때 고른 채점 방식을 따릅니다.</p>" : "") +
      '<div class="ov-acts"><button class="btn" data-act="home">목록으로</button><span></span>' +
        (ex ? '<button class="btn" data-act="begin">새로 시작</button><button class="btn primary" data-act="continue" data-id="' + ex.id + '">이어 풀기</button>'
          : '<button class="btn primary" data-act="begin">시작</button>') +
      "</div>";
    setHTML(html);
    const so = document.getElementById("setOpts"), sq = document.getElementById("setQs");
    if (so) so.onchange = function (e) { settings.shuffleOpts = e.target.checked; saveSettings(); };
    if (sq) sq.onchange = function (e) { settings.shuffleQs = e.target.checked; saveSettings(); };
    // 듣기 퀴즈 범위: 고른 작곡가만(고르지 않은 작곡가를 settings.lsOff에 기억). 한 명도 고르지 않으면 시작할 수 없다
    Array.prototype.forEach.call(document.querySelectorAll("input.lsoff"), function (el) {
      el.onchange = function () {
        settings.lsOff = Array.prototype.filter.call(document.querySelectorAll("input.lsoff"), function (x) { return !x.checked; }).map(function (x) { return x.value; });
        saveSettings();
        const k = BY_ID[quizId].questions.filter(function (q) { return settings.lsOff.indexOf(q.lsn.comp) < 0; }).length;
        const nEl = document.getElementById("ovN"); if (nEl) nEl.textContent = "무작위 " + Math.min(20, k) + "곡";
        const b = app.querySelector('[data-act="begin"]'); if (b) b.disabled = !k;
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="ovGrade"]'), function (el) {
      el.onchange = function () { settings.gradeMode = el.value; saveSettings(); };
    });
    window.scrollTo({ top: 0 });
  }
  function beginFromOverview() {
    if (!ovCtx) return renderHome();
    const el = document.querySelector('input[name="ovGrade"]:checked');
    startQuiz(ovCtx.quizId, ovCtx.mode, { grade: el ? el.value : "instant" });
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
    const graded = answered && !end;           // 정답·해설을 보이는가(한 번에 채점이면 제출 전까지 숨긴다)
    const revealed = t === "self" && session.reveal && session.reveal[key];
    const sel = (session.sel && session.sel[key]) || [];
    const passed = session.passed || {};
    const meta = quizMeta(session.quizId);
    const subjName = SUBJ[subjectOf(session.quizId)] ? SUBJ[subjectOf(session.quizId)].name : "";
    const total = session.keys.length;
    const doneN = Object.keys(session.answers).length;
    const correctN = session.keys.filter(function (k) { return session.answers[k] !== undefined && isRight(qv(k, session).q, session.answers[k]); }).length;

    // 답안 표기란(2026-11-25): 번호 칸을 눌러 어느 문항으로든 간다. 바로 채점이면 맞힘·틀림 색, 한 번에 채점이면 답한 칸만 표시.
    // 답하지 않고 넘긴 문항은 점선 칸. 아래 '끝내고 결과 보기/답안 제출'로 언제든 채점한다(2026-11-25: 'PASS'라는 말은 쓰지 않는다)
    const qmap = '<aside class="qmap" aria-label="답안 표기란"><div class="qmap-h"><span>답안 표기란</span><span>' + doneN + "/" + total + "</span></div>" +
      '<div class="qmap-grid">' + session.keys.map(function (k, i) {
        const a = session.answers[k];
        const st = a === undefined ? (passed[k] ? "pass" : "") : end ? "done" : (isRight(qv(k, session).q, a) ? "ok" : "bad");
        const c = st + (i === session.pos ? " cur" : "");
        const tip = a === undefined ? (passed[k] ? " · 넘김" : "") : end ? " · 답함" : st === "ok" ? " · 맞힘" : " · 틀림";
        return '<button type="button" class="' + c.trim() + '" data-act="jump" data-pos="' + i + '" title="' + (i + 1) + "번" + tip + '">' + (i + 1) + "</button>";
      }).join("") + "</div>" +
      '<div class="qmap-f"><button type="button" class="btn small' + (end ? " primary" : "") + '" data-act="finish">' + (end ? "답안 제출" : "끝내고 결과 보기") + "</button></div></aside>";

    const mixOrWrong = isMix(session.quizId) || session.mode === "wrong";
    const from = srcLine(r, mixOrWrong);
    const showSrc = exam || !!from;
    const num = session.pos + 1;
    let html =
      '<div class="qhead"><div><b>' + esc(subjName + " · " + (isMix(session.quizId) ? meta.title : (exam ? "기출 " : meta.week + " ") + meta.title)) + '</b> <span class="badge">' + modeLabel(session.mode) + "</span>" +
        ' <span class="badge">' + (end ? "한 번에 채점" : "바로 채점") + "</span></div>" +
      "<div>" + num + " / " + total + " · " + (end ? "답함 " + doneN + "/" + total : "맞힘 " + correctN + "/" + doneN) + "</div></div>" +
      '<div class="progress"><i style="width:' + (doneN / total * 100) + '%"></i></div>' +
      '<div class="qwrap">' + qmap +
      '<div class="card qcard">' +
        (showSrc ? '<div class="qsrc">' +
          (from ? '<span class="from"><b>출처</b> ' + from + "</span>" : "") +
          (q.alt ? ' <span class="badge alt">Claude 보완</span>' : "") +
          (t === "multi" ? ' <span class="badge">' + answerSet(q).length + "개 고르기</span>" : "") +
          (t === "pick" ? ' <span class="badge">모두 고르기</span>' : "") +
          (t === "self" ? ' <span class="badge">주관식</span>' : "") + "</div>" : "");

    if (exam) html += examStemHTML(r, esc(String(r.q.label || r.q.n)));   // 기출은 시험 문항 번호(복기 안 된 번호는 건너뛴다)
    if (exam && q.notes && q.notes.length) html += '<div class="xnote">' + q.notes.map(function (n) { return "<div>" + fmt(n) + "</div>"; }).join("") + "</div>";
    if (!exam) html += '<p class="qtext"><span class="qn">' + num + ".</span> " + fmt(stemOf(qStem(q))) + "</p>" + (bogiOf(qStem(q)) ? '<div class="bogi">' + fmt(bogiOf(qStem(q))) + "</div>" : "");
    // 듣기 퀴즈: 플레이어 자리(LS가 이 위에 가린 YouTube 플레이어를 올려놓는다). 답을 낸 뒤 '이번 영상 보기'를 누르면 가림막을 걷는다
    const clip = q.lsn ? lsClip(key) : null;
    if (clip) html += '<div class="ls-slot quiz" data-mode="quiz" data-key="' + esc(key) + '" data-vid="' + esc(clip.id) + '" data-s="' + clip.s + '" data-d="' + clip.d + '"' +
      ((session.lsShown || {})[key] ? ' data-shown="1"' : "") + "></div>";
    // 주차별 기출 세트의 문항 그림(원본 시험지에서 잘라 둔 것)
    if (!exam && q.figs && q.figs.length) html += '<div class="figs">' + q.figs.map(function (src) {
      return '<button type="button" class="thumb figimg" data-src="' + esc(src) + '" data-cap="' + esc(num + "번 그림") + '" title="크게 보기">' +
        '<img data-img="' + esc(src) + '" alt="' + esc(num + "번 그림") + '"></button>';
    }).join("") + "</div>";

    // 선지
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
    if (!end && t === "pick" && !answered) {   // 정답 개수는 보이지 않는다
      html += '<div class="actions"><button class="btn primary" data-act="submit"' + (sel.length ? "" : " disabled") + ">" +
        "제출 (" + sel.length + "개 선택)</button></div>";
    }
    if (end && (t === "multi" || t === "pick")) {
      html += '<p class="hint qsel">' + (t === "multi" ? sel.length + "/" + answerSet(q).length + "개 선택" : sel.length + "개 선택") + " · 고른 것이 그대로 답안이 됩니다</p>";
    }
    // 주관식: 답을 직접 입력한다(Enter 제출 · Shift+Enter 줄바꿈)
    const typed = (session.typed || {})[key] || "";
    if (q.lsn && !revealed && !(end && (chosen === "bad" || (chosen === "ok" && !(session.auto || {})[key])))) {
      const tp = typed.split(NL);
      html += '<div class="selfin lsin"><div class="ls-fields">' +
          '<label>작곡가<input id="lsAnsC" data-key="' + esc(key) + '" autocomplete="off" spellcheck="false" value="' + esc(tp[0] || "") + '"></label>' +
          '<label>곡명<input id="lsAnsT" data-key="' + esc(key) + '" autocomplete="off" spellcheck="false" value="' + esc(tp.slice(1).join(" ")) + '"></label>' +
        "</div>" +
        (end ? '<p class="hint">답안을 제출할 때 학습지 표기와 같으면 맞힘, 다르면 그때 모범 답안을 보고 직접 채점합니다.</p>'
          : '<div class="actions"><button class="btn primary" data-act="selfsubmit">제출</button><button class="btn" data-act="reveal">모르겠음 · 정답 보기</button></div>' +
            '<p class="hint">학습지 표기와 같으면(띄어쓰기·대소문자·문장부호 무시) 맞힘으로 채점하고, 다르면 모범 답안을 보고 직접 채점합니다. 곡명 칸에서 Enter를 누르면 제출합니다.</p>') +
        "</div>";
    } else if (t === "self" && !revealed && !(end && (chosen === "bad" || (chosen === "ok" && !(session.auto || {})[key])))) {
      html += '<div class="selfin"><label for="selfAns">내 답</label>' +
        '<textarea id="selfAns" data-key="' + esc(key) + '" rows="2" placeholder="답을 입력하세요 (Enter 제출 · Shift+Enter 줄바꿈)">' + esc(typed) + "</textarea>" +
        (end ? '<p class="hint">답안을 제출할 때 모범 답안과 똑같으면 맞힘, 다르면 그때 해설을 보고 직접 채점합니다.</p>'
          : '<div class="actions"><button class="btn primary" data-act="selfsubmit">제출</button><button class="btn" data-act="reveal">모르겠음 · 해설 보기</button></div>' +
            '<p class="hint">모범 답안과 똑같으면(띄어쓰기·대소문자 무시) 맞힘으로 채점하고, 다르면 해설을 보고 직접 채점합니다.</p>') +
        "</div>";
    }
    if (revealed && typed.trim()) html += '<div class="myans-line"><b>내 답</b> <span class="myans">' + esc(q.lsn ? typedShow(typed) : typed) + "</span></div>";

    // 오른쪽 단추: 답했든 안 했든 '다음'. 갈 곳이 없으면(마지막이고 남은 문항 없음) 결과 보기 / 답안 제출 / 끝내기
    const target = nextTarget();
    const rightLabel = target === null ? (end ? "답안 제출" : answered ? "결과 보기" : "끝내기") : "다음";
    const rightPrimary = true;
    const navHTML = '<div class="qnav">' +
      '<button class="btn" data-act="prev"' + (session.pos === 0 ? " disabled" : "") + ">이전</button>" +
      '<span class="hint">' + (t === "self" ? "→ 다음 · ← 이전" : "숫자키 1–9로 선택 · Enter/→ 다음") + "</span>" +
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
      if (clip) { r.clip = clip; r.inQuiz = true; }
      html += '<div class="explain" id="verdict">' + explanationHTML(key, order, null, r) + "</div>";
      const auto = (session.auto || {})[key];
      html += answered
        ? '<div class="verdict ' + (chosen === "ok" ? "ok" : "bad") + '">' + (auto ? "정답입니다. 모범 답안과 같습니다." : "스스로 채점: " + (chosen === "ok" ? "맞혔다" : "틀렸다")) + "</div>"
        : '<div class="selfgrade"><span>' + (typed.trim() ? "모범 답안과 다릅니다. 직접 채점하세요." : "내 답은?") + '</span><button class="btn" data-act="selfok">맞혔다</button><button class="btn" data-act="selfbad">틀렸다·모르겠다</button></div>';
    }

    // 해설이 보이면 맨 아래(원래 자리)에도 이전·다음 버튼을 둔다
    if (graded || revealed) html += navHTML;
    html += "</div></div>";   // .qcard, .qwrap

    setHTML(html);
    // 새 문항을 그린 직후 마우스가 그 자리에 있어 선지가 이미 골라진 것처럼 보이지 않게, 마우스를 움직이기 전까지 hover 표시를 끈다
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
    // 듣기 퀴즈 입력: 작곡가 칸 Enter → 곡명 칸, 곡명 칸 Enter → 제출(한 번에 채점이면 다음 문항)
    const lc = document.getElementById("lsAnsC"), lt = document.getElementById("lsAnsT");
    if (lc && lt) {
      lc.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); lt.focus(); } });
      lt.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (isEnd()) go(1); else selfSubmit(); } });
      lc.addEventListener("change", captureTyped); lt.addEventListener("change", captureTyped);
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
    const ty = it && it.typed ? "「" + esc(r.q.lsn ? typedShow(it.typed) : it.typed) + "」 · " : "";
    if (ch === null || ch === undefined) return ty ? ty + "채점 안 함" : "없음";
    if (ch === "ok") return ty + (it && it.auto ? "모범 답안과 같음" : "스스로 채점: 맞힘");
    if (ch === "bad") return ty + "스스로 채점: 틀림";
    const arr = Array.isArray(ch) ? ch : [ch];
    return arr.map(function (o) { return optLab(r.q, order.indexOf(o)) + " " + fmt(r.q.o[o] || ""); }).join(", ");
  }

  function reviewList(att) {
    if (att.legacy) return '<p class="empty">이전 버전 문항으로 푼 기록이라 점수만 남아 있다.</p>';
    return '<div class="stack">' + att.items.map(function (it, i) {
      const r = qv(it.key, it.variant ? { variants: { [it.key]: it.variant } } : null);
      if (!r) return "";
      const stale = !it.variant && !!(r.q.rev && r.q.rev > att.ts);
      const order = stale ? range(r.q.o.length) : (it.order || range(r.q.o.length));
      const exam = isExam(r.quiz);
      const rightTxt = exam || qType(r.q) === "self" ? fmt(r.q.h || "") : answerText(r, order, r.q.a);
      if (r.q.lsn) r.clip = it.clip;
      return '<details class="card review-item"' + (it.correct ? "" : " open") + ">" +
        '<summary><span class="mark ' + (it.correct ? "ok" : "bad") + '">' + (it.correct ? "○" : "✕") + "</span>" +
          '<div><div class="rq">' + (i + 1) + ". " + (r.q.lsn ? "듣기 · " + fmt(r.q.h) : fmt(stemOf(qStem(r.q).replace("[공통 지문] ", "")))) + "</div>" +
          (srcLine(r, isMix(att.quizId) || att.mode === "wrong") ? '<div class="ra from"><b>출처</b> ' + srcLine(r, isMix(att.quizId) || att.mode === "wrong") + "</div>" : "") +
          '<div class="ra">' +
            "내 답 " + (stale ? "(문항이 개정되어 예전 선택을 표시하지 못함)" : answerText(r, order, it.chosen, it)) +
            (it.correct ? "" : " · 정답 " + rightTxt) + "</div></div></summary>" +
        '<div class="explain">' + explanationHTML(it.key, order, stale ? null : it.chosen, r) + "</div>" +
      "</details>";
    }).join("") + "</div>";
  }

  function renderResult(attemptId) {
    setNav("");
    const h = history();
    const att = h.filter(function (a) { return a.id === attemptId; })[0];
    if (!att) return renderHome();
    const meta = quizMeta(att.quizId);
    const subjName = SUBJ[subjectOf(att.quizId)] ? SUBJ[subjectOf(att.quizId)].name : "";
    const p = pct(att);
    let deltaHTML = "";
    if (att.mode !== "wrong") {
      const prev = h.filter(function (a) { return a.quizId === att.quizId && a.mode !== "wrong" && a.ts < att.ts; });
      if (prev.length) {
        const d = p - pct(prev[prev.length - 1]);
        deltaHTML = '<span class="delta ' + (d > 0 ? "up" : d < 0 ? "down" : "same") + '">' + (d > 0 ? "+" + d : d) + "%p</span>" +
          ' <span class="hint">(지난번 ' + pct(prev[prev.length - 1]) + "%)</span>";
      } else deltaHTML = '<span class="delta same">첫 응시</span>';
    }
    const wrongN = att.items.filter(function (i) { return !i.correct; }).length;
    const canRetry = !!BY_ID[att.quizId] || isMix(att.quizId);
    setHTML(
      "<h1>결과</h1>" +
      '<p class="sub">' + esc(subjName + " · " + (isMix(att.quizId) ? meta.title : meta.week + " " + meta.title)) + " · " + modeLabel(att.mode) + " · " + fmtDate(att.ts) +
        (att.legacy ? ' <span class="legacy">(이전 버전 문항)</span>' : "") + "</p>" +
      '<div class="card score-hero"><dl class="score-dl">' +
        '<div><dt>점수</dt><dd class="big">' + att.score + " / " + att.total + "</dd></div>" +
        "<div><dt>정답률</dt><dd>" + p + "%</dd></div>" +
        "<div><dt>소요 시간</dt><dd>" + fmtDur(att.durSec) + "</dd></div>" +
        (deltaHTML ? "<div><dt>지난번 대비</dt><dd>" + deltaHTML + "</dd></div>" : "") +
        "</dl>" +
        '<div class="actions">' +
          (!isMix(att.quizId) && wrongN && !att.legacy ? '<button class="btn" data-act="wrong" data-id="' + att.quizId + '">틀린 ' + wrongN + "문제 다시</button>" : "") +
          (canRetry ? '<button class="btn primary" data-act="start" data-id="' + att.quizId + '">' + (isMix(att.quizId) ? "새 랜덤 20문제" : isListen(BY_ID[att.quizId]) ? "새 무작위 20곡" : "전체 다시 풀기") + "</button>" : "") +
          '<button class="btn" data-act="history">기록</button>' +
          '<button class="btn" data-act="home">과목 선택</button>' +
        "</div></div>" +
      "<h2>문항별 확인</h2>" +
      (att.legacy ? "" : '<p class="sub">틀린 문항은 펼쳐져 있다. 맞힌 문항도 눌러서 해설을 볼 수 있다.</p>') +
      reviewList(att));
  }

  function chartSVG(atts) {
    const W = 640, H = 170, L = 34, R = 12, T = 12, B = 26;
    const n = atts.length;
    const xs = function (i) { return n === 1 ? (L + (W - R)) / 2 : L + i * (W - L - R) / (n - 1); };
    const ys = function (v) { return T + (100 - v) / 100 * (H - T - B); };
    let s = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="점수 추이">';
    [0, 50, 100].forEach(function (v) {
      s += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + ys(v) + '" y2="' + ys(v) + '"/>' +
        '<text x="' + (L - 6) + '" y="' + (ys(v) + 4) + '" text-anchor="end">' + v + "</text>";
    });
    s += '<path class="ln" d="' + atts.map(function (a, i) { return (i ? "L" : "M") + xs(i).toFixed(1) + " " + ys(pct(a)).toFixed(1); }).join(" ") + '"/>';
    atts.forEach(function (a, i) {
      s += '<circle class="pt' + (a.legacy ? " legacy" : "") + '" cx="' + xs(i).toFixed(1) + '" cy="' + ys(pct(a)).toFixed(1) + '" r="4.5"><title>' +
        fmtDate(a.ts) + " · " + a.score + "/" + a.total + " (" + pct(a) + "%)" + (a.legacy ? " · 이전 버전 문항" : "") + "</title></circle>";
      if (n <= 12 || i === n - 1 || i === 0) s += '<text x="' + xs(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + (i + 1) + "회</text>";
    });
    return s + "</svg>";
  }

  function weakQuestions(quizId) {
    const stat = {};
    history().forEach(function (a) {
      (a.items || []).forEach(function (it) {
        if (it.key.slice(0, it.key.lastIndexOf("#")) !== quizId || !qByKey(it.key)) return;
        stat[it.key] = stat[it.key] || { seen: 0, wrong: 0 };
        stat[it.key].seen++;
        if (!it.correct) stat[it.key].wrong++;
      });
    });
    return Object.keys(stat).filter(function (k) { return stat[k].wrong > 0; })
      .sort(function (a, b) { return stat[b].wrong / stat[b].seen - stat[a].wrong / stat[a].seen || stat[b].wrong - stat[a].wrong; })
      .slice(0, 3).map(function (k) { return { key: k, s: stat[k] }; });
  }

  // ---------- 화면 모드 ----------
  // 자동(기기 설정) → 라이트 → 다크. 고른 값은 이 브라우저에 기억한다(index.html 머리의 짧은 스크립트가 처음부터 입힘)
  const THEMES = [["auto", "자동(기기 설정)"], ["light", "라이트"], ["dark", "다크"]];
  function curTheme() { const t = document.documentElement.getAttribute("data-theme"); return t === "light" || t === "dark" ? t : "auto"; }
  function themeIcon(t) {
    return t === "light" ? '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></g></svg>'
      : t === "dark" ? '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg>';
  }
  function setupTheme() {
    const nav = document.querySelector(".topnav");
    if (!nav || document.getElementById("themeBtn")) return;
    const b = document.createElement("button");
    b.type = "button"; b.id = "themeBtn"; b.className = "navbtn theme-btn";
    const paint = function () {
      const t = curTheme(), name = THEMES.find(function (x) { return x[0] === t; })[1];
      b.innerHTML = themeIcon(t);
      b.title = "화면: " + name + " — 눌러서 바꾸기"; b.setAttribute("aria-label", b.title);
    };
    b.onclick = function () {
      const i = THEMES.findIndex(function (x) { return x[0] === curTheme(); });
      const next = THEMES[(i + 1) % THEMES.length][0];
      if (next === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.setAttribute("data-theme", next);
      try { if (next === "auto") localStorage.removeItem("mq_theme"); else localStorage.setItem("mq_theme", next); } catch (e) { /* ignore */ }
      paint();
    };
    paint();
    nav.insertBefore(b, nav.firstChild);
  }
  setupTheme();

  // ---------- 글꼴 ----------
  // 전체 화면(--font)과 문제·해설(--qfont)을 따로 고른다. 기본은 전체 IBM Plex Sans KR, 문제 맑은 고딕(2026-11-25 사용자 지시).
  // 사용자가 직접 고른 값만 이 브라우저에 기억하고(mq_font, user: true), index.html 머리의 짧은 스크립트가 처음부터 입힌다.
  // 고른 적이 없으면 기본값을 따르므로 기본값을 바꾸면 모두에게 바로 적용된다(예전 판이 자동으로 적어 둔 값은 user가 없어 무시).
  // 컴퓨터에 없는 글꼴은 웹 글꼴을 그때 받아 온다(url). 받아 오는 동안에는 뒤쪽 글꼴로 보인다.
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
    if (byUser === "reset") remove("mq_font");
    else if (byUser) save("mq_font", { user: true, ui: ui.id, q: q.id, uiCss: ui.css, qCss: q.css, uiUrl: ui.url || null, qUrl: q.url || null });
  }
  function setupFont() {
    const nav = document.querySelector(".topnav");
    if (!nav || document.getElementById("fontBtn")) return;
    const b = document.createElement("button");
    b.type = "button"; b.id = "fontBtn"; b.className = "navbtn font-btn"; b.textContent = "가";
    b.title = "글꼴 고르기"; b.setAttribute("aria-label", b.title);
    const pop = document.createElement("div");
    pop.className = "fontpop"; pop.id = "fontPop"; pop.hidden = true;
    const opts = function (sel) {
      return FONTS.map(function (f) {
        return '<option value="' + f.id + '"' + (f.id === sel ? " selected" : "") + ">" + esc(f.name) + "</option>";
      }).join("");
    };
    const paint = function () {
      pop.innerHTML = "<h2>글꼴</h2>" +
        '<div class="fp-row"><label for="fpUi">전체</label><select id="fpUi">' + opts(fontPref.ui) + "</select></div>" +
        '<div class="fp-row"><label for="fpQ">문제</label><select id="fpQ">' + opts(fontPref.q) + "</select></div>" +
        '<p class="fp-samp"><span class="s1"><em>전체</em>과목 선택 · 기록 · 0123</span>' +
        '<span class="s2" style="display:block"><em>문제</em>다음 중 옳은 것은? ①②③ ABC</span></p>' +
        '<div class="fp-foot"><button type="button" class="btn small" id="fpReset">기본값</button>' +
        '<button type="button" class="btn small primary" id="fpClose">닫기</button></div>';
      pop.querySelector("#fpUi").onchange = function (e) { fontPref.ui = e.target.value; applyFonts(true); };
      pop.querySelector("#fpQ").onchange = function (e) { fontPref.q = e.target.value; applyFonts(true); };
      pop.querySelector("#fpReset").onclick = function () { fontPref = Object.assign({}, FONT_DEF); applyFonts("reset"); paint(); };
      pop.querySelector("#fpClose").onclick = function () { close(); };
    };
    const place = function () {
      const bar = document.querySelector(".topbar");
      pop.style.top = ((bar ? bar.getBoundingClientRect().bottom : 46) + 4) + "px";
    };
    const close = function () {
      pop.hidden = true; b.setAttribute("aria-expanded", "false");
      document.removeEventListener("mousedown", onOut, true);
      window.removeEventListener("resize", place);
    };
    const onOut = function (e) { if (!pop.contains(e.target) && e.target !== b) close(); };
    b.onclick = function () {
      if (!pop.hidden) return close();
      paint(); place(); pop.hidden = false; b.setAttribute("aria-expanded", "true");
      document.addEventListener("mousedown", onOut, true);
      window.addEventListener("resize", place);
    };
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !pop.hidden) close(); });
    document.body.appendChild(pop);
    nav.insertBefore(b, nav.firstChild);
  }
  applyFonts();
  setupFont();

  // ---------- 관리자 ----------
  // 사용자(승인·승인 취소), 인쇄 기록, 사이트 수정 기록. 비밀번호와 응시 기록은 관리자에게도 보이지 않는다(서버 규칙)
  function addAdminNav() {
    if (!window.QuizAuth || !window.QuizAuth.isAdmin() || document.getElementById("navAdmin")) return;
    const b = document.createElement("button");
    b.type = "button"; b.id = "navAdmin"; b.className = "navbtn"; b.textContent = "관리";
    b.onclick = function () { renderAdmin("users"); };
    const nav = document.querySelector(".topnav"), auth = document.getElementById("authBtn");
    nav.insertBefore(b, auth || null);
  }
  function fmtTs(v) { return v ? fmtDate(new Date(v).getTime()) : ""; }
  async function renderAdmin(tab) {
    const QA = window.QuizAuth;
    if (!QA || !QA.isAdmin()) return renderHome();
    tab = tab || "users";
    setNav("admin");
    const tabs = [["users", "사용자"], ["prints", "인쇄 기록"], ["changes", "사이트 수정 기록"]];
    setHTML("<h1>관리</h1>" + '<div class="picker"><div class="picker-row"><div class="seg">' +
      tabs.map(function (t) { return '<button type="button" data-act="admin" data-tab="' + t[0] + '" class="' + (t[0] === tab ? "on" : "") + '">' + t[1] + "</button>"; }).join("") +
      '</div></div></div><div id="adminBody"><p class="sub">불러오는 중…</p></div>');
    const body = document.getElementById("adminBody");
    if (tab === "changes") {
      const ch = window.QUIZ_CHANGES || [];
      body.innerHTML = ch.length ? '<div class="stack">' + ch.map(function (c) {
        return '<div class="card"><b>' + esc(fmtTs(c.t)) + "</b>" + (c.summary ? ' <span class="hint">' + esc(c.summary) + "</span>" : "") +
          '<ul class="xl">' + (c.items || []).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div>";
      }).join("") + "</div>" : '<p class="empty">아직 기록이 없습니다.</p>';
      return;
    }
    let out = "";
    for (const p of QA.providers()) {
      out += "<h2>" + esc(QA.names[p]) + " 계정</h2>";
      let sess = null;
      try { sess = await QA.admin.session(p); } catch (e) { sess = null; }
      if (!sess) {
        out += '<form class="card adm-login" data-prov="' + p + '"><p class="hint">이 방식의 사용자를 보려면 이 방식의 관리자 계정으로도 로그인해야 합니다.</p>' +
          '<input name="id" placeholder="ID" autocomplete="username"> <input name="pw" type="password" placeholder="비밀번호" autocomplete="current-password"> ' +
          '<button class="btn small primary" type="submit">로그인</button> <span class="hint adm-msg"></span></form>';
        continue;
      }
      try {
        if (tab === "users") {
          let auto = null;
          try { auto = await QA.admin.getAutoApprove(p); } catch (e) { auto = null; }
          out += '<div class="card settings adm-auto"><label><input type="checkbox" data-auto="' + p + '"' + (auto ? " checked" : "") + (auto === null ? " disabled" : "") + "> 새 가입자 자동 승인</label>" +
            '<span class="hint">' + (auto === null ? "설정을 불러오지 못했습니다(서버 설정을 먼저 적용해야 합니다)." : auto ? "켜짐 — 가입하면 바로 문항을 볼 수 있습니다." : "꺼짐 — 가입한 사람은 관리자가 승인해야 문항을 볼 수 있습니다.") + "</span></div>";
          const us = await QA.admin.listUsers(p);
          // 승인 대기 → 승인됨 → 탈퇴 순
          const rank = function (u) { return u.withdrawn ? 2 : u.approved ? 1 : 0; };
          us.sort(function (a, b) { return rank(a) - rank(b); });
          out += '<div class="table-wrap"><table class="hist"><thead><tr><th>ID</th><th>이름</th><th>가입</th><th>상태</th><th></th></tr></thead><tbody>' +
            us.map(function (u) {
              const self = u.uid === sess.uid;
              return "<tr><td>" + esc(u.loginId) + (u.isAdmin ? ' <span class="badge">관리자</span>' : "") + "</td><td>" + esc(u.name) + "</td><td>" + esc(fmtTs(u.created)) + "</td>" +
                "<td>" + (u.purged ? '탈퇴 · 기록 삭제됨' : u.withdrawn ? "탈퇴" + (typeof u.withdrawn === "string" ? ' <span class="hint">' + esc(fmtTs(u.withdrawn)) + "</span>" : "") : u.approved ? "승인됨" : "<b>승인 대기</b>") + "</td><td>" +
                (self || u.purged ? "" : u.withdrawn
                  ? '<button class="btn small" type="button" data-purge="' + p + '" data-uid="' + esc(u.uid) + '" data-who="' + esc(u.loginId) + '">기록 삭제</button>'
                  : '<button class="btn small' + (u.approved ? "" : " primary") + '" type="button" data-ap="' + p + '" data-uid="' + esc(u.uid) + '" data-v="' + (u.approved ? "0" : "1") + '">' + (u.approved ? "승인 취소" : "승인") + "</button>") +
                "</td></tr>";
            }).join("") + "</tbody></table></div>";
        } else {
          const ls = await QA.admin.listPrintLogs(p);
          out += ls.length ? '<div class="table-wrap"><table class="hist"><thead><tr><th>시각</th><th>ID</th><th>이름</th><th>문서</th><th>방식</th><th>판</th></tr></thead><tbody>' +
            ls.map(function (l) {
              return "<tr><td>" + esc(fmtTs(l.at)) + "</td><td>" + esc(l.loginId) + "</td><td>" + esc(l.name) + "</td><td>" + esc(l.title || l.quizId) + " " + (l.kind === "key" ? "해설지" : "문제지") + "</td>" +
                "<td>" + (l.fmt === "docx" ? "Word 파일" : "인쇄·PDF") + "</td><td>" + esc(l.code || "") + "</td></tr>";
            }).join("") + "</tbody></table></div>" : '<p class="empty">인쇄 기록이 없습니다.</p>';
        }
      } catch (e) { out += '<p class="hint">불러오지 못했습니다: ' + esc(e && e.message || e) + "</p>"; }
    }
    body.innerHTML = out;
    body.querySelectorAll("[data-ap]").forEach(function (b) {
      b.onclick = async function () {
        b.disabled = true;
        try { await QA.admin.setApproved(b.dataset.ap, b.dataset.uid, b.dataset.v === "1"); renderAdmin(tab); }
        catch (e) { alert("바꾸지 못했습니다: " + (e && e.message || e)); b.disabled = false; }
      };
    });
    body.querySelectorAll("[data-auto]").forEach(function (c) {
      c.onchange = async function () {
        const v = c.checked;
        if (v && !confirm("새 가입자 자동 승인을 켤까요? 켜면 누구나 가입만 하면 바로 모든 문항을 볼 수 있습니다.")) { c.checked = false; return; }
        c.disabled = true;
        try { await QA.admin.setAutoApprove(c.dataset.auto, v); renderAdmin(tab); }
        catch (e) { alert("바꾸지 못했습니다: " + (e && e.message || e)); c.checked = !v; c.disabled = false; }
      };
    });
    body.querySelectorAll("[data-purge]").forEach(function (b) {
      b.onclick = async function () {
        if (!confirm("탈퇴한 " + b.dataset.who + " 님의 응시 기록을 지웁니다. 되돌릴 수 없습니다.\n(계정은 막힌 채 남아 이 ID로 다시 가입할 수 없습니다. 인쇄 기록은 남습니다.)")) return;
        b.disabled = true;
        try { await QA.admin.purge(b.dataset.purge, b.dataset.uid); renderAdmin(tab); }
        catch (e) { alert("지우지 못했습니다: " + (e && e.message || e)); b.disabled = false; }
      };
    });
    body.querySelectorAll(".adm-login").forEach(function (f) {
      f.onsubmit = async function (e) {
        e.preventDefault();
        const m = f.querySelector(".adm-msg"); m.textContent = "로그인 중…";
        try { await QA.admin.signIn(f.dataset.prov, f.id.value.trim().toLowerCase(), f.pw.value); renderAdmin(tab); }
        catch (err) { m.textContent = String(err && err.message || err); }
      };
    });
  }

  function renderHistory() {
    setNav("history");
    ensureSelection();
    const h = history();
    const subj = SUBJ[settings.subject];
    let html = "<h1>기록</h1>" +
      pickerHTML();
    if (!subj) { setHTML(html); return; }
    const ids = quizzesOfSubject(subj.id).map(function (q) { return q.id; }).concat(subj.mixRanges ? subj.mixRanges.map(function (r) { return "MIX:" + subj.id + ":" + r.key; }) : ["MIX:" + subj.id]);
    h.forEach(function (a) { if (subjectOf(a.quizId) === subj.id && ids.indexOf(a.quizId) < 0) ids.push(a.quizId); });
    let any = false;
    ids.forEach(function (id) {
      const all = h.filter(function (a) { return a.quizId === id; });
      if (!all.length) return;
      any = true;
      const meta = quizMeta(id);
      const fa = all.filter(function (a) { return a.mode !== "wrong"; });
      const best = fa.reduce(function (m, a) { return Math.max(m, pct(a)); }, 0);
      html += '<div class="card hist-card" style="margin-bottom:14px">' +
        '<div class="hist-top"><div><b>' + esc(isMix(id) ? meta.title : (isExam(meta) ? "기출 · " : meta.week + " · ") + meta.title) + "</b></div>" +
        '<div class="hint">전체 응시 ' + fa.length + "회" + (fa.length ? " · 최고 " + best + "% · 최근 " + pct(fa[fa.length - 1]) + "%" : "") + "</div></div>" +
        (fa.length ? chartSVG(fa) : "");
      if (!isMix(id)) {
        const weak = weakQuestions(id);
        if (weak.length) {
          html += '<div class="weak"><div class="hint">자주 틀린 문항</div>' + weak.map(function (w) {
            const r = qByKey(w.key);
            return "<div><b>" + w.s.wrong + "/" + w.s.seen + "</b> · " + (r.q.lsn ? fmt(r.q.h) : esc(qNumLabel(r)) + " " + fmt(stemOf(qStem(r.q).replace("[공통 지문] ", "")))) + "</div>";
          }).join("") + "</div>";
        }
      }
      html += '<table class="hist" style="margin-top:10px"><thead><tr><th>#</th><th>날짜</th><th>방식</th><th>점수</th><th>시간</th><th></th></tr></thead><tbody>' +
        all.slice().reverse().map(function (a, i) {
          return "<tr><td>" + (all.length - i) + "</td><td>" + fmtDate(a.ts) + (a.legacy ? ' <span class="legacy">이전 문항</span>' : "") + "</td><td>" + modeLabel(a.mode) +
            "</td><td><b>" + a.score + "/" + a.total + "</b> (" + pct(a) + "%)</td><td>" + fmtDur(a.durSec) +
            '</td><td><button class="btn small" data-act="view" data-id="' + a.id + '">보기</button></td></tr>';
        }).join("") + "</tbody></table></div>";
    });
    if (!any) html += '<div class="card hist-card"><div class="empty">' + esc(subj.name) + " 기록이 아직 없다. 퀴즈를 하나 끝내면 여기에 쌓인다.</div></div>";
    setHTML(html);
  }

  // ---------- 기록 합치기 ----------
  function mergeAttempts(a, b, resetAt) {
    const map = {};
    a.concat(b).forEach(function (x) { if (x && x.id && x.ts > (resetAt || 0)) map[x.id] = map[x.id] || x; });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (x, y) { return x.ts - y.ts; });
  }

  // ---------- GitHub 동기화 ----------
  // 비공개 저장소의 history/YYYY-MM.json(월별 응시 기록 배열)과 meta.json({resetAt})을 쓴다.
  const Sync = (function () {
    let busy = false, again = false, lastOk = 0, state = "off", msg = "";
    // 저장소: 로그인한 계정의 기록 공간(auth.js의 store — 본인만 읽고 쓴다). 경로별 JSON과 판(ver)으로 충돌을 막는다
    function store() { return window.QUIZ_STORE || null; }
    function enabled() { return !!store(); }
    function chip() {
      const el = document.getElementById("syncChip");
      if (!el) return;
      el.hidden = !enabled();
      el.className = "sync-chip " + state;
      const t = lastOk ? new Date(lastOk) : null;
      el.innerHTML = state === "ok" ? "저장됨" + (t ? '<span class="chip-t"> ' + String(t.getHours()).padStart(2, "0") + ":" + String(t.getMinutes()).padStart(2, "0") + "</span>" : "")
        : state === "busy" ? "저장 중…" : state === "err" ? "저장 실패 — 다시 시도" : "동기화";
      el.title = msg || "응시 기록 동기화";
    }
    function set(s, m) { state = s; msg = m || ""; chip(); }
    function readJSON(path) { return store().read(path); }
    function writeJSON(path, data, sha) { return store().write(path, data, sha); }
    async function listMonths() {
      return (await store().list("history/")).map(function (p) { return p.replace(/^history\//, "").replace(/\.json$/, ""); });
    }
    function monthOf(ts) { const d = new Date(ts); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); }

    async function run() {
      // 1) 원격 meta와 월별 기록을 모두 읽는다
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
      // 2) 로컬과 합쳐 로컬에 저장
      const local = history();
      const merged = mergeAttempts(local, remoteAll, resetAt);
      saveHistory(merged, true);
      save(KEY.meta, { resetAt: resetAt });
      // 3) 원격에 없는 기록이 있는 달만 다시 쓴다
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

    // 풀던 퀴즈(progress.json): 세션마다 마지막 수정 시각(upd)이 늦은 쪽이 이기고, 지운 세션은 del에 시각을 남겨 되살아나지 않게 한다
    let pBusy = false, pAgain = false, pTimer = null;
    function sig(o) { return Object.keys(o || {}).sort().map(function (id) { return id + ":" + ((o[id] && o[id].upd) || 0); }).join(","); }
    function delSig(o) { return Object.keys(o || {}).sort().map(function (id) { return id + ":" + o[id]; }).join(","); }
    // 슬라이드 읽기 기록(reading, 2026-12-01)도 progress.json에 함께 둔다: 강의록마다 upd가 늦은 쪽이 이긴다
    function rSig(o) { return Object.keys(o || {}).sort().map(function (id) { return id + ":" + ((o[id] && o[id].upd) || 0); }).join(","); }
    function mergeProgress(remote) {
      const rs = (remote && remote.sessions) || {}, rd = (remote && remote.del) || {}, rr = (remote && remote.reading) || {};
      let changed = false;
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
          if (changedLocal) { saveSessions(); save(KEY.reading, reading); }
          const same = cur.data && sig(cur.data.sessions) === sig(sessions) && delSig(cur.data.del) === delSig(sessDel) && rSig(cur.data.reading) === rSig(reading);
          if (same) break;
          if (await writeJSON("progress.json", { sessions: sessions, del: sessDel, reading: reading }, cur.sha, "진행 " + Object.keys(sessions).length + "건")) break;
        }
      } catch (e) { /* 진행 동기화가 실패해도 이 기기에는 그대로 남아 있다 */ }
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

  // ---------- export / import ----------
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
        // 이전 버전(생화학실습 단일 사이트) 내보내기 파일도 받는다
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
        alert("기록 " + (merged.length - before) + "건을 가져왔다.");
        Sync.request();
        renderHome();
      } catch (err) {
        alert("가져오기에 실패했다: " + err.message);
      }
    };
    rd.readAsText(f);
  }

  // ---------- 슬라이드 보기(2026-12-01 사용자 지시: 슬라이드 읽은 수 체크 + 회독 수 직접 수정) ----------
  // 강의록(lecnotes.js의 kind "lecture", img·pages는 _tools/slides_build.py가 적는다)을 사이트 안에서 한 쪽씩 넘겨 본다.
  // 그림이 뜬 뒤 1초 넘게 본 쪽을 읽음으로 표시하고(rdMark), 모든 쪽을 읽으면 회독 수가 1 오른다. 회독 수는 −·+로 직접 고친다.
  // 아래 쪽 번호 칸은 읽은 쪽이 진하게 보이고 누르면 그 쪽으로 간다. 마지막으로 본 쪽을 기억해 '이어 읽기'로 이어 본다
  let slideId = null, slidePage = 1, slideTimer = null;
  function docById(id) { return (window.QUIZ_DOCS || []).filter(function (d) { return d.id === id; })[0] || null; }
  function slideSrc(d, p) { return "img/" + d.subjectId + "/" + d.img + "/p" + String(p).padStart(2, "0") + ".jpg"; }
  function renderSlides(id, page) {
    const d = docById(id);
    if (!d || !d.pages) return renderHome();
    setNav("");
    const r = rdOf(id);
    if (!page) page = slideId === id ? slidePage : (r.last || 1);
    page = Math.max(1, Math.min(d.pages, page));
    slideId = id; slidePage = page;
    const sname = SUBJ[d.subjectId] ? SUBJ[d.subjectId].name : "";
    const isSeen = function (p) { return r.full || (r.seen || []).indexOf(p) >= 0; };
    setHTML('<p class="ov-kicker">' + esc(sname) + " · " + esc(d.week) + (d.prof ? " · " + esc(d.prof) : "") + " · 강의록</p>" +
      "<h1>" + esc(d.title) + (d.label ? ' <span class="hint">' + esc(d.label) + "</span>" : "") + "</h1>" +
      '<div class="sl-bar">' +
        '<button class="btn small" data-act="slprev"' + (page <= 1 ? " disabled" : "") + ">이전</button>" +
        '<span class="sl-pg"><b>' + page + "</b> / " + d.pages + "</span>" +
        '<button class="btn small" data-act="slnext"' + (page >= d.pages ? " disabled" : "") + ">다음</button>" +
        '<span class="sl-rd" id="slRd">' + esc(rdText(d)) + "</span>" +
        '<span class="sl-pass">회독 <button class="btn small" data-act="slpass" data-v="-1" title="회독 수 줄이기">−</button>' +
          '<b id="slPass">' + (r.passes || 0) + '</b><button class="btn small" data-act="slpass" data-v="1" title="회독 수 늘리기">+</button></span>' +
        '<span class="sl-sp"></span>' +
        '<button class="btn small" data-act="slclear">이번 회독 표시 지우기</button>' +
        '<button class="btn small" data-act="doc" data-id="' + esc(d.id) + '">PDF 받기</button>' +
        '<button class="btn small" data-act="home">과목으로</button>' +
      "</div>" +
      '<div class="sl-view"><img data-img="' + esc(slideSrc(d, page)) + '" alt="' + page + '쪽">' +
        '<button type="button" class="sl-hit prev" data-act="slprev" aria-label="이전 쪽"></button>' +
        '<button type="button" class="sl-hit next" data-act="slnext" aria-label="다음 쪽"></button></div>' +
      '<p class="hint sl-help" id="slHelp">←·→ 키나 그림의 왼쪽·오른쪽을 눌러 넘깁니다. 1초 넘게 본 쪽은 읽음으로 표시되고, 모든 쪽을 읽으면 회독 수가 1 오릅니다. 회독 수는 −·+로 직접 고칠 수 있습니다.</p>' +
      '<div class="sl-strip" id="slStrip">' + range(d.pages).map(function (i) {
        const p = i + 1;
        return '<button type="button" class="' + (isSeen(p) ? "seen" : "") + (p === page ? " cur" : "") + '" data-act="slgo" data-p="' + p + '">' + p + "</button>";
      }).join("") + "</div>");
    // 마지막으로 본 쪽(이 기기에서 이어 읽기용 — 고친 시각은 바꾸지 않아 동기화를 일으키지 않는다)
    if (r.last !== page) { reading[id] = Object.assign({}, r, { last: page }); save(KEY.reading, reading); }
    clearTimeout(slideTimer);
    const im = app.querySelector(".sl-view img");
    if (im && !window.QUIZ_LOCKED) {
      const arm = function () { clearTimeout(slideTimer); slideTimer = setTimeout(function () { markSlide(d, page); }, 1000); };
      if (im.complete && im.naturalWidth) arm(); else im.addEventListener("load", arm);
    }
    if (page < d.pages) imgURL(slideSrc(d, page + 1)).then(function (u) { new Image().src = u; }, function () {});   // 다음 쪽 미리 받기
    const cur = app.querySelector(".sl-strip .cur");
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
  }
  function slideStep(dd) {
    const d = docById(slideId); if (!d) return;
    const p = slidePage + dd;
    if (p >= 1 && p <= d.pages) renderSlides(d.id, p);
  }
  function slideUI(d) {
    const r = rdOf(d.id);
    const strip = document.getElementById("slStrip");
    if (strip) Array.prototype.forEach.call(strip.querySelectorAll("button"), function (b) { b.classList.toggle("seen", !!r.full || (r.seen || []).indexOf(+b.dataset.p) >= 0); });
    const t = document.getElementById("slRd"); if (t) t.textContent = rdText(d);
    const p = document.getElementById("slPass"); if (p) p.textContent = r.passes || 0;
  }
  function markSlide(d, page) {
    if (slideId !== d.id || slidePage !== page || !app.querySelector(".sl-view")) return;
    const done = rdMark(d, page);
    slideUI(d);
    if (done) { const h = document.getElementById("slHelp"); if (h) h.innerHTML = "<b>" + rdOf(d.id).passes + "회독을 마쳤습니다.</b> 다시 읽기 시작하면 새 회독으로 쪽 표시를 비웁니다."; }
  }

  // ---------- 듣기 평가: 듣기 목록 화면(2026-12-01) ----------
  // 학습지 링크대로(학습지 영상, 링크 지점부터 3분) 듣는다. 위에 플레이어, 옆에 지금 곡·구간 막대·단추, 아래에 곡 목록 표.
  // 들은 곡은 이 브라우저(계정별)에 기억한다(mq_ls_seen). 곡명 가리기를 켜면 목록과 지금 곡의 곡명을 가린다('곡명 보기'로 그 곡만 연다)
  let lsCur = 0, lsAuto = false, lsLoop = false, lsPage = null;
  const lsOpen = {};
  function renderListen(id) {
    const L = LBY[id];
    if (!L) return renderHome();
    setNav("");
    lsPage = id;
    const subjName = SUBJ[L.subjectId] ? SUBJ[L.subjectId].name : "";
    const seen = load(KEY.lsSeen, {});
    const hide = !!settings.lsHide, fc = settings.lsFilter || "";
    if (lsCur >= L.items.length) lsCur = 0;
    const comps = [];
    L.items.forEach(function (it) { if (comps.indexOf(it.comp) < 0) comps.push(it.comp); });
    const it = L.items[lsCur], st = lsStudyOf(it), pl = lsStudyPlay(it);   // pl: 사이트 안에서 틀 영상(학습지 영상이 막혀 있으면 다른 연주)
    const nSeen = L.items.filter(function (x) { return seen[x.k]; }).length;
    const showT = !hide || lsOpen[it.k];
    let html = '<p class="ov-kicker">' + esc(subjName) + " · " + esc(L.title) + "</p><h1>듣기 목록</h1>" +
      '<p class="sub">학습지 링크 지점부터 3분씩 들어 보세요. ' + L.items.length + '곡 · 들은 곡 <span id="lsSeenN">' + nSeen + "</span>곡</p>" +
      (L.note ? '<details class="ov-note"><summary>목록 설명</summary><p>' + esc(L.note) + "</p></details>" : "") +
      '<div class="ls-study">' +
        '<div class="ls-slot study" data-mode="study" data-key="' + esc(it.k) + '" data-vid="' + esc(pl.id) + '" data-s="' + pl.s + '" data-e="' + pl.e + '"' + (lsAuto ? ' data-auto="1"' : "") + "></div>" +
        '<div class="ls-now">' +
          '<div class="ls-now-c">' + (lsCur + 1) + ". " + esc(it.comp) + "</div>" +
          '<div class="ls-now-t">' + (showT ? esc(it.title) + (it.detail ? ' <span class="hint">' + esc(it.detail) + "</span>" : "") : '<button class="btn small" data-act="lsreveal">곡명 보기</button>') + "</div>" +
          '<div class="ls-now-m">' + esc(st.by) + (it.noLink ? " · 학습지에 링크가 없는 곡이라 따로 고른 영상" : "") + "</div>" +
          (pl !== st ? '<p class="ls-note">학습지 영상은 소유자가 다른 사이트에서 재생을 막아 두어 여기서 틀 수 없습니다. \'YouTube에서 열기\'로 학습지 링크를 들으세요. 위 플레이어는 대신 ' + esc(pl.by) + " 연주입니다.</p>" : "") +
          '<div class="ls-bar"><i id="lsStudyBar"></i></div><div class="hint ls-time" id="lsStudyTime">구간 ' + lsSpan(pl) + "</div>" +
          '<div class="ls-now-b"><button class="btn small primary" data-act="lsrestart">링크 지점부터 재생</button>' +
            '<label class="ls-loop"><input type="checkbox" id="lsLoop"' + (lsLoop ? " checked" : "") + "> 3분 구간 반복</label></div>" +
          '<div class="ls-now-b"><button class="btn small" data-act="lsprev">이전 곡</button><button class="btn small" data-act="lsnext">다음 곡</button>' +
            '<a class="btn small" href="' + esc(ytURL(st.id, st.s)) + '" target="_blank" rel="noopener">YouTube에서 열기</a></div>' +
          '<div class="ls-msg" id="lsMsg"></div>' +
        "</div></div>" +
      '<div class="ls-filter"><label>작곡가 <select id="lsFilter"><option value="">전체</option>' +
        comps.map(function (c) { return '<option value="' + esc(c) + '"' + (c === fc ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") + "</select></label>" +
        '<label><input type="checkbox" id="lsHide"' + (hide ? " checked" : "") + "> 곡명 가리기</label>" +
        '<span></span><button class="btn small primary" data-act="start" data-id="' + esc(L.id) + '">듣기 퀴즈</button></div>' +
      '<table class="hist ls-list"><thead><tr><th>#</th><th>작곡가</th><th>곡명</th><th>구간</th><th>들음</th></tr></thead><tbody>' +
        L.items.map(function (x, i) {
          if (fc && x.comp !== fc) return "";
          const v = lsStudyOf(x);
          return '<tr class="ls-row' + (i === lsCur ? " cur" : "") + '" data-act="lspick" data-i="' + i + '"><td>' + (i + 1) + "</td><td>" + esc(x.comp) + "</td><td>" +
            (!hide || lsOpen[x.k] ? esc(x.title) + (x.noLink ? ' <span class="hint">링크 없음</span>' : "") : '<span class="hint">가림</span>') +
            "</td><td>" + lsSpan(v) + '</td><td class="ls-seen" data-k="' + esc(x.k) + '">' + (seen[x.k] ? "✓" : "") + "</td></tr>";
        }).join("") + "</tbody></table>";
    lsAuto = false;
    setHTML(html);
    const f = document.getElementById("lsFilter");
    if (f) f.onchange = function () { settings.lsFilter = f.value; saveSettings(); renderListen(id); };
    const h = document.getElementById("lsHide");
    if (h) h.onchange = function () { settings.lsHide = h.checked; saveSettings(); renderListen(id); };
    const lp = document.getElementById("lsLoop");
    if (lp) lp.onchange = function () { lsLoop = lp.checked; LS.setLoop(lsLoop); };
    LS.setLoop(lsLoop);
    LS.onSeen = function (k) {
      const s = load(KEY.lsSeen, {});
      if (s[k]) return;
      s[k] = Date.now(); save(KEY.lsSeen, s);
      const cell = app.querySelector('.ls-seen[data-k="' + k + '"]'); if (cell) cell.textContent = "✓";
      const nEl = document.getElementById("lsSeenN"); if (nEl) nEl.textContent = L.items.filter(function (x) { return s[x.k]; }).length;
    };
  }
  function lsStep(id, d) {
    const L = LBY[id]; if (!L) return;
    const fc = settings.lsFilter || "";
    const idx = L.items.map(function (x, i) { return !fc || x.comp === fc ? i : -1; }).filter(function (i) { return i >= 0; });
    if (!idx.length) return;
    const p = idx.indexOf(lsCur);
    lsCur = idx[p < 0 ? 0 : (p + d + idx.length) % idx.length];
    lsAuto = true; renderListen(id);
  }

  // ---------- 듣기 평가: 플레이어(YouTube IFrame API) ----------
  // 플레이어(iframe)는 #app 밖의 #lsHost 하나뿐이다. 화면을 그릴 때마다(setHTML → LS.sync) 그 화면의 자리(.ls-slot) 위로 옮겨 놓고,
  // 자리가 없으면 화면 밖으로 치우고 멈춘다(#app을 다시 그려도 iframe이 새로 만들어지지 않게).
  // 퀴즈 자리(data-mode="quiz")에서는 가림막(.ls-cover)으로 영상을 가리고 소리만 들려준다 — 2026-12-01 사용자 결정:
  // "YouTube를 가릴 수 있으면 mp3를 받지 않고 그렇게 한다". 가림막 안의 재생 단추는 이 모듈이 직접 다룬다.
  // 학습 자리(data-mode="study")는 영상을 그대로 보이고 [s, e] 구간을 넘으면 멈춘다(반복이면 s로 돌아간다).
  const LS = (function () {
    let host = null, cover = null, player = null, ready = false, apiLoading = false;
    const apiWait = [], playerWait = [];
    let cur = null, shown = false, playing = false, tick = null, kick = null, loop = false, raf = 0;
    const api = { onSeen: null, onSwap: null };
    function ensureHost() {
      if (host) return;
      host = document.createElement("div"); host.id = "lsHost"; host.className = "ls-host";
      host.innerHTML = '<div class="ls-frame"><div id="lsYT"></div></div><div class="ls-cover"></div>';
      document.body.appendChild(host);
      cover = host.querySelector(".ls-cover");
      cover.addEventListener("click", function (e) {
        const b = e.target.closest("[data-ls]");
        if (!b) return;
        const a = b.dataset.ls;
        if (a === "play") toggle(); else if (a === "again") playClip(); else if (a === "swap" && api.onSwap) api.onSwap(cur && cur.id);
      });
      window.addEventListener("resize", place);
      window.addEventListener("load", place);
      if (window.ResizeObserver) new ResizeObserver(place).observe(app);
    }
    function loadAPI(cb) {
      if (window.YT && window.YT.Player) return cb();
      apiWait.push(cb);
      if (apiLoading) return;
      apiLoading = true;
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () { if (prev) { try { prev(); } catch (e) { /* ignore */ } } apiWait.splice(0).forEach(function (f) { f(); }); };
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api"; s.async = true;
      s.onerror = function () { apiLoading = false; msg("YouTube를 불러오지 못했습니다. 인터넷 연결을 확인하세요."); };
      document.head.appendChild(s);
    }
    function withPlayer(cb) {
      if (player && ready) return cb();
      playerWait.push(cb);
      if (player) return;
      loadAPI(function () {
        if (player) return;
        const pv = { playsinline: 1, rel: 0, modestbranding: 1, iv_load_policy: 3, disablekb: 1 };
        if (/^https?:$/.test(location.protocol)) pv.origin = location.origin;
        player = new window.YT.Player("lsYT", { width: "100%", height: "100%", playerVars: pv,
          events: {
            onReady: function () { ready = true; playerWait.splice(0).forEach(function (f) { f(); }); },
            onStateChange: onState, onError: onErr
          } });
      });
    }
    // cueVideoById 바로 뒤에 loadVideoById를 부르면 플레이어가 '대기(CUED)'에 멈춰 재생되지 않는다(2026-12-01 확인).
    // 그래서 영상을 걸어 둔(cue) 직후의 재생 요청은 CUED 상태가 오거나 2초가 지날 때까지 미뤘다가 부른다
    let cueing = false, cueTimer = null;
    const afterCue = [];
    function cue(id, s) {
      cueing = true; clearTimeout(cueTimer);
      cueTimer = setTimeout(cueDone, 2000);
      player.cueVideoById({ videoId: id, startSeconds: s });
    }
    function cueDone() { cueing = false; clearTimeout(cueTimer); afterCue.splice(0).forEach(function (f) { f(); }); }
    function load(fn) { withPlayer(function () { if (cueing) afterCue.push(fn); else fn(); }); }
    function onState(e) {
      const S = window.YT.PlayerState;
      if (e.data === S.CUED && cueing) cueDone();
      if (e.data === S.PLAYING) {
        playing = true; clearTimeout(kick); hint("");
        if (cover) cover.classList.remove("pass");
        if (cur && cur.mode === "study" && api.onSeen) api.onSeen(cur.key);
        startTick();
      } else if (e.data === S.PAUSED || e.data === S.ENDED || e.data === S.CUED) playing = false;
      draw();
    }
    function onErr(e) {
      const c = e && e.data;
      playing = false; clearTimeout(kick);
      msg(c === 101 || c === 150 ? "이 영상은 다른 사이트에서 재생할 수 없게 막혀 있습니다." :
        c === 100 ? "영상이 지워졌거나 비공개로 바뀌었습니다." :
        c === 153 ? "파일로 연 사이트(로컬판)에서는 YouTube가 재생되지 않습니다. 공개 사이트에서 이용하세요." :
        "영상을 재생하지 못했습니다(오류 " + c + ").", cur && cur.mode === "quiz" && !!api.onSwap);
    }
    // 안내(가림막 안 또는 학습 화면의 #lsMsg). swap: 다른 연주로 바꾸는 단추를 함께 보인다
    function msg(t, swap) {
      const box = cur && cur.mode === "quiz" && cover ? cover.querySelector(".ls-msg") : document.getElementById("lsMsg");
      if (box) box.innerHTML = t ? esc(t) + (swap ? ' <button class="btn small" data-ls="swap">다른 연주로 바꾸기</button>' : "") : "";
      if (t && cur && cur.mode === "quiz" && host) host.classList.add("covered");
    }
    function hint(t) {
      const box = cur && cur.mode === "quiz" && cover ? cover.querySelector(".ls-hint") : null;
      if (box) box.textContent = t || "";
    }
    function coverHTML() {
      return '<div class="ls-cv-in"><div class="ls-cv-t">소리만 재생합니다</div>' +
        '<div class="ls-cv-s">영상은 답을 낸 뒤에 볼 수 있습니다</div>' +
        '<div class="ls-cv-bar"><i></i></div>' +
        '<div class="ls-cv-row"><button type="button" class="btn primary" data-ls="play">재생</button><button type="button" class="btn" data-ls="again">처음부터</button>' +
          '<span class="ls-cv-time">0:00 / 0:' + String(cur.d).padStart(2, "0") + "</span></div>" +
        '<div class="ls-hint hint"></div><div class="ls-msg"></div></div>';
    }
    function startTick() { if (!tick) tick = setInterval(function () { enforce(); draw(); }, 200); }
    function stopTick() { clearInterval(tick); tick = null; }
    function now() { try { return player && ready ? player.getCurrentTime() : 0; } catch (e) { return 0; } }
    function enforce() {
      if (!cur || !playing || !player) return;
      const t = now();
      if (cur.mode === "quiz" && !shown && t >= cur.s + cur.d) player.pauseVideo();
      if (cur.mode === "study" && t >= cur.e) { if (loop) player.seekTo(cur.s, true); else player.pauseVideo(); }
    }
    function draw() {
      if (!cur) return;
      const t = cur.loaded ? now() : cur.s;
      if (cur.mode === "quiz" && cover) {
        const p = Math.min(cur.d, Math.max(0, t - cur.s));
        const bar = cover.querySelector(".ls-cv-bar i"), tm = cover.querySelector(".ls-cv-time"), pb = cover.querySelector('[data-ls="play"]');
        if (bar) bar.style.width = (p / cur.d * 100) + "%";
        if (tm) tm.textContent = fmtClock(p) + " / " + fmtClock(cur.d);
        if (pb) pb.textContent = playing ? "멈춤" : p > 0.5 && p < cur.d - 0.5 ? "계속" : "재생";
        // 영상 앞에 광고가 붙으면 그동안 시계가 0:00에 머문다(광고 소리가 먼저 나온다)
        const waitAd = playing && cur.loaded && t < cur.s - 1;
        if (waitAd) { hint("광고나 영상을 불러오는 중입니다. 끝나면 곡이 나옵니다."); cur.adHint = true; }
        else if (cur.adHint) { hint(""); cur.adHint = false; }
      } else if (cur.mode === "study") {
        const bar = document.getElementById("lsStudyBar"), tm = document.getElementById("lsStudyTime");
        const span = Math.max(1, cur.e - cur.s), p = Math.min(span, Math.max(0, t - cur.s));
        if (bar) bar.style.width = (cur.loaded ? p / span * 100 : 0) + "%";
        if (tm) tm.textContent = (cur.loaded ? fmtClock(t) + " · " : "") + "구간 " + fmtClock(cur.s) + "–" + fmtClock(cur.e) + (loop ? " · 반복" : "");
      }
    }
    // 휴대폰처럼 스크립트로 재생을 시작하지 못하는 경우: 가림막을 통과시켜 플레이어를 직접 한 번 누르게 한다
    function watchStart() {
      clearTimeout(kick);
      kick = setTimeout(function () {
        if (playing || !cur || cur.mode !== "quiz") return;
        hint("재생이 시작되지 않으면 이 칸을 한 번 누르세요.");
        if (cover) cover.classList.add("pass");
      }, 4000);
    }
    function playClip() {
      if (!cur || cur.mode !== "quiz") return;
      msg("");
      load(function () {
        player.loadVideoById({ videoId: cur.id, startSeconds: cur.s, endSeconds: cur.s + cur.d });
        cur.loaded = true; startTick(); watchStart();
      });
    }
    function toggle() {
      if (playing) { player.pauseVideo(); return; }
      if (!cur || !cur.loaded) return playClip();
      const t = now();
      if (t >= cur.s + cur.d - 0.3 || t < cur.s - 1) return playClip();
      player.playVideo(); startTick(); watchStart();
    }
    function place() {
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        const slot = app.querySelector(".ls-slot");
        if (!host || !slot) return;
        const r = slot.getBoundingClientRect();
        host.style.left = (r.left + window.scrollX) + "px"; host.style.top = (r.top + window.scrollY) + "px";
        host.style.width = r.width + "px"; host.style.height = r.height + "px";
      });
    }
    // 화면을 그린 뒤마다 부른다: 자리를 찾아 플레이어를 옮기고, 자리에 걸린 영상이 바뀌었으면 새로 건다
    api.sync = function () {
      const slot = app.querySelector(".ls-slot");
      if (!slot) {
        if (host) { host.classList.remove("on"); host.style.left = "-10000px"; }
        if (player && ready && playing) player.pauseVideo();
        stopTick(); clearTimeout(kick);
        return;
      }
      ensureHost();
      const d = slot.dataset, k = d.mode + "|" + d.key + "|" + d.vid + "|" + d.s;
      if (!cur || cur.k !== k) {
        if (player && ready && playing) player.pauseVideo();
        clearTimeout(kick);
        cur = { k: k, mode: d.mode, key: d.key, id: d.vid, s: +d.s, e: +(d.e || 0), d: +(d.d || LS_DUR), loaded: false };
        shown = d.shown === "1"; playing = false;
        cover.className = "ls-cover";
        cover.innerHTML = cur.mode === "quiz" ? coverHTML() : "";
        // 학습 화면은 영상을 걸어 두고(목록에서 고른 곡이면 바로 재생), 퀴즈는 가려져 있으니 '재생'을 누를 때 건다
        const auto = cur.mode === "study" && d.auto === "1";
        const c0 = cur;
        if (cur.mode === "study") withPlayer(function () {
          if (cur !== c0) return;
          if (auto) { player.loadVideoById({ videoId: cur.id, startSeconds: cur.s }); cur.loaded = true; startTick(); }
          else cue(cur.id, cur.s);
        });
      } else if (d.shown === "1") shown = true;
      host.classList.toggle("covered", cur.mode === "quiz" && !shown);
      host.classList.add("on");
      place(); draw();
    };
    // 퀴즈에서 가림막을 걷고 보여 준다. v가 있으면 그 영상(학습지 영상)으로 바꿔 그 구간 처음부터
    api.reveal = function (v) {
      if (!cur || cur.mode !== "quiz") return;
      shown = true; host.classList.remove("covered"); msg("");
      load(function () {
        player.loadVideoById({ videoId: v ? v.id : cur.id, startSeconds: v ? v.s : cur.s });
        cur.loaded = true; startTick();
      });
    };
    api.playStudy = function () {
      if (!cur || cur.mode !== "study") return;
      load(function () { player.loadVideoById({ videoId: cur.id, startSeconds: cur.s }); cur.loaded = true; startTick(); });
    };
    api.setLoop = function (b) { loop = !!b; draw(); };
    return api;
  })();

  // ---------- events ----------
  app.addEventListener("click", function (e) {
    const thumb = e.target.closest(".thumb");
    if (thumb) { openLightbox(thumb.dataset.src, thumb.dataset.cap); return; }
    const opt = e.target.closest("[data-opt]");
    if (opt && !opt.disabled) { choose(+opt.dataset.opt); return; }
    const g = e.target.closest("[data-grade]");
    if (g && !g.disabled) {
      settings.grade = g.dataset.grade; settings.subject = null; ensureSelection();
      return document.getElementById("navHistory").classList.contains("active") ? renderHistory() : renderHome();
    }
    const sb = e.target.closest("[data-subject]");
    if (sb && !sb.disabled) {
      settings.subject = sb.dataset.subject; saveSettings();
      return document.getElementById("navHistory").classList.contains("active") ? renderHistory() : renderHome();
    }
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const act = b.dataset.act, id = b.dataset.id;
    if (window.QUIZ_LOCKED && act !== "home") return askLogin();
    if (act === "admin") return renderAdmin(b.dataset.tab);
    // 슬라이드 보기(2026-12-01)
    if (act === "slides") { renderSlides(id); window.scrollTo({ top: 0 }); return; }
    if (act === "slprev" || act === "slnext") return slideStep(act === "slprev" ? -1 : 1);
    if (act === "slgo") return renderSlides(slideId, +b.dataset.p);
    if (act === "slpass") {
      const d = docById(slideId); if (!d) return;
      const r = Object.assign({}, rdOf(d.id));
      r.passes = Math.max(0, (r.passes || 0) + (+b.dataset.v));
      rdPut(d.id, r); slideUI(d); return;
    }
    if (act === "slclear") {
      const d = docById(slideId); if (!d) return;
      if (!confirm("이번 회독에서 읽은 쪽 표시를 지울까요? 회독 수는 그대로입니다.")) return;
      rdPut(d.id, Object.assign({}, rdOf(d.id), { seen: [], full: false })); slideUI(d); return;
    }
    // 듣기 평가(2026-12-01): 듣기 목록 화면과 퀴즈의 플레이어 단추
    if (act === "lstudy") { renderListen(id); window.scrollTo({ top: 0 }); return; }
    if (act === "lspick") { const i = +b.dataset.i; if (i === lsCur) LS.playStudy(); else { lsCur = i; lsAuto = true; renderListen(lsPage); } return; }
    if (act === "lsrestart") return LS.playStudy();
    if (act === "lsprev" || act === "lsnext") return lsStep(lsPage, act === "lsprev" ? -1 : 1);
    if (act === "lsreveal") { const L = LBY[lsPage]; if (L) { lsOpen[L.items[lsCur].k] = true; renderListen(lsPage); } return; }
    if (act === "lsshow" || act === "lsstudy") {
      if (!session) return;
      const key = session.keys[session.pos], r = qByKey(key);
      if (!r || !r.q.lsn) return;
      session.lsShown = session.lsShown || {}; session.lsShown[key] = true; persist();
      const slot = app.querySelector(".ls-slot"); if (slot) slot.dataset.shown = "1";
      LS.reveal(act === "lsstudy" ? lsStudyOf(r.q.lsn) : null);
      return;
    }
    if (act === "start") renderOverview(id, "full");
    else if (act === "print") { if (window.QuizPrint) window.QuizPrint.open(id); }
    else if (act === "doc") downloadDoc(id, b);
    else if (act === "wrong") renderOverview(id, "wrong");
    else if (act === "begin") beginFromOverview();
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
      if (confirm("응시를 취소하시겠습니까? (되돌릴 수 없음)")) {
        dropSession(id);
        if (session && session.id === id) session = null;
        renderHome();
      }
    }
    else if (act === "history") renderHistory();
    else if (act === "home") renderHome();
    else if (act === "view") renderResult(id);
    else if (act === "export") exportHistory();
    else if (act === "reset") {
      if (confirm("모든 과목의 응시 기록을 지울까? " + (Sync.enabled() ? "다른 기기의 기록도 함께 지워진다. " : "") + "(되돌릴 수 없다. 먼저 내보내기를 권한다)")) {
        saveHistory([], true); save(KEY.meta, { resetAt: Date.now() }); Sync.request(); renderHome();
      }
    }
  });

  document.getElementById("homeBtn").onclick = function () { renderHome(); };
  document.getElementById("navHome").onclick = function () { renderHome(); };
  document.getElementById("navHistory").onclick = function () { if (window.QUIZ_LOCKED) return askLogin(); renderHistory(); };
  // 로그인 전: 누르면 로그인 창(가입했지만 승인 전이면 승인 대기 안내)
  function askLogin() {
    if (!window.QuizAuth || !window.QuizAuth.enabled()) return;
    if (window.QuizAuth.user()) window.QuizAuth.pending(); else window.QuizAuth.login("사이트 이용을 위해 로그인해주십시오.");
  }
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
    // 슬라이드 보기: ←·→(PageUp·PageDown)로 넘긴다
    if (slideId && app.querySelector(".sl-view") && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); slideStep(-1); }
      else if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); slideStep(1); }
      return;
    }
    if (!session || !document.querySelector(".qcard")) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    const key = session.keys[session.pos];
    const r = qByKey(key);
    const t = qType(r.q);
    const answered = session.answers[key] !== undefined;
    const end = isEnd();
    if (/^[1-9]$/.test(e.key) && (end || !answered) && t !== "self") {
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

  // 동기화로 기록이 바뀌면 지금 보고 있는 화면을 다시 그린다(문제 푸는 중에는 건드리지 않음)
  function rerender() {
    if (document.querySelector(".qcard")) return;
    if (document.getElementById("navHistory").classList.contains("active")) renderHistory();
    else if (document.getElementById("navHome").classList.contains("active")) renderHome();
  }

  // ---------- start ----------
  // 로그인 전에 이 브라우저에 쌓인 기록(예전 키)을 처음 로그인한 계정으로 옮길지 한 번 묻는다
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
    if (window.QUIZ_USER && !window.QUIZ_LOCKED) adoptLegacy();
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
    // 듣기 평가(data/cc/listen.js, 게시본은 d.bin의 listen): 듣기 퀴즈를 BY_ID에 올린다(QUIZ_BANK에는 넣지 않는다)
    LISTEN = window.QUIZ_LOCKED ? [] : (window.QUIZ_LISTEN || []);
    LISTEN.forEach(function (L) { LBY[L.id] = L; BY_ID[L.id] = listenQuiz(L); });
    // 퀴즈 중 영상이 재생되지 않으면(퍼가기 금지·삭제) 그 곡의 다른 연주로 바꾼다
    LS.onSwap = function (badId) {
      if (!session || !document.querySelector(".qcard")) return;
      const key = session.keys[session.pos], r = qByKey(key);
      if (!r || !r.q.lsn) return;
      session.clips = session.clips || {};
      session.clips[key] = pickClip(r.q.lsn, badId);
      persist(); renderQuiz();
    };
    migrate();
    { const hh = rawHistory(); if (hh.length) saveHistory(hh); }   // 깨진 주 저장소를 복사본으로 고치고, 복사본(IndexedDB)을 채운다
    loadSessions();
    renderHome();
    addAdminNav();
    Sync.chip();
    Sync.request(rerender);
    // IndexedDB 복사본에서 빠진 기록·진행을 되살린다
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
      app.insertAdjacentHTML("afterbegin", '<div class="card resume">불러오지 못한 데이터 파일: ' + esc(failed.join(", ")) + "</div>");
    }
    // 다른 기기에서 푼 기록을 가져오도록, 화면으로 돌아올 때마다 동기화
    document.addEventListener("visibilitychange", function () { if (document.hidden) Sync.flushProgress(); else Sync.request(rerender); });
  }
  // 인쇄(print.js)가 쓰는 함수들
  window.QuizApp = {
    quiz: function (id) { return BY_ID[id]; },
    subject: function (id) { return SUBJ[id]; },
    doc: function (id) { return DOCS[id]; },
    settings: function () { return settings; },
    refInfo: refInfo, isComboQ: isComboQ, makeVariant: makeVariant, shuffle: shuffle, range: range,
    fixedOrder: fixedOrder, imgURL: imgURL, stemOf: stemOf, bogiOf: bogiOf,
    lectureQuizzes: lectureQuizzes, isExam: isExam, mixQuizzes: mixQuizzes, quizMeta: quizMeta
  };
  if (window.QUIZ_BOOT) window.QUIZ_BOOT(function () { init([]); });
  else loadData(window.QUIZ_FILES || [], init);
})();
