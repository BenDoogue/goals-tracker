import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const APP_URL = "https://bendoogue.github.io/goals-tracker/";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function secret(name: string): Promise<string> {
  const { data, error } = await admin.rpc("goals_get_server_secret", { secret_name: name });
  if (error || !data) throw new Error("secret unavailable: " + name);
  return data as string;
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Local date/time parts in a given IANA time zone.
function localParts(tz: string, at = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(at)) p[part.type] = part.value;
  const dows: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    date: p.year + "-" + p.month + "-" + p.day,
    y: +p.year, m: +p.month, d: +p.day,
    hour: +p.hour, minute: +p.minute, dow: dows[p.weekday],
  };
}

// Monday of the ISO week containing the local date, as YYYY-MM-DD.
function weekStart(tz: string, at = new Date()) {
  const p = localParts(tz, at);
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d));
  const iso = (dt.getUTCDay() + 6) % 7; // 0 = Monday
  dt.setUTCDate(dt.getUTCDate() - iso);
  return dt.toISOString().slice(0, 10);
}

type Target = { id: string; name: string; target_count: number; kind: string };
type Checkin = { target_id: string; week_start: string; day: number | null; amount: number };

async function unmetFor(userId: string, tz: string) {
  const ws = weekStart(tz);
  const { data: targets } = await admin.from("weekly_targets")
    .select("id,name,target_count,kind").eq("user_id", userId).eq("active", true).order("sort_order");
  const { data: checks } = await admin.from("checkins")
    .select("target_id,week_start,day,amount").eq("user_id", userId).eq("week_start", ws);
  const done = new Map<string, number>();
  for (const c of (checks || []) as Checkin[]) {
    const add = c.day === null ? c.amount : (c.amount > 0 ? 1 : 0);
    done.set(c.target_id, (done.get(c.target_id) || 0) + add);
  }
  const unmet = ((targets || []) as Target[])
    .map((t) => ({ name: t.name, done: Math.min(done.get(t.id) || 0, t.target_count), target: t.target_count }))
    .filter((t) => t.done < t.target);
  return { ws, unmet, total: (targets || []).length };
}

async function sendToUser(userId: string, payload: string) {
  const { data: subs } = await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", userId);
  let sent = 0, failed = 0, removed = 0;
  const errors: string[] = [];
  for (const sub of subs || []) {
    try {
      const res = await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload, { TTL: 60 * 60 * 12 },
      );
      sent++;
      void res;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        await admin.from("push_subscriptions").delete().eq("id", sub.id);
        removed++;
      } else {
        failed++;
        errors.push(String(code || (e as Error).message));
      }
    }
  }
  return { subscriptions: (subs || []).length, sent, failed, removed, errors };
}

async function setupVapid() {
  const pub = await secret("goals_vapid_public_key");
  const priv = await secret("goals_vapid_private_key");
  webpush.setVapidDetails("mailto:b.d.doogue@gmail.com", pub, priv);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  let body: { mode?: string } = {};
  try { body = await req.json(); } catch { body = {}; }

  try {
    if (body.mode === "test") {
      const authz = req.headers.get("authorization") || "";
      const token = authz.replace(/^Bearer\s+/i, "");
      if (!token) return json({ error: "not signed in" }, 401);
      const { data: u, error } = await admin.auth.getUser(token);
      if (error || !u?.user) return json({ error: "not signed in" }, 401);
      await setupVapid();
      const { data: s } = await admin.from("user_settings").select("timezone").eq("user_id", u.user.id).maybeSingle();
      const tz = s?.timezone || "Pacific/Auckland";
      const { unmet } = await unmetFor(u.user.id, tz);
      const text = unmet.length
        ? "Still to do this week: " + unmet.map((t) => t.name + " (" + t.done + "/" + t.target + ")").join(", ")
        : "All weekly targets done. Nice work!";
      const payload = JSON.stringify({ title: "Goals: test notification", body: text, url: APP_URL, tag: "goals-test" });
      const r = await sendToUser(u.user.id, payload);
      return json({ ok: true, ...r });
    }

    // Scheduled mode: called hourly by pg_cron with the shared secret.
    const given = req.headers.get("x-cron-secret") || "";
    const expected = await secret("goals_cron_secret");
    if (!given || !safeEqual(given, expected)) return json({ error: "forbidden" }, 403);

    const { data: settings } = await admin.from("user_settings")
      .select("user_id,timezone,reminders_enabled,reminders,last_reminder_slot");
    const results: unknown[] = [];
    let vapidReady = false;
    for (const s of settings || []) {
      if (!s.reminders_enabled) continue;
      const tz = s.timezone || "Pacific/Auckland";
      let lp;
      try { lp = localParts(tz); } catch { lp = localParts("Pacific/Auckland"); }
      const reminders = Array.isArray(s.reminders) ? s.reminders : [];
      const due = reminders.find((r: { dow: number; hour: number }) => Number(r.dow) === lp.dow && Number(r.hour) === lp.hour);
      if (!due) continue;
      const slot = lp.date + "T" + String(lp.hour).padStart(2, "0");
      if (s.last_reminder_slot === slot) continue;
      const { unmet, total } = await unmetFor(s.user_id, tz);
      await admin.from("user_settings").update({ last_reminder_slot: slot }).eq("user_id", s.user_id);
      if (!unmet.length) { results.push({ user: s.user_id, skipped: "all met", total }); continue; }
      if (!vapidReady) { await setupVapid(); vapidReady = true; }
      const payload = JSON.stringify({
        title: unmet.length + " weekly target" + (unmet.length === 1 ? "" : "s") + " still open",
        body: unmet.map((t) => "• " + t.name + " (" + t.done + "/" + t.target + ")").join("\n"),
        url: APP_URL, tag: "goals-reminder",
      });
      const r = await sendToUser(s.user_id, payload);
      results.push({ user: s.user_id, slot, unmet: unmet.length, ...r });
    }
    return json({ ok: true, checked: (settings || []).length, results });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
