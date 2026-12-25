const CITIES = [
  { id: "shiraz", name: "شیراز", en: "Shiraz", lat: 29.5918, lon: 52.5837, icao: "OISS", stationFa: "فرودگاه شهید دستغیب شیراز", stationEn: "Shiraz Intl Airport" },
  { id: "marvdasht", name: "مرودشت", en: "Marvdasht", lat: 29.8742, lon: 52.8025, icao: "OISS", stationFa: "ایستگاه مرودشت / OISS", stationEn: "Marvdasht / OISS" },
  { id: "jahrom", name: "جهرم", en: "Jahrom", lat: 28.5, lon: 53.5605, icao: "OISJ", stationFa: "فرودگاه جهرم", stationEn: "Jahrom Airport" },
  { id: "fasa", name: "فسا", en: "Fasa", lat: 28.9383, lon: 53.6482, icao: "OISF", stationFa: "فرودگاه فسا", stationEn: "Fasa Airport" },
  { id: "kazerun", name: "کازرون", en: "Kazerun", lat: 29.6195, lon: 51.6541, icao: "OISS", stationFa: "ایستگاه کازرون / OISS", stationEn: "Kazerun / OISS" },
  { id: "darab", name: "داراب", en: "Darab", lat: 28.7519, lon: 54.5444, icao: "OISD", stationFa: "فرودگاه داراب", stationEn: "Darab Airport" },
  { id: "firuzabad", name: "فیروزآباد", en: "Firuzabad", lat: 28.8438, lon: 52.5707, icao: "OISS", stationFa: "ایستگاه فیروزآباد", stationEn: "Firuzabad Station" },
  { id: "lar", name: "لار", en: "Lar", lat: 27.6835, lon: 54.3414, icao: "OISL", stationFa: "فرودگاه لارستان", stationEn: "Larestan Airport" },
  { id: "abadeh", name: "آباده", en: "Abadeh", lat: 31.1608, lon: 52.6506, icao: "OISA", stationFa: "فرودگاه آباده", stationEn: "Abadeh Airport" },
  { id: "nurabad", name: "نورآباد", en: "Nurabad", lat: 30.1141, lon: 51.5217, icao: "OISS", stationFa: "ایستگاه ممسنی", stationEn: "Mamasani Station" },
  { id: "neyriz", name: "نی‌ریز", en: "Neyriz", lat: 29.1988, lon: 54.3278, icao: "OISD", stationFa: "ایستگاه نی‌ریز", stationEn: "Neyriz Station" },
  { id: "eqlid", name: "اقلید", en: "Eqlid", lat: 30.892, lon: 52.6844, icao: "OISA", stationFa: "ایستگاه اقلید", stationEn: "Eqlid Station" },
  { id: "estahban", name: "استهبان", en: "Estahban", lat: 29.1265, lon: 54.0419, icao: "OISF", stationFa: "ایستگاه استهبان", stationEn: "Estahban Station" },
  { id: "gerash", name: "گراش", en: "Gerash", lat: 27.6652, lon: 54.1371, icao: "OISL", stationFa: "ایستگاه گراش", stationEn: "Gerash Station" },
  { id: "lamerd", name: "لامرد", en: "Lamerd", lat: 27.3339, lon: 53.1789, icao: "OISR", stationFa: "فرودگاه لامرد", stationEn: "Lamerd Airport" },
  { id: "sepidan", name: "سپیدان", en: "Sepidan", lat: 30.2606, lon: 51.9839, icao: "OISS", stationFa: "ایستگاه کوهستانی سپیدان", stationEn: "Sepidan Highland" },
];

const CITY_ID_SET = new Set(CITIES.map((c) => c.id));
const ALLOWED_ICAOS = new Set(["OISS", "OISF", "OISJ", "OISA", "OISD", "OISL", "OISR"]);
const CACHE_TTL_MS = 15 * 60 * 1000;
const METAR_CACHE_TTL_SEC = 300;
const FORECAST_CACHE_TTL_SEC = 600;
const AQI_CACHE_TTL_SEC = 900;
const HISTORY_TTL_MS = 6 * 60 * 60 * 1000;
const HISTORY_CACHE_TTL_SEC = 21600;
const MAX_POST_BYTES = 15360;
const EDGE_CACHE_KEY = "https://cache.tatilifars.internal/weather-v24";
const EDGE_FORECAST_KEY = "https://cache.tatilifars.internal/upstream-forecast-v3";
const EDGE_AQI_KEY = "https://cache.tatilifars.internal/upstream-aqi-v2";
const EDGE_METAR_KEY = "https://cache.tatilifars.internal/upstream-metar-v2";
const KV_DATA_KEY = "miniapp_data_v24";
const KV_NOTICE_KEY = "miniapp_notice_v1";
const KV_USERS_KEY = "miniapp_users_v1";
const ADMIN_MAX_FAILS = 5;
const ADMIN_LOCK_MS = 15 * 60 * 1000;
const ADMIN_SESSION_MS = 30 * 60 * 1000;

const memRateMap = new Map();
const memBruteMap = new Map();
const memHistoryMap = new Map();
let memWeatherCache = null;
let inFlightWeather = null;
let memNotice = null;
let memUsersStats = null;
let isolateReqCount = 0;

function numOr(v, fallback = 0) {
  const n = typeof v === "number" ? v : (v !== null && v !== undefined && v !== "" ? Number(v) : NaN);
  return Number.isFinite(n) ? n : fallback;
}
function safeStr(v, fallback = "", maxLen = 120) {
  return typeof v === "string" ? v.slice(0, maxLen) : fallback;
}
function safeInlineJson(val) {
  return JSON.stringify(val)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
async function readJsonLimited(request, maxBytes = MAX_POST_BYTES) {
  const cl = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(cl) && cl > maxBytes) return { ok: false, tooLarge: true, data: null };
  try {
    const raw = await request.text();
    if (raw.length > maxBytes) return { ok: false, tooLarge: true, data: null };
    const byteLen = new TextEncoder().encode(raw).byteLength;
    if (byteLen > maxBytes) return { ok: false, tooLarge: true, data: null };
    const data = JSON.parse(raw);
    return { ok: true, tooLarge: false, data: (data && typeof data === "object" && !Array.isArray(data)) ? data : null };
  } catch {
    return { ok: false, tooLarge: false, data: null };
  }
}

function isValidWeatherPayload(data) {
  if (!data || !Array.isArray(data.cities) || data.cities.length !== CITIES.length) return false;
  return data.cities.every((c) =>
    c &&
    typeof c.id === "string" &&
    CITY_ID_SET.has(c.id) &&
    Number.isFinite(c.temp) &&
    Array.isArray(c.hourly) &&
    c.hourly.length >= 12 &&
    Array.isArray(c.daily) &&
    c.daily.length >= 5
  );
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function bufToHex(buffer) { return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function sha256Hex(str) { return bufToHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(str || "")))); }
async function hmacSha256Raw(keyData, message) {
  const rawKey = typeof keyData === "string" ? new TextEncoder().encode(keyData) : keyData;
  const cryptoKey = await crypto.subtle.importKey("raw", rawKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
}
async function getClientFingerprint(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "0.0.0.0";
  const ua = (request.headers.get("User-Agent") || "").slice(0, 160);
  return (await sha256Hex(`${ip}|${ua}`)).slice(0, 20);
}
async function createBoundToken(secret, scope, fp, ttlMs) {
  if (!secret) return "";
  const exp = Date.now() + ttlMs;
  const sig = bufToHex(await hmacSha256Raw(secret, `${scope}:${fp}:${exp}`)).slice(0, 32);
  return `${exp}.${sig}`;
}
async function verifyBoundToken(secret, scope, fp, token) {
  if (!secret || !token || !token.includes(".")) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]), sig = parts[1];
  if (!exp || Date.now() > exp) return false;
  const expected = bufToHex(await hmacSha256Raw(secret, `${scope}:${fp}:${exp}`)).slice(0, 32);
  return timingSafeEqual(sig, expected);
}
async function verifyTelegramInitData(initData, botToken) {
  if (!initData || typeof initData !== "string" || initData.length > 4096 || !botToken) return { valid: false, userId: null };
  try {
    const params = new URLSearchParams(initData);
    const hash = (params.get("hash") || "").trim().toLowerCase();
    const authDate = Number(params.get("auth_date") || "0");
    if (!/^[a-f0-9]{64}$/.test(hash) || !Number.isFinite(authDate) || authDate <= 0 || Math.abs(Math.floor(Date.now() / 1000) - authDate) > 7200) return { valid: false, userId: null };
    let userId = null;
    try { const u = JSON.parse(params.get("user") || "{}"); if (u && (typeof u.id === "number" || typeof u.id === "string")) userId = String(u.id).replace(/[^\d]/g, "").slice(0, 20) || null; } catch {}
    params.delete("hash");
    const dcs = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
    const secretKey = await hmacSha256Raw("WebAppData", botToken);
    return { valid: timingSafeEqual(bufToHex(await hmacSha256Raw(secretKey, dcs)), hash), userId };
  } catch { return { valid: false, userId: null }; }
}
function checkRateLimit(key, maxPerMin = 45) {
  const now = Date.now();
  if (memRateMap.size > 600) memRateMap.clear();
  const rec = memRateMap.get(key) || { count: 0, ts: now };
  if (now - rec.ts > 60000) { rec.count = 1; rec.ts = now; } else rec.count += 1;
  memRateMap.set(key, rec);
  return rec.count <= maxPerMin;
}
async function loadUsersStats(env) {
  if (memUsersStats) return memUsersStats;
  const fallback = { tg: {}, bale: {}, webVisits: 0 };
  if (env.BOT_KV) {
    try {
      const raw = await env.BOT_KV.get(KV_USERS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        memUsersStats = { tg: p.tg || {}, bale: p.bale || {}, webVisits: Number(p.webVisits || 0) };
        return memUsersStats;
      }
    } catch {}
  }
  memUsersStats = fallback;
  return memUsersStats;
}
async function trackUserVisit(env, platform, rawUid) {
  const stats = await loadUsersStats(env);
  let changed = false;
  const now = Math.floor(Date.now() / 1000);
  if (platform === "tg" || platform === "bale") {
    const uid = String(rawUid || "").replace(/[^\d]/g, "").slice(0, 20);
    if (uid) {
      const bucket = stats[platform], prev = bucket[uid] || 0;
      if (!prev || now - prev > 3600) {
        if (Object.keys(bucket).length < 5000 || bucket[uid]) { bucket[uid] = now; changed = true; }
      }
    }
  } else if (platform === "web") { stats.webVisits = (stats.webVisits || 0) + 1; changed = true; }
  if (changed && env.BOT_KV) { try { await env.BOT_KV.put(KV_USERS_KEY, JSON.stringify(stats)); } catch {} }
  return stats;
}
function summarizeUsersStats(stats) {
  const tgIds = Object.keys(stats?.tg || {}).sort((a, b) => (stats.tg[b] || 0) - (stats.tg[a] || 0));
  const baleIds = Object.keys(stats?.bale || {}).sort((a, b) => (stats.bale[b] || 0) - (stats.bale[a] || 0));
  return { tgCount: tgIds.length, baleCount: baleIds.length, totalUsers: tgIds.length + baleIds.length, webVisits: Number(stats?.webVisits || 0), tgIds: tgIds.slice(0, 300), baleIds: baleIds.slice(0, 300) };
}
function isAdminNumericId(cfg, uid) { return Boolean(cfg.ADMIN_IDS.length && uid && cfg.ADMIN_IDS.includes(String(uid).trim())); }
async function getAdminLockState(env, ip) {
  const key = `adm_bf:${(await sha256Hex(ip)).slice(0, 24)}`, now = Date.now();
  if (env.BOT_KV) {
    try {
      const raw = await env.BOT_KV.get(key);
      if (raw) {
        const p = JSON.parse(raw);
        if (p.lockUntil && p.lockUntil > now) return { locked: true, retrySec: Math.ceil((p.lockUntil - now) / 1000), key, fails: p.fails || 0 };
        return { locked: false, retrySec: 0, key, fails: p.fails || 0 };
      }
      return { locked: false, retrySec: 0, key, fails: 0 };
    } catch {}
  }
  const rec = memBruteMap.get(key);
  if (rec && rec.lockUntil > now) return { locked: true, retrySec: Math.ceil((rec.lockUntil - now) / 1000), key, fails: rec.fails };
  return { locked: false, retrySec: 0, key, fails: rec ? rec.fails : 0 };
}
async function recordAdminFail(env, state) {
  const fails = (state.fails || 0) + 1;
  const rec = { fails, lockUntil: fails >= ADMIN_MAX_FAILS ? Date.now() + ADMIN_LOCK_MS : 0 };
  if (memBruteMap.size > 300) memBruteMap.clear();
  memBruteMap.set(state.key, rec);
  if (env.BOT_KV) { try { await env.BOT_KV.put(state.key, JSON.stringify(rec), { expirationTtl: 900 }); } catch {} }
  return rec;
}
async function clearAdminFails(env, key) {
  memBruteMap.delete(key);
  if (env.BOT_KV) { try { await env.BOT_KV.delete(key); } catch {} }
}
function securityHeaders(extra = {}) {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=()",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    ...extra,
  };
}
function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: securityHeaders({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders }) });
}
function getConfig(env) {
  const botToken = String(env.BOT_TOKEN || "").trim(), baleToken = String(env.BALE_TOKEN || "").trim();
  const webhookSecret = String(env.WEBHOOK_SECRET || "").trim(), baleSecret = String(env.BALE_WEBHOOK_SECRET || webhookSecret).trim();
  const adminPass = String(env.ADMIN_PASS || "").trim();
  const adminIds = String(env.ADMIN_ID || "").split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
  const signingKey = webhookSecret || botToken || adminPass || "ephemeral-node-key";
  return { BOT_TOKEN: botToken, BALE_TOKEN: baleToken, WEBHOOK_SECRET: webhookSecret, BALE_SECRET: baleSecret, ADMIN_PASS: adminPass, ADMIN_IDS: adminIds, SIGNING_KEY: signingKey, ADMIN_SIGNING_KEY: adminPass ? `${adminPass}:${signingKey}` : "" };
}
async function tg(token, method, body) {
  try { return await (await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(4000) })).json(); } catch { return { ok: false }; }
}
async function baleApi(token, method, body) {
  try { return await (await fetch(`https://tapi.bale.ai/bot${token}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(4000) })).json(); } catch { return { ok: false }; }
}
async function getAdminNotice(env) {
  if (memNotice !== null) return memNotice;
  if (env.BOT_KV) { try { memNotice = (await env.BOT_KV.get(KV_NOTICE_KEY)) || ""; return memNotice; } catch {} }
  memNotice = ""; return "";
}
async function setAdminNotice(env, text) {
  const clean = String(text || "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 180);
  memNotice = clean;
  if (env.BOT_KV) { try { if (clean) await env.BOT_KV.put(KV_NOTICE_KEY, clean); else await env.BOT_KV.delete(KV_NOTICE_KEY); } catch {} }
  return clean;
}

async function cachedUpstreamJson(cacheKey, ttlSec, fetcher, ctx, bypassCache = false) {
  if (!bypassCache && typeof caches !== "undefined" && caches.default) {
    try {
      const hit = await caches.default.match(cacheKey);
      if (hit) {
        const json = await hit.json();
        if (json !== null && json !== undefined) return json;
      }
    } catch {}
  }
  const data = await fetcher();
  if (data !== null && data !== undefined && typeof caches !== "undefined" && caches.default) {
    const putTask = caches.default.put(
      cacheKey,
      new Response(JSON.stringify(data), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${ttlSec}` },
      })
    ).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(putTask);
  }
  return data;
}

async function fetchLiveMetarMap(ctx, bypassCache = false) {
  const map = {};
  try {
    const list = await cachedUpstreamJson(
      EDGE_METAR_KEY,
      METAR_CACHE_TTL_SEC,
      async () => {
        const res = await fetch("https://aviationweather.gov/api/data/metar?ids=OISS,OISF,OISJ,OISA,OISD,OISL,OISR&format=json", {
          headers: { "User-Agent": "TatiliFarsWeather/19.0", "Accept": "application/json" },
          signal: AbortSignal.timeout(2600),
        });
        if (!res.ok) return null;
        const raw = await res.json();
        return Array.isArray(raw) ? raw : null;
      },
      ctx,
      bypassCache
    );
    if (!Array.isArray(list)) return map;
    for (const item of list) {
      if (!item || typeof item !== "object" || typeof item.icaoId !== "string" || !ALLOWED_ICAOS.has(item.icaoId)) continue;
      const wx = safeStr(item.wxString, "", 80), raw = safeStr(item.rawOb, "", 240);
      let overrideCode = null;
      if (/TSGR|GR|GS/.test(wx) || /\b(TSGR|GR|GS)\b/.test(raw)) overrideCode = 96;
      else if (/TS/.test(wx) || /\bTS(RA|SN)?\b/.test(raw)) overrideCode = 95;
      else if (/FZRA|FZDZ|PL/.test(wx) || /\b(-|\+)?(FZRA|FZDZ|PL)\b/.test(raw)) overrideCode = 66;
      else if (/SN|SG/.test(wx) || /\b(-|\+)?(SH)?(SN|SG)\b/.test(raw)) overrideCode = 71;
      else if (/\+RA|\+SHRA/.test(wx) || /\+(SH)?RA/.test(raw)) overrideCode = 65;
      else if (/DZ/.test(wx) || /\b(-|\+)?DZ\b/.test(raw)) overrideCode = 51;
      else if (/RA|SH/.test(wx) || /\b(-|\+)?(SH)?RA/.test(raw)) overrideCode = 61;
      else if (/DS|SS/.test(wx) || /\b(\+|-)?(DS|SS)\b/.test(raw)) overrideCode = 47;
      else if (/HZ|DU|SA|BLDU|BLSA|FU/.test(wx) || /\b(HZ|DU|SA|BLDU|BLSA|FU)\b/.test(raw)) overrideCode = 49;
      else if (/FG|BR/.test(wx) || /\b(FG|BR)\b/.test(raw)) overrideCode = 45;
      map[item.icaoId] = {
        temp: Number.isFinite(item.temp) ? Math.round(item.temp) : null,
        dewp: Number.isFinite(item.dewp) ? Math.round(item.dewp) : null,
        wspd: Number.isFinite(item.wspd) ? Math.round(item.wspd * 1.852) : null,
        wdir: Number.isFinite(Number(item.wdir)) ? ((Math.round(Number(item.wdir)) % 360) + 360) % 360 : null,
        altim: Number.isFinite(item.altim) ? Math.round(item.altim) : null,
        visib: item.visib !== undefined && item.visib !== null ? safeStr(String(item.visib), "", 16) : null,
        cover: safeStr(item.cover || (Array.isArray(item.clouds) && item.clouds[0]?.cover) || "", "", 16),
        obsTime: safeStr(item.reportTime || item.obsTime || "", "", 32),
        raw,
        overrideCode,
      };
    }
  } catch {}
  return map;
}

async function getCity30DayHistory(env, ctx, cityId) {
  const city = CITIES.find((c) => c.id === cityId) || CITIES[0];
  const cachedMem = memHistoryMap.get(city.id);
  if (cachedMem && Date.now() - cachedMem.ts < HISTORY_TTL_MS) return cachedMem.data;
  const endDate = new Date(Date.now() - 86400000), startDate = new Date(endDate.getTime() - 29 * 86400000);
  const fmtIso = (d) => d.toISOString().slice(0, 10);
  const endIso = fmtIso(endDate);
  const edgeHistKey = `https://cache.tatilifars.internal/hist30-v1-${city.id}-${endIso}`;
  if (typeof caches !== "undefined" && caches.default) {
    try {
      const e = await caches.default.match(edgeHistKey);
      if (e) {
        const p = await e.json();
        if (p && Array.isArray(p.days) && p.days.length > 0) {
          if (memHistoryMap.size > 32) memHistoryMap.clear();
          memHistoryMap.set(city.id, { ts: Date.now(), data: p });
          return p;
        }
      }
    } catch {}
  }
  const kvKey = `hist30_v1_${city.id}`;
  if (env.BOT_KV) {
    try {
      const raw = await env.BOT_KV.get(kvKey);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && p.data && Array.isArray(p.data.days) && Date.now() - numOr(p.ts, 0) < HISTORY_TTL_MS) {
          if (memHistoryMap.size > 32) memHistoryMap.clear();
          memHistoryMap.set(city.id, p);
          return p.data;
        }
      }
    } catch {}
  }
  const res = await fetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${city.lat}&longitude=${city.lon}&start_date=${fmtIso(startDate)}&end_date=${endIso}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=Asia%2FTehran`, { signal: AbortSignal.timeout(5500) });
  if (!res.ok) throw new Error("Archive fetch failed");
  const rawJson = await res.json();
  const d = (rawJson && typeof rawJson === "object" && rawJson.daily && typeof rawJson.daily === "object") ? rawJson.daily : {};
  const times = Array.isArray(d.time) ? d.time : [];
  const highs = Array.isArray(d.temperature_2m_max) ? d.temperature_2m_max : [];
  const lows = Array.isArray(d.temperature_2m_min) ? d.temperature_2m_min : [];
  const rains = Array.isArray(d.precipitation_sum) ? d.precipitation_sum : [];
  if (!times.length) throw new Error("Archive empty");
  const validHighs = highs.filter((v) => Number.isFinite(v));
  const usualHigh = validHighs.length ? Math.round(validHighs.reduce((a, b) => a + b, 0) / validHighs.length) : 15;
  const days = [];
  let totalRain = 0, warmest = { temp: -999, labelFa: "-", labelEn: "-" }, coolest = { temp: 999, labelFa: "-", labelEn: "-" };
  const faShort = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", { day: "numeric", month: "short", timeZone: "Asia/Tehran" });
  const faFull = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Tehran" });
  const enShort = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: "Asia/Tehran" });
  const enFull = new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Tehran" });
  for (let i = 0; i < times.length; i++) {
    const iso = safeStr(times[i], "", 16);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
    const dt = new Date(`${iso}T12:00:00Z`);
    if (Number.isNaN(dt.getTime())) continue;
    const hi = Math.round(numOr(highs[i], usualHigh)), lo = Math.round(numOr(lows[i], hi - 8)), pr = Number(Math.max(0, numOr(rains[i], 0)).toFixed(1));
    totalRain += pr;
    const labelFa = faShort.format(dt), fullFa = faFull.format(dt), labelEn = enShort.format(dt), fullEn = enFull.format(dt);
    if (hi > warmest.temp) warmest = { temp: hi, labelFa, labelEn };
    if (lo < coolest.temp) coolest = { temp: lo, labelFa, labelEn };
    days.push({ iso, labelFa, fullFa, labelEn, fullEn, hi, lo, usual: usualHigh, anom: Number((hi - usualHigh).toFixed(1)), pr });
  }
  if (!days.length) throw new Error("Archive malformed");
  const avgAnom = Number((days.slice(-7).reduce((acc, x) => acc + x.anom, 0) / Math.min(7, days.length)).toFixed(1));
  const payload = { cityId: city.id, cityFa: city.name, cityEn: city.en, usualHigh, avgAnom, totalRain: Number(totalRain.toFixed(1)), warmest, coolest, days };
  const rec = { ts: Date.now(), data: payload };
  if (memHistoryMap.size > 32) memHistoryMap.clear();
  memHistoryMap.set(city.id, rec);
  const persistTasks = [];
  if (typeof caches !== "undefined" && caches.default) {
    persistTasks.push(caches.default.put(edgeHistKey, new Response(JSON.stringify(payload), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${HISTORY_CACHE_TTL_SEC}` } })).catch(() => {}));
  }
  if (env.BOT_KV) persistTasks.push(env.BOT_KV.put(kvKey, JSON.stringify(rec), { expirationTtl: HISTORY_CACHE_TTL_SEC }).catch(() => {}));
  if (persistTasks.length) {
    const all = Promise.all(persistTasks);
    if (ctx?.waitUntil) ctx.waitUntil(all);
  }
  return payload;
}

async function fetchFreshWeatherPayload(ctx, forceRefresh = false) {
  const lats = CITIES.map((c) => c.lat).join(","), lons = CITIES.map((c) => c.lon).join(",");
  const [wRaw, aRaw, metarMap] = await Promise.all([
    cachedUpstreamJson(
      EDGE_FORECAST_KEY,
      FORECAST_CACHE_TTL_SEC,
      async () => {
        const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,precipitation_probability,precipitation,rain,snowfall,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,dew_point_2m,pressure_msl,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,precipitation_hours,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max,sunrise,sunset,daylight_duration,sunshine_duration&timezone=Asia%2FTehran&forecast_days=7`, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
        const json = await res.json();
        if (!json || json.error) throw new Error("Open-Meteo error payload");
        return json;
      },
      ctx,
      forceRefresh
    ),
    cachedUpstreamJson(
      EDGE_AQI_KEY,
      AQI_CACHE_TTL_SEC,
      async () => {
        const res = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lats}&longitude=${lons}&current=us_aqi,european_aqi,pm2_5,pm10,dust,aerosol_optical_depth,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide&hourly=dust,pm10,pm2_5,aerosol_optical_depth,european_aqi&forecast_days=2&timezone=Asia%2FTehran`, { signal: AbortSignal.timeout(4500) });
        if (!res.ok) return null;
        return await res.json();
      },
      ctx,
      forceRefresh
    ).catch(() => null),
    fetchLiveMetarMap(ctx, forceRefresh),
  ]);
  const wList = Array.isArray(wRaw) ? wRaw : [wRaw];
  if (wList.length !== CITIES.length || !Array.isArray(wList[0]?.hourly?.time) || !Array.isArray(wList[0]?.daily?.time)) {
    throw new Error("Incomplete Open-Meteo payload");
  }
  const aList = aRaw ? (Array.isArray(aRaw) ? aRaw : [aRaw]) : [];

  const nowDate = new Date();
  const nowHourIso = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).format(nowDate).replace(" ", "T").replace("T24", "T00").slice(0, 13);
  const faDayFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", { weekday: "long", timeZone: "Asia/Tehran" });
  const enDayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Asia/Tehran" });

  const hTimes0 = wList[0].hourly.time;
  const dTimes0 = wList[0].daily.time.slice(0, 7);
  let baseStartIdx = 0;
  if (hTimes0.length) {
    const f0 = hTimes0.findIndex((t) => typeof t === "string" && t.startsWith(nowHourIso));
    if (f0 >= 0) baseStartIdx = f0;
  }
  const mfSampleIdxs = [];
  const mfTimes = [];
  for (let hi = baseStartIdx; hi < hTimes0.length && mfSampleIdxs.length < 56; hi += 3) {
    const rawT = safeStr(hTimes0[hi], "", 24);
    const isoD = rawT.slice(0, 10);
    const hhmm = rawT.slice(11, 16) || "00:00";
    const dFound = dTimes0.indexOf(isoD);
    const dIdx = dFound >= 0 ? dFound : Math.min(6, Math.max(0, Math.floor(hi / 24)));
    mfSampleIdxs.push(hi);
    mfTimes.push(`${dIdx}|${hhmm}`);
  }

  const citiesData = CITIES.map((c, idx) => {
    const w = wList[idx] && typeof wList[idx] === "object" ? wList[idx] : {};
    const a = aList[idx] && typeof aList[idx] === "object" ? aList[idx] : {};
    const cur = w.current && typeof w.current === "object" ? w.current : {};
    const aCur = a.current && typeof a.current === "object" ? a.current : {};
    const aHourly = a.hourly && typeof a.hourly === "object" ? a.hourly : {};
    const aTimes = Array.isArray(aHourly.time) ? aHourly.time : [];
    const aTimeMap = new Map();
    for (let ai = 0; ai < aTimes.length; ai++) {
      if (typeof aTimes[ai] === "string") aTimeMap.set(aTimes[ai].slice(0, 13), ai);
    }
    const daily = w.daily && typeof w.daily === "object" ? w.daily : {};
    const hourly = w.hourly && typeof w.hourly === "object" ? w.hourly : {};
    const metar = metarMap[c.icao] || {};
    const hTimes = Array.isArray(hourly.time) ? hourly.time : [];
    const dTimes = Array.isArray(daily.time) ? daily.time : [];
    let startIdx = 0;
    if (hTimes.length) { const f = hTimes.findIndex((t) => typeof t === "string" && t.startsWith(nowHourIso)); if (f >= 0) startIdx = f; }
    const nextHours = [];
    for (let i = startIdx; i < Math.min(startIdx + 24, hTimes.length); i++) {
      const hIso = safeStr(hTimes[i], "", 24);
      const aIdx = aTimeMap.has(hIso.slice(0, 13)) ? aTimeMap.get(hIso.slice(0, 13)) : -1;
      let hCode = Math.round(numOr(hourly.weather_code?.[i], 0));
      const hPrecip = Number(Math.max(0, numOr(hourly.precipitation?.[i], 0)).toFixed(1));
      const hRain = Number(Math.max(0, numOr(hourly.rain?.[i], 0)).toFixed(1));
      const hSnow = Number(Math.max(0, numOr(hourly.snowfall?.[i], 0)).toFixed(1));
      const hPop = Math.max(0, Math.min(100, Math.round(numOr(hourly.precipitation_probability?.[i], 0))));
      const hWind = Math.max(0, Math.round(numOr(hourly.wind_speed_10m?.[i], 0)));
      const hGust = Math.max(hWind, Math.round(numOr(hourly.wind_gusts_10m?.[i], hWind)));
      const hDust = aIdx >= 0 ? Math.max(0, Math.round(numOr(aHourly.dust?.[aIdx], 0))) : 0;
      const hPm10 = aIdx >= 0 ? Math.max(0, Math.round(numOr(aHourly.pm10?.[aIdx], 0))) : 0;
      const hAod = aIdx >= 0 ? Number(Math.max(0, numOr(aHourly.aerosol_optical_depth?.[aIdx], 0)).toFixed(2)) : 0;
      const hEaqi = aIdx >= 0 ? Math.max(0, Math.round(numOr(aHourly.european_aqi?.[aIdx], 0))) : 0;
      if (hSnow > 0.05 && (hRain > 0.05 || hPrecip > hSnow * 1.5)) hCode = 66;
      else if (hSnow > 0.05 && hCode <= 3) hCode = hSnow >= 1.5 ? 75 : 71;
      else if (hCode <= 3 && (hRain >= 5 || hPrecip >= 5)) hCode = 65;
      else if (hCode <= 3 && (hRain > 0.05 || hPrecip > 0.05 || hPop >= 75)) hCode = (hRain >= 1.5 || hPrecip >= 1.5) ? 63 : 61;
      else if (hCode <= 3 && (hDust >= 350 || ((hDust >= 120 || hPm10 >= 150 || hAod >= 0.7) && hWind >= 45))) hCode = 47;
      else if (hCode <= 3 && (hDust >= 120 || hPm10 >= 150 || hAod >= 0.7)) hCode = 49;
      const stormRisk = [95, 96, 99].includes(hCode) ? 85 : Math.min(80, Math.round((hPop * 0.45) + (hGust > 35 ? 25 : 0)));
      const hTmp = Math.round(numOr(hourly.temperature_2m?.[i], 0));
      const hDayRaw = hourly.is_day?.[i];
      nextHours.push({
        t: hIso.slice(11, 16) || "00:00",
        tmp: hTmp,
        fl: Math.round(numOr(hourly.apparent_temperature?.[i], hTmp)),
        hum: Math.max(0, Math.min(100, Math.round(numOr(hourly.relative_humidity_2m?.[i], 40)))),
        cld: Math.max(0, Math.min(100, Math.round(numOr(hourly.cloud_cover?.[i], 0)))),
        c: hCode, p: hPop, mm: hPrecip, rn: hRain, sn: hSnow, w: hWind, g: hGust, sr: stormRisk,
        pr: Math.round(numOr(hourly.pressure_msl?.[i], 1015)),
        du: hDust, pm10: hPm10, aod: hAod, eaqi: hEaqi,
        d: (hDayRaw === 0 || hDayRaw === 1) ? hDayRaw : 1,
      });
    }
    const isAirportCity = ["shiraz", "fasa", "jahrom", "abadeh", "darab", "lar", "lamerd"].includes(c.id);
    const hasMetarTemp = isAirportCity && Number.isFinite(metar.temp);
    const modelTemp = Math.round(numOr(cur.temperature_2m, 0));
    const finalTemp = hasMetarTemp ? metar.temp : modelTemp;
    const modelFeels = Math.round(numOr(cur.apparent_temperature, modelTemp));
    const finalFeels = hasMetarTemp ? Math.round(modelFeels + (finalTemp - modelTemp)) : modelFeels;
    const finalWind = Math.max(0, Math.round((isAirportCity && Number.isFinite(metar.wspd)) ? metar.wspd : numOr(cur.wind_speed_10m, 0)));
    const finalGust = Math.max(finalWind, Math.round(numOr(cur.wind_gusts_10m, finalWind)));
    const curHum = Math.max(0, Math.min(100, Math.round(numOr(cur.relative_humidity_2m, 40))));
    const curCloud = Math.max(0, Math.min(100, Math.round(numOr(cur.cloud_cover, 0))));
    const curDay = (cur.is_day === 0 || cur.is_day === 1) ? cur.is_day : 1;
    const curWdir = ((Math.round(numOr(cur.wind_direction_10m, 0)) % 360) + 360) % 360;
    const curDust = Math.max(0, Math.round(numOr(aCur.dust, nextHours[0]?.du ?? 0)));
    const curPm10 = Number(Math.max(0, numOr(aCur.pm10, 18)).toFixed(1));
    const curAod = Number(Math.max(0, numOr(aCur.aerosol_optical_depth, nextHours[0]?.aod ?? 0)).toFixed(2));

    let liveCode = Math.round(numOr(cur.weather_code, 0));
    const curRain = Math.max(0, numOr(cur.rain, 0)) + Math.max(0, numOr(cur.showers, 0)) + Math.max(0, numOr(cur.precipitation, 0));
    const curSnow = Math.max(0, numOr(cur.snowfall, 0));
    const nowPop = nextHours[0]?.p ?? 0, nowHP = Math.max(0, numOr(hourly.precipitation?.[startIdx], 0));
    if (metar.overrideCode !== null && metar.overrideCode !== undefined) liveCode = metar.overrideCode;
    else if (curSnow > 0 && curRain > 0) liveCode = 66;
    else if (curSnow > 0) liveCode = curSnow >= 1.5 ? 75 : 71;
    else if (curRain >= 5) liveCode = 65;
    else if (curRain > 0 || nowHP > 0.05) liveCode = curRain >= 1.5 ? 63 : 51;
    else if (liveCode <= 3 && nowPop >= 70) liveCode = 51;
    else if (liveCode <= 3 && (curDust >= 350 || ((curDust >= 120 || curPm10 >= 150 || curAod >= 0.7) && finalWind >= 45))) liveCode = 47;
    else if (liveCode <= 3 && (curDust >= 120 || curPm10 >= 150 || curAod >= 0.7)) liveCode = 49;
    if (nextHours[0]) {
      nextHours[0].c = liveCode;
      nextHours[0].tmp = finalTemp;
      nextHours[0].fl = finalFeels;
      nextHours[0].w = finalWind;
      nextHours[0].g = Math.max(nextHours[0].g, finalGust);
      nextHours[0].hum = curHum;
      nextHours[0].cld = curCloud;
      nextHours[0].d = curDay;
      nextHours[0].du = curDust;
      nextHours[0].pm10 = Math.round(curPm10);
      nextHours[0].aod = curAod;
    }

    const mf = [];
    for (let k = 0; k < mfSampleIdxs.length; k++) {
      const hi = mfSampleIdxs[k];
      if (k === 0) {
        mf.push(
          finalTemp,
          curRain > 0.05 ? Math.max(75, nowPop) : nowPop,
          Math.min(500, Math.round(Math.max(curRain, nowHP) * 10)),
          curCloud,
          finalWind,
          curWdir,
          finalGust
        );
      } else {
        const pMid = Math.max(0, numOr(hourly.precipitation?.[hi], 0));
        const pPrev = hi > startIdx ? Math.max(0, numOr(hourly.precipitation?.[hi - 1], 0)) * 0.72 : 0;
        const pNext = hi + 1 < hTimes.length ? Math.max(0, numOr(hourly.precipitation?.[hi + 1], 0)) * 0.72 : 0;
        const popMid = numOr(hourly.precipitation_probability?.[hi], 0);
        const popNext = hi + 1 < hTimes.length ? numOr(hourly.precipitation_probability?.[hi + 1], 0) * 0.85 : 0;
        const sPop = Math.max(0, Math.min(100, Math.round(Math.max(popMid, popNext))));
        const sMm10 = Math.min(500, Math.round(Math.max(pMid, pPrev, pNext) * 10));
        const sTmp = Math.round(numOr(hourly.temperature_2m?.[hi], finalTemp));
        const sCld = Math.max(0, Math.min(100, Math.round(numOr(hourly.cloud_cover?.[hi], 0))));
        const sWnd = Math.max(0, Math.round(numOr(hourly.wind_speed_10m?.[hi], 0)));
        const sWdir = ((Math.round(numOr(hourly.wind_direction_10m?.[hi], curWdir)) % 360) + 360) % 360;
        const sGst = Math.max(sWnd, Math.round(numOr(hourly.wind_gusts_10m?.[hi], sWnd)));
        mf.push(sTmp, sPop, sMm10, sCld, sWnd, sWdir, sGst);
      }
    }

    const hIdxByIso = new Map();
    for (let i = 0; i < hTimes.length; i++) {
      const k = safeStr(hTimes[i], "", 16);
      if (k.length >= 13) hIdxByIso.set(k.slice(0, 13), i);
    }
    const nextDays = [];
    for (let d = 0; d < Math.min(7, dTimes.length); d++) {
      const dStr = safeStr(dTimes[d], "", 16);
      const dateObj = new Date(`${dStr}T12:00:00Z`);
      const validDt = !Number.isNaN(dateObj.getTime());
      const dMin = Math.round(numOr(daily.temperature_2m_min?.[d], 0));
      const dMax = Math.round(numOr(daily.temperature_2m_max?.[d], 0));
      const dCode = Math.round(numOr(daily.weather_code?.[d], 0));
      const parts = ["07", "13", "18", "22"].map((hh, pi) => {
        const hi = hIdxByIso.get(`${dStr}T${hh}`);
        if (hi !== undefined) {
          return {
            t: Math.round(numOr(hourly.temperature_2m?.[hi], pi === 1 ? dMax : dMin)),
            c: Math.round(numOr(hourly.weather_code?.[hi], dCode)),
          };
        }
        const frac = pi === 0 ? 0.25 : pi === 1 ? 1.0 : pi === 2 ? 0.62 : 0.15;
        return { t: Math.round(dMin + (dMax - dMin) * frac), c: dCode };
      });
      nextDays.push({
        dayFa: d === 0 ? "امروز" : d === 1 ? "فردا" : (validDt ? faDayFmt.format(dateObj) : dStr),
        dayEn: d === 0 ? "Today" : d === 1 ? "Tomorrow" : (validDt ? enDayFmt.format(dateObj) : dStr),
        c: dCode,
        min: dMin,
        max: dMax,
        p: Math.max(0, Math.min(100, Math.round(numOr(daily.precipitation_probability_max?.[d], 0)))),
        mm: Number(Math.max(0, numOr(daily.precipitation_sum?.[d], 0)).toFixed(1)),
        rh: Math.max(0, Math.round(numOr(daily.precipitation_hours?.[d], 0))),
        w: Math.max(0, Math.round(numOr(daily.wind_speed_10m_max?.[d], 0))),
        g: Math.max(0, Math.round(numOr(daily.wind_gusts_10m_max?.[d], 0))),
        uv: Number(Math.max(0, numOr(daily.uv_index_max?.[d], 0)).toFixed(1)),
        sr: safeStr(daily.sunrise?.[d], "", 24).slice(11, 16) || "06:45",
        ss: safeStr(daily.sunset?.[d], "", 24).slice(11, 16) || "17:05",
        dl: Math.max(0, Math.round(numOr(daily.daylight_duration?.[d], 36600))),
        sn: Math.max(0, Math.round(numOr(daily.sunshine_duration?.[d], 24000))),
        parts,
      });
    }
    let tmrAm = null;
    if (dTimes.length > 1) {
      const tmrStr = safeStr(dTimes[1], "", 16);
      const i7 = hIdxByIso.get(`${tmrStr}T07`), i8 = hIdxByIso.get(`${tmrStr}T08`);
      const hi = i7 !== undefined ? i7 : i8;
      if (hi !== undefined) {
        const t7 = numOr(hourly.temperature_2m?.[hi], nextDays[1]?.min ?? finalTemp);
        const t8 = i8 !== undefined ? numOr(hourly.temperature_2m?.[i8], t7) : t7;
        const f7 = numOr(hourly.apparent_temperature?.[hi], t7);
        const f8 = i8 !== undefined ? numOr(hourly.apparent_temperature?.[i8], f7) : f7;
        tmrAm = {
          tmp: Math.round((t7 + t8) * 0.5),
          fl: Math.round((f7 + f8) * 0.5),
          c: Math.round(numOr(hourly.weather_code?.[hi], nextDays[1]?.c ?? 0)),
          p: Math.max(0, Math.min(100, Math.round(Math.max(numOr(hourly.precipitation_probability?.[hi], 0), i8 !== undefined ? numOr(hourly.precipitation_probability?.[i8], 0) : 0)))),
          w: Math.max(0, Math.round(numOr(hourly.wind_speed_10m?.[hi], 0))),
        };
      }
    }
    const dewPoint = Number.isFinite(metar.dewp) && isAirportCity
      ? metar.dewp
      : Math.round(numOr(hourly.dew_point_2m?.[startIdx], finalTemp - (100 - curHum) / 5));
    const avgWeekMax = Math.round(nextDays.reduce((s, x) => s + x.max, 0) / Math.max(1, nextDays.length));
    const vsUsual = numOr(daily.temperature_2m_max?.[0], finalTemp) - avgWeekMax;

    return {
      id: c.id, name: c.name, en: c.en, lat: c.lat, lon: c.lon, icao: c.icao, stationFa: c.stationFa, stationEn: c.stationEn,
      metarLive: hasMetarTemp, modelTemp,
      metar: isAirportCity && metar.raw ? {
        raw: metar.raw,
        visib: metar.visib,
        wdir: metar.wdir,
        wspd: metar.wspd,
        altim: metar.altim,
        cover: metar.cover,
        obsTime: metar.obsTime,
      } : null,
      tmrAm,
      temp: finalTemp, feels: finalFeels, hum: curHum, dew: dewPoint,
      press: Math.round((isAirportCity && Number.isFinite(metar.altim) && metar.altim > 0) ? metar.altim : numOr(cur.pressure_msl, 1015)),
      cloud: curCloud,
      precip: Number(Math.max(0, numOr(cur.precipitation, nowHP)).toFixed(1)),
      pop: Math.max(nowPop, Math.max(0, Math.min(100, Math.round(numOr(daily.precipitation_probability_max?.[0], 0))))),
      wind: finalWind,
      gust: finalGust,
      wdir: curWdir,
      stormRisk: nextHours[0]?.sr ?? 0, vsUsual: Math.round(vsUsual),
      sr: safeStr(daily.sunrise?.[0], "", 24).slice(11, 16) || "06:45",
      ss: safeStr(daily.sunset?.[0], "", 24).slice(11, 16) || "17:05",
      daylightSec: Math.max(0, Math.round(numOr(daily.daylight_duration?.[0], 36600))),
      sunshineSec: Math.max(0, Math.round(numOr(daily.sunshine_duration?.[0], 24000))),
      day: curDay,
      code: liveCode, min: Math.round(numOr(daily.temperature_2m_min?.[0], 0)), max: Math.round(numOr(daily.temperature_2m_max?.[0], 0)),
      aqi: Math.max(0, Math.round(numOr(aCur.us_aqi, 45))), euAqi: Math.max(0, Math.round(numOr(aCur.european_aqi, 35))),
      pm25: Number(Math.max(0, numOr(aCur.pm2_5, 12)).toFixed(1)), pm10: curPm10,
      dust: curDust, aod: curAod,
      o3: Math.max(0, Math.round(numOr(aCur.ozone, 42))), no2: Math.max(0, Math.round(numOr(aCur.nitrogen_dioxide, 14))),
      so2: Number(Math.max(0, numOr(aCur.sulphur_dioxide, 2.1)).toFixed(1)), co: Math.max(0, Math.round(numOr(aCur.carbon_monoxide, 210))),
      hourly: nextHours, daily: nextDays, mf,
    };
  });
  const payload = {
    ts: Date.now(),
    updatedAtFa: new Intl.DateTimeFormat("fa-IR-u-nu-latn", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran" }).format(nowDate),
    updatedAtEn: new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran" }).format(nowDate),
    dateFa: new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Tehran" }).format(nowDate),
    dateEn: new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Tehran" }).format(nowDate),
    mfTimes,
    cities: citiesData,
  };
  if (!isValidWeatherPayload(payload)) throw new Error("Invalid assembled payload");
  return payload;
}

async function getWeatherAndAqiPayload(env, ctx, forceRefresh = false) {
  let staleCache = isValidWeatherPayload(memWeatherCache?.data) ? memWeatherCache.data : null;
  if (!forceRefresh && staleCache && Date.now() - memWeatherCache.ts < CACHE_TTL_MS) return { data: staleCache, source: "RAM", stale: false };
  if (!forceRefresh) {
    if (typeof caches !== "undefined" && caches.default) {
      try { const e = await caches.default.match(EDGE_CACHE_KEY); if (e) { const p = await e.json(); if (isValidWeatherPayload(p?.data)) { staleCache = p.data; if (Date.now() - numOr(p.ts, 0) < CACHE_TTL_MS) { memWeatherCache = p; return { data: p.data, source: "Edge", stale: false }; } } } } catch {}
    }
    if (env.BOT_KV) { try { const c = await env.BOT_KV.get(KV_DATA_KEY); if (c) { const p = JSON.parse(c); if (isValidWeatherPayload(p?.data)) { staleCache = p.data; if (Date.now() - numOr(p.ts, 0) < CACHE_TTL_MS) { memWeatherCache = p; return { data: p.data, source: "KV", stale: false }; } } } } catch {} }
  }
  try {
    if (!inFlightWeather || forceRefresh) inFlightWeather = fetchFreshWeatherPayload(ctx, forceRefresh).finally(() => { inFlightWeather = null; });
    const payload = await inFlightWeather, record = { ts: Date.now(), data: payload };
    memWeatherCache = record;
    const persistTask = (async () => {
      if (typeof caches !== "undefined" && caches.default) {
        try { await caches.default.put(EDGE_CACHE_KEY, new Response(JSON.stringify(record), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=900" } })); } catch {}
      }
      if (env.BOT_KV) { try { await env.BOT_KV.put(KV_DATA_KEY, JSON.stringify(record), { expirationTtl: 86400 }); } catch {} }
    })();
    if (ctx?.waitUntil) ctx.waitUntil(persistTask); else await persistTask;
    return { data: payload, source: "Live", stale: false };
  } catch (err) { if (staleCache) return { data: staleCache, source: "Stale", stale: true }; throw err; }
}
function renderMiniAppHtml(pageToken, initialData, initialNotice, isBaleClient, isStale, isTgClient = false) {
  const sdkScript = isBaleClient
    ? `<script async src="https://tapi.bale.ai/js/bale-web-app.js" onload="initHostApp()"></script>`
    : isTgClient
      ? `<script async src="https://telegram.org/js/telegram-web-app.js" onload="initHostApp()"></script>`
      : `<script async src="https://telegram.org/js/telegram-web-app.js" onload="initHostApp()"></script><script async src="https://tapi.bale.ai/js/bale-web-app.js" onload="initHostApp()"></script>`;

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"/>
<meta name="theme-color" id="meta-theme" content="#141112"/>
<title>هواشناسی زنده فارس | TatiliFars</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%230d3d85'/%3E%3Ccircle cx='32' cy='28' r='12' fill='%23fbbf24'/%3E%3Cpath d='M18 44h28a8 8 0 0 0 1-16 11 11 0 0 0-21-2 9 9 0 0 0-8 18z' fill='%23fff'/%3E%3C/svg%3E"/>
<link rel="manifest" href="/manifest.json"/>
${sdkScript}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@200;300;400;500;600;700;800&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<noscript><link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@200;400;600;700&display=swap" rel="stylesheet"></noscript>
<style>
:root{
  --app-vh:100dvh;
  --safe-top:env(safe-area-inset-top,0px);--safe-bottom:env(safe-area-inset-bottom,0px);
  --safe-left:env(safe-area-inset-left,0px);--safe-right:env(safe-area-inset-right,0px);
  --bg1:#1658a8;--bg2:#3482cf;--bg3:#73b3e8;
  --card:rgba(15,58,122,0.28);--card-glass:rgba(15,58,122,0.34);--card-border:rgba(255,255,255,0.18);
  --glass-rim:rgba(255,255,255,0.28);--dock-fade:rgba(12,34,74,0.42);
  --tile-bg:rgba(255,255,255,0.12);--fg:#ffffff;--muted:rgba(255,255,255,0.80);--accent:#7dd3fc;--accent-fg:#0b1320;
  --pill-bg:rgba(255,255,255,0.14);--pill-fg:rgba(255,255,255,0.88);--pill-active-bg:rgba(255,255,255,0.92);--pill-active-fg:#0f172a;
  --menu-bg:rgba(255,255,255,0.14);--menu-fg:#ffffff;--divider:rgba(255,255,255,0.12);
  --ch-bg:linear-gradient(180deg,rgba(16,48,96,0.94) 0%,rgba(16,48,96,0.80) 100%);
  --ease-snappy:cubic-bezier(0.22,1,0.36,1);--ease-settle:cubic-bezier(0.32,0.72,0,1);--ease-spring:cubic-bezier(0.32,1.22,0.44,1);
}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
html{min-height:100%;overscroll-behavior-y:none;scroll-padding-top:calc(80px + var(--safe-top,env(safe-area-inset-top,0px)));scroll-padding-bottom:calc(132px + var(--safe-bottom,env(safe-area-inset-bottom,0px)))}
body{font-family:'Vazirmatn',system-ui,-apple-system,Tahoma,sans-serif;color:var(--fg);min-height:100vh;min-height:100svh;min-height:100dvh;min-height:var(--app-vh,100dvh);overflow-x:hidden;position:relative;background:linear-gradient(175deg,var(--bg1) 0%,var(--bg2) 52%,var(--bg3) 100%);transition:background .6s ease,color .28s ease}
body.theme-clear-day{--bg1:#1658a8;--bg2:#3482cf;--bg3:#73b3e8}
body.theme-clear-night{--bg1:#060c1b;--bg2:#0f1d38;--bg3:#1c3157;--card:rgba(12,24,52,0.44);--card-glass:rgba(12,24,52,0.50);--card-border:rgba(255,255,255,0.14);--pill-bg:rgba(18,28,54,0.54);--menu-bg:rgba(18,28,54,0.54);--ch-bg:linear-gradient(180deg,rgba(8,16,36,0.94) 0%,rgba(12,24,50,0.82) 100%);--dock-fade:rgba(5,10,22,0.68)}
body.theme-partly-day{--bg1:#215b9c;--bg2:#4280be;--bg3:#83b2db}
body.theme-partly-night{--bg1:#081226;--bg2:#152748;--bg3:#26416c;--card:rgba(12,24,52,0.44);--card-glass:rgba(12,24,52,0.50);--card-border:rgba(255,255,255,0.14);--pill-bg:rgba(18,28,54,0.54);--menu-bg:rgba(18,28,54,0.54);--ch-bg:linear-gradient(180deg,rgba(10,20,42,0.94) 0%,rgba(16,30,58,0.82) 100%);--dock-fade:rgba(6,12,26,0.68)}
body.theme-cloudy{--bg1:#374b61;--bg2:#536b84;--bg3:#7c93ab;--card:rgba(24,38,56,0.36);--card-glass:rgba(24,38,56,0.44);--ch-bg:linear-gradient(180deg,rgba(36,50,68,0.94) 0%,rgba(48,64,84,0.82) 100%)}
body.theme-cloudy-night{--bg1:#0c1422;--bg2:#182438;--bg3:#2a3b54;--card:rgba(12,24,52,0.44);--card-glass:rgba(12,24,52,0.50);--pill-bg:rgba(18,28,54,0.54);--menu-bg:rgba(18,28,54,0.54);--ch-bg:linear-gradient(180deg,rgba(12,20,34,0.94) 0%,rgba(18,28,46,0.82) 100%)}
body.theme-drizzle{--bg1:#1f3850;--bg2:#345470;--bg3:#527591;--card:rgba(16,34,54,0.38);--card-glass:rgba(16,34,54,0.46);--ch-bg:linear-gradient(180deg,rgba(22,42,64,0.94) 0%,rgba(30,54,80,0.82) 100%)}
body.theme-rain{--bg1:#112236;--bg2:#1e3752;--bg3:#2f4e6e;--card:rgba(12,24,46,0.44);--card-glass:rgba(12,24,46,0.50);--pill-bg:rgba(16,28,50,0.54);--menu-bg:rgba(16,28,50,0.54);--ch-bg:linear-gradient(180deg,rgba(14,28,46,0.94) 0%,rgba(20,38,60,0.82) 100%)}
body.theme-heavy-rain{--bg1:#0b1726;--bg2:#152940;--bg3:#223e5c;--card:rgba(10,20,40,0.46);--card-glass:rgba(10,20,40,0.52);--pill-bg:rgba(14,24,46,0.58);--menu-bg:rgba(14,24,46,0.58);--ch-bg:linear-gradient(180deg,rgba(10,20,36,0.94) 0%,rgba(16,30,50,0.84) 100%)}
body.theme-hail{--bg1:#142538;--bg2:#253d56;--bg3:#3d5c78;--card:rgba(14,28,46,0.44);--card-glass:rgba(14,28,46,0.50);--ch-bg:linear-gradient(180deg,rgba(16,30,48,0.94) 0%,rgba(24,42,64,0.82) 100%)}
body.theme-storm{--bg1:#080e1c;--bg2:#131e33;--bg3:#22314c;--card:rgba(10,18,36,0.48);--card-glass:rgba(10,18,36,0.56);--pill-bg:rgba(14,22,42,0.58);--menu-bg:rgba(14,22,42,0.58);--ch-bg:linear-gradient(180deg,rgba(8,14,28,0.95) 0%,rgba(14,24,44,0.84) 100%)}
body.theme-snow{--bg1:#2c4a6b;--bg2:#4d7399;--bg3:#83a8cc;--card:rgba(20,44,76,0.34);--card-glass:rgba(20,44,76,0.42);--ch-bg:linear-gradient(180deg,rgba(32,56,84,0.92) 0%,rgba(44,74,108,0.80) 100%)}
body.theme-sleet{--bg1:#20364c;--bg2:#375572;--bg3:#587896;--card:rgba(18,34,54,0.38);--card-glass:rgba(18,34,54,0.46)}
body.theme-fog{--bg1:#384654;--bg2:#556677;--bg3:#7b8c9d;--card:rgba(26,38,52,0.36);--card-glass:rgba(26,38,52,0.44)}
body.theme-dust{--bg1:#5b4226;--bg2:#85643c;--bg3:#b49164;--card:rgba(66,44,22,0.38);--card-glass:rgba(66,44,22,0.46);--ch-bg:linear-gradient(180deg,rgba(78,54,28,0.94) 0%,rgba(96,68,36,0.82) 100%)}
body.theme-windstorm{--bg1:#1f2e3e;--bg2:#344a5e;--bg3:#526b80;--card:rgba(18,32,48,0.40);--card-glass:rgba(18,32,48,0.48)}

body.mode-dark{
  --bg1:#141112;--bg2:#1d1719;--bg3:#261e20;
  --card:rgba(34,28,30,0.84);--card-glass:rgba(34,28,30,0.88);--card-border:rgba(255,240,240,0.11);
  --glass-rim:rgba(255,240,240,0.16);--dock-fade:rgba(16,12,14,0.84);
  --tile-bg:rgba(235,210,210,0.11);--fg:#faf5f5;--muted:#c4b3b5;
  --accent:#e6c2c2;--accent-fg:#1a1314;
  --pill-bg:rgba(38,31,33,0.84);--pill-fg:rgba(240,226,228,0.84);--pill-active-bg:#f2d8d8;--pill-active-fg:#1a1314;
  --menu-bg:rgba(38,31,33,0.84);--menu-fg:#f5eaea;--divider:rgba(255,240,240,0.09);
  --ch-bg:linear-gradient(180deg,rgba(22,18,20,0.95) 0%,rgba(28,22,24,0.84) 100%);
}
body.mode-light{
  --bg1:#d9e2ec;--bg2:#e8eef5;--bg3:#f4f7fb;
  --card:rgba(255,255,255,0.84);--card-glass:rgba(255,255,255,0.90);--card-border:rgba(15,23,42,0.09);
  --glass-rim:rgba(255,255,255,0.96);--dock-fade:rgba(226,232,240,0.84);
  --tile-bg:rgba(15,23,42,0.06);--fg:#0f172a;--muted:#334155;
  --accent:#0284c7;--accent-fg:#ffffff;
  --pill-bg:rgba(255,255,255,0.78);--pill-fg:rgba(30,41,59,0.82);--pill-active-bg:#0f172a;--pill-active-fg:#ffffff;
  --menu-bg:rgba(255,255,255,0.78);--menu-fg:#0f172a;--divider:rgba(15,23,42,0.09);
  --ch-bg:linear-gradient(180deg,rgba(255,255,255,0.94) 0%,rgba(248,250,252,0.86) 100%);
}

#gl-bg,#scene-mid,#fx-fg{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:block}
#gl-bg{z-index:0}
#scene-mid{z-index:1}
#fx-fg{z-index:12}

body.wx-frost .m-card,body.wx-frost .g-tile{
  border-top:1.5px solid rgba(240,249,255,0.72);
  box-shadow:inset 0 6px 14px -4px rgba(224,242,254,0.28),0 8px 24px rgba(0,0,0,0.12);
}
body.wx-snow .m-card::before{
  content:"";position:absolute;top:-1px;left:18px;right:18px;height:4px;border-radius:0 0 8px 8px;
  background:linear-gradient(90deg,rgba(255,255,255,0.1),rgba(255,255,255,0.85) 35%,rgba(240,249,255,0.92) 65%,rgba(255,255,255,0.1));
  pointer-events:none;
}
.t-ltr,.ltr-num{direction:ltr;unicode-bidi:isolate;display:inline-block;font-variant-numeric:tabular-nums}
.nowrap{white-space:nowrap}
.inline-ico{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}

.compact-header{
  position:fixed;top:0;left:0;right:0;z-index:40;
  display:flex;align-items:center;justify-content:center;gap:9px;
  padding:calc(10px + var(--safe-top,env(safe-area-inset-top,0px))) calc(16px + var(--safe-right,env(safe-area-inset-right,0px))) 11px calc(16px + var(--safe-left,env(safe-area-inset-left,0px)));
  background:var(--ch-bg);
  border-bottom:1px solid rgba(255,255,255,0.16);
  box-shadow:0 8px 24px rgba(0,0,0,0.16);
  opacity:0;pointer-events:none;transform:translate3d(0,-10px,0);
  transition:opacity .22s var(--ease-snappy),transform .22s var(--ease-snappy);will-change:opacity,transform;
}
body.mode-light .compact-header{border-bottom-color:rgba(15,23,42,0.10);box-shadow:0 6px 18px rgba(15,23,42,0.08)}
.compact-header.show{opacity:1;transform:translate3d(0,0,0)}
.ch-temp{font-size:24px;font-weight:700;letter-spacing:-0.4px;line-height:1.15}.ch-cond,.ch-city{font-size:13px;font-weight:600;opacity:0.92}

.app{position:relative;z-index:4;max-width:460px;margin:0 auto;touch-action:pan-y;padding:calc(28px + var(--safe-top,env(safe-area-inset-top,0px))) calc(16px + var(--safe-right,env(safe-area-inset-right,0px))) calc(164px + env(safe-area-inset-bottom,0px)) calc(16px + var(--safe-left,env(safe-area-inset-left,0px)));padding-bottom:calc(164px + var(--safe-bottom,env(safe-area-inset-bottom,0px)));transition:opacity .24s var(--ease-snappy),transform .28s var(--ease-snappy),visibility .24s step-end}
/* مخفی شدن کامل صفحه اصلی هنگام باز بودن گذر زمان تا دمای دوتایی و تداخل لایه پیش نیاید */
body.scrubbing{overflow:hidden;overscroll-behavior:none}
body.scrubbing .app,body.scrubbing .bottom-dock{opacity:0;visibility:hidden;transform:translate3d(0,44px,0);pointer-events:none;transition:opacity .18s var(--ease-snappy),transform .24s var(--ease-snappy),visibility 0s linear .18s}
body.scrubbing .compact-header{opacity:0 !important;visibility:hidden !important;pointer-events:none !important}

.top-alerts{display:flex;flex-direction:column;gap:8px;margin-bottom:8px}
.notice-banner,.preview-bar,.stale-bar{display:none;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-radius:18px;font-size:12.5px;font-weight:600;line-height:1.6}
.notice-banner{background:rgba(245,158,11,0.24);border:1px solid rgba(251,191,36,0.48)}
.preview-bar{background:rgba(37,99,235,0.32);border:1px solid rgba(147,197,253,0.45)}
.stale-bar{background:var(--card);border:1px solid var(--card-border);color:var(--muted);font-size:11.5px}
.notice-banner.show,.preview-bar.show,.stale-bar.show{display:flex}
.preview-exit{background:var(--fg);color:var(--bg1);border:none;border-radius:999px;padding:4px 12px;font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;flex-shrink:0}

.tab-view{display:none;flex-direction:column;gap:14px;width:100%}
.tab-view.active{display:flex;padding-bottom:28px}
.tab-view.anim-next{animation:slideFromRight .18s var(--ease-snappy)}
.tab-view.anim-prev{animation:slideFromLeft .18s var(--ease-snappy)}
@keyframes slideFromRight{from{opacity:0.01;transform:translate3d(6px,0,0)}to{opacity:1;transform:translate3d(0,0,0)}}
@keyframes slideFromLeft{from{opacity:0.01;transform:translate3d(-6px,0,0)}to{opacity:1;transform:translate3d(0,0,0)}}

.hero-top-meta{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:8px 2px 2px;text-align:center}
.city-pill-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;background:transparent;border:none;color:var(--fg);padding:4px 10px;border-radius:999px;font-family:inherit;font-size:26px;font-weight:500;letter-spacing:-0.3px;cursor:pointer;text-shadow:0 2px 14px rgba(8,28,64,0.22);transition:transform .16s var(--ease-snappy),opacity .16s ease}
.city-pill-btn:active{transform:scale(0.97);opacity:0.86}
.city-pill-btn .city-chev{width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;opacity:0.75;margin-top:2px}
body.mode-light .city-pill-btn{text-shadow:none}
.date-badge{font-size:12px;color:var(--muted);font-weight:500;opacity:0.88}

.hero-stage{position:relative;z-index:2;isolation:isolate;text-align:center;padding:6px 0 14px;overflow:visible;border-radius:26px;transform-origin:center top;will-change:transform,opacity}
.big-temp-wrap{position:relative;z-index:2;display:inline-flex;align-items:flex-start;justify-content:center;direction:ltr;unicode-bidi:isolate;margin:2px 0 4px;cursor:pointer;transition:transform .2s var(--ease-snappy)}
.big-temp-wrap:active{transform:scale(0.96)}
.big-temp{font-size:clamp(76px,22vw,96px);font-weight:200;line-height:0.96;letter-spacing:-2.5px;font-variant-numeric:tabular-nums;color:var(--fg);text-shadow:0 4px 22px rgba(8,28,64,0.22)}
.big-deg{width:17px;height:17px;border:2px solid currentColor;border-radius:50%;margin-top:9px;margin-left:4px;opacity:0.90}
.hero-cond-row{position:relative;z-index:2;display:flex;align-items:center;justify-content:center;gap:7px;font-size:16.5px;font-weight:600;margin-top:4px;color:var(--fg);text-shadow:0 1px 10px rgba(8,28,64,0.20)}
.hero-dot{opacity:0.55;font-weight:400}
.hero-feels-inline{font-size:14.5px;font-weight:500;opacity:0.92}
.hero-mini-svg{width:24px;height:24px}
.hero-sub-row{position:relative;z-index:2;font-size:14px;font-weight:500;color:var(--fg);opacity:0.92;margin-top:4px;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:14px;text-shadow:0 1px 8px rgba(8,28,64,0.18)}
body.mode-light .hero-stage,body.mode-light .big-temp,body.mode-light .hero-cond-row,body.mode-light .hero-sub-row{color:#0f172a;text-shadow:none}
body.mode-light .big-deg{border-color:#0f172a}
body.mode-light .date-badge{color:#334155}
.hero-actions{position:relative;z-index:2;display:flex;flex-wrap:wrap;justify-content:center;gap:7px;margin-top:14px}
.soft-pill{display:inline-flex;align-items:center;gap:5px;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,0.13);border:1px solid rgba(255,255,255,0.20);color:var(--fg);font-size:11.5px;font-weight:500}
body.mode-light .soft-pill{background:rgba(15,23,42,0.06);border-color:rgba(15,23,42,0.10);color:#1e293b}
.action-pill{display:inline-flex;align-items:center;gap:5px;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,0.18);color:var(--fg);border:1px solid rgba(255,255,255,0.26);font-family:inherit;font-size:11.5px;font-weight:600;cursor:pointer;transition:transform .14s ease-out,background .16s ease}
.action-pill:active{transform:scale(0.96)}
body.mode-light .action-pill{background:#0f172a;color:#ffffff;border-color:transparent}

.scrub-overlay{
  position:fixed;inset:0;height:100vh;height:100svh;height:100dvh;height:var(--app-vh,100dvh);z-index:55;display:none;flex-direction:column;align-items:center;justify-content:space-between;
  padding:calc(30px + var(--safe-top,env(safe-area-inset-top,0px))) calc(20px + var(--safe-right,env(safe-area-inset-right,0px))) calc(28px + var(--safe-bottom,env(safe-area-inset-bottom,0px))) calc(20px + var(--safe-left,env(safe-area-inset-left,0px)));
  background:linear-gradient(180deg,rgba(4,8,18,0.12) 0%,rgba(4,8,18,0.02) 48%,rgba(4,8,18,0.46) 100%);
  touch-action:none;overscroll-behavior:none;
}
.scrub-overlay.open{display:flex;animation:fadeInScrub .26s var(--ease-snappy)}
@keyframes fadeInScrub{from{opacity:0;transform:scale(0.985)}to{opacity:1;transform:scale(1)}}
.scrub-top-bar{display:flex;align-items:center;gap:8px}
.scrub-top-time{font-size:15px;font-weight:700;letter-spacing:0.5px;padding:7px 20px;border-radius:999px;background:var(--card-glass);border:1px solid var(--glass-rim);box-shadow:inset 0 1px 0 rgba(255,255,255,0.22),0 10px 26px rgba(0,0,0,0.2);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
.scrub-center{text-align:center;margin:auto 0;width:100%;max-width:360px}
.scrub-big-t{font-size:clamp(88px,28vw,144px);font-weight:200;line-height:0.9;letter-spacing:-5px;text-shadow:0 10px 34px rgba(0,0,0,0.3);font-variant-numeric:tabular-nums}
.scrub-cond{font-size:clamp(17px,4.6vw,20px);font-weight:600;margin-top:10px;display:flex;align-items:center;justify-content:center;gap:8px;text-shadow:0 2px 12px rgba(0,0,0,0.26)}
.scrub-hint{font-size:12px;opacity:0.78;margin-top:10px;text-shadow:0 1px 8px rgba(0,0,0,0.24)}
.scrub-bottom{display:flex;flex-direction:column;align-items:stretch;gap:14px;width:100%;max-width:376px;padding:16px 18px 18px;border-radius:30px;background:var(--card-glass);border:1px solid var(--glass-rim);backdrop-filter:blur(22px) saturate(1.35);-webkit-backdrop-filter:blur(22px) saturate(1.35);box-shadow:inset 0 1px 0 rgba(255,255,255,0.22),0 18px 42px rgba(0,0,0,0.32)}
.scrub-meta-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.scrub-phase-pill{font-size:11.5px;font-weight:700;padding:5px 12px;border-radius:999px;background:var(--tile-bg);border:1px solid var(--card-border);color:var(--fg);display:inline-flex;align-items:center;gap:6px}
.scrub-phase-dot{width:7px;height:7px;border-radius:50%;background:#93c5fd;box-shadow:0 0 8px currentColor;transition:background .35s ease}
.scrub-slider-area{position:relative;width:100%;padding:12px 0 2px;direction:ltr}
.scrub-track-wrap{position:relative;width:100%;height:8px;border-radius:999px;background:linear-gradient(90deg,#1e3a8a 0%,#6366f1 18%,#60a5fa 45%,#fb923c 72%,#1e3a8a 100%);overflow:hidden;direction:ltr;box-shadow:inset 0 1px 2px rgba(0,0,0,0.28),0 0 0 1px rgba(255,255,255,0.12)}
.scrub-track-fill{height:100%;width:100%;border-radius:999px;background:rgba(255,255,255,0.28);transform-origin:left center;transform:scaleX(0);will-change:transform}
.scrub-hairticks{display:flex;justify-content:space-between;align-items:center;width:100%;height:10px;margin-top:6px;padding:0 1px;direction:ltr;pointer-events:none}
.scrub-ht{width:1.5px;height:5px;border-radius:2px;background:rgba(255,255,255,0.28);transition:background .16s ease,transform .16s ease}
body.mode-light .scrub-ht{background:rgba(24,20,22,0.22)}
.scrub-ht.maj{height:9px;background:rgba(255,255,255,0.58)}
body.mode-light .scrub-ht.maj{background:rgba(24,20,22,0.5)}
.scrub-range{position:absolute;left:0;right:0;top:-2px;width:100%;height:36px;margin:0;opacity:0;cursor:pointer;-webkit-appearance:none;appearance:none;touch-action:none;z-index:4}
.scrub-thumb-rail{position:absolute;left:0;right:0;top:16px;height:0;pointer-events:none;z-index:3;transform:translate3d(0%,0,0);will-change:transform}
.scrub-thumb-dot{position:absolute;left:0;top:0;width:22px;height:22px;border-radius:50%;background:rgba(255,255,255,0.96);border:2px solid rgba(15,23,42,0.14);box-shadow:0 3px 12px rgba(0,0,0,0.34),0 0 0 4px rgba(255,255,255,0.22);transform:translate3d(-50%,-50%,0) scale(1);transition:transform .2s var(--ease-spring),box-shadow .2s ease;will-change:transform}
.scrub-overlay.is-dragging .scrub-thumb-dot{transform:translate3d(-50%,-50%,0) scale(1.18);box-shadow:0 4px 18px rgba(0,0,0,0.38),0 0 0 7px rgba(255,255,255,0.26)}
.scrub-ticks{display:flex;justify-content:space-between;width:100%;font-size:10.5px;font-weight:600;color:var(--muted);direction:ltr;font-variant-numeric:tabular-nums;margin-top:4px}
.scrub-rain-pill{font-size:11.5px;font-weight:700;padding:5px 12px;border-radius:999px;background:var(--tile-bg);border:1px solid var(--card-border);color:var(--muted);white-space:nowrap}
.scrub-close-btn{align-self:center;display:inline-flex;align-items:center;justify-content:center;gap:6px;background:var(--accent);color:var(--accent-fg);border:none;border-radius:999px;padding:10px 24px;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,0.22);transition:transform .18s var(--ease-spring),opacity .16s ease}
.scrub-close-btn:active{transform:scale(0.95)}
@media (max-height:680px){
  .scrub-overlay{padding:calc(18px + var(--safe-top,env(safe-area-inset-top,0px))) 16px calc(18px + var(--safe-bottom,env(safe-area-inset-bottom,0px)))}
  .scrub-big-t{font-size:clamp(68px,22vw,98px)}
  .scrub-bottom{gap:10px;padding:13px 15px 14px}
}

.m-card{position:relative;background:var(--card);border:1px solid var(--card-border);border-radius:22px;padding:15px 16px;box-shadow:inset 0 1px 0 var(--glass-rim),0 8px 24px rgba(0,0,0,0.10)}
.m-head{display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:700;margin-bottom:10px;gap:8px}
.m-head-muted{font-size:11.5px;color:var(--muted);font-weight:500}
.brief-txt{font-size:13px;line-height:1.78;opacity:0.94}
.sources-row{display:flex;flex-direction:column;gap:7px;margin-top:10px}
.src-chip{font-size:11.5px;font-weight:600;padding:6px 11px;border-radius:14px;background:var(--tile-bg);border:1px solid var(--card-border);color:var(--fg);display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%}
.src-chip-main{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.src-chip-end{display:inline-flex;align-items:center;gap:6px;flex-shrink:0;white-space:nowrap}
.src-chip.src-sub{background:transparent;border:none;padding:2px 2px 0;color:var(--muted);font-size:11px;justify-content:flex-start}
.src-dot{width:6px;height:6px;border-radius:50%;background:#34d399;flex-shrink:0}

.rain-now-card{display:none}.rain-now-card.show{display:block}
.rn-grid{display:grid;grid-template-columns:46px 1fr;gap:8px;align-items:center;margin-top:6px}
.rn-lvls{display:flex;flex-direction:column;justify-content:space-between;height:64px;font-size:10px;color:var(--muted)}
.rn-dots-row{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;align-items:end;height:64px;border-bottom:1px solid var(--divider);padding-bottom:6px;direction:ltr}
.rn-col{display:flex;flex-direction:column;align-items:center;gap:4px}.rn-dot{width:12px;height:12px;border-radius:50%;background:#60a5fa}
.rn-times{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-top:5px;font-size:10px;color:var(--muted);text-align:center;direction:ltr;padding-right:54px}

.hourly-card{padding:14px 16px 12px}
.hourly-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--divider)}
.hourly-head-titles{display:flex;align-items:baseline;gap:7px;min-width:0}
.hourly-head-title{font-size:13px;font-weight:700;color:var(--fg)}
.hourly-head-sub{font-size:11px;color:var(--muted);font-weight:500}
.h-mode-seg{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:999px;background:rgba(255,255,255,0.10);border:1px solid rgba(255,255,255,0.18);direction:ltr;flex-shrink:0}
body.mode-light .h-mode-seg{background:rgba(15,23,42,0.06);border-color:rgba(15,23,42,0.10)}
.h-mode-btn{width:30px;height:26px;border-radius:999px;border:none;background:transparent;color:var(--muted);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background .18s ease,color .18s ease,transform .12s ease}
.h-mode-btn:active{transform:scale(0.92)}
.h-mode-btn.active{background:rgba(255,255,255,0.92);color:#0f172a;box-shadow:0 2px 6px rgba(0,0,0,0.16)}
body.mode-light .h-mode-btn.active{background:#0f172a;color:#ffffff}
.h-mode-btn svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.hourly-scroll-wrap{position:relative;margin-top:8px}
.hourly-cards-row{display:flex;gap:4px;overflow-x:auto;padding:4px 0 2px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.hourly-cards-row::-webkit-scrollbar{display:none}
.h-card{flex-shrink:0;width:58px;background:transparent;border:none;border-radius:16px;padding:7px 4px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:7px;cursor:pointer;transition:transform .14s ease-out,background .16s ease}
.h-card:active{transform:scale(0.95);background:var(--tile-bg)}
.h-card.is-now .h-time{color:var(--fg);font-weight:700}
.h-time{font-size:12px;color:var(--muted);font-weight:600;font-variant-numeric:tabular-nums}.h-svg{width:30px;height:30px}.h-pop{font-size:10.5px;color:#5cc8ff;font-weight:700;min-height:13px;line-height:1.1}.h-temp{font-size:15px;font-weight:700;color:var(--fg)}
body.mode-light .h-pop{color:#0284c7}

.chart24-svg{width:100%;height:124px;display:block}

.daily-list{display:flex;flex-direction:column;gap:0}
.d-row{display:grid;grid-template-columns:minmax(64px,0.95fr) 52px minmax(0,1.65fr);align-items:center;font-size:13.5px;font-weight:600;padding:8px 4px;border-bottom:1px solid var(--divider);border-radius:0;cursor:pointer;min-height:48px;transition:transform .12s ease-out,background .14s ease}
.d-row:last-child{border-bottom:none}
.d-row:active{background:var(--tile-bg);border-radius:12px}
.d-mid{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px}.d-svg{width:26px;height:26px}.d-pop{font-size:10px;color:#5cc8ff;font-weight:700;line-height:1.1}
body.mode-light .d-pop{color:#0284c7}
.d-temps{display:flex;align-items:center;justify-content:flex-end;gap:8px;font-size:13.5px}
.bar-wrap{position:relative;flex:1;min-width:56px;max-width:88px;height:5px;border-radius:99px;background:rgba(10,20,42,0.34);overflow:visible;direction:ltr}
body.mode-light .bar-wrap{background:rgba(15,23,42,0.12)}
.bar-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,#38bdf8 0%,#60a5fa 42%,#fbbf24 100%)}
.bar-now-dot{position:absolute;top:50%;width:7px;height:7px;border-radius:50%;background:#ffffff;box-shadow:0 0 0 2px rgba(15,58,122,0.55),0 1px 4px rgba(0,0,0,0.35);transform:translate3d(-50%,-50%,0);pointer-events:none}
body.mode-light .bar-now-dot{background:#0f172a;box-shadow:0 0 0 2px rgba(255,255,255,0.92)}

.fars-cities-card{background:var(--card-glass);border:1px solid var(--card-border);box-shadow:inset 0 1px 0 rgba(255,255,255,0.12),0 10px 24px rgba(0,0,0,0.16);overflow:hidden}
.fars-head-stack{display:flex;flex-direction:column;gap:2px}
.fars-map-sub{font-size:11px;color:var(--muted);font-weight:500}
.cm-tabs{position:relative;display:grid;grid-template-columns:repeat(4,1fr);gap:0;padding:4px;margin-bottom:10px;border-radius:999px;background:var(--tile-bg);border:1px solid var(--card-border);direction:ltr}
.cm-tab-thumb{position:absolute;top:4px;bottom:4px;left:4px;width:calc(25% - 2px);border-radius:999px;background:var(--accent);box-shadow:0 3px 10px rgba(0,0,0,0.18);transition:transform .24s var(--ease-snappy);pointer-events:none;z-index:0}
.cm-tab{position:relative;z-index:1;padding:6px 4px;border-radius:999px;border:none;background:transparent;color:var(--muted);font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;transition:opacity .16s ease}
.cm-tab.active{color:var(--accent-fg)}
.map-sheet-bg{position:fixed;inset:0;z-index:70;background:rgba(6,14,28,0.92);display:flex;flex-direction:column;opacity:0;pointer-events:none;visibility:hidden;transition:opacity .24s var(--ease-snappy),visibility 0s linear .24s;padding:calc(12px + var(--safe-top,env(safe-area-inset-top,0px))) calc(14px + var(--safe-right,env(safe-area-inset-right,0px))) calc(16px + var(--safe-bottom,env(safe-area-inset-bottom,0px))) calc(14px + var(--safe-left,env(safe-area-inset-left,0px)))}
body.mode-light .map-sheet-bg{background:rgba(241,245,249,0.96)}
.map-sheet-bg.open{opacity:1;pointer-events:auto;visibility:visible;transition:opacity .24s var(--ease-snappy),visibility 0s linear 0s}
.map-sheet-inner{width:100%;max-width:960px;margin:0 auto;height:100%;display:flex;flex-direction:column;gap:10px}
.map-sheet-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
.map-close-btn{width:38px;height:38px;border-radius:999px;border:1px solid var(--card-border);background:var(--tile-bg);color:var(--fg);font-size:16px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0}
.fars-map-stage{position:relative;width:100%;flex:1 1 auto;min-height:300px;border-radius:24px;overflow:hidden;perspective:720px;perspective-origin:50% 42%;background:radial-gradient(circle at 46% 38%,rgba(44,64,96,0.42) 0%,rgba(12,20,34,0.74) 68%,rgba(7,12,22,0.88) 100%);border:1px solid rgba(255,255,255,0.12);box-shadow:inset 0 1px 0 rgba(255,255,255,0.08);direction:ltr;cursor:pointer;touch-action:none}
body.mode-light .fars-map-stage{background:radial-gradient(circle at 46% 38%,rgba(232,238,246,0.92) 0%,rgba(203,213,225,0.78) 100%);border-color:rgba(24,20,22,0.10)}
.fars-map-stage::before{content:"";position:absolute;inset:0 0 46% 0;z-index:1;pointer-events:none;background:linear-gradient(180deg,rgba(125,211,252,0.17) 0%,rgba(56,189,248,0.04) 54%,rgba(0,0,0,0) 100%);opacity:0;transition:opacity .52s var(--ease-snappy)}
body.mode-light .fars-map-stage::before{background:linear-gradient(180deg,rgba(56,189,248,0.20) 0%,rgba(148,163,184,0.05) 56%,rgba(255,255,255,0) 100%)}
.fars-map-stage.cam-3d::before{opacity:0.42}
.fars-cam-seg{position:absolute;top:12px;right:12px;z-index:8;display:grid;grid-template-columns:repeat(2,1fr);align-items:center;width:168px;padding:3px;border-radius:999px;background:rgba(12,20,36,0.84);border:1px solid rgba(255,255,255,0.20);box-shadow:inset 0 1px 0 rgba(255,255,255,0.16),0 6px 18px rgba(0,0,0,0.28);direction:ltr;pointer-events:auto}
body.mode-light .fars-cam-seg{background:rgba(255,255,255,0.92);border-color:rgba(15,23,42,0.12);box-shadow:inset 0 1px 0 rgba(255,255,255,0.9),0 6px 16px rgba(15,23,42,0.12)}
.fars-cam-thumb{position:absolute;top:3px;bottom:3px;left:3px;width:calc((100% - 6px) / 2);border-radius:999px;background:rgba(255,255,255,0.95);box-shadow:0 2px 8px rgba(0,0,0,0.24);transform:translate3d(100%,0,0);transition:transform .32s var(--ease-spring);pointer-events:none;z-index:0;will-change:transform}
.fars-map-stage.cam-2d .fars-cam-thumb{transform:translate3d(0%,0,0)}
.fars-map-stage.cam-3d .fars-cam-thumb{transform:translate3d(100%,0,0)}
body.mode-light .fars-cam-thumb{background:#0f172a;box-shadow:0 2px 8px rgba(15,23,42,0.22)}
.fars-cam-btn{position:relative;z-index:1;padding:5px 4px;border:none;border-radius:999px;background:transparent;color:#e2e8f0;font-family:inherit;font-size:10.5px;font-weight:700;line-height:1.25;white-space:nowrap;cursor:pointer;direction:rtl;transition:color .2s ease,opacity .16s ease}
html[dir="ltr"] .fars-cam-btn{direction:ltr}
body.mode-light .fars-cam-btn{color:#334155}
.fars-cam-btn.active{color:#0f172a}
body.mode-light .fars-cam-btn.active{color:#ffffff}
.fars-map-rig{position:absolute;inset:0;z-index:2;transform-style:preserve-3d;-webkit-transform-style:preserve-3d;transform-origin:50% 52%;transition:transform .54s var(--ease-snappy);will-change:transform;pointer-events:none}
.fars-map-stage.cam-2d .fars-map-rig{transform:translate3d(0,4px,0) rotateX(0deg) rotateZ(0deg) scale3d(0.985,0.985,1)}
.fars-map-stage.cam-3d .fars-map-rig{transform:translate3d(0,6px,0) rotateX(27deg) rotateZ(-4.5deg) scale3d(0.955,0.99,1)}
.fars-map-stage.cam-front .fars-map-rig{transform:translate3d(0,12px,8px) rotateX(50deg) rotateZ(0deg) scale3d(0.965,1.08,1)}
.fars-relief-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;transform:translate3d(0,0,0)}
.fars-front-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;transition:transform .54s var(--ease-snappy);will-change:transform}
.fars-map-stage.cam-2d .fars-front-canvas{transform:translate3d(0,0,1px)}
.fars-map-stage.cam-3d .fars-front-canvas{transform:translate3d(0,-2px,13px)}
.fars-map-stage.cam-front .fars-front-canvas{transform:translate3d(0,-4px,25px) scale(0.985)}
.fars-map-pts{position:absolute;inset:0;z-index:3;pointer-events:none;transform-style:preserve-3d;-webkit-transform-style:preserve-3d;transform:translate3d(0,0,2px)}
.fars-map-pt{position:absolute;width:24px;height:24px;transform:translate3d(-50%,-50%,0);transform-style:preserve-3d;-webkit-transform-style:preserve-3d;border:none;background:transparent;padding:0;margin:0;cursor:pointer;display:flex;align-items:center;justify-content:center;pointer-events:auto;-webkit-tap-highlight-color:transparent;outline:none}
.fars-map-pt.active{z-index:5}
.fars-map-ring{position:absolute;width:17px;height:17px;border-radius:50%;border:1.5px solid rgba(56,189,248,0.74);background:rgba(56,189,248,0.16);opacity:0;transform:scale(0.55);transition:opacity .26s ease,transform .32s var(--ease-spring);pointer-events:none}
body.mode-light .fars-map-ring{border-color:rgba(2,132,199,0.72);background:rgba(14,165,233,0.18)}
.fars-map-pt.is-wet .fars-map-ring{opacity:0.88;transform:scale(1)}
.fars-map-pt.is-heavy .fars-map-ring{opacity:1;transform:scale(1.24);border-color:rgba(34,211,238,0.95);background:rgba(14,165,233,0.28)}
.fars-map-dot{position:relative;z-index:1;width:6px;height:6px;border-radius:50%;background:rgba(226,232,240,0.84);border:1px solid rgba(15,23,42,0.68);box-shadow:0 1px 4px rgba(0,0,0,0.48);transition:transform .34s var(--ease-snappy),opacity .18s ease,box-shadow .2s ease;pointer-events:none}
body.mode-light .fars-map-dot{background:rgba(51,65,85,0.80);border-color:rgba(255,255,255,0.92);box-shadow:0 1px 3px rgba(15,23,42,0.24)}
.fars-map-stage.cam-3d .fars-map-dot{transform:rotateX(-18deg)}
.fars-map-stage.cam-front .fars-map-dot{transform:rotateX(-38deg)}
.fars-map-pt.active .fars-map-dot{width:9px;height:9px;background:#ffffff;border:2px solid #0f172a;box-shadow:0 0 0 5px rgba(147,197,253,0.34),0 2px 8px rgba(0,0,0,0.5);transform:scale(1.12)}
.fars-map-stage.cam-3d .fars-map-pt.active .fars-map-dot{transform:rotateX(-18deg) scale(1.12)}
.fars-map-stage.cam-front .fars-map-pt.active .fars-map-dot{transform:rotateX(-38deg) scale(1.14)}
body.mode-light .fars-map-pt.active .fars-map-dot{background:#0f172a;border-color:#ffffff;box-shadow:0 0 0 5px rgba(30,41,59,0.20),0 2px 6px rgba(15,23,42,0.24)}
.fars-map-pt:focus-visible .fars-map-dot{box-shadow:0 0 0 4px rgba(147,197,253,0.55)}
.fars-map-pill{position:absolute;left:0;top:0;z-index:6;pointer-events:none;padding:5px 11px;border-radius:999px;background:rgba(15,23,40,0.92);border:1px solid rgba(226,232,240,0.28);color:#f8fafc;font-size:11.5px;font-weight:700;white-space:nowrap;box-shadow:0 8px 22px rgba(0,0,0,0.40);transform-origin:50% 100%;transform:translate3d(var(--px,0px),var(--py,0px),3px) rotateZ(0deg) rotateX(0deg);transition:transform .38s var(--ease-snappy),opacity .18s ease;display:inline-flex;align-items:center;gap:5px;direction:rtl;will-change:transform,opacity;opacity:0}
.fars-map-stage.cam-3d .fars-map-pill{transform:translate3d(var(--px,0px),var(--py,0px),14px) rotateZ(4.5deg) rotateX(-24deg)}
.fars-map-stage.cam-front .fars-map-pill{transform:translate3d(var(--px,0px),var(--py,0px),22px) rotateZ(0deg) rotateX(-45deg)}
body.mode-light .fars-map-pill{background:rgba(255,255,255,0.96);border-color:rgba(30,41,59,0.16);color:#0f172a;box-shadow:0 8px 18px rgba(15,23,42,0.16)}
.fars-map-hint{margin:8px auto 0;max-width:100%;text-align:center;color:var(--muted);font-size:11px;font-weight:500;line-height:1.45;padding:0 6px}
.fars-tl-bar{margin-top:10px;padding:9px 11px 8px;border-radius:18px;background:var(--tile-bg);border:1px solid var(--card-border);display:flex;flex-direction:column;gap:6px}
.fars-tl-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:19px}
.fars-tl-time{font-size:11.5px;font-weight:700;color:var(--fg);font-variant-numeric:tabular-nums;display:inline-flex;align-items:center;gap:6px;flex-shrink:0}
.fars-tl-dot{width:6px;height:6px;border-radius:50%;background:#10b981;box-shadow:0 0 6px rgba(16,185,129,0.65);flex-shrink:0;transition:background .22s ease,box-shadow .22s ease}
.fars-tl-bar.is-forecast .fars-tl-dot{background:#38bdf8;box-shadow:0 0 7px rgba(56,189,248,0.7)}
.fars-tl-meta{display:inline-flex;align-items:center;gap:6px;min-width:0}
.fars-tl-front{font-size:10.5px;font-weight:600;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fars-tl-now{display:none;padding:2px 8px;border-radius:999px;border:1px solid var(--card-border);background:var(--card);color:var(--accent);font-family:inherit;font-size:10px;font-weight:700;cursor:pointer;flex-shrink:0}
.fars-tl-bar.is-forecast .fars-tl-now{display:inline-flex;align-items:center}
.fars-tl-ctrl{display:flex;align-items:center;gap:10px;direction:ltr}
.fars-tl-play{width:32px;height:32px;border-radius:50%;border:none;background:var(--accent);color:var(--accent-fg);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;box-shadow:0 3px 10px rgba(0,0,0,0.18);transition:transform .16s var(--ease-spring),opacity .16s ease}
.fars-tl-play:active{transform:scale(0.91)}
.fars-tl-play svg{width:13px;height:13px;fill:currentColor}
.fars-tl-slider-col{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.fars-tl-slider-wrap{position:relative;width:100%;height:18px;display:flex;align-items:center;direction:ltr}
.fars-tl-track{position:relative;width:100%;height:6px;border-radius:999px;background:rgba(148,163,184,0.22);overflow:hidden;box-shadow:inset 0 1px 2px rgba(0,0,0,0.20)}
body.mode-light .fars-tl-track{background:rgba(15,23,42,0.12)}
.fars-tl-fill{width:100%;height:100%;border-radius:999px;background:rgba(255,255,255,0.34);transform-origin:left center;transform:scaleX(0);will-change:transform}
body.mode-light .fars-tl-fill{background:rgba(15,23,42,0.26)}
.fars-tl-rail{position:absolute;left:0;right:0;top:50%;height:0;pointer-events:none;z-index:2;transform:translate3d(0%,0,0);will-change:transform}
.fars-tl-thumb{position:absolute;left:0;top:0;width:15px;height:15px;border-radius:50%;background:#ffffff;border:2px solid rgba(15,23,42,0.22);box-shadow:0 2px 7px rgba(0,0,0,0.32);transform:translate3d(-50%,-50%,0) scale(1);transition:transform .18s var(--ease-spring)}
body.mode-light .fars-tl-thumb{background:#0f172a;border-color:#ffffff}
.fars-tl-bar.is-scrubbing .fars-tl-thumb{transform:translate3d(-50%,-50%,0) scale(1.22)}
.fars-tl-range{position:absolute;inset:-6px 0;width:100%;height:30px;margin:0;opacity:0;cursor:pointer;-webkit-appearance:none;appearance:none;touch-action:none;z-index:3}
.fars-tl-days{display:flex;justify-content:space-between;align-items:center;width:100%;direction:ltr}
.fars-tl-day{border:none;background:transparent;padding:1px 4px;border-radius:6px;color:var(--muted);font-family:inherit;font-size:9.5px;font-weight:600;cursor:pointer;opacity:0.76;transition:opacity .16s ease,color .16s ease,background .16s ease;white-space:nowrap}
.fars-tl-day.active{opacity:1;color:var(--fg);font-weight:700;background:rgba(148,163,184,0.18)}
.wind-stats3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}
.rs-pill{background:var(--tile-bg);border:1px solid var(--card-border);border-radius:16px;padding:9px 10px;display:flex;flex-direction:column;gap:3px}
.rs-lbl{font-size:10.5px;color:var(--muted);font-weight:600}
.rs-val{font-size:13px;font-weight:700;display:inline-flex;align-items:center;gap:5px}
.rs-dir-ico{width:13px;height:13px;color:var(--accent);transition:transform .32s var(--ease-snappy);flex-shrink:0}

.aqi-grid{display:grid;grid-template-columns:minmax(108px,124px) minmax(0,1fr);gap:16px;align-items:center}
.aqi-badge-box{aspect-ratio:1/1;border-radius:22px;background:var(--tile-bg);border:1px solid var(--card-border);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:10px;min-width:0}
.aqi-big{font-size:30px;font-weight:700;line-height:1}.aqi-lbl{font-size:11.5px;font-weight:700;line-height:1.3}
.poll-list{display:flex;flex-direction:column;gap:5px;font-size:12px;min-width:0}
.poll-row{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid var(--divider);padding-bottom:3px}.poll-row:last-child{border-bottom:none;padding-bottom:0}
.poll-k{color:var(--muted);font-weight:600}.poll-v{font-weight:700;direction:ltr;unicode-bidi:isolate}
.aqi-strip{display:grid;grid-template-columns:repeat(8,1fr);gap:4px;margin-top:12px;direction:ltr}
.aqi-bar-seg{height:7px;border-radius:999px}

.hist-trigger{cursor:pointer;display:flex;flex-direction:column;gap:8px}
.hist-mini-svg{width:100%;height:56px;display:block}
.conf-foot{text-align:center;font-size:11.5px;color:var(--muted);padding:4px 0}

.geo-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding-top:72px;padding-bottom:12px}
.g-tile{
  position:relative;min-height:172px;
  background:var(--card);
  border:1px solid var(--card-border);
  border-radius:22px;padding:13px 13px 11px;overflow:hidden;
  display:flex;flex-direction:column;align-items:stretch;justify-content:space-between;gap:6px;
  box-shadow:inset 0 1px 0 var(--glass-rim),0 8px 22px rgba(0,0,0,0.11);
  transition:transform .14s ease-out;
}
.g-tile:active{transform:scale(0.975)}
.g-head{display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--fg);opacity:0.84;font-weight:600;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:18px}
.g-ico{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0;opacity:0.92}
.g-viz{position:relative;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:84px}
.g-svg{display:block;overflow:visible}
.g-arc{transition:stroke-dashoffset .65s var(--ease-snappy)}
.g-needle{transition:transform .65s var(--ease-snappy);transform-box:view-box}
.g-dot-move,.g-fill-move{transition:transform .65s var(--ease-snappy)}
.g-center-val{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;font-size:21px;font-weight:700;line-height:1.1;font-variant-numeric:tabular-nums}
.g-center-val.sm{font-size:18px;padding-top:16px}
.g-center-val.xs{font-size:16px;padding-top:20px}
.g-tile-val{font-size:23px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums;text-align:center}
.g-tile-unit{font-size:11px;font-weight:600;opacity:0.72;margin-top:1px}
.g-foot{font-size:11.5px;color:var(--muted);display:flex;align-items:center;justify-content:center;gap:5px;flex-wrap:wrap;line-height:1.35;min-height:22px;text-align:center}
.dew-chip{display:inline-flex;align-items:center;justify-content:center;gap:5px;background:rgba(56,189,248,0.18);border:1px solid rgba(56,189,248,0.32);color:var(--fg);padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700}
body.mode-light .dew-chip{background:rgba(14,165,233,0.12);border-color:rgba(14,165,233,0.26);color:#0369a1}
.g-badge{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;background:var(--tile-bg);border:1px solid var(--card-border);font-size:11px;font-weight:700;color:var(--fg)}
.aqi-dot{width:7px;height:7px;border-radius:50%;display:inline-block;flex-shrink:0}
.g-day-times{width:100%;display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:600;color:var(--muted);padding:0 2px}
@keyframes tileReveal{from{opacity:0.01;transform:translate3d(0,6px,0)}to{opacity:1;transform:translate3d(0,0,0)}}
#tab-details.active .g-tile{animation:tileReveal .24s var(--ease-snappy) both}
#tab-details.active .g-tile:nth-child(3),#tab-details.active .g-tile:nth-child(4){animation-delay:20ms}
#tab-details.active .g-tile:nth-child(5),#tab-details.active .g-tile:nth-child(6){animation-delay:40ms}
#tab-details.active .g-tile:nth-child(7),#tab-details.active .g-tile:nth-child(8){animation-delay:60ms}
#tab-details.active .g-tile:nth-child(9),#tab-details.active .g-tile:nth-child(10){animation-delay:80ms}

#tab-activities,#tab-astro{padding-top:72px}
.act-summary-grid{display:grid;grid-template-columns:1fr;gap:12px}
.act-banner{background:var(--card);border:1px solid var(--card-border);box-shadow:inset 0 1px 0 var(--glass-rim),0 8px 22px rgba(0,0,0,0.10);border-radius:22px;padding:15px 17px;display:flex;align-items:center;gap:12px}
.act-card{background:var(--card);border:1px solid var(--card-border);box-shadow:inset 0 1px 0 var(--glass-rim),0 8px 22px rgba(0,0,0,0.10);border-radius:22px;padding:17px 18px;display:flex;flex-direction:column;justify-content:space-between;gap:12px}
.act-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}.act-title{font-size:12.5px;color:var(--muted);font-weight:600}.act-status{font-size:15px;font-weight:700;margin-top:3px}.act-score{font-size:21px;font-weight:700;direction:ltr}
.act-best-pill{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;padding:4px 10px;border-radius:999px;background:rgba(56,189,248,0.15);border:1px solid rgba(56,189,248,0.28);font-size:11px;font-weight:700;color:var(--fg)}
body.mode-light .act-best-pill{background:rgba(14,165,233,0.10);color:#0369a1}
.act-dots{display:grid;grid-template-columns:repeat(10,1fr);gap:6px;align-items:end;height:28px;direction:ltr}.act-dot{border-radius:999px}.act-times{display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);direction:ltr}
.astro-hero-card{position:relative;background:var(--card);border:1px solid var(--card-border);border-radius:22px;padding:16px 18px 14px;box-shadow:inset 0 1px 0 var(--glass-rim),0 8px 22px rgba(0,0,0,0.11);overflow:hidden}
.astro-hero-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}
.astro-hero-title{font-size:13.5px;font-weight:700;display:flex;align-items:center;gap:6px}
.astro-phase-pill{display:inline-flex;align-items:center;gap:5px;padding:4px 11px;border-radius:999px;background:var(--tile-bg);border:1px solid var(--card-border);font-size:11px;font-weight:700;color:var(--fg)}
.astro-phase-dot{width:7px;height:7px;border-radius:50%;background:#fbbf24}
.astro-phase-pill.is-night .astro-phase-dot{background:#93c5fd}
.astro-arc-svg{width:100%;height:142px;display:block;overflow:visible}
.astro-arc-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;padding-top:10px;border-top:1px solid var(--divider);font-size:11.5px;color:var(--muted)}
.astro-arc-pct{display:inline-flex;align-items:center;gap:6px;font-weight:700;color:var(--fg)}
.astro-progress-track{flex:1;max-width:130px;height:5px;border-radius:999px;background:var(--tile-bg);overflow:hidden;direction:ltr}
.astro-progress-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#fbbf24,#f97316)}
.astro-progress-fill.is-night{background:linear-gradient(90deg,#60a5fa,#818cf8)}
.astro-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.astro-cell{position:relative;background:var(--card);border:1px solid var(--card-border);border-radius:20px;padding:14px 15px;box-shadow:inset 0 1px 0 var(--glass-rim),0 8px 18px rgba(0,0,0,0.10);display:flex;flex-direction:column;gap:5px;transition:transform .18s var(--ease-snappy)}
.astro-cell:active{transform:scale(0.97)}
.astro-cell-top{display:flex;align-items:center;justify-content:space-between;gap:6px}
.astro-ico-badge{width:28px;height:28px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;background:var(--tile-bg);border:1px solid var(--card-border);flex-shrink:0}
.astro-ico-badge svg{width:15px;height:15px;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.astro-ico-sr{color:#fbbf24}.astro-ico-ss{color:#fb923c}.astro-ico-gold{color:#fde047}.astro-ico-blue{color:#60a5fa}
.astro-lbl{font-size:11.5px;color:var(--muted);font-weight:600}
.astro-val{font-size:20px;font-weight:700;letter-spacing:-0.3px;font-variant-numeric:tabular-nums}
.astro-val.compact{font-size:14.5px;letter-spacing:0}
.astro-sub{font-size:11px;color:var(--muted);line-height:1.45}
.moon-card{position:relative;background:var(--card);border:1px solid var(--card-border);border-radius:22px;padding:18px;display:flex;align-items:center;gap:16px;box-shadow:inset 0 1px 0 var(--glass-rim),0 8px 22px rgba(0,0,0,0.11);overflow:hidden}
.moon-disc-wrap{position:relative;width:68px;height:68px;flex-shrink:0;display:flex;align-items:center;justify-content:center}
.moon-halo{position:absolute;inset:-6px;border-radius:50%;background:radial-gradient(circle,rgba(226,232,240,0.24) 0%,rgba(148,163,184,0.06) 52%,rgba(0,0,0,0) 72%);pointer-events:none}
.moon-disc{position:relative;width:62px;height:62px;z-index:1}
.moon-info{flex:1;min-width:0}
.moon-kicker{font-size:11px;color:var(--muted);font-weight:600}
.moon-title{font-size:18px;font-weight:700;margin-top:2px}
.moon-sub{font-size:12px;color:var(--muted);margin-top:3px;line-height:1.55}
.moon-meter{margin-top:9px;display:flex;align-items:center;gap:8px}
.moon-meter-track{flex:1;height:5px;border-radius:999px;background:var(--tile-bg);overflow:hidden;direction:ltr}
.moon-meter-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#cbd5e1,#f8fafc)}
body.mode-light .moon-meter-fill{background:linear-gradient(90deg,#64748b,#334155)}
.moon-meter-val{font-size:11px;font-weight:700;direction:ltr;font-variant-numeric:tabular-nums;min-width:34px;text-align:right}
.moon-meta-row{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.moon-chip{font-size:10.5px;font-weight:600;padding:3px 9px;border-radius:999px;background:var(--tile-bg);border:1px solid var(--card-border);color:var(--muted)}
.events-card{background:var(--card);border:1px solid var(--card-border);border-radius:22px;padding:14px 16px;box-shadow:inset 0 1px 0 var(--glass-rim),0 8px 20px rgba(0,0,0,0.10)}
.events-list{display:flex;flex-direction:column;gap:8px}
.ev-row{background:var(--tile-bg);border:1px solid var(--card-border);border-radius:16px;padding:11px 13px;display:flex;align-items:center;gap:11px;transition:transform .16s var(--ease-snappy),opacity .16s ease}
.ev-row.is-past{opacity:0.62}
.ev-ico{width:34px;height:34px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;background:rgba(147,197,253,0.14);color:var(--accent);flex-shrink:0}
body.mode-light .ev-ico{background:rgba(54,48,50,0.08)}
.ev-body{flex:1;min-width:0}
.ev-name{font-size:13px;font-weight:700;line-height:1.4}.ev-date{font-size:11px;color:var(--muted);margin-top:2px}
.ev-badge{font-size:10.5px;font-weight:700;padding:4px 9px;border-radius:999px;background:var(--card);border:1px solid var(--card-border);color:var(--fg);white-space:nowrap;flex-shrink:0}
.ev-badge.is-soon{background:rgba(251,191,36,0.18);border-color:rgba(251,191,36,0.42);color:#fde68a}
body.mode-light .ev-badge.is-soon{color:#92400e;background:rgba(245,158,11,0.16)}
@keyframes astroReveal{from{opacity:0;transform:translate3d(0,10px,0)}to{opacity:1;transform:translate3d(0,0,0)}}
#tab-astro.active .astro-hero-card{animation:astroReveal .24s var(--ease-snappy) both}
#tab-astro.active .astro-grid{animation:astroReveal .26s var(--ease-snappy) .04s both}
#tab-astro.active .moon-card{animation:astroReveal .28s var(--ease-snappy) .08s both}
#tab-astro.active .events-card{animation:astroReveal .3s var(--ease-snappy) .12s both}
@media (prefers-reduced-motion:reduce){#tab-astro.active>*,#tab-details.active .g-tile,.tab-view.anim-next,.tab-view.anim-prev,.scrub-overlay.open{animation:none !important}.cm-tab-thumb,.nav-thumb,.fars-cam-thumb,.fars-map-rig,.fars-front-canvas,.g-arc,.g-needle,.g-dot-move,.g-fill-move,.g-tile{transition:none !important}}
.m-card,.g-tile,.act-card,.astro-hero-card,.astro-cell,.moon-card,.events-card,.fars-cities-card{contain:layout paint style}
#tab-activities .act-card,#tab-astro .astro-hero-card,#tab-astro .moon-card,#tab-astro .events-card{content-visibility:auto;contain-intrinsic-size:auto 160px}
body.gfx-low .compact-header,body.gfx-low .scrub-bottom,body.gfx-low .nav-pill,body.gfx-low .menu-sq-btn,body.gfx-low .scrub-top-time,body.gfx-low .fars-map-pill,body.gfx-low .fars-cam-seg,
body.gfx-mid .compact-header,body.gfx-mid .scrub-bottom,body.gfx-mid .nav-pill,body.gfx-mid .menu-sq-btn,body.gfx-mid .scrub-top-time,body.gfx-mid .fars-map-pill,body.gfx-mid .fars-cam-seg{backdrop-filter:none;-webkit-backdrop-filter:none}
body.gfx-mid .nav-pill,body.gfx-mid .menu-sq-btn,body.gfx-low .nav-pill,body.gfx-low .menu-sq-btn{background:rgba(16,42,84,0.86);box-shadow:inset 0 1px 0 rgba(255,255,255,0.28),0 10px 24px rgba(0,0,0,0.24)}
body.mode-dark.gfx-mid .nav-pill,body.mode-dark.gfx-mid .menu-sq-btn,body.mode-dark.gfx-low .nav-pill,body.mode-dark.gfx-low .menu-sq-btn{background:rgba(32,26,28,0.94)}
body.mode-light.gfx-mid .nav-pill,body.mode-light.gfx-mid .menu-sq-btn,body.mode-light.gfx-low .nav-pill,body.mode-light.gfx-low .menu-sq-btn{background:rgba(255,255,255,0.94)}

.bottom-dock{position:fixed;left:0;right:0;bottom:calc(16px + var(--safe-bottom,env(safe-area-inset-bottom,0px)));z-index:42;display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:460px;margin:0 auto;padding:0 calc(18px + var(--safe-right,env(safe-area-inset-right,0px))) 0 calc(18px + var(--safe-left,env(safe-area-inset-left,0px)));pointer-events:none;direction:ltr;transition:opacity .24s var(--ease-snappy),transform .28s var(--ease-snappy)}
.bottom-dock::before{content:"";position:fixed;left:0;right:0;bottom:0;height:calc(96px + var(--safe-bottom,env(safe-area-inset-bottom,0px)));background:linear-gradient(180deg,transparent 0%,var(--dock-fade) 100%);pointer-events:none;z-index:-1;transition:opacity .24s ease}
.dock-circle-btn{pointer-events:auto;width:48px;height:48px;border-radius:999px;border:1px solid rgba(255,255,255,0.32);background:var(--pill-bg);color:var(--fg);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 8px 28px rgba(0,0,0,0.18),inset 0 1px 0 rgba(255,255,255,0.42);backdrop-filter:blur(14px) saturate(160%);-webkit-backdrop-filter:blur(14px) saturate(160%);transition:transform .28s var(--ease-snappy),opacity .24s var(--ease-snappy);flex-shrink:0;will-change:transform,opacity}
.dock-circle-btn:active{transform:scale(0.94)}
.dock-circle-btn svg{width:20px;height:20px;stroke:currentColor;fill:none;stroke-width:1.85;stroke-linecap:round;stroke-linejoin:round}
.bottom-dock.capsule-open .dock-circle-btn{opacity:0;transform:scale(0.8);pointer-events:none}
.bottom-dock.capsule-peek .dock-circle-btn{opacity:0.22;transform:scale(0.86)}
.dock-center-wrap{position:relative;flex:1;display:flex;align-items:center;justify-content:center;min-height:48px;pointer-events:none}
.dock-dots-pill{position:relative;pointer-events:auto;min-height:38px;padding:0 15px;border-radius:999px;border:1px solid rgba(255,255,255,0.32);background:var(--pill-bg);color:var(--fg);display:inline-flex;align-items:center;justify-content:center;gap:7px;box-shadow:0 8px 28px rgba(0,0,0,0.18),inset 0 1px 0 rgba(255,255,255,0.42);backdrop-filter:blur(14px) saturate(160%);-webkit-backdrop-filter:blur(14px) saturate(160%);cursor:pointer;max-width:100%;overflow:hidden;touch-action:none;transition:transform .28s var(--ease-snappy),opacity .22s var(--ease-snappy);will-change:transform,opacity}
.dock-dots-pill:active{transform:scale(0.95)}
.dock-dots-pill.is-bounce{animation:capBounce .36s var(--ease-snappy)}
@keyframes capBounce{0%{transform:scale(1)}35%{transform:scale(1.07)}100%{transform:scale(1)}}
.bottom-dock.capsule-open .dock-dots-pill,.bottom-dock.capsule-peek .dock-dots-pill{opacity:0;transform:scale(0.84);pointer-events:none}
.capsule-sheen{position:absolute;inset:0;pointer-events:none;background:linear-gradient(108deg,transparent 24%,rgba(255,255,255,0.48) 50%,transparent 76%);transform:translate3d(-130%,0,0);opacity:0}
.is-sheen .capsule-sheen{animation:capSheen 1.15s var(--ease-snappy) forwards}
@keyframes capSheen{0%{transform:translate3d(-130%,0,0);opacity:0}18%{opacity:0.85}100%{transform:translate3d(130%,0,0);opacity:0}}
.capsule-hint-pill{position:absolute;bottom:calc(100% + 10px);left:50%;transform:translate3d(-50%,6px,0) scale(0.94);opacity:0;pointer-events:none;white-space:nowrap;padding:6px 13px;border-radius:999px;background:rgba(16,42,84,0.68);border:1px solid rgba(255,255,255,0.32);color:#ffffff;font-size:11.5px;font-weight:700;letter-spacing:-0.1px;box-shadow:0 8px 22px rgba(0,0,0,0.18),inset 0 1px 0 rgba(255,255,255,0.38);backdrop-filter:blur(12px) saturate(150%);-webkit-backdrop-filter:blur(12px) saturate(150%);transition:opacity .26s var(--ease-snappy),transform .30s var(--ease-snappy);direction:rtl;z-index:4}
.capsule-hint-pill.show{opacity:1;transform:translate3d(-50%,0,0) scale(1)}
body.mode-light .capsule-hint-pill{background:rgba(255,255,255,0.88);border-color:rgba(15,23,42,0.12);color:#0f172a;box-shadow:0 8px 20px rgba(15,23,42,0.12)}
.capsule-menu{position:absolute;left:50%;bottom:0;width:min(352px,calc(100vw - 28px));padding:5px;border-radius:999px;border:1px solid rgba(255,255,255,0.36);background:var(--pill-bg);color:var(--fg);box-shadow:0 14px 36px rgba(0,0,0,0.24),inset 0 1px 0 rgba(255,255,255,0.48);backdrop-filter:blur(16px) saturate(170%);-webkit-backdrop-filter:blur(16px) saturate(170%);display:grid;grid-template-columns:repeat(4,1fr);align-items:center;direction:rtl;overflow:hidden;opacity:0;pointer-events:none;transform:translate3d(-50%,8px,0) scale(0.72);transform-origin:center bottom;transition:transform .34s var(--ease-snappy),opacity .24s var(--ease-snappy);will-change:transform,opacity;z-index:3}
.bottom-dock.capsule-open .capsule-menu{opacity:1;pointer-events:auto;transform:translate3d(-50%,0,0) scale(1)}
.bottom-dock.capsule-peek .capsule-menu{opacity:1;pointer-events:none;transform:translate3d(-50%,0,0) scale(0.98)}
.cap-thumb{position:absolute;top:5px;bottom:5px;right:5px;width:calc((100% - 10px) / 4);border-radius:999px;background:rgba(255,255,255,0.92);box-shadow:0 4px 14px rgba(0,0,0,0.16);opacity:0;transform:translate3d(0,0,0);transition:transform .24s var(--ease-snappy),opacity .18s ease;pointer-events:none;z-index:0}
.cap-thumb.show{opacity:1}
body.mode-light .cap-thumb{background:#0f172a}
.cap-opt{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:46px;padding:5px 2px;border:none;background:transparent;color:var(--fg);font-family:inherit;font-size:10.5px;font-weight:700;cursor:pointer;border-radius:999px;transition:color .18s ease,transform .16s var(--ease-snappy)}
.cap-opt:active{transform:scale(0.94)}
.cap-opt svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
.cap-opt.is-hot{color:#0f172a}
body.mode-light .cap-opt.is-hot{color:#ffffff}
body.mode-light .dock-circle-btn,body.mode-light .dock-dots-pill,body.mode-light .capsule-menu{border-color:rgba(15,23,42,0.12);box-shadow:0 8px 24px rgba(15,23,42,0.10),inset 0 1px 0 rgba(255,255,255,0.92);color:#0f172a}
body.gfx-mid .dock-circle-btn,body.gfx-mid .dock-dots-pill,body.gfx-mid .capsule-menu,body.gfx-mid .capsule-hint-pill,body.gfx-low .dock-circle-btn,body.gfx-low .dock-dots-pill,body.gfx-low .capsule-menu,body.gfx-low .capsule-hint-pill{backdrop-filter:none;-webkit-backdrop-filter:none;background:rgba(16,42,84,0.90)}
body.mode-dark.gfx-mid .dock-circle-btn,body.mode-dark.gfx-mid .dock-dots-pill,body.mode-dark.gfx-mid .capsule-menu,body.mode-dark.gfx-mid .capsule-hint-pill,body.mode-dark.gfx-low .dock-circle-btn,body.mode-dark.gfx-low .dock-dots-pill,body.mode-dark.gfx-low .capsule-menu,body.mode-dark.gfx-low .capsule-hint-pill{background:rgba(32,26,28,0.94)}
body.mode-light.gfx-mid .dock-circle-btn,body.mode-light.gfx-mid .dock-dots-pill,body.mode-light.gfx-mid .capsule-menu,body.mode-light.gfx-mid .capsule-hint-pill,body.mode-light.gfx-low .dock-circle-btn,body.mode-light.gfx-low .dock-dots-pill,body.mode-light.gfx-low .capsule-menu,body.mode-light.gfx-low .capsule-hint-pill{background:rgba(255,255,255,0.95)}
.dock-loc-ico{width:11px;height:11px;fill:currentColor;opacity:0.86;flex-shrink:0}
.dock-dot{width:6px;height:6px;border-radius:999px;background:currentColor;opacity:0.34;border:none;padding:0;cursor:pointer;transition:opacity .22s ease,transform .24s var(--ease-snappy)}
.dock-dot.active{opacity:1;transform:scale(1.24)}
.desk-sidebar{display:none}

.hero-cue-pill{display:inline-flex;align-items:center;justify-content:center;gap:6px;margin-top:12px;padding:6px 13px;border-radius:999px;background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.22);color:var(--fg);font-size:11.5px;font-weight:600;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
body.mode-light .hero-cue-pill{background:rgba(15,23,42,0.06);border-color:rgba(15,23,42,0.10);color:#1e293b}
.hourly-head-actions{display:inline-flex;align-items:center;gap:6px;flex-shrink:0}
.h-scrub-ico-btn{width:30px;height:30px;border-radius:999px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.10);color:var(--fg);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .16s var(--ease-snappy),background .18s ease}
.h-scrub-ico-btn:active{transform:scale(0.94)}
.h-scrub-ico-btn svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
body.mode-light .h-scrub-ico-btn{background:rgba(15,23,42,0.06);border-color:rgba(15,23,42,0.10);color:#0f172a}
.main-flow{display:flex;flex-direction:column;gap:14px;width:100%;transition:transform .28s var(--ease-settle),opacity .22s var(--ease-snappy);will-change:transform}
.main-flow.is-dragging{transition:none !important}
.today-split{display:flex;flex-direction:column;gap:14px;width:100%}
.geo-grid{padding-top:0 !important;padding-bottom:0 !important}
.metar-foot-btn{width:100%;display:flex;align-items:center;justify-content:center;gap:7px;padding:10px 14px;border-radius:16px;border:1px solid var(--card-border);background:var(--card);color:var(--muted);font-family:inherit;font-size:11.5px;font-weight:600;cursor:pointer;text-align:center;transition:transform .16s var(--ease-snappy),color .16s ease;min-height:42px}
.metar-foot-btn:active{transform:scale(0.985)}
.metar-foot-btn .src-dot{width:6px;height:6px;border-radius:50%;background:#34d399;flex-shrink:0}

.modal-bg{position:fixed;inset:0;z-index:60;background:rgba(4,8,18,0.68);display:none;align-items:flex-end;justify-content:center;padding:calc(12px + var(--safe-top,env(safe-area-inset-top,0px))) calc(12px + var(--safe-right,env(safe-area-inset-right,0px))) calc(12px + var(--safe-bottom,env(safe-area-inset-bottom,0px))) calc(12px + var(--safe-left,env(safe-area-inset-left,0px)))}
.modal-bg.center{align-items:center}.modal-bg.top-layer{z-index:95}.modal-bg.open{display:flex}
.sheet-box,.modal-box{width:100%;max-width:440px;max-height:88vh;max-height:calc(var(--app-vh,100dvh) * 0.88);overflow-y:auto;-webkit-overflow-scrolling:touch;background:#191516;color:#faf5f5;border:1px solid rgba(255,240,240,0.12);border-radius:28px;padding:20px;box-shadow:0 24px 50px rgba(0,0,0,0.52)}
body.mode-light .sheet-box,body.mode-light .modal-box{background:#ffffff;color:#181516;border-color:rgba(24,20,22,0.1)}
.sheet-title{font-size:15px;font-weight:700;display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;gap:8px}
.sec-lbl{font-size:12px;font-weight:700;opacity:0.78;margin:14px 0 8px}
.city-search-input{width:100%;min-height:40px;padding:8px 13px;border-radius:14px;border:1px solid rgba(148,163,184,0.28);background:rgba(148,163,184,0.10);color:inherit;font-family:inherit;font-size:13px;outline:none;margin-bottom:10px}
body.mode-light .city-search-input{background:#f1f5f9;border-color:rgba(15,23,42,0.12)}
.city-row-list{display:flex;flex-direction:column;gap:6px;max-height:46vh;overflow-y:auto;padding:2px 0}
.city-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 11px;border-radius:15px;border:1px solid rgba(148,163,184,0.16);background:rgba(148,163,184,0.08);color:inherit;cursor:pointer;transition:background .14s ease,border-color .14s ease;min-height:46px}
.city-row.active{background:rgba(56,189,248,0.18);border-color:rgba(56,189,248,0.44)}
body.mode-light .city-row.active{background:rgba(2,132,199,0.10);border-color:rgba(2,132,199,0.34)}
.city-row-main{display:flex;align-items:center;gap:8px;min-width:0;flex:1}
.city-row-name{font-size:13.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.city-row-end{display:flex;align-items:center;gap:8px;flex-shrink:0}
.city-row-tmp{font-size:15px;font-weight:700}
.city-star-btn{width:30px;height:30px;border-radius:999px;border:none;background:transparent;color:inherit;opacity:0.46;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;transition:opacity .15s ease,transform .12s ease}
.city-star-btn.pinned{opacity:1;color:#fbbf24}
.city-star-btn:active{transform:scale(0.88)}
.city-star-btn svg{width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.city-star-btn.pinned svg{fill:currentColor}
.city-tools-bar{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin-top:12px;padding-top:12px;border-top:1px solid rgba(148,163,184,0.18)}
.city-tool-btn{min-height:40px;padding:7px 6px;border-radius:13px;border:1px solid rgba(148,163,184,0.22);background:rgba(148,163,184,0.10);color:inherit;font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap}
.city-opt{min-height:36px;padding:6px 8px;border-radius:12px;border:1px solid rgba(148,163,184,0.24);background:rgba(148,163,184,0.10);color:inherit;font-family:inherit;font-size:12px;font-weight:600;cursor:pointer}
.city-opt.active{background:#2563eb;color:#fff;border-color:transparent}
.mode-row{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}.lang-row{display:grid;grid-template-columns:1fr 1fr;gap:7px}
.menu-q-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.menu-q-grid .city-opt{font-size:11.5px;padding:6px 4px}
.fx-preview-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:14px 0 8px}
.fx-preview-head .sec-lbl{margin:0}
.fx-preview-fps{font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(56,189,248,0.18);border:1px solid rgba(56,189,248,0.34);color:#7dd3fc}
body.mode-light .fx-preview-fps{background:rgba(2,132,199,0.10);color:#0369a1;border-color:rgba(2,132,199,0.22)}
.fx-preview-row{display:flex;align-items:center;gap:6px;overflow-x:auto;scrollbar-width:none;padding:2px 0 4px;-webkit-overflow-scrolling:touch}
.fx-preview-row::-webkit-scrollbar{display:none}
.fx-pv-pill{flex-shrink:0;min-height:34px;padding:5px 12px;border-radius:999px;border:1px solid rgba(148,163,184,0.26);background:rgba(148,163,184,0.12);color:inherit;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;transition:transform .14s var(--ease-snappy),background .16s ease,color .16s ease}
.fx-pv-pill:active{transform:scale(0.95)}
.fx-pv-pill.active{background:#2563eb;color:#ffffff;border-color:transparent}
#menu-sheet.preview-peek{background:transparent;pointer-events:none;align-items:flex-end}
#menu-sheet.preview-peek .sheet-box{pointer-events:auto;background:rgba(14,24,46,0.74);border-color:rgba(255,255,255,0.24);backdrop-filter:blur(14px) saturate(150%);-webkit-backdrop-filter:blur(14px) saturate(150%);padding:14px 16px;border-radius:24px;box-shadow:0 14px 34px rgba(0,0,0,0.32)}
body.mode-light #menu-sheet.preview-peek .sheet-box{background:rgba(255,255,255,0.88);border-color:rgba(15,23,42,0.14);color:#0f172a}
#menu-sheet.preview-peek .pv-hide{display:none}
#menu-sheet.preview-peek .fx-preview-head{margin-top:0}
.fx-pv-head-r{display:inline-flex;align-items:center;gap:6px}
.fx-pv-lock-btn{border:1px solid rgba(148,163,184,0.28);background:rgba(148,163,184,0.12);color:inherit;font-family:inherit;font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px;cursor:pointer;transition:transform .14s var(--ease-snappy)}
.fx-pv-lock-btn:active{transform:scale(0.94)}
.fx-unlock-box{margin:12px 0 4px;padding:10px 12px;border-radius:16px;background:rgba(148,163,184,0.10);border:1px solid rgba(148,163,184,0.22)}
.fx-unlock-row{display:flex;align-items:center;gap:7px}
.fx-unlock-in{flex:1;min-width:0;min-height:36px;padding:6px 11px;border-radius:11px;border:1px solid rgba(148,163,184,0.32);background:rgba(15,23,42,0.26);color:inherit;font-family:inherit;font-size:12.5px;outline:none}
body.mode-light .fx-unlock-in{background:#f1f5f9;border-color:rgba(15,23,42,0.14)}
.fx-unlock-go{min-height:36px;padding:6px 13px;border-radius:11px;border:none;background:#2563eb;color:#ffffff;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;flex-shrink:0}
.fx-unlock-err{font-size:11.5px;color:#f87171;margin-top:6px;min-height:14px}
.settings-ver-sig{text-align:center;font-size:11px;opacity:0.46;margin-top:2px;padding:4px 8px;letter-spacing:0.2px;cursor:default}
.sheet-links{display:flex;flex-direction:column;gap:8px;margin-top:14px}
.sheet-row-btn{display:flex;align-items:center;justify-content:space-between;text-decoration:none;width:100%;min-height:42px;padding:0 14px;border-radius:14px;border:1px solid rgba(148,163,184,0.22);background:rgba(148,163,184,0.08);color:inherit;font-family:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.safe-dot{width:7px;height:7px;border-radius:50%;background:#10b981;box-shadow:0 0 6px #10b981;display:inline-block}
.copyright-btn{text-align:center;font-size:11.5px;opacity:0.75;margin-top:14px;padding:8px;cursor:pointer}
.cmp-box{margin-top:8px;padding:12px;border-radius:16px;background:rgba(148,163,184,0.10)}.cmp-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.cmp-col{background:rgba(15,23,42,0.18);border-radius:12px;padding:10px 8px;text-align:center;font-size:12px;line-height:1.65}.cmp-select{width:100%;padding:7px 10px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:inherit;font-family:inherit;font-size:12px;font-weight:600}.cmp-select option{background:#191516;color:#fff}
.hd-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}.hd-cell{background:rgba(148,163,184,0.12);border-radius:14px;padding:10px 12px;font-size:12px;line-height:1.6}
.day-nav-btn{width:32px;height:32px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:rgba(148,163,184,0.12);color:inherit;cursor:pointer;font-size:15px;display:inline-flex;align-items:center;justify-content:center}
.d-row:active,.g-tile:active,.src-chip.is-tap:active{transform:scale(0.985)}
.tap-chev{width:13px;height:13px;stroke:currentColor;fill:none;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round;opacity:0.50;flex-shrink:0;margin-inline-start:auto}
.metar-icao-pill{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.34);color:#7dd3fc;margin-inline-start:6px}
body.mode-light .metar-icao-pill{background:rgba(2,132,199,0.10);color:#0369a1;border-color:rgba(2,132,199,0.24)}
.moon-star-pill{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;background:rgba(99,102,241,0.18);border:1px solid rgba(129,140,248,0.34);font-size:11px;font-weight:700;color:var(--fg);margin-top:6px}
body.mode-light .moon-star-pill{background:rgba(79,70,229,0.10);border-color:rgba(79,70,229,0.24);color:#3730a3}
#detailSheet{display:flex;opacity:0;pointer-events:none;visibility:hidden;transition:opacity .26s var(--ease-snappy),visibility 0s linear .26s;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
#detailSheet.open{opacity:1;pointer-events:auto;visibility:visible;transition:opacity .26s var(--ease-snappy),visibility 0s linear 0s}
#detailSheet .sheet-box{transform:translate3d(0,28px,0);transition:transform .26s var(--ease-snappy);will-change:transform}
#detailSheet.open .sheet-box{transform:translate3d(0,0,0)}
.ds-handle{width:38px;height:4px;border-radius:999px;background:rgba(148,163,184,0.42);margin:-6px auto 12px}
.ds-parts{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:10px}
.ds-part{background:rgba(148,163,184,0.10);border:1px solid rgba(148,163,184,0.14);border-radius:16px;padding:10px 6px;display:flex;flex-direction:column;align-items:center;gap:5px;font-size:11.5px}
.ds-part-lbl{opacity:0.72;font-weight:600}
.ds-part-t{font-size:14.5px;font-weight:700}
.ds-cmp-bar{margin-top:10px;padding:9px 12px;border-radius:14px;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.24);font-size:12.5px;font-weight:600;display:flex;align-items:center;gap:8px}
.ds-hero-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-radius:18px;background:rgba(148,163,184,0.10);margin-bottom:10px}
.ds-big-val{font-size:28px;font-weight:800;line-height:1.1}
.ds-trend{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:700;background:rgba(148,163,184,0.16)}
.ds-trend.up{color:#fb923c;background:rgba(251,146,60,0.16)}
.ds-trend.down{color:#38bdf8;background:rgba(56,189,248,0.16)}
.ds-trend.flat{color:#34d399;background:rgba(52,211,153,0.16)}
.ds-explain{font-size:13px;line-height:1.75;opacity:0.90;padding:4px 2px}
.metar-raw{margin-top:10px;padding:11px 12px;border-radius:14px;background:rgba(15,23,42,0.55);border:1px solid rgba(148,163,184,0.22);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.6;direction:ltr;unicode-bidi:isolate;text-align:left;word-break:break-word;color:#bae6fd}
body.mode-light .metar-raw{background:#f1f5f9;color:#0f172a;border-color:rgba(15,23,42,0.12)}
@media (prefers-reduced-motion:reduce){#detailSheet,#detailSheet .sheet-box,.map-sheet-bg,.d-row,.capsule-menu,.capsule-hint-pill,.cap-thumb,.dock-circle-btn,.dock-dots-pill,.main-flow{transition:none !important;animation:none !important}}
.h30-chart-wrap{background:rgba(148,163,184,0.10);border-radius:20px;padding:12px 10px;margin:10px 0}.h30-svg{width:100%;height:185px;display:block}.h30-days-scroll{display:flex;gap:6px;overflow-x:auto;padding:6px 2px;scrollbar-width:none;direction:ltr}.h30-days-scroll::-webkit-scrollbar{display:none}.h30-chip{flex-shrink:0;padding:5px 9px;border-radius:10px;border:1px solid rgba(148,163,184,0.24);background:rgba(148,163,184,0.10);color:inherit;font-family:inherit;font-size:11px;font-weight:600;cursor:pointer}.h30-chip.active{background:#2563eb;color:#fff;border-color:transparent}.h30-detail-card{background:rgba(148,163,184,0.12);border-radius:18px;padding:14px;margin-top:8px}.h30-detail-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px;font-size:12px}.h30-stat-row{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.h30-stat-box{background:rgba(148,163,184,0.12);border-radius:16px;padding:12px;font-size:12px;line-height:1.6}
.modal-intro{font-size:12.5px;line-height:1.75;opacity:0.86;margin-bottom:10px}.modal-list{list-style:none;display:flex;flex-direction:column;gap:8px;font-size:12.5px;line-height:1.72;opacity:0.92}
.modal-close{margin-top:12px;width:100%;min-height:40px;padding:9px;border-radius:12px;border:none;background:#2563eb;color:#fff;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer}
.modal-sec{margin-top:10px;width:100%;min-height:38px;padding:8px;border-radius:12px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:inherit;font-family:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.adm-input{width:100%;min-height:42px;padding:10px 12px;border-radius:12px;border:1px solid rgba(148,163,184,0.34);background:rgba(15,23,42,0.28);color:inherit;font-family:inherit;font-size:13px;margin-top:6px;outline:none}
body.mode-light .adm-input{background:#f1f5f9}.adm-err{color:#f87171;font-size:12px;margin-top:6px;min-height:18px}.adm-stat{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0;font-size:12px}.adm-tile{background:rgba(148,163,184,0.12);border-radius:12px;padding:9px 10px;line-height:1.6}.adm-sec-title{font-size:12.5px;font-weight:700;margin:14px 0 8px;opacity:0.9;display:flex;align-items:center;justify-content:space-between}.fx-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.q-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.fx-test-btn{min-height:36px;padding:6px 5px;border-radius:10px;border:1px solid rgba(148,163,184,0.24);background:rgba(148,163,184,0.10);color:inherit;font-family:inherit;font-size:11px;font-weight:600;cursor:pointer}.fx-test-btn.active{background:#2563eb;color:#fff;border-color:transparent}.adm-row{display:flex;gap:8px;margin-top:8px}.adm-row button{flex:1;margin-top:0}.ids-box{max-height:120px;overflow-y:auto;background:rgba(148,163,184,0.10);border:1px solid rgba(148,163,184,0.2);border-radius:12px;padding:8px 10px;font-size:11.5px;line-height:1.7;direction:ltr;text-align:left;user-select:text;-webkit-user-select:text;font-family:ui-monospace,monospace}.copy-mini{background:rgba(37,99,235,0.22);color:#93c5fd;border:none;border-radius:8px;padding:3px 9px;font-family:inherit;font-size:11px;font-weight:600;cursor:pointer}

.scrub-slider-row{display:flex;align-items:center;gap:8px;width:100%;direction:ltr}
.scrub-slider-row .scrub-slider-area{flex:1;min-width:0}
.h-scroll-btn,.scrub-step-btn{display:none}
.app{padding-bottom:calc(104px + var(--safe-bottom,env(safe-area-inset-bottom,0px)))}

@media (hover:hover) and (pointer:fine){
  .h-card,.g-tile,.ev-row,.d-row,.city-pill-btn,.cm-tab,.city-opt,.sheet-row-btn,.dock-circle-btn,.scrub-close-btn,.scrub-step-btn,.h-scroll-btn,.day-nav-btn,.city-row,.metar-foot-btn{transition:transform .16s var(--ease-snappy),opacity .16s ease,background .16s ease}
  .big-temp-wrap:hover{transform:scale(1.02)}
  .fars-map-pt:hover:not(.active) .fars-map-dot{transform:scale(1.5);opacity:1}
  .g-tile:hover{border-color:rgba(255,255,255,0.28);transform:translate3d(0,-2px,0)}
  body.mode-light .g-tile:hover{border-color:rgba(15,23,42,0.18)}
  .h-card:hover,.d-row:hover,.ev-row:hover,.sheet-row-btn:hover,.city-opt:hover:not(.active),.day-nav-btn:hover,.city-row:hover:not(.active){background:var(--tile-bg)}
  .dock-circle-btn:hover,.h-scroll-btn:hover,.scrub-step-btn:hover,.metar-foot-btn:hover{transform:translate3d(0,-1px,0)}
  .h-scroll-btn:hover{transform:translateY(-50%) scale(1.06)}
}

/* macOS Weather-style Desktop Layout (>= 1024px) */
@media (min-width:1024px){
  html{scroll-padding-top:24px;scroll-padding-bottom:28px}
  .compact-header,.bottom-dock{display:none !important}
  .desk-sidebar{
    display:flex;flex-direction:column;gap:10px;
    position:fixed;top:16px;bottom:16px;right:16px;width:280px;z-index:35;
    padding:14px;border-radius:26px;
    background:var(--card-glass);border:1px solid var(--card-border);
    box-shadow:inset 0 1px 0 var(--glass-rim),0 14px 36px rgba(0,0,0,0.16);
  }
  html[dir="ltr"] .desk-sidebar{right:auto;left:16px}
  .desk-brand{display:flex;align-items:center;gap:10px;padding:2px 2px 6px;border-bottom:1px solid var(--divider)}
  .desk-brand-dot{width:32px;height:32px;border-radius:11px;background:linear-gradient(135deg,#38bdf8,#0ea5e9 55%,#fbbf24);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
  .desk-brand-txt{display:flex;flex-direction:column;min-width:0}
  .desk-brand-name{font-size:13.5px;font-weight:800;line-height:1.25}
  .desk-brand-sub{font-size:10.5px;color:var(--muted);direction:ltr;text-align:right}
  html[dir="ltr"] .desk-brand-sub{text-align:left}
  .desk-city-list{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:5px;padding-left:2px}
  .desk-city-list::-webkit-scrollbar{width:4px}
  .desk-city-list::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.2);border-radius:99px}
  .desk-actions{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding-top:8px;border-top:1px solid var(--divider)}
  .desk-act-btn{min-height:36px;padding:6px 8px;border-radius:12px;border:1px solid var(--card-border);background:var(--tile-bg);color:var(--fg);font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap}
  .desk-act-btn:hover{border-color:rgba(255,255,255,0.34)}
  .desk-act-btn.span2{grid-column:1/-1}

  .app{max-width:none;margin:0;padding:24px 316px 40px 28px}
  html[dir="ltr"] .app{padding:24px 28px 40px 316px}
  .main-flow{max-width:980px;margin:0 auto;gap:18px}
  #hero-stage{opacity:1 !important;transform:none !important;padding:8px 0 10px}
  .big-temp{font-size:96px;letter-spacing:-3px}
  .hourly-cards-row{width:100%;padding:4px 34px;scroll-behavior:smooth;cursor:grab}
  .hourly-cards-row.is-dragging{cursor:grabbing;scroll-behavior:auto}
  .h-scroll-btn{display:inline-flex;align-items:center;justify-content:center;position:absolute;top:50%;transform:translateY(-50%);z-index:3;width:30px;height:30px;border-radius:999px;border:1px solid var(--glass-rim);background:var(--card-glass);color:var(--fg);font-size:18px;line-height:1;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,0.2)}
  .h-scroll-btn.prev{right:0}.h-scroll-btn.next{left:0}
  html[dir="ltr"] .h-scroll-btn.prev{left:0;right:auto}
  html[dir="ltr"] .h-scroll-btn.next{right:0;left:auto}
  .h30-days-scroll{cursor:grab}.h30-days-scroll.is-dragging{cursor:grabbing}

  .today-split{display:grid;grid-template-columns:minmax(310px,0.92fr) minmax(0,1.25fr);gap:18px;align-items:start}
  .daily-card{height:100%;display:flex;flex-direction:column}
  .daily-list{flex:1;justify-content:space-between}
  .geo-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
  .g-tile{min-height:186px;padding:15px 16px 13px;border-radius:22px}

  .scrub-bottom{max-width:468px;padding:18px 22px 20px}
  .scrub-step-btn{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:999px;border:1px solid var(--card-border);background:var(--tile-bg);color:var(--fg);font-size:18px;line-height:1;cursor:pointer;flex-shrink:0}
  .modal-bg{align-items:center}
  #city-sheet .sheet-box{max-width:480px}
  #hist-modal .modal-box{max-width:640px}
}
@media (min-width:1360px){
  .today-split{grid-template-columns:minmax(330px,0.85fr) minmax(0,1.45fr)}
  .geo-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
}
</style>
</head>
<body class="theme-clear-day">
<canvas id="gl-bg" aria-hidden="true"></canvas>
<canvas id="scene-mid" aria-hidden="true"></canvas>
<canvas id="fx-fg" aria-hidden="true"></canvas>

<svg width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden;pointer-events:none" aria-hidden="true">
  <defs>
    <radialGradient id="v-sun-halo" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#FFE066" stop-opacity="0.58"/><stop offset="56%" stop-color="#FF9F1C" stop-opacity="0.18"/><stop offset="100%" stop-color="#FF9F1C" stop-opacity="0"/></radialGradient>
    <linearGradient id="v-sun" x1="20%" y1="12%" x2="82%" y2="90%"><stop offset="0%" stop-color="#FFF099"/><stop offset="42%" stop-color="#FFE066"/><stop offset="100%" stop-color="#FF9F1C"/></linearGradient>
    <radialGradient id="v-moon-halo" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#F8FAFC" stop-opacity="0.38"/><stop offset="60%" stop-color="#93C5FD" stop-opacity="0.12"/><stop offset="100%" stop-color="#93C5FD" stop-opacity="0"/></radialGradient>
    <linearGradient id="v-moon" x1="15%" y1="10%" x2="85%" y2="92%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="56%" stop-color="#F1F5F9"/><stop offset="100%" stop-color="#CBD5E1"/></linearGradient>
    <linearGradient id="v-cl-l" x1="18%" y1="4%" x2="74%" y2="100%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="62%" stop-color="#F4F8FE"/><stop offset="100%" stop-color="#DCE9F9"/></linearGradient>
    <linearGradient id="v-cl-b" x1="20%" y1="0%" x2="80%" y2="100%"><stop offset="0%" stop-color="#F8FBFF" stop-opacity="0.92"/><stop offset="100%" stop-color="#CBD9EC" stop-opacity="0.86"/></linearGradient>
    <linearGradient id="v-cl-d" x1="18%" y1="4%" x2="76%" y2="100%"><stop offset="0%" stop-color="#F8FAFC"/><stop offset="58%" stop-color="#DCE6F2"/><stop offset="100%" stop-color="#B0C4DE"/></linearGradient>
    <linearGradient id="v-cl-st" x1="18%" y1="4%" x2="76%" y2="100%"><stop offset="0%" stop-color="#E2E8F0"/><stop offset="54%" stop-color="#94A3B8"/><stop offset="100%" stop-color="#64748B"/></linearGradient>
    <linearGradient id="v-cl-hi" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.78"/><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
    <linearGradient id="v-rn" x1="25%" y1="0%" x2="75%" y2="100%"><stop offset="0%" stop-color="#8CE0FF"/><stop offset="48%" stop-color="#5CC8FF"/><stop offset="100%" stop-color="#2596FF"/></linearGradient>
    <linearGradient id="v-rn-h" x1="30%" y1="0%" x2="70%" y2="100%"><stop offset="0%" stop-color="#7DD3FC"/><stop offset="50%" stop-color="#38BDF8"/><stop offset="100%" stop-color="#0284C7"/></linearGradient>
    <linearGradient id="v-bt" x1="20%" y1="0%" x2="80%" y2="100%"><stop offset="0%" stop-color="#FEF08A"/><stop offset="48%" stop-color="#FACC15"/><stop offset="100%" stop-color="#F59E0B"/></linearGradient>
    <linearGradient id="v-dust" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#FCD34D"/><stop offset="55%" stop-color="#F59E0B"/><stop offset="100%" stop-color="#D97706"/></linearGradient>
    <linearGradient id="v-fog" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#E2E8F0" stop-opacity="0.22"/><stop offset="50%" stop-color="#F8FAFC" stop-opacity="0.94"/><stop offset="100%" stop-color="#E2E8F0" stop-opacity="0.22"/></linearGradient>
  </defs>
</svg>

<header class="compact-header" id="compact-header">
  <span class="ch-temp t-ltr" id="ch-temp">--°</span>
  <span id="ch-icon"></span>
  <span class="ch-cond" id="ch-cond">...</span>
  <span class="ch-city" id="ch-city">شیراز</span>
</header>

<aside class="desk-sidebar" id="desk-sidebar" aria-label="Cities and tools">
  <div class="desk-brand">
    <span class="desk-brand-dot"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v2m4.93 1.07-1.41 1.41M20 12h2M4 12H2m4.93-5.93L5.52 4.66"/><circle cx="12" cy="12" r="4"/><path d="M8 18h8a3 3 0 0 0 0-6 4 4 0 0 0-7.7-.8A2.8 2.8 0 0 0 8 18Z" fill="rgba(255,255,255,0.22)"/></svg></span>
    <span class="desk-brand-txt"><span class="desk-brand-name" id="desk-brand-name">هواشناسی فارس</span><span class="desk-brand-sub">@TatiliFars</span></span>
  </div>
  <input class="city-search-input" id="desk-city-search" type="search" placeholder="جستجوی شهر..." aria-label="جستجوی شهر" style="margin-bottom:0"/>
  <div class="desk-city-list" id="desk-city-list"></div>
  <div class="desk-actions">
    <button class="desk-act-btn" id="desk-map-btn" type="button"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg><span>نقشه فارس</span></button>
    <button class="desk-act-btn" id="desk-scrub-btn" type="button"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>گذر ۲۴ ساعته</span></button>
    <button class="desk-act-btn" id="desk-report-btn" type="button"><span id="desk-report-txt">کپی گزارش</span></button>
    <button class="desk-act-btn" id="desk-30d-btn" type="button"><span>روند ۳۰ روزه</span></button>
    <button class="desk-act-btn span2" id="desk-settings-btn" type="button"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10m4 0h2M4 12h4m4 0h8M4 17h12"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="17" r="2"/></svg><span>تنظیمات و مقایسه</span></button>
  </div>
</aside>

<main class="app" id="swipe-root">
  <div class="top-alerts">
    <div class="notice-banner" id="notice-banner">
      <span style="display:flex;align-items:center;gap:7px">
        <svg class="inline-ico" viewBox="0 0 24 24"><path d="M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
        <span id="notice-text"></span>
      </span>
    </div>
    <div class="stale-bar" id="stale-bar"><span id="stale-txt">اتصال لحظه‌ای برقرار نشد؛ آخرین اطلاعات ذخیره‌شده نمایش داده می‌شود.</span></div>
    <div class="preview-bar" id="preview-bar"><span id="preview-label">پیش‌نمایش فعال</span><button class="preview-exit" id="preview-exit" type="button">بازگشت</button></div>
  </div>

  <div class="main-flow" id="main-flow">
    <!-- 1. Breathable Hero Section -->
    <div class="hero-panel">
      <div class="hero-top-meta">
        <button class="city-pill-btn" id="open-city-picker" type="button">
          <span id="city-name">شیراز</span>
          <svg class="city-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        <span class="date-badge" id="date-sub">...</span>
      </div>
      <div class="hero-stage" id="hero-stage">
        <div class="big-temp-wrap" id="hero-scrub-trigger" title="گذر زمان ۲۴ ساعته">
          <div class="big-temp" id="temp-main">--</div><span class="big-deg" aria-hidden="true"></span>
        </div>
        <div class="hero-cond-row"><span id="hero-icon-box"></span><span id="cond-line">...</span><span class="hero-dot">•</span><span class="hero-feels-inline" id="hero-feels-inline">...</span></div>
        <div class="hero-sub-row" id="minmax-line"></div>
        <div class="hero-cue-pill" id="hero-cue-pill" style="display:none"></div>
      </div>
    </div>

    <!-- Optional Live Rain Intensity Card (only visible while raining) -->
    <div class="m-card rain-now-card" id="rain-now-card">
      <div class="m-head"><span id="lbl-rn-title">در حال بارش</span><span class="m-head-muted" id="rn-sub">شدت بارش ۳ ساعت آینده</span></div>
      <div class="rn-grid">
        <div class="rn-lvls"><span id="rn-h">شدید</span><span id="rn-m">متوسط</span><span id="rn-l">سبک</span></div>
        <div class="rn-dots-row" id="rn-dots"></div>
      </div>
      <div class="rn-times" id="rn-times"></div>
    </div>

    <!-- 2. Unified Hourly Forecast Card -->
    <div class="m-card hourly-card" id="hourly-card">
      <div class="hourly-card-head">
        <div class="hourly-head-titles">
          <span class="hourly-head-title" id="lbl-hourly-strip">شرایط ساعتی</span>
          <span class="hourly-head-sub" id="hourly-mode-sub">دما (°C)</span>
        </div>
        <div class="hourly-head-actions">
          <div class="h-mode-seg" id="hourly-mode-seg" role="group" aria-label="نمای ساعتی">
            <button class="h-mode-btn active" data-hmode="temp" type="button" title="دما" aria-label="دما">
              <svg viewBox="0 0 24 24"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/></svg>
            </button>
            <button class="h-mode-btn" data-hmode="precip" type="button" title="بارش" aria-label="بارش">
              <svg viewBox="0 0 24 24"><path d="M12 2.7l5.7 6.3a8 8 0 1 1-11.4 0L12 2.7z"/></svg>
            </button>
            <button class="h-mode-btn" data-hmode="wind" type="button" title="باد" aria-label="باد">
              <svg viewBox="0 0 24 24"><path d="M9.6 4.6A2 2 0 1 1 11 8H2m10.6 11.4A2 2 0 1 0 14 16H2m15.7-8.3A2.5 2.5 0 1 1 19.5 12H2"/></svg>
            </button>
          </div>
          <button class="h-scrub-ico-btn" id="hourly-scrub-btn" type="button" title="گذر زمان ۲۴ ساعته" aria-label="گذر زمان ۲۴ ساعته">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
          </button>
        </div>
      </div>
      <div class="hourly-scroll-wrap">
        <button class="h-scroll-btn prev" id="hourly-prev" type="button" aria-label="Previous hours">›</button>
        <div class="hourly-cards-row" id="hourly-row"></div>
        <button class="h-scroll-btn next" id="hourly-next" type="button" aria-label="Next hours">‹</button>
      </div>
    </div>

    <!-- 3 & 4. 7-Day Forecast + 6-Widget Essentials Grid -->
    <div class="today-split">
      <div class="m-card daily-card">
        <div class="m-head"><span id="lbl-daily">پیش‌بینی ۷ روزه</span><span class="m-head-muted" id="lbl-daily-sub">لمس برای جزئیات</span></div>
        <div class="daily-list" id="daily-list"></div>
      </div>

      <div class="geo-grid" id="essentials-grid">
        <!-- 1. AQI Multi-Stop Spectrum Arc -->
        <div class="g-tile" data-metric="aqi" role="button" tabindex="0">
          <div class="g-head"><svg class="g-ico" viewBox="0 0 24 24"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M8 19h8"/><path d="M10 22h4"/></svg><span id="lbl-aqi">کیفیت هوا (AQI)</span></div>
          <div class="g-viz">
            <svg class="g-svg" width="116" height="66" viewBox="0 0 116 66" aria-hidden="true">
              <defs><linearGradient id="g-aqi-grad" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#22c55e"/><stop offset="28%" stop-color="#eab308"/><stop offset="56%" stop-color="#f97316"/><stop offset="80%" stop-color="#ef4444"/><stop offset="100%" stop-color="#a855f7"/></linearGradient></defs>
              <path d="M18 54 A40 40 0 0 1 98 54" fill="none" stroke="url(#g-aqi-grad)" stroke-width="6.5" stroke-linecap="round"/>
              <g id="aqi-dot-g" class="g-needle" style="transform-origin:58px 54px;transform:rotate(-70deg)">
                <circle cx="58" cy="14" r="8" fill="#ffffff" opacity="0.24"/>
                <circle cx="58" cy="14" r="4.4" fill="#ffffff" stroke="#0f172a" stroke-width="1.4"/>
              </g>
            </svg>
            <div class="g-center-val sm"><span id="d-aqi" class="ltr-num">--</span></div>
          </div>
          <div class="g-foot"><span class="g-badge"><span class="aqi-dot" id="d-aqi-dot"></span><span id="d-aqi-sub">...</span></span></div>
        </div>

        <!-- 2. Wind Compass Dial -->
        <div class="g-tile" data-metric="wind" role="button" tabindex="0">
          <div class="g-head"><svg class="g-ico" viewBox="0 0 24 24"><path d="M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2"/></svg><span id="lbl-wind">باد</span></div>
          <div class="g-viz">
            <svg class="g-svg" width="84" height="84" viewBox="0 0 88 88" aria-hidden="true">
              <circle cx="44" cy="44" r="34" fill="none" stroke="currentColor" opacity="0.16" stroke-width="1.6" stroke-dasharray="2 4.7"/>
              <circle cx="44" cy="44" r="26" fill="none" stroke="currentColor" opacity="0.10" stroke-width="1"/>
              <text id="w-n" x="44" y="9" fill="currentColor" opacity="0.72" font-size="8.5" font-weight="700" text-anchor="middle">ش</text>
              <text id="w-e" x="81" y="47" fill="currentColor" opacity="0.58" font-size="8.5" font-weight="700" text-anchor="middle">ق</text>
              <text id="w-s" x="44" y="85" fill="currentColor" opacity="0.58" font-size="8.5" font-weight="700" text-anchor="middle">ج</text>
              <text id="w-w" x="7" y="47" fill="currentColor" opacity="0.58" font-size="8.5" font-weight="700" text-anchor="middle">غ</text>
              <g id="m-warrow" class="g-needle" style="transform-origin:44px 44px;transform:rotate(0deg)">
                <line x1="44" y1="62" x2="44" y2="24" stroke="rgba(147,197,253,0.75)" stroke-width="2.2" stroke-linecap="round"/>
                <polygon points="44,17 49,28 44,25.5 39,28" fill="#38bdf8"/>
                <circle cx="44" cy="63" r="2.4" fill="currentColor" opacity="0.55"/>
              </g>
              <circle cx="44" cy="44" r="3.5" fill="#ffffff" stroke="#38bdf8" stroke-width="1.6"/>
            </svg>
          </div>
          <div class="g-foot"><span id="d-wind" class="ltr-num" style="font-weight:700;color:var(--fg)">--</span><span id="d-wdir">...</span></div>
        </div>

        <!-- 3. Humidity & Dew Point Ring -->
        <div class="g-tile" data-metric="hum" role="button" tabindex="0">
          <div class="g-head"><svg class="g-ico" viewBox="0 0 24 24"><path d="M12 2.7l5.7 6.8a8 8 0 1 1-11.4 0L12 2.7z"/></svg><span id="lbl-hum">رطوبت و نقطه شبنم</span></div>
          <div class="g-viz">
            <svg class="g-svg" width="84" height="84" viewBox="0 0 84 84" aria-hidden="true">
              <defs><linearGradient id="g-hum-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#818cf8"/></linearGradient></defs>
              <circle cx="42" cy="42" r="32" fill="none" stroke="currentColor" opacity="0.14" stroke-width="6.5" stroke-linecap="round" stroke-dasharray="150.8 201.06" transform="rotate(135 42 42)"/>
              <circle id="hum-arc" class="g-arc" cx="42" cy="42" r="32" fill="none" stroke="url(#g-hum-grad)" stroke-width="6.5" stroke-linecap="round" stroke-dasharray="150.8 201.06" stroke-dashoffset="150.8" transform="rotate(135 42 42)"/>
            </svg>
            <div class="g-center-val"><span id="d-hum" class="ltr-num">--%</span></div>
          </div>
          <div class="g-foot"><div class="dew-chip" id="d-dew"></div></div>
        </div>

        <!-- 4. Sun & Moon (Astronomy Sheet Trigger) -->
        <div class="g-tile" data-metric="astro" role="button" tabindex="0">
          <div class="g-head"><svg class="g-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg><span id="lbl-daylight">خورشید و ماه</span></div>
          <div class="g-viz">
            <svg class="g-svg" width="124" height="62" viewBox="0 0 124 62" aria-hidden="true">
              <line x1="8" y1="50" x2="116" y2="50" stroke="currentColor" opacity="0.20" stroke-width="1.2" stroke-linecap="round"/>
              <path d="M14 50 Q62 -4 110 50" fill="none" stroke="currentColor" opacity="0.18" stroke-width="2.4" stroke-dasharray="3 4" stroke-linecap="round"/>
              <path id="day-arc" class="g-arc" d="M14 50 Q62 -4 110 50" fill="none" stroke="#fbbf24" stroke-width="2.8" stroke-linecap="round" stroke-dasharray="118" stroke-dashoffset="118"/>
              <g id="day-sun-g" class="g-dot-move" style="transform:translate3d(62px,23px,0)">
                <circle cx="0" cy="0" r="8.5" fill="#fbbf24" opacity="0.28"/>
                <circle cx="0" cy="0" r="4.4" fill="#fde047" stroke="#ffffff" stroke-width="1.3"/>
              </g>
            </svg>
            <div class="g-center-val xs"><span id="d-moon-mini" style="font-size:11px;font-weight:700;opacity:0.88">...</span></div>
          </div>
          <div class="g-foot"><div class="g-day-times"><span id="d-sr-t" class="ltr-num">--:--</span><span id="d-ss-t" class="ltr-num">--:--</span></div></div>
        </div>

        <!-- 5. Barometer Pressure Gauge -->
        <div class="g-tile" data-metric="press" role="button" tabindex="0">
          <div class="g-head"><svg class="g-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 12l4-3"/></svg><span id="lbl-press">فشار هوا</span></div>
          <div class="g-viz">
            <svg class="g-svg" width="116" height="68" viewBox="0 0 116 68" aria-hidden="true">
              <path d="M16 56 A42 42 0 0 1 100 56" fill="none" stroke="currentColor" opacity="0.16" stroke-width="6" stroke-linecap="round"/>
              <path id="press-arc" class="g-arc" d="M16 56 A42 42 0 0 1 100 56" fill="none" stroke="#60a5fa" stroke-width="6" stroke-linecap="round" stroke-dasharray="132" stroke-dashoffset="66"/>
              <g stroke="currentColor" opacity="0.34" stroke-width="1.3" stroke-linecap="round">
                <line x1="16" y1="56" x2="21" y2="56"/><line x1="21" y1="35" x2="25" y2="37.5"/><line x1="37" y1="19.5" x2="39.5" y2="24"/><line x1="58" y1="14" x2="58" y2="19"/><line x1="79" y1="19.5" x2="76.5" y2="24"/><line x1="95" y1="35" x2="91" y2="37.5"/><line x1="100" y1="56" x2="95" y2="56"/>
              </g>
              <g id="press-needle" class="g-needle" style="transform-origin:58px 56px;transform:rotate(0deg)">
                <line x1="58" y1="56" x2="58" y2="23" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
                <circle cx="58" cy="56" r="4" fill="#60a5fa" stroke="currentColor" stroke-width="1.4"/>
              </g>
            </svg>
          </div>
          <div class="g-foot"><span class="ltr-num" id="d-press" style="font-size:15px;font-weight:700;color:var(--fg)">----</span><span class="ltr-num" style="opacity:0.74">hPa</span></div>
        </div>

        <!-- 6. Rain Chance + Precipitation Combined Gauge -->
        <div class="g-tile" data-metric="rain" role="button" tabindex="0">
          <div class="g-head"><svg class="g-ico" viewBox="0 0 24 24"><path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"/><line x1="8" y1="19" x2="8" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="16" y1="19" x2="16" y2="21"/></svg><span id="lbl-pop">بارش</span></div>
          <div class="g-viz" style="flex-direction:row;gap:10px">
            <svg class="g-svg" width="52" height="58" viewBox="0 0 64 68" aria-hidden="true">
              <defs>
                <clipPath id="g-drop-clip"><path d="M32 6 C32 6 12 29 12 43 a20 20 0 0 0 40 0 C52 29 32 6 32 6 Z"/></clipPath>
                <linearGradient id="g-drop-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#60a5fa"/><stop offset="100%" stop-color="#2563eb"/></linearGradient>
              </defs>
              <path d="M32 6 C32 6 12 29 12 43 a20 20 0 0 0 40 0 C52 29 32 6 32 6 Z" fill="currentColor" opacity="0.08"/>
              <g clip-path="url(#g-drop-clip)">
                <rect id="pop-fill" class="g-fill-move" x="8" y="6" width="48" height="60" fill="url(#g-drop-grad)" style="transform:translate3d(0,57px,0)"/>
              </g>
              <path d="M32 6 C32 6 12 29 12 43 a20 20 0 0 0 40 0 C52 29 32 6 32 6 Z" fill="none" stroke="rgba(147,197,253,0.68)" stroke-width="2.4" stroke-linejoin="round"/>
              <path d="M22 42 a10 10 0 0 0 5 8.5" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="2.2" stroke-linecap="round"/>
            </svg>
            <div class="g-tile-val"><span id="d-pop" class="ltr-num">--%</span></div>
          </div>
          <div class="g-foot"><span id="d-precip" class="ltr-num" style="font-weight:700;color:var(--fg)">0 mm</span><span style="opacity:0.7">•</span><span id="lbl-pop-sub">بیشینه امروز</span></div>
        </div>
      </div>
    </div>

    <!-- 5. Discreet METAR Source Footer Pill -->
    <button type="button" class="metar-foot-btn" id="metar-footer-btn">
      <span class="src-dot"></span>
      <span id="metar-footer-txt">رصد زنده فرودگاه • آپدیت --:--</span>
    </button>
  </div>
</main>

<!-- 24-Hour Interactive Time-Scrub Overlay -->
<div class="scrub-overlay" id="scrub-overlay" role="dialog" aria-modal="true" aria-hidden="true">
  <div class="scrub-top-bar">
    <div class="scrub-top-time t-ltr" id="scrub-time-lbl">اکنون</div>
  </div>
  <div class="scrub-center">
    <div class="scrub-big-t t-ltr" id="scrub-big-t">--°</div>
    <div class="scrub-cond"><span id="scrub-icon"></span><span id="scrub-cond-txt">...</span></div>
    <div class="scrub-hint" id="scrub-hint">انگشت را آرام به چپ و راست بکشید</div>
  </div>
  <div class="scrub-bottom">
    <div class="scrub-meta-row">
      <span class="scrub-phase-pill" id="scrub-phase-pill"><span class="scrub-phase-dot" id="scrub-phase-dot"></span><span id="scrub-phase-txt">...</span></span>
      <span class="scrub-rain-pill" id="scrub-rain-pill">احتمال بارش: 0%</span>
    </div>
    <div class="scrub-slider-row">
      <button class="scrub-step-btn" id="scrub-prev-btn" type="button" aria-label="Previous hour">‹</button>
      <div class="scrub-slider-area">
        <div class="scrub-track-wrap" id="scrub-track-wrap"><div class="scrub-track-fill" id="scrub-track-fill"></div></div>
        <div class="scrub-thumb-rail" id="scrub-thumb-rail"><div class="scrub-thumb-dot" id="scrub-thumb-dot"></div></div>
        <div class="scrub-hairticks" id="scrub-hairticks" aria-hidden="true"></div>
        <input class="scrub-range" id="scrub-range" type="range" min="0" max="23" step="0.05" value="0" aria-label="24-hour time scrubber"/>
        <div class="scrub-ticks" id="scrub-ticks"></div>
      </div>
      <button class="scrub-step-btn" id="scrub-next-btn" type="button" aria-label="Next hour">›</button>
    </div>
    <button class="scrub-close-btn" id="scrub-reset-btn" type="button"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg><span id="scrub-reset-txt">بازگشت به اکنون</span></button>
  </div>
</div>

<!-- Iconic 3-Part Floating Liquid Glass Bottom Bar + Long-Press Morph Menu (Mobile) -->
<nav class="bottom-dock" id="bottom-dock" aria-label="Navigation">
  <button class="dock-circle-btn" id="open-map-btn" type="button" title="نقشه فارس" aria-label="نقشه فارس">
    <svg viewBox="0 0 24 24"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>
  </button>
  <div class="dock-center-wrap">
    <div class="capsule-hint-pill" id="capsule-hint-pill" aria-hidden="true">نگه دارید • منوی سریع</div>
    <div class="dock-dots-pill" id="city-dots-pill" role="tablist" aria-label="شهرهای پین‌شده"></div>
    <div class="capsule-menu" id="capsule-menu" role="menu" aria-label="منوی سریع">
      <div class="capsule-sheen" aria-hidden="true"></div>
      <div class="cap-thumb" id="cap-thumb" aria-hidden="true"></div>
      <button class="cap-opt" type="button" data-cap="today" role="menuitem">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
        <span id="cap-lbl-today">امروز</span>
      </button>
      <button class="cap-opt" type="button" data-cap="details" role="menuitem">
        <svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>
        <span id="cap-lbl-details">جزئیات</span>
      </button>
      <button class="cap-opt" type="button" data-cap="astro" role="menuitem">
        <svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/><path d="M18 4l.6 1.6L20.2 6l-1.6.6L18 8.2l-.6-1.6L15.8 6l1.6-.4L18 4z"/></svg>
        <span id="cap-lbl-astro">نجوم</span>
      </button>
      <button class="cap-opt" type="button" data-cap="settings" role="menuitem">
        <svg viewBox="0 0 24 24"><path d="M4 7h10m4 0h2M4 12h4m4 0h8M4 17h12"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="17" r="2"/></svg>
        <span id="cap-lbl-settings">تنظیمات</span>
      </button>
    </div>
  </div>
  <button class="dock-circle-btn" id="open-cities-btn" type="button" title="شهرها و ابزارها" aria-label="شهرها و ابزارها">
    <svg viewBox="0 0 24 24"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>
  </button>
</nav>

<!-- Full-Screen Fars Live Map Sheet -->
<div class="map-sheet-bg" id="map-sheet" role="dialog" aria-modal="true" aria-hidden="true">
  <div class="map-sheet-inner" id="fars-cities-card">
    <div class="map-sheet-top">
      <div class="fars-head-stack">
        <span style="font-size:15px;font-weight:800" id="lbl-fars-cities">نقشه زنده استان فارس</span>
        <span class="fars-map-sub" id="fars-cities-city-lbl">شیراز</span>
      </div>
      <button class="map-close-btn" id="map-close-btn" type="button" aria-label="بستن نقشه">✕</button>
    </div>
    <div class="cm-tabs" id="city-metric-tabs" style="margin-bottom:0">
      <div class="cm-tab-thumb" id="cm-tab-thumb"></div>
      <button class="cm-tab active" data-cmode="temp" id="cmt-temp" type="button">دما</button>
      <button class="cm-tab" data-cmode="rain" id="cmt-rain" type="button">باران</button>
      <button class="cm-tab" data-cmode="wind" id="cmt-wind" type="button">باد</button>
      <button class="cm-tab" data-cmode="cloud" id="cmt-cloud" type="button">ابر</button>
    </div>
    <div class="fars-map-stage cam-3d" id="fars-map-stage">
      <div class="fars-cam-seg" id="fars-cam-seg" role="group" aria-label="زاویه دید نقشه">
        <div class="fars-cam-thumb" id="fars-cam-thumb"></div>
        <button class="fars-cam-btn" data-cam="2d" id="fcam-2d" type="button">۲D (بالا)</button>
        <button class="fars-cam-btn active" data-cam="3d" id="fcam-3d" type="button">۳D (زاویه‌دار)</button>
      </div>
      <div class="fars-map-rig" id="fars-map-rig">
        <canvas class="fars-relief-canvas" id="fars-relief-canvas" aria-hidden="true"></canvas>
        <canvas class="fars-front-canvas" id="fars-front-canvas" aria-hidden="true"></canvas>
        <div class="fars-map-pts" id="fars-map-pts"></div>
        <div class="fars-map-pill" id="fars-map-pill" aria-live="polite"></div>
      </div>
    </div>
    <div class="fars-tl-bar" id="fars-tl-bar" style="margin-top:0">
      <div class="fars-tl-top">
        <span class="fars-tl-time"><span class="fars-tl-dot" aria-hidden="true"></span><span id="fars-tl-time-txt">اکنون • زنده</span></span>
        <span class="fars-tl-meta">
          <span class="fars-tl-front" id="fars-tl-front">...</span>
          <button class="fars-tl-now" id="fars-tl-now" type="button">اکنون</button>
        </span>
      </div>
      <div class="fars-tl-ctrl">
        <button class="fars-tl-play" id="fars-tl-play" type="button" aria-label="پخش پیش‌بینی نقشه">
          <svg id="fars-tl-play-ico" viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5L8 5.5z"/></svg>
        </button>
        <div class="fars-tl-slider-col">
          <div class="fars-tl-slider-wrap">
            <div class="fars-tl-track" id="fars-tl-track"><div class="fars-tl-fill" id="fars-tl-fill"></div></div>
            <div class="fars-tl-rail" id="fars-tl-rail"><div class="fars-tl-thumb"></div></div>
            <input class="fars-tl-range" id="fars-tl-range" type="range" min="0" max="51" step="0.05" value="0" aria-label="گذر زمان نقشه ۷ روزه"/>
          </div>
          <div class="fars-tl-days" id="fars-tl-days"></div>
        </div>
      </div>
    </div>
    <div class="wind-stats3" style="margin-top:0">
      <div class="rs-pill"><div class="rs-lbl" id="rs-dir-lbl">جهت باد</div><div class="rs-val"><svg class="rs-dir-ico" id="rs-dir-arrow" viewBox="0 0 24 24"><path d="M12 3l4 14-4-3-4 3 4-14z" fill="currentColor" stroke="none"/></svg><span id="rs-dir-val">-</span></div></div>
      <div class="rs-pill"><div class="rs-lbl" id="rs-spd-lbl">سرعت باد</div><div class="rs-val t-ltr" id="rs-spd-val">-</div></div>
      <div class="rs-pill"><div class="rs-lbl" id="rs-gst-lbl">تندباد</div><div class="rs-val t-ltr" id="rs-gst-val">-</div></div>
    </div>
  </div>
</div>

<div class="modal-bg top-layer" id="hour-sheet">
  <div class="sheet-box">
    <div class="sheet-title"><span id="hs-title">جزئیات ساعت</span><button type="button" id="hs-close" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button></div>
    <div id="hs-body"></div>
  </div>
</div>

<div class="modal-bg top-layer" id="day-sheet">
  <div class="sheet-box">
    <div class="sheet-title">
      <div style="display:flex;align-items:center;gap:8px">
        <button class="day-nav-btn" id="ds-prev" type="button">‹</button>
        <span id="ds-title">جزئیات روز</span>
        <button class="day-nav-btn" id="ds-next" type="button">›</button>
      </div>
      <button type="button" id="ds-close" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button>
    </div>
    <div id="ds-body"></div>
  </div>
</div>

<div class="modal-bg top-layer" id="detailSheet" role="dialog" aria-modal="true" aria-hidden="true">
  <div class="sheet-box" id="detailSheet-box">
    <div class="ds-handle" aria-hidden="true"></div>
    <div class="sheet-title">
      <div style="display:flex;align-items:center;gap:8px;min-width:0">
        <button class="day-nav-btn" id="det-prev" type="button" style="display:none" aria-label="Previous">‹</button>
        <span id="det-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">جزئیات</span>
        <button class="day-nav-btn" id="det-next" type="button" style="display:none" aria-label="Next">›</button>
      </div>
      <button type="button" id="det-close" aria-label="Close" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer;min-width:34px;min-height:34px">✕</button>
    </div>
    <div id="det-body"></div>
  </div>
</div>

<div class="modal-bg" id="city-sheet">
  <div class="sheet-box">
    <div class="sheet-title"><span id="lbl-pick-city">شهرهای استان فارس</span><button type="button" id="city-close-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button></div>
    <input class="city-search-input" id="city-search-input" type="search" placeholder="جستجوی شهر..." aria-label="جستجوی شهر"/>
    <div class="city-row-list" id="city-grid"></div>
    <div class="city-tools-bar">
      <button class="city-tool-btn" id="quick-report-btn" type="button"><span id="report-btn-txt">کپی گزارش</span></button>
      <button class="city-tool-btn" id="city-30d-btn" type="button"><span>روند ۳۰ روزه</span></button>
      <button class="city-tool-btn" id="city-settings-btn" type="button"><span>تنظیمات</span></button>
    </div>
  </div>
</div>

<div class="modal-bg" id="menu-sheet">
  <div class="sheet-box">
    <div class="sheet-title"><span id="lbl-settings">تنظیمات و امکانات</span><button type="button" id="menu-close-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button></div>
    <div class="pv-hide">
      <div class="sec-lbl">زبان برنامه / Language</div>
      <div class="lang-row"><button class="city-opt" data-lang="fa" type="button">فارسی</button><button class="city-opt" data-lang="en" type="button">English</button></div>
      <div class="sec-lbl" id="lbl-theme-sec">حالت نمایش ظاهر</div>
      <div class="mode-row"><button class="city-opt" data-mode="sky" id="m-btn-sky" type="button">آسمان زنده</button><button class="city-opt" data-mode="light" id="m-btn-light" type="button">روشن</button><button class="city-opt" data-mode="dark" id="m-btn-dark" type="button">تیره</button></div>
      <div class="sec-lbl" id="lbl-gfx-sec">کیفیت گرافیک و عملکرد</div>
      <div class="menu-q-grid" id="menu-quality-grid"></div>
    </div>
    <div id="admin-preview-slot"></div>
    <div class="pv-hide">
      <div class="sec-lbl" id="lbl-cmp-sec">مقایسه سریع با شهر دوم</div>
      <div class="cmp-box"><select class="cmp-select" id="cmp-select"></select><div class="cmp-grid" id="cmp-grid"></div></div>
      <div class="sheet-links">
        <button class="sheet-row-btn" id="install-home-btn" type="button"><span>افزودن به صفحه اصلی گوشی</span><span>＋</span></button>
        <button class="sheet-row-btn" id="menu-30d-btn" type="button"><span id="lbl-menu-30d">نمودار روند ۳۰ روز گذشته</span><span>↗</span></button>
        <a class="sheet-row-btn" id="ch-link" href="https://t.me/TatiliFars" target="_blank" rel="noopener noreferrer"><span id="lbl-menu-ch">کانال تعطیلی فارس (@TatiliFars)</span><span>↗</span></a>
        <button class="sheet-row-btn" id="privacy-btn" type="button"><span style="display:flex;align-items:center;gap:8px"><span class="safe-dot"></span><span id="lbl-menu-priv">حریم خصوصی و امنیت</span></span><span>‹</span></button>
      </div>
      <div class="copyright-btn" id="copyright-trigger">© All rights reserved by <b>Parsa Juju</b></div>
      <div class="settings-ver-sig" id="settings-ver-sig">@TatiliFars</div>
    </div>
  </div>
</div>

<div class="modal-bg center top-layer" id="hist-modal">
  <div class="modal-box">
    <div class="sheet-title"><div><div id="h30-title">روند ۳۰ روز گذشته</div><div style="font-size:11.5px;opacity:0.75;margin-top:2px" id="h30-sub">...</div></div><button type="button" id="h30-close-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button></div>
    <div id="h30-body">در حال دریافت آرشیو...</div>
  </div>
</div>

<div class="modal-bg center top-layer" id="privacy-modal">
  <div class="modal-box">
    <div class="sheet-title"><span id="priv-title">بیانیه حریم خصوصی و امنیت</span><span class="safe-dot"></span></div>
    <div class="modal-intro" id="priv-intro">حفظ حریم خصوصی و امنیت داده‌های شما اولویت اصلی ماست:</div>
    <ul class="modal-list" id="priv-list"></ul>
    <button class="modal-close" id="privacy-close" type="button">متوجه شدم</button>
  </div>
</div>

<div class="modal-bg center top-layer" id="admin-modal">
  <div class="modal-box">
    <div class="sheet-title"><span>پنل مدیریت</span><button type="button" id="admin-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button></div>
    <div id="admin-login-view">
      <div class="modal-intro">برای ورود به تنظیمات، رمز مدیریت را وارد کنید:</div>
      <input class="adm-input" id="admin-pass-input" type="password" placeholder="رمز مدیریت..." autocomplete="off"/>
      <div class="adm-err" id="admin-login-err"></div>
      <button class="modal-close" id="admin-login-btn" type="button">ورود به پنل</button>
    </div>
    <div id="admin-panel-view" style="display:none">
      <div class="adm-stat" id="admin-stats"></div>
      <div class="adm-sec-title"><span>آیدی عددی کاربران (تلگرام / بله)</span><button class="copy-mini" id="copy-ids-btn" type="button">کپی لیست</button></div>
      <div class="ids-box" id="admin-ids-box">در حال بارگذاری...</div>
      <div class="adm-row"><button class="modal-close" id="admin-refresh-btn" type="button">به‌روزرسانی زنده هوا</button></div>
      <div class="adm-sec-title">کیفیت گرافیک و انیمیشن</div>
      <div class="q-grid" id="quality-grid"></div>
      <div class="adm-sec-title">پیش‌نمایش وضعیت‌های هوا (۱۶ حالت)</div>
      <div class="fx-grid" id="fx-test-grid"></div>
      <div class="adm-sec-title">اعلان بالای صفحه برای کاربران</div>
      <input class="adm-input" id="admin-notice-input" type="text" maxlength="180" placeholder="متن هشدار یا اطلاعیه (خالی = حذف)"/>
      <div class="adm-row"><button class="modal-close" id="admin-notice-save" type="button">ثبت اعلان</button><button class="modal-sec" id="admin-notice-clear" type="button">حذف اعلان</button></div>
      <div class="adm-err" id="admin-action-msg" style="color:#38bdf8"></div>
      <button class="modal-sec" id="admin-logout-btn" type="button">خروج از پنل</button>
    </div>
  </div>
</div>
<script>
const PAGE_TOKEN = ${safeInlineJson(pageToken)};
const INITIAL_DATA = ${safeInlineJson(initialData || null)};
const INITIAL_NOTICE = ${safeInlineJson(initialNotice || "")};
const IS_BALE_HOST = ${safeInlineJson(Boolean(isBaleClient))};
const INITIAL_STALE = ${safeInlineJson(Boolean(isStale))};

const I18N = {
  fa: {
    dir:"rtl", copyReport:"کپی گزارش هوا", copied:"کپی شد", briefTitle:"خلاصه وضعیت و منابع رصد",
    rnTitle:"در حال بارش", rnSub:"شدت بارش ساعات آینده", rnH:"شدید", rnM:"متوسط", rnL:"سبک",
    hourly:"نمودار ۲۴ ساعت آینده", hourlySub:"دما و بارش (لمس برای جزئیات)", daily:"پیش‌بینی ۷ روزه", dailySub:"لمس برای جزئیات",
    farsCities:"هوای شهرهای فارس", farsSub:"نقشه ناهمواری‌ها و شهرهای فارس", farsHint:"لمس نقاط برای مشاهده وضعیت آب‌وهوا",
    cam2d:"۲D (بالا)", cam3d:"۳D (زاویه‌دار)", camFront:"روبرو (افقی)", camGroup:"زاویه دید نقشه",
    tlPlay:"پخش پیش‌بینی نقشه", tlPause:"توقف پخش", tlLive:"اکنون • زنده", tlNow:"اکنون",
    cmTemp:"دما", cmRain:"باران", cmWind:"باد", cmCloud:"ابر",
    rsDir:"جهت باد", rsSpd:"سرعت باد", rsGst:"تندباد", conf:"اطمینان پیش‌بینی · بالا",
    aqiCard:"کیفیت هوا و ریزآلاینده‌ها", h30Title:"روند ۳۰ روز گذشته", h30Cta:"نمودار کامل ↗",
    h30Sub:"لمس برای مشاهده آرشیو واقعی ۳۰ روزه و بارش ماه گذشته",
    hum:"رطوبت و نقطه شبنم", dew:"نقطه شبنم", usual:"امروز در مقایسه با معمول", storm:"ریسک طوفان و رگبار",
    aqi:"کیفیت هوا (AQI)", pop:"بارش", popSub:"بیشینه امروز", precip:"میزان بارندگی", precipSub:"بارش فعلی",
    press:"فشار هوا", cloud:"پوشش ابر", cloudSub:"آسمان فعلی", wind:"باد",
    daylight:"خورشید و ماه", sunshine:"آفتاب مفید", umbQ:"چتر لازم است؟", sr:"طلوع آفتاب", ss:"غروب آفتاب",
    solarArc:"مسیر خورشید و ماه", astroEvents:"رویدادهای نجومی پیش‌رو", astroEventsSub:"تقویم آسمان فارس",
    navToday:"امروز", navDetails:"جزئیات", navActivities:"فعالیت‌ها", navAstro:"نجوم", navMenu:"تنظیمات",
    brandName:"هواشناسی فارس",
    scrubHint:"انگشت را آرام به چپ و راست بکشید", scrubHintDesktop:"بکشید، با چرخ ماوس یا کلیدهای جهت‌نما حرکت کنید", scrubReset:"بازگشت به اکنون", scrubCue:"گذر زمان",
    phNight:"آسمان شب", phMidnight:"نیمه‌شب", phDawn:"سپیده‌دم", phMorning:"صبح روشن", phNoon:"ظهر", phAfternoon:"بعدازظهر", phGolden:"ساعت طلایی", phDusk:"شفق",
    gfxSec:"کیفیت گرافیک و عملکرد", qAuto:"هوشمند", qEco:"سبک", qBal:"متعادل", qUltra:"فوق‌العاده",
    golden:"ساعت طلایی", goldenSub:"پیش از غروب", blue:"ساعت آبی", blueSub:"پس از غروب", moon:"فاز فعلی ماه",
    pickCity:"انتخاب شهر (استان فارس)", settings:"تنظیمات و امکانات", themeSec:"حالت نمایش ظاهر",
    sky:"آسمان زنده", light:"روشن", dark:"تیره", cmpSec:"مقایسه سریع با شهر دوم", menu30d:"نمودار روند ۳۰ روز گذشته",
    menuCh:"کانال تعطیلی فارس (@TatiliFars)", menuPriv:"حریم خصوصی و امنیت", high:"بیشینه", low:"کمینه",
    feels:"حسی", now:"اکنون", upd:"آپدیت", dayLen:"طول روز", nightLen:"طول شب", kmh:"km/h",
    stale:"اتصال لحظه‌ای برقرار نشد؛ آخرین اطلاعات ذخیره‌شده نمایش داده می‌شود.",
    privTitle:"بیانیه حریم خصوصی و امنیت", privIntro:"حفظ حریم خصوصی و امنیت داده‌های شما اولویت اصلی ماست:", privClose:"متوجه شدم",
    privItems:["• عدم دسترسی به سخت‌افزار: هیچ دسترسی به دوربین، میکروفون، مخاطبین یا GPS نداریم.","• ذخیره‌سازی محلی: شهر انتخابی، زبان و تم روی حافظه گوشی شما می‌ماند.","• ارتباط امن: تمام ارتباطات رمزنگاری‌شده (HTTPS) است."]
  },
  en: {
    dir:"ltr", copyReport:"Copy report", copied:"Copied", briefTitle:"Weather Brief & Sources",
    rnTitle:"Raining now", rnSub:"Intensity next hours", rnH:"Heavy", rnM:"Mod", rnL:"Light",
    hourly:"Next 24 Hours", hourlySub:"Temp & rain (tap)", daily:"7-Day Forecast", dailySub:"Tap for details",
    farsCities:"Fars Cities Weather", farsSub:"Topographic relief & cities of Fars", farsHint:"Tap a point to view weather",
    cam2d:"2D (Top)", cam3d:"3D (Relief)", camFront:"Front (Tilt)", camGroup:"Map camera angle",
    tlPlay:"Play map forecast", tlPause:"Pause forecast", tlLive:"Now • Live", tlNow:"Now",
    cmTemp:"Temp", cmRain:"Rain", cmWind:"Wind", cmCloud:"Cloud",
    rsDir:"Direction", rsSpd:"Wind", rsGst:"Gusts", conf:"Forecast confidence · High",
    aqiCard:"Air Quality & Pollutants", h30Title:"Last 30 Days", h30Cta:"Full chart ↗",
    h30Sub:"Tap to open real 30-day temperature & rainfall archive",
    hum:"Humidity & Dew", dew:"Dew point", usual:"Today vs usual", storm:"Storm risk",
    aqi:"Air Quality (AQI)", pop:"Precipitation", popSub:"Today max", precip:"Precipitation", precipSub:"Current",
    press:"Pressure", cloud:"Cloud cover", cloudSub:"Current sky", wind:"Wind",
    daylight:"Sun & Moon", sunshine:"Sunshine", umbQ:"Need an umbrella?", sr:"Sunrise", ss:"Sunset",
    solarArc:"Sun & Moon Path", astroEvents:"Upcoming Astronomical Events", astroEventsSub:"Fars Sky Calendar",
    navToday:"Today", navDetails:"Details", navActivities:"Activities", navAstro:"Astronomy", navMenu:"Settings",
    brandName:"Fars Weather",
    scrubHint:"Drag left or right smoothly to scrub", scrubHintDesktop:"Drag, scroll wheel, or use arrow keys", scrubReset:"Back to Now", scrubCue:"Time scrub",
    phNight:"Night Sky", phMidnight:"Midnight", phDawn:"Dawn", phMorning:"Morning", phNoon:"Noon", phAfternoon:"Afternoon", phGolden:"Golden Hour", phDusk:"Dusk",
    gfxSec:"Graphics & Performance", qAuto:"Auto", qEco:"Eco", qBal:"Balanced", qUltra:"Ultra",
    golden:"Golden hour", goldenSub:"Before sunset", blue:"Blue hour", blueSub:"After sunset", moon:"Moon phase",
    pickCity:"Select City (Fars)", settings:"Settings & Tools", themeSec:"Appearance",
    sky:"Live Sky", light:"Light", dark:"Dark", cmpSec:"Quick City Compare", menu30d:"Last 30 Days Chart",
    menuCh:"TatiliFars Channel (@TatiliFars)", menuPriv:"Privacy & Security", high:"H:", low:"L:",
    feels:"Feels", now:"Now", upd:"Updated", dayLen:"Daylight", nightLen:"Night", kmh:"km/h",
    stale:"Live fetch unavailable; showing last saved weather data.",
    privTitle:"Privacy & Security", privIntro:"Your privacy and data security come first:", privClose:"Got it",
    privItems:["• Zero hardware access: No access to camera, mic, contacts, or GPS.","• Local preferences: Selected city, language, and theme stay on your device.","• Encrypted connection: All requests use HTTPS with signed tokens."]
  }
};

const HEADER_COLORS = {
  "theme-clear-day":"#0e4c92","theme-clear-night":"#060c1d","theme-partly-day":"#1e5a96","theme-partly-night":"#0b162c",
  "theme-cloudy":"#2d3b4d","theme-cloudy-night":"#0f1828","theme-drizzle":"#1f3346","theme-rain":"#121f30",
  "theme-heavy-rain":"#0c1624","theme-hail":"#172638","theme-storm":"#070c17","theme-snow":"#314b66",
  "theme-sleet":"#23384d","theme-fog":"#364250","theme-dust":"#5d452c","theme-windstorm":"#22303e","mode-dark":"#141112","mode-light":"#d2cfd1"
};
const FX_PRESETS = [
  {key:"clear-day",label:"آفتابی"},{key:"clear-night",label:"شب صاف"},{key:"partly-day",label:"نیمه‌ابری روز"},{key:"partly-night",label:"نیمه‌ابری شب"},
  {key:"cloudy",label:"تمام ابری روز"},{key:"cloudy-night",label:"تمام ابری شب"},{key:"drizzle",label:"نم‌نم باران"},{key:"rain",label:"بارانی"},
  {key:"heavy-rain",label:"بارش شدید"},{key:"hail",label:"تگرگ"},{key:"storm",label:"رعدوبرق"},{key:"snow",label:"برفی"},
  {key:"sleet",label:"برف و باران"},{key:"fog",label:"مه‌آلود"},{key:"dust",label:"غبارآلود"},{key:"windstorm",label:"طوفان و گردباد"},{key:"real",label:"حالت واقعی"}
];
const QUALITY_OPTIONS = [{key:"auto",labelKey:"qAuto"},{key:"low",labelKey:"qEco"},{key:"medium",labelKey:"qBal"},{key:"high",labelKey:"qUltra"}];
const TAB_ORDER = ["today", "details", "activities", "astro"];
const CITY_MODES = ["temp", "rain", "wind", "cloud"];
const FARS_CAM_MODES = ["2d", "3d"];
const FARS_RELIEF_POLY = [
  [31.58,52.32],[31.42,52.68],[31.08,52.95],[30.86,53.28],[30.65,53.68],[30.22,54.02],
  [29.88,54.22],[29.55,54.52],[29.38,54.92],[29.02,55.02],[28.66,54.94],[28.34,54.76],
  [27.95,54.82],[27.62,54.74],[27.42,54.48],[27.28,54.12],[27.18,53.72],[27.08,53.28],
  [27.18,52.86],[27.42,52.52],[27.68,52.34],[28.05,52.16],[28.36,51.92],[28.72,51.72],
  [29.10,51.48],[29.42,51.30],[29.66,51.18],[29.88,51.24],[30.08,51.16],[30.30,51.28],
  [30.52,51.54],[30.72,51.74],[30.98,51.92],[31.26,52.04],[31.52,52.12],[31.58,52.32]
];
const FARS_BOUNDS = { minLat: 26.95, maxLat: 31.72, minLon: 50.95, maxLon: 55.18 };
let farsReliefSig = "", lastFarsPtsSig = "";

function safeRun(fn) { try { fn(); } catch {} }
function escHtml(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
function safeNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function safeStorageGet(key, fallback = "") {
  try { const v = localStorage.getItem(key); return v !== null ? v : fallback; } catch { return fallback; }
}
function safeStorageSet(key, val) {
  try { localStorage.setItem(key, val); } catch {}
}
function safeSessionGet(key, fallback = "") {
  try { const v = sessionStorage.getItem(key); return v !== null ? v : fallback; } catch { return fallback; }
}
function safeSessionSet(key, val) {
  try { if (val) sessionStorage.setItem(key, val); else sessionStorage.removeItem(key); } catch {}
}

function isClientDataValid(d) {
  if (!d || !Array.isArray(d.cities) || d.cities.length === 0) return false;
  return d.cities.every((c) =>
    c && typeof c.id === "string" && Number.isFinite(Number(c.temp)) &&
    Array.isArray(c.hourly) && c.hourly.length >= 1 &&
    Array.isArray(c.daily) && c.daily.length >= 1
  );
}
function ensureMapForecastFrames(d) {
  if (!d || !Array.isArray(d.cities) || !d.cities.length) return;
  const hasValidMf = Array.isArray(d.mfTimes) && d.mfTimes.length >= 8 &&
    d.cities.every((c) => Array.isArray(c.mf) && c.mf.length === d.mfTimes.length * 7);
  if (hasValidMf) {
    d.cities.forEach((c) => {
      c.mf[0] = Math.round(safeNum(c.temp, c.mf[0]));
      c.mf[3] = Math.max(0, Math.min(100, Math.round(safeNum(c.cloud, c.mf[3]))));
      c.mf[4] = Math.max(0, Math.round(safeNum(c.wind, c.mf[4])));
      c.mf[5] = ((Math.round(safeNum(c.wdir, c.mf[5])) % 360) + 360) % 360;
      c.mf[6] = Math.max(c.mf[4], Math.round(safeNum(c.gust, c.mf[6])));
    });
    return;
  }
  const c0 = d.cities[0];
  const baseHStr = String(c0.hourly?.[0]?.t || "12:00");
  const baseHr = Math.max(0, Math.min(23, Number(baseHStr.split(":")[0]) || 12));
  const maxDays = Math.min(7, Math.max(3, c0.daily?.length || 7));
  const totalHrs = maxDays * 24 - baseHr;
  const times = [];
  const stepOffsets = [];
  for (let off = 0; off < totalHrs && stepOffsets.length < 56; off += 3) {
    const absH = baseHr + off;
    const dIdx = Math.min(maxDays - 1, Math.floor(absH / 24));
    const hr = absH % 24;
    times.push(dIdx + "|" + String(hr).padStart(2, "0") + ":00");
    stepOffsets.push({ off, dIdx, hr });
  }
  d.mfTimes = times;
  d.cities.forEach((c) => {
    const mf = [];
    const baseDir = ((Math.round(safeNum(c.wdir, 245)) % 360) + 360) % 360;
    stepOffsets.forEach(({ off, dIdx, hr }, k) => {
      if (k === 0) {
        const h0 = c.hourly?.[0] || {};
        mf.push(
          Math.round(safeNum(c.temp, 18)),
          Math.max(0, Math.min(100, Math.round(safeNum(h0.p, safeNum(c.pop, 0))))),
          Math.min(500, Math.round(Math.max(0, safeNum(c.precip, safeNum(h0.mm, 0))) * 10)),
          Math.max(0, Math.min(100, Math.round(safeNum(c.cloud, 0)))),
          Math.max(0, Math.round(safeNum(c.wind, 8))),
          baseDir,
          Math.max(0, Math.round(safeNum(c.gust, safeNum(c.wind, 8))))
        );
      } else if (Array.isArray(c.hourly) && off < c.hourly.length) {
        const hh = c.hourly[off] || {};
        mf.push(
          Math.round(safeNum(hh.tmp, c.temp)),
          Math.max(0, Math.min(100, Math.round(safeNum(hh.p, 0)))),
          Math.min(500, Math.round(Math.max(0, safeNum(hh.mm, 0)) * 10)),
          Math.max(0, Math.min(100, Math.round(safeNum(hh.cld, 0)))),
          Math.max(0, Math.round(safeNum(hh.w, 8))),
          baseDir,
          Math.max(0, Math.round(safeNum(hh.g, safeNum(hh.w, 8))))
        );
      } else {
        const dy = c.daily?.[dIdx] || c.daily?.[c.daily.length - 1] || {};
        const dMin = safeNum(dy.min, 8), dMax = safeNum(dy.max, 20);
        const diurnal = 0.5 - 0.5 * Math.cos(((hr - 5) / 24) * Math.PI * 2);
        const tmp = Math.round(dMin + (dMax - dMin) * diurnal);
        const dPop = Math.max(0, Math.min(100, Math.round(safeNum(dy.p, 0))));
        const dMm = Math.max(0, safeNum(dy.mm, 0));
        const hrMm10 = dMm > 0 ? Math.min(500, Math.round((dMm / Math.max(3, safeNum(dy.rh, 6))) * 10)) : 0;
        const cld = Math.max(0, Math.min(100, Math.round(dPop * 0.85 + (dy.c >= 2 ? 35 : 10))));
        const wnd = Math.max(4, Math.round(safeNum(dy.w, 10) * (0.65 + 0.35 * diurnal)));
        const gst = Math.max(wnd, Math.round(safeNum(dy.g, wnd)));
        mf.push(tmp, dPop, hrMm10, cld, wnd, baseDir, gst);
      }
    });
    c.mf = mf;
  });
}
function normalizeWeatherData(d) {
  if (!d || !Array.isArray(d.cities)) return d;
  d.cities.forEach((c) => {
    if (!c || !Array.isArray(c.hourly) || !c.hourly.length) return;
    const h0 = c.hourly[0];
    if (!h0 || typeof h0 !== "object") return;
    if (Number.isFinite(Number(c.temp))) h0.tmp = Math.round(Number(c.temp));
    if (Number.isFinite(Number(c.feels))) h0.fl = Math.round(Number(c.feels));
    if (Number.isFinite(Number(c.wind))) h0.w = Math.max(0, Math.round(Number(c.wind)));
    if (Number.isFinite(Number(c.code))) h0.c = Math.round(Number(c.code));
    if (c.day === 0 || c.day === 1) h0.d = c.day;
  });
  ensureMapForecastFrames(d);
  return d;
}

const VALID_MODES = new Set(["sky", "light", "dark"]);
const VALID_LANGS = new Set(["fa", "en"]);
let appData = isClientDataValid(INITIAL_DATA) ? normalizeWeatherData(INITIAL_DATA) : null;
let selectedCityId = safeStorageGet("tf_city", "shiraz").replace(/[^a-z0-9_-]/gi, "").slice(0, 32) || "shiraz";
let compareCityId = safeStorageGet("tf_cmp_city", "marvdasht").replace(/[^a-z0-9_-]/gi, "").slice(0, 32) || "marvdasht";
const storedMode = safeStorageGet("tf_mode", "sky");
const storedLang = safeStorageGet("tf_lang", "fa");
const storedMapCam = safeStorageGet("tf_map_cam", "3d");
let displayMode = VALID_MODES.has(storedMode) ? storedMode : "sky";
let lang = VALID_LANGS.has(storedLang) ? storedLang : "fa";
let farsCamMode = FARS_CAM_MODES.includes(storedMapCam) ? storedMapCam : "3d";
let activeTab = "today", cityMetricMode = "temp";
let lastThemeCls = "theme-clear-day", previewScene = null, adminToken = safeSessionGet("tf_adm_tok", ""), lastAdminStatus = null;
let trackedSession = false, historyCache = {}, activeDayIdx = 0;

if (!appData) {
  try {
    const c = safeStorageGet("tf_cache_v24", "") || safeStorageGet("tf_cache_v23", "") || safeStorageGet("tf_cache_v22", "");
    if (c) {
      const p = JSON.parse(c);
      if (isClientDataValid(p)) { appData = normalizeWeatherData(p); document.getElementById("stale-bar")?.classList.add("show"); }
    }
  } catch {}
} else if (INITIAL_STALE) {
  document.getElementById("stale-bar")?.classList.add("show");
}

function T(k) { return (I18N[lang] || I18N.fa)[k] || k; }
function fmtTempText(n) { const num = Number(n); return !Number.isFinite(num) ? "--°" : "\\u200E" + (num < 0 ? "-" : "") + Math.abs(num) + "°"; }
function fmtTempNoDeg(n) { const num = Number(n); return !Number.isFinite(num) ? "--" : "\\u200E" + (num < 0 ? "-" : "") + Math.abs(num); }
function makeTempSpan(n) { const sp = document.createElement("bdi"); sp.dir = "ltr"; sp.className = "ltr-num t-ltr"; sp.textContent = fmtTempText(n); return sp; }
function ltrHtml(val) { return '<bdi class="ltr-num" dir="ltr">\\u200E' + escHtml(val) + '\\u200E</bdi>'; }
function fmtTempPlain(n) { const num = Number(n); return !Number.isFinite(num) ? "--°" : "\\u200E" + (num < 0 ? "-" + Math.abs(num) : String(num)) + "°"; }
function parseHourStrict(hhmm, fallback = 12) {
  if (typeof hhmm !== "string") return fallback;
  const raw = hhmm.trim().split(":")[0];
  if (raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 24) return fallback;
  return n === 24 ? 0 : n;
}
function parseHHMMToFloat(hhmm, fallback = 12) {
  if (typeof hhmm !== "string") return fallback;
  const parts = hhmm.trim().split(":");
  if (!parts[0] && parts[0] !== "0") return fallback;
  const h = Number(parts[0]);
  const m = parts.length > 1 && parts[1] !== "" ? Number(parts[1]) : 0;
  if (!Number.isFinite(h) || h < 0 || h > 24) return fallback;
  const safeM = Number.isFinite(m) && m >= 0 && m < 60 ? m : 0;
  return (((h === 24 ? 0 : h) + safeM / 60) % 24 + 24) % 24;
}
function getCurrentTehranHourFloat() {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":");
    const h = Number(parts[0]), m = Number(parts[1]);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return 12;
    return (((h % 24) + 24) % 24) + Math.max(0, Math.min(59, m)) / 60;
  } catch { return 12; }
}
function isHourDaytime(hourObj, cityObj, hourFloatOverride) {
  const srF = parseHHMMToFloat(cityObj?.sr, 6.75), ssF = parseHHMMToFloat(cityObj?.ss, 17.08);
  const hF = typeof hourFloatOverride === "number" && Number.isFinite(hourFloatOverride)
    ? (((hourFloatOverride % 24) + 24) % 24)
    : parseHHMMToFloat(hourObj?.t, 12);
  if (hourObj?.d === 0 || hourObj?.d === false) return 0;
  if (hF < srF - 0.5 || hF > ssF + 0.5) return 0;
  if (hourObj?.d === 1 || hourObj?.d === true) return 1;
  return (hF >= srF && hF < ssF) ? 1 : 0;
}

const hostBoundSet = new WeakSet();
let hostBackBound = false;
function getHostInfo() {
  const tg = window.Telegram?.WebApp;
  const bale = window.Bale?.WebApp;
  const isRealTg = Boolean(tg && (tg.initData || (tg.platform && tg.platform !== "unknown") || tg.initDataUnsafe?.user?.id));
  const isRealBale = Boolean((bale && (bale.initData || (bale.platform && bale.platform !== "unknown") || bale.initDataUnsafe?.user?.id)) || (IS_BALE_HOST && bale));
  if (isRealBale) return { name: "bale", wa: bale, embedded: true };
  if (isRealTg) return { name: "tg", wa: tg, embedded: true };
  if (IS_BALE_HOST) return { name: "bale", wa: null, embedded: true };
  return { name: "web", wa: null, embedded: false };
}
function syncHostViewport() {
  const { wa } = getHostInfo();
  const root = document.documentElement.style;
  try {
    const vh = (wa && Number.isFinite(wa.viewportStableHeight) && wa.viewportStableHeight > 200)
      ? wa.viewportStableHeight
      : (wa && Number.isFinite(wa.viewportHeight) && wa.viewportHeight > 200)
        ? wa.viewportHeight
        : window.innerHeight;
    if (Number.isFinite(vh) && vh > 0) root.setProperty("--app-vh", Math.round(vh) + "px");
    if (wa) {
      const sa = wa.safeAreaInset || {};
      const csa = wa.contentSafeAreaInset || {};
      const topPx = (Number.isFinite(sa.top) ? sa.top : 0) + (Number.isFinite(csa.top) ? csa.top : 0);
      const botPx = (Number.isFinite(sa.bottom) ? sa.bottom : 0) + (Number.isFinite(csa.bottom) ? csa.bottom : 0);
      const leftPx = (Number.isFinite(sa.left) ? sa.left : 0) + (Number.isFinite(csa.left) ? csa.left : 0);
      const rightPx = (Number.isFinite(sa.right) ? sa.right : 0) + (Number.isFinite(csa.right) ? csa.right : 0);
      if (topPx > 0) root.setProperty("--safe-top", Math.round(topPx) + "px");
      if (botPx > 0) root.setProperty("--safe-bottom", Math.round(botPx) + "px");
      if (leftPx > 0) root.setProperty("--safe-left", Math.round(leftPx) + "px");
      if (rightPx > 0) root.setProperty("--safe-right", Math.round(rightPx) + "px");
    }
  } catch {}
}
function syncTopColor(themeCls) {
  const color = displayMode === "dark" ? HEADER_COLORS["mode-dark"] : displayMode === "light" ? HEADER_COLORS["mode-light"] : (HEADER_COLORS[themeCls] || "#0c3b82");
  document.getElementById("meta-theme")?.setAttribute("content", color);
  const { wa } = getHostInfo();
  if (!wa) return;
  try { if (typeof wa.setHeaderColor === "function") wa.setHeaderColor(color); } catch {}
  try { if (typeof wa.setBackgroundColor === "function") wa.setBackgroundColor(color); } catch {}
  try { if (typeof wa.setBottomBarColor === "function") wa.setBottomBarColor(color); } catch {}
}
function triggerHaptic(kind = "light") {
  const { wa } = getHostInfo();
  const hf = wa?.HapticFeedback;
  if (!hf) return;
  try {
    if (kind === "select" && typeof hf.selectionChanged === "function") hf.selectionChanged();
    else if (typeof hf.impactOccurred === "function") hf.impactOccurred(kind === "medium" ? "medium" : "light");
  } catch {}
}
function setHostVerticalSwipes(enabled) {
  const { wa } = getHostInfo();
  if (!wa) return;
  try {
    if (enabled && typeof wa.enableVerticalSwipes === "function") wa.enableVerticalSwipes();
    else if (!enabled && typeof wa.disableVerticalSwipes === "function") wa.disableVerticalSwipes();
  } catch {}
}
function hasAnyOpenOverlay() {
  const ids = ["admin-modal", "privacy-modal", "hist-modal", "detailSheet", "day-sheet", "hour-sheet", "map-sheet", "menu-sheet", "city-sheet", "scrub-overlay"];
  return ids.some((id) => document.getElementById(id)?.classList.contains("open"));
}
function closeTopmostOverlay() {
  const order = ["admin-modal", "privacy-modal", "hist-modal", "detailSheet", "day-sheet", "hour-sheet", "map-sheet", "menu-sheet", "city-sheet"];
  for (const id of order) {
    const el = document.getElementById(id);
    if (el && el.classList.contains("open")) {
      if (id === "privacy-modal" && typeof closePrivacy === "function") closePrivacy();
      else if (id === "map-sheet" && typeof closeMapSheet === "function") closeMapSheet();
      else if (id === "detailSheet" && typeof closeDetailSheet === "function") closeDetailSheet();
      else { el.classList.remove("open"); el.setAttribute("aria-hidden", "true"); }
      syncBackButton();
      return true;
    }
  }
  const scrub = document.getElementById("scrub-overlay");
  if (scrub && scrub.classList.contains("open") && typeof closeScrubOverlay === "function") {
    closeScrubOverlay(true);
    return true;
  }
  return false;
}
function syncBackButton() {
  const anyOpen = hasAnyOpenOverlay();
  setHostVerticalSwipes(!anyOpen);
  const { wa } = getHostInfo();
  const bb = wa?.BackButton;
  if (!bb) return;
  try {
    if (anyOpen && typeof bb.show === "function") bb.show();
    else if (!anyOpen && typeof bb.hide === "function") bb.hide();
  } catch {}
}
function sendVisitTrack() {
  if (trackedSession) return;
  const host = getHostInfo();
  let platform = host.name === "tg" ? "tg" : host.name === "bale" ? "bale" : "web";
  let uid = "", initData = "";
  try {
    if (platform === "tg" && host.wa) {
      uid = String(host.wa.initDataUnsafe?.user?.id || "");
      initData = typeof host.wa.initData === "string" ? host.wa.initData : "";
    } else if (platform === "bale" && host.wa) {
      uid = String(host.wa.initDataUnsafe?.user?.id || "");
    }
  } catch {}
  trackedSession = true;
  fetch("/api/track", {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json", "X-Page-Token": PAGE_TOKEN, ...(initData ? { "X-Tg-Init-Data": initData } : {}) },
    body: JSON.stringify({ platform, uid }),
  }).catch(() => {});
}
function initHostApp() {
  const host = getHostInfo();
  const { name, wa } = host;
  if (wa && !hostBoundSet.has(wa)) {
    hostBoundSet.add(wa);
    try { if (typeof wa.ready === "function") wa.ready(); } catch {}
    try { if (typeof wa.expand === "function") wa.expand(); } catch {}
    try {
      if (typeof wa.onEvent === "function") {
        wa.onEvent("viewportChanged", syncHostViewport);
        wa.onEvent("safeAreaChanged", syncHostViewport);
        wa.onEvent("contentSafeAreaChanged", syncHostViewport);
        wa.onEvent("themeChanged", () => syncTopColor(lastThemeCls));
      }
    } catch {}
    if (!hostBackBound && wa.BackButton && typeof wa.BackButton.onClick === "function") {
      try { wa.BackButton.onClick(closeTopmostOverlay); hostBackBound = true; } catch {}
    }
  }
  const chLink = document.getElementById("ch-link");
  if (chLink) {
    chLink.href = name === "bale" ? "https://ble.ir/TatiliFars" : "https://t.me/TatiliFars";
    if (!chLink._hostBound) {
      chLink._hostBound = true;
      chLink.addEventListener("click", (e) => {
        const cur = getHostInfo();
        if (cur.name === "tg" && cur.wa && typeof cur.wa.openTelegramLink === "function" && chLink.href.startsWith("https://t.me/")) {
          try { e.preventDefault(); cur.wa.openTelegramLink(chLink.href); } catch {}
        }
      });
    }
  }
  syncHostViewport();
  syncTopColor(lastThemeCls);
  syncBackButton();
  if (host.embedded) sendVisitTrack();
}
window.addEventListener("resize", () => syncHostViewport(), { passive: true });
initHostApp(); setTimeout(sendVisitTrack, 900);

function setNoticeUI(txt) {
  const box = document.getElementById("notice-banner"), span = document.getElementById("notice-text");
  if (!box || !span) return;
  if (typeof txt === "string" && txt.trim()) { span.textContent = txt.trim(); box.classList.add("show"); } else { span.textContent = ""; box.classList.remove("show"); }
}
setNoticeUI(INITIAL_NOTICE);

const WeatherEngine = (() => {
  const glCanvas = document.getElementById("gl-bg");
  const midCanvas = document.getElementById("scene-mid"), mctx = midCanvas.getContext("2d", { alpha: true });
  const fxCanvas = document.getElementById("fx-fg"), ctx = fxCanvas.getContext("2d", { alpha: true });

  const TIER_CFG = {
    2: { name:"فوق‌العاده", glScale:0.55, dprMax:1.25, density:1.0, useGl:true, life:true },
    1: { name:"متعادل", glScale:0.38, dprMax:1.0, density:0.65, useGl:true, life:true },
    0: { name:"سبک", glScale:0.25, dprMax:1.0, density:0.32, useGl:false, life:false }
  };
  const SCENE_PARAMS = {
    "clear-day":{cloud:0.14,fog:0.04,sun:0.88,night:0,dust:0,desat:0,darken:0,spd:0.12},
    "clear-night":{cloud:0.04,fog:0.04,sun:0,night:1,dust:0,desat:0,darken:0,spd:0.08},
    "partly-day":{cloud:0.52,fog:0.08,sun:0.58,night:0,dust:0,desat:0.08,darken:0.06,spd:0.19},
    "partly-night":{cloud:0.48,fog:0.08,sun:0,night:1,dust:0,desat:0.08,darken:0.06,spd:0.16},
    "cloudy":{cloud:0.92,fog:0.18,sun:0.05,night:0,dust:0,desat:0.64,darken:0.22,spd:0.22},
    "cloudy-night":{cloud:0.94,fog:0.16,sun:0,night:1,dust:0,desat:0.52,darken:0.18,spd:0.20},
    "drizzle":{cloud:0.82,fog:0.24,sun:0,night:0,dust:0,desat:0.58,darken:0.28,spd:0.30},
    "rain":{cloud:0.92,fog:0.28,sun:0,night:0.15,dust:0,desat:0.68,darken:0.42,spd:0.40},
    "heavy-rain":{cloud:0.98,fog:0.34,sun:0,night:0.28,dust:0,desat:0.74,darken:0.54,spd:0.50},
    "hail":{cloud:0.95,fog:0.28,sun:0,night:0.18,dust:0,desat:0.66,darken:0.44,spd:0.52},
    "storm":{cloud:1.0,fog:0.28,sun:0,night:0.55,dust:0,desat:0.72,darken:0.62,spd:0.60},
    "snow":{cloud:0.76,fog:0.34,sun:0.08,night:0,dust:0,desat:0.55,darken:0.10,spd:0.18},
    "sleet":{cloud:0.86,fog:0.28,sun:0,night:0.10,dust:0,desat:0.64,darken:0.28,spd:0.32},
    "fog":{cloud:0.62,fog:0.88,sun:0.05,night:0,dust:0,desat:0.78,darken:0.14,spd:0.12},
    "dust":{cloud:0.46,fog:0.62,sun:0.22,night:0,dust:0.92,desat:0.32,darken:0.18,spd:0.38},
    "windstorm":{cloud:0.86,fog:0.30,sun:0,night:0.10,dust:0.26,desat:0.66,darken:0.34,spd:0.84}
  };
  const OVERCAST_TINT = { top:[0.17,0.22,0.29], mid:[0.27,0.34,0.42], bot:[0.41,0.48,0.56] };
  const DUST_TINT = { top:[0.36,0.26,0.16], mid:[0.52,0.39,0.24], bot:[0.68,0.53,0.36] };
  const NIGHT_SCENES = new Set(["clear-night","partly-night","cloudy-night"]);

  const prefersReducedMotion = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const storedGfx = safeStorageGet("tf_gfx", "auto");
  let qualityPref = ["auto", "high", "medium", "low"].includes(storedGfx) ? storedGfx : "auto";
  let tier = detectTier(), scene = "clear-day";
  let curP = cloneP(SCENE_PARAMS["clear-day"]), targetP = SCENE_PARAMS["clear-day"];
  let W = window.innerWidth, H = window.innerHeight, dpr = 1, rafId = 0, lastTs = 0, timeSec = 0, running = false;
  let fpsCurrent = 60, fpsAccum = 0, fpsFrames = 0, dynDensityScale = 1.0, dynDprCap = 1.25;
  let gl = null, glProg = null, glUni = null, glReady = false;
  let flashVal = 0, flashX = 0.5, flashAge = -1, nextFlashAt = 5.5, boltCount = 0;
  const BOLT_X = new Float32Array(12), BOLT_Y = new Float32Array(12);
  let windKmh = 12, targetWindKmh = 12, fxFade = 1.0;
  let solarHour = getCurrentTehranHourFloat(), targetSolarHour = solarHour, scrollParallax = 0;
  let srHour = 6.75, ssHour = 17.08, lastCssBg = "", lastCssTs = 0;
  let nextMeteorAt = 12.0;
  const meteor = { active:false, x:0, y:0, vx:0, vy:0, dist:0, len:0, life:0, maxLife:1 };
  let cardHitY = -1, cardLeft = 16, cardRight = Math.max(200, W - 16), cardTopDocY = -1;
  let mtnCache = null, mtnLayerCanvas = null, mtnCacheSig = "", moonCache = { key: "", cv: null };

  // === Offscreen Pre-Rendered Sprite Cache (built ONCE; zero per-frame gradients!) ===
  function makeSprite(w, h, drawFn) {
    try {
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      const g = cv.getContext("2d");
      if (!g) return null;
      drawFn(g, w, h);
      return cv;
    } catch { return null; }
  }
  const SPR = {
    flake: makeSprite(32, 32, (g, w, h) => {
      const rg = g.createRadialGradient(16, 16, 1, 16, 16, 15);
      rg.addColorStop(0, "rgba(255,255,255,0.98)");
      rg.addColorStop(0.42, "rgba(241,248,255,0.72)");
      rg.addColorStop(1, "rgba(241,248,255,0)");
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }),
    hail: makeSprite(24, 24, (g) => {
      g.translate(12, 12);
      g.fillStyle = "rgba(214,242,255,0.96)";
      g.beginPath();
      g.moveTo(0, -8.5); g.lineTo(7, -3.5); g.lineTo(6, 5.5); g.lineTo(-1, 8.5); g.lineTo(-7.5, 3); g.lineTo(-6.5, -5);
      g.closePath(); g.fill();
      g.fillStyle = "rgba(255,255,255,0.95)";
      g.beginPath(); g.moveTo(0, -8); g.lineTo(4.5, -3); g.lineTo(-1, 0); g.lineTo(-5.5, -4); g.closePath(); g.fill();
      g.strokeStyle = "rgba(125,211,252,0.72)"; g.lineWidth = 1.2; g.stroke();
    }),
    sunHalo: makeSprite(160, 160, (g, w, h) => {
      const rg = g.createRadialGradient(80, 80, 6, 80, 80, 78);
      rg.addColorStop(0, "rgba(255,254,246,0.96)");
      rg.addColorStop(0.18, "rgba(255,248,224,0.62)");
      rg.addColorStop(0.45, "rgba(218,236,255,0.24)");
      rg.addColorStop(1, "rgba(212,232,255,0)");
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }),
    sunHaloWarm: makeSprite(160, 160, (g, w, h) => {
      const rg = g.createRadialGradient(80, 80, 6, 80, 80, 78);
      rg.addColorStop(0, "rgba(255,252,240,0.96)");
      rg.addColorStop(0.20, "rgba(255,224,182,0.64)");
      rg.addColorStop(0.50, "rgba(255,192,150,0.24)");
      rg.addColorStop(1, "rgba(255,180,140,0)");
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }),
    moonHalo: makeSprite(128, 128, (g, w, h) => {
      const rg = g.createRadialGradient(64, 64, 8, 64, 64, 62);
      rg.addColorStop(0, "rgba(226,238,255,0.48)");
      rg.addColorStop(0.42, "rgba(165,198,238,0.16)");
      rg.addColorStop(1, "rgba(148,176,214,0)");
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }),
    fogPuff: makeSprite(160, 80, (g) => {
      g.save(); g.translate(80, 40); g.scale(1, 0.5);
      const rg = g.createRadialGradient(0, 0, 4, 0, 0, 78);
      rg.addColorStop(0, "rgba(232,242,252,0.52)");
      rg.addColorStop(0.52, "rgba(226,238,248,0.24)");
      rg.addColorStop(1, "rgba(226,238,248,0)");
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 78, 0, Math.PI * 2); g.fill();
      g.restore();
    }),
    fogPuffLight: makeSprite(160, 80, (g) => {
      g.save(); g.translate(80, 40); g.scale(1, 0.5);
      const rg = g.createRadialGradient(0, 0, 4, 0, 0, 78);
      rg.addColorStop(0, "rgba(148,163,184,0.34)");
      rg.addColorStop(0.55, "rgba(148,163,184,0.14)");
      rg.addColorStop(1, "rgba(148,163,184,0)");
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 78, 0, Math.PI * 2); g.fill();
      g.restore();
    }),
    dustBand: makeSprite(160, 80, (g) => {
      g.save(); g.translate(80, 40); g.scale(1, 0.5);
      const rg = g.createRadialGradient(0, 0, 4, 0, 0, 78);
      rg.addColorStop(0, "rgba(232,182,112,0.44)");
      rg.addColorStop(0.55, "rgba(205,152,82,0.18)");
      rg.addColorStop(1, "rgba(205,152,82,0)");
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 78, 0, Math.PI * 2); g.fill();
      g.restore();
    }),
    dustMote: makeSprite(16, 16, (g, w, h) => {
      const rg = g.createRadialGradient(8, 8, 1, 8, 8, 7.5);
      rg.addColorStop(0, "rgba(255,236,188,0.92)");
      rg.addColorStop(0.55, "rgba(234,186,112,0.42)");
      rg.addColorStop(1, "rgba(234,186,112,0)");
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }),
    star: makeSprite(20, 20, (g, w, h) => {
      const rg = g.createRadialGradient(10, 10, 0.6, 10, 10, 9.5);
      rg.addColorStop(0, "rgba(255,255,255,1)");
      rg.addColorStop(0.32, "rgba(224,240,255,0.52)");
      rg.addColorStop(1, "rgba(224,240,255,0)");
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }),
    flashGlow: makeSprite(192, 128, (g) => {
      g.save(); g.translate(96, 64); g.scale(1, 0.66);
      const rg = g.createRadialGradient(0, 0, 4, 0, 0, 94);
      rg.addColorStop(0, "rgba(226,240,255,0.72)");
      rg.addColorStop(0.45, "rgba(147,197,253,0.28)");
      rg.addColorStop(1, "rgba(147,197,253,0)");
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 94, 0, Math.PI * 2); g.fill();
      g.restore();
    })
  };

  // === Zero-GC Pre-Allocated Fixed-Size Particle Pools ===
  const MAX_DROPS = 110, MAX_SPLASH = 48, MAX_HAIL = 64, MAX_HGLINT = 28;
  const MAX_FLAKES = 90, MAX_STARS = 76, MAX_DUST = 64, MAX_FOG = 7, MAX_MOTES = 20, MAX_CLOUDS = 5;
  const DROP_POOL = Array.from({ length: MAX_DROPS }, () => ({ plane:0, x:0, y:0, vx:0, vy:0, len:16, w:1, alpha:0.25 }));
  const SPLASH_POOL = Array.from({ length: MAX_SPLASH }, () => ({ active:false, x:0, y:0, vx:0, vy:0, life:0, maxLife:0.28, r:1.4 }));
  const HAIL_POOL = Array.from({ length: MAX_HAIL }, () => ({ x:0, y:0, vx:0, vy:0, r:2.8, bounced:false, alpha:0.85 }));
  const HGLINT_POOL = Array.from({ length: MAX_HGLINT }, () => ({ active:false, x:0, y:0, vx1:0, vx2:0, life:0, maxLife:0.18 }));
  const FLAKE_POOL = Array.from({ length: MAX_FLAKES }, () => ({ x:0, y:0, layer:0, r:2.5, vy:28, sway:14, phase:0, alpha:0.6 }));
  const STAR_POOL = Array.from({ length: MAX_STARS }, () => ({ x:0, y:0, layer:0, r:1, phase:0, spd:1, base:0.6 }));
  const DUST_POOL = Array.from({ length: MAX_DUST }, () => ({ x:0, y:0, vx:80, vy:0, r:2, alpha:0.3 }));
  const FOG_POOL = Array.from({ length: MAX_FOG }, () => ({ x:0, y:0, rx:220, ry:68, vx:14, alpha:0.22, kind:0 }));
  const MOTE_POOL = Array.from({ length: MAX_MOTES }, () => ({ x:0, y:0, vx:8, vy:-5, r:2.2, phase:0, alpha:0.28 }));
  const CLOUD_POOL = Array.from({ length: MAX_CLOUDS }, () => ({ x:0, y:0, rx:180, ry:52, vx:7, alpha:0.18 }));
  let activeDrops = 0, activeHail = 0, activeFlakes = 0, activeStars = 0, activeDust = 0, activeFog = 0, activeMotes = 0, activeClouds = 0;
  let splashCursor = 0, glintCursor = 0;

  function cloneP(p) { return { cloud:p.cloud, fog:p.fog, sun:p.sun, night:p.night, dust:p.dust, desat:p.desat, darken:p.darken, spd:p.spd }; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smooth01(t) { const x = clamp01(t); return x * x * (3 - 2 * x); }
  function lerpRGB(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function rgbCss(c, a = 1) {
    const r = Math.round(clamp01(c[0]) * 255), g = Math.round(clamp01(c[1]) * 255), b = Math.round(clamp01(c[2]) * 255);
    return a >= 0.999 ? ("rgb(" + r + "," + g + "," + b + ")") : ("rgba(" + r + "," + g + "," + b + "," + a.toFixed(3) + ")");
  }
  function rgbHex(c) {
    const h = (v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, "0");
    return "#" + h(c[0]) + h(c[1]) + h(c[2]);
  }
  function detectTier() {
    if (qualityPref === "high") return 2; if (qualityPref === "medium") return 1; if (qualityPref === "low") return 0;
    if (prefersReducedMotion) return 0;
    const c = navigator.hardwareConcurrency || 4, m = navigator.deviceMemory || 4;
    if (c <= 2 || m <= 2) return 0; if (IS_BALE_HOST || c <= 4 || m <= 4) return 1; return 2;
  }
  function measureCardEdge() {
    const card = document.getElementById("hourly-card");
    if (!card) { cardTopDocY = -1; cardHitY = -1; return; }
    const r = card.getBoundingClientRect();
    cardTopDocY = r.top + (window.scrollY || 0);
    cardLeft = Math.max(8, r.left + 10);
    cardRight = Math.min(W - 8, r.right - 10);
    cardHitY = r.top;
  }
  function updateCardHitFromScroll(y) {
    if (cardTopDocY > 0) cardHitY = cardTopDocY - y;
  }

  /* Continuous realistic solar sky stops — smooth atmospheric transitions, no harsh yellow flashes */
  function computeSolarSky(hRaw) {
    const h = ((hRaw % 24) + 24) % 24;
    const sr = srHour, ss = ssHour, mid = (sr + ss) * 0.5;
    const stops = [
      { t: 0.0, top:[0.020,0.036,0.098], mid:[0.048,0.090,0.200], bot:[0.102,0.168,0.312], warm:0.0, night:1.0 },
      { t: Math.max(0.5, sr - 1.5), top:[0.026,0.048,0.125], mid:[0.068,0.115,0.250], bot:[0.165,0.210,0.360], warm:0.05, night:0.94 },
      { t: Math.max(1.0, sr - 0.7), top:[0.058,0.105,0.255], mid:[0.165,0.215,0.405], bot:[0.435,0.365,0.490], warm:0.32, night:0.60 },
      { t: sr + 0.08, top:[0.118,0.238,0.468], mid:[0.355,0.408,0.585], bot:[0.770,0.570,0.535], warm:0.78, night:0.18 },
      { t: sr + 1.15, top:[0.112,0.368,0.692], mid:[0.268,0.562,0.848], bot:[0.585,0.788,0.942], warm:0.14, night:0.0 },
      { t: Math.min(mid, sr + 3.0), top:[0.095,0.365,0.715], mid:[0.228,0.558,0.872], bot:[0.515,0.768,0.952], warm:0.02, night:0.0 },
      { t: Math.max(mid, ss - 2.3), top:[0.102,0.355,0.690], mid:[0.245,0.542,0.848], bot:[0.555,0.765,0.928], warm:0.04, night:0.0 },
      { t: ss - 1.1, top:[0.104,0.275,0.545], mid:[0.268,0.440,0.695], bot:[0.648,0.690,0.802], warm:0.28, night:0.0 },
      { t: ss - 0.18, top:[0.112,0.212,0.435], mid:[0.382,0.345,0.495], bot:[0.790,0.528,0.422], warm:0.86, night:0.14 },
      { t: ss + 0.58, top:[0.058,0.098,0.242], mid:[0.168,0.182,0.358], bot:[0.435,0.305,0.438], warm:0.38, night:0.62 },
      { t: Math.min(23.5, ss + 1.45), top:[0.028,0.050,0.132], mid:[0.068,0.114,0.245], bot:[0.155,0.205,0.348], warm:0.06, night:0.94 },
      { t: 24.0, top:[0.020,0.036,0.098], mid:[0.048,0.090,0.200], bot:[0.102,0.168,0.312], warm:0.0, night:1.0 }
    ];
    let a = stops[0], b = stops[stops.length - 1];
    for (let i = 0; i < stops.length - 1; i++) {
      if (h >= stops[i].t && h <= stops[i + 1].t) { a = stops[i]; b = stops[i + 1]; break; }
    }
    const span = Math.max(0.001, b.t - a.t);
    const k = smooth01((h - a.t) / span);
    let top = lerpRGB(a.top, b.top, k);
    let midC = lerpRGB(a.mid, b.mid, k);
    let bot = lerpRGB(a.bot, b.bot, k);
    const warm = lerp(a.warm, b.warm, k);
    const night = lerp(a.night, b.night, k);

    // Modulate gracefully by weather conditions (overcast / rain / storm / dust)
    if (curP.desat > 0.01) {
      const df = clamp01(curP.desat * (1 - night * 0.42));
      const darkScale = 1 - curP.darken * (1 - night * 0.52);
      top = lerpRGB(top, OVERCAST_TINT.top.map((v) => v * darkScale), df);
      midC = lerpRGB(midC, OVERCAST_TINT.mid.map((v) => v * darkScale), df);
      bot = lerpRGB(bot, OVERCAST_TINT.bot.map((v) => v * darkScale), df);
    }
    if (curP.dust > 0.01) {
      const uf = clamp01(curP.dust * (1 - night * 0.55));
      top = lerpRGB(top, DUST_TINT.top, uf * 0.72);
      midC = lerpRGB(midC, DUST_TINT.mid, uf * 0.78);
      bot = lerpRGB(bot, DUST_TINT.bot, uf * 0.85);
    }
    return { top, mid: midC, bot, warm, night };
  }

  function getPhaseInfo(hRaw = solarHour) {
    const h = ((hRaw % 24) + 24) % 24;
    const sr = srHour, ss = ssHour;
    if (h >= 23 || h < 1.5) return { label: T("phMidnight"), dot: "#818cf8" };
    if (h >= sr - 1.15 && h < sr + 0.5) return { label: T("phDawn"), dot: "#f0ab93" };
    if (h >= sr + 0.5 && h < 11.2) return { label: T("phMorning"), dot: "#7dd3fc" };
    if (h >= 11.2 && h < 14.2) return { label: T("phNoon"), dot: "#38bdf8" };
    if (h >= 14.2 && h < ss - 1.0) return { label: T("phAfternoon"), dot: "#93c5fd" };
    if (h >= ss - 1.0 && h < ss + 0.25) return { label: T("phGolden"), dot: "#fb923c" };
    if (h >= ss + 0.25 && h < ss + 1.25) return { label: T("phDusk"), dot: "#a78bfa" };
    return { label: T("phNight"), dot: "#93c5fd" };
  }

  function initWebGL() {
    try {
      gl = glCanvas.getContext("webgl", { alpha:false, antialias:false, depth:false, stencil:false, powerPreference:"low-power" });
      if (!gl) return;
      const vsSrc = "attribute vec2 a_pos;varying vec2 v_uv;void main(){v_uv=a_pos*0.5+0.5;gl_Position=vec4(a_pos,0.0,1.0);}";
      const fsSrc = [
        "precision mediump float;varying vec2 v_uv;uniform float u_t;uniform vec2 u_res;uniform vec3 u_top,u_mid,u_bot;",
        "uniform float u_cloud,u_fog,u_sun,u_night,u_dust,u_spd,u_flash,u_flashX,u_warm;uniform vec2 u_sunPos;",
        "float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}",
        "float noise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);}",
        "float fbm(vec2 p){float v=0.0;float a=0.52;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.04+vec2(15.3,29.1);a*=0.49;}return v;}",
        "void main(){",
        "  vec2 uv=v_uv;float asp=u_res.x/max(u_res.y,1.0);vec2 p=vec2((uv.x-0.5)*asp,uv.y);",
        "  vec3 col=mix(u_bot,u_mid,smoothstep(0.0,0.52,uv.y));",
        "  col=mix(col,u_top,smoothstep(0.42,1.0,uv.y));",
        "  vec2 sp=vec2((u_sunPos.x-0.5)*asp,u_sunPos.y);",
        "  float sd=length(p-sp);",
        "  float horizonBand=smoothstep(0.72,0.06,uv.y);",
        "  if(u_sun>0.01){",
        "    vec3 mieCol=mix(vec3(0.92,0.96,1.0),vec3(0.98,0.72,0.56),u_warm);",
        "    float scatter=exp(-sd*2.4)*0.34+exp(-sd*0.85)*horizonBand*0.18;",
        "    col+=mieCol*scatter*u_sun*(1.0-u_cloud*0.62);",
        "  }",
        "  if(u_warm>0.02){",
        "    float glowH=exp(-abs(uv.y-0.38)*3.8)*smoothstep(1.3,0.0,abs(uv.x-u_sunPos.x));",
        "    col+=vec3(0.86,0.48,0.38)*glowH*u_warm*(0.24-0.10*u_cloud);",
        "  }",
        "  float t=u_t*u_spd;",
        "  vec2 cUv=vec2(p.x*1.12-t*0.14,p.y*2.05);",
        "  float c1=fbm(cUv);",
        "  float c2=fbm(cUv*1.72+vec2(t*0.09,-t*0.03));",
        "  float cMix=c1*0.62+c2*0.38;",
        "  float edge=mix(0.50,0.22,u_cloud);",
        "  float cMask=smoothstep(edge,edge+0.36,cMix)*smoothstep(0.16,0.68,uv.y)*smoothstep(1.04,0.78,uv.y);",
        "  float rim=clamp((fbm(cUv+vec2(0.08,0.12))-c1)*2.6+0.56,0.0,1.0);",
        "  vec3 dayHi=mix(vec3(0.96,0.98,1.0),vec3(0.96,0.79,0.69),u_warm*0.82);",
        "  dayHi=mix(dayHi,vec3(0.68,0.73,0.80),smoothstep(0.6,1.0,u_cloud));",
        "  vec3 dayLo=mix(vec3(0.55,0.66,0.80),vec3(0.28,0.34,0.43),smoothstep(0.45,1.0,u_cloud));",
        "  vec3 nightHi=vec3(0.32,0.42,0.58);vec3 nightLo=vec3(0.08,0.13,0.22);",
        "  vec3 cloudCol=mix(mix(dayLo,dayHi,rim),mix(nightLo,nightHi,rim),u_night);",
        "  cloudCol=mix(cloudCol,vec3(0.76,0.60,0.43),u_dust*0.72);",
        "  col=mix(col,cloudCol,cMask*u_cloud*mix(0.58,0.70,u_night));",
        "  if(u_fog>0.04){",
        "    float fg=fbm(vec2(p.x*1.05+u_t*0.025,uv.y*1.65));",
        "    vec3 fogCol=mix(mix(vec3(0.72,0.78,0.85),vec3(0.18,0.25,0.36),u_night),vec3(0.74,0.58,0.40),u_dust);",
        "    col=mix(col,fogCol,(0.14+fg*0.44)*smoothstep(0.84,0.04,uv.y)*u_fog);",
        "  }",
        "  if(u_flash>0.01){",
        "    vec2 lp=vec2((u_flashX-0.5)*asp,0.82);",
        "    col+=vec3(0.82,0.91,1.0)*exp(-length(p-lp)*2.1)*(0.52+0.48*cMask)*u_flash*0.80;",
        "  }",
        "  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);",
        "}"
      ].join("\\n");
      const comp = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null; };
      const vs = comp(gl.VERTEX_SHADER, vsSrc), fs = comp(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return;
      glProg = gl.createProgram(); gl.attachShader(glProg, vs); gl.attachShader(glProg, fs); gl.linkProgram(glProg);
      if (!gl.getProgramParameter(glProg, gl.LINK_STATUS)) return;
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(glProg, "a_pos"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      glUni = {
        t:gl.getUniformLocation(glProg,"u_t"), res:gl.getUniformLocation(glProg,"u_res"),
        top:gl.getUniformLocation(glProg,"u_top"), mid:gl.getUniformLocation(glProg,"u_mid"), bot:gl.getUniformLocation(glProg,"u_bot"),
        cloud:gl.getUniformLocation(glProg,"u_cloud"), fog:gl.getUniformLocation(glProg,"u_fog"),
        sun:gl.getUniformLocation(glProg,"u_sun"), night:gl.getUniformLocation(glProg,"u_night"),
        dust:gl.getUniformLocation(glProg,"u_dust"), spd:gl.getUniformLocation(glProg,"u_spd"),
        flash:gl.getUniformLocation(glProg,"u_flash"), flashX:gl.getUniformLocation(glProg,"u_flashX"),
        warm:gl.getUniformLocation(glProg,"u_warm"), sunPos:gl.getUniformLocation(glProg,"u_sunPos")
      };
      glReady = true;
    } catch { glReady = false; }
  }

  function applyTierClasses() {
    glCanvas.style.display = (glReady && TIER_CFG[tier].useGl && displayMode === "sky") ? "block" : "none";
    document.body.classList.toggle("gfx-low", tier === 0);
    document.body.classList.toggle("gfx-mid", tier === 1);
    lastCssBg = "";
  }

  function buildMountainProfiles() {
    const step = Math.max(10, Math.round(W / 44));
    const specs = [
      { yOff: -56, amp: 44, freq: 0.0058, phase: 0.7, rough: 0.32, haze: 0.74, dark: 0.14 },
      { yOff: -32, amp: 38, freq: 0.0086, phase: 2.3, rough: 0.42, haze: 0.50, dark: 0.28 },
      { yOff: -8,  amp: 30, freq: 0.0118, phase: 4.1, rough: 0.52, haze: 0.26, dark: 0.46 },
      { yOff: 22,  amp: 20, freq: 0.0155, phase: 5.8, rough: 0.46, haze: 0.10, dark: 0.64 }
    ];
    mtnCache = {
      W, H,
      layers: specs.map((L) => {
        const pts = [];
        for (let x = 0; x <= W + step; x += step) {
          const ridge = Math.sin(x * L.freq + L.phase) * L.amp
                      + Math.sin(x * L.freq * 2.15 + L.phase * 1.4) * (L.amp * L.rough)
                      + Math.cos(x * L.freq * 0.48 - L.phase * 0.6) * (L.amp * 0.38)
                      + Math.sin(x * L.freq * 4.3 + L.phase * 2.1) * (L.amp * 0.14);
          pts.push([x, L.yOff - Math.abs(ridge) * 0.55 - ridge * 0.30]);
        }
        return { pts, amp: L.amp, haze: L.haze, dark: L.dark };
      })
    };
    mtnCacheSig = "";
  }

  function ensureFlakeSprite() {
    if (flakeCache) return flakeCache;
    try {
      const cv = document.createElement("canvas");
      cv.width = 24; cv.height = 24;
      const g = cv.getContext("2d");
      if (!g || typeof g.createRadialGradient !== "function") return null;
      const rg = g.createRadialGradient(12, 12, 1, 12, 12, 11);
      rg.addColorStop(0, "rgba(255,255,255,0.96)");
      rg.addColorStop(0.45, "rgba(241,248,255,0.68)");
      rg.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = rg;
      g.beginPath(); g.arc(12, 12, 11, 0, Math.PI * 2); g.fill();
      flakeCache = cv;
    } catch { flakeCache = null; }
    return flakeCache;
  }

  function getMoonSprite(mR) {
    const synodic = 29.53058867;
    const age = (((Date.now() - Date.UTC(2000, 0, 6, 18, 14, 0)) / 86400000) % synodic + synodic) % synodic;
    const phase = age / synodic;
    const bucket = Math.round(phase * 48);
    const sz = Math.max(24, Math.ceil((mR + 2) * 2 * dpr));
    const key = bucket + ":" + sz;
    if (moonCache.key === key && moonCache.cv) return moonCache.cv;
    try {
      const cv = document.createElement("canvas");
      cv.width = sz; cv.height = sz;
      const g = cv.getContext("2d");
      if (!g || typeof g.clip !== "function") return null;
      const c = sz * 0.5, r = mR * dpr;
      g.save();
      g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.clip();
      // Faint earthshine dark lunar hemisphere (real sphere, NEVER punches black hole into glow!)
      const darkG = g.createRadialGradient(c - r * 0.25, c - r * 0.25, r * 0.1, c, c, r * 1.1);
      darkG.addColorStop(0, "rgba(116,136,168,0.34)");
      darkG.addColorStop(1, "rgba(28,38,58,0.52)");
      g.fillStyle = darkG;
      g.fillRect(0, 0, sz, sz);
      // Accurate lit hemisphere based on synodic phase
      const ang = phase * Math.PI * 2;
      const illum = (1 - Math.cos(ang)) * 0.5;
      if (illum > 0.02) {
        const litRight = phase <= 0.5;
        const termRx = Math.abs(Math.cos(ang)) * r;
        const litG = g.createRadialGradient(c + (litRight ? r * 0.22 : -r * 0.22), c - r * 0.2, r * 0.08, c, c, r * 1.1);
        litG.addColorStop(0, "#ffffff");
        litG.addColorStop(0.65, "#e6edf6");
        litG.addColorStop(1, "#b8c6d8");
        g.fillStyle = litG;
        g.beginPath();
        g.moveTo(c, c - r);
        g.arc(c, c, r, -Math.PI * 0.5, Math.PI * 0.5, !litRight);
        g.ellipse(c, c, Math.max(0.2, termRx), r, 0, Math.PI * 0.5, -Math.PI * 0.5, illum > 0.5 ? !litRight : litRight);
        g.closePath();
        g.fill();
        // Delicate lunar maria mottling
        g.fillStyle = "rgba(100,116,139,0.16)";
        g.beginPath(); g.arc(c - r * 0.28, c - r * 0.18, r * 0.19, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(c + r * 0.22, c + r * 0.12, r * 0.24, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(c - r * 0.08, c + r * 0.34, r * 0.16, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      moonCache = { key, cv };
      return cv;
    } catch { return null; }
  }

  function getCachedMountainCanvas(sky, isLight, isDark) {
    const sig = W + "|" + H + "|" + (isLight ? "L" : isDark ? "D" : "S") + "|" + Math.round(sky.bot[0] * 18) + "," + Math.round(sky.bot[1] * 18) + "," + Math.round(sky.bot[2] * 18) + "|" + Math.round(curP.fog * 6);
    if (mtnLayerCanvas && mtnCacheSig === sig) return mtnLayerCanvas;
    if (!mtnCache || mtnCache.W !== W || mtnCache.H !== H) buildMountainProfiles();
    try {
      if (!mtnLayerCanvas) mtnLayerCanvas = document.createElement("canvas");
      mtnLayerCanvas.width = Math.max(1, Math.floor(W * dpr));
      mtnLayerCanvas.height = Math.max(1, Math.floor(H * dpr));
      const g = mtnLayerCanvas.getContext("2d");
      if (!g) return null;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const baseY = H * 0.54;
      const hazeBase = isLight ? [0.85,0.84,0.86] : isDark ? [0.16,0.13,0.14] : sky.bot;
      const ridgeDark = isLight ? [0.34,0.35,0.38] : isDark ? [0.09,0.07,0.08] : lerpRGB([0.04,0.09,0.18], sky.top, 0.28);
      mtnCache.layers.forEach((L, idx) => {
        const colTop = lerpRGB(ridgeDark, hazeBase, L.haze);
        const colBot = lerpRGB(ridgeDark, hazeBase, Math.max(0.04, L.haze * 0.32));
        const aTop = isLight ? (0.18 + idx * 0.08) : (0.28 + idx * 0.15);
        const aBot = isLight ? 0.04 : (0.14 + idx * 0.08);
        g.beginPath();
        g.moveTo(0, H);
        for (let i = 0; i < L.pts.length; i++) g.lineTo(L.pts[i][0], baseY + L.pts[i][1]);
        g.lineTo(W, H);
        g.closePath();
        const grad = g.createLinearGradient(0, baseY - 90, 0, baseY + 185);
        grad.addColorStop(0, rgbCss(colTop, aTop));
        grad.addColorStop(0.68, rgbCss(colBot, aBot));
        grad.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = grad;
        g.fill();
      });
      mtnCacheSig = sig;
      return mtnLayerCanvas;
    } catch { return null; }
  }

  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    const cfg = TIER_CFG[tier];
    const maxW = W < 768 ? 720 : 960;
    const rawDpr = Math.min(window.devicePixelRatio || 1, Math.min(dynDprCap, cfg.dprMax));
    const resScale = Math.min(1, maxW / Math.max(1, W * rawDpr));
    dpr = rawDpr * resScale;
    fxCanvas.width = Math.max(1, Math.floor(W * dpr)); fxCanvas.height = Math.max(1, Math.floor(H * dpr)); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    midCanvas.width = Math.max(1, Math.floor(W * dpr)); midCanvas.height = Math.max(1, Math.floor(H * dpr)); mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (glReady && cfg.useGl) {
      const glW = Math.min(maxW, Math.max(64, Math.floor(W * cfg.glScale)));
      const glH = Math.max(64, Math.floor(glW * (H / Math.max(1, W))));
      glCanvas.width = glW; glCanvas.height = glH; gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    }
    buildMountainProfiles();
    moonCache.key = "";
    measureCardEdge();
  }

  function computeOrbCoords(isScrub, hNorm, isDayArc) {
    const daySpan = Math.max(1, ssHour - srHour);
    const nightSpan = Math.max(1, 24 - daySpan);
    const arcProg = isDayArc ? (hNorm - srHour) / daySpan : (((hNorm - ssHour) % 24) + 24) % 24 / nightSpan;
    const p = clamp01(arcProg);
    if (!isScrub && W < 960) {
      return {
        cx: lang === "en" ? W * (0.88 - p * 0.10) : W * (0.12 + p * 0.10),
        cy: Math.max(88, H * 0.13) + (1 - Math.sin(p * Math.PI)) * 26 - scrollParallax * 0.16,
        p
      };
    }
    return {
      cx: W * (0.12 + p * 0.76),
      cy: Math.max(isScrub ? 86 : 64, H * (isScrub ? 0.28 : 0.22) - Math.sin(p * Math.PI) * (H * 0.13)) - (isScrub ? 0 : scrollParallax * 0.12),
      p
    };
  }

  function resetDropSlot(d, randomY, mode) {
    const plane = Math.random() < 0.56 ? 0 : 1;
    const heavy = mode === "heavy-rain" || mode === "storm";
    const baseSpd = mode === "drizzle" ? rand(320, 440) : heavy ? rand(780, 1040) : rand(560, 760);
    const scale = plane === 0 ? 0.62 : 1.14;
    const windRatio = Math.min(0.36, Math.max(0.05, 0.05 + windKmh * 0.0058)) * rand(0.88, 1.14);
    d.plane = plane;
    d.x = rand(-W * 0.12, W * 1.22);
    d.y = randomY ? rand(-H * 0.15, H) : rand(-H * 0.20, -14);
    d.vy = baseSpd * scale;
    d.vx = -baseSpd * scale * windRatio;
    d.len = (heavy ? 26 : mode === "drizzle" ? 13 : 19) * scale;
    d.w = plane === 0 ? 0.75 : 1.32;
    d.alpha = plane === 0 ? rand(0.14, 0.24) : rand(0.30, 0.46);
  }
  function spawnCardSplash(x, y) {
    const cnt = 2 + (Math.random() < 0.45 ? 1 : 0);
    for (let k = 0; k < cnt; k++) {
      const sp = SPLASH_POOL[splashCursor];
      splashCursor = (splashCursor + 1) % MAX_SPLASH;
      sp.active = true;
      sp.x = x + rand(-4, 4);
      sp.y = y - 1;
      sp.vx = rand(-44, 44);
      sp.vy = -rand(52, 118);
      sp.maxLife = rand(0.20, 0.32);
      sp.life = sp.maxLife;
      sp.r = rand(1.1, 1.8);
    }
  }
  function resetHailSlot(h, randomY) {
    h.x = rand(-W * 0.05, W * 1.15);
    h.y = randomY ? rand(-H * 0.2, H) : rand(-70, -10);
    h.vx = -rand(110, 195) - windKmh * 2.1;
    h.vy = rand(760, 1020);
    h.r = rand(2.2, 3.8);
    h.bounced = false;
    h.alpha = rand(0.72, 0.96);
  }
  function spawnHailGlint(x, y) {
    const glt = HGLINT_POOL[glintCursor];
    glintCursor = (glintCursor + 1) % MAX_HGLINT;
    glt.active = true;
    glt.x = x; glt.y = y;
    glt.vx1 = rand(-44, -14); glt.vx2 = rand(14, 44);
    glt.maxLife = 0.18; glt.life = 0.18;
  }
  function triggerLightning() {
    flashX = rand(0.20, 0.80);
    flashAge = 0;
    flashVal = 0.92;
    if (prefersReducedMotion) { boltCount = 0; return; }
    const segs = 7 + Math.floor(Math.random() * 4);
    boltCount = segs;
    let bx = flashX * W, by = rand(4, H * 0.06);
    const stepY = (H * rand(0.24, 0.42)) / segs;
    for (let i = 0; i < segs; i++) {
      BOLT_X[i] = bx; BOLT_Y[i] = by;
      bx += rand(-24, 24);
      by += stepY * rand(0.78, 1.22);
    }
  }
  function spawnMeteor() {
    const fromLeft = Math.random() < 0.55;
    const ang = fromLeft ? rand(0.36, 0.56) : Math.PI - rand(0.36, 0.56);
    meteor.active = true;
    meteor.x = fromLeft ? rand(W * 0.08, W * 0.52) : rand(W * 0.48, W * 0.92);
    meteor.y = rand(H * 0.05, H * 0.22);
    meteor.vx = Math.cos(ang); meteor.vy = Math.sin(ang);
    meteor.dist = rand(W * 0.28, W * 0.48);
    meteor.len = rand(70, 120);
    meteor.maxLife = rand(0.68, 0.95);
    meteor.life = meteor.maxLife;
  }

  function initParticles(ns) {
    const changed = scene !== ns;
    scene = ns; targetP = SCENE_PARAMS[ns] || SCENE_PARAMS["clear-day"];
    const d = TIER_CFG[tier].density * dynDensityScale;
    if (changed) fxFade = 0.08;

    activeDrops = 0; activeHail = 0; activeFlakes = 0; activeStars = 0;
    activeDust = 0; activeFog = 0; activeMotes = 0; activeClouds = 0;
    for (let i = 0; i < MAX_SPLASH; i++) SPLASH_POOL[i].active = false;
    for (let i = 0; i < MAX_HGLINT; i++) HGLINT_POOL[i].active = false;
    meteor.active = false; flashVal = 0; flashAge = -1; boltCount = 0;
    nextFlashAt = scene === "storm" ? rand(1.6, 3.6) : rand(5.5, 10.5);
    nextMeteorAt = rand(10.0, 18.0);

    if (["drizzle","rain","heavy-rain","storm","sleet"].includes(scene)) {
      const base = scene === "heavy-rain" ? 96 : scene === "storm" ? 90 : scene === "drizzle" ? 44 : 66;
      activeDrops = Math.min(MAX_DROPS, Math.max(18, Math.round(base * d)));
      const rm = scene === "sleet" ? "rain" : scene;
      for (let i = 0; i < activeDrops; i++) resetDropSlot(DROP_POOL[i], true, rm);
    }
    if (scene === "hail") {
      activeHail = Math.min(MAX_HAIL, Math.max(18, Math.round(54 * d)));
      for (let i = 0; i < activeHail; i++) resetHailSlot(HAIL_POOL[i], true);
    }
    if (scene === "snow" || scene === "sleet") {
      activeFlakes = Math.min(MAX_FLAKES, Math.max(22, Math.round(78 * d)));
      for (let i = 0; i < activeFlakes; i++) {
        const f = FLAKE_POOL[i];
        const layer = i < Math.round(activeFlakes * 0.34) ? 0 : 1;
        f.layer = layer;
        f.x = rand(0, W); f.y = rand(0, H);
        f.r = layer === 0 ? rand(4.2, 6.8) : rand(1.8, 3.2);
        f.vy = layer === 0 ? rand(18, 32) : rand(36, 58);
        f.sway = layer === 0 ? rand(18, 32) : rand(10, 20);
        f.phase = rand(0, 6.28);
        f.alpha = layer === 0 ? rand(0.32, 0.50) : rand(0.58, 0.86);
      }
    }
    if (scene === "clear-night" || scene === "partly-night") {
      activeStars = Math.min(MAX_STARS, Math.max(24, Math.round(68 * d)));
      for (let i = 0; i < activeStars; i++) {
        const s = STAR_POOL[i];
        s.layer = i < Math.round(activeStars * 0.35) ? 1 : 0;
        s.x = rand(4, W - 4); s.y = rand(4, H * 0.52);
        s.r = s.layer === 1 ? rand(1.4, 2.3) : rand(0.7, 1.3);
        s.phase = rand(0, 6.28); s.spd = rand(0.6, 1.8);
        s.base = s.layer === 1 ? rand(0.58, 0.94) : rand(0.28, 0.65);
      }
    }
    if (scene === "dust" || scene === "windstorm") {
      activeDust = Math.min(MAX_DUST, Math.max(20, Math.round((scene === "dust" ? 56 : 40) * d)));
      for (let i = 0; i < activeDust; i++) {
        const g = DUST_POOL[i];
        g.x = rand(0, W); g.y = rand(0, H);
        g.vx = scene === "windstorm" ? rand(210, 380) : rand(58, 138);
        g.vy = rand(-10, 14);
        g.r = rand(1.6, 3.4);
        g.alpha = rand(0.24, 0.52);
      }
      activeFog = Math.min(MAX_FOG, Math.max(3, Math.round(5 * d)));
      for (let i = 0; i < activeFog; i++) {
        const fl = FOG_POOL[i];
        fl.x = rand(-W * 0.2, W * 0.9); fl.y = rand(H * 0.16, H * 0.84);
        fl.rx = rand(W * 0.42, W * 0.72); fl.ry = rand(H * 0.10, H * 0.20);
        fl.vx = rand(22, 46); fl.alpha = rand(0.28, 0.46); fl.kind = 1;
      }
    }
    if (scene === "fog") {
      activeFog = Math.min(MAX_FOG, Math.max(4, Math.round(6 * d)));
      for (let i = 0; i < activeFog; i++) {
        const fl = FOG_POOL[i];
        fl.x = rand(-W * 0.25, W * 0.9); fl.y = rand(H * 0.30, H * 0.86);
        fl.rx = rand(W * 0.44, W * 0.76); fl.ry = rand(H * 0.11, H * 0.20);
        fl.vx = rand(10, 22) * (i % 2 === 0 ? 1 : -0.75);
        fl.alpha = rand(0.32, 0.54); fl.kind = 0;
      }
    }
    if (scene === "clear-day" || scene === "partly-day") {
      activeMotes = Math.min(MAX_MOTES, Math.max(8, Math.round(16 * d)));
      for (let i = 0; i < activeMotes; i++) {
        const m = MOTE_POOL[i];
        m.x = rand(0, W); m.y = rand(H * 0.04, H * 0.52);
        m.vx = rand(5, 14); m.vy = rand(-4, 4);
        m.r = rand(1.6, 3.0); m.phase = rand(0, 6.28); m.alpha = rand(0.16, 0.36);
      }
    }
    if (scene === "partly-day" || scene === "partly-night" || scene === "cloudy" || scene === "cloudy-night" || !glReady || !TIER_CFG[tier].useGl) {
      activeClouds = Math.min(MAX_CLOUDS, (scene === "clear-day" || scene === "clear-night") ? 2 : 5);
      for (let i = 0; i < activeClouds; i++) {
        const cl = CLOUD_POOL[i];
        cl.x = rand(-W * 0.15, W * 1.15); cl.y = rand(H * 0.06, H * 0.34);
        cl.rx = rand(W * 0.28, W * 0.48); cl.ry = rand(H * 0.06, H * 0.11);
        cl.vx = rand(6, 14); cl.alpha = rand(0.18, 0.34);
      }
    }
  }

  function drawSkyAndMountains(sky, orb) {
    mctx.clearRect(0, 0, W, H);
    const isLight = displayMode === "light", isDark = displayMode === "dark";
    const isScrub = document.body.classList.contains("scrubbing");
    const isDayArc = !NIGHT_SCENES.has(scene) && solarHour >= srHour && solarHour < ssHour;
    const overcastDim = ["cloudy","cloudy-night","rain","heavy-rain","storm","hail","fog"].includes(scene) ? 0.24 : (scene === "partly-day" || scene === "partly-night") ? 0.82 : 1.0;

    if (!isLight && !isDark && sky.night > 0.18 && activeStars > 0) {
      const nAlpha = smooth01((sky.night - 0.18) / 0.62) * (1 - curP.cloud * 0.78);
      if (nAlpha > 0.02) {
        const starSpr = SPR.star;
        for (let i = 0; i < activeStars; i++) {
          const s = STAR_POOL[i];
          const tw = 0.40 + 0.60 * Math.sin(timeSec * s.spd + s.phase);
          const a = s.base * tw * nAlpha;
          if (starSpr && s.layer === 1) {
            const sz = s.r * 4.2;
            mctx.globalAlpha = a;
            mctx.drawImage(starSpr, s.x - sz * 0.5, s.y - sz * 0.5, sz, sz);
          } else {
            mctx.globalAlpha = 1;
            mctx.fillStyle = "rgba(235,244,255," + a.toFixed(3) + ")";
            mctx.fillRect(s.x, s.y, s.r * 1.4, s.r * 1.4);
          }
        }
        mctx.globalAlpha = 1;
        if (meteor.active) {
          const mp = 1 - meteor.life / meteor.maxLife;
          const fade = Math.sin(mp * Math.PI);
          const hx = meteor.x + meteor.vx * mp * meteor.dist;
          const hy = meteor.y + meteor.vy * mp * meteor.dist;
          const tx = hx - meteor.vx * meteor.len;
          const ty = hy - meteor.vy * meteor.len;
          mctx.strokeStyle = "rgba(224,242,254," + (fade * nAlpha * 0.78).toFixed(3) + ")";
          mctx.lineWidth = 1.8; mctx.lineCap = "round";
          mctx.beginPath(); mctx.moveTo(tx, ty); mctx.lineTo(hx, hy); mctx.stroke();
          if (starSpr) {
            mctx.globalAlpha = fade * nAlpha;
            mctx.drawImage(starSpr, hx - 6, hy - 6, 12, 12);
            mctx.globalAlpha = 1;
          }
        }
      }
    }

    if (displayMode === "sky" && activeClouds > 0 && curP.cloud > 0.14 && SPR.fogPuff) {
      const spr = SPR.fogPuff;
      for (let i = 0; i < activeClouds; i++) {
        const cl = CLOUD_POOL[i];
        mctx.globalAlpha = clamp01(cl.alpha * curP.cloud * (sky.night > 0.5 ? 0.55 : 0.95));
        mctx.drawImage(spr, cl.x - cl.rx, cl.y - cl.ry, cl.rx * 2, cl.ry * 2);
      }
      mctx.globalAlpha = 1;
    }

    const scrollFade = isScrub ? 1 : Math.max(0, 1 - scrollParallax / 95);
    if (scrollFade > 0.02 && overcastDim > 0.22) {
      const { cx, cy } = orb;
      const alpha = (isLight ? 0.52 : 0.95) * overcastDim * scrollFade;
      if (isDayArc) {
        const sR = (!isScrub && W < 960) ? 15 : 18;
        const haloSpr = sky.warm > 0.22 ? SPR.sunHaloWarm : SPR.sunHalo;
        if (haloSpr) {
          const haloSz = sR * 11.2;
          mctx.globalAlpha = clamp01(alpha);
          mctx.drawImage(haloSpr, cx - haloSz * 0.5, cy - haloSz * 0.5, haloSz, haloSz);
          mctx.globalAlpha = 1;
        }
        if (!isLight && overcastDim > 0.55 && !prefersReducedMotion) {
          mctx.save();
          mctx.translate(cx, cy);
          mctx.rotate(timeSec * 0.035);
          mctx.fillStyle = "rgba(255,250,234," + (alpha * 0.075).toFixed(3) + ")";
          const rayLen = sR * 6.4;
          for (let r = 0; r < 6; r++) {
            mctx.rotate(Math.PI / 3);
            mctx.beginPath();
            mctx.moveTo(0, 0); mctx.lineTo(-sR * 0.55, rayLen); mctx.lineTo(sR * 0.55, rayLen);
            mctx.closePath(); mctx.fill();
          }
          mctx.restore();
        }
        mctx.fillStyle = "rgba(255,254,248," + Math.min(1, alpha).toFixed(3) + ")";
        mctx.beginPath(); mctx.arc(cx, cy, sR, 0, Math.PI * 2); mctx.fill();
      } else {
        const mR = (!isScrub && W < 960) ? 13 : 16;
        if (SPR.moonHalo) {
          const gSz = mR * 6.8;
          mctx.globalAlpha = clamp01(alpha);
          mctx.drawImage(SPR.moonHalo, cx - gSz * 0.5, cy - gSz * 0.5, gSz, gSz);
          mctx.globalAlpha = 1;
        }
        const spr = getMoonSprite(mR);
        if (spr) {
          mctx.globalAlpha = clamp01(alpha);
          const drawSz = (mR + 2) * 2;
          mctx.drawImage(spr, cx - drawSz * 0.5, cy - drawSz * 0.5, drawSz, drawSz);
          mctx.globalAlpha = 1;
        }
      }
    }

    const mCv = getCachedMountainCanvas(sky, isLight, isDark);
    if (mCv) mctx.drawImage(mCv, 0, -scrollParallax * 0.22, W, H);
  }

  let pauseUntil = 0, pauseTimer = 0;
  function isOverlayBlockingCanvas() {
    if (document.body.classList.contains("map-open")) return true;
    const menuEl = document.getElementById("menu-sheet");
    if (menuEl && menuEl.classList.contains("open") && !menuEl.classList.contains("preview-peek")) return true;
    const blockIds = ["city-sheet", "detailSheet", "hour-sheet", "day-sheet", "hist-modal", "privacy-modal", "admin-modal"];
    for (let i = 0; i < blockIds.length; i++) {
      const el = document.getElementById(blockIds[i]);
      if (el && el.classList.contains("open")) return true;
    }
    return false;
  }
  function shouldAnimate() {
    if (document.hidden || displayMode !== "sky" || Date.now() < pauseUntil || isOverlayBlockingCanvas()) return false;
    if (prefersReducedMotion) return false;
    return true;
  }
  function stopLoop() {
    running = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    lastTs = 0;
  }

  function renderFrame(dt) {
    timeSec += dt;
    const isScrub = document.body.classList.contains("scrubbing");
    const solarDiff = (((targetSolarHour - solarHour) % 24) + 36) % 24 - 12;
    const followSpeed = isScrub ? 14 : 8;
    solarHour = ((solarHour + solarDiff * (dt > 0 ? Math.min(1, dt * followSpeed) : 1)) % 24 + 24) % 24;
    const k = dt > 0 ? Math.min(1, dt * 4.8) : 1;
    windKmh = lerp(windKmh, targetWindKmh, dt > 0 ? Math.min(1, dt * 3.5) : 1);
    fxFade = dt > 0 ? Math.min(1, fxFade + dt * 3.2) : 1;
    curP.cloud=lerp(curP.cloud,targetP.cloud,k); curP.fog=lerp(curP.fog,targetP.fog,k);
    curP.sun=lerp(curP.sun,targetP.sun,k); curP.night=lerp(curP.night,targetP.night,k);
    curP.dust=lerp(curP.dust,targetP.dust,k); curP.desat=lerp(curP.desat,targetP.desat,k);
    curP.darken=lerp(curP.darken,targetP.darken,k); curP.spd=lerp(curP.spd,targetP.spd,k);

    if (dt > 0) {
      for (let i = 0; i < activeClouds; i++) {
        const cl = CLOUD_POOL[i];
        cl.x += cl.vx * dt;
        if (cl.x - cl.rx > W + 40) cl.x = -cl.rx - 30;
      }
      const isClearNight = (scene === "clear-night" || scene === "partly-night") && !(solarHour >= srHour && solarHour < ssHour);
      if (isClearNight) {
        if (meteor.active) {
          meteor.life -= dt;
          if (meteor.life <= 0) meteor.active = false;
        } else {
          nextMeteorAt -= dt;
          if (nextMeteorAt <= 0) { spawnMeteor(); nextMeteorAt = rand(10.0, 18.0); }
        }
      }
      if (scene === "storm") {
        nextFlashAt -= dt;
        if (nextFlashAt <= 0) { triggerLightning(); nextFlashAt = rand(5.0, 11.0); }
        if (flashAge >= 0) {
          flashAge += dt;
          if (flashAge < 0.07) flashVal = 0.92;
          else if (flashAge < 0.13) flashVal = 0.22;
          else if (flashAge < 0.21) flashVal = 0.72 * (1 - (flashAge - 0.13) / 0.08);
          else if (flashAge < 0.38) flashVal = 0.20 * (1 - (flashAge - 0.21) / 0.17);
          else { flashVal = 0; flashAge = -1; boltCount = 0; }
        }
      } else { flashVal = 0; flashAge = -1; boltCount = 0; }
    }

    const sky = computeSolarSky(solarHour);
    const isDayArc = !NIGHT_SCENES.has(scene) && solarHour >= srHour && solarHour < ssHour;
    const orb = computeOrbCoords(isScrub, solarHour, isDayArc);

    if (glReady && TIER_CFG[tier].useGl && displayMode === "sky") {
      gl.useProgram(glProg); gl.uniform1f(glUni.t, timeSec); gl.uniform2f(glUni.res, glCanvas.width, glCanvas.height);
      gl.uniform3fv(glUni.top, sky.top); gl.uniform3fv(glUni.mid, sky.mid); gl.uniform3fv(glUni.bot, sky.bot);
      gl.uniform1f(glUni.cloud, curP.cloud); gl.uniform1f(glUni.fog, curP.fog);
      gl.uniform1f(glUni.sun, isDayArc ? curP.sun : 0.0); gl.uniform1f(glUni.night, sky.night);
      gl.uniform1f(glUni.dust, curP.dust); gl.uniform1f(glUni.spd, curP.spd);
      gl.uniform1f(glUni.flash, flashVal * fxFade); gl.uniform1f(glUni.flashX, flashX);
      gl.uniform1f(glUni.warm, sky.warm);
      gl.uniform2f(glUni.sunPos, clamp01(orb.cx / Math.max(1, W)), clamp01(1 - orb.cy / Math.max(1, H)));
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    } else if (displayMode === "sky") {
      const nowMs = Date.now();
      if (!lastCssBg || nowMs - lastCssTs > 140) {
        const bgStr = "linear-gradient(176deg," + rgbHex(sky.top) + " 0%," + rgbHex(sky.mid) + " 54%," + rgbHex(sky.bot) + " 100%)";
        if (bgStr !== lastCssBg) { lastCssBg = bgStr; lastCssTs = nowMs; document.body.style.background = bgStr; }
      }
    } else if (lastCssBg) {
      lastCssBg = "";
      document.body.style.background = "";
    }

    drawSkyAndMountains(sky, orb);

    ctx.clearRect(0, 0, W, H);
    const isLight = displayMode === "light";
    const fade = clamp01(fxFade);
    ctx.globalAlpha = fade;

    // 1. Thunderstorm sky flash glow (sprite) + jagged multi-segment lightning bolt
    if (flashVal > 0.02 && !isLight) {
      if (SPR.flashGlow) {
        const fx = flashX * W, fy = H * 0.16, fw = W * 1.1, fh = H * 0.56;
        ctx.globalAlpha = clamp01(flashVal * 0.65 * fade);
        ctx.drawImage(SPR.flashGlow, fx - fw * 0.5, fy - fh * 0.4, fw, fh);
      }
      if (boltCount > 1 && flashAge < 0.22) {
        const bAlpha = flashAge < 0.08 ? 0.95 : flashAge < 0.13 ? 0.25 : 0.72;
        ctx.globalAlpha = bAlpha * fade;
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(186,230,253,0.42)"; ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.moveTo(BOLT_X[0], BOLT_Y[0]);
        for (let i = 1; i < boltCount; i++) ctx.lineTo(BOLT_X[i], BOLT_Y[i]);
        ctx.stroke();
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.globalAlpha = fade;
    }

    // 2. Layered Dust / Fog Ribbons (pre-rendered sprite, zero per-frame gradients)
    if (activeFog > 0) {
      for (let i = 0; i < activeFog; i++) {
        const fl = FOG_POOL[i];
        fl.x += fl.vx * dt;
        if (fl.vx > 0 && fl.x - fl.rx > W + 40) fl.x = -fl.rx - 20;
        else if (fl.vx < 0 && fl.x + fl.rx < -40) fl.x = W + fl.rx + 20;
        const spr = fl.kind === 1 ? SPR.dustBand : (isLight ? SPR.fogPuffLight : SPR.fogPuff);
        if (spr) {
          ctx.globalAlpha = clamp01(fl.alpha * fade);
          ctx.drawImage(spr, fl.x - fl.rx, fl.y - fl.ry, fl.rx * 2, fl.ry * 2);
        }
      }
      ctx.globalAlpha = fade;
    }

    // 3. Rain & Showers (2 parallax layers, batched strokes) + Card-Top Micro-Splashes
    const canCardHit = !isScrub && cardHitY > 40 && cardHitY < H - 40;
    if (activeDrops > 0) {
      ctx.lineCap = "round";
      const rm = scene === "sleet" ? "rain" : scene;
      for (let pl = 0; pl < 2; pl++) {
        ctx.beginPath();
        const lw = pl === 0 ? 0.75 : 1.32;
        const al = pl === 0 ? 0.20 : 0.38;
        for (let i = 0; i < activeDrops; i++) {
          const d = DROP_POOL[i];
          if (d.plane !== pl) continue;
          const prevY = d.y;
          d.x += d.vx * dt; d.y += d.vy * dt;
          if (pl === 1 && canCardHit && prevY < cardHitY && d.y >= cardHitY && d.x >= cardLeft && d.x <= cardRight && Math.random() < 0.42) {
            spawnCardSplash(d.x, cardHitY);
            resetDropSlot(d, false, rm);
            continue;
          }
          if (d.y > H + 18 || d.x < -50) {
            resetDropSlot(d, false, rm);
            continue;
          }
          ctx.moveTo(d.x - (d.vx / d.vy) * d.len, d.y - d.len);
          ctx.lineTo(d.x, d.y);
        }
        ctx.lineWidth = lw;
        ctx.strokeStyle = isLight ? "rgba(51,78,104," + (al * 0.45).toFixed(2) + ")" : "rgba(219,239,254," + al.toFixed(2) + ")";
        ctx.stroke();
      }
      ctx.fillStyle = isLight ? "rgba(71,85,105,0.48)" : "rgba(224,242,254,0.78)";
      for (let i = 0; i < MAX_SPLASH; i++) {
        const sp = SPLASH_POOL[i];
        if (!sp.active) continue;
        sp.life -= dt;
        if (sp.life <= 0) { sp.active = false; continue; }
        sp.vy += 420 * dt;
        sp.x += sp.vx * dt; sp.y += sp.vy * dt;
        ctx.globalAlpha = clamp01((sp.life / sp.maxLife) * 0.85 * fade);
        ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = fade;
    }

    // 4. Faceted Hail (pre-rendered sprite) + Card-Top Physical Micro-Bounce
    if (activeHail > 0) {
      const hSpr = SPR.hail;
      const bounceY = canCardHit ? cardHitY : H - 24;
      ctx.strokeStyle = isLight ? "rgba(71,85,105,0.34)" : "rgba(186,230,253,0.42)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < activeHail; i++) {
        const h = HAIL_POOL[i];
        const prevY = h.y;
        if (h.bounced) h.vy += 1350 * dt;
        h.x += h.vx * dt; h.y += h.vy * dt;
        const inCardX = !canCardHit || (h.x >= cardLeft && h.x <= cardRight);
        if (!h.bounced && prevY < bounceY && h.y >= bounceY && inCardX) {
          h.bounced = true;
          h.y = bounceY - 1;
          h.vy = -h.vy * 0.35;
          h.vx = rand(-115, 115);
          spawnHailGlint(h.x, bounceY);
        }
        if (h.y > H + 18 || h.x < -30 || h.x > W + 30) {
          resetHailSlot(h, false);
          continue;
        }
        if (!h.bounced) {
          ctx.moveTo(h.x - h.vx * 0.011, h.y - h.vy * 0.011);
          ctx.lineTo(h.x, h.y);
        }
      }
      ctx.stroke();
      for (let i = 0; i < activeHail; i++) {
        const h = HAIL_POOL[i];
        const sz = h.r * 2.5;
        ctx.globalAlpha = clamp01(h.alpha * fade);
        if (hSpr) ctx.drawImage(hSpr, h.x - sz * 0.5, h.y - sz * 0.5, sz, sz);
      }
      ctx.globalAlpha = fade;
      ctx.strokeStyle = "rgba(224,242,254,0.82)"; ctx.lineWidth = 1.25;
      for (let i = 0; i < MAX_HGLINT; i++) {
        const im = HGLINT_POOL[i];
        if (!im.active) continue;
        im.life -= dt;
        if (im.life <= 0) { im.active = false; continue; }
        const p = 1 - im.life / im.maxLife;
        ctx.globalAlpha = clamp01((1 - p) * 0.85 * fade);
        ctx.beginPath();
        ctx.moveTo(im.x, im.y); ctx.lineTo(im.x + im.vx1 * p * 0.24, im.y - (1 - p) * 7);
        ctx.moveTo(im.x, im.y); ctx.lineTo(im.x + im.vx2 * p * 0.24, im.y - (1 - p) * 7);
        ctx.stroke();
      }
      ctx.globalAlpha = fade;
    }

    // 5. Two-Layer Parallax Snow (pre-rendered soft bokeh sprite)
    if (activeFlakes > 0) {
      const fSpr = SPR.flake;
      const windDrift = -windKmh * 0.72 * dt;
      for (let i = 0; i < activeFlakes; i++) {
        const f = FLAKE_POOL[i];
        f.y += f.vy * dt;
        f.x += windDrift * (f.layer === 0 ? 0.55 : 1.0);
        if (f.x < -16) f.x = W + 12;
        if (f.y > H + 14) { f.y = -12; f.x = rand(0, W); }
        const sx = f.x + Math.sin(timeSec * 0.95 + f.phase) * f.sway;
        if (fSpr && !isLight) {
          const sz = f.r * 3.0;
          ctx.globalAlpha = clamp01(f.alpha * fade);
          ctx.drawImage(fSpr, sx - sz * 0.5, f.y - sz * 0.5, sz, sz);
        } else {
          ctx.globalAlpha = clamp01(f.alpha * 0.55 * fade);
          ctx.fillStyle = "#64748b";
          ctx.beginPath(); ctx.arc(sx, f.y, f.r * 0.7, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalAlpha = fade;
    }

    // 6. Shimmering Fars Sand / Dust Motes (pre-rendered sprite)
    if (activeDust > 0 && SPR.dustMote) {
      const dustWindScale = Math.max(0.75, Math.min(2.2, windKmh / 16));
      for (let i = 0; i < activeDust; i++) {
        const g = DUST_POOL[i];
        g.x += g.vx * dustWindScale * dt;
        g.y += g.vy * dt;
        if (g.x > W + 12) { g.x = -12; g.y = rand(0, H); }
        const sz = g.r * 2.8;
        ctx.globalAlpha = clamp01(g.alpha * fade);
        ctx.drawImage(SPR.dustMote, g.x - sz * 0.5, g.y - sz * 0.5, sz, sz);
      }
      ctx.globalAlpha = fade;
    }

    // 7. Subtle High-Altitude Atmospheric Sun Motes
    if (activeMotes > 0 && isDayArc && !isLight && SPR.star) {
      for (let i = 0; i < activeMotes; i++) {
        const m = MOTE_POOL[i];
        m.x += m.vx * dt; m.y += m.vy * dt;
        if (m.x > W + 10) { m.x = -10; m.y = rand(H * 0.04, H * 0.52); }
        if (m.y < 0) m.y = H * 0.5;
        const tw = 0.45 + 0.55 * Math.sin(timeSec * 1.1 + m.phase);
        const sz = m.r * 3.0;
        ctx.globalAlpha = clamp01(m.alpha * tw * fade);
        ctx.drawImage(SPR.star, m.x - sz * 0.5, m.y - sz * 0.5, sz, sz);
      }
      ctx.globalAlpha = fade;
    }
    ctx.globalAlpha = 1;
  }

  function loop(ts) {
    if (!shouldAnimate()) { stopLoop(); return; }
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    if (!lastTs) { lastTs = ts; return; }
    const rawDt = (ts - lastTs) / 1000;
    lastTs = ts;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    // Rolling 1.5s FPS watchdog: if avg frame time > 20ms (<50fps), scale particles down 35% & cap DPR to 1.0
    if (rawDt > 0 && rawDt < 0.25) {
      fpsAccum += rawDt; fpsFrames += 1;
      if (fpsAccum >= 1.5) {
        const avgMs = (fpsAccum / fpsFrames) * 1000;
        fpsCurrent = Math.round(fpsFrames / fpsAccum);
        fpsAccum = 0; fpsFrames = 0;
        const fpsBadge = document.getElementById("fx-preview-fps");
        if (fpsBadge) fpsBadge.textContent = fpsCurrent + " FPS";
        if (qualityPref === "auto" && avgMs > 20 && dynDensityScale > 0.66) {
          dynDensityScale = 0.65;
          dynDprCap = 1.0;
          activeDrops = Math.round(activeDrops * 0.65);
          activeHail = Math.round(activeHail * 0.65);
          activeFlakes = Math.round(activeFlakes * 0.65);
          activeDust = Math.round(activeDust * 0.65);
          resize();
        }
      }
    }
    renderFrame(dt);
  }

  function syncLoop() {
    if (shouldAnimate()) {
      if (!running) { running = true; lastTs = 0; rafId = requestAnimationFrame(loop); }
    } else {
      stopLoop();
      if (!document.hidden && !isOverlayBlockingCanvas()) renderFrame(0);
    }
  }

  initWebGL(); applyTierClasses(); resize();
  let resizeTimer = 0;
  window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { resize(); initParticles(scene); syncLoop(); }, 120); }, { passive: true });
  if (typeof ResizeObserver === "function") {
    try {
      const cardEl = document.getElementById("hourly-card");
      if (cardEl) new ResizeObserver(() => measureCardEdge()).observe(cardEl);
    } catch {}
  }
  document.addEventListener("visibilitychange", syncLoop);
  syncLoop();

  return {
    setScene(ns) { initParticles(ns); syncLoop(); },
    setWind(kmh) { targetWindKmh = Math.max(0, Math.min(120, Number.isFinite(kmh) ? kmh : 12)); },
    setSolarHour(h, snap = false) {
      const norm = Number.isFinite(h) ? (((h % 24) + 24) % 24) : getCurrentTehranHourFloat();
      targetSolarHour = norm;
      if (snap) solarHour = norm;
      syncLoop();
    },
    setSunTimes(sr, ss) {
      srHour = parseHHMMToFloat(sr, 6.75);
      ssHour = parseHHMMToFloat(ss, 17.08);
      if (ssHour <= srHour) { srHour = 6.75; ssHour = 17.08; }
      if (!running && !document.hidden) renderFrame(0);
    },
    getSunTimes() { return { srHour, ssHour }; },
    getPhaseInfo,
    setScroll(y) {
      updateCardHitFromScroll(y);
      const inactive = window.innerWidth >= 960 || document.body.classList.contains("scrubbing");
      const next = inactive ? 0 : Math.round(Math.min(220, Math.max(0, y)));
      if (next === scrollParallax) return;
      scrollParallax = next;
      if (!running && !document.hidden && !isOverlayBlockingCanvas()) renderFrame(0);
    },
    setQuality(p) {
      qualityPref = ["auto","high","medium","low"].includes(p) ? p : "auto";
      safeStorageSet("tf_gfx", qualityPref);
      tier = detectTier(); dynDensityScale = 1.0; dynDprCap = TIER_CFG[tier].dprMax;
      applyTierClasses(); resize(); initParticles(scene); syncLoop();
    },
    syncMode() { applyTierClasses(); syncLoop(); },
    pauseFor(ms = 200) {
      pauseUntil = Date.now() + ms;
      stopLoop();
      clearTimeout(pauseTimer);
      pauseTimer = setTimeout(() => { pauseUntil = 0; syncLoop(); }, ms + 10);
    },
    syncLoop,
    getInfo() { return { pref:qualityPref, tierName:TIER_CFG[tier].name, fps:fpsCurrent }; }
  };
})();

const DEFAULT_PINNED = ["shiraz", "sepidan", "jahrom", "marvdasht"];
let pinnedCities = (() => {
  try {
    const raw = JSON.parse(safeStorageGet("tf_pinned_v1", "[]"));
    if (Array.isArray(raw) && raw.length) return raw.filter((x) => typeof x === "string").slice(0, 8);
  } catch {}
  return DEFAULT_PINNED.slice();
})();
function savePinnedCities() {
  safeStorageSet("tf_pinned_v1", JSON.stringify(pinnedCities));
}
function togglePinCity(id) {
  if (!id) return;
  const idx = pinnedCities.indexOf(id);
  if (idx >= 0) {
    if (pinnedCities.length <= 1) return;
    pinnedCities.splice(idx, 1);
  } else {
    if (pinnedCities.length >= 8) pinnedCities.pop();
    pinnedCities.push(id);
  }
  savePinnedCities();
  triggerHaptic("select");
  renderPinnedDots();
  buildCityMenu();
}
let capsuleSuppressClick = false;
function renderPinnedDots() {
  const pill = document.getElementById("city-dots-pill");
  if (!pill) return;
  const list = pinnedCities.length ? pinnedCities : [selectedCityId || "shiraz"];
  const activeInPinned = list.includes(selectedCityId);
  const items = activeInPinned ? list : [selectedCityId, ...list];
  pill.innerHTML =
    '<div class="capsule-sheen" aria-hidden="true"></div>' +
    '<svg class="dock-loc-ico" viewBox="0 0 24 24" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>' +
    items.map((id) => '<button type="button" class="dock-dot' + (id === selectedCityId ? " active" : "") + '" data-cid="' + escHtml(id) + '" aria-label="' + escHtml(id) + '"></button>').join("");
  pill.querySelectorAll(".dock-dot").forEach((b) => b.addEventListener("click", (e) => {
    if (capsuleSuppressClick) { e.preventDefault(); e.stopPropagation(); return; }
    e.stopPropagation();
    const cid = b.dataset.cid;
    if (cid && cid !== selectedCityId) { triggerHaptic("select"); glideSwitchCity(cid, 0); }
  }));
}

// === Long-Press Morphing Center Capsule + Subtle Auto-Discovery Peek Hint ===
const bottomDockEl = document.getElementById("bottom-dock");
const dotsPillEl = document.getElementById("city-dots-pill");
const capsuleMenuEl = document.getElementById("capsule-menu");
const capThumbEl = document.getElementById("cap-thumb");
const capHintEl = document.getElementById("capsule-hint-pill");
const capOptEls = Array.from(document.querySelectorAll(".cap-opt"));
let capsuleOpen = false, capsuleDragging = false, capsuleDidDrag = false, capHotIdx = -1;
let capLongTimer = 0, capHintTimer = 0, capPeekTimer = 0, capPeekEndTimer = 0;
let capStartX = 0, capStartY = 0, capOptRects = [], capPeekCount = 0;
let capDiscovered = safeStorageGet("tf_capsule_menu_discovered", "") === "1";

function showCapsuleHint(text, ms = 1600) {
  if (!capHintEl) return;
  clearTimeout(capHintTimer);
  capHintEl.textContent = text;
  capHintEl.classList.add("show");
  capHintTimer = setTimeout(() => { capHintEl.classList.remove("show"); }, ms);
}
function hideCapsuleHint() {
  clearTimeout(capHintTimer);
  if (capHintEl) capHintEl.classList.remove("show");
}
function setCapHot(idx, withHaptic = false) {
  if (idx === capHotIdx) return;
  capHotIdx = idx;
  capOptEls.forEach((b, i) => b.classList.toggle("is-hot", i === idx));
  if (capThumbEl) {
    if (idx >= 0) {
      capThumbEl.classList.add("show");
      capThumbEl.style.transform = "translate3d(" + (-idx * 100) + "%,0,0)";
    } else {
      capThumbEl.classList.remove("show");
    }
  }
  if (withHaptic && idx >= 0) triggerHaptic("select");
}
function stopCapsulePeek() {
  clearTimeout(capPeekEndTimer);
  if (bottomDockEl) bottomDockEl.classList.remove("capsule-peek");
  if (capsuleMenuEl) capsuleMenuEl.classList.remove("is-sheen");
}
function openCapsuleMenu(fromLongPress) {
  if (!bottomDockEl || !capsuleMenuEl) return;
  stopCapsulePeek();
  hideCapsuleHint();
  capsuleOpen = true;
  capsuleDragging = Boolean(fromLongPress);
  capsuleDidDrag = false;
  capHotIdx = -1;
  setCapHot(-1, false);
  bottomDockEl.classList.add("capsule-open");
  if (!capDiscovered) {
    capDiscovered = true;
    safeStorageSet("tf_capsule_menu_discovered", "1");
    clearTimeout(capPeekTimer);
  }
  requestAnimationFrame(() => {
    capOptRects = capOptEls.map((b) => b.getBoundingClientRect());
  });
}
function closeCapsuleMenu() {
  if (!capsuleOpen) return;
  capsuleOpen = false;
  capsuleDragging = false;
  capsuleDidDrag = false;
  setCapHot(-1, false);
  if (bottomDockEl) bottomDockEl.classList.remove("capsule-open");
}
function runCapsuleAction(action) {
  closeCapsuleMenu();
  triggerHaptic("light");
  if (action === "today") {
    window.scrollTo({ top: 0, behavior: "smooth" });
  } else if (action === "details") {
    const grid = document.getElementById("essentials-grid");
    if (grid) grid.scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (action === "astro") {
    const c = appData?.cities?.find((x) => x.id === selectedCityId) || appData?.cities?.[0];
    if (c) openAstroSheet(c);
  } else if (action === "settings") {
    setModalOpen(menuSheet, true);
  }
}
capOptEls.forEach((b) => {
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    runCapsuleAction(b.dataset.cap);
  });
});

function hitTestCapOption(clientX) {
  if (!capOptRects.length) capOptRects = capOptEls.map((b) => b.getBoundingClientRect());
  for (let i = 0; i < capOptRects.length; i++) {
    const r = capOptRects[i];
    if (clientX >= r.left - 4 && clientX <= r.right + 4) return i;
  }
  return -1;
}
function onCapPressStart(clientX, clientY, target) {
  if (window.innerWidth >= 1024 || hasAnyOpenOverlay()) return;
  capStartX = clientX;
  capStartY = clientY;
  capsuleSuppressClick = false;
  clearTimeout(capLongTimer);
  capLongTimer = setTimeout(() => {
    capLongTimer = 0;
    capsuleSuppressClick = true;
    triggerHaptic("medium");
    openCapsuleMenu(true);
  }, 320);
}
function onCapPressMove(clientX, clientY) {
  if (capLongTimer) {
    if (Math.hypot(clientX - capStartX, clientY - capStartY) > 12) {
      clearTimeout(capLongTimer);
      capLongTimer = 0;
    }
    return;
  }
  if (!capsuleDragging) return;
  if (Math.abs(clientX - capStartX) >= 14) capsuleDidDrag = true;
  const idx = hitTestCapOption(clientX);
  setCapHot(idx, true);
}
function onCapPressEnd(target) {
  if (capLongTimer) {
    clearTimeout(capLongTimer);
    capLongTimer = 0;
    if (!target || !target.closest(".dock-dot")) {
      if (dotsPillEl) {
        dotsPillEl.classList.remove("is-bounce", "is-sheen");
        void dotsPillEl.offsetWidth;
        dotsPillEl.classList.add("is-bounce", "is-sheen");
        setTimeout(() => dotsPillEl.classList.remove("is-bounce", "is-sheen"), 1200);
      }
      triggerHaptic("light");
      showCapsuleHint(lang === "en" ? "Hold for quick menu" : "برای منو نگه دارید", 1600);
    }
    return;
  }
  if (capsuleDragging) {
    capsuleDragging = false;
    if (capsuleDidDrag && capHotIdx >= 0) {
      const act = capOptEls[capHotIdx]?.dataset?.cap;
      if (act) runCapsuleAction(act);
      else closeCapsuleMenu();
    } else {
      setCapHot(-1, false);
    }
    setTimeout(() => { capsuleSuppressClick = false; }, 80);
  }
}
dotsPillEl?.addEventListener("touchstart", (e) => {
  if (!e.touches[0]) return;
  onCapPressStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
}, { passive: true });
dotsPillEl?.addEventListener("touchmove", (e) => {
  if (!e.touches[0]) return;
  if (capsuleDragging) e.preventDefault();
  onCapPressMove(e.touches[0].clientX, e.touches[0].clientY);
}, { passive: false });
dotsPillEl?.addEventListener("touchend", (e) => { onCapPressEnd(e.target); }, { passive: true });
dotsPillEl?.addEventListener("touchcancel", () => { clearTimeout(capLongTimer); capLongTimer = 0; capsuleDragging = false; }, { passive: true });
dotsPillEl?.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  onCapPressStart(e.clientX, e.clientY, e.target);
  const mm = (ev) => onCapPressMove(ev.clientX, ev.clientY);
  const mu = (ev) => {
    window.removeEventListener("mousemove", mm);
    window.removeEventListener("mouseup", mu);
    onCapPressEnd(ev.target);
  };
  window.addEventListener("mousemove", mm);
  window.addEventListener("mouseup", mu);
});
dotsPillEl?.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("pointerdown", (e) => {
  if (!capsuleOpen || capsuleDragging) return;
  if (e.target.closest("#capsule-menu") || e.target.closest("#city-dots-pill")) return;
  closeCapsuleMenu();
});

function scheduleCapsulePeek(delayMs) {
  if (capDiscovered || capPeekCount >= 3) return;
  clearTimeout(capPeekTimer);
  capPeekTimer = setTimeout(() => {
    if (capDiscovered || capPeekCount >= 3) return;
    if (document.visibilityState !== "visible" || window.innerWidth >= 1024 || hasAnyOpenOverlay() || capsuleOpen) {
      scheduleCapsulePeek(35000);
      return;
    }
    capPeekCount += 1;
    if (bottomDockEl) bottomDockEl.classList.add("capsule-peek");
    if (capsuleMenuEl) {
      capsuleMenuEl.classList.remove("is-sheen");
      void capsuleMenuEl.offsetWidth;
      capsuleMenuEl.classList.add("is-sheen");
    }
    showCapsuleHint(lang === "en" ? "Hold • Quick menu" : "نگه دارید • منوی سریع", 1800);
    capPeekEndTimer = setTimeout(() => {
      stopCapsulePeek();
      if (!capDiscovered && capPeekCount < 3) scheduleCapsulePeek(35000);
    }, 1800);
  }, delayMs);
}
if (!capDiscovered && !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
  scheduleCapsulePeek(3500);
}

function openMapSheet() {
  const ms = document.getElementById("map-sheet");
  if (!ms) return;
  closeCapsuleMenu();
  stopCapsulePeek();
  triggerHaptic("light");
  document.body.classList.add("map-open");
  ms.classList.add("open");
  ms.setAttribute("aria-hidden", "false");
  WeatherEngine.syncLoop();
  syncBackButton();
  requestAnimationFrame(() => {
    farsMapHydrated = true;
    safeRun(() => renderFarsCitiesCard());
    if (typeof FarsFrontEngine !== "undefined") {
      FarsFrontEngine.onResize();
      FarsFrontEngine.syncLoop();
    }
  });
}
function closeMapSheet() {
  const ms = document.getElementById("map-sheet");
  if (!ms) return;
  ms.classList.remove("open");
  ms.setAttribute("aria-hidden", "true");
  document.body.classList.remove("map-open");
  if (typeof FarsFrontEngine !== "undefined") FarsFrontEngine.syncLoop();
  WeatherEngine.syncLoop();
  syncBackButton();
}
document.getElementById("open-map-btn")?.addEventListener("click", openMapSheet);
document.getElementById("desk-map-btn")?.addEventListener("click", openMapSheet);
document.getElementById("map-close-btn")?.addEventListener("click", () => { triggerHaptic("light"); closeMapSheet(); });

function resetHeroVisual() {
  const hero = document.getElementById("hero-stage");
  if (hero) { hero.style.opacity = "1"; hero.style.transform = "translate3d(0,0,0) scale(1)"; }
  WeatherEngine.setScroll(0);
}
function switchTab() {}

// Smooth GPU-composited horizontal city-swipe glide (strictly for pinned cities)
const mainFlowEl = document.getElementById("main-flow");
function glideSwitchCity(nextId, dir) {
  renderCity(nextId);
  if (!mainFlowEl || !dir || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
  mainFlowEl.classList.add("is-dragging");
  mainFlowEl.style.opacity = "0.78";
  mainFlowEl.style.transform = "translate3d(" + (dir > 0 ? 22 : -22) + "px,0,0)";
  requestAnimationFrame(() => {
    mainFlowEl.classList.remove("is-dragging");
    mainFlowEl.style.opacity = "1";
    mainFlowEl.style.transform = "translate3d(0,0,0)";
  });
}
let swX = 0, swY = 0, swIgnore = false, swLockedH = false, swLastDx = 0;
const swipeRoot = document.getElementById("swipe-root");
swipeRoot?.addEventListener("touchstart", (e) => {
  swIgnore = window.innerWidth >= 1024 || hasAnyOpenOverlay() || capsuleOpen || Boolean(e.target.closest(".hourly-cards-row, .h30-days-scroll, .modal-bg, .map-sheet-bg, .bottom-dock"));
  swLockedH = false;
  swLastDx = 0;
  swX = e.touches[0].clientX; swY = e.touches[0].clientY;
}, { passive: true });
swipeRoot?.addEventListener("touchmove", (e) => {
  if (swIgnore || !e.touches[0]) return;
  const dx = e.touches[0].clientX - swX, dy = e.touches[0].clientY - swY;
  if (!swLockedH) {
    if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) { swIgnore = true; return; }
    if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      swLockedH = true;
      if (mainFlowEl) mainFlowEl.classList.add("is-dragging");
    }
  }
  if (swLockedH && mainFlowEl) {
    swLastDx = dx;
    const damp = Math.max(-42, Math.min(42, dx * 0.22));
    mainFlowEl.style.transform = "translate3d(" + damp.toFixed(1) + "px,0,0)";
  }
}, { passive: true });
swipeRoot?.addEventListener("touchend", (e) => {
  if (mainFlowEl) {
    mainFlowEl.classList.remove("is-dragging");
    mainFlowEl.style.transform = "translate3d(0,0,0)";
  }
  if (swIgnore || window.innerWidth >= 1024 || hasAnyOpenOverlay() || capsuleOpen) return;
  const dx = e.changedTouches[0].clientX - swX, dy = e.changedTouches[0].clientY - swY;
  if (Math.abs(dx) < 56 || Math.abs(dy) > Math.abs(dx) * 0.72) return;
  const list = pinnedCities.length ? pinnedCities : (appData?.cities || []).slice(0, 4).map((x) => x.id);
  if (list.length < 2) return;
  const curIdx = list.indexOf(selectedCityId);
  const nextIdx = dx < 0
    ? (curIdx < 0 ? 0 : (curIdx + 1) % list.length)
    : (curIdx <= 0 ? list.length - 1 : curIdx - 1);
  const nextId = list[nextIdx];
  if (nextId && nextId !== selectedCityId) {
    triggerHaptic("select");
    glideSwitchCity(nextId, dx < 0 ? 1 : -1);
  }
}, { passive: true });
swipeRoot?.addEventListener("touchcancel", () => {
  if (mainFlowEl) { mainFlowEl.classList.remove("is-dragging"); mainFlowEl.style.transform = "translate3d(0,0,0)"; }
}, { passive: true });

const heroStageEl = document.getElementById("hero-stage");
const compactHeaderEl = document.getElementById("compact-header");
let scrollTick = false, lastScrollRatio = -1, lastChShow = false;
window.addEventListener("scroll", () => {
  if (scrollTick) return;
  scrollTick = true;
  requestAnimationFrame(() => {
    scrollTick = false;
    const y = window.scrollY || 0;
    WeatherEngine.setScroll(y);
    if (window.innerWidth >= 1024) {
      if (lastScrollRatio !== 0) { lastScrollRatio = 0; resetHeroVisual(); }
      if (lastChShow) { lastChShow = false; compactHeaderEl?.classList.remove("show"); }
      return;
    }
    if (y <= 6) {
      if (lastScrollRatio !== 0) { lastScrollRatio = 0; resetHeroVisual(); }
      if (lastChShow) { lastChShow = false; compactHeaderEl?.classList.remove("show"); }
      return;
    }
    const ratio = Math.min(1, y / 180);
    if (Math.abs(ratio - lastScrollRatio) > 0.004 && heroStageEl) {
      lastScrollRatio = ratio;
      heroStageEl.style.opacity = (1 - ratio * 0.85).toFixed(3);
      heroStageEl.style.transform = "translate3d(0," + (-ratio * 16).toFixed(1) + "px,0) scale(" + (1 - ratio * 0.14).toFixed(3) + ")";
    }
    const showCh = y > 140;
    if (showCh !== lastChShow) { lastChShow = showCh; compactHeaderEl?.classList.toggle("show", showCh); }
  });
}, { passive: true });
window.addEventListener("resize", () => {
  if (window.innerWidth >= 1024) {
    lastScrollRatio = 0; lastChShow = false;
    compactHeaderEl?.classList.remove("show");
    resetHeroVisual();
  }
}, { passive: true });

/* گذر زمان نرم و دقیق با محافظت کامل از تداخل لایه و تصحیح ساعت ۰۰:۰۰ بامداد */
const scrubOverlay = document.getElementById("scrub-overlay");
const scrubRange = document.getElementById("scrub-range");
const scrubTicks = document.getElementById("scrub-ticks");
const scrubHairticks = document.getElementById("scrub-hairticks");
const scrubTrackWrap = document.getElementById("scrub-track-wrap");
const scrubThumbRail = document.getElementById("scrub-thumb-rail");
const scrubThumbDot = document.getElementById("scrub-thumb-dot");
const scrubPhaseDotEl = document.getElementById("scrub-phase-dot");
const scrubPhaseTxtEl = document.getElementById("scrub-phase-txt");
const scrubTimeLblEl = document.getElementById("scrub-time-lbl");
const scrubBigTEl = document.getElementById("scrub-big-t");
const scrubIconEl = document.getElementById("scrub-icon");
const scrubCondTxtEl = document.getElementById("scrub-cond-txt");
const scrubRainPillEl = document.getElementById("scrub-rain-pill");
const scrubTrackFillEl = document.getElementById("scrub-track-fill");
let scrubFloat = 0, scrubStartX = 0, scrubStartFloat = 0, scrubDragging = false, lastScrubScene = "", lastScrubSig = "", lastScrubIconType = "", lastScrubPhase = "";
let scrubRafPending = false, scrubQueuedVal = 0;

function queueScrubFloat(fVal) {
  scrubQueuedVal = fVal;
  if (scrubRafPending) return;
  scrubRafPending = true;
  requestAnimationFrame(() => {
    scrubRafPending = false;
    showScrubFloat(scrubQueuedVal, false);
  });
}

function buildScrubTrackGradient(hours, srStr, ssStr) {
  if (!scrubTrackWrap || !Array.isArray(hours) || !hours.length) return;
  const srF = parseHHMMToFloat(srStr, 6.75), ssF = parseHHMMToFloat(ssStr, 17.08);
  const baseH = parseHourStrict(hours[0].t, 0);
  const maxIdx = Math.max(1, hours.length - 1);
  const stops = [];
  for (let i = 0; i <= 8; i++) {
    const pct = Math.round((i / 8) * 100);
    const h = (((baseH + (i / 8) * maxIdx) % 24) + 24) % 24;
    let col = "#1d3566";
    if (h >= srF - 0.8 && h < srF + 0.5) col = "#c98b88";
    else if (h >= srF + 0.5 && h < ssF - 0.9) col = "#4c9be0";
    else if (h >= ssF - 0.9 && h < ssF + 0.35) col = "#d68d6f";
    else if (h >= ssF + 0.35 && h < ssF + 1.2) col = "#5b4f82";
    stops.push(col + " " + pct + "%");
  }
  scrubTrackWrap.style.background = "linear-gradient(90deg," + stops.join(",") + ")";
}

function renderScrubTicks(hours, city) {
  if (!scrubTicks || !Array.isArray(hours) || !hours.length) return;
  const sig = hours[0].t + "|" + hours.length + "|" + lang + "|" + (city?.sr || "") + "|" + (city?.ss || "");
  if (lastScrubSig === sig && scrubTicks.childElementCount > 0) return;
  lastScrubSig = sig;
  const frag = document.createDocumentFragment();
  const idxs = [0, 6, 12, 18, hours.length - 1].filter((v, i, a) => v >= 0 && v < hours.length && a.indexOf(v) === i);
  idxs.forEach((i) => {
    const sp = document.createElement("span");
    sp.textContent = i === 0 ? T("now") : (hours[i].t || "");
    frag.appendChild(sp);
  });
  scrubTicks.textContent = "";
  scrubTicks.appendChild(frag);
  if (scrubHairticks) {
    const hFrag = document.createDocumentFragment();
    for (let i = 0; i < hours.length; i++) {
      const tk = document.createElement("span");
      tk.className = "scrub-ht" + (idxs.includes(i) ? " maj" : "");
      hFrag.appendChild(tk);
    }
    scrubHairticks.textContent = "";
    scrubHairticks.appendChild(hFrag);
  }
  buildScrubTrackGradient(hours, city?.sr, city?.ss);
}

let lastScrubIntH = -1;
function showScrubFloat(fVal, snapSolar = false) {
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  if (!c || !Array.isArray(c.hourly) || !c.hourly.length) return;
  const maxF = Math.max(0, c.hourly.length - 1);
  scrubFloat = Math.max(0, Math.min(maxF, Number.isFinite(fVal) ? fVal : 0));
  const i0 = Math.floor(scrubFloat), i1 = Math.min(maxF, i0 + 1), frac = scrubFloat - i0;
  if (snapSolar) lastScrubIntH = i0;
  else if (i0 !== lastScrubIntH) { lastScrubIntH = i0; triggerHaptic("select"); }
  const h0 = c.hourly[i0], h1 = c.hourly[i1] || h0; if (!h0) return;

  const isNow = scrubFloat < 0.08;
  const baseH = parseHourStrict(h0.t, 12);
  const curHourF = (((baseH + frac) % 24) + 24) % 24;
  const intH = Math.floor(curHourF);
  const intM = Math.min(59, Math.floor((curHourF - intH) * 60));
  const dispH = String(intH).padStart(2, "0");
  const dispM = String(intM).padStart(2, "0");
  const interpTemp = isNow
    ? Math.round(safeNum(c.temp, safeNum(h0.tmp, 0)))
    : Math.round(safeNum(h0.tmp, 0) + (safeNum(h1.tmp, 0) - safeNum(h0.tmp, 0)) * frac);
  const interpPop = Math.round(safeNum(h0.p, 0) + (safeNum(h1.p, 0) - safeNum(h0.p, 0)) * frac);
  const interpWind = isNow
    ? safeNum(c.wind, safeNum(h0.w, 0))
    : (safeNum(h0.w, 0) + (safeNum(h1.w, 0) - safeNum(h0.w, 0)) * frac);
  const activeH = frac < 0.5 ? h0 : h1;
  const isDayVal = isNow ? (c.day ? 1 : 0) : isHourDaytime(activeH, c, curHourF);
  const info = isNow
    ? decodeWeather(c.code, isDayVal, c.aqi, c.wind, { dust: c.dust, pm10: c.pm10, aod: c.aod, mm: c.precip })
    : decodeWeather(activeH.c, isDayVal, 0, activeH.w, { dust: activeH.du, pm10: activeH.pm10, aod: activeH.aod, mm: activeH.mm, rain: activeH.rn, snow: activeH.sn });
  const pct = maxF > 0 ? (scrubFloat / maxF) * 100 : 0;

  renderScrubTicks(c.hourly, c);
  if (scrubTimeLblEl) scrubTimeLblEl.innerHTML = isNow ? escHtml(T("now")) : ltrHtml(dispH + ":" + dispM);
  if (scrubBigTEl) scrubBigTEl.innerHTML = ltrHtml(fmtTempText(interpTemp));
  const iconKey = info.iconType + ":" + isDayVal;
  if (scrubIconEl && lastScrubIconType !== iconKey) {
    lastScrubIconType = iconKey;
    scrubIconEl.innerHTML = getWeatherIconSVG(info.iconType, isDayVal, 26, "hero-mini-svg");
  }
  if (scrubCondTxtEl) scrubCondTxtEl.textContent = info.label;
  if (scrubRainPillEl) scrubRainPillEl.innerHTML = (lang === "en" ? "Rain: " : "احتمال بارش: ") + ltrHtml(interpPop + "%");
  const phase = WeatherEngine.getPhaseInfo(curHourF);
  if (phase && lastScrubPhase !== phase.label) {
    lastScrubPhase = phase.label;
    if (scrubPhaseTxtEl) scrubPhaseTxtEl.textContent = phase.label;
    if (scrubPhaseDotEl) scrubPhaseDotEl.style.background = phase.dot;
  }
  if (scrubTrackFillEl) scrubTrackFillEl.style.transform = "scaleX(" + (pct / 100).toFixed(4) + ")";
  if (scrubThumbRail) scrubThumbRail.style.transform = "translate3d(" + pct.toFixed(2) + "%,0,0)";
  else if (scrubThumbDot) scrubThumbDot.style.left = pct.toFixed(1) + "%";
  if (scrubRange) {
    scrubRange.max = String(maxF);
    if (document.activeElement !== scrubRange) scrubRange.value = String(scrubFloat);
  }

  WeatherEngine.setSunTimes(c.sr, c.ss);
  WeatherEngine.setSolarHour(curHourF, snapSolar);
  if (typeof WeatherEngine.setWind === "function") WeatherEngine.setWind(interpWind);
  if (lastScrubScene !== info.scene) { lastScrubScene = info.scene; WeatherEngine.setScene(info.scene); }
}

function setScrubDragState(active) {
  scrubDragging = active;
  if (scrubOverlay) scrubOverlay.classList.toggle("is-dragging", active);
}

function openScrubOverlay() {
  if (!appData || scrubOverlay.classList.contains("open")) return;
  lastScrubScene = "";
  lastScrubSig = "";
  lastScrubIconType = "";
  lastScrubPhase = "";
  scrubFloat = 0;
  document.body.classList.add("scrubbing");
  scrubOverlay.classList.add("open");
  scrubOverlay.setAttribute("aria-hidden", "false");
  triggerHaptic("light");
  syncBackButton();
  showScrubFloat(0, true);
}

function closeScrubOverlay(shouldRender = true) {
  setScrubDragState(false);
  scrubOverlay.classList.remove("open");
  scrubOverlay.setAttribute("aria-hidden", "true");
  document.body.classList.remove("scrubbing");
  WeatherEngine.setSolarHour(getCurrentTehranHourFloat(), true);
  syncBackButton();
  if (shouldRender && appData) renderCity(selectedCityId);
}

document.getElementById("hero-scrub-trigger").addEventListener("click", openScrubOverlay);
document.getElementById("hero-scrub-cue-btn")?.addEventListener("click", openScrubOverlay);
document.getElementById("scrub-reset-btn").addEventListener("click", () => { triggerHaptic("light"); closeScrubOverlay(true); });
if (scrubRange) {
  scrubRange.addEventListener("input", () => { setScrubDragState(true); queueScrubFloat(parseFloat(scrubRange.value)); });
  scrubRange.addEventListener("change", () => setScrubDragState(false));
  scrubRange.addEventListener("pointerup", () => setScrubDragState(false));
  scrubRange.addEventListener("touchend", () => setScrubDragState(false), { passive: true });
  scrubRange.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
  scrubRange.addEventListener("touchmove", (e) => e.stopPropagation(), { passive: true });
}
scrubOverlay.addEventListener("touchstart", (e) => {
  if (e.target.closest("button, .scrub-slider-area")) return;
  setScrubDragState(true);
  scrubStartX = e.touches[0].clientX;
  scrubStartFloat = scrubFloat;
}, { passive: true });
scrubOverlay.addEventListener("touchmove", (e) => {
  if (!scrubDragging) return;
  const dx = e.touches[0].clientX - scrubStartX;
  const hoursDelta = dx / 48;
  queueScrubFloat(scrubStartFloat + (lang === "fa" ? -hoursDelta : hoursDelta));
}, { passive: true });
scrubOverlay.addEventListener("touchend", () => setScrubDragState(false), { passive: true });
scrubOverlay.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch" || e.target.closest("button, .scrub-slider-area")) return;
  setScrubDragState(true);
  scrubStartX = e.clientX;
  scrubStartFloat = scrubFloat;
});
window.addEventListener("pointermove", (e) => {
  if (!scrubDragging || e.pointerType === "touch" || !scrubOverlay.classList.contains("open")) return;
  const dx = e.clientX - scrubStartX;
  const hoursDelta = dx / 48;
  queueScrubFloat(scrubStartFloat + (lang === "fa" ? -hoursDelta : hoursDelta));
});
window.addEventListener("pointerup", () => setScrubDragState(false));
function stepScrub(delta) {
  if (!scrubOverlay.classList.contains("open")) return;
  triggerHaptic("select");
  const maxF = scrubRange ? Math.max(0, Number(scrubRange.max) || 23) : 23;
  const next = Math.max(0, Math.min(maxF, scrubFloat + delta));
  scrubFloat = next;
  if (scrubRange) scrubRange.value = String(next);
  queueScrubFloat(next);
}
document.getElementById("scrub-prev-btn")?.addEventListener("click", () => stepScrub(-1));
document.getElementById("scrub-next-btn")?.addEventListener("click", () => stepScrub(1));
scrubOverlay.addEventListener("wheel", (e) => {
  if (!scrubOverlay.classList.contains("open")) return;
  const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  if (Math.abs(d) < 4) return;
  e.preventDefault();
  const maxF = scrubRange ? Math.max(0, Number(scrubRange.max) || 23) : 23;
  const next = Math.max(0, Math.min(maxF, scrubFloat + (d > 0 ? 0.5 : -0.5)));
  scrubFloat = next;
  if (scrubRange) scrubRange.value = String(next);
  queueScrubFloat(next);
}, { passive: false });
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeTopmostOverlay(); return; }
  if (scrubOverlay.classList.contains("open")) {
    if (e.key === "ArrowRight") { e.preventDefault(); stepScrub(e.shiftKey ? 3 : 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); stepScrub(e.shiftKey ? -3 : -1); }
  }
});

let activeHDrag = null;
window.addEventListener("pointermove", (e) => {
  if (!activeHDrag) return;
  const dx = e.clientX - activeHDrag.startX;
  if (!activeHDrag.moved && Math.abs(dx) > 6) { activeHDrag.moved = true; activeHDrag.el.classList.add("is-dragging"); }
  if (activeHDrag.moved) activeHDrag.el.scrollLeft = activeHDrag.startLeft - dx;
});
function endHDrag() {
  if (!activeHDrag) return;
  const st = activeHDrag; activeHDrag = null;
  if (st.moved) {
    st.el.classList.remove("is-dragging");
    st.el.dataset.suppressClick = "1";
    setTimeout(() => { delete st.el.dataset.suppressClick; }, 60);
  }
}
window.addEventListener("pointerup", endHDrag);
window.addEventListener("pointercancel", endHDrag);

function bindHorizontalDragWheel(el) {
  if (!el || el.dataset.hwBound === "1") return;
  el.dataset.hwBound = "1";
  el.addEventListener("wheel", (e) => {
    if (window.innerWidth < 960 || el.scrollWidth <= el.clientWidth + 2) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  }, { passive: false });
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" || e.button !== 0 || window.innerWidth < 960) return;
    activeHDrag = { el, moved: false, startX: e.clientX, startLeft: el.scrollLeft };
  });
  el.addEventListener("click", (e) => {
    if (el.dataset.suppressClick === "1") { e.preventDefault(); e.stopPropagation(); }
  }, true);
}
const hourlyRowEl = document.getElementById("hourly-row");
bindHorizontalDragWheel(hourlyRowEl);
function scrollHourlyRow(dirStep) {
  if (!hourlyRowEl) return;
  const isRtl = document.documentElement.dir === "rtl";
  const delta = (isRtl ? -dirStep : dirStep) * 240;
  try { hourlyRowEl.scrollBy({ left: delta, behavior: "smooth" }); } catch { hourlyRowEl.scrollLeft += delta; }
}
document.getElementById("hourly-prev")?.addEventListener("click", () => scrollHourlyRow(-1));
document.getElementById("hourly-next")?.addEventListener("click", () => scrollHourlyRow(1));

const citySheet = document.getElementById("city-sheet"), menuSheet = document.getElementById("menu-sheet"), hourSheet = document.getElementById("hour-sheet"), daySheet = document.getElementById("day-sheet");
function setModalOpen(el, open) {
  if (!el) return;
  el.classList.toggle("open", open);
  if (el === menuSheet && !open && menuSheet.classList.contains("preview-peek")) {
    menuSheet.classList.remove("preview-peek");
    if (previewScene) {
      previewScene = null;
      document.getElementById("preview-bar")?.classList.remove("show");
      if (typeof buildSettingsPreviewPills === "function") buildSettingsPreviewPills();
      if (appData) renderCity(selectedCityId);
    }
  }
  syncBackButton();
  if (typeof FarsFrontEngine !== "undefined") FarsFrontEngine.syncLoop();
  if (typeof WeatherEngine !== "undefined") WeatherEngine.syncLoop();
}
document.getElementById("open-city-picker")?.addEventListener("click", () => { triggerHaptic("light"); setModalOpen(citySheet, true); });
document.getElementById("open-cities-btn")?.addEventListener("click", () => { triggerHaptic("light"); setModalOpen(citySheet, true); });
document.getElementById("city-close-x")?.addEventListener("click", () => setModalOpen(citySheet, false));
citySheet?.addEventListener("click", (e) => { if (e.target === citySheet) setModalOpen(citySheet, false); });
document.getElementById("city-settings-btn")?.addEventListener("click", () => { triggerHaptic("light"); setModalOpen(citySheet, false); setModalOpen(menuSheet, true); renderCompare(); });
document.getElementById("desk-settings-btn")?.addEventListener("click", () => { triggerHaptic("light"); setModalOpen(menuSheet, true); renderCompare(); });
document.getElementById("hourly-scrub-btn")?.addEventListener("click", () => { triggerHaptic("light"); openScrubOverlay(); });
document.getElementById("desk-scrub-btn")?.addEventListener("click", () => { triggerHaptic("light"); openScrubOverlay(); });
document.getElementById("metar-footer-btn")?.addEventListener("click", () => { openMetarInspector(); });
document.getElementById("menu-close-x")?.addEventListener("click", () => setModalOpen(menuSheet, false));
menuSheet?.addEventListener("click", (e) => { if (e.target === menuSheet) setModalOpen(menuSheet, false); });
document.getElementById("hs-close")?.addEventListener("click", () => setModalOpen(hourSheet, false));
hourSheet?.addEventListener("click", (e) => { if (e.target === hourSheet) setModalOpen(hourSheet, false); });
document.getElementById("ds-close")?.addEventListener("click", () => setModalOpen(daySheet, false));
daySheet?.addEventListener("click", (e) => { if (e.target === daySheet) setModalOpen(daySheet, false); });

function applyLanguageUI() {
  document.documentElement.lang = lang; document.documentElement.dir = T("dir");
  document.querySelectorAll("[data-lang]").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang));
  const map = {
    "report-btn-txt":"copyReport","lbl-brief":"briefTitle","lbl-rn-title":"rnTitle","rn-sub":"rnSub","rn-h":"rnH","rn-m":"rnM","rn-l":"rnL",
    "lbl-hourly":"hourly","lbl-hourly-sub":"hourlySub","lbl-daily":"daily","lbl-daily-sub":"dailySub",
    "lbl-fars-cities":"farsCities","lbl-fars-sub":"farsSub","lbl-fars-hint":"farsHint","cmt-temp":"cmTemp","cmt-rain":"cmRain","cmt-wind":"cmWind","cmt-cloud":"cmCloud",
    "fcam-2d":"cam2d","fcam-3d":"cam3d","fcam-front":"camFront","fars-tl-now":"tlNow",
    "rs-dir-lbl":"rsDir","rs-spd-lbl":"rsSpd","rs-gst-lbl":"rsGst","lbl-conf":"conf","lbl-aqi-card":"aqiCard",
    "lbl-30d-title":"h30Title","lbl-30d-cta":"h30Cta","lbl-30d-sub":"h30Sub",
    "lbl-hum":"hum","lbl-usual":"usual","lbl-storm":"storm","lbl-aqi":"aqi","lbl-pop":"pop","lbl-pop-sub":"popSub",
    "lbl-precip":"precip","lbl-precip-sub":"precipSub","lbl-press":"press","lbl-cloud":"cloud","lbl-cloud-sub":"cloudSub",
    "lbl-wind":"wind","lbl-daylight":"daylight","lbl-umb-q":"umbQ","lbl-sr":"sr","lbl-ss":"ss",
    "lbl-solar-arc":"solarArc","lbl-astro-events":"astroEvents","lbl-astro-events-sub":"astroEventsSub",
    "nav-lbl-today":"navToday","nav-lbl-details":"navDetails","nav-lbl-activities":"navActivities","nav-lbl-astro":"navAstro","nav-lbl-menu":"navMenu",
    "cap-lbl-today":"navToday","cap-lbl-details":"navDetails","cap-lbl-astro":"navAstro","cap-lbl-settings":"navMenu",
    "desk-brand-name":"brandName",
    "scrub-reset-txt":"scrubReset",
    "lbl-scrub-cue":"scrubCue","lbl-gfx-sec":"gfxSec",
    "lbl-golden":"golden","lbl-golden-sub":"goldenSub","lbl-blue":"blue","lbl-blue-sub":"blueSub","lbl-moon":"moon",
    "lbl-pick-city":"pickCity","lbl-settings":"settings","lbl-theme-sec":"themeSec","m-btn-sky":"sky","m-btn-light":"light","m-btn-dark":"dark",
    "lbl-cmp-sec":"cmpSec","lbl-menu-30d":"menu30d","lbl-menu-ch":"menuCh","lbl-menu-priv":"menuPriv","stale-txt":"stale",
    "priv-title":"privTitle","priv-intro":"privIntro","privacy-close":"privClose"
  };
  Object.entries(map).forEach(([id, k]) => { const el = document.getElementById(id); if (el) el.textContent = T(k); });
  const camSeg = document.getElementById("fars-cam-seg");
  if (camSeg) camSeg.setAttribute("aria-label", T("camGroup"));
  const isFinePtr = Boolean(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  const sh = document.getElementById("scrub-hint"); if (sh) sh.textContent = T(isFinePtr ? "scrubHintDesktop" : "scrubHint");
  const navTips = { today:"navToday", details:"navDetails", activities:"navActivities", astro:"navAstro" };
  document.querySelectorAll(".nav-btn").forEach((b) => { const k = navTips[b.dataset.tab]; if (k) { b.title = T(k); b.setAttribute("aria-label", T(k)); } });
  const mBtn = document.getElementById("menu-open-btn"); if (mBtn) { mBtn.title = T("navMenu"); mBtn.setAttribute("aria-label", T("navMenu")); }
  const hPrev = document.getElementById("hourly-prev"), hNext = document.getElementById("hourly-next");
  if (hPrev && hNext) { const rtl = lang !== "en"; hPrev.textContent = rtl ? "›" : "‹"; hNext.textContent = rtl ? "‹" : "›"; }
  const pl = document.getElementById("priv-list"); pl.textContent = "";
  T("privItems").forEach((line) => { const li = document.createElement("li"); li.textContent = line; pl.appendChild(li); });
  if (typeof lastScrubSig !== "undefined") lastScrubSig = "";
  if (typeof buildQualityButtons === "function") safeRun(buildQualityButtons);
  if (typeof FarsFrontEngine !== "undefined") safeRun(() => FarsFrontEngine.refreshUI());
}
document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => {
  if (!VALID_LANGS.has(b.dataset.lang)) return;
  lang = b.dataset.lang; safeStorageSet("tf_lang", lang); triggerHaptic("select");
  applyLanguageUI(); if (appData) { buildCityMenu(); renderCity(selectedCityId); }
}));

function applyDisplayMode() {
  document.body.classList.remove("mode-dark", "mode-light");
  if (displayMode === "dark") document.body.classList.add("mode-dark"); else if (displayMode === "light") document.body.classList.add("mode-light");
  document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("active", b.dataset.mode === displayMode));
  syncTopColor(lastThemeCls); WeatherEngine.syncMode();
  if (typeof drawFarsReliefBase === "function" && farsReliefSig !== "") drawFarsReliefBase(true);
  if (typeof FarsFrontEngine !== "undefined") safeRun(() => FarsFrontEngine.onThemeChange());
}
document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => {
  if (!VALID_MODES.has(b.dataset.mode)) return;
  displayMode = b.dataset.mode; safeStorageSet("tf_mode", displayMode); triggerHaptic("select");
  applyDisplayMode();
}));
applyLanguageUI(); applyDisplayMode();

function windDirLabel(deg) { const fa=["شمالی","شمال‌شرقی","شرقی","جنوب‌شرقی","جنوبی","جنوب‌غربی","غربی","شمال‌غربی"], en=["N","NE","E","SE","S","SW","W","NW"]; return (lang==="en"?en:fa)[Math.round(((deg%360)/45))%8]; }
function getClothingTip(c, sk) {
  if (lang === "en") { if (sk==="hail") return "Hail alert — stay indoors"; if (["rain","heavy-rain","storm","drizzle"].includes(sk)) return "Carry an umbrella"; if (sk==="snow"||c.feels<=4) return "Heavy coat & warm layers"; if (c.feels<=12) return "Jacket or hoodie"; if (c.feels<=22) return "Light long-sleeve"; return "Light clothing"; }
  if (sk==="hail") return "مراقب تگرگ باشید؛ در فضای سرپوشیده بمانید"; if (["rain","heavy-rain","storm","drizzle"].includes(sk)) return "چتر و بارانی همراه داشته باشید"; if (sk==="snow"||c.feels<=4) return "کاپشن و لباس گرم بپوشید"; if (c.feels<=12) return "ژاکت یا هودی گرم مناسب است"; if (c.feels<=22) return "لباس آستین‌بلند سبک"; return "لباس خنک";
}

function getWeatherIconSVG(code, isDay = 1, size = 24, cls = "") {
  let type = typeof code === "string"
    ? code
    : decodeWeather(safeNum(code, 0), isDay ? 1 : 0, 0, 0).iconType;
  if (type === "dust") type = isDay ? "dust-day" : "dust-night";
  if (type === "drizzle" && !isDay) type = "drizzle-night";
  const rimL = ' stroke="rgba(255,255,255,0.68)" stroke-width="0.95" stroke-linejoin="round"';
  const rimD = ' stroke="rgba(226,232,240,0.34)" stroke-width="0.95" stroke-linejoin="round"';
  const cloudBackL = '<path d="M23.5 34.5h23a7.8 7.8 0 0 0 .9-15.5 10.8 10.8 0 0 0-20.7-2.6 8.6 8.6 0 0 0-3.2 18.1z" fill="url(#v-cl-b)"/>';
  const cloudBackD = '<path d="M23.5 34.5h23a7.8 7.8 0 0 0 .9-15.5 10.8 10.8 0 0 0-20.7-2.6 8.6 8.6 0 0 0-3.2 18.1z" fill="url(#v-cl-d)" opacity="0.68"/>';
  const cloudGlassHi = '<ellipse cx="29.5" cy="24.5" rx="9.5" ry="4.4" fill="url(#v-cl-hi)"/>';
  const cloudL = '<path d="M16.5 44h30.8a9.5 9.5 0 0 0 1.4-18.9 13.4 13.4 0 0 0-25.8-2.9A10.4 10.4 0 0 0 16.5 44z" fill="url(#v-cl-l)"' + rimL + '/>' + cloudGlassHi;
  const cloudD = '<path d="M16.5 44h30.8a9.5 9.5 0 0 0 1.4-18.9 13.4 13.4 0 0 0-25.8-2.9A10.4 10.4 0 0 0 16.5 44z" fill="url(#v-cl-d)"' + rimD + '/>' + '<ellipse cx="29.5" cy="24.5" rx="9" ry="4" fill="url(#v-cl-hi)" opacity="0.55"/>';
  const cloudLowL = '<path d="M16 40.5h31.6a9.1 9.1 0 0 0 1.3-18.1 13 13 0 0 0-24.9-2.8A10 10 0 0 0 16 40.5z" fill="url(#v-cl-l)"' + rimL + '/>' + '<ellipse cx="29" cy="22" rx="9.2" ry="4.1" fill="url(#v-cl-hi)"/>';
  const cloudLowD = '<path d="M16 40.5h31.6a9.1 9.1 0 0 0 1.3-18.1 13 13 0 0 0-24.9-2.8A10 10 0 0 0 16 40.5z" fill="url(#v-cl-d)"' + rimD + '/>' + '<ellipse cx="29" cy="22" rx="8.8" ry="3.8" fill="url(#v-cl-hi)" opacity="0.48"/>';
  const cloudLowSt = '<path d="M16 40.5h31.6a9.1 9.1 0 0 0 1.3-18.1 13 13 0 0 0-24.9-2.8A10 10 0 0 0 16 40.5z" fill="url(#v-cl-st)"' + rimD + '/>' + '<ellipse cx="29" cy="22" rx="8.5" ry="3.5" fill="url(#v-cl-hi)" opacity="0.34"/>';

  const sunFull =
    '<circle cx="32" cy="32" r="26" fill="url(#v-sun-halo)"/>' +
    '<g stroke="#FFE066" stroke-width="3.2" stroke-linecap="round">' +
      '<line x1="32" y1="6.5" x2="32" y2="12"/><line x1="32" y1="52" x2="32" y2="57.5"/>' +
      '<line x1="6.5" y1="32" x2="12" y2="32"/><line x1="52" y1="32" x2="57.5" y2="32"/>' +
      '<line x1="14" y1="14" x2="17.8" y2="17.8"/><line x1="46.2" y1="46.2" x2="50" y2="50"/>' +
      '<line x1="50" y1="14" x2="46.2" y2="17.8"/><line x1="17.8" y1="46.2" x2="14" y2="50"/>' +
    '</g>' +
    '<circle cx="32" cy="32" r="14.5" fill="url(#v-sun)" stroke="rgba(255,251,235,0.72)" stroke-width="0.9"/>' +
    '<ellipse cx="27.2" cy="26.2" rx="5.2" ry="3.1" transform="rotate(-24 27.2 26.2)" fill="#FFFFFF" opacity="0.48"/>';

  const moonFull =
    '<circle cx="31" cy="32" r="24" fill="url(#v-moon-halo)"/>' +
    '<path d="M39.5 13a17.8 17.8 0 1 0 10.8 31.6A14.4 14.4 0 0 1 39.5 13z" fill="url(#v-moon)" stroke="rgba(255,255,255,0.68)" stroke-width="0.85" stroke-linejoin="round"/>' +
    '<path d="M47.8 14.5l1.2 3.3 3.3 1.2-3.3 1.2-1.2 3.3-1.2-3.3-3.3-1.2 3.3-1.2z" fill="#FFFFFF"/>' +
    '<path d="M53.5 28l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" fill="#E0F2FE" opacity="0.92"/>';

  const sunCorner =
    '<circle cx="43" cy="20.5" r="18" fill="url(#v-sun-halo)"/>' +
    '<circle cx="43" cy="20.5" r="11.2" fill="url(#v-sun)" stroke="rgba(255,251,235,0.68)" stroke-width="0.85"/>' +
    '<ellipse cx="39.6" cy="16.6" rx="3.8" ry="2.2" transform="rotate(-24 39.6 16.6)" fill="#FFFFFF" opacity="0.46"/>';

  const moonCorner =
    '<circle cx="43.5" cy="20" r="15.5" fill="url(#v-moon-halo)"/>' +
    '<path d="M47.2 10a10.8 10.8 0 1 0 7.4 18 8.7 8.7 0 0 1-7.4-18z" fill="url(#v-moon)" stroke="rgba(255,255,255,0.62)" stroke-width="0.75" stroke-linejoin="round"/>' +
    '<path d="M53 11.8l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8z" fill="#FFFFFF" opacity="0.95"/>';

  const rainDrop = (x, y, len, w = 3.1, heavy = false) =>
    '<line x1="' + x + '" y1="' + y + '" x2="' + (x - len * 0.34).toFixed(1) + '" y2="' + (y + len).toFixed(1) + '" stroke="url(#' + (heavy ? "v-rn-h" : "v-rn") + ')" stroke-width="' + w + '" stroke-linecap="round"/>';

  const snowCrystal = (x, y, r) =>
    '<g stroke="#E0F4FF" stroke-width="2" stroke-linecap="round">' +
      '<line x1="' + x + '" y1="' + (y - r) + '" x2="' + x + '" y2="' + (y + r) + '"/>' +
      '<line x1="' + (x - r * 0.87).toFixed(1) + '" y1="' + (y - r * 0.5).toFixed(1) + '" x2="' + (x + r * 0.87).toFixed(1) + '" y2="' + (y + r * 0.5).toFixed(1) + '"/>' +
      '<line x1="' + (x - r * 0.87).toFixed(1) + '" y1="' + (y + r * 0.5).toFixed(1) + '" x2="' + (x + r * 0.87).toFixed(1) + '" y2="' + (y - r * 0.5).toFixed(1) + '"/>' +
    '</g><circle cx="' + x + '" cy="' + y + '" r="1.5" fill="#FFFFFF"/>';

  const hailPellet = (x, y, r) =>
    '<polygon points="' + x + ',' + (y - r) + ' ' + (x + r * 0.92).toFixed(1) + ',' + y + ' ' + x + ',' + (y + r) + ' ' + (x - r * 0.92).toFixed(1) + ',' + y + '" fill="#A5F3FC" stroke="#FFFFFF" stroke-width="0.9" stroke-linejoin="round"/>' +
    '<circle cx="' + (x - r * 0.22).toFixed(1) + '" cy="' + (y - r * 0.25).toFixed(1) + '" r="' + (r * 0.34).toFixed(1) + '" fill="#FFFFFF"/>';

  const dustDay =
    '<circle cx="32" cy="23.5" r="15.5" fill="url(#v-sun-halo)" opacity="0.72"/>' +
    '<circle cx="32" cy="23.5" r="9.8" fill="url(#v-sun)" opacity="0.82"/>' +
    '<g fill="none" stroke-linecap="round">' +
      '<path d="M10 31.5h33a4.6 4.6 0 1 0-3.8-7.1" stroke="url(#v-dust)" stroke-width="3.2" opacity="0.94"/>' +
      '<path d="M13 40h38.5a4.8 4.8 0 1 1-4 7.4" stroke="url(#v-dust)" stroke-width="3.2" opacity="0.88"/>' +
      '<path d="M16 49.5h24" stroke="#FCD34D" stroke-width="2.8" opacity="0.78"/>' +
    '</g>' +
    '<circle cx="51" cy="31" r="1.8" fill="#FDE68A" opacity="0.94"/>' +
    '<circle cx="12" cy="49.5" r="1.5" fill="#FCD34D" opacity="0.86"/>' +
    '<circle cx="46" cy="49.5" r="1.4" fill="#F59E0B" opacity="0.82"/>';

  const dustNight =
    '<circle cx="38" cy="20" r="13" fill="url(#v-moon-halo)" opacity="0.52"/>' +
    '<path d="M41.5 11.5a9.6 9.6 0 1 0 6.4 15.8 7.8 7.8 0 0 1-6.4-15.8z" fill="url(#v-moon)" opacity="0.80"/>' +
    '<g fill="none" stroke-linecap="round">' +
      '<path d="M10 32h32a4.6 4.6 0 1 0-3.6-7" stroke="url(#v-dust)" stroke-width="3.2" opacity="0.92"/>' +
      '<path d="M13 40.5h38a4.8 4.8 0 1 1-3.9 7.2" stroke="url(#v-dust)" stroke-width="3.2" opacity="0.86"/>' +
      '<path d="M16 49.5h24" stroke="#FCD34D" stroke-width="2.6" opacity="0.74"/>' +
    '</g>' +
    '<circle cx="51" cy="32" r="1.7" fill="#FDE68A" opacity="0.88"/>' +
    '<circle cx="12" cy="49.5" r="1.4" fill="#F59E0B" opacity="0.82"/>';

  const s = {
    "clear-day": sunFull,
    "clear-night": moonFull,
    "partly-day": sunCorner + cloudL,
    "partly-night": moonCorner + cloudL,
    "cloudy": cloudBackL + cloudL,
    "cloudy-night": cloudBackD + cloudD,
    "drizzle": sunCorner + cloudLowL + rainDrop(23, 45, 7.5, 2.7) + rainDrop(33.5, 47.5, 7.5, 2.7) + rainDrop(44, 45, 7.5, 2.7),
    "drizzle-night": moonCorner + cloudLowD + rainDrop(23, 45, 7.5, 2.7) + rainDrop(33.5, 47.5, 7.5, 2.7) + rainDrop(44, 45, 7.5, 2.7),
    "rain": cloudLowD + rainDrop(22, 44.5, 9.5, 3.1) + rainDrop(33, 46.5, 10.5, 3.2) + rainDrop(44, 44.5, 9.5, 3.1),
    "heavy-rain": cloudLowSt + rainDrop(19.5, 44, 11.5, 3.1, true) + rainDrop(28.5, 45.5, 12.5, 3.2, true) + rainDrop(38, 44, 11.5, 3.1, true) + rainDrop(47, 45.5, 12, 3.1, true),
    "hail": cloudLowSt + hailPellet(21.5, 48.5, 3.5) + hailPellet(32.5, 51.5, 3.7) + hailPellet(43.5, 48, 3.4) + hailPellet(27, 57, 2.8) + hailPellet(38.5, 56.5, 2.8),
    "storm": cloudLowSt + rainDrop(20, 45.5, 8.5, 2.7, true) + rainDrop(46, 45.5, 8.5, 2.7, true) + '<path d="M36 35.5L23.5 49.5h8.8l-2.8 11.5L43 45.5h-8.8z" fill="url(#v-bt)" stroke="rgba(255,255,255,0.55)" stroke-width="0.75" stroke-linejoin="round"/>',
    "snow": cloudLowL + snowCrystal(21.5, 50, 4.1) + snowCrystal(33, 53.5, 4.4) + snowCrystal(44.5, 49.5, 4),
    "sleet": cloudLowD + rainDrop(21.5, 45, 9, 2.9) + snowCrystal(33.5, 52.5, 4.1) + rainDrop(44.5, 45.5, 9, 2.9),
    "fog": cloudLowL + '<g fill="url(#v-fog)"><rect x="11" y="44.5" width="42" height="3.6" rx="1.8"/><rect x="16" y="50.5" width="32" height="3.4" rx="1.7" opacity="0.82"/><rect x="21" y="56.3" width="22" height="3" rx="1.5" opacity="0.58"/></g>',
    "dust-day": dustDay,
    "dust-night": dustNight,
    "dust": dustDay,
    "windstorm": '<g fill="none" stroke="#E2E8F0" stroke-linecap="round"><path d="M10.5 24.5h29.5a6.2 6.2 0 1 0-5.4-8.8" stroke-width="2.9" opacity="0.95"/><path d="M9 35h39a5.8 5.8 0 1 1-5.2 8.4" stroke-width="2.9" opacity="0.84"/><path d="M16 45.5h18" stroke-width="2.5" opacity="0.62"/></g>'
  };
  const sz = Number.isFinite(Number(size)) && Number(size) > 0 ? Math.round(Number(size)) : 24;
  const clsAttr = cls ? ' class="' + escHtml(cls) + '"' : "";
  return '<svg' + clsAttr + ' width="' + sz + '" height="' + sz + '" viewBox="0 0 64 64" fill="none" style="display:block;flex-shrink:0" aria-hidden="true">' + (s[type] || s["clear-day"]) + '</svg>';
}

function getWeatherSvg(type, cls, size, isDay = 1) {
  const defSize = cls === "d-svg" ? 23 : 26;
  return getWeatherIconSVG(type, isDay, size || defSize, cls || "");
}

function decodeWeather(code, isDay, aqi, wind, extra = null) {
  const en = lang === "en";
  const cVal = safeNum(code, 0);
  const wVal = safeNum(wind, 0);
  const aqiVal = safeNum(aqi, 0);
  const dustVal = extra ? safeNum(extra.dust, 0) : 0;
  const pm10Val = extra ? safeNum(extra.pm10, 0) : 0;
  const aodVal = extra ? safeNum(extra.aod, 0) : 0;
  const mmVal = extra ? safeNum(extra.mm, 0) : 0;
  const rainVal = extra ? safeNum(extra.rain, 0) : 0;
  const snowVal = extra ? safeNum(extra.snow, 0) : 0;

  if (cVal === 96 || cVal === 99) return { label: en ? "Thunderstorm & Hail" : "رعدوبرق همراه با تگرگ", iconType: "hail", scene: "hail" };
  if (cVal === 95) return { label: en ? "Thunderstorm" : "رعدوبرق و طوفان", iconType: "storm", scene: "storm" };
  if (cVal === 65 || cVal === 82) return { label: en ? "Heavy Rain" : "باران شدید", iconType: "heavy-rain", scene: "heavy-rain" };
  if (cVal === 56 || cVal === 57 || cVal === 66 || cVal === 67) return { label: en ? "Freezing Rain" : "باران یخ‌زده", iconType: "sleet", scene: "sleet" };
  if (cVal === 75 || cVal === 86) return { label: en ? "Heavy Snow" : "برف سنگین", iconType: "snow", scene: "snow" };
  if (cVal === 71 || cVal === 77) return { label: en ? "Light Snow" : "برف سبک", iconType: "snow", scene: "snow" };
  if (cVal === 73 || cVal === 85) return { label: en ? "Snow" : "برف", iconType: "snow", scene: "snow" };
  if (cVal === 51 || cVal === 53 || cVal === 55) return { label: en ? "Drizzle" : "نم‌نم باران", iconType: isDay ? "drizzle" : "drizzle-night", scene: "drizzle" };
  if (cVal === 80 || cVal === 81) return { label: en ? "Rain Showers" : "رگبار باران", iconType: "rain", scene: "rain" };
  if (cVal === 61) return { label: en ? "Light Rain" : "باران سبک", iconType: "rain", scene: "rain" };
  if (cVal === 63) return { label: en ? "Rain" : "باران", iconType: "rain", scene: "rain" };
  if (snowVal >= 0.25) return { label: en ? "Snow" : "برف", iconType: "snow", scene: "snow" };
  if (rainVal >= 3.5 || mmVal >= 4.0) return { label: en ? "Heavy Rain" : "باران شدید", iconType: "heavy-rain", scene: "heavy-rain" };
  if (rainVal >= 0.3 || mmVal >= 0.3) return { label: en ? "Rain" : "باران", iconType: "rain", scene: "rain" };

  const isDusty = cVal === 47 || cVal === 49 || (cVal <= 3 && (dustVal >= 120 || pm10Val >= 150 || aodVal >= 0.7 || aqiVal >= 150));
  if (cVal === 47 || (isDusty && (dustVal >= 350 || wVal >= 45))) {
    return { label: en ? "Sandstorm" : "طوفان گردوخاک", iconType: isDay ? "dust-day" : "dust-night", scene: "dust" };
  }
  if (isDusty) {
    return { label: en ? "Dust & Haze" : "غبارآلود", iconType: isDay ? "dust-day" : "dust-night", scene: "dust" };
  }
  if (cVal === 48) return { label: en ? "Freezing Fog" : "مه یخ‌زده", iconType: "fog", scene: "fog" };
  if (cVal === 45) return { label: en ? "Foggy" : "مه‌آلود", iconType: "fog", scene: "fog" };
  if (wVal >= 45) return { label: en ? "High Wind" : "وزش باد شدید", iconType: "windstorm", scene: "windstorm" };
  if (cVal === 3) return { label: en ? "Overcast" : "تمام‌ابری", iconType: isDay ? "cloudy" : "cloudy-night", scene: isDay ? "cloudy" : "cloudy-night" };
  if (cVal === 1) return { label: en ? "Mostly Clear" : "کمی ابری", iconType: isDay ? "partly-day" : "partly-night", scene: isDay ? "partly-day" : "partly-night" };
  if (cVal === 2) return { label: en ? "Partly Cloudy" : "نیمه‌ابری", iconType: isDay ? "partly-day" : "partly-night", scene: isDay ? "partly-day" : "partly-night" };
  return { label: isDay ? (en ? "Clear & Sunny" : "صاف و آفتابی") : (en ? "Clear Sky" : "آسمان صاف"), iconType: isDay ? "clear-day" : "clear-night", scene: isDay ? "clear-day" : "clear-night" };
}
function aqiMeta(aqi) {
  const en = lang === "en";
  if (aqi<=50) return { label:en?"Good":"پاک", color:"#22c55e" };
  if (aqi<=100) return { label:en?"Moderate":"قابل قبول", color:"#eab308" };
  if (aqi<=150) return { label:en?"Sensitive":"ناسالم (حساس)", color:"#f97316" };
  if (aqi<=200) return { label:en?"Unhealthy":"ناسالم", color:"#ef4444" };
  return { label:en?"Very Unhealthy":"بسیار ناسالم", color:"#a855f7" };
}
function startWindCompass(deg) {
  const angle = Number.isFinite(deg) ? deg : 0;
  const arrow = document.getElementById("m-warrow");
  const rArrow = document.getElementById("rs-dir-arrow");
  if (arrow) arrow.style.transform = "rotate(" + angle + "deg)";
  if (rArrow) rArrow.style.transform = "rotate(" + angle + "deg)";
}
function addMinutesToHHMM(hhmm, deltaMin) {
  const p = String(hhmm || "17:00").split(":").map(Number); if (p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return "--:--";
  const tot = ((p[0]*60 + p[1] + deltaMin) % 1440 + 1440) % 1440;
  return String(Math.floor(tot/60)).padStart(2,"0") + ":" + String(tot%60).padStart(2,"0");
}
function formatDuration(sec) { const h=Math.floor(sec/3600), m=Math.round((sec%3600)/60); return lang==="en"?(h+"h "+m+"m"):(h+" ساعت و "+m+" دقیقه"); }

function openHourDetail(h) {
  if (!h || typeof h !== "object") return;
  const c = appData ? (appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0]) : null;
  const en = lang === "en", hInfo = decodeWeather(h.c, isHourDaytime(h, c), 0, h.w, { dust: h.du, pm10: h.pm10, aod: h.aod, mm: h.mm, rain: h.rn, snow: h.sn });
  document.getElementById("hs-title").innerHTML = (en ? "Hourly Details • " : "جزئیات ساعت ") + ltrHtml(String(h.t || "")) + " (" + escHtml(hInfo.label) + ")";
  const srVal = safeNum(h.sr, 0);
  const dustRow = (safeNum(h.du, 0) > 0 || safeNum(h.pm10, 0) > 0)
    ? '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Dust / PM10":"گردوخاک / PM10")+'</span><br><b class="ltr-num t-ltr" style="font-size:15px">'+Math.round(safeNum(h.du,0))+' / '+Math.round(safeNum(h.pm10,0))+' µg/m³</b></div>'
    : "";
  document.getElementById("hs-body").innerHTML =
    '<div class="hd-grid">' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Temp / Feels":"دما / حسی")+'</span><br><b class="ltr-num t-ltr" style="font-size:17px">'+escHtml(fmtTempText(h.tmp))+' / '+escHtml(fmtTempText(h.fl))+'</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Rain chance / mm":"احتمال / میزان بارش")+'</span><br><b class="ltr-num t-ltr" style="font-size:17px">'+safeNum(h.p,0)+'% • '+safeNum(h.mm,0)+' mm</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Wind / Gusts":"باد / تندباد")+'</span><br><b class="ltr-num t-ltr" style="font-size:16px">'+safeNum(h.w,0)+' / '+safeNum(h.g,0)+' '+escHtml(T("kmh"))+'</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Humidity / Cloud":"رطوبت / ابر")+'</span><br><b class="ltr-num t-ltr" style="font-size:16px">'+safeNum(h.hum,0)+'% • '+safeNum(h.cld,0)+'%</b></div>' +
      dustRow +
      '<div class="hd-cell"'+(dustRow?'':' style="grid-column:1/-1"')+'><span style="opacity:0.7">'+(en?"Storm risk":"ریسک طوفان و رگبار")+'</span><br><b class="ltr-num t-ltr" style="font-size:16px;color:'+(srVal>=50?"#f97316":"#34d399")+'">'+srVal+'%</b></div>' +
    '</div>';
  setModalOpen(hourSheet, true);
}

const detailSheetEl = document.getElementById("detailSheet");
const detailSheetBox = document.getElementById("detailSheet-box");
const detTitleEl = document.getElementById("det-title");
const detBodyEl = document.getElementById("det-body");
const detPrevBtn = document.getElementById("det-prev");
const detNextBtn = document.getElementById("det-next");
const TAP_CHEV_SVG = '<svg class="tap-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';

function closeDetailSheet() {
  if (!detailSheetEl) return;
  detailSheetEl.classList.remove("open");
  detailSheetEl.setAttribute("aria-hidden", "true");
  if (detailSheetBox) detailSheetBox.style.transform = "";
  syncBackButton();
  if (typeof WeatherEngine !== "undefined") WeatherEngine.syncLoop();
}
function openDetailSheet(titleHtml, bodyHtml, showDayNav = false) {
  if (!detailSheetEl) return;
  triggerHaptic("light");
  if (detTitleEl) detTitleEl.innerHTML = titleHtml;
  if (detBodyEl) detBodyEl.innerHTML = bodyHtml;
  if (detPrevBtn) detPrevBtn.style.display = showDayNav ? "inline-flex" : "none";
  if (detNextBtn) detNextBtn.style.display = showDayNav ? "inline-flex" : "none";
  if (detailSheetBox) detailSheetBox.style.transform = "";
  detailSheetEl.classList.add("open");
  detailSheetEl.setAttribute("aria-hidden", "false");
  syncBackButton();
  if (typeof WeatherEngine !== "undefined") WeatherEngine.syncLoop();
}
document.getElementById("det-close")?.addEventListener("click", closeDetailSheet);
detailSheetEl?.addEventListener("click", (e) => { if (e.target === detailSheetEl) closeDetailSheet(); });
detPrevBtn?.addEventListener("click", () => openDayDetail(activeDayIdx - 1));
detNextBtn?.addEventListener("click", () => openDayDetail(activeDayIdx + 1));

// Smooth GPU swipe-down-to-close for #detailSheet on mobile
if (detailSheetBox) {
  let dsStartY = 0, dsDy = 0, dsSwiping = false;
  detailSheetBox.addEventListener("touchstart", (e) => {
    if (detailSheetBox.scrollTop > 2 || !e.touches[0]) return;
    dsStartY = e.touches[0].clientY; dsDy = 0; dsSwiping = true;
    detailSheetBox.style.transition = "none";
  }, { passive: true });
  detailSheetBox.addEventListener("touchmove", (e) => {
    if (!dsSwiping || !e.touches[0]) return;
    dsDy = Math.max(0, e.touches[0].clientY - dsStartY);
    if (dsDy > 4) detailSheetBox.style.transform = "translate3d(0," + Math.round(dsDy) + "px,0)";
  }, { passive: true });
  detailSheetBox.addEventListener("touchend", () => {
    if (!dsSwiping) return;
    dsSwiping = false;
    detailSheetBox.style.transition = "";
    if (dsDy > 72) closeDetailSheet();
    else detailSheetBox.style.transform = "";
  }, { passive: true });
}

function openDayDetail(idx) {
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  if (!c || !Array.isArray(c.daily) || !c.daily.length) return;
  activeDayIdx = Math.max(0, Math.min(c.daily.length - 1, safeNum(idx, 0)));
  const d = c.daily[activeDayIdx], todayD = c.daily[0] || d, en = lang === "en";
  const dInfo = decodeWeather(d.c, 1, 0, d.w);
  const partLabels = en ? ["Morning", "Noon", "Evening", "Night"] : ["صبح", "ظهر", "عصر", "شب"];
  const partIsDay = [1, 1, 1, 0];
  const rawParts = Array.isArray(d.parts) && d.parts.length === 4
    ? d.parts
    : [0.25, 1.0, 0.62, 0.15].map((f) => ({ t: Math.round(safeNum(d.min, 0) + (safeNum(d.max, 0) - safeNum(d.min, 0)) * f), c: d.c }));
  const partsHtml = '<div class="ds-parts">' + rawParts.map((pt, pi) => {
    const pInfo = decodeWeather(pt.c, partIsDay[pi], 0, d.w);
    return '<div class="ds-part">' +
      '<span class="ds-part-lbl">' + escHtml(partLabels[pi]) + '</span>' +
      getWeatherIconSVG(pInfo.iconType, partIsDay[pi], 26) +
      '<span class="ds-part-t ltr-num">' + escHtml(fmtTempText(pt.t)) + '</span>' +
    '</div>';
  }).join("") + '</div>';

  const diffMax = Math.round(safeNum(d.max, 0) - safeNum(todayD.max, 0));
  let cmpHtml = "";
  if (activeDayIdx > 0) {
    const cmpTxt = diffMax === 0
      ? escHtml(en ? "Same daytime high as today" : "هم‌دما با بیشینه امروز")
      : diffMax > 0
        ? (ltrHtml("+" + diffMax + "°") + " " + escHtml(en ? "warmer than today" : "گرم‌تر از امروز"))
        : (ltrHtml(diffMax + "°") + " " + escHtml(en ? "cooler than today" : "سردتر از امروز"));
    cmpHtml = '<div class="ds-cmp-bar"><svg class="inline-ico" style="width:15px;height:15px;color:var(--accent)" viewBox="0 0 24 24"><path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/></svg><span>' + cmpTxt + '</span></div>';
  }
  const uvVal = safeNum(d.uv, 0);
  const uvLbl = uvVal >= 8 ? (en ? "Very High" : "بسیار بالا") : uvVal >= 6 ? (en ? "High" : "بالا") : uvVal >= 3 ? (en ? "Moderate" : "متوسط") : (en ? "Low" : "کم");

  const bodyHtml = partsHtml + cmpHtml +
    '<div class="hd-grid">' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "High / Low" : "بیشینه / کمینه") + '</span><br><b class="ltr-num t-ltr" style="font-size:16px">' + escHtml(fmtTempText(d.max)) + ' / ' + escHtml(fmtTempText(d.min)) + '</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "Rain / mm" : "بارش / میزان") + '</span><br><b class="ltr-num t-ltr" style="font-size:15.5px">' + safeNum(d.p, 0) + '% • ' + safeNum(d.mm, 0) + ' mm</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "Max Wind / Gust" : "حداکثر باد / تندباد") + '</span><br><b class="ltr-num t-ltr" style="font-size:15px">' + safeNum(d.w, 0) + ' / ' + safeNum(d.g, 0) + ' ' + escHtml(T("kmh")) + '</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "UV Index" : "شاخص فرابنفش (UV)") + '</span><br><b style="font-size:15px">' + ltrHtml(uvVal > 0 ? uvVal.toFixed(1) : "—") + ' <span style="opacity:0.75;font-size:12px">(' + escHtml(uvLbl) + ')</span></b></div>' +
      '<div class="hd-cell" style="grid-column:1/-1"><span style="opacity:0.7">' + (en ? "Sunrise / Sunset • Daylight" : "طلوع / غروب • طول روز") + '</span><br><b style="font-size:14px">' + ltrHtml((d.sr || "--:--") + " / " + (d.ss || "--:--")) + ' • ' + escHtml(formatDuration(safeNum(d.dl, 36600))) + '</b></div>' +
    '</div>';
  openDetailSheet(escHtml(String(en ? d.dayEn : d.dayFa) + " • " + dInfo.label), bodyHtml, true);
}

function compute3hTrend(arr, getter, tol) {
  if (!Array.isArray(arr) || arr.length < 4) return { dir: "flat", delta: 0 };
  const v0 = safeNum(getter(arr[0]), NaN), v3 = safeNum(getter(arr[3]), NaN);
  if (!Number.isFinite(v0) || !Number.isFinite(v3)) return { dir: "flat", delta: 0 };
  const diff = Number((v3 - v0).toFixed(1));
  if (diff > tol) return { dir: "up", delta: diff };
  if (diff < -tol) return { dir: "down", delta: diff };
  return { dir: "flat", delta: 0 };
}

function trendBadgeHtml(tr) {
  const en = lang === "en";
  const ico = tr.dir === "up"
    ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M7 17L17 7M9 7h8v8"/></svg>'
    : tr.dir === "down"
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M7 7l10 10M17 9v8H9"/></svg>'
      : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const lbl = tr.dir === "up"
    ? (en ? "Rising (3h)" : "در حال افزایش (۳س)")
    : tr.dir === "down"
      ? (en ? "Falling (3h)" : "در حال کاهش (۳س)")
      : (en ? "Steady (3h)" : "پایدار (۳س)");
  return '<span class="ds-trend ' + tr.dir + '">' + ico + '<span>' + escHtml(lbl) + '</span></span>';
}

function openAstroSheet(c) {
  const en = lang === "en";
  const srText = c.sr || "06:45", ssText = c.ss || "17:05";
  const srF = parseHHMMToFloat(srText, 6.75), ssF = parseHHMMToFloat(ssText, 17.08);
  const nowMs = Date.now();
  const synodic = 29.53058867;
  const age = (((nowMs - Date.UTC(2000, 0, 6, 18, 14, 0)) / 86400000) % synodic + synodic) % synodic;
  const phase = age / synodic;
  const illum = Math.round(((1 - Math.cos(phase * 2 * Math.PI)) / 2) * 100);
  const daysToFull = Math.round(((14.7653 - age) % synodic + synodic) % synodic);
  const daysToNew = Math.round(((synodic - age) % synodic + synodic) % synodic);
  let mName;
  if (phase < 0.03 || phase > 0.97) mName = en ? "New Moon" : "ماه نو";
  else if (phase < 0.22) mName = en ? "Waxing Crescent" : "هلال افزاینده";
  else if (phase < 0.28) mName = en ? "First Quarter" : "تربیع اول";
  else if (phase < 0.47) mName = en ? "Waxing Gibbous" : "تحدب افزاینده";
  else if (phase < 0.53) mName = en ? "Full Moon" : "ماه کامل";
  else if (phase < 0.72) mName = en ? "Waning Gibbous" : "تحدب کاهنده";
  else if (phase < 0.78) mName = en ? "Last Quarter" : "تربیع آخر";
  else mName = en ? "Waning Crescent" : "هلال کاهنده";

  const fmtFloatHHMM = (hf) => {
    const tot = ((Math.round(hf * 60) % 1440) + 1440) % 1440;
    return String(Math.floor(tot / 60)).padStart(2, "0") + ":" + String(tot % 60).padStart(2, "0");
  };
  const latAdj = (safeNum(c.lat, 29.6) - 29.6) * 0.04;
  const mrStr = fmtFloatHHMM(srF + phase * 24 - latAdj);
  const msStr = fmtFloatHHMM(ssF + phase * 24 + latAdj);
  const hrsAll = Array.isArray(c.hourly) ? c.hourly : [];
  const nightHrs = hrsAll.filter((h) => Number(h.d) === 0).slice(0, 8);
  const nightCloud = nightHrs.length
    ? Math.round(nightHrs.reduce((a, h) => a + safeNum(h.cld, safeNum(c.cloud, 0)), 0) / nightHrs.length)
    : safeNum(c.cloud, 0);
  const nightDust = nightHrs.length
    ? Math.max(...nightHrs.map((h) => Math.max(safeNum(h.du, 0), safeNum(h.pm10, 0))))
    : Math.max(safeNum(c.dust, 0), safeNum(c.pm10, 0));
  const starScore = Math.max(1, Math.min(10, Math.round(
    10 - (nightCloud * 0.065) - (nightDust >= 150 ? 3.2 : nightDust >= 90 ? 1.8 : 0) - ((illum / 100) * 2.2)
  )));
  const starLbl = starScore >= 8
    ? (en ? "Excellent for stargazing" : "عالی برای رصد")
    : starScore >= 6
      ? (en ? "Good" : "مناسب")
      : starScore >= 4
        ? (en ? "Fair" : "متوسط")
        : (en ? "Poor (cloudy/hazy)" : "نامناسب (ابری/غبار)");

  const rx = Math.abs(Math.cos(phase * 2 * Math.PI)) * 25, litRight = phase <= 0.5;
  const litPath = "M32 7 A25 25 0 0 " + (litRight ? "1" : "0") + " 32 57 A" + rx.toFixed(1) + " 25 0 0 " + (illum > 50 ? (litRight ? "1" : "0") : (litRight ? "0" : "1")) + " 32 7 Z";
  const moonSvg =
    '<svg width="56" height="56" viewBox="0 0 64 64" style="flex-shrink:0" aria-hidden="true">' +
      '<defs><clipPath id="as-mclip"><circle cx="32" cy="32" r="25"/></clipPath><radialGradient id="as-msurf" cx="38%" cy="32%" r="68%"><stop offset="0%" stop-color="#f8fafc"/><stop offset="68%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#94a3b8"/></radialGradient></defs>' +
      '<circle cx="32" cy="32" r="25" fill="rgba(15,23,42,0.52)" stroke="rgba(226,232,240,0.22)" stroke-width="1"/>' +
      '<g clip-path="url(#as-mclip)">' + (illum > 1 ? '<path d="' + litPath + '" fill="url(#as-msurf)"/>' : "") + '</g>' +
    '</svg>';

  const upcomingEvs = typeof buildUpcomingAstroEvents === "function" ? buildUpcomingAstroEvents(nowMs, en) : [];
  const evHtml = upcomingEvs.map((ev) => {
    const isSoon = ev.diffDays <= 3;
    const badgeHtml = ev.diffDays === 0 ? escHtml(en ? "Today" : "امروز")
      : ev.diffDays === 1 ? escHtml(en ? "Tomorrow" : "فردا")
        : (en ? ("In " + ltrHtml(ev.diffDays + "d")) : (ltrHtml(ev.diffDays) + " روز دیگر"));
    return '<div class="ev-row">' +
      '<span class="ev-ico"><svg class="inline-ico" viewBox="0 0 24 24"><path d="M12 3l1.8 4.8L19 9.5l-5.2 1.7L12 16l-1.8-4.8L5 9.5l5.2-1.7L12 3z"/></svg></span>' +
      '<div class="ev-body"><div class="ev-name">' + escHtml(en ? ev.nameEn : ev.nameFa) + '</div><div class="ev-date">' + escHtml(en ? ev.dateEn : ev.dateFa) + '</div></div>' +
      '<span class="ev-badge' + (isSoon ? " is-soon" : "") + '">' + badgeHtml + '</span>' +
    '</div>';
  }).join("");

  const daySec = c.daylightSec || Math.round(Math.max(1, ssF - srF) * 3600);
  const bodyHtml =
    '<div class="hd-grid" style="margin-top:0">' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "Sunrise" : "طلوع آفتاب") + '</span><br><b class="ltr-num" style="font-size:17px">' + escHtml(srText) + '</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "Sunset" : "غروب آفتاب") + '</span><br><b class="ltr-num" style="font-size:17px">' + escHtml(ssText) + '</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "Golden Hour" : "ساعت طلایی") + '</span><br><b class="ltr-num" style="font-size:13.5px">' + escHtml(addMinutesToHHMM(ssText, -35) + " – " + ssText) + '</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "Daylight" : "طول روز") + '</span><br><b style="font-size:13.5px">' + escHtml(formatDuration(daySec)) + '</b></div>' +
    '</div>' +
    '<div class="ds-hero-row" style="margin-top:10px;margin-bottom:0">' +
      moonSvg +
      '<div style="flex:1;min-width:0">' +
        '<div style="font-size:15px;font-weight:700">' + escHtml(mName) + ' • ' + ltrHtml(illum + "%") + '</div>' +
        '<div style="font-size:11.5px;opacity:0.8;margin-top:4px;display:flex;flex-wrap:wrap;gap:8px">' +
          '<span>' + (en ? "Moonrise: " : "طلوع ماه: ") + ltrHtml(mrStr) + '</span>' +
          '<span>' + (en ? "Moonset: " : "غروب ماه: ") + ltrHtml(msStr) + '</span>' +
          '<span>' + (en ? ("Full: " + (daysToFull === 0 ? "Tonight" : ltrHtml(daysToFull + "d"))) : ("ماه کامل: " + (daysToFull === 0 ? "امشب" : (ltrHtml(daysToFull) + " روز")))) + '</span>' +
          '<span>' + (en ? ("New: " + (daysToNew === 0 ? "Tonight" : ltrHtml(daysToNew + "d"))) : ("ماه نو: " + (daysToNew === 0 ? "امشب" : (ltrHtml(daysToNew) + " روز")))) + '</span>' +
        '</div>' +
        '<div class="moon-star-pill"><svg class="inline-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 4.8L19 9.5l-5.2 1.7L12 16l-1.8-4.8L5 9.5l5.2-1.7L12 3z"/></svg><span>' +
          (en ? ("Tonight's stargazing: " + ltrHtml(starScore + "/10") + " • " + escHtml(starLbl)) : ("رصد ستارگان امشب: " + ltrHtml(starScore + "/10") + " • " + escHtml(starLbl))) +
        '</span></div>' +
      '</div>' +
    '</div>' +
    '<div class="sec-lbl">' + (en ? "Upcoming Astronomical Events" : "رویدادهای نجومی پیش‌رو") + '</div>' +
    '<div class="events-list">' + evHtml + '</div>';

  openDetailSheet(escHtml(en ? "Sun, Moon & Astronomy" : "خورشید، ماه و نجوم"), bodyHtml, false);
}

function openMetricDetail(key) {
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  if (!c) return;
  if (key === "astro") { openAstroSheet(c); return; }
  const en = lang === "en", hrs = Array.isArray(c.hourly) ? c.hourly : [];
  let title = "", valHtml = "", tr = { dir: "flat", delta: 0 }, explain = "", extraHtml = "";

  if (key === "hum") {
    title = en ? "Humidity & Dew Point" : "رطوبت هوا و نقطه شبنم";
    valHtml = ltrHtml(safeNum(c.hum, 0) + "%");
    tr = compute3hTrend(hrs, (h) => h.hum, 4);
    explain = safeNum(c.dew, 5) <= 0
      ? (en ? "Sub-zero dew point (" + fmtTempText(c.dew) + ") signals dry crisp air and risk of overnight/morning frost." : "نقطه شبنم زیر صفر (" + fmtTempText(c.dew) + ") نشانه هوای خشک و احتمال یخبندان سطحی در ساعات بامداد است.")
      : safeNum(c.hum, 0) >= 75
        ? (en ? "High humidity makes the air feel cooler in winter or muggier in summer, and increases fog/mist chance." : "رطوبت بالای هوا می‌تواند حس سرما را تشدید کند و احتمال تشکیل مه صبحگاهی را بالا ببرد.")
        : (en ? "Balanced humidity level (" + safeNum(c.hum, 0) + "%) with comfortable breathing conditions." : "میزان رطوبت در محدوده متعادل قرار دارد و شرایط تنفسی و آسایش محیطی مناسب است.");
  } else if (key === "rain" || key === "pop" || key === "precip") {
    title = en ? "Rain & Precipitation" : "احتمال و میزان بارش";
    valHtml = ltrHtml(safeNum(c.pop, 0) + "%") + ' <span style="font-size:15px;opacity:0.72">' + ltrHtml(safeNum(c.precip, 0) + " mm") + '</span>';
    tr = compute3hTrend(hrs, (h) => h.p, 10);
    explain = safeNum(c.pop, 0) >= 50 || safeNum(c.precip, 0) >= 0.5
      ? (en ? "Elevated rain chance today (" + safeNum(c.pop, 0) + "%, current " + safeNum(c.precip, 0) + " mm). Carry an umbrella and watch for wet roads." : "احتمال وقوع بارش امروز قابل‌توجه است؛ برای تردد در سطح شهر چتر همراه داشته باشید و به لغزندگی معابر توجه کنید.")
      : (en ? "Low precipitation probability in the coming hours; mostly dry conditions expected." : "احتمال بارندگی در ساعات پیش‌رو پایین است و شرایط جوی عمدتاً خشک پیش‌بینی می‌شود.");
  } else if (key === "press") {
    title = en ? "Sea-Level Pressure" : "فشار هوا (تراز دریا)";
    valHtml = ltrHtml(safeNum(c.press, 1015) + " hPa");
    tr = compute3hTrend(hrs, (h) => h.pr, 1.5);
    explain = tr.dir === "down"
      ? (en ? "Falling barometric pressure often signals an approaching weather front, cloud buildup, or wind shift." : "کاهش تدریجی فشار هوا معمولاً نشانه نزدیک شدن سامانه جوی جدید، افزایش ابر یا وزش باد در ساعات آینده است.")
      : tr.dir === "up"
        ? (en ? "Rising pressure indicates stabilizing atmosphere and clearing skies." : "افزایش فشار هوا نشانه پایداری جو و صاف‌تر شدن تدریجی آسمان است.")
        : (en ? "Steady atmospheric pressure around " + safeNum(c.press, 1015) + " hPa indicates calm, stable weather." : "فشار هوا در محدوده پایدار است و نشانه‌ای از ناپایداری ناگهانی در کوتاه‌مدت دیده نمی‌شود.");
  } else if (key === "wind") {
    title = en ? "Wind Speed & Direction" : "سرعت و جهت باد";
    valHtml = ltrHtml(safeNum(c.wind, 0) + " km/h");
    tr = compute3hTrend(hrs, (h) => h.w, 4);
    explain = safeNum(c.wind, 0) >= 35
      ? (en ? "Strong winds (" + windDirLabel(c.wdir) + ", gusts " + safeNum(c.gust, 0) + " km/h) can raise dust and lower perceived temperature." : "وزش باد شدید از سمت " + windDirLabel(c.wdir) + " با تندباد " + safeNum(c.gust, 0) + " کیلومتر/ساعت می‌تواند باعث خیزش گردوخاک و احساس سرمای بیشتر شود.")
      : (en ? "Light to moderate " + windDirLabel(c.wdir) + " breeze with gusts up to " + safeNum(c.gust, 0) + " km/h." : "نسیم ملایم تا متوسط از سمت " + windDirLabel(c.wdir) + " (تندباد تا " + safeNum(c.gust, 0) + " کیلومتر/ساعت)؛ شرایط برای تردد عادی مناسب است.");
  } else {
    const aqiVal = safeNum(c.aqi, 45);
    const aq = aqiMeta(aqiVal);
    title = en ? "Air Quality & Pollutants" : "کیفیت هوا و ریزآلاینده‌ها";
    valHtml = '<span style="color:' + aq.color + '">' + ltrHtml(aqiVal) + '</span> <span style="font-size:14px;font-weight:700;opacity:0.86">' + escHtml(aq.label) + '</span>';
    tr = compute3hTrend(hrs, (h) => h.pm10 || h.du, 15);
    explain = aqiVal > 100
      ? (en ? "Air quality is " + aq.label + ". Sensitive groups should limit prolonged outdoor exertion." : "کیفیت هوا در وضعیت «" + aq.label + "» قرار دارد. کودکان، سالمندان و افراد دارای بیماری تنفسی فعالیت طولانی در فضای باز را محدود کنند.")
      : (en ? "Air quality is " + aq.label + " — safe for outdoor exercise and normal ventilation." : "کیفیت هوا در وضعیت «" + aq.label + "» است و برای پیاده‌روی، ورزش و تهویه منزل مناسب می‌باشد.");
    const polls = [
      ["PM2.5", safeNum(c.pm25, 0) + " µg/m³"],
      ["PM10", safeNum(c.pm10, 0) + " µg/m³"],
      ["O₃", safeNum(c.o3, 0) + " µg/m³"],
      ["NO₂", safeNum(c.no2, 0) + " µg/m³"],
      ["SO₂", safeNum(c.so2, 0) + " µg/m³"],
      ["CO", safeNum(c.co, 0) + " µg/m³"]
    ];
    extraHtml =
      '<div class="hd-grid">' +
        polls.map(([k, v]) => '<div class="hd-cell"><span style="opacity:0.7">' + escHtml(k) + '</span><br><b class="ltr-num" style="font-size:14px">' + escHtml(v) + '</b></div>').join("") +
        '<div class="hd-cell" style="grid-column:1/-1;display:flex;justify-content:space-between;align-items:center"><span style="opacity:0.7">EU AQI</span><b class="ltr-num">' + escHtml(String(c.euAqi ?? "--")) + '</b></div>' +
      '</div>';
  }

  const bodyHtml =
    '<div class="ds-hero-row"><div class="ds-big-val">' + valHtml + '</div>' + trendBadgeHtml(tr) + '</div>' +
    '<div class="ds-explain">' + escHtml(explain) + '</div>' + extraHtml;
  openDetailSheet(escHtml(title), bodyHtml, false);
}

// Wire 6 essentials widgets via single delegated listener + subtle chevron cue
(() => {
  const grid = document.getElementById("essentials-grid");
  if (!grid) return;
  grid.querySelectorAll(".g-tile[data-metric]").forEach((tile) => {
    tile.style.cursor = "pointer";
    const head = tile.querySelector(".g-head");
    if (head && !head.querySelector(".tap-chev")) head.insertAdjacentHTML("beforeend", TAP_CHEV_SVG);
  });
  grid.addEventListener("click", (e) => {
    const tile = e.target.closest(".g-tile[data-metric]");
    if (tile) openMetricDetail(tile.dataset.metric);
  });
  grid.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const tile = e.target.closest(".g-tile[data-metric]");
    if (tile) { e.preventDefault(); openMetricDetail(tile.dataset.metric); }
  });
})();

function decodeMetarCover(cov, en) {
  const u = String(cov || "").toUpperCase();
  if (!u || u === "CAVOK") return en ? "Clear / CAVOK" : "صاف (دید عالی)";
  if (u === "SKC" || u === "CLR" || u === "NSC") return en ? "Clear Sky" : "آسمان صاف";
  if (u === "FEW") return en ? "Few Clouds" : "ابر پراکنده (کم)";
  if (u === "SCT") return en ? "Scattered Clouds" : "نیمه‌ابری (پراکنده)";
  if (u === "BKN") return en ? "Broken Clouds" : "ابری (پوشش زیاد)";
  if (u === "OVC") return en ? "Overcast" : "تمام‌ابری";
  return u;
}

function openMetarInspector() {
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  if (!c) return;
  const en = lang === "en", m = c.metar || null;
  let visStr = "10+ km";
  if (m && m.visib) {
    const rawV = String(m.visib).trim();
    if (rawV.includes("+")) visStr = "10+ km";
    else if (Number.isFinite(Number(rawV))) {
      const n = Number(rawV);
      visStr = (n <= 10 ? (n * 1.609).toFixed(1) : (n / 1000).toFixed(1)) + " km";
    } else visStr = rawV;
  }
  const qnhVal = m && Number.isFinite(m.altim) ? m.altim : safeNum(c.press, 1015);
  const wdirVal = m && Number.isFinite(m.wdir) ? m.wdir : safeNum(c.wdir, 0);
  const wspdVal = m && Number.isFinite(m.wspd) ? m.wspd : safeNum(c.wind, 0);
  const covTxt = m && m.cover ? decodeMetarCover(m.cover, en) : decodeWeather(c.code, c.day, c.aqi, c.wind).label;
  let obsTimeTxt = en ? appData.updatedAtEn : appData.updatedAtFa;
  if (m && m.obsTime) {
    const dt = new Date(m.obsTime);
    if (!Number.isNaN(dt.getTime())) {
      try { obsTimeTxt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran" }).format(dt); } catch {}
    }
  }
  const rawBlock = m && m.raw
    ? '<div class="metar-raw">' + escHtml(m.raw) + '</div>'
    : '<div class="metar-raw">' + escHtml("METAR " + (c.icao || "OISS") + " — " + (en ? "Model/Station merged reading" : "گزارش ترکیبی ایستگاه و مدل جوی")) + '</div>';

  const bodyHtml =
    '<div class="hd-grid">' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "Visibility" : "دید افقی") + '</span><br><b class="ltr-num" style="font-size:16px">' + escHtml(visStr) + '</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "QNH Pressure" : "فشار QNH") + '</span><br><b class="ltr-num" style="font-size:16px">' + qnhVal + ' hPa</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "Wind" : "جهت و سرعت باد") + '</span><br><b class="ltr-num" style="font-size:15px">' + wdirVal + '° • ' + wspdVal + ' km/h</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">' + (en ? "Sky / Clouds" : "وضعیت آسمان/ابر") + '</span><br><b style="font-size:14px">' + escHtml(covTxt) + '</b></div>' +
      '<div class="hd-cell" style="grid-column:1/-1"><span style="opacity:0.7">' + (en ? "Observation Time (Tehran)" : "زمان دقیق رصد (تهران)") + '</span><br><b class="ltr-num" style="font-size:15px">' + escHtml(obsTimeTxt) + '</b> • <span style="opacity:0.78">' + escHtml(en ? c.stationEn : c.stationFa) + '</span></div>' +
    '</div>' + rawBlock;
  const stTitle = en ? (c.stationEn || "Airport Station") : ("رصد " + (c.stationFa || "ایستگاه فرودگاهی"));
  openDetailSheet('<span>' + escHtml(stTitle) + '</span><span class="metar-icao-pill ltr-num">' + escHtml(c.icao || "OISS") + '</span>', bodyHtml, false);
}

function render24hChart(hours) {
  const svg = document.getElementById("chart24-svg"); if (!svg || !Array.isArray(hours) || !hours.length) return;
  const temps = hours.map((h) => safeNum(h.tmp, 0));
  const rawMin = Math.min(...temps), rawMax = Math.max(...temps);
  const minT = rawMin - 0.8, maxT = rawMax + 0.8, span = Math.max(1.6, maxT - minT);
  const W = 340, H = 134, padX = 18, padT = 22, padB = 34, barBase = H - padB, curveBot = barBase - 22;
  const xOf = (i) => padX + (i / Math.max(1, hours.length - 1)) * (W - padX * 2);
  const yOf = (t) => padT + (1 - (t - minT) / span) * (curveBot - padT);
  const pts = temps.map((t, i) => xOf(i).toFixed(1) + "," + yOf(t).toFixed(1)).join(" ");
  const area = pts + " " + xOf(hours.length - 1).toFixed(1) + "," + barBase + " " + xOf(0).toFixed(1) + "," + barBase;
  let bars = "", axisLabels = "", hitAreas = "";
  hours.forEach((h, i) => {
    const pVal = safeNum(h.p, 0);
    const x = xOf(i), bh = pVal >= 15 ? Math.max(5, (pVal / 100) * 16) : 3.5;
    bars += '<rect x="' + (x - 2.6).toFixed(1) + '" y="' + (barBase - bh).toFixed(1) + '" width="5.2" height="' + bh.toFixed(1) + '" rx="2.6" fill="' + (pVal >= 15 ? "#60a5fa" : "currentColor") + '" opacity="' + (pVal >= 15 ? "0.68" : "0.14") + '"/>';
    if (i === 0 || i === 6 || i === 12 || i === 18 || i === hours.length - 1) {
      axisLabels += '<text x="' + x.toFixed(1) + '" y="' + (H - 8) + '" direction="ltr" fill="currentColor" opacity="0.64" font-size="9.5" font-weight="600" text-anchor="middle">' + escHtml(i === 0 ? T("now") : h.t) + '</text>';
    }
    hitAreas += '<rect x="' + (x - 7).toFixed(1) + '" y="0" width="14" height="' + barBase + '" fill="transparent" style="cursor:pointer" data-hidx="' + i + '"/>';
  });
  let hiI = 0, loI = 0;
  temps.forEach((t, i) => { if (t > temps[hiI]) hiI = i; if (t < temps[loI]) loI = i; });
  const hiX = xOf(hiI), hiY = yOf(temps[hiI]);
  const hiLblY = Math.max(12, hiY - 8);
  let extremes =
    '<circle cx="' + hiX.toFixed(1) + '" cy="' + hiY.toFixed(1) + '" r="6.5" fill="#fbbf24" opacity="0.24"/>' +
    '<circle cx="' + hiX.toFixed(1) + '" cy="' + hiY.toFixed(1) + '" r="3.6" fill="#fbbf24"/>' +
    '<text x="' + hiX.toFixed(1) + '" y="' + hiLblY.toFixed(1) + '" direction="ltr" unicode-bidi="bidi-override" fill="currentColor" font-size="10.5" font-weight="700" text-anchor="middle">' + escHtml(fmtTempText(temps[hiI])) + '</text>';
  if (loI !== hiI) {
    const loX = xOf(loI), loY = yOf(temps[loI]);
    const loLblY = (loY + 14 <= barBase - 7) ? (loY + 14) : (loY - 9);
    extremes +=
      '<circle cx="' + loX.toFixed(1) + '" cy="' + loY.toFixed(1) + '" r="6.5" fill="#60a5fa" opacity="0.24"/>' +
      '<circle cx="' + loX.toFixed(1) + '" cy="' + loY.toFixed(1) + '" r="3.6" fill="#60a5fa"/>' +
      '<text x="' + loX.toFixed(1) + '" y="' + loLblY.toFixed(1) + '" direction="ltr" unicode-bidi="bidi-override" fill="currentColor" font-size="10.5" font-weight="700" text-anchor="middle">' + escHtml(fmtTempText(temps[loI])) + '</text>';
  }
  svg.setAttribute("viewBox", "0 0 340 134");
  svg.innerHTML =
    '<defs><linearGradient id="c24-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#60a5fa" stop-opacity="0.24"/><stop offset="100%" stop-color="#60a5fa" stop-opacity="0.01"/></linearGradient></defs>' +
    '<line x1="' + padX + '" y1="' + barBase + '" x2="' + (W - padX) + '" y2="' + barBase + '" stroke="currentColor" opacity="0.1" stroke-width="1"/>' +
    bars + '<polygon points="' + area + '" fill="url(#c24-fill)"/>' +
    '<polyline points="' + pts + '" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" opacity="0.95"/>' +
    extremes + axisLabels + hitAreas;
  svg.onclick = (e) => {
    const idx = e.target?.getAttribute?.("data-hidx");
    if (idx !== null && idx !== undefined && hours[Number(idx)]) openHourDetail(hours[Number(idx)]);
  };
}

function projectFarsLL(lat, lon, W, H) {
  const padX = Math.max(14, W * 0.06);
  const padTop = Math.max(16, H * 0.065);
  const padBot = Math.max(36, H * 0.13);
  const availW = Math.max(10, W - padX * 2);
  const availH = Math.max(10, H - padTop - padBot);
  const lonSpan = FARS_BOUNDS.maxLon - FARS_BOUNDS.minLon;
  const latSpan = FARS_BOUNDS.maxLat - FARS_BOUNDS.minLat;
  const cosLat = 0.87;
  const isoY = 0.88;
  const aspect = (lonSpan * cosLat) / (latSpan * isoY);
  let drawW = availW, drawH = availW / aspect;
  if (drawH > availH) { drawH = availH; drawW = availH * aspect; }
  const offX = (W - drawW) * 0.5;
  const offY = padTop + (availH - drawH) * 0.44;
  return {
    x: offX + ((lon - FARS_BOUNDS.minLon) / lonSpan) * drawW,
    y: offY + ((FARS_BOUNDS.maxLat - lat) / latSpan) * drawH
  };
}

function farsHash2(ix, iy) {
  const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function farsNoise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = farsHash2(ix, iy), b = farsHash2(ix + 1, iy);
  const c = farsHash2(ix, iy + 1), d = farsHash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function zagrosElevation(u, v) {
  // Sweeping NW-SE Zagros fold belts with soft domain warp (less uniform foil texture)
  const rx = u * 0.72 + v * 0.69;
  const ry = -u * 0.69 + v * 0.72;
  const warp = (farsNoise2(rx * 2.1 + 4.2, ry * 2.1 - 1.8) - 0.5) * 0.24;
  const sy = ry + warp;
  // Smooth parallel limestone fold ridges
  const foldA = Math.pow(0.5 + 0.5 * Math.sin(sy * 13.5 + rx * 1.4), 1.45);
  const foldB = Math.pow(0.5 + 0.5 * Math.sin(sy * 23.0 - rx * 1.1 + 1.2), 1.7) * 0.36;
  let detail = 0, amp = 0.38, freq = 1.0;
  for (let i = 0; i < 3; i++) {
    const n = farsNoise2(rx * 2.6 * freq + i * 3.1, sy * 4.4 * freq - i * 2.3);
    const ridge = 1 - Math.abs(n * 2 - 1);
    detail += ridge * ridge * amp;
    amp *= 0.44;
    freq *= 2.0;
  }
  // Stronger highland belt along NW/central spine, soft Shiraz plateau & lower SE basin
  const spine = Math.exp(-Math.pow((ry + 0.1) * 2.0, 2));
  const plateauDip = 1 - 0.22 * Math.exp(-(Math.pow((u + 0.08) * 5.2, 2) + Math.pow((v - 0.03) * 6.0, 2)));
  const nwBoost = Math.max(0.32, 1.08 - (rx + 0.48) * 0.52);
  const raw = (foldA * 0.48 + foldB + detail * 0.52) * (0.62 + 0.42 * spine) * nwBoost * plateauDip;
  return Math.max(0, Math.min(1, raw * 0.96));
}

function drawFarsReliefBase(force = false) {
  const cv = document.getElementById("fars-relief-canvas");
  const stage = document.getElementById("fars-map-stage");
  if (!cv || !stage) return;
  const W = stage.clientWidth || 320;
  const H = stage.clientHeight || 308;
  const isLight = document.body.classList.contains("mode-light");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const sig = W + "x" + H + "@" + dpr.toFixed(1) + ":" + (isLight ? "L" : "D");
  if (!force && farsReliefSig === sig) return;
  farsReliefSig = sig;
  const tw = Math.round(W * dpr), th = Math.round(H * dpr);
  if (cv.width !== tw || cv.height !== th) { cv.width = tw; cv.height = th; }
  const ctx2 = cv.getContext("2d");
  if (!ctx2) return;
  ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx2.clearRect(0, 0, W, H);

  const polyPts = FARS_RELIEF_POLY.map(([lat, lon]) => projectFarsLL(lat, lon, W, H));
  const depth = Math.max(9, Math.min(14, Math.round(H * 0.04)));
  const tracePoly = (dx, dy) => {
    ctx2.beginPath();
    polyPts.forEach((p, i) => { if (i === 0) ctx2.moveTo(p.x + dx, p.y + dy); else ctx2.lineTo(p.x + dx, p.y + dy); });
    ctx2.closePath();
  };

  // Soft grounded ambient drop shadow beneath the sculpted slab (no shadowBlur cost)
  ctx2.fillStyle = isLight ? "rgba(15,23,42,0.07)" : "rgba(0,0,0,0.28)";
  tracePoly(5, depth + 11); ctx2.fill();
  ctx2.fillStyle = isLight ? "rgba(15,23,42,0.11)" : "rgba(0,0,0,0.36)";
  tracePoly(2, depth + 5); ctx2.fill();

  // Extruded 2.5D rock skirt (faceted vertical sides)
  for (let i = 0; i < polyPts.length - 1; i++) {
    const a = polyPts[i], b = polyPts[i + 1];
    const ex = b.x - a.x, ey = b.y - a.y;
    const len = Math.hypot(ex, ey) || 1;
    const nx = -ey / len, ny = ex / len;
    const lit = Math.max(0, Math.min(1, (-nx * 0.62 + ny * 0.42) * 0.5 + 0.5));
    if (isLight) {
      const r = Math.round(142 + lit * 44), g = Math.round(154 + lit * 42), bl = Math.round(170 + lit * 38);
      ctx2.fillStyle = "rgb(" + r + "," + g + "," + bl + ")";
    } else {
      const r = Math.round(14 + lit * 26), g = Math.round(22 + lit * 34), bl = Math.round(35 + lit * 44);
      ctx2.fillStyle = "rgb(" + r + "," + g + "," + bl + ")";
    }
    ctx2.beginPath();
    ctx2.moveTo(a.x, a.y);
    ctx2.lineTo(b.x, b.y);
    ctx2.lineTo(b.x, b.y + depth);
    ctx2.lineTo(a.x, a.y + depth);
    ctx2.closePath();
    ctx2.fill();
  }

  let minX = W, maxX = 0, minY = H, maxY = 0;
  polyPts.forEach((p) => { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; });
  const bw = Math.max(40, Math.ceil(maxX - minX + 4));
  const bh = Math.max(40, Math.ceil(maxY - minY + 4));
  const ox = Math.floor(minX - 2), oy = Math.floor(minY - 2);
  const step = Math.max(1, Math.min(2, Math.round(Math.max(bw, bh) / 185)));
  const gw = Math.max(16, Math.ceil(bw / step)), gh = Math.max(16, Math.ceil(bh / step));
  const off = document.createElement("canvas");
  off.width = gw; off.height = gh;
  const octx = off.getContext("2d");
  if (octx && typeof octx.createImageData === "function") {
    const heights = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++) {
      const v = (y / (gh - 1)) - 0.5;
      for (let x = 0; x < gw; x++) {
        const u = (x / (gw - 1)) - 0.5;
        heights[y * gw + x] = zagrosElevation(u, v);
      }
    }
    const img = octx.createImageData(gw, gh);
    const data = img.data;
    const lx = -0.64, ly = -0.56, lz = 0.52;
    const zScale = 8.4;
    for (let y = 0; y < gh; y++) {
      const ym = y > 0 ? y - 1 : 0, yp = y < gh - 1 ? y + 1 : gh - 1;
      for (let x = 0; x < gw; x++) {
        const xm = x > 0 ? x - 1 : 0, xp = x < gw - 1 ? x + 1 : gw - 1;
        const h = heights[y * gw + x];
        const dx = (heights[y * gw + xp] - heights[y * gw + xm]) * zScale;
        const dy = (heights[yp * gw + x] - heights[ym * gw + x]) * zScale;
        const slope = Math.hypot(dx, dy);
        const nLen = Math.hypot(-dx, -dy, 1) || 1;
        const dot = Math.max(0, ((-dx * lx) + (-dy * ly) + lz) / nLen);
        const ao = 1 - Math.min(0.24, slope * 0.14);
        const shade = Math.max(0, Math.min(1, (0.20 + dot * 0.84) * ao));
        // Subtle cartographic contour lines at ~0.18 elevation intervals
        const cf = (h * 5.6) % 1;
        const contourBoost = (cf < 0.055 || cf > 0.945) ? (isLight ? -0.045 : 0.048) : 0;
        const t = Math.max(0, Math.min(1, shade * 0.68 + h * 0.50 + contourBoost));
        const pIdx = (y * gw + x) * 4;
        if (isLight) {
          data[pIdx]     = Math.round(180 + t * 66);
          data[pIdx + 1] = Math.round(189 + t * 60);
          data[pIdx + 2] = Math.round(202 + t * 50);
        } else {
          data[pIdx]     = Math.round(17 + t * 88);
          data[pIdx + 1] = Math.round(25 + t * 102);
          data[pIdx + 2] = Math.round(41 + t * 116);
        }
        data[pIdx + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
  }

  // Clip terrain inside top province face
  ctx2.save();
  tracePoly(0, 0);
  ctx2.clip();
  ctx2.fillStyle = isLight ? "#dbe2eb" : "#223047";
  ctx2.fillRect(ox, oy, bw, bh);
  if (octx) {
    ctx2.imageSmoothingEnabled = true;
    ctx2.drawImage(off, ox, oy, bw, bh);
  }

  // Subtle muted slate-blue depressions for Lake Bakhtegan & Lake Maharlu
  const drawLake = (lat, lon, rx, ry, rot) => {
    const lp = projectFarsLL(lat, lon, W, H);
    ctx2.save();
    ctx2.translate(lp.x, lp.y);
    ctx2.rotate(rot);
    ctx2.beginPath();
    ctx2.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx2.fillStyle = isLight ? "rgba(100,145,190,0.34)" : "rgba(74,122,168,0.28)";
    ctx2.fill();
    ctx2.restore();
  };
  const lakeScale = Math.min(bw, bh) / 220;
  drawLake(29.39, 53.78, 13 * lakeScale, 4.4 * lakeScale, -0.45);
  drawLake(29.46, 52.82, 5.4 * lakeScale, 2.5 * lakeScale, -0.58);

  // Subtle directional wash matching calm NW top-down light
  const wash = ctx2.createLinearGradient(ox, oy, ox + bw, oy + bh);
  if (isLight) {
    wash.addColorStop(0, "rgba(255,255,255,0.22)");
    wash.addColorStop(1, "rgba(30,41,59,0.16)");
  } else {
    wash.addColorStop(0, "rgba(156,184,224,0.16)");
    wash.addColorStop(0.55, "rgba(15,23,42,0.03)");
    wash.addColorStop(1, "rgba(4,8,16,0.36)");
  }
  ctx2.fillStyle = wash;
  ctx2.fillRect(ox, oy, bw, bh);

  // Subtle inner beveled edge stroke
  ctx2.strokeStyle = isLight ? "rgba(255,255,255,0.62)" : "rgba(196,218,244,0.28)";
  ctx2.lineWidth = 3.0;
  tracePoly(0.8, 0.8);
  ctx2.stroke();
  ctx2.restore();

  // Outer crisp beveled province rim
  ctx2.strokeStyle = isLight ? "rgba(255,255,255,0.78)" : "rgba(182,208,238,0.40)";
  ctx2.lineWidth = 1.25;
  tracePoly(0, 0);
  ctx2.stroke();

  // Subtle bottom lip edge on skirt
  ctx2.strokeStyle = isLight ? "rgba(71,85,105,0.22)" : "rgba(2,6,14,0.58)";
  ctx2.lineWidth = 1;
  ctx2.beginPath();
  for (let i = 0; i < polyPts.length - 1; i++) {
    const a = polyPts[i], b = polyPts[i + 1];
    if (b.x > a.x && a.y > minY + bh * 0.25) continue;
    ctx2.moveTo(a.x, a.y + depth);
    ctx2.lineTo(b.x, b.y + depth);
  }
  ctx2.stroke();
}

function frontFromDirLabel(deg) {
  const fa = ["شمال", "شمال‌شرق", "شرق", "جنوب‌شرق", "جنوب", "جنوب‌غرب", "غرب", "شمال‌غرب"];
  const en = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return (lang === "en" ? en : fa)[idx];
}

function cityMetricLabelFromVals(tmp, pop, wnd, cld) {
  if (cityMetricMode === "rain") return Math.round(safeNum(pop, 0)) + "%";
  if (cityMetricMode === "wind") return Math.round(safeNum(wnd, 0)) + " " + T("kmh");
  if (cityMetricMode === "cloud") return Math.round(safeNum(cld, 0)) + "%";
  return fmtTempText(Math.round(safeNum(tmp, 0)));
}

function cityDotTintFromVals(pop, wnd, cld) {
  const isLight = document.body.classList.contains("mode-light");
  if (cityMetricMode === "rain") {
    const p = safeNum(pop, 0);
    if (p >= 60) return "#38bdf8";
    if (p >= 25) return "#7dd3fc";
    return isLight ? "rgba(51,65,85,0.68)" : "rgba(203,213,225,0.72)";
  }
  if (cityMetricMode === "wind") {
    const w = safeNum(wnd, 0);
    if (w >= 26) return "#a5b4fc";
    if (w >= 14) return "#cbd5e1";
    return isLight ? "rgba(51,65,85,0.68)" : "rgba(203,213,225,0.72)";
  }
  if (cityMetricMode === "cloud") {
    const cl = safeNum(cld, 0);
    return cl >= 60 ? "#f8fafc" : cl >= 25 ? "#cbd5e1" : (isLight ? "rgba(71,85,105,0.65)" : "rgba(148,163,184,0.78)");
  }
  return isLight ? "rgba(30,41,59,0.78)" : "rgba(226,232,240,0.84)";
}

function cityMetricLabel(c) {
  if (typeof FarsFrontEngine !== "undefined" && FarsFrontEngine.isForecastActive()) {
    const st = FarsFrontEngine.getCityState(c.id);
    if (st) return cityMetricLabelFromVals(st.tmp, st.pop, st.wnd, st.cld);
  }
  return cityMetricLabelFromVals(c.temp, c.pop, c.wind, c.cloud);
}

function cityDotTint(c) {
  if (typeof FarsFrontEngine !== "undefined" && FarsFrontEngine.isForecastActive()) {
    const st = FarsFrontEngine.getCityState(c.id);
    if (st) return cityDotTintFromVals(st.pop, st.wnd, st.cld);
  }
  return cityDotTintFromVals(c.pop, c.wind, c.cloud);
}

function syncCityModeTabs() {
  const idx = Math.max(0, CITY_MODES.indexOf(cityMetricMode));
  const thumb = document.getElementById("cm-tab-thumb");
  if (thumb) thumb.style.transform = "translate3d(" + (idx * 100) + "%,0,0)";
  document.querySelectorAll(".cm-tab").forEach((b) => b.classList.toggle("active", b.dataset.cmode === cityMetricMode));
}

function syncFarsCamUI() {
  const stage = document.getElementById("fars-map-stage");
  const thumb = document.getElementById("fars-cam-thumb");
  const idx = Math.max(0, FARS_CAM_MODES.indexOf(farsCamMode));
  if (stage) {
    stage.classList.toggle("cam-2d", farsCamMode === "2d");
    stage.classList.toggle("cam-3d", farsCamMode === "3d");
    stage.classList.toggle("cam-front", farsCamMode === "front");
  }
  if (thumb) thumb.style.transform = "translate3d(" + (idx * 100) + "%,0,0)";
  document.querySelectorAll(".fars-cam-btn").forEach((b) => {
    const act = b.dataset.cam === farsCamMode;
    b.classList.toggle("active", act);
    b.setAttribute("aria-pressed", act ? "true" : "false");
  });
}

var FarsFrontEngine = (() => {
  const FG_W = 48, FG_H = 42, FG_N = FG_W * FG_H;
  const MAX_C = 24, MAX_WP = 40, WP_TRAIL = 5;
  const DEG = Math.PI / 180, RAD = 180 / Math.PI;
  const PLAY_ICON = '<path d="M8 5.5v13l10.5-6.5L8 5.5z"/>';
  const PAUSE_ICON = '<path d="M7 5.5h3.6v13H7zm6.4 0H17v13h-3.6z"/>';

  const fgEnv = new Float32Array(FG_N);
  const fgW = new Float32Array(FG_N * MAX_C);
  const fgRain = new Float32Array(FG_N);
  const fgVx = new Float32Array(FG_N);
  const fgVy = new Float32Array(FG_N);

  const cPx = new Float32Array(MAX_C);
  const cPy = new Float32Array(MAX_C);
  const cTmp = new Float32Array(MAX_C);
  const cPop = new Float32Array(MAX_C);
  const cMm = new Float32Array(MAX_C);
  const cCld = new Float32Array(MAX_C);
  const cWnd = new Float32Array(MAX_C);
  const cGst = new Float32Array(MAX_C);
  const cWdir = new Float32Array(MAX_C);
  const cUx = new Float32Array(MAX_C);
  const cUy = new Float32Array(MAX_C);
  const cVx = new Float32Array(MAX_C);
  const cVy = new Float32Array(MAX_C);
  const cRainI = new Float32Array(MAX_C);
  const cCloudI = new Float32Array(MAX_C);

  const wpX = new Float32Array(MAX_WP * WP_TRAIL);
  const wpY = new Float32Array(MAX_WP * WP_TRAIL);
  const wpAge = new Float32Array(MAX_WP);
  const wpLife = new Float32Array(MAX_WP);

  let offCv = null, offCtx = null, offImg = null;
  let gridSig = "", trackSig = "", daysSig = "";
  let mapW = 320, mapH = 308, nCities = 0;
  let polyMinX = 24, polyMaxX = 296, polyMinY = 24, polyMaxY = 276;
  let wpInited = false;

  let tlFloat = 0, playing = false, dragging = false, endHoldMs = 0;
  let advPhase = 0, rainPhase = 0;
  let camLift = farsCamMode === "front" ? 1 : farsCamMode === "3d" ? 0.48 : 0;
  let targetCamLift = camLift;
  let regUx = 0.72, regUy = -0.35, entryDeg = 245, maxRainCur = 0, maxAtmoCur = 0, wetCountCur = 0;

  let rafId = 0, running = false, lastTs = 0, cardVisible = true;
  let lastTimeStr = "", lastFrontStr = "", lastHintStr = "", lastPillVal = "", lastActiveDay = -1;
  let lastSpdStr = "", lastGstStr = "", lastDirStr = "", lastArrowDeg = -999;
  const lastDotTints = new Array(MAX_C).fill("");
  const lastWetFlags = new Uint8Array(MAX_C);

  function ensureOffscreen() {
    if (offCv) return true;
    try {
      offCv = document.createElement("canvas");
      offCv.width = FG_W;
      offCv.height = FG_H;
      offCtx = offCv.getContext("2d");
      if (offCtx && typeof offCtx.createImageData === "function") {
        offImg = offCtx.createImageData(FG_W, FG_H);
        return true;
      }
    } catch {}
    offCv = null; offCtx = null; offImg = null;
    return false;
  }

  function pointInPoly(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
      if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-6) + xi)) inside = !inside;
    }
    return inside;
  }

  function distToPoly(px, py, pts) {
    let bestSq = 1e9;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i].x, ay = pts[i].y, bx = pts[i + 1].x, by = pts[i + 1].y;
      const vx = bx - ax, vy = by - ay;
      const lSq = vx * vx + vy * vy || 1e-6;
      const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lSq));
      const dx = px - (ax + t * vx), dy = py - (ay + t * vy);
      const dSq = dx * dx + dy * dy;
      if (dSq < bestSq) bestSq = dSq;
    }
    return Math.sqrt(bestSq);
  }

  function rebuildSpatialGrid(W, H) {
    if (!appData || !Array.isArray(appData.cities)) return;
    const cities = appData.cities;
    const nC = Math.min(MAX_C, cities.length);
    const sig = W + "x" + H + ":" + nC;
    if (gridSig === sig) return;
    gridSig = sig;
    mapW = W; mapH = H; nCities = nC;

    const polyPts = FARS_RELIEF_POLY.map(([lat, lon]) => projectFarsLL(lat, lon, W, H));
    let minX = W, maxX = 0, minY = H, maxY = 0;
    polyPts.forEach((p) => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });
    const margin = Math.max(22, Math.min(38, Math.min(W, H) * 0.105));
    polyMinX = Math.max(10, minX - margin * 0.7);
    polyMaxX = Math.min(W - 10, maxX + margin * 0.7);
    polyMinY = Math.max(10, minY - margin * 0.7);
    polyMaxY = Math.min(H - 10, maxY + margin * 0.7);

    for (let i = 0; i < nC; i++) {
      const p = projectFarsLL(cities[i].lat, cities[i].lon, W, H);
      cPx[i] = p.x;
      cPy[i] = p.y;
    }

    const softSq = Math.pow(Math.min(W, H) * 0.12, 2);
    const edgePad = 14;
    for (let gy = 0; gy < FG_H; gy++) {
      const py = ((gy + 0.5) / FG_H) * H;
      const ey = Math.min(1, Math.min(py, H - py) / edgePad);
      for (let gx = 0; gx < FG_W; gx++) {
        const px = ((gx + 0.5) / FG_W) * W;
        const ex = Math.min(1, Math.min(px, W - px) / edgePad);
        const edgeVignette = Math.max(0, Math.min(1, ex * ey));
        const idx = gy * FG_W + gx;
        const inside = pointInPoly(px, py, polyPts);
        let env = 0;
        if (inside) {
          env = 1;
        } else {
          const d = distToPoly(px, py, polyPts);
          if (d < margin) {
            const t = 1 - d / margin;
            env = t * t * (3 - 2 * t) * 0.86;
          }
        }
        fgEnv[idx] = env * edgeVignette;

        const wBase = idx * MAX_C;
        let wSum = 0;
        for (let i = 0; i < nC; i++) {
          const dx = px - cPx[i], dy = py - cPy[i];
          const w = 1 / ((dx * dx + dy * dy) + softSq);
          fgW[wBase + i] = w;
          wSum += w;
        }
        const inv = wSum > 0 ? 1 / wSum : 0;
        for (let i = 0; i < nC; i++) fgW[wBase + i] *= inv;
      }
    }
    wpInited = false;
  }

  function envAtPx(px, py) {
    const gx = Math.max(0, Math.min(FG_W - 1, Math.floor((px / Math.max(1, mapW)) * FG_W)));
    const gy = Math.max(0, Math.min(FG_H - 1, Math.floor((py / Math.max(1, mapH)) * FG_H)));
    return fgEnv[gy * FG_W + gx];
  }

  function spawnParticle(p, scatterAge) {
    let sx = (polyMinX + polyMaxX) * 0.5, sy = (polyMinY + polyMaxY) * 0.5;
    const spanX = Math.max(20, polyMaxX - polyMinX);
    const spanY = Math.max(20, polyMaxY - polyMinY);
    for (let tries = 0; tries < 7; tries++) {
      let tx = polyMinX + Math.random() * spanX;
      let ty = polyMinY + Math.random() * spanY;
      if (!scatterAge && tries < 4 && Math.random() < 0.48) {
        tx -= regUx * spanX * 0.24;
        ty -= regUy * spanY * 0.24;
      }
      if (envAtPx(tx, ty) > 0.14) { sx = tx; sy = ty; break; }
    }
    const base = p * WP_TRAIL;
    for (let t = 0; t < WP_TRAIL; t++) {
      wpX[base + t] = sx;
      wpY[base + t] = sy;
    }
    wpLife[p] = 1.35 + Math.random() * 1.45;
    wpAge[p] = scatterAge ? Math.random() * wpLife[p] : 0;
  }

  function initWindPool() {
    for (let p = 0; p < MAX_WP; p++) spawnParticle(p, true);
    wpInited = true;
  }

  function getMaxFrame() {
    return (appData && Array.isArray(appData.mfTimes) && appData.mfTimes.length > 1) ? appData.mfTimes.length - 1 : 0;
  }

  function evalTimelineState(fVal) {
    if (!appData || !Array.isArray(appData.cities) || !appData.cities.length) return;
    ensureMapForecastFrames(appData);
    const cities = appData.cities;
    const nC = Math.min(MAX_C, cities.length);
    nCities = nC;
    const maxF = getMaxFrame();
    tlFloat = Math.max(0, Math.min(maxF, Number.isFinite(fVal) ? fVal : 0));
    const k0 = Math.floor(tlFloat), k1 = Math.min(maxF, k0 + 1), u = tlFloat - k0;

    let sumWx = 0, sumWy = 0, sumRainWx = 0, sumRainWy = 0, rainWeightSum = 0;
    let maxR = 0, maxAtmo = 0, cldSum = 0, wetCnt = 0;

    for (let i = 0; i < nC; i++) {
      const c = cities[i];
      const mf = c.mf;
      if (!Array.isArray(mf) || mf.length < (k1 + 1) * 7) {
        cTmp[i] = safeNum(c.temp, 18);
        cPop[i] = safeNum(c.pop, 0);
        cMm[i] = safeNum(c.precip, 0);
        cCld[i] = safeNum(c.cloud, 0);
        cWnd[i] = safeNum(c.wind, 8);
        cGst[i] = safeNum(c.gust, 12);
        const r = safeNum(c.wdir, 245) * DEG;
        cUx[i] = -Math.sin(r); cUy[i] = Math.cos(r);
        cWdir[i] = safeNum(c.wdir, 245);
      } else {
        const b0 = k0 * 7, b1 = k1 * 7;
        cTmp[i] = mf[b0] + (mf[b1] - mf[b0]) * u;
        cPop[i] = mf[b0 + 1] + (mf[b1 + 1] - mf[b0 + 1]) * u;
        cMm[i] = (mf[b0 + 2] + (mf[b1 + 2] - mf[b0 + 2]) * u) * 0.1;
        cCld[i] = mf[b0 + 3] + (mf[b1 + 3] - mf[b0 + 3]) * u;
        cWnd[i] = mf[b0 + 4] + (mf[b1 + 4] - mf[b0 + 4]) * u;
        cGst[i] = mf[b0 + 6] + (mf[b1 + 6] - mf[b0 + 6]) * u;

        const r0 = mf[b0 + 5] * DEG, r1 = mf[b1 + 5] * DEG;
        let ux = -Math.sin(r0) * (1 - u) - Math.sin(r1) * u;
        let uy = Math.cos(r0) * (1 - u) + Math.cos(r1) * u;
        const uLen = Math.hypot(ux, uy);
        if (uLen < 1e-4) {
          const dAng = ((r1 - r0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          const a = r0 + dAng * u;
          ux = -Math.sin(a); uy = Math.cos(a);
        } else {
          ux /= uLen; uy /= uLen;
        }
        cUx[i] = ux; cUy[i] = uy;
        cWdir[i] = ((Math.atan2(-ux, uy) * RAD) % 360 + 360) % 360;
      }

      const spdPx = 15 + Math.min(52, cWnd[i] * 1.18);
      cVx[i] = cUx[i] * spdPx;
      cVy[i] = cUy[i] * spdPx;

      const mmN = Math.min(1, cMm[i] / 2.6);
      const popVal = tlFloat < 0.04 ? Math.min(cPop[i], cMm[i] > 0.04 ? 100 : safeNum(c.hourly?.[0]?.p, cPop[i])) : cPop[i];
      const popN = popVal >= 20 ? Math.pow((popVal - 20) / 80, 1.18) : 0;
      const rI = Math.min(1, Math.max(mmN, popN * 0.84));
      const clI = Math.min(1, Math.max(cCld[i] * 0.01, rI * 0.88));
      cRainI[i] = rI;
      cCloudI[i] = clI;

      if (rI > maxR) maxR = rI;
      if (clI > maxAtmo) maxAtmo = clI;
      if (rI >= 0.28) wetCnt++;
      cldSum += clI;

      const wSpd = Math.max(3, cWnd[i]);
      sumWx += cUx[i] * wSpd;
      sumWy += cUy[i] * wSpd;
      if (rI > 0.12) {
        const rw = rI * wSpd;
        sumRainWx += cUx[i] * rw;
        sumRainWy += cUy[i] * rw;
        rainWeightSum += rw;
      }
    }

    const domX = rainWeightSum > 0.5 ? sumRainWx : sumWx;
    const domY = rainWeightSum > 0.5 ? sumRainWy : sumWy;
    const domLen = Math.hypot(domX, domY) || 1;
    regUx = domX / domLen;
    regUy = domY / domLen;
    entryDeg = ((Math.atan2(-regUx, regUy) * RAD) % 360 + 360) % 360;
    maxRainCur = maxR;
    maxAtmoCur = Math.max(maxR, maxAtmo);
    wetCountCur = wetCnt;
    return cldSum / Math.max(1, nC);
  }

  function buildTrackAndDays() {
    if (!appData || !Array.isArray(appData.mfTimes) || !appData.mfTimes.length || !appData.cities?.length) return;
    const times = appData.mfTimes;
    const maxF = Math.max(1, times.length - 1);
    const rangeEl = document.getElementById("fars-tl-range");
    if (rangeEl && rangeEl.max !== String(maxF)) rangeEl.max = String(maxF);

    const isLight = document.body.classList.contains("mode-light");
    const tSig = (appData.ts || 0) + ":" + times.length + ":" + (isLight ? "L" : "D");
    if (trackSig !== tSig) {
      trackSig = tSig;
      const trackEl = document.getElementById("fars-tl-track");
      if (trackEl) {
        const stops = [];
        const baseRgb = isLight ? "15,23,42" : "148,163,184";
        const baseA = isLight ? 0.13 : 0.22;
        const nStops = 16;
        for (let s = 0; s <= nStops; s++) {
          const k = Math.min(times.length - 1, Math.round((s / nStops) * maxF));
          let peak = 0, mean = 0;
          for (let i = 0; i < appData.cities.length; i++) {
            const mf = appData.cities[i].mf;
            if (!mf) continue;
            const pop = mf[k * 7 + 1] || 0;
            const mm = (mf[k * 7 + 2] || 0) * 0.1;
            const ri = Math.min(1, Math.max(mm / 2.6, pop >= 22 ? ((pop - 22) / 78) * 0.84 : 0));
            if (ri > peak) peak = ri;
            mean += ri;
          }
          mean /= Math.max(1, appData.cities.length);
          const mix = Math.min(1, peak * 0.62 + mean * 0.55);
          const pct = Math.round((s / nStops) * 100);
          if (mix > 0.12) {
            const a = (0.24 + mix * 0.64).toFixed(2);
            stops.push("rgba(56,189,248," + a + ") " + pct + "%");
          } else {
            stops.push("rgba(" + baseRgb + "," + baseA + ") " + pct + "%");
          }
        }
        trackEl.style.background = "linear-gradient(90deg," + stops.join(",") + ")";
      }
    }

    const selC = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
    const dSig = (appData.ts || 0) + ":" + times.length + ":" + lang;
    if (daysSig !== dSig) {
      daysSig = dSig;
      const daysWrap = document.getElementById("fars-tl-days");
      if (daysWrap) {
        const seen = new Set();
        const dayEntries = [];
        for (let k = 0; k < times.length; k++) {
          const dIdx = Number(String(times[k]).split("|")[0]) || 0;
          if (!seen.has(dIdx)) {
            seen.add(dIdx);
            dayEntries.push({ dIdx, frame: dayEntries.length === 0 ? 0 : k });
          }
        }
        const frag = document.createDocumentFragment();
        dayEntries.slice(0, 7).forEach(({ dIdx, frame }, entryIdx) => {
          const dy = selC.daily?.[dIdx];
          let lbl = dIdx === 0 ? (lang === "en" ? "Today" : "امروز") : dIdx === 1 ? (lang === "en" ? "Tom" : "فردا") : ("D" + (dIdx + 1));
          if (dy) {
            lbl = lang === "en"
              ? (dIdx === 1 ? "Tom" : String(dy.dayEn || lbl).slice(0, 3))
              : String(dy.dayFa || lbl);
          }
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "fars-tl-day" + (entryIdx === 0 ? " active" : "");
          btn.dataset.didx = String(dIdx);
          btn.textContent = lbl;
          btn.onclick = () => {
            triggerHaptic("select");
            setTimelineFloat(frame, false);
          };
          frag.appendChild(btn);
        });
        daysWrap.textContent = "";
        daysWrap.appendChild(frag);
        lastActiveDay = -1;
      }
    }
  }

  function syncDomReadouts(avgCloud) {
    if (!appData || !Array.isArray(appData.cities) || !appData.cities.length) return;
    const times = appData.mfTimes || [];
    const maxF = Math.max(1, times.length - 1);
    const isForecast = playing || tlFloat > 0.06;

    const tlBar = document.getElementById("fars-tl-bar");
    if (tlBar) tlBar.classList.toggle("is-forecast", isForecast);

    const pct = Math.max(0, Math.min(100, (tlFloat / maxF) * 100));
    const fillEl = document.getElementById("fars-tl-fill");
    const railEl = document.getElementById("fars-tl-rail");
    const rangeEl = document.getElementById("fars-tl-range");
    if (fillEl) fillEl.style.transform = "scaleX(" + (pct * 0.01).toFixed(4) + ")";
    if (railEl) railEl.style.transform = "translate3d(" + pct.toFixed(2) + "%,0,0)";
    if (rangeEl && !dragging && document.activeElement !== rangeEl) rangeEl.value = tlFloat.toFixed(2);

    // Format day + smoothly interpolated hour label
    const k0 = Math.min(times.length - 1, Math.floor(tlFloat));
    const rawSlot = String(times[k0] || "0|12:00").split("|");
    const baseDay = Number(rawSlot[0]) || 0;
    const baseHr = Number(String(rawSlot[1] || "12:00").slice(0, 2)) || 0;
    const addH = Math.floor((tlFloat - k0) * 3 + 0.02);
    const totH = baseHr + addH;
    const dispHr = ((totH % 24) + 24) % 24;
    const selIdx = Math.max(0, appData.cities.findIndex((x) => x.id === selectedCityId));
    const selC = appData.cities[selIdx] || appData.cities[0];
    const maxDayIdx = Math.max(0, (selC.daily?.length || 1) - 1);
    const effDay = Math.min(maxDayIdx, baseDay + Math.floor(totH / 24));

    if (effDay !== lastActiveDay) {
      lastActiveDay = effDay;
      document.querySelectorAll(".fars-tl-day").forEach((b) => b.classList.toggle("active", Number(b.dataset.didx) === effDay));
    }

    let timeStr;
    if (!isForecast) {
      timeStr = T("tlLive");
    } else {
      const dyObj = selC.daily?.[effDay];
      const dayName = dyObj ? (lang === "en" ? dyObj.dayEn : dyObj.dayFa) : (effDay === 0 ? T("now") : "");
      const hhStr = String(dispHr).padStart(2, "0") + ":00";
      timeStr = dayName + " • " + hhStr;
    }
    if (timeStr !== lastTimeStr) {
      lastTimeStr = timeStr;
      const tEl = document.getElementById("fars-tl-time-txt");
      if (tEl) tEl.textContent = timeStr;
    }

    const dirTxt = frontFromDirLabel(entryDeg);
    const en = lang === "en";
    let frontStr;
    if (wetCountCur >= 1) {
      if (maxRainCur >= 0.62 || wetCountCur >= 7) {
        frontStr = en ? ("Rain front from " + dirTxt + " • " + wetCountCur + " cities") : ("سامانه بارشی از " + dirTxt + " • " + wetCountCur + " شهر");
      } else {
        frontStr = en ? ("Showers from " + dirTxt + " • " + wetCountCur + (wetCountCur === 1 ? " city" : " cities")) : ("ورود بارش از " + dirTxt + " • " + wetCountCur + " شهر");
      }
    } else if ((avgCloud || 0) >= 0.40) {
      frontStr = en ? ("Cloud bands from " + dirTxt) : ("گذر سامانه ابری از " + dirTxt);
    } else {
      frontStr = en ? ("Calm sky • Flow from " + dirTxt) : ("جوی پایدار • جریان از " + dirTxt);
    }
    if (frontStr !== lastFrontStr) {
      lastFrontStr = frontStr;
      const fEl = document.getElementById("fars-tl-front");
      if (fEl) fEl.textContent = frontStr;
    }

    // Map bottom hint shows hit cities during active rainy forecast frames
    let hintStr = T("farsHint");
    if (isForecast && wetCountCur > 0) {
      const hitList = [];
      for (let i = 0; i < nCities; i++) {
        if (cRainI[i] >= 0.28) hitList.push({ i, r: cRainI[i] });
      }
      hitList.sort((a, b) => b.r - a.r);
      const topNames = hitList.slice(0, 3).map((x) => en ? appData.cities[x.i].en : appData.cities[x.i].name);
      const extra = hitList.length > 3 ? (en ? " +" + (hitList.length - 3) : " +" + (hitList.length - 3)) : "";
      hintStr = (en ? "Rain path: " : "در مسیر بارش: ") + topNames.join(en ? ", " : "، ") + extra;
    }
    if (hintStr !== lastHintStr) {
      lastHintStr = hintStr;
      const hEl = document.getElementById("lbl-fars-hint");
      if (hEl) hEl.textContent = hintStr;
    }

    // Update city dots & rain-hit rings without layout thrashing
    const ptsEl = document.getElementById("fars-map-pts");
    if (ptsEl && ptsEl.childElementCount === nCities) {
      const btns = ptsEl.children;
      for (let i = 0; i < nCities; i++) {
        const btn = btns[i];
        if (!btn) continue;
        const wetFlag = cRainI[i] >= 0.62 ? 2 : (cRainI[i] >= 0.28 ? 1 : 0);
        if (lastWetFlags[i] !== wetFlag) {
          lastWetFlags[i] = wetFlag;
          btn.classList.toggle("is-wet", wetFlag >= 1);
          btn.classList.toggle("is-heavy", wetFlag === 2);
        }
        const isSel = appData.cities[i].id === selectedCityId;
        const tint = isSel ? "" : (isForecast ? cityDotTintFromVals(cPop[i], cWnd[i], cCld[i]) : cityDotTintFromVals(appData.cities[i].pop, appData.cities[i].wind, appData.cities[i].cloud));
        if (lastDotTints[i] !== tint) {
          lastDotTints[i] = tint;
          const dot = btn.querySelector(".fars-map-dot");
          if (dot) dot.style.background = tint;
        }
      }
    }

    // Update selected city floating pill value & 3 wind stat pills
    const pillValStr = isForecast
      ? cityMetricLabelFromVals(cTmp[selIdx], cPop[selIdx], cWnd[selIdx], cCld[selIdx])
      : cityMetricLabelFromVals(selC.temp, selC.pop, selC.wind, selC.cloud);
    if (pillValStr !== lastPillVal) {
      lastPillVal = pillValStr;
      const pvEl = document.getElementById("fars-map-pill-val");
      if (pvEl) pvEl.textContent = pillValStr;
    }

    const wDirVal = isForecast ? cWdir[selIdx] : safeNum(selC.wdir, 0);
    const wSpdVal = isForecast ? Math.round(cWnd[selIdx]) : safeNum(selC.wind, 0);
    const wGstVal = isForecast ? Math.round(cGst[selIdx]) : safeNum(selC.gust, 0);
    const dirLbl = windDirLabel(wDirVal);
    const spdLbl = wSpdVal + " " + T("kmh");
    const gstLbl = wGstVal + " " + T("kmh");
    if (dirLbl !== lastDirStr) { lastDirStr = dirLbl; const el = document.getElementById("rs-dir-val"); if (el) el.textContent = dirLbl; }
    if (spdLbl !== lastSpdStr) { lastSpdStr = spdLbl; const el = document.getElementById("rs-spd-val"); if (el) el.textContent = spdLbl; }
    if (gstLbl !== lastGstStr) { lastGstStr = gstLbl; const el = document.getElementById("rs-gst-val"); if (el) el.textContent = gstLbl; }
    if (Math.abs(wDirVal - lastArrowDeg) >= 1.5) {
      lastArrowDeg = wDirVal;
      const rArrow = document.getElementById("rs-dir-arrow");
      if (rArrow) rArrow.style.transform = "rotate(" + Math.round(wDirVal) + "deg)";
    }
  }

  function drawFrontFrame(dt) {
    const cv = document.getElementById("fars-front-canvas");
    const stage = document.getElementById("fars-map-stage");
    if (!cv || !stage || !appData || !Array.isArray(appData.cities) || !appData.cities.length) return;

    const W = stage.clientWidth || 320;
    const H = stage.clientHeight || 308;
    const isLow = document.body.classList.contains("gfx-low");
    const isLight = document.body.classList.contains("mode-light");
    const dpr = Math.min(window.devicePixelRatio || 1, isLow ? 1 : 1.5);
    const tw = Math.round(W * dpr), th = Math.round(H * dpr);
    if (cv.width !== tw || cv.height !== th) { cv.width = tw; cv.height = th; }
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    rebuildSpatialGrid(W, H);
    if (!wpInited) initWindPool();

    const avgCloud = evalTimelineState(tlFloat);
    syncDomReadouts(avgCloud);

    // Smooth camera lift factor for ground shadow & slanted rain curtains
    camLift += (targetCamLift - camLift) * Math.min(1, dt > 0 ? dt * 7.5 : 1);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // 1. Evaluate 48x42 spatial weather front field (translucent cloud & rain bands)
    const hasOff = ensureOffscreen();
    const imgData = hasOff ? offImg.data : null;
    for (let gy = 0; gy < FG_H; gy++) {
      for (let gx = 0; gx < FG_W; gx++) {
        const idx = gy * FG_W + gx;
        const env = fgEnv[idx];
        const p4 = idx * 4;
        if (env < 0.008) {
          fgRain[idx] = 0; fgVx[idx] = regUx * 20; fgVy[idx] = regUy * 20;
          if (imgData) imgData[p4 + 3] = 0;
          continue;
        }
        const wBase = idx * MAX_C;
        let rI = 0, clI = 0, vx = 0, vy = 0;
        for (let i = 0; i < nCities; i++) {
          const w = fgW[wBase + i];
          rI += cRainI[i] * w;
          clI += cCloudI[i] * w;
          vx += cVx[i] * w;
          vy += cVy[i] * w;
        }
        fgRain[idx] = rI;
        fgVx[idx] = vx;
        fgVy[idx] = vy;

        if (!imgData) continue;
        if (rI < 0.04 && clI < 0.13) {
          imgData[p4 + 3] = 0;
          continue;
        }

        const vLen = Math.hypot(vx, vy) || 1;
        const lx = vx / vLen, ly = vy / vLen;
        const along = gx * lx + gy * ly;
        const across = -gx * ly + gy * lx;
        const band = 0.77 + 0.23 * Math.sin(along * 0.36 - advPhase * 2.15 + 0.82 * Math.sin(across * 0.19 + advPhase * 0.42));
        const wisp = 0.86 + 0.14 * Math.cos(along * 0.66 - advPhase * 3.05 - across * 0.23);
        const mod = band * wisp;

        const cEff = clI * mod;
        const rEff = rI * (0.82 + 0.26 * band);

        const cAlpha = cEff > 0.13 ? Math.min(0.32, (cEff - 0.13) * 0.38) : 0;
        const rAlpha = rEff > 0.05 ? Math.min(0.56, (rEff - 0.05) * 0.64) : 0;
        const totA = Math.min(0.60, cAlpha * (1 - rAlpha * 0.65) + rAlpha);
        if (totA < 0.01) {
          imgData[p4 + 3] = 0;
          continue;
        }

        const cr = isLight ? 104 : 216;
        const cg = isLight ? 122 : 230;
        const cb = isLight ? 146 : 248;

        // Rain palette shifts from soft sky-blue (light) -> luminous cyan-azure (mod) -> deep electric cobalt-cyan (heavy)
        const heavy = Math.max(0, Math.min(1, (rEff - 0.45) / 0.55));
        const rr = isLight ? Math.round(24 - heavy * 12) : Math.round(76 - heavy * 34);
        const rg = isLight ? Math.round(148 - heavy * 32) : Math.round(196 + heavy * 12);
        const rb = isLight ? Math.round(228 + heavy * 22) : Math.round(250 + heavy * 5);

        const rMix = totA > 0 ? Math.min(1, (rAlpha * 1.15) / totA) : 0;
        imgData[p4]     = Math.round(cr + (rr - cr) * rMix);
        imgData[p4 + 1] = Math.round(cg + (rg - cg) * rMix);
        imgData[p4 + 2] = Math.round(cb + (rb - cb) * rMix);
        imgData[p4 + 3] = Math.round(totA * env * 255);
      }
    }

    if (hasOff && maxAtmoCur > 0.12) {
      offCtx.putImageData(offImg, 0, 0);
      ctx.imageSmoothingEnabled = true;
      if (camLift > 0.08 && maxAtmoCur > 0.22) {
        ctx.save();
        ctx.globalAlpha = camLift * (isLight ? 0.14 : 0.22);
        ctx.drawImage(offCv, 2, camLift * 14, W, H);
        ctx.restore();
      }
      ctx.drawImage(offCv, 0, 0, W, H);
    }

    // 2. Subtle angled rain curtains under heavy rain cores in 3D / Front-Tilt camera modes
    if (camLift > 0.14 && maxRainCur >= 0.30) {
      ctx.beginPath();
      const dropLen = (7 + camLift * 10);
      const slantX = regUx * (3.5 + camLift * 4);
      for (let i = 0; i < nCities; i++) {
        const ri = cRainI[i];
        if (ri < 0.30) continue;
        const nDrops = ri >= 0.65 ? 5 : 3;
        const cx = cPx[i], cy = cPy[i];
        for (let d = 0; d < nDrops; d++) {
          const seed = i * 7.13 + d * 2.37;
          const cyc = (rainPhase * (1.2 + (d % 2) * 0.25) + seed) % 1;
          const ox = (Math.sin(seed * 3.1) * 13);
          const oy = -4 + cyc * 8 + Math.cos(seed * 1.9) * 4;
          const sx = cx + ox, sy = cy + oy;
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + slantX, sy + dropLen * (0.65 + ri * 0.35));
        }
      }
      ctx.strokeStyle = isLight ? "rgba(2,132,199," + (0.22 + camLift * 0.18).toFixed(2) + ")" : "rgba(125,211,252," + (0.26 + camLift * 0.22).toFixed(2) + ")";
      ctx.lineWidth = 1.05;
      ctx.lineCap = "round";
      ctx.stroke();
    }

    // 3. Directional wind flow streamlines across the 16 Fars cities (2 batched stroke passes)
    const wpCount = isLow ? 22 : MAX_WP;
    const stepDt = dt > 0 ? Math.min(0.05, dt) : 0.016;
    const flowBoost = playing ? 1.32 : 0.86;

    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      let hasSegs = false;
      for (let p = 0; p < wpCount; p++) {
        const base = p * WP_TRAIL;
        if (pass === 0 && dt >= 0) {
          wpAge[p] += stepDt * flowBoost;
          const hx = wpX[base], hy = wpY[base];
          const gx = Math.max(0, Math.min(FG_W - 1, Math.floor((hx / W) * FG_W)));
          const gy = Math.max(0, Math.min(FG_H - 1, Math.floor((hy / H) * FG_H)));
          const gIdx = gy * FG_W + gx;
          if (wpAge[p] >= wpLife[p] || fgEnv[gIdx] < 0.04) {
            spawnParticle(p, false);
          } else if (dt > 0) {
            for (let t = WP_TRAIL - 1; t > 0; t--) {
              wpX[base + t] = wpX[base + t - 1];
              wpY[base + t] = wpY[base + t - 1];
            }
            wpX[base] = hx + fgVx[gIdx] * stepDt * flowBoost;
            wpY[base] = hy + fgVy[gIdx] * stepDt * flowBoost;
          }
        }

        const hx = wpX[base], hy = wpY[base];
        const tx = wpX[base + WP_TRAIL - 1], ty = wpY[base + WP_TRAIL - 1];
        const segDx = hx - tx, segDy = hy - ty;
        const segLen = Math.hypot(segDx, segDy);
        if (segLen < 1.5) continue;

        const gx = Math.max(0, Math.min(FG_W - 1, Math.floor((hx / W) * FG_W)));
        const gy = Math.max(0, Math.min(FG_H - 1, Math.floor((hy / H) * FG_H)));
        const isWetStream = fgRain[gy * FG_W + gx] >= 0.24 ? 1 : 0;
        if (isWetStream !== pass) continue;

        const lifeFrac = wpAge[p] / Math.max(0.2, wpLife[p]);
        if (lifeFrac < 0.06 || lifeFrac > 0.94) continue;

        hasSegs = true;
        ctx.moveTo(wpX[base + WP_TRAIL - 1], wpY[base + WP_TRAIL - 1]);
        for (let t = WP_TRAIL - 2; t >= 0; t--) {
          ctx.lineTo(wpX[base + t], wpY[base + t]);
        }
        // Subtle directional chevron barb at streamline tip so entry direction is clear even when paused
        const ux = segDx / segLen, uy = segDy / segLen;
        const barb = 2.7;
        ctx.moveTo(hx - ux * barb - uy * 1.5, hy - uy * barb + ux * 1.5);
        ctx.lineTo(hx, hy);
      }
      if (hasSegs) {
        if (pass === 0) {
          ctx.strokeStyle = isLight ? "rgba(51,65,85,0.28)" : "rgba(226,232,240,0.29)";
          ctx.lineWidth = 1.1;
        } else {
          ctx.strokeStyle = isLight ? "rgba(2,132,199,0.52)" : "rgba(125,211,252,0.56)";
          ctx.lineWidth = 1.3;
        }
        ctx.stroke();
      }
    }
  }

  function updatePlayBtnUI() {
    const btn = document.getElementById("fars-tl-play");
    const ico = document.getElementById("fars-tl-play-ico");
    if (ico) ico.innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
    if (btn) {
      const lbl = T(playing ? "tlPause" : "tlPlay");
      btn.setAttribute("aria-label", lbl);
      btn.title = lbl;
    }
  }

  function shouldAnimate() {
    if (document.hidden || !document.body.classList.contains("map-open")) return false;
    if (document.body.classList.contains("scrubbing")) return false;
    return playing || dragging || Math.abs(targetCamLift - camLift) > 0.01;
  }

  function loop(ts) {
    if (!running) return;
    const dt = lastTs ? Math.min(0.064, (ts - lastTs) * 0.001) : 0.016;
    lastTs = ts;

    if (playing && !dragging) {
      const maxF = getMaxFrame();
      if (maxF > 0) {
        if (endHoldMs > 0) {
          endHoldMs -= dt * 1000;
          if (endHoldMs <= 0) { endHoldMs = 0; tlFloat = 0; }
        } else {
          // ~2.85 keyframes/sec (~8.5 forecast hours/sec -> full 7 days in ~18s)
          tlFloat += dt * 2.85;
          if (tlFloat >= maxF) {
            tlFloat = maxF;
            endHoldMs = 460;
          }
        }
      }
    }

    advPhase = (advPhase + dt * (playing ? 1.55 : 0.62)) % 628.318;
    rainPhase = (rainPhase + dt * 1.9) % 100;
    drawFrontFrame(dt);

    if (shouldAnimate()) {
      rafId = requestAnimationFrame(loop);
    } else {
      running = false;
      rafId = 0;
    }
  }

  function syncLoop() {
    if (shouldAnimate()) {
      if (!running) {
        running = true;
        lastTs = 0;
        rafId = requestAnimationFrame(loop);
      }
    } else {
      if (running) {
        running = false;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      }
      if (!document.hidden && activeTab === "today") drawFrontFrame(0);
    }
  }

  function setTimelineFloat(val, pausePlay = false) {
    if (pausePlay && playing) {
      playing = false;
      updatePlayBtnUI();
    }
    endHoldMs = 0;
    tlFloat = Math.max(0, Math.min(getMaxFrame(), Number.isFinite(val) ? val : 0));
    drawFrontFrame(0.016);
    syncLoop();
  }

  function togglePlay() {
    if (!playing && tlFloat >= getMaxFrame() - 0.05) tlFloat = 0;
    playing = !playing;
    endHoldMs = 0;
    updatePlayBtnUI();
    syncLoop();
  }

  function resetToNow() {
    playing = false;
    endHoldMs = 0;
    tlFloat = 0;
    updatePlayBtnUI();
    drawFrontFrame(0);
    syncLoop();
  }

  function bindControlsOnce() {
    const tlBar = document.getElementById("fars-tl-bar");
    if (!tlBar || tlBar.dataset.bound === "1") return;
    tlBar.dataset.bound = "1";

    document.getElementById("fars-tl-play")?.addEventListener("click", () => {
      triggerHaptic("light");
      togglePlay();
    });
    document.getElementById("fars-tl-now")?.addEventListener("click", () => {
      triggerHaptic("select");
      resetToNow();
    });

    const rangeEl = document.getElementById("fars-tl-range");
    if (rangeEl) {
      const startScrub = () => { dragging = true; tlBar.classList.add("is-scrubbing"); };
      const endScrub = () => {
        if (!dragging) return;
        dragging = false;
        tlBar.classList.remove("is-scrubbing");
        syncLoop();
      };
      rangeEl.addEventListener("pointerdown", startScrub, { passive: true });
      rangeEl.addEventListener("touchstart", startScrub, { passive: true });
      window.addEventListener("pointerup", endScrub, { passive: true });
      window.addEventListener("pointercancel", endScrub, { passive: true });
      window.addEventListener("touchend", endScrub, { passive: true });
      rangeEl.addEventListener("input", () => {
        setTimelineFloat(Number(rangeEl.value), false);
      });
    }

    document.querySelectorAll(".fars-cam-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const mode = btn.dataset.cam;
        if (!FARS_CAM_MODES.includes(mode) || mode === farsCamMode) return;
        farsCamMode = mode;
        safeStorageSet("tf_map_cam", mode);
        triggerHaptic("select");
        syncFarsCamUI();
        targetCamLift = mode === "front" ? 1 : mode === "3d" ? 0.48 : 0;
        syncLoop();
      });
    });

    if (typeof IntersectionObserver === "function") {
      const cardEl = document.getElementById("fars-cities-card");
      if (cardEl) {
        const io = new IntersectionObserver((entries) => {
          if (entries[0]) {
            cardVisible = entries[0].isIntersecting;
            syncLoop();
          }
        }, { threshold: 0.04 });
        io.observe(cardEl);
      }
    }
    document.addEventListener("visibilitychange", syncLoop);
  }

  return {
    refreshUI() {
      try {
        bindControlsOnce();
        syncFarsCamUI();
        updatePlayBtnUI();
        lastTimeStr = ""; lastFrontStr = ""; lastHintStr = ""; lastPillVal = "";
        lastSpdStr = ""; lastGstStr = ""; lastDirStr = "";
        lastDotTints.fill("");
        daysSig = "";
        buildTrackAndDays();
        drawFrontFrame(0);
        syncLoop();
      } catch {}
    },
    onThemeChange() {
      try {
        trackSig = "";
        lastDotTints.fill("");
        buildTrackAndDays();
        drawFrontFrame(0);
      } catch {}
    },
    onResize() {
      try {
        gridSig = "";
        drawFrontFrame(0);
      } catch {}
    },
    syncLoop() {
      try { syncLoop(); } catch {}
    },
    isForecastActive() { return playing || tlFloat > 0.06; },
    getCityState(cityId) {
      if (!appData || !Array.isArray(appData.cities)) return null;
      const idx = appData.cities.findIndex((x) => x.id === cityId);
      if (idx < 0 || idx >= nCities) return null;
      return { tmp: cTmp[idx], pop: cPop[idx], mm: cMm[idx], cld: cCld[idx], wnd: cWnd[idx], gst: cGst[idx], wdir: cWdir[idx] };
    }
  };
})();

function renderFarsCitiesCard() {
  try {
    const stage = document.getElementById("fars-map-stage");
    const ptsEl = document.getElementById("fars-map-pts");
    const pillEl = document.getElementById("fars-map-pill");
    if (!stage || !ptsEl || !pillEl || !appData || !Array.isArray(appData.cities)) return;
    syncFarsCamUI();
    drawFarsReliefBase(false);

    if (stage.dataset.npBound !== "1") {
      stage.dataset.npBound = "1";
      stage.addEventListener("click", (e) => {
        if (!appData || !Array.isArray(appData.cities)) return;
        if (!e || (e.clientX === 0 && e.clientY === 0)) return;
        if (e.target && e.target.closest && e.target.closest(".fars-cam-seg")) return;
        const btns = ptsEl.querySelectorAll(".fars-map-pt");
        let bestId = "", bestD = 30;
        btns.forEach((b) => {
          const r = b.getBoundingClientRect ? b.getBoundingClientRect() : null;
          if (!r || !r.width) return;
          const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.5;
          const d = Math.hypot(cx - e.clientX, cy - e.clientY);
          if (d < bestD) { bestD = d; bestId = b.dataset.id || ""; }
        });
        if (bestId && bestId !== selectedCityId) {
          triggerHaptic("select");
          renderCity(bestId);
        }
      });
    }

    const W = stage.clientWidth || 320;
    const H = stage.clientHeight || 308;
    const isLight = document.body.classList.contains("mode-light");
    const ptsSig = W + "x" + H + "|" + cityMetricMode + "|" + lang + "|" + (isLight ? "L" : "D") + "|" + (appData.ts || 0) + "|" + appData.cities.length;
    let selPos = null, selCity = null;

    if (lastFarsPtsSig === ptsSig && ptsEl.childElementCount === appData.cities.length) {
      const btns = ptsEl.querySelectorAll(".fars-map-pt");
      appData.cities.forEach((c, idx) => {
        const isSel = c.id === selectedCityId;
        if (isSel) { selPos = projectFarsLL(c.lat, c.lon, W, H); selCity = c; }
        const btn = btns[idx];
        if (!btn) return;
        btn.classList.toggle("active", isSel);
        const dot = btn.querySelector(".fars-map-dot");
        if (dot) dot.style.background = isSel ? "" : cityDotTint(c);
      });
    } else {
      lastFarsPtsSig = ptsSig;
      const frag = document.createDocumentFragment();
      appData.cities.forEach((c) => {
        const pos = projectFarsLL(c.lat, c.lon, W, H);
        const isSel = c.id === selectedCityId;
        const lbl = lang === "en" ? c.en : c.name;
        const valText = cityMetricLabel(c);
        if (isSel) { selPos = pos; selCity = c; }

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fars-map-pt" + (isSel ? " active" : "");
        btn.dataset.id = c.id;
        btn.style.left = ((pos.x / W) * 100).toFixed(2) + "%";
        btn.style.top = ((pos.y / H) * 100).toFixed(2) + "%";
        btn.setAttribute("aria-label", lbl + " " + valText);
        btn.title = lbl + " • " + valText;

        const ring = document.createElement("span");
        ring.className = "fars-map-ring";
        ring.setAttribute("aria-hidden", "true");
        btn.appendChild(ring);

        const dot = document.createElement("span");
        dot.className = "fars-map-dot";
        if (!isSel) dot.style.background = cityDotTint(c);
        btn.appendChild(dot);

        btn.onclick = (e) => {
          if (e && e.detail > 0 && stage.dataset.npBound === "1" && (e.clientX || e.clientY)) return;
          if (e && e.stopPropagation) e.stopPropagation();
          if (c.id === selectedCityId) return;
          triggerHaptic("select");
          renderCity(c.id);
        };
        frag.appendChild(btn);
      });

      ptsEl.textContent = "";
      ptsEl.appendChild(frag);
    }

    if (selCity && selPos) {
      const selName = lang === "en" ? selCity.en : selCity.name;
      const selVal = cityMetricLabel(selCity);
      pillEl.textContent = "";
      const nSpan = document.createElement("span"); nSpan.textContent = selName;
      const sep = document.createElement("span"); sep.style.opacity = "0.55"; sep.textContent = "•";
      const vSpan = document.createElement("span"); vSpan.className = "t-ltr"; vSpan.id = "fars-map-pill-val"; vSpan.textContent = selVal;
      pillEl.append(nSpan, sep, vSpan);

      const pw = pillEl.offsetWidth || 92;
      const ph = pillEl.offsetHeight || 26;
      const placeBelow = selPos.y < (ph + 44);
      const px = Math.max(8, Math.min(W - pw - 8, selPos.x - pw * 0.5));
      const py = placeBelow ? Math.min(H - ph - 36, selPos.y + 13) : Math.max(8, selPos.y - ph - 13);
      pillEl.style.setProperty("--px", px.toFixed(1) + "px");
      pillEl.style.setProperty("--py", py.toFixed(1) + "px");
      pillEl.style.opacity = "1";
    } else {
      pillEl.style.opacity = "0";
    }

    if (FarsFrontEngine) FarsFrontEngine.refreshUI();
  } catch {}
}

let farsMapHydrated = false, farsMapObs = null;
function scheduleFarsMapRender(immediate = false) {
  try {
    if (!document.body.classList.contains("map-open")) return;
    if (immediate || farsMapHydrated) {
      farsMapHydrated = true;
      renderFarsCitiesCard();
    }
  } catch {}
}

document.querySelectorAll(".cm-tab").forEach((b) => b.addEventListener("click", () => {
  if (!CITY_MODES.includes(b.dataset.cmode)) return;
  cityMetricMode = b.dataset.cmode;
  triggerHaptic("light");
  syncCityModeTabs();
  scheduleFarsMapRender(true);
}));
let farsResizeTimer = 0, lastStageW = 0, lastStageH = 0;
function handleFarsMapResize() {
  clearTimeout(farsResizeTimer);
  farsResizeTimer = setTimeout(() => {
    const st = document.getElementById("fars-map-stage");
    if (!st || !appData || !document.body.classList.contains("map-open")) return;
    const sw = st.clientWidth || 0, sh = st.clientHeight || 0;
    if (sw < 40 || sh < 40) return;
    if (farsMapHydrated || sw !== lastStageW || sh !== lastStageH) {
      lastStageW = sw; lastStageH = sh;
      farsMapHydrated = true;
      renderFarsCitiesCard();
      if (FarsFrontEngine) FarsFrontEngine.onResize();
    }
  }, 80);
}
window.addEventListener("resize", handleFarsMapResize, { passive: true });
try {
  const _farsStageEl = document.getElementById("fars-map-stage");
  if (_farsStageEl && typeof ResizeObserver === "function") {
    new ResizeObserver(handleFarsMapResize).observe(_farsStageEl);
  }
} catch {}
syncCityModeTabs();
syncFarsCamUI();

function renderMini30dChart(c) {
  const svg = document.getElementById("hist-mini-svg");
  if (!svg) return;
  const pts = [];
  for (let i=0;i<14;i++) pts.push((10+(i/13)*300).toFixed(1)+","+(28+Math.sin(i*0.65+(c.temp||5))*14).toFixed(1));
  svg.innerHTML = '<line x1="10" y1="28" x2="310" y2="28" stroke="currentColor" opacity="0.25" stroke-dasharray="4 4"/><polyline points="'+pts.join(" ")+'" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round"/>';
}

const histModal = document.getElementById("hist-modal");
document.getElementById("h30-close-x")?.addEventListener("click", () => setModalOpen(histModal, false));
histModal?.addEventListener("click", (e) => { if (e.target === histModal) setModalOpen(histModal, false); });

function renderHistoryModal(hData, selectedIdx) {
  const days = Array.isArray(hData?.days) ? hData.days : []; if (!days.length) return;
  const isInitial = typeof selectedIdx !== "number";
  const prevChips = document.getElementById("h30-chips"), prevScroll = (!isInitial && prevChips) ? prevChips.scrollLeft : null;
  const idx = isInitial ? days.length - 1 : Math.max(0, Math.min(days.length - 1, selectedIdx)), en = lang === "en";

  document.getElementById("h30-title").textContent = (en ? "Last 30 days • " : "روند ۳۰ روز گذشته • ") + String(en ? hData.cityEn : hData.cityFa);
  const subEl = document.getElementById("h30-sub"); subEl.textContent = "";
  const avgAnom = safeNum(hData.avgAnom, 0);
  const anomSpan = document.createElement("span"); anomSpan.className = "t-ltr"; anomSpan.textContent = (avgAnom > 0 ? "+" : "") + avgAnom + "°";
  subEl.append(en ? "Avg anomaly: " : "میانگین انحراف: ", anomSpan);

  const minT = Math.min(...days.map((d) => safeNum(d.lo, 0))) - 2, maxT = Math.max(...days.map((d) => safeNum(d.hi, 0))) + 2, spanT = Math.max(1, maxT - minT);
  const W = 340, H = 165, padL = 28, padR = 10, padT = 14, padB = 22, cw = W - padL - padR, ch = H - padT - padB;
  const xOf = (i) => padL + (i / Math.max(1, days.length - 1)) * cw, yOf = (t) => padT + (1 - (t - minT) / spanT) * ch;
  const hiPts = days.map((d, i) => xOf(i).toFixed(1) + "," + yOf(safeNum(d.hi, 0)).toFixed(1)).join(" ");
  const loPts = days.map((d, i) => xOf(i).toFixed(1) + "," + yOf(safeNum(d.lo, 0)).toFixed(1)).join(" ");
  const areaPts = hiPts + " " + days.slice().reverse().map((d, ri) => xOf(days.length - 1 - ri).toFixed(1) + "," + yOf(safeNum(d.lo, 0)).toFixed(1)).join(" ");
  const selD = days[idx], selX = xOf(idx).toFixed(1), selY = yOf(safeNum(selD.hi, 0)).toFixed(1), maxPr = Math.max(5, ...days.map((d) => safeNum(d.pr, 0)));
  let barsSvg = "";
  days.forEach((d, i) => { const pr = safeNum(d.pr, 0); if (pr > 0) { const bh = Math.max(3, (pr / maxPr) * 28); barsSvg += '<rect x="'+(xOf(i)-2.5).toFixed(1)+'" y="'+(H-padB-bh).toFixed(1)+'" width="5" height="'+bh.toFixed(1)+'" rx="2" fill="#60a5fa" opacity="0.7"/>'; } });

  const selAnom = safeNum(selD.anom, 0);
  document.getElementById("h30-body").innerHTML =
    '<div class="h30-chart-wrap"><svg class="h30-svg" viewBox="0 0 '+W+' '+H+'">' +
      '<text x="2" y="'+(padT+4)+'" direction="ltr" unicode-bidi="bidi-override" fill="currentColor" opacity="0.55" font-size="9">'+escHtml(fmtTempText(maxT))+'</text>' +
      '<text x="2" y="'+(H-padB)+'" direction="ltr" unicode-bidi="bidi-override" fill="currentColor" opacity="0.55" font-size="9">'+escHtml(fmtTempText(minT))+'</text>' +
      '<line x1="'+padL+'" y1="'+yOf(safeNum(hData.usualHigh, 15)).toFixed(1)+'" x2="'+(W-padR)+'" y2="'+yOf(safeNum(hData.usualHigh, 15)).toFixed(1)+'" stroke="currentColor" opacity="0.32" stroke-dasharray="4 4"/>' +
      barsSvg + '<polygon points="'+areaPts+'" fill="#60a5fa" opacity="0.16"/><polyline points="'+loPts+'" fill="none" stroke="currentColor" opacity="0.45" stroke-width="1.5"/><polyline points="'+hiPts+'" fill="none" stroke="#60a5fa" stroke-width="2.2"/><line x1="'+selX+'" y1="'+padT+'" x2="'+selX+'" y2="'+(H-padB)+'" stroke="#93c5fd" opacity="0.45"/><circle cx="'+selX+'" cy="'+selY+'" r="4.5" fill="#60a5fa" stroke="#fff" stroke-width="1.6"/>' +
    '</svg></div><div class="h30-days-scroll" id="h30-chips"></div>' +
    '<div class="h30-detail-card"><div style="font-weight:700;font-size:13.5px">'+escHtml(en?selD.fullEn:selD.fullFa)+'</div><div class="h30-detail-grid">' +
      '<div><span style="opacity:0.7">'+(en?"High":"بیشینه")+'</span><br><b class="t-ltr">'+escHtml(fmtTempText(selD.hi))+'</b></div>' +
      '<div><span style="opacity:0.7">'+(en?"Low":"کمینه")+'</span><br><b class="t-ltr">'+escHtml(fmtTempText(selD.lo))+'</b></div>' +
      '<div><span style="opacity:0.7">'+(en?"Usual":"معمول")+'</span><br><b class="t-ltr">'+escHtml(fmtTempText(selD.usual))+'</b></div>' +
      '<div><span style="opacity:0.7">'+(en?"Anomaly":"انحراف")+'</span><br><b class="t-ltr">'+(selAnom>0?"+":"")+selAnom+'°</b></div>' +
      '<div><span style="opacity:0.7">'+(en?"Rain":"بارش")+'</span><br><b class="t-ltr">'+safeNum(selD.pr,0)+' mm</b></div>' +
    '</div></div>' +
    '<div class="h30-stat-row">' +
      '<div class="h30-stat-box"><span style="opacity:0.7">'+(en?"Warmest":"گرم‌ترین روز")+'</span><br><b class="t-ltr" style="font-size:17px">'+escHtml(fmtTempText(hData.warmest?.temp))+'</b><br><span style="opacity:0.75">'+escHtml(en?hData.warmest?.labelEn:hData.warmest?.labelFa)+'</span></div>' +
      '<div class="h30-stat-box"><span style="opacity:0.7">'+(en?"Coolest":"سردترین روز")+'</span><br><b class="t-ltr" style="font-size:17px">'+escHtml(fmtTempText(hData.coolest?.temp))+'</b><br><span style="opacity:0.75">'+escHtml(en?hData.coolest?.labelEn:hData.coolest?.labelFa)+'</span></div>' +
    '</div><div class="h30-stat-box" style="margin-top:8px;display:flex;justify-content:space-between"><span>'+(en?"Total rain":"مجموع بارش ۳۰ روزه")+'</span><b class="t-ltr">'+safeNum(hData.totalRain,0)+' mm</b></div>';

  const cwEl = document.getElementById("h30-chips");
  const chipFrag = document.createDocumentFragment();
  days.forEach((d, i) => { const b = document.createElement("button"); b.type="button"; b.className="h30-chip"+(i===idx?" active":""); b.textContent=String(en?d.labelEn:d.labelFa); b.onclick=()=>renderHistoryModal(hData,i); chipFrag.appendChild(b); });
  cwEl.appendChild(chipFrag);
  bindHorizontalDragWheel(cwEl);
  if (prevScroll !== null) cwEl.scrollLeft = prevScroll; else cwEl.scrollLeft = cwEl.scrollWidth;
}

async function open30DayHistory() {
  setModalOpen(citySheet, false); setModalOpen(menuSheet, false); setModalOpen(histModal, true);
  document.getElementById("h30-body").textContent = lang === "en" ? "Loading 30-day archive..." : "در حال دریافت آرشیو واقعی ۳۰ روزه...";
  if (historyCache[selectedCityId]) { renderHistoryModal(historyCache[selectedCityId]); return; }
  try {
    const res = await fetch("/api/history?city=" + encodeURIComponent(selectedCityId), { headers: { "X-Page-Token": PAGE_TOKEN } });
    const json = await res.json();
    if (res.ok && json && Array.isArray(json.days) && json.days.length) { historyCache[selectedCityId] = json; renderHistoryModal(json); }
    else document.getElementById("h30-body").textContent = lang === "en" ? "Archive unavailable." : "دریافت آرشیو انجام نشد.";
  } catch { document.getElementById("h30-body").textContent = lang === "en" ? "Network error." : "خطا در ارتباط."; }
}
document.getElementById("city-30d-btn")?.addEventListener("click", open30DayHistory);
document.getElementById("desk-30d-btn")?.addEventListener("click", open30DayHistory);
document.getElementById("menu-30d-btn")?.addEventListener("click", open30DayHistory);

function renderActivities(c, activeScene) {
  const en = lang === "en", rainy = ["drizzle","rain","heavy-rain","storm","hail","sleet"].includes(activeScene) || c.pop >= 55;
  document.getElementById("act-umbrella").textContent = rainy ? (en?"Yes, bring an umbrella":"بله، احتمال بارش بالاست؛ چتر همراه داشته باشید") : (en?"No umbrella needed":"خیر، فعلاً نیازی به چتر نیست");
  const allHours = (Array.isArray(c.hourly) ? c.hourly : []).slice(0, 10);
  const outdoorLbl = document.getElementById("lbl-outdoor-q");
  if (outdoorLbl) outdoorLbl.textContent = en ? "Clothing & Best Outdoor Hours" : "پوشش و بهترین ساعات بیرون‌رفتن";
  const outdoorTxt = document.getElementById("act-outdoor-txt");
  if (outdoorTxt) {
    const goodHrs = allHours.filter((h) => safeNum(h.p, 0) < 35 && safeNum(h.w, 0) < 30);
    const winHtml = goodHrs.length >= 2
      ? (ltrHtml(goodHrs[0].t) + (en ? " – " : " تا ") + ltrHtml(goodHrs[goodHrs.length - 1].t))
      : (goodHrs.length === 1 ? ltrHtml(goodHrs[0].t) : escHtml(en ? "Limited today" : "محدود"));
    outdoorTxt.innerHTML = escHtml(getClothingTip(c, activeScene)) + " • " + winHtml;
  }
  const list = document.getElementById("activities-list");
  const frag = document.createDocumentFragment();
  [
    { name:en?"Best time for a run":"پیاده‌روی و دویدن", calc:(h)=>Math.max(0,Math.min(10,10-(safeNum(h.p,0)>=60?6:safeNum(h.p,0)>=30?3:0)-(safeNum(h.tmp,15)<4||safeNum(h.tmp,15)>34?4:0)-(safeNum(c.aqi,45)>150?5:0))) },
    { name:en?"Best time for a ride":"دوچرخه‌سواری", calc:(h)=>Math.max(0,Math.min(10,10-(safeNum(h.p,0)>=50?7:safeNum(h.p,0)>=25?3:0)-(safeNum(h.w,0)>28?4:safeNum(h.w,0)>18?2:0))) },
    { name:en?"Hang the laundry?":"پهن کردن لباس", calc:(h)=>Math.max(0,Math.min(10,10-(safeNum(h.p,0)>=40?8:safeNum(h.p,0)>=20?4:0)-(safeNum(c.hum,40)>78?3:0))) },
  ].forEach((act) => {
    const hours = allHours;
    if (!hours.length) return;
    const scores = hours.map((h) => act.calc(h)), curScore = scores[0] ?? 5, maxScore = Math.max(...scores);
    const firstBest = scores.findIndex((s) => s >= Math.max(6, maxScore - 1));
    let lastBest = firstBest;
    if (firstBest >= 0) {
      for (let k = firstBest; k < scores.length; k++) {
        if (scores[k] >= Math.max(6, maxScore - 1)) lastBest = k; else break;
      }
    }
    const bestWinHtml = firstBest >= 0 && lastBest > firstBest
      ? (escHtml(en ? "Best window: " : "بهترین زمان: ") + ltrHtml(hours[firstBest].t) + (en ? " – " : " تا ") + ltrHtml(hours[lastBest].t))
      : (escHtml(en ? "Best at: " : "بهترین ساعت: ") + ltrHtml(hours[scores.indexOf(maxScore)]?.t || ""));
    const statusHtml = curScore >= 7
      ? escHtml(en ? "Great conditions" : "شرایط عالی است")
      : curScore >= 4
        ? escHtml(en ? "Fair conditions" : "شرایط متوسط")
        : escHtml(en ? "Not great right now" : "فعلاً مناسب نیست");
    const card = document.createElement("div"); card.className = "act-card";
    card.innerHTML =
      '<div class="act-top"><div><div class="act-title">'+escHtml(act.name)+'</div><div class="act-status">'+statusHtml+'</div></div><div class="act-score ltr-num t-ltr">'+curScore+'/10</div></div>' +
      '<div class="act-best-pill">'+bestWinHtml+'</div>' +
      '<div class="act-dots">' + scores.map((s) => '<div class="act-dot" style="height:'+(8+Math.round((s/10)*18))+'px;background:'+(s>=7?"#34d399":s>=4?"#fbbf24":"#f97316")+'"></div>').join("") + '</div>' +
      '<div class="act-times"><span class="ltr-num">'+escHtml(hours[0]?.t||"")+'</span><span class="ltr-num">'+escHtml(hours[Math.floor(hours.length/2)]?.t||"")+'</span><span class="ltr-num">'+escHtml(hours[hours.length-1]?.t||"")+'</span></div>';
    frag.appendChild(card);
  });
  list.textContent = "";
  list.appendChild(frag);
}

let lastAstroSig = "";
function getTehranDayIndex(ms) {
  return Math.floor((ms + 3.5 * 3600000) / 86400000);
}
function buildUpcomingAstroEvents(nowMs, en) {
  const synodic = 29.53058867;
  const age = (((nowMs - Date.UTC(2000, 0, 6, 18, 14, 0)) / 86400000) % synodic + synodic) % synodic;
  const todayDay = getTehranDayIndex(nowMs);
  let faDateFmt = null, enDateFmt = null;
  try {
    faDateFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", { day: "numeric", month: "long", timeZone: "Asia/Tehran" });
    enDateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "Asia/Tehran" });
  } catch {}
  const fmtEvDate = (ts, subFa, subEn) => {
    const dt = new Date(ts);
    const dFa = faDateFmt ? faDateFmt.format(dt) : dt.toISOString().slice(0, 10);
    const dEn = enDateFmt ? enDateFmt.format(dt) : dt.toISOString().slice(0, 10);
    return {
      dateFa: subFa ? (dFa + " • " + subFa) : dFa,
      dateEn: subEn ? (dEn + " • " + subEn) : dEn
    };
  };

  const candidates = [];
  // 1. Dynamically computed upcoming Full Moon & New Moon
  const fullDelta = Math.abs(age - 14.7653) < 0.45 ? 0 : (((14.7653 - age) % synodic + synodic) % synodic);
  const newDelta = (age < 0.45 || (synodic - age) < 0.45) ? 0 : (((synodic - age) % synodic + synodic) % synodic);
  const fullTs = nowMs + fullDelta * 86400000;
  const newTs = nowMs + newDelta * 86400000;
  const fDates = fmtEvDate(fullTs, "روشنایی کامل ماه", "Peak lunar fullness");
  candidates.push({ ts: fullTs, nameFa: "ماه کامل (بدر)", nameEn: "Full Moon", dateFa: fDates.dateFa, dateEn: fDates.dateEn });
  const nDates = fmtEvDate(newTs, "بهترین شب رصد ستارگان", "Best night for stargazing");
  candidates.push({ ts: newTs, nameFa: "ماه نو (محاق)", nameEn: "New Moon", dateFa: nDates.dateFa, dateEn: nDates.dateEn });

  // 2. Rolling 12-month astronomical calendar (Equinoxes, Solstices & 8 major annual meteor showers)
  const annual = [
    { m: 0, d: 3, nameFa: "بارش شهابی ربعی", nameEn: "Quadrantids Meteor Shower", subFa: "اوج بارش شهابی", subEn: "Peak meteor shower" },
    { m: 2, d: 20, nameFa: "اعتدال بهاری (نوروز)", nameEn: "Vernal Equinox (Nowruz)", subFa: "برابری شب و روز", subEn: "Equal day & night" },
    { m: 3, d: 22, nameFa: "بارش شهابی شلیاقی", nameEn: "Lyrids Meteor Shower", subFa: "شهاب‌های سریع بهاری", subEn: "Spring meteor peak" },
    { m: 4, d: 6, nameFa: "بارش شهابی اتا دلوی", nameEn: "Eta Aquariids Shower", subFa: "بقایای دنباله‌دار هالی", subEn: "Halley's Comet debris" },
    { m: 5, d: 21, nameFa: "انقلاب تابستانی", nameEn: "Summer Solstice", subFa: "بلندترین روز سال", subEn: "Longest day of year" },
    { m: 7, d: 12, nameFa: "بارش شهابی برساوشی", nameEn: "Perseids Meteor Shower", subFa: "درخشان‌ترین بارش سال", subEn: "Brightest annual shower" },
    { m: 8, d: 22, nameFa: "اعتدال پاییزی", nameEn: "Autumnal Equinox", subFa: "آغاز فصل پاییز", subEn: "Start of autumn" },
    { m: 9, d: 21, nameFa: "بارش شهابی جباری", nameEn: "Orionids Meteor Shower", subFa: "شهاب‌های پاییزی", subEn: "Autumn meteor peak" },
    { m: 10, d: 17, nameFa: "بارش شهابی اسدی", nameEn: "Leonids Meteor Shower", subFa: "شهاب‌های تندرو", subEn: "Fast meteor shower" },
    { m: 11, d: 14, nameFa: "بارش شهابی جوزایی", nameEn: "Geminids Meteor Shower", subFa: "پربارترین بارش زمستانی", subEn: "Richest winter shower" },
    { m: 11, d: 21, nameFa: "انقلاب زمستانی (شب یلدا)", nameEn: "Winter Solstice (Yalda)", subFa: "بلندترین شب سال", subEn: "Longest night of year" },
    { m: 11, d: 22, nameFa: "بارش شهابی دب اصغری", nameEn: "Ursids Meteor Shower", subFa: "بارش شهابی دی‌ماه", subEn: "Winter solstice shower" }
  ];
  const baseYear = new Date(nowMs + 3.5 * 3600000).getUTCFullYear();
  [baseYear, baseYear + 1].forEach((yr) => {
    annual.forEach((ev) => {
      const ts = Date.UTC(yr, ev.m, ev.d, 16, 0);
      const diffDays = getTehranDayIndex(ts) - todayDay;
      if (diffDays >= 0 && diffDays <= 366) {
        const dtLbl = fmtEvDate(ts, ev.subFa, ev.subEn);
        candidates.push({ ts, diffDays, nameFa: ev.nameFa, nameEn: ev.nameEn, dateFa: dtLbl.dateFa, dateEn: dtLbl.dateEn });
      }
    });
  });

  return candidates
    .map((ev) => ({ ...ev, diffDays: typeof ev.diffDays === "number" ? ev.diffDays : Math.max(0, getTehranDayIndex(ev.ts) - todayDay) }))
    .filter((ev) => ev.diffDays >= 0)
    .sort((a, b) => a.ts - b.ts)
    .slice(0, 5);
}

function renderAstro(c) {
  const en = lang === "en";
  const srText = c.sr || "06:45", ssText = c.ss || "17:05";
  const nowMs = Date.now();
  const astroSig = (c.id || "") + "|" + lang + "|" + srText + "|" + ssText + "|" + safeNum(c.cloud, 0) + "|" + safeNum(c.dust, 0) + "|" + Math.floor(nowMs / 60000);
  if (astroSig === lastAstroSig) return;
  lastAstroSig = astroSig;

  const srF = parseHHMMToFloat(srText, 6.75), ssF = parseHHMMToFloat(ssText, 17.08);
  const nowH = getCurrentTehranHourFloat();
  const isDay = nowH >= srF && nowH < ssF;
  const daySpan = Math.max(1, ssF - srF);
  const nightSpan = Math.max(1, 24 - daySpan);
  const arcProg = isDay
    ? Math.max(0, Math.min(1, (nowH - srF) / daySpan))
    : Math.max(0, Math.min(1, ((((nowH - ssF) % 24) + 24) % 24) / nightSpan));
  const arcPct = Math.round(arcProg * 100);
  const hrsLeft = isDay ? Math.max(0, ssF - nowH) : Math.max(0, (((srF - nowH) % 24) + 24) % 24);
  const remH = Math.floor(hrsLeft), remM = Math.round((hrsLeft - remH) * 60);
  const remHtml = en ? ltrHtml(remH + "h " + remM + "m") : (ltrHtml(remH) + " ساعت و " + ltrHtml(remM) + " دقیقه");

  const phasePill = document.getElementById("astro-phase-pill");
  const phaseTxt = document.getElementById("astro-phase-txt");
  const progFill = document.getElementById("astro-progress-fill");
  const pctEl = document.getElementById("astro-arc-pct");
  const nextEl = document.getElementById("astro-next-lbl");
  if (phasePill) phasePill.classList.toggle("is-night", !isDay);
  if (phaseTxt) phaseTxt.textContent = isDay ? (en ? "Daytime" : "روشنایی روز") : (en ? "Nighttime" : "آسمان شب");
  if (progFill) { progFill.classList.toggle("is-night", !isDay); progFill.style.width = arcPct + "%"; }
  if (pctEl) pctEl.innerHTML = ltrHtml(arcPct + "%");
  if (nextEl) nextEl.innerHTML = isDay
    ? (en ? "Sunset in " + remHtml : remHtml + " تا غروب")
    : (en ? "Sunrise in " + remHtml : remHtml + " تا طلوع");

  // Build crisp SVG solar / lunar arc
  const arcSvg = document.getElementById("astro-arc-svg");
  if (arcSvg) {
    const x0 = 28, x1 = 312, baseY = 112, peakH = 82;
    const ptAt = (t) => ({ x: x0 + t * (x1 - x0), y: baseY - Math.sin(t * Math.PI) * peakH });
    const buildPath = (tEnd) => {
      const steps = 24;
      let d = "";
      for (let i = 0; i <= steps; i++) {
        const pt = ptAt((i / steps) * tEnd);
        d += (i === 0 ? "M" : "L") + pt.x.toFixed(1) + " " + pt.y.toFixed(1) + " ";
      }
      return d.trim();
    };
    const fullPath = buildPath(1);
    const activePath = buildPath(Math.max(0.01, arcProg));
    const orb = ptAt(arcProg);
    const startLbl = isDay ? srText : ssText;
    const endLbl = isDay ? ssText : srText;
    const startSub = isDay ? (en ? "Sunrise" : "طلوع") : (en ? "Sunset" : "غروب");
    const endSub = isDay ? (en ? "Sunset" : "غروب") : (en ? "Sunrise" : "طلوع");
    const gradId = isDay ? "astro-day-grad" : "astro-night-grad";
    const glowFill = isDay ? "rgba(251,191,36,0.22)" : "rgba(147,197,253,0.22)";
    const strokeCol = isDay ? "#fbbf24" : "#93c5fd";
    const fillArea = activePath + " L" + orb.x.toFixed(1) + " " + baseY + " L" + x0 + " " + baseY + " Z";
    const starsSvg = !isDay
      ? '<circle cx="88" cy="26" r="1.2" fill="#e2e8f0" opacity="0.65"/><circle cx="152" cy="16" r="1" fill="#f8fafc" opacity="0.5"/><circle cx="240" cy="22" r="1.3" fill="#e2e8f0" opacity="0.7"/><circle cx="280" cy="44" r="1" fill="#cbd5e1" opacity="0.5"/><circle cx="56" cy="52" r="0.9" fill="#cbd5e1" opacity="0.45"/>'
      : "";
    const orbSvg = isDay
      ? '<circle cx="' + orb.x.toFixed(1) + '" cy="' + orb.y.toFixed(1) + '" r="16" fill="' + glowFill + '"/><circle cx="' + orb.x.toFixed(1) + '" cy="' + orb.y.toFixed(1) + '" r="7.5" fill="#fde047" stroke="#fff" stroke-width="1.6"/>'
      : '<circle cx="' + orb.x.toFixed(1) + '" cy="' + orb.y.toFixed(1) + '" r="15" fill="' + glowFill + '"/><circle cx="' + orb.x.toFixed(1) + '" cy="' + orb.y.toFixed(1) + '" r="7.2" fill="#f1f5f9"/><circle cx="' + (orb.x + 3.2).toFixed(1) + '" cy="' + (orb.y - 1.8).toFixed(1) + '" r="6" fill="rgba(12,24,46,0.92)"/>';
    arcSvg.innerHTML =
      '<defs>' +
        '<linearGradient id="astro-day-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fbbf24" stop-opacity="0.30"/><stop offset="100%" stop-color="#fbbf24" stop-opacity="0"/></linearGradient>' +
        '<linearGradient id="astro-night-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#818cf8" stop-opacity="0.28"/><stop offset="100%" stop-color="#60a5fa" stop-opacity="0"/></linearGradient>' +
      '</defs>' +
      starsSvg +
      '<line x1="12" y1="' + baseY + '" x2="328" y2="' + baseY + '" stroke="currentColor" opacity="0.18" stroke-width="1.2"/>' +
      '<path d="' + fullPath + '" fill="none" stroke="currentColor" opacity="0.18" stroke-width="2" stroke-dasharray="4 5"/>' +
      '<path d="' + fillArea + '" fill="url(#' + gradId + ')"/>' +
      '<path d="' + activePath + '" fill="none" stroke="' + strokeCol + '" stroke-width="2.6" stroke-linecap="round"/>' +
      '<circle cx="' + x0 + '" cy="' + baseY + '" r="3.4" fill="' + strokeCol + '"/>' +
      '<circle cx="' + x1 + '" cy="' + baseY + '" r="3.4" fill="currentColor" opacity="0.45"/>' +
      orbSvg +
      '<text x="' + x0 + '" y="' + (baseY + 15) + '" fill="currentColor" opacity="0.88" font-size="10.5" font-weight="700" text-anchor="middle" direction="ltr">' + escHtml(startLbl) + '</text>' +
      '<text x="' + x0 + '" y="' + (baseY + 26) + '" fill="currentColor" opacity="0.58" font-size="9" text-anchor="middle">' + escHtml(startSub) + '</text>' +
      '<text x="' + x1 + '" y="' + (baseY + 15) + '" fill="currentColor" opacity="0.88" font-size="10.5" font-weight="700" text-anchor="middle" direction="ltr">' + escHtml(endLbl) + '</text>' +
      '<text x="' + x1 + '" y="' + (baseY + 26) + '" fill="currentColor" opacity="0.58" font-size="9" text-anchor="middle">' + escHtml(endSub) + '</text>';
  }

  document.getElementById("a-sr").innerHTML = ltrHtml(srText);
  document.getElementById("a-ss").innerHTML = ltrHtml(ssText);
  const daySec = c.daylightSec || Math.round(daySpan * 3600);
  document.getElementById("a-daylen").textContent = T("dayLen") + ": " + formatDuration(daySec);
  document.getElementById("a-nightlen").textContent = T("nightLen") + ": " + formatDuration(Math.max(0, 86400 - daySec));
  document.getElementById("a-golden").innerHTML = ltrHtml(addMinutesToHHMM(ssText, -35) + " – " + ssText);
  document.getElementById("a-blue").innerHTML = ltrHtml(addMinutesToHHMM(ssText, 5) + " – " + addMinutesToHHMM(ssText, 24));

  // Accurate J2000 synodic lunar phase with all 8 phases
  const synodic = 29.53058867;
  const age = (((nowMs - Date.UTC(2000, 0, 6, 18, 14, 0)) / 86400000) % synodic + synodic) % synodic;
  const phase = age / synodic;
  const illum = Math.round(((1 - Math.cos(phase * 2 * Math.PI)) / 2) * 100);
  const daysToFull = Math.round(((14.7653 - age) % synodic + synodic) % synodic);
  const daysToNew = Math.round(((synodic - age) % synodic + synodic) % synodic);
  let mName;
  if (phase < 0.03 || phase > 0.97) mName = en ? "New Moon" : "ماه نو";
  else if (phase < 0.22) mName = en ? "Waxing Crescent" : "هلال افزاینده";
  else if (phase < 0.28) mName = en ? "First Quarter" : "تربیع اول";
  else if (phase < 0.47) mName = en ? "Waxing Gibbous" : "تحدب افزاینده";
  else if (phase < 0.53) mName = en ? "Full Moon" : "ماه کامل";
  else if (phase < 0.72) mName = en ? "Waning Gibbous" : "تحدب کاهنده";
  else if (phase < 0.78) mName = en ? "Last Quarter" : "تربیع آخر";
  else mName = en ? "Waning Crescent" : "هلال کاهنده";

  document.getElementById("moon-phase").textContent = mName;
  const fullHtml = daysToFull === 0
    ? escHtml(en ? "Full moon tonight" : "امشب ماه کامل است")
    : (en ? ("Full moon in " + ltrHtml(daysToFull + "d")) : (ltrHtml(daysToFull) + " روز تا ماه کامل"));
  document.getElementById("moon-sub").innerHTML = en
    ? ("Illumination " + ltrHtml(illum + "%") + " • " + fullHtml)
    : ("روشنایی " + ltrHtml(illum + "%") + " • " + fullHtml);
  const mFill = document.getElementById("moon-meter-fill"), mVal = document.getElementById("moon-meter-val");
  if (mFill) mFill.style.width = illum + "%";
  if (mVal) mVal.innerHTML = ltrHtml(illum + "%");
  const metaRow = document.getElementById("moon-meta-row");
  if (metaRow) {
    const fmtFloatHHMM = (hf) => {
      const tot = ((Math.round(hf * 60) % 1440) + 1440) % 1440;
      return String(Math.floor(tot / 60)).padStart(2, "0") + ":" + String(tot % 60).padStart(2, "0");
    };
    const latAdj = (safeNum(c.lat, 29.6) - 29.6) * 0.04;
    const mrStr = fmtFloatHHMM(srF + phase * 24 - latAdj);
    const msStr = fmtFloatHHMM(ssF + phase * 24 + latAdj);
    const hrsAll = Array.isArray(c.hourly) ? c.hourly : [];
    const nightHrs = hrsAll.filter((h) => Number(h.d) === 0).slice(0, 8);
    const nightCloud = nightHrs.length
      ? Math.round(nightHrs.reduce((a, h) => a + safeNum(h.cld, safeNum(c.cloud, 0)), 0) / nightHrs.length)
      : safeNum(c.cloud, 0);
    const nightDust = nightHrs.length
      ? Math.max(...nightHrs.map((h) => Math.max(safeNum(h.du, 0), safeNum(h.pm10, 0))))
      : Math.max(safeNum(c.dust, 0), safeNum(c.pm10, 0));
    const starScore = Math.max(1, Math.min(10, Math.round(
      10 - (nightCloud * 0.065) - (nightDust >= 150 ? 3.2 : nightDust >= 90 ? 1.8 : 0) - ((illum / 100) * 2.2)
    )));
    const starLbl = starScore >= 8
      ? (en ? "Excellent for stargazing" : "عالی برای رصد")
      : starScore >= 6
        ? (en ? "Good" : "مناسب")
        : starScore >= 4
          ? (en ? "Fair" : "متوسط")
          : (en ? "Poor (cloudy/hazy)" : "نامناسب (ابری/غبار)");
    metaRow.innerHTML =
      '<span class="moon-chip">' + (en ? "Moonrise: " : "طلوع ماه: ") + ltrHtml(mrStr) + '</span>' +
      '<span class="moon-chip">' + (en ? "Moonset: " : "غروب ماه: ") + ltrHtml(msStr) + '</span>' +
      '<span class="moon-chip">' + (en ? ("Age: " + ltrHtml(age.toFixed(1) + "d")) : ("سن ماه: " + ltrHtml(age.toFixed(1)) + " روز")) + '</span>' +
      '<span class="moon-chip">' + (en ? ("New moon: " + (daysToNew === 0 ? "Tonight" : ltrHtml(daysToNew + "d"))) : ("ماه نو: " + (daysToNew === 0 ? "امشب" : (ltrHtml(daysToNew) + " روز دیگر")))) + '</span>' +
      '<div class="moon-star-pill"><svg class="inline-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 4.8L19 9.5l-5.2 1.7L12 16l-1.8-4.8L5 9.5l5.2-1.7L12 3z"/></svg><span>' +
        (en ? ("Tonight's stargazing: " + ltrHtml(starScore + "/10") + " • " + escHtml(starLbl)) : ("رصد ستارگان امشب: " + ltrHtml(starScore + "/10") + " • " + escHtml(starLbl))) +
      '</span></div>';
  }

  const rx = Math.abs(Math.cos(phase * 2 * Math.PI)) * 25, litRight = phase <= 0.5;
  const litPath = "M32 7 A25 25 0 0 " + (litRight ? "1" : "0") + " 32 57 A" + rx.toFixed(1) + " 25 0 0 " + (illum > 50 ? (litRight ? "1" : "0") : (litRight ? "0" : "1")) + " 32 7 Z";
  document.getElementById("moon-svg").innerHTML =
    '<defs>' +
      '<clipPath id="moon-clip"><circle cx="32" cy="32" r="25"/></clipPath>' +
      '<radialGradient id="moon-surf" cx="38%" cy="32%" r="68%"><stop offset="0%" stop-color="#f8fafc"/><stop offset="68%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#94a3b8"/></radialGradient>' +
    '</defs>' +
    '<circle cx="32" cy="32" r="25" fill="rgba(15,23,42,0.52)" stroke="rgba(226,232,240,0.22)" stroke-width="1"/>' +
    '<g clip-path="url(#moon-clip)">' +
      (illum > 1 ? '<path d="' + litPath + '" fill="url(#moon-surf)"/>' : "") +
      '<circle cx="24" cy="23" r="4.2" fill="rgba(100,116,139,0.22)"/>' +
      '<circle cx="40" cy="34" r="5.5" fill="rgba(100,116,139,0.18)"/>' +
      '<circle cx="30" cy="43" r="3.4" fill="rgba(100,116,139,0.20)"/>' +
      '<circle cx="43" cy="20" r="2.6" fill="rgba(100,116,139,0.16)"/>' +
    '</g>';

  // 100% dynamic self-updating upcoming astronomical events
  const upcomingEvs = buildUpcomingAstroEvents(nowMs, en);
  document.getElementById("astro-events").innerHTML = upcomingEvs.map((ev) => {
    const isSoon = ev.diffDays <= 3;
    const badgeHtml = ev.diffDays === 0
      ? escHtml(en ? "Today" : "امروز")
      : ev.diffDays === 1
        ? escHtml(en ? "Tomorrow" : "فردا")
        : (en ? ("In " + ltrHtml(ev.diffDays + "d")) : (ltrHtml(ev.diffDays) + " روز دیگر"));
    return '<div class="ev-row">' +
      '<span class="ev-ico"><svg class="inline-ico" viewBox="0 0 24 24"><path d="M12 3l1.8 4.8L19 9.5l-5.2 1.7L12 16l-1.8-4.8L5 9.5l5.2-1.7L12 3z"/></svg></span>' +
      '<div class="ev-body"><div class="ev-name">' + escHtml(en ? ev.nameEn : ev.nameFa) + '</div><div class="ev-date">' + escHtml(en ? ev.dateEn : ev.dateFa) + '</div></div>' +
      '<span class="ev-badge' + (isSoon ? " is-soon" : "") + '">' + badgeHtml + '</span>' +
    '</div>';
  }).join("");
}

function renderCompare() {
  if (!appData) return;
  const c1 = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0], c2 = appData.cities.find((x) => x.id === compareCityId) || appData.cities[1] || appData.cities[0];
  const grid = document.getElementById("cmp-grid");
  const frag = document.createDocumentFragment();
  [c1, c2].forEach((c) => {
    const col = document.createElement("div"); col.className = "cmp-col";
    col.innerHTML = "<b>"+escHtml(lang==="en"?c.en:c.name)+"</b><br><span class='ltr-num t-ltr' style='font-size:20px;font-weight:700'>"+escHtml(fmtTempText(c.temp))+"</span><br>"+escHtml(decodeWeather(c.code,c.day,c.aqi,c.wind,{dust:c.dust,pm10:c.pm10,aod:c.aod,mm:c.precip}).label);
    frag.appendChild(col);
  });
  grid.textContent = "";
  grid.appendChild(frag);
}
document.getElementById("cmp-select").addEventListener("change", (e) => {
  compareCityId = String(e.target.value || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 32);
  safeStorageSet("tf_cmp_city", compareCityId);
  triggerHaptic("select");
  renderCompare();
});

let hourlyStripMode = "temp";
function renderHourlyStrip(c, info) {
  const hRow = document.getElementById("hourly-row");
  if (!hRow || !c) return;
  const en = lang === "en";
  const hoursArr = Array.isArray(c.hourly) ? c.hourly : [];
  const titleEl = document.getElementById("lbl-hourly-strip");
  const subEl = document.getElementById("hourly-mode-sub");
  if (titleEl) titleEl.textContent = en ? "Hourly Conditions" : "شرایط ساعتی";
  if (subEl) {
    if (hourlyStripMode === "precip") subEl.innerHTML = en ? 'Precip (<span class="ltr-num">%</span>)' : 'بارش (<span class="ltr-num">%</span>)';
    else if (hourlyStripMode === "wind") subEl.innerHTML = en ? 'Wind (<span class="ltr-num">km/h</span>)' : 'باد (<span class="ltr-num">km/h</span>)';
    else subEl.innerHTML = en ? 'Temp (<span class="ltr-num">°C</span>)' : 'دما (<span class="ltr-num">°C</span>)';
  }
  document.querySelectorAll(".h-mode-btn").forEach((b) => b.classList.toggle("active", b.dataset.hmode === hourlyStripMode));
  const hFrag = document.createDocumentFragment();
  hoursArr.forEach((h, idx) => {
    const hIsDay = idx === 0 ? (c.day ? 1 : 0) : isHourDaytime(h, c);
    const hInfo = idx === 0
      ? info
      : decodeWeather(h.c, hIsDay, 0, h.w, { dust: h.du, pm10: h.pm10, aod: h.aod, mm: h.mm, rain: h.rn, snow: h.sn });
    const pVal = safeNum(h.p, 0);
    const wVal = Math.round(safeNum(h.w, 0));
    const timeTxt = idx === 0 ? T("now") : String(h.t || "").slice(0, 2);
    const item = document.createElement("div");
    item.className = "h-card" + (idx === 0 ? " is-now" : "");
    let mainVal = "", subBadge = "";
    if (hourlyStripMode === "precip") {
      mainVal = pVal + "%";
      subBadge = safeNum(h.mm, 0) >= 0.1 ? (safeNum(h.mm, 0).toFixed(1) + "mm") : "";
    } else if (hourlyStripMode === "wind") {
      mainVal = wVal + "";
      subBadge = "km/h";
    } else {
      mainVal = fmtTempText(h.tmp);
      subBadge = pVal >= 20 ? (pVal + "%") : "";
    }
    item.innerHTML =
      '<div class="h-time' + (idx === 0 ? '' : ' ltr-num') + '">' + escHtml(timeTxt) + '</div>' +
      getWeatherIconSVG(hInfo.iconType, hIsDay, 30, "h-svg") +
      '<div class="h-pop ltr-num">' + escHtml(subBadge) + '</div>' +
      '<div class="h-temp ltr-num t-ltr">' + escHtml(mainVal) + '</div>';
    item.onclick = () => openHourDetail(h);
    hFrag.appendChild(item);
  });
  hRow.textContent = "";
  hRow.appendChild(hFrag);
}
document.querySelectorAll(".h-mode-btn").forEach((b) => b.addEventListener("click", () => {
  const m = b.dataset.hmode;
  if (!["temp", "precip", "wind"].includes(m) || m === hourlyStripMode) return;
  hourlyStripMode = m;
  triggerHaptic("light");
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  if (!c) return;
  const info = decodeWeather(c.code, c.day, c.aqi, c.wind, { dust: c.dust, pm10: c.pm10, aod: c.aod, mm: c.precip });
  renderHourlyStrip(c, info);
}));

function renderCity(cityId) {
  if (!appData || !Array.isArray(appData.cities) || !appData.cities.length) return;
  if (!appData.cities.some((x) => x.id === cityId)) cityId = appData.cities[0].id;
  selectedCityId = cityId; safeStorageSet("tf_city", cityId);
  const c = appData.cities.find((x) => x.id === cityId) || appData.cities[0], en = lang === "en";
  if (Array.isArray(c.hourly) && c.hourly.length && Number.isFinite(Number(c.temp))) {
    c.hourly[0].tmp = Math.round(Number(c.temp));
  }
  document.querySelectorAll(".city-row[data-id], .city-opt[data-id]").forEach((el) => el.classList.toggle("active", el.dataset.id === c.id));
  const info = decodeWeather(c.code, c.day, c.aqi, c.wind, { dust: c.dust, pm10: c.pm10, aod: c.aod, mm: c.precip }), activeScene = previewScene || info.scene;
  lastThemeCls = "theme-" + activeScene;
  const isSnowy = activeScene === "snow" || activeScene === "sleet";
  const wasScrubbing = scrubOverlay && scrubOverlay.classList.contains("open");
  const wasMapOpen = document.body.classList.contains("map-open");
  const isGfxLow = document.body.classList.contains("gfx-low");
  const isGfxMid = document.body.classList.contains("gfx-mid");
  document.body.className = lastThemeCls + (displayMode==="dark"?" mode-dark":displayMode==="light"?" mode-light":"") + (["snow","hail","sleet"].includes(activeScene)||c.temp<=0?" wx-frost":"") + (isSnowy?" wx-snow":"") + (wasScrubbing?" scrubbing":"") + (wasMapOpen?" map-open":"") + (isGfxLow?" gfx-low":"") + (isGfxMid?" gfx-mid":"");
  syncTopColor(lastThemeCls);
  WeatherEngine.setSunTimes(c.sr, c.ss);
  if (!wasScrubbing) {
    WeatherEngine.setSolarHour(getCurrentTehranHourFloat());
    if (typeof WeatherEngine.setWind === "function") WeatherEngine.setWind(safeNum(c.wind, 12));
    WeatherEngine.setScene(activeScene);
  }

  const cityTitle = en ? c.en : c.name;
  const cityNameEl = document.getElementById("city-name"); if (cityNameEl) cityNameEl.textContent = cityTitle;
  const dateSubEl = document.getElementById("date-sub"); if (dateSubEl) dateSubEl.textContent = en ? appData.dateEn : appData.dateFa;
  const heroIcoEl = document.getElementById("hero-icon-box"); if (heroIcoEl) heroIcoEl.innerHTML = getWeatherIconSVG(previewScene || info.iconType, c.day, 26, "hero-mini-svg");
  const condEl = document.getElementById("cond-line"); if (condEl) condEl.textContent = info.label;
  const tempMainEl = document.getElementById("temp-main"); if (tempMainEl) tempMainEl.innerHTML = ltrHtml(fmtTempNoDeg(c.temp));
  const chTempEl = document.getElementById("ch-temp"); if (chTempEl) chTempEl.innerHTML = ltrHtml(fmtTempText(c.temp));
  const chIcoEl = document.getElementById("ch-icon"); if (chIcoEl) chIcoEl.innerHTML = getWeatherIconSVG(previewScene || info.iconType, c.day, 24, "hero-mini-svg");
  const chCondEl = document.getElementById("ch-cond"); if (chCondEl) chCondEl.textContent = info.label;
  const chCityEl = document.getElementById("ch-city"); if (chCityEl) chCityEl.textContent = "• " + cityTitle;

  const hfEl = document.getElementById("hero-feels-inline");
  if (hfEl) hfEl.innerHTML = escHtml(T("feels")) + ": " + ltrHtml(fmtTempText(c.feels));
  const mm = document.getElementById("minmax-line");
  if (mm) {
    mm.textContent = "";
    const hi = document.createElement("span"); hi.className = "nowrap"; hi.append(T("high") + ": ", makeTempSpan(c.max));
    const lo = document.createElement("span"); lo.className = "nowrap"; lo.append(T("low") + ": ", makeTempSpan(c.min));
    mm.append(hi, lo);
  }

  const hoursArr = Array.isArray(c.hourly) ? c.hourly : [];
  const daysArr = Array.isArray(c.daily) ? c.daily : [];

  // Smart compact 1-line actionable cue directly under Hero
  const cueEl = document.getElementById("hero-cue-pill");
  if (cueEl) {
    let cueHtml = "";
    const precipIdx = hoursArr.findIndex((h) => safeNum(h.p, 0) >= 45 || safeNum(h.mm, 0) >= 0.3 || safeNum(h.rn, 0) >= 0.3 || safeNum(h.sn, 0) >= 0.2);
    const dustPeak = hoursArr.slice(0, 12).find((h) => safeNum(h.du, 0) >= 120 || safeNum(h.pm10, 0) >= 150);
    const windPeak = hoursArr.slice(0, 12).reduce((best, h) => (!best || safeNum(h.w, 0) > safeNum(best.w, 0) ? h : best), null);
    if (precipIdx === 0) {
      cueHtml = getWeatherIconSVG("rain", c.day, 17, "bc-svg") +
        '<span>' + escHtml(en ? "Rain active now • Bring umbrella" : "بارش اکنون فعال است • چتر ببرید") + '</span>';
    } else if (precipIdx > 0 && precipIdx <= 18) {
      const pTime = hoursArr[precipIdx].t || "";
      cueHtml = getWeatherIconSVG("rain", 1, 17, "bc-svg") +
        '<span>' + (en ? ("Rain expected at " + ltrHtml(pTime) + " • Umbrella") : ("شروع بارش از " + ltrHtml(pTime) + " • چتر ببرید")) + '</span>';
    } else if (dustPeak) {
      cueHtml = getWeatherIconSVG("dust", c.day, 17, "bc-svg") +
        '<span>' + (en ? ("Dust/haze around " + ltrHtml(dustPeak.t || "")) : ("افزایش غبار حدود " + ltrHtml(dustPeak.t || ""))) + '</span>';
    } else if (windPeak && safeNum(windPeak.w, 0) >= 42) {
      cueHtml = getWeatherIconSVG("wind", c.day, 17, "bc-svg") +
        '<span>' + (en ? ("Strong wind " + ltrHtml(safeNum(windPeak.w, 0) + " km/h") + " at " + ltrHtml(windPeak.t || "")) : ("باد شدید " + ltrHtml(safeNum(windPeak.w, 0) + " km/h") + " حدود " + ltrHtml(windPeak.t || ""))) + '</span>';
    } else {
      const tmr = c.tmrAm || (daysArr[1] ? { tmp: Math.round((safeNum(daysArr[1].min, 0) * 0.7) + (safeNum(daysArr[1].max, 0) * 0.3)), fl: Math.round((safeNum(daysArr[1].min, 0) * 0.7) + (safeNum(daysArr[1].max, 0) * 0.3)), c: daysArr[1].c, p: daysArr[1].p, w: daysArr[1].w } : null);
      if (tmr) {
        const tmrInfo = decodeWeather(tmr.c, 1, 0, tmr.w);
        const tmrRain = ["drizzle", "rain", "heavy-rain", "storm", "hail", "sleet"].includes(tmrInfo.scene) || safeNum(tmr.p, 0) >= 45;
        const tmrNote = tmrRain
          ? (en ? "Rainy; umbrella" : "بارانی؛ چتر ببرید")
          : safeNum(tmr.tmp, 15) <= 1
            ? (en ? "Morning frost" : "یخبندان صبحگاهی")
            : safeNum(tmr.fl, tmr.tmp) <= 11
              ? (en ? "Warm layers" : "لباس گرم")
              : safeNum(tmr.tmp, 15) >= 28
                ? (en ? "Warm & sunny" : "گرم و آفتابی")
                : (en ? "Mild & clear" : "معتدل و صاف");
        cueHtml = getWeatherIconSVG(tmrInfo.iconType, 1, 17, "bc-svg") +
          '<span>' + (en
            ? ("Tomorrow " + ltrHtml("07–08") + ": " + ltrHtml(fmtTempText(tmr.tmp)) + " • " + escHtml(tmrNote))
            : ("فردا صبح " + ltrHtml("07–08") + ": " + ltrHtml(fmtTempText(tmr.tmp)) + " • " + escHtml(tmrNote))) +
          '</span>';
      }
    }
    if (cueHtml) {
      cueEl.innerHTML = cueHtml;
      cueEl.style.display = "inline-flex";
    } else {
      cueEl.style.display = "none";
    }
  }

  // Discreet METAR source footer pill
  const metarFootTxt = document.getElementById("metar-footer-txt");
  if (metarFootTxt) {
    const stName = en ? (c.stationEn || c.en) : (c.stationFa || c.name);
    const updStr = en ? (appData.updatedAtEn || "--:--") : (appData.updatedAtFa || "--:--");
    const icaoPart = c.metarLive ? (" • " + ltrHtml(c.icao || "OISS")) : (" • " + ltrHtml("Open-Meteo"));
    metarFootTxt.innerHTML = (en ? "Live: " : "رصد زنده ") + escHtml(stName) + icaoPart + " • " + escHtml(en ? "Updated " : "آپدیت ") + ltrHtml(updStr) + " ›";
  }

  const rnCard = document.getElementById("rain-now-card"), isRaining = ["drizzle","rain","heavy-rain","storm","hail","sleet"].includes(activeScene) || safeNum(c.precip,0) > 0 || safeNum(hoursArr[0]?.p,0) >= 50;
  if (rnCard) rnCard.classList.toggle("show", isRaining && hoursArr.length > 0);
  if (isRaining && hoursArr.length > 0) {
    const h6 = hoursArr.slice(0, 6);
    const rnDots = document.getElementById("rn-dots");
    if (rnDots) rnDots.innerHTML = h6.map((h) => {
      const cnt = safeNum(h.mm,0) >= 3 || safeNum(h.p,0) >= 80 ? 3 : safeNum(h.mm,0) >= 0.8 || safeNum(h.p,0) >= 50 ? 2 : 1;
      return '<div class="rn-col">' + Array.from({length:cnt}).map(() => '<span class="rn-dot"></span>').join("") + '</div>';
    }).join("");
    const rnTimes = document.getElementById("rn-times");
    if (rnTimes) rnTimes.innerHTML = h6.map((h, i) => '<span class="ltr-num">'+escHtml(i===0?T("now"):h.t)+'</span>').join("");
  }

  renderHourlyStrip(c, info);

  const dList = document.getElementById("daily-list");
  if (dList) {
    const dFrag = document.createDocumentFragment();
    if (daysArr.length) {
      const weekMin = Math.min(...daysArr.map((d) => safeNum(d.min, 0))), weekMax = Math.max(...daysArr.map((d) => safeNum(d.max, 0))), span = Math.max(1, weekMax - weekMin);
      const curTempPct = Math.max(2, Math.min(98, Math.round(((safeNum(c.temp, weekMin) - weekMin) / span) * 100)));
      daysArr.forEach((d, dIdx) => {
        const dMin = safeNum(d.min, 0), dMax = safeNum(d.max, 0), dP = safeNum(d.p, 0);
        const leftPct = Math.round(((dMin - weekMin) / span) * 100), widthPct = Math.max(18, Math.round(((dMax - dMin) / span) * 100));
        const nowDot = dIdx === 0 ? '<span class="bar-now-dot" style="left:' + curTempPct + '%"></span>' : '';
        const row = document.createElement("div"); row.className = "d-row";
        row.innerHTML =
          '<div>' + escHtml(en ? d.dayEn : d.dayFa) + '</div>' +
          '<div class="d-mid">' + getWeatherIconSVG(decodeWeather(d.c, 1, 0, d.w).iconType, 1, 26, "d-svg") + (dP >= 20 ? '<span class="d-pop ltr-num">' + dP + '%</span>' : '') + '</div>' +
          '<div class="d-temps"><span class="ltr-num t-ltr" style="opacity:0.72;min-width:26px;text-align:right">' + escHtml(fmtTempText(dMin)) + '</span><div class="bar-wrap"><div class="bar-fill" style="margin-left:' + leftPct + '%;width:' + Math.min(100 - leftPct, widthPct) + '%"></div>' + nowDot + '</div><span class="ltr-num t-ltr" style="min-width:26px;text-align:right">' + escHtml(fmtTempText(dMax)) + '</span>' + TAP_CHEV_SVG + '</div>';
        row.onclick = () => openDayDetail(dIdx);
        dFrag.appendChild(row);
      });
    }
    dList.textContent = "";
    dList.appendChild(dFrag);
  }

  const fcCityLbl = document.getElementById("fars-cities-city-lbl"); if (fcCityLbl) fcCityLbl.textContent = cityTitle;
  const rsDirVal = document.getElementById("rs-dir-val"); if (rsDirVal) rsDirVal.textContent = windDirLabel(safeNum(c.wdir, 0));
  const rsSpdVal = document.getElementById("rs-spd-val"); if (rsSpdVal) rsSpdVal.innerHTML = ltrHtml(safeNum(c.wind, 0)) + " " + escHtml(T("kmh"));
  const rsGstVal = document.getElementById("rs-gst-val"); if (rsGstVal) rsGstVal.innerHTML = ltrHtml(safeNum(c.gust, 0)) + " " + escHtml(T("kmh"));
  syncCityModeTabs();
  if (wasMapOpen) safeRun(() => scheduleFarsMapRender(false));
  if (wasScrubbing) safeRun(() => showScrubFloat(scrubFloat, true));

  safeRun(() => renderPinnedDots());
  safeRun(() => renderDetailWidgets(c, false));
  safeRun(() => renderCompare());
}

function renderDetailWidgets(c, sweep = false) {
  if (!c) return;
  const en = lang === "en";
  const cl01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const humVal = Math.max(0, Math.min(100, safeNum(c.hum, 0)));
  const popVal = Math.max(0, Math.min(100, safeNum(c.pop, 0)));
  const precipVal = Math.max(0, safeNum(c.precip, 0));
  const pressVal = safeNum(c.press, 1015);
  const windVal = Math.max(0, safeNum(c.wind, 0));
  const wdirVal = safeNum(c.wdir, 0);
  const aqiVal = Math.max(0, safeNum(c.aqi, 45));
  const aq = aqiMeta(aqiVal);
  const srText = c.sr || "06:45", ssText = c.ss || "17:05";
  const srF = parseHHMMToFloat(srText, 6.75), ssF = parseHHMMToFloat(ssText, 17.08);
  const nowH = getCurrentTehranHourFloat();
  const dayT = cl01((nowH - srF) / Math.max(1, ssF - srF));

  // Current moon phase short name for the Sun & Moon card
  const synodic = 29.53058867;
  const mAge = (((Date.now() - Date.UTC(2000, 0, 6, 18, 14, 0)) / 86400000) % synodic + synodic) % synodic;
  const mPhase = mAge / synodic;
  const mMini = (mPhase < 0.03 || mPhase > 0.97) ? (en ? "New Moon" : "ماه نو")
    : mPhase < 0.22 ? (en ? "Waxing Cres." : "هلال افزاینده")
    : mPhase < 0.28 ? (en ? "First Qtr" : "تربیع اول")
    : mPhase < 0.47 ? (en ? "Waxing Gib." : "تحدب افزاینده")
    : mPhase < 0.53 ? (en ? "Full Moon" : "ماه کامل")
    : mPhase < 0.72 ? (en ? "Waning Gib." : "تحدب کاهنده")
    : mPhase < 0.78 ? (en ? "Last Qtr" : "تربیع آخر")
    : (en ? "Waning Cres." : "هلال کاهنده");

  // Text & RTL-isolated numeric readouts
  const dHum = document.getElementById("d-hum"); if (dHum) dHum.innerHTML = ltrHtml(humVal + "%");
  const dewEl = document.getElementById("d-dew");
  if (dewEl) dewEl.innerHTML = escHtml(T("dew")) + " " + ltrHtml(fmtTempText(c.dew));
  const dPop = document.getElementById("d-pop"); if (dPop) dPop.innerHTML = ltrHtml(popVal + "%");
  const dPrecip = document.getElementById("d-precip"); if (dPrecip) dPrecip.innerHTML = ltrHtml(precipVal + " mm");
  const dPress = document.getElementById("d-press"); if (dPress) dPress.innerHTML = ltrHtml(pressVal);
  const dWind = document.getElementById("d-wind"); if (dWind) dWind.innerHTML = ltrHtml(windVal + " km/h");
  const dWdir = document.getElementById("d-wdir"); if (dWdir) dWdir.textContent = "• " + windDirLabel(wdirVal);
  const wn = document.getElementById("w-n"), we = document.getElementById("w-e"), ws = document.getElementById("w-s"), ww = document.getElementById("w-w");
  if (wn) wn.textContent = en ? "N" : "ش";
  if (we) we.textContent = en ? "E" : "ق";
  if (ws) ws.textContent = en ? "S" : "ج";
  if (ww) ww.textContent = en ? "W" : "غ";
  const dAqi = document.getElementById("d-aqi"); if (dAqi) { dAqi.innerHTML = ltrHtml(aqiVal); dAqi.style.color = aq.color; }
  const dAqiDot = document.getElementById("d-aqi-dot"); if (dAqiDot) dAqiDot.style.background = aq.color;
  const dAqiSub = document.getElementById("d-aqi-sub"); if (dAqiSub) dAqiSub.textContent = aq.label;
  const dMoonMini = document.getElementById("d-moon-mini"); if (dMoonMini) dMoonMini.textContent = mMini;
  const dSrT = document.getElementById("d-sr-t"); if (dSrT) dSrT.innerHTML = ltrHtml(srText);
  const dSsT = document.getElementById("d-ss-t"); if (dSsT) dSsT.innerHTML = ltrHtml(ssText);

  // Compute GPU-composited SVG targets
  const humOff = (150.8 * (1 - humVal / 100)).toFixed(1);
  const popY = ((1 - popVal / 100) * 57).toFixed(1);
  const pressRatio = cl01((pressVal - 980) / 70);
  const pressOff = (132 * (1 - pressRatio)).toFixed(1);
  const pressDeg = (-90 + pressRatio * 180).toFixed(1);
  const aqiDeg = (-90 + cl01(aqiVal / 250) * 180).toFixed(1);
  const dayOff = (118 * (1 - dayT)).toFixed(1);
  const invT = 1 - dayT;
  const sunX = (invT * invT * 14 + 2 * invT * dayT * 62 + dayT * dayT * 110).toFixed(1);
  const sunY = (invT * invT * 50 + 2 * invT * dayT * -4 + dayT * dayT * 50).toFixed(1);

  const humArc = document.getElementById("hum-arc");
  const popFill = document.getElementById("pop-fill");
  const pressArc = document.getElementById("press-arc");
  const pressNeedle = document.getElementById("press-needle");
  const aqiDotG = document.getElementById("aqi-dot-g");
  const dayArc = document.getElementById("day-arc");
  const daySunG = document.getElementById("day-sun-g");

  const applyTargets = () => {
    if (humArc) humArc.style.strokeDashoffset = humOff;
    if (popFill) popFill.style.transform = "translate3d(0," + popY + "px,0)";
    if (pressArc) pressArc.style.strokeDashoffset = pressOff;
    if (pressNeedle) pressNeedle.style.transform = "rotate(" + pressDeg + "deg)";
    startWindCompass(wdirVal);
    if (aqiDotG) aqiDotG.style.transform = "rotate(" + aqiDeg + "deg)";
    if (dayArc) dayArc.style.strokeDashoffset = dayOff;
    if (daySunG) daySunG.style.transform = "translate3d(" + sunX + "px," + sunY + "px,0)";
  };

  if (sweep && !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
    const els = [humArc, popFill, pressArc, pressNeedle, aqiDotG, dayArc, daySunG].filter(Boolean);
    els.forEach((el) => { el.style.transition = "none"; });
    if (humArc) humArc.style.strokeDashoffset = "150.8";
    if (popFill) popFill.style.transform = "translate3d(0,57px,0)";
    if (pressArc) pressArc.style.strokeDashoffset = "132";
    if (pressNeedle) pressNeedle.style.transform = "rotate(-90deg)";
    if (aqiDotG) aqiDotG.style.transform = "rotate(-90deg)";
    if (dayArc) dayArc.style.strokeDashoffset = "118";
    requestAnimationFrame(() => {
      els.forEach((el) => { el.style.transition = ""; });
      requestAnimationFrame(applyTargets);
    });
  } else {
    applyTargets();
  }
}

let citySearchQuery = "";
const STAR_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
function buildCityRows(container, list, closeSheetOnSelect) {
  if (!container) return;
  const frag = document.createDocumentFragment();
  const q = citySearchQuery.trim().toLowerCase();
  const filtered = q
    ? list.filter((c) => (c.name || "").toLowerCase().includes(q) || (c.en || "").toLowerCase().includes(q))
    : list;
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.style.cssText = "padding:18px;text-align:center;font-size:12.5px;opacity:0.7";
    empty.textContent = lang === "en" ? "No matching city" : "شهری یافت نشد";
    frag.appendChild(empty);
  } else {
    filtered.forEach((c) => {
      const lbl = lang === "en" ? c.en : c.name;
      const cInfo = decodeWeather(c.code, c.day, c.aqi, c.wind, { dust: c.dust, pm10: c.pm10, aod: c.aod, mm: c.precip });
      const isPin = pinnedCities.includes(c.id);
      const row = document.createElement("div");
      row.className = "city-row" + (c.id === selectedCityId ? " active" : "");
      row.dataset.id = c.id;
      row.setAttribute("role", "button");
      row.setAttribute("tabindex", "0");
      row.innerHTML =
        '<span class="city-row-main">' +
          getWeatherIconSVG(cInfo.iconType, c.day, 22, "city-row-svg") +
          '<span class="city-row-name">' + escHtml(lbl) + '</span>' +
        '</span>' +
        '<span class="city-row-end">' +
          '<span class="city-row-temp ltr-num">' + escHtml(fmtTempText(c.temp)) + '</span>' +
          '<button type="button" class="city-star-btn' + (isPin ? ' pinned' : '') + '" title="' + escHtml(lang === "en" ? "Pin city" : "پین در نوار پایین") + '" aria-label="Pin">' + STAR_SVG + '</button>' +
        '</span>';
      const starBtn = row.querySelector(".city-star-btn");
      if (starBtn) {
        starBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          togglePinCity(c.id);
        });
      }
      const selectCity = () => {
        triggerHaptic("select");
        renderCity(c.id);
        if (closeSheetOnSelect) setModalOpen(citySheet, false);
      };
      row.addEventListener("click", selectCity);
      row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectCity(); } });
      frag.appendChild(row);
    });
  }
  container.textContent = "";
  container.appendChild(frag);
}
function buildCityMenu() {
  if (!appData || !Array.isArray(appData.cities)) return;
  buildCityRows(document.getElementById("city-grid"), appData.cities, true);
  buildCityRows(document.getElementById("desk-city-list"), appData.cities, false);
  const sel = document.getElementById("cmp-select");
  if (sel) {
    const optFrag = document.createDocumentFragment();
    appData.cities.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = lang === "en" ? c.en : c.name;
      if (c.id === compareCityId) opt.selected = true;
      optFrag.appendChild(opt);
    });
    sel.textContent = "";
    sel.appendChild(optFrag);
  }
}
["city-search-input", "desk-city-search"].forEach((id) => {
  const inp = document.getElementById(id);
  if (!inp) return;
  inp.addEventListener("input", () => {
    citySearchQuery = inp.value || "";
    const other = document.getElementById(id === "city-search-input" ? "desk-city-search" : "city-search-input");
    if (other && other.value !== citySearchQuery) other.value = citySearchQuery;
    buildCityMenu();
  });
});

async function copyWeatherReport(labelId) {
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  const info = decodeWeather(c.code, c.day, c.aqi, c.wind, { dust: c.dust, pm10: c.pm10, aod: c.aod, mm: c.precip });
  const text = lang === "en"
    ? (c.en + " (" + appData.updatedAtEn + ")\\n" + fmtTempPlain(c.temp) + " | " + info.label + "\\n@TatiliFars")
    : ("هوای " + c.name + " (" + appData.updatedAtFa + ")\\nدما: " + fmtTempPlain(c.temp) + " | " + info.label + "\\nکمینه " + fmtTempPlain(c.min) + " / بیشینه " + fmtTempPlain(c.max) + "\\n@TatiliFars");
  try {
    await navigator.clipboard.writeText(text);
    triggerHaptic("light");
    const lbl = document.getElementById(labelId);
    if (lbl) {
      lbl.textContent = T("copied");
      setTimeout(() => { lbl.textContent = T("copyReport"); }, 1600);
    }
  } catch {}
}
const qRepBtn = document.getElementById("quick-report-btn");
if (qRepBtn) qRepBtn.addEventListener("click", () => copyWeatherReport("report-btn-txt"));
const dRepBtn = document.getElementById("desk-report-btn");
if (dRepBtn) dRepBtn.addEventListener("click", () => copyWeatherReport("desk-report-txt"));

const pModal = document.getElementById("privacy-modal"), admModal = document.getElementById("admin-modal"), admLoginView = document.getElementById("admin-login-view"), admPanelView = document.getElementById("admin-panel-view"), admPassInput = document.getElementById("admin-pass-input"), admLoginErr = document.getElementById("admin-login-err"), admActionMsg = document.getElementById("admin-action-msg");
function closePrivacy() { setModalOpen(pModal, false); safeStorageSet("tf_privacy_v2", "1"); }
document.getElementById("privacy-btn").addEventListener("click", () => { setModalOpen(menuSheet, false); setModalOpen(pModal, true); });
document.getElementById("privacy-close").addEventListener("click", closePrivacy);
pModal.addEventListener("click", (e) => { if (e.target === pModal) closePrivacy(); });
if (!safeStorageGet("tf_privacy_v2", "")) setTimeout(() => setModalOpen(pModal, true), 450);

function buildQualityButtons() {
  const info = WeatherEngine.getInfo();
  [
    { id: "menu-quality-grid", cls: "city-opt" },
    { id: "quality-grid", cls: "fx-test-btn" }
  ].forEach(({ id, cls }) => {
    const g = document.getElementById(id);
    if (!g) return;
    const frag = document.createDocumentFragment();
    QUALITY_OPTIONS.forEach((q) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls + (info.pref === q.key ? " active" : "");
      b.dataset.quality = q.key;
      b.textContent = T(q.labelKey);
      b.onclick = () => {
        triggerHaptic("select");
        WeatherEngine.setQuality(q.key);
        buildQualityButtons();
        if (lastAdminStatus) renderAdminStats(lastAdminStatus);
      };
      frag.appendChild(b);
    });
    g.textContent = "";
    g.appendChild(frag);
  });
}
safeRun(buildQualityButtons);

const SETTINGS_FX_PREVIEW = [
  { key: "real", fa: "زنده (خودکار)", en: "Live (Auto)", hr: null },
  { key: "clear-day", fa: "آفتابی", en: "Sunny", hr: 12.5 },
  { key: "rain", fa: "بارانی", en: "Rain", hr: 14.0 },
  { key: "hail", fa: "تگرگ", en: "Hail", hr: 14.5 },
  { key: "snow", fa: "برفی", en: "Snow", hr: 13.0 },
  { key: "storm", fa: "رعدوبرق", en: "Storm", hr: 16.0 },
  { key: "dust", fa: "غبار", en: "Dust", hr: 14.0 },
  { key: "fog", fa: "مه", en: "Fog", hr: 8.5 },
  { key: "clear-night", fa: "شب صاف", en: "Clear Night", hr: 22.5 }
];
function isAdminPreviewUnlocked() {
  return safeStorageGet("tf_admin_preview_unlocked", "") === "1";
}
function lockAdminPreview() {
  safeStorageSet("tf_admin_preview_unlocked", "");
  previewScene = null;
  if (menuSheet) menuSheet.classList.remove("preview-peek");
  document.getElementById("preview-bar")?.classList.remove("show");
  WeatherEngine.setSolarHour(getCurrentTehranHourFloat(), true);
  if (appData) renderCity(selectedCityId);
  WeatherEngine.syncLoop();
  buildSettingsPreviewPills();
}
function showAdminPreviewUnlockForm() {
  const slot = document.getElementById("admin-preview-slot");
  if (!slot || isAdminPreviewUnlocked()) return;
  const en = lang === "en";
  slot.innerHTML =
    '<div class="fx-unlock-box">' +
      '<div class="fx-unlock-row">' +
        '<input class="fx-unlock-in" id="fx-unlock-pass" type="password" autocomplete="off" placeholder="' + escHtml(en ? "Admin password" : "رمز ادمین") + '"/>' +
        '<button class="fx-unlock-go" id="fx-unlock-submit" type="button">' + escHtml(en ? "Unlock" : "تایید") + '</button>' +
      '</div>' +
      '<div class="fx-unlock-err" id="fx-unlock-err"></div>' +
    '</div>';
  const inp = document.getElementById("fx-unlock-pass");
  const btn = document.getElementById("fx-unlock-submit");
  const err = document.getElementById("fx-unlock-err");
  const submit = async () => {
    const pw = (inp?.value || "").trim();
    if (!pw) { if (err) err.textContent = en ? "Enter password." : "رمز را وارد کنید."; return; }
    if (btn) btn.disabled = true;
    if (err) err.textContent = "";
    try {
      const r = await fetch("/api/preview-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pw })
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        safeStorageSet("tf_admin_preview_unlocked", "1");
        triggerHaptic("medium");
        buildSettingsPreviewPills();
        return;
      }
      if (err) err.textContent = j.error || (en ? "Invalid password." : "رمز عبور اشتباه است.");
    } catch {
      if (err) err.textContent = en ? "Network error." : "خطا در ارتباط.";
    } finally {
      if (btn) btn.disabled = false;
    }
  };
  btn?.addEventListener("click", submit);
  inp?.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  setTimeout(() => inp?.focus(), 60);
}
function buildSettingsPreviewPills() {
  const slot = document.getElementById("admin-preview-slot");
  if (!slot) return;
  if (!isAdminPreviewUnlocked()) {
    slot.textContent = "";
    return;
  }
  const en = lang === "en";
  slot.innerHTML =
    '<div class="fx-preview-head">' +
      '<span class="sec-lbl" id="lbl-fx-preview">' + escHtml(en ? "Weather Effects Preview" : "پیش‌نمایش جلوه‌های جوی") + '</span>' +
      '<span class="fx-pv-head-r">' +
        '<span class="fx-preview-fps ltr-num" id="fx-preview-fps">' + safeNum(WeatherEngine.getInfo().fps, 60) + ' FPS</span>' +
        '<button type="button" class="fx-pv-lock-btn" id="fx-preview-lock-btn">' + escHtml(en ? "Lock" : "قفل") + '</button>' +
      '</span>' +
    '</div>' +
    '<div class="fx-preview-row" id="menu-fx-preview-row" role="group"></div>';
  document.getElementById("fx-preview-lock-btn")?.addEventListener("click", () => {
    triggerHaptic("light");
    lockAdminPreview();
  });
  const row = document.getElementById("menu-fx-preview-row");
  if (!row) return;
  const frag = document.createDocumentFragment();
  SETTINGS_FX_PREVIEW.forEach((p) => {
    const b = document.createElement("button");
    b.type = "button";
    const isAct = (p.key === "real" && !previewScene) || previewScene === p.key;
    b.className = "fx-pv-pill" + (isAct ? " active" : "");
    b.textContent = en ? p.en : p.fa;
    b.onclick = () => {
      triggerHaptic("select");
      const nextKey = (p.key === "real" || previewScene === p.key) ? null : p.key;
      previewScene = nextKey;
      const pvBar = document.getElementById("preview-bar");
      if (pvBar) pvBar.classList.toggle("show", Boolean(previewScene));
      const pvLbl = document.getElementById("preview-label");
      if (pvLbl && previewScene) pvLbl.textContent = (en ? "Preview: " : "پیش‌نمایش: ") + (en ? p.en : p.fa);
      if (menuSheet) menuSheet.classList.toggle("preview-peek", Boolean(previewScene));
      if (appData) renderCity(selectedCityId);
      if (previewScene && p.hr !== null) WeatherEngine.setSolarHour(p.hr, true);
      else WeatherEngine.setSolarHour(getCurrentTehranHourFloat(), true);
      WeatherEngine.syncLoop();
      buildSettingsPreviewPills();
    };
    frag.appendChild(b);
  });
  row.appendChild(frag);
}
safeRun(buildSettingsPreviewPills);

// Discreet 5-rapid-tap (within 2.5s) secret trigger on Settings footer signature
(() => {
  const sig = document.getElementById("settings-ver-sig");
  if (!sig) return;
  let taps = [];
  sig.addEventListener("click", () => {
    if (isAdminPreviewUnlocked()) return;
    const now = Date.now();
    taps = taps.filter((t) => now - t <= 2500);
    taps.push(now);
    if (taps.length >= 5) {
      taps = [];
      triggerHaptic("light");
      showAdminPreviewUnlockForm();
    }
  });
})();

function buildFxTestButtons() {
  const g = document.getElementById("fx-test-grid"), frag = document.createDocumentFragment();
  FX_PRESETS.forEach((p) => { const b = document.createElement("button"); b.type="button"; b.className="fx-test-btn"+((p.key==="real"&&!previewScene)||previewScene===p.key?" active":""); b.textContent=p.label; b.onclick=()=>{ previewScene=p.key==="real"?null:p.key; document.getElementById("preview-bar").classList.toggle("show", Boolean(previewScene)); document.getElementById("preview-label").textContent="پیش‌نمایش: "+p.label; renderCity(selectedCityId); buildFxTestButtons(); buildSettingsPreviewPills(); setModalOpen(admModal, false); }; frag.appendChild(b); });
  g.textContent = ""; g.appendChild(frag);
}
document.getElementById("preview-exit").addEventListener("click", () => { previewScene = null; if (menuSheet) menuSheet.classList.remove("preview-peek"); document.getElementById("preview-bar").classList.remove("show"); renderCity(selectedCityId); buildFxTestButtons(); buildSettingsPreviewPills(); });

function renderAdminStats(st) {
  if (!st) return; lastAdminStatus = st; const g = WeatherEngine.getInfo(), u = st.users || { tgCount:0, baleCount:0, totalUsers:0, webVisits:0, tgIds:[], baleIds:[] };
  document.getElementById("admin-stats").innerHTML = [["کاربران تلگرام",safeNum(u.tgCount,0)+" نفر"],["کاربران بله",safeNum(u.baleCount,0)+" نفر"],["مجموع کاربران",safeNum(u.totalUsers,0)+" (وب: "+safeNum(u.webVisits,0)+")"],["گرافیک",g.tierName+" | "+safeNum(g.fps,0)+" FPS"],["آخرین آپدیت",(st.updatedAt||"-")+" ("+(st.cacheSource||"-")+")"],["اتصالات","TG:"+(st.hasTg?"فعال":"خاموش")+" | KV:"+(st.hasKv?"فعال":"خاموش")]].map(([k,v]) => '<div class="adm-tile">'+escHtml(k)+'<br><b>'+escHtml(v)+'</b></div>').join("");
  document.getElementById("admin-ids-box").textContent = "TG ("+safeNum(u.tgCount,0)+"): "+((Array.isArray(u.tgIds)&&u.tgIds.length)?u.tgIds.join(", "):"-")+"\\nBale ("+safeNum(u.baleCount,0)+"): "+((Array.isArray(u.baleIds)&&u.baleIds.length)?u.baleIds.join(", "):"-");
  document.getElementById("admin-notice-input").value = typeof st.notice === "string" ? st.notice : "";
}
document.getElementById("copy-ids-btn").addEventListener("click", async () => { try { await navigator.clipboard.writeText(document.getElementById("admin-ids-box").textContent||""); triggerHaptic("light"); document.getElementById("copy-ids-btn").textContent="کپی شد"; setTimeout(()=>{document.getElementById("copy-ids-btn").textContent="کپی لیست";},1400); } catch {} });

async function openAdminModal() {
  setModalOpen(menuSheet, false); admLoginErr.textContent=""; admActionMsg.textContent=""; setModalOpen(admModal, true);
  if (adminToken) {
    try { const r = await fetch("/api/admin/status", { headers: { "X-Admin-Token": adminToken } }); if (r.ok) { const j = await r.json(); admLoginView.style.display="none"; admPanelView.style.display="block"; renderAdminStats(j.status); buildQualityButtons(); buildFxTestButtons(); return; } } catch {}
    adminToken = ""; safeSessionSet("tf_adm_tok", "");
  }
  admLoginView.style.display="block"; admPanelView.style.display="none"; admPassInput.value=""; setTimeout(()=>admPassInput.focus(), 120);
}
document.getElementById("copyright-trigger").addEventListener("click", (e) => { e.stopPropagation(); openAdminModal(); });
document.getElementById("admin-x").addEventListener("click", () => setModalOpen(admModal, false));
admModal.addEventListener("click", (e) => { if (e.target === admModal) setModalOpen(admModal, false); });

async function submitAdminLogin() {
  admLoginErr.textContent = ""; const password = admPassInput.value.trim(); if (!password) { admLoginErr.textContent="رمز را وارد کنید."; return; }
  try {
    const r = await fetch("/api/admin/login", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ password }) });
    const j = await r.json(); if (!r.ok || !j.ok) { admLoginErr.textContent = j.error || "ورود ناموفق."; return; }
    adminToken = j.token; safeSessionSet("tf_adm_tok", adminToken); admLoginView.style.display="none"; admPanelView.style.display="block";
    renderAdminStats(j.status); buildQualityButtons(); buildFxTestButtons();
  } catch { admLoginErr.textContent = "خطا در ارتباط."; }
}
document.getElementById("admin-login-btn").addEventListener("click", submitAdminLogin);
admPassInput.addEventListener("keydown", (e) => { if (e.key === "Enter") submitAdminLogin(); });
document.getElementById("admin-refresh-btn").addEventListener("click", async () => {
  admActionMsg.textContent = "در حال دریافت...";
  try { const r = await fetch("/api/admin/refresh", { method:"POST", headers:{"X-Admin-Token":adminToken} }); const j = await r.json(); if (j.ok && j.data && isClientDataValid(j.data)) { appData=normalizeWeatherData(j.data); safeStorageSet("tf_cache_v24",JSON.stringify(appData)); buildCityMenu(); renderCity(selectedCityId); renderAdminStats(j.status); admActionMsg.textContent="به‌روزرسانی شد."; } else admActionMsg.textContent=j.error||"خطا."; } catch { admActionMsg.textContent="خطا."; }
});
async function saveAdminNotice(text) {
  admActionMsg.textContent = "در حال ذخیره...";
  try { const r = await fetch("/api/admin/notice", { method:"POST", headers:{"Content-Type":"application/json","X-Admin-Token":adminToken}, body:JSON.stringify({ text }) }); const j = await r.json(); if (j.ok) { setNoticeUI(j.notice); document.getElementById("admin-notice-input").value=j.notice; admActionMsg.textContent=j.notice?"ثبت شد.":"حذف شد."; } } catch { admActionMsg.textContent="خطا."; }
}
document.getElementById("admin-notice-save").addEventListener("click", () => saveAdminNotice(document.getElementById("admin-notice-input").value));
document.getElementById("admin-notice-clear").addEventListener("click", () => saveAdminNotice(""));
document.getElementById("admin-logout-btn").addEventListener("click", () => { adminToken=""; safeSessionSet("tf_adm_tok", ""); setModalOpen(admModal, false); });

try {
  const isSwHost = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (isSwHost && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
} catch {}
let deferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstallPrompt = e; });
document.getElementById("install-home-btn").addEventListener("click", async () => {
  const host = getHostInfo();
  if (host.wa && typeof host.wa.addToHomeScreen === "function") {
    try { host.wa.addToHomeScreen(); setModalOpen(menuSheet, false); return; } catch {}
  }
  if (deferredInstallPrompt) {
    try { deferredInstallPrompt.prompt(); await deferredInstallPrompt.userChoice.catch(()=>{}); } catch {}
    deferredInstallPrompt = null; setModalOpen(menuSheet, false); return;
  }
  alert(lang === "en" ? "Open in Chrome/Safari and tap 'Add to Home screen'." : "اگر داخل مرورگر هستید، گزینه نصب را از منوی مرورگر (⋮) بزنید؛ در تلگرام آپدیت‌شده مستقیم اضافه می‌شود.");
});

let bootstrapRetried = false;
async function bootstrapWeatherData(forceFetch = false) {
  if (!forceFetch && isClientDataValid(appData)) {
    normalizeWeatherData(appData);
    safeStorageSet("tf_cache_v24", JSON.stringify(appData));
    safeRun(() => buildCityMenu());
    safeRun(() => renderCity(selectedCityId));
    if (!INITIAL_DATA) {
      setTimeout(() => bootstrapWeatherData(true), 250);
    }
    return;
  }
  let ctrl = null, timer = 0;
  try {
    if (typeof AbortController === "function") {
      ctrl = new AbortController();
      timer = setTimeout(() => { try { ctrl.abort(); } catch {} }, 8000);
    }
    const r = await fetch("/api/data", {
      headers: { "X-Page-Token": PAGE_TOKEN },
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
    if (r.ok) {
      const j = await r.json();
      if (isClientDataValid(j)) {
        appData = normalizeWeatherData(j);
        safeStorageSet("tf_cache_v24", JSON.stringify(appData));
        document.getElementById("stale-bar")?.classList.toggle("show", Boolean(j.stale));
        if (typeof j.notice === "string") setNoticeUI(j.notice);
        safeRun(() => buildCityMenu());
        safeRun(() => renderCity(selectedCityId));
        return;
      }
    }
  } catch {} finally {
    if (timer) clearTimeout(timer);
  }
  if (!appData) {
    document.getElementById("stale-bar")?.classList.add("show");
    if (!bootstrapRetried) {
      bootstrapRetried = true;
      setTimeout(() => { if (!appData) bootstrapWeatherData(true); }, 3000);
    }
  }
}
bootstrapWeatherData();
</script>
</body>
</html>`;
}

async function formatStatsMessage(env) {
  const s = summarizeUsersStats(await loadUsersStats(env));
  return `📊 آمار کاربران هواشناسی فارس\n\n• تلگرام: ${s.tgCount} نفر\n• بله: ${s.baleCount} نفر\n• مجموع یکتا: ${s.totalUsers} نفر\n• وب: ${s.webVisits}\n\nتلگرام:\n${s.tgIds.slice(0,40).join(", ")||"—"}\n\nبله:\n${s.baleIds.slice(0,40).join(", ")||"—"}`;
}

async function handleBotUpdate(env, update, appUrl) {
  if (!update || typeof update !== "object") return;
  const cfg = getConfig(env); if (!cfg.BOT_TOKEN) return;
  if (update.my_chat_member && typeof update.my_chat_member === "object") {
    const c = update.my_chat_member.chat, st = update.my_chat_member.new_chat_member?.status;
    if (c && c.id && ["member","administrator"].includes(st)) await tg(cfg.BOT_TOKEN, "leaveChat", { chat_id: c.id });
    return;
  }
  const msg = update.message; if (!msg || typeof msg !== "object" || !msg.chat || msg.chat.type !== "private") return;
  const uid = String(msg.from?.id || msg.chat.id); await trackUserVisit(env, "tg", uid);
  if (!checkRateLimit(`tg:${uid}`, 8)) return;
  const text = (typeof msg.text === "string" ? msg.text : "").trim();
  if ((text === "/stats" || text === "/amar") && isAdminNumericId(cfg, uid)) { await tg(cfg.BOT_TOKEN, "sendMessage", { chat_id: msg.chat.id, text: await formatStatsMessage(env) }); return; }
  if (text.startsWith("/start") || text === "/app" || text === "/hava") {
    await tg(cfg.BOT_TOKEN, "sendMessage", {
      chat_id: msg.chat.id, parse_mode: "HTML",
      text: "🌤 <b>هواشناسی زنده شهرهای فارس</b>\n\nدمای لحظه‌ای (ایستگاه‌های فرودگاهی و مدل‌های جوی)، نمودار ۲۴ ساعته و ۳۰ روزه، رادار، کیفیت هوا و نجوم.\n\n🔒 بدون دسترسی به GPS، دوربین یا مخاطبین.\n© All rights reserved by <b>Parsa Juju</b>",
      reply_markup: { inline_keyboard: [[{ text: "🌤 باز کردن اپلیکیشن هواشناسی", web_app: { url: appUrl } }], [{ text: "📢 عضویت در کانال تعطیلی فارس", url: "https://t.me/TatiliFars" }]] },
    });
  }
}

async function handleBaleUpdate(env, update, appUrl) {
  if (!update || typeof update !== "object") return;
  const cfg = getConfig(env); if (!cfg.BALE_TOKEN) return;
  const msg = update.message; if (!msg || typeof msg !== "object" || !msg.chat || msg.chat.type !== "private") return;
  const uid = String(msg.from?.id || msg.chat.id); await trackUserVisit(env, "bale", uid);
  if (!checkRateLimit(`bale:${uid}`, 8)) return;
  const text = (typeof msg.text === "string" ? msg.text : "").trim();
  if ((text === "/stats" || text === "/amar") && isAdminNumericId(cfg, uid)) { await baleApi(cfg.BALE_TOKEN, "sendMessage", { chat_id: msg.chat.id, text: await formatStatsMessage(env) }); return; }
  if (text.startsWith("/start") || text === "/app" || text === "/hava") {
    await baleApi(cfg.BALE_TOKEN, "sendMessage", {
      chat_id: msg.chat.id,
      text: "🌤 هواشناسی زنده شهرهای فارس\n\nدمای لحظه‌ای، نمودار ۲۴ ساعته و ۳۰ روزه، رادار، کیفیت هوا و نجوم.\n\n🔒 بدون دسترسی به GPS، دوربین یا مخاطبین.\n© All rights reserved by Parsa Juju",
      reply_markup: { inline_keyboard: [[{ text: "🌤 باز کردن اپلیکیشن هواشناسی", web_app: { url: appUrl } }], [{ text: "📢 عضویت در کانال تعطیلی فارس", url: "https://ble.ir/TatiliFars" }]] },
    });
  }
}

async function buildAdminStatusObj(env, cfg, cacheSource = "RAM") {
  const [notice, stats] = await Promise.all([getAdminNotice(env), loadUsersStats(env)]);
  return { updatedAt: memWeatherCache?.data?.updatedAtFa || "هنوز کش نشده", cacheSource, requests: isolateReqCount, hasTg: Boolean(cfg.BOT_TOKEN), hasBale: Boolean(cfg.BALE_TOKEN), hasKv: Boolean(env.BOT_KV), notice, users: summarizeUsersStats(stats) };
}

export default {
  async fetch(request, env, ctx) {
    try {
      isolateReqCount += 1;
      const url = new URL(request.url), cfg = getConfig(env), clientIp = request.headers.get("CF-Connecting-IP") || "0.0.0.0", clientFp = await getClientFingerprint(request);
      if (request.method !== "GET" && request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: securityHeaders() });

      if (url.pathname === "/api/track" && request.method === "POST") {
        const validPage = await verifyBoundToken(cfg.SIGNING_KEY, "miniapp", clientFp, request.headers.get("X-Page-Token") || "");
        const tgInit = request.headers.get("X-Tg-Init-Data") || "";
        const tgCheck = tgInit ? await verifyTelegramInitData(tgInit, cfg.BOT_TOKEN) : { valid: false, userId: null };
        if (!validPage && !tgCheck.valid) return jsonResponse({ ok: false }, 403);
        const parsed = await readJsonLimited(request, 2048);
        if (parsed.tooLarge) return jsonResponse({ ok: false }, 413);
        const body = parsed.data || {};
        const platform = tgCheck.valid ? "tg" : (body.platform === "bale" ? "bale" : body.platform === "tg" ? "tg" : "web");
        const uid = tgCheck.userId || (typeof body.uid === "string" || typeof body.uid === "number" ? String(body.uid) : "");
        const trackTask = trackUserVisit(env, platform, uid).catch(() => {});
        if (ctx?.waitUntil) ctx.waitUntil(trackTask); else await trackTask;
        return jsonResponse({ ok: true });
      }

      if (url.pathname === "/api/history" && request.method === "GET") {
        if (!checkRateLimit(`hist:${clientIp}`, 30)) return jsonResponse({ error: "Too Many Requests" }, 429);
        if (!(await verifyBoundToken(cfg.SIGNING_KEY, "miniapp", clientFp, request.headers.get("X-Page-Token") || ""))) return jsonResponse({ error: "Forbidden" }, 403);
        const rawCity = (url.searchParams.get("city") || "").trim().toLowerCase();
        const cityId = rawCity === "" ? "shiraz" : rawCity;
        if (!CITY_ID_SET.has(cityId)) return jsonResponse({ error: "Invalid city" }, 400);
        try {
          return jsonResponse(await getCity30DayHistory(env, ctx, cityId), 200, { "Cache-Control": "private, max-age=1800, stale-while-revalidate=3600" });
        } catch {
          return jsonResponse({ error: "Archive unavailable" }, 502);
        }
      }

      if (url.pathname === "/api/preview-auth" && request.method === "POST") {
        if (!checkRateLimit(`pvauth:${clientIp}`, 12)) return jsonResponse({ ok: false, error: "تعداد تلاش زیاد است." }, 429);
        if (!cfg.ADMIN_PASS) return jsonResponse({ ok: false, error: "دسترسی مدیریت غیرفعال است." }, 503);
        const lockState = await getAdminLockState(env, clientIp);
        if (lockState.locked) return jsonResponse({ ok: false, error: `تلاش ناموفق زیاد بود. ${Math.max(1, Math.ceil(lockState.retrySec / 60))} دقیقه دیگر امتحان کنید.` }, 429);
        const parsed = await readJsonLimited(request, 2048);
        if (parsed.tooLarge) return jsonResponse({ ok: false, error: "درخواست بیش از حد بزرگ است." }, 413);
        if (!parsed.ok || !parsed.data || typeof parsed.data.password !== "string") return jsonResponse({ ok: false, error: "درخواست نامعتبر." }, 400);
        if (!timingSafeEqual(parsed.data.password.trim().slice(0, 256), cfg.ADMIN_PASS)) {
          await recordAdminFail(env, lockState);
          await new Promise((r) => setTimeout(r, 350));
          return jsonResponse({ ok: false, error: "رمز عبور اشتباه است." }, 401);
        }
        await clearAdminFails(env, lockState.key);
        return jsonResponse({ ok: true });
      }

      if (url.pathname.startsWith("/api/admin/")) {
        if (!cfg.ADMIN_PASS) return jsonResponse({ ok: false, error: "دسترسی مدیریت غیرفعال است." }, 503);
        if (url.pathname === "/api/admin/login" && request.method === "POST") {
          const lockState = await getAdminLockState(env, clientIp);
          if (lockState.locked) return jsonResponse({ ok: false, error: `تلاش ناموفق زیاد بود. ${Math.max(1, Math.ceil(lockState.retrySec / 60))} دقیقه دیگر امتحان کنید.` }, 429);
          const parsed = await readJsonLimited(request, 2048);
          if (parsed.tooLarge) return jsonResponse({ ok: false, error: "درخواست بیش از حد بزرگ است." }, 413);
          if (!parsed.ok || !parsed.data || typeof parsed.data.password !== "string") return jsonResponse({ ok: false, error: "درخواست نامعتبر." }, 400);
          if (!timingSafeEqual(parsed.data.password.trim().slice(0, 256), cfg.ADMIN_PASS)) { await recordAdminFail(env, lockState); return jsonResponse({ ok: false, error: "رمز عبور اشتباه است." }, 401); }
          await clearAdminFails(env, lockState.key);
          return jsonResponse({ ok: true, token: await createBoundToken(cfg.ADMIN_SIGNING_KEY, "admin", clientFp, ADMIN_SESSION_MS), status: await buildAdminStatusObj(env, cfg, memWeatherCache ? "RAM" : "Empty") });
        }
        if (!(await verifyBoundToken(cfg.ADMIN_SIGNING_KEY, "admin", clientFp, request.headers.get("X-Admin-Token") || ""))) return jsonResponse({ ok: false, error: "نشست مدیریت منقضی شده." }, 401);
        if (url.pathname === "/api/admin/status" && request.method === "GET") return jsonResponse({ ok: true, status: await buildAdminStatusObj(env, cfg, memWeatherCache ? "RAM" : "Empty") });
        if (url.pathname === "/api/admin/refresh" && request.method === "POST") {
          try { const { data, source } = await getWeatherAndAqiPayload(env, ctx, true); return jsonResponse({ ok: true, data, status: await buildAdminStatusObj(env, cfg, source) }); }
          catch { return jsonResponse({ ok: false, error: "به‌روزرسانی انجام نشد." }, 502); }
        }
        if (url.pathname === "/api/admin/notice" && request.method === "POST") {
          const parsed = await readJsonLimited(request, 2048);
          if (parsed.tooLarge) return jsonResponse({ ok: false, error: "متن بیش از حد طولانی است." }, 413);
          if (!parsed.ok || !parsed.data || (parsed.data.text !== undefined && typeof parsed.data.text !== "string")) return jsonResponse({ ok: false, error: "داده نامعتبر." }, 400);
          return jsonResponse({ ok: true, notice: await setAdminNotice(env, parsed.data.text || "") });
        }
        return jsonResponse({ ok: false, error: "Not Found" }, 404);
      }

      if (request.method === "GET") {
        if (!checkRateLimit(`ip:${clientIp}`, 45)) return new Response("Too Many Requests", { status: 429, headers: securityHeaders() });
        if (url.pathname === "/sw.js") {
          return new Response("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',()=>{});", {
            headers: securityHeaders({ "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=3600", "Service-Worker-Allowed": "/" }),
          });
        }
        if (url.pathname === "/favicon.ico") {
          return new Response("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='16' fill='#0d3d85'/><circle cx='32' cy='28' r='12' fill='#fbbf24'/><path d='M18 44h28a8 8 0 0 0 1-16 11 11 0 0 0-21-2 9 9 0 0 0-8 18z' fill='#fff'/></svg>", {
            headers: securityHeaders({ "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=86400" }),
          });
        }
        if (url.pathname === "/manifest.json") {
          return jsonResponse({
            name: "هواشناسی زنده فارس | TatiliFars", short_name: "هواشناسی فارس", start_url: "/", scope: "/", display: "standalone",
            background_color: "#141112", theme_color: "#141112",
            icons: [{ src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 192 192'%3E%3Crect width='192' height='192' rx='44' fill='%230d3d85'/%3E%3Ccircle cx='96' cy='86' r='36' fill='%23fbbf24'/%3E%3Cpath d='M52 132h88a24 24 0 0 0 3-47.8A34 34 0 0 0 76 76a28 28 0 0 0-24 56z' fill='%23fff'/%3E%3C/svg%3E", sizes: "192x192", type: "image/svg+xml", purpose: "any maskable" }]
          }, 200, { "Cache-Control": "public, max-age=86400" });
        }
        if (url.pathname === "/api/data") {
          const validPage = await verifyBoundToken(cfg.SIGNING_KEY, "miniapp", clientFp, request.headers.get("X-Page-Token") || "");
          const tgInit = request.headers.get("X-Tg-Init-Data") || "";
          const tgCheck = tgInit ? await verifyTelegramInitData(tgInit, cfg.BOT_TOKEN) : { valid: false };
          if (!validPage && !tgCheck.valid) return jsonResponse({ error: "Forbidden" }, 403);
          try {
            const [wRes, notice] = await Promise.all([getWeatherAndAqiPayload(env, ctx, false), getAdminNotice(env)]);
            return jsonResponse({ ...wRes.data, stale: wRes.stale, notice }, 200, { "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600" });
          } catch {
            return jsonResponse({ error: "Upstream unavailable" }, 502);
          }
        }
        const ua = (request.headers.get("User-Agent") || "").toLowerCase(), ref = (request.headers.get("Referer") || "").toLowerCase();
        const isBaleClient = ua.includes("bale") || ref.includes("bale.ai") || ref.includes("ble.ir");
        const isTgClient = !isBaleClient && (ua.includes("telegram") || ref.includes("telegram.org") || ref.includes("t.me") || url.searchParams.has("tgWebAppPlatform"));
        const [pageToken, weatherRes, initialNotice] = await Promise.all([
          createBoundToken(cfg.SIGNING_KEY, "miniapp", clientFp, 6 * 60 * 60 * 1000),
          getWeatherAndAqiPayload(env, ctx, false).catch(() => ({ data: null, stale: true })),
          getAdminNotice(env),
        ]);
        return new Response(renderMiniAppHtml(pageToken, weatherRes.data, initialNotice, isBaleClient, weatherRes.stale, isTgClient), {
          headers: securityHeaders({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60, s-maxage=120" }),
        });
      }

      if (request.method === "POST") {
        const parsed = await readJsonLimited(request, MAX_POST_BYTES);
        if (parsed.tooLarge) return new Response("Payload Too Large", { status: 413, headers: securityHeaders() });
        const appUrl = `${url.origin}/`;
        if (url.pathname === "/bale" || url.pathname.startsWith("/bale/")) {
          if (!cfg.BALE_SECRET || !timingSafeEqual(url.pathname.replace(/^\/bale\/?/, "").trim(), cfg.BALE_SECRET)) return new Response("Forbidden", { status: 403, headers: securityHeaders() });
          if (!parsed.ok || !parsed.data) return new Response("Bad Request", { status: 400, headers: securityHeaders() });
          const baleTask = handleBaleUpdate(env, parsed.data, appUrl).catch(() => {});
          if (ctx?.waitUntil) ctx.waitUntil(baleTask); else await baleTask;
          return new Response("OK", { headers: securityHeaders() });
        }
        if (!cfg.WEBHOOK_SECRET || !timingSafeEqual(request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "", cfg.WEBHOOK_SECRET)) return new Response("Unauthorized", { status: 403, headers: securityHeaders() });
        if (!parsed.ok || !parsed.data) return new Response("Bad Request", { status: 400, headers: securityHeaders() });
        const tgTask = handleBotUpdate(env, parsed.data, appUrl).catch(() => {});
        if (ctx?.waitUntil) ctx.waitUntil(tgTask); else await tgTask;
        return new Response("OK", { headers: securityHeaders() });
      }
      return new Response("OK", { headers: securityHeaders() });
    } catch {
      return jsonResponse({ error: "Internal Server Error" }, 500);
    }
  },
};
