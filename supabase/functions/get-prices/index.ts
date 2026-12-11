// Bulk Finder — get-prices Edge Function.
// POST { items: [{ key, design_id, bl_colour, qty, blind }], country: "US" }
// with the caller's JWT (supabase-js functions.invoke sends it
// automatically). Prices the remaining parts of a set through BrickOwl
// and returns USD totals the optimizer can rank on.
//
// Flow: resolve each item's BrickOwl colour from the BrickLink colour
// id (catalog/color_list, cached per cold start) -> catalog/id_lookup
// by design id gives the BOIDs, one per colour -> catalog/availability
// for the matching BOID (US stores, new condition, limit 100) gives
// the cheapest USD lot. Colour-doesn't-matter mode prices every BOID
// of the part and takes the cheapest. The app caches results on the
// device for 7 days, so a repeat ranking costs no BrickOwl calls.
//
// Fallback (v3.62): anything BrickOwl leaves unpriced — no key, a
// rejected key, or no listing — is priced through eBay's Browse API
// instead, when the eBay secrets are set (EBAY_APP_ID + EBAY_CERT_ID).
// eBay search is keyword-based, so the match is "the listing title
// names this part number" (see pricing.ts): active Buy It Now
// listings in USD, cheapest first. The colour is NOT verified on
// the eBay side, so an eBay price is exact in colour-doesn't-matter
// mode and an estimate in exact mode. The response names the
// provider ("brickowl" | "ebay" | "mixed" | "none") so the app can
// say where a price came from. When neither provider is configured
// the function answers 503 no_api_key and prices nothing.
//
// BrickOwl notes (verified live 2026-11-25, see the connector doc):
//   - GET endpoints take the key as a query parameter; POST endpoints
//     (catalog/cart_basic) read it from the form body and answer 403
//     Invalid key to the connector's query-param placement, so this
//     function uses the GET path only. cart_basic is a possible
//     future optimisation, not a fallback — it is untested.
//   - availability_basic and price_history return GBP. This function
//     only uses availability lots whose base_currency is USD, so no
//     exchange rate is ever guessed.
//   - Quotas: 600 requests/min, plus per-endpoint daily quotas
//     (id_lookup 10,000, availability 2,000, color_list 500).
//     The app only asks for uncached items, and this function caps
//     itself at 400 BrickOwl calls per invocation — items past the
//     cap come back unpriced and the app prices them next time.
//   - BrickOwl's Catalog API needs support approval on the key:
//     a key without it answers 403 to the catalog endpoints, which
//     this function treats as a dead key and falls back to eBay.
//
// eBay notes (Browse API docs, verified 2026-12-10):
//   - Application token via OAuth client credentials: POST
//     https://api.ebay.com/identity/v1/oauth2/token with Basic
//     base64("<App ID>:<Cert ID>"), body grant_type=client_credentials
//     & scope=https://api.ebay.com/oauth/api_scope. Token lasts
//     ~2 hours; this function caches it per cold start.
//     The App ID alone is NOT enough — the exchange needs the
//     Cert ID from the same free developer keyset.
//   - Search: GET https://api.ebay.com/buy/browse/v1/item_summary/search
//     ?q=LEGO+<design id>&limit=10&sort=price (cheapest first)
//     &filter=priceCurrency:USD,conditions:{NEW}, with the Bearer
//     token and X-EBAY-C-MARKETPLACE-ID: EBAY_US. Only listings
//     whose title names the part number count (see pricing.ts).
//   - Limits: 5,000 Browse API calls per app per day (eBay default);
//     this function caps itself at 200 eBay searches per invocation
//     (one per item, plus the token fetch), so one ranking can never
//     eat the day. Only active listings are searchable — there is
//     no sold-price history in the Browse API.
//
// Secrets (dashboard > Edge Functions > Secrets; the keys are
// Joseph's own — they never go in chat or in this code):
//   BRICKOWL_API_KEY — free key from brickowl.com (his account).
//   EBAY_APP_ID + EBAY_CERT_ID — free keyset from developer.ebay.com
//     (My Account > Application Keys > Production keyset).
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are auto-injected by the runtime.

import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  buildBlColourMap,
  cheapestAcrossBoids,
  cheapestEbayUsd,
  cheapestUsdLot,
  ebayBasicAuth,
  ebaySearchQuery,
  pickBoids,
} from "./pricing.ts";

