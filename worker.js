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
let memWeatherCache = null;
let inFlightWeather = null;
let memNotice = null;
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
        headers: { "User-Agent": "TatiliFarsWeather/6.0" },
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
  --bg1:#0e479c;--bg2:#2678db;--bg3:#62aef2;
  --card-bg:linear-gradient(155deg,rgba(255,255,255,0.19) 0%,rgba(255,255,255,0.07) 100%);
  --card-border:rgba(255,255,255,0.22);
  --card-top:rgba(255,255,255,0.44);
  --chip-bg:rgba(255,255,255,0.14);
  --chip-active-bg:#ffffff;--chip-active-text:#0f172a;
  --text:#ffffff;--muted:rgba(255,255,255,0.82);
  --pop:#bae6fd;--divider:rgba(255,255,255,0.14);
}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
body{
  font-family:'Vazirmatn',system-ui,-apple-system,Tahoma,sans-serif;color:var(--text);
  min-height:100vh;overflow-x:hidden;position:relative;
  background:linear-gradient(175deg,var(--bg1) 0%,var(--bg2) 52%,var(--bg3) 100%);
  transition:background .45s ease;
}
body.theme-clear-day{--bg1:#0d469e;--bg2:#277ae0;--bg3:#67b4f7}
body.theme-clear-night{--bg1:#040814;--bg2:#0b1636;--bg3:#182b59}
body.theme-partly-day{--bg1:#1e5394;--bg2:#4381c2;--bg3:#7faee0}
body.theme-partly-night{--bg1:#091122;--bg2:#142345;--bg3:#243a66}
body.theme-cloudy{--bg1:#273547;--bg2:#3e5169;--bg3:#5f748c}
body.theme-drizzle{--bg1:#172a3d;--bg2:#2a455e;--bg3:#43637f}
body.theme-rain{--bg1:#0d1724;--bg2:#192a3d;--bg3:#293e57}
body.theme-storm{--bg1:#060a12;--bg2:#121a29;--bg3:#1e283d}
body.theme-snow{--bg1:#2a425c;--bg2:#4a6b8a;--bg3:#7e9ebd}
body.theme-fog{--bg1:#37434f;--bg2:#566473;--bg3:#7d8c9c}
body.theme-dust{--bg1:#543c22;--bg2:#7d5d37;--bg3:#ab875b}
body.mode-dark{
  --bg1:#05070b;--bg2:#0b0f17;--bg3:#111722;
  --card-bg:linear-gradient(155deg,rgba(255,255,255,0.08) 0%,rgba(255,255,255,0.03) 100%);
  --card-border:rgba(255,255,255,0.10);--card-top:rgba(255,255,255,0.22);
  --chip-bg:rgba(255,255,255,0.07);--chip-active-bg:#ffffff;--chip-active-text:#090d16;
  --text:#f8fafc;--muted:#94a3b8;--pop:#7dd3fc;--divider:rgba(255,255,255,0.08);
}
body.mode-light{
  --bg1:#e8eef5;--bg2:#f4f7fb;--bg3:#ffffff;
  --card-bg:linear-gradient(155deg,rgba(255,255,255,0.88) 0%,rgba(241,245,249,0.82) 100%);
  --card-border:rgba(15,23,42,0.09);--card-top:#ffffff;
  --chip-bg:rgba(15,23,42,0.06);--chip-active-bg:#0f172a;--chip-active-text:#ffffff;
  --text:#0f172a;--muted:#475569;--pop:#0284c7;--divider:rgba(15,23,42,0.08);
}

/* کانواس تمام‌صفحه موتور گرافیکی هواشناسی */
#wx-canvas{
  position:fixed;inset:0;width:100%;height:100%;
  z-index:0;pointer-events:none;display:block;
}

/* افکت شیشه‌ای واقعی فقط در سطح گرافیک بالا تا روی گوشی‌های ضعیف لگ نیندازد */
body.gfx-high .card,body.gfx-high .m-box,body.gfx-high .sun-strip{
  backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
}
body.wx-snowcap .card,body.wx-snowcap .m-box,body.wx-snowcap .sun-strip{
  border-top-color:rgba(255,255,255,0.75);
  box-shadow:inset 0 2px 9px rgba(255,255,255,0.24);
}

.t-ltr{direction:ltr;unicode-bidi:isolate;display:inline-block;font-variant-numeric:tabular-nums}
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
  background:rgba(37,99,235,0.36);border:1px solid rgba(147,197,253,0.45);font-size:11.5px;font-weight:700;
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
.city-title{font-size:27px;font-weight:800;text-shadow:0 2px 12px rgba(0,0,0,0.16)}
.date-sub{font-size:12px;color:var(--muted);margin-top:2px}
.hero-temp-wrap{display:flex;align-items:center;justify-content:center;gap:10px;margin:6px 0 2px}
.hero-svg{width:62px;height:62px;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.18))}
.temp-main{font-size:74px;font-weight:300;line-height:1;letter-spacing:-2px;direction:ltr;unicode-bidi:isolate;text-shadow:0 4px 18px rgba(0,0,0,0.16)}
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
.q-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.fx-test-btn{
  padding:7px 5px;border-radius:10px;border:1px solid rgba(148,163,184,0.25);
  background:rgba(148,163,184,0.12);color:inherit;font-family:inherit;font-size:11px;font-weight:700;cursor:pointer;
}
.fx-test-btn.active{background:#2563eb;color:#fff;border-color:transparent}
.adm-row{display:flex;gap:7px;margin-top:8px}
.adm-row button{flex:1;margin-top:0}
</style>
</head>
<body class="theme-clear-day">
<canvas id="wx-canvas" aria-hidden="true"></canvas>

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

  <div class="card wx-collider">
    <div class="card-head">
      <span>⏱ پیش‌بینی ساعتی</span>
      <span id="upd-time">آپدیت ۱۰ دقیقه‌ای</span>
    </div>
    <div class="hourly-row" id="hourly-row"></div>
  </div>

  <div class="card wx-collider">
    <div class="card-head">
      <span>📅 روزهای آینده</span>
      <span>احتمال بارش</span>
    </div>
    <div class="daily-list" id="daily-list"></div>
  </div>

  <div class="metrics">
    <div class="m-box wx-collider"><div class="m-lbl">🌫 آلودگی (AQI)</div><div class="m-val" id="m-aqi">--</div><div class="m-sub" id="m-aqi-sub">...</div></div>
    <div class="m-box wx-collider"><div class="m-lbl">🌡 دمای حسی</div><div class="m-val" id="m-feels">--°</div><div class="m-sub">حس واقعی دما</div></div>
    <div class="m-box wx-collider"><div class="m-lbl">💧 رطوبت</div><div class="m-val" id="m-hum">--٪</div><div class="m-sub">رطوبت نسبی</div></div>
    <div class="m-box wx-collider"><div class="m-lbl">💨 باد</div><div class="m-val"><span id="m-wind">--</span> <span class="wind-arrow" id="m-warrow">↑</span></div><div class="m-sub" id="m-wdir">کیلومتر/ساعت</div></div>
  </div>

  <div class="sun-strip wx-collider">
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

      <div class="adm-sec-title">⚙️ کیفیت گرافیک و انیمیشن (هوشمند)</div>
      <div class="q-grid" id="quality-grid"></div>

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
const IS_BALE_HOST = ${JSON.stringify(Boolean(isBaleClient))};

const HEADER_COLORS = {
  "theme-clear-day": "#0d469e",
  "theme-clear-night": "#040814",
  "theme-partly-day": "#1e5394",
  "theme-partly-night": "#091122",
  "theme-cloudy": "#273547",
  "theme-drizzle": "#172a3d",
  "theme-rain": "#0d1724",
  "theme-storm": "#060a12",
  "theme-snow": "#2a425c",
  "theme-fog": "#37434f",
  "theme-dust": "#543c22",
  "mode-dark": "#05070b",
  "mode-light": "#e8eef5",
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

const QUALITY_OPTIONS = [
  { key: "auto", label: "🤖 هوشمند" },
  { key: "high", label: "✨ بالا" },
  { key: "medium", label: "⚖️ متعادل" },
  { key: "low", label: "⚡ سبک" },
];

let appData = INITIAL_DATA;
let selectedCityId = localStorage.getItem("tf_city") || "shiraz";
let compareCityId = localStorage.getItem("tf_cmp_city") || "marvdasht";
let displayMode = localStorage.getItem("tf_mode") || "sky";
let lastThemeCls = "theme-clear-day";
let previewScene = null;
let adminToken = sessionStorage.getItem("tf_adm_tok") || "";
let lastAdminStatus = null;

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
    : (HEADER_COLORS[themeCls] || "#0d469e");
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

/* =====================================================================
   موتور گرافیکی جدید Canvas 2D با فیزیک واقعی + تشخیص خودکار توان گوشی
   ===================================================================== */
const WeatherEngine = (() => {
  const canvas = document.getElementById("wx-canvas");
  const ctx = canvas.getContext("2d", { alpha: true });

  const TIER_CFG = {
    2: { name: "بالا", key: "high", dprMax: 1.5, density: 1.0, fpsCap: 60, splashes: true },
    1: { name: "متعادل", key: "medium", dprMax: 1.05, density: 0.62, fpsCap: 60, splashes: true },
    0: { name: "سبک", key: "low", dprMax: 0.8, density: 0.30, fpsCap: 30, splashes: false },
  };

  let qualityPref = localStorage.getItem("tf_gfx") || "auto";
  let tier = detectInitialTier();
  let scene = "clear-day";
  let W = window.innerWidth;
  let H = window.innerHeight;
  let dpr = 1;
  let rafId = 0;
  let lastTs = 0;
  let timeSec = 0;
  let running = false;

  /* مانیتور زنده FPS برای کاهش هوشمند گرافیک در گوشی‌های ضعیف‌تر */
  let fpsCurrent = 60;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let slowWindows = 0;
  let fastWindows = 0;

  /* مستطیل‌های واقعی کارت‌ها برای برخورد دقیق باران و پاشش قطره */
  let colliders = [];

  /* بافت‌های از پیش ساخته‌شده برای حداکثر نرمی و 60fps روی میان‌رده‌ها */
  const sprites = {};

  function makeSprite(size, drawFn) {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    drawFn(c.getContext("2d"), size);
    return c;
  }

  function buildSprites() {
    sprites.puffLight = makeSprite(160, (g, s) => {
      const r = s / 2;
      const gr = g.createRadialGradient(r, r, r * 0.04, r, r, r);
      gr.addColorStop(0, "rgba(255,255,255,0.48)");
      gr.addColorStop(0.32, "rgba(241,245,249,0.28)");
      gr.addColorStop(0.65, "rgba(226,232,240,0.09)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    });

    sprites.puffDark = makeSprite(160, (g, s) => {
      const r = s / 2;
      const gr = g.createRadialGradient(r, r * 0.9, r * 0.05, r, r, r);
      gr.addColorStop(0, "rgba(30,41,59,0.52)");
      gr.addColorStop(0.4, "rgba(51,65,85,0.28)");
      gr.addColorStop(0.75, "rgba(71,85,105,0.08)");
      gr.addColorStop(1, "rgba(15,23,42,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    });

    sprites.puffNight = makeSprite(160, (g, s) => {
      const r = s / 2;
      const gr = g.createRadialGradient(r, r, r * 0.04, r, r, r);
      gr.addColorStop(0, "rgba(148,184,235,0.28)");
      gr.addColorStop(0.45, "rgba(100,140,200,0.12)");
      gr.addColorStop(1, "rgba(30,58,138,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    });

    sprites.puffFog = makeSprite(192, (g, s) => {
      const r = s / 2;
      const gr = g.createRadialGradient(r, r, r * 0.02, r, r, r);
      gr.addColorStop(0, "rgba(241,245,249,0.34)");
      gr.addColorStop(0.38, "rgba(226,232,240,0.18)");
      gr.addColorStop(0.72, "rgba(203,213,225,0.06)");
      gr.addColorStop(1, "rgba(203,213,225,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    });

    sprites.puffDust = makeSprite(160, (g, s) => {
      const r = s / 2;
      const gr = g.createRadialGradient(r, r, r * 0.04, r, r, r);
      gr.addColorStop(0, "rgba(232,188,125,0.34)");
      gr.addColorStop(0.42, "rgba(210,158,92,0.16)");
      gr.addColorStop(0.75, "rgba(180,130,70,0.05)");
      gr.addColorStop(1, "rgba(180,130,70,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    });

    sprites.snow = makeSprite(36, (g, s) => {
      const r = s / 2;
      const gr = g.createRadialGradient(r, r, 0, r, r, r);
      gr.addColorStop(0, "rgba(255,255,255,0.98)");
      gr.addColorStop(0.35, "rgba(240,249,255,0.72)");
      gr.addColorStop(0.7, "rgba(224,242,254,0.18)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    });

    sprites.star = makeSprite(28, (g, s) => {
      const r = s / 2;
      const gr = g.createRadialGradient(r, r, 0, r, r, r);
      gr.addColorStop(0, "rgba(255,255,255,1)");
      gr.addColorStop(0.28, "rgba(254,249,195,0.65)");
      gr.addColorStop(0.65, "rgba(191,219,254,0.14)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    });

    sprites.mote = makeSprite(44, (g, s) => {
      const r = s / 2;
      const gr = g.createRadialGradient(r, r, 0, r, r, r);
      gr.addColorStop(0, "rgba(255,251,220,0.55)");
      gr.addColorStop(0.5, "rgba(254,240,138,0.18)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    });
  }

  function detectInitialTier() {
    if (qualityPref === "high") return 2;
    if (qualityPref === "medium") return 1;
    if (qualityPref === "low") return 0;
    try {
      if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
    } catch {}
    const cores = navigator.hardwareConcurrency || 4;
    const mem = navigator.deviceMemory || 4;
    if (cores <= 2 || mem <= 2) return 0;
    if (IS_BALE_HOST || cores <= 4 || mem <= 4) return 1;
    return 2;
  }

  function applyTierClasses() {
    document.body.classList.toggle("gfx-high", tier === 2);
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, TIER_CFG[tier].dprMax);
    canvas.width = Math.max(1, Math.floor(W * dpr));
    canvas.height = Math.max(1, Math.floor(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    updateColliders();
  }

  function updateColliders() {
    const els = document.querySelectorAll(".wx-collider");
    const list = [];
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (r.width > 20 && r.bottom > 0 && r.top < H) {
        list.push({ left: r.left + 14, right: r.right - 14, top: r.top });
      }
    }
    colliders = list;
  }

  /* وضعیت‌های اشیاء هر صحنه */
  let clouds = [];
  let fogLayers = [];
  let stars = [];
  let shootStar = null;
  let motes = [];
  let drops = [];
  let splashes = [];
  let flakes = [];
  let dustGrains = [];
  let bolt = null;
  let nextBoltAt = 2.5;

  function rand(a, b) { return a + Math.random() * (b - a); }

  function createCloudObj(randomX, mode) {
    const depth = rand(0.45, 1.0);
    const scale = (mode === "cloudy" || mode === "storm" ? rand(1.15, 1.8) : rand(0.8, 1.45)) * depth;
    const w = 175 * scale;
    const lobes = [];
    const lobeCount = 5;
    for (let i = 0; i < lobeCount; i++) {
      const frac = i / (lobeCount - 1);
      const arch = Math.sin(frac * Math.PI);
      lobes.push({
        ox: (frac - 0.5) * w * 0.72 + rand(-10, 10),
        oy: -arch * 24 * scale + rand(-5, 6),
        r: (42 + arch * 36 + rand(-6, 8)) * scale,
      });
    }
    return {
      x: randomX ? rand(-w * 0.4, W + w * 0.4) : -w * 0.9,
      y: rand(H * 0.04, mode === "cloudy" ? H * 0.44 : H * 0.34),
      w,
      vx: rand(6, 16) * depth * (mode === "storm" ? 1.6 : 1),
      alpha: (mode === "partly-night" ? rand(0.45, 0.72) : rand(0.55, 0.92)) * (0.65 + depth * 0.35),
      dark: mode === "rain" || mode === "storm",
      night: mode === "partly-night",
      lobes,
    };
  }

  function createDrop(randomY, mode) {
    const depth = rand(0.35, 1.0);
    const isDrizzle = mode === "drizzle";
    const isStorm = mode === "storm";
    const speed = isDrizzle
      ? rand(270, 420) * (0.6 + depth * 0.5)
      : isStorm
        ? rand(760, 1080) * (0.65 + depth * 0.5)
        : rand(560, 820) * (0.6 + depth * 0.5);
    const windRatio = isStorm ? -0.24 : isDrizzle ? -0.09 : -0.14;
    return {
      x: rand(-W * 0.1, W * 1.2),
      y: randomY ? rand(-H * 0.2, H) : rand(-H * 0.35, -20),
      vy: speed,
      vx: speed * windRatio,
      len: isDrizzle ? rand(12, 22) * depth : rand(18, 38) * depth,
      w: isDrizzle ? 0.9 + depth * 0.5 : 1.0 + depth * 0.9,
      alpha: isDrizzle ? rand(0.16, 0.42) * depth : rand(0.24, 0.68) * depth,
      canCollide: depth > 0.64 && Math.random() < (isStorm ? 0.52 : isDrizzle ? 0.35 : 0.44),
    };
  }

  function spawnSplash(x, y, heavy) {
    if (!TIER_CFG[tier].splashes || splashes.length > (tier === 2 ? 48 : 24)) return;
    const count = heavy ? 3 : 2;
    splashes.push({
      type: "ring",
      x,
      y,
      r: 2,
      maxR: heavy ? rand(12, 18) : rand(8, 13),
      life: 0,
      maxLife: rand(0.22, 0.34),
    });
    for (let i = 0; i < count; i++) {
      splashes.push({
        type: "dot",
        x: x + rand(-2, 2),
        y: y - 1,
        vx: rand(-55, 55) * (heavy ? 1.25 : 0.9),
        vy: rand(-95, -42) * (heavy ? 1.15 : 0.85),
        r: rand(1.1, 2.0),
        life: 0,
        maxLife: rand(0.26, 0.42),
      });
    }
  }

  function createBolt() {
    const startX = rand(W * 0.16, W * 0.84);
    const segs = [];
    let cx = startX;
    let cy = -10;
    const steps = 10;
    const targetH = rand(H * 0.34, H * 0.58);
    for (let i = 0; i < steps; i++) {
      const nx = cx + rand(-34, 34);
      const ny = cy + targetH / steps;
      segs.push([cx, cy, nx, ny, 2.2 - (i / steps) * 1.1]);
      if (i > 1 && i < steps - 2 && Math.random() < 0.45) {
        let bx = nx, by = ny;
        const dir = Math.random() < 0.5 ? -1 : 1;
        for (let b = 0; b < 3; b++) {
          const bnx = bx + dir * rand(12, 28);
          const bny = by + rand(16, 30);
          segs.push([bx, by, bnx, bny, 0.95 - b * 0.2]);
          bx = bnx;
          by = bny;
        }
      }
      cx = nx;
      cy = ny;
    }
    return { segs, age: 0, dur: 0.42, glowX: startX };
  }

  function initScene(newScene) {
    scene = newScene;
    const d = TIER_CFG[tier].density;

    clouds = [];
    fogLayers = [];
    stars = [];
    shootStar = null;
    motes = [];
    drops = [];
    splashes = [];
    flakes = [];
    dustGrains = [];
    bolt = null;
    nextBoltAt = rand(1.8, 4.5);

    if (scene === "clear-day") {
      const mc = Math.max(8, Math.round(22 * d));
      for (let i = 0; i < mc; i++) {
        motes.push({
          x: rand(0, W),
          y: rand(0, H * 0.72),
          r: rand(8, 22),
          vx: rand(-5, 6),
          vy: rand(-6, 4),
          phase: rand(0, Math.PI * 2),
          spd: rand(0.6, 1.5),
          alpha: rand(0.18, 0.52),
        });
      }
    } else if (scene === "clear-night" || scene === "partly-night") {
      const sc = Math.max(18, Math.round((scene === "clear-night" ? 72 : 42) * d));
      for (let i = 0; i < sc; i++) {
        stars.push({
          x: rand(0, W),
          y: rand(0, H * 0.62),
          r: Math.random() < 0.18 ? rand(8, 13) : rand(4, 7.5),
          phase: rand(0, Math.PI * 2),
          spd: rand(0.8, 2.4),
          base: rand(0.28, 0.88),
        });
      }
      if (scene === "partly-night") {
        const cc = Math.max(3, Math.round(6 * d));
        for (let i = 0; i < cc; i++) clouds.push(createCloudObj(true, "partly-night"));
      }
    } else if (scene === "partly-day" || scene === "cloudy") {
      const cc = Math.max(3, Math.round((scene === "cloudy" ? 9 : 6) * d));
      for (let i = 0; i < cc; i++) clouds.push(createCloudObj(true, scene));
    } else if (scene === "drizzle" || scene === "rain" || scene === "storm") {
      const cc = Math.max(3, Math.round((scene === "storm" ? 7 : 5) * d));
      for (let i = 0; i < cc; i++) clouds.push(createCloudObj(true, scene));
      const rc = Math.max(18, Math.round((scene === "drizzle" ? 42 : scene === "storm" ? 115 : 82) * d));
      for (let i = 0; i < rc; i++) drops.push(createDrop(true, scene));
    } else if (scene === "snow") {
      const cc = Math.max(2, Math.round(4 * d));
      for (let i = 0; i < cc; i++) clouds.push(createCloudObj(true, "cloudy"));
      const fc = Math.max(18, Math.round(65 * d));
      for (let i = 0; i < fc; i++) {
        const depth = rand(0.35, 1.0);
        flakes.push({
          x: rand(0, W),
          y: rand(0, H),
          r: (4.5 + depth * 9.5),
          vy: (24 + depth * 44),
          swayAmp: rand(12, 34) * depth,
          swaySpd: rand(0.6, 1.6),
          phase: rand(0, Math.PI * 2),
          alpha: 0.35 + depth * 0.58,
        });
      }
    } else if (scene === "fog") {
      const fgCount = Math.max(8, Math.round(18 * d));
      for (let i = 0; i < fgCount; i++) {
        const layer = i % 3;
        const size = rand(210, 360) * (0.85 + layer * 0.22);
        fogLayers.push({
          x: rand(-size * 0.5, W + size * 0.5),
          y: rand(H * 0.05, H * 0.96),
          w: size * rand(1.3, 1.9),
          h: size * rand(0.62, 0.92),
          vx: (layer === 1 ? -1 : 1) * rand(7, 17),
          alpha: rand(0.24, 0.48),
          phase: rand(0, Math.PI * 2),
        });
      }
    } else if (scene === "dust") {
      const fgCount = Math.max(6, Math.round(13 * d));
      for (let i = 0; i < fgCount; i++) {
        const size = rand(200, 340);
        fogLayers.push({
          x: rand(-size * 0.5, W + size * 0.5),
          y: rand(H * 0.1, H * 0.95),
          w: size * 1.6,
          h: size * 0.72,
          vx: rand(24, 48),
          alpha: rand(0.22, 0.44),
          phase: rand(0, Math.PI * 2),
        });
      }
      const gc = Math.max(16, Math.round(52 * d));
      for (let i = 0; i < gc; i++) {
        dustGrains.push({
          x: rand(0, W),
          y: rand(0, H),
          vx: rand(85, 190),
          vy: rand(10, 38),
          r: rand(1.1, 2.5),
          alpha: rand(0.22, 0.62),
        });
      }
    }
  }

  function drawSunAtmosphere(partial) {
    const sx = W * 0.88;
    const sy = H * 0.04;
    const pulse = 1 + Math.sin(timeSec * 0.7) * 0.06;

    /* هاله گرم آفتاب */
    const maxR = (partial ? 230 : 300) * pulse;
    const g = ctx.createRadialGradient(sx, sy, 8, sx, sy, maxR);
    g.addColorStop(0, partial ? "rgba(255,248,214,0.48)" : "rgba(255,250,224,0.68)");
    g.addColorStop(0.28, partial ? "rgba(253,198,116,0.20)" : "rgba(253,198,116,0.32)");
    g.addColorStop(0.65, "rgba(255,255,255,0.06)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, Math.min(H, maxR + 80));

    /* پرتوهای نور نرم */
    if (!partial && tier >= 1) {
      ctx.save();
      ctx.translate(sx, sy);
      const rayCount = tier === 2 ? 4 : 2;
      for (let i = 0; i < rayCount; i++) {
        const ang = 1.95 + i * 0.28 + Math.sin(timeSec * 0.35 + i) * 0.06;
        ctx.save();
        ctx.rotate(ang);
        const rg = ctx.createLinearGradient(0, 0, 0, H * 0.68);
        rg.addColorStop(0, "rgba(255,252,225,0.16)");
        rg.addColorStop(0.6, "rgba(255,252,225,0.04)");
        rg.addColorStop(1, "rgba(255,252,225,0)");
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, 0);
        ctx.lineTo(54 + i * 10, H * 0.68);
        ctx.lineTo(-(54 + i * 10), H * 0.68);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  function drawClouds(dt) {
    const isLightUi = displayMode === "light";
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.x += c.vx * dt;
      if (c.x - c.w > W + 40) {
        c.x = -c.w * 0.85;
        c.y = rand(H * 0.04, scene === "cloudy" ? H * 0.42 : H * 0.32);
      }
      const sp = c.night ? sprites.puffNight : (c.dark || isLightUi ? sprites.puffDark : sprites.puffLight);
      ctx.globalAlpha = isLightUi ? c.alpha * 0.38 : c.alpha;
      for (let j = 0; j < c.lobes.length; j++) {
        const lb = c.lobes[j];
        const sz = lb.r * 2;
        ctx.drawImage(sp, c.x + lb.ox - lb.r, c.y + lb.oy - lb.r, sz, sz);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawStarsAndNight(dt) {
    /* هاله نرم ماه در گوشه بالا */
    const mg = ctx.createRadialGradient(W * 0.82, H * 0.08, 4, W * 0.82, H * 0.08, 190);
    mg.addColorStop(0, "rgba(226,238,255,0.16)");
    mg.addColorStop(0.5, "rgba(147,197,253,0.05)");
    mg.addColorStop(1, "rgba(15,23,42,0)");
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, W, 260);

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const tw = 0.45 + 0.55 * Math.sin(timeSec * s.spd + s.phase);
      ctx.globalAlpha = s.base * tw;
      const sz = s.r * 2;
      ctx.drawImage(sprites.star, s.x - s.r, s.y - s.r, sz, sz);
    }
    ctx.globalAlpha = 1;

    /* شهاب‌سنگ ظریف در شب صاف */
    if (scene === "clear-night" && tier >= 1) {
      if (!shootStar && Math.random() < dt * 0.16) {
        shootStar = {
          x: rand(W * 0.45, W * 0.95),
          y: rand(H * 0.04, H * 0.22),
          vx: -rand(340, 480),
          vy: rand(150, 230),
          life: 0,
          maxLife: rand(0.55, 0.85),
        };
      }
      if (shootStar) {
        shootStar.x += shootStar.vx * dt;
        shootStar.y += shootStar.vy * dt;
        shootStar.life += dt;
        const p = shootStar.life / shootStar.maxLife;
        if (p >= 1) {
          shootStar = null;
        } else {
          const alpha = Math.sin(p * Math.PI) * 0.92;
          const tailX = shootStar.x - shootStar.vx * 0.14;
          const tailY = shootStar.y - shootStar.vy * 0.14;
          const sg = ctx.createLinearGradient(shootStar.x, shootStar.y, tailX, tailY);
          sg.addColorStop(0, "rgba(255,255,255," + alpha.toFixed(2) + ")");
          sg.addColorStop(1, "rgba(186,230,253,0)");
          ctx.strokeStyle = sg;
          ctx.lineWidth = 1.6;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(shootStar.x, shootStar.y);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();
        }
      }
    }
  }

  function drawRainAndSplashes(dt) {
    const isLightUi = displayMode === "light";
    const isStorm = scene === "storm";
    ctx.lineCap = "round";

    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      const prevY = d.y;
      d.x += d.vx * dt;
      d.y += d.vy * dt;

      /* بررسی برخورد فیزیکی قطره با لبه‌ی بالایی کارت‌ها */
      let hit = false;
      if (d.canCollide && TIER_CFG[tier].splashes && colliders.length) {
        for (let c = 0; c < colliders.length; c++) {
          const box = colliders[c];
          if (prevY <= box.top && d.y >= box.top && d.x >= box.left && d.x <= box.right) {
            spawnSplash(d.x, box.top, isStorm);
            hit = true;
            break;
          }
        }
      }

      if (hit || d.y > H + 30 || d.x < -60) {
        const nd = createDrop(false, scene);
        drops[i] = nd;
        continue;
      }

      const tx = d.x - (d.vx / d.vy) * d.len;
      const ty = d.y - d.len;
      const grad = ctx.createLinearGradient(tx, ty, d.x, d.y);
      if (isLightUi) {
        grad.addColorStop(0, "rgba(30,64,120,0)");
        grad.addColorStop(1, "rgba(30,64,120," + (d.alpha * 0.65).toFixed(2) + ")");
      } else {
        grad.addColorStop(0, "rgba(186,230,253,0)");
        grad.addColorStop(1, "rgba(224,242,254," + d.alpha.toFixed(2) + ")");
      }
      ctx.strokeStyle = grad;
      ctx.lineWidth = d.w;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();
    }

    /* رسم پاشش قطره‌ها روی لبه‌ی کارت‌ها */
    for (let i = splashes.length - 1; i >= 0; i--) {
      const sp = splashes[i];
      sp.life += dt;
      const p = sp.life / sp.maxLife;
      if (p >= 1) {
        splashes.splice(i, 1);
        continue;
      }
      const alpha = (1 - p) * (isLightUi ? 0.55 : 0.85);
      if (sp.type === "ring") {
        const rx = sp.r + (sp.maxR - sp.r) * (1 - Math.pow(1 - p, 2));
        ctx.fillStyle = isLightUi
          ? "rgba(2,132,199," + (alpha * 0.45).toFixed(2) + ")"
          : "rgba(224,242,254," + (alpha * 0.65).toFixed(2) + ")";
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, rx, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        sp.vy += 420 * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        ctx.fillStyle = isLightUi
          ? "rgba(2,132,199," + alpha.toFixed(2) + ")"
          : "rgba(240,249,255," + alpha.toFixed(2) + ")";
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.r * (1 - p * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawStormLightning(dt) {
    nextBoltAt -= dt;
    if (!bolt && nextBoltAt <= 0) {
      bolt = createBolt();
      nextBoltAt = rand(4.5, 9.5);
    }
    if (!bolt) return;
    bolt.age += dt;
    if (bolt.age >= bolt.dur) {
      bolt = null;
      return;
    }
    const p = bolt.age / bolt.dur;
    /* چشمک دوتایی واقعی صاعقه */
    const flick = p < 0.16 ? 1 : p < 0.28 ? 0.15 : p < 0.44 ? 0.82 : Math.max(0, 1 - (p - 0.44) / 0.56);

    /* روشن شدن نرم ابرها */
    const lg = ctx.createRadialGradient(bolt.glowX, H * 0.12, 10, bolt.glowX, H * 0.18, Math.max(W, H) * 0.72);
    lg.addColorStop(0, "rgba(224,242,254," + (0.36 * flick).toFixed(2) + ")");
    lg.addColorStop(0.45, "rgba(147,197,253," + (0.14 * flick).toFixed(2) + ")");
    lg.addColorStop(1, "rgba(15,23,42,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, W, H);

    /* شاخه‌های صاعقه */
    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(186,230,253," + (0.45 * flick).toFixed(2) + ")";
    for (let i = 0; i < bolt.segs.length; i++) {
      const s = bolt.segs[i];
      ctx.lineWidth = s[4] * 3.4;
      ctx.beginPath();
      ctx.moveTo(s[0], s[1]);
      ctx.lineTo(s[2], s[3]);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255,255,255," + (0.95 * flick).toFixed(2) + ")";
    for (let i = 0; i < bolt.segs.length; i++) {
      const s = bolt.segs[i];
      ctx.lineWidth = s[4];
      ctx.beginPath();
      ctx.moveTo(s[0], s[1]);
      ctx.lineTo(s[2], s[3]);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSnow(dt) {
    const isLightUi = displayMode === "light";
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.vy * dt;
      const sx = f.x + Math.sin(timeSec * f.swaySpd + f.phase) * f.swayAmp;
      if (f.y > H + 20) {
        f.y = -18;
        f.x = rand(0, W);
      }
      ctx.globalAlpha = isLightUi ? f.alpha * 0.5 : f.alpha;
      ctx.drawImage(sprites.snow, sx - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }
    ctx.globalAlpha = 1;
  }

  function drawFog(dt, isDust) {
    const sp = isDust ? sprites.puffDust : sprites.puffFog;
    const isLightUi = displayMode === "light";

    /* لایه زمینه مه در پایین و بالای صفحه */
    const vg = ctx.createLinearGradient(0, 0, 0, H);
    if (isDust) {
      vg.addColorStop(0, "rgba(217,168,108,0.10)");
      vg.addColorStop(0.6, "rgba(205,152,88,0.16)");
      vg.addColorStop(1, "rgba(184,128,64,0.34)");
    } else if (isLightUi) {
      vg.addColorStop(0, "rgba(148,163,184,0.10)");
      vg.addColorStop(1, "rgba(148,163,184,0.28)");
    } else {
      vg.addColorStop(0, "rgba(226,232,240,0.08)");
      vg.addColorStop(0.55, "rgba(226,232,240,0.15)");
      vg.addColorStop(1, "rgba(241,245,249,0.34)");
    }
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    /* توده‌های نرم و هم‌پوشان مه متحرک */
    for (let i = 0; i < fogLayers.length; i++) {
      const fg = fogLayers[i];
      fg.x += fg.vx * dt;
      if (fg.vx > 0 && fg.x - fg.w * 0.5 > W + 40) fg.x = -fg.w * 0.5;
      if (fg.vx < 0 && fg.x + fg.w * 0.5 < -40) fg.x = W + fg.w * 0.5;
      const breathe = 0.82 + 0.18 * Math.sin(timeSec * 0.55 + fg.phase);
      ctx.globalAlpha = fg.alpha * breathe * (isLightUi ? 0.55 : 1);
      ctx.drawImage(sp, fg.x - fg.w * 0.5, fg.y - fg.h * 0.5, fg.w, fg.h);
    }
    ctx.globalAlpha = 1;

    if (isDust) {
      for (let i = 0; i < dustGrains.length; i++) {
        const dg = dustGrains[i];
        const gust = 1 + 0.35 * Math.sin(timeSec * 1.1 + i);
        dg.x += dg.vx * gust * dt;
        dg.y += dg.vy * dt;
        if (dg.x > W + 15 || dg.y > H + 15) {
          dg.x = rand(-40, W * 0.25);
          dg.y = rand(-20, H * 0.9);
        }
        ctx.fillStyle = "rgba(254,240,199," + dg.alpha.toFixed(2) + ")";
        ctx.beginPath();
        ctx.arc(dg.x, dg.y, dg.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function stepAdaptiveQuality(rawDt) {
    if (qualityPref !== "auto") return;
    fpsAccum += rawDt;
    fpsFrames += 1;
    if (fpsAccum >= 1.5) {
      fpsCurrent = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;

      if (fpsCurrent < 32 && tier > 0) {
        downgradeTier();
      } else if (fpsCurrent < 44 && tier > 0) {
        slowWindows += 1;
        fastWindows = 0;
        if (slowWindows >= 2) {
          slowWindows = 0;
          downgradeTier();
        }
      } else if (fpsCurrent >= 56 && tier < 2 && !IS_BALE_HOST) {
        slowWindows = 0;
        fastWindows += 1;
        if (fastWindows >= 6) {
          fastWindows = 0;
          tier = Math.min(2, tier + 1);
          applyTierClasses();
          resize();
          initScene(scene);
        }
      } else {
        slowWindows = 0;
      }
    }
  }

  function downgradeTier() {
    if (tier <= 0) return;
    tier -= 1;
    applyTierClasses();
    resize();
    initScene(scene);
  }

  function loop(ts) {
    if (!running) return;
    rafId = requestAnimationFrame(loop);

    if (!lastTs) { lastTs = ts; return; }
    const rawDt = (ts - lastTs) / 1000;
    const minFrame = 1 / TIER_CFG[tier].fpsCap;
    if (rawDt < minFrame * 0.85) return;

    lastTs = ts;
    const dt = Math.min(rawDt, 0.05);
    timeSec += dt;

    if (rawDt > 0 && rawDt < 0.25) stepAdaptiveQuality(rawDt);

    ctx.clearRect(0, 0, W, H);

    if (scene === "clear-day") {
      drawSunAtmosphere(false);
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.x < -30) m.x = W + 25;
        if (m.x > W + 30) m.x = -25;
        if (m.y < -30) m.y = H * 0.7;
        if (m.y > H * 0.75) m.y = -20;
        ctx.globalAlpha = m.alpha * (0.55 + 0.45 * Math.sin(timeSec * m.spd + m.phase));
        ctx.drawImage(sprites.mote, m.x - m.r, m.y - m.r, m.r * 2, m.r * 2);
      }
      ctx.globalAlpha = 1;
    } else if (scene === "clear-night") {
      drawStarsAndNight(dt);
    } else if (scene === "partly-day") {
      drawSunAtmosphere(true);
      drawClouds(dt);
    } else if (scene === "partly-night") {
      drawStarsAndNight(dt);
      drawClouds(dt);
    } else if (scene === "cloudy") {
      drawClouds(dt);
    } else if (scene === "drizzle" || scene === "rain") {
      drawClouds(dt);
      drawRainAndSplashes(dt);
    } else if (scene === "storm") {
      drawClouds(dt);
      drawStormLightning(dt);
      drawRainAndSplashes(dt);
    } else if (scene === "snow") {
      drawClouds(dt);
      drawSnow(dt);
    } else if (scene === "fog") {
      drawFog(dt, false);
    } else if (scene === "dust") {
      drawFog(dt, true);
    }
  }

  function start() {
    if (running) return;
    running = true;
    lastTs = 0;
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  buildSprites();
  applyTierClasses();
  resize();

  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resize(); initScene(scene); }, 120);
  });
  window.addEventListener("scroll", updateColliders, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else { updateColliders(); start(); }
  });

  start();

  return {
    setScene(newScene) {
      if (scene === newScene && (clouds.length || drops.length || stars.length || fogLayers.length || flakes.length || motes.length)) {
        updateColliders();
        return;
      }
      initScene(newScene);
      setTimeout(updateColliders, 60);
    },
    setQuality(pref) {
      qualityPref = pref;
      try { localStorage.setItem("tf_gfx", pref); } catch {}
      tier = detectInitialTier();
      slowWindows = 0;
      fastWindows = 0;
      applyTierClasses();
      resize();
      initScene(scene);
    },
    refreshColliders: updateColliders,
    getInfo() {
      return {
        pref: qualityPref,
        tierName: TIER_CFG[tier].name,
        fps: fpsCurrent,
      };
    },
  };
})();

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

function getClothingTip(c, sceneKey) {
  if (sceneKey === "rain" || sceneKey === "storm" || sceneKey === "drizzle") return "☔ بارانی و چتر همراه داشته باشید";
  if (sceneKey === "snow" || c.feels <= 4) return "🧥 کاپشن و لباس گرم بپوشید";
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
  const isHighGfx = document.body.classList.contains("gfx-high");
  document.body.className = lastThemeCls +
    (displayMode === "dark" ? " mode-dark" : displayMode === "light" ? " mode-light" : "") +
    (sceneKey === "snow" ? " wx-snowcap" : "") +
    (isHighGfx ? " gfx-high" : "");
  syncTopColor(lastThemeCls);
  WeatherEngine.setScene(sceneKey);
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
  setTimeout(WeatherEngine.refreshColliders, 50);
}

document.getElementById("cmp-btn").addEventListener("click", () => {
  const open = document.getElementById("cmp-card").classList.toggle("open");
  document.getElementById("cmp-btn").classList.toggle("active", open);
  if (open) renderCompare();
  else setTimeout(WeatherEngine.refreshColliders, 50);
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
  setTimeout(WeatherEngine.refreshColliders, 60);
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

function buildQualityButtons() {
  const grid = document.getElementById("quality-grid");
  const info = WeatherEngine.getInfo();
  grid.innerHTML = "";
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
  const el = document.getElementById("admin-stats");
  el.innerHTML =
    '<div class="adm-tile">🕒 آخرین آپدیت<br><b>' + (st.updatedAt || "-") + ' (' + (st.cacheSource || "-") + ')</b></div>' +
    '<div class="adm-tile">🎞 گرافیک زنده<br><b>' + g.tierName + ' • ' + g.fps + ' FPS</b></div>' +
    '<div class="adm-tile">📊 درخواست نود<br><b>' + (st.requests || 0) + '</b></div>' +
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
    if (!res.ok || !json.ok) {
      admLoginErr.textContent = json.error || "رمز اشتباه است.";
      return;
    }
    adminToken = json.token;
    sessionStorage.setItem("tf_adm_tok", adminToken);
    admLoginView.style.display = "none";
    admPanelView.style.display = "block";
    renderAdminStats(json.status);
    buildQualityButtons();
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
