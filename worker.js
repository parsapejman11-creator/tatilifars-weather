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

const CACHE_TTL_MS = 10 * 60 * 1000;
const HISTORY_TTL_MS = 6 * 60 * 60 * 1000;
const EDGE_CACHE_KEY = "https://cache.tatilifars.internal/weather-v14";
const KV_DATA_KEY = "miniapp_data_v14";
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

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function bufToHex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(str || "")));
  return bufToHex(buf);
}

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
  const exp = Number(parts[0]);
  const sig = parts[1];
  if (!exp || Date.now() > exp) return false;
  const expected = bufToHex(await hmacSha256Raw(secret, `${scope}:${fp}:${exp}`)).slice(0, 32);
  return timingSafeEqual(sig, expected);
}

async function verifyTelegramInitData(initData, botToken) {
  if (!initData || !botToken) return { valid: false, userId: null };
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    const authDate = Number(params.get("auth_date") || "0");
    if (!hash || !authDate) return { valid: false, userId: null };
    if (Math.abs(Math.floor(Date.now() / 1000) - authDate) > 7200) return { valid: false, userId: null };

    let userId = null;
    try {
      const userObj = JSON.parse(params.get("user") || "{}");
      if (userObj && userObj.id) userId = String(userObj.id);
    } catch {}

    params.delete("hash");
    const dataCheckString = [...params.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join("\n");

    const secretKey = await hmacSha256Raw("WebAppData", botToken);
    const computedHash = bufToHex(await hmacSha256Raw(secretKey, dataCheckString));
    return { valid: timingSafeEqual(computedHash, hash), userId };
  } catch {
    return { valid: false, userId: null };
  }
}

function checkRateLimit(key, maxPerMin = 45) {
  const now = Date.now();
  if (memRateMap.size > 600) memRateMap.clear();
  const rec = memRateMap.get(key) || { count: 0, ts: now };
  if (now - rec.ts > 60000) {
    rec.count = 1;
    rec.ts = now;
  } else {
    rec.count += 1;
  }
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
        const parsed = JSON.parse(raw);
        memUsersStats = {
          tg: parsed.tg && typeof parsed.tg === "object" ? parsed.tg : {},
          bale: parsed.bale && typeof parsed.bale === "object" ? parsed.bale : {},
          webVisits: Number(parsed.webVisits || 0),
        };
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
      const bucket = stats[platform];
      const prev = bucket[uid] || 0;
      if (!prev || now - prev > 3600) {
        if (Object.keys(bucket).length < 5000 || bucket[uid]) {
          bucket[uid] = now;
          changed = true;
        }
      }
    }
  } else if (platform === "web") {
    stats.webVisits = (stats.webVisits || 0) + 1;
    changed = true;
  }

  if (changed && env.BOT_KV) {
    try {
      await env.BOT_KV.put(KV_USERS_KEY, JSON.stringify(stats));
    } catch {}
  }
  return stats;
}

function summarizeUsersStats(stats) {
  const tgIds = Object.keys(stats?.tg || {}).sort((a, b) => (stats.tg[b] || 0) - (stats.tg[a] || 0));
  const baleIds = Object.keys(stats?.bale || {}).sort((a, b) => (stats.bale[b] || 0) - (stats.bale[a] || 0));
  return {
    tgCount: tgIds.length,
    baleCount: baleIds.length,
    totalUsers: tgIds.length + baleIds.length,
    webVisits: Number(stats?.webVisits || 0),
    tgIds: tgIds.slice(0, 300),
    baleIds: baleIds.slice(0, 300),
  };
}

function isAdminNumericId(cfg, uid) {
  if (!cfg.ADMIN_IDS.length || !uid) return false;
  return cfg.ADMIN_IDS.includes(String(uid).trim());
}

async function getAdminLockState(env, ip) {
  const key = `adm_bf:${(await sha256Hex(ip)).slice(0, 24)}`;
  const now = Date.now();
  if (env.BOT_KV) {
    try {
      const raw = await env.BOT_KV.get(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.lockUntil && parsed.lockUntil > now) {
          return { locked: true, retrySec: Math.ceil((parsed.lockUntil - now) / 1000), key, fails: parsed.fails || 0 };
        }
        return { locked: false, retrySec: 0, key, fails: parsed.fails || 0 };
      }
      return { locked: false, retrySec: 0, key, fails: 0 };
    } catch {}
  }
  const rec = memBruteMap.get(key);
  if (rec && rec.lockUntil > now) {
    return { locked: true, retrySec: Math.ceil((rec.lockUntil - now) / 1000), key, fails: rec.fails };
  }
  return { locked: false, retrySec: 0, key, fails: rec ? rec.fails : 0 };
}

async function recordAdminFail(env, state) {
  const fails = (state.fails || 0) + 1;
  const lockUntil = fails >= ADMIN_MAX_FAILS ? Date.now() + ADMIN_LOCK_MS : 0;
  const rec = { fails, lockUntil };
  if (memBruteMap.size > 300) memBruteMap.clear();
  memBruteMap.set(state.key, rec);
  if (env.BOT_KV) {
    try {
      await env.BOT_KV.put(state.key, JSON.stringify(rec), { expirationTtl: 900 });
    } catch {}
  }
  return rec;
}

async function clearAdminFails(env, key) {
  memBruteMap.delete(key);
  if (env.BOT_KV) {
    try {
      await env.BOT_KV.delete(key);
    } catch {}
  }
}

function securityHeaders(extra = {}) {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=()",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Content-Security-Policy":
      "default-src 'self' https://telegram.org https://tapi.bale.ai https://fonts.googleapis.com https://fonts.gstatic.com; " +
      "script-src 'self' 'unsafe-inline' https://telegram.org https://tapi.bale.ai; " +
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
      "font-src https://fonts.gstatic.com; " +
      "img-src 'self' data:; " +
      "connect-src 'self'; " +
      "object-src 'none'; base-uri 'self'; " +
      "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org https://web.bale.ai https://*.bale.ai https://*.ble.ir;",
    ...extra,
  };
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: securityHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    }),
  });
}

function getConfig(env) {
  const botToken = String(env.BOT_TOKEN || "").trim();
  const baleToken = String(env.BALE_TOKEN || "").trim();
  const webhookSecret = String(env.WEBHOOK_SECRET || "").trim();
  const baleSecret = String(env.BALE_WEBHOOK_SECRET || webhookSecret).trim();
  const adminPass = String(env.ADMIN_PASS || "").trim();
  const adminIds = String(env.ADMIN_ID || "")
    .split(/[,\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const signingKey = webhookSecret || botToken || adminPass || "ephemeral-node-key";
  return {
    BOT_TOKEN: botToken,
    BALE_TOKEN: baleToken,
    WEBHOOK_SECRET: webhookSecret,
    BALE_SECRET: baleSecret,
    ADMIN_PASS: adminPass,
    ADMIN_IDS: adminIds,
    SIGNING_KEY: signingKey,
    ADMIN_SIGNING_KEY: adminPass ? `${adminPass}:${signingKey}` : "",
  };
}

async function tg(token, method, body) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4000),
    });
    return await res.json();
  } catch {
    return { ok: false };
  }
}

async function baleApi(token, method, body) {
  try {
    const res = await fetch(`https://tapi.bale.ai/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4000),
    });
    return await res.json();
  } catch {
    return { ok: false };
  }
}

async function getAdminNotice(env) {
  if (memNotice !== null) return memNotice;
  if (env.BOT_KV) {
    try {
      const val = await env.BOT_KV.get(KV_NOTICE_KEY);
      memNotice = val || "";
      return memNotice;
    } catch {}
  }
  memNotice = "";
  return "";
}

async function setAdminNotice(env, text) {
  const clean = String(text || "").replace(/[<>]/g, "").trim().slice(0, 180);
  memNotice = clean;
  if (env.BOT_KV) {
    try {
      if (clean) await env.BOT_KV.put(KV_NOTICE_KEY, clean);
      else await env.BOT_KV.delete(KV_NOTICE_KEY);
    } catch {}
  }
  return clean;
}

/* ==================== رصد زنده فرودگاه‌های فارس (METAR) ==================== */
async function fetchLiveMetarMap() {
  const map = {};
  try {
    const res = await fetch(
      "https://aviationweather.gov/api/data/metar?ids=OISS,OISF,OISJ,OISA,OISD,OISL,OISR&format=json",
      {
        headers: { "User-Agent": "TatiliFarsWeather/10.0" },
        signal: AbortSignal.timeout(2400),
      }
    );
    if (!res.ok) return map;
    const list = await res.json();
    if (!Array.isArray(list)) return map;
    for (const item of list) {
      const id = item.icaoId;
      const wx = String(item.wxString || "");
      const raw = String(item.rawOb || "");
      let overrideCode = null;
      if (/GR|GS/.test(wx) || /\b(GR|GS)\b/.test(raw)) overrideCode = 96;
      else if (/TS/.test(wx) || /\bTS/.test(raw)) overrideCode = 95;
      else if (/SN/.test(wx) || /\b(-|\+)?SN/.test(raw)) overrideCode = 71;
      else if (/\+RA|\+SHRA/.test(wx) || /\+(SH)?RA/.test(raw)) overrideCode = 65;
      else if (/DZ/.test(wx) || /\b(-|\+)?DZ/.test(raw)) overrideCode = 51;
      else if (/RA|SH/.test(wx) || /\b(-|\+)?(SH)?RA/.test(raw)) overrideCode = 61;
      else if (/FG|BR/.test(wx) || /\b(FG|BR)\b/.test(raw)) overrideCode = 45;
      else if (/DU|SA|HZ/.test(wx) || /\b(DU|SA|HZ)\b/.test(raw)) overrideCode = 48;
      map[id] = {
        temp: typeof item.temp === "number" ? Math.round(item.temp) : null,
        dewp: typeof item.dewp === "number" ? Math.round(item.dewp) : null,
        wspd: typeof item.wspd === "number" ? Math.round(item.wspd * 1.852) : null,
        altim: typeof item.altim === "number" ? Math.round(item.altim) : null,
        raw,
        overrideCode,
      };
    }
  } catch {}
  return map;
}

/* ==================== دریافت دیتای واقعی ۳۰ روز گذشته (Open-Meteo Archive) ==================== */
async function getCity30DayHistory(env, ctx, cityId) {
  const city = CITIES.find((c) => c.id === cityId) || CITIES[0];
  const cachedMem = memHistoryMap.get(city.id);
  if (cachedMem && Date.now() - cachedMem.ts < HISTORY_TTL_MS) {
    return cachedMem.data;
  }

  const kvKey = `hist30_v1_${city.id}`;
  if (env.BOT_KV) {
    try {
      const raw = await env.BOT_KV.get(kvKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Date.now() - parsed.ts < HISTORY_TTL_MS) {
          memHistoryMap.set(city.id, parsed);
          return parsed.data;
        }
      }
    } catch {}
  }

  const endDate = new Date(Date.now() - 86400000);
  const startDate = new Date(endDate.getTime() - 29 * 86400000);
  const fmtIso = (d) => d.toISOString().slice(0, 10);

  const res = await fetch(
    `https://archive-api.open-meteo.com/v1/archive?latitude=${city.lat}&longitude=${city.lon}&start_date=${fmtIso(startDate)}&end_date=${fmtIso(endDate)}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=Asia%2FTehran`,
    { signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) throw new Error("Archive fetch failed");
  const json = await res.json();
  const d = json.daily || {};
  const times = d.time || [];
  const highs = d.temperature_2m_max || [];
  const lows = d.temperature_2m_min || [];
  const rains = d.precipitation_sum || [];

  const validHighs = highs.filter((v) => typeof v === "number");
  const usualHigh = validHighs.length ? Math.round(validHighs.reduce((a, b) => a + b, 0) / validHighs.length) : 15;

  const days = [];
  let totalRain = 0;
  let warmest = { temp: -999, labelFa: "-", labelEn: "-" };
  let coolest = { temp: 999, labelFa: "-", labelEn: "-" };

  for (let i = 0; i < times.length; i++) {
    const dt = new Date(`${times[i]}T12:00:00Z`);
    const hi = Math.round(highs[i] ?? usualHigh);
    const lo = Math.round(lows[i] ?? hi - 8);
    const pr = Number((rains[i] ?? 0).toFixed(1));
    totalRain += pr;

    const labelFa = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "short", timeZone: "Asia/Tehran" }).format(dt);
    const fullFa = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Tehran" }).format(dt);
    const labelEn = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: "Asia/Tehran" }).format(dt);
    const fullEn = new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Tehran" }).format(dt);
    const shortNum = times[i].slice(8, 10);

    if (hi > warmest.temp) warmest = { temp: hi, labelFa, labelEn };
    if (lo < coolest.temp) coolest = { temp: lo, labelFa, labelEn };

    days.push({
      iso: times[i],
      shortNum,
      labelFa,
      fullFa,
      labelEn,
      fullEn,
      hi,
      lo,
      usual: usualHigh,
      anom: Number((hi - usualHigh).toFixed(1)),
      pr,
    });
  }

  const avgAnom = days.length
    ? Number((days.slice(-7).reduce((acc, x) => acc + x.anom, 0) / Math.min(7, days.length)).toFixed(1))
    : 0;

  const payload = {
    cityId: city.id,
    cityFa: city.name,
    cityEn: city.en,
    usualHigh,
    avgAnom,
    totalRain: Number(totalRain.toFixed(1)),
    warmest,
    coolest,
    days,
  };

  const rec = { ts: Date.now(), data: payload };
  memHistoryMap.set(city.id, rec);
  if (env.BOT_KV) {
    const task = env.BOT_KV.put(kvKey, JSON.stringify(rec), { expirationTtl: 21600 }).catch(() => {});
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(task);
  }
  return payload;
}

async function fetchFreshWeatherPayload() {
  const lats = CITIES.map((c) => c.lat).join(",");
  const lons = CITIES.map((c) => c.lon).join(",");

  const [wRes, aRes, metarMap] = await Promise.all([
    fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m&hourly=temperature_2m,weather_code,precipitation_probability,precipitation,wind_speed_10m,dew_point_2m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,sunrise,sunset,daylight_duration,sunshine_duration&timezone=Asia%2FTehran&forecast_days=7`,
      { signal: AbortSignal.timeout(5500) }
    ),
    fetch(
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lats}&longitude=${lons}&current=us_aqi,european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide&timezone=Asia%2FTehran`,
      { signal: AbortSignal.timeout(4800) }
    ),
    fetchLiveMetarMap(),
  ]);

  const wRaw = await wRes.json();
  const aRaw = await aRes.json();
  const wList = Array.isArray(wRaw) ? wRaw : [wRaw];
  const aList = Array.isArray(aRaw) ? aRaw : [aRaw];

  const nowHourIso = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  })
    .format(new Date())
    .replace(" ", "T")
    .slice(0, 13);

  const citiesData = CITIES.map((c, idx) => {
    const w = wList[idx] || {};
    const a = aList[idx] || {};
    const cur = w.current || {};
    const aCur = a.current || {};
    const daily = w.daily || {};
    const hourly = w.hourly || {};
    const metar = metarMap[c.icao] || {};

    let startIdx = 0;
    if (Array.isArray(hourly.time)) {
      const found = hourly.time.findIndex((t) => t.startsWith(nowHourIso));
      if (found >= 0) startIdx = found;
    }

    const nextHours = [];
    for (let i = startIdx; i < Math.min(startIdx + 24, (hourly.time || []).length); i++) {
      let hCode = hourly.weather_code?.[i] ?? 0;
      const hPrecip = Number((hourly.precipitation?.[i] ?? 0).toFixed(1));
      const hPop = hourly.precipitation_probability?.[i] ?? 0;
      if (hCode <= 3 && (hPrecip > 0.05 || hPop >= 75)) hCode = 61;
      nextHours.push({
        t: (hourly.time[i] || "").slice(11, 16),
        tmp: Math.round(hourly.temperature_2m?.[i] ?? 0),
        c: hCode,
        p: hPop,
        mm: hPrecip,
        w: Math.round(hourly.wind_speed_10m?.[i] ?? 0),
        d: hourly.is_day?.[i] ?? 1,
      });
    }

    let liveCode = cur.weather_code ?? 0;
    const curRain = (cur.rain ?? 0) + (cur.showers ?? 0) + (cur.precipitation ?? 0);
    const curSnow = cur.snowfall ?? 0;
    const nowPop = nextHours[0]?.p ?? 0;
    const nowHourlyPrecip = hourly.precipitation?.[startIdx] ?? 0;

    if (metar.overrideCode !== null && metar.overrideCode !== undefined) {
      liveCode = metar.overrideCode;
    } else if (curSnow > 0 && curRain > 0) {
      liveCode = 66;
    } else if (curSnow > 0) {
      liveCode = 71;
    } else if (curRain >= 5) {
      liveCode = 65;
    } else if (curRain > 0 || nowHourlyPrecip > 0.05) {
      liveCode = curRain >= 1.5 ? 63 : 51;
    } else if (liveCode <= 3 && nowPop >= 70) {
      liveCode = 51;
    }

    if (nextHours[0]) nextHours[0].c = liveCode;

    const nextDays = [];
    for (let d = 0; d < Math.min(7, (daily.time || []).length); d++) {
      const dateObj = new Date(`${daily.time[d]}T12:00:00Z`);
      const dayFa = d === 0 ? "امروز" : d === 1 ? "فردا"
        : new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", timeZone: "Asia/Tehran" }).format(dateObj);
      const dayEn = d === 0 ? "Today" : d === 1 ? "Tomorrow"
        : new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Asia/Tehran" }).format(dateObj);
      nextDays.push({
        dayFa,
        dayEn,
        c: daily.weather_code?.[d] ?? 0,
        min: Math.round(daily.temperature_2m_min?.[d] ?? 0),
        max: Math.round(daily.temperature_2m_max?.[d] ?? 0),
        p: daily.precipitation_probability_max?.[d] ?? 0,
        mm: Number((daily.precipitation_sum?.[d] ?? 0).toFixed(1)),
      });
    }

    const isAirportCity = ["shiraz", "fasa", "jahrom", "abadeh", "darab", "lar", "lamerd"].includes(c.id);
    const hasMetarTemp = isAirportCity && typeof metar.temp === "number";
    const finalTemp = hasMetarTemp ? metar.temp : Math.round(cur.temperature_2m ?? 0);
    const modelTemp = Math.round(cur.temperature_2m ?? finalTemp);
    const dewPoint = typeof metar.dewp === "number" && isAirportCity
      ? metar.dewp
      : Math.round(hourly.dew_point_2m?.[startIdx] ?? (finalTemp - (100 - (cur.relative_humidity_2m ?? 40)) / 5));

    return {
      id: c.id,
      name: c.name,
      en: c.en,
      icao: c.icao,
      stationFa: c.stationFa,
      stationEn: c.stationEn,
      metarLive: hasMetarTemp,
      metarTemp: hasMetarTemp ? metar.temp : null,
      modelTemp,
      temp: finalTemp,
      feels: Math.round(cur.apparent_temperature ?? finalTemp),
      hum: Math.round(cur.relative_humidity_2m ?? 0),
      dew: dewPoint,
      press: Math.round((isAirportCity && metar.altim) ? metar.altim : (cur.pressure_msl ?? 1015)),
      cloud: Math.round(cur.cloud_cover ?? 0),
      precip: Number((cur.precipitation ?? nowHourlyPrecip ?? 0).toFixed(1)),
      pop: Math.max(nowPop, daily.precipitation_probability_max?.[0] ?? 0),
      wind: Math.round((isAirportCity && typeof metar.wspd === "number") ? metar.wspd : (cur.wind_speed_10m ?? 0)),
      gust: Math.round(cur.wind_gusts_10m ?? cur.wind_speed_10m ?? 0),
      wdir: Math.round(cur.wind_direction_10m ?? 0),
      sr: (daily.sunrise?.[0] || "").slice(11, 16) || "06:45",
      ss: (daily.sunset?.[0] || "").slice(11, 16) || "17:05",
      daylightSec: Math.round(daily.daylight_duration?.[0] ?? 36600),
      sunshineSec: Math.round(daily.sunshine_duration?.[0] ?? 24000),
      day: cur.is_day ?? 1,
      code: liveCode,
      min: Math.round(daily.temperature_2m_min?.[0] ?? 0),
      max: Math.round(daily.temperature_2m_max?.[0] ?? 0),
      aqi: Math.round(aCur.us_aqi ?? 45),
      euAqi: Math.round(aCur.european_aqi ?? 35),
      pm25: Number((aCur.pm2_5 ?? 12).toFixed(1)),
      pm10: Number((aCur.pm10 ?? 18).toFixed(1)),
      o3: Math.round(aCur.ozone ?? 42),
      no2: Math.round(aCur.nitrogen_dioxide ?? 14),
      so2: Number((aCur.sulphur_dioxide ?? 2.1).toFixed(1)),
      co: Math.round(aCur.carbon_monoxide ?? 210),
      hourly: nextHours,
      daily: nextDays,
    };
  });

  return {
    ts: Date.now(),
    updatedAtFa: new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" }).format(new Date()),
    updatedAtEn: new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" }).format(new Date()),
    dateFa: new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Tehran" }).format(new Date()),
    dateEn: new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Tehran" }).format(new Date()),
    cities: citiesData,
  };
}

