import React, { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, Pencil, X, Users } from "lucide-react";
import { supabase } from "./supabase";

const roles = [
  { value: "admin", label: "Yönetici" },
  { value: "office_manager", label: "Ofis Sorumlusu" },
  { value: "employee", label: "Personel" },
  { value: "viewer", label: "Görüntüleyici" },
];
const blank = { full_name: "", email: "", password: "", role: "employee" };

async function invoke(method, body) {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session) throw new Error("Oturum bulunamadı. Yeniden giriş yapın.");
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/manage-users`;
  const response = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${sessionData.session.access_token}`,
      "apikey": import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "İşlem gerçekleştirilemedi.");
  return data;
}

export default function UserManagement({ currentUserId }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(blank);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try { const data = await invoke("GET"); setUsers(data.users || []); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  function startCreate() { setForm(blank); setEditing("new"); setError(""); setSuccess(""); }
  function startEdit(user) {
    setForm({ id: user.id, email: user.email, full_name: user.full_name || "", role: user.role, is_active: user.is_active });
    setEditing("edit"); setError(""); setSuccess("");
  }
  async function submit(e) {
    e.preventDefault();
    setSaving(true); setError(""); setSuccess("");
    try {
      if (editing === "new") await invoke("POST", form);
      else await invoke("PATCH", { id: form.id, full_name: form.full_name, role: form.role, is_active: form.is_active });
      setSuccess(editing === "new" ? "Kullanıcı oluşturuldu. Giriş bilgilerini kullanıcıya güvenli şekilde iletin." : "Kullanıcı bilgileri güncellendi.");
      setEditing(null); setForm(blank); await load();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }
  const roleName = value => roles.find(r => r.value === value)?.label || value;
  return <section className="panel">
    <div className="panel-head">
      <div><h2>Kullanıcılar</h2><p>Hesaplar, roller ve erişim durumları</p></div>
      <button className="primary" onClick={startCreate}><Plus/> Kullanıcı ekle</button>
    </div>
    {error && <div className="alert">{error}</div>}
    {success && <div className="success" onClick={() => setSuccess("")}>{success} ×</div>}
    <div className="toolbar"><button className="secondary" onClick={load} disabled={loading}><RefreshCw/> {loading ? "Yükleniyor..." : "Yenile"}</button></div>
    <div className="table-wrap"><table><thead><tr><th>Ad soyad</th><th>E-posta</th><th>Rol</th><th>Durum</th><th>İşlem</th></tr></thead>
      <tbody>{users.map(user => <tr key={user.id}>
        <td><b>{user.full_name || "—"}</b>{user.id === currentUserId && <small>Mevcut hesabınız</small>}</td>
        <td>{user.email || "—"}</td>
        <td>{roleName(user.role)}</td>
        <td><span className="status">{user.is_active ? "Aktif" : "Pasif"}</span></td>
        <td><button className="row-action" aria-label="Düzenle" title="Düzenle" onClick={() => startEdit(user)}><Pencil/></button></td>
      </tr>)}</tbody>
    </table>{!loading && users.length === 0 && <div className="empty">Kullanıcı bulunamadı.</div>}</div>
    {editing && <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget && !saving) setEditing(null); }}>
      <form className="modal" onSubmit={submit}>
        <div className="modal-head"><h2>{editing === "new" ? "Yeni kullanıcı" : "Kullanıcı düzenle"}</h2><button className="row-action" type="button" onClick={() => setEditing(null)} disabled={saving}><X/></button></div>
        <div className="form-grid">
          <label className="field">Ad soyad<input required minLength={2} maxLength={120} value={form.full_name} onChange={e => setForm({...form, full_name: e.target.value})}/></label>
          <label className="field">E-posta<input type="email" required={editing === "new"} disabled={editing === "edit"} value={form.email || ""} onChange={e => setForm({...form, email: e.target.value})}/></label>
          <label className="field">Yetki<select value={form.role} disabled={editing === "edit" && form.id === currentUserId} onChange={e => setForm({...form, role: e.target.value})}>{roles.map(role => <option key={role.value} value={role.value}>{role.label}</option>)}</select></label>
          {editing === "new" ? <label className="field">Geçici şifre<input type="password" required minLength={10} maxLength={128} autoComplete="new-password" value={form.password} onChange={e => setForm({...form, password: e.target.value})}/><small>En az 10 karakter</small></label> :
          <label className="field">Hesap durumu<select value={String(form.is_active)} disabled={form.id === currentUserId} onChange={e => setForm({...form, is_active: e.target.value === "true"})}><option value="true">Aktif</option><option value="false">Pasif</option></select></label>}
        </div>
        {editing === "new" && <p className="muted">Kullanıcı, belirlediğiniz e-posta ve geçici şifreyle giriş yapabilir. Şifreyi güvenli şekilde paylaşın.</p>}
        <div className="modal-actions"><button type="button" className="secondary" onClick={() => setEditing(null)} disabled={saving}>Vazgeç</button><button className="primary" disabled={saving}>{saving ? "Kaydediliyor..." : "Kaydet"}</button></div>
      </form>
    </div>}
  </section>;
}
