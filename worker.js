const CITIES = [
  { id: "shiraz", name: "شیراز", lat: 29.5918, lon: 52.5837, icao: "OISS" },
  { id: "marvdasht", name: "مرودشت", lat: 29.8742, lon: 52.8025, icao: "OISS" },
  { id: "jahrom", name: "جهرم", lat: 28.5, lon: 53.5605, icao: "OISJ" },
  { id: "fasa", name: "فسا", lat: 28.9383, lon: 53.6482, icao: "OISF" },
  { id: "kazerun", name: "کازرون", lat: 29.6195, lon: 51.6541, icao: "OISS" },
  { id: "darab", name: "داراب", lat: 28.7519, lon: 54.5444, icao: "OISD" },
  { id: "firuzabad", name: "فیروزآباد", lat: 28.8438, lon: 52.5707, icao: "OISS" },
  { id: "lar", name: "لار", lat: 27.6835, lon: 54.3414, icao: "OISL" },
  { id: "abadeh", name: "آباده", lat: 31.1608, lon: 52.6506, icao: "OISA" },
  { id: "nurabad", name: "نورآباد", lat: 30.1141, lon: 51.5217, icao: "OISS" },
  { id: "neyriz", name: "نی‌ریز", lat: 29.1988, lon: 54.3278, icao: "OISD" },
  { id: "eqlid", name: "اقلید", lat: 30.892, lon: 52.6844, icao: "OISA" },
  { id: "estahban", name: "استهبان", lat: 29.1265, lon: 54.0419, icao: "OISF" },
  { id: "gerash", name: "گراش", lat: 27.6652, lon: 54.1371, icao: "OISL" },
  { id: "lamerd", name: "لامرد", lat: 27.3339, lon: 53.1789, icao: "OISR" },
  { id: "sepidan", name: "سپیدان", lat: 30.2606, lon: 51.9839, icao: "OISS" },
];

const CACHE_TTL_MS = 10 * 60 * 1000;
const EDGE_CACHE_KEY = "https://cache.tatilifars.internal/weather-v13";
const KV_DATA_KEY = "miniapp_data_v13";
const KV_NOTICE_KEY = "miniapp_notice_v1";
const KV_USERS_KEY = "miniapp_users_v1";

const ADMIN_MAX_FAILS = 5;
const ADMIN_LOCK_MS = 15 * 60 * 1000;
const ADMIN_SESSION_MS = 30 * 60 * 1000;

const memRateMap = new Map();
const memBruteMap = new Map();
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

function checkRateLimit(key, maxPerMin = 40) {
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

async function fetchLiveMetarMap() {
  const map = {};
  try {
    const res = await fetch(
      "https://aviationweather.gov/api/data/metar?ids=OISS,OISF,OISJ,OISA,OISD,OISL,OISR&format=json",
      {
        headers: { "User-Agent": "TatiliFarsWeather/9.0" },
        signal: AbortSignal.timeout(2200),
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
        overrideCode,
      };
    }
  } catch {}
  return map;
}

async function fetchFreshWeatherPayload() {
  const lats = CITIES.map((c) => c.lat).join(",");
  const lons = CITIES.map((c) => c.lon).join(",");

  const [wRes, aRes, metarMap] = await Promise.all([
    fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m&hourly=temperature_2m,weather_code,precipitation_probability,precipitation,wind_speed_10m,dew_point_2m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,sunrise,sunset,daylight_duration,sunshine_duration&timezone=Asia%2FTehran&forecast_days=5`,
      { signal: AbortSignal.timeout(5000) }
    ),
    fetch(
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lats}&longitude=${lons}&current=us_aqi&timezone=Asia%2FTehran`,
      { signal: AbortSignal.timeout(4500) }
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
    const daily = w.daily || {};
    const hourly = w.hourly || {};
    const metar = metarMap[c.icao] || {};

    let startIdx = 0;
    if (Array.isArray(hourly.time)) {
      const found = hourly.time.findIndex((t) => t.startsWith(nowHourIso));
      if (found >= 0) startIdx = found;
    }

    const nextHours = [];
    for (let i = startIdx; i < Math.min(startIdx + 12, (hourly.time || []).length); i++) {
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
    for (let d = 0; d < Math.min(5, (daily.time || []).length); d++) {
      const dateObj = new Date(`${daily.time[d]}T12:00:00Z`);
      const dayLabel =
        d === 0
          ? "امروز"
          : d === 1
            ? "فردا"
            : new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
                weekday: "long",
                timeZone: "Asia/Tehran",
              }).format(dateObj);
      nextDays.push({
        day: dayLabel,
        c: daily.weather_code?.[d] ?? 0,
        min: Math.round(daily.temperature_2m_min?.[d] ?? 0),
        max: Math.round(daily.temperature_2m_max?.[d] ?? 0),
        p: daily.precipitation_probability_max?.[d] ?? 0,
        mm: Number((daily.precipitation_sum?.[d] ?? 0).toFixed(1)),
      });
    }

    const isAirportCity = ["shiraz", "fasa", "jahrom", "abadeh", "darab", "lar", "lamerd"].includes(c.id);
    const finalTemp =
      isAirportCity && typeof metar.temp === "number"
        ? metar.temp
        : Math.round(cur.temperature_2m ?? 0);

    const dewPoint = Math.round(
      hourly.dew_point_2m?.[startIdx] ?? (finalTemp - (100 - (cur.relative_humidity_2m ?? 40)) / 5)
    );

    return {
      id: c.id,
      name: c.name,
      temp: finalTemp,
      feels: Math.round(cur.apparent_temperature ?? finalTemp),
      hum: Math.round(cur.relative_humidity_2m ?? 0),
      dew: dewPoint,
      press: Math.round(cur.surface_pressure ?? 1013),
      cloud: Math.round(cur.cloud_cover ?? 0),
      precip: Number((cur.precipitation ?? nowHourlyPrecip ?? 0).toFixed(1)),
      pop: Math.max(nowPop, daily.precipitation_probability_max?.[0] ?? 0),
      wind: Math.round(cur.wind_speed_10m ?? 0),
      wdir: Math.round(cur.wind_direction_10m ?? 0),
      sr: (daily.sunrise?.[0] || "").slice(11, 16) || "06:45",
      ss: (daily.sunset?.[0] || "").slice(11, 16) || "17:05",
      daylightSec: Math.round(daily.daylight_duration?.[0] ?? 36600),
      sunshineSec: Math.round(daily.sunshine_duration?.[0] ?? 24000),
      day: cur.is_day ?? 1,
      code: liveCode,
      min: Math.round(daily.temperature_2m_min?.[0] ?? 0),
      max: Math.round(daily.temperature_2m_max?.[0] ?? 0),
      aqi: Math.round(a.current?.us_aqi ?? 45),
      hourly: nextHours,
      daily: nextDays,
    };
  });

  return {
    ts: Date.now(),
    updatedAt: new Intl.DateTimeFormat("fa-IR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Tehran",
    }).format(new Date()),
    dateFa: new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "Asia/Tehran",
    }).format(new Date()),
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
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "public, max-age=600",
            },
          })
        );
      } catch {}
      if (env.BOT_KV) {
        try {
          await env.BOT_KV.put(KV_DATA_KEY, JSON.stringify(record), { expirationTtl: 86400 });
        } catch {}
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
  --card:rgba(12,24,46,0.34);
  --card-strong:rgba(12,24,46,0.48);
  --card-border:rgba(255,255,255,0.16);
  --tile-bg:rgba(255,255,255,0.10);
  --fg:#ffffff;--muted:rgba(255,255,255,0.76);
  --accent:#93c5fd;--accent-fg:#0b1320;
  --pill-bg:rgba(15,23,42,0.84);--pill-fg:#e2e8f0;
  --pill-active-bg:#93c5fd;--pill-active-fg:#0b1320;
  --menu-bg:rgba(15,23,42,0.82);--menu-fg:#f8fafc;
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
  transition:background .7s var(--ease-out),color .35s ease;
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

/* تم تیره Material You */
body.mode-dark{
  --bg1:#0a1019;--bg2:#0e1522;--bg3:#141d2e;
  --card:rgba(24,33,48,0.86);--card-strong:rgba(30,41,59,0.92);
  --card-border:rgba(255,255,255,0.08);--tile-bg:rgba(148,163,184,0.12);
  --fg:#f1f5f9;--muted:#94a3b8;--accent:#93c5fd;--accent-fg:#0b1320;
  --pill-bg:#93c5fd;--pill-fg:#0f172a;--pill-active-bg:#0f172a;--pill-active-fg:#f8fafc;
  --menu-bg:rgba(30,41,59,0.92);--menu-fg:#e2e8f0;--divider:rgba(255,255,255,0.08);
}

/* تم روشن Material You (دقیقاً مشابه تصاویر روشن ارسال‌شده) */
body.mode-light{
  --bg1:#c9d1dc;--bg2:#dce2ea;--bg3:#eef1f6;
  --card:rgba(248,250,252,0.82);--card-strong:rgba(255,255,255,0.92);
  --card-border:rgba(15,23,42,0.07);--tile-bg:rgba(148,163,184,0.18);
  --fg:#111827;--muted:#4b5563;--accent:#334e68;--accent-fg:#ffffff;
  --pill-bg:#3b4d63;--pill-fg:#e2e8f0;--pill-active-bg:#ffffff;--pill-active-fg:#111827;
  --menu-bg:#cbd5e1;--menu-fg:#1e293b;--divider:rgba(15,23,42,0.08);
}

#gl-bg,#fx-fg{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:block}
#gl-bg{z-index:0}
#fx-fg{z-index:1}

body.gfx-high .m-card,body.gfx-high .g-tile{
  backdrop-filter:blur(16px) saturate(130%);
  -webkit-backdrop-filter:blur(16px) saturate(130%);
}
body.wx-frost .m-card,body.wx-frost .g-tile{
  border-color:rgba(224,242,254,0.55);
  box-shadow:inset 0 2px 10px rgba(224,242,254,0.22);
}
body.wx-flash .m-card{border-color:rgba(186,230,253,0.75)}

.t-ltr{direction:ltr;unicode-bidi:isolate;display:inline-block;font-variant-numeric:tabular-nums}
.inline-ico{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}

/* هدر فشرده برای تب‌های ۲، ۳ و ۴ */
.compact-header{
  display:none;align-items:center;justify-content:center;gap:10px;
  padding:8px 0 6px;text-align:center;
}
.compact-header.show{display:flex}
.ch-temp{font-size:28px;font-weight:700;letter-spacing:-0.5px}
.ch-city{font-size:15px;font-weight:600;color:var(--muted)}
.ch-cond{font-size:14px;font-weight:500;color:var(--muted)}

.app{
  position:relative;z-index:2;max-width:460px;margin:0 auto;
  padding:calc(12px + env(safe-area-inset-top,0px)) 16px calc(104px + env(safe-area-inset-bottom,0px));
  display:flex;flex-direction:column;gap:14px;
}

/* بنرهای وضعیت */
.notice-banner,.preview-bar,.stale-bar{
  display:none;align-items:center;justify-content:space-between;gap:10px;
  padding:10px 14px;border-radius:18px;font-size:12.5px;font-weight:600;line-height:1.6;
}
.notice-banner{background:rgba(245,158,11,0.22);border:1px solid rgba(251,191,36,0.45)}
.preview-bar{background:rgba(37,99,235,0.28);border:1px solid rgba(147,197,253,0.45)}
.stale-bar{background:var(--card);border:1px solid var(--card-border);color:var(--muted);font-size:11.5px}
.notice-banner.show,.preview-bar.show,.stale-bar.show{display:flex}
.preview-exit{
  background:var(--fg);color:var(--bg1);border:none;border-radius:999px;
  padding:4px 12px;font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;flex-shrink:0;
}

.tab-view{display:none;flex-direction:column;gap:14px;animation:fadeUp .28s var(--ease-out)}
.tab-view.active{display:flex}
@keyframes fadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}