const BO = "https://api.brickowl.com/v1";
const EBAY = "https://api.ebay.com";
// Version marker: the deployed function answers it in every success
// body, so a drift check is one invoke instead of a dashboard dig.
const FN_VERSION = "3.62";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Daily quotas are generous, but one ranking must never eat them:
// 400 BrickOwl calls per invocation, then the rest go unpriced.
const MAX_CALLS_PER_REQUEST = 400;
// 200 eBay searches per invocation (one per item), plus the token
// fetch — far under eBay's 5,000-calls-per-day default.
const MAX_EBAY_CALLS_PER_REQUEST = 200;
// Eight BrickOwl calls in flight at once stays far under the
// 600-requests-per-minute rate limit.
const CONCURRENCY = 8;
// eBay searches run four at a time; the search is one call per item.
const EBAY_CONCURRENCY = 4;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify({ ...(body as Record<string, unknown>), version: FN_VERSION }), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

interface PriceItem {
  key?: unknown;
  design_id?: unknown;
  bl_colour?: unknown;
  qty?: unknown;
  blind?: unknown;
}

let callsUsed = 0;
let colorMap: Record<string, string> | null = null;
let boidCache: Record<string, string[]> = {};
// Once BrickOwl answers 401/403 the key is dead for this request —
// every further item fails the same way, so stop calling and let
// the eBay pass have them instead of burning the call budget.
let boDead = false;

// eBay token, cached per cold start (tokens last ~2 hours; refresh
// a minute before expiry so a long ranking never uses a dead one).
let ebayToken: string | null = null;
let ebayTokenExpiresAt = 0;
let ebayCallsUsed = 0;
let ebayDead = false;

// One BrickOwl GET. Throws BrickOwlError on a non-200 answer, and
// RateLimited on a 429 (the caller stops and returns partial).
class BrickOwlError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
class RateLimited extends Error {}
// eBay's answer to a bad key or a spent quota: the caller stops the
// eBay pass and leaves the rest unpriced with the eBay reason.
class EbayError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
class EbayRateLimited extends Error {}
async function boGet(
  key: string,
  path: string,
  params: Record<string, string>,
): Promise<Record<string, unknown>> {
  if (callsUsed >= MAX_CALLS_PER_REQUEST) throw new RateLimited("call budget");
  callsUsed++;
  const q = new URLSearchParams({ ...params, key });
  const res = await fetch(BO + path + "?" + q.toString(), {
    headers: { Accept: "application/json", "User-Agent": "bulk-finder-get-prices/1.0" },
  });
  if (res.status === 429) throw new RateLimited("BrickOwl rate limit");
  if (res.status === 401 || res.status === 403) {
    boDead = true;
    throw new BrickOwlError(res.status, "BrickOwl answered " + res.status + " on " + path);
  }
  if (!res.ok) throw new BrickOwlError(res.status, "BrickOwl answered " + res.status + " on " + path);
  return (await res.json()) as Record<string, unknown>;
}

async function getColorMap(key: string): Promise<Record<string, string>> {
  if (colorMap) return colorMap;
  const data = await boGet(key, "/catalog/color_list", {});
  colorMap = buildBlColourMap(data as never);
  return colorMap;
}

async function getBoids(key: string, designId: string): Promise<string[]> {
  if (boidCache[designId]) return boidCache[designId];
  const data = await boGet(key, "/catalog/id_lookup", { id: designId, type: "Part", id_type: "design_id" });
  const list = Array.isArray(data.boids) ? (data.boids as unknown[]).map(String) : [];
  boidCache[designId] = list;
  return list;
}

// Cheapest USD unit price for one BOID, or null when no US store
// lists it new in dollars.
async function cheapestForBoid(key: string, boid: string): Promise<number | null> {
  const data = await boGet(key, "/catalog/availability", {
    boid,
    country: "US",
    store_country: "US",
    condition: "new",
    limit: "100",
  });
  return cheapestUsdLot(data as never);
}

// Price one item. Returns { usd } or { unpriced, reason }.
// With no BrickOwl key, or once the key has been rejected, this
// returns at once without calling — the eBay pass prices it.
async function priceItem(
  key: string,
  item: PriceItem,
): Promise<{ usd?: number; unpriced?: string }> {
  const designId = String(item.design_id || "");
  if (!designId) return { unpriced: "no part number" };
  if (!key) return { unpriced: "BrickOwl key not set" };
  if (boDead) return { unpriced: "BrickOwl key rejected" };
  const blind = item.blind === true;
  let boColour: string | null = null;
  if (!blind) {
    const map = await getColorMap(key);
    const bl = item.bl_colour === undefined || item.bl_colour === null ? "" : String(item.bl_colour);
    boColour = map[bl] || null;
    if (!boColour) return { unpriced: "no BrickOwl colour for this colour" };
  }
  const boids = await getBoids(key, designId);
  if (!boids.length) return { unpriced: "BrickOwl has no listing for this part" };
  const wanted = pickBoids(boids, boColour, blind);
  if (!wanted.length) return { unpriced: "BrickOwl has no listing in this colour" };
  // Colour-doesn't-matter mode checks every BOID of the part; the
  // call budget above bounds how many that can be in one request.
  const perBoid: Record<string, number | null> = {};
  for (const b of wanted) {
    perBoid[b] = await cheapestForBoid(key, b);
  }
  const best = cheapestAcrossBoids(perBoid);
  if (best === null) return { unpriced: "no US store lists it new in dollars" };
  return { usd: best };
}

