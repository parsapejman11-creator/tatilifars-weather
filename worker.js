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
const EDGE_CACHE_KEY = "https://cache.tatilifars.internal/weather-v22";
const EDGE_FORECAST_KEY = "https://cache.tatilifars.internal/upstream-forecast-v1";
const EDGE_AQI_KEY = "https://cache.tatilifars.internal/upstream-aqi-v1";
const EDGE_METAR_KEY = "https://cache.tatilifars.internal/upstream-metar-v1";
const KV_DATA_KEY = "miniapp_data_v22";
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
      if (/GR|GS/.test(wx) || /\b(GR|GS)\b/.test(raw)) overrideCode = 96;
      else if (/TS/.test(wx) || /\bTS/.test(raw)) overrideCode = 95;
      else if (/SN/.test(wx) || /\b(-|\+)?SN/.test(raw)) overrideCode = 71;
      else if (/\+RA|\+SHRA/.test(wx) || /\+(SH)?RA/.test(raw)) overrideCode = 65;
      else if (/DZ/.test(wx) || /\b(-|\+)?DZ/.test(raw)) overrideCode = 51;
      else if (/RA|SH/.test(wx) || /\b(-|\+)?(SH)?RA/.test(raw)) overrideCode = 61;
      else if (/FG|BR/.test(wx) || /\b(FG|BR)\b/.test(raw)) overrideCode = 45;
      else if (/DU|SA|HZ/.test(wx) || /\b(DU|SA|HZ)\b/.test(raw)) overrideCode = 48;
      map[item.icaoId] = {
        temp: Number.isFinite(item.temp) ? Math.round(item.temp) : null,
        dewp: Number.isFinite(item.dewp) ? Math.round(item.dewp) : null,
        wspd: Number.isFinite(item.wspd) ? Math.round(item.wspd * 1.852) : null,
        altim: Number.isFinite(item.altim) ? Math.round(item.altim) : null,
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
  const faShort = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "short", timeZone: "Asia/Tehran" });
  const faFull = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Tehran" });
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
        const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m,cloud_cover,dew_point_2m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,precipitation_hours,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset,daylight_duration,sunshine_duration&timezone=Asia%2FTehran&forecast_days=7`, { signal: AbortSignal.timeout(6000) });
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
        const res = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lats}&longitude=${lons}&current=us_aqi,european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide&timezone=Asia%2FTehran`, { signal: AbortSignal.timeout(4500) });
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
  const faDayFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", timeZone: "Asia/Tehran" });
  const enDayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Asia/Tehran" });

  const citiesData = CITIES.map((c, idx) => {
    const w = wList[idx] && typeof wList[idx] === "object" ? wList[idx] : {};
    const a = aList[idx] && typeof aList[idx] === "object" ? aList[idx] : {};
    const cur = w.current && typeof w.current === "object" ? w.current : {};
    const aCur = a.current && typeof a.current === "object" ? a.current : {};
    const daily = w.daily && typeof w.daily === "object" ? w.daily : {};
    const hourly = w.hourly && typeof w.hourly === "object" ? w.hourly : {};
    const metar = metarMap[c.icao] || {};
    const hTimes = Array.isArray(hourly.time) ? hourly.time : [];
    const dTimes = Array.isArray(daily.time) ? daily.time : [];
    let startIdx = 0;
    if (hTimes.length) { const f = hTimes.findIndex((t) => typeof t === "string" && t.startsWith(nowHourIso)); if (f >= 0) startIdx = f; }
    const nextHours = [];
    for (let i = startIdx; i < Math.min(startIdx + 24, hTimes.length); i++) {
      let hCode = Math.round(numOr(hourly.weather_code?.[i], 0));
      const hPrecip = Number(Math.max(0, numOr(hourly.precipitation?.[i], 0)).toFixed(1));
      const hPop = Math.max(0, Math.min(100, Math.round(numOr(hourly.precipitation_probability?.[i], 0))));
      if (hCode <= 3 && (hPrecip > 0.05 || hPop >= 75)) hCode = 61;
      const hWind = Math.max(0, Math.round(numOr(hourly.wind_speed_10m?.[i], 0)));
      const hGust = Math.max(hWind, Math.round(numOr(hourly.wind_gusts_10m?.[i], hWind)));
      const stormRisk = [95, 96, 99].includes(hCode) ? 85 : Math.min(80, Math.round((hPop * 0.45) + (hGust > 35 ? 25 : 0)));
      const hTmp = Math.round(numOr(hourly.temperature_2m?.[i], 0));
      const hDayRaw = hourly.is_day?.[i];
      nextHours.push({
        t: safeStr(hTimes[i], "", 24).slice(11, 16) || "00:00",
        tmp: hTmp,
        fl: Math.round(numOr(hourly.apparent_temperature?.[i], hTmp)),
        hum: Math.max(0, Math.min(100, Math.round(numOr(hourly.relative_humidity_2m?.[i], 40)))),
        cld: Math.max(0, Math.min(100, Math.round(numOr(hourly.cloud_cover?.[i], 0)))),
        c: hCode, p: hPop, mm: hPrecip, w: hWind, g: hGust, sr: stormRisk,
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

    let liveCode = Math.round(numOr(cur.weather_code, 0));
    const curRain = Math.max(0, numOr(cur.rain, 0)) + Math.max(0, numOr(cur.showers, 0)) + Math.max(0, numOr(cur.precipitation, 0));
    const curSnow = Math.max(0, numOr(cur.snowfall, 0));
    const nowPop = nextHours[0]?.p ?? 0, nowHP = Math.max(0, numOr(hourly.precipitation?.[startIdx], 0));
    if (metar.overrideCode !== null && metar.overrideCode !== undefined) liveCode = metar.overrideCode;
    else if (curSnow > 0 && curRain > 0) liveCode = 66;
    else if (curSnow > 0) liveCode = 71;
    else if (curRain >= 5) liveCode = 65;
    else if (curRain > 0 || nowHP > 0.05) liveCode = curRain >= 1.5 ? 63 : 51;
    else if (liveCode <= 3 && nowPop >= 70) liveCode = 51;
    if (nextHours[0]) {
      nextHours[0].c = liveCode;
      nextHours[0].tmp = finalTemp;
      nextHours[0].fl = finalFeels;
      nextHours[0].w = finalWind;
      nextHours[0].g = Math.max(nextHours[0].g, finalGust);
      nextHours[0].hum = curHum;
      nextHours[0].cld = curCloud;
      nextHours[0].d = curDay;
    }

    const nextDays = [];
    for (let d = 0; d < Math.min(7, dTimes.length); d++) {
      const dStr = safeStr(dTimes[d], "", 16);
      const dateObj = new Date(`${dStr}T12:00:00Z`);
      const validDt = !Number.isNaN(dateObj.getTime());
      nextDays.push({
        dayFa: d === 0 ? "امروز" : d === 1 ? "فردا" : (validDt ? faDayFmt.format(dateObj) : dStr),
        dayEn: d === 0 ? "Today" : d === 1 ? "Tomorrow" : (validDt ? enDayFmt.format(dateObj) : dStr),
        c: Math.round(numOr(daily.weather_code?.[d], 0)),
        min: Math.round(numOr(daily.temperature_2m_min?.[d], 0)),
        max: Math.round(numOr(daily.temperature_2m_max?.[d], 0)),
        p: Math.max(0, Math.min(100, Math.round(numOr(daily.precipitation_probability_max?.[d], 0)))),
        mm: Number(Math.max(0, numOr(daily.precipitation_sum?.[d], 0)).toFixed(1)),
        rh: Math.max(0, Math.round(numOr(daily.precipitation_hours?.[d], 0))),
        w: Math.max(0, Math.round(numOr(daily.wind_speed_10m_max?.[d], 0))),
        g: Math.max(0, Math.round(numOr(daily.wind_gusts_10m_max?.[d], 0))),
        sr: safeStr(daily.sunrise?.[d], "", 24).slice(11, 16) || "06:45",
        ss: safeStr(daily.sunset?.[d], "", 24).slice(11, 16) || "17:05",
        dl: Math.max(0, Math.round(numOr(daily.daylight_duration?.[d], 36600))),
        sn: Math.max(0, Math.round(numOr(daily.sunshine_duration?.[d], 24000))),
      });
    }
    const dewPoint = Number.isFinite(metar.dewp) && isAirportCity
      ? metar.dewp
      : Math.round(numOr(hourly.dew_point_2m?.[startIdx], finalTemp - (100 - curHum) / 5));
    const avgWeekMax = Math.round(nextDays.reduce((s, x) => s + x.max, 0) / Math.max(1, nextDays.length));
    const vsUsual = numOr(daily.temperature_2m_max?.[0], finalTemp) - avgWeekMax;

    return {
      id: c.id, name: c.name, en: c.en, lat: c.lat, lon: c.lon, icao: c.icao, stationFa: c.stationFa, stationEn: c.stationEn,
      metarLive: hasMetarTemp, modelTemp,
      temp: finalTemp, feels: finalFeels, hum: curHum, dew: dewPoint,
      press: Math.round((isAirportCity && Number.isFinite(metar.altim) && metar.altim > 0) ? metar.altim : numOr(cur.pressure_msl, 1015)),
      cloud: curCloud,
      precip: Number(Math.max(0, numOr(cur.precipitation, nowHP)).toFixed(1)),
      pop: Math.max(nowPop, Math.max(0, Math.min(100, Math.round(numOr(daily.precipitation_probability_max?.[0], 0))))),
      wind: finalWind,
      gust: finalGust,
      wdir: ((Math.round(numOr(cur.wind_direction_10m, 0)) % 360) + 360) % 360,
      stormRisk: nextHours[0]?.sr ?? 0, vsUsual: Math.round(vsUsual),
      sr: safeStr(daily.sunrise?.[0], "", 24).slice(11, 16) || "06:45",
      ss: safeStr(daily.sunset?.[0], "", 24).slice(11, 16) || "17:05",
      daylightSec: Math.max(0, Math.round(numOr(daily.daylight_duration?.[0], 36600))),
      sunshineSec: Math.max(0, Math.round(numOr(daily.sunshine_duration?.[0], 24000))),
      day: curDay,
      code: liveCode, min: Math.round(numOr(daily.temperature_2m_min?.[0], 0)), max: Math.round(numOr(daily.temperature_2m_max?.[0], 0)),
      aqi: Math.max(0, Math.round(numOr(aCur.us_aqi, 45))), euAqi: Math.max(0, Math.round(numOr(aCur.european_aqi, 35))),
      pm25: Number(Math.max(0, numOr(aCur.pm2_5, 12)).toFixed(1)), pm10: Number(Math.max(0, numOr(aCur.pm10, 18)).toFixed(1)),
      o3: Math.max(0, Math.round(numOr(aCur.ozone, 42))), no2: Math.max(0, Math.round(numOr(aCur.nitrogen_dioxide, 14))),
      so2: Number(Math.max(0, numOr(aCur.sulphur_dioxide, 2.1)).toFixed(1)), co: Math.max(0, Math.round(numOr(aCur.carbon_monoxide, 210))),
      hourly: nextHours, daily: nextDays,
    };
  });
  const payload = {
    ts: Date.now(),
    updatedAtFa: new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran" }).format(nowDate),
    updatedAtEn: new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran" }).format(nowDate),
    dateFa: new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Tehran" }).format(nowDate),
    dateEn: new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Tehran" }).format(nowDate),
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
<link rel="manifest" href="/manifest.json"/>
${sdkScript}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@100;200;300;400;500;600;700;800&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<noscript><link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@300;400;600;700&display=swap" rel="stylesheet"></noscript>
<style>
:root{
  --app-vh:100dvh;
  --safe-top:env(safe-area-inset-top,0px);--safe-bottom:env(safe-area-inset-bottom,0px);
  --safe-left:env(safe-area-inset-left,0px);--safe-right:env(safe-area-inset-right,0px);
  --bg1:#0d3d85;--bg2:#1e60b8;--bg3:#4f94db;--card:rgba(12,24,46,0.52);--card-glass:rgba(10,20,40,0.74);--card-border:rgba(255,255,255,0.16);
  --tile-bg:rgba(255,255,255,0.11);--fg:#ffffff;--muted:rgba(255,255,255,0.78);--accent:#93c5fd;--accent-fg:#0b1320;
  --pill-bg:rgba(15,28,52,0.86);--pill-fg:#cbd5e1;--pill-active-bg:#93c5fd;--pill-active-fg:#0b1320;
  --menu-bg:rgba(15,28,52,0.86);--menu-fg:#f8fafc;--divider:rgba(255,255,255,0.11);
  --ease-snappy:cubic-bezier(0.22,1,0.36,1);
}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
html{min-height:100%;overscroll-behavior-y:none;scroll-padding-bottom:calc(128px + var(--safe-bottom,env(safe-area-inset-bottom,0px)))}
body{font-family:'Vazirmatn',system-ui,-apple-system,Tahoma,sans-serif;color:var(--fg);min-height:100vh;min-height:100svh;min-height:100dvh;min-height:var(--app-vh,100dvh);overflow-x:hidden;position:relative;background:linear-gradient(175deg,var(--bg1) 0%,var(--bg2) 52%,var(--bg3) 100%);transition:background .6s ease,color .28s ease}
body.theme-clear-day{--bg1:#0c3b82;--bg2:#1d5db3;--bg3:#5296db}
body.theme-clear-night{--bg1:#040812;--bg2:#0b1529;--bg3:#162642}
body.theme-partly-day{--bg1:#184378;--bg2:#3367a0;--bg3:#6b95c2}
body.theme-partly-night{--bg1:#070f1f;--bg2:#122240;--bg3:#223860}
body.theme-cloudy{--bg1:#243140;--bg2:#3b4d63;--bg3:#5a6e85}
body.theme-cloudy-night{--bg1:#0b121f;--bg2:#172235;--bg3:#27364f}
body.theme-drizzle{--bg1:#152738;--bg2:#274057;--bg3:#3e5c75}
body.theme-rain{--bg1:#0b1420;--bg2:#142233;--bg3:#1f3247}
body.theme-heavy-rain{--bg1:#08101a;--bg2:#111f30;--bg3:#1c3047}
body.theme-hail{--bg1:#111d2a;--bg2:#1f3346;--bg3:#345068}
body.theme-storm{--bg1:#050810;--bg2:#101725;--bg3:#1c2537}
body.theme-snow{--bg1:#243a52;--bg2:#416180;--bg3:#7293b3}
body.theme-sleet{--bg1:#1a2b3c;--bg2:#2e465d;--bg3:#4b6781}
body.theme-fog{--bg1:#2b353f;--bg2:#455362;--bg3:#687786}
body.theme-dust{--bg1:#4c361f;--bg2:#745633;--bg3:#a27f55}
body.theme-windstorm{--bg1:#1a242f;--bg2:#2c3b49;--bg3:#485c6d}

body.mode-dark{
  --bg1:#141112;--bg2:#1d1719;--bg3:#261e20;
  --card:rgba(36,30,32,0.92);--card-glass:rgba(36,30,32,0.92);--card-border:rgba(255,240,240,0.09);
  --tile-bg:rgba(235,210,210,0.12);--fg:#faf5f5;--muted:#c4b3b5;
  --accent:#e6c2c2;--accent-fg:#1a1314;
  --pill-bg:#e3c4c4;--pill-fg:#22191a;--pill-active-bg:#1a1415;--pill-active-fg:#faf5f5;
  --menu-bg:#382e30;--menu-fg:#f5eaea;--divider:rgba(255,240,240,0.08);
}
body.mode-light{
  --bg1:#d2cfd1;--bg2:#e1dee0;--bg3:#efedef;
  --card:rgba(252,251,252,0.92);--card-glass:rgba(252,251,252,0.92);--card-border:rgba(24,20,22,0.07);
  --tile-bg:rgba(40,34,36,0.09);--fg:#181516;--muted:#5c5457;
  --accent:#363032;--accent-fg:#ffffff;
  --pill-bg:#3b3537;--pill-fg:#e6dfe1;--pill-active-bg:#ffffff;--pill-active-fg:#181516;
  --menu-bg:#dad4d6;--menu-fg:#1f1b1c;--divider:rgba(24,20,22,0.08);
}

#gl-bg,#scene-mid,#fx-fg{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:block}
#gl-bg{z-index:0}
#scene-mid{z-index:1}
#fx-fg{z-index:12}

body.wx-frost .m-card,body.wx-frost .g-tile{
  border-top:2px solid rgba(240,249,255,0.75);
  box-shadow:inset 0 6px 14px -4px rgba(224,242,254,0.34),0 8px 24px rgba(0,0,0,0.14);
}
body.wx-snow .m-card::before{
  content:"";position:absolute;top:-1px;left:18px;right:18px;height:4px;border-radius:0 0 8px 8px;
  background:linear-gradient(90deg,rgba(255,255,255,0.1),rgba(255,255,255,0.85) 35%,rgba(240,249,255,0.92) 65%,rgba(255,255,255,0.1));
  pointer-events:none;
}
.t-ltr{direction:ltr;unicode-bidi:isolate;display:inline-block;font-variant-numeric:tabular-nums}
.inline-ico{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}

.compact-header{
  position:fixed;top:0;left:0;right:0;z-index:30;
  display:flex;align-items:center;justify-content:center;gap:10px;
  padding:calc(10px + var(--safe-top,env(safe-area-inset-top,0px))) calc(16px + var(--safe-right,env(safe-area-inset-right,0px))) 18px calc(16px + var(--safe-left,env(safe-area-inset-left,0px)));
  background:linear-gradient(180deg,var(--bg1) 0%,rgba(0,0,0,0) 100%);
  backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
  -webkit-mask-image:linear-gradient(180deg,#000 62%,transparent 100%);
  mask-image:linear-gradient(180deg,#000 62%,transparent 100%);
  opacity:0;pointer-events:none;transform:translate3d(0,-8px,0);
  transition:opacity .24s var(--ease-snappy),transform .24s var(--ease-snappy);will-change:opacity,transform;
}
.compact-header.show{opacity:1;transform:translate3d(0,0,0)}
.ch-temp{font-size:30px;font-weight:800;letter-spacing:-0.8px}.ch-cond,.ch-city{font-size:14px;font-weight:600;opacity:0.88}

.app{position:relative;z-index:4;max-width:460px;margin:0 auto;padding:calc(12px + var(--safe-top,env(safe-area-inset-top,0px))) calc(16px + var(--safe-right,env(safe-area-inset-right,0px))) calc(156px + env(safe-area-inset-bottom,0px)) calc(16px + var(--safe-left,env(safe-area-inset-left,0px)));padding-bottom:calc(156px + var(--safe-bottom,env(safe-area-inset-bottom,0px)));transition:opacity .24s var(--ease-snappy),transform .28s var(--ease-snappy),visibility .24s step-end}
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
.tab-view.active{display:flex;padding-bottom:16px}
.tab-view.anim-next{animation:slideFromRight .24s var(--ease-snappy)}
.tab-view.anim-prev{animation:slideFromLeft .24s var(--ease-snappy)}
@keyframes slideFromRight{from{opacity:0;transform:translate3d(22px,0,0)}to{opacity:1;transform:translate3d(0,0,0)}}
@keyframes slideFromLeft{from{opacity:0;transform:translate3d(-22px,0,0)}to{opacity:1;transform:translate3d(0,0,0)}}

.hero-top-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px}
.city-pill-btn{display:inline-flex;align-items:center;gap:6px;background:var(--card);border:1px solid var(--card-border);color:var(--fg);padding:7px 14px;border-radius:999px;font-family:inherit;font-size:13.5px;font-weight:700;cursor:pointer}
.date-badge{font-size:12px;color:var(--muted);font-weight:500}

.hero-stage{position:relative;z-index:2;isolation:isolate;text-align:center;padding:18px 0 18px;overflow:visible;border-radius:26px;transform-origin:center top;will-change:transform,opacity}
.big-temp-wrap{position:relative;z-index:2;display:inline-flex;align-items:flex-start;justify-content:center;direction:ltr;unicode-bidi:isolate;margin:4px 0 4px;cursor:pointer;transition:transform .2s var(--ease-snappy)}
.big-temp-wrap:active{transform:scale(0.96)}
.big-temp{font-size:152px;font-weight:100;line-height:0.88;letter-spacing:-8px;font-variant-numeric:tabular-nums;text-shadow:0 6px 28px rgba(0,0,0,0.22)}
.big-deg{width:24px;height:24px;border:2px solid currentColor;border-radius:50%;margin-top:8px;margin-left:5px;opacity:0.86}
.hero-cond-row{position:relative;z-index:2;display:flex;align-items:center;justify-content:center;gap:8px;font-size:18px;font-weight:600;margin-top:6px}
.hero-mini-svg{width:26px;height:26px}
.hero-sub-row{position:relative;z-index:2;font-size:13px;color:var(--muted);margin-top:5px;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px}
.hero-actions{position:relative;z-index:2;display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:14px}
.soft-pill{display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border-radius:999px;background:var(--card);border:1px solid var(--card-border);font-size:12px;font-weight:500}
.action-pill{display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border-radius:999px;background:var(--accent);color:var(--accent-fg);border:none;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer}

.scrub-overlay{
  position:fixed;inset:0;height:100vh;height:100svh;height:100dvh;height:var(--app-vh,100dvh);z-index:55;display:none;flex-direction:column;align-items:center;justify-content:space-between;
  padding:calc(32px + var(--safe-top,env(safe-area-inset-top,0px))) calc(20px + var(--safe-right,env(safe-area-inset-right,0px))) calc(32px + var(--safe-bottom,env(safe-area-inset-bottom,0px))) calc(20px + var(--safe-left,env(safe-area-inset-left,0px)));
  background:linear-gradient(180deg,rgba(0,0,0,0.16) 0%,rgba(0,0,0,0.04) 45%,rgba(0,0,0,0.44) 100%);
  touch-action:none;overscroll-behavior:none;
}
.scrub-overlay.open{display:flex;animation:fadeInScrub .24s var(--ease-snappy)}
@keyframes fadeInScrub{from{opacity:0}to{opacity:1}}
.scrub-top-time{font-size:15px;font-weight:700;letter-spacing:0.5px;padding:8px 20px;border-radius:999px;background:var(--card-glass);border:1px solid var(--card-border);box-shadow:inset 0 1px 0 rgba(255,255,255,0.14),0 8px 20px rgba(0,0,0,0.16)}
.scrub-center{text-align:center;margin:auto 0;width:100%;max-width:360px}
.scrub-big-t{font-size:clamp(84px,28vw,138px);font-weight:100;line-height:0.92;letter-spacing:-5px;text-shadow:0 8px 30px rgba(0,0,0,0.34);font-variant-numeric:tabular-nums}
.scrub-cond{font-size:clamp(17px,4.8vw,20px);font-weight:600;margin-top:8px;display:flex;align-items:center;justify-content:center;gap:8px}
.scrub-hint{font-size:12px;opacity:0.8;margin-top:10px}
.scrub-bottom{display:flex;flex-direction:column;align-items:center;gap:12px;width:100%;max-width:340px;padding:14px 16px;border-radius:26px;background:var(--card-glass);border:1px solid var(--card-border);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:inset 0 1px 0 rgba(255,255,255,0.14),0 14px 30px rgba(0,0,0,0.24)}
.scrub-slider-area{position:relative;width:100%;padding:6px 0 4px;direction:ltr}
.scrub-track-wrap{position:relative;width:100%;height:7px;border-radius:999px;background:rgba(255,255,255,0.18);overflow:hidden;direction:ltr}
body.mode-light .scrub-track-wrap{background:rgba(24,20,22,0.14)}
.scrub-track-fill{height:100%;width:0%;border-radius:999px;background:var(--accent);transition:width .06s linear}
.scrub-range{position:absolute;inset:0;width:100%;height:28px;top:-4px;margin:0;opacity:0;cursor:pointer;-webkit-appearance:none;appearance:none;touch-action:none}
.scrub-thumb-dot{position:absolute;top:50%;left:0%;width:16px;height:16px;border-radius:50%;background:var(--accent);border:2px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,0.35);transform:translate(-50%,-50%);pointer-events:none;transition:left .06s linear}
.scrub-ticks{display:flex;justify-content:space-between;width:100%;font-size:10px;color:var(--muted);direction:ltr;font-variant-numeric:tabular-nums;margin-top:4px}
.scrub-rain-pill{font-size:13px;font-weight:700;padding:6px 16px;border-radius:999px;background:var(--tile-bg);border:1px solid var(--card-border)}
.scrub-close-btn{background:var(--accent);color:var(--accent-fg);border:none;border-radius:999px;padding:9px 24px;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;transition:transform .16s var(--ease-snappy)}
.scrub-close-btn:active{transform:scale(0.96)}
@media (max-height:680px){
  .scrub-overlay{padding:calc(20px + var(--safe-top,env(safe-area-inset-top,0px))) 16px calc(20px + var(--safe-bottom,env(safe-area-inset-bottom,0px)))}
  .scrub-big-t{font-size:clamp(68px,22vw,98px)}
  .scrub-bottom{gap:9px;padding:12px 14px}
}

.m-card{position:relative;background:var(--card);border:1px solid var(--card-border);border-radius:28px;padding:16px 18px}
.m-head{display:flex;justify-content:space-between;align-items:center;font-size:13.5px;font-weight:700;margin-bottom:10px;gap:8px}
.m-head-muted{font-size:11.5px;color:var(--muted);font-weight:500}
.brief-txt{font-size:13px;line-height:1.75;opacity:0.92}
.sources-row{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.src-chip{font-size:11px;font-weight:600;padding:4px 10px;border-radius:999px;background:var(--tile-bg);color:var(--muted);display:inline-flex;align-items:center;gap:5px}
.src-dot{width:6px;height:6px;border-radius:50%;background:#10b981}

.rain-now-card{display:none}.rain-now-card.show{display:block}
.rn-grid{display:grid;grid-template-columns:46px 1fr;gap:8px;align-items:center;margin-top:6px}
.rn-lvls{display:flex;flex-direction:column;justify-content:space-between;height:64px;font-size:10px;color:var(--muted)}
.rn-dots-row{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;align-items:end;height:64px;border-bottom:1px solid var(--divider);padding-bottom:6px;direction:ltr}
.rn-col{display:flex;flex-direction:column;align-items:center;gap:4px}.rn-dot{width:12px;height:12px;border-radius:50%;background:#60a5fa}
.rn-times{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-top:5px;font-size:10px;color:var(--muted);text-align:center;direction:ltr;padding-right:54px}

.hourly-cards-row{display:flex;gap:8px;overflow-x:auto;padding:2px 0;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.hourly-cards-row::-webkit-scrollbar{display:none}
.h-card{flex-shrink:0;width:68px;background:var(--card);border:1px solid var(--card-border);border-radius:22px;padding:11px 6px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:6px;cursor:pointer;transition:transform .16s var(--ease-snappy)}
.h-card:active{transform:scale(0.95)}
.h-time{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums}.h-svg{width:26px;height:26px}.h-pop{font-size:10.5px;color:var(--accent);font-weight:700;min-height:14px}.h-temp{font-size:14.5px;font-weight:700}

.chart24-svg{width:100%;height:124px;display:block}

.daily-list{display:flex;flex-direction:column;gap:4px}
.d-row{display:grid;grid-template-columns:1.05fr 0.85fr 1.45fr;align-items:center;font-size:13.5px;font-weight:500;padding:7px 6px;border-radius:14px;cursor:pointer}
.d-row:active{background:var(--tile-bg)}
.d-mid{display:flex;align-items:center;gap:6px;justify-content:center}.d-svg{width:23px;height:23px}.d-pop{font-size:11px;color:var(--accent);font-weight:600;min-width:28px}
.d-temps{display:flex;align-items:center;justify-content:flex-end;gap:8px;font-size:13px}
.bar-wrap{width:58px;height:5px;border-radius:99px;background:var(--divider);overflow:hidden;direction:ltr}.bar-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,#60a5fa,#facc15)}

.fars-cities-card{background:var(--card-glass);border:1px solid var(--card-border);box-shadow:inset 0 1px 0 rgba(255,255,255,0.12),0 10px 24px rgba(0,0,0,0.16);overflow:hidden}
.fars-head-stack{display:flex;flex-direction:column;gap:2px}
.fars-map-sub{font-size:11px;color:var(--muted);font-weight:500}
.cm-tabs{position:relative;display:grid;grid-template-columns:repeat(4,1fr);gap:0;padding:4px;margin-bottom:10px;border-radius:999px;background:var(--tile-bg);border:1px solid var(--card-border);direction:ltr}
.cm-tab-thumb{position:absolute;top:4px;bottom:4px;left:4px;width:calc(25% - 2px);border-radius:999px;background:var(--accent);box-shadow:0 3px 10px rgba(0,0,0,0.18);transition:transform .24s var(--ease-snappy);pointer-events:none;z-index:0}
.cm-tab{position:relative;z-index:1;padding:6px 4px;border-radius:999px;border:none;background:transparent;color:var(--muted);font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;transition:opacity .16s ease}
.cm-tab.active{color:var(--accent-fg)}
.fars-map-stage{position:relative;width:100%;height:296px;border-radius:22px;overflow:hidden;background:radial-gradient(circle at 46% 42%,rgba(48,66,94,0.38) 0%,rgba(13,20,34,0.68) 72%,rgba(9,14,24,0.82) 100%);border:1px solid rgba(255,255,255,0.08);direction:ltr}
body.mode-light .fars-map-stage{background:radial-gradient(circle at 46% 42%,rgba(226,232,240,0.85) 0%,rgba(203,213,225,0.72) 100%);border-color:rgba(24,20,22,0.08)}
.fars-relief-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}
.fars-map-pts{position:absolute;inset:0;z-index:2}
.fars-map-pt{position:absolute;width:30px;height:30px;transform:translate(-50%,-50%);border:none;background:transparent;padding:0;margin:0;cursor:pointer;display:flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent}
.fars-map-dot{width:6px;height:6px;border-radius:50%;background:rgba(226,232,240,0.82);border:1px solid rgba(15,23,42,0.65);box-shadow:0 1px 3px rgba(0,0,0,0.45);transition:transform .16s var(--ease-snappy),opacity .16s ease;pointer-events:none}
body.mode-light .fars-map-dot{background:rgba(51,65,85,0.78);border-color:rgba(255,255,255,0.9);box-shadow:0 1px 2px rgba(15,23,42,0.22)}
.fars-map-pt.active .fars-map-dot{width:9px;height:9px;background:#f8fafc;border:2px solid #0f172a;box-shadow:0 0 0 5px rgba(226,232,240,0.22),0 2px 6px rgba(0,0,0,0.45)}
body.mode-light .fars-map-pt.active .fars-map-dot{background:#1e293b;border-color:#f8fafc;box-shadow:0 0 0 5px rgba(30,41,59,0.16),0 2px 6px rgba(15,23,42,0.2)}
.fars-map-pill{position:absolute;z-index:4;pointer-events:none;padding:4px 10px;border-radius:999px;background:rgba(22,31,48,0.86);border:1px solid rgba(226,232,240,0.22);color:#f8fafc;font-size:11.5px;font-weight:700;white-space:nowrap;box-shadow:0 6px 18px rgba(0,0,0,0.34);transform:translate(-50%,-100%);transition:transform .18s var(--ease-snappy),opacity .16s ease;display:inline-flex;align-items:center;gap:5px;direction:rtl}
body.mode-light .fars-map-pill{background:rgba(255,255,255,0.94);border-color:rgba(30,41,59,0.16);color:#0f172a;box-shadow:0 6px 16px rgba(15,23,42,0.16)}
.fars-map-pill.below{transform:translate(-50%,0)}
.fars-map-hint{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);z-index:3;padding:4px 12px;border-radius:999px;background:rgba(15,23,42,0.62);border:1px solid rgba(255,255,255,0.12);color:rgba(226,232,240,0.84);font-size:10.5px;font-weight:500;white-space:nowrap;pointer-events:none;direction:rtl}
body.mode-light .fars-map-hint{background:rgba(255,255,255,0.82);border-color:rgba(15,23,42,0.1);color:#334155}
.wind-stats3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}
.rs-pill{background:var(--tile-bg);border:1px solid var(--card-border);border-radius:16px;padding:9px 10px;display:flex;flex-direction:column;gap:3px}
.rs-lbl{font-size:10.5px;color:var(--muted);font-weight:600}
.rs-val{font-size:13px;font-weight:700;display:inline-flex;align-items:center;gap:5px}
.rs-dir-ico{width:13px;height:13px;color:var(--accent);transition:transform .32s var(--ease-snappy);flex-shrink:0}

.aqi-grid{display:grid;grid-template-columns:104px 1fr;gap:14px;align-items:center}
.aqi-badge-box{aspect-ratio:1/1;border-radius:24px;background:var(--tile-bg);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:8px}
.aqi-big{font-size:32px;font-weight:700;line-height:1}.aqi-lbl{font-size:12px;font-weight:700}
.poll-list{display:flex;flex-direction:column;gap:5px;font-size:12px}
.poll-row{display:flex;justify-content:space-between;border-bottom:1px solid var(--divider);padding-bottom:3px}.poll-row:last-child{border-bottom:none;padding-bottom:0}
.poll-k{color:var(--muted);font-weight:600}.poll-v{font-weight:700;direction:ltr;unicode-bidi:isolate}
.aqi-strip{display:grid;grid-template-columns:repeat(8,1fr);gap:4px;margin-top:12px;direction:ltr}
.aqi-bar-seg{height:7px;border-radius:999px}

.hist-trigger{cursor:pointer;display:flex;flex-direction:column;gap:8px}
.hist-mini-svg{width:100%;height:56px;display:block}
.conf-foot{text-align:center;font-size:11.5px;color:var(--muted);padding:4px 0}

.geo-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding-top:46px}
.g-tile{position:relative;min-height:146px;background:var(--card);border:1px solid var(--card-border);border-radius:28px;padding:14px;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px}
.g-tile-lbl{font-size:12px;color:var(--muted);font-weight:600;z-index:2}.g-tile-val{font-size:27px;font-weight:700;line-height:1.15;z-index:2;font-variant-numeric:tabular-nums}.g-tile-sub{font-size:11.5px;color:var(--muted);z-index:2;display:flex;align-items:center;gap:5px;flex-wrap:wrap;justify-content:center}
.hum-wave{position:absolute;left:0;right:0;bottom:0;background:var(--tile-bg);z-index:0;border-top:1px solid var(--card-border)}
.dew-chip{display:inline-flex;align-items:center;gap:5px;z-index:2;margin-top:2px;background:var(--accent);color:var(--accent-fg);padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700}
.mini-bar-track{width:80%;height:6px;border-radius:99px;background:var(--tile-bg);overflow:hidden;direction:ltr;z-index:2;margin-top:2px}.mini-bar-fill{height:100%;border-radius:99px;background:var(--accent)}
.aqi-dot{width:8px;height:8px;border-radius:50%;display:inline-block}.compass-needle{width:16px;height:16px;transition:transform .32s var(--ease-snappy)}

#tab-activities,#tab-astro{padding-top:46px}
.act-banner{background:var(--card);border:1px solid var(--card-border);border-radius:24px;padding:14px 16px;display:flex;align-items:center;gap:12px}
.act-card{background:var(--card);border:1px solid var(--card-border);border-radius:28px;padding:16px 18px;display:flex;flex-direction:column;gap:11px}
.act-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}.act-title{font-size:12px;color:var(--muted);font-weight:600}.act-status{font-size:15px;font-weight:700;margin-top:2px}.act-score{font-size:20px;font-weight:700;direction:ltr}
.act-dots{display:grid;grid-template-columns:repeat(10,1fr);gap:5px;align-items:center;height:18px;direction:ltr}.act-dot{height:8px;border-radius:999px}.act-times{display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);direction:ltr}
.astro-hero-card{position:relative;background:var(--card-glass);border:1px solid var(--card-border);border-radius:28px;padding:16px 18px 14px;box-shadow:inset 0 1px 0 rgba(255,255,255,0.14),0 10px 24px rgba(0,0,0,0.15);overflow:hidden}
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
.astro-cell{position:relative;background:var(--card-glass);border:1px solid var(--card-border);border-radius:22px;padding:14px 15px;box-shadow:inset 0 1px 0 rgba(255,255,255,0.12),0 8px 18px rgba(0,0,0,0.11);display:flex;flex-direction:column;gap:5px;transition:transform .18s var(--ease-snappy)}
.astro-cell:active{transform:scale(0.97)}
.astro-cell-top{display:flex;align-items:center;justify-content:space-between;gap:6px}
.astro-ico-badge{width:28px;height:28px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;background:var(--tile-bg);border:1px solid var(--card-border);flex-shrink:0}
.astro-ico-badge svg{width:15px;height:15px;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.astro-ico-sr{color:#fbbf24}.astro-ico-ss{color:#fb923c}.astro-ico-gold{color:#fde047}.astro-ico-blue{color:#60a5fa}
.astro-lbl{font-size:11.5px;color:var(--muted);font-weight:600}
.astro-val{font-size:20px;font-weight:700;letter-spacing:-0.3px;font-variant-numeric:tabular-nums}
.astro-val.compact{font-size:14.5px;letter-spacing:0}
.astro-sub{font-size:11px;color:var(--muted);line-height:1.45}
.moon-card{position:relative;background:var(--card-glass);border:1px solid var(--card-border);border-radius:28px;padding:18px;display:flex;align-items:center;gap:16px;box-shadow:inset 0 1px 0 rgba(255,255,255,0.14),0 10px 24px rgba(0,0,0,0.14);overflow:hidden}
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
.events-card{background:var(--card-glass);border:1px solid var(--card-border);border-radius:28px;padding:14px 16px;box-shadow:inset 0 1px 0 rgba(255,255,255,0.12),0 8px 20px rgba(0,0,0,0.13)}
.events-list{display:flex;flex-direction:column;gap:8px}
.ev-row{background:var(--tile-bg);border:1px solid var(--card-border);border-radius:18px;padding:11px 13px;display:flex;align-items:center;gap:11px;transition:transform .16s var(--ease-snappy),opacity .16s ease}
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
@media (prefers-reduced-motion:reduce){#tab-astro.active>*,.tab-view.anim-next,.tab-view.anim-prev,.scrub-overlay.open{animation:none !important}.cm-tab-thumb,.nav-thumb{transition:none !important}}
.m-card,.g-tile,.act-card,.astro-hero-card,.astro-cell,.moon-card,.events-card,.fars-cities-card{contain:layout style}
body.gfx-low .compact-header,body.gfx-low .scrub-bottom,body.gfx-low .nav-pill,body.gfx-low .menu-sq-btn{backdrop-filter:none;-webkit-backdrop-filter:none}

.bottom-dock{position:fixed;left:0;right:0;bottom:calc(16px + var(--safe-bottom,env(safe-area-inset-bottom,0px)));z-index:40;display:flex;align-items:center;justify-content:center;gap:10px;padding:0 calc(16px + var(--safe-right,env(safe-area-inset-right,0px))) 0 calc(16px + var(--safe-left,env(safe-area-inset-left,0px)));pointer-events:none;direction:ltr;transition:opacity .22s var(--ease-snappy),transform .24s var(--ease-snappy)}
.nav-pill{position:relative;pointer-events:auto;display:grid;grid-template-columns:repeat(4,54px);align-items:center;background:var(--pill-bg);color:var(--pill-fg);padding:6px;border-radius:999px;box-shadow:0 10px 26px rgba(0,0,0,0.28);touch-action:none;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.nav-thumb{position:absolute;top:6px;left:6px;width:54px;height:44px;border-radius:999px;background:var(--pill-active-bg);transition:transform .22s var(--ease-snappy);z-index:0;pointer-events:none;will-change:transform}
.nav-btn{position:relative;z-index:1;width:54px;height:44px;border-radius:999px;border:none;background:transparent;color:inherit;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .16s var(--ease-snappy),opacity .16s ease}
.nav-btn.active{color:var(--pill-active-fg)}.nav-btn svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.menu-sq-btn{pointer-events:auto;width:56px;height:56px;border-radius:18px;border:none;background:var(--menu-bg);color:var(--menu-fg);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 10px 24px rgba(0,0,0,0.24);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.menu-sq-btn svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round}

.modal-bg{position:fixed;inset:0;z-index:60;background:rgba(4,8,18,0.68);display:none;align-items:flex-end;justify-content:center;padding:calc(12px + var(--safe-top,env(safe-area-inset-top,0px))) calc(12px + var(--safe-right,env(safe-area-inset-right,0px))) calc(12px + var(--safe-bottom,env(safe-area-inset-bottom,0px))) calc(12px + var(--safe-left,env(safe-area-inset-left,0px)))}
.modal-bg.center{align-items:center}.modal-bg.top-layer{z-index:95}.modal-bg.open{display:flex}
.sheet-box,.modal-box{width:100%;max-width:430px;max-height:88vh;max-height:calc(var(--app-vh,100dvh) * 0.88);overflow-y:auto;-webkit-overflow-scrolling:touch;background:#191516;color:#faf5f5;border:1px solid rgba(255,240,240,0.12);border-radius:28px;padding:20px;box-shadow:0 24px 50px rgba(0,0,0,0.52)}
body.mode-light .sheet-box,body.mode-light .modal-box{background:#ffffff;color:#181516;border-color:rgba(24,20,22,0.1)}
.sheet-title{font-size:15px;font-weight:700;display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;gap:8px}
.sec-lbl{font-size:12px;font-weight:700;opacity:0.78;margin:14px 0 8px}
.city-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
.city-opt{min-height:36px;padding:6px 8px;border-radius:12px;border:1px solid rgba(148,163,184,0.24);background:rgba(148,163,184,0.10);color:inherit;font-family:inherit;font-size:12px;font-weight:600;cursor:pointer}
.city-opt.active{background:#2563eb;color:#fff;border-color:transparent}
.mode-row{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}.lang-row{display:grid;grid-template-columns:1fr 1fr;gap:7px}
.sheet-links{display:flex;flex-direction:column;gap:8px;margin-top:14px}
.sheet-row-btn{display:flex;align-items:center;justify-content:space-between;text-decoration:none;width:100%;min-height:42px;padding:0 14px;border-radius:14px;border:1px solid rgba(148,163,184,0.22);background:rgba(148,163,184,0.08);color:inherit;font-family:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.safe-dot{width:7px;height:7px;border-radius:50%;background:#10b981;box-shadow:0 0 6px #10b981;display:inline-block}
.copyright-btn{text-align:center;font-size:11.5px;opacity:0.75;margin-top:14px;padding:8px;cursor:pointer}
.cmp-box{margin-top:8px;padding:12px;border-radius:16px;background:rgba(148,163,184,0.10)}.cmp-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.cmp-col{background:rgba(15,23,42,0.18);border-radius:12px;padding:10px 8px;text-align:center;font-size:12px;line-height:1.65}.cmp-select{width:100%;padding:7px 10px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:inherit;font-family:inherit;font-size:12px;font-weight:600}.cmp-select option{background:#191516;color:#fff}
.hd-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}.hd-cell{background:rgba(148,163,184,0.12);border-radius:14px;padding:10px 12px;font-size:12px;line-height:1.6}
.day-nav-btn{width:30px;height:30px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:rgba(148,163,184,0.12);color:inherit;cursor:pointer;font-size:14px}
.h30-chart-wrap{background:rgba(148,163,184,0.10);border-radius:20px;padding:12px 10px;margin:10px 0}.h30-svg{width:100%;height:185px;display:block}.h30-days-scroll{display:flex;gap:6px;overflow-x:auto;padding:6px 2px;scrollbar-width:none;direction:ltr}.h30-days-scroll::-webkit-scrollbar{display:none}.h30-chip{flex-shrink:0;padding:5px 9px;border-radius:10px;border:1px solid rgba(148,163,184,0.24);background:rgba(148,163,184,0.10);color:inherit;font-family:inherit;font-size:11px;font-weight:600;cursor:pointer}.h30-chip.active{background:#2563eb;color:#fff;border-color:transparent}.h30-detail-card{background:rgba(148,163,184,0.12);border-radius:18px;padding:14px;margin-top:8px}.h30-detail-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px;font-size:12px}.h30-stat-row{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.h30-stat-box{background:rgba(148,163,184,0.12);border-radius:16px;padding:12px;font-size:12px;line-height:1.6}
.modal-intro{font-size:12.5px;line-height:1.75;opacity:0.86;margin-bottom:10px}.modal-list{list-style:none;display:flex;flex-direction:column;gap:8px;font-size:12.5px;line-height:1.72;opacity:0.92}
.modal-close{margin-top:12px;width:100%;min-height:40px;padding:9px;border-radius:12px;border:none;background:#2563eb;color:#fff;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer}
.modal-sec{margin-top:10px;width:100%;min-height:38px;padding:8px;border-radius:12px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:inherit;font-family:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.adm-input{width:100%;min-height:42px;padding:10px 12px;border-radius:12px;border:1px solid rgba(148,163,184,0.34);background:rgba(15,23,42,0.28);color:inherit;font-family:inherit;font-size:13px;margin-top:6px;outline:none}
body.mode-light .adm-input{background:#f1f5f9}.adm-err{color:#f87171;font-size:12px;margin-top:6px;min-height:18px}.adm-stat{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0;font-size:12px}.adm-tile{background:rgba(148,163,184,0.12);border-radius:12px;padding:9px 10px;line-height:1.6}.adm-sec-title{font-size:12.5px;font-weight:700;margin:14px 0 8px;opacity:0.9;display:flex;align-items:center;justify-content:space-between}.fx-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.q-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.fx-test-btn{min-height:36px;padding:6px 5px;border-radius:10px;border:1px solid rgba(148,163,184,0.24);background:rgba(148,163,184,0.10);color:inherit;font-family:inherit;font-size:11px;font-weight:600;cursor:pointer}.fx-test-btn.active{background:#2563eb;color:#fff;border-color:transparent}.adm-row{display:flex;gap:8px;margin-top:8px}.adm-row button{flex:1;margin-top:0}.ids-box{max-height:120px;overflow-y:auto;background:rgba(148,163,184,0.10);border:1px solid rgba(148,163,184,0.2);border-radius:12px;padding:8px 10px;font-size:11.5px;line-height:1.7;direction:ltr;text-align:left;user-select:text;-webkit-user-select:text;font-family:ui-monospace,monospace}.copy-mini{background:rgba(37,99,235,0.22);color:#93c5fd;border:none;border-radius:8px;padding:3px 9px;font-family:inherit;font-size:11px;font-weight:600;cursor:pointer}

/* Desktop structural wrappers stay transparent on mobile so mobile (< 900px) is visually untouched */
.today-col-a,.today-col-b,.hero-panel,.astro-col-a,.astro-col-b{display:contents}
#tab-today .hero-top-meta{order:1}#tab-today #hero-stage{order:2}#tab-today .brief-card{order:3}#tab-today #rain-now-card{order:4}#tab-today .hourly-scroll-wrap{order:5}#tab-today .chart24-card{order:6}#tab-today .daily-card{order:7}#tab-today .fars-cities-card{order:8}#tab-today .aqi-card{order:9}#tab-today #open-30d-card{order:10}#tab-today .conf-foot{order:11}
.hourly-scroll-wrap{position:relative}
.scrub-slider-row{display:flex;align-items:center;gap:8px;width:100%;direction:ltr}
.scrub-slider-row .scrub-slider-area{flex:1;min-width:0}
.h-scroll-btn,.scrub-step-btn,.desk-brand,.nav-label{display:none}

@media (hover:hover) and (pointer:fine){
  .h-card,.astro-cell,.g-tile,.act-card,.ev-row,.d-row,.city-pill-btn,.action-pill,.cm-tab,.city-opt,.sheet-row-btn,.nav-btn,.menu-sq-btn,.hist-trigger,.scrub-close-btn,.scrub-step-btn,.h-scroll-btn,.day-nav-btn{transition:transform .16s var(--ease-snappy),opacity .16s ease}
  .big-temp-wrap:hover{transform:scale(1.02)}
  .fars-map-pt:hover:not(.active) .fars-map-dot{transform:scale(1.45);opacity:1}
  .h-card:hover,.astro-cell:hover,.g-tile:hover,.act-card:hover,.hist-trigger:hover{border-color:rgba(255,255,255,0.28);transform:translate3d(0,-2px,0)}
  body.mode-light .h-card:hover,body.mode-light .astro-cell:hover,body.mode-light .g-tile:hover,body.mode-light .act-card:hover,body.mode-light .hist-trigger:hover{border-color:rgba(24,20,22,0.2)}
  .d-row:hover,.ev-row:hover,.sheet-row-btn:hover,.city-opt:hover:not(.active),.nav-btn:hover:not(.active),.day-nav-btn:hover{background:var(--tile-bg)}
  .city-pill-btn:hover,.menu-sq-btn:hover,.h-scroll-btn:hover,.scrub-step-btn:hover{border-color:rgba(255,255,255,0.32);transform:translate3d(0,-1px,0)}
  body.mode-light .city-pill-btn:hover,body.mode-light .menu-sq-btn:hover,body.mode-light .h-scroll-btn:hover,body.mode-light .scrub-step-btn:hover{border-color:rgba(24,20,22,0.24)}
  .action-pill:hover,.scrub-close-btn:hover{opacity:0.9;transform:translate3d(0,-1px,0)}
  .cm-tab:hover:not(.active){opacity:0.92;color:var(--fg)}
  .h-scroll-btn:hover{transform:translateY(-50%) scale(1.05)}
}

@media (min-width:900px){
  .compact-header{display:none !important}
  .fars-map-stage{height:340px}
  .app{max-width:1040px;padding:24px 102px 36px 24px}
  html[dir="ltr"] .app{padding:24px 24px 36px 102px}

  .bottom-dock{top:24px;bottom:auto;left:auto;right:max(16px,calc(50% - 520px + 16px));width:62px;padding:0;flex-direction:column;align-items:stretch;gap:10px;direction:inherit}
  html[dir="ltr"] .bottom-dock{right:auto;left:max(16px,calc(50% - 520px + 16px))}
  #nav-thumb{display:none}
  .nav-pill{display:flex;flex-direction:column;align-items:stretch;gap:6px;padding:8px;border-radius:22px;background:var(--card-glass);border:1px solid var(--card-border);color:var(--muted);box-shadow:inset 0 1px 0 rgba(255,255,255,0.1),0 8px 22px rgba(0,0,0,0.16);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);touch-action:auto}
  .nav-btn{width:100%;height:42px;border-radius:14px;color:var(--muted)}
  .nav-btn.active{background:var(--pill-active-bg);color:var(--pill-active-fg)}
  .menu-sq-btn{width:100%;height:44px;border-radius:16px;background:var(--card-glass);border:1px solid var(--card-border);color:var(--fg);box-shadow:inset 0 1px 0 rgba(255,255,255,0.1),0 8px 20px rgba(0,0,0,0.14);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}

  #tab-today.active{display:grid;grid-template-columns:minmax(300px,0.9fr) minmax(0,1.35fr);gap:16px;align-items:start}
  #tab-today .hero-top-meta,#tab-today #hero-stage,#tab-today .brief-card,#tab-today #rain-now-card,#tab-today .hourly-scroll-wrap,#tab-today .chart24-card,#tab-today .daily-card,#tab-today .fars-cities-card,#tab-today .aqi-card,#tab-today #open-30d-card,#tab-today .conf-foot{order:0}
  .today-col-a,.today-col-b{display:flex;flex-direction:column;gap:16px;min-width:0}
  .hero-panel{display:flex;flex-direction:column;gap:6px;background:var(--card-glass);border:1px solid var(--card-border);border-radius:28px;padding:18px 20px 20px;box-shadow:inset 0 1px 0 rgba(255,255,255,0.12),0 10px 24px rgba(0,0,0,0.15);contain:layout style}
  .hero-stage{padding:10px 0 6px;opacity:1 !important;transform:none !important}
  .big-temp{font-size:112px;letter-spacing:-6px}
  .big-deg{width:19px;height:19px;margin-top:6px}
  .hourly-cards-row{padding:4px 36px;scroll-behavior:smooth;cursor:grab}
  .hourly-cards-row.is-dragging{cursor:grabbing;scroll-behavior:auto}
  .h-scroll-btn{display:inline-flex;align-items:center;justify-content:center;position:absolute;top:50%;transform:translateY(-50%);z-index:3;width:30px;height:30px;border-radius:999px;border:1px solid var(--card-border);background:var(--card-glass);color:var(--fg);font-size:18px;line-height:1;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,0.18)}
  .h-scroll-btn.prev{right:0}.h-scroll-btn.next{left:0}
  html[dir="ltr"] .h-scroll-btn.prev{left:0;right:auto}
  html[dir="ltr"] .h-scroll-btn.next{right:0;left:auto}
  .h30-days-scroll{cursor:grab}.h30-days-scroll.is-dragging{cursor:grabbing}
  .chart24-svg{height:132px}
  .conf-foot{grid-column:1/-1;padding:2px 0 0}

  .scrub-bottom{max-width:440px;padding:16px 20px}
  .scrub-step-btn{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:999px;border:1px solid var(--card-border);background:var(--tile-bg);color:var(--fg);font-size:17px;line-height:1;cursor:pointer;flex-shrink:0}

  .geo-grid{padding-top:0;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
  #tab-activities,#tab-astro{padding-top:0}
  #activities-list{display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
  #tab-astro.active{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,1fr);gap:16px;align-items:start}
  .astro-col-a,.astro-col-b{display:flex;flex-direction:column;gap:16px;min-width:0}

  .modal-bg{align-items:center}
  #city-sheet .sheet-box{max-width:520px}
  .city-grid{grid-template-columns:repeat(4,1fr)}
  #hist-modal .modal-box{max-width:620px}
}

@media (min-width:1024px){
  .geo-grid{grid-template-columns:repeat(5,minmax(0,1fr))}
}

@media (min-width:1100px){
  .app{max-width:1150px;padding:28px 208px 40px 24px}
  html[dir="ltr"] .app{padding:28px 24px 40px 208px}
  .bottom-dock{top:28px;right:max(16px,calc(50% - 575px + 16px));width:170px}
  html[dir="ltr"] .bottom-dock{right:auto;left:max(16px,calc(50% - 575px + 16px))}
  .desk-brand{display:flex;align-items:center;gap:10px;width:100%;padding:12px 13px;border-radius:20px;background:var(--card-glass);border:1px solid var(--card-border);box-shadow:inset 0 1px 0 rgba(255,255,255,0.1),0 8px 20px rgba(0,0,0,0.14);pointer-events:auto}
  .desk-brand-dot{width:28px;height:28px;border-radius:9px;background:linear-gradient(135deg,#fbbf24,#38bdf8);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
  .desk-brand-txt{display:flex;flex-direction:column;min-width:0}
  .desk-brand-name{font-size:12.5px;font-weight:800;line-height:1.3;white-space:nowrap}
  .desk-brand-sub{font-size:10px;color:var(--muted);direction:ltr;text-align:right}
  html[dir="ltr"] .desk-brand-sub{text-align:left}
  .nav-btn,.menu-sq-btn{justify-content:flex-start;gap:10px;padding:0 13px;font-family:inherit;font-size:13px;font-weight:600}
  .nav-label{display:inline;white-space:nowrap}
}
</style>
</head>
<body class="theme-clear-day">
<canvas id="gl-bg" aria-hidden="true"></canvas>
<canvas id="scene-mid" aria-hidden="true"></canvas>
<canvas id="fx-fg" aria-hidden="true"></canvas>

<svg width="0" height="0" style="position:absolute">
  <defs>
    <linearGradient id="v-sun" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FDE68A"/><stop offset="100%" stop-color="#F59E0B"/></linearGradient>
    <linearGradient id="v-moon" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F8FAFC"/><stop offset="100%" stop-color="#CBD5E1"/></linearGradient>
    <linearGradient id="v-cl-l" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.96"/><stop offset="100%" stop-color="#DCE4EE" stop-opacity="0.92"/></linearGradient>
    <linearGradient id="v-cl-d" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#CBD5E1" stop-opacity="0.95"/><stop offset="100%" stop-color="#7B8BA1" stop-opacity="0.92"/></linearGradient>
    <linearGradient id="v-rn" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#93C5FD"/><stop offset="100%" stop-color="#38BDF8"/></linearGradient>
    <linearGradient id="v-bt" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FEF08A"/><stop offset="100%" stop-color="#F59E0B"/></linearGradient>
  </defs>
</svg>

<header class="compact-header" id="compact-header">
  <span class="ch-temp t-ltr" id="ch-temp">--°</span>
  <span id="ch-icon"></span>
  <span class="ch-cond" id="ch-cond">...</span>
  <span class="ch-city" id="ch-city">شیراز</span>
</header>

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

  <section class="tab-view active" id="tab-today">
    <div class="today-col-a">
      <div class="hero-panel">
        <div class="hero-top-meta">
          <button class="city-pill-btn" id="open-city-picker" type="button">
            <svg class="inline-ico" viewBox="0 0 24 24"><path d="M12 21s-6-5.7-6-10a6 6 0 1 1 12 0c0 4.3-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>
            <span id="city-name">شیراز</span><span style="font-size:10px;opacity:0.7">▾</span>
          </button>
          <span class="date-badge" id="date-sub">...</span>
        </div>

        <div class="hero-stage" id="hero-stage">
          <div class="big-temp-wrap" id="hero-scrub-trigger" title="گذر زمان">
            <div class="big-temp" id="temp-main">--</div><span class="big-deg" aria-hidden="true"></span>
          </div>
          <div class="hero-cond-row"><span id="hero-icon-box"></span><span id="cond-line">...</span></div>
          <div class="hero-sub-row" id="minmax-line"></div>
          <div class="hero-actions">
            <span class="soft-pill" id="wear-pill">...</span>
            <button class="action-pill" id="quick-report-btn" type="button"><span id="report-btn-txt">کپی گزارش هوا</span></button>
          </div>
        </div>
      </div>

      <div class="m-card brief-card">
        <div class="m-head"><span id="lbl-brief">خلاصه وضعیت و منابع رصد</span><span class="m-head-muted" id="upd-time">...</span></div>
        <div class="brief-txt" id="brief-txt">...</div>
        <div class="sources-row" id="sources-row"></div>
      </div>

      <div class="m-card rain-now-card" id="rain-now-card">
        <div class="m-head"><span id="lbl-rn-title">در حال بارش</span><span class="m-head-muted" id="rn-sub">شدت بارش ۳ ساعت آینده</span></div>
        <div class="rn-grid">
          <div class="rn-lvls"><span id="rn-h">شدید</span><span id="rn-m">متوسط</span><span id="rn-l">سبک</span></div>
          <div class="rn-dots-row" id="rn-dots"></div>
        </div>
        <div class="rn-times" id="rn-times"></div>
      </div>

      <div class="m-card aqi-card">
        <div class="m-head"><span id="lbl-aqi-card">کیفیت هوا و ریزآلاینده‌ها</span><span class="m-head-muted t-ltr" id="eu-aqi-lbl">EU AQI: --</span></div>
        <div class="aqi-grid">
          <div class="aqi-badge-box"><div class="aqi-big" id="c-aqi">--</div><div class="aqi-lbl" id="c-aqi-lbl">...</div></div>
          <div class="poll-list" id="poll-list"></div>
        </div>
        <div class="aqi-strip" id="aqi-strip"></div>
      </div>

      <div class="m-card hist-trigger" id="open-30d-card">
        <div class="m-head" style="margin-bottom:2px"><span id="lbl-30d-title">روند ۳۰ روز گذشته</span><span style="font-size:12px;color:var(--accent);font-weight:700" id="lbl-30d-cta">نمودار کامل ↗</span></div>
        <svg class="hist-mini-svg" id="hist-mini-svg" viewBox="0 0 320 56"></svg>
        <div class="brief-txt" style="font-size:11.5px;color:var(--muted)" id="lbl-30d-sub">لمس برای مشاهده آرشیو واقعی ۳۰ روزه و بارش ماه گذشته</div>
      </div>
    </div>

    <div class="today-col-b">
      <div class="hourly-scroll-wrap">
        <button class="h-scroll-btn prev" id="hourly-prev" type="button" aria-label="Previous hours">›</button>
        <div class="hourly-cards-row" id="hourly-row"></div>
        <button class="h-scroll-btn next" id="hourly-next" type="button" aria-label="Next hours">‹</button>
      </div>

      <div class="m-card chart24-card">
        <div class="m-head"><span id="lbl-hourly">نمودار ۲۴ ساعت آینده</span><span class="m-head-muted" id="lbl-hourly-sub">دما و بارش</span></div>
        <svg class="chart24-svg" id="chart24-svg" viewBox="0 0 340 124"></svg>
      </div>

      <div class="m-card daily-card">
        <div class="m-head"><span id="lbl-daily">پیش‌بینی ۷ روزه</span><span class="m-head-muted" id="lbl-daily-sub">لمس برای جزئیات</span></div>
        <div class="daily-list" id="daily-list"></div>
      </div>

      <div class="m-card fars-cities-card" id="fars-cities-card">
        <div class="m-head">
          <span class="fars-head-stack">
            <span id="lbl-fars-cities">هوای شهرهای فارس</span>
            <span class="fars-map-sub" id="lbl-fars-sub">نقشه ناهمواری‌ها و شهرهای فارس</span>
          </span>
          <span class="m-head-muted" id="fars-cities-city-lbl">شیراز</span>
        </div>
        <div class="cm-tabs" id="city-metric-tabs">
          <div class="cm-tab-thumb" id="cm-tab-thumb"></div>
          <button class="cm-tab active" data-cmode="temp" id="cmt-temp" type="button">دما</button>
          <button class="cm-tab" data-cmode="rain" id="cmt-rain" type="button">باران</button>
          <button class="cm-tab" data-cmode="wind" id="cmt-wind" type="button">باد</button>
          <button class="cm-tab" data-cmode="cloud" id="cmt-cloud" type="button">ابر</button>
        </div>
        <div class="fars-map-stage" id="fars-map-stage">
          <canvas class="fars-relief-canvas" id="fars-relief-canvas" aria-hidden="true"></canvas>
          <div class="fars-map-pts" id="fars-map-pts"></div>
          <div class="fars-map-pill" id="fars-map-pill" aria-live="polite"></div>
          <div class="fars-map-hint" id="lbl-fars-hint">لمس نقاط برای مشاهده وضعیت آب‌وهوا</div>
        </div>
        <div class="wind-stats3">
          <div class="rs-pill"><div class="rs-lbl" id="rs-dir-lbl">جهت باد</div><div class="rs-val"><svg class="rs-dir-ico" id="rs-dir-arrow" viewBox="0 0 24 24"><path d="M12 3l4 14-4-3-4 3 4-14z" fill="currentColor" stroke="none"/></svg><span id="rs-dir-val">-</span></div></div>
          <div class="rs-pill"><div class="rs-lbl" id="rs-spd-lbl">سرعت باد</div><div class="rs-val t-ltr" id="rs-spd-val">-</div></div>
          <div class="rs-pill"><div class="rs-lbl" id="rs-gst-lbl">تندباد</div><div class="rs-val t-ltr" id="rs-gst-val">-</div></div>
        </div>
      </div>
    </div>

    <div class="conf-foot" id="lbl-conf">اطمینان پیش‌بینی · بالا</div>
  </section>

  <section class="tab-view" id="tab-details">
    <div class="geo-grid">
      <div class="g-tile"><div class="hum-wave" id="hum-wave" style="height:40%"></div><div class="g-tile-lbl" id="lbl-hum">رطوبت هوا</div><div class="g-tile-val t-ltr" id="d-hum">--%</div><div class="dew-chip" id="d-dew"></div></div>
      <div class="g-tile"><div class="g-tile-lbl" id="lbl-usual">امروز در مقایسه با معمول</div><div class="g-tile-val" id="d-usual">--</div><div class="g-tile-sub" id="d-usual-sub">میانگین هفته</div></div>
      <div class="g-tile"><div class="g-tile-lbl" id="lbl-pop">احتمال بارش</div><div class="g-tile-val t-ltr" id="d-pop">--%</div><div class="mini-bar-track"><div class="mini-bar-fill" id="pop-bar" style="width:0%"></div></div><div class="g-tile-sub" id="lbl-pop-sub">بیشینه امروز</div></div>
      <div class="g-tile"><div class="g-tile-lbl" id="lbl-precip">میزان بارندگی</div><div class="g-tile-val t-ltr" id="d-precip">0 mm</div><div class="g-tile-sub" id="lbl-precip-sub">بارش فعلی</div></div>
      <div class="g-tile"><div class="g-tile-lbl" id="lbl-storm">ریسک طوفان و رگبار</div><div class="g-tile-val t-ltr" id="d-storm">0%</div><div class="mini-bar-track"><div class="mini-bar-fill" id="storm-bar" style="width:0%"></div></div><div class="g-tile-sub" id="d-storm-sub">پایدار</div></div>
      <div class="g-tile"><div class="g-tile-lbl" id="lbl-press">فشار هوا (تراز دریا)</div><div class="g-tile-val t-ltr" id="d-press">----</div><div class="mini-bar-track"><div class="mini-bar-fill" id="press-bar" style="width:50%"></div></div><div class="g-tile-sub">hPa</div></div>
      <div class="g-tile"><div class="g-tile-lbl" id="lbl-cloud">پوشش ابر</div><div class="g-tile-val t-ltr" id="d-cloud">--%</div><div class="mini-bar-track"><div class="mini-bar-fill" id="cloud-bar" style="width:0%"></div></div><div class="g-tile-sub" id="lbl-cloud-sub">آسمان فعلی</div></div>
      <div class="g-tile"><div class="g-tile-lbl" id="lbl-wind">سرعت و جهت باد</div><div class="g-tile-val" style="display:flex;align-items:center;gap:6px"><span id="d-wind" class="t-ltr">--</span><svg class="compass-needle" id="m-warrow" viewBox="0 0 24 24"><path d="M12 3l4 14-4-3-4 3 4-14z" fill="currentColor" stroke="none"/></svg></div><div class="g-tile-sub" id="d-wdir">...</div></div>
      <div class="g-tile"><div class="g-tile-lbl" id="lbl-aqi">آلودگی هوا (AQI)</div><div class="g-tile-val t-ltr" id="d-aqi">--</div><div class="g-tile-sub"><span class="aqi-dot" id="d-aqi-dot"></span><span id="d-aqi-sub">...</span></div></div>
      <div class="g-tile"><div class="g-tile-lbl" id="lbl-daylight">روشنایی روز</div><div class="g-tile-val" style="font-size:22px" id="d-daylight">--</div><div class="g-tile-sub" id="d-sunshine">...</div></div>
    </div>
  </section>

  <section class="tab-view" id="tab-activities">
    <div class="act-banner">
      <svg class="inline-ico" style="width:24px;height:24px;color:var(--accent)" viewBox="0 0 24 24"><path d="M23 12a11.05 11.05 0 0 0-22 0zm-5 7a3 3 0 0 1-6 0v-7"/></svg>
      <div><div style="font-size:11.5px;color:var(--muted);font-weight:600" id="lbl-umb-q">چتر لازم است؟</div><div style="font-size:14px;font-weight:700;margin-top:2px" id="act-umbrella">...</div></div>
    </div>
    <div id="activities-list" style="display:flex;flex-direction:column;gap:12px"></div>
  </section>

  <section class="tab-view" id="tab-astro">
    <div class="astro-col-a">
      <div class="astro-hero-card">
        <div class="astro-hero-head">
          <span class="astro-hero-title" id="lbl-solar-arc">مسیر خورشید و ماه</span>
          <span class="astro-phase-pill" id="astro-phase-pill"><span class="astro-phase-dot"></span><span id="astro-phase-txt">...</span></span>
        </div>
        <svg class="astro-arc-svg" id="astro-arc-svg" viewBox="0 0 340 142" aria-hidden="true"></svg>
        <div class="astro-arc-footer">
          <span id="astro-next-lbl">...</span>
          <div class="astro-progress-track"><div class="astro-progress-fill" id="astro-progress-fill" style="width:50%"></div></div>
          <span class="astro-arc-pct t-ltr" id="astro-arc-pct">--%</span>
        </div>
      </div>
      <div class="astro-grid">
        <div class="astro-cell">
          <div class="astro-cell-top"><span class="astro-lbl" id="lbl-sr">طلوع آفتاب</span><span class="astro-ico-badge astro-ico-sr"><svg viewBox="0 0 24 24" stroke="currentColor"><path d="M12 2v4m-7.07 3.93l2.12 2.12M2 17h20M19.07 9.93l-2.12 2.12M7 17a5 5 0 0 1 10 0"/></svg></span></div>
          <div class="astro-val t-ltr" id="a-sr">--:--</div>
          <div class="astro-sub" id="a-daylen">...</div>
        </div>
        <div class="astro-cell">
          <div class="astro-cell-top"><span class="astro-lbl" id="lbl-ss">غروب آفتاب</span><span class="astro-ico-badge astro-ico-ss"><svg viewBox="0 0 24 24" stroke="currentColor"><path d="M12 10V2m0 8l-3-3m3 3l3-3M2 17h20M7 17a5 5 0 0 1 10 0M5 21h14"/></svg></span></div>
          <div class="astro-val t-ltr" id="a-ss">--:--</div>
          <div class="astro-sub" id="a-nightlen">...</div>
        </div>
        <div class="astro-cell">
          <div class="astro-cell-top"><span class="astro-lbl" id="lbl-golden">ساعت طلایی</span><span class="astro-ico-badge astro-ico-gold"><svg viewBox="0 0 24 24" stroke="currentColor"><circle cx="12" cy="12" r="4"/><path d="M12 3v2m0 14v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M3 12h2m14 0h2"/></svg></span></div>
          <div class="astro-val compact t-ltr" id="a-golden">--:--</div>
          <div class="astro-sub" id="lbl-golden-sub">پیش از غروب</div>
        </div>
        <div class="astro-cell">
          <div class="astro-cell-top"><span class="astro-lbl" id="lbl-blue">ساعت آبی</span><span class="astro-ico-badge astro-ico-blue"><svg viewBox="0 0 24 24" stroke="currentColor"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.8 6.8 0 0 0 9.8 9.8z"/></svg></span></div>
          <div class="astro-val compact t-ltr" id="a-blue">--:--</div>
          <div class="astro-sub" id="lbl-blue-sub">پس از غروب</div>
        </div>
      </div>
    </div>
    <div class="astro-col-b">
      <div class="moon-card">
        <div class="moon-disc-wrap">
          <div class="moon-halo"></div>
          <svg class="moon-disc" id="moon-svg" viewBox="0 0 64 64"></svg>
        </div>
        <div class="moon-info">
          <div class="moon-kicker" id="lbl-moon">فاز فعلی ماه</div>
          <div class="moon-title" id="moon-phase">...</div>
          <div class="moon-sub" id="moon-sub">...</div>
          <div class="moon-meter">
            <div class="moon-meter-track"><div class="moon-meter-fill" id="moon-meter-fill" style="width:0%"></div></div>
            <span class="moon-meter-val" id="moon-meter-val">0%</span>
          </div>
          <div class="moon-meta-row" id="moon-meta-row"></div>
        </div>
      </div>
      <div class="events-card">
        <div class="m-head" style="margin-bottom:10px"><span id="lbl-astro-events">رویدادهای نجومی پیش‌رو</span><span class="m-head-muted" id="lbl-astro-events-sub">تقویم آسمان فارس</span></div>
        <div class="events-list" id="astro-events"></div>
      </div>
    </div>
  </section>
</main>

<div class="scrub-overlay" id="scrub-overlay" role="dialog" aria-modal="true" aria-hidden="true">
  <div class="scrub-top-time t-ltr" id="scrub-time-lbl">اکنون</div>
  <div class="scrub-center">
    <div class="scrub-big-t t-ltr" id="scrub-big-t">--°</div>
    <div class="scrub-cond"><span id="scrub-icon"></span><span id="scrub-cond-txt">...</span></div>
    <div class="scrub-hint" id="scrub-hint">انگشت را آرام به چپ و راست بکشید</div>
  </div>
  <div class="scrub-bottom">
    <div class="scrub-slider-row">
      <button class="scrub-step-btn" id="scrub-prev-btn" type="button" aria-label="Previous hour">‹</button>
      <div class="scrub-slider-area">
        <div class="scrub-track-wrap"><div class="scrub-track-fill" id="scrub-track-fill"></div></div>
        <div class="scrub-thumb-dot" id="scrub-thumb-dot"></div>
        <input class="scrub-range" id="scrub-range" type="range" min="0" max="23" step="0.05" value="0" aria-label="24-hour time scrubber"/>
        <div class="scrub-ticks" id="scrub-ticks"></div>
      </div>
      <button class="scrub-step-btn" id="scrub-next-btn" type="button" aria-label="Next hour">›</button>
    </div>
    <div class="scrub-rain-pill" id="scrub-rain-pill">احتمال بارش: 0%</div>
    <button class="scrub-close-btn" id="scrub-reset-btn" type="button">بازگشت به اکنون</button>
  </div>
</div>

<nav class="bottom-dock" aria-label="Navigation">
  <div class="desk-brand" aria-hidden="true">
    <span class="desk-brand-dot"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2"/></svg></span>
    <span class="desk-brand-txt"><span class="desk-brand-name" id="desk-brand-name">هواشناسی فارس</span><span class="desk-brand-sub">@TatiliFars</span></span>
  </div>
  <div class="nav-pill" id="nav-pill">
    <div class="nav-thumb" id="nav-thumb"></div>
    <button class="nav-btn active" data-tab="today" data-idx="0" type="button" title="امروز" aria-label="امروز"><svg viewBox="0 0 24 24"><path d="M7 15l-2 4m6-4l-2 4m6-4l-2 4m6-4l-2 4M7 5l-2 4m6-4l-2 4m6-4l-2 4m6-4l-2 4"/></svg><span class="nav-label" id="nav-lbl-today">امروز</span></button>
    <button class="nav-btn" data-tab="details" data-idx="1" type="button" title="جزئیات" aria-label="جزئیات"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg><span class="nav-label" id="nav-lbl-details">جزئیات</span></button>
    <button class="nav-btn" data-tab="activities" data-idx="2" type="button" title="فعالیت‌ها" aria-label="فعالیت‌ها"><svg viewBox="0 0 24 24"><circle cx="13" cy="4" r="2"/><path d="M7 21l3-6 2 2v4m4-7l-2.5-3.5L9 11l-3 3m10-2l3-2"/></svg><span class="nav-label" id="nav-lbl-activities">فعالیت‌ها</span></button>
    <button class="nav-btn" data-tab="astro" data-idx="3" type="button" title="نجوم" aria-label="نجوم"><svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 3v4m2-2h-4M5 17v3m1.5-1.5h-3"/></svg><span class="nav-label" id="nav-lbl-astro">نجوم</span></button>
  </div>
  <button class="menu-sq-btn" id="menu-open-btn" type="button" title="تنظیمات" aria-label="تنظیمات"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span class="nav-label" id="nav-lbl-menu">تنظیمات</span></button>
</nav>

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

<div class="modal-bg" id="city-sheet">
  <div class="sheet-box">
    <div class="sheet-title"><span id="lbl-pick-city">انتخاب شهر (استان فارس)</span><button type="button" id="city-close-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button></div>
    <div class="city-grid" id="city-grid"></div>
  </div>
</div>

<div class="modal-bg" id="menu-sheet">
  <div class="sheet-box">
    <div class="sheet-title"><span id="lbl-settings">تنظیمات و امکانات</span><button type="button" id="menu-close-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button></div>
    <div class="sec-lbl">زبان برنامه / Language</div>
    <div class="lang-row"><button class="city-opt" data-lang="fa" type="button">فارسی</button><button class="city-opt" data-lang="en" type="button">English</button></div>
    <div class="sec-lbl" id="lbl-theme-sec">حالت نمایش ظاهر</div>
    <div class="mode-row"><button class="city-opt" data-mode="sky" id="m-btn-sky" type="button">آسمان زنده</button><button class="city-opt" data-mode="light" id="m-btn-light" type="button">روشن</button><button class="city-opt" data-mode="dark" id="m-btn-dark" type="button">تیره</button></div>
    <div class="sec-lbl" id="lbl-cmp-sec">مقایسه سریع با شهر دوم</div>
    <div class="cmp-box"><select class="cmp-select" id="cmp-select"></select><div class="cmp-grid" id="cmp-grid"></div></div>
    <div class="sheet-links">
      <button class="sheet-row-btn" id="install-home-btn" type="button"><span>افزودن به صفحه اصلی گوشی</span><span>＋</span></button>
      <button class="sheet-row-btn" id="menu-30d-btn" type="button"><span id="lbl-menu-30d">نمودار روند ۳۰ روز گذشته</span><span>↗</span></button>
      <a class="sheet-row-btn" id="ch-link" href="https://t.me/TatiliFars" target="_blank" rel="noopener noreferrer"><span id="lbl-menu-ch">کانال تعطیلی فارس (@TatiliFars)</span><span>↗</span></a>
      <button class="sheet-row-btn" id="privacy-btn" type="button"><span style="display:flex;align-items:center;gap:8px"><span class="safe-dot"></span><span id="lbl-menu-priv">حریم خصوصی و امنیت</span></span><span>‹</span></button>
    </div>
    <div class="copyright-btn" id="copyright-trigger">© All rights reserved by <b>Parsa Juju</b></div>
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
    cmTemp:"دما", cmRain:"باران", cmWind:"باد", cmCloud:"ابر",
    rsDir:"جهت باد", rsSpd:"سرعت باد", rsGst:"تندباد", conf:"اطمینان پیش‌بینی · بالا",
    aqiCard:"کیفیت هوا و ریزآلاینده‌ها", h30Title:"روند ۳۰ روز گذشته", h30Cta:"نمودار کامل ↗",
    h30Sub:"لمس برای مشاهده آرشیو واقعی ۳۰ روزه و بارش ماه گذشته",
    hum:"رطوبت هوا", dew:"نقطه شبنم", usual:"امروز در مقایسه با معمول", storm:"ریسک طوفان و رگبار",
    aqi:"آلودگی هوا (AQI)", pop:"احتمال بارش", popSub:"بیشینه امروز", precip:"میزان بارندگی", precipSub:"بارش فعلی",
    press:"فشار هوا (تراز دریا)", cloud:"پوشش ابر", cloudSub:"آسمان فعلی", wind:"سرعت و جهت باد",
    daylight:"روشنایی روز", sunshine:"آفتاب مفید", umbQ:"چتر لازم است؟", sr:"طلوع آفتاب", ss:"غروب آفتاب",
    solarArc:"مسیر خورشید و ماه", astroEvents:"رویدادهای نجومی پیش‌رو", astroEventsSub:"تقویم آسمان فارس",
    navToday:"امروز", navDetails:"جزئیات", navActivities:"فعالیت‌ها", navAstro:"نجوم", navMenu:"تنظیمات",
    brandName:"هواشناسی فارس",
    scrubHint:"انگشت را آرام به چپ و راست بکشید", scrubHintDesktop:"بکشید، با چرخ ماوس یا کلیدهای جهت‌نما حرکت کنید", scrubReset:"بازگشت به اکنون",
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
    cmTemp:"Temp", cmRain:"Rain", cmWind:"Wind", cmCloud:"Cloud",
    rsDir:"Direction", rsSpd:"Wind", rsGst:"Gusts", conf:"Forecast confidence · High",
    aqiCard:"Air Quality & Pollutants", h30Title:"Last 30 Days", h30Cta:"Full chart ↗",
    h30Sub:"Tap to open real 30-day temperature & rainfall archive",
    hum:"Humidity", dew:"Dew point", usual:"Today vs usual", storm:"Storm risk",
    aqi:"Air Quality (AQI)", pop:"Chance of rain", popSub:"Today max", precip:"Precipitation", precipSub:"Current",
    press:"Pressure (MSL)", cloud:"Cloud cover", cloudSub:"Current sky", wind:"Wind & Direction",
    daylight:"Daylight", sunshine:"Sunshine", umbQ:"Need an umbrella?", sr:"Sunrise", ss:"Sunset",
    solarArc:"Sun & Moon Path", astroEvents:"Upcoming Astronomical Events", astroEventsSub:"Fars Sky Calendar",
    navToday:"Today", navDetails:"Details", navActivities:"Activities", navAstro:"Astronomy", navMenu:"Settings",
    brandName:"Fars Weather",
    scrubHint:"Drag left or right smoothly to scrub", scrubHintDesktop:"Drag, scroll wheel, or use arrow keys", scrubReset:"Back to Now",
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
  "theme-clear-day":"#0c3b82","theme-clear-night":"#040812","theme-partly-day":"#184378","theme-partly-night":"#070f1f",
  "theme-cloudy":"#243140","theme-cloudy-night":"#0b121f","theme-drizzle":"#152738","theme-rain":"#0b1420",
  "theme-heavy-rain":"#08101a","theme-hail":"#111d2a","theme-storm":"#050810","theme-snow":"#243a52",
  "theme-sleet":"#1a2b3c","theme-fog":"#2b353f","theme-dust":"#4c361f","theme-windstorm":"#1a242f","mode-dark":"#141112","mode-light":"#d2cfd1"
};
const FX_PRESETS = [
  {key:"clear-day",label:"آفتابی"},{key:"clear-night",label:"شب صاف"},{key:"partly-day",label:"نیمه‌ابری روز"},{key:"partly-night",label:"نیمه‌ابری شب"},
  {key:"cloudy",label:"تمام ابری روز"},{key:"cloudy-night",label:"تمام ابری شب"},{key:"drizzle",label:"نم‌نم باران"},{key:"rain",label:"بارانی"},
  {key:"heavy-rain",label:"بارش شدید"},{key:"hail",label:"تگرگ"},{key:"storm",label:"رعدوبرق"},{key:"snow",label:"برفی"},
  {key:"sleet",label:"برف و باران"},{key:"fog",label:"مه‌آلود"},{key:"dust",label:"غبارآلود"},{key:"windstorm",label:"طوفان و گردباد"},{key:"real",label:"حالت واقعی"}
];
const QUALITY_OPTIONS = [{key:"auto",label:"هوشمند"},{key:"high",label:"بالا"},{key:"medium",label:"متعادل"},{key:"low",label:"سبک"}];
const TAB_ORDER = ["today", "details", "activities", "astro"];
const CITY_MODES = ["temp", "rain", "wind", "cloud"];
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
  return d;
}

const VALID_MODES = new Set(["sky", "light", "dark"]);
const VALID_LANGS = new Set(["fa", "en"]);
let appData = isClientDataValid(INITIAL_DATA) ? normalizeWeatherData(INITIAL_DATA) : null;
let selectedCityId = safeStorageGet("tf_city", "shiraz").replace(/[^a-z0-9_-]/gi, "").slice(0, 32) || "shiraz";
let compareCityId = safeStorageGet("tf_cmp_city", "marvdasht").replace(/[^a-z0-9_-]/gi, "").slice(0, 32) || "marvdasht";
const storedMode = safeStorageGet("tf_mode", "sky");
const storedLang = safeStorageGet("tf_lang", "fa");
let displayMode = VALID_MODES.has(storedMode) ? storedMode : "sky";
let lang = VALID_LANGS.has(storedLang) ? storedLang : "fa";
let activeTab = "today", cityMetricMode = "temp";
let lastThemeCls = "theme-clear-day", previewScene = null, adminToken = safeSessionGet("tf_adm_tok", ""), lastAdminStatus = null;
let trackedSession = false, historyCache = {}, activeDayIdx = 0;

if (!appData) {
  try {
    const c = safeStorageGet("tf_cache_v22", "");
    if (c) {
      const p = JSON.parse(c);
      if (isClientDataValid(p)) { appData = normalizeWeatherData(p); document.getElementById("stale-bar")?.classList.add("show"); }
    }
  } catch {}
} else if (INITIAL_STALE) {
  document.getElementById("stale-bar")?.classList.add("show");
}

function T(k) { return (I18N[lang] || I18N.fa)[k] || k; }
function fmtTempText(n) { const num = Number(n); return !Number.isFinite(num) ? "--°" : (num < 0 ? "−" : "") + Math.abs(num) + "°"; }
function fmtTempNoDeg(n) { const num = Number(n); return !Number.isFinite(num) ? "--" : (num < 0 ? "−" : "") + Math.abs(num); }
function makeTempSpan(n) { const sp = document.createElement("span"); sp.className = "t-ltr"; sp.textContent = fmtTempText(n); return sp; }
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
  const ids = ["admin-modal", "privacy-modal", "hist-modal", "day-sheet", "hour-sheet", "menu-sheet", "city-sheet", "scrub-overlay"];
  return ids.some((id) => document.getElementById(id)?.classList.contains("open"));
}
function closeTopmostOverlay() {
  const order = ["admin-modal", "privacy-modal", "hist-modal", "day-sheet", "hour-sheet", "menu-sheet", "city-sheet"];
  for (const id of order) {
    const el = document.getElementById(id);
    if (el && el.classList.contains("open")) {
      if (id === "privacy-modal" && typeof closePrivacy === "function") closePrivacy();
      else el.classList.remove("open");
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
    2: { name:"بالا", glScale:0.65, dprMax:1.35, density:1.0, fpsCap:60, useGl:true },
    1: { name:"متعادل", glScale:0.42, dprMax:1.0, density:0.6, fpsCap:60, useGl:true },
    0: { name:"سبک", glScale:0.28, dprMax:0.85, density:0.32, fpsCap:30, useGl:false }
  };
  const SCENE_PARAMS = {
    "clear-day":{top:[0.05,0.23,0.51],mid:[0.11,0.36,0.70],bot:[0.32,0.59,0.86],cloud:0.14,fog:0.05,sun:0.50,night:0,dust:0,spd:0.14},
    "clear-night":{top:[0.02,0.03,0.08],mid:[0.04,0.08,0.18],bot:[0.09,0.16,0.31],cloud:0.06,fog:0.05,sun:0,night:1,dust:0,spd:0.10},
    "partly-day":{top:[0.09,0.26,0.48],mid:[0.20,0.41,0.64],bot:[0.42,0.59,0.77],cloud:0.56,fog:0.09,sun:0.30,night:0,dust:0,spd:0.22},
    "partly-night":{top:[0.03,0.06,0.13],mid:[0.07,0.14,0.25],bot:[0.14,0.23,0.38],cloud:0.56,fog:0.08,sun:0,night:1,dust:0,spd:0.20},
    "cloudy":{top:[0.14,0.19,0.25],mid:[0.23,0.30,0.39],bot:[0.35,0.43,0.52],cloud:0.94,fog:0.18,sun:0,night:0,dust:0,spd:0.26},
    "cloudy-night":{top:[0.05,0.08,0.13],mid:[0.10,0.15,0.23],bot:[0.16,0.23,0.34],cloud:0.96,fog:0.15,sun:0,night:1,dust:0,spd:0.24},
    "drizzle":{top:[0.08,0.15,0.22],mid:[0.15,0.25,0.34],bot:[0.24,0.36,0.46],cloud:0.78,fog:0.22,sun:0,night:0,dust:0,spd:0.34},
    "rain":{top:[0.05,0.09,0.13],mid:[0.09,0.15,0.22],bot:[0.15,0.23,0.32],cloud:0.88,fog:0.25,sun:0,night:0.22,dust:0,spd:0.44},
    "heavy-rain":{top:[0.03,0.06,0.10],mid:[0.07,0.12,0.19],bot:[0.11,0.19,0.28],cloud:0.98,fog:0.30,sun:0,night:0.35,dust:0,spd:0.56},
    "hail":{top:[0.07,0.12,0.17],mid:[0.13,0.20,0.28],bot:[0.21,0.32,0.41],cloud:0.95,fog:0.24,sun:0,night:0.22,dust:0,spd:0.54},
    "storm":{top:[0.02,0.04,0.07],mid:[0.07,0.09,0.15],bot:[0.11,0.15,0.22],cloud:1.0,fog:0.24,sun:0,night:0.68,dust:0,spd:0.62},
    "snow":{top:[0.15,0.24,0.33],mid:[0.26,0.39,0.51],bot:[0.45,0.58,0.70],cloud:0.72,fog:0.30,sun:0,night:0,dust:0,spd:0.20},
    "sleet":{top:[0.11,0.17,0.24],mid:[0.18,0.28,0.37],bot:[0.30,0.41,0.51],cloud:0.84,fog:0.26,sun:0,night:0.12,dust:0,spd:0.36},
    "fog":{top:[0.17,0.21,0.25],mid:[0.27,0.33,0.39],bot:[0.41,0.47,0.53],cloud:0.60,fog:0.92,sun:0,night:0,dust:0,spd:0.16},
    "dust":{top:[0.30,0.22,0.13],mid:[0.46,0.34,0.20],bot:[0.64,0.50,0.34],cloud:0.48,fog:0.68,sun:0.14,night:0,dust:1,spd:0.42},
    "windstorm":{top:[0.11,0.15,0.19],mid:[0.18,0.24,0.29],bot:[0.29,0.36,0.43],cloud:0.86,fog:0.32,sun:0,night:0.15,dust:0.25,spd:0.90}
  };

  const storedGfx = safeStorageGet("tf_gfx", "auto");
  let qualityPref = ["auto", "high", "medium", "low"].includes(storedGfx) ? storedGfx : "auto", tier = detectTier(), scene = "clear-day";
  let curP = cloneP(SCENE_PARAMS["clear-day"]), targetP = SCENE_PARAMS["clear-day"];
  let W = window.innerWidth, H = window.innerHeight, dpr = 1, rafId = 0, lastTs = 0, timeSec = 0, running = false;
  let fpsCurrent = 60, fpsAccum = 0, fpsFrames = 0, slowWindows = 0, gl = null, glProg = null, glUni = null, glReady = false;
  let flashVal = 0, flashX = 0.5, nextFlashAt = 3.2, lightningBolts = [];
  let solarHour = getCurrentTehranHourFloat(), targetSolarHour = solarHour, scrollParallax = 0;
  let srHour = 6.75, ssHour = 17.08;
  const NIGHT_SCENES = new Set(["clear-night","partly-night","cloudy-night"]);
  let drops = [], glassBeads = [], trails = [], hailStones = [], hailImpacts = [], flakes = [], snowPile = 0, stars = [], dustGrains = [], windStreaks = [];

  function cloneP(p) { return { top:p.top.slice(), mid:p.mid.slice(), bot:p.bot.slice(), cloud:p.cloud, fog:p.fog, sun:p.sun, night:p.night, dust:p.dust, spd:p.spd }; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function detectTier() {
    if (qualityPref === "high") return 2; if (qualityPref === "medium") return 1; if (qualityPref === "low") return 0;
    const c = navigator.hardwareConcurrency || 4, m = navigator.deviceMemory || 4;
    if (c <= 2 || m <= 2) return 0; if (IS_BALE_HOST || c <= 4 || m <= 4) return 1; return 2;
  }

  function initWebGL() {
    try {
      gl = glCanvas.getContext("webgl", { alpha:false, antialias:false, depth:false, stencil:false, powerPreference:"low-power" });
      if (!gl) return;
      const vsSrc = "attribute vec2 a_pos;varying vec2 v_uv;void main(){v_uv=a_pos*0.5+0.5;gl_Position=vec4(a_pos,0.0,1.0);}";
      const fsSrc = [
        "precision mediump float;varying vec2 v_uv;uniform float u_t;uniform vec2 u_res;uniform vec3 u_top,u_mid,u_bot;uniform float u_cloud,u_fog,u_sun,u_night,u_dust,u_spd,u_flash,u_flashX;",
        "float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}",
        "float noise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);}",
        "float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+vec2(17.1,31.7);a*=0.5;}return v;}",
        "void main(){vec2 uv=v_uv;float asp=u_res.x/max(u_res.y,1.0);vec2 p=vec2((uv.x-0.5)*asp,uv.y);vec3 col=mix(u_bot,u_mid,smoothstep(0.0,0.55,uv.y));col=mix(col,u_top,smoothstep(0.45,1.0,uv.y));float t=u_t*u_spd;vec2 cUv=vec2(p.x*1.25-t*0.18,p.y*1.95);float c1=fbm(cUv);float c2=fbm(cUv*1.85+vec2(t*0.11,-t*0.04));float shade=clamp((fbm(cUv+vec2(0.10,0.14))-c1)*2.4+0.55,0.0,1.0);float lowEdge=mix(0.42,0.22,u_cloud);float cloudMask=smoothstep(lowEdge,lowEdge+0.42,c1*0.65+c2*0.35)*smoothstep(0.06,0.75,uv.y);vec3 dayHi=mix(vec3(0.95,0.97,1.0),vec3(0.68,0.74,0.82),smoothstep(0.5,1.0,u_cloud));vec3 dayLo=mix(vec3(0.58,0.68,0.80),vec3(0.30,0.36,0.45),smoothstep(0.5,1.0,u_cloud));vec3 cloudCol=mix(mix(dayLo,dayHi,shade),mix(vec3(0.10,0.15,0.24),vec3(0.42,0.52,0.68),shade),u_night);cloudCol=mix(cloudCol,vec3(0.80,0.64,0.45),u_dust*0.75);col=mix(col,cloudCol,cloudMask*u_cloud*mix(0.60,0.74,u_night));if(u_fog>0.05){float fg=fbm(vec2(p.x*1.1+u_t*0.03,uv.y*1.7));col=mix(col,mix(vec3(0.76,0.81,0.86),vec3(0.76,0.60,0.40),u_dust),(0.18+fg*0.52)*smoothstep(0.92,0.04,uv.y)*u_fog);}if(u_flash>0.01){vec2 lp=vec2((u_flashX-0.5)*asp,0.82);col+=vec3(0.78,0.89,1.0)*exp(-length(p-lp)*2.2)*(0.55+0.45*cloudMask)*u_flash*0.85;}gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);}"
      ].join("\\n");
      const comp = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null; };
      const vs = comp(gl.VERTEX_SHADER, vsSrc), fs = comp(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return;
      glProg = gl.createProgram(); gl.attachShader(glProg, vs); gl.attachShader(glProg, fs); gl.linkProgram(glProg);
      if (!gl.getProgramParameter(glProg, gl.LINK_STATUS)) return;
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(glProg, "a_pos"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      glUni = { t:gl.getUniformLocation(glProg,"u_t"),res:gl.getUniformLocation(glProg,"u_res"),top:gl.getUniformLocation(glProg,"u_top"),mid:gl.getUniformLocation(glProg,"u_mid"),bot:gl.getUniformLocation(glProg,"u_bot"),cloud:gl.getUniformLocation(glProg,"u_cloud"),fog:gl.getUniformLocation(glProg,"u_fog"),sun:gl.getUniformLocation(glProg,"u_sun"),night:gl.getUniformLocation(glProg,"u_night"),dust:gl.getUniformLocation(glProg,"u_dust"),spd:gl.getUniformLocation(glProg,"u_spd"),flash:gl.getUniformLocation(glProg,"u_flash"),flashX:gl.getUniformLocation(glProg,"u_flashX") };
      glReady = true;
    } catch { glReady = false; }
  }

  function applyTierClasses() {
    glCanvas.style.display = (glReady && TIER_CFG[tier].useGl && displayMode === "sky") ? "block" : "none";
    document.body.classList.toggle("gfx-low", tier === 0);
  }
  function resize() {
    W = window.innerWidth; H = window.innerHeight; const cfg = TIER_CFG[tier]; dpr = Math.min(window.devicePixelRatio || 1, cfg.dprMax);
    fxCanvas.width = Math.max(1, Math.floor(W * dpr)); fxCanvas.height = Math.max(1, Math.floor(H * dpr)); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    midCanvas.width = Math.max(1, Math.floor(W * dpr)); midCanvas.height = Math.max(1, Math.floor(H * dpr)); mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (glReady && cfg.useGl) { glCanvas.width = Math.max(64, Math.floor(W * cfg.glScale)); glCanvas.height = Math.max(64, Math.floor(H * cfg.glScale)); gl.viewport(0, 0, glCanvas.width, glCanvas.height); }
  }

  function drawSkyAndMountains() {
    mctx.clearRect(0, 0, W, H);
    const isLight = displayMode === "light", isDark = displayMode === "dark";
    const hNorm = ((solarHour % 24) + 24) % 24;
    const daySpan = Math.max(1, ssHour - srHour);
    const nightSpan = Math.max(1, 24 - daySpan);
    const isDayArc = !NIGHT_SCENES.has(scene) && hNorm >= srHour && hNorm < ssHour;
    const overcastDim = ["cloudy","cloudy-night","rain","heavy-rain","storm","hail","fog"].includes(scene) ? 0.28 : 1.0;

    const isScrub = document.body.classList.contains("scrubbing");
    const showOrb = isScrub || activeTab === "today";
    const scrollFade = isScrub ? 1 : Math.max(0, 1 - scrollParallax / 95);
    if (showOrb && scrollFade > 0.02 && (overcastDim > 0.35 || scene === "partly-day" || scene === "partly-night")) {
      const arcProg = isDayArc
        ? (hNorm - srHour) / daySpan
        : (((hNorm - ssHour) % 24) + 24) % 24 / nightSpan;
      const clampedProg = Math.max(0, Math.min(1, arcProg));
      let cx, cy;
      if (!isScrub && W < 900) {
        cx = lang === "en"
          ? W * (0.90 - clampedProg * 0.10)
          : W * (0.10 + clampedProg * 0.10);
        cy = Math.max(88, H * 0.125) + (1 - Math.sin(clampedProg * Math.PI)) * 28 - scrollParallax * 0.18;
      } else {
        cx = W * (0.12 + clampedProg * 0.76);
        cy = Math.max(isScrub ? 84 : 58, H * (isScrub ? 0.27 : 0.22) - Math.sin(clampedProg * Math.PI) * (H * 0.13)) - (isScrub ? 0 : scrollParallax * 0.12);
      }
      const alpha = (isLight ? 0.50 : 0.88) * overcastDim * scrollFade;

      if (isDayArc) {
        const gR = (!isScrub && W < 900) ? 54 : 76;
        const sR = (!isScrub && W < 900) ? 14 : 18;
        const sunGlow = mctx.createRadialGradient(cx, cy, 6, cx, cy, gR);
        sunGlow.addColorStop(0, "rgba(255,250,230," + (alpha * 0.92).toFixed(2) + ")");
        sunGlow.addColorStop(0.32, "rgba(253,224,138," + (alpha * 0.36).toFixed(2) + ")");
        sunGlow.addColorStop(0.68, "rgba(251,191,36," + (alpha * 0.10).toFixed(2) + ")");
        sunGlow.addColorStop(1, "rgba(251,191,36,0)");
        mctx.fillStyle = sunGlow; mctx.beginPath(); mctx.arc(cx, cy, gR, 0, Math.PI * 2); mctx.fill();
        mctx.fillStyle = "rgba(255,253,242," + alpha.toFixed(2) + ")";
        mctx.beginPath(); mctx.arc(cx, cy, sR, 0, Math.PI * 2); mctx.fill();
      } else {
        const gR = (!isScrub && W < 900) ? 34 : 50;
        const mR = (!isScrub && W < 900) ? 12 : 14;
        const moonGlow = mctx.createRadialGradient(cx, cy, 4, cx, cy, gR);
        moonGlow.addColorStop(0, "rgba(241,245,249," + (alpha * 0.62).toFixed(2) + ")");
        moonGlow.addColorStop(0.45, "rgba(186,230,253," + (alpha * 0.16).toFixed(2) + ")");
        moonGlow.addColorStop(1, "rgba(186,230,253,0)");
        mctx.fillStyle = moonGlow; mctx.beginPath(); mctx.arc(cx, cy, gR, 0, Math.PI * 2); mctx.fill();
        mctx.save();
        mctx.fillStyle = "rgba(248,250,252," + alpha.toFixed(2) + ")";
        mctx.beginPath(); mctx.arc(cx, cy, mR, 0, Math.PI * 2); mctx.fill();
        mctx.globalCompositeOperation = "destination-out";
        mctx.beginPath(); mctx.arc(cx + mR * 0.44, cy - mR * 0.24, mR * 0.90, 0, Math.PI * 2); mctx.fill();
        mctx.restore();
      }
    }

    const baseY = H * 0.50 - scrollParallax * 0.25;
    const layers = [
      { yOff: -34, amp: 28, freq: 0.0085, phase: 1.1, topCol: isLight ? "rgba(120,126,138,0.22)" : isDark ? "rgba(92,76,82,0.22)" : "rgba(15,35,68,0.24)", fadeCol: "rgba(15,35,68,0.06)" },
      { yOff: -10, amp: 34, freq: 0.0115, phase: 3.4, topCol: isLight ? "rgba(95,102,115,0.26)" : isDark ? "rgba(64,52,56,0.34)" : "rgba(10,25,52,0.34)", fadeCol: "rgba(10,25,52,0.09)" },
      { yOff: 18,  amp: 24, freq: 0.0145, phase: 5.2, topCol: isLight ? "rgba(72,78,90,0.24)" : isDark ? "rgba(42,34,37,0.46)" : "rgba(7,18,38,0.44)", fadeCol: "rgba(7,18,38,0.12)" }
    ];

    layers.forEach((L) => {
      mctx.beginPath();
      const startY = baseY + L.yOff;
      mctx.moveTo(0, H);
      for (let x = 0; x <= W + 16; x += 16) {
        const ridge = Math.sin(x * L.freq + L.phase) * L.amp
                    + Math.sin(x * L.freq * 2.1 + L.phase * 1.7) * (L.amp * 0.42)
                    + Math.cos(x * L.freq * 0.55) * (L.amp * 0.35);
        mctx.lineTo(x, startY - Math.abs(ridge) * 0.65 - ridge * 0.35);
      }
      mctx.lineTo(W, H);
      mctx.closePath();
      const grad = mctx.createLinearGradient(0, startY - L.amp * 1.4, 0, startY + 135);
      grad.addColorStop(0, L.topCol);
      grad.addColorStop(0.72, L.fadeCol);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      mctx.fillStyle = grad;
      mctx.fill();
    });
  }

  function spawnLightningBolt() {
    const startX = rand(W * 0.15, W * 0.85), segs = [];
    let x = startX, y = 0;
    for (let i = 0; i < 9; i++) {
      const nx = x + rand(-28, 28), ny = y + rand(H * 0.04, H * 0.085);
      segs.push([x, y, nx, ny, 2.2 - i * 0.16]);
      if (i > 1 && i < 6 && Math.random() < 0.48) segs.push([nx, ny, nx + rand(-42, 42), ny + rand(24, 52), 1.0]);
      x = nx; y = ny;
    }
    lightningBolts.push({ segs, life: 0.28, maxLife: 0.28 });
    flashVal = 1.0; flashX = startX / Math.max(1, W);
  }

  function drawGlassDroplet(x, y, rx, ry, alpha, isLight) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = isLight ? "rgba(15,23,42,"+(alpha*0.24).toFixed(2)+")" : "rgba(0,0,0,"+(alpha*0.36).toFixed(2)+")";
    ctx.beginPath(); ctx.ellipse(0.8, 1.8, rx*1.05, ry*1.05, 0, 0, Math.PI*2); ctx.fill();
    const grad = ctx.createRadialGradient(-rx*0.25, -ry*0.3, 0.2, 0, ry*0.2, Math.max(rx, ry)*1.15);
    grad.addColorStop(0, "rgba(255,255,255,"+(alpha*(isLight?0.85:0.65)).toFixed(2)+")");
    grad.addColorStop(0.55, isLight ? "rgba(203,213,225,"+(alpha*0.28).toFixed(2)+")" : "rgba(148,163,184,"+(alpha*0.16).toFixed(2)+")");
    grad.addColorStop(1, isLight ? "rgba(71,85,105,"+(alpha*0.45).toFixed(2)+")" : "rgba(226,232,240,"+(alpha*0.38).toFixed(2)+")");
    ctx.fillStyle = grad; ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,"+(alpha*0.78).toFixed(2)+")"; ctx.lineWidth = Math.max(0.7, rx*0.18);
    ctx.beginPath(); ctx.arc(0, 0, rx*0.72, Math.PI*0.18, Math.PI*0.82); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,"+Math.min(0.95, alpha*1.15).toFixed(2)+")";
    ctx.beginPath(); ctx.arc(-rx*0.32, -ry*0.34, Math.max(0.8, rx*0.22), 0, Math.PI*2); ctx.fill();
    ctx.restore();
  }

  function createDrop(ry, mode) {
    const depth = rand(0.35, 1.0), heavy = mode === "heavy-rain" || mode === "storm", spd = mode === "drizzle" ? rand(280, 420) : heavy ? rand(820, 1120) : rand(520, 760);
    return { x:rand(-W*0.1, W*1.15), y:ry?rand(-H*0.2, H):rand(-H*0.3, -15), vy:spd*(0.65+depth*0.45), vx:-spd*(heavy?0.18:0.10), len:(heavy?28:18)*depth, w:0.8+depth*0.65, alpha:rand(0.18, 0.46)*depth };
  }

  function initParticles(ns) {
    scene = ns; targetP = SCENE_PARAMS[ns] || SCENE_PARAMS["clear-day"]; const d = TIER_CFG[tier].density;
    drops=[]; glassBeads=[]; trails=[]; hailStones=[]; hailImpacts=[]; flakes=[]; stars=[]; dustGrains=[]; windStreaks=[]; lightningBolts=[];
    flashVal=0; nextFlashAt=rand(1.8, 4.2); if (scene !== "snow") snowPile = 0;

    if (["drizzle","rain","heavy-rain","storm","sleet"].includes(scene)) {
      const rc = Math.max(16, Math.round((scene==="heavy-rain"?92:scene==="storm"?82:54)*d));
      for (let i=0;i<rc;i++) drops.push(createDrop(true, scene==="sleet"?"rain":scene));
      const bc = Math.max(12, Math.round((scene==="heavy-rain"||scene==="storm"?34:24)*d));
      for (let i=0;i<bc;i++) {
        const big = i < Math.max(5, Math.round(bc*0.38));
        glassBeads.push({ x:rand(14,W-14), y:rand(16,H-30), rx:big?rand(4,7.2):rand(1.6,3.4), ry:big?rand(5.4,9.2):rand(1.8,3.8), vy:big?rand(30,76):0, big, wobble:rand(0,6.28), pauseT:rand(0,2.0), trailAcc:0, alpha:big?rand(0.60,0.90):rand(0.32,0.62) });
      }
    }
    if (scene === "hail") {
      for (let i=0;i<Math.max(16,Math.round(46*d));i++) hailStones.push({ x:rand(0,W), y:rand(-H*0.2,H), vx:-rand(95,180), vy:rand(680,960), r:rand(2.6,5.0), hitY:rand(H*0.25, H*0.92), bounced:false, alpha:rand(0.62,0.92) });
    }
    if (scene === "snow" || scene === "sleet") {
      for (let i=0;i<Math.max(18,Math.round(64*d));i++) {
        const near = i < Math.round(14 * d);
        flakes.push({ x:rand(0,W), y:rand(0,H), r:near?rand(4.5,7.2):rand(1.5,3.8), vy:near?rand(42,74):rand(22,52), sway:rand(12,30), phase:rand(0,6.28), alpha:near?rand(0.28,0.52):rand(0.45,0.88) });
      }
    }
    if (scene === "clear-night" || scene === "partly-night") {
      for (let i=0;i<Math.max(18,Math.round(52*d));i++) stars.push({ x:rand(0,W), y:rand(0,H*0.48), r:rand(0.7,1.8), phase:rand(0,6.28), spd:rand(0.6,1.8), base:rand(0.28,0.86) });
    }
    if (scene === "dust" || scene === "windstorm") {
      for (let i=0;i<Math.max(12,Math.round(36*d));i++) dustGrains.push({ x:rand(0,W), y:rand(0,H), vx:scene==="windstorm"?rand(260,460):rand(85,170), vy:rand(-20,25), r:rand(1,2.2), alpha:rand(0.22,0.52) });
    }
    if (scene === "windstorm") {
      for (let i=0;i<Math.max(8,Math.round(14*d));i++) windStreaks.push({ x:rand(-W*0.3,W), y:rand(H*0.1,H*0.85), len:rand(85,160), vx:rand(360,580), amp:rand(14,30), phase:rand(0,6.28), alpha:rand(0.16,0.34) });
    }
  }

  const prefersReducedMotion = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function hasActiveParticles() {
    return drops.length > 0 || trails.length > 0 || glassBeads.length > 0 || hailStones.length > 0 || hailImpacts.length > 0 || flakes.length > 0 || stars.length > 0 || windStreaks.length > 0 || dustGrains.length > 0 || lightningBolts.length > 0 || scene === "storm";
  }
  function isConverged() {
    const solarDiff = Math.abs((((targetSolarHour - solarHour) % 24) + 36) % 24 - 12);
    if (solarDiff > 0.02) return false;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(curP.top[i] - targetP.top[i]) > 0.005 || Math.abs(curP.mid[i] - targetP.mid[i]) > 0.005 || Math.abs(curP.bot[i] - targetP.bot[i]) > 0.005) return false;
    }
    return Math.abs(curP.cloud - targetP.cloud) < 0.005 && Math.abs(curP.fog - targetP.fog) < 0.005 && Math.abs(curP.night - targetP.night) < 0.005;
  }
  function shouldAnimate() {
    if (document.hidden || prefersReducedMotion || displayMode !== "sky" || tier === 0) return false;
    const isScrub = document.body.classList.contains("scrubbing");
    if (hasActiveParticles() || isScrub || !isConverged()) return true;
    return activeTab === "today" && glReady && TIER_CFG[tier].useGl;
  }
  function stopLoop() {
    running = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    lastTs = 0;
  }
  function renderFrame(dt) {
    timeSec += dt;
    const solarDiff = (((targetSolarHour - solarHour) % 24) + 36) % 24 - 12;
    solarHour = ((solarHour + solarDiff * (dt > 0 ? Math.min(1, dt * 8) : 1)) % 24 + 24) % 24;
    const k = dt > 0 ? Math.min(1, dt * 4.0) : 1;
    for (let i=0;i<3;i++) { curP.top[i]=lerp(curP.top[i],targetP.top[i],k); curP.mid[i]=lerp(curP.mid[i],targetP.mid[i],k); curP.bot[i]=lerp(curP.bot[i],targetP.bot[i],k); }
    curP.cloud=lerp(curP.cloud,targetP.cloud,k); curP.fog=lerp(curP.fog,targetP.fog,k); curP.sun=lerp(curP.sun,targetP.sun,k); curP.night=lerp(curP.night,targetP.night,k); curP.dust=lerp(curP.dust,targetP.dust,k); curP.spd=lerp(curP.spd,targetP.spd,k);

    if (scene === "storm" && dt > 0) {
      nextFlashAt -= dt;
      if (nextFlashAt <= 0) { spawnLightningBolt(); nextFlashAt = rand(3.6, 7.8); }
      if (flashVal > 0) flashVal = Math.max(0, flashVal - dt * 3.0);
    } else if (scene !== "storm") flashVal = 0;

    if (glReady && TIER_CFG[tier].useGl && displayMode === "sky") {
      gl.useProgram(glProg); gl.uniform1f(glUni.t, timeSec); gl.uniform2f(glUni.res, glCanvas.width, glCanvas.height);
      gl.uniform3fv(glUni.top, curP.top); gl.uniform3fv(glUni.mid, curP.mid); gl.uniform3fv(glUni.bot, curP.bot);
      gl.uniform1f(glUni.cloud, curP.cloud); gl.uniform1f(glUni.fog, curP.fog); gl.uniform1f(glUni.sun, curP.sun); gl.uniform1f(glUni.night, curP.night); gl.uniform1f(glUni.dust, curP.dust); gl.uniform1f(glUni.spd, curP.spd); gl.uniform1f(glUni.flash, flashVal); gl.uniform1f(glUni.flashX, flashX);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    drawSkyAndMountains();

    ctx.clearRect(0, 0, W, H); const isLight = displayMode === "light";

    for (let i = lightningBolts.length - 1; i >= 0; i--) {
      const b = lightningBolts[i]; b.life -= dt;
      if (b.life <= 0) { lightningBolts.splice(i, 1); continue; }
      const a = b.life / b.maxLife;
      ctx.save(); ctx.lineCap = "round";
      b.segs.forEach(([x1, y1, x2, y2, w]) => {
        ctx.strokeStyle = "rgba(186,230,253," + (a * 0.45).toFixed(2) + ")"; ctx.lineWidth = w * 3.4;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255," + a.toFixed(2) + ")"; ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      });
      ctx.restore();
    }

    if (drops.length) {
      ctx.lineCap = "round";
      for (let i=0;i<drops.length;i++) {
        const d = drops[i]; d.x += d.vx * dt; d.y += d.vy * dt;
        if (d.y > H + 20 || d.x < -40) { drops[i] = createDrop(false, scene); continue; }
        ctx.strokeStyle = isLight ? "rgba(51,78,104,"+(d.alpha*0.42).toFixed(2)+")" : "rgba(219,239,254,"+d.alpha.toFixed(2)+")";
        ctx.lineWidth = d.w; ctx.beginPath(); ctx.moveTo(d.x - (d.vx/d.vy)*d.len, d.y - d.len); ctx.lineTo(d.x, d.y); ctx.stroke();
      }
    }
    for (let i=trails.length-1;i>=0;i--) { const tr = trails[i]; tr.life -= dt; if (tr.life <= 0) { trails.splice(i, 1); continue; } drawGlassDroplet(tr.x, tr.y, tr.r, tr.r*1.15, (tr.life/tr.maxLife)*0.36, isLight); }
    for (let i=0;i<glassBeads.length;i++) {
      const b = glassBeads[i];
      if (b.big && dt > 0) {
        b.pauseT -= dt;
        if (b.pauseT <= 0) {
          const stepY = b.vy * dt * (0.75 + 0.45 * Math.sin(timeSec * 3 + b.wobble));
          b.y += stepY; b.x += Math.sin(timeSec * 2.2 + b.wobble) * 5 * dt; b.trailAcc += stepY;
          if (b.trailAcc > 14 && trails.length < 48) { b.trailAcc = 0; trails.push({ x:b.x+rand(-1,1), y:b.y-b.ry, r:rand(1.1,2.1), life:2.8, maxLife:2.8 }); }
          if (Math.random() < dt * 0.35) b.pauseT = rand(0.35, 1.3);
        }
        if (b.y > H + 16) { b.y = -12; b.x = rand(18, W - 18); b.pauseT = rand(0.2, 1.1); }
      }
      drawGlassDroplet(b.x, b.y, b.rx, b.ry, b.alpha, isLight);
    }

    for (let i=0;i<hailStones.length;i++) {
      const h = hailStones[i]; if (h.bounced) h.vy += 1050 * dt; h.x += h.vx * dt; h.y += h.vy * dt;
      if (!h.bounced && h.y >= h.hitY) {
        h.bounced = true; h.vy = -rand(160, 290); h.vx = rand(-110, 110);
        if (hailImpacts.length < 24) hailImpacts.push({ x:h.x, y:h.y, r:2, maxR:rand(14, 24), life:0.32, maxLife:0.32 });
      }
      if (h.y > H + 16 || h.x < -30 || h.x > W + 30) { h.x = rand(0, W*1.1); h.y = rand(-80, -10); h.vx = -rand(95, 180); h.vy = rand(680, 960); h.hitY = rand(H*0.25, H*0.92); h.bounced = false; }
      drawGlassDroplet(h.x, h.y, h.r, h.r, h.alpha, isLight);
    }
    for (let i = hailImpacts.length - 1; i >= 0; i--) {
      const im = hailImpacts[i]; im.life -= dt;
      if (im.life <= 0) { hailImpacts.splice(i, 1); continue; }
      const p = 1 - im.life / im.maxLife;
      ctx.strokeStyle = "rgba(224,242,254," + ((1 - p) * 0.65).toFixed(2) + ")";
      ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(im.x, im.y, im.r + p * im.maxR, 0, Math.PI * 2); ctx.stroke();
    }

    if (flakes.length) {
      if (scene === "snow" && dt > 0) snowPile = Math.min(26, snowPile + dt * 1.1);
      for (let i=0;i<flakes.length;i++) {
        const f = flakes[i]; f.y += f.vy * dt; const sx = f.x + Math.sin(timeSec + f.phase) * f.sway;
        if (f.y > H + 14) { f.y = -12; f.x = rand(0, W); }
        const rg = ctx.createRadialGradient(sx, f.y, 0.2, sx, f.y, f.r*1.5);
        rg.addColorStop(0, isLight ? "rgba(100,116,139,"+(f.alpha*0.55).toFixed(2)+")" : "rgba(255,255,255,"+f.alpha.toFixed(2)+")"); rg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(sx, f.y, f.r*1.5, 0, Math.PI*2); ctx.fill();
      }
      if (snowPile > 1) {
        const sg = ctx.createLinearGradient(0, H - snowPile, 0, H);
        sg.addColorStop(0, "rgba(241,245,249,0)"); sg.addColorStop(0.55, "rgba(241,245,249,0.28)"); sg.addColorStop(1, "rgba(255,255,255,0.62)");
        ctx.fillStyle = sg; ctx.fillRect(0, H - snowPile, W, snowPile);
      }
    }

    if (!isLight) for (let i=0;i<stars.length;i++) { const s = stars[i]; ctx.fillStyle = "rgba(255,251,235,"+(s.base*(0.35+0.65*Math.sin(timeSec*s.spd+s.phase))).toFixed(2)+")"; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI*2); ctx.fill(); }
    for (let i=0;i<windStreaks.length;i++) { const w = windStreaks[i]; w.x += w.vx * dt; if (w.x - w.len > W + 40) { w.x = -w.len - rand(20, 100); w.y = rand(H*0.1, H*0.85); } ctx.strokeStyle = isLight ? "rgba(71,85,105,"+(w.alpha*0.6).toFixed(2)+")" : "rgba(226,232,240,"+w.alpha.toFixed(2)+")"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(w.x, w.y + Math.sin(w.x*0.02+w.phase)*w.amp); ctx.lineTo(w.x - w.len, w.y + Math.sin((w.x-w.len)*0.02+w.phase)*w.amp); ctx.stroke(); }
    for (let i=0;i<dustGrains.length;i++) { const g = dustGrains[i]; g.x += g.vx * dt; g.y += g.vy * dt; if (g.x > W + 12) { g.x = -12; g.y = rand(0, H); } ctx.fillStyle = "rgba(254,240,199,"+g.alpha.toFixed(2)+")"; ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, Math.PI*2); ctx.fill(); }
  }
  function loop(ts) {
    if (!shouldAnimate()) { stopLoop(); return; }
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    if (!lastTs) { lastTs = ts; return; }
    const rawDt = (ts - lastTs) / 1000;
    const cap = hasActiveParticles() ? TIER_CFG[tier].fpsCap : 24;
    if (rawDt < (1 / cap) * 0.85) return;
    lastTs = ts;
    const dt = Math.min(rawDt, 0.05);
    if (qualityPref === "auto" && rawDt > 0 && rawDt < 0.25) {
      fpsAccum += rawDt; fpsFrames += 1;
      if (fpsAccum >= 1.8) {
        fpsCurrent = Math.round(fpsFrames / fpsAccum); fpsAccum = 0; fpsFrames = 0;
        if (fpsCurrent < 34 && tier > 0) { slowWindows += 1; if (slowWindows >= 2) { slowWindows = 0; tier -= 1; applyTierClasses(); resize(); initParticles(scene); } } else slowWindows = 0;
      }
    }
    renderFrame(dt);
  }
  function syncLoop() {
    if (shouldAnimate()) {
      if (!running) { running = true; lastTs = 0; rafId = requestAnimationFrame(loop); }
    } else {
      stopLoop();
      if (!document.hidden) renderFrame(0);
    }
  }

  initWebGL(); applyTierClasses(); resize();
  let resizeTimer = 0;
  window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { resize(); initParticles(scene); syncLoop(); }, 120); }, { passive: true });
  document.addEventListener("visibilitychange", syncLoop);
  syncLoop();
  return {
    setScene(ns) { initParticles(ns); syncLoop(); },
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
    setScroll(y) {
      const inactive = window.innerWidth >= 900 || activeTab !== "today" || document.body.classList.contains("scrubbing");
      const next = inactive ? 0 : Math.round(Math.min(220, Math.max(0, y)));
      if (next === scrollParallax) return;
      scrollParallax = next;
      if (!running && !document.hidden && tier > 0) renderFrame(0);
    },
    setQuality(p) { qualityPref=["auto","high","medium","low"].includes(p)?p:"auto"; safeStorageSet("tf_gfx",qualityPref); tier=detectTier(); applyTierClasses(); resize(); initParticles(scene); syncLoop(); },
    syncMode() { applyTierClasses(); syncLoop(); },
    syncLoop,
    getInfo() { return { pref:qualityPref, tierName:TIER_CFG[tier].name, fps:fpsCurrent }; }
  };
})();

const navThumb = document.getElementById("nav-thumb"), navPill = document.getElementById("nav-pill");
const tabEls = TAB_ORDER.map((t) => document.getElementById("tab-" + t));

function resetHeroVisual() {
  const hero = document.getElementById("hero-stage");
  if (hero) { hero.style.opacity = "1"; hero.style.transform = "translate3d(0,0,0) scale(1)"; }
  WeatherEngine.setScroll(0);
}

function switchTab(tabName) {
  if (typeof closeScrubOverlay === "function" && document.body.classList.contains("scrubbing")) closeScrubOverlay(false);
  const prevIdx = Math.max(0, TAB_ORDER.indexOf(activeTab));
  const idx = Math.max(0, TAB_ORDER.indexOf(tabName));
  if (prevIdx === idx && tabEls[idx].classList.contains("active")) return;
  activeTab = tabName;
  triggerHaptic("select");
  const dirCls = idx > prevIdx ? "anim-next" : "anim-prev";
  tabEls.forEach((el, i) => {
    el.classList.remove("active", "anim-next", "anim-prev");
    if (i === idx) el.classList.add("active", dirCls);
  });
  window.scrollTo(0, 0);
  resetHeroVisual();
  navThumb.style.transform = "translate3d(" + (idx * 54) + "px,0,0)";
  document.querySelectorAll(".nav-btn").forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tabName));
  compactHeaderEl?.classList.toggle("show", window.innerWidth < 900 && tabName !== "today");
  WeatherEngine.syncLoop();
  if (tabName === "today" && appData && typeof renderFarsCitiesCard === "function") renderFarsCitiesCard();
  if (tabName === "astro" && appData && typeof renderAstro === "function") {
    const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
    if (c) renderAstro(c);
  }
}
document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));

function handlePillScrub(clientX) {
  if (window.innerWidth >= 900) return;
  const rect = navPill.getBoundingClientRect(), rel = Math.max(0, Math.min(rect.width - 12, clientX - rect.left - 6));
  const idx = Math.max(0, Math.min(3, Math.floor(rel / 54)));
  if (TAB_ORDER[idx] !== activeTab) switchTab(TAB_ORDER[idx]);
}
navPill.addEventListener("touchmove", (e) => { if (e.touches[0]) handlePillScrub(e.touches[0].clientX); }, { passive: true });

let swX = 0, swY = 0, swIgnore = false;
const swipeRoot = document.getElementById("swipe-root");
swipeRoot.addEventListener("touchstart", (e) => {
  swIgnore = window.innerWidth >= 900 || Boolean(e.target.closest(".hourly-cards-row, .h30-days-scroll, .modal-bg, .nav-pill"));
  swX = e.touches[0].clientX; swY = e.touches[0].clientY;
}, { passive: true });
swipeRoot.addEventListener("touchend", (e) => {
  if (swIgnore || window.innerWidth >= 900) return;
  const dx = e.changedTouches[0].clientX - swX, dy = e.changedTouches[0].clientY - swY;
  if (Math.abs(dx) < 62 || Math.abs(dy) > Math.abs(dx) * 0.75) return;
  const idx = TAB_ORDER.indexOf(activeTab);
  if (dx < 0 && idx < 3) switchTab(TAB_ORDER[idx + 1]);
  else if (dx > 0 && idx > 0) switchTab(TAB_ORDER[idx - 1]);
}, { passive: true });

const heroStageEl = document.getElementById("hero-stage");
const compactHeaderEl = document.getElementById("compact-header");
let scrollTick = false, lastScrollRatio = -1, lastChShow = false;
window.addEventListener("scroll", () => {
  if (activeTab !== "today" || scrollTick) return;
  scrollTick = true;
  requestAnimationFrame(() => {
    scrollTick = false;
    const y = window.scrollY || 0;
    WeatherEngine.setScroll(y);
    if (window.innerWidth >= 900) {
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
    const showCh = y > 145;
    if (showCh !== lastChShow) { lastChShow = showCh; compactHeaderEl?.classList.toggle("show", showCh); }
  });
}, { passive: true });
window.addEventListener("resize", () => {
  if (window.innerWidth >= 900) {
    lastScrollRatio = 0; lastChShow = false;
    compactHeaderEl?.classList.remove("show");
    resetHeroVisual();
  }
}, { passive: true });

/* گذر زمان نرم و دقیق با محافظت کامل از تداخل لایه و تصحیح ساعت ۰۰:۰۰ بامداد */
const scrubOverlay = document.getElementById("scrub-overlay");
const scrubRange = document.getElementById("scrub-range");
const scrubTicks = document.getElementById("scrub-ticks");
const scrubThumbDot = document.getElementById("scrub-thumb-dot");
const scrubTimeLblEl = document.getElementById("scrub-time-lbl");
const scrubBigTEl = document.getElementById("scrub-big-t");
const scrubIconEl = document.getElementById("scrub-icon");
const scrubCondTxtEl = document.getElementById("scrub-cond-txt");
const scrubRainPillEl = document.getElementById("scrub-rain-pill");
const scrubTrackFillEl = document.getElementById("scrub-track-fill");
let scrubFloat = 0, scrubStartX = 0, scrubStartFloat = 0, scrubDragging = false, lastScrubScene = "", lastScrubSig = "", lastScrubIconType = "";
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

function renderScrubTicks(hours) {
  if (!scrubTicks || !Array.isArray(hours) || !hours.length) return;
  const sig = hours[0].t + "|" + hours.length + "|" + lang;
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
}

function showScrubFloat(fVal, snapSolar = false) {
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  if (!c || !Array.isArray(c.hourly) || !c.hourly.length) return;
  const maxF = Math.max(0, c.hourly.length - 1);
  scrubFloat = Math.max(0, Math.min(maxF, Number.isFinite(fVal) ? fVal : 0));
  const i0 = Math.floor(scrubFloat), i1 = Math.min(maxF, i0 + 1), frac = scrubFloat - i0;
  const h0 = c.hourly[i0], h1 = c.hourly[i1] || h0; if (!h0) return;

  const baseH = parseHourStrict(h0.t, 12);
  const curHourF = (((baseH + frac) % 24) + 24) % 24;
  const intH = Math.floor(curHourF);
  const intM = Math.min(59, Math.floor((curHourF - intH) * 60));
  const dispH = String(intH).padStart(2, "0");
  const dispM = String(intM).padStart(2, "0");
  const interpTemp = scrubFloat < 0.08
    ? Math.round(safeNum(c.temp, safeNum(h0.tmp, 0)))
    : Math.round(safeNum(h0.tmp, 0) + (safeNum(h1.tmp, 0) - safeNum(h0.tmp, 0)) * frac);
  const interpPop = Math.round(safeNum(h0.p, 0) + (safeNum(h1.p, 0) - safeNum(h0.p, 0)) * frac);
  const activeH = frac < 0.5 ? h0 : h1;
  const isDayVal = isHourDaytime(activeH, c, curHourF);
  const info = decodeWeather(activeH.c, isDayVal, c.aqi, activeH.w);
  const pct = maxF > 0 ? (scrubFloat / maxF) * 100 : 0;

  renderScrubTicks(c.hourly);
  if (scrubTimeLblEl) scrubTimeLblEl.textContent = scrubFloat < 0.08 ? T("now") : (dispH + ":" + dispM);
  if (scrubBigTEl) scrubBigTEl.textContent = fmtTempText(interpTemp);
  if (scrubIconEl && lastScrubIconType !== info.iconType) {
    lastScrubIconType = info.iconType;
    scrubIconEl.innerHTML = getWeatherSvg(info.iconType, "hero-mini-svg");
  }
  if (scrubCondTxtEl) scrubCondTxtEl.textContent = info.label;
  if (scrubRainPillEl) scrubRainPillEl.textContent = (lang === "en" ? "Rain chance: " : "احتمال بارش: ") + interpPop + "%";
  if (scrubTrackFillEl) scrubTrackFillEl.style.width = pct.toFixed(1) + "%";
  if (scrubThumbDot) scrubThumbDot.style.left = pct.toFixed(1) + "%";
  if (scrubRange) {
    scrubRange.max = String(maxF);
    if (document.activeElement !== scrubRange) scrubRange.value = String(scrubFloat);
  }

  WeatherEngine.setSunTimes(c.sr, c.ss);
  WeatherEngine.setSolarHour(curHourF, snapSolar);
  if (lastScrubScene !== info.scene) { lastScrubScene = info.scene; WeatherEngine.setScene(info.scene); }
}

function openScrubOverlay() {
  if (!appData || scrubOverlay.classList.contains("open")) return;
  lastScrubScene = "";
  lastScrubSig = "";
  lastScrubIconType = "";
  scrubFloat = 0;
  document.body.classList.add("scrubbing");
  scrubOverlay.classList.add("open");
  scrubOverlay.setAttribute("aria-hidden", "false");
  triggerHaptic("light");
  syncBackButton();
  showScrubFloat(0, true);
}

function closeScrubOverlay(shouldRender = true) {
  scrubDragging = false;
  scrubOverlay.classList.remove("open");
  scrubOverlay.setAttribute("aria-hidden", "true");
  document.body.classList.remove("scrubbing");
  WeatherEngine.setSolarHour(getCurrentTehranHourFloat(), true);
  syncBackButton();
  if (shouldRender && appData) renderCity(selectedCityId);
}

document.getElementById("hero-scrub-trigger").addEventListener("click", openScrubOverlay);
document.getElementById("scrub-reset-btn").addEventListener("click", () => { triggerHaptic("light"); closeScrubOverlay(true); });
if (scrubRange) {
  scrubRange.addEventListener("input", () => queueScrubFloat(parseFloat(scrubRange.value)));
  scrubRange.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
  scrubRange.addEventListener("touchmove", (e) => e.stopPropagation(), { passive: true });
}
scrubOverlay.addEventListener("touchstart", (e) => {
  if (e.target.closest("button, .scrub-slider-area")) return;
  scrubDragging = true;
  scrubStartX = e.touches[0].clientX;
  scrubStartFloat = scrubFloat;
}, { passive: true });
scrubOverlay.addEventListener("touchmove", (e) => {
  if (!scrubDragging) return;
  const dx = e.touches[0].clientX - scrubStartX;
  const hoursDelta = dx / 52;
  queueScrubFloat(scrubStartFloat + (lang === "fa" ? -hoursDelta : hoursDelta));
}, { passive: true });
scrubOverlay.addEventListener("touchend", () => { scrubDragging = false; }, { passive: true });
scrubOverlay.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch" || e.target.closest("button, .scrub-slider-area")) return;
  scrubDragging = true;
  scrubStartX = e.clientX;
  scrubStartFloat = scrubFloat;
});
window.addEventListener("pointermove", (e) => {
  if (!scrubDragging || e.pointerType === "touch" || !scrubOverlay.classList.contains("open")) return;
  const dx = e.clientX - scrubStartX;
  const hoursDelta = dx / 52;
  queueScrubFloat(scrubStartFloat + (lang === "fa" ? -hoursDelta : hoursDelta));
});
window.addEventListener("pointerup", () => { scrubDragging = false; });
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
    if (window.innerWidth < 900 || el.scrollWidth <= el.clientWidth + 2) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  }, { passive: false });
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" || e.button !== 0 || window.innerWidth < 900) return;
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
  syncBackButton();
}
document.getElementById("open-city-picker").addEventListener("click", () => { triggerHaptic("light"); setModalOpen(citySheet, true); });
document.getElementById("city-close-x").addEventListener("click", () => setModalOpen(citySheet, false));
citySheet.addEventListener("click", (e) => { if (e.target === citySheet) setModalOpen(citySheet, false); });
document.getElementById("menu-open-btn").addEventListener("click", () => { triggerHaptic("light"); setModalOpen(menuSheet, true); renderCompare(); });
document.getElementById("menu-close-x").addEventListener("click", () => setModalOpen(menuSheet, false));
menuSheet.addEventListener("click", (e) => { if (e.target === menuSheet) setModalOpen(menuSheet, false); });
document.getElementById("hs-close").addEventListener("click", () => setModalOpen(hourSheet, false));
hourSheet.addEventListener("click", (e) => { if (e.target === hourSheet) setModalOpen(hourSheet, false); });
document.getElementById("ds-close").addEventListener("click", () => setModalOpen(daySheet, false));
daySheet.addEventListener("click", (e) => { if (e.target === daySheet) setModalOpen(daySheet, false); });

function applyLanguageUI() {
  document.documentElement.lang = lang; document.documentElement.dir = T("dir");
  document.querySelectorAll("[data-lang]").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang));
  const map = {
    "report-btn-txt":"copyReport","lbl-brief":"briefTitle","lbl-rn-title":"rnTitle","rn-sub":"rnSub","rn-h":"rnH","rn-m":"rnM","rn-l":"rnL",
    "lbl-hourly":"hourly","lbl-hourly-sub":"hourlySub","lbl-daily":"daily","lbl-daily-sub":"dailySub",
    "lbl-fars-cities":"farsCities","lbl-fars-sub":"farsSub","lbl-fars-hint":"farsHint","cmt-temp":"cmTemp","cmt-rain":"cmRain","cmt-wind":"cmWind","cmt-cloud":"cmCloud",
    "rs-dir-lbl":"rsDir","rs-spd-lbl":"rsSpd","rs-gst-lbl":"rsGst","lbl-conf":"conf","lbl-aqi-card":"aqiCard",
    "lbl-30d-title":"h30Title","lbl-30d-cta":"h30Cta","lbl-30d-sub":"h30Sub",
    "lbl-hum":"hum","lbl-usual":"usual","lbl-storm":"storm","lbl-aqi":"aqi","lbl-pop":"pop","lbl-pop-sub":"popSub",
    "lbl-precip":"precip","lbl-precip-sub":"precipSub","lbl-press":"press","lbl-cloud":"cloud","lbl-cloud-sub":"cloudSub",
    "lbl-wind":"wind","lbl-daylight":"daylight","lbl-umb-q":"umbQ","lbl-sr":"sr","lbl-ss":"ss",
    "lbl-solar-arc":"solarArc","lbl-astro-events":"astroEvents","lbl-astro-events-sub":"astroEventsSub",
    "nav-lbl-today":"navToday","nav-lbl-details":"navDetails","nav-lbl-activities":"navActivities","nav-lbl-astro":"navAstro","nav-lbl-menu":"navMenu",
    "desk-brand-name":"brandName",
    "scrub-reset-btn":"scrubReset",
    "lbl-golden":"golden","lbl-golden-sub":"goldenSub","lbl-blue":"blue","lbl-blue-sub":"blueSub","lbl-moon":"moon",
    "lbl-pick-city":"pickCity","lbl-settings":"settings","lbl-theme-sec":"themeSec","m-btn-sky":"sky","m-btn-light":"light","m-btn-dark":"dark",
    "lbl-cmp-sec":"cmpSec","lbl-menu-30d":"menu30d","lbl-menu-ch":"menuCh","lbl-menu-priv":"menuPriv","stale-txt":"stale",
    "priv-title":"privTitle","priv-intro":"privIntro","privacy-close":"privClose"
  };
  Object.entries(map).forEach(([id, k]) => { const el = document.getElementById(id); if (el) el.textContent = T(k); });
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

function getWeatherSvg(type, cls) {
  const cl = '<path d="M18 40h28a9.5 9.5 0 0 0 1.2-18.9A13.5 13.5 0 0 0 21.5 17 11 11 0 0 0 18 40z" fill="url(#v-cl-l)"/>';
  const cd = '<path d="M18 40h28a9.5 9.5 0 0 0 1.2-18.9A13.5 13.5 0 0 0 21.5 17 11 11 0 0 0 18 40z" fill="url(#v-cl-d)"/>';
  const sun = '<circle cx="32" cy="32" r="11" fill="url(#v-sun)"/><g stroke="#FBBF24" stroke-width="2.4" stroke-linecap="round"><line x1="32" y1="11" x2="32" y2="15"/><line x1="32" y1="49" x2="32" y2="53"/><line x1="11" y1="32" x2="15" y2="32"/><line x1="49" y1="32" x2="53" y2="32"/><line x1="17.2" y1="17.2" x2="20" y2="20"/><line x1="44" y1="44" x2="46.8" y2="46.8"/><line x1="46.8" y1="17.2" x2="44" y2="20"/><line x1="20" y1="44" x2="17.2" y2="46.8"/></g>';
  const moon = '<path d="M38.5 15.5a15.5 15.5 0 1 0 11 26.5A12.5 12.5 0 0 1 38.5 15.5z" fill="url(#v-moon)"/><circle cx="46" cy="19" r="1.4" fill="#E2E8F0"/><circle cx="51" cy="26" r="1" fill="#CBD5E1"/>';
  const sunC = '<circle cx="43" cy="21" r="8.5" fill="url(#v-sun)"/><g stroke="#FBBF24" stroke-width="2" stroke-linecap="round"><line x1="43" y1="7" x2="43" y2="9.5"/><line x1="54.5" y1="21" x2="57" y2="21"/><line x1="51.2" y1="12.8" x2="53" y2="11"/></g>';
  const moonC = '<path d="M46 11a9.5 9.5 0 1 0 7.5 15.2A7.8 7.8 0 0 1 46 11z" fill="url(#v-moon)"/>';
  const s = {
    "clear-day": sun, "clear-night": moon, "partly-day": sunC + cl, "partly-night": moonC + cl, "cloudy": cl, "cloudy-night": cd,
    "drizzle": sunC + cl + '<g stroke="url(#v-rn)" stroke-width="2.2" stroke-linecap="round"><line x1="24" y1="45" x2="22" y2="51"/><line x1="34" y1="45" x2="32" y2="51"/><line x1="44" y1="45" x2="42" y2="51"/></g>',
    "rain": cd + '<g stroke="url(#v-rn)" stroke-width="2.4" stroke-linecap="round"><line x1="22" y1="45" x2="19" y2="54"/><line x1="32" y1="45" x2="29" y2="56"/><line x1="42" y1="45" x2="39" y2="54"/></g>',
    "heavy-rain": cd + '<g stroke="url(#v-rn)" stroke-width="2.6" stroke-linecap="round"><line x1="19" y1="44" x2="15" y2="56"/><line x1="28" y1="44" x2="24" y2="58"/><line x1="37" y1="44" x2="33" y2="56"/><line x1="46" y1="44" x2="42" y2="58"/></g>',
    "hail": cd + '<g fill="#E0F2FE"><polygon points="22,45 25,49 22,53 19,49"/><polygon points="33,47 36,51 33,55 30,51"/><polygon points="44,45 47,49 44,53 41,49"/></g>',
    "storm": cd + '<polygon points="33,39 25,50 32,50 29,59 41,46 34,46" fill="url(#v-bt)"/>',
    "snow": cl + '<g stroke="#E2E8F0" stroke-width="2" stroke-linecap="round"><line x1="23" y1="45" x2="23" y2="51"/><line x1="20" y1="48" x2="26" y2="48"/><line x1="34" y1="48" x2="34" y2="54"/><line x1="31" y1="51" x2="37" y2="51"/><line x1="44" y1="45" x2="44" y2="51"/><line x1="41" y1="48" x2="47" y2="48"/></g>',
    "sleet": cd + '<g stroke="url(#v-rn)" stroke-width="2.2" stroke-linecap="round"><line x1="23" y1="45" x2="20" y2="53"/><line x1="41" y1="45" x2="38" y2="53"/></g><circle cx="31" cy="51" r="2.4" fill="#E2E8F0"/>',
    "fog": cl + '<g stroke="#94A3B8" stroke-width="2.4" stroke-linecap="round"><line x1="16" y1="46" x2="48" y2="46"/><line x1="21" y1="52" x2="43" y2="52"/></g>',
    "dust": '<g stroke="#F59E0B" stroke-width="2.6" stroke-linecap="round"><path d="M14 25h28"/><path d="M12 34h36"/><path d="M18 43h22"/></g>',
    "windstorm": '<g stroke="#CBD5E1" stroke-width="2.6" stroke-linecap="round" fill="none"><path d="M12 24h28a6 6 0 1 0-6-6"/><path d="M10 34h38a6 6 0 1 1-6 6"/><path d="M16 44h20"/></g>'
  };
  return '<svg class="'+cls+'" viewBox="0 0 64 64" fill="none">'+(s[type]||s["clear-day"])+'</svg>';
}

function decodeWeather(code, isDay, aqi, wind) {
  const en = lang === "en";
  if ([96,99].includes(code)) return { label:en?"Hail & Showers":"تگرگ و رگبار", iconType:"hail", scene:"hail" };
  if (code===95) return { label:en?"Thunderstorm":"رعدوبرق و رگبار", iconType:"storm", scene:"storm" };
  if ([65,82].includes(code)) return { label:en?"Heavy Rain":"بارش شدید", iconType:"heavy-rain", scene:"heavy-rain" };
  if ([56,57,66,67].includes(code)) return { label:en?"Sleet":"برف و باران", iconType:"sleet", scene:"sleet" };
  if ([71,73,75,77,85,86].includes(code)) return { label:en?"Snow":"برفی", iconType:"snow", scene:"snow" };
  if ([51,53,55].includes(code)) return { label:en?"Drizzle":"نم‌نم باران", iconType:"drizzle", scene:"drizzle" };
  if ([61,63,80,81].includes(code)) return { label:en?"Rain":"بارانی", iconType:"rain", scene:"rain" };
  if ((wind||0)>=48) return { label:en?"Windstorm":"طوفان باد", iconType:"windstorm", scene:"windstorm" };
  if ([45,48].includes(code)) return { label:en?"Foggy":"مه‌آلود", iconType:"fog", scene:"fog" };
  if (aqi>=150) return { label:en?"Dusty":"غبارآلود", iconType:"dust", scene:"dust" };
  if (code===3) return { label:en?"Overcast":"تمام ابری", iconType:isDay?"cloudy":"cloudy-night", scene:isDay?"cloudy":"cloudy-night" };
  if (code===1||code===2) return { label:en?"Partly Cloudy":"نیمه‌ابری", iconType:isDay?"partly-day":"partly-night", scene:isDay?"partly-day":"partly-night" };
  return { label:isDay?(en?"Clear & Sunny":"صاف و آفتابی"):(en?"Clear Night":"صاف و پرستاره"), iconType:isDay?"clear-day":"clear-night", scene:isDay?"clear-day":"clear-night" };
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
  const en = lang === "en", hInfo = decodeWeather(h.c, isHourDaytime(h, c), 40, h.w);
  document.getElementById("hs-title").textContent = (en ? "Hourly Details • " : "جزئیات ساعت ") + String(h.t || "") + " (" + hInfo.label + ")";
  const srVal = safeNum(h.sr, 0);
  document.getElementById("hs-body").innerHTML =
    '<div class="hd-grid">' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Temp / Feels":"دما / حسی")+'</span><br><b class="t-ltr" style="font-size:17px">'+escHtml(fmtTempText(h.tmp))+' / '+escHtml(fmtTempText(h.fl))+'</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Rain chance / mm":"احتمال / میزان بارش")+'</span><br><b class="t-ltr" style="font-size:17px">'+safeNum(h.p,0)+'% • '+safeNum(h.mm,0)+' mm</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Wind / Gusts":"باد / تندباد")+'</span><br><b class="t-ltr" style="font-size:16px">'+safeNum(h.w,0)+' / '+safeNum(h.g,0)+' '+escHtml(T("kmh"))+'</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Humidity / Cloud":"رطوبت / ابر")+'</span><br><b class="t-ltr" style="font-size:16px">'+safeNum(h.hum,0)+'% • '+safeNum(h.cld,0)+'%</b></div>' +
      '<div class="hd-cell" style="grid-column:1/-1"><span style="opacity:0.7">'+(en?"Storm risk":"ریسک طوفان و رگبار")+'</span><br><b class="t-ltr" style="font-size:16px;color:'+(srVal>=50?"#f97316":"#34d399")+'">'+srVal+'%</b></div>' +
    '</div>';
  setModalOpen(hourSheet, true);
}

function openDayDetail(idx) {
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  if (!c || !Array.isArray(c.daily) || !c.daily.length) return;
  activeDayIdx = Math.max(0, Math.min(c.daily.length - 1, safeNum(idx, 0)));
  const d = c.daily[activeDayIdx], en = lang === "en", dInfo = decodeWeather(d.c, 1, 40, d.w);
  document.getElementById("ds-title").textContent = String(en ? d.dayEn : d.dayFa) + " • " + dInfo.label;
  document.getElementById("ds-body").innerHTML =
    '<div class="hd-grid">' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"High / Low":"بیشینه / کمینه")+'</span><br><b class="t-ltr" style="font-size:17px">'+escHtml(fmtTempText(d.max))+' / '+escHtml(fmtTempText(d.min))+'</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Rain / Hours":"بارش / ساعات بارانی")+'</span><br><b class="t-ltr" style="font-size:16px">'+safeNum(d.p,0)+'% • '+safeNum(d.mm,0)+'mm ('+safeNum(d.rh,0)+'h)</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Wind / Gusts":"باد / تندباد")+'</span><br><b class="t-ltr" style="font-size:16px">'+safeNum(d.w,0)+' / '+safeNum(d.g,0)+' '+escHtml(T("kmh"))+'</b></div>' +
      '<div class="hd-cell"><span style="opacity:0.7">'+(en?"Sunrise / Sunset":"طلوع / غروب")+'</span><br><b class="t-ltr" style="font-size:16px">'+escHtml(d.sr || "--:--")+' / '+escHtml(d.ss || "--:--")+'</b></div>' +
      '<div class="hd-cell" style="grid-column:1/-1"><span style="opacity:0.7">'+(en?"Daylight / Sunshine":"طول روز / آفتاب مفید")+'</span><br><b style="font-size:14px">'+escHtml(formatDuration(safeNum(d.dl, 36600)))+' • '+Math.round(safeNum(d.sn,0)/3600)+(en?"h sun":" ساعت آفتاب")+'</b></div>' +
    '</div>';
  setModalOpen(daySheet, true);
}
document.getElementById("ds-prev").addEventListener("click", () => openDayDetail(activeDayIdx - 1));
document.getElementById("ds-next").addEventListener("click", () => openDayDetail(activeDayIdx + 1));

function render24hChart(hours) {
  const svg = document.getElementById("chart24-svg"); if (!svg || !Array.isArray(hours) || !hours.length) return;
  const temps = hours.map((h) => safeNum(h.tmp, 0));
  const minT = Math.min(...temps) - 2, maxT = Math.max(...temps) + 2, span = Math.max(1, maxT - minT);
  const W = 340, H = 124, padX = 18, padT = 18, padB = 34;
  const xOf = (i) => padX + (i / Math.max(1, hours.length - 1)) * (W - padX * 2);
  const yOf = (t) => padT + (1 - (t - minT) / span) * (H - padT - padB);
  const pts = temps.map((t, i) => xOf(i).toFixed(1) + "," + yOf(t).toFixed(1)).join(" ");
  const area = pts + " " + xOf(hours.length-1).toFixed(1) + "," + (H-padB) + " " + xOf(0).toFixed(1) + "," + (H-padB);
  let bars = "", axisLabels = "", hitAreas = "";
  hours.forEach((h, i) => {
    const pVal = safeNum(h.p, 0);
    const x = xOf(i), bh = pVal >= 15 ? Math.max(5, (pVal / 100) * 24) : 4;
    bars += '<rect x="'+(x-3).toFixed(1)+'" y="'+(H-padB-bh).toFixed(1)+'" width="6" height="'+bh.toFixed(1)+'" rx="3" fill="'+(pVal>=15?"#60a5fa":"currentColor")+'" opacity="'+(pVal>=15?"0.65":"0.14")+'"/>';
    if (i === 0 || i === 6 || i === 12 || i === 18 || i === hours.length - 1) {
      axisLabels += '<text x="'+x.toFixed(1)+'" y="'+(H-8)+'" direction="ltr" fill="currentColor" opacity="0.65" font-size="9.5" text-anchor="middle">'+escHtml(i===0?T("now"):h.t)+'</text>';
    }
    hitAreas += '<rect x="'+(x-7).toFixed(1)+'" y="0" width="14" height="'+(H-padB)+'" fill="transparent" style="cursor:pointer" data-hidx="'+i+'"/>';
  });
  let hiI = 0, loI = 0;
  temps.forEach((t, i) => { if (t > temps[hiI]) hiI = i; if (t < temps[loI]) loI = i; });
  svg.setAttribute("viewBox", "0 0 340 124");
  svg.innerHTML =
    bars + '<polygon points="'+area+'" fill="#60a5fa" opacity="0.14"/>' +
    '<polyline points="'+pts+'" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="'+xOf(hiI).toFixed(1)+'" cy="'+yOf(temps[hiI]).toFixed(1)+'" r="4" fill="#fbbf24"/>' +
    '<text x="'+xOf(hiI).toFixed(1)+'" y="'+(yOf(temps[hiI])-6).toFixed(1)+'" direction="ltr" unicode-bidi="bidi-override" fill="currentColor" font-size="10.5" text-anchor="middle">'+escHtml(fmtTempText(temps[hiI]))+'</text>' +
    '<circle cx="'+xOf(loI).toFixed(1)+'" cy="'+yOf(temps[loI]).toFixed(1)+'" r="4" fill="#60a5fa"/>' +
    '<text x="'+xOf(loI).toFixed(1)+'" y="'+(yOf(temps[loI])+13).toFixed(1)+'" direction="ltr" unicode-bidi="bidi-override" fill="currentColor" font-size="10.5" text-anchor="middle">'+escHtml(fmtTempText(temps[loI]))+'</text>' +
    axisLabels + hitAreas;
  svg.onclick = (e) => {
    const idx = e.target?.getAttribute?.("data-hidx");
    if (idx !== null && idx !== undefined && hours[Number(idx)]) openHourDetail(hours[Number(idx)]);
  };
}

function projectFarsLL(lat, lon, W, H) {
  const padX = Math.max(22, W * 0.11);
  const padTop = Math.max(20, H * 0.085);
  const padBot = Math.max(36, H * 0.14);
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
  const offY = padTop + (availH - drawH) * 0.45;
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
  // Rotate along NW-SE Zagros strike axis
  const rx = u * 0.72 + v * 0.69;
  const ry = -u * 0.69 + v * 0.72;
  let val = 0, amp = 0.56, freq = 1.0, wx = rx * 3.1, wy = ry * 6.4;
  for (let i = 0; i < 4; i++) {
    const n = farsNoise2(wx * freq + i * 3.7, wy * freq - i * 2.1);
    const ridge = 1 - Math.abs(n * 2 - 1);
    val += ridge * ridge * amp;
    amp *= 0.48;
    freq *= 2.08;
  }
  // Stronger highland belt along NW/central spine and soft drop in SE basin
  const spine = Math.exp(-Math.pow((ry + 0.08) * 2.1, 2));
  const nwBoost = Math.max(0.28, 1.08 - (rx + 0.5) * 0.55);
  return Math.max(0, Math.min(1, val * (0.58 + 0.42 * spine) * nwBoost));
}

function drawFarsReliefBase(force = false) {
  const cv = document.getElementById("fars-relief-canvas");
  const stage = document.getElementById("fars-map-stage");
  if (!cv || !stage) return;
  const W = stage.clientWidth || 320;
  const H = stage.clientHeight || 296;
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
  const depth = Math.max(8, Math.min(13, Math.round(H * 0.038)));
  const tracePoly = (dx, dy) => {
    ctx2.beginPath();
    polyPts.forEach((p, i) => { if (i === 0) ctx2.moveTo(p.x + dx, p.y + dy); else ctx2.lineTo(p.x + dx, p.y + dy); });
    ctx2.closePath();
  };

  // Soft grounded ambient drop shadow beneath the sculpted slab (no shadowBlur cost)
  ctx2.fillStyle = isLight ? "rgba(15,23,42,0.08)" : "rgba(0,0,0,0.28)";
  tracePoly(5, depth + 10); ctx2.fill();
  ctx2.fillStyle = isLight ? "rgba(15,23,42,0.11)" : "rgba(0,0,0,0.34)";
  tracePoly(2, depth + 5); ctx2.fill();

  // Extruded 2.5D rock skirt (faceted vertical sides)
  for (let i = 0; i < polyPts.length - 1; i++) {
    const a = polyPts[i], b = polyPts[i + 1];
    const ex = b.x - a.x, ey = b.y - a.y;
    const len = Math.hypot(ex, ey) || 1;
    // Outward normal approximation for directional skirt shading
    const nx = -ey / len, ny = ex / len;
    const lit = Math.max(0, Math.min(1, (-nx * 0.6 + ny * 0.4) * 0.5 + 0.5));
    if (isLight) {
      const r = Math.round(148 + lit * 42), g = Math.round(158 + lit * 40), bl = Math.round(172 + lit * 38);
      ctx2.fillStyle = "rgb(" + r + "," + g + "," + bl + ")";
    } else {
      const r = Math.round(16 + lit * 28), g = Math.round(23 + lit * 34), bl = Math.round(35 + lit * 42);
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

  // Compute bounding box of projected province for compact single-pass hillshading
  let minX = W, maxX = 0, minY = H, maxY = 0;
  polyPts.forEach((p) => { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; });
  const bw = Math.max(40, Math.ceil(maxX - minX + 4));
  const bh = Math.max(40, Math.ceil(maxY - minY + 4));
  const ox = Math.floor(minX - 2), oy = Math.floor(minY - 2);
  // Render heightfield at crisp low-res (~1px-2px grid) scaled smoothly inside clipped slab
  const step = Math.max(1, Math.min(2, Math.round(Math.max(bw, bh) / 170)));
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
    const lx = -0.62, ly = -0.58, lz = 0.52;
    const zScale = 7.6;
    for (let y = 0; y < gh; y++) {
      const ym = y > 0 ? y - 1 : 0, yp = y < gh - 1 ? y + 1 : gh - 1;
      for (let x = 0; x < gw; x++) {
        const xm = x > 0 ? x - 1 : 0, xp = x < gw - 1 ? x + 1 : gw - 1;
        const h = heights[y * gw + x];
        const dx = (heights[y * gw + xp] - heights[y * gw + xm]) * zScale;
        const dy = (heights[yp * gw + x] - heights[ym * gw + x]) * zScale;
        const nLen = Math.hypot(-dx, -dy, 1) || 1;
        const dot = Math.max(0, ((-dx * lx) + (-dy * ly) + lz) / nLen);
        const shade = Math.max(0, Math.min(1, 0.24 + dot * 0.78));
        const elev = h * 0.42;
        const t = Math.max(0, Math.min(1, shade * 0.72 + elev * 0.55));
        const pIdx = (y * gw + x) * 4;
        if (isLight) {
          data[pIdx]     = Math.round(186 + t * 58);
          data[pIdx + 1] = Math.round(194 + t * 54);
          data[pIdx + 2] = Math.round(206 + t * 47);
        } else {
          data[pIdx]     = Math.round(19 + t * 84);
          data[pIdx + 1] = Math.round(27 + t * 96);
          data[pIdx + 2] = Math.round(42 + t * 110);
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
  ctx2.fillStyle = isLight ? "#dbe2eb" : "#253146";
  ctx2.fillRect(ox, oy, bw, bh);
  if (octx) {
    ctx2.imageSmoothingEnabled = true;
    ctx2.drawImage(off, ox, oy, bw, bh);
  }
  // Subtle directional wash matching calm NW top-down light
  const wash = ctx2.createLinearGradient(ox, oy, ox + bw, oy + bh);
  if (isLight) {
    wash.addColorStop(0, "rgba(255,255,255,0.22)");
    wash.addColorStop(1, "rgba(30,41,59,0.16)");
  } else {
    wash.addColorStop(0, "rgba(148,176,214,0.14)");
    wash.addColorStop(0.55, "rgba(15,23,42,0.04)");
    wash.addColorStop(1, "rgba(5,9,18,0.34)");
  }
  ctx2.fillStyle = wash;
  ctx2.fillRect(ox, oy, bw, bh);

  // Subtle inner beveled edge stroke
  ctx2.strokeStyle = isLight ? "rgba(255,255,255,0.58)" : "rgba(186,210,238,0.26)";
  ctx2.lineWidth = 3.2;
  tracePoly(0.8, 0.8);
  ctx2.stroke();
  ctx2.restore();

  // Outer crisp beveled province rim
  ctx2.strokeStyle = isLight ? "rgba(255,255,255,0.72)" : "rgba(176,202,232,0.36)";
  ctx2.lineWidth = 1.25;
  tracePoly(0, 0);
  ctx2.stroke();

  // Subtle bottom lip edge on skirt
  ctx2.strokeStyle = isLight ? "rgba(71,85,105,0.22)" : "rgba(2,6,14,0.55)";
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

function cityMetricLabel(c) {
  if (cityMetricMode === "rain") return safeNum(c.pop, 0) + "%";
  if (cityMetricMode === "wind") return safeNum(c.wind, 0) + " " + T("kmh");
  if (cityMetricMode === "cloud") return safeNum(c.cloud, 0) + "%";
  return fmtTempText(c.temp);
}

function cityDotTint(c) {
  const isLight = document.body.classList.contains("mode-light");
  if (cityMetricMode === "rain") {
    const p = safeNum(c.pop, 0);
    if (p >= 60) return "#38bdf8";
    if (p >= 25) return "#7dd3fc";
    return isLight ? "rgba(51,65,85,0.68)" : "rgba(203,213,225,0.72)";
  }
  if (cityMetricMode === "wind") {
    const w = safeNum(c.wind, 0);
    if (w >= 26) return "#a5b4fc";
    if (w >= 14) return "#cbd5e1";
    return isLight ? "rgba(51,65,85,0.68)" : "rgba(203,213,225,0.72)";
  }
  if (cityMetricMode === "cloud") {
    const cl = safeNum(c.cloud, 0);
    return cl >= 60 ? "#f8fafc" : cl >= 25 ? "#cbd5e1" : (isLight ? "rgba(71,85,105,0.65)" : "rgba(148,163,184,0.78)");
  }
  return isLight ? "rgba(30,41,59,0.78)" : "rgba(226,232,240,0.84)";
}

function syncCityModeTabs() {
  const idx = Math.max(0, CITY_MODES.indexOf(cityMetricMode));
  const thumb = document.getElementById("cm-tab-thumb");
  if (thumb) thumb.style.transform = "translate3d(" + (idx * 100) + "%,0,0)";
  document.querySelectorAll(".cm-tab").forEach((b) => b.classList.toggle("active", b.dataset.cmode === cityMetricMode));
}

function renderFarsCitiesCard() {
  const stage = document.getElementById("fars-map-stage");
  const ptsEl = document.getElementById("fars-map-pts");
  const pillEl = document.getElementById("fars-map-pill");
  if (!stage || !ptsEl || !pillEl || !appData || !Array.isArray(appData.cities)) return;
  drawFarsReliefBase(false);

  const W = stage.clientWidth || 320;
  const H = stage.clientHeight || 296;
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

      const dot = document.createElement("span");
      dot.className = "fars-map-dot";
      if (!isSel) dot.style.background = cityDotTint(c);
      btn.appendChild(dot);

      btn.onclick = () => {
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
    const vSpan = document.createElement("span"); vSpan.className = "t-ltr"; vSpan.textContent = selVal;
    pillEl.append(nSpan, sep, vSpan);

    const placeBelow = selPos.y < 52;
    const clampedX = Math.max(58, Math.min(W - 58, selPos.x));
    const pillY = placeBelow ? (selPos.y + 14) : (selPos.y - 14);
    pillEl.classList.toggle("below", placeBelow);
    pillEl.style.left = ((clampedX / W) * 100).toFixed(2) + "%";
    pillEl.style.top = ((pillY / H) * 100).toFixed(2) + "%";
    pillEl.style.opacity = "1";
  } else {
    pillEl.style.opacity = "0";
  }
}

document.querySelectorAll(".cm-tab").forEach((b) => b.addEventListener("click", () => {
  if (!CITY_MODES.includes(b.dataset.cmode)) return;
  cityMetricMode = b.dataset.cmode;
  triggerHaptic("select");
  syncCityModeTabs();
  renderFarsCitiesCard();
}));
let farsResizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(farsResizeTimer);
  farsResizeTimer = setTimeout(() => { if (appData && activeTab === "today") renderFarsCitiesCard(); }, 150);
}, { passive: true });
syncCityModeTabs();

function renderMini30dChart(c) {
  const svg = document.getElementById("hist-mini-svg"), pts = [];
  for (let i=0;i<14;i++) pts.push((10+(i/13)*300).toFixed(1)+","+(28+Math.sin(i*0.65+(c.temp||5))*14).toFixed(1));
  svg.innerHTML = '<line x1="10" y1="28" x2="310" y2="28" stroke="currentColor" opacity="0.25" stroke-dasharray="4 4"/><polyline points="'+pts.join(" ")+'" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round"/>';
}

const histModal = document.getElementById("hist-modal");
document.getElementById("h30-close-x").addEventListener("click", () => setModalOpen(histModal, false));
histModal.addEventListener("click", (e) => { if (e.target === histModal) setModalOpen(histModal, false); });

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
  setModalOpen(menuSheet, false); setModalOpen(histModal, true);
  document.getElementById("h30-body").textContent = lang === "en" ? "Loading 30-day archive..." : "در حال دریافت آرشیو واقعی ۳۰ روزه...";
  if (historyCache[selectedCityId]) { renderHistoryModal(historyCache[selectedCityId]); return; }
  try {
    const res = await fetch("/api/history?city=" + encodeURIComponent(selectedCityId), { headers: { "X-Page-Token": PAGE_TOKEN } });
    const json = await res.json();
    if (res.ok && json && Array.isArray(json.days) && json.days.length) { historyCache[selectedCityId] = json; renderHistoryModal(json); }
    else document.getElementById("h30-body").textContent = lang === "en" ? "Archive unavailable." : "دریافت آرشیو انجام نشد.";
  } catch { document.getElementById("h30-body").textContent = lang === "en" ? "Network error." : "خطا در ارتباط."; }
}
document.getElementById("open-30d-card").addEventListener("click", open30DayHistory);
document.getElementById("menu-30d-btn").addEventListener("click", open30DayHistory);

function renderActivities(c, activeScene) {
  const en = lang === "en", rainy = ["drizzle","rain","heavy-rain","storm","hail","sleet"].includes(activeScene) || c.pop >= 55;
  document.getElementById("act-umbrella").textContent = rainy ? (en?"Yes, bring an umbrella":"بله، احتمال بارش بالاست؛ چتر همراه داشته باشید") : (en?"No umbrella needed":"خیر، فعلاً نیازی به چتر نیست");
  const list = document.getElementById("activities-list");
  const frag = document.createDocumentFragment();
  [
    { name:en?"Best time for a run":"پیاده‌روی و دویدن", calc:(h)=>Math.max(0,Math.min(10,10-(safeNum(h.p,0)>=60?6:safeNum(h.p,0)>=30?3:0)-(safeNum(h.tmp,15)<4||safeNum(h.tmp,15)>34?4:0)-(safeNum(c.aqi,45)>150?5:0))) },
    { name:en?"Best time for a ride":"دوچرخه‌سواری", calc:(h)=>Math.max(0,Math.min(10,10-(safeNum(h.p,0)>=50?7:safeNum(h.p,0)>=25?3:0)-(safeNum(h.w,0)>28?4:safeNum(h.w,0)>18?2:0))) },
    { name:en?"Hang the laundry?":"پهن کردن لباس", calc:(h)=>Math.max(0,Math.min(10,10-(safeNum(h.p,0)>=40?8:safeNum(h.p,0)>=20?4:0)-(safeNum(c.hum,40)>78?3:0))) },
  ].forEach((act) => {
    const hours = (Array.isArray(c.hourly) ? c.hourly : []).slice(0, 10);
    if (!hours.length) return;
    const scores = hours.map((h) => act.calc(h)), curScore = scores[0] ?? 5, bestH = hours[scores.indexOf(Math.max(...scores))];
    const status = curScore >= 7 ? (en?"Great conditions":"شرایط عالی است") : curScore >= 4 ? (en?"Fair — best at ":"متوسط — بهترین زمان: ")+(bestH?.t||"") : (en?"Not great today":"امروز مناسب نیست");
    const card = document.createElement("div"); card.className = "act-card";
    card.innerHTML = '<div class="act-top"><div><div class="act-title">'+escHtml(act.name)+'</div><div class="act-status">'+escHtml(status)+'</div></div><div class="act-score">'+curScore+'/10</div></div>' +
      '<div class="act-dots">' + scores.map((s) => '<div class="act-dot" style="height:'+(6+Math.round((s/10)*10))+'px;background:'+(s>=7?"#34d399":s>=4?"#fbbf24":"#f97316")+'"></div>').join("") + '</div>' +
      '<div class="act-times"><span>'+escHtml(hours[0]?.t||"")+'</span><span>'+escHtml(hours[5]?.t||"")+'</span><span>'+escHtml(hours[hours.length-1]?.t||"")+'</span></div>';
    frag.appendChild(card);
  });
  list.textContent = "";
  list.appendChild(frag);
}

function renderAstro(c) {
  const en = lang === "en";
  const srText = c.sr || "06:45", ssText = c.ss || "17:05";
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
  const remStr = en ? (remH + "h " + remM + "m") : (remH + " ساعت و " + remM + " دقیقه");

  const phasePill = document.getElementById("astro-phase-pill");
  const phaseTxt = document.getElementById("astro-phase-txt");
  const progFill = document.getElementById("astro-progress-fill");
  const pctEl = document.getElementById("astro-arc-pct");
  const nextEl = document.getElementById("astro-next-lbl");
  if (phasePill) phasePill.classList.toggle("is-night", !isDay);
  if (phaseTxt) phaseTxt.textContent = isDay ? (en ? "Daytime" : "روشنایی روز") : (en ? "Nighttime" : "آسمان شب");
  if (progFill) { progFill.classList.toggle("is-night", !isDay); progFill.style.width = arcPct + "%"; }
  if (pctEl) pctEl.textContent = arcPct + "%";
  if (nextEl) nextEl.textContent = isDay
    ? (en ? "Sunset in " + remStr : "غروب تا " + remStr)
    : (en ? "Sunrise in " + remStr : "طلوع تا " + remStr);

  // Build crisp animated SVG solar / lunar arc
  const arcSvg = document.getElementById("astro-arc-svg");
  if (arcSvg) {
    const x0 = 28, x1 = 312, baseY = 112, peakH = 82;
    const ptAt = (t) => ({ x: x0 + t * (x1 - x0), y: baseY - Math.sin(t * Math.PI) * peakH });
    const buildPath = (tEnd) => {
      const steps = 28;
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

  document.getElementById("a-sr").textContent = srText;
  document.getElementById("a-ss").textContent = ssText;
  const daySec = c.daylightSec || Math.round(daySpan * 3600);
  document.getElementById("a-daylen").textContent = T("dayLen") + ": " + formatDuration(daySec);
  document.getElementById("a-nightlen").textContent = T("nightLen") + ": " + formatDuration(Math.max(0, 86400 - daySec));
  document.getElementById("a-golden").textContent = addMinutesToHHMM(ssText, -35) + " – " + ssText;
  document.getElementById("a-blue").textContent = addMinutesToHHMM(ssText, 5) + " – " + addMinutesToHHMM(ssText, 24);

  // Accurate J2000 synodic lunar phase with all 8 phases
  const synodic = 29.53058867;
  const age = (((Date.now() - Date.UTC(2000, 0, 6, 18, 14, 0)) / 86400000) % synodic + synodic) % synodic;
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
  const fullTxt = daysToFull === 0
    ? (en ? "Full moon tonight" : "امشب ماه کامل است")
    : (en ? "Full moon in " + daysToFull + "d" : daysToFull + " روز تا ماه کامل");
  document.getElementById("moon-sub").textContent = en ? ("Illumination " + illum + "% • " + fullTxt) : ("روشنایی " + illum + "٪ • " + fullTxt);
  const mFill = document.getElementById("moon-meter-fill"), mVal = document.getElementById("moon-meter-val");
  if (mFill) mFill.style.width = illum + "%";
  if (mVal) mVal.textContent = illum + "%";
  const metaRow = document.getElementById("moon-meta-row");
  if (metaRow) {
    metaRow.innerHTML =
      '<span class="moon-chip">' + (en ? "Age: " + age.toFixed(1) + "d" : "سن ماه: " + age.toFixed(1) + " روز") + '</span>' +
      '<span class="moon-chip">' + (en ? "New moon: " + (daysToNew === 0 ? "Tonight" : daysToNew + "d") : "ماه نو: " + (daysToNew === 0 ? "امشب" : daysToNew + " روز دیگر")) + '</span>';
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

  // Astronomical events with dynamic countdown badges
  const nowMs = Date.now();
  const evDefs = [
    { ts: Date.UTC(2026, 11, 21, 15, 3), nameFa:"انقلاب زمستانی (شب یلدا)", dateFa:"۳۰ آذر • بلندترین شب سال", nameEn:"Winter Solstice (Yalda)", dateEn:"Dec 21 • Longest night" },
    { ts: Date.UTC(2026, 11, 22, 18, 0), nameFa:"بارش شهابی دب اصغری", dateFa:"۱ و ۲ دی", nameEn:"Ursids Meteor Shower", dateEn:"Dec 22–23" },
    { ts: Date.UTC(2026, 11, 24, 1, 28), nameFa:"ماه کامل دی‌ماه (Cold Moon)", dateFa:"۳ دی • روشنایی کامل", nameEn:"Full Cold Moon", dateEn:"Dec 24 • Peak fullness" },
    { ts: Date.UTC(2027, 0, 3, 21, 0), nameFa:"بارش شهابی ربعی", dateFa:"۱۳ و ۱۴ دی", nameEn:"Quadrantids Meteor Shower", dateEn:"Jan 3–4" }
  ];
  document.getElementById("astro-events").innerHTML = evDefs.map((ev) => {
    const diffDays = Math.ceil((ev.ts - nowMs) / 86400000);
    const isPast = diffDays < 0;
    const isSoon = diffDays >= 0 && diffDays <= 3;
    const badge = isPast
      ? (en ? "Passed" : "برگزار شد")
      : diffDays === 0
        ? (en ? "Today" : "امروز")
        : (en ? "In " + diffDays + "d" : diffDays + " روز دیگر");
    return '<div class="ev-row' + (isPast ? " is-past" : "") + '">' +
      '<span class="ev-ico"><svg class="inline-ico" viewBox="0 0 24 24"><path d="M12 3l1.8 4.8L19 9.5l-5.2 1.7L12 16l-1.8-4.8L5 9.5l5.2-1.7L12 3z"/></svg></span>' +
      '<div class="ev-body"><div class="ev-name">' + (en ? ev.nameEn : ev.nameFa) + '</div><div class="ev-date">' + (en ? ev.dateEn : ev.dateFa) + '</div></div>' +
      '<span class="ev-badge' + (isSoon ? " is-soon" : "") + '">' + badge + '</span>' +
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
    col.innerHTML = "<b>"+escHtml(lang==="en"?c.en:c.name)+"</b><br><span class='t-ltr' style='font-size:20px;font-weight:700'>"+escHtml(fmtTempText(c.temp))+"</span><br>"+escHtml(decodeWeather(c.code,c.day,c.aqi,c.wind).label);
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

function renderCity(cityId) {
  if (!appData || !Array.isArray(appData.cities) || !appData.cities.length) return;
  if (!appData.cities.some((x) => x.id === cityId)) cityId = appData.cities[0].id;
  selectedCityId = cityId; safeStorageSet("tf_city", cityId);
  const c = appData.cities.find((x) => x.id === cityId) || appData.cities[0], en = lang === "en";
  if (Array.isArray(c.hourly) && c.hourly.length && Number.isFinite(Number(c.temp))) {
    c.hourly[0].tmp = Math.round(Number(c.temp));
  }
  document.querySelectorAll(".city-opt[data-id], .desk-city-tile[data-id]").forEach((el) => el.classList.toggle("active", el.dataset.id === c.id));
  const info = decodeWeather(c.code, c.day, c.aqi, c.wind), activeScene = previewScene || info.scene;
  lastThemeCls = "theme-" + activeScene;
  const isSnowy = activeScene === "snow" || activeScene === "sleet";
  const wasScrubbing = scrubOverlay && scrubOverlay.classList.contains("open");
  const isGfxLow = document.body.classList.contains("gfx-low");
  document.body.className = lastThemeCls + (displayMode==="dark"?" mode-dark":displayMode==="light"?" mode-light":"") + (["snow","hail","sleet"].includes(activeScene)||c.temp<=0?" wx-frost":"") + (isSnowy?" wx-snow":"") + (wasScrubbing?" scrubbing":"") + (isGfxLow?" gfx-low":"");
  syncTopColor(lastThemeCls);
  WeatherEngine.setSunTimes(c.sr, c.ss);
  if (!wasScrubbing) {
    WeatherEngine.setSolarHour(getCurrentTehranHourFloat());
    WeatherEngine.setScene(activeScene);
  }

  const cityTitle = en ? c.en : c.name;
  document.getElementById("city-name").textContent = cityTitle;
  document.getElementById("date-sub").textContent = en ? appData.dateEn : appData.dateFa;
  document.getElementById("upd-time").textContent = T("upd") + " " + (en ? appData.updatedAtEn : appData.updatedAtFa);
  document.getElementById("hero-icon-box").innerHTML = getWeatherSvg(previewScene || info.iconType, "hero-mini-svg");
  document.getElementById("cond-line").textContent = info.label;
  document.getElementById("temp-main").textContent = fmtTempNoDeg(c.temp);
  document.getElementById("ch-temp").textContent = fmtTempText(c.temp);
  document.getElementById("ch-icon").innerHTML = getWeatherSvg(previewScene || info.iconType, "hero-mini-svg");
  document.getElementById("ch-cond").textContent = info.label;
  document.getElementById("ch-city").textContent = "• " + cityTitle;

  const mm = document.getElementById("minmax-line"); mm.textContent = "";
  const hi = document.createElement("span"); hi.append(T("high")+" ", makeTempSpan(c.max));
  const lo = document.createElement("span"); lo.append(T("low")+" ", makeTempSpan(c.min));
  const fl = document.createElement("span"); fl.append(T("feels")+" ", makeTempSpan(c.feels));
  mm.append(hi, "•", lo, "•", fl);
  document.getElementById("wear-pill").textContent = getClothingTip(c, activeScene);

  document.getElementById("brief-txt").textContent = en
    ? ("Currently "+info.label.toLowerCase()+" in "+c.en+", humidity "+safeNum(c.hum,0)+"%, wind "+safeNum(c.wind,0)+" km/h (gusts "+safeNum(c.gust,0)+").")
    : ("هوای "+c.name+" اکنون "+info.label+" با رطوبت "+safeNum(c.hum,0)+"٪ و باد "+safeNum(c.wind,0)+" کیلومتر/ساعت (تندباد "+safeNum(c.gust,0)+") است.");
  const srcStation = c.metarLive
    ? ("METAR " + c.icao + " (" + (en ? c.stationEn : c.stationFa) + ")")
    : (en ? c.stationEn : c.stationFa);
  document.getElementById("sources-row").innerHTML =
    '<span class="src-chip"><span class="src-dot"></span>'+escHtml(srcStation)+' • <span class="t-ltr">'+escHtml(fmtTempText(c.temp))+'</span></span>' +
    '<span class="src-chip">'+(en?"Open-Meteo (Hourly forecast)":"Open-Meteo (پیش‌بینی ساعتی)")+'</span>';

  const hoursArr = Array.isArray(c.hourly) ? c.hourly : [];
  const daysArr = Array.isArray(c.daily) ? c.daily : [];

  const rnCard = document.getElementById("rain-now-card"), isRaining = ["drizzle","rain","heavy-rain","storm","hail","sleet"].includes(activeScene) || safeNum(c.precip,0) > 0 || safeNum(hoursArr[0]?.p,0) >= 50;
  rnCard.classList.toggle("show", isRaining && hoursArr.length > 0);
  if (isRaining && hoursArr.length > 0) {
    const h6 = hoursArr.slice(0, 6);
    document.getElementById("rn-dots").innerHTML = h6.map((h) => {
      const cnt = safeNum(h.mm,0) >= 3 || safeNum(h.p,0) >= 80 ? 3 : safeNum(h.mm,0) >= 0.8 || safeNum(h.p,0) >= 50 ? 2 : 1;
      return '<div class="rn-col">' + Array.from({length:cnt}).map(() => '<span class="rn-dot"></span>').join("") + '</div>';
    }).join("");
    document.getElementById("rn-times").innerHTML = h6.map((h, i) => '<span>'+escHtml(i===0?T("now"):h.t)+'</span>').join("");
  }

  const hRow = document.getElementById("hourly-row");
  const hFrag = document.createDocumentFragment();
  hoursArr.forEach((h, idx) => {
    const hIsDay = isHourDaytime(h, c);
    const pVal = safeNum(h.p, 0);
    const item = document.createElement("div"); item.className = "h-card";
    item.innerHTML = '<div class="h-time">'+escHtml(idx===0?T("now"):h.t)+'</div>' + getWeatherSvg(decodeWeather(h.c,hIsDay,40,h.w).iconType,"h-svg") + '<div class="h-pop">'+(pVal>=15?pVal+"%":"")+'</div><div class="h-temp t-ltr">'+escHtml(fmtTempText(h.tmp))+'</div>';
    item.onclick = () => openHourDetail(h);
    hFrag.appendChild(item);
  });
  hRow.textContent = "";
  hRow.appendChild(hFrag);
  safeRun(() => render24hChart(hoursArr));

  const dList = document.getElementById("daily-list");
  const dFrag = document.createDocumentFragment();
  if (daysArr.length) {
    const weekMin = Math.min(...daysArr.map((d) => safeNum(d.min, 0))), weekMax = Math.max(...daysArr.map((d) => safeNum(d.max, 0))), span = Math.max(1, weekMax - weekMin);
    daysArr.forEach((d, dIdx) => {
      const dMin = safeNum(d.min, 0), dMax = safeNum(d.max, 0), dP = safeNum(d.p, 0);
      const leftPct = Math.round(((dMin - weekMin) / span) * 100), widthPct = Math.max(18, Math.round(((dMax - dMin) / span) * 100));
      const row = document.createElement("div"); row.className = "d-row";
      row.innerHTML = '<div>'+escHtml(en?d.dayEn:d.dayFa)+'</div><div class="d-mid">'+getWeatherSvg(decodeWeather(d.c,1,40,0).iconType,"d-svg")+'<span class="d-pop">'+(dP>=15?dP+"%":"")+'</span></div><div class="d-temps"><span class="t-ltr" style="opacity:0.75">'+escHtml(fmtTempText(dMin))+'</span><div class="bar-wrap"><div class="bar-fill" style="margin-left:'+leftPct+'%;width:'+Math.min(100-leftPct,widthPct)+'%"></div></div><span class="t-ltr">'+escHtml(fmtTempText(dMax))+'</span></div>';
      row.onclick = () => openDayDetail(dIdx);
      dFrag.appendChild(row);
    });
  }
  dList.textContent = "";
  dList.appendChild(dFrag);

  document.getElementById("fars-cities-city-lbl").textContent = cityTitle;
  document.getElementById("rs-dir-val").textContent = windDirLabel(safeNum(c.wdir, 0));
  document.getElementById("rs-spd-val").textContent = safeNum(c.wind, 0) + " " + T("kmh");
  document.getElementById("rs-gst-val").textContent = safeNum(c.gust, 0) + " " + T("kmh");
  syncCityModeTabs();
  safeRun(() => renderFarsCitiesCard());
  if (wasScrubbing) safeRun(() => showScrubFloat(scrubFloat, true));

  const aqiVal = safeNum(c.aqi, 45);
  const aq = aqiMeta(aqiVal);
  document.getElementById("c-aqi").textContent = String(aqiVal); document.getElementById("c-aqi").style.color = aq.color;
  document.getElementById("c-aqi-lbl").textContent = aq.label; document.getElementById("eu-aqi-lbl").textContent = "EU AQI: " + (c.euAqi ?? "--");
  document.getElementById("poll-list").innerHTML = [["PM2.5",safeNum(c.pm25,0)+" µg/m³"],["PM10",safeNum(c.pm10,0)+" µg/m³"],["O₃",safeNum(c.o3,0)+" µg/m³"],["NO₂",safeNum(c.no2,0)+" µg/m³"],["SO₂",safeNum(c.so2,0)+" µg/m³"],["CO",safeNum(c.co,0)+" µg/m³"]].map(([k,v]) => '<div class="poll-row"><span class="poll-k">'+escHtml(k)+'</span><span class="poll-v">'+escHtml(v)+'</span></div>').join("");
  document.getElementById("aqi-strip").innerHTML = Array.from({length:8}).map((_,i) => '<div class="aqi-bar-seg" style="background:'+aqiMeta(Math.max(15, aqiVal + (i-3)*4)).color+'"></div>').join("");
  safeRun(() => renderMini30dChart(c));

  const humVal = safeNum(c.hum, 0), popVal = safeNum(c.pop, 0), stormVal = safeNum(c.stormRisk, 0), pressVal = safeNum(c.press, 1015), cloudVal = safeNum(c.cloud, 0);
  document.getElementById("d-hum").textContent = humVal + "%"; document.getElementById("hum-wave").style.height = Math.max(15, Math.min(90, humVal)) + "%";
  const dewEl = document.getElementById("d-dew"); dewEl.textContent = ""; dewEl.append(T("dew")+" ", makeTempSpan(c.dew));
  const vsU = safeNum(c.vsUsual, 0);
  document.getElementById("d-usual").textContent = vsU > 1 ? (en?"Warmer":"گرم‌تر") : vsU < -1 ? (en?"Cooler":"خنک‌تر") : (en?"Normal":"معمول");
  document.getElementById("d-usual-sub").textContent = (vsU > 0 ? "+" : "") + vsU + "° " + (en?"vs week avg":"نسبت به هفته");
  document.getElementById("d-pop").textContent = popVal + "%"; document.getElementById("pop-bar").style.width = Math.max(0, Math.min(100, popVal)) + "%";
  document.getElementById("d-precip").textContent = safeNum(c.precip, 0) + " mm";
  document.getElementById("d-storm").textContent = stormVal + "%"; document.getElementById("storm-bar").style.width = Math.max(0, Math.min(100, stormVal)) + "%";
  document.getElementById("d-storm-sub").textContent = stormVal >= 50 ? (en?"High risk":"ریسک بالا") : stormVal >= 25 ? (en?"Moderate":"متوسط") : (en?"Low":"کم / پایدار");
  document.getElementById("d-press").textContent = String(pressVal); document.getElementById("press-bar").style.width = Math.max(10, Math.min(100, Math.round(((pressVal - 980) / 60) * 100))) + "%";
  document.getElementById("d-cloud").textContent = cloudVal + "%"; document.getElementById("cloud-bar").style.width = Math.max(0, Math.min(100, cloudVal)) + "%";
  document.getElementById("d-wind").textContent = String(safeNum(c.wind, 0)); startWindCompass(safeNum(c.wdir, 0)); document.getElementById("d-wdir").textContent = T("kmh") + " | " + windDirLabel(safeNum(c.wdir, 0));
  document.getElementById("d-aqi").textContent = String(aqiVal); document.getElementById("d-aqi-dot").style.background = aq.color; document.getElementById("d-aqi-sub").textContent = aq.label;
  const dlSec = safeNum(c.daylightSec, 36600), snSec = safeNum(c.sunshineSec, 24000);
  const dlH = Math.floor(dlSec/3600), dlM = Math.round((dlSec%3600)/60), snH = Math.floor(snSec/3600);
  document.getElementById("d-daylight").textContent = en ? (dlH+"h "+dlM+"m") : (dlH+"س "+dlM+"د");
  document.getElementById("d-sunshine").textContent = T("sunshine") + ": " + snH + (en?"h":" ساعت");

  safeRun(() => renderActivities(c, activeScene));
  safeRun(() => renderAstro(c));
  safeRun(() => renderCompare());
}

function buildCityMenu() {
  if (!appData || !Array.isArray(appData.cities)) return;
  const grid = document.getElementById("city-grid"), sel = document.getElementById("cmp-select");
  const btnFrag = document.createDocumentFragment(), optFrag = document.createDocumentFragment();
  appData.cities.forEach((c) => {
    const lbl = lang === "en" ? c.en : c.name;
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "city-opt" + (c.id === selectedCityId ? " active" : ""); btn.dataset.id = c.id; btn.textContent = lbl;
    btn.onclick = () => { triggerHaptic("select"); renderCity(c.id); setModalOpen(citySheet, false); }; btnFrag.appendChild(btn);
    const opt = document.createElement("option"); opt.value = c.id; opt.textContent = lbl; if (c.id === compareCityId) opt.selected = true; optFrag.appendChild(opt);
  });
  grid.textContent = ""; grid.appendChild(btnFrag);
  sel.textContent = ""; sel.appendChild(optFrag);
}

document.getElementById("quick-report-btn").addEventListener("click", async () => {
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0], info = decodeWeather(c.code, c.day, c.aqi, c.wind);
  const text = lang === "en" ? (c.en+" ("+appData.updatedAtEn+")\\n"+fmtTempPlain(c.temp)+" | "+info.label+"\\n@TatiliFars") : ("هوای "+c.name+" ("+appData.updatedAtFa+")\\nدما: "+fmtTempPlain(c.temp)+" | "+info.label+"\\nکمینه "+fmtTempPlain(c.min)+" / بیشینه "+fmtTempPlain(c.max)+"\\n@TatiliFars");
  try { await navigator.clipboard.writeText(text); triggerHaptic("light"); document.getElementById("report-btn-txt").textContent = T("copied"); setTimeout(() => { document.getElementById("report-btn-txt").textContent = T("copyReport"); }, 1600); } catch {}
});

const pModal = document.getElementById("privacy-modal"), admModal = document.getElementById("admin-modal"), admLoginView = document.getElementById("admin-login-view"), admPanelView = document.getElementById("admin-panel-view"), admPassInput = document.getElementById("admin-pass-input"), admLoginErr = document.getElementById("admin-login-err"), admActionMsg = document.getElementById("admin-action-msg");
function closePrivacy() { setModalOpen(pModal, false); safeStorageSet("tf_privacy_v2", "1"); }
document.getElementById("privacy-btn").addEventListener("click", () => { setModalOpen(menuSheet, false); setModalOpen(pModal, true); });
document.getElementById("privacy-close").addEventListener("click", closePrivacy);
pModal.addEventListener("click", (e) => { if (e.target === pModal) closePrivacy(); });
if (!safeStorageGet("tf_privacy_v2", "")) setTimeout(() => setModalOpen(pModal, true), 450);

function buildQualityButtons() {
  const g = document.getElementById("quality-grid"), info = WeatherEngine.getInfo(), frag = document.createDocumentFragment();
  QUALITY_OPTIONS.forEach((q) => { const b = document.createElement("button"); b.type="button"; b.className="fx-test-btn"+(info.pref===q.key?" active":""); b.textContent=q.label; b.onclick=()=>{ triggerHaptic("select"); WeatherEngine.setQuality(q.key); buildQualityButtons(); if(lastAdminStatus) renderAdminStats(lastAdminStatus); }; frag.appendChild(b); });
  g.textContent = ""; g.appendChild(frag);
}
function buildFxTestButtons() {
  const g = document.getElementById("fx-test-grid"), frag = document.createDocumentFragment();
  FX_PRESETS.forEach((p) => { const b = document.createElement("button"); b.type="button"; b.className="fx-test-btn"+((p.key==="real"&&!previewScene)||previewScene===p.key?" active":""); b.textContent=p.label; b.onclick=()=>{ previewScene=p.key==="real"?null:p.key; document.getElementById("preview-bar").classList.toggle("show", Boolean(previewScene)); document.getElementById("preview-label").textContent="پیش‌نمایش: "+p.label; renderCity(selectedCityId); buildFxTestButtons(); setModalOpen(admModal, false); }; frag.appendChild(b); });
  g.textContent = ""; g.appendChild(frag);
}
document.getElementById("preview-exit").addEventListener("click", () => { previewScene = null; document.getElementById("preview-bar").classList.remove("show"); renderCity(selectedCityId); buildFxTestButtons(); });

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
  try { const r = await fetch("/api/admin/refresh", { method:"POST", headers:{"X-Admin-Token":adminToken} }); const j = await r.json(); if (j.ok && j.data && isClientDataValid(j.data)) { appData=normalizeWeatherData(j.data); safeStorageSet("tf_cache_v22",JSON.stringify(appData)); buildCityMenu(); renderCity(selectedCityId); renderAdminStats(j.status); admActionMsg.textContent="به‌روزرسانی شد."; } else admActionMsg.textContent=j.error||"خطا."; } catch { admActionMsg.textContent="خطا."; }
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
    safeStorageSet("tf_cache_v22", JSON.stringify(appData));
    safeRun(() => buildCityMenu());
    safeRun(() => renderCity(selectedCityId));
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
        safeStorageSet("tf_cache_v22", JSON.stringify(appData));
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
            return jsonResponse({ ...wRes.data, stale: wRes.stale, notice }, 200, { "Cache-Control": "private, max-age=300, stale-while-revalidate=600" });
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
          headers: securityHeaders({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-cache" }),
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
