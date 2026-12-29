// Mejl till ägaren när något nytt kommit in i granskningen (felrapport, tips, promenad, platsberättelse).
// Skickas via Resend (https://resend.com) från deras testavsändare, som får skicka till kontots egen adress utan egen domän.
// Kräver hemligheterna RESEND_API_KEY och NOTIFY_EMAIL (Settings → Variables and Secrets). Saknas de händer ingenting.
// Högst MAX_PER_DAY mejl per dygn, så att en spammare inte kan fylla inkorgen.
const MAX_PER_DAY = 40;
const ADMIN_URL = "https://hoppa-pa.vilhelm-harrysson.workers.dev/admin.html";

export function notify(env, ctx, subject, lines) {
  if (!env || !env.RESEND_API_KEY || !env.NOTIFY_EMAIL) return;
  const job = send(env, subject, lines).catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(job);
  return job;
}

async function send(env, subject, lines) {
  const day = new Date().toISOString().slice(0, 10);
  if (env.DB) {
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS notify_log (day TEXT PRIMARY KEY, n INTEGER NOT NULL)`).run();
    const row = await env.DB.prepare(`INSERT INTO notify_log (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1 RETURNING n`).bind(day).first();
    if (row && row.n > MAX_PER_DAY) return;
    if (row && row.n === MAX_PER_DAY) lines = [...lines, "", "(Det här är dagens sista mejl. Fler bidrag syns i granskningen.)"];
  }
  const text = [...lines, "", "Granska: " + ADMIN_URL].join("\n");
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({ from: "Hoppa på <onboarding@resend.dev>", to: [env.NOTIFY_EMAIL], subject: subject.slice(0, 150), text }),
  });
}

// Kort sammanfattning av felrapportens sammanhang (samma fält som granskningssidan visar)
export function ctxLines(ctxJson) {
  let c; try { c = JSON.parse(ctxJson || "null"); } catch { c = null; }
  if (!c) return [];
  const out = [];
  const VIEW = { home: "Från startsidan", explore: "Från Utforska", tour: "Under en tur" };
  const rec = Array.isArray(c.recent) ? c.recent : [];
  rec.forEach((r, i) => out.push((i ? "Innan dess: " : "Gäller troligen: ") + (r.k === "look" ? "Titta ut" : r.k === "explore" ? "Utforska" : "Berättelse") +
    ": " + (r.title || "?") + (r.id ? " (" + r.id + ")" : "") + (r.ago != null ? ", för " + r.ago + " s sedan" : "")));
  const t = [c.view && (VIEW[c.view] || c.view), c.mode === "sim" && "simulering", c.acc != null && "GPS ±" + c.acc + " m", c.kmh != null && c.kmh + " km/h",
    c.seat === "bak" && "sitter baklänges", c.v && "version " + c.v].filter(Boolean).join(" · ");
  if (t) out.push(t);
  if (c.lat != null && c.lon != null) out.push("Karta: https://www.openstreetmap.org/?mlat=" + c.lat + "&mlon=" + c.lon + "#map=15/" + c.lat + "/" + c.lon);
  return out;
}