/* بخش هیرو با تایپوگرافی فوق‌نازک و کوهستان محو مشابه طرح مرجع */
.hero-wrap{
  position:relative;text-align:center;padding:6px 0 8px;overflow:hidden;border-radius:26px;
}
.hero-top-meta{
  display:flex;align-items:center;justify-content:space-between;
  padding:0 4px;margin-bottom:6px;
}
.city-pill-btn{
  display:inline-flex;align-items:center;gap:6px;
  background:var(--card);border:1px solid var(--card-border);color:var(--fg);
  padding:6px 14px;border-radius:999px;font-family:inherit;font-size:13.5px;font-weight:700;cursor:pointer;
}
.date-badge{font-size:12px;color:var(--muted);font-weight:500}

.hero-stage{
  position:relative;padding:12px 0 18px;
}
.mountain-bg{
  position:absolute;left:-6%;right:-6%;bottom:6px;width:112%;height:110px;
  opacity:0.22;pointer-events:none;z-index:0;
}
body.mode-light .mountain-bg{opacity:0.32}

.big-temp-wrap{
  position:relative;z-index:1;display:inline-flex;align-items:flex-start;justify-content:center;
  direction:ltr;unicode-bidi:isolate;margin:4px 0 8px;
}
.big-temp{
  font-size:138px;font-weight:100;line-height:0.92;letter-spacing:-6px;
  font-variant-numeric:tabular-nums;
  transition:transform .28s var(--ease-out),opacity .22s ease;
}
.big-temp.rolling{transform:translateY(-12px);opacity:0}
.big-deg{
  width:22px;height:22px;border:2px solid currentColor;border-radius:50%;
  margin-top:10px;margin-left:4px;opacity:0.85;
}

.hero-cond-row{
  position:relative;z-index:1;display:flex;align-items:center;justify-content:center;gap:8px;
  font-size:18px;font-weight:600;margin-top:4px;
}
.hero-mini-svg{width:28px;height:28px}
.hero-sub-row{
  position:relative;z-index:1;font-size:13px;color:var(--muted);margin-top:4px;
  display:flex;align-items:center;justify-content:center;gap:10px;
}
.hero-actions{
  position:relative;z-index:1;display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:14px;
}
.soft-pill{
  display:inline-flex;align-items:center;gap:6px;
  padding:7px 13px;border-radius:999px;background:var(--card);border:1px solid var(--card-border);
  font-size:12px;font-weight:500;color:var(--fg);
}
.action-pill{
  display:inline-flex;align-items:center;gap:6px;
  padding:7px 14px;border-radius:999px;background:var(--accent);color:var(--accent-fg);
  border:none;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;
}
.action-pill:active{transform:scale(0.96)}

/* کارت استاندارد Material You */
.m-card{
  background:var(--card);border:1px solid var(--card-border);
  border-radius:26px;padding:16px 18px;
}
.m-head{
  display:flex;justify-content:space-between;align-items:center;
  font-size:13px;font-weight:700;margin-bottom:10px;
}
.m-head-muted{font-size:12px;color:var(--muted);font-weight:500}

/* کارت نمودار بارش کپسولی (مشابه تصویر اول) */
.rain-summary-title{font-size:14px;font-weight:700;display:flex;align-items:center;gap:7px}
.rain-summary-sub{font-size:12.5px;color:var(--muted);margin:4px 0 14px}
.rain-bars-wrap{
  display:grid;grid-template-columns:repeat(12,1fr);gap:5px;align-items:end;
  height:62px;padding:4px 0;direction:ltr;
}
.r-bar-col{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:5px}
.r-bar{
  width:100%;min-height:8px;border-radius:999px;
  background:var(--tile-bg);transition:height .45s var(--ease-out),background .3s ease;
}
.r-bar.active{background:var(--accent)}
.r-lbl{font-size:9.5px;color:var(--muted);font-variant-numeric:tabular-nums}

/* پیش‌بینی ساعتی */
.hourly-row{display:flex;gap:14px;overflow-x:auto;padding:4px 0;scrollbar-width:none}
.hourly-row::-webkit-scrollbar{display:none}
.h-item{
  flex-shrink:0;min-width:52px;text-align:center;
  display:flex;flex-direction:column;align-items:center;gap:6px;
}
.h-time{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.h-svg{width:28px;height:28px}
.h-pop{font-size:10.5px;color:var(--accent);font-weight:700;min-height:14px}
.h-temp{font-size:14px;font-weight:700}

/* پیش‌بینی روزانه */
.daily-list{display:flex;flex-direction:column;gap:12px}
.d-row{display:grid;grid-template-columns:1.05fr 0.85fr 1.45fr;align-items:center;font-size:13.5px;font-weight:500}
.d-mid{display:flex;align-items:center;gap:6px;justify-content:center}
.d-svg{width:24px;height:24px}
.d-pop{font-size:11px;color:var(--accent);font-weight:600;min-width:28px}
.d-temps{display:flex;align-items:center;justify-content:flex-end;gap:8px;font-size:13px}
.bar-wrap{width:58px;height:5px;border-radius:99px;background:var(--divider);overflow:hidden;direction:ltr}
.bar-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,#60a5fa,#facc15)}

/* تب ۲: کاشی‌های هندسی Material You (مشابه تصاویر جزئیات) */
.geo-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.g-tile{
  position:relative;aspect-ratio:1/1;background:var(--card);border:1px solid var(--card-border);
  border-radius:30px;padding:14px;overflow:hidden;
  display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px;
}
.g-tile.circle{border-radius:50%}
.g-tile-lbl{font-size:11.5px;color:var(--muted);font-weight:600;display:flex;align-items:center;gap:5px;z-index:2}
.g-tile-val{font-size:30px;font-weight:600;line-height:1.1;z-index:2;font-variant-numeric:tabular-nums}
.g-tile-sub{font-size:11.5px;color:var(--muted);z-index:2;display:flex;align-items:center;gap:5px}

/* موج آب در کاشی رطوبت */
.hum-wave{
  position:absolute;left:0;right:0;bottom:0;background:var(--tile-bg);
  transition:height .6s var(--ease-out);z-index:0;border-top:2px solid var(--card-border);
}
.dew-chip{
  display:inline-flex;align-items:center;gap:5px;z-index:2;margin-top:2px;
  background:var(--accent);color:var(--accent-fg);padding:2px 9px;border-radius:999px;font-size:11px;font-weight:700;
}

/* حلقه دایره‌ای احتمال بارش و فشار هوا */
.ring-svg{position:absolute;inset:6px;width:calc(100% - 12px);height:calc(100% - 12px);z-index:1;pointer-events:none}
.ring-bg{fill:none;stroke:var(--tile-bg);stroke-width:6}
.ring-fg{fill:none;stroke:var(--accent);stroke-width:6;stroke-linecap:round;transition:stroke-dashoffset .7s var(--ease-out)}

/* پس‌زمینه هندسی ستاره‌ای / ابری در کاشی‌های AQI و ابر */
.shape-bg{position:absolute;inset:10px;width:calc(100% - 20px);height:calc(100% - 20px);fill:var(--tile-bg);z-index:0;pointer-events:none}
.aqi-dot{width:8px;height:8px;border-radius:50%;display:inline-block}
.compass-needle{width:16px;height:16px;transition:transform .7s var(--ease-spring)}

/* تب ۳: فعالیت‌ها (مشابه تصویر فعالیت‌ها با امتیاز و خط زمانی) */
.act-banner{
  background:var(--card);border:1px solid var(--card-border);border-radius:24px;
  padding:14px 16px;display:flex;align-items:center;gap:12px;
}
.act-card{
  background:var(--card);border:1px solid var(--card-border);border-radius:26px;
  padding:16px 18px;display:flex;flex-direction:column;gap:12px;
}
.act-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
.act-title{font-size:12px;color:var(--muted);font-weight:600;display:flex;align-items:center;gap:6px}
.act-status{font-size:15px;font-weight:700;margin-top:2px}
.act-score{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;direction:ltr}
.act-dots{display:grid;grid-template-columns:repeat(10,1fr);gap:5px;align-items:center;height:18px;direction:ltr}
.act-dot{height:8px;border-radius:999px;transition:height .35s ease}
.act-times{display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);direction:ltr;font-variant-numeric:tabular-nums}
.act-meta{font-size:11.5px;color:var(--muted)}

/* تب ۴: نجوم (مشابه تصویر طلوع/غروب، ماه و رویدادها) */
.astro-grid{display:grid;grid-template-columns:1fr 1fr;gap:2px;border-radius:26px;overflow:hidden;border:1px solid var(--card-border)}
.astro-cell{background:var(--card);padding:14px 16px}
.astro-lbl{font-size:11.5px;color:var(--muted);font-weight:600;margin-bottom:4px}
.astro-val{font-size:19px;font-weight:700;font-variant-numeric:tabular-nums}
.astro-sub{font-size:11px;color:var(--muted);margin-top:3px;font-variant-numeric:tabular-nums}

.moon-card{
  background:var(--card);border:1px solid var(--card-border);border-radius:26px;
  padding:16px 18px;display:flex;align-items:center;gap:16px;
}
.moon-disc{width:54px;height:54px;flex-shrink:0}
.moon-title{font-size:18px;font-weight:700}
.moon-sub{font-size:12.5px;color:var(--muted);margin-top:3px;line-height:1.6}

.events-list{display:flex;flex-direction:column;gap:2px;border-radius:26px;overflow:hidden;border:1px solid var(--card-border)}
.ev-row{
  background:var(--card);padding:13px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px;
}
.ev-left{display:flex;align-items:center;gap:10px}
.ev-name{font-size:13.5px;font-weight:600}
.ev-date{font-size:11.5px;color:var(--muted);margin-top:2px}

/* نوار ناوبری کپسولی شناور پایین + دکمه همبرگری (دقیقاً مشابه اسکرین‌شات‌ها) */
.bottom-dock{
  position:fixed;left:0;right:0;bottom:calc(16px + env(safe-area-inset-bottom,0px));
  z-index:35;display:flex;align-items:center;justify-content:center;gap:10px;
  padding:0 16px;pointer-events:none;
}
.nav-pill{
  pointer-events:auto;display:flex;align-items:center;gap:4px;
  background:var(--pill-bg);color:var(--pill-fg);
  padding:6px;border-radius:999px;
  box-shadow:0 12px 32px rgba(0,0,0,0.28);
}
.nav-btn{
  width:52px;height:44px;border-radius:999px;border:none;background:transparent;color:inherit;
  display:inline-flex;align-items:center;justify-content:center;cursor:pointer;
  transition:background .22s var(--ease-out),color .22s ease,transform .15s ease;
}
.nav-btn:active{transform:scale(0.92)}
.nav-btn.active{background:var(--pill-active-bg);color:var(--pill-active-fg)}
.nav-btn svg{width:21px;height:21px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}

