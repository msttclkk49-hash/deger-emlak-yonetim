import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors });
const roles = new Set(["admin", "employee", "viewer"]);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (!["GET", "POST", "PATCH"].includes(req.method)) return respond({ error: "Yöntem desteklenmiyor." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    || (secretKeys ? JSON.parse(secretKeys)["default"] : null);
  const publishableKeys = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  const publishable = (publishableKeys ? JSON.parse(publishableKeys)["default"] : null)
    || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")
    || Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !secret || !publishable) return respond({ error: "Sunucu yapılandırması eksik." }, 500);

  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return respond({ error: "Giriş gerekli." }, 401);
  const userClient = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: auth } } });
  const { data: userData, error: authError } = await userClient.auth.getUser(auth.slice(7));
  if (authError || !userData.user) return respond({ error: "Oturum geçersiz." }, 401);

  const adminClient = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const callerId = userData.user.id;
  const { data: caller, error: callerError } = await userClient.from("profiles").select("role,is_active").eq("id", callerId).single();
  if (callerError || caller?.role !== "admin" || caller?.is_active !== true) return respond({ error: "Yalnızca aktif yöneticiler erişebilir." }, 403);

  try {
    if (req.method === "GET") {
      const [{ data: profiles, error: profileError }, { data: authUsers, error: usersError }] = await Promise.all([
        adminClient.from("profiles").select("id,full_name,role,is_active,created_at").order("created_at", { ascending: false }),
        adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      ]);
      if (profileError || usersError) return respond({ error: "Kullanıcı listesi alınamadı." }, 500);
      const emailById = new Map((authUsers.users || []).map(u => [u.id, u.email || ""]));
      return respond({ users: (profiles || []).map(p => ({ ...p, email: emailById.get(p.id) || "" })) });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return respond({ error: "Geçersiz istek." }, 400);

    if (req.method === "POST") {
      const email = String(body.email || "").trim().toLowerCase();
      const full_name = String(body.full_name || "").trim();
      const role = String(body.role || "employee");
      const password = String(body.password || "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return respond({ error: "Geçerli bir e-posta girin." }, 400);
      if (full_name.length < 2 || full_name.length > 120) return respond({ error: "Ad soyad 2–120 karakter olmalı." }, 400);
      if (!roles.has(role)) return respond({ error: "Geçersiz rol." }, 400);
      if (password.length < 10 || password.length > 128) return respond({ error: "Geçici şifre en az 10 karakter olmalı." }, 400);

      const { data: created, error: createError } = await adminClient.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { full_name },
      });
      if (createError || !created.user) return respond({ error: createError?.message || "Kullanıcı oluşturulamadı." }, 400);
      const { error: updateError } = await adminClient.from("profiles").upsert({
        id: created.user.id, full_name, role, is_active: true, updated_at: new Date().toISOString(),
      }, { onConflict: "id" });
      if (updateError) {
        await adminClient.auth.admin.deleteUser(created.user.id);
        return respond({ error: "Profil oluşturulamadı; işlem geri alındı." }, 500);
      }
      return respond({ success: true, id: created.user.id }, 201);
    }

    const id = String(body.id || "");
    const full_name = String(body.full_name || "").trim();
    const role = String(body.role || "");
    const is_active = body.is_active;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return respond({ error: "Geçersiz kullanıcı." }, 400);
    if (full_name.length < 2 || full_name.length > 120 || !roles.has(role) || typeof is_active !== "boolean") return respond({ error: "Kullanıcı bilgilerini kontrol edin." }, 400);
    if (id === callerId && (role !== "admin" || is_active === false)) return respond({ error: "Kendi yönetici hesabınızı pasifleştiremez veya düşüremezsiniz." }, 400);
    const { data: updated, error: updateError } = await adminClient.from("profiles").update({
      full_name, role, is_active, updated_at: new Date().toISOString(),
    }).eq("id", id).select("id").single();
    if (updateError || !updated) return respond({ error: "Kullanıcı güncellenemedi." }, 500);
    return respond({ success: true });
  } catch {
    return respond({ error: "İşlem tamamlanamadı." }, 500);
  }
});
