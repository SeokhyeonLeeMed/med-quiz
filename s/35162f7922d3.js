(function () {
  "use strict";
  function A() { return window.QuizApp; }
  function wide() { const m = document.getElementById("app"); if (m) m.classList.add("lbw"); }
  function esc(s) { return A().esc(s); }
  const MODES = { learn: "학습", ind: "indication", dd: "땡시", loc: "위치 찾기" };

  let FIG = null;
  function sets() { return window.QUIZ_LABELS || []; }
  function setOf(sid) { return sets().filter(function (s) { return s.sid === sid; })[0] || null; }
  function index() {
    if (FIG) return;
    FIG = {};
    sets().forEach(function (s) {
      let sn = 0;
      s.figs.forEach(function (f) {
        f.sid = s.sid;
        f.kind = f.kind || "draw";
        if (f.kind === "slide") f.sno = ++sn;
        FIG[f.id] = f;
        f.byId = {};
        if (f.org) f.marks = [{ id: "_org", a: f.org.a, alt: f.org.alt, g: "표본", org: true, b: null }].concat(f.marks);
        f.marks.forEach(function (m) { m.key = f.id + "#" + m.id; f.byId[m.id] = m; });
      });
    });
  }
  function has(sid) { const s = setOf(sid); return !!(s && s.figs && s.figs.length); }
  function figsOf(sid, unit) { index(); const s = setOf(sid); return s ? s.figs.filter(function (f) { return !unit || f.unit === unit; }) : []; }
  function unitTitle(sid, key) {
    const s = setOf(sid), u = s && s.units.filter(function (x) { return x.key === key; })[0];
    return u ? u.title : key;
  }
  function mk(key) {
    index();
    const i = String(key).lastIndexOf("#"), f = FIG[String(key).slice(0, i)];
    const m = f && f.byId[String(key).slice(i + 1)];
    return m ? { f: f, m: m } : null;
  }
  function qTitle(f) { return f.kind === "slide" ? "표본 " + f.sno : f.title; }
  function boxMarks(f) { return f.marks.filter(function (m) { return m.b; }); }
  function numbered(f) {
    if (f._ord) return f._ord;
    const ms = boxMarks(f).sort(function (a, b) { return a.b[0] - b.b[0]; });
    const cols = [];
    ms.forEach(function (m) {
      const c = cols[cols.length - 1];
      if (c && m.b[0] < c.r - 0.005) { c.ms.push(m); c.r = Math.max(c.r, m.b[0] + m.b[2]); }
      else cols.push({ r: m.b[0] + m.b[2], ms: [m] });
    });
    const out = [];
    cols.forEach(function (c) { c.ms.sort(function (a, b) { return a.b[1] - b.b[1]; }).forEach(function (m) { out.push(m); }); });
    f._ord = out;
    f._no = {};
    out.forEach(function (m, i) { f._no[m.id] = i + 1; });
    return out;
  }
  function noOf(f, m) { numbered(f); return f._no[m.id] || 0; }
  function itemsOf(f) { return f.marks.filter(function (m) { return m.org; }).concat(numbered(f)); }
  function itemLabel(f, m) { return m.org ? "표본" : noOf(f, m) + "번"; }

  function parse(id) { const p = String(id).split(":"); return { sid: p[1], scope: p[2], mode: p[3] }; }
  function qid(sid, scope, mode) { return "LBL:" + sid + ":" + scope + ":" + mode; }
  function scopeName(sid, scope) {
    index();
    if (scope === "all") return "전체";
    if (FIG[scope]) return FIG[scope].title;
    return unitTitle(sid, scope);
  }
  function title(id) { const p = parse(id); return scopeName(p.sid, p.scope) + " " + (MODES[p.mode] || ""); }
  function modeFig(mode, f) {
    if (mode === "learn") return true;
    if (mode === "dd") return f.kind === "photo" || f.kind === "slide";
    if (mode === "loc") return f.kind !== "photo" && boxMarks(f).length > 0;
    return f.kind !== "photo";
  }
  function modeMark(mode, m) { return mode !== "loc" || !m.org; }
  function scopeFigs(sid, scope) {
    index();
    if (FIG[scope]) return [FIG[scope]];
    return figsOf(sid, scope === "all" ? null : scope);
  }
  function poolFigs(sid, scope, mode) { return scopeFigs(sid, scope).filter(function (f) { return modeFig(mode, f) || FIG[scope]; }); }
  function poolKeys(sid, scope, mode) {
    const out = [];
    poolFigs(sid, scope, mode).forEach(function (f) { itemsOf(f).forEach(function (m) { if (modeMark(mode, m)) out.push(m.key); }); });
    return out;
  }

  function stats(sid) {
    const st = {};
    A().history().forEach(function (a) {
      (a.items || []).forEach(function (it) {
        const r = mk(it.key);
        if (!r || r.f.sid !== sid) return;
        const x = st[it.key] || (st[it.key] = { seen: 0, wrong: 0, last: true, ts: 0 });
        x.seen++;
        if (!it.correct) x.wrong++;
        if (a.ts >= x.ts) { x.ts = a.ts; x.last = !!it.correct; }
      });
    });
    return st;
  }
  function sample(keys, st, n) {
    const un = [], wr = [], ok = [];
    A().shuffle(keys).forEach(function (k) { const x = st[k]; (!x ? un : !x.last ? wr : ok).push(k); });
    const half = Math.ceil(n / 2);
    return A().shuffle(wr.slice(0, half).concat(un, wr.slice(half), ok).slice(0, n));
  }

  function opts() {
    const s = A().settings();
    s.lbl = Object.assign({ sec: 30, n: 20, locN: 20, near: false, show: false }, s.lbl || {});
    return s.lbl;
  }
  function countOf(mode, total, o) {
    if (mode === "ind" || mode === "learn") return total;
    const n = mode === "dd" ? o.n : o.locN;
    return n === "all" ? total : Math.min(total, n);
  }

  const ABBR = { n: "nerve", nn: "nerves", a: "artery", aa: "arteries", v: "vein", vv: "veins", m: "muscle", mm: "muscles", lig: "ligament", ligg: "ligaments" };
  function norm(s) {
    const w = String(s == null ? "" : s).normalize("NFKC").toLowerCase().replace(/[’'`´]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ")
      .filter(function (x) { return x && x !== "the"; }).map(function (x) { return ABBR[x] || x; });
    while (w.length > 1 && /^muscles?$/.test(w[w.length - 1])) w.pop();
    return w.join("");
  }
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const d = [];
    for (let i = 0; i <= a.length; i++) d[i] = [i];
    for (let j = 0; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
        d[i][j] = v;
      }
    }
    return d[a.length][b.length];
  }
  const NAMES = {};
  function namesOf(sid) {
    if (NAMES[sid]) return NAMES[sid];
    const o = {};
    figsOf(sid).forEach(function (f) { f.marks.forEach(function (m) { [m.a].concat(m.alt || []).forEach(function (x) { o[norm(x)] = 1; }); }); });
    NAMES[sid] = o;
    return o;
  }
  function judge(m, sid, typed) {
    const t = norm(typed);
    if (!t) return { ok: false, near: false };
    const cands = [m.a].concat(m.alt || []).map(norm);
    if (cands.indexOf(t) >= 0) return { ok: true, near: false };
    if (namesOf(sid)[t]) return { ok: false, near: false };
    const near = cands.some(function (c) { const tol = c.length <= 3 ? 0 : c.length <= 7 ? 1 : 2; return tol > 0 && dist(t, c, tol) <= tol; });
    return { ok: near && !!opts().near, near: near };
  }

  let zoom = 1;
  const ZMIN = 1, ZMAX = 6;
  function pctS(v) { return (v * 100).toFixed(2) + "%"; }
  function boxStyle(m) {
    return "left:" + pctS(m.b[0]) + ";top:" + pctS(m.b[1]) + ";width:" + pctS(m.b[2]) + ";height:" + pctS(m.b[3]) + ";--fs:" + (m.fs || 0.014);
  }
  function creditHTML(f) {
    const c = f.credit || {};
    const by = c.by || "출처";
    return '<p class="lbcr">' + (f.kind === "photo" ? "사진 " : f.kind === "slide" ? "표본 사진 " : "그림 ") +
      (c.url ? '<a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(by) + "</a>" : esc(by)) +
      (c.lic ? ", " + esc(c.lic) : "") + (boxMarks(f).length ? ", 라벨 지움" : "") + "</p>";
  }
  function figHTML(f, o) {
    const ord = numbered(f);
    let h = '<div class="lbfig"><div class="lbz" style="--ar:' + (f.w / f.h).toFixed(4) + ";--z:" + zoom + '">' +
      '<img data-img="' + esc(f.img) + '" alt="' + esc(qTitle(f)) + '" width="' + f.w + '" height="' + f.h + '" draggable="false">';
    ord.forEach(function (m, i) {
      if (o.only !== undefined && o.only !== m.id) return;
      const give = o.give && o.give[m.id];
      const c = (o.cls && o.cls[m.id]) || "";
      const show = give ? "name" : o.show;
      const inner = show === "num" ? '<span class="no">' + (i + 1) + "</span>"
        : show === "name" ? '<span class="tx' + (m.ln ? " w" : "") + '">' + esc(m.a) + '</span><span class="no">' + (i + 1) + "</span>" : "";
      h += (give ? '<span class="lbb gv' + (c ? " " + c : "") + '"' : '<button type="button" class="lbb' + (c ? " " + c : "") + '" data-act="lbbox"') + ' data-m="' + esc(m.id) + '" style="' + boxStyle(m) + '"' +
        (give ? "" : show === "num" ? ' aria-label="' + (i + 1) + '번 빈칸"' : show === "none" ? ' aria-label="빈칸"' : "") + ">" + inner + (give ? "</span>" : "</button>");
    });
    return h + "</div></div>" + creditHTML(f);
  }
  function zoomHTML() {
    return '<span class="lbzm"><button type="button" class="btn sq" data-act="lbzoom" data-v="-1" aria-label="축소">−</button>' +
      '<button type="button" class="lbzr" id="lbZ" data-act="lbzoom" data-v="0" title="처음 크기로">' + Math.round(zoom * 100) + "%</button>" +
      '<button type="button" class="btn sq" data-act="lbzoom" data-v="1" aria-label="확대">+</button></span>';
  }
  function centerBox(b) {
    const c = b && b.closest(".lbfig");
    if (!c) return;
    const cr = c.getBoundingClientRect(), br = b.getBoundingClientRect();
    c.scrollLeft += (br.left + br.width / 2) - (cr.left + cr.width / 2);
    c.scrollTop += (br.top + br.height / 2) - (cr.top + cr.height / 2);
  }
  function zoomTo(z, ax, ay, fig) {
    z = Math.max(ZMIN, Math.min(ZMAX, z));
    if (Math.abs(z - zoom) < 0.001) return;
    const figs = fig ? [fig] : Array.prototype.slice.call(document.querySelectorAll(".lbfig"));
    const pre = figs.map(function (c) {
      const zr = c.querySelector(".lbz").getBoundingClientRect(), cr = c.getBoundingClientRect();
      const x = ax == null ? cr.left + cr.width / 2 : ax, y = ay == null ? cr.top + cr.height / 2 : ay;
      return { c: c, x: x, y: y, fx: (x - zr.left) / zr.width, fy: (y - zr.top) / zr.height };
    });
    zoom = z;
    Array.prototype.forEach.call(document.querySelectorAll(".lbz"), function (el) { el.style.setProperty("--z", zoom); });
    pre.forEach(function (p) {
      const zr = p.c.querySelector(".lbz").getBoundingClientRect();
      p.c.scrollLeft += zr.left + p.fx * zr.width - p.x;
      p.c.scrollTop += zr.top + p.fy * zr.height - p.y;
    });
    const zl = document.getElementById("lbZ");
    if (zl) zl.textContent = Math.round(zoom * 100) + "%";
  }
  function stepZoom(d) {
    if (!d) return zoomTo(1);
    const z = d > 0 ? zoom * 1.25 : zoom / 1.25;
    zoomTo(z < 1.05 ? 1 : z);
    if (zoom > 1) centerBox(document.querySelector(".lbb.tg, .lbb.on, .lbb.sel"));
  }
  document.addEventListener("wheel", function (e) {
    const c = e.target.closest && e.target.closest(".lbfig");
    if (!c || e.deltaY === 0) return;
    if (e.deltaY > 0 && zoom <= ZMIN) return;
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomTo(zoom * Math.exp(-dy * 0.0018), e.clientX, e.clientY, c);
  }, { passive: false });
  let pinch = null;
  function tdist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
  document.addEventListener("touchstart", function (e) {
    const c = e.target.closest && e.target.closest(".lbfig");
    if (!c || e.touches.length !== 2) return;
    pinch = { c: c, d: tdist(e.touches), z: zoom };
  }, { passive: true });
  document.addEventListener("touchmove", function (e) {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2, my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    zoomTo(pinch.z * tdist(e.touches) / pinch.d, mx, my, pinch.c);
  }, { passive: false });
  document.addEventListener("touchend", function (e) { if (e.touches.length < 2) pinch = null; });
  let drag = null, dragged = false;
  document.addEventListener("mousedown", function (e) {
    const c = e.button === 0 && e.target.closest && e.target.closest(".lbfig");
    dragged = false;
    if (!c || zoom <= 1) return;
    drag = { c: c, x: e.clientX, y: e.clientY, l: c.scrollLeft, t: c.scrollTop, moved: false };
  });
  document.addEventListener("mousemove", function (e) {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    drag.moved = true;
    drag.c.classList.add("drag");
    drag.c.scrollLeft = drag.l - dx;
    drag.c.scrollTop = drag.t - dy;
    e.preventDefault();
  });
  document.addEventListener("mouseup", function () {
    if (!drag) return;
    dragged = drag.moved;
    drag.c.classList.remove("drag");
    drag = null;
  });
  function boxEl(mid) { return document.querySelector('.lbb[data-m="' + mid + '"]'); }
  const INATTR = 'autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"';
  function canHover() { return !(window.matchMedia && window.matchMedia("(hover: none)").matches); }
  function starBtn(key) {
    const on = A().isStar(key);
    return '<button type="button" class="star' + (on ? " on" : "") + '" data-act="star" data-key="' + esc(key) + '" aria-pressed="' + on + '" title="복습에 모으기">' + (on ? "★" : "☆") + "</button>";
  }

  function qOf(key) {
    const r = mk(key);
    if (!r) return null;
    const f = r.f, m = r.m;
    if (!f._qz) f._qz = { id: f.id, subjectId: f.sid, kind: "label", week: "", title: f.title, questions: [] };
    if (!m._q) {
      m._q = { t: "self", q: qTitle(f) + (m.org ? ": 이 표본의 이름은?" : ": 표시한 빈칸의 이름은?"), o: [], h: m.a, lbl: key };
    }
    return { quiz: f._qz, q: m._q, idx: itemsOf(f).indexOf(m) };
  }
  function stemFig(q) {
    const r = mk(q.lbl);
    if (!r) return "";
    const c = {};
    c[r.m.id] = "tg";
    return '<div class="lbstem">' + figHTML(r.f, { show: "none", only: r.m.org ? "" : r.m.id, cls: c }) + "</div>";
  }
  function match(q, typed) { const r = mk(q.lbl); return !!r && judge(r.m, r.f.sid, typed).ok; }
  function src(r) {
    const x = mk(r.q.lbl);
    return x ? "그림 " + x.f.title + " " + itemLabel(x.f, x.m) : "";
  }

  function homeHTML(V, subj) {
    const sid = subj.id, L = setOf(sid);
    if (!L) return '<p class="empty">아직 그림이 없습니다.</p>';
    index();
    const st = stats(sid), o = opts();
    cleanSess(V, sid);
    let nItems = 0, seen = 0, okN = 0, starN = 0;
    L.figs.forEach(function (f) {
      f.marks.forEach(function (m) {
        nItems++;
        const x = st[m.key];
        if (x) { seen++; if (x.last) okN++; }
        if (A().isStar(m.key)) starN++;
      });
    });
    const lastTs = V.h.filter(function (a) { return (a.items || []).some(function (it) { const r = mk(it.key); return r && r.f.sid === sid; }); })
      .reduce(function (m, a) { return Math.max(m, a.ts); }, 0);
    const kinds = {};
    L.figs.forEach(function (f) { kinds[f.kind] = 1; });
    const tile = function (scope, mode, full) {
      const n = poolKeys(sid, scope, mode).length;
      if (!n) return "";
      return A().tile(V, qid(sid, scope, mode), MODES[mode], "", countOf(mode, n, o), full + " " + MODES[mode]);
    };
    const cols = ["learn", "ind", "loc", "dd"].filter(function (m) { return L.units.some(function (u) { return poolKeys(sid, u.key, m).length; }); });
    const cells = function (scope, full, skip) { return cols.map(function (m) { return '<td class="tc c-ph"><div class="tiles">' + (skip && skip[m] ? "" : tile(scope, m, full)) + "</div></td>"; }).join(""); };
    let h = '<div class="shead"><div><h1>' + esc(subj.name) + ' <span class="beta">베타</span></h1><div class="gap">' +
        "<span>" + esc(subj.grade + " " + subj.term) + "</span><span>" + (kinds.slide ? "표본 " : "그림 ") + L.figs.length + "장</span>" +
        (lastTs ? "<span>마지막 풀이 " + A().fmtDay(lastTs) + "</span>" : "") + "</div></div>" +
      '<div class="stat"><div><b>' + seen + " / " + nItems + "</b>푼 문항</div>" +
        '<div title="문항마다 가장 최근 답"><b>' + (seen ? Math.round(okN / seen * 100) + "%" : "-") + "</b>정답률</div>" +
        "<div><b>" + starN + "</b>★</div></div></div>" +
      '<p class="lbnote">' + (kinds.slide
        ? "학습에서 표본을 익힌 뒤, 실습 시험처럼 표본 사진을 보고 표본 이름과 표시한 구조를 씁니다. 틀린 문항과 학습에서 몰랐던 구조는 복습(오답·★)에 모입니다."
        : "학습에서 그림을 익힌 뒤 indication, 위치 찾기, 땡시로 확인합니다. indication과 위치 찾기는 공개 교과서 그림, 땡시는 카데바 사진입니다. 틀린 문항과 학습에서 몰랐던 구조는 복습(오답·★)에 모입니다.") + "</p>" +
      '<div class="hd"><h2>단원별</h2></div><table class="t wk lbu cols"><thead><tr><th>번호</th><th>단원</th>' + cols.map(function (m) { return "<th>" + MODES[m] + "</th>"; }).join("") + "</tr></thead><tbody>";
    let no = 0;
    L.units.forEach(function (u) {
      const fs = L.figs.filter(function (f) { return f.unit === u.key; });
      if (!fs.length) return;
      const n = fs.reduce(function (x, f) { return x + f.marks.length; }, 0);
      h += '<tr><td class="w">' + (++no) + '</td><td class="lc"><b>' + esc(u.title) + '</b><div class="pf">' + (kinds.slide ? "표본 " : "그림 ") + fs.length + "장, 문항 " + n + "개</div></td>" +
        cells(u.key, u.title) + "</tr>";
    });
    const all = cells("all", "전체", { learn: 1, ind: 1 });
    if (/data-act/.test(all)) h += '<tr><td class="w"></td><td class="lc"><b>전체</b><div class="pf">모든 단원에서 고릅니다</div></td>' + all + "</tr>";
    return h + "</tbody></table>";
  }

  let OV = null;
  function seg(k, list, v) {
    return '<div class="seg">' + list.map(function (x) {
      return '<button type="button" data-act="lbopt" data-k="' + k + '" data-v="' + x[0] + '" class="' + (String(v) === String(x[0]) ? "on" : "") + '">' + x[1] + "</button>";
    }).join("") + "</div>";
  }
  function cntHTML(k, v, total) {
    const preset = [10, 20, 30].filter(function (n) { return n < total; });
    return '<div class="lbcnt">' + seg(k, preset.map(function (n) { return [n, String(n)]; }).concat([["all", "전체 " + total]]), v) +
      '<label class="ck">직접<input type="number" id="lbN" data-k="' + k + '" min="1" max="' + total + '" value="' + (v === "all" ? total : Math.min(v, total)) + '" inputmode="numeric" aria-label="문항 수"></label></div>';
  }
  function lastOf(id) {
    const h = A().history().filter(function (a) { return a.quizId === id; });
    return h.length ? h[h.length - 1] : null;
  }
  function sessOf(id) { return A().viewCtx().sess[id] || null; }
  function cleanSess(V, sid) {
    Object.keys(V.sess).forEach(function (id) {
      if (id.indexOf("LBL:" + sid + ":") !== 0) return;
      const s = V.sess[id], n = (s.keys || []).length, p = parse(id);
      const r = MODES[p.mode] ? repair(s) : null;
      if (!r) { A().dropSess(s.id); delete V.sess[id]; }
      else if (r.keys.length !== n) A().saveSess(r);
    });
  }
  function overview(id) {
    stopTick();
    run = null;
    const p = parse(id), subj = A().subject(p.sid);
    if (!subj || !has(p.sid) || !MODES[p.mode]) return A().renderHome();
    OV = id;
    A().route("set", id); A().setPage("");
    A().setNav("");
    const o = opts(), st = stats(p.sid);
    const keys = poolKeys(p.sid, p.scope, p.mode), figs = poolFigs(p.sid, p.scope, p.mode);
    const V = A().viewCtx();
    cleanSess(V, p.sid);
    const fa = V.att[id] || [], lastF = fa[fa.length - 1], ex = V.sess[id] || null;
    const best = fa.reduce(function (m, a) { return !m || A().pct(a) > A().pct(m) ? a : m; }, null);
    const last = lastOf(id);
    const wrongKs = last ? last.items.filter(function (i) { return !i.correct && mk(i.key); }).map(function (i) { return i.key; }) : [];
    const starKs = keys.filter(A().isStar);
    OVX = { id: id, ex: ex, wrong: wrongKs, star: starKs };
    const n = countOf(p.mode, keys.length, o);
    const slide = figs.some(function (f) { return f.kind === "slide"; });
    let h = '<div class="crumb"><span>' + esc(subj.name) + "</span><span>" + (slide ? "표본 " : "그림 ") + figs.length + "장</span><span>문항 " + keys.length + "개</span></div>" +
      '<h1 class="ov-t">' + esc(title(id)) + "</h1>" +
      '<div class="ovstat"><div><b>' + n + "문항</b>" + (p.mode === "ind" || p.mode === "learn" ? "그림 " + figs.length + "장" : p.mode === "dd" ? "한 문항 " + o.sec + "초" : "범위 안에서 고름") + "</div>" +
        "<div><b>" + fa.length + "회</b>응시</div>" +
        "<div><b>" + (lastF ? lastF.score + " / " + lastF.total : "-") + "</b>최근" + (lastF ? " (" + A().fmtDay(lastF.ts) + ")" : "") + "</div>" +
        "<div><b>" + (best ? best.score : "-") + "</b>최고" + (fa.length > 1 ? ' <span class="muted">첫 응시 ' + fa[0].score + "</span>" : "") + "</div></div>";
    let g = "";
    if (p.mode === "dd") g += '<div class="k">시간</div><div>' + seg("sec", [[15, "15초"], [20, "20초"], [30, "30초"], [45, "45초"], [60, "60초"]], o.sec) + "</div>" +
      '<div class="k">문항 수</div><div>' + cntHTML("n", o.n, keys.length) + "</div>" +
      '<div class="k">정답</div><div><label class="ck"><input type="checkbox" id="lbShow"' + (o.show ? " checked" : "") + ">문항마다 정답 보기</label></div>";
    if (p.mode === "loc") g += '<div class="k">문항 수</div><div>' + cntHTML("locN", o.locN, keys.length) + "</div>";
    if (p.mode === "ind" || p.mode === "dd") g += '<div class="k">철자</div><div><label class="ck"><input type="checkbox" id="lbNear"' + (o.near ? " checked" : "") + ">1~2글자 틀린 답도 맞힘</label></div>";
    if (g) h += '<div class="optg">' + g + "</div>";
    if (p.mode === "learn") {
      h += '<table class="t lbfl"><thead><tr><th class="num"></th><th>그림</th><th class="num">구조</th><th class="num" title="구조마다 가장 최근 기록(학습, indication, 위치 찾기, 땡시)">최근 기록</th><th></th></tr></thead><tbody>' +
        figs.map(function (f, i) {
          const ks = itemsOf(f).map(function (m) { return m.key; }), sn = ks.filter(function (k) { return st[k]; });
          const okk = sn.filter(function (k) { return st[k].last; }).length;
          return '<tr><td class="num">' + (i + 1) + "</td><td>" + esc(f.title) + (f.kind === "photo" ? ' <span class="muted">카데바 사진</span>' : "") + '</td><td class="num">' + ks.length + "</td>" +
            '<td class="num">' + (sn.length ? okk + " / " + sn.length : "-") + '</td><td class="num"><button class="btn sm" data-act="lbfrom" data-id="' + esc(f.id) + '">여기부터</button></td></tr>';
        }).join("") + "</tbody></table>";
    }
    if (fa.length) {
      const weak = keys.filter(function (k) { return st[k] && st[k].wrong; })
        .sort(function (a, b) { return st[b].wrong / st[b].seen - st[a].wrong / st[a].seen || st[b].wrong - st[a].wrong; }).slice(0, 5);
      h += '<div class="two"><div><div class="sh">점수 추이</div><div class="chartbox">' + A().chartSVG(fa) + "</div></div>" +
        (weak.length ? '<div class="weak"><div class="sh">자주 틀린 문항</div>' + weak.map(function (k) {
          const r = mk(k);
          return '<div class="r"><span class="c">' + st[k].wrong + " / " + st[k].seen + '</span><span class="wt">' + esc(r.m.a) +
            ' <span class="muted">' + esc(r.f.title) + "</span></span>" + starBtn(k) + "</div>";
        }).join("") + "</div>" : "<div></div>") + "</div>";
    }
    const how = p.mode === "learn"
      ? ["그림마다 먼저 이름이 모두 적힌 그림과 목록으로 익힙니다. 목록의 이름을 누르면 그림에서 그 자리가 표시됩니다.", "'가리고 떠올리기'를 누르면 이름이 가려지고 한 칸씩 표시됩니다. 이름을 떠올린 뒤 Space나 '이름 보기'로 확인하고, 알았음(1) 또는 몰랐음(2)을 누릅니다.", "몰랐음은 틀린 문항으로 기록되어 복습(오답·★)에 모이고 땡시와 위치 찾기에서 먼저 나옵니다.", "그림 번호 단추나 이전, 다음 단추로 그림을 오갑니다. 끝내면 확인한 구조만 기록합니다."]
      : p.mode === "ind"
      ? ["번호마다 이름을 쓰고 옆의 채점 단추로 하나씩, 아래 '이 그림 전체 채점'으로 한꺼번에 채점합니다.", "Enter는 다음 칸, Ctrl+Enter는 이 그림 전체 채점입니다.", "그림 번호 단추나 이전, 다음 단추로 그림을 오갑니다. 끝내기를 누르면 채점하지 않은 칸도 채점해 결과를 냅니다."]
      : p.mode === "dd" ? ["시간이 지나면 다음 문항으로 넘어가고 되돌아갈 수 없습니다.", "'문항마다 정답 보기'를 켜면 문항마다 맞고 틀림과 정답을 보고 넘어갑니다.", "최근에 틀린 문항과 안 푼 문항을 먼저 냅니다."]
      : ["이름을 보고 그림에서 그 빈칸을 누릅니다.", "큰 범주(뼈 이름, 심장 방 등)를 물으면 큰 범주 칸만, 세부 구조를 물으면 세부 칸만 누를 수 있습니다. 나머지 칸은 이름이 보입니다.", "최근에 틀린 문항과 안 푼 문항을 먼저 냅니다."];
    if (p.mode === "ind" || p.mode === "dd") how.push("대소문자, 띄어쓰기, 하이픈, 끝의 muscle은 보지 않습니다. n. a. v. lig.는 nerve, artery, vein, ligament로 읽습니다.");
    how.push("그림 위에서 휠을 굴리거나 두 손가락을 벌리면 확대됩니다. 확대한 그림은 끌어서 옮깁니다.");
    how.push("☆를 누르면 ★로 바뀝니다. 틀린 문항과 ★ 문항은 복습에 모입니다.");
    h += '<details class="ov-how"><summary>풀이 방법</summary><ul>' + how.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></details>" +
      (ex && ex.dropped ? '<p class="ov-note">없어진 문항 ' + ex.dropped + "개는 뺐습니다.</p>" : "") +
      '<div class="ov-acts"><button class="btn" data-act="home">목록으로</button><span></span>' +
        (starKs.length ? '<button class="btn" data-act="lbrun" data-k="star">★ ' + starKs.length + "문항</button>" : "") +
        (wrongKs.length ? '<button class="btn" data-act="lbrun" data-k="wrong">' + (p.mode === "learn" ? "몰랐던 " + wrongKs.length + "개" : "틀린 " + wrongKs.length + "문항") + "</button>" : "") +
        (ex ? '<button class="btn" data-act="discard" data-id="' + esc(ex.id) + '" data-ov="' + esc(id) + '">버리기</button>' +
            '<button class="btn" data-act="lbnew">새로 시작</button>' +
            '<button class="btn primary" data-act="continue" data-id="' + esc(ex.id) + '">이어 풀기 ' + Object.keys(ex.answers).length + " / " + ex.keys.length + "</button>"
          : '<button class="btn primary wide-btn" data-act="lbstart" data-id="' + esc(id) + '"' + (keys.length ? "" : " disabled") + ">시작</button>") +
      "</div>";
    A().setSub(p.sid, h);
    const nr = document.getElementById("lbNear");
    if (nr) nr.onchange = function () { opts().near = nr.checked; A().saveSettings(); };
    const sh = document.getElementById("lbShow");
    if (sh) sh.onchange = function () { opts().show = sh.checked; A().saveSettings(); };
    const ni = document.getElementById("lbN");
    if (ni) ni.onchange = function () {
      const v = Math.round(+ni.value), max = +ni.max;
      if (!(v >= 1)) { ni.value = opts()[ni.getAttribute("data-k")] === "all" ? max : opts()[ni.getAttribute("data-k")]; return; }
      opts()[ni.getAttribute("data-k")] = v >= max ? "all" : v;
      A().saveSettings();
      overview(OV);
    };
    window.scrollTo({ top: 0 });
  }
  let OVX = null;

  let run = null, tick = null, saveT = null;
  function stopTick() { if (tick) { clearInterval(tick); tick = null; } }
  function persist(now) {
    if (!run) return;
    clearTimeout(saveT);
    const r = run;
    if (now) A().saveSess(r);
    else saveT = setTimeout(function () { A().saveSess(r); }, 500);
  }
  function start(id, o) {
    o = o || {};
    stopTick();
    const p = parse(id);
    if (!has(p.sid) || !MODES[p.mode]) return A().renderHome();
    const op = opts(), st = stats(p.sid);
    const old = o.keys ? null : sessOf(id);
    if (old) A().dropSess(old.id);
    let keys = o.keys ? o.keys.filter(mk) : poolKeys(p.sid, p.scope, p.mode);
    if (!o.keys && p.mode !== "ind" && p.mode !== "learn") {
      const n = p.mode === "dd" ? op.n : op.locN;
      keys = n === "all" || n >= keys.length ? A().shuffle(keys) : sample(keys, st, n);
    }
    if (!keys.length) return overview(id);
    const now = Date.now();
    run = { id: "l" + now + Math.random().toString(36).slice(2, 6), quizId: id, mode: p.mode, kind: o.kind || "full", keys: keys,
      answers: {}, typed: {}, near: {}, pick: {}, pos: 0, sec: op.sec, show: !!op.show, start: now, upd: now };
    if (p.mode === "ind" || p.mode === "learn") {
      const fs = [];
      keys.forEach(function (k) { const f = mk(k).f.id; if (fs.indexOf(f) < 0) fs.push(f); });
      run.figs = fs; run.fi = Math.max(0, fs.indexOf(o.fig || ""));
      if (p.mode === "learn") run.ph = {};
    }
    zoom = 1;
    persist(true);
    draw();
    window.scrollTo({ top: 0 });
  }
  function draw() {
    if (run.mode === "learn") drawLearn(); else if (run.mode === "ind") drawInd(); else if (run.mode === "dd") drawDD(); else drawLoc();
  }
  function repair(s) {
    if (!s || !Array.isArray(s.keys)) return null;
    index();
    const keys = s.keys.filter(mk);
    if (!keys.length) return null;
    s.answers = s.answers || {}; s.typed = s.typed || {}; s.near = s.near || {}; s.pick = s.pick || {};
    if (keys.length !== s.keys.length) {
      s.dropped = (s.dropped || 0) + s.keys.length - keys.length;
      Object.keys(s.answers).forEach(function (k) { if (keys.indexOf(k) < 0) delete s.answers[k]; });
      s.keys = keys;
    }
    if (s.mode === "ind" || s.mode === "learn") {
      if (s.mode === "learn") s.ph = s.ph || {};
      const fs = [];
      keys.forEach(function (k) { const f = mk(k).f.id; if (fs.indexOf(f) < 0) fs.push(f); });
      s.figs = fs;
      s.fi = Math.max(0, Math.min(s.fi || 0, fs.length - 1));
    } else s.pos = Math.max(0, Math.min(s.pos || 0, keys.length - 1));
    return s;
  }
  function resume(s) {
    stopTick();
    run = s;
    run.fb = null;
    run.rv = false;
    zoom = 1;
    draw();
    window.scrollTo({ top: 0 });
  }
  function barHTML(pos, sub, timer) {
    return '<div class="lbbar"><b>' + esc(title(run.quizId)) + "</b>" + (run.kind !== "full" ? '<span class="badge">' + (run.kind === "star" ? "★" : run.mode === "learn" ? "몰랐던 구조" : "틀린 문항") + "</span>" : "") +
      '<span id="lbPos">' + esc(pos) + '</span><span class="lbsub" id="lbFigT">' + esc(sub) + "</span>" +
      '<span class="sp"></span>' + (timer ? '<span id="lbSec" class="lbsec"></span>' : "") + zoomHTML() +
      '<button type="button" class="btn sm" data-act="lbleave" title="풀던 것은 남겨 두고 개요로">나가기</button></div>';
  }
  function keySet() { const o = {}; run.keys.forEach(function (k) { o[k] = 1; }); return o; }

  function liHTML(f, m) {
    const k = m.key, a = run.answers[k], v = run.typed[k] || "", lab = m.org ? "표본" : String(noOf(f, m));
    if (a === undefined) {
      return '<li data-m="' + esc(m.id) + '" data-k="' + esc(k) + '"' + (m.org ? ' class="org"' : "") + '><span class="no">' + lab + "</span>" +
        '<input type="text" data-k="' + esc(k) + '" value="' + esc(v) + '" ' + INATTR + ' enterkeyhint="next" aria-label="' + (m.org ? "표본 이름" : lab + "번") + '" placeholder="' + (m.org ? "표본 이름(영어)" : "영어 이름") + '">' +
        '<button type="button" class="btn sm" data-act="lbgr1" data-k="' + esc(k) + '">채점</button></li>';
    }
    const ok = a === "ok", near = run.near[k];
    return '<li class="' + (ok ? "ok" : "bad") + (m.org ? " org" : "") + '" data-m="' + esc(m.id) + '" data-k="' + esc(k) + '"><span class="no">' + lab + "</span>" +
      '<span class="you">' + (v ? esc(v) : '<span class="hint">빈칸</span>') + (near ? " <em>철자 틀림</em>" : "") + "</span>" + starBtn(k) +
      (ok && !near ? "" : '<span class="ans">' + esc(m.a) + "</span>") + "</li>";
  }
  function figChips() {
    const ks = keySet();
    return '<div class="lbchips" aria-label="그림 고르기">' + run.figs.map(function (id, i) {
      const f = FIG[id], ms = f.marks.filter(function (m) { return ks[m.key]; });
      const g = ms.filter(function (m) { return run.answers[m.key] !== undefined; }).length;
      const t = ms.filter(function (m) { return (run.typed[m.key] || "").trim(); }).length;
      const c = g === ms.length ? "done" : g || t ? "part" : "";
      return '<button type="button" class="' + c + (i === run.fi ? " cur" : "") + '" data-act="lbgo" data-v="' + i + '" title="' + esc(qTitle(f)) + " " + g + "/" + ms.length + ' 채점">' + (i + 1) + "</button>";
    }).join("") + "</div>";
  }
  function drawInd() {
    stopTick();
    A().route("quiz", run.id); A().setPage("");
    A().setNav("");
    index();
    const f = FIG[run.figs[run.fi]], ks = keySet();
    const items = itemsOf(f).filter(function (m) { return ks[m.key]; });
    const org = items.filter(function (m) { return m.org; })[0];
    const cls = {}, give = {};
    numbered(f).forEach(function (m) {
      if (!ks[m.key]) { give[m.id] = 1; return; }
      const a = run.answers[m.key];
      if (a !== undefined) cls[m.id] = a === "ok" ? "ok" : "bad";
    });
    const g = items.filter(function (m) { return run.answers[m.key] !== undefined; }).length;
    const okN = items.filter(function (m) { return run.answers[m.key] === "ok"; }).length;
    const left = items.length - g;
    let h = '<div class="card qcard lbq lbind">' +
      barHTML("그림 " + (run.fi + 1) + " / " + run.figs.length, qTitle(f) + (g ? "  " + okN + " / " + g + " 맞힘" : "")) +
      '<div class="lbgrid"><div>' + (org ? '<p class="lborg">이 표본의 이름과 표시한 구조를 쓰세요.</p>' : "") + figHTML(f, { show: "num", cls: cls, give: give }) + "</div>" +
      '<div class="lbside"><ol class="lbins">' + items.map(function (m) { return liHTML(f, m); }).join("") + "</ol>" +
      (items.length > 1 ? '<button type="button" class="btn lbgall" data-act="lbgrade"' + (left ? "" : " disabled") + ">" + (left ? "이 그림 전체 채점 (" + left + "칸)" : "이 그림 채점 끝") + "</button>" : "") + "</div></div>" +
      '<div class="lbnav"><button class="btn" data-act="lbgo" data-v="' + (run.fi - 1) + '"' + (run.fi ? "" : " disabled") + ">이전 그림</button>" +
        figChips() +
        '<button class="btn" data-act="lbgo" data-v="' + (run.fi + 1) + '"' + (run.fi + 1 < run.figs.length ? "" : " disabled") + ">다음 그림</button></div>" +
      '<div class="ov-acts"><button class="btn" data-act="lbfig" data-id="' + esc(f.id) + '" data-from="run">이 그림 해설</button><span></span>' +
        '<button class="btn primary" data-act="lbfinish">끝내고 결과 보기</button></div></div>';
    A().setHTML(h);
    wide();
    bindInd();
    const first = document.querySelector(".lbins input");
    if (first && canHover()) first.focus({ preventScroll: true });
  }
  function bindInd() {
    Array.prototype.forEach.call(document.querySelectorAll(".lbins input"), function (inp) {
      const li = inp.parentNode, mid = li.getAttribute("data-m");
      inp.addEventListener("focus", function () { hiBox(mid); });
      inp.addEventListener("input", function () { run.typed[inp.getAttribute("data-k")] = inp.value; persist(); updChips(); });
      inp.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) return gradeFig();
        focusNext(li);
      });
    });
  }
  function focusNext(li) {
    let n = li.nextElementSibling;
    while (n && !n.querySelector("input")) n = n.nextElementSibling;
    if (n) n.querySelector("input").focus();
    else { const g = document.querySelector('[data-act="lbgrade"]'); if (g && !g.disabled) g.focus(); }
  }
  function updChips() {
    const c = document.querySelector(".lbchips");
    if (c) c.outerHTML = figChips();
  }
  function hiBox(mid) {
    Array.prototype.forEach.call(document.querySelectorAll(".lbb.on"), function (x) { x.classList.remove("on"); });
    const b = boxEl(mid);
    if (b) { b.classList.add("on"); if (zoom > 1) centerBox(b); }
  }
  function gradeKey(k) {
    const r = mk(k);
    if (!r || run.answers[k] !== undefined) return;
    const j = judge(r.m, r.f.sid, run.typed[k] || "");
    run.answers[k] = j.ok ? "ok" : "bad";
    if (j.near) run.near[k] = 1;
  }
  function gradeOne(k) {
    if (!run || run.mode !== "ind") return;
    const inp = document.querySelector('.lbins input[data-k="' + (window.CSS && CSS.escape ? CSS.escape(k) : k) + '"]');
    if (inp) run.typed[k] = inp.value;
    gradeKey(k);
    persist(true);
    const r = mk(k), li = inp && inp.parentNode;
    if (li) {
      const nx = li.nextElementSibling;
      li.outerHTML = liHTML(r.f, r.m);
      if (nx) { const ni = nx.querySelector("input") || (function () { let n = nx; while (n && !n.querySelector("input")) n = n.nextElementSibling; return n && n.querySelector("input"); })(); if (ni) ni.focus({ preventScroll: true }); }
    }
    const b = boxEl(r.m.id);
    if (b) { b.classList.remove("on"); b.classList.add(run.answers[k] === "ok" ? "ok" : "bad"); }
    refreshIndHead();
  }
  function refreshIndHead() {
    const f = FIG[run.figs[run.fi]], ks = keySet();
    const items = itemsOf(f).filter(function (m) { return ks[m.key]; });
    const g = items.filter(function (m) { return run.answers[m.key] !== undefined; }).length;
    const okN = items.filter(function (m) { return run.answers[m.key] === "ok"; }).length;
    const t = document.getElementById("lbFigT");
    if (t) t.textContent = qTitle(f) + (g ? "  " + okN + " / " + g + " 맞힘" : "");
    const ga = document.querySelector('[data-act="lbgrade"]'), left = items.length - g;
    if (ga) { ga.disabled = !left; ga.textContent = left ? "이 그림 전체 채점 (" + left + "칸)" : "이 그림 채점 끝"; }
    updChips();
  }
  function readInputs() {
    Array.prototype.forEach.call(document.querySelectorAll(".lbins input"), function (inp) { run.typed[inp.getAttribute("data-k")] = inp.value; });
  }
  function gradeFig() {
    if (!run || run.mode !== "ind") return;
    readInputs();
    const f = FIG[run.figs[run.fi]], ks = keySet();
    const items = itemsOf(f).filter(function (m) { return ks[m.key] && run.answers[m.key] === undefined; });
    if (!items.length) return;
    const empty = items.filter(function (m) { return !String(run.typed[m.key] || "").trim(); }).length;
    if (empty && !confirm(empty === items.length ? "아무것도 쓰지 않았습니다. 채점할까요?" : "빈칸 " + empty + "개가 남았습니다. 채점할까요?")) return;
    items.forEach(function (m) { gradeKey(m.key); });
    persist(true);
    keepFig(drawInd);
  }
  function keepFig(fn) {
    const c = document.querySelector(".lbfig"), l = c ? c.scrollLeft : 0, t = c ? c.scrollTop : 0, y = window.scrollY;
    fn();
    const c2 = document.querySelector(".lbfig");
    if (c2) { c2.scrollLeft = l; c2.scrollTop = t; }
    window.scrollTo({ top: y });
  }
  function goFig(i) {
    if (!run || (run.mode !== "ind" && run.mode !== "learn") || i < 0 || i >= run.figs.length || i === run.fi) return;
    if (run.mode === "ind") readInputs();
    run.fi = i;
    run.rv = false; run.sel = null;
    zoom = 1;
    persist(true);
    draw();
    window.scrollTo({ top: 0 });
  }

  function learnFig() { return FIG[run.figs[run.fi]]; }
  function learnItems(f) { const ks = keySet(); return itemsOf(f).filter(function (m) { return ks[m.key]; }); }
  function learnCur(items) {
    const ks = items.map(function (m) { return m.key; });
    const c = items[ks.indexOf(run.cur)];
    if (c && run.answers[c.key] === undefined) return c;
    const i = ks.indexOf(run.cur);
    const rest = items.slice(i + 1).concat(items.slice(0, i + 1)).filter(function (m) { return run.answers[m.key] === undefined; });
    run.rv = false;
    run.cur = rest.length ? rest[0].key : null;
    return rest[0] || null;
  }
  function drawLearn() {
    stopTick();
    A().route("quiz", run.id); A().setPage("");
    A().setNav("");
    index();
    run.ph = run.ph || {};
    const f = learnFig(), items = learnItems(f), ph = run.ph[f.id] || "see", ord = numbered(f);
    const done = items.filter(function (m) { return run.answers[m.key] !== undefined; });
    const okN = done.filter(function (m) { return run.answers[m.key] === "ok"; }).length;
    const org = f.marks.filter(function (m) { return m.org; })[0];
    let fig, side;
    if (ph === "see") {
      const cls = {};
      ord.forEach(function (m) {
        const a = run.answers[m.key], c = [];
        if (a !== undefined) c.push(a === "ok" ? "ok" : "bad");
        if (run.sel === m.id) c.push("sel");
        if (c.length) cls[m.id] = c.join(" ");
      });
      const gs = (f.groups || []).slice();
      ord.forEach(function (m) { if (gs.indexOf(m.g) < 0) gs.push(m.g); });
      let list = "";
      gs.forEach(function (g) {
        const ms = ord.filter(function (m) { return m.g === g; });
        if (!ms.length) return;
        list += '<div class="lbg"><h3>' + esc(g) + "</h3><ul>" + ms.map(function (m) {
          return '<li><button type="button" class="lbli' + (cls[m.id] ? " " + cls[m.id] : "") + '" data-act="lbsel" data-m="' + esc(m.id) + '">' +
            '<span class="no">' + noOf(f, m) + '</span><span class="tx">' + esc(m.a) + "</span></button>" + starBtn(m.key) + "</li>";
        }).join("") + "</ul></div>";
      });
      fig = (org ? '<p class="lborg">표본 ' + esc(org.a) + starBtn(org.key) + "</p>" : "") + figHTML(f, { show: "name", cls: cls });
      side = '<div class="lbstep"><b>1 보기</b><span>2 떠올리기</span></div>' +
        (list ? '<div class="lblist">' + list + "</div>" : "") +
        '<button type="button" class="btn primary lbgall" data-act="lbph" data-v="test">가리고 떠올리기' + (done.length ? " (" + done.length + " / " + items.length + " 확인)" : "") + "</button>";
    } else {
      const cur = learnCur(items), give = {}, cls = {};
      ord.forEach(function (m) {
        if (run.answers[m.key] !== undefined || (cur && cur.id === m.id && run.rv)) give[m.id] = 1;
      });
      if (cur && !cur.org) cls[cur.id] = "on";
      const orgShown = org && (run.answers[org.key] !== undefined || (cur === org && run.rv));
      fig = (org ? '<p class="lborg">표본 ' + (orgShown ? esc(org.a) : '<span class="hint">?</span>') + "</p>" : "") + figHTML(f, { show: "num", cls: cls, give: give });
      let ask;
      if (cur) {
        ask = '<div class="lbask"><div class="q">' + (cur.org ? "이 표본의 이름은?" : noOf(f, cur) + "번의 이름은?") + "</div>" +
          (run.rv
            ? '<div class="nm">' + esc(cur.a) + '</div><div class="row"><button type="button" class="btn primary" data-act="lbknow" data-v="1">알았음 (1)</button>' +
              '<button type="button" class="btn" data-act="lbknow" data-v="0">몰랐음 (2)</button></div>'
            : '<div class="row"><button type="button" class="btn primary" data-act="lbrv">이름 보기 (Space)</button></div>') + "</div>";
      } else {
        ask = '<div class="lbask"><div class="q">이 그림을 모두 확인했습니다</div><div class="nm">알았음 ' + okN + " / " + items.length + '</div><div class="row">' +
          (run.fi + 1 < run.figs.length ? '<button type="button" class="btn primary" data-act="lbgo" data-v="' + (run.fi + 1) + '">다음 그림</button>'
            : '<button type="button" class="btn primary" data-act="lbfinish">끝내고 결과 보기</button>') + "</div></div>";
      }
      const list = '<ol class="lbins lbord">' + items.map(function (m) {
        const a = run.answers[m.key], isCur = cur && cur.key === m.key, lab = m.org ? "표본" : String(noOf(f, m));
        return '<li class="' + (a === undefined ? "" : a === "ok" ? "ok" : "bad") + (isCur ? " cur" : "") + '" data-m="' + esc(m.id) + '" data-k="' + esc(m.key) + '"><span class="no">' + lab + "</span>" +
          (a !== undefined ? '<span class="you">' + esc(m.a) + "</span>" + starBtn(m.key)
            : '<button type="button" class="lnk lq" data-act="lbcur" data-k="' + esc(m.key) + '">' + (isCur ? "지금 칸" : "?") + "</button>") + "</li>";
      }).join("") + "</ol>";
      side = '<div class="lbstep"><span>1 보기</span><b>2 떠올리기</b></div>' + ask + list +
        '<button type="button" class="btn lbgall" data-act="lbph" data-v="see">이름이 모두 적힌 그림으로</button>';
    }
    const h = '<div class="card qcard lbq lblearn">' +
      barHTML("그림 " + (run.fi + 1) + " / " + run.figs.length, f.title + (done.length ? "  알았음 " + okN + " / " + done.length : "")) +
      '<div class="lbgrid' + (ph === "see" ? " lbview" : "") + '"><div>' + fig + '</div><div class="lbside">' + side + "</div></div>" +
      '<div class="lbnav"><button class="btn" data-act="lbgo" data-v="' + (run.fi - 1) + '"' + (run.fi ? "" : " disabled") + ">이전 그림</button>" +
        figChips() +
        '<button class="btn" data-act="lbgo" data-v="' + (run.fi + 1) + '"' + (run.fi + 1 < run.figs.length ? "" : " disabled") + ">다음 그림</button></div>" +
      '<div class="ov-acts"><span></span><button class="btn primary" data-act="lbfinish">끝내고 결과 보기</button></div></div>';
    A().setHTML(h);
    wide();
    if (ph === "test" && run.cur && zoom > 1) { const r = mk(run.cur); if (r && !r.m.org) centerBox(boxEl(r.m.id)); }
    if (ph === "see" && run.sel) listTo(run.sel);
  }
  function learnPh(v) {
    if (!run || run.mode !== "learn") return;
    run.ph[learnFig().id] = v;
    run.rv = false; run.sel = null;
    persist(true);
    keepFig(drawLearn);
  }
  function learnReveal() { if (!run || run.mode !== "learn" || !run.cur || run.rv) return; run.rv = true; keepFig(drawLearn); }
  function learnKnow(v) {
    if (!run || run.mode !== "learn" || !run.cur || !run.rv) return;
    run.answers[run.cur] = v ? "ok" : "bad";
    run.rv = false;
    persist(true);
    keepFig(drawLearn);
  }
  function learnCurSet(k) { if (!run || run.mode !== "learn" || run.answers[k] !== undefined) return; run.cur = k; run.rv = false; keepFig(drawLearn); }
  function learnSel(mid, from) {
    run.sel = mid;
    Array.prototype.forEach.call(document.querySelectorAll(".lblearn [data-m]"), function (el) { el.classList.toggle("sel", el.getAttribute("data-m") === mid); });
    if (from === "list") centerBox(boxEl(mid)); else listTo(mid);
  }
  function learnBox(mid) {
    const f = learnFig();
    if ((run.ph[f.id] || "see") === "see") return learnSel(mid, "fig");
    const m = f.byId[mid];
    if (m && keySet()[m.key]) learnCurSet(m.key);
  }
  function learnFrom(figId) {
    if (!OVX) return;
    const ex = OVX.ex;
    if (ex && repair(ex) && ex.figs.indexOf(figId) >= 0) { ex.fi = ex.figs.indexOf(figId); A().saveSess(ex); return resume(ex); }
    start(OVX.id, { fig: figId });
  }

  function drawDD() {
    stopTick();
    A().route("quiz", run.id); A().setPage("");
    A().setNav("");
    const k = run.keys[run.pos], r = mk(k);
    if (!r) { run.pos++; return run.pos >= run.keys.length ? finish(false) : drawDD(); }
    let inp = document.getElementById("lbIn");
    if (!inp || !document.querySelector(".lbdd")) {
      A().setHTML('<div class="card qcard lbq lbdd">' + barHTML("", "", true) + '<div class="lbtime"><i id="lbBar"></i></div>' +
        '<p class="lborg" id="lbAsk"></p>' +
        '<div class="lbans"><input type="text" id="lbIn" ' + INATTR + ' enterkeyhint="next" aria-label="답">' +
        '<button type="button" class="btn primary" data-act="lbnext" id="lbGo">다음</button></div><div id="lbFb"></div><div id="lbHold"></div></div>');
      wide();
      inp = document.getElementById("lbIn");
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); ddNext(); } });
      inp.addEventListener("input", function () { run.typed[run.keys[run.pos]] = inp.value; persist(); });
      window.scrollTo({ top: 0 });
    }
    document.getElementById("lbPos").textContent = (run.pos + 1) + " / " + run.keys.length;
    document.getElementById("lbFigT").textContent = qTitle(r.f);
    document.getElementById("lbAsk").textContent = r.m.org ? "이 표본의 이름은?" : "표시한 구조의 이름은?";
    inp.placeholder = r.m.org ? "표본 이름(영어)" : "구조 이름(영어)";
    const fb = run.fb === k;
    const go = document.getElementById("lbGo");
    go.textContent = fb || !run.show ? (run.pos + 1 < run.keys.length ? "다음" : "끝내기") : "확인";
    const hold = document.getElementById("lbHold");
    hold.setAttribute("data-k", k);
    const cls = {};
    cls[r.m.id] = fb ? (run.answers[k] === "ok" ? "ok" : "bad") + " rv" : "tg";
    hold.innerHTML = figHTML(r.f, { show: fb ? "name" : "none", only: r.m.org ? "" : r.m.id, cls: cls });
    A().hydrate(hold);
    hold.querySelector(".lbfig").classList.toggle("lbview", fb);
    const fbe = document.getElementById("lbFb");
    if (fb) {
      const ok = run.answers[k] === "ok";
      fbe.innerHTML = '<p class="lbfb ' + (ok ? "ok" : "bad") + '">' + (ok ? "맞았습니다" + (run.near[k] ? " (철자 틀림)" : "") : "틀렸습니다. 정답 " + esc(r.m.a)) + "</p>";
      inp.value = run.typed[k] || "";
      inp.readOnly = true;
      document.getElementById("lbBar").style.width = "0%";
      document.getElementById("lbSec").textContent = "";
      go.focus({ preventScroll: true });
      return;
    }
    fbe.innerHTML = "";
    inp.readOnly = false;
    inp.value = run.typed[k] || "";
    centerBox(hold.querySelector(".lbb"));
    inp.focus({ preventScroll: true });
    run.until = Date.now() + run.sec * 1000;
    tick = setInterval(ddTick, 100);
    ddTick();
  }
  function ddTick() {
    const bar = document.getElementById("lbBar");
    if (!bar || !run || run.mode !== "dd") return stopTick();
    const left = run.until - Date.now();
    bar.style.width = Math.max(0, left / (run.sec * 1000) * 100) + "%";
    bar.parentNode.classList.toggle("lo", left < 5000);
    const s = document.getElementById("lbSec");
    if (s) s.textContent = Math.max(0, Math.ceil(left / 1000)) + "초";
    if (left <= 0) ddNext();
  }
  function ddNext() {
    if (!run || run.mode !== "dd") return;
    stopTick();
    const k = run.keys[run.pos];
    if (run.fb === k) {
      run.fb = null;
      run.pos++;
      persist(true);
      if (run.pos >= run.keys.length) return finish(false);
      return drawDD();
    }
    const inp = document.getElementById("lbIn");
    run.typed[k] = inp ? inp.value : "";
    gradeKey(k);
    if (run.show) { run.fb = k; persist(true); return drawDD(); }
    run.pos++;
    persist(true);
    if (run.pos >= run.keys.length) return finish(false);
    drawDD();
  }

  function locOk(r, picked) {
    if (!picked) return false;
    if (picked === r.m.id) return true;
    const p = r.f.byId[picked];
    return !!p && norm(p.a) === norm(r.m.a);
  }
  function locGive(r) {
    const big = function (m) { return m.lv === 1; };
    const give = {};
    if (!boxMarks(r.f).some(big)) return give;
    const tb = big(r.m);
    boxMarks(r.f).forEach(function (m) { if (big(m) !== tb) give[m.id] = 1; });
    return give;
  }
  function drawLoc() {
    stopTick();
    A().route("quiz", run.id); A().setPage("");
    A().setNav("");
    const k = run.keys[run.pos], r = mk(k);
    if (!r) { run.pos++; return run.pos >= run.keys.length ? finish(false) : drawLoc(); }
    const picked = run.pick[k], answered = picked !== undefined;
    const cls = {};
    const good = locOk(r, picked);
    if (answered) { cls[r.m.id] = "ok rv"; if (picked && picked !== r.m.id) cls[picked] = good ? "ok rv" : "bad rv"; }
    const last = run.pos + 1 >= run.keys.length;
    const give = locGive(r);
    const h = '<div class="card qcard lbq lbloc' + (answered ? " done" : "") + '" data-k="' + esc(k) + '">' + barHTML((run.pos + 1) + " / " + run.keys.length, qTitle(r.f)) +
      '<div class="lbname">' + esc(r.m.a) + starBtn(k) + "</div>" +
      figHTML(r.f, { show: answered ? "name" : "none", cls: cls, give: give }) +
      '<div class="ov-acts">' + (answered
        ? '<p class="lbfb ' + (good ? "ok" : "bad") + '">' + (good ? "맞았습니다" : picked ? "누른 곳은 " + esc(r.f.byId[picked].a) : "모름") + "</p><span></span>" +
          '<button class="btn primary" data-act="lbnext" id="lbGo">' + (last ? "결과 보기" : "다음") + "</button>"
        : '<span></span><button class="btn" data-act="lbskip">모름</button>') + "</div></div>";
    A().setHTML(h);
    wide();
    if (answered) { const g = document.getElementById("lbGo"); if (g) g.focus({ preventScroll: true }); centerBox(boxEl(r.m.id)); }
  }
  function locPick(mid) {
    if (!run || run.mode !== "loc") return;
    const k = run.keys[run.pos];
    if (run.pick[k] !== undefined) return;
    run.pick[k] = mid;
    run.answers[k] = locOk(mk(k), mid) ? "ok" : "bad";
    persist(true);
    keepFig(drawLoc);
  }
  function locNext() {
    if (!run || run.mode !== "loc") return;
    if (run.pick[run.keys[run.pos]] === undefined) return;
    run.pos++;
    persist(true);
    if (run.pos >= run.keys.length) return finish(false);
    drawLoc();
  }

  function pause() {
    if (run) {
      if (run.mode === "ind" && document.querySelector(".lbins")) readInputs();
      const inp = run.mode === "dd" && run.fb !== run.keys[run.pos] && document.getElementById("lbIn"); if (inp) run.typed[run.keys[run.pos]] = inp.value;
      persist(true);
    }
    stopTick(); run = null;
  }
  function leave() {
    if (!run) return A().renderHome();
    if (run.mode === "ind") readInputs();
    if (run.mode === "dd" && run.fb !== run.keys[run.pos]) { const inp = document.getElementById("lbIn"); if (inp) run.typed[run.keys[run.pos]] = inp.value; }
    persist(true);
    const id = run.quizId;
    stopTick(); run = null;
    overview(id);
  }
  function finishAsk() {
    if (!run) return;
    if (run.mode === "ind") {
      readInputs();
      const left = run.keys.filter(function (k) { return run.answers[k] === undefined; });
      const empty = left.filter(function (k) { return !String(run.typed[k] || "").trim(); }).length;
      if (left.length && !confirm("채점하지 않은 칸 " + left.length + "개" + (empty ? "(빈칸 " + empty + "개)" : "") + "를 채점하고 끝낼까요? 빈칸은 틀린 것으로 셉니다.")) return;
      left.forEach(gradeKey);
    }
    if (run.mode === "learn") {
      const left = run.keys.filter(function (k) { return run.answers[k] === undefined; }).length;
      if (left && !confirm("확인하지 않은 구조 " + left + "개는 기록하지 않습니다. 끝낼까요?")) return;
    }
    finish(false);
  }
  function finish(partial) {
    stopTick();
    if (!run) return;
    let keys = run.keys;
    if (run.mode === "dd") keys = keys.slice(0, partial ? run.pos : keys.length);
    if (run.mode === "loc") keys = keys.filter(function (k) { return run.pick[k] !== undefined; });
    if (run.mode === "learn") keys = keys.filter(function (k) { return run.answers[k] !== undefined; });
    const items = keys.filter(mk).map(function (k) {
      if (run.answers[k] === undefined) gradeKey(k);
      const it = { key: k, correct: run.answers[k] === "ok" };
      if (run.mode === "loc") it.pick = run.pick[k]; else if (run.mode !== "learn") it.typed = run.typed[k] || "";
      if (run.near[k]) it.near = true;
      return it;
    });
    const id = run.quizId, t0 = run.start, kind = run.kind, sid = run.id;
    run = null;
    A().dropSess(sid);
    if (!items.length) return overview(id);
    const att = {
      id: "a" + Date.now() + Math.random().toString(36).slice(2, 6),
      quizId: id,
      mode: kind,
      ts: Date.now(),
      durSec: Math.round((Date.now() - t0) / 1000),
      score: items.filter(function (i) { return i.correct; }).length,
      total: items.length,
      items: items
    };
    const h = A().history(); h.push(att); A().saveHistory(h);
    A().syncRequest();
    result(att);
  }

  let RES = null;
  function result(att) {
    stopTick();
    RES = att;
    A().route("result", att.id); A().setPage("");
    A().setNav("");
    index();
    const p = parse(att.quizId), subj = A().subject(p.sid) || { name: "" };
    const wrongKs = att.items.filter(function (i) { return !i.correct && mk(i.key); }).map(function (i) { return i.key; });
    const nearN = att.items.filter(function (i) { return i.near; }).length;
    const LR = p.mode === "learn";
    let h = '<div class="crumb"><span>' + esc(subj.name) + "</span><span>" + esc(A().fmtDate(att.ts)) + "</span></div>" +
      '<h1 class="ov-t">' + esc(title(att.quizId)) + (att.mode === "wrong" ? (LR ? " (몰랐던 구조)" : " (틀린 문항)") : att.mode === "star" ? " (★)" : "") + "</h1>" +
      '<div class="ovstat"><div><b>' + att.score + " / " + att.total + "</b>" + (LR ? "알았음 " : "") + A().pct(att) + "%</div>" +
        "<div><b>" + A().fmtDur(att.durSec) + "</b>걸린 시간</div>" +
        "<div><b>" + wrongKs.length + "개</b>" + (LR ? "몰랐음" : "틀림") + "</div>" +
        (LR ? "" : "<div><b>" + (p.mode === "loc" ? "-" : nearN + "개") + "</b>철자 틀림</div>") + "</div>";
    if (p.mode === "ind" || LR) {
      const byFig = [], seenF = {};
      att.items.forEach(function (it) {
        const r = mk(it.key);
        if (!r) return;
        if (!seenF[r.f.id]) { seenF[r.f.id] = { f: r.f, ok: 0, n: 0 }; byFig.push(seenF[r.f.id]); }
        seenF[r.f.id].n++;
        if (it.correct) seenF[r.f.id].ok++;
      });
      h += '<div class="hd"><h2>그림별</h2></div><table class="t lbres"><tbody>' + byFig.map(function (x) {
        return "<tr><td>" + esc(x.f.title) + '</td><td class="num">' + x.ok + " / " + x.n + '</td><td class="num"><button class="btn sm" data-act="lbfig" data-id="' + esc(x.f.id) + '" data-from="res">해설</button></td></tr>';
      }).join("") + "</tbody></table>";
    }
    const rows = att.items.map(function (it, i) { return { it: it, i: i }; }).filter(function (x) { return LR ? !x.it.correct : p.mode !== "ind" || !x.it.correct || x.it.near; });
    if (rows.length && LR) {
      h += '<div class="hd"><h2>몰랐던 구조</h2></div><table class="t lbres"><thead><tr><th>그림</th><th>이름</th><th>★</th><th></th></tr></thead><tbody>' +
        rows.map(function (x) {
          const r = mk(x.it.key);
          if (!r) return '<tr><td colspan="4" class="hint">지금은 없는 문항</td></tr>';
          return "<tr><td>" + esc(r.f.title) + " " + esc(itemLabel(r.f, r.m)) + "</td><td>" + esc(r.m.a) + "</td><td>" + starBtn(x.it.key) + "</td>" +
            '<td class="num"><button class="btn sm" data-act="lbfig" data-id="' + esc(r.f.id) + '" data-m="' + esc(r.m.id) + '" data-from="res">해설</button></td></tr>';
        }).join("") + "</tbody></table>";
    } else if (rows.length) {
      h += '<div class="hd"><h2>' + (p.mode === "ind" ? "틀린 문항" : "문항") + "</h2></div>" +
        '<table class="t lbres"><thead><tr><th class="num">번호</th><th>그림</th><th>정답</th><th>' + (p.mode === "loc" ? "누른 곳" : "쓴 답") + "</th><th>★</th><th></th></tr></thead><tbody>" +
        rows.map(function (x) {
          const it = x.it, r = mk(it.key);
          if (!r) return '<tr><td class="num">' + (x.i + 1) + '</td><td colspan="5" class="hint">지금은 없는 문항</td></tr>';
          const you = p.mode === "loc" ? (it.pick ? (r.f.byId[it.pick] ? r.f.byId[it.pick].a : "") : "모름") : it.typed;
          return '<tr class="' + (it.correct ? "ok" : "bad") + '"><td class="num">' + (x.i + 1) + "</td><td>" + esc(r.f.title) + " " + esc(itemLabel(r.f, r.m)) + "</td><td>" + esc(r.m.a) + "</td>" +
            '<td class="you">' + (you ? esc(you) : '<span class="hint">빈칸</span>') + (it.near ? ' <span class="badge">철자 틀림</span>' : "") + "</td>" +
            "<td>" + starBtn(it.key) + "</td>" +
            '<td class="num"><button class="btn sm" data-act="lbfig" data-id="' + esc(r.f.id) + '" data-m="' + esc(r.m.id) + '" data-from="res">해설</button></td></tr>';
        }).join("") + "</tbody></table>";
    }
    if (wrongKs.length) h += '<p class="lbnote">' + (LR ? "몰랐던 구조" : "틀린 문항") + "는 복습(오답·★)에도 모입니다.</p>";
    let nextU = "";
    if (LR) {
      const L = setOf(p.sid), us = L ? L.units.map(function (u) { return u.key; }).filter(function (k) { return figsOf(p.sid, k).length; }) : [], ui = us.indexOf(p.scope);
      if (ui >= 0 && ui + 1 < us.length) nextU = '<button class="btn" data-act="start" data-id="' + esc(qid(p.sid, us[ui + 1], "learn")) + '">다음 단원 학습 (' + esc(unitTitle(p.sid, us[ui + 1])) + ")</button>";
    }
    h += '<div class="ov-acts"><button class="btn" data-act="home">목록으로</button><span></span>' +
      (wrongKs.length ? '<button class="btn" data-act="lbredo">' + (LR ? "몰랐던 " + wrongKs.length + "개 다시" : "틀린 " + wrongKs.length + "문항 다시") + "</button>" : "") +
      '<button class="btn" data-act="start" data-id="' + esc(att.quizId) + '">개요</button>' + nextU +
      '<button class="btn primary" data-act="lbstart" data-id="' + esc(att.quizId) + '">' + (LR ? "처음부터 다시" : "다시 풀기") + "</button></div>";
    A().setSub(parse(att.quizId).sid, h);
    window.scrollTo({ top: 0 });
  }
  function redo() {
    if (!RES) return;
    const keys = RES.items.filter(function (i) { return !i.correct && mk(i.key); }).map(function (i) { return i.key; });
    if (!keys.length) return;
    start(RES.quizId, { kind: "wrong", keys: parse(RES.quizId).mode === "ind" || parse(RES.quizId).mode === "learn" ? keys : A().shuffle(keys) });
  }

  let FV = null;
  function figView(figId, o) {
    stopTick();
    index();
    const f = FIG[figId];
    if (!f) return;
    zoom = 1;
    FV = { f: f, cover: !!(o && o.cover), sel: (o && o.sel) || null, res: (o && o.res) || {}, back: (o && o.back) || null, rv: {}, list: (o && o.list) || null, scope: (o && o.scope) || null };
    drawFig();
  }
  function drawFig() {
    const f = FV.f, ord = numbered(f), sid = f.sid, subj = A().subject(sid) || { name: "" };
    A().route("fig", f.id); A().setPage("");
    A().setNav("");
    const cls = function (mid) {
      const c = [];
      if (FV.res[mid] !== undefined) c.push(FV.res[mid] ? "ok" : "bad");
      if (FV.sel === mid) c.push("sel");
      if (FV.rv[mid]) c.push("rv");
      return c.join(" ");
    };
    const bc = {};
    ord.forEach(function (m) { bc[m.id] = cls(m.id); });
    let list = "";
    (f.groups || []).forEach(function (g) {
      const ms = ord.filter(function (m) { return m.g === g; });
      if (!ms.length) return;
      list += '<div class="lbg"><h3>' + esc(g) + "</h3><ul>" + ms.map(function (m) {
        return '<li><button type="button" class="lbli' + (bc[m.id] ? " " + bc[m.id] : "") + '" data-act="lbsel" data-m="' + esc(m.id) + '">' +
          '<span class="no">' + noOf(f, m) + '</span><span class="tx">' + esc(m.a) + "</span>" + "</button>" + starBtn(m.key) + "</li>";
      }).join("") + "</ul></div>";
    });
    const org = f.marks.filter(function (m) { return m.org; })[0];
    const L = FV.list, li = L ? L.indexOf(f.id) : -1;
    const navs = L && L.length > 1 ? '<div class="lbnav"><button class="btn" data-act="lbfv" data-v="' + (li - 1) + '"' + (li > 0 ? "" : " disabled") + ">이전 그림</button>" +
      '<span class="lbfvn">' + (li + 1) + " / " + L.length + "</span>" +
      '<button class="btn" data-act="lbfv" data-v="' + (li + 1) + '"' + (li + 1 < L.length ? "" : " disabled") + ">다음 그림</button></div>" : "";
    const h = '<div class="crumb"><span>' + esc(subj.name) + "</span><span>" + esc(unitTitle(sid, f.unit)) + "</span><span>" +
        (f.kind === "photo" ? "카데바 사진" : f.kind === "slide" ? "표본 사진" : "교과서 그림") + "</span>" + (ord.length ? "<span>빈칸 " + ord.length + "개</span>" : "") + "</div>" +
      '<h1 class="ov-t">' + esc(f.title) + "</h1>" +
      (org ? '<p class="lborg' + (FV.cover && !FV.rv._org ? " cv" : "") + '" id="lbOrg">표본 <button type="button" class="lnk" data-act="lbsel" data-m="_org">' + esc(org.a) + "</button>" + starBtn(org.key) + "</p>" : "") +
      '<div class="lbtools"><label class="ck"><input type="checkbox" id="lbCover"' + (FV.cover ? " checked" : "") + ">이름 가리기</label>" + zoomHTML() + "<span></span>" +
        (ord.length ? '<button class="btn sm" data-act="lbprint" data-id="' + esc(f.id) + '">인쇄</button>' : "") +
        (f.kind !== "photo" ? '<button class="btn sm" data-act="lbstart" data-id="' + esc(qid(sid, f.id, "ind")) + '">이 그림 indication</button>' : "") + "</div>" +
      '<div class="lbgrid lbview' + (FV.cover ? " cover" : "") + (ord.length ? "" : " one") + '"><div>' + figHTML(f, { show: "name", cls: bc }) + "</div>" + (ord.length ? '<div class="lblist">' + list + "</div>" : "") + "</div>" +
      navs +
      '<div class="ov-acts">' + (FV.back ? '<button class="btn" data-act="lbback">돌아가기</button>' : '<button class="btn" data-act="home">목록으로</button>') + "</div>";
    A().setHTML(h);
    wide();
    const cv = document.getElementById("lbCover");
    cv.onchange = function () {
      FV.cover = cv.checked;
      FV.rv = {};
      document.querySelector(".lbview").classList.toggle("cover", FV.cover);
      const og = document.getElementById("lbOrg");
      if (og) og.classList.toggle("cv", FV.cover);
      Array.prototype.forEach.call(document.querySelectorAll(".lbview .rv"), function (x) { x.classList.remove("rv"); });
    };
    if (FV.sel) { centerBox(boxEl(FV.sel)); listTo(FV.sel); }
    window.scrollTo({ top: 0 });
  }
  function fvGo(i) {
    if (!FV || !FV.list || i < 0 || i >= FV.list.length) return;
    figView(FV.list[i], { list: FV.list, scope: FV.scope, back: FV.back, cover: FV.cover });
  }
  function listTo(mid) {
    const lst = document.querySelector(".lblist"), li = lst && lst.querySelector('.lbli[data-m="' + mid + '"]');
    if (!li || lst.scrollHeight <= lst.clientHeight + 2) return;
    lst.scrollTop = li.offsetTop - lst.clientHeight / 2;
  }
  function selMark(mid, from) {
    if (!FV || !document.querySelector(".lbview")) return;
    if (FV.cover) FV.rv[mid] = FV.sel === mid ? !FV.rv[mid] : true;
    FV.sel = mid;
    if (mid === "_org") { const og = document.getElementById("lbOrg"); if (og) og.classList.toggle("cv", FV.cover && !FV.rv._org); return; }
    Array.prototype.forEach.call(document.querySelectorAll(".lbview [data-m]"), function (el) {
      const m = el.getAttribute("data-m");
      el.classList.toggle("sel", m === mid);
      el.classList.toggle("rv", !!FV.rv[m]);
    });
    if (from === "list") centerBox(boxEl(mid)); else listTo(mid);
  }
  function openFig(b) {
    const id = b.getAttribute("data-id"), from = b.getAttribute("data-from");
    index();
    if (from === "run" && run && run.mode === "ind") {
      readInputs();
      persist(true);
      const f = FIG[id], res = {}, r0 = run;
      f.marks.forEach(function (m) { const a = run.answers[m.key]; if (a !== undefined) res[m.id] = a === "ok"; });
      return figView(id, { res: res, back: function () { run = r0; drawInd(); } });
    }
    if (from === "res" && RES) {
      const att = RES, res = {};
      att.items.forEach(function (it) { const r = mk(it.key); if (r && r.f.id === id) res[r.m.id] = !!it.correct; });
      return figView(id, { res: res, sel: b.getAttribute("data-m") || null, back: function () { result(att); } });
    }
    const f = FIG[id];
    figView(id, { list: f ? figsOf(f.sid, f.unit).map(function (x) { return x.id; }) : null });
  }
  function back() {
    if (FV && FV.back) { const f = FV.back; FV = null; return f(); }
    A().renderHome();
  }

  function printFig(figId) {
    index();
    const f = FIG[figId];
    if (!f) return;
    const w = window.open("", "_blank");
    if (!w) { alert("팝업이 막혀 인쇄 창을 열지 못했습니다."); return; }
    const ord = numbered(f);
    A().imgURL(f.img).then(function (u) {
      const srcU = /^(blob:|data:|https?:)/.test(u) ? u : new URL(u, location.href).href;
      const boxes = ord.map(function (m, i) { return '<div class="b" style="' + boxStyle(m) + '"><span>' + (i + 1) + "</span></div>"; }).join("");
      const c = f.credit || {};
      const html = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>' + esc(f.title) + "</title><style>" +
        "body{font-family:'Malgun Gothic','Apple SD Gothic Neo',Arial,sans-serif;margin:14mm;color:#000}h1{font-size:15pt;margin:0 0 8px}h2{font-size:13pt;margin:0 0 8px}" +
        ".fig{position:relative;width:100%;-webkit-print-color-adjust:exact;print-color-adjust:exact}.fig img{display:block;width:100%}" +
        ".b{position:absolute;border:1px solid #444;background:#fff;display:flex;align-items:center}.b span{font:700 9pt Arial,sans-serif;padding:0 3px}" +
        "ol{columns:2;column-gap:24px;margin:12px 0 0;padding-left:24px;font-size:10.5pt}ol.w li{height:24px;border-bottom:1px solid #999;margin-bottom:6px;break-inside:avoid}" +
        "ol.k li{margin-bottom:3px;break-inside:avoid}.key{break-before:page}.cr{font-size:8pt;color:#555;margin-top:10px}" +
        "</style></head><body><h1>" + esc(qTitle(f)) + '</h1><div class="fig"><img src="' + esc(srcU) + '" alt="">' + boxes + "</div>" +
        '<ol class="w">' + ord.map(function () { return "<li></li>"; }).join("") + "</ol>" +
        '<div class="key"><h2>' + esc(f.title) + ' 정답</h2><ol class="k">' + ord.map(function (m) { return "<li>" + esc(m.a) + "</li>"; }).join("") + "</ol></div>" +
        '<p class="cr">' + esc(c.by || "") + (c.lic ? ", " + esc(c.lic) : "") + ", 라벨 지움" + (c.url ? " " + esc(c.url) : "") + "</p>" +
        "<script>var im=document.querySelector('img');function go(){setTimeout(function(){window.print();},250);}if(im.complete)go();else im.onload=go;<\/script></body></html>";
      w.document.open();
      w.document.write(html);
      w.document.close();
    }, function () { w.close(); alert("그림을 불러오지 못했습니다."); });
  }

  function click(act, b) {
    const id = b.getAttribute("data-id");
    if (act === "lbbox" && dragged) { dragged = false; return; }
    if (act === "lbstart") return start(id);
    if (act === "lbnew") { if (OVX) return start(OVX.id); return; }
    if (act === "lbrun") { if (OVX) start(OVX.id, { kind: b.getAttribute("data-k"), keys: b.getAttribute("data-k") === "star" ? OVX.star : OVX.wrong }); return; }
    if (act === "lbopt") {
      const o = opts(), v = b.getAttribute("data-v");
      o[b.getAttribute("data-k")] = v === "all" ? "all" : +v;
      A().saveSettings();
      return OV ? overview(OV) : null;
    }
    if (act === "lbfig") return openFig(b);
    if (act === "lbfv") return fvGo(+b.getAttribute("data-v"));
    if (act === "lbsel") return run && run.mode === "learn" && document.querySelector(".lblearn") ? learnSel(b.getAttribute("data-m"), "list") : selMark(b.getAttribute("data-m"), "list");
    if (act === "lbbox") {
      const mid = b.getAttribute("data-m");
      if (run && run.mode === "loc" && document.querySelector(".lbloc")) return locPick(mid);
      if (run && run.mode === "learn" && document.querySelector(".lblearn")) return learnBox(mid);
      if (run && run.mode === "ind" && document.querySelector(".lbind")) {
        const inp = document.querySelector('.lbins li[data-m="' + mid + '"] input');
        if (inp) inp.focus(); else hiBox(mid);
        return;
      }
      return selMark(mid, "fig");
    }
    if (act === "lbzoom") return stepZoom(+b.getAttribute("data-v"));
    if (act === "lbph") return learnPh(b.getAttribute("data-v"));
    if (act === "lbrv") return learnReveal();
    if (act === "lbknow") return learnKnow(b.getAttribute("data-v") === "1");
    if (act === "lbcur") return learnCurSet(b.getAttribute("data-k"));
    if (act === "lbfrom") return learnFrom(id);
    if (act === "lbgr1") return gradeOne(b.getAttribute("data-k"));
    if (act === "lbgrade") return gradeFig();
    if (act === "lbgo") return goFig(+b.getAttribute("data-v"));
    if (act === "lbfinish") return finishAsk();
    if (act === "lbnext") return run && run.mode === "dd" ? ddNext() : locNext();
    if (act === "lbskip") return locPick("");
    if (act === "lbleave") return leave();
    if (act === "lbback") return back();
    if (act === "lbredo") return redo();
    if (act === "lbprint") return printFig(id);
  }
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" || !run) return;
    if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) return;
    if (run.mode === "loc" && document.querySelector(".lbloc.done")) { e.preventDefault(); locNext(); }
  });
  document.addEventListener("keydown", function (e) {
    if (!run || run.mode !== "learn" || !document.querySelector(".lblearn") || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if ((run.ph[learnFig().id] || "see") !== "test" || !run.cur) return;
    if (e.key === " " && !run.rv) { e.preventDefault(); learnReveal(); }
    else if (run.rv && (e.key === "1" || e.key === "2")) { e.preventDefault(); learnKnow(e.key === "1"); }
  });

  window.QuizLabel = {
    has: has, homeHTML: homeHTML, overview: overview, result: result, click: click, title: title,
    qOf: qOf, stemFig: stemFig, match: match, src: src, repair: repair, resume: resume, pause: pause,
    figure: function (id) { index(); if (FV && FV.f.id === id) return drawFig(); const f = FIG[id]; if (!f) return A().renderHome(); figView(id, { list: figsOf(f.sid, f.unit).map(function (x) { return x.id; }) }); }
  };
})();