.menu-sq-btn{
  pointer-events:auto;width:54px;height:54px;border-radius:18px;border:none;
  background:var(--menu-bg);color:var(--menu-fg);
  display:inline-flex;align-items:center;justify-content:center;cursor:pointer;
  box-shadow:0 12px 32px rgba(0,0,0,0.24);
  transition:transform .16s var(--ease-spring);
}
.menu-sq-btn:active{transform:scale(0.92)}
.menu-sq-btn svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round}

/* شیت منوی همبرگری + مودال‌ها */
.modal-bg{position:fixed;inset:0;z-index:60;background:rgba(4,8,18,0.65);display:none;align-items:flex-end;justify-content:center;padding:12px}
.modal-bg.center{align-items:center}
.modal-bg.open{display:flex}
.sheet-box,.modal-box{
  width:100%;max-width:430px;max-height:86vh;overflow-y:auto;
  background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,0.12);
  border-radius:28px;padding:20px;box-shadow:0 24px 50px rgba(0,0,0,0.48);
}
body.mode-light .sheet-box,body.mode-light .modal-box{background:#ffffff;color:#0f172a;border-color:rgba(15,23,42,0.1)}

.sheet-title{font-size:15px;font-weight:700;display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
.sec-lbl{font-size:12px;font-weight:700;opacity:0.78;margin:14px 0 8px}

.city-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
.city-opt{
  min-height:36px;padding:6px 8px;border-radius:12px;
  border:1px solid rgba(148,163,184,0.24);background:rgba(148,163,184,0.10);
  color:inherit;font-family:inherit;font-size:12px;font-weight:600;cursor:pointer;
}
.city-opt.active{background:#2563eb;color:#fff;border-color:transparent}

.mode-row{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
.sheet-links{display:flex;flex-direction:column;gap:8px;margin-top:14px}
.sheet-row-btn{
  display:flex;align-items:center;justify-content:space-between;text-decoration:none;
  width:100%;min-height:42px;padding:0 14px;border-radius:14px;
  border:1px solid rgba(148,163,184,0.22);background:rgba(148,163,184,0.08);
  color:inherit;font-family:inherit;font-size:12.5px;font-weight:600;cursor:pointer;
}
.safe-dot{width:7px;height:7px;border-radius:50%;background:#10b981;box-shadow:0 0 6px #10b981;display:inline-block}
.copyright-btn{
  text-align:center;font-size:11.5px;opacity:0.72;margin-top:16px;padding:6px;cursor:pointer;
}

/* مقایسه دو شهر داخل شیت */
.cmp-box{margin-top:10px;padding:12px;border-radius:16px;background:rgba(148,163,184,0.10)}
.cmp-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
.cmp-col{background:rgba(15,23,42,0.18);border-radius:12px;padding:10px 8px;text-align:center;font-size:12px;line-height:1.65}
body.mode-light .cmp-col{background:rgba(15,23,42,0.05)}
.cmp-select{width:100%;padding:7px 10px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:inherit;font-family:inherit;font-size:12px;font-weight:600}
.cmp-select option{background:#0f172a;color:#fff}

/* استایل‌های مودال حریم خصوصی و ادمین */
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
.ids-box{
  max-height:120px;overflow-y:auto;background:rgba(148,163,184,0.10);
  border:1px solid rgba(148,163,184,0.2);border-radius:12px;padding:8px 10px;
  font-size:11.5px;line-height:1.7;direction:ltr;text-align:left;user-select:text;-webkit-user-select:text;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace;
}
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
  <!-- هدر فشرده برای تب‌های جزئیات، فعالیت‌ها و نجوم -->
  <header class="compact-header" id="compact-header">
    <span class="ch-temp" id="ch-temp">--°</span>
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
    <span>اتصال لحظه‌ای برقرار نشد؛ آخرین اطلاعات ذخیره‌شده نمایش داده می‌شود.</span>
  </div>

  <div class="preview-bar" id="preview-bar">
    <span id="preview-label">پیش‌نمایش وضعیت هوا فعال است</span>
    <button class="preview-exit" id="preview-exit" type="button">بازگشت به واقعی</button>
  </div>

  <!-- ===================== تب ۱: امروز و پیش‌بینی ===================== -->
  <section class="tab-view active" id="tab-today">
    <div class="hero-wrap">
      <div class="hero-top-meta">
        <button class="city-pill-btn" id="open-city-sheet" type="button">
          <svg class="inline-ico" viewBox="0 0 24 24"><path d="M12 21s-6-5.7-6-10a6 6 0 1 1 12 0c0 4.3-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>
          <span id="city-name">شیراز</span>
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
          <span id="cond-line">در حال دریافت...</span>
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
    </div>

    <!-- کارت وضعیت بارش ساعتی با ستون‌های کپسولی -->
    <div class="m-card wx-collider">
      <div class="rain-summary-title">
        <svg class="inline-ico" viewBox="0 0 24 24"><path d="M20 16.2A4.5 4.5 0 0 0 17.5 8h-1.8A7 7 0 1 0 4 14.9"/><path d="M8 19v2m4-4v4m4-2v2"/></svg>
        <span id="rain-title">وضعیت بارش ساعات آینده</span>
      </div>
      <div class="rain-summary-sub" id="rain-sub">بررسی احتمال بارش در ۱۲ ساعت پیش‌رو</div>
      <div class="rain-bars-wrap" id="rain-bars"></div>
    </div>

    <!-- پیش‌بینی ساعتی -->
    <div class="m-card wx-collider">
      <div class="m-head">
        <span>پیش‌بینی ساعتی</span>
        <span class="m-head-muted" id="upd-time">آپدیت ۱۰ دقیقه‌ای</span>
      </div>
      <div class="hourly-row" id="hourly-row"></div>
    </div>

    <!-- پیش‌بینی روزهای آینده -->
    <div class="m-card wx-collider">
      <div class="m-head">
        <span>روزهای آینده</span>
        <span class="m-head-muted">احتمال بارش</span>
      </div>
      <div class="daily-list" id="daily-list"></div>
    </div>
  </section>

  <!-- ===================== تب ۲: جزئیات هندسی ===================== -->
  <section class="tab-view" id="tab-details">
    <div class="geo-grid">
      <!-- رطوبت + نقطه شبنم -->
      <div class="g-tile wx-collider">
        <div class="hum-wave" id="hum-wave" style="height:40%"></div>
        <div class="g-tile-lbl">رطوبت هوا</div>
        <div class="g-tile-val" id="d-hum">--٪</div>
        <div class="dew-chip" id="d-dew">نقطه شبنم --°</div>
      </div>

      <!-- شاخص آلودگی هوا (ستاره‌ای Material You) -->
      <div class="g-tile circle wx-collider">
        <svg class="shape-bg" viewBox="0 0 100 100">
          <path d="M50 4 L60 14 L74 11 L79 25 L92 31 L89 45 L97 57 L87 68 L88 82 L74 86 L65 97 L50 92 L35 97 L26 86 L12 82 L13 68 L3 57 L11 45 L8 31 L21 25 L26 11 L40 14 Z"/>
        </svg>
        <div class="g-tile-lbl">آلودگی هوا (AQI)</div>
        <div class="g-tile-val" id="d-aqi">--</div>
        <div class="g-tile-sub"><span class="aqi-dot" id="d-aqi-dot"></span><span id="d-aqi-sub">...</span></div>
      </div>

      <!-- احتمال بارش (حلقه دایره‌ای) -->
      <div class="g-tile circle wx-collider">
        <svg class="ring-svg" viewBox="0 0 100 100">
          <circle class="ring-bg" cx="50" cy="50" r="42"/>
          <circle class="ring-fg" id="pop-ring" cx="50" cy="50" r="42" stroke-dasharray="264" stroke-dashoffset="264" transform="rotate(-90 50 50)"/>
        </svg>
        <div class="g-tile-lbl">احتمال بارش</div>
        <div class="g-tile-val" id="d-pop">--٪</div>
        <div class="g-tile-sub">بیشینه امروز</div>
      </div>

      <!-- میزان بارش (mm) -->
      <div class="g-tile wx-collider">
        <div class="g-tile-lbl">میزان بارندگی</div>
        <div class="g-tile-val"><span id="d-precip" class="t-ltr">0</span> <span style="font-size:13px;font-weight:500">mm</span></div>
        <div class="g-tile-sub">بارش فعلی</div>
      </div>

      <!-- فشار هوا (حلقه دایره‌ای) -->
      <div class="g-tile circle wx-collider">
        <svg class="ring-svg" viewBox="0 0 100 100">
          <circle class="ring-bg" cx="50" cy="50" r="42"/>
          <circle class="ring-fg" id="press-ring" cx="50" cy="50" r="42" stroke-dasharray="264" stroke-dashoffset="130" transform="rotate(135 50 50)"/>
        </svg>
        <div class="g-tile-lbl">فشار هوا</div>
        <div class="g-tile-val" id="d-press">----</div>
        <div class="g-tile-sub">hPa</div>
      </div>

      <!-- پوشش ابر (شکل ابری چهاربرگ) -->
      <div class="g-tile circle wx-collider">
        <svg class="shape-bg" viewBox="0 0 100 100">
          <circle cx="34" cy="36" r="28"/><circle cx="66" cy="36" r="28"/>
          <circle cx="34" cy="64" r="28"/><circle cx="66" cy="64" r="28"/>
        </svg>
        <div class="g-tile-lbl">پوشش ابر</div>
        <div class="g-tile-val" id="d-cloud">--٪</div>
        <div class="g-tile-sub">آسمان فعلی</div>
      </div>

      <!-- سرعت و جهت باد -->
      <div class="g-tile wx-collider">
        <div class="g-tile-lbl">سرعت باد</div>
        <div class="g-tile-val" style="display:flex;align-items:center;gap:6px">
          <span id="d-wind">--</span>
          <svg class="compass-needle" id="m-warrow" viewBox="0 0 24 24"><path d="M12 3l4 14-4-3-4 3 4-14z" fill="currentColor" stroke="none"/></svg>
        </div>
        <div class="g-tile-sub" id="d-wdir">کیلومتر/ساعت</div>
      </div>

      <!-- مدت آفتاب و روشنایی روز -->
      <div class="g-tile wx-collider">
        <div class="g-tile-lbl">روشنایی روز</div>
        <div class="g-tile-val" style="font-size:24px" id="d-daylight">--</div>
        <div class="g-tile-sub" id="d-sunshine">آفتاب: --</div>
      </div>
    </div>
  </section>

  <!-- ===================== تب ۳: فعالیت‌های روزانه ===================== -->
  <section class="tab-view" id="tab-activities">
    <div class="act-banner wx-collider">
      <svg class="inline-ico" style="width:24px;height:24px;color:var(--accent)" viewBox="0 0 24 24"><path d="M23 12a11.05 11.05 0 0 0-22 0zm-5 7a3 3 0 0 1-6 0v-7"/></svg>
      <div>
        <div style="font-size:11.5px;color:var(--muted);font-weight:600">چتر لازم است؟</div>
        <div style="font-size:14.5px;font-weight:700;margin-top:2px" id="act-umbrella">...</div>
      </div>
    </div>
    <div id="activities-list" style="display:flex;flex-direction:column;gap:12px"></div>
  </section>

  <!-- ===================== تب ۴: نجوم و شب یلدا ===================== -->
  <section class="tab-view" id="tab-astro">
    <div class="astro-grid wx-collider">
      <div class="astro-cell">
        <div class="astro-lbl">طلوع آفتاب</div>
        <div class="astro-val t-ltr" id="a-sr">--:--</div>
        <div class="astro-sub" id="a-daylen">طول روز: --</div>
      </div>
      <div class="astro-cell">
        <div class="astro-lbl">غروب آفتاب</div>
        <div class="astro-val t-ltr" id="a-ss">--:--</div>
        <div class="astro-sub" id="a-nightlen">طول شب: --</div>
      </div>
      <div class="astro-cell">
        <div class="astro-lbl">ساعت طلایی (عکاسی)</div>
        <div class="astro-val t-ltr" style="font-size:15px" id="a-golden">--:--</div>
        <div class="astro-sub">پیش از غروب</div>
      </div>
      <div class="astro-cell">
        <div class="astro-lbl">ساعت آبی</div>
        <div class="astro-val t-ltr" style="font-size:15px" id="a-blue">--:--</div>
        <div class="astro-sub">پس از غروب</div>
      </div>
    </div>

    <div class="moon-card wx-collider">
      <svg class="moon-disc" id="moon-svg" viewBox="0 0 64 64"></svg>
      <div>
        <div style="font-size:11.5px;color:var(--muted);font-weight:600">فاز فعلی ماه</div>
        <div class="moon-title" id="moon-phase">...</div>
        <div class="moon-sub" id="moon-sub">...</div>
      </div>
    </div>

    <div class="events-list wx-collider" id="astro-events"></div>
  </section>
</main>

<!-- نوار ناوبری کپسولی شناور پایین + دکمه همبرگری -->
<nav class="bottom-dock" aria-label="ناوبری اصلی">
  <div class="nav-pill">
    <button class="nav-btn active" data-tab="today" type="button" aria-label="امروز">
      <svg viewBox="0 0 24 24"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>
    </button>
    <button class="nav-btn" data-tab="details" type="button" aria-label="جزئیات">
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l2.5 2.5"/></svg>
    </button>
    <button class="nav-btn" data-tab="activities" type="button" aria-label="فعالیت‌ها">
      <svg viewBox="0 0 24 24"><circle cx="13" cy="4" r="2"/><path d="M7 21l3-6 2 2v4m4-7l-2.5-3.5L9 11l-3 3m10-2l3-2"/></svg>
    </button>
    <button class="nav-btn" data-tab="astro" type="button" aria-label="نجوم">
      <svg viewBox="0 0 24 24"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 3v4m2-2h-4"/></svg>
    </button>
  </div>
  <button class="menu-sq-btn" id="menu-open-btn" type="button" aria-label="منو و شهرها">
    <svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
  </button>
</nav>

<!-- شیت منوی همبرگری (شهرها، تم، مقایسه، کانال، حریم خصوصی، پنل ادمین) -->
<div class="modal-bg" id="menu-sheet">
  <div class="sheet-box">
    <div class="sheet-title">
      <span>شهرها و تنظیمات</span>
      <button type="button" id="menu-close-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button>
    </div>

    <div class="sec-lbl">انتخاب شهر (۱۶ شهر استان فارس)</div>
    <div class="city-grid" id="city-grid"></div>

    <div class="sec-lbl">حالت نمایش ظاهر</div>
    <div class="mode-row">
      <button class="city-opt" data-mode="sky" type="button">آسمان زنده</button>
      <button class="city-opt" data-mode="light" type="button">روشن</button>
      <button class="city-opt" data-mode="dark" type="button">تیره</button>
    </div>

    <div class="sec-lbl">مقایسه سریع با شهر دوم</div>
    <div class="cmp-box">
      <select class="cmp-select" id="cmp-select" aria-label="انتخاب شهر دوم"></select>
      <div class="cmp-grid" id="cmp-grid"></div>
    </div>

    <div class="sheet-links">
      <a class="sheet-row-btn" id="ch-link" href="https://t.me/TatiliFars" target="_blank" rel="noopener">
        <span>کانال تعطیلی فارس (@TatiliFars)</span>
        <span>↗</span>
      </a>
      <button class="sheet-row-btn" id="privacy-btn" type="button">
        <span style="display:flex;align-items:center;gap:8px"><span class="safe-dot"></span> بیانیه حریم خصوصی و امنیت</span>
        <span>‹</span>
      </button>
    </div>

    <div class="copyright-btn" id="copyright-trigger">
      © All rights reserved by <b>Parsa Juju</b>
    </div>
  </div>
</div>

<!-- مودال حریم خصوصی -->
<div class="modal-bg center" id="privacy-modal">
  <div class="modal-box">
    <div class="sheet-title">
      <span>بیانیه حریم خصوصی و امنیت</span>
      <span class="safe-dot"></span>
    </div>
    <div class="modal-intro">حفظ حریم خصوصی و امنیت داده‌های شما اولویت اصلی ماست:</div>
    <ul class="modal-list">
      <li>• <b>عدم دسترسی به سخت‌افزار:</b> هیچ دسترسی به دوربین، میکروفون، مخاطبین، پیام‌ها، گالری یا موقعیت مکانی (GPS) شما نداریم.</li>
      <li>• <b>ذخیره‌سازی محلی:</b> شهر انتخابی و تنظیمات نمایش روی حافظه گوشی شما می‌ماند.</li>
      <li>• <b>ارتباط امن:</b> تمام ارتباطات رمزنگاری‌شده (HTTPS) و محافظت‌شده است.</li>
    </ul>
    <button class="modal-close" id="privacy-close" type="button">متوجه شدم</button>
  </div>
</div>

<!-- مودال پنل مدیریت مخفی -->
<div class="modal-bg center" id="admin-modal">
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

      <div class="adm-sec-title">کیفیت گرافیک و انیمیشن (هوشمند)</div>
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

const HEADER_COLORS = {
  "theme-clear-day": "#0d3d85", "theme-clear-night": "#050a14",
  "theme-partly-day": "#1a467a", "theme-partly-night": "#081020",
  "theme-cloudy": "#243140", "theme-cloudy-night": "#0c1320",
  "theme-drizzle": "#152738", "theme-rain": "#0b1420",
  "theme-heavy-rain": "#08101a", "theme-hail": "#121e2b",
  "theme-storm": "#060911", "theme-snow": "#263d54",
  "theme-sleet": "#1b2c3d", "theme-fog": "#2c3640",
  "theme-dust": "#4d3720", "theme-windstorm": "#1b2530",
  "mode-dark": "#0a1019", "mode-light": "#c9d1dc",
};

const FX_PRESETS = [
  { key: "clear-day", label: "آفتابی" },
  { key: "clear-night", label: "شب صاف" },
  { key: "partly-day", label: "نیمه‌ابری روز" },
  { key: "partly-night", label: "نیمه‌ابری شب" },
  { key: "cloudy", label: "تمام ابری روز" },
  { key: "cloudy-night", label: "تمام ابری شب" },
  { key: "drizzle", label: "نم‌نم باران" },
  { key: "rain", label: "بارانی" },
  { key: "heavy-rain", label: "بارش شدید" },
  { key: "hail", label: "تگرگ" },
  { key: "storm", label: "رعدوبرق" },
  { key: "snow", label: "برفی" },
  { key: "sleet", label: "برف و باران" },
  { key: "fog", label: "مه‌آلود" },
  { key: "dust", label: "غبارآلود" },
  { key: "windstorm", label: "طوفان و گردباد" },
  { key: "real", label: "حالت واقعی" },
];

const QUALITY_OPTIONS = [
  { key: "auto", label: "هوشمند" },
  { key: "high", label: "بالا" },
  { key: "medium", label: "متعادل" },
  { key: "low", label: "سبک" },
];

let appData = INITIAL_DATA;
let selectedCityId = localStorage.getItem("tf_city") || "shiraz";
let compareCityId = localStorage.getItem("tf_cmp_city") || "marvdasht";
let displayMode = localStorage.getItem("tf_mode") || "dark";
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

if (!appData) {
  try {
    const cached = localStorage.getItem("tf_cache");
    if (cached) {
      appData = JSON.parse(cached);
      document.getElementById("stale-bar").classList.add("show");
    }
  } catch {}
} else if (INITIAL_STALE) {
  document.getElementById("stale-bar").classList.add("show");
}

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
  let platform = "web";
  let uid = "";
  let initData = "";
  if (window.Telegram?.WebApp?.initDataUnsafe?.user?.id) {
    platform = "tg";
    uid = String(window.Telegram.WebApp.initDataUnsafe.user.id);
    initData = window.Telegram.WebApp.initData || "";
  } else if (window.Bale?.WebApp?.initDataUnsafe?.user?.id) {
    platform = "bale";
    uid = String(window.Bale.WebApp.initDataUnsafe.user.id);
  } else if (IS_BALE_HOST) {
    platform = "bale";
  }
  trackedSession = true;
  fetch("/api/track", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Page-Token": PAGE_TOKEN,
      ...(initData ? { "X-Tg-Init-Data": initData } : {}),
    },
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
  if (txt && txt.trim()) {
    span.textContent = txt.trim();
    box.classList.add("show");
  } else {
    span.textContent = "";
    box.classList.remove("show");
  }
}
setNoticeUI(INITIAL_NOTICE);

/* ==================== موتور گرافیک هوشمند ۳‌سطحی (WebGL + ذرات) ==================== */
const WeatherEngine = (() => {
  const glCanvas = document.getElementById("gl-bg");
  const fxCanvas = document.getElementById("fx-fg");
  const ctx = fxCanvas.getContext("2d", { alpha: true });

  const TIER_CFG = {
    2: { name: "بالا", glScale: 0.7, dprMax: 1.5, density: 1.0, fpsCap: 60, useGl: true, splashes: true },
    1: { name: "متعادل", glScale: 0.46, dprMax: 1.05, density: 0.56, fpsCap: 60, useGl: true, splashes: true },
    0: { name: "سبک", glScale: 0.30, dprMax: 0.85, density: 0.25, fpsCap: 30, useGl: false, splashes: false },
  };

  const SCENE_PARAMS = {
    "clear-day":    { top:[0.05,0.24,0.52], mid:[0.12,0.38,0.72], bot:[0.31,0.58,0.86], cloud:0.12, fog:0.04, sun:0.48, night:0.0, dust:0.0, spd:0.15 },
    "clear-night":  { top:[0.02,0.03,0.08], mid:[0.04,0.08,0.19], bot:[0.09,0.16,0.33], cloud:0.05, fog:0.04, sun:0.00, night:1.0, dust:0.0, spd:0.10 },
    "partly-day":   { top:[0.10,0.27,0.49], mid:[0.20,0.42,0.65], bot:[0.42,0.59,0.77], cloud:0.58, fog:0.08, sun:0.30, night:0.0, dust:0.0, spd:0.22 },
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

  let W = window.innerWidth;
  let H = window.innerHeight;
  let dpr = 1;
  let rafId = 0;
  let lastTs = 0;
  let timeSec = 0;
  let running = false;

  let fpsCurrent = 60;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let slowWindows = 0;

  let gl = null;
  let glProg = null;
  let glUni = null;
  let glReady = false;

  let flashVal = 0;
  let flashX = 0.5;
  let nextFlashAt = 3.2;

  let drops = [];
  let glassBeads = [];
  let hailStones = [];
  let flakes = [];
  let stars = [];
  let dustGrains = [];
  let windStreaks = [];

  function cloneParams(p) {
    return {
      top: p.top.slice(), mid: p.mid.slice(), bot: p.bot.slice(),
      cloud: p.cloud, fog: p.fog, sun: p.sun, night: p.night, dust: p.dust, spd: p.spd,
    };
  }

  function detectInitialTier() {
    if (qualityPref === "high") return 2;
    if (qualityPref === "medium") return 1;
    if (qualityPref === "low") return 0;
    try { if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0; } catch {}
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
        "uniform float u_t;",
        "uniform vec2 u_res;",
        "uniform vec3 u_top,u_mid,u_bot;",
        "uniform float u_cloud,u_fog,u_sun,u_night,u_dust,u_spd,u_flash,u_flashX;",
        "float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}",
        "float noise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);}",
        "float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+vec2(17.1,31.7);a*=0.5;}return v;}",
        "void main(){",
        "  vec2 uv=v_uv;",
        "  float asp=u_res.x/max(u_res.y,1.0);",
        "  vec2 p=vec2((uv.x-0.5)*asp,uv.y);",
        "  vec3 col=mix(u_bot,u_mid,smoothstep(0.0,0.55,uv.y));",
        "  col=mix(col,u_top,smoothstep(0.45,1.0,uv.y));",
        "  float t=u_t*u_spd;",
        "  vec2 cUv=vec2(p.x*1.25-t*0.18,p.y*1.95);",
        "  float c1=fbm(cUv);",
        "  float c2=fbm(cUv*1.85+vec2(t*0.11,-t*0.04));",
        "  float density=c1*0.65+c2*0.35;",
        "  float cLit=fbm(cUv+vec2(0.10,0.14));",
        "  float shade=clamp((cLit-c1)*2.4+0.55,0.0,1.0);",
        "  float lowEdge=mix(0.42,0.22,u_cloud);",
        "  float cloudMask=smoothstep(lowEdge,lowEdge+0.42,density)*smoothstep(0.06,0.75,uv.y);",
        "  vec3 dayHi=mix(vec3(0.95,0.97,1.0),vec3(0.68,0.74,0.82),smoothstep(0.5,1.0,u_cloud));",
        "  vec3 dayLo=mix(vec3(0.58,0.68,0.80),vec3(0.30,0.36,0.45),smoothstep(0.5,1.0,u_cloud));",
        "  vec3 nightHi=vec3(0.42,0.52,0.68);",
        "  vec3 nightLo=vec3(0.10,0.15,0.24);",
        "  vec3 cloudCol=mix(mix(dayLo,dayHi,shade),mix(nightLo,nightHi,shade),u_night);",
        "  cloudCol=mix(cloudCol,vec3(0.80,0.64,0.45),u_dust*0.75);",
        "  col=mix(col,cloudCol,cloudMask*u_cloud*mix(0.60,0.74,u_night));",
        "  if(u_sun>0.01){",
        "    vec2 sunPos=vec2(0.42*asp,1.02);",
        "    float sd=length(p-sunPos);",
        "    float glow=exp(-sd*2.4)*0.22+exp(-sd*6.5)*0.14;",
        "    col+=vec3(1.0,0.93,0.76)*glow*u_sun;",
        "  }",
        "  if(u_fog>0.05){",
        "    float fg=fbm(vec2(p.x*1.1+u_t*0.03,uv.y*1.7));",
        "    float fogGrad=smoothstep(0.92,0.04,uv.y);",
        "    vec3 fogCol=mix(vec3(0.76,0.81,0.86),vec3(0.76,0.60,0.40),u_dust);",
        "    col=mix(col,fogCol,(0.18+fg*0.52)*fogGrad*u_fog);",
        "  }",
        "  if(u_flash>0.01){",
        "    vec2 lp=vec2((u_flashX-0.5)*asp,0.82);",
        "    float lGlow=exp(-length(p-lp)*2.2)*(0.55+0.45*cloudMask);",
        "    col+=vec3(0.78,0.89,1.0)*lGlow*u_flash*0.85;",
        "  }",
        "  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);",
        "}"
      ].join("\\n");

      function compile(type, src) {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
      }
      const vs = compile(gl.VERTEX_SHADER, vsSrc);
      const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return;
      glProg = gl.createProgram();
      gl.attachShader(glProg, vs);
      gl.attachShader(glProg, fs);
      gl.linkProgram(glProg);
      if (!gl.getProgramParameter(glProg, gl.LINK_STATUS)) return;

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(glProg, "a_pos");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      glUni = {
        t: gl.getUniformLocation(glProg, "u_t"),
        res: gl.getUniformLocation(glProg, "u_res"),
        top: gl.getUniformLocation(glProg, "u_top"),
        mid: gl.getUniformLocation(glProg, "u_mid"),
        bot: gl.getUniformLocation(glProg, "u_bot"),
        cloud: gl.getUniformLocation(glProg, "u_cloud"),
        fog: gl.getUniformLocation(glProg, "u_fog"),
        sun: gl.getUniformLocation(glProg, "u_sun"),
        night: gl.getUniformLocation(glProg, "u_night"),
        dust: gl.getUniformLocation(glProg, "u_dust"),
        spd: gl.getUniformLocation(glProg, "u_spd"),
        flash: gl.getUniformLocation(glProg, "u_flash"),
        flashX: gl.getUniformLocation(glProg, "u_flashX"),
      };
      glReady = true;
    } catch { glReady = false; }
  }

  function applyTierClasses() {
    document.body.classList.toggle("gfx-high", tier === 2);
    const showGl = glReady && TIER_CFG[tier].useGl && displayMode === "sky";
    glCanvas.style.display = showGl ? "block" : "none";
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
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

  function rand(a, b) { return a + Math.random() * (b - a); }

  function createDrop(randomY, mode) {
    const depth = rand(0.35, 1.0);
    const isHeavy = mode === "heavy-rain" || mode === "storm";
    const speed = mode === "drizzle" ? rand(250, 390) : isHeavy ? rand(760, 1080) : rand(480, 720);
    return {
      x: rand(-W * 0.1, W * 1.15),
      y: randomY ? rand(-H * 0.2, H) : rand(-H * 0.3, -15),
      vy: speed * (0.65 + depth * 0.45),
      vx: -speed * (isHeavy ? 0.18 : 0.10),
      len: (isHeavy ? 26 : 16) * depth,
      w: 0.8 + depth * 0.65,
      alpha: rand(0.18, 0.50) * depth,
    };
  }

  function initParticles(newScene) {
    scene = newScene;
    targetP = SCENE_PARAMS[newScene] || SCENE_PARAMS["clear-day"];
    const d = TIER_CFG[tier].density;

    drops = [];
    glassBeads = [];
    hailStones = [];
    flakes = [];
    stars = [];
    dustGrains = [];
    windStreaks = [];
    flashVal = 0;
    nextFlashAt = rand(2.2, 4.8);

    if (["drizzle", "rain", "heavy-rain", "storm", "sleet"].includes(scene)) {
      const rc = Math.max(12, Math.round((scene === "heavy-rain" ? 90 : scene === "storm" ? 80 : 52) * d));
      for (let i = 0; i < rc; i++) drops.push(createDrop(true, scene === "sleet" ? "rain" : scene));
      /* قطرات ظریف روی شیشه صفحه مشابه اسکرین‌شات‌های بارانی */
      const bc = Math.max(6, Math.round(18 * d));
      for (let i = 0; i < bc; i++) {
        glassBeads.push({
          x: rand(16, W - 16), y: rand(20, H - 40),
          r: rand(2.2, 5.2), vy: rand(6, 22), slide: Math.random() < 0.45,
          alpha: rand(0.18, 0.42),
        });
      }
    }
    if (scene === "hail") {
      const hc = Math.max(12, Math.round(40 * d));
      for (let i = 0; i < hc; i++) hailStones.push({ x: rand(0, W), y: rand(-H * 0.2, H), vx: -rand(90, 160), vy: rand(620, 880), r: rand(2.2, 4.2), alpha: rand(0.5, 0.88) });
    }
    if (scene === "snow" || scene === "sleet") {
      const fc = Math.max(12, Math.round(46 * d));
      for (let i = 0; i < fc; i++) flakes.push({ x: rand(0, W), y: rand(0, H), r: rand(1.6, 4.2), vy: rand(22, 58), sway: rand(10, 24), phase: rand(0, 6.28), alpha: rand(0.3, 0.8) });
    }
    if (scene === "clear-night" || scene === "partly-night") {
      const sc = Math.max(14, Math.round(48 * d));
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

  function lerp(a, b, k) { return a + (b - a) * k; }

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
      if (flashVal > 0) { flashVal = Math.max(0, flashVal - dt * 2.8); document.body.classList.toggle("wx-flash", flashVal > 0.45); }
      else document.body.classList.remove("wx-flash");
    } else {
      flashVal = 0;
      document.body.classList.remove("wx-flash");
    }

    if (glReady && TIER_CFG[tier].useGl && displayMode === "sky") {
      gl.useProgram(glProg);
      gl.uniform1f(glUni.t, timeSec);
      gl.uniform2f(glUni.res, glCanvas.width, glCanvas.height);
      gl.uniform3fv(glUni.top, curP.top);
      gl.uniform3fv(glUni.mid, curP.mid);
      gl.uniform3fv(glUni.bot, curP.bot);
      gl.uniform1f(glUni.cloud, curP.cloud);
      gl.uniform1f(glUni.fog, curP.fog);
      gl.uniform1f(glUni.sun, curP.sun);
      gl.uniform1f(glUni.night, curP.night);
      gl.uniform1f(glUni.dust, curP.dust);
      gl.uniform1f(glUni.spd, curP.spd);
      gl.uniform1f(glUni.flash, flashVal);
      gl.uniform1f(glUni.flashX, flashX);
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
        ctx.strokeStyle = isLight ? "rgba(51,78,104," + (d.alpha * 0.48).toFixed(2) + ")" : "rgba(219,239,254," + d.alpha.toFixed(2) + ")";
        ctx.lineWidth = d.w;
        ctx.beginPath();
        ctx.moveTo(d.x - (d.vx / d.vy) * d.len, d.y - d.len);
        ctx.lineTo(d.x, d.y);
        ctx.stroke();
      }
    }

    /* رندر قطرات آب روی شیشه */
    if (glassBeads.length) {
      for (let i = 0; i < glassBeads.length; i++) {
        const b = glassBeads[i];
        if (b.slide) { b.y += b.vy * dt; if (b.y > H + 12) { b.y = -10; b.x = rand(16, W - 16); } }
        const rg = ctx.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, 0.2, b.x, b.y, b.r);
        rg.addColorStop(0, "rgba(255,255,255," + (b.alpha * 1.1).toFixed(2) + ")");
        rg.addColorStop(0.7, isLight ? "rgba(100,116,139," + (b.alpha * 0.35).toFixed(2) + ")" : "rgba(148,163,184," + (b.alpha * 0.25).toFixed(2) + ")");
        rg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (hailStones.length) {
      for (let i = 0; i < hailStones.length; i++) {
        const h = hailStones[i];
        h.x += h.vx * dt; h.y += h.vy * dt;
        if (h.y > H + 14) { h.y = -12; h.x = rand(0, W * 1.1); }
        ctx.fillStyle = isLight ? "rgba(30,64,120," + (h.alpha * 0.55).toFixed(2) + ")" : "rgba(241,248,255," + h.alpha.toFixed(2) + ")";
        ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); ctx.fill();
      }
    }

    if (flakes.length) {
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.vy * dt;
        const sx = f.x + Math.sin(timeSec + f.phase) * f.sway;
        if (f.y > H + 14) { f.y = -12; f.x = rand(0, W); }
        ctx.fillStyle = isLight ? "rgba(100,116,139," + (f.alpha * 0.45).toFixed(2) + ")" : "rgba(248,250,252," + f.alpha.toFixed(2) + ")";
        ctx.beginPath(); ctx.arc(sx, f.y, f.r, 0, Math.PI * 2); ctx.fill();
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

  initWebGL();
  applyTierClasses();
  resize();
  window.addEventListener("resize", () => { resize(); initParticles(scene); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { running = false; if (rafId) cancelAnimationFrame(rafId); }
    else { running = true; lastTs = 0; rafId = requestAnimationFrame(loop); }
  });
  running = true;
  rafId = requestAnimationFrame(loop);

  return {
    setScene: initParticles,
    setQuality(pref) {
      qualityPref = pref;
      try { localStorage.setItem("tf_gfx", pref); } catch {}
      tier = detectInitialTier();
      applyTierClasses(); resize(); initParticles(scene);
    },
    syncMode: applyTierClasses,
    getInfo() { return { pref: qualityPref, tierName: TIER_CFG[tier].name, fps: fpsCurrent, webgl: glReady && TIER_CFG[tier].useGl }; },
  };
})();

/* ==================== مدیریت تب‌ها و شیت منو ==================== */
function switchTab(tabName) {
  activeTab = tabName;
  document.querySelectorAll(".tab-view").forEach((el) => el.classList.toggle("active", el.id === "tab-" + tabName));
  document.querySelectorAll(".nav-btn").forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tabName));
  document.getElementById("compact-header").classList.toggle("show", tabName !== "today");
  window.scrollTo({ top: 0, behavior: "smooth" });
}
document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));

const menuSheet = document.getElementById("menu-sheet");
function openMenuSheet() { menuSheet.classList.add("open"); renderCompare(); }
function closeMenuSheet() { menuSheet.classList.remove("open"); }
document.getElementById("menu-open-btn").addEventListener("click", openMenuSheet);
document.getElementById("open-city-sheet").addEventListener("click", openMenuSheet);
document.getElementById("menu-close-x").addEventListener("click", closeMenuSheet);
menuSheet.addEventListener("click", (e) => { if (e.target === menuSheet) closeMenuSheet(); });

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
applyDisplayMode();

function windDirFa(deg) {
  const dirs = ["شمالی", "شمال‌شرقی", "شرقی", "جنوب‌شرقی", "جنوبی", "جنوب‌غربی", "غربی", "شمال‌غربی"];
  return dirs[Math.round(((deg % 360) / 45)) % 8];
}

function getClothingTip(c, sceneKey) {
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
  if ([96, 99].includes(code)) return { label: "تگرگ و رگبار", iconType: "hail", scene: "hail" };
  if (code === 95) return { label: "رعدوبرق و رگبار", iconType: "storm", scene: "storm" };
  if ([65, 82].includes(code)) return { label: "بارش شدید", iconType: "heavy-rain", scene: "heavy-rain" };
  if ([56, 57, 66, 67].includes(code)) return { label: "برف و باران", iconType: "sleet", scene: "sleet" };
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: "برفی", iconType: "snow", scene: "snow" };
  if ([51, 53, 55].includes(code)) return { label: "نم‌نم باران", iconType: "drizzle", scene: "drizzle" };
  if ([61, 63, 80, 81].includes(code)) return { label: "بارانی", iconType: "rain", scene: "rain" };
  if ((wind || 0) >= 48) return { label: "طوفان باد", iconType: "windstorm", scene: "windstorm" };
  if ([45, 48].includes(code)) return { label: "مه‌آلود", iconType: "fog", scene: "fog" };
  if (aqi >= 150) return { label: "غبارآلود", iconType: "dust", scene: "dust" };
  if (code === 3) return { label: "تمام ابری", iconType: isDay ? "cloudy" : "cloudy-night", scene: isDay ? "cloudy" : "cloudy-night" };
  if (code === 1 || code === 2) return { label: "نیمه‌ابری", iconType: isDay ? "partly-day" : "partly-night", scene: isDay ? "partly-day" : "partly-night" };
  return { label: isDay ? "صاف و آفتابی" : "صاف و پرستاره", iconType: isDay ? "clear-day" : "clear-night", scene: isDay ? "clear-day" : "clear-night" };
}

function aqiMeta(aqi) {
  if (aqi <= 50) return { label: "پاک", color: "#22c55e" };
  if (aqi <= 100) return { label: "قابل قبول", color: "#eab308" };
  if (aqi <= 150) return { label: "ناسالم (حساس)", color: "#f97316" };
  if (aqi <= 200) return { label: "ناسالم", color: "#ef4444" };
  return { label: "بسیار ناسالم", color: "#a855f7" };
}

function startWindCompass(deg, speed) {
  baseWindDir = deg || 0;
  baseWindSpeed = speed || 0;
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
  let total = parts[0] * 60 + parts[1] + deltaMin;
  total = ((total % 1440) + 1440) % 1440;
  return String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
}

function formatDurationFa(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h + " ساعت و " + m + " دقیقه";
}

function computeMoonPhase() {
  const synodic = 29.53058867;
  const knownNewMoon = Date.UTC(2026, 11, 9, 6, 21, 0);
  const days = ((Date.now() - knownNewMoon) / 86400000) % synodic;
  const age = days < 0 ? days + synodic : days;
  const phase = age / synodic;
  const illum = Math.round(((1 - Math.cos(phase * 2 * Math.PI)) / 2) * 100);
  const daysToFull = Math.round((14.765 - age + synodic) % synodic);
  let name = "ماه نو";
  if (phase < 0.03 || phase > 0.97) name = "ماه نو (محاق)";
  else if (phase < 0.22) name = "هلال افزاینده";
  else if (phase < 0.28) name = "تربیع اول";
  else if (phase < 0.47) name = "محدب افزاینده";
  else if (phase < 0.53) name = "ماه کامل (بدر)";
  else if (phase < 0.72) name = "محدب کاهنده";
  else if (phase < 0.78) name = "تربیع آخر";
  else name = "هلال کاهنده";
  return { name, illum, daysToFull, phase };
}

function renderActivities(c, activeScene) {
  const rainy = ["drizzle", "rain", "heavy-rain", "storm", "hail", "sleet"].includes(activeScene) || c.pop >= 55;
  document.getElementById("act-umbrella").textContent = rainy
    ? "بله، احتمال بارش بالاست؛ حتماً چتر همراه داشته باشید"
    : "خیر، فعلاً نیازی به چتر نیست";

  const list = document.getElementById("activities-list");
  list.textContent = "";

  const activities = [
    {
      name: "بهترین زمان برای پیاده‌روی و دویدن",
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
      name: "شرایط دوچرخه‌سواری",
      calc: (h) => {
        let s = 10;
        if (h.p >= 50) s -= 7; else if (h.p >= 25) s -= 3;
        if (h.w > 28) s -= 4; else if (h.w > 18) s -= 2;
        if (h.tmp < 6 || h.tmp > 33) s -= 3;
        return Math.max(0, Math.min(10, s));
      },
    },
    {
      name: "پهن کردن لباس در فضای باز",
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
    const bestIdx = scores.indexOf(Math.max(...scores));
    const bestH = hours[bestIdx];
    const statusText = curScore >= 7 ? "شرایط عالی است"
      : curScore >= 4 ? "متوسط — بهترین زمان: " + (bestH ? bestH.t : "")
      : "امروز مناسب نیست";

    const card = document.createElement("div");
    card.className = "act-card wx-collider";

    const top = document.createElement("div");
    top.className = "act-top";
    const left = document.createElement("div");
    left.innerHTML = '<div class="act-title">' + act.name + '</div><div class="act-status">' + statusText + '</div>';
    const sc = document.createElement("div");
    sc.className = "act-score";
    sc.textContent = curScore + "/10";
    top.append(left, sc);

    const dots = document.createElement("div");
    dots.className = "act-dots";
    scores.forEach((s) => {
      const dot = document.createElement("div");
      dot.className = "act-dot";
      dot.style.height = (6 + Math.round((s / 10) * 10)) + "px";
      dot.style.background = s >= 7 ? "#34d399" : s >= 4 ? "#fbbf24" : "#f97316";
      dots.appendChild(dot);
    });

    const times = document.createElement("div");
    times.className = "act-times";
    const t0 = hours[0]?.t || "";
    const tMid = hours[Math.floor(hours.length / 2)]?.t || "";
    const tEnd = hours[hours.length - 1]?.t || "";
    times.innerHTML = "<span>" + t0 + "</span><span>" + tMid + "</span><span>" + tEnd + "</span>";

    const meta = document.createElement("div");
    meta.className = "act-meta";
    meta.textContent = fmtTempText(c.temp) + " • احتمال بارش " + c.pop + "٪ • باد " + c.wind + " کیلومتر/ساعت";

    card.append(top, dots, times, meta);
    list.appendChild(card);
  });
}

function renderAstro(c) {
  document.getElementById("a-sr").textContent = c.sr;
  document.getElementById("a-ss").textContent = c.ss;
  const daySec = c.daylightSec || 36600;
  const nightSec = Math.max(0, 86400 - daySec);
  document.getElementById("a-daylen").textContent = "طول روز: " + formatDurationFa(daySec);
  document.getElementById("a-nightlen").textContent = "طول شب: " + formatDurationFa(nightSec);
  document.getElementById("a-golden").textContent = addMinutesToHHMM(c.ss, -35) + " – " + c.ss;
  document.getElementById("a-blue").textContent = addMinutesToHHMM(c.ss, 5) + " – " + addMinutesToHHMM(c.ss, 24);

  const m = computeMoonPhase();
  document.getElementById("moon-phase").textContent = m.name;
  document.getElementById("moon-sub").textContent = "روشنایی " + m.illum + "٪ • " + (m.daysToFull === 0 ? "امشب ماه کامل است" : m.daysToFull + " روز تا ماه کامل");

  const rx = Math.abs(Math.cos(m.phase * 2 * Math.PI)) * 24;
  const litRight = m.phase <= 0.5;
  document.getElementById("moon-svg").innerHTML =
    '<circle cx="32" cy="32" r="24" fill="rgba(148,163,184,0.22)"/>' +
    '<path d="M32 8 A24 24 0 0 ' + (litRight ? "1" : "0") + ' 32 56 A' + rx.toFixed(1) + ' 24 0 0 ' + (m.illum > 50 ? (litRight ? "1" : "0") : (litRight ? "0" : "1")) + ' 32 8 Z" fill="#e2e8f0"/>';

  const events = [
    { name: "انقلاب زمستانی (شب یلدا)", date: "بلندترین شب سال • ۳۰ آذر" },
    { name: "بارش شهابی دب اصغری", date: "۱ و ۲ دی • آسمان زمستانی فارس" },
    { name: "بارش شهابی ربعی", date: "۱۳ و ۱۴ دی • بهترین دید نیمه‌شب" },
    { name: "ماه نو (بهترین شب رصد ستارگان)", date: "۱۸ دی • آسمان کاملاً تاریک" },
  ];
  const evBox = document.getElementById("astro-events");
  evBox.textContent = "";
  events.forEach((ev) => {
    const row = document.createElement("div");
    row.className = "ev-row";
    row.innerHTML = '<div class="ev-left"><svg class="inline-ico" viewBox="0 0 24 24"><path d="M12 3l1.8 4.8L19 9.5l-5.2 1.7L12 16l-1.8-4.8L5 9.5l5.2-1.7L12 3z"/></svg><div><div class="ev-name">' + ev.name + '</div><div class="ev-date">' + ev.date + '</div></div></div>';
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
    const col = document.createElement("div");
    col.className = "cmp-col";
    col.innerHTML = "<b>" + c.name + "</b><br><span class='t-ltr' style='font-size:22px;font-weight:700'>" + fmtTempText(c.temp) + "</span><br>" + inf.label + "<br>باد " + c.wind + " | AQI " + c.aqi;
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
  document.querySelectorAll(".city-opt[data-id]").forEach((el) => el.classList.toggle("active", el.dataset.id === c.id));

  const info = decodeWeather(c.code, c.day, c.aqi, c.wind);
  const activeScene = previewScene || info.scene;
  const isFrost = activeScene === "snow" || activeScene === "hail" || activeScene === "sleet" || c.temp <= 0;

  lastThemeCls = "theme-" + activeScene;
  const isHighGfx = document.body.classList.contains("gfx-high");
  document.body.className = lastThemeCls +
    (displayMode === "dark" ? " mode-dark" : displayMode === "light" ? " mode-light" : "") +
    (isFrost ? " wx-frost" : "") +
    (isHighGfx ? " gfx-high" : "");
  syncTopColor(lastThemeCls);
  WeatherEngine.setScene(activeScene);

  /* هیرو و هدر فشرده */
  document.getElementById("city-name").textContent = c.name;
  document.getElementById("date-sub").textContent = appData.dateFa;
  document.getElementById("hero-icon-box").innerHTML = getWeatherSvg(previewScene || info.iconType, "hero-mini-svg");
  document.getElementById("cond-line").textContent = info.label;

  const tempEl = document.getElementById("temp-main");
  if (lastRenderedTemp !== null && lastRenderedTemp !== c.temp) {
    tempEl.classList.add("rolling");
    setTimeout(() => { tempEl.textContent = fmtTempNoDeg(c.temp); tempEl.classList.remove("rolling"); }, 140);
  } else {
    tempEl.textContent = fmtTempNoDeg(c.temp);
  }
  lastRenderedTemp = c.temp;

  document.getElementById("ch-temp").textContent = fmtTempText(c.temp);
  document.getElementById("ch-icon").innerHTML = getWeatherSvg(previewScene || info.iconType, "hero-mini-svg");
  document.getElementById("ch-cond").textContent = info.label;
  document.getElementById("ch-city").textContent = "• " + c.name;

  const mm = document.getElementById("minmax-line");
  mm.textContent = "";
  const hi = document.createElement("span"); hi.append("بیشینه ", makeTempSpan(c.max));
  const lo = document.createElement("span"); lo.append("کمینه ", makeTempSpan(c.min));
  const fl = document.createElement("span"); fl.append("دمای حسی ", makeTempSpan(c.feels));
  mm.append(hi, "•", lo, "•", fl);

  document.getElementById("wear-pill").textContent = getClothingTip(c, activeScene);

  /* نمودار بارش ۱۲ ساعته */
  const maxPop = Math.max(...c.hourly.map((h) => h.p || 0));
  document.getElementById("rain-title").textContent = maxPop >= 40 ? "احتمال بارش در ساعات آینده" : "آسمان پایدار در ساعات پیش‌رو";
  document.getElementById("rain-sub").textContent = maxPop >= 40
    ? "بیشترین احتمال بارش تا " + maxPop + "٪ در ۱۲ ساعت آینده"
    : "احتمال بارش قابل‌توجهی ثبت نشده است";

  const rb = document.getElementById("rain-bars");
  rb.textContent = "";
  c.hourly.slice(0, 12).forEach((h, i) => {
    const col = document.createElement("div");
    col.className = "r-bar-col";
    const bar = document.createElement("div");
    bar.className = "r-bar" + (h.p >= 25 ? " active" : "");
    bar.style.height = Math.max(14, Math.min(100, h.p)) + "%";
    const lbl = document.createElement("div");
    lbl.className = "r-lbl";
    lbl.textContent = i % 3 === 0 ? h.t.slice(0, 2) : "";
    col.append(bar, lbl);
    rb.appendChild(col);
  });

  /* پیش‌بینی ساعتی */
  const hRow = document.getElementById("hourly-row");
  hRow.textContent = "";
  c.hourly.forEach((h, idx) => {
    const hInfo = decodeWeather(h.c, h.d, 40, h.w);
    const item = document.createElement("div");
    item.className = "h-item";
    const tDiv = document.createElement("div"); tDiv.className = "h-time"; tDiv.textContent = idx === 0 ? "اکنون" : h.t;
    const svgWrap = document.createElement("div"); svgWrap.innerHTML = getWeatherSvg(hInfo.iconType, "h-svg");
    const pDiv = document.createElement("div"); pDiv.className = "h-pop"; pDiv.textContent = h.p >= 15 ? h.p + "٪" : "";
    const tmpDiv = document.createElement("div"); tmpDiv.className = "h-temp"; tmpDiv.appendChild(makeTempSpan(h.tmp));
    item.append(tDiv, svgWrap.firstChild, pDiv, tmpDiv);
    hRow.appendChild(item);
  });

  /* پیش‌بینی روزهای آینده */
  const dList = document.getElementById("daily-list");
  dList.textContent = "";
  const weekMin = Math.min(...c.daily.map((d) => d.min));
  const weekMax = Math.max(...c.daily.map((d) => d.max));
  const span = Math.max(1, weekMax - weekMin);
  c.daily.forEach((d) => {
    const dInfo = decodeWeather(d.c, 1, 40, 0);
    const leftPct = Math.round(((d.min - weekMin) / span) * 100);
    const widthPct = Math.max(18, Math.round(((d.max - d.min) / span) * 100));
    const row = document.createElement("div"); row.className = "d-row";
    const dayDiv = document.createElement("div"); dayDiv.textContent = d.day;
    const mid = document.createElement("div"); mid.className = "d-mid";
    const sWrap = document.createElement("div"); sWrap.innerHTML = getWeatherSvg(dInfo.iconType, "d-svg");
    const pop = document.createElement("span"); pop.className = "d-pop"; pop.textContent = d.p >= 15 ? d.p + "٪" : "";
    mid.append(sWrap.firstChild, pop);
    const temps = document.createElement("div"); temps.className = "d-temps";
    const minS = makeTempSpan(d.min); minS.style.opacity = "0.75";
    const barW = document.createElement("div"); barW.className = "bar-wrap";
    const barF = document.createElement("div"); barF.className = "bar-fill";
    barF.style.marginLeft = leftPct + "%"; barF.style.width = Math.min(100 - leftPct, widthPct) + "%";
    barW.appendChild(barF);
    temps.append(minS, barW, makeTempSpan(d.max));
    row.append(dayDiv, mid, temps);
    dList.appendChild(row);
  });

  /* تب ۲: جزئیات هندسی */
  document.getElementById("d-hum").textContent = c.hum + "٪";
  document.getElementById("hum-wave").style.height = Math.max(15, Math.min(92, c.hum)) + "%";
  document.getElementById("d-dew").textContent = "نقطه شبنم " + fmtTempText(c.dew);

  document.getElementById("d-aqi").textContent = String(c.aqi);
  const aq = aqiMeta(c.aqi);
  document.getElementById("d-aqi-dot").style.background = aq.color;
  document.getElementById("d-aqi-sub").textContent = aq.label;

  document.getElementById("d-pop").textContent = c.pop + "٪";
  document.getElementById("pop-ring").style.strokeDashoffset = String(Math.round(264 * (1 - c.pop / 100)));

  document.getElementById("d-precip").textContent = String(c.precip);
  document.getElementById("d-press").textContent = String(c.press);
  const pressNorm = Math.max(0.1, Math.min(1, (c.press - 950) / 100));
  document.getElementById("press-ring").style.strokeDashoffset = String(Math.round(264 * (1 - pressNorm * 0.75)));

  document.getElementById("d-cloud").textContent = c.cloud + "٪";
  document.getElementById("d-wind").textContent = String(c.wind);
  startWindCompass(c.wdir, c.wind);
  document.getElementById("d-wdir").textContent = "کیلومتر/ساعت | " + windDirFa(c.wdir);

  const dlH = Math.floor((c.daylightSec || 36600) / 3600);
  const dlM = Math.round(((c.daylightSec || 36600) % 3600) / 60);
  const snH = Math.floor((c.sunshineSec || 24000) / 3600);
  document.getElementById("d-daylight").textContent = dlH + "س " + dlM + "د";
  document.getElementById("d-sunshine").textContent = "آفتاب مفید: " + snH + " ساعت";

  /* تب ۳ و تب ۴ */
  renderActivities(c, activeScene);
  renderAstro(c);
  renderCompare();
}

function buildCityMenu() {
  const grid = document.getElementById("city-grid");
  const sel = document.getElementById("cmp-select");
  grid.textContent = "";
  sel.textContent = "";
  appData.cities.forEach((c) => {
    const btn = document.createElement("button");
    btn.className = "city-opt";
    btn.dataset.id = c.id;
    btn.textContent = c.name;
    btn.onclick = () => { renderCity(c.id); closeMenuSheet(); };
    grid.appendChild(btn);

    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = c.name;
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
      document.getElementById("upd-time").textContent = "آپدیت " + appData.updatedAt;
      renderCity(selectedCityId);
    }
  } catch {}
}
setInterval(autoRefreshWeather, 10 * 60 * 1000);

document.getElementById("quick-report-btn").addEventListener("click", async () => {
  if (!appData) return;
  const c = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  const info = decodeWeather(c.code, c.day, c.aqi, c.wind);
  const text = "هوای " + c.name + " (" + appData.updatedAt + ")\\nدما: " + fmtTempPlain(c.temp) + " | " + info.label + "\\nکمینه " + fmtTempPlain(c.min) + " / بیشینه " + fmtTempPlain(c.max) + "\\n@TatiliFars";
  try {
    await navigator.clipboard.writeText(text);
    const lbl = document.getElementById("report-btn-txt");
    lbl.textContent = "کپی شد";
    setTimeout(() => { lbl.textContent = "کپی گزارش هوا"; }, 1600);
  } catch {}
});

/* مودال حریم خصوصی */
const pModal = document.getElementById("privacy-modal");
function closePrivacy() {
  pModal.classList.remove("open");
  try { localStorage.setItem("tf_privacy_v2", "1"); } catch {}
}
document.getElementById("privacy-btn").addEventListener("click", () => { closeMenuSheet(); pModal.classList.add("open"); });
document.getElementById("privacy-close").addEventListener("click", closePrivacy);
pModal.addEventListener("click", (e) => { if (e.target === pModal) closePrivacy(); });
try { if (!localStorage.getItem("tf_privacy_v2")) setTimeout(() => pModal.classList.add("open"), 450); } catch {}

/* پنل مدیریت مخفی */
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
    const b = document.createElement("button");
    b.type = "button";
    b.className = "fx-test-btn" + (info.pref === q.key ? " active" : "");
    b.textContent = q.label;
    b.onclick = () => {
      WeatherEngine.setQuality(q.key);
      buildQualityButtons();
      if (lastAdminStatus) renderAdminStats(lastAdminStatus);
    };
    grid.appendChild(b);
  });
}

