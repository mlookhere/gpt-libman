import { getStripeApiKey } from "../lib/env.js";

const FX_QUOTES_API_VERSION = "2025-07-30.preview";
const CACHE_TTL_MS = 5 * 60 * 1000;
const quoteCache = new Map();

const EURO_REGIONS = new Set([
  "AT", "BE", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV",
  "LT", "LU", "MT", "NL", "PT", "SK", "SI", "ES"
]);

const REGION_CURRENCY = Object.freeze({
  AE: "aed", AU: "aud", BD: "bdt", BR: "brl", CA: "cad", CH: "chf", CN: "cny",
  CO: "cop", CZ: "czk", DK: "dkk", GB: "gbp", HK: "hkd", HU: "huf", ID: "idr",
  IL: "ils", IN: "inr", IS: "isk", JP: "jpy", KE: "kes", KR: "krw", KZ: "kzt",
  LK: "lkr", MA: "mad", MX: "mxn", MY: "myr", NG: "usd", NO: "nok", NZ: "nzd",
  PE: "pen", PH: "php", PK: "pkr", PL: "pln", QA: "qar", RO: "ron", RS: "rsd",
  SA: "sar", SE: "sek", SG: "sgd", TH: "thb", TR: "try", TW: "twd", TZ: "tzs",
  UA: "uah", US: "usd", VN: "vnd", ZA: "zar"
});

function json(status, body) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "public, max-age=300" }
  });
}

function resolveCurrency(locale) {
  try {
    const parsed = new Intl.Locale(locale || "en-US").maximize();
    const region = parsed.region || "US";
    if (EURO_REGIONS.has(region)) return "eur";
    return REGION_CURRENCY[region] || "usd";
  } catch {
    return "usd";
  }
}

async function fetchUsdRate(currency) {
  if (currency === "usd") return 1;

  const cached = quoteCache.get(currency);
  if (cached && Date.now() - cached.createdAt < CACHE_TTL_MS) return cached.exchangeRate;

  const body = new URLSearchParams();
  body.set("to_currency", "usd");
  body.append("from_currencies[]", currency);
  body.set("lock_duration", "none");

  const response = await fetch("https://api.stripe.com/v1/fx_quotes", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getStripeApiKey()}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": FX_QUOTES_API_VERSION
    },
    body
  });

  if (!response.ok) throw new Error(`Stripe FX quote failed (${response.status}).`);
  const quote = await response.json();
  const exchangeRate = Number(quote?.rates?.[currency]?.exchange_rate);
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error("Stripe FX quote did not include a usable rate.");

  quoteCache.set(currency, { exchangeRate, createdAt: Date.now() });
  return exchangeRate;
}

export async function GET(request) {
  const locale = new URL(request.url).searchParams.get("locale") || "en-US";
  const currency = resolveCurrency(locale);

  try {
    return json(200, { currency, exchangeRate: await fetchUsdRate(currency) });
  } catch (error) {
    console.warn("[GPTLM Support] FX localization unavailable", {
      currency,
      message: error?.message
    });
    return json(200, { currency: "usd", exchangeRate: 1 });
  }
}
