import { FormEvent, useCallback, useEffect, useState } from "react";

type Link = { code: string; short_url: string; target_url: string; clicks: number; created_at: string };
type Stats = Link & { daily: { day: string; clicks: number }[] };
type Overview = { total_links: number; total_clicks: number; clicks_last_24h: number };
type Health = { ok: boolean; ready: boolean; version: string };

const BASE = import.meta.env.VITE_API_URL ?? "";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init);
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") detail = body.detail;
      else if (Array.isArray(body.detail)) detail = body.detail.map((d: { msg: string }) => d.msg.replace(/^Value error, /, "")).join(". ");
    } catch { /* not JSON */ }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

const num = (n: number) => n.toLocaleString("en-US");
const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

export default function App() {
  const [url, setUrl] = useState("");
  const [alias, setAlias] = useState("");
  const [showAlias, setShowAlias] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Link | null>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [selected, setSelected] = useState<Stats | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [l, o] = await Promise.all([call<Link[]>("/api/links?limit=20"), call<Overview>("/api/overview")]);
      setLinks(l);
      setOverview(o);
    } catch { /* status pill shows the problem */ }
  }, []);

  const checkHealth = useCallback(async () => {
    let ok = false, ready = false, version = "";
    try { const h = await call<{ version: string }>("/health"); ok = true; version = h.version; } catch { /* down */ }
    try { await call("/ready"); ready = true; } catch { /* db down */ }
    setHealth({ ok, ready, version });
  }, []);

  useEffect(() => {
    refresh();
    checkHealth();
    const t = setInterval(() => { refresh(); checkHealth(); }, 15000);
    return () => clearInterval(t);
  }, [refresh, checkHealth]);

  async function shorten(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const link = await call<Link>("/api/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, alias: alias || null }),
      });
      setCreated(link);
      setUrl("");
      setAlias("");
      refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked */ }
    setCopied(text);
    setTimeout(() => setCopied(null), 1600);
  }

  async function openStats(code: string) {
    try { setSelected(await call<Stats>(`/api/links/${code}`)); } catch (err) { setError((err as Error).message); }
  }

  const saved = created ? Math.max(0, created.target_url.length - created.short_url.length) : 0;

  return (
    <div className="page">
      <header className="top">
        <div className="brand">
          <span className="mark" aria-hidden="true">↳</span>
          <span>LinkOps</span>
        </div>
        <StatusPill health={health} />
      </header>

      <main>
        <section className="shorten">
          <h1>Shorten a link</h1>
          <p className="lede">Paste a long address and get a short one you can share. Every click is counted.</p>

          <form onSubmit={shorten} className="form">
            <label className="sr" htmlFor="url">Long URL</label>
            <div className="row">
              <input id="url" type="url" required placeholder="https://example.com/a/very/long/address"
                value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" />
              <button className="primary" disabled={busy || !url}>{busy ? "Shortening…" : "Shorten"}</button>
            </div>
            {showAlias ? (
              <div className="alias">
                <label htmlFor="alias">Custom ending</label>
                <span className="prefix">/s/</span>
                <input id="alias" placeholder="my-resume" value={alias} onChange={(e) => setAlias(e.target.value)} />
              </div>
            ) : (
              <button type="button" className="text" onClick={() => setShowAlias(true)}>Choose a custom ending</button>
            )}
            {error && <p className="error" role="alert">{error}</p>}
          </form>

          {created && (
            <div className="result" aria-live="polite">
              <div className="result-main">
                <a className="short" href={created.short_url} target="_blank" rel="noreferrer">{created.short_url}</a>
                <div className="actions">
                  <button className="primary" onClick={() => copy(created.short_url)}>{copied === created.short_url ? "Copied" : "Copy link"}</button>
                </div>
              </div>
              <p className="from" title={created.target_url}>Goes to {created.target_url}</p>
              {saved > 0 && (
                <div className="saved">
                  <div className="bars" aria-hidden="true">
                    <span className="long" />
                    <span className="shortbar" style={{ width: `${(created.short_url.length / created.target_url.length) * 100}%` }} />
                  </div>
                  <span>{saved} characters shorter</span>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="figures" aria-label="Totals">
          <Figure label="Links created" value={overview ? num(overview.total_links) : "…"} />
          <Figure label="Total clicks" value={overview ? num(overview.total_clicks) : "…"} />
          <Figure label="Clicks in the last 24 hours" value={overview ? num(overview.clicks_last_24h) : "…"} />
        </section>

        <section className="recent">
          <h2>Recent links</h2>
          {links.length === 0 ? (
            <p className="empty">No links yet. Shorten your first one above.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Short link</th><th>Destination</th><th className="n">Clicks</th><th>Created</th><th><span className="sr">Actions</span></th></tr>
                </thead>
                <tbody>
                  {links.map((l) => (
                    <tr key={l.code}>
                      <td><a className="code" href={l.short_url} target="_blank" rel="noreferrer">/s/{l.code}</a></td>
                      <td className="dest" title={l.target_url}>{l.target_url.replace(/^https?:\/\//, "")}</td>
                      <td className="n">{num(l.clicks)}</td>
                      <td className="muted">{ago(l.created_at)}</td>
                      <td className="row-actions">
                        <button className="ghost" onClick={() => copy(l.short_url)}>{copied === l.short_url ? "Copied" : "Copy"}</button>
                        <button className="ghost" onClick={() => openStats(l.code)}>Stats</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {selected && <StatsPanel stats={selected} onClose={() => setSelected(null)} />}

      <footer>FastAPI, PostgreSQL and React, shipped with Docker, GitHub Actions, Terraform and Kubernetes. Metrics at /metrics.</footer>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="figure">
      <span className="f-value">{value}</span>
      <span className="f-label">{label}</span>
    </div>
  );
}

function StatusPill({ health }: { health: Health | null }) {
  if (!health) return <span className="pill">Checking API…</span>;
  if (health.ok && health.ready) return <span className="pill ok"><i />API healthy{health.version ? `, ${health.version}` : ""}</span>;
  if (health.ok) return <span className="pill warn"><i />API up, database unreachable</span>;
  return <span className="pill bad"><i />API unreachable</span>;
}

function StatsPanel({ stats, onClose }: { stats: Stats; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // last 7 days, filling days with no clicks
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = d.toISOString().slice(0, 10);
    return { key, label: d.toLocaleDateString("en-GB", { weekday: "short" }), clicks: stats.daily.find((x) => x.day === key)?.clicks ?? 0 };
  });
  const max = Math.max(1, ...days.map((d) => d.clicks));

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel" role="dialog" aria-modal="true" aria-labelledby="stats-title" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <h2 id="stats-title">/s/{stats.code}</h2>
          <button className="ghost" onClick={onClose}>Close</button>
        </div>
        <p className="from" title={stats.target_url}>Goes to {stats.target_url}</p>
        <div className="figure solo">
          <span className="f-value">{num(stats.clicks)}</span>
          <span className="f-label">total clicks since {new Date(stats.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
        </div>
        <h3>Clicks in the last 7 days</h3>
        <div className="chart" role="img" aria-label={days.map((d) => `${d.label}: ${d.clicks}`).join(", ")}>
          {days.map((d) => (
            <div key={d.key} className="col">
              <span className="v">{d.clicks || ""}</span>
              <span className="bar" style={{ height: `${(d.clicks / max) * 100}%` }} />
              <span className="d">{d.label}</span>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