function buildFxTestButtons() {
  const grid = document.getElementById("fx-test-grid");
  grid.textContent = "";
  FX_PRESETS.forEach((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "fx-test-btn" + ((p.key === "real" && !previewScene) || previewScene === p.key ? " active" : "");
    b.textContent = p.label;
    b.onclick = () => {
      if (p.key === "real") {
        previewScene = null;
        document.getElementById("preview-bar").classList.remove("show");
      } else {
        previewScene = p.key;
        document.getElementById("preview-label").textContent = "پیش‌نمایش: " + p.label;
        document.getElementById("preview-bar").classList.add("show");
      }
      renderCity(selectedCityId);
      buildFxTestButtons();
      admModal.classList.remove("open");
    };
    grid.appendChild(b);
  });
}

document.getElementById("preview-exit").addEventListener("click", () => {
  previewScene = null;
  document.getElementById("preview-bar").classList.remove("show");
  renderCity(selectedCityId);
  buildFxTestButtons();
});

function renderAdminStats(st) {
  if (!st) return;
  lastAdminStatus = st;
  const g = WeatherEngine.getInfo();
  const u = st.users || { tgCount: 0, baleCount: 0, totalUsers: 0, webVisits: 0, tgIds: [], baleIds: [] };
  const el = document.getElementById("admin-stats");
  el.textContent = "";
  const tiles = [
    ["کاربران تلگرام", String(u.tgCount) + " نفر"],
    ["کاربران بله", String(u.baleCount) + " نفر"],
    ["مجموع کاربران", String(u.totalUsers) + " نفر (وب: " + u.webVisits + ")"],
    ["گرافیک زنده", g.tierName + " | " + g.fps + " FPS" + (g.webgl ? " (GL)" : "")],
    ["آخرین آپدیت", (st.updatedAt || "-") + " (" + (st.cacheSource || "-") + ")"],
    ["اتصالات", "TG:" + (st.hasTg ? "فعال" : "خاموش") + " | KV:" + (st.hasKv ? "فعال" : "خاموش")],
  ];
  tiles.forEach(([k, v]) => {
    const t = document.createElement("div");
    t.className = "adm-tile";
    const b = document.createElement("b");
    b.textContent = v;
    t.append(k, document.createElement("br"), b);
    el.appendChild(t);
  });

  const idsBox = document.getElementById("admin-ids-box");
  const tgLine = "TG (" + u.tgCount + "): " + (u.tgIds.length ? u.tgIds.join(", ") : "-");
  const baleLine = "Bale (" + u.baleCount + "): " + (u.baleIds.length ? u.baleIds.join(", ") : "-");
  idsBox.textContent = tgLine + "\\n" + baleLine;
  document.getElementById("admin-notice-input").value = st.notice || "";
}

