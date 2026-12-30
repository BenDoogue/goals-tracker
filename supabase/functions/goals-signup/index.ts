import { createClient } from "npm:@supabase/supabase-js@2.49.4";

// Creates a confirmed account so the user can sign in immediately.
// Passwords are sent over HTTPS and are never logged or stored by this function.
const cors = {
  "Access-Control-Allow-Origin": "https://bendoogue.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let body: { email?: unknown; password?: unknown };
  try {
    const raw = await req.text();
    if (raw.length > 4096) return json({ error: "Request too large" }, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object") throw new Error("invalid");
  } catch {
    return json({ error: "Invalid request" }, 400);
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email) return json({ error: "Enter your email address." }, 400);

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    if (password.length < 8) return json({ error: "Use a password with at least 8 characters." }, 400);
    if (new TextEncoder().encode(password).length > 72) {
      return json({ error: "That password is too long. Use at most 72 bytes." }, 400);
    }

    // The BEFORE INSERT trigger on auth.users only allows the owner's email.
    const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) {
      if (error.code === "email_exists" || error.code === "user_already_exists" || /already.*(registered|exists)/i.test(error.message)) {
        return json({ error: "An account already exists for this email. Please sign in." }, 409);
      }
      if (error.code === "weak_password") {
        return json({ error: "This password is too weak. Choose a stronger password." }, 400);
      }
      if (email !== "b.d.doogue@gmail.com") {
        return json({ error: "This app only allows the owner's email address." }, 403);
      }
      console.error("Account creation failed", error.code || error.status || "unknown");
      return json({ error: "Could not create the account. Please try again." }, 500);
    }
    return json({ ok: true });
  } catch {
    console.error("Account creation failed unexpectedly");
    return json({ error: "Could not create the account. Please try again." }, 500);
  }
});
