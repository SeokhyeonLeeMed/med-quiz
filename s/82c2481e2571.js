(function () {
  "use strict";
  const imgCache = {}, docCache = {};
  let aesKey = null, nameKey = null, fileBase = [], ups = [];
  const locks = {};
  let pubKeys = {}, owner = false, master = null;
  function sidOf(s) { return String(s).split(/[-#\/]/)[0]; }
  function lockOfPath(p) {
    const i = p.indexOf("/"), h = p.slice(0, i), r = p.slice(i + 1);
    if (h !== "up") return locks[sidOf(r)] || null;
    const s = Object.keys(locks).filter(function (k) { return locks[k].ups.indexOf(r) >= 0; })[0];
    return s ? locks[s] : null;
  }
  function hmacKey(raw) { return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); }
  async function sign(raw, text) { return new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(raw), new TextEncoder().encode(text))); }
  function hex(u, n) { let h = ""; for (let i = 0; i < n; i++) h += u[i].toString(16).padStart(2, "0"); return h; }
  function b64e(u) { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }
  async function decryptAny(u) {
    const ks = [aesKey].concat(Object.keys(locks).map(function (s) { return locks[s].key; }));
    for (let i = 0; i < ks.length; i++) try { return await decrypt(ks[i], u); } catch (e) { if (i === ks.length - 1) throw e; }
  }
  async function seal(key, u) {
    const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, u)), o = new Uint8Array(12 + c.length);
    o.set(iv); o.set(c, 12); return o;
  }
  window.QUIZ_VIS = {
    locked: function (sid) { return !!locks[sid]; }, key: function (sid) { return locks[sid] ? locks[sid].raw : null; },
    open: function (sid) { return !locks[sid] || !!pubKeys[sid]; },
    make: async function (sid) { if (locks[sid] || !master) return !!locks[sid]; await madeLock(sid, await sign(master, "subject " + sid)); return true; }
  };
  async function madeLock(sid, raw) { locks[sid] = { key: await importKey(raw), raw: b64e(raw), nameKey: nameKey, ups: [] }; }
  window.QUIZ_ROW = {
    seal: async function (id, data, sid) {
      const l = data === null || String(id).indexOf("subj:") === 0 ? null : locks[sid || data.subjectId || sidOf(String(id).slice(String(id).indexOf(":") + 1))];
      return l ? { x: b64e(await seal(l.key, new TextEncoder().encode(JSON.stringify(data)))) } : data;
    },
    open: async function (d) {
      if (!d || typeof d.x !== "string" || Object.keys(d).length !== 1) return d;
      try { return JSON.parse(new TextDecoder().decode(await decryptAny(b64d(d.x)))); } catch (e) { return null; }
    }
  };

  function b64d(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function hexd(s) { const u = new Uint8Array(s.length / 2); for (let i = 0; i < u.length; i++) u[i] = parseInt(s.substr(i * 2, 2), 16); return u; }
  async function fetchBuf(url, fresh) {
    const r = await fetch(url, { cache: fresh ? "no-cache" : "default" });
    if (!r.ok) throw new Error(url + " " + r.status);
    return new Uint8Array(await r.arrayBuffer());
  }
  async function decrypt(key, u) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12) }, key, u.subarray(12)));
  }
  async function gunzip(u) {
    const s = new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  function importKey(raw) { return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]); }
  async function openBundle(raw, blob) {
    const key = await importKey(raw);
    const data = JSON.parse(new TextDecoder().decode(await gunzip(await decrypt(key, blob))));
    return { key: key, data: data };
  }
  async function fileOf(path) {
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", (lockOfPath(path) || { nameKey: nameKey }).nameKey, new TextEncoder().encode(path)));
    let h = "";
    for (let i = 0; i < 12; i++) h += sig[i].toString(16).padStart(2, "0");
    const b = fileBase.filter(function (x) { return path.indexOf(x.p) === 0; })[0];
    return (b ? b.u : "") + "f/" + h + ".bin";
  }

  window.QUIZ_IMG = function (path) {
    if (!imgCache[path]) {
      imgCache[path] = fileOf(path).then(function (f) { return fetchBuf(f); }).then(function (u) { return decrypt((lockOfPath(path) || { key: aesKey }).key, u); })
        .then(function (b) { return URL.createObjectURL(new Blob([b], { type: "image/jpeg" })); });
      imgCache[path].catch(function () { delete imgCache[path]; });
    }
    return imgCache[path];
  };
  window.QUIZ_DOC = function (id) {
    if (!docCache[id]) {
      docCache[id] = fileOf("docs/" + id).then(function (f) { return fetchBuf(f); }).then(function (u) { return decrypt((lockOfPath("docs/" + id) || { key: aesKey }).key, u); })
        .then(function (b) { return URL.createObjectURL(new Blob([b], { type: "application/pdf" })); });
      docCache[id].catch(function () { delete docCache[id]; });
    }
    return docCache[id];
  };
  window.QUIZ_PART = async function (p) {
    const u = ups.indexOf(p) >= 0 || lockOfPath("up/" + p) ? await fetchBuf(await fileOf("up/" + p)) : await window.QuizAuth.filePart(p);
    return decryptAny(u);
  };
  window.QUIZ_SEAL = function (u, sid) { return seal((locks[sid] || { key: aesKey }).key, u); };
  function verOf(html) { const m = String(html).match(/<meta name="mq-ver" content="([0-9a-f]+)"/); return m ? m[1] : ""; }
  function myVersion() { const m = document.querySelector('meta[name="mq-ver"]'); return m ? m.getAttribute("content") : ""; }
  async function latestVersion() {
    const r = await fetch("index.html?t=" + Date.now(), { cache: "no-store" });
    return verOf(await r.text());
  }
  async function reloadFresh() {
    try { await fetch("index.html", { cache: "reload" }); } catch (e) {  }
    location.reload();
  }
  async function checkUpdate(onBoot) {
    let v;
    try { v = await latestVersion(); } catch (e) { return; }
    if (!v || v === myVersion()) return;
    let tried = null;
    try { tried = sessionStorage.getItem("mq_reload_for"); } catch (e) {  }
    if (tried === v) return;
    try { sessionStorage.setItem("mq_reload_for", v); } catch (e) {  }
    if (onBoot || !document.querySelector(".qcard")) return reloadFresh();
    if (document.getElementById("updBtn")) return;
    const b = document.createElement("button");
    b.id = "updBtn"; b.type = "button"; b.className = "sync-chip upd";
    b.textContent = "새 버전 다시 불러오기";
    b.onclick = reloadFresh;
    const nav = document.querySelector(".topnav");
    if (nav) nav.insertBefore(b, nav.firstChild);
  }
  checkUpdate(true);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) checkUpdate(false); });

  window.QUIZ_LOCK = function () { window.QuizAuth.signOut(); };

  window.QUIZ_BOOT = function (done) {
    async function openLock(sid, raw) {
      try {
        const b = await openBundle(raw, await fetchBuf("e/" + hex(await sign(raw, "file"), 12) + ".bin", true));
        locks[sid] = { key: b.key, raw: b64e(raw), nameKey: await hmacKey(hexd(b.data.nameKey)), ups: b.data.ups };
        return b.data;
      } catch (e) { return null; }
    }
    function merge(d, p, sid) {
      ["subjects", "bank", "docs", "labels", "fileBase"].forEach(function (k) { d[k] = (d[k] || []).concat(p[k]); });
      Object.assign(d.sections, p.sections); d.ord[sid] = p.ord;
      p.updates.forEach(function (u) {
        const x = d.updates.filter(function (y) { return y.d === u.d; })[0];
        if (!x) d.updates.push(u); else x.items = u.items.filter(function (t) { return x.items.indexOf(t) < 0; }).concat(x.items);
      });
    }
    async function start(r, prof, edits, more) {
      aesKey = r.key;
      const d = r.data, ed = await edits, mk = await more, keys = {};
      nameKey = await hmacKey(hexd(d.nameKey)); pubKeys = d.keys || {};
      d.sections = d.sections || {}; d.updates = d.updates || []; d.ord = d.ord || {};
      ed.rows = ed.rows || [];
      const shut = function (x) { return !!x && (x.vis ? x.vis !== "all" : !!x.hide); };
      if (mk) {
        const raw = b64d(mk), o = (await openBundle(raw, await fetchBuf("e.bin", true))).data;
        owner = true; master = raw; d.changes = o.changes;
        for (const s of o.sids) keys[s] = await sign(raw, "subject " + s);
      } else {
        Object.keys(pubKeys).forEach(function (s) { keys[s] = b64d(pubKeys[s]); });
        ed.rows.forEach(function (x) { if (x.id.indexOf("subj:") || !x.data) return; const s = x.id.slice(5); if (shut(x.data)) delete keys[s]; else if (x.data.k) keys[s] = b64d(x.data.k); });
      }
      for (const x of ed.rows) if (x.id.indexOf("subj:") === 0 && x.data && x.data.made) {
        const s = x.id.slice(5), k = master ? await sign(master, "subject " + s) : keys[s]; delete keys[s];
        if (k) await madeLock(s, k);
      }
      const sids = Object.keys(keys), ps = await Promise.all(sids.map(function (s) { return openLock(s, keys[s]); }));
      ps.forEach(function (p, i) { if (p) merge(d, p, sids[i]); });
      d.subjects.sort(function (a, b) { return d.ord[a.id] - d.ord[b.id]; });
      d.updates.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
      for (const x of ed.rows) x.data = await window.QUIZ_ROW.open(x.data);
      ed.rows = ed.rows.filter(function (x) { return x.data; });
      if (!owner && !prof.isAdmin) {
        const off = {}; ed.rows.forEach(function (x) { if (/^(subj|quiz|doc):/.test(x.id) && shut(x.data)) off[x.id] = 1; });
        const S = function (s) { return !off["subj:" + s]; };
        d.subjects = d.subjects.filter(function (s) { return S(s.id); });
        d.bank = d.bank.filter(function (z) { return S(z.subjectId) && !off["quiz:" + z.id]; });
        d.docs = (d.docs || []).filter(function (x) { return S(x.subjectId) && !off["doc:" + x.id]; });
        d.labels = (d.labels || []).filter(function (l) { return S(l.sid); });
        ed.rows = ed.rows.filter(function (x) { return !off[x.id] && !(x.id.indexOf("new:") === 0 && off["quiz:" + x.id.slice(4)]); });
      }
      window.QUIZ_SUBJECTS = d.subjects;
      window.QUIZ_GRADES = d.grades;
      window.QUIZ_BANK = d.bank;
      window.QUIZ_CHANGES = d.changes || [];
      window.QUIZ_UPDATES = d.updates || [];
      window.QUIZ_SECTIONS = d.sections || {};
      window.QUIZ_DOCS = d.docs || [];
      window.QUIZ_LABELS = d.labels || [];
      fileBase = d.fileBase || []; ups = d.ups || [];
      window.QUIZ_EDITS = ed;
      window.QUIZ_USER = prof;
      window.QUIZ_STORE = window.QuizAuth.store();
      done();
    }
    window.QuizAuth.init().then(async function (prof) {
      if (prof && prof.approved) {
        try {
          const edits = window.QuizAuth.edits();
          const more = window.QuizAuth.moreKey();
          const k = await window.QuizAuth.contentKey();
          if (k) return await start(await openBundle(b64d(k), await fetchBuf("d.bin", true)), prof, edits, more);
        } catch (e) {
          return window.QuizAuth.gate(prof, "내용을 불러오지 못했습니다. 잠시 뒤 다시 로그인해 주세요.");
        }
      }
      window.QuizAuth.gate(prof);
      window.QuizAuth.pub().then(function (d) { if (d !== undefined && window.QuizApp) window.QuizApp.site(d); }).catch(function () {  });
    }, function () { window.QuizAuth.gate(null, "로그인 서버에 연결하지 못했습니다."); });
  };
})();
