(function () {
  "use strict";
  const CFG = window.QUIZ_AUTH_CONFIG || null;
  const LS_PROV = "mq_auth_provider";
  const NAMES = { supabase: "Supabase", firebase: "Firebase", mock: "테스트" };
  const ID_RE = /^[a-z0-9][a-z0-9_.-]{2,19}$/;

  function idDomain() { return (CFG && CFG.idDomain) || "med-quiz.invalid"; }
  function emailOf(id) { return String(id).trim().toLowerCase() + "@" + idDomain(); }
  function idOf(email) { return String(email || "").split("@")[0]; }
  function providers() { return CFG ? Object.keys(CFG.providers || {}).filter((k) => CFG.providers[k]) : []; }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      if (document.querySelector('script[src="' + src + '"]')) return res();
      const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = function () { rej(new Error("불러오기 실패: " + src)); };
      document.head.appendChild(s);
    });
  }
  function friendly(e) {
    const m = String((e && (e.message || e.code)) || e || "");
    if (/invalid login|invalid-credential|wrong-password|user-not-found|Invalid login credentials|INVALID_LOGIN_CREDENTIALS/i.test(m)) return "아이디 또는 비밀번호가 맞지 않습니다.";
    if (/already registered|already-in-use|User already registered/i.test(m)) return "이미 있거나 쓸 수 없는 아이디입니다(탈퇴한 아이디도 다시 쓸 수 없습니다).";
    if (/banned|탈퇴한 계정/i.test(m)) return "탈퇴한 계정입니다.";
    if (/weak-password|at least 6|Password should be/i.test(m)) return "비밀번호가 너무 짧습니다(8자 이상).";
    if (/requires-recent-login/i.test(m)) return "보안을 위해 다시 로그인한 뒤 바꿔 주세요.";
    if (/schema cache/i.test(m)) return "지금은 쓸 수 없는 기능입니다. 관리자에게 직접 알려 주세요.";
    if (/network|Failed to fetch/i.test(m)) return "네트워크 오류입니다. 잠시 뒤 다시 시도하세요.";
    if (/too-many-requests|rate limit/i.test(m)) return "시도가 너무 많습니다. 잠시 뒤 다시 시도하세요.";
    return m || "알 수 없는 오류";
  }

  const P = {};

  P.supabase = function () {
    const c = CFG.providers.supabase;
    let sb = null, user = null, prof = null;
    async function client() {
      if (!sb) {
        await loadScript("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js");
        sb = window.supabase.createClient(c.url, c.anonKey, { auth: { persistSession: true, storageKey: "mq-sb-auth", autoRefreshToken: true } });
      }
      return sb;
    }
    async function loadProfile() {
      const { data, error } = await sb.from("profiles").select("login_id,name,approved,is_admin,created_at,withdrawn_at").eq("id", user.id).maybeSingle();
      if (error) throw error;
      prof = data ? { uid: user.id, loginId: data.login_id, name: data.name, approved: data.approved, isAdmin: data.is_admin, provider: "supabase" } : null;
      return prof;
    }
    const api = {
      async init() {
        await client();
        const { data } = await sb.auth.getSession();
        user = data && data.session ? data.session.user : null;
        if (user) await loadProfile();
        return prof;
      },
      async signUp(id, pw, name) {
        await client();
        const { data, error } = await sb.auth.signUp({ email: emailOf(id), password: pw, options: { data: { login_id: id, name: name } } });
        if (error) throw error;
        if (!data.session) throw new Error("가입은 되었지만 로그인 세션이 없습니다. 관리자에게 알려 주세요(이메일 확인 설정).");
        user = data.user; return loadProfile();
      },
      async signIn(id, pw) {
        await client();
        const { data, error } = await sb.auth.signInWithPassword({ email: emailOf(id), password: pw });
        if (error) throw error;
        user = data.user; return loadProfile();
      },
      async signOut() { if (sb) await sb.auth.signOut(); user = null; prof = null; },
      async changePassword(oldPw, newPw) {
        const { error: e1 } = await sb.auth.signInWithPassword({ email: user.email, password: oldPw });
        if (e1) throw new Error("지금 비밀번호가 맞지 않습니다.");
        const { error } = await sb.auth.updateUser({ password: newPw });
        if (error) throw error;
      },
      async withdraw(pw) {
        const { error: e1 } = await sb.auth.signInWithPassword({ email: user.email, password: pw });
        if (e1) throw new Error("비밀번호가 맞지 않습니다.");
        const { error } = await sb.rpc("withdraw_me");
        if (error) throw error;
        await sb.auth.signOut(); user = null; prof = null;
      },
      async setName(name) {
        const { error } = await sb.from("profiles").update({ name: name }).eq("id", user.id);
        if (error) throw error; prof.name = name;
      },
      profile() { return prof; },
      async contentKey() {
        const { data, error } = await sb.from("app_secret").select("content_key").eq("id", 1).maybeSingle();
        if (error) throw error;
        return data ? data.content_key : null;
      },
      store: {
        async read(path) {
          const { data, error } = await sb.from("user_files").select("data,ver").eq("user_id", user.id).eq("path", path).maybeSingle();
          if (error) throw error;
          return data ? { data: data.data, sha: data.ver } : { data: null, sha: null };
        },
        async write(path, value, ver) {
          if (ver == null) {
            const { error } = await sb.from("user_files").insert({ user_id: user.id, path: path, data: value, ver: 1 });
            if (error) { if (/duplicate|23505/.test(error.message + error.code)) return false; throw error; }
            return true;
          }
          const { data, error } = await sb.from("user_files").update({ data: value, ver: ver + 1 }).eq("user_id", user.id).eq("path", path).eq("ver", ver).select("ver");
          if (error) throw error;
          return !!(data && data.length);
        },
        async list(prefix) {
          const { data, error } = await sb.from("user_files").select("path").eq("user_id", user.id).like("path", prefix + "%");
          if (error) throw error;
          return (data || []).map((r) => r.path);
        }
      },
      async edits() {
        const out = [];
        for (let i = 0; ; i += 1000) {
          const { data, error } = await sb.from("site_edits").select("id,data,ver,updated_at").not("id", "like", "img:%").order("id").range(i, i + 999);
          if (error) throw error;
          data.forEach((r) => out.push({ id: r.id, data: r.data, ver: r.ver, at: r.updated_at }));
          if (data.length < 1000) return out;
        }
      },
      async editOne(id) {
        const { data, error } = await sb.from("site_edits").select("data").eq("id", id).maybeSingle();
        if (error) throw error;
        return data ? data.data : null;
      },
      async filePart(p) {
        const { data, error } = await sb.storage.from("materials").download(p + ".bin");
        if (error) throw error;
        return new Uint8Array(await data.arrayBuffer());
      },
      async logPrint(e) {
        await sb.from("print_logs").insert({ quiz_id: e.quizId, title: e.title, kind: e.kind, fmt: e.fmt, code: e.code || null });
      },
      async requestHelp(kind, id, name, contact) {
        await client();
        const { error } = await sb.rpc("request_account_help", { p_kind: kind, p_login_id: id || "", p_name: name, p_contact: contact });
        if (error) throw error;
      },
      async resetWithCode(id, code, pw) {
        await client();
        const { data, error } = await sb.rpc("reset_password_with_code", { p_login_id: id, p_code: code, p_new: pw });
        if (error) throw error;
        return !!data;
      },
      admin: {
        async saveEdit(id, value, ver) {
          const { data, error } = await sb.rpc("admin_save_edit", { p_id: id, p_data: value, p_ver: ver || 0 });
          if (error) throw error;
          return data;
        },
        async filePut(p, u8) {
          const { error } = await sb.storage.from("materials").upload(p + ".bin", new Blob([u8]), { contentType: "application/octet-stream", upsert: false });
          if (error) throw error;
        },
        async fileDel(ps) {
          const { error } = await sb.storage.from("materials").remove(ps.map((p) => p + ".bin"));
          if (error) throw error;
        },
        async editLog() {
          const { data, error } = await sb.from("site_edits_log").select("edit_id,data,by_id,at").order("id", { ascending: false }).limit(100);
          if (error) throw error;
          return data.map((r) => ({ id: r.edit_id, data: r.data, by: r.by_id, at: r.at }));
        },
        async listRequests() {
          const { data, error } = await sb.from("account_requests").select("id,kind,login_id,name,contact,created_at").is("handled_at", null).order("created_at", { ascending: false }).limit(200);
          if (error) throw error;
          return data.map((r) => ({ id: r.id, kind: r.kind, loginId: r.login_id, name: r.name, contact: r.contact, at: r.created_at }));
        },
        async makeResetCode(reqId) {
          const { data, error } = await sb.rpc("admin_make_reset_code", { p_req: +reqId });
          if (error) throw error;
          return data;
        },
        async closeRequest(reqId) {
          const { error } = await sb.rpc("admin_close_request", { p_req: +reqId });
          if (error) throw error;
        },
        async listUsers() {
          const { data, error } = await sb.from("profiles").select("id,login_id,name,approved,is_admin,created_at,withdrawn_at,purged_at").order("created_at", { ascending: false });
          if (error) throw error;
          return data.map((r) => ({ uid: r.id, loginId: r.login_id, name: r.name, approved: r.approved, isAdmin: r.is_admin, created: r.created_at, withdrawn: r.withdrawn_at, purged: r.purged_at }));
        },
        async purge(uid) {
          const { error } = await sb.rpc("admin_purge", { target: uid });
          if (error) throw error;
        },
        async getAutoApprove() {
          const { data, error } = await sb.from("app_settings").select("auto_approve").eq("id", 1).maybeSingle();
          if (error) throw error;
          return !!(data && data.auto_approve);
        },
        async setAutoApprove(v) {
          const { error } = await sb.rpc("admin_set_auto_approve", { value: v });
          if (error) throw error;
        },
        async setApproved(uid, value) {
          const { error } = await sb.rpc("admin_set_approved", { target: uid, value: value });
          if (error) throw error;
        },
        async listPrintLogs() {
          const { data, error } = await sb.from("print_logs").select("login_id,name,quiz_id,title,kind,fmt,code,created_at").order("created_at", { ascending: false }).limit(500);
          if (error) throw error;
          return data.map((r) => ({ loginId: r.login_id, name: r.name, quizId: r.quiz_id, title: r.title, kind: r.kind, fmt: r.fmt, code: r.code, at: r.created_at }));
        }
      }
    };
    return api;
  };

  P.firebase = function () {
    const c = CFG.providers.firebase;
    let app = null, auth = null, db = null, user = null, prof = null;
    const V = "10.12.2";
    async function client() {
      if (!app) {
        await loadScript("https://www.gstatic.com/firebasejs/" + V + "/firebase-app-compat.js");
        await loadScript("https://www.gstatic.com/firebasejs/" + V + "/firebase-auth-compat.js");
        await loadScript("https://www.gstatic.com/firebasejs/" + V + "/firebase-firestore-compat.js");
        app = window.firebase.initializeApp(c, "mq");
        auth = app.auth(); db = app.firestore();
      }
    }
    async function loadProfile() {
      const s = await db.collection("users").doc(user.uid).get();
      const d = s.exists ? s.data() : null;
      prof = d ? { uid: user.uid, loginId: d.loginId, name: d.name, approved: !!d.approved, isAdmin: !!d.isAdmin, provider: "firebase" } : null;
      if (d && d.withdrawn) { await auth.signOut(); user = null; prof = null; throw new Error("탈퇴한 계정"); }
      return prof;
    }
    const fileDoc = (path) => db.collection("users").doc(user.uid).collection("files").doc(encodeURIComponent(path));
    const ts = (v) => (v && v.toDate ? v.toDate().toISOString() : v || null);
    const api = {
      async init() {
        await client();
        user = await new Promise(function (res) { const off = auth.onAuthStateChanged(function (u) { off(); res(u); }); });
        if (user) await loadProfile();
        return prof;
      },
      async signUp(id, pw, name) {
        await client();
        const cred = await auth.createUserWithEmailAndPassword(emailOf(id), pw);
        user = cred.user;
        let auto = false;
        try { const st = await db.collection("settings").doc("signup").get(); auto = !!(st.exists && st.data().autoApprove); } catch (e) { auto = false; }
        await db.collection("users").doc(user.uid).set({ loginId: id, name: name, approved: auto, isAdmin: false, createdAt: window.firebase.firestore.FieldValue.serverTimestamp() });
        return loadProfile();
      },
      async signIn(id, pw) {
        await client();
        const cred = await auth.signInWithEmailAndPassword(emailOf(id), pw);
        user = cred.user; return loadProfile();
      },
      async signOut() { if (auth) await auth.signOut(); user = null; prof = null; },
      async changePassword(oldPw, newPw) {
        const cred = window.firebase.auth.EmailAuthProvider.credential(user.email, oldPw);
        try { await user.reauthenticateWithCredential(cred); } catch (e) { throw new Error("지금 비밀번호가 맞지 않습니다."); }
        await user.updatePassword(newPw);
      },
      async setName(name) { await db.collection("users").doc(user.uid).update({ name: name }); prof.name = name; },
      async requestHelp() { throw new Error("이 로그인 방식에서는 쓸 수 없습니다."); },
      async resetWithCode() { throw new Error("이 로그인 방식에서는 쓸 수 없습니다."); },
      async withdraw(pw) {
        const cred = window.firebase.auth.EmailAuthProvider.credential(user.email, pw);
        try { await user.reauthenticateWithCredential(cred); } catch (e) { throw new Error("비밀번호가 맞지 않습니다."); }
        const files = (await db.collection("users").doc(user.uid).collection("files").get()).docs.map((d) => d.id);
        await db.collection("users").doc(user.uid).update({ withdrawn: true, approved: false, files: files, withdrawnAt: window.firebase.firestore.FieldValue.serverTimestamp() });
        await auth.signOut(); user = null; prof = null;
      },
      profile() { return prof; },
      async contentKey() {
        const s = await db.collection("secrets").doc("content").get();
        return s.exists ? s.data().key : null;
      },
      store: {
        async read(path) {
          const s = await fileDoc(path).get();
          if (!s.exists) return { data: null, sha: null };
          const d = s.data();
          return { data: JSON.parse(d.data), sha: d.ver };
        },
        async write(path, value, ver) {
          const ref = fileDoc(path);
          return db.runTransaction(async function (tx) {
            const s = await tx.get(ref);
            const cur = s.exists ? s.data().ver : null;
            if ((cur == null ? null : cur) !== (ver == null ? null : ver)) return false;
            tx.set(ref, { path: path, data: JSON.stringify(value), ver: (ver || 0) + 1 });
            return true;
          });
        },
        async list(prefix) {
          const q = await db.collection("users").doc(user.uid).collection("files").get();
          return q.docs.map((d) => d.data().path).filter((p) => p.indexOf(prefix) === 0);
        }
      },
      async logPrint(e) {
        await db.collection("printLogs").add({ uid: user.uid, loginId: prof.loginId, name: prof.name, quizId: e.quizId, title: e.title, kind: e.kind, fmt: e.fmt, code: e.code || null,
          at: window.firebase.firestore.FieldValue.serverTimestamp() });
      },
      admin: {
        async listUsers() {
          const q = await db.collection("users").get();
          return q.docs.map(function (d) { const x = d.data(); return { uid: d.id, loginId: x.loginId, name: x.name, approved: !!x.approved, isAdmin: !!x.isAdmin, created: ts(x.createdAt), withdrawn: x.withdrawn ? ts(x.withdrawnAt) || true : null, purged: x.purged ? ts(x.purgedAt) || true : null }; })
            .sort((a, b) => String(b.created).localeCompare(String(a.created)));
        },
        async setApproved(uid, value) { await db.collection("users").doc(uid).update({ approved: value }); },
        async purge(uid) {
          const ref = db.collection("users").doc(uid);
          const s = await ref.get();
          for (const f of (s.data().files || [])) await ref.collection("files").doc(f).delete();
          await ref.update({ purged: true, name: "(기록 삭제됨)", files: [], purgedAt: window.firebase.firestore.FieldValue.serverTimestamp() });
        },
        async listRequests() { return []; },
        async makeResetCode() { throw new Error("이 로그인 방식에서는 쓸 수 없습니다."); },
        async closeRequest() { throw new Error("이 로그인 방식에서는 쓸 수 없습니다."); },
        async getAutoApprove() { const s = await db.collection("settings").doc("signup").get(); return !!(s.exists && s.data().autoApprove); },
        async setAutoApprove(v) { await db.collection("settings").doc("signup").set({ autoApprove: !!v }); },
        async listPrintLogs() {
          const q = await db.collection("printLogs").orderBy("at", "desc").limit(500).get();
          return q.docs.map(function (d) { const x = d.data(); return { loginId: x.loginId, name: x.name, quizId: x.quizId, title: x.title, kind: x.kind, fmt: x.fmt, code: x.code, at: ts(x.at) }; });
        }
      }
    };
    return api;
  };

  P.mock = function () {
    const K = "mq_mock_db";
    const db = () => { try { return JSON.parse(localStorage.getItem(K)) || { users: {}, files: {}, logs: [] }; } catch (e) { return { users: {}, files: {}, logs: [] }; } };
    const put = (d) => localStorage.setItem(K, JSON.stringify(d));
    let prof = null;
    const me = () => prof && db().users[prof.uid];
    const pf = (u) => u ? { uid: u.uid, loginId: u.loginId, name: u.name, approved: u.approved, isAdmin: u.isAdmin, provider: "mock" } : null;
    return {
      async init() { const uid = localStorage.getItem("mq_mock_uid"); prof = uid ? pf(db().users[uid]) : null; return prof; },
      async signUp(id, pw, name) {
        const d = db();
        if (Object.values(d.users).some((u) => u.loginId === id)) throw new Error("User already registered");
        const uid = "u" + Math.random().toString(36).slice(2, 9);
        d.users[uid] = { uid: uid, loginId: id, name: name, pw: "hash:" + pw.length, approved: id === "admin" || !!d.autoApprove, isAdmin: id === "admin", created: new Date().toISOString() };
        d.users[uid].pwcheck = pw; put(d); localStorage.setItem("mq_mock_uid", uid); prof = pf(d.users[uid]); return prof;
      },
      async signIn(id, pw) {
        const u = Object.values(db().users).find((x) => x.loginId === id && x.pwcheck === pw);
        if (!u) throw new Error("Invalid login credentials");
        if (u.withdrawn) throw new Error("User is banned");
        localStorage.setItem("mq_mock_uid", u.uid); prof = pf(u); return prof;
      },
      async signOut() { localStorage.removeItem("mq_mock_uid"); prof = null; },
      async changePassword(o, n) { const d = db(); const u = d.users[prof.uid]; if (u.pwcheck !== o) throw new Error("지금 비밀번호가 맞지 않습니다."); u.pwcheck = n; put(d); },
      async setName(name) { const d = db(); d.users[prof.uid].name = name; put(d); prof.name = name; },
      async withdraw(pw) { const d = db(); const u = d.users[prof.uid]; if (u.pwcheck !== pw) throw new Error("비밀번호가 맞지 않습니다."); u.withdrawn = new Date().toISOString(); u.approved = false; put(d); localStorage.removeItem("mq_mock_uid"); prof = null; },
      profile() { return prof; },
      async contentKey() { return me() && me().approved ? localStorage.getItem("mq_mock_key") : null; },
      store: {
        async read(path) { const f = (db().files[prof.uid] || {})[path]; return f ? { data: f.data, sha: f.ver } : { data: null, sha: null }; },
        async write(path, v, ver) { const d = db(); const m = d.files[prof.uid] = d.files[prof.uid] || {}; const cur = m[path] ? m[path].ver : null; if (cur !== (ver == null ? null : ver)) return false; m[path] = { data: v, ver: (ver || 0) + 1 }; put(d); return true; },
        async list(prefix) { return Object.keys(db().files[prof.uid] || {}).filter((p) => p.indexOf(prefix) === 0); }
      },
      async edits() { const e = db().edits || {}; if (localStorage.getItem("mq_mock_noedits")) throw { code: "PGRST205", message: "no table" }; return Object.keys(e).filter((k) => k.indexOf("img:")).map((k) => ({ id: k, data: e[k].data, ver: e[k].ver, at: e[k].at })); },
      async editOne(id) { const e = (db().edits || {})[id]; return e ? e.data : null; },
      async filePart(p) { const s = (db().parts || {})[p]; if (!s) throw new Error("파일 없음"); return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); },
      async logPrint(e) { const d = db(); d.logs.unshift(Object.assign({ loginId: prof.loginId, name: prof.name, at: new Date().toISOString() }, e)); put(d); },
      async requestHelp(kind, id, name, contact) {
        if (localStorage.getItem("mq_mock_noreq")) throw { code: "PGRST202", message: "Could not find the function public.request_account_help in the schema cache" };
        const d = db(); d.reqs = d.reqs || [];
        d.reqs.unshift({ id: String(Date.now()) + d.reqs.length, kind: kind, loginId: kind === "pw" ? String(id || "").toLowerCase() : null, name: name, contact: contact, at: new Date().toISOString() });
        put(d);
      },
      async resetWithCode(id, code, pw) {
        const d = db(), u = Object.values(d.users).find((x) => x.loginId === String(id).toLowerCase() && !x.withdrawn);
        const c = String(code || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase(), rc = u && (d.codes || {})[u.uid];
        if (!rc || rc.exp < Date.now() || rc.tries >= 5) return false;
        if (rc.code !== c) { rc.tries++; put(d); return false; }
        u.pwcheck = pw; delete d.codes[u.uid]; put(d); return true;
      },
      admin: {
        async saveEdit(id, value, ver) {
          const d = db(), E = d.edits = d.edits || {}, cur = E[id];
          if (!me().isAdmin) throw new Error("not admin");
          if ((cur ? cur.ver : 0) !== (ver || 0)) throw new Error("edit conflict");
          if (id.indexOf("img:")) (d.elog = d.elog || []).unshift({ id: id, data: cur ? cur.data : null, by: prof.loginId, at: new Date().toISOString() });
          if (value === null) delete E[id]; else E[id] = { data: value, ver: (cur ? cur.ver : 0) + 1, at: new Date().toISOString() };
          put(d); return value === null ? 0 : E[id].ver;
        },
        async filePut(p, u8) { const d = db(); if (localStorage.getItem("mq_mock_nobucket")) throw new Error("Bucket not found"); let s = ""; u8.forEach((x) => { s += String.fromCharCode(x); }); (d.parts = d.parts || {})[p] = btoa(s); put(d); },
        async fileDel(ps) { const d = db(); ps.forEach((p) => { delete (d.parts || {})[p]; }); put(d); },
        async editLog() { return db().elog || []; },
        async listRequests() { if (localStorage.getItem("mq_mock_noreq")) throw { code: "PGRST205", message: "Could not find the table 'public.account_requests' in the schema cache" }; return (db().reqs || []).filter((r) => !r.handled); },
        async makeResetCode(reqId) {
          const d = db(), r = (d.reqs || []).find((x) => x.id === reqId);
          const u = r && Object.values(d.users).find((x) => x.loginId === r.loginId && !x.withdrawn);
          if (!u) throw new Error("그런 아이디가 없습니다");
          const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let code = "";
          for (let i = 0; i < 8; i++) code += A[Math.floor(Math.random() * 32)];
          d.codes = d.codes || {}; d.codes[u.uid] = { code: code, exp: Date.now() + 86400000, tries: 0 };
          r.handled = new Date().toISOString(); put(d); return code;
        },
        async closeRequest(reqId) { const d = db(), r = (d.reqs || []).find((x) => x.id === reqId); if (r) r.handled = new Date().toISOString(); put(d); },
        async listUsers() { return Object.values(db().users).map((u) => ({ uid: u.uid, loginId: u.loginId, name: u.name, approved: u.approved, isAdmin: u.isAdmin, created: u.created, withdrawn: u.withdrawn || null, purged: u.purged || null })); },
        async setApproved(uid, v) { const d = db(); if (d.users[uid].withdrawn) throw new Error("탈퇴한 계정"); d.users[uid].approved = v; put(d); },
        async purge(uid) { const d = db(); if (!d.users[uid].withdrawn) throw new Error("탈퇴하지 않은 계정"); delete d.files[uid]; d.users[uid].purged = new Date().toISOString(); d.users[uid].name = "(기록 삭제됨)"; put(d); },
        async getAutoApprove() { return !!db().autoApprove; },
        async setAutoApprove(v) { const d = db(); d.autoApprove = !!v; put(d); },
        async listPrintLogs() { return db().logs; }
      }
    };
  };

  const imgs = {};
  const inst = {};
  let cur = null;
  function get(name) { if (!inst[name]) inst[name] = P[name](); return inst[name]; }
  function me() { return cur && inst[cur] ? inst[cur].profile() : null; }

  async function init() {
    if (!CFG) return null;
    let name = null;
    try { name = localStorage.getItem(LS_PROV); } catch (e) {  }
    if (!name || providers().indexOf(name) < 0) return null;
    try {
      const p = await get(name).init();
      if (p) cur = name;
      return p;
    } catch (e) { return null; }
  }

  const CSS = `
.au-btn{white-space:nowrap;border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:2px;padding:6px 14px;font-weight:400}
.au-btn.pri{background:var(--accent);border-color:var(--accent);color:var(--on-accent,#fff);font-weight:700}
.au-btn.au-danger{background:var(--bad);border-color:var(--bad);color:#fff}
.au-wd summary{cursor:pointer;color:var(--ink-3);font-size:14px}
.au-ov{position:fixed;inset:0;z-index:300;background:rgba(12,16,22,.6);display:grid;place-items:center;padding:16px}
.au-ov[hidden]{display:none}
.au-box{width:min(420px,100%);max-height:calc(100vh - 32px);overflow:auto;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-top:3px solid var(--bar,var(--accent));border-radius:2px;padding:20px 22px 18px;position:relative}
.au-box h2{margin:0 0 4px;font-size:18px}
.au-box .sub{color:var(--ink-2);font-size:14px;margin:0 0 14px}
.au-x{position:absolute;right:12px;top:10px;border:0;background:none;font-size:20px;color:var(--ink-3)}
.au-seg{display:flex;border:1px solid var(--line);border-radius:2px;overflow:hidden;margin-bottom:12px}
.au-seg button{flex:1;border:0;background:none;padding:8px;color:var(--ink-2)}
.au-seg button.on{background:var(--accent);color:var(--on-accent,#fff);font-weight:700}
.au-f{display:flex;flex-direction:column;gap:10px}
.au-f label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--ink-2)}
.au-f input{font:inherit;font-size:15px;padding:8px 10px;border:1px solid var(--line);border-radius:2px;background:var(--surface);color:var(--ink)}
.au-f input:focus{outline:none;border-color:var(--accent)}
.au-f .row{display:flex;gap:8px;justify-content:flex-end;align-items:center;margin-top:4px}
.au-msg{min-height:20px;font-size:13px;color:var(--bad)}
.au-msg.ok{color:var(--ok)}
.au-link{border:0;background:none;color:var(--accent);padding:0;font-size:13px;text-decoration:underline}
.au-back{display:inline-flex;align-items:center;gap:1px;border:0;background:none;padding:0;margin:0 0 12px -4px;color:var(--ink-2);font-size:13px;cursor:pointer}
.au-back svg{width:16px;height:16px}
.au-back:hover{color:var(--ink)}
.au-meta{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:14px;margin:6px 0 14px}
.au-meta dt{color:var(--ink-3)}.au-meta dd{margin:0}
.au-sec{border-top:1px solid var(--line);margin-top:14px;padding-top:12px}
.au-steps{margin:8px 0;padding-left:20px;font-size:14px;line-height:1.6}
.au-demo{background:var(--quote);border:1px solid var(--line-2,var(--line));padding:10px 12px;font-size:13px;word-break:break-all}
.au-demo code{font-size:12px}
.au-pill{display:inline-block;font-size:12px;padding:0 6px;border:1px solid currentColor;border-radius:2px;background:none;color:var(--ink-2)}
.au-pill.ok{color:var(--ok)}.au-pill.wait{color:var(--bad)}
.au-f .au-ok{color:var(--ok);font-size:13.5px;line-height:1.6}
.au-note{font-size:13px;color:var(--ink-2);line-height:1.6;margin:6px 0 0}
`;
  let ov = null, cssOn = false;
  function ensureCss() { if (cssOn) return; cssOn = true; const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st); }
  function overlay() {
    if (ov) return ov;
    ensureCss();
    ov = document.createElement("div"); ov.className = "au-ov"; ov.hidden = true;
    ov.innerHTML = '<div class="au-box" role="dialog" aria-modal="true"><button type="button" class="au-x" aria-label="닫기">✕</button><div class="au-in"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener("click", function (e) { if (e.target === ov || e.target.closest(".au-x")) close(); });
    document.addEventListener("keydown", function (e) { if (!ov.hidden && e.key === "Escape") close(); });
    return ov;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  let gateEl = null;
  function gateOn() { return !!(gateEl && !gateEl.hidden); }
  function show(html) {
    if (gateOn()) {
      const box = gateEl.querySelector(".gate-box");
      box.innerHTML = html;
      const f = box.querySelector("input"); if (f) f.focus();
      return box;
    }
    overlay(); ov.querySelector(".au-in").innerHTML = html; ov.hidden = false; const f = ov.querySelector("input"); if (f) f.focus(); return ov.querySelector(".au-in");
  }
  function close() { if (gateOn()) return login(); if (ov) ov.hidden = true; }
  function closeTop() { if (gateOn() || !ov || ov.hidden) return false; close(); return true; }
  const BACK = '<button type="button" class="au-back" data-go="login"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>로그인으로</button>';
  function wireBack(box) { const b = box.querySelector(".au-back"); if (b) b.onclick = function () { login(); }; }
  function gate(prof, note) {
    ensureCss();
    if (!gateEl) {
      gateEl = document.createElement("div"); gateEl.className = "gate";
      gateEl.innerHTML = '<div class="gate-box"></div>';
      document.body.appendChild(gateEl);
    }
    gateEl.hidden = false;
    document.body.classList.add("gated");
    if (prof && !prof.approved) return pending();
    login(note);
  }

  function headerButton() {
    if (!CFG) return;
    ensureCss();
    const nav = document.querySelector(".topnav");
    if (!nav) return;
    let b = document.getElementById("authBtn");
    if (!b) {
      b = document.createElement("button"); b.type = "button"; b.id = "authBtn";
      nav.insertBefore(b, document.getElementById("navMenu"));
      b.onclick = function () { me() ? account() : login(); };
    }
    const p = me();
    b.className = "navbtn hide-m";
    b.textContent = p ? "내 계정" : "로그인";
  }

  function provSeg(sel) {
    const ps = providers();
    if (ps.length < 2) return "";
    return '<div class="au-seg">' + ps.map((p) => '<button type="button" data-p="' + p + '" class="' + (p === sel ? "on" : "") + '">' + NAMES[p] + " 계정</button>").join("") + "</div>" +
      '<p class="sub" style="margin-top:-6px">가입할 때 고른 방식으로 로그인하세요. 두 방식의 계정은 따로입니다.</p>';
  }
  function wireSeg(box, state) {
    box.querySelectorAll(".au-seg button").forEach(function (b) {
      b.onclick = function () { state.p = b.dataset.p; box.querySelectorAll(".au-seg button").forEach((x) => x.classList.toggle("on", x === b)); };
    });
  }
  function lastProv() { let p = null; try { p = localStorage.getItem(LS_PROV); } catch (e) {  } return providers().indexOf(p) >= 0 ? p : providers()[0]; }

  function login(note) {
    const state = { p: lastProv() };
    const g = gateOn();
    let site = {}; try { site = JSON.parse(localStorage.getItem("mq_site") || "null") || {}; } catch (e) {  }
    const box = show((g ? "<h1>" + esc(site.name || "KU MedQ") + "</h1>" + (site.login ? '<p class="gate-note">' + esc(site.login) + "</p>" : "") : "<h2>로그인</h2>") + provSeg(state.p) +
      '<form class="au-f">' +
      (g ? '<input name="id" placeholder="아이디" aria-label="아이디" autocomplete="username" autocapitalize="none" spellcheck="false" required>' +
           '<input name="pw" type="password" placeholder="비밀번호" aria-label="비밀번호" autocomplete="current-password" required>'
         : '<label>아이디<input name="id" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>' +
           '<label>비밀번호<input name="pw" type="password" autocomplete="current-password" required></label>') +
      '<div class="au-msg">' + esc(note || "") + "</div>" +
      (g ? '<button class="au-btn pri" type="submit">로그인</button></form>' +
           '<div class="gate-links"><button type="button" class="au-link pri" data-go="signup">회원 가입</button>' +
           '<span><button type="button" class="au-link" data-go="findid">아이디 찾기</button><button type="button" class="au-link" data-go="findpw">비밀번호 찾기</button></span></div>'
         : '<div class="row"><button type="button" class="au-link" data-go="signup">회원 가입</button><button class="au-btn pri" type="submit">로그인</button></div></form>'));
    wireSeg(box, state);
    box.querySelector("[data-go=signup]").onclick = signup;
    if (g) { box.querySelector("[data-go=findid]").onclick = findId; box.querySelector("[data-go=findpw]").onclick = findPw; }
    box.querySelector("form").onsubmit = async function (e) {
      e.preventDefault();
      const f = e.target, msg = box.querySelector(".au-msg");
      const id = f.id.value.trim().toLowerCase();
      msg.className = "au-msg"; msg.textContent = "로그인 중";
      try {
        const p = await get(state.p).signIn(id, f.pw.value);
        f.pw.value = "";
        cur = state.p; try { localStorage.setItem(LS_PROV, cur); } catch (err) {  }
        afterLogin(p);
      } catch (err) { msg.textContent = friendly(err); }
    };
  }

  function signup() {
    const state = { p: lastProv() };
    const box = show(BACK + "<h2>회원 가입</h2>" + provSeg(state.p) +
      '<form class="au-f"><label>아이디 <span class="hint">영문 소문자, 숫자 3~20자</span><input name="id" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>' +
      '<label>이름<input name="name" autocomplete="name" required maxlength="30"></label>' +
      '<label>비밀번호 <span class="hint">8자 이상</span><input name="pw" type="password" autocomplete="new-password" required></label>' +
      '<label>비밀번호 확인<input name="pw2" type="password" autocomplete="new-password" required></label>' +
      '<div class="au-msg"></div><button class="au-btn pri" type="submit">가입</button>' +
      '<p class="au-note">가입한 뒤 관리자가 승인하면 이용할 수 있습니다. <button type="button" class="au-link" data-go="sec">비밀번호 보호 방식</button></p></form>');
    wireSeg(box, state);
    wireBack(box);
    box.querySelector("[data-go=sec]").onclick = security;
    box.querySelector("form").onsubmit = async function (e) {
      e.preventDefault();
      const f = e.target, msg = box.querySelector(".au-msg");
      const id = f.id.value.trim().toLowerCase(), name = f.name.value.trim();
      msg.className = "au-msg";
      if (!ID_RE.test(id)) { msg.textContent = "아이디는 영문 소문자나 숫자로 시작하는 3~20자여야 합니다(. _ - 가능)."; return; }
      if (!name) { msg.textContent = "이름을 적어 주세요."; return; }
      if (f.pw.value.length < 8) { msg.textContent = "비밀번호는 8자 이상이어야 합니다."; return; }
      if (f.pw.value !== f.pw2.value) { msg.textContent = "비밀번호 확인이 다릅니다."; return; }
      msg.textContent = "가입 중";
      try {
        const p = await get(state.p).signUp(id, f.pw.value, name);
        f.pw.value = f.pw2.value = "";
        cur = state.p; try { localStorage.setItem(LS_PROV, cur); } catch (err) {  }
        afterLogin(p);
      } catch (err) { msg.textContent = friendly(err); }
    };
  }

  function helpForm(kind) {
    const box = show(BACK + "<h2>" + (kind === "pw" ? "비밀번호 찾기" : "아이디 찾기") + "</h2>" +
      '<form class="au-f">' +
      (kind === "pw" ? '<input name="id" placeholder="아이디" aria-label="아이디" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="20">' : "") +
      '<input name="name" placeholder="이름" aria-label="이름" autocomplete="name" required maxlength="30">' +
      '<input name="contact" placeholder="연락받을 곳 (카카오톡 아이디 등)" aria-label="연락받을 곳" required maxlength="80">' +
      '<div class="au-msg"></div><button class="au-btn pri" type="submit">요청 보내기</button></form>' +
      '<p class="au-note">' + (kind === "pw" ? "관리자가 재설정 코드를 보내 드립니다." : "관리자가 아이디를 알려 드립니다.") + "</p>" +
      (kind === "pw" ? '<div class="gate-links"><button type="button" class="au-link pri" data-go="reset">코드를 받았어요</button></div>' : ""));
    wireBack(box);
    const rs = box.querySelector("[data-go=reset]"); if (rs) rs.onclick = resetForm;
    box.querySelector("form").onsubmit = async function (e) {
      e.preventDefault();
      const f = e.target, msg = box.querySelector(".au-msg");
      msg.className = "au-msg"; msg.textContent = "보내는 중";
      try {
        await get(lastProv()).requestHelp(kind, kind === "pw" ? f.id.value.trim().toLowerCase() : "", f.name.value.trim(), f.contact.value.trim());
        f.querySelectorAll("input,button").forEach(function (x) { x.disabled = true; });
        msg.className = "au-msg ok"; msg.textContent = "요청을 보냈습니다.";
      } catch (err) { msg.textContent = friendly(err); }
    };
  }
  function findId() { helpForm("id"); }
  function findPw() { helpForm("pw"); }
  function resetForm() {
    const box = show(BACK + "<h2>새 비밀번호 정하기</h2>" +
      '<form class="au-f"><input name="id" placeholder="아이디" aria-label="아이디" autocomplete="username" autocapitalize="none" spellcheck="false" required>' +
      '<input name="code" placeholder="재설정 코드" aria-label="재설정 코드" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" required>' +
      '<input name="pw" type="password" placeholder="새 비밀번호 (8자 이상)" aria-label="새 비밀번호" autocomplete="new-password" required>' +
      '<input name="pw2" type="password" placeholder="새 비밀번호 확인" aria-label="새 비밀번호 확인" autocomplete="new-password" required>' +
      '<div class="au-msg"></div><button class="au-btn pri" type="submit">비밀번호 바꾸기</button></form>');
    wireBack(box);
    box.querySelector("form").onsubmit = async function (e) {
      e.preventDefault();
      const f = e.target, msg = box.querySelector(".au-msg");
      msg.className = "au-msg";
      if (f.pw.value.length < 8) { msg.textContent = "새 비밀번호는 8자 이상이어야 합니다."; return; }
      if (f.pw.value !== f.pw2.value) { msg.textContent = "새 비밀번호 확인이 다릅니다."; return; }
      msg.textContent = "바꾸는 중";
      try {
        const ok = await get(lastProv()).resetWithCode(f.id.value.trim().toLowerCase(), f.code.value, f.pw.value);
        if (!ok) { msg.textContent = "아이디나 코드가 맞지 않거나 기한이 지났습니다."; return; }
        f.pw.value = f.pw2.value = "";
        login("비밀번호를 바꿨습니다. 새 비밀번호로 로그인하세요.");
        const m = document.querySelector(".gate-box .au-msg, .au-in .au-msg"); if (m) m.className = "au-msg ok";
      } catch (err) { msg.textContent = friendly(err); }
    };
  }

  function afterLogin(p) {
    headerButton();
    if (p && p.approved) { close(); location.reload(); return; }
    pending();
  }
  let watchTimer = null;
  async function checkApproved() {
    if (!cur) return false;
    try {
      const p2 = await get(cur).init();
      if (p2 && p2.approved) { stopWatch(); close(); location.reload(); return true; }
    } catch (e) {  }
    return false;
  }
  function onVisible() { if (!document.hidden) checkApproved(); }
  function watchApproval() {
    if (watchTimer || !cur) return;
    const p = me();
    if (!p || p.approved) return;
    watchTimer = setInterval(checkApproved, 10000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
  }
  function stopWatch() {
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = null;
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onVisible);
  }
  function pending() {
    const p = me();
    const box = show("<h2>승인 대기</h2><p class=\"sub\">" + esc(p ? p.name : "") + " 님, 관리자가 승인하면 바로 열립니다.</p>" +
      '<div class="au-f"><div class="au-msg"></div><div class="row"><button type="button" class="au-btn" data-a="out">로그아웃</button><button type="button" class="au-btn pri" data-a="check">지금 확인</button></div></div>');
    box.querySelector("[data-a=out]").onclick = signOut;
    box.querySelector("[data-a=check]").onclick = async function () {
      if (!(await checkApproved())) box.querySelector(".au-msg").textContent = "아직 승인되지 않았습니다.";
    };
    watchApproval();
  }

  function account() {
    const p = me();
    if (!p) return login();
    const box = show("<h2>계정 관리</h2>" +
      '<dl class="au-meta"><dt>아이디</dt><dd>' + esc(p.loginId) + "</dd><dt>이름</dt><dd>" + esc(p.name) + "</dd>" + (providers().length > 1 ? "<dt>로그인 방식</dt><dd>" + esc(NAMES[p.provider]) + "</dd>" : "") +
      "<dt>상태</dt><dd>" + (p.approved ? '<span class="au-pill ok">승인됨</span>' : '<span class="au-pill wait">승인 대기</span>') + (p.isAdmin ? ' <span class="au-pill">관리자</span>' : "") + "</dd></dl>" +
      '<form class="au-f" data-f="name"><label>이름 바꾸기<input name="name" value="' + esc(p.name) + '" maxlength="30" required></label><div class="row"><button class="au-btn" type="submit">이름 저장</button></div><div class="au-msg"></div></form>' +
      '<form class="au-f au-sec" data-f="pw"><b>비밀번호 바꾸기</b>' +
      '<label>지금 비밀번호<input name="old" type="password" autocomplete="current-password" required></label>' +
      '<label>새 비밀번호 (8자 이상)<input name="pw" type="password" autocomplete="new-password" required></label>' +
      '<label>새 비밀번호 확인<input name="pw2" type="password" autocomplete="new-password" required></label>' +
      '<div class="au-msg"></div><div class="row"><button class="au-btn pri" type="submit">비밀번호 바꾸기</button></div></form>' +
      '<div class="au-sec au-f"><div class="row" style="justify-content:space-between"><button type="button" class="au-link" data-go="sec">비밀번호 보호 방식</button><button type="button" class="au-btn" data-a="out">로그아웃</button></div></div>' +
      '<details class="au-sec au-wd"><summary>회원 탈퇴</summary>' +
      '<p class="sub" style="margin:8px 0">탈퇴하면 이 계정으로 다시 로그인할 수 없고, <b>같은 아이디로 다시 가입할 수도 없습니다</b>.</p>' +
      '<form class="au-f" data-f="wd"><label>비밀번호 확인<input name="pw" type="password" autocomplete="current-password" required></label>' +
      '<label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" name="ok" required style="width:auto"> 위 내용을 확인했습니다.</label>' +
      '<div class="au-msg"></div><div class="row"><button class="au-btn au-danger" type="submit">탈퇴하기</button></div></form></details>');
    box.querySelector("[data-f=name]").onsubmit = async function (e) {
      e.preventDefault(); const m = e.target.querySelector(".au-msg");
      try { await get(cur).setName(e.target.name.value.trim()); m.className = "au-msg ok"; m.textContent = "저장했습니다."; headerButton(); } catch (err) { m.className = "au-msg"; m.textContent = friendly(err); }
    };
    box.querySelector("[data-f=pw]").onsubmit = async function (e) {
      e.preventDefault(); const f = e.target, m = f.querySelector(".au-msg");
      m.className = "au-msg";
      if (f.pw.value.length < 8) { m.textContent = "새 비밀번호는 8자 이상이어야 합니다."; return; }
      if (f.pw.value !== f.pw2.value) { m.textContent = "새 비밀번호 확인이 다릅니다."; return; }
      m.textContent = "바꾸는 중…";
      try { await get(cur).changePassword(f.old.value, f.pw.value); f.old.value = f.pw.value = f.pw2.value = ""; m.className = "au-msg ok"; m.textContent = "비밀번호를 바꿨습니다."; }
      catch (err) { m.textContent = friendly(err); }
    };
    box.querySelector("[data-go=sec]").onclick = security;
    box.querySelector("[data-a=out]").onclick = signOut;
    box.querySelector("[data-f=wd]").onsubmit = async function (e) {
      e.preventDefault(); const f = e.target, m = f.querySelector(".au-msg");
      if (!confirm("정말 탈퇴할까요? 되돌릴 수 없습니다.")) return;
      m.className = "au-msg"; m.textContent = "탈퇴 처리 중…";
      try {
        await get(cur).withdraw(f.pw.value);
        try { localStorage.removeItem(LS_PROV); } catch (err) {  }
        alert("탈퇴했습니다. 그동안 이용해 주셔서 감사합니다.");
        close(); location.reload();
      } catch (err) { m.textContent = friendly(err); }
    };
  }

  async function signOut() {
    for (const k of Object.keys(inst)) { try { await inst[k].signOut(); } catch (e) {  } }
    cur = null;
    close(); location.replace(location.pathname + location.search);
  }

  function security() {
    const box = show((gateOn() ? BACK : "") + "<h2>비밀번호 보호 방식</h2>" +
      '<ol class="au-steps">' +
      "<li>입력한 비밀번호는 HTTPS(TLS)로 암호화되어 <b>로그인 서버(Supabase 또는 Firebase)</b>로만 갑니다. 이 사이트와 관리자에게는 전달되지 않습니다.</li>" +
      "<li>로그인 서버는 비밀번호 원문을 저장하지 않습니다. 계정마다 다른 임의의 값(<b>salt</b>)을 붙여 <b>일방향 해시</b>(Supabase: bcrypt, Firebase: scrypt)로 바꾼 값만 저장합니다.</li>" +
      "<li>해시는 되돌릴 수 없어 <b>관리자를 포함해 누구도</b> 원래 비밀번호를 알 수 없습니다. 로그인할 때는 입력한 비밀번호를 같은 방법으로 해시해 저장된 값과 같은지만 비교합니다.</li>" +
      "<li>관리자 화면에는 비밀번호 항목이 없습니다. 관리자는 가입 승인만 할 수 있고, 응시 기록도 볼 수 없습니다(본인만 읽고 쓰도록 서버 규칙으로 막혀 있습니다).</li>" +
      "</ol>" +
      '<div class="au-sec"><b>직접 확인해 보기</b><p class="sub" style="margin:4px 0 8px">아무 글자나 넣어 보세요. 이 브라우저 안에서만 계산하며 어디에도 보내지 않습니다(설명용 예시로, 실제 서버의 계산 방식이나 값과는 다릅니다).</p>' +
      '<div class="au-f"><label>예시 비밀번호<input name="demo" type="text" autocomplete="off" placeholder="예: apple123"></label></div>' +
      '<div class="au-demo" style="margin-top:8px"></div></div>');
    wireBack(box);
    const inp = box.querySelector("[name=demo]"), out = box.querySelector(".au-demo");
    const hex = (u) => Array.from(u).map((b) => b.toString(16).padStart(2, "0")).join("");
    async function run() {
      const pw = inp.value;
      if (!pw) { out.innerHTML = "입력하면 저장되는 형태가 여기에 나옵니다."; return; }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
      const t0 = performance.now();
      const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: 100000 }, base, 256));
      const ms = Math.round(performance.now() - t0);
      out.innerHTML = "① 비밀번호: <code>" + esc(pw.replace(/./g, "•")) + "</code> (원문은 저장하지 않음)<br>" +
        "② 이 계정만의 salt(임의 값): <code>" + hex(salt) + "</code><br>" +
        "③ 해시를 10만 번 반복(느리게 만들어 무작위 대입을 어렵게 함, " + ms + "ms): <code>" + hex(bits) + "</code><br>" +
        "④ 서버에는 ②와 ③만 저장됩니다. 같은 비밀번호라도 salt가 달라 결과가 매번 다릅니다 — 다시 입력해 보세요.";
    }
    inp.addEventListener("input", run); run();
  }

  window.QuizAuth = {
    enabled: function () { return !!CFG; },
    providers: providers,
    names: NAMES,
    init: async function () { const p = await init(); headerButton(); if (p && !p.approved) watchApproval(); return p; },
    user: me,
    isAdmin: function () { const p = me(); return !!(p && p.isAdmin && p.approved); },
    moreKey: async function () {
      if (!cur || !me()) return null;
      if (cur === "mock") return me().isAdmin ? localStorage.getItem("mq_mock_more") : null;
      for (let i = 0; i < 2; i++) try { const f = await get(cur).store.read("keys/more"); return f && f.data && f.data.k || null; } catch (e) {  }
      return null;
    },
    contentKey: function () { return cur ? get(cur).contentKey() : Promise.resolve(null); },
    edits: async function () {
      const x = cur ? get(cur) : null;
      if (!x || !x.edits) return { rows: [] };
      try {
        return { rows: await Promise.race([x.edits(), new Promise((_, no) => setTimeout(() => no(new Error("시간 초과")), 8000))]) };
      } catch (e) {
        const m = String((e && e.message) || e);
        return { rows: [], error: m, missing: /^(42P01|PGRST205)$/.test((e && e.code) || "") };
      }
    },
    closeTop: closeTop,
    editImage: function (id) {
      if (!imgs[id]) { imgs[id] = get(cur).editOne("img:" + id).then(function (d) { return window.QUIZ_ROW ? window.QUIZ_ROW.open(d) : d; }).then(function (d) { if (!d) throw new Error("그림 없음"); return d.url; }); imgs[id].catch(function () { delete imgs[id]; }); }
      return imgs[id];
    },
    filePart: function (p) { return get(cur).filePart(p); },
    pub: async function () {
      const ps = CFG ? CFG.providers || {} : {};
      if (ps.mock) { const e = (JSON.parse(localStorage.getItem("mq_mock_db") || "{}").edits || {}).pub; return e ? e.data : null; }
      if (!ps.supabase) return undefined;
      const r = await fetch(ps.supabase.url + "/rest/v1/site_edits?id=eq.pub&select=data", { headers: { apikey: ps.supabase.anonKey } });
      if (!r.ok) return undefined;
      const j = await r.json();
      return j.length ? j[0].data : null;
    },
    store: function () { return cur && me() ? get(cur).store : null; },
    login: login, signup: signup, account: account, pending: pending, security: security, signOut: signOut, gate: gate,
    headerButton: headerButton,
    logPrint: function (e) { if (!cur || !me()) return; get(cur).logPrint(e).catch(function () {  }); },
    admin: {
      session: async function (name) { const x = get(name); const p = x.profile() || await x.init(); return p && p.isAdmin && p.approved ? p : null; },
      signIn: async function (name, id, pw) { const p = await get(name).signIn(id, pw); if (!p || !p.isAdmin) throw new Error("이 방식의 관리자 계정이 아닙니다."); return p; },
      listUsers: (name) => get(name).admin.listUsers(),
      setApproved: (name, uid, v) => get(name).admin.setApproved(uid, v),
      purge: (name, uid) => get(name).admin.purge(uid),
      getAutoApprove: (name) => get(name).admin.getAutoApprove(),
      setAutoApprove: (name, v) => get(name).admin.setAutoApprove(v),
      listPrintLogs: (name) => get(name).admin.listPrintLogs(),
      listRequests: (name) => get(name).admin.listRequests(),
      makeResetCode: (name, id) => get(name).admin.makeResetCode(id),
      closeRequest: (name, id) => get(name).admin.closeRequest(id),
      saveEdit: async (id, v, ver, sid) => get(cur).admin.saveEdit(id, window.QUIZ_ROW ? await window.QUIZ_ROW.seal(id, v, sid) : v, ver),
      editLog: async () => { const l = await get(cur).admin.editLog(); if (window.QUIZ_ROW) for (const r of l) r.data = await window.QUIZ_ROW.open(r.data); return l; },
      filePut: (p, u8) => get(cur).admin.filePut(p, u8),
      fileDel: (ps) => get(cur).admin.fileDel(ps)
    }
  };
})();
