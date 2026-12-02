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

async function latest(id: string) {
  const start = new Date(Date.now() - 21 * 864e5).toISOString().slice(0, 10);
  const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${start}`, {
    next: { revalidate },
  });
  if (!res.ok) throw new Error(`FRED ${id} ${res.status}`);
  const obs = (await res.text())
    .trim().split("\n").slice(1)
    .map((l) => l.split(","))
    .map(([date, v]) => ({ date, value: parseFloat(v) }))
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
  if (!rows.length) return Response.json({ error: "Rates unavailable" }, { status: 502 });
  const asOf = rows.map((r) => r.date).sort().at(-1);
  return Response.json(
    { asOf, rows, source: "Optimal Blue Mortgage Market Indices via FRED" },
    { headers: { "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400" } },
  );
}