document.getElementById("copy-ids-btn").addEventListener("click", async () => {
  const txt = document.getElementById("admin-ids-box").textContent || "";
  try {
    await navigator.clipboard.writeText(txt);
    const btn = document.getElementById("copy-ids-btn");
    btn.textContent = "کپی شد";
    setTimeout(() => { btn.textContent = "کپی لیست"; }, 1400);
  } catch {}
});

async function openAdminModal() {
  closeMenuSheet();
  admLoginErr.textContent = "";
  admActionMsg.textContent = "";
  admModal.classList.add("open");
  if (adminToken) {
    try {
      const res = await fetch("/api/admin/status", { headers: { "X-Admin-Token": adminToken } });
      if (res.ok) {
        const json = await res.json();
        admLoginView.style.display = "none";
        admPanelView.style.display = "block";
        renderAdminStats(json.status);
        buildQualityButtons();
        buildFxTestButtons();
        return;
      }
    } catch {}
    adminToken = "";
    sessionStorage.removeItem("tf_adm_tok");
  }
  admLoginView.style.display = "block";
  admPanelView.style.display = "none";
  admPassInput.value = "";
  setTimeout(() => admPassInput.focus(), 100);
}

document.getElementById("copyright-trigger").addEventListener("click", openAdminModal);
document.getElementById("admin-x").addEventListener("click", () => admModal.classList.remove("open"));
admModal.addEventListener("click", (e) => { if (e.target === admModal) admModal.classList.remove("open"); });

