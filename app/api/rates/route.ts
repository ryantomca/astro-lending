// Daily national mortgage rate averages: Optimal Blue Mortgage Market Indices, retrieved from FRED
// (Federal Reserve Bank of St. Louis). Copyrighted data; the site shows the required citation.
// Cached for 6 hours, so the page picks up each new daily value without hitting FRED on every visit.

export const dynamic = "force-dynamic"; // never fetch at build time
const revalidate = 21600;

const SERIES = [
  { id: "OBMMIC30YF", label: "30-year fixed conforming" },
  { id: "OBMMIC15YF", label: "15-year fixed conforming" },
  { id: "OBMMIJUMBO30YF", label: "30-year fixed jumbo" },
  { id: "OBMMIFHA30YF", label: "30-year fixed FHA" },
  { id: "OBMMIVA30YF", label: "30-year fixed VA" },
];

type Obs = { date: string; value: number };

// Preferred: official FRED API (free key in FRED_API_KEY). Fallback: the public CSV download.
async function observations(id: string, start: string): Promise<Obs[]> {
  const key = process.env.FRED_API_KEY;
  const init = {
    next: { revalidate },
    signal: AbortSignal.timeout(8000),
    headers: { "User-Agent": "Mozilla/5.0 (compatible; AstroLendingRates/1.0)", Accept: "*/*" },
  };
  if (key) {
    const u = `https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${key}&file_type=json&observation_start=${start}`;
    const res = await fetch(u, init);
    if (!res.ok) throw new Error(`FRED API ${id} ${res.status}`);
    const j = await res.json();
    return (j.observations ?? []).map((o: any) => ({ date: o.date, value: parseFloat(o.value) }));
  }
  const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${start}`, init);
  if (!res.ok) throw new Error(`FRED CSV ${id} ${res.status}`);
  return (await res.text()).trim().split("\n").slice(1)
    .map((l) => l.split(","))
    .map(([date, v]) => ({ date, value: parseFloat(v) }));
}

async function latest(id: string) {
  const start = new Date(Date.now() - 21 * 864e5).toISOString().slice(0, 10);
  const obs = (await observations(id, start))
    .filter((o) => /^\d{4}-\d{2}-\d{2}$/.test(o.date) && Number.isFinite(o.value));
  const last = obs.at(-1), prev = obs.at(-2);
  if (!last) throw new Error(`FRED ${id} empty`);
  return { date: last.date, rate: last.value, prev: prev?.value ?? null };
}

export async function GET() {
  const results = await Promise.allSettled(SERIES.map((s) => latest(s.id)));
  const rows = SERIES.flatMap((s, i) => {
    const r = results[i];
    if (r.status !== "fulfilled") { console.error(r.reason); return []; }
    return [{ id: s.id, label: s.label, rate: r.value.rate, prev: r.value.prev, date: r.value.date }];
  });
  const errors = results.flatMap((r) => (r.status === "rejected" ? [String(r.reason?.message ?? r.reason)] : []));
  if (!rows.length) return Response.json({ error: "Rates unavailable", details: errors }, { status: 502, headers: { "Cache-Control": "no-store" } });
  const asOf = rows.map((r) => r.date).sort().at(-1);
  return Response.json(
    { asOf, rows, source: "Optimal Blue Mortgage Market Indices via FRED", ...(errors.length ? { errors } : {}) },
    { headers: { "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400" } },
  );
}