async function getWeatherAndAqiPayload(env, ctx, forceRefresh = false) {
  let staleCache = memWeatherCache?.data || null;

  if (!forceRefresh && memWeatherCache && Date.now() - memWeatherCache.ts < CACHE_TTL_MS) {
    return { data: memWeatherCache.data, source: "RAM", stale: false };
  }

  if (!forceRefresh) {
    try {
      const edgeRes = await caches.default.match(EDGE_CACHE_KEY);
      if (edgeRes) {
        const parsed = await edgeRes.json();
        if (parsed?.data) {
          staleCache = parsed.data;
          if (Date.now() - parsed.ts < CACHE_TTL_MS) {
            memWeatherCache = parsed;
            return { data: parsed.data, source: "Edge", stale: false };
          }
        }
      }
    } catch {}

    if (env.BOT_KV) {
      try {
        const cached = await env.BOT_KV.get(KV_DATA_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed?.data) {
            staleCache = parsed.data;
            if (Date.now() - parsed.ts < CACHE_TTL_MS) {
              memWeatherCache = parsed;
              return { data: parsed.data, source: "KV", stale: false };
            }
          }
        }
      } catch {}
    }
  }

  try {
    if (!inFlightWeather || forceRefresh) {
      inFlightWeather = fetchFreshWeatherPayload().finally(() => {
        inFlightWeather = null;
      });
    }
    const payload = await inFlightWeather;
    const record = { ts: Date.now(), data: payload };
    memWeatherCache = record;

    const persistTask = (async () => {
      try {
        await caches.default.put(
          EDGE_CACHE_KEY,
          new Response(JSON.stringify(record), {
            headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=600" },
          })
        );
      } catch {}
      if (env.BOT_KV) {
        try { await env.BOT_KV.put(KV_DATA_KEY, JSON.stringify(record), { expirationTtl: 86400 }); } catch {}
      }
    })();

    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(persistTask);
    else await persistTask;

    return { data: payload, source: "Live", stale: false };
  } catch (err) {
    if (staleCache) return { data: staleCache, source: "Stale", stale: true };
    throw err;
  }
}

