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

const CACHE_TTL_MS = 10 * 60 * 1000; // آپدیت هر ۱۰ دقیقه
const EDGE_CACHE_KEY = "https://cache.tatilifars.internal/weather-v10";
const KV_DATA_KEY = "miniapp_data_v10";
const KV_NOTICE_KEY = "miniapp_notice_v1";

const memRateMap = new Map();
let memWeatherCache = null; // { ts, data }
let inFlightWeather = null;
let memNotice = null; // string | null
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

async function hmacSha256Raw(keyData, message) {
  const rawKey = typeof keyData === "string" ? new TextEncoder().encode(keyData) : keyData;
  const cryptoKey = await crypto.subtle.importKey("raw", rawKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
}

async function createSignedToken(secret, scope, ttlMs) {
  if (!secret) return "";
  const exp = Date.now() + ttlMs;
  const sig = bufToHex(await hmacSha256Raw(secret, `${scope}:${exp}`)).slice(0, 32);
  return `${exp}.${sig}`;
}

async function verifySignedToken(secret, scope, token) {
  if (!secret || !token || !token.includes(".")) return false;
  const [expStr, sig] = token.split(".");
  const exp = Number(expStr);
  if (!exp || Date.now() > exp) return false;
  const expected = bufToHex(await hmacSha256Raw(secret, `${scope}:${exp}`)).slice(0, 32);
  return timingSafeEqual(sig, expected);
}

async function verifyTelegramInitData(initData, botToken) {
  if (!initData || !botToken) return { valid: false };
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    const authDate = Number(params.get("auth_date") || "0");
    if (!hash || !authDate) return { valid: false };
    if (Math.abs(Math.floor(Date.now() / 1000) - authDate) > 7200) return { valid: false };

    params.delete("hash");
    const dataCheckString = [...params.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join("\n");

    const secretKey = await hmacSha256Raw("WebAppData", botToken);
    const computedHash = bufToHex(await hmacSha256Raw(secretKey, dataCheckString));
    return { valid: timingSafeEqual(computedHash, hash) };
  } catch {
    return { valid: false };
  }
}

function checkRateLimit(key, maxPerMin = 40) {
  const now = Date.now();
  if (memRateMap.size > 500) memRateMap.clear();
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

function securityHeaders(extra = {}) {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=()",
    "Content-Security-Policy":
      "default-src 'self' https://telegram.org https://tapi.bale.ai https://fonts.googleapis.com https://fonts.gstatic.com; " +
      "script-src 'self' 'unsafe-inline' https://telegram.org https://tapi.bale.ai; " +
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
      "font-src https://fonts.gstatic.com; " +
      "connect-src 'self'; " +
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
  const adminPass = String(env.ADMIN_PASS || "").trim();
  const signingKey = webhookSecret || botToken || adminPass || "ephemeral-node-key";
  return {
    BOT_TOKEN: botToken,
    BALE_TOKEN: baleToken,
    ADMIN_ID: String(env.ADMIN_ID || "").trim(),
    WEBHOOK_SECRET: webhookSecret,
    ADMIN_PASS: adminPass,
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
  const clean = String(text || "").trim().slice(0, 180);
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
        headers: { "User-Agent": "TatiliFarsWeather/5.1" },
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
      if (/TS/.test(wx) || /\bTS/.test(raw)) overrideCode = 95;
      else if (/SN/.test(wx) || /\b(-|\+)?SN/.test(raw)) overrideCode = 71;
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
      `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,wind_speed_10m,wind_direction_10m&hourly=temperature_2m,weather_code,precipitation_probability,precipitation,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=Asia%2FTehran&forecast_days=4`,
      { signal: AbortSignal.timeout(4500) }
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
      const hPrecip = hourly.precipitation?.[i] ?? 0;
      const hPop = hourly.precipitation_probability?.[i] ?? 0;
      if (hCode <= 3 && (hPrecip > 0.05 || hPop >= 75)) hCode = 61;
      nextHours.push({
        t: (hourly.time[i] || "").slice(11, 16),
        tmp: Math.round(hourly.temperature_2m?.[i] ?? 0),
        c: hCode,
        p: hPop,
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
    } else if (curSnow > 0) {
      liveCode = 71;
    } else if (curRain > 0 || nowHourlyPrecip > 0.05) {
      liveCode = curRain >= 1.5 ? 63 : 51;
    } else if (liveCode <= 3 && nowPop >= 70) {
      liveCode = 51;
    }

    if (nextHours[0]) nextHours[0].c = liveCode;

    const nextDays = [];
    for (let d = 0; d < Math.min(4, (daily.time || []).length); d++) {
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
      });
    }

    const isAirportCity = ["shiraz", "fasa", "jahrom", "abadeh", "darab", "lar", "lamerd"].includes(c.id);
    const finalTemp =
      isAirportCity && typeof metar.temp === "number"
        ? metar.temp
        : Math.round(cur.temperature_2m ?? 0);

    return {
      id: c.id,
      name: c.name,
      temp: finalTemp,
      feels: Math.round(cur.apparent_temperature ?? finalTemp),
      hum: Math.round(cur.relative_humidity_2m ?? 0),
      wind: Math.round(cur.wind_speed_10m ?? 0),
      wdir: Math.round(cur.wind_direction_10m ?? 0),
      sr: (daily.sunrise?.[0] || "").slice(11, 16) || "--:--",
      ss: (daily.sunset?.[0] || "").slice(11, 16) || "--:--",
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

/* کش ۱۰ دقیقه‌ای سه‌لایه: RAM ← Edge Cache ← KV */
async function getWeatherAndAqiPayload(env, ctx, forceRefresh = false) {
  let staleCache = memWeatherCache?.data || null;

  if (!forceRefresh && memWeatherCache && Date.now() - memWeatherCache.ts < CACHE_TTL_MS) {
    return { data: memWeatherCache.data, source: "RAM" };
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
            return { data: parsed.data, source: "Edge" };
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
              return { data: parsed.data, source: "KV" };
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

    return { data: payload, source: "Live" };
  } catch (err) {
    if (staleCache) return { data: staleCache, source: "Stale" };
    throw err;
  }
}

function renderMiniAppHtml(pageToken, initialData, initialNotice, isBaleClient) {
  const sdkScript = isBaleClient
    ? `<script async src="https://tapi.bale.ai/js/bale-web-app.js" onload="initHostApp()"></script>`
    : `<script async src="https://telegram.org/js/telegram-web-app.js" onload="initHostApp()"></script>
<script async src="https://tapi.bale.ai/js/bale-web-app.js" onload="initHostApp()"></script>`;

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<meta name="theme-color" id="meta-theme" content="#1150ab"/>
<title>هواشناسی زنده فارس</title>
${sdkScript}
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@300;400;600;700;800&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<style>
:root{
  --bg1:#1150ab;--bg2:#2f80e0;--bg3:#6db5f5;
  --card-bg:linear-gradient(155deg,rgba(255,255,255,0.20) 0%,rgba(255,255,255,0.08) 100%);
  --card-border:rgba(255,255,255,0.22);
  --card-top:rgba(255,255,255,0.42);
  --chip-bg:rgba(255,255,255,0.14);
  --chip-active-bg:#ffffff;--chip-active-text:#0f172a;
  --text:#ffffff;--muted:rgba(255,255,255,0.80);
  --pop:#bae6fd;--divider:rgba(255,255,255,0.14);
  --fx-rain-tip:rgba(224,242,254,0.88);
  --fx-rain-tail:rgba(186,230,253,0.16);
  --fx-splash:rgba(224,242,254,0.85);
  --fx-cloud-a:rgba(255,255,255,0.22);
  --fx-cloud-b:rgba(255,255,255,0.08);
  --fx-fog-a:rgba(226,232,240,0.28);
  --fx-fog-b:rgba(203,213,225,0.14);
}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
body{
  font-family:'Vazirmatn',system-ui,-apple-system,Tahoma,sans-serif;color:var(--text);
  min-height:100vh;overflow-x:hidden;position:relative;
  background:linear-gradient(175deg,var(--bg1) 0%,var(--bg2) 52%,var(--bg3) 100%);
  transition:background .4s ease;
}
body.theme-clear-day{--bg1:#1150ab;--bg2:#2f80e0;--bg3:#6db5f5}
body.theme-clear-night{--bg1:#050a18;--bg2:#0e1b3d;--bg3:#1c3163}
body.theme-partly-day{--bg1:#225899;--bg2:#4c87c4;--bg3:#86b3de}
body.theme-partly-night{--bg1:#0a1224;--bg2:#17274a;--bg3:#293f6e}
body.theme-cloudy{--bg1:#2c3b4f;--bg2:#475a73;--bg3:#6b7f96}
body.theme-drizzle{--bg1:#1c3145;--bg2:#314d66;--bg3:#4c6b87}
body.theme-rain{--bg1:#0f1a26;--bg2:#1c2d40;--bg3:#2e445c}
body.theme-storm{--bg1:#080c14;--bg2:#141c2b;--bg3:#232d42}
body.theme-snow{--bg1:#2e4661;--bg2:#50708f;--bg3:#84a4c2}
body.theme-fog{--bg1:#3b4652;--bg2:#5c6978;--bg3:#8795a3}
body.theme-dust{--bg1:#574027;--bg2:#80613c;--bg3:#ad8b61}
body.mode-dark{
  --bg1:#05070a;--bg2:#0c1017;--bg3:#121822;
  --card-bg:linear-gradient(155deg,rgba(255,255,255,0.08) 0%,rgba(255,255,255,0.03) 100%);
  --card-border:rgba(255,255,255,0.10);--card-top:rgba(255,255,255,0.20);
  --chip-bg:rgba(255,255,255,0.07);--chip-active-bg:#ffffff;--chip-active-text:#090d16;
  --text:#f8fafc;--muted:#94a3b8;--pop:#7dd3fc;--divider:rgba(255,255,255,0.08);
  --fx-rain-tip:rgba(147,197,253,0.58);--fx-rain-tail:rgba(147,197,253,0.08);
  --fx-splash:rgba(147,197,253,0.62);--fx-cloud-a:rgba(255,255,255,0.10);
  --fx-fog-a:rgba(148,163,184,0.18);--fx-fog-b:rgba(148,163,184,0.08);
}
body.mode-light{
  --bg1:#eef2f7;--bg2:#f8fafc;--bg3:#ffffff;
  --card-bg:linear-gradient(155deg,rgba(255,255,255,0.92) 0%,rgba(241,245,249,0.88) 100%);
  --card-border:rgba(15,23,42,0.09);--card-top:#ffffff;
  --chip-bg:rgba(15,23,42,0.06);--chip-active-bg:#0f172a;--chip-active-text:#ffffff;
  --text:#0f172a;--muted:#475569;--pop:#0284c7;--divider:rgba(15,23,42,0.08);
  --fx-rain-tip:rgba(2,132,199,0.45);--fx-rain-tail:rgba(2,132,199,0.06);
  --fx-splash:rgba(2,132,199,0.52);--fx-cloud-a:rgba(100,116,139,0.14);
  --fx-fog-a:rgba(148,163,184,0.22);--fx-fog-b:rgba(148,163,184,0.10);
}

/* اصلاح نمایش صحیح اعداد منفی و درجه در صفحات راست‌به‌چپ */
.t-ltr{direction:ltr;unicode-bidi:isolate;display:inline-block;font-variant-numeric:tabular-nums}

/* ======= لایه انیمیشن‌های فوق‌سبک و واقع‌گرایانه (GPU-only) ======= */
.wx-fx{
  position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;
  contain:strict;
}
/* آفتاب و پرتو نور */
.fx-sun{
  position:absolute;top:-70px;right:-60px;width:260px;height:260px;border-radius:50%;
  background:radial-gradient(circle,rgba(255,249,214,0.62) 0%,rgba(253,186,116,0.24) 42%,transparent 72%);
  animation:fxPulse 7s ease-in-out infinite;will-change:transform,opacity;
}
.fx-beam{
  position:absolute;top:-120px;right:-40px;width:220px;height:440px;
  background:linear-gradient(180deg,rgba(255,250,220,0.16) 0%,transparent 78%);
  transform-origin:top center;
  animation:fxBeam var(--d,9s) ease-in-out var(--dl,0s) infinite alternate;
  will-change:transform,opacity;
}
/* ستاره‌ها و شهاب‌سنگ */
.fx-star{
  position:absolute;border-radius:50%;
  background:radial-gradient(circle,#fffbeb 0%,rgba(254,249,195,0.45) 55%,transparent 100%);
  animation:fxTwinkle var(--d,3.6s) ease-in-out var(--dl,0s) infinite;will-change:opacity;
}
.fx-shoot{
  position:absolute;top:10%;right:14%;width:92px;height:1.5px;border-radius:99px;
  background:linear-gradient(90deg,rgba(255,255,255,0.92),transparent);
  opacity:0;
  animation:fxShoot 11s ease-in 2s infinite;will-change:transform,opacity;
}
/* ابرهای پفکی و نرم (بدون ظاهر بیضی تخت) */
.fx-cloud{
  position:absolute;left:-55%;border-radius:999px;
  background:radial-gradient(ellipse 65% 60% at 50% 60%,var(--fx-cloud-a) 0%,var(--fx-cloud-b) 55%,transparent 80%);
  animation:fxDrift var(--d,34s) linear var(--dl,0s) infinite;will-change:transform;
}
.fx-cloud::before,.fx-cloud::after{
  content:"";position:absolute;border-radius:50%;
  background:radial-gradient(circle,var(--fx-cloud-a) 0%,transparent 72%);
}
.fx-cloud::before{width:56%;height:135%;left:14%;top:-36%}
.fx-cloud::after{width:46%;height:115%;right:16%;top:-26%}

/* باران دو‌لایه با دنباله محوشونده */
.fx-drop{
  position:absolute;top:-16vh;border-radius:99px;
  background:linear-gradient(to bottom,transparent 0%,var(--fx-rain-tail) 38%,var(--fx-rain-tip) 100%);
  animation:fxFall var(--d,0.75s) linear var(--dl,0s) infinite;will-change:transform;
}
/* صاعقه طبیعی آسمان */
.fx-bolt-glow{
  position:absolute;inset:0;opacity:0;
  background:radial-gradient(ellipse 85% 55% at 50% 10%,rgba(224,242,254,0.42) 0%,rgba(147,197,253,0.12) 48%,transparent 78%);
  animation:fxBolt 7.2s linear infinite;will-change:opacity;
}
/* برف نرم و پراکنده */
.fx-flake{
  position:absolute;top:-8vh;border-radius:50%;
  background:radial-gradient(circle,#ffffff 0%,rgba(241,245,249,0.72) 48%,transparent 78%);
  animation:fxSnow var(--d,7s) linear var(--dl,0s) infinite;will-change:transform;
}
/* مه واقع‌گرایانه تمام‌صفحه (جایگزین نوارهای قبلی) */
.fx-fog-veil{
  position:absolute;inset:0;
  background:
    linear-gradient(to top,var(--fx-fog-a) 0%,var(--fx-fog-b) 36%,transparent 72%),
    linear-gradient(to bottom,var(--fx-fog-b) 0%,transparent 35%);
  animation:fxFogBreathe 10s ease-in-out infinite alternate;will-change:opacity;
}
.fx-fog-sheet{
  position:absolute;left:-60%;width:220%;
  background:
    radial-gradient(ellipse 32% 48% at 24% 50%,var(--fx-fog-a) 0%,transparent 72%),
    radial-gradient(ellipse 36% 52% at 62% 52%,var(--fx-fog-a) 0%,transparent 74%),
    radial-gradient(ellipse 28% 45% at 86% 48%,var(--fx-fog-b) 0%,transparent 70%);
  animation:fxFogGlide var(--d,24s) ease-in-out var(--dl,0s) infinite alternate;
  will-change:transform,opacity;
}
/* غبارآلود */
.fx-dust-veil{
  position:absolute;inset:0;
  background:linear-gradient(to top,rgba(217,174,114,0.28) 0%,rgba(194,148,88,0.12) 45%,transparent 80%);
}
.fx-dust{
  position:absolute;left:-10%;border-radius:50%;
  background:radial-gradient(circle,rgba(254,240,199,0.75) 0%,transparent 75%);
  animation:fxDust var(--d,8.5s) linear var(--dl,0s) infinite;will-change:transform;
}

@keyframes fxPulse{0%,100%{transform:scale(1);opacity:.82}50%{transform:scale(1.12);opacity:1}}
@keyframes fxBeam{from{transform:rotate(var(--r1,-18deg));opacity:.45}to{transform:rotate(var(--r2,-10deg));opacity:.85}}
@keyframes fxTwinkle{0%,100%{opacity:.22}50%{opacity:.95}}
@keyframes fxShoot{
  0%,82%{transform:translate3d(0,0,0) rotate(-32deg);opacity:0}
  84%{opacity:.92}
  92%{transform:translate3d(-240px,150px,0) rotate(-32deg);opacity:0}
  100%{opacity:0}
}
@keyframes fxDrift{from{transform:translate3d(0,0,0)}to{transform:translate3d(210vw,0,0)}}
@keyframes fxFall{
  from{transform:translate3d(0,0,0) rotate(var(--ang,11deg))}
  to{transform:translate3d(var(--dx,-14vw),120vh,0) rotate(var(--ang,11deg))}
}
@keyframes fxSnow{
  0%{transform:translate3d(0,0,0)}
  50%{transform:translate3d(var(--sway,20px),58vh,0)}
  100%{transform:translate3d(0,116vh,0)}
}
@keyframes fxBolt{0%,84%,100%{opacity:0}85.5%{opacity:.85}87%{opacity:.08}88.5%{opacity:.65}91%{opacity:0}}
@keyframes fxFogBreathe{from{opacity:.72}to{opacity:1}}
@keyframes fxFogGlide{
  from{transform:translate3d(-12%,0,0);opacity:.68}
  to{transform:translate3d(12%,0,0);opacity:.98}
}
@keyframes fxDust{
  from{transform:translate3d(0,0,0);opacity:.12}
  45%{opacity:.65}
  to{transform:translate3d(120vw,14vh,0);opacity:.08}
}

/* ======= افکت پاشش باران روی لبه بالایی کارت‌ها (Apple Weather Style) ======= */
.card,.m-box,.sun-strip{position:relative}
.card-splashes{
  position:absolute;top:-3px;left:16px;right:16px;height:14px;
  pointer-events:none;overflow:visible;z-index:3;
}
.sp-pt{position:absolute;top:0;width:16px;height:10px;transform:translateX(-50%)}
.sp-ring{
  position:absolute;left:50%;top:2px;width:14px;height:3px;border-radius:50%;
  background:radial-gradient(ellipse at center,var(--fx-splash) 0%,transparent 75%);
  transform:translateX(-50%) scale(.2);opacity:0;
  animation:spRipple var(--d,2.1s) ease-out var(--dl,0s) infinite;
}
.sp-pt::before,.sp-pt::after{
  content:"";position:absolute;left:50%;top:2px;width:2.5px;height:2.5px;border-radius:50%;
  background:var(--fx-splash);opacity:0;
}
.sp-pt::before{animation:spLeft var(--d,2.1s) ease-out var(--dl,0s) infinite}
.sp-pt::after{animation:spRight var(--d,2.1s) ease-out var(--dl,0s) infinite}

@keyframes spRipple{
  0%,66%{transform:translateX(-50%) scale(.2);opacity:0}
  74%{transform:translateX(-50%) scale(1.1);opacity:.92}
  92%{transform:translateX(-50%) scale(1.85);opacity:0}
  100%{opacity:0}
}
@keyframes spLeft{
  0%,66%{transform:translate3d(0,0,0) scale(.6);opacity:0}
  75%{transform:translate3d(-7px,-8px,0) scale(1);opacity:.92}
  90%{transform:translate3d(-12px,-2px,0) scale(.4);opacity:0}
  100%{opacity:0}
}
@keyframes spRight{
  0%,66%{transform:translate3d(0,0,0) scale(.6);opacity:0}
  75%{transform:translate3d(7px,-7px,0) scale(1);opacity:.88}
  90%{transform:translate3d(12px,-1px,0) scale(.4);opacity:0}
  100%{opacity:0}
}

/* افکت برفک ظریف بالای کارت‌ها در هوای برفی */
body.wx-snowcap .card,body.wx-snowcap .m-box,body.wx-snowcap .sun-strip{
  border-top-color:rgba(255,255,255,0.72);
  box-shadow:inset 0 2px 8px rgba(255,255,255,0.22);
}

.app{position:relative;z-index:1;max-width:480px;margin:0 auto;padding:12px 15px 24px;display:flex;flex-direction:column;gap:12px}
.top-row{display:flex;align-items:center;gap:6px}
.city-bar{display:flex;gap:7px;overflow-x:auto;padding:2px 0;scrollbar-width:none;flex:1}
.city-bar::-webkit-scrollbar{display:none}
.city-chip{
  flex-shrink:0;background:var(--chip-bg);border:1px solid var(--card-border);color:var(--text);
  padding:6px 13px;border-radius:999px;font-family:inherit;font-size:12.5px;font-weight:600;cursor:pointer;
}
.city-chip.active{background:var(--chip-active-bg);color:var(--chip-active-text);font-weight:800;border-color:transparent}
.ico-btn{
  flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;
  width:33px;height:33px;border-radius:50%;background:var(--chip-bg);
  border:1px solid var(--card-border);color:var(--text);cursor:pointer;font-size:14px;
}
.ico-btn.active{background:var(--chip-active-bg);color:var(--chip-active-text);border-color:transparent}
.notice-banner{
  display:none;align-items:center;gap:8px;padding:9px 13px;border-radius:16px;
  background:rgba(245,158,11,0.22);border:1px solid rgba(251,191,36,0.45);
  font-size:12px;font-weight:700;line-height:1.6;
}
.notice-banner.show{display:flex}
.preview-bar{
  display:none;align-items:center;justify-content:space-between;gap:8px;padding:7px 12px;border-radius:14px;
  background:rgba(37,99,235,0.34);border:1px solid rgba(147,197,253,0.45);font-size:11.5px;font-weight:700;
}
.preview-bar.show{display:flex}
.preview-exit{background:#fff;color:#0f172a;border:none;border-radius:999px;padding:3px 10px;font-family:inherit;font-size:11px;font-weight:800;cursor:pointer}
.cmp-card{display:none;flex-direction:column;gap:10px}
.cmp-card.open{display:flex}
.cmp-select{background:var(--chip-bg);color:var(--text);border:1px solid var(--card-border);border-radius:10px;padding:4px 8px;font-family:inherit;font-size:12px;font-weight:700}
.cmp-select option{background:#0f172a;color:#fff}
.cmp-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.cmp-col{background:rgba(0,0,0,0.08);border:1px solid var(--divider);border-radius:14px;padding:10px;text-align:center}
body.mode-light .cmp-col{background:rgba(15,23,42,0.04)}
.cmp-name{font-size:13.5px;font-weight:800;margin-bottom:4px}
.cmp-temp{font-size:28px;font-weight:300;line-height:1.1}
.cmp-meta{font-size:11px;color:var(--muted);margin-top:4px;line-height:1.6}
.hero{text-align:center;padding:4px 8px 2px}
.city-title{font-size:27px;font-weight:800}
.date-sub{font-size:12px;color:var(--muted);margin-top:2px}
.hero-temp-wrap{display:flex;align-items:center;justify-content:center;gap:10px;margin:6px 0 2px}
.hero-svg{width:62px;height:62px}
.temp-main{font-size:74px;font-weight:300;line-height:1;letter-spacing:-2px;direction:ltr;unicode-bidi:isolate}
.cond-line{font-size:16px;font-weight:700}
.minmax-line{font-size:12.5px;color:var(--muted);margin-top:3px}
.pills-wrap{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin-top:8px}
.tip-pill{display:inline-flex;align-items:center;padding:4px 11px;border-radius:999px;background:var(--chip-bg);border:1px solid var(--card-border);font-size:11.5px}
.report-btn{display:inline-flex;align-items:center;padding:4px 12px;border-radius:999px;background:var(--chip-active-bg);color:var(--chip-active-text);border:none;font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer}
.card{background:var(--card-bg);border:1px solid var(--card-border);border-top:1.5px solid var(--card-top);border-radius:20px;padding:13px 15px}
.card-head{display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:700;color:var(--muted);margin-bottom:9px;padding-bottom:7px;border-bottom:1px solid var(--divider)}
.hourly-row{display:flex;gap:14px;overflow-x:auto;padding:3px 2px;scrollbar-width:none}
.hourly-row::-webkit-scrollbar{display:none}
.h-item{flex-shrink:0;min-width:52px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:5px}
.h-time{font-size:11.5px;color:var(--muted);font-weight:600}
.h-svg{width:32px;height:32px}
.h-pop{font-size:10.5px;color:var(--pop);font-weight:700;min-height:14px}
.h-temp{font-size:14.5px;font-weight:800}
.daily-list{display:flex;flex-direction:column;gap:10px}
.d-row{display:grid;grid-template-columns:1.1fr 0.85fr 1.4fr;align-items:center;font-size:13.5px;font-weight:600}
.d-mid{display:flex;align-items:center;gap:6px;justify-content:center}
.d-svg{width:28px;height:28px}
.d-pop{font-size:11px;color:var(--pop);font-weight:700;min-width:26px}
.d-temps{display:flex;align-items:center;justify-content:flex-end;gap:7px;font-size:13px}
.bar-wrap{width:54px;height:5px;border-radius:99px;background:var(--divider);overflow:hidden;direction:ltr}
.bar-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,#38bdf8,#facc15)}
.metrics{display:grid;grid-template-columns:1fr 1fr;gap:9px}
.m-box{background:var(--card-bg);border:1px solid var(--card-border);border-top:1.5px solid var(--card-top);border-radius:18px;padding:11px 13px}
.m-lbl{font-size:11.5px;color:var(--muted);margin-bottom:4px}
.m-val{font-size:20px;font-weight:800;display:flex;align-items:center;gap:6px}
.m-sub{font-size:11px;color:var(--muted);margin-top:2px}
.wind-arrow{display:inline-block;font-size:15px}
.sun-strip{display:flex;justify-content:space-around;align-items:center;padding:10px 14px;border-radius:18px;background:var(--card-bg);border:1px solid var(--card-border);font-size:12.5px;font-weight:700}
.sun-lbl{font-size:11.5px;color:var(--muted);font-weight:600}
.footer-bar{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 2px 0}
.footer-btns{display:flex;align-items:center;gap:6px}
.mini-btn{
  display:inline-flex;align-items:center;gap:5px;
  background:transparent;border:1px solid var(--card-border);
  color:var(--muted);padding:5px 10px;border-radius:999px;
  font-family:inherit;font-size:11px;font-weight:600;cursor:pointer;
}
.safe-dot{width:6px;height:6px;border-radius:50%;background:#10b981;box-shadow:0 0 6px #10b981;display:inline-block}
.ch-btn{display:inline-flex;align-items:center;background:var(--chip-bg);border:1px solid var(--card-border);color:var(--text);text-decoration:none;padding:6px 13px;border-radius:999px;font-weight:700;font-size:11.5px}
.copyright{
  text-align:center;font-size:10.5px;color:var(--muted);opacity:0.85;
  padding:8px 6px 4px;line-height:1.6;cursor:pointer;
}

.modal-bg{
  position:fixed;inset:0;z-index:60;background:rgba(0,0,0,0.68);
  display:none;align-items:center;justify-content:center;padding:16px;
}
.modal-bg.open{display:flex}
.modal-box{
  width:100%;max-width:410px;max-height:88vh;overflow-y:auto;
  background:#0f172a;color:#f8fafc;
  border:1px solid rgba(255,255,255,0.16);border-radius:22px;padding:18px;
  box-shadow:0 20px 45px rgba(0,0,0,0.45);
}
body.mode-light .modal-box{background:#ffffff;color:#0f172a;border-color:rgba(15,23,42,0.12)}
.modal-title{font-size:14.5px;font-weight:800;margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;gap:8px}
.shield-badge{
  display:inline-flex;align-items:center;justify-content:center;
  width:28px;height:28px;border-radius:50%;
  background:rgba(16,185,129,0.16);color:#10b981;font-size:14px;
}
.modal-intro{font-size:12px;line-height:1.7;opacity:0.86;margin-bottom:10px}
.modal-list{list-style:none;display:flex;flex-direction:column;gap:7px;font-size:12px;line-height:1.72;opacity:0.94}
.modal-close{
  margin-top:12px;width:100%;padding:9px;border-radius:12px;border:none;
  background:#2563eb;color:#fff;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;
}
.modal-sec{
  margin-top:10px;width:100%;padding:8px;border-radius:12px;
  border:1px solid rgba(148,163,184,0.3);background:transparent;color:inherit;
  font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;
}
.adm-input{
  width:100%;padding:10px 12px;border-radius:12px;
  border:1px solid rgba(148,163,184,0.35);background:rgba(15,23,42,0.25);color:inherit;
  font-family:inherit;font-size:13px;margin-top:6px;outline:none;
}
body.mode-light .adm-input{background:#f1f5f9}
.adm-err{color:#f87171;font-size:11.5px;margin-top:6px;min-height:16px}
.adm-stat{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0;font-size:11.5px}
.adm-tile{background:rgba(148,163,184,0.12);border-radius:12px;padding:8px 10px;line-height:1.6}
.adm-sec-title{font-size:12px;font-weight:800;margin:12px 0 6px;opacity:.9}
.fx-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.fx-test-btn{
  padding:7px 6px;border-radius:10px;border:1px solid rgba(148,163,184,0.25);
  background:rgba(148,163,184,0.12);color:inherit;font-family:inherit;font-size:11px;font-weight:700;cursor:pointer;
}
.fx-test-btn.active{background:#2563eb;color:#fff;border-color:transparent}
.adm-row{display:flex;gap:7px;margin-top:8px}
.adm-row button{flex:1;margin-top:0}
</style>
</head>
<body class="theme-clear-day">
<div class="wx-fx" id="wx-fx" aria-hidden="true"></div>

<svg width="0" height="0" style="position:absolute">
  <defs>
    <radialGradient id="g-sun" cx="35%" cy="35%" r="65%"><stop offset="0%" stop-color="#FFF9C4"/><stop offset="55%" stop-color="#FDB813"/><stop offset="100%" stop-color="#EA580C"/></radialGradient>
    <radialGradient id="g-moon" cx="30%" cy="30%" r="70%"><stop offset="0%" stop-color="#FEF9C3"/><stop offset="65%" stop-color="#FDE047"/><stop offset="100%" stop-color="#CA8A04"/></radialGradient>
    <linearGradient id="g-cl-l" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="100%" stop-color="#CBD5E1"/></linearGradient>
    <linearGradient id="g-cl-d" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></linearGradient>
    <linearGradient id="g-rn" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7DD3FC"/><stop offset="100%" stop-color="#0284C7"/></linearGradient>
    <linearGradient id="g-bt" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FEF08A"/><stop offset="100%" stop-color="#F59E0B"/></linearGradient>
  </defs>
</svg>

<div class="app">
  <div class="top-row">
    <div class="city-bar" id="city-bar"></div>
    <button class="ico-btn" id="cmp-btn" type="button" title="مقایسه دو شهر">⚖️</button>
    <button class="ico-btn" id="mode-btn" type="button" title="حالت شب و روز">🌤</button>
  </div>

  <div class="notice-banner" id="notice-banner"><span>📢</span><span id="notice-text"></span></div>

  <div class="preview-bar" id="preview-bar">
    <span id="preview-label">حالت پیش‌نمایش انیمیشن فعال است</span>
    <button class="preview-exit" id="preview-exit" type="button">بازگشت به واقعی</button>
  </div>

  <div class="card cmp-card" id="cmp-card">
    <div class="card-head" style="margin-bottom:0;padding-bottom:6px">
      <span>⚖️ مقایسه دو شهر فارس</span>
      <select class="cmp-select" id="cmp-select"></select>
    </div>
    <div class="cmp-grid" id="cmp-grid"></div>
  </div>

  <div class="hero">
    <div class="city-title" id="city-name">شیراز</div>
    <div class="date-sub" id="date-sub">...</div>
    <div class="hero-temp-wrap">
      <div id="hero-icon-box"></div>
      <div class="temp-main" id="temp-main">--°</div>
    </div>
    <div class="cond-line" id="cond-line">در حال دریافت...</div>
    <div class="minmax-line" id="minmax-line">بیشینه --° • کمینه --°</div>
    <div class="pills-wrap">
      <span class="tip-pill" id="wear-pill">👕 ...</span>
      <button class="report-btn" id="quick-report-btn" type="button">📤 کپی گزارش هوا</button>
    </div>
  </div>

  <div class="card splash-target">
    <div class="card-head">
      <span>⏱ پیش‌بینی ساعتی</span>
      <span id="upd-time">آپدیت ۱۰ دقیقه‌ای</span>
    </div>
    <div class="hourly-row" id="hourly-row"></div>
  </div>

  <div class="card splash-target">
    <div class="card-head">
      <span>📅 روزهای آینده</span>
      <span>احتمال بارش</span>
    </div>
    <div class="daily-list" id="daily-list"></div>
  </div>

  <div class="metrics">
    <div class="m-box splash-target"><div class="m-lbl">🌫 آلودگی (AQI)</div><div class="m-val" id="m-aqi">--</div><div class="m-sub" id="m-aqi-sub">...</div></div>
    <div class="m-box splash-target"><div class="m-lbl">🌡 دمای حسی</div><div class="m-val" id="m-feels">--°</div><div class="m-sub">حس واقعی دما</div></div>
    <div class="m-box splash-target"><div class="m-lbl">💧 رطوبت</div><div class="m-val" id="m-hum">--٪</div><div class="m-sub">رطوبت نسبی</div></div>
    <div class="m-box splash-target"><div class="m-lbl">💨 باد</div><div class="m-val"><span id="m-wind">--</span> <span class="wind-arrow" id="m-warrow">↑</span></div><div class="m-sub" id="m-wdir">کیلومتر/ساعت</div></div>
  </div>

  <div class="sun-strip splash-target">
    <div>🌅 <span class="sun-lbl">طلوع:</span> <span id="m-sr">--:--</span></div>
    <div>🌇 <span class="sun-lbl">غروب:</span> <span id="m-ss">--:--</span></div>
  </div>

  <div class="footer-bar">
    <div class="footer-btns">
      <button class="mini-btn" id="privacy-btn" type="button"><span class="safe-dot"></span> حریم خصوصی</button>
    </div>
    <a class="ch-btn" id="ch-link" href="https://t.me/TatiliFars" target="_blank">کانال تعطیلی فارس</a>
  </div>

  <div class="copyright" id="copyright-trigger">
    © All rights reserved by <b>Parsa Juju</b>
  </div>
</div>

<!-- مودال حریم خصوصی -->
<div class="modal-bg" id="privacy-modal">
  <div class="modal-box">
    <div class="modal-title"><span><span class="shield-badge">🔒</span> بیانیه حریم خصوصی و امنیت</span></div>
    <div class="modal-intro">حفظ حریم خصوصی و امنیت داده‌های شما اولویت اصلی ماست:</div>
    <ul class="modal-list">
      <li>• <b>عدم دسترسی به سخت‌افزار:</b> هیچ دسترسی به دوربین، میکروفون، مخاطبین، پیام‌ها، گالری یا GPS شما نداریم.</li>
      <li>• <b>عدم جمع‌آوری داده:</b> هیچ اطلاعات هویتی یا شماره تلفنی در سرور ذخیره نمی‌شود.</li>
      <li>• <b>ذخیره‌سازی محلی:</b> تنها شهر انتخابی و حالت نمایش روی حافظه گوشی شما ذخیره می‌شود.</li>
      <li>• <b>ارتباط امن:</b> تمام ارتباطات از طریق HTTPS و بدون ردیاب تبلیغاتی است.</li>
    </ul>
    <button class="modal-close" id="privacy-close" type="button">متوجه شدم و ادامه</button>
  </div>
</div>

<!-- مودال ورود و پنل مدیریت مخفی -->
<div class="modal-bg" id="admin-modal">
  <div class="modal-box">
    <div class="modal-title">
      <span>🛡️ پنل مدیریت</span>
      <button type="button" id="admin-x" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer">✕</button>
    </div>

    <div id="admin-login-view">
      <div class="modal-intro">رمز مدیریت تعریف‌شده در کلودفلر (<code>ADMIN_PASS</code>) را وارد کنید:</div>
      <input class="adm-input" id="admin-pass-input" type="password" placeholder="رمز مدیریت..." autocomplete="off"/>
      <div class="adm-err" id="admin-login-err"></div>
      <button class="modal-close" id="admin-login-btn" type="button">ورود به پنل</button>
    </div>

    <div id="admin-panel-view" style="display:none">
      <div class="adm-stat" id="admin-stats"></div>

      <div class="adm-row">
        <button class="modal-close" id="admin-refresh-btn" type="button">🔄 آپدیت اجباری هوا</button>
      </div>

      <div class="adm-sec-title">🎬 تست زنده انیمیشن حالت‌های هوا</div>
      <div class="fx-grid" id="fx-test-grid"></div>

      <div class="adm-sec-title">📢 اعلان بالای صفحه (برای همه کاربران)</div>
      <input class="adm-input" id="admin-notice-input" type="text" maxlength="180" placeholder="متن هشدار یا اطلاعیه (خالی = حذف)"/>
      <div class="adm-row">
        <button class="modal-close" id="admin-notice-save" type="button">ثبت اعلان</button>
        <button class="modal-sec" id="admin-notice-clear" type="button">حذف</button>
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

const HEADER_COLORS = {
  "theme-clear-day": "#1150ab",
  "theme-clear-night": "#050a18",
  "theme-partly-day": "#225899",
  "theme-partly-night": "#0a1224",
  "theme-cloudy": "#2c3b4f",
  "theme-drizzle": "#1c3145",
  "theme-rain": "#0f1a26",
  "theme-storm": "#080c14",
  "theme-snow": "#2e4661",
  "theme-fog": "#3b4652",
  "theme-dust": "#574027",
  "mode-dark": "#05070a",
  "mode-light": "#eef2f7",
};

const FX_PRESETS = [
  { key: "clear-day", label: "☀️ آفتابی" },
  { key: "clear-night", label: "🌙 شب صاف" },
  { key: "partly-day", label: "⛅ نیمه‌ابری" },
  { key: "partly-night", label: "☁️ شب ابری" },
  { key: "cloudy", label: "☁️ تمام ابری" },
  { key: "drizzle", label: "🌦 بارانی کم" },
  { key: "rain", label: "🌧 بارانی" },
  { key: "storm", label: "⛈ رعدوبرق" },
  { key: "snow", label: "❄️ برفی" },
  { key: "fog", label: "🌫 مه‌آلود" },
  { key: "dust", label: "🏜 غبارآلود" },
  { key: "real", label: "↩️ واقعی" },
];

let appData = INITIAL_DATA;
let selectedCityId = localStorage.getItem("tf_city") || "shiraz";
let compareCityId = localStorage.getItem("tf_cmp_city") || "marvdasht";
let displayMode = localStorage.getItem("tf_mode") || "sky";
let lastThemeCls = "theme-clear-day";
let currentFxKey = "";
let previewScene = null;
let adminToken = sessionStorage.getItem("tf_adm_tok") || "";

/* فرمت‌کننده استاندارد دما (منفی سمت چپ و علامت درجه سمت راست در RTL) */
function fmtTemp(n) {
  const num = Number(n);
  if (Number.isNaN(num)) return '<span class="t-ltr">--°</span>';
  const sign = num < 0 ? "−" : "";
  return '<span class="t-ltr">' + sign + Math.abs(num) + '°</span>';
}

function fmtTempPlain(n) {
  const num = Number(n);
  if (Number.isNaN(num)) return "--°";
  return "\\u200E" + (num < 0 ? "-" + Math.abs(num) : String(num)) + "°";
}

function syncTopColor(themeCls) {
  const color = displayMode === "dark" ? HEADER_COLORS["mode-dark"]
    : displayMode === "light" ? HEADER_COLORS["mode-light"]
    : (HEADER_COLORS[themeCls] || "#1150ab");
  const meta = document.getElementById("meta-theme");
  if (meta) meta.setAttribute("content", color);
  try {
    if (window.Telegram?.WebApp?.setHeaderColor) window.Telegram.WebApp.setHeaderColor(color);
    if (window.Telegram?.WebApp?.setBackgroundColor) window.Telegram.WebApp.setBackgroundColor(color);
  } catch {}
}

function initHostApp() {
  if (window.Telegram?.WebApp) { window.Telegram.WebApp.ready(); window.Telegram.WebApp.expand(); }
  if (window.Bale?.WebApp) {
    window.Bale.WebApp.ready(); window.Bale.WebApp.expand();
    const chLink = document.getElementById("ch-link");
    if (chLink) chLink.href = "https://ble.ir/TatiliFars";
  }
}
initHostApp();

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

/* افکت پاشش باران روی لبه بالایی کارت‌ها */
function syncCardSplashes(sceneKey) {
  document.querySelectorAll(".card-splashes").forEach((n) => n.remove());
  document.body.classList.toggle("wx-snowcap", sceneKey === "snow");

  if (sceneKey !== "drizzle" && sceneKey !== "rain" && sceneKey !== "storm") return;

  const isHeavy = sceneKey === "storm";
  const isLight = sceneKey === "drizzle";
  const targets = document.querySelectorAll(".splash-target");

  targets.forEach((card, cIdx) => {
    const isSmall = card.classList.contains("m-box");
    const count = isLight ? (isSmall ? 2 : 3) : isHeavy ? (isSmall ? 4 : 7) : (isSmall ? 3 : 5);
    const wrap = document.createElement("div");
    wrap.className = "card-splashes";
    wrap.setAttribute("aria-hidden", "true");

    for (let i = 0; i < count; i++) {
      const pt = document.createElement("span");
      pt.className = "sp-pt";
      const pos = 8 + (((i * 37 + cIdx * 23) % 84));
      const dur = isLight ? (2.6 + ((i + cIdx) % 4) * 0.45) : isHeavy ? (1.1 + ((i + cIdx) % 4) * 0.22) : (1.55 + ((i + cIdx) % 4) * 0.3);
      const del = -(((i * 0.73 + cIdx * 0.41) % dur));
      pt.style.cssText = "left:" + pos + "%;--d:" + dur.toFixed(2) + "s;--dl:" + del.toFixed(2) + "s";

      const ring = document.createElement("span");
      ring.className = "sp-ring";
      pt.appendChild(ring);
      wrap.appendChild(pt);
    }
    card.appendChild(wrap);
  });
}

/* سازنده انیمیشن‌های فوق‌سبک و واقع‌گرایانه برای ۱۱ حالت هوا */
function renderWeatherFx(sceneKey) {
  if (currentFxKey === sceneKey) return;
  currentFxKey = sceneKey;
  const el = document.getElementById("wx-fx");
  if (!el) return;
  const frag = document.createDocumentFragment();

  function addSun() {
    const s = document.createElement("span");
    s.className = "fx-sun";
    frag.appendChild(s);
    for (let i = 0; i < 2; i++) {
      const b = document.createElement("span");
      b.className = "fx-beam";
      b.style.cssText =
        "right:" + (-15 + i * 55) + "px;--r1:" + (-24 + i * 16) + "deg;--r2:" + (-14 + i * 14) + "deg" +
        ";--d:" + (8 + i * 3) + "s;--dl:" + (-i * 2.5) + "s";
      frag.appendChild(b);
    }
  }

  function addStars(count, withShoot) {
    for (let i = 0; i < count; i++) {
      const st = document.createElement("span");
      st.className = "fx-star";
      const sz = (i % 4 === 0 ? 3.5 : i % 2 === 0 ? 2.5 : 1.8) + "px";
      const top = 3 + ((i * 17.3) % 34);
      const left = 4 + ((i * 31.7) % 92);
      st.style.cssText =
        "width:" + sz + ";height:" + sz +
        ";top:" + top.toFixed(1) + "%;left:" + left.toFixed(1) + "%" +
        ";--d:" + (2.6 + (i % 5) * 0.65).toFixed(2) + "s;--dl:" + (-((i * 0.8) % 4)).toFixed(2) + "s";
      frag.appendChild(st);
    }
    if (withShoot) {
      const sh = document.createElement("span");
      sh.className = "fx-shoot";
      frag.appendChild(sh);
    }
  }

  function addClouds(count, soft) {
    for (let i = 0; i < count; i++) {
      const cl = document.createElement("span");
      cl.className = "fx-cloud";
      const w = 180 + (i % 3) * 85;
      const h = 62 + (i % 2) * 32;
      const top = 2 + (i * 9.5) % 40;
      const dur = 28 + (i % 4) * 11;
      cl.style.cssText =
        "width:" + w + "px;height:" + h + "px;top:" + top.toFixed(1) + "%" +
        ";opacity:" + (soft ? 0.55 : 0.88) +
        ";--d:" + dur + "s;--dl:" + (-((i * 9.3) % dur)).toFixed(1) + "s";
      frag.appendChild(cl);
    }
  }

  function addRain(count, mode) {
    const ang = mode === "storm" ? "15deg" : mode === "drizzle" ? "8deg" : "11deg";
    const dx = mode === "storm" ? "-22vw" : mode === "drizzle" ? "-9vw" : "-14vw";

    for (let i = 0; i < count; i++) {
      const d = document.createElement("span");
      d.className = "fx-drop";
      const isBack = i % 3 === 0;
      const left = (i * 37.3 + (i % 5) * 3.1) % 112 - 4;
      const w = isBack ? 1 : (mode === "drizzle" ? 1.2 : 1.6);
      const h = mode === "drizzle"
        ? (isBack ? 16 : 24 + (i % 3) * 6)
        : (isBack ? 22 + (i % 3) * 6 : 36 + (i % 4) * 9);
      const dur = mode === "drizzle"
        ? (isBack ? 1.45 : 1.05 + (i % 4) * 0.14)
        : mode === "storm"
          ? (isBack ? 0.72 : 0.44 + (i % 5) * 0.06)
          : (isBack ? 0.96 : 0.60 + (i % 5) * 0.08);
      const op = isBack ? 0.32 : (mode === "drizzle" ? 0.58 : 0.84);

      d.style.cssText =
        "width:" + w + "px;height:" + h + "px;left:" + left.toFixed(1) + "%" +
        ";opacity:" + op +
        ";--ang:" + ang + ";--dx:" + dx +
        ";--d:" + dur.toFixed(2) + "s;--dl:" + (-((i * 0.31) % 2.1)).toFixed(2) + "s";
      frag.appendChild(d);
    }
  }

  function addSnow(count) {
    for (let i = 0; i < count; i++) {
      const f = document.createElement("span");
      f.className = "fx-flake";
      const isFar = i % 3 === 0;
      const sz = (isFar ? 3 + (i % 2) : 5 + (i % 4) * 1.4).toFixed(1) + "px";
      const left = (i * 41.7) % 102;
      const dur = (isFar ? 8.5 + (i % 4) : 5.4 + (i % 4) * 1.1).toFixed(1);
      const sway = (i % 2 === 0 ? 1 : -1) * (16 + (i % 4) * 9);
      f.style.cssText =
        "width:" + sz + ";height:" + sz + ";left:" + left.toFixed(1) + "%" +
        ";opacity:" + (isFar ? 0.45 : 0.88) +
        ";--d:" + dur + "s;--dl:" + (-((i * 0.83) % 8)).toFixed(2) + "s;--sway:" + sway + "px";
      frag.appendChild(f);
    }
  }

  if (sceneKey === "clear-day") {
    addSun();
  } else if (sceneKey === "clear-night") {
    addStars(18, true);
  } else if (sceneKey === "partly-day") {
    addSun();
    addClouds(4, false);
  } else if (sceneKey === "partly-night") {
    addStars(12, false);
    addClouds(4, true);
  } else if (sceneKey === "cloudy") {
    addClouds(6, false);
  } else if (sceneKey === "drizzle") {
    addClouds(3, true);
    addRain(24, "drizzle");
  } else if (sceneKey === "rain") {
    addClouds(4, true);
    addRain(40, "rain");
  } else if (sceneKey === "storm") {
    addClouds(5, true);
    addRain(50, "storm");
    const bolt = document.createElement("span");
    bolt.className = "fx-bolt-glow";
    frag.appendChild(bolt);
  } else if (sceneKey === "snow") {
    addClouds(3, true);
    addSnow(28);
  } else if (sceneKey === "fog") {
    const veil = document.createElement("span");
    veil.className = "fx-fog-veil";
    frag.appendChild(veil);
    for (let i = 0; i < 4; i++) {
      const sh = document.createElement("span");
      sh.className = "fx-fog-sheet";
      sh.style.cssText =
        "height:" + (240 + i * 50) + "px;top:" + (-6 + i * 24) + "%" +
        ";--d:" + (18 + i * 6) + "s;--dl:" + (-i * 5) + "s" +
        (i % 2 === 1 ? ";animation-direction:alternate-reverse" : "");
      frag.appendChild(sh);
    }
  } else if (sceneKey === "dust") {
    const veil = document.createElement("span");
    veil.className = "fx-dust-veil";
    frag.appendChild(veil);
    for (let i = 0; i < 3; i++) {
      const sh = document.createElement("span");
      sh.className = "fx-fog-sheet";
      sh.style.cssText =
        "height:240px;top:" + (10 + i * 28) + "%;--fx-fog-a:rgba(217,174,114,0.22);--fx-fog-b:rgba(194,148,88,0.10)" +
        ";--d:" + (16 + i * 5) + "s;--dl:" + (-i * 4) + "s";
      frag.appendChild(sh);
    }
    for (let i = 0; i < 18; i++) {
      const ds = document.createElement("span");
      ds.className = "fx-dust";
      const sz = (2 + (i % 3) * 1.2).toFixed(1) + "px";
      ds.style.cssText =
        "width:" + sz + ";height:" + sz + ";top:" + (5 + ((i * 13.7) % 86)).toFixed(1) + "%" +
        ";--d:" + (6.5 + (i % 4) * 1.6).toFixed(1) + "s;--dl:" + (-i * 0.65).toFixed(2) + "s";
      frag.appendChild(ds);
    }
  }

  el.innerHTML = "";
  el.appendChild(frag);
  syncCardSplashes(sceneKey);
}

function applyDisplayMode() {
  document.body.classList.remove("mode-dark", "mode-light");
  const btn = document.getElementById("mode-btn");
  if (displayMode === "dark") { document.body.classList.add("mode-dark"); btn.textContent = "🌙"; }
  else if (displayMode === "light") { document.body.classList.add("mode-light"); btn.textContent = "☀️"; }
  else { btn.textContent = "🌤"; }
  syncTopColor(lastThemeCls);
}
applyDisplayMode();

document.getElementById("mode-btn").addEventListener("click", () => {
  displayMode = displayMode === "sky" ? "dark" : displayMode === "dark" ? "light" : "sky";
  try { localStorage.setItem("tf_mode", displayMode); } catch {}
  applyDisplayMode();
});

function windDirFa(deg) {
  const dirs = ["شمالی", "شمال‌شرقی", "شرقی", "جنوب‌شرقی", "جنوبی", "جنوب‌غربی", "غربی", "شمال‌غربی"];
  return dirs[Math.round(((deg % 360) / 45)) % 8];
}

function getClothingTip(c, scene) {
  if (scene === "rain" || scene === "storm" || scene === "drizzle") return "☔ بارانی و چتر همراه داشته باشید";
  if (scene === "snow" || c.feels <= 4) return "🧥 کاپشن و لباس گرم بپوشید";
  if (c.feels <= 12) return "🧥 ژاکت یا هودی گرم مناسب است";
  if (c.feels <= 20) return "👕 لباس آستین‌بلند سبک";
  if (c.feels <= 28) return "👕 لباس نخی و خنک";
  return "🕶️ لباس خنک و عینک آفتابی";
}

function get3DWeatherSvg(type, cls) {
  const cl = '<path d="M18 39h27a10 10 0 0 0 1.3-19.9A14 14 0 0 0 19 16 11.5 11.5 0 0 0 18 39z" fill="url(#g-cl-l)"/>';
  const cd = '<path d="M18 39h27a10 10 0 0 0 1.3-19.9A14 14 0 0 0 19 16 11.5 11.5 0 0 0 18 39z" fill="url(#g-cl-d)"/>';
  const sun = '<circle cx="32" cy="32" r="14" fill="url(#g-sun)"/>';
  const moon = '<path d="M38 14a16 16 0 1 0 14 23.6A13 13 0 0 1 38 14z" fill="url(#g-moon)"/>';
  const sunC = '<circle cx="43" cy="21" r="10.5" fill="url(#g-sun)"/>';
  const moonC = '<path d="M45 11a10 10 0 1 0 9 14.5A8.5 8.5 0 0 1 45 11z" fill="url(#g-moon)"/>';
  const svgs = {
    "clear-day": sun, "clear-night": moon, "partly-day": sunC + cl, "partly-night": moonC + cl,
    "cloudy": cl, "drizzle": sunC + cl + '<g stroke="url(#g-rn)" stroke-width="2.6" stroke-linecap="round"><line x1="24" y1="44" x2="21" y2="51"/><line x1="34" y1="44" x2="31" y2="51"/><line x1="44" y1="44" x2="41" y2="51"/></g>',
    "rain": cd + '<g stroke="url(#g-rn)" stroke-width="2.8" stroke-linecap="round"><line x1="22" y1="44" x2="18" y2="54"/><line x1="32" y1="44" x2="28" y2="56"/><line x1="42" y1="44" x2="38" y2="54"/></g>',
    "storm": cd + '<polygon points="33,38 25,50 32,50 29,59 41,46 34,46" fill="url(#g-bt)"/>',
    "snow": cl + '<g fill="#CBD5E1"><circle cx="23" cy="47" r="2.5"/><circle cx="33" cy="52" r="2.7"/><circle cx="43" cy="47" r="2.5"/></g>',
    "fog": cl + '<g stroke="#94A3B8" stroke-width="2.8" stroke-linecap="round"><line x1="16" y1="45" x2="48" y2="45"/><line x1="20" y1="51" x2="44" y2="51"/></g>',
    "dust": '<g stroke="#F59E0B" stroke-width="3" stroke-linecap="round"><path d="M14 25h28"/><path d="M12 34h36"/><path d="M18 43h22"/></g>',
  };
  return '<svg class="' + cls + '" viewBox="0 0 64 64" fill="none">' + (svgs[type] || svgs["clear-day"]) + '</svg>';
}

function decodeWeather(code, isDay, aqi) {
  if ([95, 96, 99].includes(code)) return { label: "رعدوبرق و رگبار", iconType: "storm", scene: "storm" };
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: "برفی", iconType: "snow", scene: "snow" };
  if ([51, 53, 55, 56, 57].includes(code)) return { label: "نم‌نم باران", iconType: "drizzle", scene: "drizzle" };
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { label: "بارانی", iconType: "rain", scene: "rain" };
  if ([45, 48].includes(code)) return { label: "مه‌آلود", iconType: "fog", scene: "fog" };
  if (aqi >= 150) return { label: "غبارآلود", iconType: "dust", scene: "dust" };
  if (code === 3) return { label: "تمام ابری", iconType: "cloudy", scene: "cloudy" };
  if (code === 1 || code === 2) return { label: "نیمه‌ابری", iconType: isDay ? "partly-day" : "partly-night", scene: isDay ? "partly-day" : "partly-night" };
  return { label: isDay ? "صاف و آفتابی" : "صاف و پرستاره", iconType: isDay ? "clear-day" : "clear-night", scene: isDay ? "clear-day" : "clear-night" };
}

function aqiInfo(aqi) {
  if (aqi <= 50) return "🟢 پاک";
  if (aqi <= 100) return "🟡 قابل قبول";
  if (aqi <= 150) return "🟠 ناسالم (حساس)";
  if (aqi <= 200) return "🔴 ناسالم";
  return "🟣 بسیار ناسالم";
}

function applySceneVisual(sceneKey) {
  lastThemeCls = "theme-" + sceneKey;
  document.body.className = lastThemeCls +
    (displayMode === "dark" ? " mode-dark" : displayMode === "light" ? " mode-light" : "") +
    (sceneKey === "snow" ? " wx-snowcap" : "");
  syncTopColor(lastThemeCls);
  renderWeatherFx(sceneKey);
}

function renderCompare() {
  if (!appData) return;
  const c1 = appData.cities.find((x) => x.id === selectedCityId) || appData.cities[0];
  const c2 = appData.cities.find((x) => x.id === compareCityId) || appData.cities[1] || appData.cities[0];
  const i1 = decodeWeather(c1.code, c1.day, c1.aqi);
  const i2 = decodeWeather(c2.code, c2.day, c2.aqi);
  document.getElementById("cmp-grid").innerHTML = [{ c: c1, i: i1 }, { c: c2, i: i2 }].map(({ c, i }) =>
    '<div class="cmp-col"><div class="cmp-name">' + c.name + '</div><div class="cmp-temp">' + fmtTemp(c.temp) + '</div>' +
    '<div class="cmp-meta">' + i.label + '<br>کمینه ' + fmtTemp(c.min) + ' • بیشینه ' + fmtTemp(c.max) + '<br>باد ' + c.wind + ' • AQI ' + c.aqi + '</div></div>'
  ).join("");
}

document.getElementById("cmp-btn").addEventListener("click", () => {
  const open = document.getElementById("cmp-card").classList.toggle("open");
  document.getElementById("cmp-btn").classList.toggle("active", open);
  if (open) renderCompare();
});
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
  document.querySelectorAll(".city-chip").forEach((el) => el.classList.toggle("active", el.dataset.id === c.id));

  const info = decodeWeather(c.code, c.day, c.aqi);
  const activeScene = previewScene || info.scene;
  applySceneVisual(activeScene);

  document.getElementById("city-name").textContent = c.name;
  document.getElementById("date-sub").textContent = appData.dateFa;
  document.getElementById("hero-icon-box").innerHTML = get3DWeatherSvg(previewScene || info.iconType, "hero-svg");
  document.getElementById("temp-main").innerHTML = fmtTemp(c.temp);
  document.getElementById("cond-line").textContent = info.label;
  document.getElementById("minmax-line").innerHTML = "بیشینه " + fmtTemp(c.max) + " • کمینه " + fmtTemp(c.min);
  document.getElementById("wear-pill").textContent = getClothingTip(c, info.scene);

  document.getElementById("m-aqi").textContent = c.aqi;
  document.getElementById("m-aqi-sub").textContent = aqiInfo(c.aqi);
  document.getElementById("m-feels").innerHTML = fmtTemp(c.feels);
  document.getElementById("m-hum").textContent = c.hum + "٪";
  document.getElementById("m-wind").textContent = c.wind;
  document.getElementById("m-warrow").style.transform = "rotate(" + (c.wdir || 0) + "deg)";
  document.getElementById("m-wdir").textContent = "کیلومتر/ساعت • " + windDirFa(c.wdir || 0);
  document.getElementById("m-sr").textContent = c.sr || "--:--";
  document.getElementById("m-ss").textContent = c.ss || "--:--";

  document.getElementById("hourly-row").innerHTML = c.hourly.map((h, idx) => {
    const hInfo = decodeWeather(h.c, h.d, 40);
    return '<div class="h-item"><div class="h-time">' + (idx === 0 ? "اکنون" : h.t) + '</div>' +
      get3DWeatherSvg(hInfo.iconType, "h-svg") +
      '<div class="h-pop">' + (h.p >= 15 ? h.p + "٪" : "") + '</div><div class="h-temp">' + fmtTemp(h.tmp) + '</div></div>';
  }).join("");

  const weekMin = Math.min(...c.daily.map((d) => d.min));
  const weekMax = Math.max(...c.daily.map((d) => d.max));
  const span = Math.max(1, weekMax - weekMin);

  document.getElementById("daily-list").innerHTML = c.daily.map((d) => {
    const dInfo = decodeWeather(d.c, 1, 40);
    const leftPct = Math.round(((d.min - weekMin) / span) * 100);
    const widthPct = Math.max(18, Math.round(((d.max - d.min) / span) * 100));
    return '<div class="d-row"><div>' + d.day + '</div><div class="d-mid">' +
      get3DWeatherSvg(dInfo.iconType, "d-svg") + '<span class="d-pop">' + (d.p >= 15 ? d.p + "٪" : "") + '</span></div>' +
      '<div class="d-temps"><span style="opacity:0.78">' + fmtTemp(d.min) + '</span>' +
      '<div class="bar-wrap"><div class="bar-fill" style="margin-left:' + leftPct + '%;width:' + Math.min(100 - leftPct, widthPct) + '%"></div></div>' +
      '<span>' + fmtTemp(d.max) + '</span></div></div>';
  }).join("");

  if (document.getElementById("cmp-card").classList.contains("open")) renderCompare();
}

function buildCityBar() {
  const bar = document.getElementById("city-bar");
  const sel = document.getElementById("cmp-select");
  bar.innerHTML = ""; sel.innerHTML = "";
  appData.cities.forEach((c) => {
    const btn = document.createElement("button");
    btn.className = "city-chip"; btn.dataset.id = c.id; btn.textContent = c.name;
    btn.onclick = () => renderCity(c.id);
    bar.appendChild(btn);
    const opt = document.createElement("option");
    opt.value = c.id; opt.textContent = c.name;
    if (c.id === compareCityId) opt.selected = true;
    sel.appendChild(opt);
  });
}

/* آپدیت خودکار هر ۱۰ دقیقه در پس‌زمینه */
async function autoRefreshWeather() {
  try {
    const headers = { "X-Page-Token": PAGE_TOKEN };
    if (window.Telegram?.WebApp?.initData) headers["X-Tg-Init-Data"] = window.Telegram.WebApp.initData;
    const res = await fetch("/api/data", { headers });
    if (!res.ok) return;
    const json = await res.json();
    if (json && Array.isArray(json.cities)) {
      appData = json;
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
  const info = decodeWeather(c.code, c.day, c.aqi);
  const text = "🌤 هوای " + c.name + " (" + appData.updatedAt + ")\\n🌡 دما: " + fmtTempPlain(c.temp) + " | " + info.label + "\\n📉 کمینه " + fmtTempPlain(c.min) + " • بیشینه " + fmtTempPlain(c.max) + "\\n📢 @TatiliFars";
  try {
    await navigator.clipboard.writeText(text);
    const btn = document.getElementById("quick-report-btn");
    btn.textContent = "✓ کپی شد";
    setTimeout(() => (btn.textContent = "📤 کپی گزارش هوا"), 1500);
  } catch {}
});

/* مودال حریم خصوصی */
const pModal = document.getElementById("privacy-modal");
function closePrivacy() {
  pModal.classList.remove("open");
  try { localStorage.setItem("tf_privacy_v2", "1"); } catch {}
}
document.getElementById("privacy-btn").addEventListener("click", () => pModal.classList.add("open"));
document.getElementById("privacy-close").addEventListener("click", closePrivacy);
pModal.addEventListener("click", (e) => { if (e.target === pModal) closePrivacy(); });
try {
  if (!localStorage.getItem("tf_privacy_v2")) setTimeout(() => pModal.classList.add("open"), 400);
} catch {}

/* پنل ادمین مخفی با کلیک روی کپی‌رایت */
const admModal = document.getElementById("admin-modal");
const admLoginView = document.getElementById("admin-login-view");
const admPanelView = document.getElementById("admin-panel-view");
const admPassInput = document.getElementById("admin-pass-input");
const admLoginErr = document.getElementById("admin-login-err");
const admActionMsg = document.getElementById("admin-action-msg");

function buildFxTestButtons() {
  const grid = document.getElementById("fx-test-grid");
  grid.innerHTML = "";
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
  const el = document.getElementById("admin-stats");
  el.innerHTML =
    '<div class="adm-tile">🕒 آخرین آپدیت<br><b>' + (st.updatedAt || "-") + '</b></div>' +
    '<div class="adm-tile">⚡ منبع کش<br><b>' + (st.cacheSource || "-") + '</b></div>' +
    '<div class="adm-tile">📊 درخواست این نود<br><b>' + (st.requests || 0) + '</b></div>' +
    '<div class="adm-tile">🔌 اتصالات<br><b>TG:' + (st.hasTg ? "✓" : "✕") + ' • BL:' + (st.hasBale ? "✓" : "✕") + ' • KV:' + (st.hasKv ? "✓" : "✕") + '</b></div>';
  document.getElementById("admin-notice-input").value = st.notice || "";
}

async function openAdminModal() {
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
    if (!res.ok || !json.ok) {
      admLoginErr.textContent = json.error || "رمز اشتباه است.";
      return;
    }
    adminToken = json.token;
    sessionStorage.setItem("tf_adm_tok", adminToken);
    admLoginView.style.display = "none";
    admPanelView.style.display = "block";
    renderAdminStats(json.status);
    buildFxTestButtons();
  } catch {
    admLoginErr.textContent = "خطا در ارتباط با سرور.";
  }
}

document.getElementById("admin-login-btn").addEventListener("click", submitAdminLogin);
admPassInput.addEventListener("keydown", (e) => { if (e.key === "Enter") submitAdminLogin(); });

document.getElementById("admin-refresh-btn").addEventListener("click", async () => {
  admActionMsg.textContent = "در حال دریافت دیتای زنده...";
  try {
    const res = await fetch("/api/admin/refresh", {
      method: "POST",
      headers: { "X-Admin-Token": adminToken },
    });
    const json = await res.json();
    if (json.ok && json.data) {
      appData = json.data;
      document.getElementById("upd-time").textContent = "آپدیت " + appData.updatedAt;
      renderCity(selectedCityId);
      renderAdminStats(json.status);
      admActionMsg.textContent = "✓ اطلاعات با موفقیت از سرور زنده آپدیت شد.";
    } else {
      admActionMsg.textContent = json.error || "خطا در آپدیت.";
    }
  } catch {
    admActionMsg.textContent = "خطا در ارتباط.";
  }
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
      admActionMsg.textContent = json.notice ? "✓ اعلان بالای صفحه ثبت شد." : "✓ اعلان حذف شد.";
    } else {
      admActionMsg.textContent = json.error || "خطا در ذخیره.";
    }
  } catch {
    admActionMsg.textContent = "خطا در ارتباط.";
  }
}

document.getElementById("admin-notice-save").addEventListener("click", () => {
  saveAdminNotice(document.getElementById("admin-notice-input").value);
});
document.getElementById("admin-notice-clear").addEventListener("click", () => saveAdminNotice(""));
document.getElementById("admin-logout-btn").addEventListener("click", () => {
  adminToken = "";
  sessionStorage.removeItem("tf_adm_tok");
  admModal.classList.remove("open");
});

if (appData && Array.isArray(appData.cities)) {
  try { localStorage.setItem("tf_cache", JSON.stringify(appData)); } catch {}
  buildCityBar();
  document.getElementById("upd-time").textContent = "آپدیت " + appData.updatedAt;
  renderCity(selectedCityId);
}
</script>
</body>
</html>`;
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
  if (!checkRateLimit(`tg:${uid}`, 8)) return;

  const text = (msg.text || "").trim();
  if (text.startsWith("/start") || text === "/app" || text === "/hava") {
    await tg(cfg.BOT_TOKEN, "sendMessage", {
      chat_id: msg.chat.id,
      text:
        "🌤 <b>هواشناسی زنده شهرهای فارس</b>\n\n" +
        "برای مشاهده دمای لحظه‌ای، پیش‌بینی ساعتی، مقایسه شهرها و شاخص آلودگی هوا، روی دکمه زیر بزنید.\n\n" +
        "🔒 <b>بیانیه حریم خصوصی و امنیت شما:</b>\n" +
        "• هیچ دسترسی به دوربین، میکروفون، مخاطبین یا موقعیت مکانی (GPS) شما نداریم.\n" +
        "• هیچ صدا، تصویر یا اطلاعات هویتی از شما ضبط و ذخیره نمی‌شود.\n" +
        "• ارتباطات کاملاً رمزنگاری‌شده (HTTPS) و بدون ردیاب است.\n\n" +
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
  if (!checkRateLimit(`bale:${uid}`, 8)) return;

  const text = (msg.text || "").trim();
  if (text.startsWith("/start") || text === "/app" || text === "/hava") {
    await baleApi(cfg.BALE_TOKEN, "sendMessage", {
      chat_id: msg.chat.id,
      text:
        "🌤 هواشناسی زنده شهرهای فارس\n\n" +
        "برای مشاهده دمای لحظه‌ای، پیش‌بینی ساعتی، مقایسه شهرها و شاخص آلودگی هوا، روی دکمه زیر بزنید.\n\n" +
        "🔒 بیانیه حریم خصوصی و امنیت شما:\n" +
        "• هیچ دسترسی به دوربین، میکروفون، مخاطبین یا موقعیت مکانی (GPS) شما نداریم.\n" +
        "• هیچ صدا، تصویر یا اطلاعات هویتی از شما ضبط و ذخیره نمی‌شود.\n" +
        "• ارتباطات کاملاً رمزنگاری‌شده (HTTPS) و بدون ردیاب است.\n\n" +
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
  const notice = await getAdminNotice(env);
  return {
    updatedAt: memWeatherCache?.data?.updatedAt || "هنوز کش نشده",
    cacheSource,
    requests: isolateReqCount,
    hasTg: Boolean(cfg.BOT_TOKEN),
    hasBale: Boolean(cfg.BALE_TOKEN),
    hasKv: Boolean(env.BOT_KV),
    notice,
  };
}

export default {
  async fetch(request, env, ctx) {
    isolateReqCount += 1;
    const url = new URL(request.url);
    const cfg = getConfig(env);
    const clientIp = request.headers.get("CF-Connecting-IP") || "0.0.0.0";

    if (request.method !== "GET" && request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405, headers: securityHeaders() });
    }

    if (url.pathname.startsWith("/api/admin/")) {
      if (!cfg.ADMIN_PASS) {
        return jsonResponse({ ok: false, error: "متغیر ADMIN_PASS هنوز در کلودفلر تعریف نشده است." }, 503);
      }

      if (url.pathname === "/api/admin/login" && request.method === "POST") {
        if (!checkRateLimit(`admlog:${clientIp}`, 6)) {
          return jsonResponse({ ok: false, error: "تلاش بیش از حد. یک دقیقه دیگر امتحان کنید." }, 429);
        }
        let body;
        try { body = await request.json(); } catch { return jsonResponse({ ok: false, error: "درخواست نامعتبر." }, 400); }
        const pass = String(body.password || "").trim();
        if (!timingSafeEqual(pass, cfg.ADMIN_PASS)) {
          return jsonResponse({ ok: false, error: "رمز مدیریت اشتباه است." }, 401);
        }
        const token = await createSignedToken(cfg.ADMIN_SIGNING_KEY, "admin", 2 * 60 * 60 * 1000);
        const status = await buildAdminStatusObj(env, cfg, memWeatherCache ? "RAM" : "Empty");
        return jsonResponse({ ok: true, token, status });
      }

      const admTok = request.headers.get("X-Admin-Token") || "";
      const validAdm = await verifySignedToken(cfg.ADMIN_SIGNING_KEY, "admin", admTok);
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
          return jsonResponse({ ok: false, error: "خطا در دریافت اطلاعات تازه از سرور هواشناسی." }, 502);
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
        const validPage = await verifySignedToken(cfg.SIGNING_KEY, "miniapp", pageTok);
        const tgCheck = initData ? await verifyTelegramInitData(initData, cfg.BOT_TOKEN) : { valid: false };

        if (!validPage && !tgCheck.valid) {
          return jsonResponse({ error: "Forbidden" }, 403);
        }

        const [{ data }, notice] = await Promise.all([
          getWeatherAndAqiPayload(env, ctx, false),
          getAdminNotice(env),
        ]);
        return jsonResponse({ ...data, notice }, 200, { "Cache-Control": "private, max-age=300" });
      }

      const ua = (request.headers.get("User-Agent") || "").toLowerCase();
      const ref = (request.headers.get("Referer") || "").toLowerCase();
      const isBaleClient = ua.includes("bale") || ref.includes("bale.ai") || ref.includes("ble.ir");

      const [pageToken, weatherRes, initialNotice] = await Promise.all([
        createSignedToken(cfg.SIGNING_KEY, "miniapp", 12 * 60 * 60 * 1000),
        getWeatherAndAqiPayload(env, ctx, false).catch(() => ({ data: null })),
        getAdminNotice(env),
      ]);

      return new Response(renderMiniAppHtml(pageToken, weatherRes.data, initialNotice, isBaleClient), {
        headers: securityHeaders({ "Content-Type": "text/html; charset=utf-8" }),
      });
    }

    if (request.method === "POST") {
      const cl = Number(request.headers.get("content-length") || "0");
      if (cl > 15360) return new Response("Payload Too Large", { status: 413, headers: securityHeaders() });

      if (url.pathname === "/bale") {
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