// ---- eBay fallback ----

// Application token for the Browse API, cached per cold start.
// Throws EbayError on a bad keyset (401/403) — the caller marks
// eBay dead and leaves the rest unpriced.
async function getEbayToken(appId: string, certId: string): Promise<string> {
  if (ebayToken && Date.now() < ebayTokenExpiresAt - 60000) return ebayToken;
  const res = await fetch(EBAY + "/identity/v1/oauth2/token", {
    method: "POST",
    headers: {
      Authorization: ebayBasicAuth(appId, certId),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials&scope=https://api.ebay.com/oauth/api_scope",
  });
  if (res.status === 401 || res.status === 403) {
    ebayDead = true;
    throw new EbayError(res.status, "eBay rejected the App ID");
  }
  if (!res.ok) throw new EbayError(res.status, "eBay token request answered " + res.status);
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new EbayError(500, "eBay gave no access token");
  ebayToken = data.access_token;
  ebayTokenExpiresAt = Date.now() + (typeof data.expires_in === "number" ? data.expires_in : 7200) * 1000;
  return ebayToken;
}

// Cheapest USD Buy It Now price for one part on eBay, or null when
// no listing's title names the part. Throws EbayRateLimited on a 429
// and EbayError on a rejected token.
async function cheapestOnEbay(
  appId: string,
  certId: string,
  designId: string,
): Promise<number | null> {
  if (ebayCallsUsed >= MAX_EBAY_CALLS_PER_REQUEST) throw new EbayRateLimited("eBay call budget");
  const token = await getEbayToken(appId, certId);
  ebayCallsUsed++;
  const q = new URLSearchParams({
    q: ebaySearchQuery(designId),
    limit: "10",
    sort: "price",
    filter: "priceCurrency:USD,conditions:{NEW}",
  });
  const res = await fetch(EBAY + "/buy/browse/v1/item_summary/search?" + q.toString(), {
    headers: {
      Accept: "application/json",
      Authorization: "Bearer " + token,
      "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
      "User-Agent": "bulk-finder-get-prices/1.0",
    },
  });
  if (res.status === 429) throw new EbayRateLimited("eBay rate limit");
  if (res.status === 401 || res.status === 403) {
    ebayDead = true;
    ebayToken = null;
    throw new EbayError(res.status, "eBay rejected the App ID");
  }
  if (!res.ok) throw new EbayError(res.status, "eBay search answered " + res.status);
  const data = (await res.json()) as { itemSummaries?: unknown[] };
  const summaries = Array.isArray(data.itemSummaries) ? data.itemSummaries : [];
  return cheapestEbayUsd(summaries as never, designId);
}

// Price one item on eBay. Returns { usd } or { unpriced, reason }.
async function priceItemOnEbay(
  appId: string,
  certId: string,
  item: PriceItem,
): Promise<{ usd?: number; unpriced?: string }> {
  const designId = String(item.design_id || "");
  if (!designId) return { unpriced: "no part number" };
  if (ebayDead) return { unpriced: "eBay rejected the App ID" };
  const best = await cheapestOnEbay(appId, certId, designId);
  if (best === null) return { unpriced: "eBay has no listing for this part" };
  return { usd: best };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") {
    return json({ ok: false, error: "method", message: "POST only." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceKey) {
    return json({ ok: false, error: "server", message: "Supabase is not configured for this function." }, 500);
  }
  const sb = createClient(supabaseUrl, serviceKey);

  // The caller must be logged in: the BrickOwl key is a shared
  // secret, so anonymous calls are refused (guests price nothing —
  // they log in first).
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) {
    return json({ ok: false, error: "unauthorized", message: "Log in first — pricing needs an account." }, 401);
  }
  const { data: { user }, error: authErr } = await sb.auth.getUser(jwt);
  if (authErr || !user) {
    return json({ ok: false, error: "unauthorized", message: "Log in first — pricing needs an account." }, 401);
  }

  let body: { items?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "bad_request", message: "Send JSON: { items: [{ key, design_id, bl_colour, qty, blind }] }." }, 400);
  }
  const items = Array.isArray(body.items) ? (body.items as PriceItem[]) : [];
  if (!items.length || items.length > 200) {
    return json({ ok: false, error: "bad_request", message: "Send 1 to 200 items to price." }, 400);
  }

  const key = Deno.env.get("BRICKOWL_API_KEY") || "";
  const ebayAppId = Deno.env.get("EBAY_APP_ID") || "";
  const ebayCertId = Deno.env.get("EBAY_CERT_ID") || "";
  // Either provider alone prices the request; with neither set there
  // is nothing to price with.
  if (!key && !ebayAppId) {
    return json({ ok: false, error: "no_api_key", message: "No price source is set up yet — add BRICKOWL_API_KEY, or EBAY_APP_ID + EBAY_CERT_ID (free eBay developer keyset), in the Supabase dashboard (Edge Functions > Secrets), then deploy the get-prices function." }, 503);
  }

  callsUsed = 0;
  ebayCallsUsed = 0;
  boDead = false;
  ebayDead = false;
  const prices: { key: unknown; usd: number }[] = [];
  const unpriced: { key: unknown; reason: string }[] = [];
  let hitBudget = false;
  let pricedByBrickOwl = false;
  let pricedByEbay = false;

  // A small worker pool: items price in parallel, eight BrickOwl
  // calls in flight at once. A 429 or an exhausted call budget
  // stops the pool and the rest go unpriced — the app retries them
  // on the next ranking, when the cached ones cost nothing.
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const item = items[next++];
      try {
        const r = await priceItem(key, item);
        if (r.usd !== undefined) {
          prices.push({ key: item.key, usd: r.usd });
          pricedByBrickOwl = true;
        } else unpriced.push({ key: item.key, reason: r.unpriced || "unpriced" });
      } catch (e) {
        if (e instanceof RateLimited) {
          hitBudget = true;
          unpriced.push({ key: item.key, reason: "BrickOwl is busy — try again in a bit" });
        } else {
          unpriced.push({ key: item.key, reason: "BrickOwl error: " + (e instanceof Error ? e.message : String(e)) });
        }
      }
    }
  }
  const workers: Promise<void>[] = [];
  for (let i = 0; i < CONCURRENCY; i++) workers.push(worker());
  await Promise.all(workers);

  // eBay pass: whatever BrickOwl left unpriced gets one eBay search
  // each, cheapest first. Skipped when the eBay secrets aren't set
  // (BrickOwl-only setups keep their old behaviour exactly), and
  // when the Cert ID is missing the reason says so — the token
  // exchange needs it, the App ID alone can't mint a token.
  if (unpriced.length && ebayAppId) {
    if (!ebayCertId) {
      for (const u of unpriced) u.reason = "eBay App ID is set but the cert is missing — add EBAY_CERT_ID in the Supabase dashboard (Edge Functions > Secrets)";
    } else {
      const byKey = new Map<unknown, PriceItem>();
      for (const it of items) byKey.set(it.key, it);
      const stillUnpriced: { key: unknown; reason: string }[] = [];
      let ebayNext = 0;
      const ebayQueue = unpriced.slice();
      async function ebayWorker() {
        while (ebayNext < ebayQueue.length) {
          const u = ebayQueue[ebayNext++];
          const item = byKey.get(u.key);
          if (!item) { stillUnpriced.push(u); continue; }
          try {
            const r = await priceItemOnEbay(ebayAppId, ebayCertId, item);
            if (r.usd !== undefined) {
              prices.push({ key: u.key, usd: r.usd });
              pricedByEbay = true;
            } else {
              stillUnpriced.push({ key: u.key, reason: r.unpriced || "unpriced" });
            }
          } catch (e) {
            if (e instanceof EbayRateLimited) {
              hitBudget = true;
              stillUnpriced.push({ key: u.key, reason: "eBay is busy — try again in a bit" });
            } else {
              stillUnpriced.push({ key: u.key, reason: "eBay error: " + (e instanceof Error ? e.message : String(e)) });
            }
          }
        }
      }
      const ebayWorkers: Promise<void>[] = [];
      for (let i = 0; i < EBAY_CONCURRENCY; i++) ebayWorkers.push(ebayWorker());
      await Promise.all(ebayWorkers);
      unpriced.length = 0;
      for (const u of stillUnpriced) unpriced.push(u);
    }
  }

  const provider = !pricedByBrickOwl && !pricedByEbay
    ? "none"
    : pricedByBrickOwl && pricedByEbay
    ? "mixed"
    : pricedByEbay
    ? "ebay"
    : "brickowl";
  return json({
    ok: true,
    prices,
    unpriced,
    partial: hitBudget,
    calls: callsUsed,
    ebayCalls: ebayCallsUsed,
    provider,
  });
});
