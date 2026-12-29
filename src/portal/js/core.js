/* ==========================================================================
   InuYasha Official Portal — Shared Core SDK (src/portal/js/core.js)
   Multi-cluster S1/S2/S3 discovery, 60s cached overview loader,
   unified SSO with /nap.html (sessionStorage "inu_pay_session"),
   HTML escaping, formatting, and toast notifications.
   ========================================================================== */
(function (global) {
  "use strict";

  const SESSION_KEY = "inu_pay_session";
  const OVERVIEW_SESSION_KEY = "inu_portal_overview_cache";
  const OVERVIEW_TTL_MS = 45_000;

  const DEFAULT_PRIMARY_API =
    (global.__INU_API_BASE__ && String(global.__INU_API_BASE__).trim()) ||
    (/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)
      ? location.origin
      : "https://inuyasha-server.onrender.com");

  const FALLBACK_CLUSTERS = [
    { id: 1, name: "S1 - Thiết Toái Nha", apiUrl: "https://inuyasha-server.onrender.com" },
    { id: 2, name: "S2 - Thiên Sinh Nha", apiUrl: "https://s2.khuyendaxoa.com" },
    { id: 3, name: "S3 - Tùng Vân Nha", apiUrl: "https://s3.khuyendaxoa.com" },
  ];

  const $ = (id) => document.getElementById(id);

  function normApi(url) {
    return String(url || "").trim().replace(/\/+$/, "");
  }

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtNum(n) {
    const num = Number(n || 0);
    if (!Number.isFinite(num)) return "0";
    return Math.trunc(num).toLocaleString("vi-VN");
  }

  function fmtVnd(n) {
    return fmtNum(n) + " đ";
  }

  function fmtTs(sec) {
    const s = Number(sec || 0);
    if (!s) return "--";
    try {
      const d = new Date(s > 1e12 ? s : s * 1000);
      return d.toLocaleString("vi-VN", {
        hour12: false,
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "--";
    }
  }

  function toast(msg, kind = "info") {
    let box = $("toast-container");
    if (!box) {
      box = document.createElement("div");
      box.id = "toast-container";
      box.setAttribute("aria-live", "polite");
      document.body.appendChild(box);
    }
    const el = document.createElement("div");
    el.className = "toast" + (kind === "ok" ? " toast-ok" : kind === "err" ? " toast-err" : "");
    el.textContent = String(msg || "");
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 3600);
  }

  async function fetchJson(baseUrl, path, opts = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 10000);
    try {
      const headers = Object.assign({ Accept: "application/json" }, opts.headers || {});
      let body = opts.body;
      if (body && typeof body === "object" && !(body instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(body);
      }
      const res = await fetch(normApi(baseUrl) + path, {
        method: opts.method || "GET",
        headers,
        body,
        signal: ctrl.signal,
      });
      const text = await res.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { ok: false, error: `HTTP ${res.status}` };
      }
      return { ok: res.ok && data.ok !== false, status: res.status, data };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        data: {
          ok: false,
          error: err?.name === "AbortError" ? "Máy chủ phản hồi chậm, vui lòng thử lại." : String(err?.message || err),
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  let _clustersPromise = null;
  async function discoverClusters(force = false) {
    if (_clustersPromise && !force) return _clustersPromise;
    _clustersPromise = (async () => {
      const primary = normApi(DEFAULT_PRIMARY_API);
      const map = new Map();
      const isTrustedApiOrigin = (rawUrl) => {
        try {
          const u = new URL(rawUrl);
          if (u.origin === location.origin) return true;
          if (/^(localhost|127\.0\.0\.1)$/i.test(u.hostname)) return true;
          return u.protocol === "https:" && (/^inuyasha-server(?:-[a-z0-9-]+)?\.onrender\.com$/i.test(u.hostname) || /^s[1-9]\d*\.khuyendaxoa\.com$/i.test(u.hostname));
        } catch {
          return false;
        }
      };
      const addCluster = (apiUrl, id, name) => {
        const clean = normApi(apiUrl);
        if (!clean || !isTrustedApiOrigin(clean)) return;
        // Một máy chủ có thể có nhiều địa chỉ (S1: Render và VPS): cùng số máy chủ thì chỉ giữ địa chỉ đầu, lấy thêm tên
        const sid = Number(id) || 0;
        if (sid && !map.has(clean)) {
          for (const known of map.values()) {
            if (!known.serverIds.has(sid)) continue;
            if (name && !known.name) known.name = name;
            return;
          }
        }
        if (!map.has(clean)) {
          map.set(clean, { apiUrl: clean, serverIds: new Set(), name: name || "" });
        }
        const entry = map.get(clean);
        if (id) entry.serverIds.add(Number(id));
        if (name && !entry.name) entry.name = name;
      };

      addCluster(primary, 1, "");

      try {
        const r = await fetchJson(primary, "/api/serverlist", { timeoutMs: 7000 });
        const rawList =
          r.data?.Data?.Server ||
          r.data?.ServerList ||
          r.data?.Value?.ServerList ||
          r.data?.servers ||
          (Array.isArray(r.data) ? r.data : []);
        if (Array.isArray(rawList)) {
          for (const s of rawList) {
            const url = s.ApiUrl || s.apiUrl || s.ServerUrl || s.url || primary;
            const sid = Number(s.ServerID || s.ServerId || s.Id || s.id || 0);
            const sname = String(s.ServerName || s.Name || s.name || "");
            addCluster(url, sid, sname);
          }
        }
      } catch {}

      if (!/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) {
        for (const fb of FALLBACK_CLUSTERS) {
          addCluster(fb.apiUrl, fb.id, fb.name);
        }
      }

      return Array.from(map.values()).map((c) => ({
        apiUrl: c.apiUrl,
        name: c.name || (c.serverIds.size ? `S${Math.min(...c.serverIds)}` : ""),
        serverIds: Array.from(c.serverIds).sort((a, b) => a - b),
      }));
    })();
    return _clustersPromise;
  }

  async function loadMergedOverview(opts = {}) {
    const force = Boolean(opts.force);
    if (!force) {
      try {
        const cached = JSON.parse(sessionStorage.getItem(OVERVIEW_SESSION_KEY) || "null");
        if (cached && cached.ts && Date.now() - cached.ts < OVERVIEW_TTL_MS && cached.data) {
          return cached.data;
        }
      } catch {}
    }

    const clusters = await discoverClusters();
    const results = await Promise.all(
      clusters.map(async (cl) => {
        const res = await fetchJson(cl.apiUrl, "/api/portal/overview?limit=20", { timeoutMs: 9000 });
        return { cluster: cl, res };
      })
    );

    const primaryHit = results.find((x) => x.res.ok && x.res.data?.ok);
    if (!primaryHit) {
      return { ok: false, version: "", stats: { totalPlayers: 0, totalOnline: 0, totalServers: 0 }, servers: [], events: [], notices: [], leaderboard: { fap: [], lv: [] } };
    }

    const serverMap = new Map();
    for (const s of Array.isArray(primaryHit.res.data.servers) ? primaryHit.res.data.servers : []) {
      serverMap.set(Number(s.id), Object.assign({ online: true }, s));
    }

    let totalPlayers = 0;
    let totalOnline = 0;
    const events = [];
    const notices = [];
    const seenEvent = new Set();
    const seenNotice = new Set();
    const fapRows = [];
    const lvRows = [];
    const seenPid = new Set();

    for (const hit of results) {
      if (!hit.res.ok || !hit.res.data?.ok) continue;
      const d = hit.res.data;
      totalPlayers += Number(d.stats?.totalPlayers || 0);
      totalOnline += Number(d.stats?.activeRecent || 0);
      for (const s of Array.isArray(d.servers) ? d.servers : []) {
        if (!serverMap.has(Number(s.id))) {
          serverMap.set(Number(s.id), Object.assign({ online: true }, s));
        }
      }
      for (const ev of Array.isArray(d.events) ? d.events : []) {
        const ek = `${ev.id || ev.eventId || ""}|${ev.name || ev.title || ""}|${ev.startTime || ""}|${ev.endTime || ""}`;
        if (seenEvent.has(ek)) continue;
        seenEvent.add(ek);
        events.push(Object.assign({ clusterApi: normApi(hit.cluster.apiUrl) }, ev));
      }
      for (const nt of Array.isArray(d.notices) ? d.notices : []) {
        const nk = `${nt.id || ""}|${nt.title || ""}|${String(nt.content || "").slice(0, 80)}`;
        if (seenNotice.has(nk)) continue;
        seenNotice.add(nk);
        notices.push(Object.assign({ clusterApi: normApi(hit.cluster.apiUrl) }, nt));
      }
      const mergeLb = (arr, target, prefix) => {
        for (const row of Array.isArray(arr) ? arr : []) {
          const uniq = `${prefix}:${row.playerId}:${row.serverId}`;
          if (seenPid.has(uniq)) continue;
          seenPid.add(uniq);
          target.push(row);
        }
      };
      mergeLb(d.leaderboard?.fap, fapRows, "fap");
      mergeLb(d.leaderboard?.lv, lvRows, "lv");
    }

    const servers = Array.from(serverMap.values()).sort((a, b) => a.id - b.id);
    const merged = {
      ok: true,
      version: primaryHit.res.data.version || "",
      stats: {
        totalPlayers,
        totalOnline: Math.max(totalOnline, servers.length),
        totalServers: servers.length || 3,
      },
      servers,
      events,
      notices,
      giftcodes: Array.isArray(primaryHit.res.data.giftcodes) ? primaryHit.res.data.giftcodes : [],
      leaderboard: {
        fap: fapRows.sort((a, b) => (b.fap - a.fap) || (b.lv - a.lv)),
        lv: lvRows.sort((a, b) => (b.lv - a.lv) || (b.fap - a.fap)),
      },
    };

    try {
      sessionStorage.setItem(OVERVIEW_SESSION_KEY, JSON.stringify({ ts: Date.now(), data: merged }));
    } catch {}
    return merged;
  }

  /* ---------- Unified SSO Session (shared with /nap.html) ---------- */
  let _memSession = null;

  function normalizeSessionObj(saved) {
    if (!saved || !saved.payToken) return null;
    return {
      payToken: saved.payToken,
      clusterTokens: saved.clusterTokens || {},
      account: saved.account || "",
      accountId: saved.accountId || "",
      profile: Object.assign({ email: "", phone: "", createdAt: 0, lastLoginAt: 0 }, saved.profile || {}),
      characters: Array.isArray(saved.characters) ? saved.characters : [],
      selectedPlayerId: saved.selectedPlayerId || saved.characters?.[0]?.playerId || "",
      selectedCharKey: saved.selectedCharKey || "",
      config: saved.config || null,
      configsByApi: saved.configsByApi || {},
    };
  }

  function readSession() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
      const norm = normalizeSessionObj(saved);
      if (norm) {
        _memSession = norm;
        return norm;
      }
    } catch {}
    return _memSession;
  }

  function writeSession(sess) {
    _memSession = normalizeSessionObj(sess);
    try {
      if (!_memSession) {
        sessionStorage.removeItem(SESSION_KEY);
      } else {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(_memSession));
      }
    } catch {}
    global.dispatchEvent(new CustomEvent("inu:session-change", { detail: _memSession }));
  }

  function clearSession() {
    writeSession(null);
  }

  const TRUSTED_API_ORIGINS = new Set([
    "https://inuyasha-server.onrender.com",
    "https://inuyasha-server-2.onrender.com",
    "https://inuyasha-server-s3.onrender.com",
    "https://s1.khuyendaxoa.com",
    "https://s2.khuyendaxoa.com",
    "https://s3.khuyendaxoa.com",
  ]);

  function isTrustedApiOrigin(url, extraClusters = []) {
    try {
      const origin = new URL(String(url || "").trim()).origin;
      if (TRUSTED_API_ORIGINS.has(origin)) return true;
      for (const cl of Array.isArray(extraClusters) ? extraClusters : []) {
        try {
          if (cl?.apiUrl && new URL(String(cl.apiUrl)).origin === origin) return true;
        } catch {}
      }
    } catch {}
    return false;
  }

  global.InuPortal = {
    DEFAULT_PRIMARY_API,
    $,
    normApi,
    escHtml,
    fmtNum,
    fmtVnd,
    fmtTs,
    toast,
    fetchJson,
    discoverClusters,
    loadMergedOverview,
    readSession,
    writeSession,
    clearSession,
    isTrustedApiOrigin,
  };
})(window);