async function submitAdminLogin() {
  admLoginErr.textContent = "";
  const password = admPassInput.value.trim();
  if (!password) { admLoginErr.textContent = "رمز را وارد کنید."; return; }
  try {
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) { admLoginErr.textContent = json.error || "ورود ناموفق بود."; return; }
    adminToken = json.token;
    sessionStorage.setItem("tf_adm_tok", adminToken);
    admLoginView.style.display = "none";
    admPanelView.style.display = "block";
    renderAdminStats(json.status);
    buildQualityButtons();
    buildFxTestButtons();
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
      appData = json.data;
      document.getElementById("stale-bar").classList.remove("show");
      document.getElementById("upd-time").textContent = "آپدیت " + appData.updatedAt;
      renderCity(selectedCityId);
      renderAdminStats(json.status);
      admActionMsg.textContent = "اطلاعات با موفقیت به‌روزرسانی شد.";
    } else admActionMsg.textContent = json.error || "به‌روزرسانی انجام نشد.";
  } catch { admActionMsg.textContent = "خطا در ارتباط."; }
});

async function saveAdminNotice(text) {
  admActionMsg.textContent = "در حال ذخیره...";
  try {
    const res = await fetch("/api/admin/notice", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Admin-Token": adminToken },
      body: JSON.stringify({ text }),
    });
    const json = await res.json();
    if (json.ok) {
      setNoticeUI(json.notice);
      document.getElementById("admin-notice-input").value = json.notice;
      admActionMsg.textContent = json.notice ? "اعلان ثبت شد." : "اعلان حذف شد.";
    } else admActionMsg.textContent = json.error || "ذخیره انجام نشد.";
  } catch { admActionMsg.textContent = "خطا در ارتباط."; }
}

