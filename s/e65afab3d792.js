(function () {
  "use strict";
  const imgCache = {}, docCache = {};
  let aesKey = null, nameKey = null;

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
  function importKey(raw) { return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]); }
  async function openBundle(raw, blob) {
    const key = await importKey(raw);
    const data = JSON.parse(new TextDecoder().decode(await gunzip(await decrypt(key, blob))));
    return { key: key, data: data };
  }
  async function fileOf(path) {
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", nameKey, new TextEncoder().encode(path)));
    let h = "";
    for (let i = 0; i < 12; i++) h += sig[i].toString(16).padStart(2, "0");
    return "f/" + h + ".bin";
  }

  window.QUIZ_IMG = function (path) {
    if (!imgCache[path]) {
      imgCache[path] = fileOf(path).then(function (f) { return fetchBuf(f); }).then(function (u) { return decrypt(aesKey, u); })
        .then(function (b) { return URL.createObjectURL(new Blob([b], { type: "image/jpeg" })); });
      imgCache[path].catch(function () { delete imgCache[path]; });
    }
    return imgCache[path];
  };
  window.QUIZ_DOC = function (id) {
    if (!docCache[id]) {
      docCache[id] = fileOf("docs/" + id).then(function (f) { return fetchBuf(f); }).then(function (u) { return decrypt(aesKey, u); })
        .then(function (b) { return URL.createObjectURL(new Blob([b], { type: "application/pdf" })); });
      docCache[id].catch(function () { delete docCache[id]; });
    }
    return docCache[id];
  };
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
    async function start(r, prof) {
      aesKey = r.key;
      const d = r.data;
      nameKey = await crypto.subtle.importKey("raw", hexd(d.nameKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      window.QUIZ_SUBJECTS = d.subjects;
      window.QUIZ_GRADES = d.grades;
      window.QUIZ_BANK = d.bank;
      window.QUIZ_CHANGES = d.changes || [];
      window.QUIZ_UPDATES = d.updates || [];
      window.QUIZ_DOCS = d.docs || [];
      window.QUIZ_USER = prof;
      window.QUIZ_STORE = window.QuizAuth.store();
      done();
    }
    window.QuizAuth.init().then(async function (prof) {
      if (prof && prof.approved) {
        try {
          const k = await window.QuizAuth.contentKey();
          if (k) return await start(await openBundle(b64d(k), await fetchBuf("d.bin", true)), prof);
        } catch (e) {
          return window.QuizAuth.gate(prof, "내용을 불러오지 못했습니다. 잠시 뒤 다시 로그인해 주세요.");
        }
      }
      window.QuizAuth.gate(prof);
    }, function () { window.QuizAuth.gate(null, "로그인 서버에 연결하지 못했습니다."); });
  };
})();
