(function () {
  "use strict";
  const A = () => window.QuizApp;
  const CIRC = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
  const PICKLAB = ["가.", "나.", "다.", "라.", "마.", "바.", "사.", "아.", "자.", "차."];
  const lab = (q, i) => (q && q.t === "pick" ? PICKLAB[i] : CIRC[i]);
  const FONT = "맑은 고딕", CSS_FONT = '"Malgun Gothic","맑은 고딕"';
  const FONT_K = (2229 - 495) / 2048 / 2;
  const baseShift = (sz, L) => Math.round((0.8 * L - (L / 2 + FONT_K * sz)) * 100) / 100;
  const BLUE = "1F4E79", RED = "C00000", GRAY = "595959", GREEN = "1B6E2F";

  const TW = (tw) => tw / 20;
  const PAGE_W = TW(11906), PAGE_H = TW(16838);
  const M_TOP = TW(794), M_SIDE = TW(850), M_FOOT = TW(397);
  const BODY_W = TW(10205), BODY_H = TW(16838 - 794 * 2);
  const COL_L = TW(5102), COL_R = TW(5103), COL_PAD = TW(226), COL_PAD_R = TW(227);
  const COL_W = TW(5102 - 226);
  const SLACK = 6;
  const RESERVE = 21;
  const P1_TOP = 8;
  const LN = { 17: 36.8, 12: 26, 11: 23.8, 10: 21.6, 9.5: 20.5, 9: 19.5, 8.5: 18.4, 8: 17.3 };
  const ln = (sz) => LN[sz] || Math.round(sz * 21.63) / 10;
  const tw = (pt) => Math.round(pt * 20);
  const NARROW = 0;

  const CODE_CH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  function newCode() { let s = ""; for (let i = 0; i < 4; i++) s += CODE_CH[Math.floor(Math.random() * CODE_CH.length)]; return s; }
  function seedOf(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
  function rng(seed) {
    let a = seed >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  function prepareItems(refs, rnd) {
    return refs.map(function (ref, k) { return Object.assign(prepOne(ref, k, rnd), { i: ref.i, q0: ref.qz.questions[ref.i] }); });
  }
  function prepOne(ref, k, rnd) {
    const X = A(), S = X.settings();
    {
      const qz = ref.qz, i = ref.i, q0 = qz.questions[i];
      let q = q0, order;
      if (X.isComboQ(q0)) {
        const v = S.shuffleOpts && q0.sx ? X.makeVariant(q0, rnd) : null;
        if (v) q = Object.assign({}, q0, v);
        order = X.range(q.o.length);
      } else if (q0.t === "pick" || q0.t === "self" || q0.keep) {
        order = X.range(q0.o.length);
      } else {
        if (S.shuffleOpts && q0.xo) q = X.applyVariant(q0, X.makeVariant(q0, rnd));
        order = S.shuffleOpts ? X.shuffle(X.range(q.o.length), rnd) : X.fixedOrder(qz.id + "#" + i, q0.o.length);
      }
      if (q0.t === "pick") return { n: k + 1, lab: String(k + 1), qz: qz, q: q, order: order, ans: -1, ansSet: q.a, ansText: q.a.map((x) => PICKLAB[x].charAt(0)).join(",") };
      if (q0.t === "self") return { n: k + 1, lab: String(k + 1), qz: qz, q: q, order: order, ans: -1, ansSet: [], ansText: "서술" };
      if (q0.t === "multi") return { n: k + 1, lab: String(k + 1), qz: qz, q: q, order: order, ans: -1, ansSet: q.a, ansText: q.a.map((x) => order.indexOf(x)).sort((a, b) => a - b).map((d) => CIRC[d]).join("") };
      const ans = order.indexOf(q.a);
      return { n: k + 1, lab: String(k + 1), qz: qz, q: q, order: order, ans: ans, ansText: CIRC[ans] };
    }
  }
  function examItems(qz) {
    return (qz.off ? A().liveIdx(qz) : qz.questions.map((_, i) => i)).map(function (i, k) {
      const q = qz.questions[i];
      const a = q.a || [];
      return { n: k + 1, lab: String(qz.kj ? k + 1 : q.label || q.n).replace(/\s+/g, " "), qz: qz, i: i, q: q, exam: 1, order: (q.o || []).map((_, i) => i),
        ansSet: a, ansText: q.t === "self" || !a.length ? "서술" : q.t === "pick" ? a.map((i) => PICKLAB[i].charAt(0)).join(",") : a.map((i) => CIRC[i]).join("") };
    });
  }

  const SETS = {};
  function docMeta(quizId, sq) {
    const X = A();
    if (quizId.indexOf("REV:") === 0) {
      const set = SETS[quizId];
      if (!set) return null;
      const sid = set.sid || quizId.split(":")[1], s = X.subject(sid) || { name: sid };
      const head = set.title || "복습 세트";
      return { type: "review", paper: "REV", id: quizId, sid: sid, subject: s.name, grade: s.grade, term: s.term, shuffle: true,
        head: head, round: "", name: s.name + " " + head, keys: set.keys.slice() };
    }
    if (quizId.indexOf("MIX:") === 0) {
      const sid = quizId.split(":")[1], s = X.subject(sid) || { name: sid };
      const head = X.quizMeta ? X.quizMeta(quizId).title.replace("과목 전체", "전체 범위") : "전체 범위 랜덤 20문제";
      return { type: "mix", paper: "MIX", id: quizId, sid: sid, subject: s.name, grade: s.grade, term: s.term, shuffle: true,
        head: head, round: "", name: s.name + " " + head };
    }
    const qz = X.quiz(quizId);
    if (!qz) return null;
    if (X.isExam(qz)) {
      return { type: "exam", paper: qz.base || quizId, kj: !!qz.kj, id: quizId, qz: qz, subject: qz.subject, grade: qz.grade, term: qz.term, shuffle: !!(qz.kj && sq),
        head: qz.title, round: "", name: qz.subject + " " + qz.title, note: qz.note };
    }
    const t = titleParts(qz);
    return { type: "lecture", id: quizId, qz: qz, subject: qz.subject, grade: qz.grade, term: qz.term, shuffle: true,
      head: qz.week + " " + t.base + (qz.prof ? " (" + qz.prof + ")" : ""), round: t.round,
      keyHead: qz.week + " " + qz.title, name: qz.subject + " " + qz.week + (t.round ? " " + t.round : "") };
  }
  function docItems(m, code) {
    const out = docItems0(m, code), any = m.type === "review" || m.type === "mix";
    let n = 1;
    out.forEach(function (it) {
      if (!it.key) it.key = it.qz.id + "#" + it.i;
      if (it.q.figs && it.q.figs.length && (it.q.caps || any || it.qz.kj)) { it.q = A().figQ(it.q, n); n += A().figCount(it.q); }
    });
    return out;
  }
  function docItems0(m, code) {
    const X = A();
    if (m.type === "exam") {
      const its = examItems(m.qz);
      if (!m.shuffle) return its;
      const out = X.shuffle(its, rng(seedOf(code + "|" + m.paper)));
      out.forEach((it, k) => { it.n = k + 1; it.lab = String(k + 1); });
      return out;
    }
    if (m.type === "mix") {
      const refs = [];
      (X.mixQuizzes ? X.mixQuizzes(m.id) : X.lectureQuizzes(m.sid)).forEach((qz) => X.liveIdx(qz).forEach((i) => refs.push({ qz: qz, i: i })));
      const rnd = rng(seedOf(code + "|" + m.id));
      return prepareItems(X.shuffle(refs, rnd).slice(0, 20), rnd);
    }
    if (m.type === "review") {
      const rnd = rng(seedOf(code + "|" + m.id + "|" + m.keys.join(",")));
      const out = [];
      m.keys.forEach(function (key) {
        const r = X.qByKey(key);
        if (!r) return;
        const it = X.isExam(r.quiz) ? examItems({ questions: [r.q] })[0] : prepareItems([{ qz: r.quiz, i: r.idx }], rnd)[0];
        it.qz = r.quiz;
        it.i = r.idx; it.q0 = r.q; it.key = key;
        out.push(it);
      });
      out.forEach((it, k) => { it.n = k + 1; it.lab = String(k + 1); });
      return out;
    }
    return prepareItems(X.liveIdx(m.qz).map((i) => ({ qz: m.qz, i: i })), rng(seedOf(code + "|" + m.id)));
  }

  const kw = (s) => String(s).replace(/주차/g, "주 차");
  function runs(text, st) {
    st = st || {};
    const out = [];
    kw(text == null ? "" : text).replace(/사진 \d+-\d+(?:, \d+-\d+)*/g, (m) => m.replace(/-/g, "\u2011")).split("**").forEach(function (part, k) {
      if (!part) return;
      const b = st.b || k % 2 === 1;
      const re = /\^([−\-]?[0-9A-Za-zΔ]+)/g;
      let last = 0, m;
      while ((m = re.exec(part))) {
        if (m.index > last) out.push(Object.assign({}, st, { t: part.slice(last, m.index), b: b }));
        out.push(Object.assign({}, st, { t: m[1], b: b, sup: 1 }));
        last = re.lastIndex;
      }
      if (last < part.length) out.push(Object.assign({}, st, { t: part.slice(last), b: b }));
    });
    return out;
  }
  const NBH = "‑";
  const SUPCH = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁺": "+", "⁻": NBH, "ⁿ": "n", "ˢ": "s", "ᶜ": "c" };
  const REPL = { "−": NBH, "≈": "≒" };
  function fixChars(list) {
    const out = [];
    list.forEach(function (r) {
      if (r.t === "\t") { out.push(r); return; }
      let buf = "", sup = null;
      const push = function () { if (buf) out.push(Object.assign({}, r, { t: buf }, sup ? { sup: 1 } : {})); buf = ""; };
      const chars = Array.from(String(r.t));
      chars.forEach(function (ch, i) {
        const isSup = !r.sup && SUPCH[ch] !== undefined;
        if (isSup !== !!sup) { push(); sup = isSup; }
        let c = isSup ? SUPCH[ch] : (REPL[ch] || ch);
        if (c === NBH && (i === chars.length - 1 || /\s/.test(chars[i + 1]))) c = "-";
        buf += c;
      });
      push();
    });
    return out;
  }
  const R = (t, st) => Object.assign({ t: typeof t === "string" ? kw(t) : t }, st || {});
  const TAB = { t: "\t" };

  function P(o, rs) {
    const sz = o.sz || 9.5;
    return Object.assign({ k: "p", sz: sz, ln: o.ln || ln(sz), bf: 0, af: 0, il: 0, hg: 0, jc: "left", tabs: [], rule: "exact" }, o, { runs: fixChars(rs || []) });
  }
  function SP(h) { return P({ sz: 1, ln: Math.max(1, h) }, []); }

  function labelHang(bs, sz, st, base) {
    const w = Math.max.apply(null, [0].concat(bs.filter((b) => b.lab).map((b) => textWidth([R(b.lab, st)], sz))));
    return Math.max(base, Math.ceil((w + 3) * 20) / 20);
  }
  const BOGI_LINE = /^(?:[ㄱ-ㅎ]|[가나다라마바사아자차카타파하]|[A-Ha-h]|IV|V|I{1,3})[.)]\s|^\([가나다라마바사아자차카타파하]\)\s/;
  function bogiLine(l) {
    const m = String(l).match(/^((?:[ㄱ-ㅎ]|[가나다라마바사아자차카타파하]|IV|V|I{1,3}|[A-Ha-h])[.)]|\([가-하]\))\s*(.*)$/);
    return m ? { lab: m[1], text: m[2] } : { lab: "", text: l };
  }

  function srcLabel(quiz, p) {
    const X = A();
    let id = quiz.id, page = p;
    if (typeof p === "string" && p.indexOf(":") > 0) {
      const sp = p.split(":");
      id = sp[0].indexOf("-") > 0 ? sp[0] : quiz.subjectId + "-" + sp[0];
      page = +sp[1];
    }
    const qz = X.quiz(id) || X.doc(id);
    const sid = id.split("-")[0];
    const other = sid !== quiz.subjectId ? ((X.subject(sid) || { name: sid }).name + " ") : "";
    const name = qz ? (qz.label || qz.week) : id.slice(sid.length + 1);
    return other + name + " 강의 " + page + "쪽";
  }

  function gradeText(qz) {
    const m = String(qz.grade || "").match(/^(의예|의학)(\d)$/);
    return (m ? m[1] + "과 " + m[2] + "학년" : (qz.grade || "")) + (qz.term ? " " + qz.term : "");
  }
  function titleParts(qz) {
    const m = String(qz.title).match(/^(.*?)\s*(\d+회)$/);
    return { base: m ? m[1] : qz.title, round: m ? m[2] : "" };
  }
  function today() {
    const d = new Date();
    return d.getFullYear() + ". " + (d.getMonth() + 1) + ". " + d.getDate() + ".";
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
  function hRun(r, psz) {
    let st = "";
    if (r.bx) st += "box-shadow:inset 0 0 0 0.6pt #" + r.bx + ";";
    if (r.b) st += "font-weight:700;";
    if (r.i) st += "font-style:italic;";
    if (r.c) st += "color:#" + r.c + ";";
    if (r.sz && r.sz !== psz) st += "font-size:" + r.sz + "pt;line-height:1;";
    const t = esc(r.t).replace(/‑/g, "-").replace(/\n/g, "<br>");
    return r.sup ? '<sup style="' + st + '">' + t + "</sup>" : (st ? '<span style="' + st + '">' + t + "</span>" : t);
  }
  const NOSTART = "!%),.:;?]}°’”‰′″℃、。〉》」』】〕！％），．：；？］｝";
  function hRuns(rs, psz) {
    const pcs = [];
    rs.forEach(function (r) {
      String(r.t).split(/( +|\n)/).forEach(function (t) {
        if (t) pcs.push({ r: r, t: t, k: t === "\n" ? "nl" : /^ +$/.test(t) ? "sp" : "w" });
      });
    });
    let out = "", word = "", wlen = 0;
    const flush = function () {
      if (word) out += wlen > 40 ? word : '<span class="qp-w">' + word + "</span>";
      word = ""; wlen = 0;
    };
    pcs.forEach(function (pc, i) {
      const r = pc.r, t = pc.t;
      if (pc.k === "nl") { flush(); out += "<br>"; return; }
      if (pc.k === "sp") {
        const nx = pcs[i + 1];
        const sp = hRun(Object.assign({}, r, { t: t, sup: 0 }), psz);
        if (word && nx && nx.k === "w" && NOSTART.indexOf(nx.t.charAt(0)) >= 0) { word += sp; wlen += t.length; return; }
        flush(); out += sp; return;
      }
      const segs = r.sup ? [t] : t.split(/(?<=[-–—→])/);
      segs.forEach(function (seg, j) {
        word += hRun(Object.assign({}, r, { t: seg }), psz); wlen += seg.length;
        if (j < segs.length - 1) flush();
      });
    });
    flush();
    return out;
  }
  function hPara(p) {
    const segs = [[]];
    p.runs.forEach(function (r) {
      if (r.t === "\t") { segs.push([]); return; }
      const parts = r.t.split("\t");
      parts.forEach(function (t, i) { if (i) segs.push([]); if (t) segs[segs.length - 1].push(Object.assign({}, r, { t: t })); });
    });
    const stops = (p.hg ? [p.il] : []).concat(p.tabs);
    let cur = p.il - p.hg, body = "";
    segs.forEach(function (seg, i) {
      const html = hRuns(seg, p.sz);
      if (i < segs.length - 1) {
        const stop = stops[i] != null ? stops[i] : (Math.floor((cur + textWidth(seg, p.sz)) / 36 + 1e-6) + 1) * 36;
        const w = Math.max(0, stop - cur);
        body += '<span class="qp-tb" style="width:' + w.toFixed(2) + 'pt">' + html + "</span>";
        cur = stop;
      } else body += html;
    });
    let inner = "font-size:" + p.sz + "pt;line-height:" + p.ln + "pt;padding-right:" + NARROW + "pt;";
    if (p.il || p.hg) inner += "padding-left:" + p.il + "pt;text-indent:" + (-p.hg) + "pt;";
    if (p.jc === "center") inner += "text-align:center;";
    if (p.bdr) inner += "border-bottom:" + p.bdr.sz + "pt solid #" + p.bdr.c + ";padding-bottom:" + p.bdr.sp + "pt;";
    if (!body) body = "&#8203;";
    else body = '<span class="qp-t" style="top:' + baseShift(p.sz, p.ln) + 'pt">' + body + "</span>";
    const pad = (p.bf || p.af) ? ' style="margin:' + p.bf + "pt 0 " + p.af + 'pt 0"' : "";
    return '<div class="qp-p"' + pad + '><div style="' + inner + '">' + body + "</div></div>";
  }
  function boxItems(b) { return (b.mt ? [SP(b.mt)] : []).concat(b.items, b.mb ? [SP(b.mb)] : []); }
  function hBox(b) {
    let st = "width:" + b.w + "pt;padding:0 " + b.mr + "pt 0 " + b.ml + "pt;";
    if (b.fill) st += "background:#" + b.fill + ";";
    if (b.bdr) st += "box-shadow:inset 0 0 0 " + b.bdr.sz + "pt #" + b.bdr.c + ";";
    return '<div class="qp-box" style="' + st + '">' + boxItems(b).map(hItem).join("") + "</div>";
  }
  function hGrid(g) {
    const W = g.cols.reduce((s, x) => s + x, 0);
    let h = '<div class="qp-grid" style="width:' + W + "pt;border-top:" + g.bdr.sz + "pt solid #" + g.bdr.c + ";border-left:" + g.bdr.sz + "pt solid #" + g.bdr.c + '">';
    g.rows.forEach(function (row) {
      h += '<div class="qp-gr" style="height:' + row.h + 'pt">';
      row.cells.forEach(function (c, i) {
        h += '<div class="qp-gc" style="width:' + g.cols[i] + "pt;border-right:" + g.bdr.sz + "pt solid #" + g.bdr.c + ";border-bottom:" + g.bdr.sz + "pt solid #" + g.bdr.c + ";" +
          (c.fill ? "background:#" + c.fill + ";" : "") + '">' + c.items.map(hItem).join("") + "</div>";
      });
      h += "</div>";
    });
    return h + "</div>";
  }
  function hImg(m) {
    return '<div class="qp-p" style="margin:' + m.bf + "pt 0 " + m.af + 'pt 0"><div style="height:' + m.ln + "pt;padding-left:" + m.il + 'pt;position:relative">' +
      '<img class="qp-img" src="' + esc(m.url) + '" style="width:' + m.w + "pt;height:" + m.h + "pt;top:" + (m.ln - m.h).toFixed(2) + "pt;left:" + m.il + 'pt" alt=""></div></div>';
  }
  function hItem(it) {
    return it.k === "p" ? hPara(it) : it.k === "box" ? hBox(it) : it.k === "grid" ? hGrid(it) : it.k === "img" ? hImg(it) : "";
  }

  let meas = null;
  function measurer() {
    if (!meas) {
      meas = document.createElement("div");
      meas.className = "qp-font qp-meas";
      document.body.appendChild(meas);
    }
    return meas;
  }
  function measureUnits(units, width) {
    const m = measurer();
    m.style.width = width + "pt";
    m.innerHTML = units.map((u) => '<div class="qp-u">' + u.map(hItem).join("") + "</div>").join("");
    const els = m.children, out = [];
    for (let i = 0; i < els.length; i++) out.push(els[i].getBoundingClientRect().height * 0.75);
    m.innerHTML = "";
    return out;
  }
  function textWidth(runsList, sz) {
    const m = measurer();
    const w0 = m.style.width, h0 = m.innerHTML;
    m.style.width = "2000pt";
    m.innerHTML = '<span style="font-size:' + sz + 'pt;white-space:pre">' + runsList.map((r) => hRun(r, sz)).join("") + "</span>";
    const w = m.firstChild.getBoundingClientRect().width * 0.75;
    m.innerHTML = h0;
    m.style.width = w0;
    return w;
  }
  async function fontsReady(text) {
    if (!document.fonts || !document.fonts.load) return;
    const sample = text.slice(0, 20000) || "가";
    try {
      await Promise.all([
        document.fonts.load("400 10pt " + CSS_FONT, sample),
        document.fonts.load("700 10pt " + CSS_FONT, sample),
        document.fonts.load("italic 400 10pt " + CSS_FONT, sample)
      ]);
      await document.fonts.ready;
    } catch (e) {  }
  }

  const imgInfo = {};
  function loadImg(src) {
    if (!imgInfo[src]) {
      imgInfo[src] = A().imgURL(src).then(function (url) {
        return new Promise(function (res) {
          const im = new Image();
          im.onload = function () { res({ url: url, w: im.naturalWidth, h: im.naturalHeight }); };
          im.onerror = function () { res(null); };
          im.src = url;
        });
      }, function () { return null; });
    }
    return imgInfo[src];
  }

  function examTitle(m) {
    const items = [
      P({ sz: 10, jc: "center" }, [R(gradeText(m) ? "고려대학교 의과대학 " + gradeText(m) : "고려대학교 의과대학")]),
      P({ sz: 17, jc: "center" }, [R(m.subject, { b: 1 })]),
      P({ sz: 12, jc: "center" }, [R(m.head, { b: 1 })])
    ];
    if (m.round) items.push(P({ sz: 12, jc: "center" }, [R("- " + m.round + " -", { b: 1 })]));
    return items;
  }

  function bogiBox(lines, w) {
    const bs = lines.map(bogiLine), hg = labelHang(bs, 9, { b: 1 }, 14.15);
    return { k: "box", w: w, bdr: { sz: 0.5, c: "808080" }, mt: 0, mb: 0, ml: 5.4, mr: 5.4,
      items: bs.map((b) => b.lab ? P({ sz: 9, il: hg, hg: hg }, [R(b.lab, { b: 1 }), TAB].concat(runs(b.text))) : P({ sz: 9 }, runs(b.text))) };
  }
  function optionParas(it, bf0) {
    const q = it.q, X = A(), out = [];
    const opts = it.order.map((o, di) => [R(lab(q, di) + " ")].concat(runs(q.o[o])));
    const slot = [TW(1672) - TW(142), TW(3203) - TW(1672), COL_W - TW(3203)];
    const three = q.t !== "pick" && (X.isComboQ(q) || opts.every((rs) => textWidth(rs, 9.5) <= Math.min.apply(null, slot) - 4));
    if (three && opts.length <= 6) {
      for (let r = 0; r < opts.length; r += 3) {
        let rs = [];
        opts.slice(r, r + 3).forEach(function (o, k) { if (k) rs.push(TAB); rs = rs.concat(o); });
        out.push(P({ sz: 9.5, il: TW(142), tabs: [TW(1672), TW(3203)], bf: r === 0 ? bf0 : 0 }, rs));
      }
    } else {
      it.order.forEach(function (o, di) {
        out.push(P({ sz: 9.5, il: TW(425), hg: TW(283), bf: di === 0 ? bf0 : 0 }, [R(lab(q, di)), TAB].concat(runs(q.o[o]))));
      });
    }
    return out;
  }
  function numHang(lab) { return Math.max(15.6, Math.ceil((textWidth([R(lab + ".", { b: 1 })], 9.5) + 3) * 20) / 20); }

  function examQuestion(it, figs) {
    const q = it.q, q0 = it.q0 || q;
    const lines = String(q.q).replace(TAG, "").split("\n");
    const stem = lines[0], rest = lines.slice(1);
    let mk = -1;
    rest.forEach((l, i) => { const t = l.trim(); if (mk < 0 && (t === "[그림]" || t === "[표]")) mk = i; });
    const pre = (mk < 0 ? rest : rest.slice(0, mk)).filter((l) => l.trim()), post = mk < 0 ? [] : rest.slice(mk + 1).filter((l) => l.trim());
    const hg = numHang(it.lab), out = srcPara(paperSegs(it), !!q0.alt, hg);
    figs = figs || [];
    out.push(P({ sz: 9.5, il: hg, hg: hg, af: pre.length || post.length ? 0 : 12 }, [R(it.lab + ".", { b: 1 }), TAB].concat(runs(stem))));
    if (pre.length) out.push(bogiBox(pre, COL_W));
    figs.forEach((f) => out.push(f));
    if (post.length) out.push(bogiBox(post, COL_W));
    return out.concat(optionParas(it, pre.length || post.length ? 3 : 0));
  }

  function examStemParts(q) {
    const parts = [];
    let para = [], box = null;
    const flush = function () { if (para.length) { parts.push({ k: "p", t: para.join("\n") }); para = []; } };
    String(q.q).split("\n").forEach(function (l) {
      const t = l.trim();
      if (t && BOGI_LINE.test(t)) { flush(); if (!box) { box = { k: "bogi", lines: [] }; parts.push(box); } box.lines.push(t); return; }
      box = null;
      if (!t) { flush(); return; }
      if (t.indexOf("[공통 지문]") === 0) { flush(); parts.push({ k: "shared", t: t.replace("[공통 지문]", "").trim() }); return; }
      if (t.charAt(0) === "|") { flush(); parts.push({ k: "bogi", lines: t.replace(/^\|\s*|\s*\|$/g, "").split(" / ") }); return; }
      if (t === "[그림]" || t === "[표]") { flush(); if (!parts.some((p) => p.k === "fig")) parts.push({ k: "fig" }); return; }
      para.push(t);
    });
    flush();
    return parts;
  }
  function pushBlock(out, b) {
    const last = out[out.length - 1];
    if (last && (last.k === "box" || last.k === "grid") && (b.k === "box" || b.k === "grid")) out.push(SP(3));
    out.push(b);
  }
  async function figItems(q, maxW, il) {
    const out = [];
    let k = 1;
    if (q.caps) {
      let sum = 0;
      for (const src of q.figs) { const im = await loadImg(src); if (im) sum += Math.min(maxW, im.w * 0.36) * im.h / im.w; }
      const os = (q.o || []).map((x) => String(x).length), ol = Math.max.apply(null, os.concat(0)) < 12 ? 2 : os.reduce((a, x) => a + Math.ceil(x / 26), 0);
      const room = 610 - 20 * (Math.ceil(String(q.q).length / 25) + ol) - 17 * q.figs.length - (q.pre ? 45 : 0);
      k = Math.min(1, Math.max(180, Math.min(420, room)) / sum);
    }
    for (const src of q.figs || []) {
      const im = await loadImg(src);
      if (!im) continue;
      const w = Math.round(Math.min(maxW, im.w * 0.36) * k * 20) / 20, h = Math.round(w * im.h / im.w * 20) / 20;
      out.push({ k: "img", src: src, url: im.url, w: w, h: h, ln: Math.ceil(h + 4), il: il, bf: 2, af: 2 });
      if (q.caps) {
        const rs = [R(q.caps[q.figs.indexOf(src)], { b: 1 })];
        out.push(P({ sz: 8, ln: 13, il: Math.round((il + Math.max(0, (w - textWidth(rs, 8)) / 2)) * 20) / 20, af: 3 }, rs));
      }
    }
    return out;
  }
  const TAG = /^〔[^〕]*〕\s*/;
  const altBadge = (sz) => R("\u00a0Claude\u00a0보완\u00a0", { c: BLUE, bx: BLUE, sz: sz });
  function srcRuns(segs, alt, sz) {
    const out = [], st = (o) => Object.assign({ c: GRAY }, sz ? { sz: sz } : {}, o || {});
    (segs || []).forEach(function (x, k) {
      if (!k) out.push(R("출처", st({ b: 1 })), R("  ", st()));
      else out.push(R(" = ", st()));
      out.push(R(x.label + (x.plain ? "" : ", " + (x.pf ? x.pf + " 교수님" + (x.est ? "(추정)" : "") : "교수 표시 없음")), st()));
    });
    if (alt) { if (out.length) out.push(R("  ", st())); out.push(altBadge(sz)); }
    return out;
  }
  function srcPara(segs, alt, hg) {
    const rs = srcRuns(segs, alt);
    return rs.length ? [P({ sz: 8, ln: 14, il: hg, af: 1 }, rs)] : [];
  }
  function altBox(t) {
    return [SP(2), { k: "box", w: BODY_W, bdr: { sz: 0.75, c: BLUE }, mt: 3, mb: 3, ml: TW(113), mr: TW(113),
      items: [P({ sz: 9.5 }, [R("Claude 보완", { b: 1, c: BLUE }), R("   ")].concat(runs(t)))] }, SP(3)];
  }
  function itemSegs(m, it) {
    const X = A();
    if (!X.srcSegs || (m.type === "exam" && !it.qz.kj) || !it.qz) return [];
    try { return X.srcSegs({ quiz: it.qz, q: it.q0 || it.q, idx: it.i }, m.type === "mix" || m.type === "review") || []; } catch (e) { return []; }
  }
  function paperSegs(it) {
    const q0 = it.q0 || it.q;
    return it.exam || (q0.srcs && q0.srcs.length) || TAG.test(String(q0.q || "")) ? it.segs : [];
  }
  async function examQuestionX(it) {
    const q = it.q, hg = numHang(it.lab), out = srcPara(paperSegs(it), !!q.alt, hg), top = out.length;
    let numbered = false;
    for (const p of examStemParts(q)) {
      if (p.k === "p") {
        out.push(numbered ? P({ sz: 9.5, il: hg, bf: 3 }, runs(p.t)) : P({ sz: 9.5, il: hg, hg: hg }, [R(it.lab + ".", { b: 1 }), TAB].concat(runs(p.t))));
        numbered = true;
      } else if (p.k === "shared") {
        pushBlock(out, { k: "box", w: COL_W, fill: "F5F5F5", bdr: { sz: 0.5, c: "808080" }, mt: 2, mb: 2, ml: 5.4, mr: 5.4, items: [P({ sz: 9 }, runs(p.t))] });
      } else if (p.k === "bogi") {
        pushBlock(out, bogiBox(p.lines, COL_W));
      } else (await figItems(q, COL_W - hg - 2, hg)).forEach((x) => out.push(x));
    }
    if (!numbered) out.splice(top, 0, P({ sz: 9.5, il: hg, hg: hg }, [R(it.lab + ".", { b: 1 }), TAB]));
    const last = out[out.length - 1];
    if (q.o && q.o.length) {
      if (last.k === "p") { last.af = 12; return out.concat(optionParas(it, 0)); }
      return out.concat(optionParas(it, 3));
    }
    if (last.k === "p") last.af = 4;
    pushBlock(out, { k: "box", w: COL_W, bdr: { sz: 0.5, c: "808080" }, mt: 2, mb: 0, ml: 5.4, mr: 5.4,
      items: [P({ sz: 8.5 }, [R("답", { b: 1, c: GRAY })]), SP(70)] });
    return out;
  }

  function layoutExam(units, title) {
    const hs = measureUnits(units, COL_W);
    const gapH = ln(9.5);
    const titleH = measureUnits([title], BODY_W)[0];
    const T = Math.ceil((titleH + 8) * 20) / 20;
    const pages = [];
    let page = null, col = 0, used = 0;
    function newPage() {
      page = { cols: [[], []], used: [0, 0], gaps: [[], []], first: !pages.length };
      page.colH = page.first ? BODY_H - T - SLACK : BODY_H - SLACK;
      page.top = page.first ? P1_TOP : 0;
      if (page.top) page.cols.forEach((c) => c.push(Object.assign(SP(page.top), { spacer: 1 })));
      pages.push(page); col = 0; used = page.top;
    }
    newPage();
    units.forEach(function (u, i) {
      const limit = page.colH - RESERVE;
      const empty = !page.cols[col].some((x) => !x.spacer);
      const need = (empty ? 0 : gapH) + hs[i];
      if (!empty && used + need > limit) {
        if (col === 0) { col = 1; used = page.top; } else newPage();
      }
      const c = page.cols[col];
      if (c.length && !(c.length === 1 && c[0].spacer)) { const g = P({ sz: 9.5 }, []); c.push(g); page.gaps[col].push(g); used += gapH; }
      u.forEach((x) => c.push(x));
      used += hs[i];
      page.used[col] = used;
    });
    const lastPg = pages[pages.length - 1], lastCol = lastPg.cols[1].some((x) => !x.spacer) ? 1 : 0;
    pages.forEach(function (pg) {
      [0, 1].forEach(function (k) {
        const gs = pg.gaps[k];
        if (!gs.length || (pg === lastPg && k === lastCol)) return;
        const e = Math.floor((pg.colH - RESERVE - pg.used[k]) / (gs.length + 1) * 20) / 20;
        if (e >= 1) gs.forEach((g) => { g.ln = gapH + e; });
      });
    });
    return { pages: pages, T: T, title: title, heights: hs };
  }

  function examFooter(m, code, first) {
    const pan = m.shuffle ? "판 " + code : "";
    return { left: m.name + " 문제지", right: first ? today() + " 인쇄" + (pan ? " (" + pan + ")" : "") : pan };
  }

  function examPagesHTML(L, m, code) {
    return L.pages.map(function (pg, k) {
      const ft = examFooter(m, code, k === 0);
      let h = '<div class="qp-pg qp-font"><div class="qp-body">';
      if (pg.first) h += '<div class="qp-title" style="height:' + L.T + 'pt">' + L.title.map(hItem).join("") + "</div>";
      h += '<div class="qp-cols" style="height:' + pg.colH + 'pt">' +
        '<div class="qp-col" style="width:' + COL_L + "pt;padding:0 " + COL_PAD + 'pt 0 0">' + pg.cols[0].map(hItem).join("") + "</div>" +
        '<div class="qp-col" style="width:' + COL_R + "pt;padding:0 0 0 " + COL_PAD_R + 'pt">' + pg.cols[1].map(hItem).join("") + "</div>" +
        '<div class="qp-sep" style="left:' + COL_L + 'pt"></div></div>';
      return h + "</div>" + footerHTML(ft, k + 1) + "</div>";
    }).join("");
  }

  function keyTitle(m) {
    const out = [
      P({ sz: 17 }, [R(m.subject, { b: 1 })]),
      P({ sz: 12 }, [R((m.keyHead || m.head) + " 해설지", { b: 1 })]),
      P({ sz: 9.5, ln: 6, af: 6, bdr: { sz: 1.75, c: BLUE, sp: 1 } }, [])
    ];
    if (m.note) out.push(P({ sz: 8.5, af: 4 }, [R("※ " + m.note, { c: GRAY })]));
    return out;
  }

  function answerGrid(items) {
    const N = items.length, rows = [];
    const cols = [];
    for (let i = 0; i < 11; i++) cols.push(i < 10 ? TW(928) : TW(10205 - 928 * 10));
    const head = (t) => ({ fill: "EEF3F8", items: [P({ sz: 8.5, jc: "center", ln: 18.4 }, [R(t, { b: 1, c: BLUE })])] });
    for (let s = 0; s < N; s += 10) {
      const nums = [head("번호")], ans = [head("정답")];
      for (let j = 0; j < 10; j++) {
        const it = items[s + j];
        nums.push({ fill: "F2F2F2", items: [P({ sz: 8.5, jc: "center", ln: 18.4 }, it ? [R(it.lab.replace(/ /g, ""), { b: 1 })] : [])] });
        const at = it ? it.ansText : "";
        ans.push({ items: [P({ sz: at.length > 1 ? 8.5 : 10, jc: "center", ln: 18.4 }, it ? [R(at, { b: 1, c: RED })] : [])] });
      }
      rows.push({ h: TW(433), cells: nums }, { h: TW(433), cells: ans });
    }
    return { k: "grid", cols: cols, rows: rows, bdr: { sz: 0.5, c: "808080" } };
  }

  async function examKeyUnits(it) {
    const q = it.q, units = [], set = it.ansSet || [];
    const head = [R(it.lab + "번", { b: 1, c: BLUE, sz: 12 }), R("     정답 " + String(q.h || it.ansText).replace(/\s*\(Claude 보완\)$/, ""), { b: 1, c: RED, sz: 11 })];
    const hs = srcRuns(it.segs, !!q.alt, 9);
    if (!(it.segs && it.segs.length) && q.pf) head.push(R("     " + q.pf + " 교수", { c: GRAY, sz: 9 }));
    if (hs.length) head.push(R("     ", { sz: 9 }));
    hs.forEach((r) => head.push(r));
    const u1 = [P({ sz: 12, bf: 14, af: 2, bdr: { sz: 0.75, c: BLUE, sp: 1 } }, head)];
    let firstP = true;
    for (const p of examStemParts(q)) {
      if (p.k === "p" || p.k === "shared") {
        u1.push(P({ sz: 8.5, bf: firstP ? 3 : 2, af: 1 }, runs((p.k === "shared" ? "[공통 지문] " : "") + p.t, { c: GRAY })));
        firstP = false;
      } else if (p.k === "bogi") {
        const bs = p.lines.map(bogiLine), bhg = labelHang(bs, 8.5, {}, TW(227));
        bs.forEach((b) => u1.push(b.lab ? P({ sz: 8.5, il: TW(170) + bhg, hg: bhg }, [R(b.lab, { c: GRAY }), TAB].concat(runs(b.text, { c: GRAY })))
          : P({ sz: 8.5, il: TW(170) }, runs(b.text, { c: GRAY }))));
      } else (await figItems(q, 220, TW(170))).forEach((x) => u1.push(x));
    }
    (q.o || []).forEach(function (o, i) {
      const st = set.indexOf(i) >= 0 && q.t !== "self" ? { b: 1, c: RED } : { c: GRAY };
      u1.push(P({ sz: 8.5, il: TW(425), hg: TW(255) }, [R(lab(q, i), st), TAB].concat(runs(o, st))));
    });
    (q.notes || []).forEach((n) => u1.push(P({ sz: 8, bf: 2, il: TW(170) }, [R("※ " + n, { c: GRAY })])));
    units.push(u1);
    let pending = null, firstX = true;
    (q.x || []).forEach(function (line) {
      const t = String(line).trim();
      if (!t) return;
      let m;
      if (firstX && q.alt && (m = t.match(/^!\s*(.*)$/))) { firstX = false; units.push(altBox(m[1])); return; }
      firstX = false;
      const u = pending ? [pending] : [];
      pending = null;
      if ((m = t.match(/^#\s*(.*)$/))) { pending = P({ sz: 10, bf: 7, af: 2 }, [R("■ " + m[1], { b: 1, c: BLUE })]); if (u.length) units.push(u); return; }
      if ((m = t.match(/^-\s+(.*)$/))) u.push(P({ sz: 9.5, il: TW(397), hg: TW(227), af: 1 }, [R("•"), TAB].concat(runs(m[1]))));
      else if ((m = t.match(/^→\s*(.*)$/))) u.push(P({ sz: 9.5, il: TW(397), af: 1 }, runs("→ " + m[1], { c: GREEN })));
      else if ((m = t.match(/^([!+])\s*(.*)$/))) {
        const warn = m[1] === "!";
        const rs = (warn ? [] : [R("▶ 함께 알기  ", { b: 1, c: BLUE })]).concat(runs(m[2]));
        u.push(SP(2), { k: "box", w: BODY_W, fill: warn ? "FFF3D1" : "EEF3F8", mt: 2, mb: 2, ml: TW(113), mr: TW(113), items: [P({ sz: 9.5 }, rs)] }, SP(3));
      } else if (CIRC.indexOf(t.charAt(0)) >= 0) {
        const ci = CIRC.indexOf(t.charAt(0)), ok = set.indexOf(ci) >= 0 && q.t !== "self";
        u.push(P({ sz: 9.5, il: TW(397), hg: TW(283), af: 1 }, [R(t.charAt(0), ok ? { b: 1, c: RED } : { b: 1 }), TAB].concat(runs(t.slice(1).trim()))));
      } else u.push(P({ sz: 9.5, af: 2 }, runs(t)));
      units.push(u);
    });
    if (pending) units.push([pending]);
    return units;
  }

  async function keyUnits(m, items) {
    const X = A();
    const units = [];
    units.push([P({ sz: 11, af: 3 }, [R("정답", { b: 1, c: BLUE })]), answerGrid(items)]);
    for (const it of items) {
      if (it.exam) { (await examKeyUnits(it)).forEach((u) => units.push(u)); continue; }
      const q = it.q, combo = !!q.sx, qz = it.qz, noImg = !!qz.noImg;
      const q0 = it.q0 || q;
      const lines = String(q.q).replace(TAG, "").split("\n");
      const stem = lines[0], bogi = lines.slice(1).filter((l) => l.trim());
      const tp = q.t || "mc", isAns = (di) => ((tp === "pick" || tp === "multi") ? it.ansSet.indexOf(it.order[di]) >= 0 : di === it.ans);
      const head = [R(it.lab + "번", { b: 1, c: BLUE, sz: 12 }), R("     정답 " + (tp === "self" ? q.h : (tp === "pick" || tp === "multi") ? it.ansText : CIRC[it.ans]), { b: 1, c: RED, sz: 11 })];
      if (combo) head.push(R("  (" + q.o[q.a] + ")", { b: 1, c: RED, sz: 10 }));
      const hs = srcRuns(it.segs, !!q0.alt, 9);
      if (hs.length) head.push(R("     ", { sz: 9 }));
      hs.forEach((r) => head.push(r));
      const u1 = [P({ sz: 12, bf: 14, af: 2, bdr: { sz: 0.75, c: BLUE, sp: 1 } }, head)];
      u1.push(P({ sz: 8.5, bf: 3, af: 1 }, runs(stem, { c: GRAY })));
      const bs = bogi.map(bogiLine), bhg = labelHang(bs, 8.5, {}, TW(227));
      bs.forEach(function (b) {
        u1.push(b.lab ? P({ sz: 8.5, il: TW(170) + bhg, hg: bhg }, [R(b.lab, { c: GRAY }), TAB].concat(runs(b.text, { c: GRAY })))
          : P({ sz: 8.5, il: TW(170) }, runs(b.text, { c: GRAY })));
      });
      const optRuns = it.order.map(function (o, di) {
        const st = isAns(di) ? { b: 1, c: RED } : { c: GRAY };
        return [R(lab(q, di) + " " + q.o[o], st)];
      });
      const stops = [TW(1191), TW(2211), TW(3231), TW(4252)];
      const oneLine = X.isComboQ(q) && optRuns.length <= 5 && optRuns.every((rs) => textWidth(rs, 8.5) <= TW(1020) - 3);
      if (oneLine) {
        let rs = [];
        optRuns.forEach(function (o, k) { if (k) rs.push(TAB); rs = rs.concat(o); });
        u1.push(P({ sz: 8.5, il: TW(170), tabs: stops, bf: 1 }, rs));
      } else {
        it.order.forEach(function (o, di) {
          const st = isAns(di) ? { b: 1, c: RED } : { c: GRAY };
          u1.push(P({ sz: 8.5, il: TW(425), hg: TW(255) }, [R(lab(q, di), st), TAB].concat(runs(q.o[o], st))));
        });
      }
      units.push(u1);
      if (q0.alt && q0.altNote) units.push(altBox(q0.altNote));
      if (q.note) units.push([P({ sz: 8.5, bf: 2, af: 4, il: TW(113) }, [R("※ ", { c: GRAY })].concat(runs(q.note, { c: GRAY })))]);
      if (q.c) {
        units.push([
          P({ sz: 10, bf: 7, af: 2 }, [R("■ 기본 개념", { b: 1, c: BLUE })]),
          { k: "box", w: BODY_W, fill: "EEF3F8", mt: 0, mb: 0, ml: TW(113), mr: TW(113), items: [P({ sz: 9.5 }, runs(q.c))] },
          SP(4)
        ]);
      }
      const heading = P({ sz: 10, bf: 2, af: 2 }, [R(combo ? "■ 보기 해설" : tp === "self" ? "■ 해설" : tp === "pick" ? "■ 제시문 해설" : "■ 선지 해설", { b: 1, c: BLUE })]);
      const groups = [], byKey = {};
      if (combo) {
        q.sx.forEach(function (s, i) {
          const ref = X.refInfo(qz, s[3]);
          const gk = noImg ? "s" + i : ref.src;
          if (!byKey[gk]) { byKey[gk] = { ref: ref, page: s[3], items: [] }; groups.push(byKey[gk]); }
          byKey[gk].items.push({ lab: s[0], ok: !!s[1], ex: s[2], quote: s[4], correct: false });
        });
      } else {
        const rows = tp === "self" ? q.e.map((e, k) => ({ o: k, di: -1, e: e })) : it.order.map((o, di) => ({ o: o, di: di, e: q.e[o] }));
        rows.forEach(function (row) {
          const o = row.o, di = row.di, e = row.e;
          const ref = X.refInfo(qz, e[1]);
          const none = !e[1];
          const gk = noImg || none ? "o" + o : ref.src;
          if (!byKey[gk]) { byKey[gk] = { ref: ref, page: e[1], items: [], none: none }; groups.push(byKey[gk]); }
          const ok = tp === "self" ? true : (tp === "pick" || tp === "multi") ? it.ansSet.indexOf(o) >= 0 : o === q.a;
          byKey[gk].items.push({ lab: di < 0 ? "" : lab(q, di), self: di < 0, ok: ok, ex: String(e[0]).replace(/^정답[.:]?\s*/, ""), quote: e[2], correct: ok });
        });
        groups.sort((a, b) => (b.items.some((x) => x.correct) ? 1 : 0) - (a.items.some((x) => x.correct) ? 1 : 0));
      }
      const imgs = noImg ? [] : await Promise.all(groups.map((g) => (g.none ? null : loadImg(g.ref.src))));
      let firstUnit = true;
      groups.forEach(function (g, gi) {
        const sameQuote = g.items.every((x) => x.quote === g.items[0].quote);
        const quoteP = (qt) => g.none ? P({ sz: 8, il: TW(397), af: 1 }, [R("강의록 근거 없음 — 2026 강의록에서 다루지 않은 내용", { c: GRAY })]) : P({ sz: 8, il: TW(397), af: 1 }, [R(srcLabel(qz, g.page) + "   ", { b: 1, c: GRAY }), R("“" + qt + "”", { i: 1, c: GRAY })]);
        g.items.forEach(function (x, xi) {
          const lab = combo ? R(x.lab, { b: 1 }) : R(x.lab, x.correct ? { b: 1, c: RED } : { b: 1 });
          const verdict = combo ? (x.ok ? R("옳음   ", { b: 1, c: GREEN }) : R("틀림   ", { b: 1, c: RED }))
            : x.self ? R("") : (x.correct ? R("정답   ", { b: 1, c: GREEN }) : R("오답   ", { b: 1, c: RED }));
          const u = [];
          if (firstUnit) { u.push(heading); firstUnit = false; }
          u.push(P({ sz: 9.5, il: TW(397), hg: TW(283), af: 1 }, [lab, TAB, verdict].concat(runs(x.ex))));
          const last = xi === g.items.length - 1;
          if (!sameQuote) u.push(quoteP(x.quote));
          else if (last) u.push(quoteP(g.items[0].quote));
          const im = imgs[gi];
          if (last && im) {
            const w = TW(3118), h = Math.round(w * im.h / im.w * 20) / 20;
            u.push({ k: "img", src: g.ref.src, url: im.url, w: w, h: h, ln: Math.ceil(h + 4), il: TW(397), bf: 0, af: 4 });
          }
          units.push(u);
        });
      });
      if (q.tg && q.tg.length) {
        units.push([
          P({ sz: 10, bf: 6, af: 2 }, [R("▶ 함께 알기", { b: 1, c: BLUE })]),
          { k: "box", w: BODY_W, fill: "EAF2FB", mt: 0, mb: 0, ml: TW(113), mr: TW(113), items: q.tg.map((t) => P({ sz: 9, il: TW(170), hg: TW(170) }, [R("•", { c: BLUE }), TAB].concat(runs(t)))) },
          SP(4)
        ]);
      }
    }
    return units;
  }

  function layoutKey(units, title) {
    const titleH = measureUnits([title], BODY_W)[0];
    const hs = measureUnits(units, BODY_W);
    const pages = [{ items: title.slice(), used: titleH }];
    units.forEach(function (u, i) {
      let pg = pages[pages.length - 1];
      const limit = BODY_H - RESERVE;
      if (pg.items.length && pg.used + hs[i] > limit) {
        pg = { items: [], used: 0 };
        pages.push(pg);
      }
      let h = hs[i];
      if (!pg.items.length && u[0].k === "p" && u[0].bf) {
        h -= u[0].bf;
        u = [Object.assign({}, u[0], { bf: 0 })].concat(u.slice(1));
      }
      u.forEach((x) => pg.items.push(x));
      pg.used += h;
    });
    return { pages: pages };
  }

  function keyFooter(m, code) { return { left: m.name + " 해설지", right: m.shuffle ? "판 " + code : "" }; }

  function keyPagesHTML(L, m, code) {
    const ft = keyFooter(m, code);
    return L.pages.map(function (pg, k) {
      return '<div class="qp-pg qp-font"><div class="qp-body">' + pg.items.map(hItem).join("") + "</div>" + footerHTML(ft, k + 1) + "</div>";
    }).join("");
  }

  function footerHTML(ft, pageNo) {
    return '<div class="qp-ft"><span class="l">' + esc(kw(ft.left)) + '</span><span class="c">- ' + pageNo + ' -</span><span class="r">' + esc(ft.right) + "</span></div>";
  }

  async function build(quizId, kind, code, sq) {
    const m = docMeta(quizId, sq);
    if (!m) throw new Error("퀴즈 없음: " + quizId);
    const items = docItems(m, code);
    items.forEach((it) => { it.segs = itemSegs(m, it); });
    await fontsReady(JSON.stringify(items.map((it) => it.q)) + m.name + "①②③④⑤■“”‘’0123456789번정답오답옳음틀림쪽강의판인쇄");
    if (kind === "exam") {
      const units = [];
      for (const it of items) {
        if (it.exam) { units.push(await examQuestionX(it)); continue; }
        const figs = it.q.figs && it.q.figs.length ? await figItems(it.q, COL_W - numHang(it.lab), numHang(it.lab)) : [];
        units.push(examQuestion(it, figs));
      }
      const L = layoutExam(units, examTitle(m));
      return { kind: kind, qz: m, meta: m, code: code, keys: items.map((it) => it.key), figs: items.some((it) => it.q.caps), L: L, html: examPagesHTML(L, m, code), nPages: L.pages.length };
    }
    const units = await keyUnits(m, items);
    const L = layoutKey(units, keyTitle(m));
    return { kind: kind, qz: m, meta: m, code: code, keys: items.map((it) => it.key), figs: items.some((it) => it.q.caps), L: L, html: keyPagesHTML(L, m, code), nPages: L.pages.length };
  }

  function xesc(s) {
    return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }
  function xRun(r) {
    let pr = "";
    if (r.b) pr += "<w:b/><w:bCs/>";
    if (r.i) pr += "<w:i/><w:iCs/>";
    if (r.c) pr += '<w:color w:val="' + r.c + '"/>';
    if (r.sz) pr += '<w:sz w:val="' + Math.round(r.sz * 2) + '"/><w:szCs w:val="' + Math.round(r.sz * 2) + '"/>';
    if (r.bx) pr += '<w:bdr w:val="single" w:sz="4" w:space="0" w:color="' + r.bx + '"/>';
    if (r.sup) pr += '<w:vertAlign w:val="superscript"/>';
    const rpr = pr ? "<w:rPr>" + pr + "</w:rPr>" : "";
    let body = "";
    String(r.t).split("\n").forEach(function (line, i) {
      if (i) body += "<w:br/>";
      line.split("\t").forEach(function (t, j) {
        if (j) body += "<w:tab/>";
        t.split("‑").forEach(function (u, k) {
          if (k) body += "<w:noBreakHyphen/>";
          if (u) body += '<w:t xml:space="preserve">' + xesc(u) + "</w:t>";
        });
      });
    });
    return "<w:r>" + rpr + body + "</w:r>";
  }
  function xPPr(p, extra) {
    extra = extra || {};
    let s = "<w:pPr>";
    if (extra.pbb) s += "<w:pageBreakBefore/>";
    s += '<w:widowControl w:val="0"/>';
    if (p.bdr) s += '<w:pBdr><w:bottom w:val="single" w:sz="' + Math.round(p.bdr.sz * 8) + '" w:space="' + Math.round(p.bdr.sp) + '" w:color="' + p.bdr.c + '"/></w:pBdr>';
    const stops = (p.hg ? [p.il] : []).concat(p.tabs || []);
    if (stops.length) s += "<w:tabs>" + stops.map((x) => '<w:tab w:val="left" w:pos="' + tw(x) + '"/>').join("") + "</w:tabs>";
    s += '<w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:snapToGrid w:val="0"/>';
    s += '<w:spacing w:before="' + tw(p.bf) + '" w:after="' + tw(p.af) + '" w:line="' + tw(p.ln) + '" w:lineRule="' + (p.rule || "exact") + '"/>';
    if (p.il || p.hg) s += '<w:ind w:left="' + tw(p.il) + '"' + (p.hg ? ' w:hanging="' + tw(p.hg) + '"' : "") + "/>";
    if (p.jc === "center") s += '<w:jc w:val="center"/>';
    s += '<w:rPr><w:sz w:val="' + Math.round(p.sz * 2) + '"/><w:szCs w:val="' + Math.round(p.sz * 2) + '"/></w:rPr>';
    return s + "</w:pPr>";
  }
  function xPara(p, ctx, extra) {
    return "<w:p>" + xPPr(p, extra) + p.runs.map(function (r) {
      const sz = r.sz || p.sz;
      return xRun(Object.assign({}, r, { sz: sz === 9.5 ? 0 : sz }));
    }).join("") + "</w:p>";
  }
  function xImg(m, ctx) {
    const rid = ctx.imgRid(m.src);
    if (!rid) return xPara(P({ sz: 8, il: m.il, bf: m.bf, af: m.af, ln: m.ln }, [R("[그림을 불러오지 못함]", { c: GRAY })]), ctx);
    const id = ++ctx.picId, cx = Math.round(m.w * 12700), cy = Math.round(m.h * 12700);
    const p = P({ sz: 1, ln: m.ln, il: m.il, bf: m.bf, af: m.af, rule: "atLeast" }, []);
    return "<w:p>" + xPPr(p) + '<w:r><w:rPr><w:sz w:val="2"/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/>' +
      '<wp:effectExtent l="3175" t="3175" r="3175" b="3175"/><wp:docPr id="' + id + '" name="그림 ' + id + '"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="' + id + '" name="slide' + id + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
      '<a:ln w="6350"><a:solidFill><a:srgbClr val="A6A6A6"/></a:solidFill></a:ln></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
  }
  const NOBDR = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
  function bdrXml(tag, b) {
    return "<w:" + tag + ">" + ["top", "left", "bottom", "right"].concat(tag === "tblBorders" ? ["insideH", "insideV"] : [])
      .map((s) => '<w:' + s + ' w:val="single" w:sz="' + Math.round(b.sz * 8) + '" w:space="0" w:color="' + b.c + '"/>').join("") + "</w:" + tag + ">";
  }
  function mar(t, l, b, r) {
    return '<w:top w:w="' + tw(t) + '" w:type="dxa"/><w:left w:w="' + tw(l) + '" w:type="dxa"/><w:bottom w:w="' + tw(b) + '" w:type="dxa"/><w:right w:w="' + tw(r) + '" w:type="dxa"/>';
  }
  function xBox(b, ctx) {
    return '<w:tbl><w:tblPr><w:tblW w:w="' + tw(b.w) + '" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/>' + (b.bdr ? bdrXml("tblBorders", b.bdr) : NOBDR) +
      '<w:tblLayout w:type="fixed"/><w:tblCellMar>' + mar(0, b.ml, 0, b.mr) + '</w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr>' +
      '<w:tblGrid><w:gridCol w:w="' + tw(b.w) + '"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="' + tw(b.w) + '" w:type="dxa"/>' +
      (b.fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + b.fill + '"/>' : "") + "</w:tcPr>" + xItems(boxItems(b), ctx) + "</w:tc></w:tr></w:tbl>";
  }
  function xGrid(g, ctx) {
    const W = g.cols.reduce((s, x) => s + tw(x), 0);
    let s = '<w:tbl><w:tblPr><w:tblW w:w="' + W + '" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/>' + bdrXml("tblBorders", g.bdr) +
      '<w:tblLayout w:type="fixed"/><w:tblCellMar>' + mar(0, 0, 0, 0) + '</w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid>' +
      g.cols.map((c) => '<w:gridCol w:w="' + tw(c) + '"/>').join("") + "</w:tblGrid>";
    g.rows.forEach(function (row) {
      s += '<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="' + tw(row.h) + '" w:hRule="exact"/></w:trPr>';
      row.cells.forEach(function (c, i) {
        s += '<w:tc><w:tcPr><w:tcW w:w="' + tw(g.cols[i]) + '" w:type="dxa"/>' + (c.fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + c.fill + '"/>' : "") +
          '<w:vAlign w:val="center"/></w:tcPr>' + xItems(c.items, ctx) + "</w:tc>";
      });
      s += "</w:tr>";
    });
    return s + "</w:tbl>";
  }
  function xItems(items, ctx, firstExtra) {
    let s = "", prevTbl = false;
    if (!items.length) return xPara(SP(1), ctx);
    items.forEach(function (it, i) {
      const isTbl = it.k === "box" || it.k === "grid";
      if (isTbl && prevTbl) s += xPara(SP(1), ctx);
      const extra = i === 0 ? firstExtra : null;
      s += it.k === "p" ? xPara(it, ctx, extra) : it.k === "img" ? xImg(it, ctx) : it.k === "box" ? xBox(it, ctx) : xGrid(it, ctx);
      prevTbl = isTbl;
    });
    if (prevTbl) s += xPara(SP(1), ctx);
    return s;
  }

  function footerXml(ft) {
    const g = { c: GRAY };
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ' + NS + "><w:p><w:pPr><w:tabs>" +
      '<w:tab w:val="clear" w:pos="4680"/><w:tab w:val="clear" w:pos="9360"/><w:tab w:val="center" w:pos="5102"/><w:tab w:val="right" w:pos="10176"/></w:tabs>' +
      '<w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:snapToGrid w:val="0"/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="exact"/></w:pPr>' +
      xRun(R(ft.left, Object.assign({ sz: 8 }, g))) + xRun(R("\t- ", Object.assign({ sz: 9 }, g))) +
      '<w:fldSimple w:instr=" PAGE ">' + xRun(R("1", Object.assign({ sz: 9 }, g))) + "</w:fldSimple>" +
      xRun(R(" -\t", Object.assign({ sz: 9 }, g))) + xRun(R(ft.right, Object.assign({ sz: 8 }, g))) + "</w:p></w:ftr>";
  }

  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

  function stylesXml() {
    const f = '<w:rFonts w:ascii="' + FONT + '" w:eastAsia="' + FONT + '" w:hAnsi="' + FONT + '" w:cs="' + FONT + '"/>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      "<w:docDefaults><w:rPrDefault><w:rPr>" + f + '<w:sz w:val="19"/><w:szCs w:val="19"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:widowControl w:val="0"/><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/></w:pPr><w:rPr>' + f + '<w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>' +
      '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar>' + mar(0, 0, 0, 0) + "</w:tblCellMar></w:tblPr></w:style>" +
      "</w:styles>";
  }
  function settingsXml(titlePg) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/>' +
      '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>';
  }

  async function imageBytes(url) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(r.status);
      return new Uint8Array(await r.arrayBuffer());
    } catch (e) {
      try {
        const im = await new Promise(function (res, rej) { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
        const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
        c.getContext("2d").drawImage(im, 0, 0);
        const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
        return new Uint8Array(await blob.arrayBuffer());
      } catch (e2) { return null; }
    }
  }

  async function makeDocx(doc) {
    const qz = doc.qz, files = [], media = [], rels = {};
    const ctx = {
      picId: 0,
      imgRid: function (src) { return rels[src] && rels[src].rid; }
    };
    const srcs = [];
    doc.L.pages.forEach(function (pg) {
      const all = pg.items || pg.cols[0].concat(pg.cols[1]);
      all.forEach(function walk(it) { if (it.k === "img" && srcs.indexOf(it.src) < 0) srcs.push(it.src); (it.items || []).forEach(walk); });
    });
    for (const src of srcs) {
      const info = await loadImg(src);
      const bytes = info && await imageBytes(info.url);
      if (!bytes) continue;
      const png = bytes[0] === 0x89 && bytes[1] === 0x50;
      const name = "image" + (media.length + 1) + (png ? ".png" : ".jpeg");
      rels[src] = { rid: "rIdImg" + (media.length + 1), name: name };
      media.push({ name: name, data: bytes });
    }

    let body = "";
    const sectFooter = [];
    if (doc.kind === "exam") {
      const L = doc.L;
      body += '<w:tbl><w:tblPr><w:tblW w:w="10205" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/>' + NOBDR + '<w:tblLayout w:type="fixed"/>' +
        "<w:tblCellMar>" + mar(0, 0, 0, 0) + '</w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid><w:gridCol w:w="5102"/><w:gridCol w:w="5103"/></w:tblGrid>';
      L.pages.forEach(function (pg) {
        if (pg.first) {
          body += '<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="' + tw(L.T) + '" w:hRule="exact"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="10205" w:type="dxa"/><w:gridSpan w:val="2"/>' +
            '<w:tcBorders><w:bottom w:val="single" w:sz="14" w:space="0" w:color="' + BLUE + '"/></w:tcBorders></w:tcPr>' + xItems(L.title, ctx) + "</w:tc></w:tr>";
        }
        body += '<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="' + tw(pg.colH) + '" w:hRule="atLeast"/></w:trPr>' +
          '<w:tc><w:tcPr><w:tcW w:w="5102" w:type="dxa"/><w:tcMar>' + mar(0, 0, 0, COL_PAD) + "</w:tcMar></w:tcPr>" + xItems(pg.cols[0], ctx) + "</w:tc>" +
          '<w:tc><w:tcPr><w:tcW w:w="5103" w:type="dxa"/><w:tcBorders><w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/></w:tcBorders><w:tcMar>' +
          mar(0, COL_PAD_R, 0, 0) + "</w:tcMar></w:tcPr>" + xItems(pg.cols[1], ctx) + "</w:tc></w:tr>";
      });
      body += "</w:tbl>" + xPara(SP(1), ctx);
      sectFooter.push({ type: "default", xml: footerXml(examFooter(qz, doc.code, false)) }, { type: "first", xml: footerXml(examFooter(qz, doc.code, true)) });
    } else {
      doc.L.pages.forEach(function (pg, k) { body += xItems(pg.items, ctx, k ? { pbb: 1 } : null); });
      sectFooter.push({ type: "default", xml: footerXml(keyFooter(qz, doc.code)) });
    }
    const titlePg = sectFooter.some((f) => f.type === "first");
    const sect = "<w:sectPr>" + sectFooter.map((f, i) => '<w:footerReference w:type="' + f.type + '" r:id="rIdF' + (i + 1) + '"/>').join("") +
      '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="794" w:right="850" w:bottom="794" w:left="850" w:header="397" w:footer="397" w:gutter="0"/>' +
      '<w:cols w:space="720"/>' + (titlePg ? "<w:titlePg/>" : "") + "</w:sectPr>";
    const docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ' + NS + "><w:body>" + body + sect + "</w:body></w:document>";

    const enc = new TextEncoder();
    const add = (name, s) => files.push({ name: name, data: typeof s === "string" ? enc.encode(s) : s });
    add("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
      sectFooter.map((f, i) => '<Override PartName="/word/footer' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>').join("") +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
    add("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>');
    add("docProps/core.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>' + xesc(fileBase(doc)) + "</dc:title><dc:creator>KU MedQ</dc:creator></cp:coreProperties>");
    add("word/document.xml", docXml);
    add("word/styles.xml", stylesXml());
    add("word/settings.xml", settingsXml(titlePg));
    sectFooter.forEach((f, i) => add("word/footer" + (i + 1) + ".xml", f.xml));
    add("word/_rels/document.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
      sectFooter.map((f, i) => '<Relationship Id="rIdF' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer' + (i + 1) + '.xml"/>').join("") +
      Object.keys(rels).map((k) => '<Relationship Id="' + rels[k].rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + rels[k].name + '"/>').join("") +
      "</Relationships>");
    media.forEach((m) => add("word/media/" + m.name, m.data));
    return zip(files);
  }

  const CRC = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u) { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) {
    const enc = new TextEncoder(), parts = [], cd = [];
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    let off = 0;
    files.forEach(function (f) {
      const nm = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(10, time, true); h.setUint16(12, date, true);
      h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, nm.length, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(12, time, true); c.setUint16(14, date, true);
      c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      cd.push(new Uint8Array(c.buffer), nm);
      off += 30 + nm.length + n;
    });
    const cdSize = cd.reduce((s, a) => s + a.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(cd, [new Uint8Array(e.buffer)]), { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  }

  const VENDOR = ["vendor/pdf-lib.min.js", "vendor/fontkit.umd.min.js"];
const NANUM = "https://cdn.jsdelivr.net/gh/google/fonts@e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/nanumgothic/NanumGothic-";
  const SYM = "https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/";
  const MG_ASC = 2229, MG_DESC = 495;
  let libP = null, fontP = null;
  function loadScript(src) {
    return new Promise(function (res, rej) {
      const s = document.createElement("script"); s.src = src;
      s.onload = res; s.onerror = function () { rej(new Error(src + "를 불러오지 못했습니다")); };
      document.head.appendChild(s);
    });
  }
  function pdfLibs() {
    if (!libP) libP = (async function () { for (const v of VENDOR) await loadScript(v); return { L: window.PDFLib, fk: window.fontkit }; })();
    libP.catch(function () { libP = null; });
    return libP;
  }
  function pdfFonts() {
    if (!fontP) fontP = (async function () {
      try {
        if (window.queryLocalFonts) {
          const fs = await window.queryLocalFonts({ postscriptNames: ["MalgunGothic", "MalgunGothicBold"] });
          const r = fs.find((f) => f.postscriptName === "MalgunGothic"), b = fs.find((f) => f.postscriptName === "MalgunGothicBold");
          if (r && b) return { name: "맑은 고딕", r: await (await r.blob()).arrayBuffer(), b: await (await b.blob()).arrayBuffer() };
        }
      } catch (e) {  }
      const get = async function (w) {
        const res = await fetch(NANUM + w + ".ttf");
        if (!res.ok) throw new Error("글꼴을 받지 못했습니다(" + res.status + ")");
        return res.arrayBuffer();
      };
      const both = await Promise.all([get("Regular"), get("Bold")]);
      return { name: "나눔고딕", r: both[0], b: both[1] };
    })();
    fontP.catch(function () { fontP = null; });
    return fontP;
  }
  function cssColor(L, s) {
    const m = String(s).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    if (v.length > 3 && v[3] === 0) return null;
    return L.rgb(v[0] / 255, v[1] / 255, v[2] / 255);
  }
  async function makePdf(pagesEl, fontsP, progress, title) {
    const libs = await pdfLibs(), L = libs.L;
    const F = await fontsP;
    const pdf = await L.PDFDocument.create();
    pdf.registerFontkit(libs.fk);
    const SUB = F.name === "맑은 고딕";
    const fR = await pdf.embedFont(F.r, { subset: SUB }), fB = await pdf.embedFont(F.b, { subset: SUB });
    const has = (f, cp) => { try { return f.embedder.font.hasGlyphForCodePoint(cp); } catch (e) { return false; } };
    let sR = null, sB = null;
    const allText = pagesEl.textContent || "";
    const needSym = Array.from(new Set(Array.from(allText))).some((c) => c.trim() && !has(fR, c.codePointAt(0)));
    if (needSym) {
      try {
        const get = async (w) => { const r = await fetch(SYM + w + ".ttf"); if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); };
        const sb = await Promise.all([get("DejaVuSans"), get("DejaVuSans-Bold")]);
        sR = await pdf.embedFont(sb[0], { subset: false }); sB = await pdf.embedFont(sb[1], { subset: false });
      } catch (e) {  }
    }
    const charImg = {};
    async function glyphImage(ch, cs, wpx, hpx) {
      const key = ch + "|" + cs.fontWeight + "|" + cs.fontStyle + "|" + cs.color + "|" + Math.round(wpx * 10) + "|" + Math.round(hpx * 10);
      if (!charImg[key]) charImg[key] = (async function () {
        const S = 6, cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.ceil(wpx * S)); cv.height = Math.max(1, Math.ceil(hpx * S));
        const c = cv.getContext("2d");
        c.font = cs.fontStyle + " " + cs.fontWeight + " " + (parseFloat(cs.fontSize) * S) + "px " + cs.fontFamily;
        c.fillStyle = cs.color; c.textBaseline = "alphabetic";
        c.fillText(ch, 0, hpx * S * MG_ASC / (MG_ASC + MG_DESC));
        const blob = await new Promise((r) => cv.toBlob(r, "image/png"));
        return pdf.embedPng(new Uint8Array(await blob.arrayBuffer()));
      })();
      return charImg[key];
    }
    const imgCache = {};
    async function embedImg(src) {
      if (!imgCache[src]) imgCache[src] = (async function () {
        const buf = new Uint8Array(await (await fetch(src)).arrayBuffer());
        return buf[0] === 0x89 && buf[1] === 0x50 ? pdf.embedPng(buf) : pdf.embedJpg(buf);
      })();
      return imgCache[src];
    }
    const pages = Array.from(pagesEl.querySelectorAll(".qp-pg"));
    await Promise.all(Array.from(pagesEl.querySelectorAll("img")).map((im) => im.decode ? im.decode().catch(() => {}) : null));
    const range = document.createRange();
    for (let pi = 0; pi < pages.length; pi++) {
      if (progress) progress(pi + 1, pages.length);
      const pgEl = pages[pi], page = pdf.addPage([PAGE_W, PAGE_H]);
      const pr = pgEl.getBoundingClientRect(), k = PAGE_W / pr.width;
      const X = (x) => (x - pr.left) * k, Y = (y) => PAGE_H - (y - pr.top) * k;
      for (const el of pgEl.querySelectorAll("*")) {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 && r.height <= 0) continue;
        if (el.tagName === "IMG") {
          try { const im = await embedImg(el.currentSrc || el.src); page.drawImage(im, { x: X(r.left), y: Y(r.bottom), width: r.width * k, height: r.height * k }); } catch (e) {  }
          const ow = parseFloat(cs.outlineWidth) * 0.75, oc = cssColor(L, cs.outlineColor);
          if (ow > 0 && cs.outlineStyle !== "none" && oc) {
            const x0 = X(r.left) - ow, y0 = Y(r.bottom) - ow, ww = r.width * k + 2 * ow, hh = r.height * k + 2 * ow;
            page.drawRectangle({ x: x0, y: y0, width: ww, height: ow, color: oc });
            page.drawRectangle({ x: x0, y: y0 + hh - ow, width: ww, height: ow, color: oc });
            page.drawRectangle({ x: x0, y: y0, width: ow, height: hh, color: oc });
            page.drawRectangle({ x: x0 + ww - ow, y: y0, width: ow, height: hh, color: oc });
          }
          continue;
        }
        const bg = cssColor(L, cs.backgroundColor);
        if (bg && !(bg.red === 1 && bg.green === 1 && bg.blue === 1)) page.drawRectangle({ x: X(r.left), y: Y(r.bottom), width: r.width * k, height: r.height * k, color: bg });
        const side = function (w, st, c, x, y, ww, hh) {
          const wpt = parseFloat(w) * 0.75;
          if (!(wpt > 0) || st === "none" || st === "hidden") return;
          const color = cssColor(L, c); if (!color) return;
          page.drawRectangle({ x: x, y: y, width: ww === null ? wpt : ww, height: hh === null ? wpt : hh, color: color });
        };
        side(cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor, X(r.left), Y(r.top) - parseFloat(cs.borderTopWidth) * 0.75, r.width * k, null);
        side(cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor, X(r.left), Y(r.bottom), r.width * k, null);
        side(cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor, X(r.left), Y(r.bottom), null, r.height * k);
        side(cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor, X(r.right) - parseFloat(cs.borderRightWidth) * 0.75, Y(r.bottom), null, r.height * k);
        if (cs.boxShadow && cs.boxShadow !== "none") {
          cs.boxShadow.split(/,(?![^(]*\))/).forEach(function (sh) {
            if (!/inset/.test(sh)) return;
            const cm = sh.match(/rgba?\([^)]*\)/), color = cm && cssColor(L, cm[0]);
            const n = sh.replace(/rgba?\([^)]*\)/, "").replace("inset", "").trim().split(/\s+/).map(parseFloat);
            if (!color || n.length < 2) return;
            const ox = n[0] || 0, oy = n[1] || 0, blur = n[2] || 0, sp = n[3] || 0;
            if (blur > 0.5) return;
            const t = Math.max(0, oy + sp) * k, bt = Math.max(0, sp - oy) * k, lf = Math.max(0, ox + sp) * k, rt = Math.max(0, sp - ox) * k;
            const x0 = X(r.left), y0 = Y(r.bottom), ww = r.width * k, hh = r.height * k;
            if (t > 0) page.drawRectangle({ x: x0, y: y0 + hh - t, width: ww, height: t, color: color });
            if (bt > 0) page.drawRectangle({ x: x0, y: y0, width: ww, height: bt, color: color });
            if (lf > 0) page.drawRectangle({ x: x0, y: y0, width: lf, height: hh, color: color });
            if (rt > 0) page.drawRectangle({ x: x0 + ww - rt, y: y0, width: rt, height: hh, color: color });
          });
        }
      }
      const tw = document.createTreeWalker(pgEl, NodeFilter.SHOW_TEXT);
      let node, gap = null;
      while ((node = tw.nextNode())) {
        const t = node.nodeValue;
        if (!t) continue;
        if (!t.trim()) {
          if (t.indexOf("\n") < 0) { range.selectNodeContents(node); const q = range.getClientRects()[0]; gap = q ? { x: X(q.left), base: Y(q.top + q.height * MG_ASC / (MG_ASC + MG_DESC)) } : null; }
          continue;
        }
        const cs = getComputedStyle(node.parentElement);
        if (cs.visibility === "hidden") continue;
        const size = parseFloat(cs.fontSize) * 0.75, bold = parseInt(cs.fontWeight, 10) >= 600;
        const main = bold ? fB : fR, sym = bold ? sB : sR;
        const color = cssColor(L, cs.color) || L.rgb(0, 0, 0), ital = cs.fontStyle === "italic";
        let run = "", rx = 0, ry = 0, nx = 0, rf = null;
        let prevRc = null, lineBase = 0;
        let sx = 0, sr = 0, lead = false;
        const flush = function () {
          const vis = lead ? run.slice(1) : run;
          if (vis.trim()) {
            let fw = 0; try { fw = rf.widthOfTextAtSize(vis, size); } catch (e) { fw = 0; }
            let sq = fw > 0 ? (sr - sx) / fw * 100 : 100;
            if (!(sq > 60 && sq < 160)) sq = 100;
            const x0 = lead ? sx - rf.widthOfTextAtSize(" ", size) * sq / 100 : sx;
            const opt = { x: x0, y: ry, size: size, font: rf, color: color, ySkew: ital ? L.degrees(12) : undefined };
            if (Math.abs(sq - 100) > 0.3) {
              page.pushOperators(L.pushGraphicsState(), L.setCharacterSqueeze(sq));
              page.drawText(run, opt);
              page.pushOperators(L.popGraphicsState());
            } else page.drawText(run, opt);
          }
          run = ""; lead = false;
        };
        for (let i = 0; i < t.length;) {
          const cp = t.codePointAt(i), n = cp > 0xFFFF ? 2 : 1, ch = t.slice(i, i + n);
          range.setStart(node, i); range.setEnd(node, i + n); i += n;
          if (ch === "\n" || ch === "\t") { flush(); continue; }
          const rs = range.getClientRects();
          const rc = Array.from(rs).find((q) => q.width > 0) || rs[0];
          if (!rc) { flush(); continue; }
          const sameLine = prevRc && rc.top < prevRc.bottom - 1 && rc.bottom > prevRc.top + 1 && Math.abs(rc.left - prevRc.right) < rc.height * 2;
          if (!sameLine) lineBase = Y(rc.top + rc.height * MG_ASC / (MG_ASC + MG_DESC));
          prevRc = rc;
          const x = X(rc.left), base = lineBase;
          const font = !ch.trim() || has(main, cp) ? main : sym && has(sym, cp) ? sym : null;
          if (!font) {
            flush(); gap = null;
            try { const im = await glyphImage(ch, cs, rc.width * k / 0.75, rc.height * k / 0.75); page.drawImage(im, { x: x, y: Y(rc.bottom), width: rc.width * k, height: rc.height * k }); } catch (e) {  }
            continue;
          }
          if (run && font === rf && Math.abs(base - ry) < 0.3 && Math.abs(x - sr) < 0.6) { run += ch; sr = X(rc.right); }
          else {
            flush(); run = ch; ry = base; rf = font; sx = x; sr = X(rc.right);
            if (gap && Math.abs(gap.base - base) < 0.5 && gap.x < x) { run = " " + ch; lead = true; }
          }
          gap = null;
        }
        flush();
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    if (title) pdf.setTitle(title);
    return { bytes: await pdf.save(), font: F.name };
  }

  function fileBase(doc) {
    const m = doc.meta;
    return kw(m.name) + " " + (doc.kind === "exam" ? "문제지" : "해설지") + (m.shuffle ? " (판 " + doc.code + ")" : "");
  }

  const CSS = `
.qp-font{font-family:${CSS_FONT},sans-serif;color:#000;font-kerning:none;font-variant-ligatures:none;font-feature-settings:"kern" 0,"liga" 0,"clig" 0;
  word-break:keep-all;overflow-wrap:break-word;white-space:pre-wrap;letter-spacing:0;font-weight:400;font-style:normal;
  -webkit-text-size-adjust:none;text-size-adjust:none;text-align:left;line-height:1}
.qp-font *{box-sizing:border-box}
.qp-meas{position:absolute;left:-30000px;top:0;visibility:hidden;pointer-events:none}
.qp-u{display:flow-root}
.qp-p>div{min-height:0}
.qp-w{white-space:nowrap}
.qp-t{position:relative}
.qp-tb{display:inline-block;text-indent:0;white-space:pre;vertical-align:baseline}
.qp-font sup{font-size:.65em;line-height:0;vertical-align:.45em}
.qp-box{display:flow-root}
.qp-gr{display:flex}
.qp-gc{display:flex;flex-direction:column;justify-content:center}
.qp-img{position:absolute;outline:.5pt solid #A6A6A6;max-width:none;display:block}
.qp-pg{position:relative;width:${PAGE_W}pt;height:${PAGE_H}pt;background:#fff;overflow:hidden}
.qp-body{position:absolute;left:${M_SIDE}pt;top:${M_TOP}pt;width:${BODY_W}pt}
.qp-title{box-shadow:inset 0 -1.75pt 0 #${BLUE};overflow:hidden}
.qp-cols{position:relative;display:flex}
.qp-col{flex:none}
.qp-sep{position:absolute;top:0;bottom:0;border-left:.5pt solid #000}
.qp-ft{position:absolute;left:${M_SIDE}pt;width:${BODY_W}pt;bottom:${M_FOOT}pt;height:12pt;line-height:12pt;color:#${GRAY};white-space:pre}
.qp-ft .l,.qp-ft .r{position:absolute;bottom:0;font-size:8pt}
.qp-ft .l{left:0}.qp-ft .r{right:${TW(10205 - 10176)}pt}
.qp-ft .c{position:absolute;bottom:0;left:${TW(5102)}pt;transform:translateX(-50%);font-size:9pt}
#qpRoot{position:fixed;inset:0;z-index:200;background:#2b3138;display:flex;flex-direction:column;color:#fff;font-family:var(--font,sans-serif)}
#qpRoot[hidden]{display:none}
.qp-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 14px;background:#1c2632;border-bottom:1px solid #0b1016}
.qp-bar .ttl{font-weight:700;margin-right:auto;font-size:15px}
.qp-bar .seg{display:inline-flex;border:1px solid #5b6672;border-radius:2px;overflow:hidden}
.qp-bar .seg button{background:transparent;border:0;color:#d5dbe2;padding:5px 12px;font-size:14px}
.qp-bar .seg button.on{background:#ffffff;color:#1a1f26;font-weight:700}
.qp-bar [hidden]{display:none!important}
.qp-bar .code{display:inline-flex;align-items:center;gap:6px;font-size:14px}
.qp-bar .code input{width:5.2em;font:inherit;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:4px 7px;border-radius:2px;border:1px solid #5b6672;background:#fff;color:#1a1f26}
.qp-bar .sq{display:inline-flex;align-items:center;gap:6px;font-size:14px}
.qp-bar .b{background:#ffffff;color:#1a1f26;border:0;border-radius:2px;padding:6px 12px;font-size:14px;font-weight:400}
.qp-bar .b.pri{background:#2f63a8;color:#fff;font-weight:700}
.qp-bar .b:disabled{opacity:.5}
.qp-msg{font-size:13px;color:#c9d1da;padding:0 14px 8px;background:#1c2632}
.qp-view{flex:1;overflow:auto;padding:18px 0}
.qp-pages{width:max-content;margin:0 auto}
.qp-pages .qp-pg{margin:0 auto 18px;box-shadow:0 2px 12px rgba(0,0,0,.5)}
@media print{
  @page{size:A4;margin:0}
  html,body{background:#fff!important;margin:0!important}
  body>*:not(#qpRoot){display:none!important}
  #qpRoot{position:static;display:block;background:#fff}
  .qp-bar,.qp-msg{display:none!important}
  .qp-view{overflow:visible;padding:0}
  .qp-pages{zoom:1!important;width:auto}
  .qp-pages .qp-pg{margin:0;box-shadow:none;break-after:page;page-break-after:always}
  .qp-pages .qp-pg:last-child{break-after:auto;page-break-after:auto}
  .qp-font{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}`;

  (function () { const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st); })();
  let root = null, state = null;
  const LS = "mq_print_codes_v1";
  const LSQ = "mq_print_sq_v1";
  function savedSq(id) { try { return !!(JSON.parse(localStorage.getItem(LSQ) || "{}"))[id]; } catch (e) { return false; } }
  function saveSq(id, on) { try { const m = JSON.parse(localStorage.getItem(LSQ) || "{}"); if (on) m[id] = 1; else delete m[id]; localStorage.setItem(LSQ, JSON.stringify(m)); } catch (e) {  } }
  function freshCode() { let c = newCode(); for (let i = 0; i < 20 && A().papersOf(c).length; i++) c = newCode(); return c; }
  function savedCode(id) { try { return (JSON.parse(localStorage.getItem(LS) || "{}"))[id] || null; } catch (e) { return null; } }
  function saveCode(id, code) { try { const m = JSON.parse(localStorage.getItem(LS) || "{}"); m[id] = code; localStorage.setItem(LS, JSON.stringify(m)); } catch (e) {  } }

  function ensureRoot() {
    if (root) return root;
    root = document.createElement("div"); root.id = "qpRoot"; root.hidden = true;
    root.innerHTML = '<div class="qp-bar"><span class="ttl"></span>' +
      '<span class="seg"><button type="button" data-k="exam">문제지</button><button type="button" data-k="key">해설지</button></span>' +
      '<label class="sq"><input type="checkbox"> 문제 순서 섞기</label>' +
      '<label class="code">판 <input type="text" maxlength="4" spellcheck="false" autocomplete="off"></label>' +
      '<button type="button" class="b" data-a="new">새 판</button>' +
      '<button type="button" class="b pri" data-a="print">인쇄</button>' +
      '<button type="button" class="b" data-a="pdf">PDF 받기</button>' +
      '<button type="button" class="b" data-a="docx">Word 파일</button>' +
      '<button type="button" class="b" data-a="close">닫기</button></div>' +
      '<div class="qp-msg"></div><div class="qp-view"><div class="qp-pages"></div></div>';
    document.body.appendChild(root);
    root.addEventListener("click", function (e) {
      const k = e.target.closest("[data-k]"), a = e.target.closest("[data-a]");
      if (k) { state.kind = k.dataset.k; render(); }
      else if (a && a.dataset.a === "new") { setCode(freshCode()); render(); }
      else if (a && a.dataset.a === "print") doPrint();
      else if (a && a.dataset.a === "docx") doDocx();
      else if (a && a.dataset.a === "pdf") doPdf();
      else if (a && a.dataset.a === "close") close();
    });
    const inp = root.querySelector(".code input");
    inp.addEventListener("change", function () {
      const v = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (v.length === 4) { setCode(v); reuse(); render(); } else inp.value = state.code;
    });
    root.querySelector(".sq input").addEventListener("change", function (e) {
      state.sq = e.target.checked; saveSq(state.meta.paper, state.sq);
      state.meta = docMeta(state.id, state.sq); showCode(); render();
    });
    window.addEventListener("beforeprint", function () { if (!root.hidden) keepPaper(); });
    document.addEventListener("keydown", function (e) { if (!root.hidden && e.key === "Escape") close(); });
    window.addEventListener("resize", fit);
    return root;
  }
  function showCode() {
    const m = state.meta;
    root.querySelector(".sq").hidden = !m.kj;
    root.querySelector(".sq input").checked = !!state.sq;
    root.querySelector(".code").hidden = !m.shuffle;
    root.querySelector("[data-a=new]").hidden = !m.shuffle;
  }
  function keepPaper() {
    const d = state && state.doc;
    if (d && d.meta.shuffle && d.meta.paper) A().paperSave({ code: d.code, id: d.meta.paper, ti: d.meta.name, k: d.keys });
  }
  function reuse() {
    const s = SETS[state.id], p = state.meta.type === "review" && A().paperOf(state.code, "REV");
    if (s && p) { SETS[state.id] = Object.assign({}, s, { keys: p.k }); state.meta = docMeta(state.id); }
  }
  function setCode(c) { state.code = c; saveCode(state.meta.kj ? state.meta.paper : state.id, c); root.querySelector(".code input").value = c; }
  function msg(t) { root.querySelector(".qp-msg").textContent = t || ""; }
  function busy(on) { root.querySelectorAll("[data-a=print],[data-a=docx],[data-a=pdf]").forEach((b) => { b.disabled = on; }); }
  function fit() {
    if (!root || root.hidden) return;
    const pages = root.querySelector(".qp-pages");
    const wpx = PAGE_W * 4 / 3, avail = root.querySelector(".qp-view").clientWidth - 24;
    pages.style.zoom = String(Math.min(1, avail / wpx));
  }

  async function render() {
    const s = state, my = ++s.seq;
    root.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("on", b.dataset.k === s.kind));
    busy(true); msg(s.kind === "key" ? "해설지를 만드는 중…" + (s.meta.type === "exam" ? "" : " (슬라이드 그림을 불러옵니다)") : "문제지를 만드는 중…");
    try {
      const doc = await build(s.id, s.kind, s.code, s.sq);
      if (my !== s.seq) return;
      s.doc = doc;
      root.querySelector(".qp-pages").innerHTML = doc.html;
      fit();
      msg(doc.nPages + "쪽" + (s.meta.shuffle ? ", 판 " + s.code + " (같은 판 번호의 문제지와 해설지는 " +
        (s.meta.kj ? "문제 순서가" : (s.meta.type === "mix" ? "문항과 " : "") + "선지 순서가") + " 같습니다" + (doc.figs ? ". 사진 탭에 이 판 번호를 넣으면 같은 차례로 보입니다" : "") + ")" : ""));
    } catch (e) {
      if (my === s.seq) msg("만들지 못했습니다: " + (e && e.message || e));
    }
    if (my === s.seq) busy(false);
  }

  function logPrint(fmt) {
    keepPaper();
    if (window.QuizAuth) window.QuizAuth.logPrint({ quizId: state.id, title: state.meta.name, kind: state.kind, fmt: fmt, code: state.meta.shuffle ? state.code : null });
  }
  async function doPrint() {
    if (!state.doc) return;
    logPrint("print");
    const imgs = Array.from(root.querySelectorAll(".qp-pages img"));
    await Promise.all(imgs.map((im) => im.decode ? im.decode().catch(() => {}) : null));
    const t = document.title;
    document.title = fileBase(state.doc);
    const restore = function () { document.title = t; window.removeEventListener("afterprint", restore); };
    window.addEventListener("afterprint", restore);
    window.print();
    setTimeout(restore, 1500);
  }
  async function doDocx() {
    if (!state.doc) return;
    busy(true); msg("Word 파일을 만드는 중…");
    try {
      const blob = await makeDocx(state.doc);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileBase(state.doc) + ".docx";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      msg("Word 파일을 받았습니다: " + a.download);
      logPrint("docx");
    } catch (e) { msg("Word 파일을 만들지 못했습니다: " + (e && e.message || e)); }
    busy(false);
  }
  async function doPdf() {
    if (!state.doc) return;
    const fontsP = pdfFonts();
    busy(true); msg("PDF를 만드는 중…");
    try {
      const out = await makePdf(root.querySelector(".qp-pages"), fontsP, function (i, n) { msg("PDF를 만드는 중… " + i + " / " + n + "쪽"); }, fileBase(state.doc));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([out.bytes], { type: "application/pdf" }));
      a.download = fileBase(state.doc) + ".pdf";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      msg("PDF를 받았습니다: " + a.download + (out.font === "맑은 고딕" ? "" : " (이 컴퓨터의 맑은 고딕을 쓸 수 없어 " + out.font + " 글꼴로 만들었습니다)"));
      logPrint("pdf");
    } catch (e) { msg("PDF를 만들지 못했습니다: " + (e && e.message || e)); }
    busy(false);
  }
  function close() { root.hidden = true; root.querySelector(".qp-pages").innerHTML = ""; document.body.style.overflow = ""; }

  function closeTop() { if (!root || root.hidden) return false; close(); return true; }

  function open(quizId) {
    let m = docMeta(quizId);
    if (!m) return;
    const sq = m.kj && savedSq(m.paper);
    if (sq) m = docMeta(quizId, true);
    ensureRoot();
    let code = savedCode(m.kj ? m.paper : quizId) || freshCode();
    const old = m.type === "review" && A().paperOf(code, "REV");
    if (old && old.k.join() !== m.keys.join()) code = freshCode();
    state = { id: quizId, meta: m, kind: "exam", code: code, sq: sq, seq: 0, doc: null };
    saveCode(m.kj ? m.paper : quizId, state.code);
    root.querySelector(".ttl").textContent = kw(m.subject + " " + (m.type === "lecture" ? m.qz.week + " " + m.qz.title : m.head));
    root.querySelector(".code input").value = state.code;
    showCode();
    root.hidden = false;
    document.body.style.overflow = "hidden";
    render();
  }

  function openSet(id, opts) { SETS[id] = opts; open(id); }

  window.QuizPrint = {
    open: open,
    closeTop: closeTop,
    openSet: openSet,
    unitKeys: function (id, code) { return docItems(docMeta(id, true), code).map((it) => it.key); },
    _build: build,
    _docx: async function (quizId, kind, code, sq) { const d = await build(quizId, kind, code, sq); const b = await makeDocx(d); return new Uint8Array(await b.arrayBuffer()); },
    _css: CSS
  };
})();