document.getElementById("admin-notice-save").addEventListener("click", () => saveAdminNotice(document.getElementById("admin-notice-input").value));
document.getElementById("admin-notice-clear").addEventListener("click", () => saveAdminNotice(""));
document.getElementById("admin-logout-btn").addEventListener("click", () => {
  adminToken = "";
  sessionStorage.removeItem("tf_adm_tok");
  admModal.classList.remove("open");
});

if (appData && Array.isArray(appData.cities)) {
  try { localStorage.setItem("tf_cache", JSON.stringify(appData)); } catch {}
  buildCityMenu();
  document.getElementById("upd-time").textContent = "آپدیت " + appData.updatedAt;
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
        "برای مشاهده دمای لحظه‌ای، پیش‌بینی ساعتی، جزئیات کامل، امتیاز فعالیت‌ها و نجوم، روی دکمه زیر بزنید.\n\n" +
        "🔒 <b>بیانیه حریم خصوصی و امنیت شما:</b>\n" +
        "• هیچ دسترسی به دوربین، میکروفون، مخاطبین یا موقعیت مکانی (GPS) شما نداریم.\n" +
        "• ارتباطات کاملاً رمزنگاری‌شده (HTTPS) است.\n\n" +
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
        "برای مشاهده دمای لحظه‌ای، پیش‌بینی ساعتی، جزئیات کامل، امتیاز فعالیت‌ها و نجوم، روی دکمه زیر بزنید.\n\n" +
        "🔒 بیانیه حریم خصوصی و امنیت شما:\n" +
        "• هیچ دسترسی به دوربین، میکروفون، مخاطبین یا موقعیت مکانی (GPS) شما نداریم.\n" +
        "• ارتباطات کاملاً رمزنگاری‌شده (HTTPS) است.\n\n" +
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
    updatedAt: memWeatherCache?.data?.updatedAt || "هنوز کش نشده",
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

    if (url.pathname.startsWith("/api/admin/")) {
      if (!cfg.ADMIN_PASS) {
        return jsonResponse({ ok: false, error: "دسترسی مدیریت غیرفعال است." }, 503);
      }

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
      if (!validAdm) {
        return jsonResponse({ ok: false, error: "نشست مدیریت منقضی شده. دوباره وارد شوید." }, 401);
      }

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
      if (!checkRateLimit(`ip:${clientIp}`, 40)) {
        return new Response("Too Many Requests", { status: 429, headers: securityHeaders() });
      }

      if (url.pathname === "/api/data") {
        const pageTok = request.headers.get("X-Page-Token") || "";
        const initData = request.headers.get("X-Tg-Init-Data") || "";
        const validPage = await verifyBoundToken(cfg.SIGNING_KEY, "miniapp", clientFp, pageTok);
        const tgCheck = initData ? await verifyTelegramInitData(initData, cfg.BOT_TOKEN) : { valid: false, userId: null };

        if (!validPage && !tgCheck.valid) {
          return jsonResponse({ error: "Forbidden" }, 403);
        }

        const [wRes, notice] = await Promise.all([
          getWeatherAndAqiPayload(env, ctx, false),
          getAdminNotice(env),
        ]);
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
