import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "./supabase";
import UserManagement from "./UserManagement.jsx";
import { Home, Building2, Users, Plus, Search, LogOut, X, Pencil, Trash2, RefreshCw } from "lucide-react";

const categoryTypes = { "Satılık":["Daire","Tarla","Villa","Arsa","Fabrika","Bina"], "Kiralık":["Daire","Fabrika"] };
const types = [...new Set(Object.values(categoryTypes).flat())];
const emptyProperty = { title:"", property_type:"Daire", listing_type:"Satılık", status:"Aktif", price:"", city:"Bursa", district:"İnegöl", neighborhood:"", area_m2:"", rooms:"", description:"" };
const emptyCustomer = { full_name:"", phone:"", email:"", customer_type:"Alıcı", budget:"", notes:"" };

export default function App() {
  const [session,setSession] = useState(null), [profile,setProfile] = useState(null);
  const [email,setEmail] = useState(""), [password,setPassword] = useState(""), [authBusy,setAuthBusy] = useState(false);
  const [tab,setTab] = useState("dashboard"), [properties,setProperties] = useState([]), [customers,setCustomers] = useState([]);
  const [search,setSearch] = useState(""), [modal,setModal] = useState(null), [form,setForm] = useState(emptyProperty), [editing,setEditing] = useState(null);
  const [busy,setBusy] = useState(false), [error,setError] = useState(""), [notice,setNotice] = useState("");
  const [queuedPhotos,setQueuedPhotos] = useState([]);

  useEffect(()=>{ if(!supabase) return; supabase.auth.getSession().then(({data})=>setSession(data.session)); const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>setSession(s)); return ()=>subscription.unsubscribe(); },[]);
  useEffect(()=>{ if(session) loadAll(); else {setProfile(null);setProperties([]);setCustomers([]);} },[session]);
  async function loadAll(){
    setError("");
    const uid=session.user.id;
    const [p,c]=await Promise.all([
      supabase.from("profiles").select("*").eq("id",uid).maybeSingle(),
      supabase.from("properties").select("*").order("created_at",{ascending:false}),
    ]);
    if(p.error) setError(p.error.message); else {setProfile(p.data); if(p.data && !p.data.is_active){setError("Hesabınız pasif durumda.");await supabase.auth.signOut();return;}}
    if(c.error) setError(c.error.message); else setProperties(c.data||[]);
    const cr=await supabase.from("customers").select("*").order("created_at",{ascending:false});
    if(cr.error) setError(cr.error.message); else setCustomers(cr.data||[]);
  }
  async function signIn(e){e.preventDefault();setAuthBusy(true);setError("");const {error}=await supabase.auth.signInWithPassword({email,password});if(error)setError(error.message);setAuthBusy(false);}
  async function signOut(){await supabase.auth.signOut();}
  const canEdit = profile?.is_active === true && (profile?.role === "admin" || profile?.role === "employee");
  const isAdmin = profile?.is_active === true && profile?.role === "admin";
  async function saveProperty(e){
    e.preventDefault(); if(!canEdit)return;
    setBusy(true); setError("");
    const bucket=supabase.storage.from("property-photos");
    const uploaded=[];
    try {
      const existingPhotos=Array.isArray(form.photos)?form.photos:[];
      if(existingPhotos.length+queuedPhotos.length>12) throw new Error("Bir portföye en fazla 12 fotoğraf ekleyebilirsiniz.");
      for(const file of queuedPhotos){
        if(file.size>10*1024*1024) throw new Error("Her fotoğraf en fazla 10 MB olabilir.");
        const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"");
        const path=`${session.user.id}/${crypto.randomUUID()}.${ext}`;
        const {error:uploadError}=await bucket.upload(path,file,{contentType:file.type||"image/jpeg",upsert:false});
        if(uploadError) throw uploadError;
        uploaded.push(path);
      }
      const payload={
        title:form.title,property_type:form.property_type,listing_type:form.listing_type,
        transaction_type:form.listing_type,status:form.status,
        price:form.price!==""&&form.price!=null?Number(form.price):null,
        area_m2:form.area_m2!==""&&form.area_m2!=null?Number(form.area_m2):null,
        city:form.city,district:form.district,neighborhood:form.neighborhood,
        rooms:form.rooms,room_count:form.rooms,description:form.description,
        photos:[...existingPhotos,...uploaded],updated_at:new Date().toISOString()
      };
      if(editing) payload.updated_by=session.user.id;
      else payload.created_by=session.user.id;
      const q=editing?supabase.from("properties").update(payload).eq("id",editing):supabase.from("properties").insert(payload);
      const {error:saveError}=await q;
      if(saveError) throw saveError;
      if(editing){
        const previous=properties.find(p=>p.id===editing)?.photos||[];
        const removed=previous.filter(p=>!existingPhotos.includes(p));
        if(removed.length) await bucket.remove(removed);
      }
      setNotice("Portföy ve fotoğraflar kaydedildi.");
      setModal(null);setEditing(null);setForm(emptyProperty);setQueuedPhotos([]);
      await loadAll();
    }catch(err){
      if(uploaded.length) await bucket.remove(uploaded);
      setError(err.message||"Fotoğraflar kaydedilemedi.");
    }finally{setBusy(false);}
  }
  function choosePhotos(e){
    const files=Array.from(e.target.files||[]);
    e.target.value="";
    if(!files.length)return;
    if(files.some(f=>!f.type.startsWith("image/"))){setError("Lütfen yalnızca fotoğraf seçin.");return;}
    if(files.some(f=>f.size>10*1024*1024)){setError("Her fotoğraf en fazla 10 MB olabilir.");return;}
    const current=(Array.isArray(form.photos)?form.photos.length:0)+queuedPhotos.length;
    if(current+files.length>12){setError("Bir portföye en fazla 12 fotoğraf ekleyebilirsiniz.");return;}
    setError("");
    setQueuedPhotos(previous=>[...previous,...files]);
  }
  async function saveCustomer(e){
    e.preventDefault();if(!canEdit)return;setBusy(true);setError("");
    const payload={...form,budget:form.budget?Number(form.budget):null,created_by:session.user.id};
    const q=editing ? supabase.from("customers").update(payload).eq("id",editing) : supabase.from("customers").insert(payload);
    const {error}=await q;
    if(error)setError(error.message);else{setNotice("Müşteri kaydedildi.");setModal(null);setEditing(null);setForm(emptyCustomer);await loadAll();}
    setBusy(false);
  }
  async function remove(table,id){if(!canEdit)return;if(!confirm("Bu kaydı silmek istiyor musunuz?"))return;const photos=table==="properties"?(properties.find(p=>p.id===id)?.photos||[]):[];const {error}=await supabase.from(table).delete().eq("id",id);if(error)setError(error.message);else{if(photos.length)await supabase.storage.from("property-photos").remove(photos);await loadAll();}}
  function openNew(kind){if(!canEdit)return;setEditing(null);setQueuedPhotos([]);const category=tab.startsWith("category:")?tab.split(":"):null;setForm(kind==="property"?{...emptyProperty,...(category?{listing_type:category[1],property_type:category[2]}:{})}:emptyCustomer);setModal(kind);}
  function openEdit(kind,item){if(!canEdit)return;setEditing(item.id);setQueuedPhotos([]);setForm({...item});setModal(kind);}
  const category=tab.startsWith("category:")?tab.split(":"):null;
  const categoryTitle=category?`${category[1]} ${category[2]}`:"";
  const availableTypes=categoryTypes[form.listing_type]||types;
  const formTypes=editing&&form.property_type&&!availableTypes.includes(form.property_type)?[...availableTypes,form.property_type]:availableTypes;
  const filtered=useMemo(()=>properties.filter(x=>(!category||(x.listing_type===category[1]&&x.property_type===category[2]))&&[x.title,x.property_type,x.district,x.neighborhood,x.listing_type].join(" ").toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr"))),[properties,search,tab]);
  const money=n=>n==null?"—":new Intl.NumberFormat("tr-TR",{style:"currency",currency:"TRY",maximumFractionDigits:0}).format(n);
  if(!supabase) return <div className="setup"><h1>DEĞER GAYRİMENKUL YÖNETİM</h1><p>Supabase bağlantı ayarları eksik.</p><p><code>.env.example</code> dosyasını <code>.env</code> olarak kopyalayıp proje URL ve Publishable key bilgilerini girin.</p></div>;
  if(!session) return <main className="login"><section className="login-card"><img className="brand-mark" src="/app-icon.png?v=2" alt="DEĞER GAYRİMENKUL" /><p className="eyebrow">DEĞER GAYRİMENKUL</p><h1>Yönetim Paneli</h1><p className="muted">Portföy ve müşteri yönetimi</p><form onSubmit={signIn}><label>E-posta<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required /></label><label>Şifre<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required /></label><button className="primary full" disabled={authBusy}>{authBusy?"Giriş yapılıyor...":"Giriş yap"}</button></form>{error&&<p className="error">{error}</p>}<small>Hesap bilgilerinizi yöneticinizden alın.</small></section></main>;
  return <div className="app"><aside className="sidebar"><div className="brand"><img className="brand-mark small" src="/app-icon.png?v=2" alt="DEĞER GAYRİMENKUL" /><div><b>DEĞER GAYRİMENKUL</b><small>YÖNETİM SİSTEMİ</small></div></div><nav><button className={tab==="dashboard"?"active":""} onClick={()=>setTab("dashboard")}><Home/> Genel Bakış</button><button className={tab==="properties"?"active":""} onClick={()=>{setTab("properties");setSearch("");}}><Building2/> Tüm Portföyler</button>{["Satılık","Kiralık"].map(operation=><div className="nav-group" key={operation}><div className="nav-group-title">{operation}</div>{categoryTypes[operation].map(type=><button key={type} className={tab===`category:${operation}:${type}`?"active":""} onClick={()=>{setTab(`category:${operation}:${type}`);setSearch("");}}><Building2/> <span>{type}</span><span className="nav-count">{properties.filter(p=>p.listing_type===operation&&p.property_type===type).length}</span></button>)}</div>)}<button className={tab==="customers"?"active":""} onClick={()=>setTab("customers")}><Users/> Müşteriler</button>{isAdmin&&<button className={tab==="users"?"active":""} onClick={()=>setTab("users")}><Users/> Kullanıcılar</button>}</nav><div className="side-bottom"><span>{profile?.full_name||session.user.email}</span><small>{profile?.role||"personel"}</small><button onClick={signOut}><LogOut/> Çıkış yap</button></div></aside>
  <main className="content"><header><div><p className="eyebrow">DEĞER GAYRİMENKUL</p><h1>{tab==="dashboard"?"Genel Bakış":tab==="properties"?"Portföy Yönetimi":category?categoryTitle:tab==="users"?"Kullanıcı Yönetimi":"Müşteri Yönetimi"}</h1></div><button className="icon-btn mobile-menu" onClick={signOut}><LogOut/></button></header>
  {error&&<div className="alert">{error}</div>}{notice&&<div className="success" onClick={()=>setNotice("")}>{notice} ×</div>}
  {tab==="dashboard"&&<><div className="stats"><Stat label="Toplam portföy" value={properties.length}/><Stat label="Satılık" value={properties.filter(x=>x.listing_type==="Satılık"&&x.status==="Aktif").length}/><Stat label="Kiralık" value={properties.filter(x=>x.listing_type==="Kiralık"&&x.status==="Aktif").length}/><Stat label="Müşteriler" value={customers.length}/></div><section className="panel"><div className="panel-head"><div><h2>Son eklenen portföyler</h2><p>Portföy kayıtlarının özeti</p></div>{canEdit&&<button className="primary" onClick={()=>openNew("property")}><Plus/> Portföy ekle</button>}</div><PropertyTable canEdit={canEdit} rows={properties.slice(0,6)} money={money} onEdit={x=>openEdit("property",x)} onDelete={x=>remove("properties",x.id)}/></section></>}
  {(tab==="properties"||category)&&<section className="panel"><div className="panel-head"><div><h2>{category?categoryTitle:"Tüm portföyler"}</h2><p>{category?`${categoryTitle} ilanları — ${filtered.length} kayıt`:"Satılık ve kiralık gayrimenkuller"}</p></div>{canEdit&&<button className="primary" onClick={()=>openNew("property")}><Plus/> Portföy ekle</button>}</div><div className="toolbar"><div className="search"><Search/><input placeholder="Portföy, konum veya tür ara..." value={search} onChange={e=>setSearch(e.target.value)}/></div><button className="secondary" onClick={loadAll}><RefreshCw/> Yenile</button></div><PropertyTable canEdit={canEdit} rows={filtered} money={money} onEdit={x=>openEdit("property",x)} onDelete={x=>remove("properties",x.id)}/></section>}
  {tab==="customers"&&<section className="panel"><div className="panel-head"><div><h2>Müşteri listesi</h2><p>Alıcı ve kiracı kayıtları</p></div>{canEdit&&<button className="primary" onClick={()=>openNew("customer")}><Plus/> Müşteri ekle</button>}</div><div className="table-wrap"><table><thead><tr><th>Ad Soyad</th><th>Telefon</th><th>Tür</th><th>Bütçe</th>{canEdit&&<th>İşlem</th>}</tr></thead><tbody>{customers.map(c=><tr key={c.id}><td><b>{c.full_name}</b><small>{c.email||""}</small></td><td>{c.phone||"—"}</td><td>{c.customer_type||"—"}</td><td>{money(c.budget)}</td>{canEdit&&<td><button className="row-action" onClick={()=>openEdit("customer",c)}><Pencil/></button><button className="row-action danger" onClick={()=>remove("customers",c.id)}><Trash2/></button></td>}</tr>)}</tbody></table>{!customers.length&&<div className="empty">Henüz müşteri kaydı yok.</div>}</div></section>}
  {tab==="users"&&isAdmin&&<UserManagement currentUserId={session.user.id}/>}
  </main>
  {modal&&<div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null)}}><form className="modal" onSubmit={modal==="property"?saveProperty:saveCustomer}><div className="modal-head"><h2>{editing?"Kaydı düzenle":modal==="property"?"Yeni portföy":"Yeni müşteri"}</h2><button type="button" className="row-action" onClick={()=>setModal(null)}><X/></button></div>
  {modal==="property"?<><div className="form-grid"><Field label="İlan başlığı"><input required value={form.title||""} onChange={e=>setForm({...form,title:e.target.value})}/></Field><Field label="Gayrimenkul türü"><select value={form.property_type||"Daire"} onChange={e=>setForm({...form,property_type:e.target.value})}>{formTypes.map(t=><option key={t}>{t}</option>)}</select></Field><Field label="İşlem türü"><select value={form.listing_type||"Satılık"} onChange={e=>{const listing=e.target.value;setForm({...form,listing_type:listing,property_type:categoryTypes[listing].includes(form.property_type)?form.property_type:categoryTypes[listing][0]});}}><option>Satılık</option><option>Kiralık</option></select></Field><Field label="Durum"><select value={form.status||"Aktif"} onChange={e=>setForm({...form,status:e.target.value})}>{["Aktif","Pasif","Satıldı","Kiralandı"].map(t=><option key={t}>{t}</option>)}</select></Field><Field label="Fiyat (₺)"><input type="number" value={form.price??""} onChange={e=>setForm({...form,price:e.target.value})}/></Field><Field label="Metrekare"><input type="number" value={form.area_m2??""} onChange={e=>setForm({...form,area_m2:e.target.value})}/></Field><Field label="İl"><input value={form.city||""} onChange={e=>setForm({...form,city:e.target.value})}/></Field><Field label="İlçe"><input value={form.district||""} onChange={e=>setForm({...form,district:e.target.value})}/></Field><Field label="Mahalle"><input value={form.neighborhood||""} onChange={e=>setForm({...form,neighborhood:e.target.value})}/></Field><Field label="Oda sayısı"><input value={form.rooms||""} onChange={e=>setForm({...form,rooms:e.target.value})}/></Field></div><Field label="Açıklama"><textarea rows="3" value={form.description||""} onChange={e=>setForm({...form,description:e.target.value})}/></Field>
  <div className="photo-section">
    <h3>Portföy fotoğrafları</h3>
    <p>Telefondan veya bilgisayardan en fazla 12 fotoğraf seçebilirsiniz (fotoğraf başına 10 MB).</p>
    <label className="photo-picker"><Plus/> Fotoğraf seç
      <input type="file" accept="image/*" multiple onChange={choosePhotos} disabled={busy}/>
    </label>
    <div className="photo-gallery">
      {(form.photos||[]).map((path,i)=><div className="photo-item" key={path}>
        <PhotoImage path={path}/>
        <button type="button" aria-label="Fotoğrafı kaldır" onClick={()=>setForm({...form,photos:form.photos.filter((_,j)=>i!==j)})}><X/></button>
      </div>)}
      {queuedPhotos.map((file,i)=><div className="photo-item" key={file.name+i}>
        <LocalPhotoImage file={file}/>
        <button type="button" aria-label="Seçili fotoğrafı kaldır" onClick={()=>setQueuedPhotos(old=>old.filter((_,j)=>i!==j))}><X/></button>
      </div>)}
    </div>
    <small>{(form.photos?.length||0)+queuedPhotos.length} / 12 fotoğraf</small>
  </div></>:<><div className="form-grid"><Field label="Ad soyad"><input required value={form.full_name||""} onChange={e=>setForm({...form,full_name:e.target.value})}/></Field><Field label="Telefon"><input value={form.phone||""} onChange={e=>setForm({...form,phone:e.target.value})}/></Field><Field label="E-posta"><input type="email" value={form.email||""} onChange={e=>setForm({...form,email:e.target.value})}/></Field><Field label="Müşteri türü"><select value={form.customer_type||"Alıcı"} onChange={e=>setForm({...form,customer_type:e.target.value})}><option>Alıcı</option><option>Kiracı</option><option>Satıcı</option><option>Ev sahibi</option></select></Field><Field label="Bütçe (₺)"><input type="number" value={form.budget??""} onChange={e=>setForm({...form,budget:e.target.value})}/></Field></div><Field label="Notlar"><textarea rows="3" value={form.notes||""} onChange={e=>setForm({...form,notes:e.target.value})}/></Field></>}
  <div className="modal-actions"><button type="button" className="secondary" onClick={()=>setModal(null)}>Vazgeç</button><button className="primary" disabled={busy}>{busy?"Kaydediliyor...":"Kaydet"}</button></div></form></div>}
  </div>;
}
function Stat({label,value}){return <div className="stat"><span>{label}</span><strong>{value}</strong></div>}
function Field({label,children}){return <label className="field">{label}{children}</label>}
function PropertyTable({rows,money,onEdit,onDelete,canEdit}){return <div className="table-wrap"><table><thead><tr><th>Portföy</th><th>Tür / İşlem</th><th>Konum</th><th>Fiyat</th><th>Durum</th>{canEdit&&<th>İşlem</th>}</tr></thead><tbody>{rows.map(x=><tr key={x.id}><td><div className="property-cell">{x.photos?.length>0&&<PhotoImage path={x.photos[0]}/>}<div><b>{x.title||"Başlıksız portföy"}</b><small>{x.area_m2?`${x.area_m2} m²`:""} {x.rooms||""}</small>{x.photos?.length>0&&<small>{x.photos.length} fotoğraf</small>}</div></div></td><td>{x.property_type||"—"}<small>{x.listing_type||"—"}</small></td><td>{[x.district,x.neighborhood].filter(Boolean).join(" / ")||"—"}</td><td>{money(x.price)}</td><td><span className="status">{x.status||"Aktif"}</span></td>{canEdit&&<td><button className="row-action" onClick={()=>onEdit(x)}><Pencil/></button><button className="row-action danger" onClick={()=>onDelete(x)}><Trash2/></button></td>}</tr>)}</tbody></table>{!rows.length&&<div className="empty">Henüz portföy kaydı yok.</div>}</div>}

function PhotoImage({path}){
  const [src,setSrc]=useState("");
  useEffect(()=>{
    let active=true;
    if(!path)return;
    supabase.storage.from("property-photos").createSignedUrl(path,3600).then(({data,error})=>{
      if(active&&!error&&data?.signedUrl)setSrc(data.signedUrl);
    });
    return()=>{active=false;};
  },[path]);
  return src?<img className="property-photo" src={src} alt="Portföy fotoğrafı" loading="lazy"/>:<div className="property-photo photo-empty">Fotoğraf</div>;
}
function LocalPhotoImage({file}){
  const [src,setSrc]=useState("");
  useEffect(()=>{const url=URL.createObjectURL(file);setSrc(url);return()=>URL.revokeObjectURL(url);},[file]);
  return src?<img className="property-photo" src={src} alt={file.name}/>:null;
}