function renderMiniAppHtml(pageToken, initialData, initialNotice, isBaleClient, isStale) {
  const sdkScript = isBaleClient
    ? `<script async src="https://tapi.bale.ai/js/bale-web-app.js" onload="initHostApp()"></script>`
    : `<script async src="https://telegram.org/js/telegram-web-app.js" onload="initHostApp()"></script>
<script async src="https://tapi.bale.ai/js/bale-web-app.js" onload="initHostApp()"></script>`;

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"/>
<meta name="theme-color" id="meta-theme" content="#0d1726"/>
<title>هواشناسی زنده فارس | TatiliFars</title>
${sdkScript}
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@100;200;300;400;500;600;700;800&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<style>
:root{
  --bg1:#0d3d85;--bg2:#1e60b8;--bg3:#4f94db;
  --card:rgba(12,24,46,0.38);
  --card-border:rgba(255,255,255,0.16);
  --tile-bg:rgba(255,255,255,0.10);
  --fg:#ffffff;--muted:rgba(255,255,255,0.78);
  --accent:#93c5fd;--accent-fg:#0b1320;
  --pill-bg:rgba(15,23,42,0.88);--pill-fg:#e2e8f0;
  --pill-active-bg:#93c5fd;--pill-active-fg:#0b1320;
  --menu-bg:rgba(15,23,42,0.86);--menu-fg:#f8fafc;
  --divider:rgba(255,255,255,0.11);
  --ease-out:cubic-bezier(0.22,1,0.36,1);
  --ease-spring:cubic-bezier(0.34,1.32,0.64,1);
}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
html{scroll-behavior:smooth}
body{
  font-family:'Vazirmatn',system-ui,-apple-system,Tahoma,sans-serif;
  color:var(--fg);min-height:100vh;overflow-x:hidden;position:relative;
  background:linear-gradient(175deg,var(--bg1) 0%,var(--bg2) 52%,var(--bg3) 100%);
  transition:background .7s var(--ease-out),color .3s ease;
}

body.theme-clear-day{--bg1:#0d3d85;--bg2:#1e60b8;--bg3:#4f94db}
body.theme-clear-night{--bg1:#050a14;--bg2:#0c172b;--bg3:#162642}
body.theme-partly-day{--bg1:#1a467a;--bg2:#346aa3;--bg3:#6b95c2}
body.theme-partly-night{--bg1:#081020;--bg2:#132342;--bg3:#233a63}
body.theme-cloudy{--bg1:#243140;--bg2:#3b4d63;--bg3:#5a6e85}
body.theme-cloudy-night{--bg1:#0c1320;--bg2:#182336;--bg3:#283750}
body.theme-drizzle{--bg1:#152738;--bg2:#274057;--bg3:#3e5c75}
body.theme-rain{--bg1:#0b1420;--bg2:#142233;--bg3:#1f3247}
body.theme-heavy-rain{--bg1:#08101a;--bg2:#111f30;--bg3:#1c3047}
body.theme-hail{--bg1:#121e2b;--bg2:#203447;--bg3:#355169}
body.theme-storm{--bg1:#060911;--bg2:#111826;--bg3:#1d2638}
body.theme-snow{--bg1:#263d54;--bg2:#436382;--bg3:#7394b3}
body.theme-sleet{--bg1:#1b2c3d;--bg2:#2f475e;--bg3:#4c6882}
body.theme-fog{--bg1:#2c3640;--bg2:#465463;--bg3:#697887}
body.theme-dust{--bg1:#4d3720;--bg2:#755734;--bg3:#a38056}
body.theme-windstorm{--bg1:#1b2530;--bg2:#2d3c4a;--bg3:#495d6e}

body.mode-dark{
  --bg1:#090f18;--bg2:#0e1624;--bg3:#151f30;
  --card:rgba(24,33,48,0.88);--card-border:rgba(255,255,255,0.08);
  --tile-bg:rgba(148,163,184,0.14);--fg:#f1f5f9;--muted:#94a3b8;
  --accent:#93c5fd;--accent-fg:#0b1320;
  --pill-bg:#93c5fd;--pill-fg:#0f172a;--pill-active-bg:#0f172a;--pill-active-fg:#f8fafc;
  --menu-bg:rgba(30,41,59,0.94);--menu-fg:#e2e8f0;--divider:rgba(255,255,255,0.08);
}

body.mode-light{
  --bg1:#cfd6e0;--bg2:#dfe5ed;--bg3:#eef1f6;
  --card:rgba(252,253,255,0.86);--card-border:rgba(15,23,42,0.07);
  --tile-bg:rgba(148,163,184,0.18);--fg:#111827;--muted:#4b5563;
  --accent:#334e68;--accent-fg:#ffffff;
  --pill-bg:#334155;--pill-fg:#e2e8f0;--pill-active-bg:#ffffff;--pill-active-fg:#0f172a;
  --menu-bg:#cbd5e1;--menu-fg:#1e293b;--divider:rgba(15,23,42,0.08);
}

#gl-bg,#fx-fg{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:block}
#gl-bg{z-index:0}
#fx-fg{z-index:12}

body.gfx-high .m-card,body.gfx-high .g-tile{
  backdrop-filter:blur(16px) saturate(130%);
  -webkit-backdrop-filter:blur(16px) saturate(130%);
}
body.wx-frost .m-card,body.wx-frost .g-tile{
  border-color:rgba(224,242,254,0.58);
  box-shadow:inset 0 2px 10px rgba(224,242,254,0.22);
}

.t-ltr{direction:ltr;unicode-bidi:isolate;display:inline-block;font-variant-numeric:tabular-nums}
.inline-ico{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}

.app{
  position:relative;z-index:4;max-width:460px;margin:0 auto;
  padding:calc(12px + env(safe-area-inset-top,0px)) 16px calc(132px + env(safe-area-inset-bottom,0px));
  display:flex;flex-direction:column;gap:14px;
}

.compact-header{display:none;align-items:center;justify-content:center;gap:10px;padding:6px 0 4px}
.compact-header.show{display:flex}
.ch-temp{font-size:28px;font-weight:700}
.ch-cond,.ch-city{font-size:14px;font-weight:600;color:var(--muted)}

.notice-banner,.preview-bar,.stale-bar{
  display:none;align-items:center;justify-content:space-between;gap:10px;
  padding:10px 14px;border-radius:18px;font-size:12.5px;font-weight:600;line-height:1.6;
}
.notice-banner{background:rgba(245,158,11,0.24);border:1px solid rgba(251,191,36,0.48)}
.preview-bar{background:rgba(37,99,235,0.32);border:1px solid rgba(147,197,253,0.45)}
.stale-bar{background:var(--card);border:1px solid var(--card-border);color:var(--muted);font-size:11.5px}
.notice-banner.show,.preview-bar.show,.stale-bar.show{display:flex}
.preview-exit{
  background:var(--fg);color:var(--bg1);border:none;border-radius:999px;
  padding:4px 12px;font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;flex-shrink:0;
}

.tab-view{display:none;flex-direction:column;gap:14px;animation:fadeUp .26s var(--ease-out)}
.tab-view.active{display:flex}
@keyframes fadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}

/* بخش بالای صفحه اول */
.hero-top-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px}
.city-pill-btn{
  display:inline-flex;align-items:center;gap:6px;
  background:var(--card);border:1px solid var(--card-border);color:var(--fg);
  padding:7px 14px;border-radius:999px;font-family:inherit;font-size:13.5px;font-weight:700;cursor:pointer;
}
.city-pill-btn:active{transform:scale(0.96)}
.date-badge{font-size:12px;color:var(--muted);font-weight:500}

.hero-stage{position:relative;text-align:center;padding:12px 0 14px;overflow:hidden;border-radius:26px}
.mountain-bg{position:absolute;left:-6%;right:-6%;bottom:4px;width:112%;height:110px;opacity:0.20;pointer-events:none;z-index:0}
body.mode-light .mountain-bg{opacity:0.32}

.big-temp-wrap{position:relative;z-index:1;display:inline-flex;align-items:flex-start;justify-content:center;direction:ltr;unicode-bidi:isolate;margin:4px 0 6px}
.big-temp{font-size:134px;font-weight:100;line-height:0.92;letter-spacing:-6px;font-variant-numeric:tabular-nums;transition:transform .26s var(--ease-out),opacity .2s ease}
.big-temp.rolling{transform:translateY(-10px);opacity:0}
.big-deg{width:22px;height:22px;border:2px solid currentColor;border-radius:50%;margin-top:10px;margin-left:4px;opacity:0.86}

.hero-cond-row{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;gap:8px;font-size:18px;font-weight:600;margin-top:4px}
.hero-mini-svg{width:28px;height:28px}
.hero-sub-row{position:relative;z-index:1;font-size:13px;color:var(--muted);margin-top:5px;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px}
.hero-actions{position:relative;z-index:1;display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:14px}
.soft-pill{display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border-radius:999px;background:var(--card);border:1px solid var(--card-border);font-size:12px;font-weight:500}
.action-pill{display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border-radius:999px;background:var(--accent);color:var(--accent-fg);border:none;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer}
.action-pill:active{transform:scale(0.95)}

/* کارت‌های استاندارد */
.m-card{background:var(--card);border:1px solid var(--card-border);border-radius:26px;padding:16px 18px}
.m-head{display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:700;margin-bottom:10px;gap:8px}
.m-head-muted{font-size:11.5px;color:var(--muted);font-weight:500}

/* کارت خلاصه هوا و منابع رصد (مشابه Weather Brief ویدیو) */
.brief-txt{font-size:13px;line-height:1.75;color:var(--fg);opacity:0.92}
.sources-row{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.src-chip{
  font-size:11px;font-weight:600;padding:4px 10px;border-radius:999px;
  background:var(--tile-bg);color:var(--muted);display:inline-flex;align-items:center;gap:5px;
}
.src-dot{width:6px;height:6px;border-radius:50%;background:#10b981}

/* نمودار بارش کپسولی */
.rain-bars-wrap{display:grid;grid-template-columns:repeat(12,1fr);gap:5px;align-items:end;height:62px;padding:4px 0;direction:ltr}
.r-bar-col{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:5px}
.r-bar{width:100%;min-height:8px;border-radius:999px;background:var(--tile-bg);transition:height .4s var(--ease-out)}
.r-bar.active{background:var(--accent)}
.r-lbl{font-size:9.5px;color:var(--muted);font-variant-numeric:tabular-nums}

/* نمودار ۲۴ ساعت آینده + ساعتی */
.hourly-row{display:flex;gap:14px;overflow-x:auto;padding:4px 0;scrollbar-width:none}
.hourly-row::-webkit-scrollbar{display:none}
.h-item{flex-shrink:0;min-width:52px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:6px}
.h-time{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.h-svg{width:28px;height:28px}
.h-pop{font-size:10.5px;color:var(--accent);font-weight:700;min-height:14px}
.h-temp{font-size:14px;font-weight:700}

/* ۷ روز آینده */
.daily-list{display:flex;flex-direction:column;gap:12px}
.d-row{display:grid;grid-template-columns:1.05fr 0.85fr 1.45fr;align-items:center;font-size:13.5px;font-weight:500}
.d-mid{display:flex;align-items:center;gap:6px;justify-content:center}
.d-svg{width:24px;height:24px}
.d-pop{font-size:11px;color:var(--accent);font-weight:600;min-width:28px}
.d-temps{display:flex;align-items:center;justify-content:flex-end;gap:8px;font-size:13px}
.bar-wrap{width:58px;height:5px;border-radius:99px;background:var(--divider);overflow:hidden;direction:ltr}
.bar-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,#60a5fa,#facc15)}

/* کارت کیفیت هوا با ریزآلاینده‌ها (مشابه ویدیو) */
.aqi-grid{display:grid;grid-template-columns:108px 1fr;gap:14px;align-items:center}
.aqi-badge-box{
  aspect-ratio:1/1;border-radius:24px;background:var(--tile-bg);
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:8px;
}
.aqi-big{font-size:32px;font-weight:700;line-height:1}
.aqi-lbl{font-size:12px;font-weight:700}
.poll-list{display:flex;flex-direction:column;gap:6px;font-size:12px}
.poll-row{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--divider);padding-bottom:4px}
.poll-row:last-child{border-bottom:none;padding-bottom:0}
.poll-k{color:var(--muted);font-weight:600}
.poll-v{font-weight:700;direction:ltr;unicode-bidi:isolate}

/* کارت پیش‌نمایش ۳۰ روز گذشته در صفحه اول (قابل کلیک برای باز کردن نمودار کامل) */
.hist-trigger{
  cursor:pointer;display:flex;flex-direction:column;gap:8px;
  transition:transform .16s ease;
}
.hist-trigger:active{transform:scale(0.985)}
.hist-mini-cta{
  display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--accent);
}

/* تب ۲: کاشی‌های یکدست و هماهنگ (همه Squircle 26px — بدون دایره/مربع نامتناسب) */
.geo-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.g-tile{
  position:relative;min-height:152px;background:var(--card);border:1px solid var(--card-border);
  border-radius:26px;padding:14px;overflow:hidden;
  display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px;
}
.g-tile-lbl{font-size:12px;color:var(--muted);font-weight:600;z-index:2}
.g-tile-val{font-size:28px;font-weight:700;line-height:1.15;z-index:2;font-variant-numeric:tabular-nums}
.g-tile-sub{font-size:11.5px;color:var(--muted);z-index:2;display:flex;align-items:center;gap:5px;flex-wrap:wrap;justify-content:center}

.hum-wave{position:absolute;left:0;right:0;bottom:0;background:var(--tile-bg);transition:height .6s var(--ease-out);z-index:0;border-top:1px solid var(--card-border)}
.dew-chip{display:inline-flex;align-items:center;gap:5px;z-index:2;margin-top:2px;background:var(--accent);color:var(--accent-fg);padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700}

.mini-bar-track{width:80%;height:6px;border-radius:99px;background:var(--tile-bg);overflow:hidden;direction:ltr;z-index:2;margin-top:2px}
.mini-bar-fill{height:100%;border-radius:99px;background:var(--accent);transition:width .5s var(--ease-out)}
.aqi-dot{width:8px;height:8px;border-radius:50%;display:inline-block}
.compass-needle{width:16px;height:16px;transition:transform .7s var(--ease-spring)}

/* تب ۳: فعالیت‌ها */
.act-banner{background:var(--card);border:1px solid var(--card-border);border-radius:24px;padding:14px 16px;display:flex;align-items:center;gap:12px}
.act-card{background:var(--card);border:1px solid var(--card-border);border-radius:26px;padding:16px 18px;display:flex;flex-direction:column;gap:11px}
.act-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
.act-title{font-size:12px;color:var(--muted);font-weight:600}
.act-status{font-size:15px;font-weight:700;margin-top:2px}
.act-score{font-size:20px;font-weight:700;direction:ltr;unicode-bidi:isolate}
.act-dots{display:grid;grid-template-columns:repeat(10,1fr);gap:5px;align-items:center;height:18px;direction:ltr}
.act-dot{height:8px;border-radius:999px}
.act-times{display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);direction:ltr}
.act-meta{font-size:11.5px;color:var(--muted)}

/* تب ۴: نجوم */
.astro-grid{display:grid;grid-template-columns:1fr 1fr;gap:2px;border-radius:26px;overflow:hidden;border:1px solid var(--card-border)}
.astro-cell{background:var(--card);padding:14px 16px}
.astro-lbl{font-size:11.5px;color:var(--muted);font-weight:600;margin-bottom:4px}
.astro-val{font-size:19px;font-weight:700;font-variant-numeric:tabular-nums}
.astro-sub{font-size:11px;color:var(--muted);margin-top:3px}
.moon-card{background:var(--card);border:1px solid var(--card-border);border-radius:26px;padding:16px 18px;display:flex;align-items:center;gap:16px}
.moon-disc{width:54px;height:54px;flex-shrink:0}
.moon-title{font-size:18px;font-weight:700}
.moon-sub{font-size:12.5px;color:var(--muted);margin-top:3px;line-height:1.6}
.events-list{display:flex;flex-direction:column;gap:2px;border-radius:26px;overflow:hidden;border:1px solid var(--card-border)}
.ev-row{background:var(--card);padding:13px 16px;display:flex;align-items:center;gap:10px}
.ev-name{font-size:13.5px;font-weight:600}
.ev-date{font-size:11.5px;color:var(--muted);margin-top:2px}

/* نوار کپسولی پایین */
.bottom-dock{
  position:fixed;left:0;right:0;bottom:calc(16px + env(safe-area-inset-bottom,0px));
  z-index:40;display:flex;align-items:center;justify-content:center;gap:10px;
  padding:0 16px;pointer-events:none;
}
.nav-pill{
  pointer-events:auto;display:flex;align-items:center;gap:4px;
  background:var(--pill-bg);color:var(--pill-fg);padding:6px;border-radius:999px;
  box-shadow:0 12px 32px rgba(0,0,0,0.32);
}
.nav-btn{
  width:52px;height:44px;border-radius:999px;border:none;background:transparent;color:inherit;
  display:inline-flex;align-items:center;justify-content:center;cursor:pointer;
  transition:background .2s ease,color .2s ease,transform .15s ease;
}
.nav-btn:active{transform:scale(0.92)}
.nav-btn.active{background:var(--pill-active-bg);color:var(--pill-active-fg)}
.nav-btn svg{width:21px;height:21px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}

.menu-sq-btn{
  pointer-events:auto;width:54px;height:54px;border-radius:18px;border:none;
  background:var(--menu-bg);color:var(--menu-fg);
  display:inline-flex;align-items:center;justify-content:center;cursor:pointer;
  box-shadow:0 12px 32px rgba(0,0,0,0.26);
}
.menu-sq-btn:active{transform:scale(0.92)}
.menu-sq-btn svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round}

/* شیت‌ها و مودال‌ها با z-index لایه‌بندی‌شده (پنل ادمین همیشه بالاتر از همه) */
.modal-bg{position:fixed;inset:0;z-index:60;background:rgba(4,8,18,0.68);display:none;align-items:flex-end;justify-content:center;padding:12px}
.modal-bg.center{align-items:center}
.modal-bg.top-layer{z-index:95}
.modal-bg.open{display:flex}

.sheet-box,.modal-box{
  width:100%;max-width:430px;max-height:88vh;overflow-y:auto;
  background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,0.12);
  border-radius:28px;padding:20px;box-shadow:0 24px 50px rgba(0,0,0,0.52);
}
body.mode-light .sheet-box,body.mode-light .modal-box{background:#ffffff;color:#0f172a;border-color:rgba(15,23,42,0.1)}

.sheet-title{font-size:15px;font-weight:700;display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
.sec-lbl{font-size:12px;font-weight:700;opacity:0.78;margin:14px 0 8px}

.city-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
.city-opt{
  min-height:36px;padding:6px 8px;border-radius:12px;
  border:1px solid rgba(148,163,184,0.24);background:rgba(148,163,184,0.10);
  color:inherit;font-family:inherit;font-size:12px;font-weight:600;cursor:pointer;
}
.city-opt.active{background:#2563eb;color:#fff;border-color:transparent}
.mode-row{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
.lang-row{display:grid;grid-template-columns:1fr 1fr;gap:7px}

.sheet-links{display:flex;flex-direction:column;gap:8px;margin-top:14px}
.sheet-row-btn{
  display:flex;align-items:center;justify-content:space-between;text-decoration:none;
  width:100%;min-height:42px;padding:0 14px;border-radius:14px;
  border:1px solid rgba(148,163,184,0.22);background:rgba(148,163,184,0.08);
  color:inherit;font-family:inherit;font-size:12.5px;font-weight:600;cursor:pointer;
}
.safe-dot{width:7px;height:7px;border-radius:50%;background:#10b981;box-shadow:0 0 6px #10b981;display:inline-block}
.copyright-btn{text-align:center;font-size:11.5px;opacity:0.75;margin-top:14px;padding:8px;cursor:pointer;border-radius:10px}

.cmp-box{margin-top:8px;padding:12px;border-radius:16px;background:rgba(148,163,184,0.10)}
.cmp-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
.cmp-col{background:rgba(15,23,42,0.18);border-radius:12px;padding:10px 8px;text-align:center;font-size:12px;line-height:1.65}
body.mode-light .cmp-col{background:rgba(15,23,42,0.05)}
.cmp-select{width:100%;padding:7px 10px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:inherit;font-family:inherit;font-size:12px;font-weight:600}
.cmp-select option{background:#0f172a;color:#fff}

/* مودال ۳۰ روز گذشته */
.h30-chart-wrap{background:rgba(148,163,184,0.10);border-radius:20px;padding:12px 10px;margin:10px 0}
.h30-svg{width:100%;height:190px;display:block}
.h30-days-scroll{display:flex;gap:6px;overflow-x:auto;padding:6px 2px;scrollbar-width:none;direction:ltr}
.h30-days-scroll::-webkit-scrollbar{display:none}
.h30-chip{
  flex-shrink:0;padding:5px 9px;border-radius:10px;border:1px solid rgba(148,163,184,0.24);
  background:rgba(148,163,184,0.10);color:inherit;font-family:inherit;font-size:11px;font-weight:600;cursor:pointer;
}
.h30-chip.active{background:#2563eb;color:#fff;border-color:transparent}
.h30-detail-card{background:rgba(148,163,184,0.12);border-radius:18px;padding:14px;margin-top:8px}
.h30-detail-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px;font-size:12px}
.h30-stat-row{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
.h30-stat-box{background:rgba(148,163,184,0.12);border-radius:16px;padding:12px;font-size:12px;line-height:1.6}

.modal-intro{font-size:12.5px;line-height:1.75;opacity:0.86;margin-bottom:10px}
.modal-list{list-style:none;display:flex;flex-direction:column;gap:8px;font-size:12.5px;line-height:1.72;opacity:0.92}
.modal-close{margin-top:12px;width:100%;min-height:40px;padding:9px;border-radius:12px;border:none;background:#2563eb;color:#fff;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer}
.modal-sec{margin-top:10px;width:100%;min-height:38px;padding:8px;border-radius:12px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:inherit;font-family:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.adm-input{width:100%;min-height:42px;padding:10px 12px;border-radius:12px;border:1px solid rgba(148,163,184,0.34);background:rgba(15,23,42,0.28);color:inherit;font-family:inherit;font-size:13px;margin-top:6px;outline:none}
body.mode-light .adm-input{background:#f1f5f9}
.adm-err{color:#f87171;font-size:12px;margin-top:6px;min-height:18px}
.adm-stat{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0;font-size:12px}
.adm-tile{background:rgba(148,163,184,0.12);border-radius:12px;padding:9px 10px;line-height:1.6}
.adm-sec-title{font-size:12.5px;font-weight:700;margin:14px 0 8px;opacity:0.9;display:flex;align-items:center;justify-content:space-between}
.fx-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.q-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.fx-test-btn{min-height:36px;padding:6px 5px;border-radius:10px;border:1px solid rgba(148,163,184,0.24);background:rgba(148,163,184,0.10);color:inherit;font-family:inherit;font-size:11px;font-weight:600;cursor:pointer}
.fx-test-btn.active{background:#2563eb;color:#fff;border-color:transparent}
.adm-row{display:flex;gap:8px;margin-top:8px}
.adm-row button{flex:1;margin-top:0}
.ids-box{max-height:120px;overflow-y:auto;background:rgba(148,163,184,0.10);border:1px solid rgba(148,163,184,0.2);border-radius:12px;padding:8px 10px;font-size:11.5px;line-height:1.7;direction:ltr;text-align:left;user-select:text;-webkit-user-select:text;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.copy-mini{background:rgba(37,99,235,0.22);color:#93c5fd;border:none;border-radius:8px;padding:3px 9px;font-family:inherit;font-size:11px;font-weight:600;cursor:pointer}
</style>
</head>
<body class="theme-clear-day">
<canvas id="gl-bg" aria-hidden="true"></canvas>
<canvas id="fx-fg" aria-hidden="true"></canvas>

<svg width="0" height="0" style="position:absolute">
  <defs>
    <radialGradient id="g-sun" cx="35%" cy="35%" r="65%"><stop offset="0%" stop-color="#FFFBEB"/><stop offset="55%" stop-color="#FBBF24"/><stop offset="100%" stop-color="#EA580C"/></radialGradient>
    <radialGradient id="g-moon" cx="30%" cy="30%" r="70%"><stop offset="0%" stop-color="#FEF9C3"/><stop offset="65%" stop-color="#FDE047"/><stop offset="100%" stop-color="#CA8A04"/></radialGradient>
    <linearGradient id="g-cl-l" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="100%" stop-color="#CBD5E1"/></linearGradient>
    <linearGradient id="g-cl-d" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></linearGradient>
    <linearGradient id="g-rn" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7DD3FC"/><stop offset="100%" stop-color="#0284C7"/></linearGradient>
    <linearGradient id="g-bt" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FEF08A"/><stop offset="100%" stop-color="#F59E0B"/></linearGradient>
  </defs>
</svg>

<main class="app">
  <header class="compact-header" id="compact-header">
    <span class="ch-temp t-ltr" id="ch-temp">--°</span>
    <span id="ch-icon"></span>
    <span class="ch-cond" id="ch-cond">...</span>
    <span class="ch-city" id="ch-city">شیراز</span>
  </header>

  <div class="notice-banner" id="notice-banner">
    <span style="display:flex;align-items:center;gap:7px">
      <svg class="inline-ico" viewBox="0 0 24 24"><path d="M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
      <span id="notice-text"></span>
    </span>
  </div>

  <div class="stale-bar" id="stale-bar">
    <span id="stale-txt">اتصال لحظه‌ای برقرار نشد؛ آخرین اطلاعات ذخیره‌شده نمایش داده می‌شود.</span>
  </div>

  <div class="preview-bar" id="preview-bar">
    <span id="preview-label">پیش‌نمایش وضعیت هوا فعال است</span>
    <button class="preview-exit" id="preview-exit" type="button">بازگشت</button>
  </div>

  <!-- ===================== تب ۱: امروز ===================== -->
  <section class="tab-view active" id="tab-today">
    <div class="hero-top-meta">
      <button class="city-pill-btn" id="open-city-picker" type="button">
        <svg class="inline-ico" viewBox="0 0 24 24"><path d="M12 21s-6-5.7-6-10a6 6 0 1 1 12 0c0 4.3-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>
        <span id="city-name">شیراز</span>
        <span style="font-size:10px;opacity:0.7">▾</span>
      </button>
      <span class="date-badge" id="date-sub">...</span>
    </div>

    <div class="hero-stage">
      <svg class="mountain-bg" viewBox="0 0 400 120" preserveAspectRatio="none">
        <path d="M0 120 L0 72 L52 34 L104 78 L158 26 L218 82 L276 38 L334 74 L400 42 L400 120 Z" fill="currentColor" opacity="0.35"/>
        <path d="M0 120 L0 88 L78 52 L145 92 L225 46 L298 88 L362 58 L400 78 L400 120 Z" fill="currentColor" opacity="0.55"/>
      </svg>

      <div class="big-temp-wrap">
        <div class="big-temp" id="temp-main">--</div>
        <span class="big-deg" aria-hidden="true"></span>
      </div>

      <div class="hero-cond-row">
        <span id="hero-icon-box"></span>
        <span id="cond-line">...</span>
      </div>
      <div class="hero-sub-row" id="minmax-line"></div>

      <div class="hero-actions">
        <span class="soft-pill" id="wear-pill">...</span>
        <button class="action-pill" id="quick-report-btn" type="button">
          <svg class="inline-ico" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          <span id="report-btn-txt">کپی گزارش هوا</span>
        </button>
      </div>
    </div>

    <!-- خلاصه هوشمند + رصد چندمنبعی -->
    <div class="m-card">
      <div class="m-head">
        <span id="lbl-brief">خلاصه وضعیت و منابع رصد</span>
        <span class="m-head-muted" id="upd-time">...</span>
      </div>
      <div class="brief-txt" id="brief-txt">...</div>
      <div class="sources-row" id="sources-row"></div>
    </div>

    <!-- بارش ساعات آینده -->
    <div class="m-card">
      <div class="m-head">
        <span id="rain-title">وضعیت بارش ساعات آینده</span>
        <span class="m-head-muted" id="rain-sub">...</span>
      </div>
      <div class="rain-bars-wrap" id="rain-bars"></div>
    </div>

    <!-- پیش‌بینی ۲۴ ساعته -->
    <div class="m-card">
      <div class="m-head">
        <span id="lbl-hourly">پیش‌بینی ۲۴ ساعته</span>
        <span class="m-head-muted" id="lbl-hourly-sub">ساعتی</span>
      </div>
      <div class="hourly-row" id="hourly-row"></div>
    </div>

    <!-- پیش‌بینی ۷ روزه -->
    <div class="m-card">
      <div class="m-head">
        <span id="lbl-daily">پیش‌بینی ۷ روزه</span>
        <span class="m-head-muted" id="lbl-daily-sub">احتمال بارش</span>
      </div>
      <div class="daily-list" id="daily-list"></div>
    </div>

    <!-- کیفیت هوا با ریزآلاینده‌ها -->
    <div class="m-card">
      <div class="m-head">
        <span id="lbl-aqi-card">کیفیت هوا و ریزآلاینده‌ها</span>
        <span class="m-head-muted" id="eu-aqi-lbl">EU AQI: --</span>
      </div>
      <div class="aqi-grid">
        <div class="aqi-badge-box">
          <div class="aqi-big" id="c-aqi">--</div>
          <div class="aqi-lbl" id="c-aqi-lbl">...</div>
        </div>
        <div class="poll-list" id="poll-list"></div>
      </div>
    </div>

    <!-- کارت باز کردن نمودار واقعی روند ۳۰ روز گذشته -->
    <div class="m-card hist-trigger" id="open-30d-card">
      <div class="m-head" style="margin-bottom:2px">
        <span id="lbl-30d-title">روند ۳۰ روز گذشته (آرشیو واقعی)</span>
        <span class="hist-mini-cta" id="lbl-30d-cta">مشاهده نمودار ↗</span>
      </div>
      <div class="brief-txt" style="font-size:12px;color:var(--muted)" id="lbl-30d-sub">
        مقایسه دمای بیشینه، کمینه، میانگین معمول و مجموع بارش ماه گذشته
      </div>
    </div>
  </section>

  <!-- ===================== تب ۲: جزئیات (کارت‌های یکدست و هماهنگ) ===================== -->
  <section class="tab-view" id="tab-details">
    <div class="geo-grid">
      <div class="g-tile">
        <div class="hum-wave" id="hum-wave" style="height:40%"></div>
        <div class="g-tile-lbl" id="lbl-hum">رطوبت هوا</div>
        <div class="g-tile-val t-ltr" id="d-hum">--%</div>
        <div class="dew-chip" id="d-dew"></div>
      </div>

      <div class="g-tile">
        <div class="g-tile-lbl" id="lbl-aqi">آلودگی هوا (AQI)</div>
        <div class="g-tile-val t-ltr" id="d-aqi">--</div>
        <div class="g-tile-sub"><span class="aqi-dot" id="d-aqi-dot"></span><span id="d-aqi-sub">...</span></div>
      </div>

      <div class="g-tile">
        <div class="g-tile-lbl" id="lbl-pop">احتمال بارش</div>
        <div class="g-tile-val t-ltr" id="d-pop">--%</div>
        <div class="mini-bar-track"><div class="mini-bar-fill" id="pop-bar" style="width:0%"></div></div>
        <div class="g-tile-sub" id="lbl-pop-sub">بیشینه امروز</div>
      </div>

      <div class="g-tile">
        <div class="g-tile-lbl" id="lbl-precip">میزان بارندگی</div>
        <div class="g-tile-val t-ltr" id="d-precip">0 mm</div>
        <div class="g-tile-sub" id="lbl-precip-sub">بارش فعلی</div>
      </div>

      <div class="g-tile">
        <div class="g-tile-lbl" id="lbl-press">فشار هوا (تراز دریا)</div>
        <div class="g-tile-val t-ltr" id="d-press">----</div>
        <div class="mini-bar-track"><div class="mini-bar-fill" id="press-bar" style="width:50%"></div></div>
        <div class="g-tile-sub">hPa</div>
      </div>

      <div class="g-tile">
        <div class="g-tile-lbl" id="lbl-cloud">پوشش ابر</div>
        <div class="g-tile-val t-ltr" id="d-cloud">--%</div>
        <div class="mini-bar-track"><div class="mini-bar-fill" id="cloud-bar" style="width:0%"></div></div>
        <div class="g-tile-sub" id="lbl-cloud-sub">آسمان فعلی</div>
      </div>

      <div class="g-tile">
        <div class="g-tile-lbl" id="lbl-wind">سرعت و جهت باد</div>
        <div class="g-tile-val" style="display:flex;align-items:center;gap:6px">
          <span id="d-wind" class="t-ltr">--</span>
          <svg class="compass-needle" id="m-warrow" viewBox="0 0 24 24"><path d="M12 3l4 14-4-3-4 3 4-14z" fill="currentColor" stroke="none"/></svg>
        </div>
        <div class="g-tile-sub" id="d-wdir">...</div>
      </div>

      <div class="g-tile">
        <div class="g-tile-lbl" id="lbl-daylight">روشنایی روز</div>
        <div class="g-tile-val" style="font-size:22px" id="d-daylight">--</div>
        <div class="g-tile-sub" id="d-sunshine">...</div>
      </div>
    </div>
  </section>

  <!-- ===================== تب ۳: فعالیت‌ها ===================== -->
  <section class="tab-view" id="tab-activities">
    <div class="act-banner">
      <svg class="inline-ico" style="width:24px;height:24px;color:var(--accent)" viewBox="0 0 24 24"><path d="M23 12a11.05 11.05 0 0 0-22 0zm-5 7a3 3 0 0 1-6 0v-7"/></svg>
      <div>
        <div style="font-size:11.5px;color:var(--muted);font-weight:600" id="lbl-umb-q">چتر لازم است؟</div>
        <div style="font-size:14px;font-weight:700;margin-top:2px" id="act-umbrella">...</div>
      </div>
    </div>
    <div id="activities-list" style="display:flex;flex-direction:column;gap:12px"></div>
  </section>

  <!-- ===================== تب ۴: نجوم ===================== -->
  <section class="tab-view" id="tab-astro">
    <div class="astro-grid">
      <div class="astro-cell">
        <div class="astro-lbl" id="lbl-sr">طلوع آفتاب</div>
        <div class="astro-val t-ltr" id="a-sr">--:--</div>
        <div class="astro-sub" id="a-daylen">...</div>
      </div>
      <div class="astro-cell">
        <div class="astro-lbl" id="lbl-ss">غروب آفتاب</div>
        <div class="astro-val t-ltr" id="a-ss">--:--</div>
        <div class="astro-sub" id="a-nightlen">...</div>
      </div>
      <div class="astro-cell">
        <div class="astro-lbl" id="lbl-golden">ساعت طلایی</div>
        <div class="astro-val t-ltr" style="font-size:15px" id="a-golden">--:--</div>
        <div class="astro-sub" id="lbl-golden-sub">پیش از غروب</div>
      </div>
      <div class="astro-cell">
        <div class="astro-lbl" id="lbl-blue">ساعت آبی</div>
        <div class="astro-val t-ltr" style="font-size:15px" id="a-blue">--:--</div>
        <div class="astro-sub" id="lbl-blue-sub">پس از غروب</div>
      </div>
    </div>

    <div class="moon-card">
      <svg class="moon-disc" id="moon-svg" viewBox="0 0 64 64"></svg>
      <div>
        <div style="font-size:11.5px;color:var(--muted);font-weight:600" id="lbl-moon">فاز فعلی ماه</div>
        <div class="moon-title" id="moon-phase">...</div>
        <div class="moon-sub" id="moon-sub">...</div>
      </div>
    </div>

    <div class="events-list" id="astro-events"></div>
  </section>
</main>

<!-- نوار ناوبری کپسولی پایین -->
<nav class="bottom-dock" aria-label="Navigation">
  <div class="nav-pill">
    <button class="nav-btn active" data-tab="today" type="button" aria-label="Today">
      <svg viewBox="0 0 24 24"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>
    </button>
    <button class="nav-btn" data-tab="details" type="button" aria-label="Details">
      <svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>
    </button>
    <button class="nav-btn" data-tab="activities" type="button" aria-label="Activities">
      <svg viewBox="0 0 24 24"><circle cx="13" cy="4" r="2"/><path d="M7 21l3-6 2 2v4m4-7l-2.5-3.5L9 11l-3 3m10-2l3-2"/></svg>
    </button>
    <button class="nav-btn" data-tab="astro" type="button" aria-label="Astronomy">
      <svg viewBox="0 0 24 24"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 3v4m2-2h-4"/></svg>
    </button>
  </div>
  <button class="menu-sq-btn" id="menu-open-btn" type="button" aria-label="Settings">
    <svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
  </button>
</nav>

<!-- شیت ۱: انتخابگر سریع شهر (فقط برای دکمه شهر بالا) -->
<div class="modal-bg" id="city-sheet">
  <div class="sheet-box">
    <div class="sheet-title">
      <span id="lbl-pick-city">انتخاب شهر (استان فارس)</span>
      <button type="button" id="city-close-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button>
    </div>
    <div class="city-grid" id="city-grid"></div>
  </div>
</div>

<!-- شیت ۲: منوی تنظیمات همبرگری (فقط برای دکمه ☰ پایین) -->
<div class="modal-bg" id="menu-sheet">
  <div class="sheet-box">
    <div class="sheet-title">
      <span id="lbl-settings">تنظیمات و امکانات</span>
      <button type="button" id="menu-close-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button>
    </div>

    <div class="sec-lbl" id="lbl-lang-sec">زبان برنامه / Language</div>
    <div class="lang-row">
      <button class="city-opt" data-lang="fa" type="button">فارسی</button>
      <button class="city-opt" data-lang="en" type="button">English</button>
    </div>

    <div class="sec-lbl" id="lbl-theme-sec">حالت نمایش ظاهر</div>
    <div class="mode-row">
      <button class="city-opt" data-mode="sky" id="m-btn-sky" type="button">آسمان زنده</button>
      <button class="city-opt" data-mode="light" id="m-btn-light" type="button">روشن</button>
      <button class="city-opt" data-mode="dark" id="m-btn-dark" type="button">تیره</button>
    </div>

    <div class="sec-lbl" id="lbl-cmp-sec">مقایسه سریع با شهر دوم</div>
    <div class="cmp-box">
      <select class="cmp-select" id="cmp-select" aria-label="Compare city"></select>
      <div class="cmp-grid" id="cmp-grid"></div>
    </div>

    <div class="sheet-links">
      <button class="sheet-row-btn" id="menu-30d-btn" type="button">
        <span id="lbl-menu-30d">نمودار روند ۳۰ روز گذشته</span>
        <span>↗</span>
      </button>
      <a class="sheet-row-btn" id="ch-link" href="https://t.me/TatiliFars" target="_blank" rel="noopener">
        <span id="lbl-menu-ch">کانال تعطیلی فارس (@TatiliFars)</span>
        <span>↗</span>
      </a>
      <button class="sheet-row-btn" id="privacy-btn" type="button">
        <span style="display:flex;align-items:center;gap:8px"><span class="safe-dot"></span><span id="lbl-menu-priv">حریم خصوصی و امنیت</span></span>
        <span>‹</span>
      </button>
    </div>

    <div class="copyright-btn" id="copyright-trigger">
      © All rights reserved by <b>Parsa Juju</b>
    </div>
  </div>
</div>

<!-- مودال نمودار واقعی ۳۰ روز گذشته -->
<div class="modal-bg center top-layer" id="hist-modal">
  <div class="modal-box">
    <div class="sheet-title">
      <div>
        <div id="h30-title">روند ۳۰ روز گذشته</div>
        <div style="font-size:11.5px;opacity:0.75;margin-top:2px" id="h30-sub">...</div>
      </div>
      <button type="button" id="h30-close-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button>
    </div>
    <div id="h30-body">در حال دریافت آرشیو...</div>
  </div>
</div>

<!-- مودال حریم خصوصی -->
<div class="modal-bg center top-layer" id="privacy-modal">
  <div class="modal-box">
    <div class="sheet-title">
      <span id="priv-title">بیانیه حریم خصوصی و امنیت</span>
      <span class="safe-dot"></span>
    </div>
    <div class="modal-intro" id="priv-intro">حفظ حریم خصوصی و امنیت داده‌های شما اولویت اصلی ماست:</div>
    <ul class="modal-list" id="priv-list"></ul>
    <button class="modal-close" id="privacy-close" type="button">متوجه شدم</button>
  </div>
</div>

<!-- مودال پنل مدیریت (z-index: 95 — همیشه قابل باز شدن) -->
<div class="modal-bg center top-layer" id="admin-modal">
  <div class="modal-box">
    <div class="sheet-title">
      <span>پنل مدیریت</span>
      <button type="button" id="admin-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button>
    </div>

    <div id="admin-login-view">
      <div class="modal-intro">برای ورود به تنظیمات، رمز مدیریت را وارد کنید:</div>
      <input class="adm-input" id="admin-pass-input" type="password" placeholder="رمز مدیریت..." autocomplete="off"/>
      <div class="adm-err" id="admin-login-err"></div>
      <button class="modal-close" id="admin-login-btn" type="button">ورود به پنل</button>
    </div>

    <div id="admin-panel-view" style="display:none">
      <div class="adm-stat" id="admin-stats"></div>
      <div class="adm-sec-title">
        <span>آیدی عددی کاربران (تلگرام / بله)</span>
        <button class="copy-mini" id="copy-ids-btn" type="button">کپی لیست</button>
      </div>
      <div class="ids-box" id="admin-ids-box">در حال بارگذاری...</div>

      <div class="adm-row">
        <button class="modal-close" id="admin-refresh-btn" type="button">به‌روزرسانی زنده هوا</button>
      </div>

      <div class="adm-sec-title">کیفیت گرافیک و انیمیشن</div>
      <div class="q-grid" id="quality-grid"></div>

      <div class="adm-sec-title">پیش‌نمایش وضعیت‌های هوا (۱۶ حالت)</div>
      <div class="fx-grid" id="fx-test-grid"></div>

      <div class="adm-sec-title">اعلان بالای صفحه برای کاربران</div>
      <input class="adm-input" id="admin-notice-input" type="text" maxlength="180" placeholder="متن هشدار یا اطلاعیه (خالی = حذف)"/>
      <div class="adm-row">
        <button class="modal-close" id="admin-notice-save" type="button">ثبت اعلان</button>
        <button class="modal-sec" id="admin-notice-clear" type="button">حذف اعلان</button>
      </div>
      <div class="adm-err" id="admin-action-msg" style="color:#38bdf8"></div>
      <button class="modal-sec" id="admin-logout-btn" type="button">خروج از پنل</button>
    </div>
  </div>
</div>

<script>
const PAGE_TOKEN = ${JSON.stringify(pageToken)};
const INITIAL_DATA = ${JSON.stringify(initialData || null)};
const INITIAL_NOTICE = ${JSON.stringify(initialNotice || "")};
const IS_BALE_HOST = ${JSON.stringify(Boolean(isBaleClient))};
const INITIAL_STALE = ${JSON.stringify(Boolean(isStale))};

const I18N = {
  fa: {
    dir: "rtl",
    copyReport: "کپی گزارش هوا", copied: "کپی شد",
    briefTitle: "خلاصه وضعیت و منابع رصد", hourly: "پیش‌بینی ۲۴ ساعته", hourlySub: "ساعتی",
    daily: "پیش‌بینی ۷ روزه", dailySub: "احتمال بارش", aqiCard: "کیفیت هوا و ریزآلاینده‌ها",
    h30Title: "روند ۳۰ روز گذشته (آرشیو واقعی)", h30Cta: "مشاهده نمودار ↗",
    h30Sub: "مقایسه دمای بیشینه، کمینه، میانگین معمول و مجموع بارش ماه گذشته",
    hum: "رطوبت هوا", dew: "نقطه شبنم", aqi: "آلودگی هوا (AQI)",
    pop: "احتمال بارش", popSub: "بیشینه امروز", precip: "میزان بارندگی", precipSub: "بارش فعلی",
    press: "فشار هوا (تراز دریا)", cloud: "پوشش ابر", cloudSub: "آسمان فعلی",
    wind: "سرعت و جهت باد", daylight: "روشنایی روز", sunshine: "آفتاب مفید",
    umbQ: "چتر لازم است؟", sr: "طلوع آفتاب", ss: "غروب آفتاب",
    golden: "ساعت طلایی", goldenSub: "پیش از غروب", blue: "ساعت آبی", blueSub: "پس از غروب",
    moon: "فاز فعلی ماه", pickCity: "انتخاب شهر (استان فارس)", settings: "تنظیمات و امکانات",
    themeSec: "حالت نمایش ظاهر", sky: "آسمان زنده", light: "روشن", dark: "تیره",
    cmpSec: "مقایسه سریع با شهر دوم", menu30d: "نمودار روند ۳۰ روز گذشته",
    menuCh: "کانال تعطیلی فارس (@TatiliFars)", menuPriv: "حریم خصوصی و امنیت",
    high: "بیشینه", low: "کمینه", feels: "حسی", now: "اکنون", upd: "آپدیت",
    dayLen: "طول روز", nightLen: "طول شب", kmh: "کیلومتر/ساعت",
    rainSoon: "احتمال بارش در ساعات آینده", rainDry: "آسمان پایدار در ساعات پیش‌رو",
    stale: "اتصال لحظه‌ای برقرار نشد؛ آخرین اطلاعات ذخیره‌شده نمایش داده می‌شود.",
    privTitle: "بیانیه حریم خصوصی و امنیت", privIntro: "حفظ حریم خصوصی و امنیت داده‌های شما اولویت اصلی ماست:",
    privClose: "متوجه شدم",
    privItems: [
      "• عدم دسترسی به سخت‌افزار: هیچ دسترسی به دوربین، میکروفون، مخاطبین، پیام‌ها یا GPS نداریم.",
      "• ذخیره‌سازی محلی: شهر انتخابی، زبان و تم روی حافظه گوشی شما می‌ماند.",
      "• ارتباط امن: تمام ارتباطات رمزنگاری‌شده (HTTPS) است."
    ],
  },
  en: {
    dir: "ltr",
    copyReport: "Copy report", copied: "Copied",
    briefTitle: "Weather Brief & Sources", hourly: "Next 24 Hours", hourlySub: "Hourly",
    daily: "7-Day Forecast", dailySub: "Rain chance", aqiCard: "Air Quality & Pollutants",
    h30Title: "Last 30 Days (Real Archive)", h30Cta: "Open chart ↗",
    h30Sub: "Daily highs, lows, usual average, anomaly & total rainfall",
    hum: "Humidity", dew: "Dew point", aqi: "Air Quality (AQI)",
    pop: "Chance of rain", popSub: "Today max", precip: "Precipitation", precipSub: "Current",
    press: "Pressure (MSL)", cloud: "Cloud cover", cloudSub: "Current sky",
    wind: "Wind & Direction", daylight: "Daylight", sunshine: "Sunshine",
    umbQ: "Need an umbrella?", sr: "Sunrise", ss: "Sunset",
    golden: "Golden hour", goldenSub: "Before sunset", blue: "Blue hour", blueSub: "After sunset",
    moon: "Moon phase", pickCity: "Select City (Fars Province)", settings: "Settings & Tools",
    themeSec: "Appearance", sky: "Live Sky", light: "Light", dark: "Dark",
    cmpSec: "Quick City Compare", menu30d: "Last 30 Days Chart",
    menuCh: "TatiliFars Channel (@TatiliFars)", menuPriv: "Privacy & Security",
    high: "H:", low: "L:", feels: "Feels", now: "Now", upd: "Updated",
    dayLen: "Daylight", nightLen: "Night", kmh: "km/h",
    rainSoon: "Rain expected in coming hours", rainDry: "Dry conditions ahead",
    stale: "Live fetch unavailable; showing last saved weather data.",
    privTitle: "Privacy & Security", privIntro: "Your privacy and data security come first:",
    privClose: "Got it",
    privItems: [
      "• Zero hardware access: No access to camera, mic, contacts, messages, or GPS.",
      "• Local preferences: Selected city, language, and theme stay on your device.",
      "• Encrypted connection: All requests use HTTPS with signed tokens."
    ],
  },
};

const HEADER_COLORS = {
  "theme-clear-day": "#0d3d85", "theme-clear-night": "#050a14",
  "theme-partly-day": "#1a467a", "theme-partly-night": "#081020",
  "theme-cloudy": "#243140", "theme-cloudy-night": "#0c1320",
  "theme-drizzle": "#152738", "theme-rain": "#0b1420",
  "theme-heavy-rain": "#08101a", "theme-hail": "#121e2b",
  "theme-storm": "#060911", "theme-snow": "#263d54",
  "theme-sleet": "#1b2c3d", "theme-fog": "#2c3640",
  "theme-dust": "#4d3720", "theme-windstorm": "#1b2530",
  "mode-dark": "#090f18", "mode-light": "#cfd6e0",
};

const FX_PRESETS = [
  { key: "clear-day", label: "آفتابی" }, { key: "clear-night", label: "شب صاف" },
  { key: "partly-day", label: "نیمه‌ابری روز" }, { key: "partly-night", label: "نیمه‌ابری شب" },
  { key: "cloudy", label: "تمام ابری روز" }, { key: "cloudy-night", label: "تمام ابری شب" },
  { key: "drizzle", label: "نم‌نم باران" }, { key: "rain", label: "بارانی" },
  { key: "heavy-rain", label: "بارش شدید" }, { key: "hail", label: "تگرگ" },
  { key: "storm", label: "رعدوبرق" }, { key: "snow", label: "برفی" },
  { key: "sleet", label: "برف و باران" }, { key: "fog", label: "مه‌آلود" },
  { key: "dust", label: "غبارآلود" }, { key: "windstorm", label: "طوفان و گردباد" },
  { key: "real", label: "حالت واقعی" },
];

const QUALITY_OPTIONS = [
  { key: "auto", label: "هوشمند" }, { key: "high", label: "بالا" },
  { key: "medium", label: "متعادل" }, { key: "low", label: "سبک" },
];

let appData = INITIAL_DATA;
let selectedCityId = localStorage.getItem("tf_city") || "shiraz";
let compareCityId = localStorage.getItem("tf_cmp_city") || "marvdasht";
let displayMode = localStorage.getItem("tf_mode") || "dark";
let lang = localStorage.getItem("tf_lang") || "fa";
let activeTab = "today";
let lastThemeCls = "theme-clear-day";
let previewScene = null;
let adminToken = sessionStorage.getItem("tf_adm_tok") || "";
let lastAdminStatus = null;
let lastRenderedTemp = null;
let windJitterTimer = 0;
let baseWindDir = 0;
let baseWindSpeed = 0;
let trackedSession = false;
let historyCache = {};

if (!appData) {
  try {
    const cached = localStorage.getItem("tf_cache");
    if (cached) { appData = JSON.parse(cached); document.getElementById("stale-bar").classList.add("show"); }
  } catch {}
} else if (INITIAL_STALE) {
  document.getElementById("stale-bar").classList.add("show");
}

function T(k) { return (I18N[lang] || I18N.fa)[k] || k; }

/* فرمت امن دمای منفی در هر دو زبان (همیشه LTR ایزوله) */
function fmtTempText(n) {
  const num = Number(n);
  if (Number.isNaN(num)) return "--°";
  return (num < 0 ? "−" : "") + Math.abs(num) + "°";
}
function fmtTempNoDeg(n) {
  const num = Number(n);
  if (Number.isNaN(num)) return "--";
  return (num < 0 ? "−" : "") + Math.abs(num);
}
function makeTempSpan(n) {
  const sp = document.createElement("span");
  sp.className = "t-ltr";
  sp.textContent = fmtTempText(n);
  return sp;
}
function fmtTempPlain(n) {
  const num = Number(n);
  if (Number.isNaN(num)) return "--°";
  return "\\u200E" + (num < 0 ? "-" + Math.abs(num) : String(num)) + "°";
}

function syncTopColor(themeCls) {
  const color = displayMode === "dark" ? HEADER_COLORS["mode-dark"]
    : displayMode === "light" ? HEADER_COLORS["mode-light"]
    : (HEADER_COLORS[themeCls] || "#0d3d85");
  const meta = document.getElementById("meta-theme");
  if (meta) meta.setAttribute("content", color);
  try {
    if (window.Telegram?.WebApp?.setHeaderColor) window.Telegram.WebApp.setHeaderColor(color);
    if (window.Telegram?.WebApp?.setBackgroundColor) window.Telegram.WebApp.setBackgroundColor(color);
  } catch {}
}

function sendVisitTrack() {
  if (trackedSession) return;
  let platform = "web", uid = "", initData = "";
  if (window.Telegram?.WebApp?.initDataUnsafe?.user?.id) {
    platform = "tg"; uid = String(window.Telegram.WebApp.initDataUnsafe.user.id); initData = window.Telegram.WebApp.initData || "";
  } else if (window.Bale?.WebApp?.initDataUnsafe?.user?.id) {
    platform = "bale"; uid = String(window.Bale.WebApp.initDataUnsafe.user.id);
  } else if (IS_BALE_HOST) { platform = "bale"; }
  trackedSession = true;
  fetch("/api/track", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Page-Token": PAGE_TOKEN, ...(initData ? { "X-Tg-Init-Data": initData } : {}) },
    body: JSON.stringify({ platform, uid }),
  }).catch(() => {});
}

function initHostApp() {
  if (window.Telegram?.WebApp) { window.Telegram.WebApp.ready(); window.Telegram.WebApp.expand(); }
  if (window.Bale?.WebApp) {
    window.Bale.WebApp.ready(); window.Bale.WebApp.expand();
    const chLink = document.getElementById("ch-link");
    if (chLink) chLink.href = "https://ble.ir/TatiliFars";
  }
  sendVisitTrack();
}
initHostApp();
setTimeout(sendVisitTrack, 900);

function setNoticeUI(txt) {
  const box = document.getElementById("notice-banner");
  const span = document.getElementById("notice-text");
  if (txt && txt.trim()) { span.textContent = txt.trim(); box.classList.add("show"); }
  else { span.textContent = ""; box.classList.remove("show"); }
}
setNoticeUI(INITIAL_NOTICE);

/* ==================== موتور گرافیک زنده با قطرات واقعی روی شیشه (LCD Glass) ==================== */
const WeatherEngine = (() => {
  const glCanvas = document.getElementById("gl-bg");
  const fxCanvas = document.getElementById("fx-fg");
  const ctx = fxCanvas.getContext("2d", { alpha: true });

  const TIER_CFG = {
    2: { name: "بالا", glScale: 0.7, dprMax: 1.5, density: 1.0, fpsCap: 60, useGl: true },
    1: { name: "متعادل", glScale: 0.46, dprMax: 1.05, density: 0.6, fpsCap: 60, useGl: true },
    0: { name: "سبک", glScale: 0.3, dprMax: 0.85, density: 0.3, fpsCap: 30, useGl: false },
  };

  const SCENE_PARAMS = {
    "clear-day":    { top:[0.05,0.24,0.52], mid:[0.12,0.38,0.72], bot:[0.31,0.58,0.86], cloud:0.12, fog:0.04, sun:0.46, night:0.0, dust:0.0, spd:0.15 },
    "clear-night":  { top:[0.02,0.03,0.08], mid:[0.04,0.08,0.19], bot:[0.09,0.16,0.33], cloud:0.05, fog:0.04, sun:0.00, night:1.0, dust:0.0, spd:0.10 },
    "partly-day":   { top:[0.10,0.27,0.49], mid:[0.20,0.42,0.65], bot:[0.42,0.59,0.77], cloud:0.58, fog:0.08, sun:0.28, night:0.0, dust:0.0, spd:0.22 },
    "partly-night": { top:[0.03,0.06,0.13], mid:[0.07,0.14,0.26], bot:[0.14,0.23,0.39], cloud:0.58, fog:0.08, sun:0.00, night:1.0, dust:0.0, spd:0.20 },
    "cloudy":       { top:[0.14,0.19,0.25], mid:[0.23,0.30,0.39], bot:[0.35,0.43,0.52], cloud:0.94, fog:0.16, sun:0.00, night:0.0, dust:0.0, spd:0.26 },
    "cloudy-night": { top:[0.05,0.08,0.13], mid:[0.10,0.15,0.23], bot:[0.16,0.23,0.34], cloud:0.96, fog:0.14, sun:0.00, night:1.0, dust:0.0, spd:0.24 },
    "drizzle":      { top:[0.08,0.15,0.22], mid:[0.15,0.25,0.34], bot:[0.24,0.36,0.46], cloud:0.78, fog:0.20, sun:0.00, night:0.0, dust:0.0, spd:0.32 },
    "rain":         { top:[0.05,0.09,0.13], mid:[0.09,0.15,0.22], bot:[0.15,0.23,0.32], cloud:0.88, fog:0.24, sun:0.00, night:0.2, dust:0.0, spd:0.42 },
    "heavy-rain":   { top:[0.03,0.06,0.10], mid:[0.07,0.12,0.19], bot:[0.11,0.19,0.28], cloud:0.98, fog:0.30, sun:0.00, night:0.35, dust:0.0, spd:0.55 },
    "hail":         { top:[0.07,0.12,0.17], mid:[0.13,0.20,0.28], bot:[0.21,0.32,0.41], cloud:0.95, fog:0.22, sun:0.00, night:0.2, dust:0.0, spd:0.52 },
    "storm":        { top:[0.02,0.04,0.07], mid:[0.07,0.09,0.15], bot:[0.11,0.15,0.22], cloud:1.00, fog:0.24, sun:0.00, night:0.65, dust:0.0, spd:0.60 },
    "snow":         { top:[0.15,0.24,0.33], mid:[0.26,0.39,0.51], bot:[0.45,0.58,0.70], cloud:0.72, fog:0.28, sun:0.00, night:0.0, dust:0.0, spd:0.20 },
    "sleet":        { top:[0.11,0.17,0.24], mid:[0.18,0.28,0.37], bot:[0.30,0.41,0.51], cloud:0.84, fog:0.26, sun:0.00, night:0.1, dust:0.0, spd:0.36 },
    "fog":          { top:[0.17,0.21,0.25], mid:[0.27,0.33,0.39], bot:[0.41,0.47,0.53], cloud:0.60, fog:0.92, sun:0.00, night:0.0, dust:0.0, spd:0.16 },
    "dust":         { top:[0.30,0.22,0.13], mid:[0.46,0.34,0.20], bot:[0.64,0.50,0.34], cloud:0.48, fog:0.68, sun:0.14, night:0.0, dust:1.0, spd:0.42 },
    "windstorm":    { top:[0.11,0.15,0.19], mid:[0.18,0.24,0.29], bot:[0.29,0.36,0.43], cloud:0.86, fog:0.32, sun:0.00, night:0.15, dust:0.25, spd:0.88 },
  };

  let qualityPref = localStorage.getItem("tf_gfx") || "auto";
  let tier = detectInitialTier();
  let scene = "clear-day";
  let curP = cloneParams(SCENE_PARAMS["clear-day"]);
  let targetP = SCENE_PARAMS["clear-day"];
  let W = window.innerWidth, H = window.innerHeight, dpr = 1;
  let rafId = 0, lastTs = 0, timeSec = 0, running = false;
  let fpsCurrent = 60, fpsAccum = 0, fpsFrames = 0, slowWindows = 0;
  let gl = null, glProg = null, glUni = null, glReady = false;
  let flashVal = 0, flashX = 0.5, nextFlashAt = 3.2;

  let drops = [], glassBeads = [], trails = [], hailStones = [], flakes = [], stars = [], dustGrains = [], windStreaks = [];

  function cloneParams(p) { return { top: p.top.slice(), mid: p.mid.slice(), bot: p.bot.slice(), cloud: p.cloud, fog: p.fog, sun: p.sun, night: p.night, dust: p.dust, spd: p.spd }; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function lerp(a, b, k) { return a + (b - a) * k; }

  function detectInitialTier() {
    if (qualityPref === "high") return 2;
    if (qualityPref === "medium") return 1;
    if (qualityPref === "low") return 0;
    const cores = navigator.hardwareConcurrency || 4;
    const mem = navigator.deviceMemory || 4;
    if (cores <= 2 || mem <= 2) return 0;
    if (IS_BALE_HOST || cores <= 4 || mem <= 4) return 1;
    return 2;
  }

  function initWebGL() {
    try {
      gl = glCanvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
      if (!gl) return;
      const vsSrc = "attribute vec2 a_pos;varying vec2 v_uv;void main(){v_uv=a_pos*0.5+0.5;gl_Position=vec4(a_pos,0.0,1.0);}";
      const fsSrc = [
        "precision mediump float;",
        "varying vec2 v_uv;",
        "uniform float u_t;uniform vec2 u_res;uniform vec3 u_top,u_mid,u_bot;",
        "uniform float u_cloud,u_fog,u_sun,u_night,u_dust,u_spd,u_flash,u_flashX;",
        "float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}",
        "float noise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);}",
        "float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+vec2(17.1,31.7);a*=0.5;}return v;}",
        "void main(){",
        "  vec2 uv=v_uv;float asp=u_res.x/max(u_res.y,1.0);vec2 p=vec2((uv.x-0.5)*asp,uv.y);",
        "  vec3 col=mix(u_bot,u_mid,smoothstep(0.0,0.55,uv.y));col=mix(col,u_top,smoothstep(0.45,1.0,uv.y));",
        "  float t=u_t*u_spd;vec2 cUv=vec2(p.x*1.25-t*0.18,p.y*1.95);",
        "  float c1=fbm(cUv);float c2=fbm(cUv*1.85+vec2(t*0.11,-t*0.04));",
        "  float shade=clamp((fbm(cUv+vec2(0.10,0.14))-c1)*2.4+0.55,0.0,1.0);",
        "  float lowEdge=mix(0.42,0.22,u_cloud);",
        "  float cloudMask=smoothstep(lowEdge,lowEdge+0.42,c1*0.65+c2*0.35)*smoothstep(0.06,0.75,uv.y);",
        "  vec3 dayHi=mix(vec3(0.95,0.97,1.0),vec3(0.68,0.74,0.82),smoothstep(0.5,1.0,u_cloud));",
        "  vec3 dayLo=mix(vec3(0.58,0.68,0.80),vec3(0.30,0.36,0.45),smoothstep(0.5,1.0,u_cloud));",
        "  vec3 cloudCol=mix(mix(dayLo,dayHi,shade),mix(vec3(0.10,0.15,0.24),vec3(0.42,0.52,0.68),shade),u_night);",
        "  cloudCol=mix(cloudCol,vec3(0.80,0.64,0.45),u_dust*0.75);",
        "  col=mix(col,cloudCol,cloudMask*u_cloud*mix(0.60,0.74,u_night));",
        "  if(u_sun>0.01){vec2 sp=vec2(0.42*asp,1.02);float sd=length(p-sp);col+=vec3(1.0,0.93,0.76)*(exp(-sd*2.4)*0.22+exp(-sd*6.5)*0.14)*u_sun;}",
        "  if(u_fog>0.05){float fg=fbm(vec2(p.x*1.1+u_t*0.03,uv.y*1.7));col=mix(col,mix(vec3(0.76,0.81,0.86),vec3(0.76,0.60,0.40),u_dust),(0.18+fg*0.52)*smoothstep(0.92,0.04,uv.y)*u_fog);}",
        "  if(u_flash>0.01){vec2 lp=vec2((u_flashX-0.5)*asp,0.82);col+=vec3(0.78,0.89,1.0)*exp(-length(p-lp)*2.2)*(0.55+0.45*cloudMask)*u_flash*0.85;}",
        "  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);",
        "}"
      ].join("\\n");
      function compile(type, src) { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null; }
      const vs = compile(gl.VERTEX_SHADER, vsSrc), fs = compile(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return;
      glProg = gl.createProgram(); gl.attachShader(glProg, vs); gl.attachShader(glProg, fs); gl.linkProgram(glProg);
      if (!gl.getProgramParameter(glProg, gl.LINK_STATUS)) return;
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(glProg, "a_pos"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      glUni = {
        t: gl.getUniformLocation(glProg, "u_t"), res: gl.getUniformLocation(glProg, "u_res"),
        top: gl.getUniformLocation(glProg, "u_top"), mid: gl.getUniformLocation(glProg, "u_mid"), bot: gl.getUniformLocation(glProg, "u_bot"),
        cloud: gl.getUniformLocation(glProg, "u_cloud"), fog: gl.getUniformLocation(glProg, "u_fog"), sun: gl.getUniformLocation(glProg, "u_sun"),
        night: gl.getUniformLocation(glProg, "u_night"), dust: gl.getUniformLocation(glProg, "u_dust"), spd: gl.getUniformLocation(glProg, "u_spd"),
        flash: gl.getUniformLocation(glProg, "u_flash"), flashX: gl.getUniformLocation(glProg, "u_flashX"),
      };
      glReady = true;
    } catch { glReady = false; }
  }

  function applyTierClasses() {
    document.body.classList.toggle("gfx-high", tier === 2);
    glCanvas.style.display = (glReady && TIER_CFG[tier].useGl && displayMode === "sky") ? "block" : "none";
  }

  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    const cfg = TIER_CFG[tier];
    dpr = Math.min(window.devicePixelRatio || 1, cfg.dprMax);
    fxCanvas.width = Math.max(1, Math.floor(W * dpr));
    fxCanvas.height = Math.max(1, Math.floor(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (glReady && cfg.useGl) {
      glCanvas.width = Math.max(64, Math.floor(W * cfg.glScale));
      glCanvas.height = Math.max(64, Math.floor(H * cfg.glScale));
      gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    }
  }

  /* رسم قطره شیشه‌ای واقعی با شکست نور و درخشش سطح ال‌سی‌دی */
  function drawGlassDroplet(x, y, rx, ry, alpha, isLight) {
    ctx.save();
    ctx.translate(x, y);
    /* سایه ریز زیر قطره */
    ctx.fillStyle = isLight ? "rgba(15,23,42," + (alpha * 0.24).toFixed(2) + ")" : "rgba(0,0,0," + (alpha * 0.36).toFixed(2) + ")";
    ctx.beginPath();
    ctx.ellipse(0.8, 1.8, rx * 1.05, ry * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();

    /* بدنه شفاف قطره با گرادیان شکست نور */
    const grad = ctx.createRadialGradient(-rx * 0.25, -ry * 0.3, 0.2, 0, ry * 0.2, Math.max(rx, ry) * 1.15);
    if (isLight) {
      grad.addColorStop(0, "rgba(255,255,255," + (alpha * 0.85).toFixed(2) + ")");
      grad.addColorStop(0.55, "rgba(203,213,225," + (alpha * 0.28).toFixed(2) + ")");
      grad.addColorStop(1, "rgba(71,85,105," + (alpha * 0.45).toFixed(2) + ")");
    } else {
      grad.addColorStop(0, "rgba(255,255,255," + (alpha * 0.65).toFixed(2) + ")");
      grad.addColorStop(0.55, "rgba(148,163,184," + (alpha * 0.16).toFixed(2) + ")");
      grad.addColorStop(1, "rgba(226,232,240," + (alpha * 0.38).toFixed(2) + ")");
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    /* هلال درخشش پایین قطره (Refraction caustic) */
    ctx.strokeStyle = "rgba(255,255,255," + (alpha * 0.78).toFixed(2) + ")";
    ctx.lineWidth = Math.max(0.7, rx * 0.18);
    ctx.beginPath();
    ctx.arc(0, 0, rx * 0.72, Math.PI * 0.18, Math.PI * 0.82);
    ctx.stroke();

    /* نقطه نورانی بالا-چپ */
    ctx.fillStyle = "rgba(255,255,255," + Math.min(0.95, alpha * 1.15).toFixed(2) + ")";
    ctx.beginPath();
    ctx.arc(-rx * 0.32, -ry * 0.34, Math.max(0.8, rx * 0.22), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function createDrop(randomY, mode) {
    const depth = rand(0.35, 1.0);
    const isHeavy = mode === "heavy-rain" || mode === "storm";
    const speed = mode === "drizzle" ? rand(260, 400) : isHeavy ? rand(760, 1080) : rand(480, 720);
    return {
      x: rand(-W * 0.1, W * 1.15), y: randomY ? rand(-H * 0.2, H) : rand(-H * 0.3, -15),
      vy: speed * (0.65 + depth * 0.45), vx: -speed * (isHeavy ? 0.17 : 0.09),
      len: (isHeavy ? 26 : 16) * depth, w: 0.75 + depth * 0.6, alpha: rand(0.15, 0.42) * depth,
    };
  }

  function initParticles(newScene) {
    scene = newScene;
    targetP = SCENE_PARAMS[newScene] || SCENE_PARAMS["clear-day"];
    const d = TIER_CFG[tier].density;
    drops = []; glassBeads = []; trails = []; hailStones = []; flakes = []; stars = []; dustGrains = []; windStreaks = [];
    flashVal = 0; nextFlashAt = rand(2.2, 4.8);

    if (["drizzle", "rain", "heavy-rain", "storm", "sleet"].includes(scene)) {
      const rc = Math.max(12, Math.round((scene === "heavy-rain" ? 86 : scene === "storm" ? 76 : 48) * d));
      for (let i = 0; i < rc; i++) drops.push(createDrop(true, scene === "sleet" ? "rain" : scene));

      /* قطرات واقعی روی شیشه ال‌سی‌دی (بعضی ثابت و ریز، بعضی درشت و سر‌خورنده با رد خیس) */
      const bc = Math.max(10, Math.round((scene === "heavy-rain" || scene === "storm" ? 30 : 22) * d));
      for (let i = 0; i < bc; i++) {
        const big = i < Math.max(4, Math.round(bc * 0.32));
        glassBeads.push({
          x: rand(14, W - 14), y: rand(16, H - 30),
          rx: big ? rand(4.0, 6.8) : rand(1.6, 3.4),
          ry: big ? rand(5.2, 8.6) : rand(1.8, 3.8),
          vy: big ? rand(26, 68) : 0,
          big, wobble: rand(0, 6.28), pauseT: rand(0, 2.5), trailAcc: 0,
          alpha: big ? rand(0.55, 0.85) : rand(0.32, 0.62),
        });
      }
    }
    if (scene === "hail") {
      const hc = Math.max(14, Math.round(44 * d));
      for (let i = 0; i < hc; i++) hailStones.push({ x: rand(0, W), y: rand(-H * 0.2, H), vx: -rand(90, 170), vy: rand(640, 920), r: rand(2.4, 4.6), bounced: false, alpha: rand(0.55, 0.9) });
    }
    if (scene === "snow" || scene === "sleet") {
      const fc = Math.max(14, Math.round(52 * d));
      for (let i = 0; i < fc; i++) flakes.push({ x: rand(0, W), y: rand(0, H), r: rand(1.6, 4.4), vy: rand(24, 62), sway: rand(10, 26), phase: rand(0, 6.28), alpha: rand(0.35, 0.85) });
    }
    if (scene === "clear-night" || scene === "partly-night") {
      const sc = Math.max(14, Math.round(46 * d));
      for (let i = 0; i < sc; i++) stars.push({ x: rand(0, W), y: rand(0, H * 0.52), r: rand(0.7, 1.8), phase: rand(0, 6.28), spd: rand(0.6, 1.8), base: rand(0.25, 0.82) });
    }
    if (scene === "dust" || scene === "windstorm") {
      const gc = Math.max(12, Math.round(36 * d));
      for (let i = 0; i < gc; i++) dustGrains.push({ x: rand(0, W), y: rand(0, H), vx: scene === "windstorm" ? rand(240, 440) : rand(80, 160), vy: rand(-20, 25), r: rand(1, 2), alpha: rand(0.2, 0.48) });
    }
    if (scene === "windstorm") {
      const wc = Math.max(6, Math.round(14 * d));
      for (let i = 0; i < wc; i++) windStreaks.push({ x: rand(-W * 0.3, W), y: rand(H * 0.1, H * 0.85), len: rand(80, 150), vx: rand(340, 560), amp: rand(14, 30), phase: rand(0, 6.28), alpha: rand(0.14, 0.30) });
    }
  }

  function loop(ts) {
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    if (!lastTs) { lastTs = ts; return; }
    const rawDt = (ts - lastTs) / 1000;
    if (rawDt < (1 / TIER_CFG[tier].fpsCap) * 0.85) return;
    lastTs = ts;
    const dt = Math.min(rawDt, 0.05);
    timeSec += dt;

    if (qualityPref === "auto" && rawDt > 0 && rawDt < 0.25) {
      fpsAccum += rawDt; fpsFrames += 1;
      if (fpsAccum >= 1.8) {
        fpsCurrent = Math.round(fpsFrames / fpsAccum);
        fpsAccum = 0; fpsFrames = 0;
        if (fpsCurrent < 34 && tier > 0) {
          slowWindows += 1;
          if (slowWindows >= 2) { slowWindows = 0; tier -= 1; applyTierClasses(); resize(); initParticles(scene); }
        } else slowWindows = 0;
      }
    }

    const k = Math.min(1, dt * 3.5);
    for (let i = 0; i < 3; i++) {
      curP.top[i] = lerp(curP.top[i], targetP.top[i], k);
      curP.mid[i] = lerp(curP.mid[i], targetP.mid[i], k);
      curP.bot[i] = lerp(curP.bot[i], targetP.bot[i], k);
    }
    curP.cloud = lerp(curP.cloud, targetP.cloud, k);
    curP.fog = lerp(curP.fog, targetP.fog, k);
    curP.sun = lerp(curP.sun, targetP.sun, k);
    curP.night = lerp(curP.night, targetP.night, k);
    curP.dust = lerp(curP.dust, targetP.dust, k);
    curP.spd = lerp(curP.spd, targetP.spd, k);

    if (scene === "storm") {
      nextFlashAt -= dt;
      if (nextFlashAt <= 0) { flashVal = 1.0; flashX = rand(0.2, 0.8); nextFlashAt = rand(4.5, 9.0); }
      if (flashVal > 0) flashVal = Math.max(0, flashVal - dt * 2.8);
    } else flashVal = 0;

    if (glReady && TIER_CFG[tier].useGl && displayMode === "sky") {
      gl.useProgram(glProg);
      gl.uniform1f(glUni.t, timeSec); gl.uniform2f(glUni.res, glCanvas.width, glCanvas.height);
      gl.uniform3fv(glUni.top, curP.top); gl.uniform3fv(glUni.mid, curP.mid); gl.uniform3fv(glUni.bot, curP.bot);
      gl.uniform1f(glUni.cloud, curP.cloud); gl.uniform1f(glUni.fog, curP.fog); gl.uniform1f(glUni.sun, curP.sun);
      gl.uniform1f(glUni.night, curP.night); gl.uniform1f(glUni.dust, curP.dust); gl.uniform1f(glUni.spd, curP.spd);
      gl.uniform1f(glUni.flash, flashVal); gl.uniform1f(glUni.flashX, flashX);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    ctx.clearRect(0, 0, W, H);
    const isLight = displayMode === "light";

    if (drops.length) {
      ctx.lineCap = "round";
      for (let i = 0; i < drops.length; i++) {
        const d = drops[i];
        d.x += d.vx * dt; d.y += d.vy * dt;
        if (d.y > H + 20 || d.x < -40) { drops[i] = createDrop(false, scene); continue; }
        ctx.strokeStyle = isLight ? "rgba(51,78,104," + (d.alpha * 0.42).toFixed(2) + ")" : "rgba(219,239,254," + d.alpha.toFixed(2) + ")";
        ctx.lineWidth = d.w;
        ctx.beginPath(); ctx.moveTo(d.x - (d.vx / d.vy) * d.len, d.y - d.len); ctx.lineTo(d.x, d.y); ctx.stroke();
      }
    }

    /* رد خیس پشت قطرات سر‌خورنده روی شیشه */
    for (let i = trails.length - 1; i >= 0; i--) {
      const tr = trails[i];
      tr.life -= dt;
      if (tr.life <= 0) { trails.splice(i, 1); continue; }
      const a = (tr.life / tr.maxLife) * 0.35;
      drawGlassDroplet(tr.x, tr.y, tr.r, tr.r * 1.1, a, isLight);
    }

    /* قطرات شیشه‌ای روی صفحه */
    if (glassBeads.length) {
      for (let i = 0; i < glassBeads.length; i++) {
        const b = glassBeads[i];
        if (b.big) {
          b.pauseT -= dt;
          if (b.pauseT <= 0) {
            const stepY = b.vy * dt * (0.75 + 0.45 * Math.sin(timeSec * 3 + b.wobble));
            b.y += stepY;
            b.x += Math.sin(timeSec * 2.2 + b.wobble) * 5 * dt;
            b.trailAcc += stepY;
            if (b.trailAcc > 16 && trails.length < 45) {
              b.trailAcc = 0;
              trails.push({ x: b.x + rand(-1, 1), y: b.y - b.ry, r: rand(1.1, 2.0), life: 2.2, maxLife: 2.2 });
            }
            if (Math.random() < dt * 0.35) b.pauseT = rand(0.4, 1.4);
          }
          if (b.y > H + 16) { b.y = -12; b.x = rand(18, W - 18); b.pauseT = rand(0.2, 1.2); }
        }
        drawGlassDroplet(b.x, b.y, b.rx, b.ry, b.alpha, isLight);
      }
    }

    if (hailStones.length) {
      for (let i = 0; i < hailStones.length; i++) {
        const h = hailStones[i];
        if (h.bounced) h.vy += 980 * dt;
        h.x += h.vx * dt; h.y += h.vy * dt;
        if (!h.bounced && h.y >= H - 24) {
          h.y = H - 24; h.vy = -rand(180, 320); h.vx = rand(-90, 90); h.bounced = true;
        }
        if (h.y > H + 16 || h.x < -30 || h.x > W + 30) {
          h.x = rand(0, W * 1.1); h.y = rand(-80, -10); h.vx = -rand(90, 170); h.vy = rand(640, 920); h.bounced = false;
        }
        drawGlassDroplet(h.x, h.y, h.r, h.r, h.alpha, isLight);
      }
    }

    if (flakes.length) {
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.vy * dt;
        const sx = f.x + Math.sin(timeSec + f.phase) * f.sway;
        if (f.y > H + 14) { f.y = -12; f.x = rand(0, W); }
        const rg = ctx.createRadialGradient(sx, f.y, 0.2, sx, f.y, f.r * 1.4);
        rg.addColorStop(0, isLight ? "rgba(100,116,139," + (f.alpha * 0.55).toFixed(2) + ")" : "rgba(255,255,255," + f.alpha.toFixed(2) + ")");
        rg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(sx, f.y, f.r * 1.4, 0, Math.PI * 2); ctx.fill();
      }
    }

    if (stars.length && !isLight) {
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const tw = 0.35 + 0.65 * Math.sin(timeSec * s.spd + s.phase);
        ctx.fillStyle = "rgba(255,251,235," + (s.base * tw).toFixed(2) + ")";
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
      }
    }

    if (windStreaks.length) {
      ctx.lineCap = "round";
      for (let i = 0; i < windStreaks.length; i++) {
        const w = windStreaks[i];
        w.x += w.vx * dt;
        if (w.x - w.len > W + 40) { w.x = -w.len - rand(20, 100); w.y = rand(H * 0.1, H * 0.85); }
        ctx.strokeStyle = isLight ? "rgba(71,85,105," + (w.alpha * 0.6).toFixed(2) + ")" : "rgba(226,232,240," + w.alpha.toFixed(2) + ")";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(w.x, w.y + Math.sin(w.x * 0.02 + w.phase) * w.amp);
        ctx.lineTo(w.x - w.len, w.y + Math.sin((w.x - w.len) * 0.02 + w.phase) * w.amp);
        ctx.stroke();
      }
    }

    if (dustGrains.length) {
      for (let i = 0; i < dustGrains.length; i++) {
        const g = dustGrains[i];
        g.x += g.vx * dt; g.y += g.vy * dt;
        if (g.x > W + 12) { g.x = -12; g.y = rand(0, H); }
        ctx.fillStyle = "rgba(254,240,199," + g.alpha.toFixed(2) + ")";
        ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  initWebGL(); applyTierClasses(); resize();
  window.addEventListener("resize", () => { resize(); initParticles(scene); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { running = false; if (rafId) cancelAnimationFrame(rafId); }
    else { running = true; lastTs = 0; rafId = requestAnimationFrame(loop); }
  });
  running = true; rafId = requestAnimationFrame(loop);

  return {
    setScene: initParticles,
    setQuality(pref) { qualityPref = pref; try { localStorage.setItem("tf_gfx", pref); } catch {} tier = detectInitialTier(); applyTierClasses(); resize(); initParticles(scene); },
    syncMode: applyTierClasses,
    getInfo() { return { pref: qualityPref, tierName: TIER_CFG[tier].name, fps: fpsCurrent, webgl: glReady && TIER_CFG[tier].useGl }; },
  };
})();

/* ==================== مدیریت تب‌ها و شیت‌های تفکیک‌شده ==================== */
function switchTab(tabName) {
  activeTab = tabName;
  document.querySelectorAll(".tab-view").forEach((el) => el.classList.toggle("active", el.id === "tab-" + tabName));
  document.querySelectorAll(".nav-btn").forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tabName));
  document.getElementById("compact-header").classList.toggle("show", tabName !== "today");
  window.scrollTo({ top: 0, behavior: "smooth" });
}
document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));

const citySheet = document.getElementById("city-sheet");
const menuSheet = document.getElementById("menu-sheet");
document.getElementById("open-city-picker").addEventListener("click", () => citySheet.classList.add("open"));
document.getElementById("city-close-x").addEventListener("click", () => citySheet.classList.remove("open"));
citySheet.addEventListener("click", (e) => { if (e.target === citySheet) citySheet.classList.remove("open"); });

document.getElementById("menu-open-btn").addEventListener("click", () => { menuSheet.classList.add("open"); renderCompare(); });
document.getElementById("menu-close-x").addEventListener("click", () => menuSheet.classList.remove("open"));
menuSheet.addEventListener("click", (e) => { if (e.target === menuSheet) menuSheet.classList.remove("open"); });

function applyLanguageUI() {
  document.documentElement.lang = lang;
  document.documentElement.dir = T("dir");
  document.querySelectorAll("[data-lang]").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang));
  document.getElementById("report-btn-txt").textContent = T("copyReport");
  document.getElementById("lbl-brief").textContent = T("briefTitle");
  document.getElementById("lbl-hourly").textContent = T("hourly");
  document.getElementById("lbl-hourly-sub").textContent = T("hourlySub");
  document.getElementById("lbl-daily").textContent = T("daily");
  document.getElementById("lbl-daily-sub").textContent = T("dailySub");
  document.getElementById("lbl-aqi-card").textContent = T("aqiCard");
  document.getElementById("lbl-30d-title").textContent = T("h30Title");
  document.getElementById("lbl-30d-cta").textContent = T("h30Cta");
  document.getElementById("lbl-30d-sub").textContent = T("h30Sub");
  document.getElementById("lbl-hum").textContent = T("hum");
  document.getElementById("lbl-aqi").textContent = T("aqi");
  document.getElementById("lbl-pop").textContent = T("pop");
  document.getElementById("lbl-pop-sub").textContent = T("popSub");
  document.getElementById("lbl-precip").textContent = T("precip");
  document.getElementById("lbl-precip-sub").textContent = T("precipSub");
  document.getElementById("lbl-press").textContent = T("press");
  document.getElementById("lbl-cloud").textContent = T("cloud");
  document.getElementById("lbl-cloud-sub").textContent = T("cloudSub");
  document.getElementById("lbl-wind").textContent = T("wind");
  document.getElementById("lbl-daylight").textContent = T("daylight");
  document.getElementById("lbl-umb-q").textContent = T("umbQ");
  document.getElementById("lbl-sr").textContent = T("sr");
  document.getElementById("lbl-ss").textContent = T("ss");
  document.getElementById("lbl-golden").textContent = T("golden");
  document.getElementById("lbl-golden-sub").textContent = T("goldenSub");
  document.getElementById("lbl-blue").textContent = T("blue");
  document.getElementById("lbl-blue-sub").textContent = T("blueSub");
  document.getElementById("lbl-moon").textContent = T("moon");
  document.getElementById("lbl-pick-city").textContent = T("pickCity");
  document.getElementById("lbl-settings").textContent = T("settings");
  document.getElementById("lbl-theme-sec").textContent = T("themeSec");
  document.getElementById("m-btn-sky").textContent = T("sky");
  document.getElementById("m-btn-light").textContent = T("light");
  document.getElementById("m-btn-dark").textContent = T("dark");
  document.getElementById("lbl-cmp-sec").textContent = T("cmpSec");
  document.getElementById("lbl-menu-30d").textContent = T("menu30d");
  document.getElementById("lbl-menu-ch").textContent = T("menuCh");
  document.getElementById("lbl-menu-priv").textContent = T("menuPriv");
  document.getElementById("stale-txt").textContent = T("stale");
  document.getElementById("priv-title").textContent = T("privTitle");
  document.getElementById("priv-intro").textContent = T("privIntro");
  document.getElementById("privacy-close").textContent = T("privClose");
  const pl = document.getElementById("priv-list");
  pl.textContent = "";
  T("privItems").forEach((line) => { const li = document.createElement("li"); li.textContent = line; pl.appendChild(li); });
}

document.querySelectorAll("[data-lang]").forEach((b) => {
  b.addEventListener("click", () => {
    lang = b.dataset.lang;
    try { localStorage.setItem("tf_lang", lang); } catch {}
    applyLanguageUI();
    if (appData) { buildCityMenu(); renderCity(selectedCityId); }
  });
});

function applyDisplayMode() {
  document.body.classList.remove("mode-dark", "mode-light");
  if (displayMode === "dark") document.body.classList.add("mode-dark");
  else if (displayMode === "light") document.body.classList.add("mode-light");
  document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("active", b.dataset.mode === displayMode));
  syncTopColor(lastThemeCls);
  WeatherEngine.syncMode();
}
document.querySelectorAll("[data-mode]").forEach((b) => {
  b.addEventListener("click", () => {
    displayMode = b.dataset.mode;
    try { localStorage.setItem("tf_mode", displayMode); } catch {}
    applyDisplayMode();
  });
});
applyLanguageUI();
applyDisplayMode();

function windDirLabel(deg) {
  const dirsFa = ["شمالی", "شمال‌شرقی", "شرقی", "جنوب‌شرقی", "جنوبی", "جنوب‌غربی", "غربی", "شمال‌غربی"];
  const dirsEn = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const idx = Math.round(((deg % 360) / 45)) % 8;
  return lang === "en" ? dirsEn[idx] : dirsFa[idx];
}

function getClothingTip(c, sceneKey) {
  if (lang === "en") {
    if (sceneKey === "hail") return "Hail alert — stay indoors";
    if (sceneKey === "windstorm") return "High wind — take caution";
    if (["rain", "heavy-rain", "storm", "drizzle"].includes(sceneKey)) return "Carry an umbrella & raincoat";
    if (sceneKey === "snow" || sceneKey === "sleet" || c.feels <= 4) return "Heavy coat & warm layers";
    if (c.feels <= 12) return "Jacket or warm hoodie";
    if (c.feels <= 20) return "Light long-sleeve wear";
    if (c.feels <= 28) return "Breathable light clothing";
    return "Light clothes & sunglasses";
  }
  if (sceneKey === "hail") return "مراقب تگرگ باشید؛ در فضای سرپوشیده بمانید";
  if (sceneKey === "windstorm") return "طوفان باد؛ احتیاط در فضای باز";
  if (sceneKey === "heavy-rain" || sceneKey === "storm") return "بارش شدید؛ چتر و کفش ضدآب";
  if (sceneKey === "rain" || sceneKey === "drizzle") return "چتر و بارانی همراه داشته باشید";
  if (sceneKey === "sleet" || sceneKey === "snow" || c.feels <= 4) return "کاپشن و لباس گرم بپوشید";
  if (c.feels <= 12) return "ژاکت یا هودی گرم مناسب است";
  if (c.feels <= 20) return "لباس آستین‌بلند سبک";
  if (c.feels <= 28) return "لباس نخی و خنک";
  return "لباس خنک و عینک آفتابی";
}

function getWeatherSvg(type, cls) {
  const cl = '<path d="M18 39h27a10 10 0 0 0 1.3-19.9A14 14 0 0 0 19 16 11.5 11.5 0 0 0 18 39z" fill="url(#g-cl-l)"/>';
  const cd = '<path d="M18 39h27a10 10 0 0 0 1.3-19.9A14 14 0 0 0 19 16 11.5 11.5 0 0 0 18 39z" fill="url(#g-cl-d)"/>';
  const sun = '<circle cx="32" cy="32" r="14" fill="url(#g-sun)"/>';
  const moon = '<path d="M38 14a16 16 0 1 0 14 23.6A13 13 0 0 1 38 14z" fill="url(#g-moon)"/>';
  const sunC = '<circle cx="43" cy="21" r="10.5" fill="url(#g-sun)"/>';
  const moonC = '<path d="M45 11a10 10 0 1 0 9 14.5A8.5 8.5 0 0 1 45 11z" fill="url(#g-moon)"/>';
  const svgs = {
    "clear-day": sun, "clear-night": moon, "partly-day": sunC + cl, "partly-night": moonC + cl,
    "cloudy": cl, "cloudy-night": cd,
    "drizzle": sunC + cl + '<g stroke="url(#g-rn)" stroke-width="2.4" stroke-linecap="round"><line x1="24" y1="44" x2="21" y2="51"/><line x1="34" y1="44" x2="31" y2="51"/><line x1="44" y1="44" x2="41" y2="51"/></g>',
    "rain": cd + '<g stroke="url(#g-rn)" stroke-width="2.6" stroke-linecap="round"><line x1="22" y1="44" x2="18" y2="54"/><line x1="32" y1="44" x2="28" y2="56"/><line x1="42" y1="44" x2="38" y2="54"/></g>',
    "heavy-rain": cd + '<g stroke="url(#g-rn)" stroke-width="2.8" stroke-linecap="round"><line x1="19" y1="43" x2="14" y2="56"/><line x1="28" y1="43" x2="23" y2="58"/><line x1="37" y1="43" x2="32" y2="56"/><line x1="46" y1="43" x2="41" y2="58"/></g>',
    "hail": cd + '<g fill="#E0F2FE"><polygon points="22,45 25,49 22,53 19,49"/><polygon points="33,47 36,51 33,55 30,51"/><polygon points="44,45 47,49 44,53 41,49"/></g>',
    "storm": cd + '<polygon points="33,38 25,50 32,50 29,59 41,46 34,46" fill="url(#g-bt)"/>',
    "snow": cl + '<g fill="#E2E8F0"><circle cx="23" cy="47" r="2.4"/><circle cx="33" cy="52" r="2.6"/><circle cx="43" cy="47" r="2.4"/></g>',
    "sleet": cd + '<g stroke="url(#g-rn)" stroke-width="2.4" stroke-linecap="round"><line x1="23" y1="44" x2="20" y2="53"/><line x1="41" y1="44" x2="38" y2="53"/></g><circle cx="31" cy="51" r="2.6" fill="#E2E8F0"/>',
    "fog": cl + '<g stroke="#94A3B8" stroke-width="2.6" stroke-linecap="round"><line x1="16" y1="45" x2="48" y2="45"/><line x1="20" y1="51" x2="44" y2="51"/></g>',
    "dust": '<g stroke="#F59E0B" stroke-width="2.8" stroke-linecap="round"><path d="M14 25h28"/><path d="M12 34h36"/><path d="M18 43h22"/></g>',
    "windstorm": '<g stroke="#CBD5E1" stroke-width="2.8" stroke-linecap="round" fill="none"><path d="M12 24h28a6 6 0 1 0-6-6"/><path d="M10 34h38a6 6 0 1 1-6 6"/><path d="M16 44h20"/></g>',
  };
  return '<svg class="' + cls + '" viewBox="0 0 64 64" fill="none">' + (svgs[type] || svgs["clear-day"]) + '</svg>';
}

function decodeWeather(code, isDay, aqi, wind) {
  const en = lang === "en";
  if ([96, 99].includes(code)) return { label: en ? "Hail & Showers" : "تگرگ و رگبار", iconType: "hail", scene: "hail" };
  if (code === 95) return { label: en ? "Thunderstorm" : "رعدوبرق و رگبار", iconType: "storm", scene: "storm" };
  if ([65, 82].includes(code)) return { label: en ? "Heavy Rain" : "بارش شدید", iconType: "heavy-rain", scene: "heavy-rain" };
  if ([56, 57, 66, 67].includes(code)) return { label: en ? "Sleet" : "برف و باران", iconType: "sleet", scene: "sleet" };
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: en ? "Snow" : "برفی", iconType: "snow", scene: "snow" };
  if ([51, 53, 55].includes(code)) return { label: en ? "Drizzle" : "نم‌نم باران", iconType: "drizzle", scene: "drizzle" };
  if ([61, 63, 80, 81].includes(code)) return { label: en ? "Rain" : "بارانی", iconType: "rain", scene: "rain" };
  if ((wind || 0) >= 48) return { label: en ? "Windstorm" : "طوفان باد", iconType: "windstorm", scene: "windstorm" };
  if ([45, 48].includes(code)) return { label: en ? "Foggy" : "مه‌آلود", iconType: "fog", scene: "fog" };
  if (aqi >= 150) return { label: en ? "Dusty" : "غبارآلود", iconType: "dust", scene: "dust" };
  if (code === 3) return { label: en ? "Overcast" : "تمام ابری", iconType: isDay ? "cloudy" : "cloudy-night", scene: isDay ? "cloudy" : "cloudy-night" };
  if (code === 1 || code === 2) return { label: en ? "Partly Cloudy" : "نیمه‌ابری", iconType: isDay ? "partly-day" : "partly-night", scene: isDay ? "partly-day" : "partly-night" };
  return { label: isDay ? (en ? "Clear & Sunny" : "صاف و آفتابی") : (en ? "Clear Night" : "صاف و پرستاره"), iconType: isDay ? "clear-day" : "clear-night", scene: isDay ? "clear-day" : "clear-night" };
}

function aqiMeta(aqi) {
  const en = lang === "en";
  if (aqi <= 50) return { label: en ? "Good" : "پاک", color: "#22c55e" };
  if (aqi <= 100) return { label: en ? "Moderate" : "قابل قبول", color: "#eab308" };
  if (aqi <= 150) return { label: en ? "Sensitive" : "ناسالم (حساس)", color: "#f97316" };
  if (aqi <= 200) return { label: en ? "Unhealthy" : "ناسالم", color: "#ef4444" };
  return { label: en ? "Very Unhealthy" : "بسیار ناسالم", color: "#a855f7" };
}

function startWindCompass(deg, speed) {
  baseWindDir = deg || 0; baseWindSpeed = speed || 0;
  const arrow = document.getElementById("m-warrow");
  arrow.style.transform = "rotate(" + baseWindDir + "deg)";
  clearInterval(windJitterTimer);
  windJitterTimer = setInterval(() => {
    if (document.hidden) return;
    const amp = Math.min(9, Math.max(1.5, baseWindSpeed * 0.25));
    arrow.style.transform = "rotate(" + (baseWindDir + (Math.random() - 0.5) * 2 * amp).toFixed(1) + "deg)";
  }, 1800);
}

function addMinutesToHHMM(hhmm, deltaMin) {
  const parts = String(hhmm || "17:00").split(":").map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0])) return "--:--";
  let total = ((parts[0] * 60 + parts[1] + deltaMin) % 1440 + 1440) % 1440;
  return String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
}

function formatDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return lang === "en" ? (h + "h " + m + "m") : (h + " ساعت و " + m + " دقیقه");
}

function computeMoonPhase() {
  const synodic = 29.53058867;
  const knownNewMoon = Date.UTC(2026, 11, 9, 6, 21, 0);
  const days = ((Date.now() - knownNewMoon) / 86400000) % synodic;
  const age = days < 0 ? days + synodic : days;
  const phase = age / synodic;
  const illum = Math.round(((1 - Math.cos(phase * 2 * Math.PI)) / 2) * 100);
  const daysToFull = Math.round((14.765 - age + synodic) % synodic);
  const en = lang === "en";
  let name = en ? "New Moon" : "ماه نو";
  if (phase < 0.03 || phase > 0.97) name = en ? "New Moon" : "ماه نو (محاق)";
  else if (phase < 0.22) name = en ? "Waxing Crescent" : "هلال افزاینده";
  else if (phase < 0.28) name = en ? "First Quarter" : "تربیع اول";
  else if (phase < 0.47) name = en ? "Waxing Gibbous" : "محدب افزاینده";
  else if (phase < 0.53) name = en ? "Full Moon" : "ماه کامل (بدر)";
  else if (phase < 0.72) name = en ? "Waning Gibbous" : "محدب کاهنده";
  else if (phase < 0.78) name = en ? "Last Quarter" : "تربیع آخر";
  else name = en ? "Waning Crescent" : "هلال کاهنده";
  return { name, illum, daysToFull, phase };
}

/* ==================== نمودار تعاملی ۳۰ روز گذشته واقعی ==================== */
const histModal = document.getElementById("hist-modal");
document.getElementById("h30-close-x").addEventListener("click", () => histModal.classList.remove("open"));
histModal.addEventListener("click", (e) => { if (e.target === histModal) histModal.classList.remove("open"); });

function renderHistoryModal(hData, selectedIdx) {
  const days = hData.days || [];
  if (!days.length) return;
  const idx = typeof selectedIdx === "number" ? selectedIdx : days.length - 1;
  const en = lang === "en";

  document.getElementById("h30-title").textContent = (en ? "Last 30 days • " : "روند ۳۰ روز گذشته • ") + (en ? hData.cityEn : hData.cityFa);
  const anomSign = hData.avgAnom > 0 ? "+" : "";
  document.getElementById("h30-sub").textContent = (en ? "Avg anomaly: " : "میانگین انحراف: ") + anomSign + hData.avgAnom + "°";

  const minT = Math.min(...days.map((d) => d.lo)) - 2;
  const maxT = Math.max(...days.map((d) => d.hi)) + 2;
  const spanT = Math.max(1, maxT - minT);
  const W = 340, H = 165, padL = 28, padR = 10, padT = 14, padB = 22;
  const cw = W - padL - padR, ch = H - padT - padB;
  const xOf = (i) => padL + (i / Math.max(1, days.length - 1)) * cw;
  const yOf = (t) => padT + (1 - (t - minT) / spanT) * ch;

  const hiPts = days.map((d, i) => xOf(i).toFixed(1) + "," + yOf(d.hi).toFixed(1)).join(" ");
  const loPts = days.map((d, i) => xOf(i).toFixed(1) + "," + yOf(d.lo).toFixed(1)).join(" ");
  const areaPts = hiPts + " " + days.slice().reverse().map((d, ri) => xOf(days.length - 1 - ri).toFixed(1) + "," + yOf(d.lo).toFixed(1)).join(" ");
  const usualY = yOf(hData.usualHigh).toFixed(1);
  const selD = days[idx];
  const selX = xOf(idx).toFixed(1);
  const selY = yOf(selD.hi).toFixed(1);

  const maxPr = Math.max(5, ...days.map((d) => d.pr));
  let barsSvg = "";
  days.forEach((d, i) => {
    if (d.pr > 0) {
      const bh = Math.max(3, (d.pr / maxPr) * 28);
      barsSvg += '<rect x="' + (xOf(i) - 2.5).toFixed(1) + '" y="' + (H - padB - bh).toFixed(1) + '" width="5" height="' + bh.toFixed(1) + '" rx="2" fill="#60a5fa" opacity="0.7"/>';
    }
  });

  const body = document.getElementById("h30-body");
  body.innerHTML =
    '<div class="h30-chart-wrap">' +
      '<svg class="h30-svg" viewBox="0 0 ' + W + ' ' + H + '">' +
        '<text x="2" y="' + (padT + 4) + '" fill="currentColor" opacity="0.55" font-size="9">' + fmtTempText(maxT) + '</text>' +
        '<text x="2" y="' + (H - padB) + '" fill="currentColor" opacity="0.55" font-size="9">' + fmtTempText(minT) + '</text>' +
        '<line x1="' + padL + '" y1="' + usualY + '" x2="' + (W - padR) + '" y2="' + usualY + '" stroke="currentColor" opacity="0.32" stroke-dasharray="4 4"/>' +
        barsSvg +
        '<polygon points="' + areaPts + '" fill="#60a5fa" opacity="0.16"/>' +
        '<polyline points="' + loPts + '" fill="none" stroke="currentColor" opacity="0.45" stroke-width="1.5"/>' +
        '<polyline points="' + hiPts + '" fill="none" stroke="#60a5fa" stroke-width="2.2"/>' +
        '<line x1="' + selX + '" y1="' + padT + '" x2="' + selX + '" y2="' + (H - padB) + '" stroke="#93c5fd" opacity="0.45"/>' +
        '<circle cx="' + selX + '" cy="' + selY + '" r="4.5" fill="#60a5fa" stroke="#fff" stroke-width="1.6"/>' +
      '</svg>' +
    '</div>' +
    '<div class="h30-days-scroll" id="h30-chips"></div>' +
    '<div class="h30-detail-card">' +
      '<div style="font-weight:700;font-size:13.5px">' + (en ? selD.fullEn : selD.fullFa) + '</div>' +
      '<div class="h30-detail-grid">' +
        '<div><span style="opacity:0.7">' + (en ? "Daily high" : "بیشینه") + '</span><br><b class="t-ltr">' + fmtTempText(selD.hi) + '</b></div>' +
        '<div><span style="opacity:0.7">' + (en ? "Daily low" : "کمینه") + '</span><br><b class="t-ltr">' + fmtTempText(selD.lo) + '</b></div>' +
        '<div><span style="opacity:0.7">' + (en ? "Usual" : "معمول") + '</span><br><b class="t-ltr">' + fmtTempText(selD.usual) + '</b></div>' +
        '<div><span style="opacity:0.7">' + (en ? "Anomaly" : "انحراف") + '</span><br><b class="t-ltr">' + (selD.anom > 0 ? "+" : "") + selD.anom + '°</b></div>' +
        '<div><span style="opacity:0.7">' + (en ? "Rain" : "بارش") + '</span><br><b class="t-ltr">' + selD.pr + ' mm</b></div>' +
      '</div>' +
    '</div>' +
    '<div class="h30-stat-row">' +
      '<div class="h30-stat-box"><span style="opacity:0.7">' + (en ? "Warmest day" : "گرم‌ترین روز") + '</span><br><b class="t-ltr" style="font-size:17px">' + fmtTempText(hData.warmest.temp) + '</b><br><span style="opacity:0.75">' + (en ? hData.warmest.labelEn : hData.warmest.labelFa) + '</span></div>' +
      '<div class="h30-stat-box"><span style="opacity:0.7">' + (en ? "Coolest day" : "سردترین روز") + '</span><br><b class="t-ltr" style="font-size:17px">' + fmtTempText(hData.coolest.temp) + '</b><br><span style="opacity:0.75">' + (en ? hData.coolest.labelEn : hData.coolest.labelFa) + '</span></div>' +
    '</div>' +
    '<div class="h30-stat-box" style="margin-top:8px;display:flex;justify-content:space-between;align-items:center">' +
      '<span style="opacity:0.8">' + (en ? "Total 30-day rain" : "مجموع بارش ۳۰ روزه") + '</span>' +
      '<b class="t-ltr" style="font-size:15px">' + hData.totalRain + ' mm</b>' +
    '</div>';

  const chipsWrap = document.getElementById("h30-chips");
  days.forEach((d, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "h30-chip" + (i === idx ? " active" : "");
    b.textContent = en ? d.labelEn : d.labelFa;
    b.onclick = () => renderHistoryModal(hData, i);
    chipsWrap.appendChild(b);
  });
  chipsWrap.scrollLeft = chipsWrap.scrollWidth;
}

async function open30DayHistory() {
  menuSheet.classList.remove("open");
  histModal.classList.add("open");
  document.getElementById("h30-body").textContent = lang === "en" ? "Loading 30-day archive..." : "در حال دریافت آرشیو واقعی ۳۰ روزه...";
  if (historyCache[selectedCityId]) {
    renderHistoryModal(historyCache[selectedCityId]);
    return;
  }
  try {
    const res = await fetch("/api/history?city=" + encodeURIComponent(selectedCityId), {
      headers: { "X-Page-Token": PAGE_TOKEN },
    });
    const json = await res.json();
    if (res.ok && json && Array.isArray(json.days)) {
      historyCache[selectedCityId] = json;
      renderHistoryModal(json);
    } else {
      document.getElementById("h30-body").textContent = lang === "en" ? "Archive unavailable right now." : "دریافت آرشیو موقتاً انجام نشد.";
    }
  } catch {
    document.getElementById("h30-body").textContent = lang === "en" ? "Network error loading archive." : "خطا در ارتباط با سرور آرشیو.";
  }
}

document.getElementById("open-30d-card").addEventListener("click", open30DayHistory);
document.getElementById("menu-30d-btn").addEventListener("click", open30DayHistory);

function renderActivities(c, activeScene) {
  const en = lang === "en";
  const rainy = ["drizzle", "rain", "heavy-rain", "storm", "hail", "sleet"].includes(activeScene) || c.pop >= 55;
  document.getElementById("act-umbrella").textContent = rainy
    ? (en ? "Yes, rain is likely — bring an umbrella" : "بله، احتمال بارش بالاست؛ چتر همراه داشته باشید")
    : (en ? "No umbrella needed right now" : "خیر، فعلاً نیازی به چتر نیست");

  const list = document.getElementById("activities-list");
  list.textContent = "";

  const activities = [
    {
      name: en ? "Best time for a run" : "بهترین زمان برای پیاده‌روی و دویدن",
      calc: (h) => {
        let s = 10;
        if (h.p >= 60) s -= 6; else if (h.p >= 30) s -= 3;
        if (h.tmp < 4 || h.tmp > 34) s -= 4; else if (h.tmp < 10 || h.tmp > 29) s -= 2;
        if (h.w > 30) s -= 3;
        if (c.aqi > 150) s -= 5; else if (c.aqi > 100) s -= 2;
        return Math.max(0, Math.min(10, s));
      },
    },
    {
      name: en ? "Best time for a ride" : "شرایط دوچرخه‌سواری",
      calc: (h) => {
        let s = 10;
        if (h.p >= 50) s -= 7; else if (h.p >= 25) s -= 3;
        if (h.w > 28) s -= 4; else if (h.w > 18) s -= 2;
        if (h.tmp < 6 || h.tmp > 33) s -= 3;
        return Math.max(0, Math.min(10, s));
      },
    },
    {
      name: en ? "Hang the laundry?" : "پهن کردن لباس در فضای باز",
      calc: (h) => {
        let s = 10;
        if (h.p >= 40) s -= 8; else if (h.p >= 20) s -= 4;
        if (c.hum > 78) s -= 3;
        if (h.tmp < 8) s -= 2;
        return Math.max(0, Math.min(10, s));
      },
    },
  ];

  activities.forEach((act) => {
    const hours = c.hourly.slice(0, 10);
    const scores = hours.map((h) => act.calc(h));
    const curScore = scores[0] ?? 5;
    const bestH = hours[scores.indexOf(Math.max(...scores))];
    const statusText = curScore >= 7 ? (en ? "Great conditions" : "شرایط عالی است")
      : curScore >= 4 ? (en ? "Fair — best at " : "متوسط — بهترین زمان: ") + (bestH ? bestH.t : "")
      : (en ? "Not great today" : "امروز مناسب نیست");

    const card = document.createElement("div"); card.className = "act-card";
    const top = document.createElement("div"); top.className = "act-top";
    const left = document.createElement("div");
    left.innerHTML = '<div class="act-title">' + act.name + '</div><div class="act-status">' + statusText + '</div>';
    const sc = document.createElement("div"); sc.className = "act-score"; sc.textContent = curScore + "/10";
    top.append(left, sc);

    const dots = document.createElement("div"); dots.className = "act-dots";
    scores.forEach((s) => {
      const dot = document.createElement("div"); dot.className = "act-dot";
      dot.style.height = (6 + Math.round((s / 10) * 10)) + "px";
      dot.style.background = s >= 7 ? "#34d399" : s >= 4 ? "#fbbf24" : "#f97316";
      dots.appendChild(dot);
    });

    const times = document.createElement("div"); times.className = "act-times";
    times.innerHTML = "<span>" + (hours[0]?.t || "") + "</span><span>" + (hours[Math.floor(hours.length / 2)]?.t || "") + "</span><span>" + (hours[hours.length - 1]?.t || "") + "</span>";

    const meta = document.createElement("div"); meta.className = "act-meta";
    meta.append(makeTempSpan(c.temp), " • ", (en ? "Rain " : "بارش ") + c.pop + "% • " + (en ? "Wind " : "باد ") + c.wind + " " + T("kmh"));
    card.append(top, dots, times, meta);
    list.appendChild(card);
  });
}

function renderAstro(c) {
  const en = lang === "en";
  document.getElementById("a-sr").textContent = c.sr;
  document.getElementById("a-ss").textContent = c.ss;
  const daySec = c.daylightSec || 36600;
  const nightSec = Math.max(0, 86400 - daySec);
  document.getElementById("a-daylen").textContent = T("dayLen") + ": " + formatDuration(daySec);
  document.getElementById("a-nightlen").textContent = T("nightLen") + ": " + formatDuration(nightSec);
  document.getElementById("a-golden").textContent = addMinutesToHHMM(c.ss, -35) + " – " + c.ss;
  document.getElementById("a-blue").textContent = addMinutesToHHMM(c.ss, 5) + " – " + addMinutesToHHMM(c.ss, 24);

  const m = computeMoonPhase();
  document.getElementById("moon-phase").textContent = m.name;
  document.getElementById("moon-sub").textContent = en
    ? (m.illum + "% illuminated • " + (m.daysToFull === 0 ? "Full moon tonight" : "Full moon in " + m.daysToFull + " days"))
    : ("روشنایی " + m.illum + "٪ • " + (m.daysToFull === 0 ? "امشب ماه کامل است" : m.daysToFull + " روز تا ماه کامل"));

  const rx = Math.abs(Math.cos(m.phase * 2 * Math.PI)) * 24;
  const litRight = m.phase <= 0.5;
  document.getElementById("moon-svg").innerHTML =
    '<circle cx="32" cy="32" r="24" fill="rgba(148,163,184,0.22)"/>' +
    '<path d="M32 8 A24 24 0 0 ' + (litRight ? "1" : "0") + ' 32 56 A' + rx.toFixed(1) + ' 24 0 0 ' + (m.illum > 50 ? (litRight ? "1" : "0") : (litRight ? "0" : "1")) + ' 32 8 Z" fill="#e2e8f0"/>';

  const events = en ? [
    { name: "Winter Solstice (Yalda Night)", date: "Dec 21 • Longest night of the year" },
    { name: "Ursids Meteor Shower", date: "Dec 22–23 • Northern sky" },
    { name: "Quadrantids Meteor Shower", date: "Jan 3–4 • Best after midnight" },
    { name: "New Moon", date: "Jan 8 • Darkest skies for stargazing" },
  ] : [
    { name: "انقلاب زمستانی (شب یلدا)", date: "۳۰ آذر • بلندترین شب سال" },
    { name: "بارش شهابی دب اصغری", date: "۱ و ۲ دی • آسمان زمستانی فارس" },
    { name: "بارش شهابی ربعی", date: "۱۳ و ۱۴ دی • بهترین دید نیمه‌شب" },
    { name: "ماه نو (آسمان کاملاً تاریک)", date: "۱۸ دی • بهترین شب رصد ستارگان" },
  ];
  const evBox = document.getElementById("astro-events");
  evBox.textContent = "";
  events.forEach((ev) => {
    const row = document.createElement("div"); row.className = "ev-row";
    row.innerHTML = '<svg class="inline-ico" viewBox="0 0 24 24"><path d="M12 3l1.8 4.8L19 9.5l-5.2 1.7L12 16l-1.8-4.8L5 9.5l5.2-1.7L12 3z"/></svg><div><div class="ev-name">' + ev.name + '</div><div class="ev-date">' + ev.date + '</div></div>';
    evBox.appendChild(row);
  });
}

function renderCompare() {
  if (!appData) return;
  const c1 = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  const c2 = appData.cities.find((x) => x.id === compareCityId) || appData.cities[1] || appData.cities[0];
  const grid = document.getElementById("cmp-grid");
  grid.textContent = "";
  [c1, c2].forEach((c) => {
    const inf = decodeWeather(c.code, c.day, c.aqi, c.wind);
    const col = document.createElement("div"); col.className = "cmp-col";
    const nm = document.createElement("b"); nm.textContent = lang === "en" ? c.en : c.name;
    const tp = document.createElement("div"); tp.style.fontSize = "22px"; tp.style.fontWeight = "700"; tp.appendChild(makeTempSpan(c.temp));
    const sub = document.createElement("div"); sub.textContent = inf.label + " | AQI " + c.aqi;
    col.append(nm, tp, sub);
    grid.appendChild(col);
  });
}
document.getElementById("cmp-select").addEventListener("change", (e) => {
  compareCityId = e.target.value;
  try { localStorage.setItem("tf_cmp_city", compareCityId); } catch {}
  renderCompare();
});

function renderCity(cityId) {
  selectedCityId = cityId;
  try { localStorage.setItem("tf_city", cityId); } catch {}
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === cityId) || appData.cities[0];
  const en = lang === "en";
  document.querySelectorAll(".city-opt[data-id]").forEach((el) => el.classList.toggle("active", el.dataset.id === c.id));

  const info = decodeWeather(c.code, c.day, c.aqi, c.wind);
  const activeScene = previewScene || info.scene;
  const isFrost = ["snow", "hail", "sleet"].includes(activeScene) || c.temp <= 0;

  lastThemeCls = "theme-" + activeScene;
  const isHighGfx = document.body.classList.contains("gfx-high");
  document.body.className = lastThemeCls +
    (displayMode === "dark" ? " mode-dark" : displayMode === "light" ? " mode-light" : "") +
    (isFrost ? " wx-frost" : "") + (isHighGfx ? " gfx-high" : "");
  syncTopColor(lastThemeCls);
  WeatherEngine.setScene(activeScene);

  const cityTitle = en ? c.en : c.name;
  document.getElementById("city-name").textContent = cityTitle;
  document.getElementById("date-sub").textContent = en ? appData.dateEn : appData.dateFa;
  document.getElementById("upd-time").textContent = T("upd") + " " + (en ? appData.updatedAtEn : appData.updatedAtFa);
  document.getElementById("hero-icon-box").innerHTML = getWeatherSvg(previewScene || info.iconType, "hero-mini-svg");
  document.getElementById("cond-line").textContent = info.label;

  const tempEl = document.getElementById("temp-main");
  if (lastRenderedTemp !== null && lastRenderedTemp !== c.temp) {
    tempEl.classList.add("rolling");
    setTimeout(() => { tempEl.textContent = fmtTempNoDeg(c.temp); tempEl.classList.remove("rolling"); }, 140);
  } else tempEl.textContent = fmtTempNoDeg(c.temp);
  lastRenderedTemp = c.temp;

  document.getElementById("ch-temp").textContent = fmtTempText(c.temp);
  document.getElementById("ch-icon").innerHTML = getWeatherSvg(previewScene || info.iconType, "hero-mini-svg");
  document.getElementById("ch-cond").textContent = info.label;
  document.getElementById("ch-city").textContent = "• " + cityTitle;

  const mm = document.getElementById("minmax-line"); mm.textContent = "";
  const hi = document.createElement("span"); hi.append(T("high") + " ", makeTempSpan(c.max));
  const lo = document.createElement("span"); lo.append(T("low") + " ", makeTempSpan(c.min));
  const fl = document.createElement("span"); fl.append(T("feels") + " ", makeTempSpan(c.feels));
  mm.append(hi, "•", lo, "•", fl);

  document.getElementById("wear-pill").textContent = getClothingTip(c, activeScene);

  /* خلاصه هوا + نشانگر چندمنبعی رصد (فرودگاه METAR + مدل جوی) */
  document.getElementById("brief-txt").textContent = en
    ? ("Currently " + info.label.toLowerCase() + " in " + c.en + " with humidity " + c.hum + "% and wind " + c.wind + " km/h. High " + fmtTempText(c.max) + ", low " + fmtTempText(c.min) + ".")
    : ("هوای " + c.name + " اکنون " + info.label + " با رطوبت " + c.hum + "٪ و باد " + c.wind + " کیلومتر بر ساعت است. بیشینه امروز " + fmtTempText(c.max) + " و کمینه " + fmtTempText(c.min) + " پیش‌بینی می‌شود.");

  const srcRow = document.getElementById("sources-row"); srcRow.textContent = "";
  const s1 = document.createElement("span"); s1.className = "src-chip";
  s1.innerHTML = '<span class="src-dot"></span>' + (c.metarLive ? ("METAR " + c.icao + " (" + (en ? c.stationEn : c.stationFa) + ")") : (en ? c.stationEn : c.stationFa));
  const s2 = document.createElement("span"); s2.className = "src-chip";
  s2.textContent = "Open-Meteo: " + fmtTempText(c.modelTemp);
  const s3 = document.createElement("span"); s3.className = "src-chip";
  s3.textContent = "AQI: " + c.aqi;
  srcRow.append(s1, s2, s3);

  /* نمودار بارش ۱۲ ساعته */
  const maxPop = Math.max(...c.hourly.slice(0, 12).map((h) => h.p || 0));
  document.getElementById("rain-title").textContent = maxPop >= 40 ? T("rainSoon") : T("rainDry");
  document.getElementById("rain-sub").textContent = maxPop + "% max";
  const rb = document.getElementById("rain-bars"); rb.textContent = "";
  c.hourly.slice(0, 12).forEach((h, i) => {
    const col = document.createElement("div"); col.className = "r-bar-col";
    const bar = document.createElement("div"); bar.className = "r-bar" + (h.p >= 25 ? " active" : "");
    bar.style.height = Math.max(14, Math.min(100, h.p)) + "%";
    const lbl = document.createElement("div"); lbl.className = "r-lbl"; lbl.textContent = i % 3 === 0 ? h.t.slice(0, 2) : "";
    col.append(bar, lbl); rb.appendChild(col);
  });

  /* پیش‌بینی ۲۴ ساعته */
  const hRow = document.getElementById("hourly-row"); hRow.textContent = "";
  c.hourly.forEach((h, idx) => {
    const hInfo = decodeWeather(h.c, h.d, 40, h.w);
    const item = document.createElement("div"); item.className = "h-item";
    const tDiv = document.createElement("div"); tDiv.className = "h-time"; tDiv.textContent = idx === 0 ? T("now") : h.t;
    const svgWrap = document.createElement("div"); svgWrap.innerHTML = getWeatherSvg(hInfo.iconType, "h-svg");
    const pDiv = document.createElement("div"); pDiv.className = "h-pop"; pDiv.textContent = h.p >= 15 ? h.p + "%" : "";
    const tmpDiv = document.createElement("div"); tmpDiv.className = "h-temp"; tmpDiv.appendChild(makeTempSpan(h.tmp));
    item.append(tDiv, svgWrap.firstChild, pDiv, tmpDiv); hRow.appendChild(item);
  });

  /* ۷ روزه */
  const dList = document.getElementById("daily-list"); dList.textContent = "";
  const weekMin = Math.min(...c.daily.map((d) => d.min));
  const weekMax = Math.max(...c.daily.map((d) => d.max));
  const span = Math.max(1, weekMax - weekMin);
  c.daily.forEach((d) => {
    const dInfo = decodeWeather(d.c, 1, 40, 0);
    const leftPct = Math.round(((d.min - weekMin) / span) * 100);
    const widthPct = Math.max(18, Math.round(((d.max - d.min) / span) * 100));
    const row = document.createElement("div"); row.className = "d-row";
    const dayDiv = document.createElement("div"); dayDiv.textContent = en ? d.dayEn : d.dayFa;
    const mid = document.createElement("div"); mid.className = "d-mid";
    const sWrap = document.createElement("div"); sWrap.innerHTML = getWeatherSvg(dInfo.iconType, "d-svg");
    const pop = document.createElement("span"); pop.className = "d-pop"; pop.textContent = d.p >= 15 ? d.p + "%" : "";
    mid.append(sWrap.firstChild, pop);
    const temps = document.createElement("div"); temps.className = "d-temps";
    const minS = makeTempSpan(d.min); minS.style.opacity = "0.75";
    const barW = document.createElement("div"); barW.className = "bar-wrap";
    const barF = document.createElement("div"); barF.className = "bar-fill";
    barF.style.marginLeft = leftPct + "%"; barF.style.width = Math.min(100 - leftPct, widthPct) + "%";
    barW.appendChild(barF);
    temps.append(minS, barW, makeTempSpan(d.max));
    row.append(dayDiv, mid, temps); dList.appendChild(row);
  });

  /* کارت کیفیت هوا + ریزآلاینده‌ها */
  const aq = aqiMeta(c.aqi);
  document.getElementById("c-aqi").textContent = String(c.aqi);
  document.getElementById("c-aqi").style.color = aq.color;
  document.getElementById("c-aqi-lbl").textContent = aq.label;
  document.getElementById("eu-aqi-lbl").textContent = "EU AQI: " + (c.euAqi || "--");
  const pList = document.getElementById("poll-list"); pList.textContent = "";
  [
    ["PM2.5", c.pm25 + " µg/m³"], ["PM10", c.pm10 + " µg/m³"],
    ["O₃", c.o3 + " µg/m³"], ["NO₂", c.no2 + " µg/m³"],
    ["SO₂", c.so2 + " µg/m³"], ["CO", c.co + " µg/m³"],
  ].forEach(([k, v]) => {
    const r = document.createElement("div"); r.className = "poll-row";
    r.innerHTML = '<span class="poll-k">' + k + '</span><span class="poll-v">' + v + '</span>';
    pList.appendChild(r);
  });

  /* تب ۲: جزئیات یکدست با فرمت کاملاً ایزوله منفی‌ها */
  document.getElementById("d-hum").textContent = c.hum + "%";
  document.getElementById("hum-wave").style.height = Math.max(15, Math.min(90, c.hum)) + "%";
  const dewEl = document.getElementById("d-dew"); dewEl.textContent = "";
  dewEl.append(T("dew") + " ", makeTempSpan(c.dew));

  document.getElementById("d-aqi").textContent = String(c.aqi);
  document.getElementById("d-aqi-dot").style.background = aq.color;
  document.getElementById("d-aqi-sub").textContent = aq.label;

  document.getElementById("d-pop").textContent = c.pop + "%";
  document.getElementById("pop-bar").style.width = c.pop + "%";
  document.getElementById("d-precip").textContent = c.precip + " mm";

  document.getElementById("d-press").textContent = String(c.press);
  const pressPct = Math.max(10, Math.min(100, Math.round(((c.press - 980) / 60) * 100)));
  document.getElementById("press-bar").style.width = pressPct + "%";

  document.getElementById("d-cloud").textContent = c.cloud + "%";
  document.getElementById("cloud-bar").style.width = c.cloud + "%";

  document.getElementById("d-wind").textContent = String(c.wind);
  startWindCompass(c.wdir, c.wind);
  document.getElementById("d-wdir").textContent = T("kmh") + " | " + windDirLabel(c.wdir);

  const dlH = Math.floor((c.daylightSec || 36600) / 3600);
  const dlM = Math.round(((c.daylightSec || 36600) % 3600) / 60);
  const snH = Math.floor((c.sunshineSec || 24000) / 3600);
  document.getElementById("d-daylight").textContent = en ? (dlH + "h " + dlM + "m") : (dlH + "س " + dlM + "د");
  document.getElementById("d-sunshine").textContent = T("sunshine") + ": " + snH + (en ? "h" : " ساعت");

  renderActivities(c, activeScene);
  renderAstro(c);
  renderCompare();
}

function buildCityMenu() {
  const grid = document.getElementById("city-grid");
  const sel = document.getElementById("cmp-select");
  grid.textContent = ""; sel.textContent = "";
  appData.cities.forEach((c) => {
    const label = lang === "en" ? c.en : c.name;
    const btn = document.createElement("button");
    btn.className = "city-opt" + (c.id === selectedCityId ? " active" : "");
    btn.dataset.id = c.id; btn.textContent = label;
    btn.onclick = () => { renderCity(c.id); citySheet.classList.remove("open"); };
    grid.appendChild(btn);

    const opt = document.createElement("option");
    opt.value = c.id; opt.textContent = label;
    if (c.id === compareCityId) opt.selected = true;
    sel.appendChild(opt);
  });
}

async function autoRefreshWeather() {
  try {
    const headers = { "X-Page-Token": PAGE_TOKEN };
    if (window.Telegram?.WebApp?.initData) headers["X-Tg-Init-Data"] = window.Telegram.WebApp.initData;
    const res = await fetch("/api/data", { headers });
    if (!res.ok) return;
    const json = await res.json();
    if (json && Array.isArray(json.cities)) {
      appData = json;
      try { localStorage.setItem("tf_cache", JSON.stringify(appData)); } catch {}
      document.getElementById("stale-bar").classList.toggle("show", Boolean(json.stale));
      if (typeof json.notice === "string") setNoticeUI(json.notice);
      renderCity(selectedCityId);
    }
  } catch {}
}
setInterval(autoRefreshWeather, 10 * 60 * 1000);

document.getElementById("quick-report-btn").addEventListener("click", async () => {
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  const info = decodeWeather(c.code, c.day, c.aqi, c.wind);
  const text = lang === "en"
    ? (c.en + " Weather (" + appData.updatedAtEn + ")\\nTemp: " + fmtTempPlain(c.temp) + " | " + info.label + "\\nH: " + fmtTempPlain(c.max) + " / L: " + fmtTempPlain(c.min) + "\\n@TatiliFars")
    : ("هوای " + c.name + " (" + appData.updatedAtFa + ")\\nدما: " + fmtTempPlain(c.temp) + " | " + info.label + "\\nکمینه " + fmtTempPlain(c.min) + " / بیشینه " + fmtTempPlain(c.max) + "\\n@TatiliFars");
  try {
    await navigator.clipboard.writeText(text);
    const lbl = document.getElementById("report-btn-txt");
    lbl.textContent = T("copied");
    setTimeout(() => { lbl.textContent = T("copyReport"); }, 1600);
  } catch {}
});

/* مودال حریم خصوصی */
const pModal = document.getElementById("privacy-modal");
function closePrivacy() { pModal.classList.remove("open"); try { localStorage.setItem("tf_privacy_v2", "1"); } catch {} }
document.getElementById("privacy-btn").addEventListener("click", () => { menuSheet.classList.remove("open"); pModal.classList.add("open"); });
document.getElementById("privacy-close").addEventListener("click", closePrivacy);
pModal.addEventListener("click", (e) => { if (e.target === pModal) closePrivacy(); });
try { if (!localStorage.getItem("tf_privacy_v2")) setTimeout(() => pModal.classList.add("open"), 450); } catch {}

/* ==================== پنل مدیریت (اصلاح قطعی باز شدن) ==================== */
const admModal = document.getElementById("admin-modal");
const admLoginView = document.getElementById("admin-login-view");
const admPanelView = document.getElementById("admin-panel-view");
const admPassInput = document.getElementById("admin-pass-input");
const admLoginErr = document.getElementById("admin-login-err");
const admActionMsg = document.getElementById("admin-action-msg");

function buildQualityButtons() {
  const grid = document.getElementById("quality-grid");
  const info = WeatherEngine.getInfo();
  grid.textContent = "";
  QUALITY_OPTIONS.forEach((q) => {
    const b = document.createElement("button"); b.type = "button";
    b.className = "fx-test-btn" + (info.pref === q.key ? " active" : "");
    b.textContent = q.label;
    b.onclick = () => { WeatherEngine.setQuality(q.key); buildQualityButtons(); if (lastAdminStatus) renderAdminStats(lastAdminStatus); };
    grid.appendChild(b);
  });
}

function buildFxTestButtons() {
  const grid = document.getElementById("fx-test-grid"); grid.textContent = "";
  FX_PRESETS.forEach((p) => {
    const b = document.createElement("button"); b.type = "button";
    b.className = "fx-test-btn" + ((p.key === "real" && !previewScene) || previewScene === p.key ? " active" : "");
    b.textContent = p.label;
    b.onclick = () => {
      if (p.key === "real") { previewScene = null; document.getElementById("preview-bar").classList.remove("show"); }
      else { previewScene = p.key; document.getElementById("preview-label").textContent = "پیش‌نمایش: " + p.label; document.getElementById("preview-bar").classList.add("show"); }
      renderCity(selectedCityId); buildFxTestButtons(); admModal.classList.remove("open");
    };
    grid.appendChild(b);
  });
}

document.getElementById("preview-exit").addEventListener("click", () => {
  previewScene = null; document.getElementById("preview-bar").classList.remove("show");
  renderCity(selectedCityId); buildFxTestButtons();
});

function renderAdminStats(st) {
  if (!st) return;
  lastAdminStatus = st;
  const g = WeatherEngine.getInfo();
  const u = st.users || { tgCount: 0, baleCount: 0, totalUsers: 0, webVisits: 0, tgIds: [], baleIds: [] };
  const el = document.getElementById("admin-stats"); el.textContent = "";
  [
    ["کاربران تلگرام", u.tgCount + " نفر"], ["کاربران بله", u.baleCount + " نفر"],
    ["مجموع کاربران", u.totalUsers + " نفر (وب: " + u.webVisits + ")"],
    ["گرافیک زنده", g.tierName + " | " + g.fps + " FPS"],
    ["آخرین آپدیت", (st.updatedAt || "-") + " (" + (st.cacheSource || "-") + ")"],
    ["اتصالات", "TG:" + (st.hasTg ? "فعال" : "خاموش") + " | KV:" + (st.hasKv ? "فعال" : "خاموش")],
  ].forEach(([k, v]) => {
    const t = document.createElement("div"); t.className = "adm-tile";
    const b = document.createElement("b"); b.textContent = v;
    t.append(k, document.createElement("br"), b); el.appendChild(t);
  });
  document.getElementById("admin-ids-box").textContent =
    "TG (" + u.tgCount + "): " + (u.tgIds.length ? u.tgIds.join(", ") : "-") + "\\n" +
    "Bale (" + u.baleCount + "): " + (u.baleIds.length ? u.baleIds.join(", ") : "-");
  document.getElementById("admin-notice-input").value = st.notice || "";
}

document.getElementById("copy-ids-btn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(document.getElementById("admin-ids-box").textContent || "");
    const btn = document.getElementById("copy-ids-btn"); btn.textContent = "کپی شد";
    setTimeout(() => { btn.textContent = "کپی لیست"; }, 1400);
  } catch {}
});

async function openAdminModal() {
  menuSheet.classList.remove("open");
  admLoginErr.textContent = ""; admActionMsg.textContent = "";
  admModal.classList.add("open");
  if (adminToken) {
    try {
      const res = await fetch("/api/admin/status", { headers: { "X-Admin-Token": adminToken } });
      if (res.ok) {
        const json = await res.json();
        admLoginView.style.display = "none"; admPanelView.style.display = "block";
        renderAdminStats(json.status); buildQualityButtons(); buildFxTestButtons();
        return;
      }
    } catch {}
    adminToken = ""; sessionStorage.removeItem("tf_adm_tok");
  }
  admLoginView.style.display = "block"; admPanelView.style.display = "none";
  admPassInput.value = "";
  setTimeout(() => admPassInput.focus(), 120);
}

document.getElementById("copyright-trigger").addEventListener("click", (e) => { e.stopPropagation(); openAdminModal(); });
document.getElementById("admin-x").addEventListener("click", () => admModal.classList.remove("open"));
admModal.addEventListener("click", (e) => { if (e.target === admModal) admModal.classList.remove("open"); });

async function submitAdminLogin() {
  admLoginErr.textContent = "";
  const password = admPassInput.value.trim();
  if (!password) { admLoginErr.textContent = "رمز را وارد کنید."; return; }
  try {
    const res = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
    const json = await res.json();
    if (!res.ok || !json.ok) { admLoginErr.textContent = json.error || "ورود ناموفق بود."; return; }
    adminToken = json.token; sessionStorage.setItem("tf_adm_tok", adminToken);
    admLoginView.style.display = "none"; admPanelView.style.display = "block";
    renderAdminStats(json.status); buildQualityButtons(); buildFxTestButtons();
  } catch { admLoginErr.textContent = "خطا در ارتباط با سرور."; }
}
document.getElementById("admin-login-btn").addEventListener("click", submitAdminLogin);
admPassInput.addEventListener("keydown", (e) => { if (e.key === "Enter") submitAdminLogin(); });

document.getElementById("admin-refresh-btn").addEventListener("click", async () => {
  admActionMsg.textContent = "در حال دریافت دیتای زنده...";
  try {
    const res = await fetch("/api/admin/refresh", { method: "POST", headers: { "X-Admin-Token": adminToken } });
    const json = await res.json();
    if (json.ok && json.data) {
      appData = json.data; document.getElementById("stale-bar").classList.remove("show");
      renderCity(selectedCityId); renderAdminStats(json.status);
      admActionMsg.textContent = "اطلاعات با موفقیت به‌روزرسانی شد.";
    } else admActionMsg.textContent = json.error || "به‌روزرسانی انجام نشد.";
  } catch { admActionMsg.textContent = "خطا در ارتباط."; }
});

async function saveAdminNotice(text) {
  admActionMsg.textContent = "در حال ذخیره...";
  try {
    const res = await fetch("/api/admin/notice", { method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Token": adminToken }, body: JSON.stringify({ text }) });
    const json = await res.json();
    if (json.ok) { setNoticeUI(json.notice); document.getElementById("admin-notice-input").value = json.notice; admActionMsg.textContent = json.notice ? "اعلان ثبت شد." : "اعلان حذف شد."; }
    else admActionMsg.textContent = json.error || "ذخیره انجام نشد.";
  } catch { admActionMsg.textContent = "خطا در ارتباط."; }
}
document.getElementById("admin-notice-save").addEventListener("click", () => saveAdminNotice(document.getElementById("admin-notice-input").value));
document.getElementById("admin-notice-clear").addEventListener("click", () => saveAdminNotice(""));
document.getElementById("admin-logout-btn").addEventListener("click", () => { adminToken = ""; sessionStorage.removeItem("tf_adm_tok"); admModal.classList.remove("open"); });

if (appData && Array.isArray(appData.cities)) {
  try { localStorage.setItem("tf_cache", JSON.stringify(appData)); } catch {}
  buildCityMenu();
  renderCity(selectedCityId);
}
</script>
</body>
</html>`;
}

async function formatStatsMessage(env) {
  const stats = await loadUsersStats(env);
  const s = summarizeUsersStats(stats);
  const tgPreview = s.tgIds.slice(0, 40).join(", ") || "—";
  const balePreview = s.baleIds.slice(0, 40).join(", ") || "—";
  return (
    `📊 آمار کاربران هواشناسی فارس\n\n` +
    `• کاربران تلگرام: ${s.tgCount} نفر\n` +
    `• کاربران بله: ${s.baleCount} نفر\n` +
    `• مجموع کاربران یکتا: ${s.totalUsers} نفر\n` +
    `• بازدید مرورگر (وب): ${s.webVisits}\n\n` +
    `آیدی‌های تلگرام:\n${tgPreview}\n\n` +
    `آیدی‌های بله:\n${balePreview}`
  );
}

async function handleBotUpdate(env, update, appUrl) {
  const cfg = getConfig(env);
  if (!cfg.BOT_TOKEN) return;

  if (update.my_chat_member) {
    const chat = update.my_chat_member.chat;
    const st = update.my_chat_member.new_chat_member?.status;
    if (chat && ["member", "administrator"].includes(st)) {
      await tg(cfg.BOT_TOKEN, "leaveChat", { chat_id: chat.id });
    }
    return;
  }

  const msg = update.message;
  if (!msg || !msg.chat || msg.chat.type !== "private") return;
  const uid = String(msg.from?.id || msg.chat.id);
  await trackUserVisit(env, "tg", uid);
  if (!checkRateLimit(`tg:${uid}`, 8)) return;

  const text = (msg.text || "").trim();
  if ((text === "/stats" || text === "/amar") && isAdminNumericId(cfg, uid)) {
    const report = await formatStatsMessage(env);
    await tg(cfg.BOT_TOKEN, "sendMessage", { chat_id: msg.chat.id, text: report });
    return;
  }

  if (text.startsWith("/start") || text === "/app" || text === "/hava") {
    await tg(cfg.BOT_TOKEN, "sendMessage", {
      chat_id: msg.chat.id,
      text:
        "🌤 <b>هواشناسی زنده شهرهای فارس</b>\n\n" +
        "برای مشاهده دمای لحظه‌ای (ایستگاه‌های فرودگاهی و مدل‌های جوی)، نمودار ۳۰ روزه، کیفیت هوا و نجوم روی دکمه زیر بزنید.\n\n" +
        "🔒 <b>حریم خصوصی:</b> بدون دسترسی به GPS، دوربین یا مخاطبین.\n" +
        "© All rights reserved by <b>Parsa Juju</b>",
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "🌤 باز کردن اپلیکیشن هواشناسی", web_app: { url: appUrl } }],
          [{ text: "📢 عضویت در کانال تعطیلی فارس", url: "https://t.me/TatiliFars" }],
        ],
      },
    });
  }
}

async function handleBaleUpdate(env, update, appUrl) {
  const cfg = getConfig(env);
  if (!cfg.BALE_TOKEN) return;

  const msg = update.message;
  if (!msg || !msg.chat || msg.chat.type !== "private") return;
  const uid = String(msg.from?.id || msg.chat.id);
  await trackUserVisit(env, "bale", uid);
  if (!checkRateLimit(`bale:${uid}`, 8)) return;

  const text = (msg.text || "").trim();
  if ((text === "/stats" || text === "/amar") && isAdminNumericId(cfg, uid)) {
    const report = await formatStatsMessage(env);
    await baleApi(cfg.BALE_TOKEN, "sendMessage", { chat_id: msg.chat.id, text: report });
    return;
  }

  if (text.startsWith("/start") || text === "/app" || text === "/hava") {
    await baleApi(cfg.BALE_TOKEN, "sendMessage", {
      chat_id: msg.chat.id,
      text:
        "🌤 هواشناسی زنده شهرهای فارس\n\n" +
        "برای مشاهده دمای لحظه‌ای (ایستگاه‌های فرودگاهی و مدل‌های جوی)، نمودار ۳۰ روزه، کیفیت هوا و نجوم روی دکمه زیر بزنید.\n\n" +
        "🔒 حریم خصوصی: بدون دسترسی به GPS، دوربین یا مخاطبین.\n" +
        "© All rights reserved by Parsa Juju",
      reply_markup: {
        inline_keyboard: [
          [{ text: "🌤 باز کردن اپلیکیشن هواشناسی", web_app: { url: appUrl } }],
          [{ text: "📢 عضویت در کانال تعطیلی فارس", url: "https://ble.ir/TatiliFars" }],
        ],
      },
    });
  }
}

async function buildAdminStatusObj(env, cfg, cacheSource = "RAM") {
  const [notice, stats] = await Promise.all([getAdminNotice(env), loadUsersStats(env)]);
  return {
    updatedAt: memWeatherCache?.data?.updatedAtFa || "هنوز کش نشده",
    cacheSource,
    requests: isolateReqCount,
    hasTg: Boolean(cfg.BOT_TOKEN),
    hasBale: Boolean(cfg.BALE_TOKEN),
    hasKv: Boolean(env.BOT_KV),
    notice,
    users: summarizeUsersStats(stats),
  };
}

export default {
  async fetch(request, env, ctx) {
    isolateReqCount += 1;
    const url = new URL(request.url);
    const cfg = getConfig(env);
    const clientIp = request.headers.get("CF-Connecting-IP") || "0.0.0.0";
    const clientFp = await getClientFingerprint(request);

    if (request.method !== "GET" && request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405, headers: securityHeaders() });
    }

    if (url.pathname === "/api/track" && request.method === "POST") {
      const pageTok = request.headers.get("X-Page-Token") || "";
      const initData = request.headers.get("X-Tg-Init-Data") || "";
      const validPage = await verifyBoundToken(cfg.SIGNING_KEY, "miniapp", clientFp, pageTok);
      const tgCheck = initData ? await verifyTelegramInitData(initData, cfg.BOT_TOKEN) : { valid: false, userId: null };
      if (!validPage && !tgCheck.valid) return jsonResponse({ ok: false }, 403);

      let body = {};
      try { body = await request.json(); } catch {}
      const platform = tgCheck.valid ? "tg" : (body.platform === "bale" ? "bale" : body.platform === "tg" ? "tg" : "web");
      const uid = tgCheck.userId || body.uid || "";
      ctx.waitUntil(trackUserVisit(env, platform, uid).catch(() => {}));
      return jsonResponse({ ok: true });
    }

    if (url.pathname === "/api/history" && request.method === "GET") {
      const pageTok = request.headers.get("X-Page-Token") || "";
      const validPage = await verifyBoundToken(cfg.SIGNING_KEY, "miniapp", clientFp, pageTok);
      if (!validPage) return jsonResponse({ error: "Forbidden" }, 403);
      const cityId = (url.searchParams.get("city") || "shiraz").toLowerCase();
      try {
        const hist = await getCity30DayHistory(env, ctx, cityId);
        return jsonResponse(hist, 200, { "Cache-Control": "private, max-age=1800" });
      } catch {
        return jsonResponse({ error: "Archive unavailable" }, 502);
      }
    }

    if (url.pathname.startsWith("/api/admin/")) {
      if (!cfg.ADMIN_PASS) return jsonResponse({ ok: false, error: "دسترسی مدیریت غیرفعال است." }, 503);

      if (url.pathname === "/api/admin/login" && request.method === "POST") {
        const lockState = await getAdminLockState(env, clientIp);
        if (lockState.locked) {
          const mins = Math.max(1, Math.ceil(lockState.retrySec / 60));
          return jsonResponse({ ok: false, error: `تلاش ناموفق زیاد بود. ${mins} دقیقه دیگر امتحان کنید.` }, 429);
        }
        let body;
        try { body = await request.json(); } catch { return jsonResponse({ ok: false, error: "درخواست نامعتبر." }, 400); }
        const pass = String(body.password || "").trim();
        if (!timingSafeEqual(pass, cfg.ADMIN_PASS)) {
          await recordAdminFail(env, lockState);
          return jsonResponse({ ok: false, error: "رمز عبور اشتباه است." }, 401);
        }
        await clearAdminFails(env, lockState.key);
        const token = await createBoundToken(cfg.ADMIN_SIGNING_KEY, "admin", clientFp, ADMIN_SESSION_MS);
        const status = await buildAdminStatusObj(env, cfg, memWeatherCache ? "RAM" : "Empty");
        return jsonResponse({ ok: true, token, status });
      }

      const admTok = request.headers.get("X-Admin-Token") || "";
      const validAdm = await verifyBoundToken(cfg.ADMIN_SIGNING_KEY, "admin", clientFp, admTok);
      if (!validAdm) return jsonResponse({ ok: false, error: "نشست مدیریت منقضی شده. دوباره وارد شوید." }, 401);

      if (url.pathname === "/api/admin/status" && request.method === "GET") {
        const status = await buildAdminStatusObj(env, cfg, memWeatherCache ? "RAM" : "Empty");
        return jsonResponse({ ok: true, status });
      }
      if (url.pathname === "/api/admin/refresh" && request.method === "POST") {
        try {
          const { data, source } = await getWeatherAndAqiPayload(env, ctx, true);
          const status = await buildAdminStatusObj(env, cfg, source);
          return jsonResponse({ ok: true, data, status });
        } catch {
          return jsonResponse({ ok: false, error: "به‌روزرسانی از سرور هواشناسی انجام نشد." }, 502);
        }
      }
      if (url.pathname === "/api/admin/notice" && request.method === "POST") {
        let body;
        try { body = await request.json(); } catch { return jsonResponse({ ok: false, error: "داده نامعتبر." }, 400); }
        const notice = await setAdminNotice(env, body.text);
        return jsonResponse({ ok: true, notice });
      }
      return jsonResponse({ ok: false, error: "Not Found" }, 404);
    }

    if (request.method === "GET") {
      if (!checkRateLimit(`ip:${clientIp}`, 45)) {
        return new Response("Too Many Requests", { status: 429, headers: securityHeaders() });
      }

      if (url.pathname === "/api/data") {
        const pageTok = request.headers.get("X-Page-Token") || "";
        const initData = request.headers.get("X-Tg-Init-Data") || "";
        const validPage = await verifyBoundToken(cfg.SIGNING_KEY, "miniapp", clientFp, pageTok);
        const tgCheck = initData ? await verifyTelegramInitData(initData, cfg.BOT_TOKEN) : { valid: false, userId: null };
        if (!validPage && !tgCheck.valid) return jsonResponse({ error: "Forbidden" }, 403);

        const [wRes, notice] = await Promise.all([getWeatherAndAqiPayload(env, ctx, false), getAdminNotice(env)]);
        return jsonResponse({ ...wRes.data, stale: wRes.stale, notice }, 200, { "Cache-Control": "private, max-age=300" });
      }

      const ua = (request.headers.get("User-Agent") || "").toLowerCase();
      const ref = (request.headers.get("Referer") || "").toLowerCase();
      const isBaleClient = ua.includes("bale") || ref.includes("bale.ai") || ref.includes("ble.ir");

      const [pageToken, weatherRes, initialNotice] = await Promise.all([
        createBoundToken(cfg.SIGNING_KEY, "miniapp", clientFp, 6 * 60 * 60 * 1000),
        getWeatherAndAqiPayload(env, ctx, false).catch(() => ({ data: null, stale: true })),
        getAdminNotice(env),
      ]);

      return new Response(
        renderMiniAppHtml(pageToken, weatherRes.data, initialNotice, isBaleClient, weatherRes.stale),
        { headers: securityHeaders({ "Content-Type": "text/html; charset=utf-8" }) }
      );
    }

    if (request.method === "POST") {
      const cl = Number(request.headers.get("content-length") || "0");
      if (cl > 15360) return new Response("Payload Too Large", { status: 413, headers: securityHeaders() });

      if (url.pathname.startsWith("/bale")) {
        const pathSecret = url.pathname.replace(/^\/bale\/?/, "").trim();
        if (!cfg.BALE_SECRET || !timingSafeEqual(pathSecret, cfg.BALE_SECRET)) {
          return new Response("Forbidden", { status: 403, headers: securityHeaders() });
        }
        let update;
        try { update = await request.json(); } catch { return new Response("Bad Request", { status: 400 }); }
        ctx.waitUntil(handleBaleUpdate(env, update, `${url.origin}/`).catch(() => {}));
        return new Response("OK", { headers: securityHeaders() });
      }

      const headerToken = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
      if (!cfg.WEBHOOK_SECRET || !timingSafeEqual(headerToken, cfg.WEBHOOK_SECRET)) {
        return new Response("Unauthorized", { status: 403, headers: securityHeaders() });
      }
      let update;
      try { update = await request.json(); } catch { return new Response("Bad Request", { status: 400 }); }
      ctx.waitUntil(handleBotUpdate(env, update, `${url.origin}/`).catch(() => {}));
      return new Response("OK", { headers: securityHeaders() });
    }

    return new Response("OK", { headers: securityHeaders() });
  },
};
