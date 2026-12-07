import React, { useEffect, useMemo, useState } from "react";
import { supabase, setRememberMePreference } from "./supabase";
import UserManagement from "./UserManagement.jsx";
import { Home, Building2, Users, Plus, Search, LogOut, X, Pencil, Trash2, RefreshCw, Share2, Copy } from "lucide-react";

const categoryTypes = { "Satılık":["Daire","Tarla","Villa","Arsa","Fabrika","Bina"], "Kiralık":["Daire","Fabrika"] };
const types = [...new Set(Object.values(categoryTypes).flat())];
const emptyProperty = { title:"", property_type:"Daire", listing_type:"Satılık", status:"Aktif", price:"", city:"Bursa", district:"İnegöl", neighborhood:"", area_m2:"", rooms:"", description:"", video_path:null };
const shareEndpoint = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/property-share`;
const emptyCustomer = { full_name:"", phone:"", email:"", customer_type:"Alıcı", budget:"", notes:"" };

// Reduce image storage costs in the browser without altering the original file.
async function optimizePhoto(file) {
  if (!file.type.startsWith("image/")) return file;
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    const maxSide=1920;
    const scale=Math.min(1,maxSide/Math.max(image.naturalWidth,image.naturalHeight));
    const width=Math.max(1,Math.round(image.naturalWidth*scale));
    const height=Math.max(1,Math.round(image.naturalHeight*scale));
    const canvas=document.createElement("canvas");
    canvas.width=width; canvas.height=height;
    const context=canvas.getContext("2d");
    if(!context) return file;
    context.drawImage(image,0,0,width,height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",0.80));
    canvas.width=0; canvas.height=0;
    if(!blob || blob.type!=="image/webp" || blob.size>=file.size) return file;
    return new File([blob],file.name.replace(/\.[^.]+$/,"")+".webp",{type:"image/webp",lastModified:file.lastModified});
  }catch{
    // Keep the original when the device cannot decode this image format.
    return file;
  }finally{URL.revokeObjectURL(url);}
}

export default function App() {
  const [session,setSession] = useState(null), [profile,setProfile] = useState(null);
  const [email,setEmail] = useState(""), [password,setPassword] = useState(""), [authBusy,setAuthBusy] = useState(false);
  const [rememberMe,setRememberMe] = useState(()=>localStorage.getItem("deger-emlak-remember-session")==="persistent");
  const [tab,setTab] = useState("dashboard"), [properties,setProperties] = useState([]), [customers,setCustomers] = useState([]);
  const [search,setSearch] = useState(""), [modal,setModal] = useState(null), [form,setForm] = useState(emptyProperty), [editing,setEditing] = useState(null);
  const [busy,setBusy] = useState(false), [error,setError] = useState(""), [notice,setNotice] = useState("");
  const [queuedPhotos,setQueuedPhotos] = useState([]);
  const [queuedVideo,setQueuedVideo] = useState(null);
  const [videoMessage,setVideoMessage] = useState("");
  const [shareInfo,setShareInfo] = useState(null);
  const shareToken = new URLSearchParams(window.location.search).get("share");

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
  async function shareProperty(property){
    if(!canEdit)return;
    setBusy(true);setError("");
    try{
      const {data:{session:current}}=await supabase.auth.getSession();
      if(!current)throw new Error("Oturum bulunamadı.");
      const response=await fetch(shareEndpoint,{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+current.access_token,"apikey":import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY},body:JSON.stringify({property_id:property.id})});
      const data=await response.json();
      if(!response.ok||!data.token)throw new Error(data.error||"Paylaşım oluşturulamadı.");
      const url=new URL(window.location.origin+window.location.pathname);url.searchParams.set("share",data.token);
      setShareInfo({url:url.toString(),title:property.title,expires_at:data.expires_at});
    }catch(err){setError(err.message||"Paylaşım oluşturulamadı.");}
    finally{setBusy(false);}
  }
  async function signIn(e){e.preventDefault();setAuthBusy(true);setError("");try{setRememberMePreference(rememberMe);const {error}=await supabase.auth.signInWithPassword({email,password});if(error)setError(error.message);else setPassword("");}catch(err){setError(err.message||"Giriş yapılamadı.");}finally{setAuthBusy(false);}}
  async function signOut(){await supabase.auth.signOut();}
  const canEdit = profile?.is_active === true && (profile?.role === "admin" || profile?.role === "office_manager" || profile?.role === "employee");
  const isAdmin = profile?.is_active === true && profile?.role === "admin";
  const canManageRecords = profile?.is_active === true && ["admin","office_manager"].includes(profile?.role);
  const canEditItem = item => canManageRecords || (canEdit && item?.created_by === session?.user?.id);
  async function saveProperty(e){
    e.preventDefault(); if(!canEdit || (editing && !canEditItem(properties.find(p=>p.id===editing))))return;
    setBusy(true); setError("");setVideoMessage(queuedVideo?"Video yükleniyor...":"");
    const bucket=supabase.storage.from("property-photos");
    const uploaded=[];
    let uploadedVideo=null;
    try {
      const existingPhotos=Array.isArray(form.photos)?form.photos:[];
      if(existingPhotos.length+queuedPhotos.length>30) throw new Error("Bir portföye en fazla 30 fotoğraf ekleyebilirsiniz.");
      for(const file of queuedPhotos){
        const optimized=await optimizePhoto(file);
        if(optimized.size>10*1024*1024) throw new Error("Fotoğraf sıkıştırıldıktan sonra da 10 MB sınırını aşıyor. Daha küçük bir fotoğraf seçin.");
        const ext=(optimized.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"");
        const path=`${session.user.id}/${crypto.randomUUID()}.${ext}`;
        const {error:uploadError}=await bucket.upload(path,optimized,{contentType:optimized.type||"image/jpeg",upsert:false});
        if(uploadError) throw uploadError;
        uploaded.push(path);
      }
      let videoPath=form.video_path||null;
      if(queuedVideo){
        if(queuedVideo.size>40*1024*1024) throw new Error("Video en fazla 40 MB olabilir.");
        const ext=queuedVideo.type==="video/quicktime"?"mov":queuedVideo.type==="video/webm"?"webm":"mp4";
        uploadedVideo=`${session.user.id}/${crypto.randomUUID()}.${ext}`;
        const {error:videoError}=await supabase.storage.from("property-videos").upload(uploadedVideo,queuedVideo,{contentType:queuedVideo.type,upsert:false});
        if(videoError) throw new Error("Video yüklenemedi: "+videoError.message);
        videoPath=uploadedVideo;
        setVideoMessage("Video yüklendi, portföy kaydediliyor...");
      }
      const payload={
        title:form.title,property_type:form.property_type,listing_type:form.listing_type,
        transaction_type:form.listing_type,status:form.status,
        price:form.price!==""&&form.price!=null?Number(form.price):null,
        area_m2:form.area_m2!==""&&form.area_m2!=null?Number(form.area_m2):null,
        city:form.city,district:form.district,neighborhood:form.neighborhood,
        rooms:form.rooms,room_count:form.rooms,description:form.description,
        photos:[...existingPhotos,...uploaded],video_path:videoPath,updated_at:new Date().toISOString()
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
        const oldVideo=properties.find(p=>p.id===editing)?.video_path;
        if(oldVideo&&oldVideo!==videoPath) await supabase.storage.from("property-videos").remove([oldVideo]);
      }
      setNotice("Portföy kaydedildi.");
      setModal(null);setEditing(null);setForm(emptyProperty);setQueuedPhotos([]);setQueuedVideo(null);setVideoMessage("");
      await loadAll();
    }catch(err){
      if(uploaded.length) await bucket.remove(uploaded);
      if(uploadedVideo) await supabase.storage.from("property-videos").remove([uploadedVideo]);
      setError(err.message||"Fotoğraflar kaydedilemedi.");
    }finally{setBusy(false);setVideoMessage("");}
  }
  function choosePhotos(e){
    const files=Array.from(e.target.files||[]);
    e.target.value="";
    if(!files.length)return;
    if(files.some(f=>!f.type.startsWith("image/"))){setError("Lütfen yalnızca fotoğraf seçin.");return;}
    const current=(Array.isArray(form.photos)?form.photos.length:0)+queuedPhotos.length;
    if(current+files.length>30){setError("Bir portföye en fazla 30 fotoğraf ekleyebilirsiniz.");return;}
    setError("");
    setQueuedPhotos(previous=>[...previous,...files]);
  }
  function chooseVideo(e){
    const file=e.target.files?.[0];e.target.value="";
    if(!file)return;
    const extension=(file.name.split(".").pop()||"").toLowerCase();
    const accepted=["mp4","mov","webm"].includes(extension);
    const supportedMime=["video/mp4","video/quicktime","video/webm","video/x-m4v",""].includes(file.type);
    if(!accepted || !supportedMime){setVideoMessage("Bu video türü desteklenmiyor. MP4, MOV veya WebM seçin.");setQueuedVideo(null);return;}
    if(file.size>40*1024*1024){setVideoMessage("Video "+(file.size/1024/1024).toFixed(1)+" MB. Sınır 40 MB; daha küçük bir video seçin.");setQueuedVideo(null);return;}
    setVideoMessage("");setError("");setQueuedVideo(file);
  }
  async function saveCustomer(e){
    e.preventDefault();if(!canEdit || (editing && !canEditItem(customers.find(c=>c.id===editing))))return;setBusy(true);setError("");
    const {id,created_at,created_by,...customerFields}=form;
    const payload={...customerFields,budget:form.budget?Number(form.budget):null,...(!editing?{created_by:session.user.id}:{})};
    const q=editing ? supabase.from("customers").update(payload).eq("id",editing) : supabase.from("customers").insert(payload);
    const {error}=await q;
    if(error)setError(error.message);else{setNotice("Müşteri kaydedildi.");setModal(null);setEditing(null);setForm(emptyCustomer);await loadAll();}
    setBusy(false);
  }
  async function remove(table,id){if(!canManageRecords)return;if(!confirm("Bu kaydı silmek istiyor musunuz?"))return;const item=table==="properties"?properties.find(p=>p.id===id):null;const photos=item?.photos||[];const video=item?.video_path;const {error}=await supabase.from(table).delete().eq("id",id);if(error)setError(error.message);else{if(photos.length)await supabase.storage.from("property-photos").remove(photos);if(video)await supabase.storage.from("property-videos").remove([video]);await loadAll();}}
  function openNew(kind){if(!canEdit)return;setEditing(null);setQueuedPhotos([]);setQueuedVideo(null);setVideoMessage("");const category=tab.startsWith("category:")?tab.split(":"):null;setForm(kind==="property"?{...emptyProperty,...(category?{listing_type:category[1],property_type:category[2]}:{})}:emptyCustomer);setModal(kind);}
  function openEdit(kind,item){if(!canEditItem(item))return;setEditing(item.id);setQueuedPhotos([]);setQueuedVideo(null);setVideoMessage("");setForm({...item});setModal(kind);}
  const category=tab.startsWith("category:")?tab.split(":"):null;
  const categoryTitle=category?`${category[1]} ${category[2]}`:"";
  const availableTypes=categoryTypes[form.listing_type]||types;
  const formTypes=editing&&form.property_type&&!availableTypes.includes(form.property_type)?[...availableTypes,form.property_type]:availableTypes;
  const filtered=useMemo(()=>properties.filter(x=>(!category||(x.listing_type===category[1]&&x.property_type===category[2]))&&[x.title,x.property_type,x.district,x.neighborhood,x.listing_type].join(" ").toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr"))),[properties,search,tab]);
  const money=n=>n==null?"—":new Intl.NumberFormat("tr-TR",{style:"currency",currency:"TRY",maximumFractionDigits:0}).format(n);
  if(shareToken) return <PublicSharePage token={shareToken}/>;
  if(!supabase) return <div className="setup"><h1>DEĞER GAYRİMENKUL YÖNETİM</h1><p>Supabase bağlantı ayarları eksik.</p><p><code>.env.example</code> dosyasını <code>.env</code> olarak kopyalayıp proje URL ve Publishable key bilgilerini girin.</p></div>;
  if(!session) return <main className="login"><section className="login-card"><img className="brand-mark" src="/app-icon.png?v=2" alt="DEĞER GAYRİMENKUL" /><p className="eyebrow">DEĞER GAYRİMENKUL</p><h1>Yönetim Paneli</h1><p className="muted">Portföy ve müşteri yönetimi</p><form onSubmit={signIn}><label>E-posta<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required /></label><label>Şifre<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required /></label><label style={{display:"flex",alignItems:"center",gap:8,margin:"10px 0 16px",cursor:"pointer"}}><input type="checkbox" checked={rememberMe} onChange={e=>setRememberMe(e.target.checked)} style={{width:18,height:18,flex:"0 0 auto",margin:0}} /><span>Beni Hatırla</span></label><button className="primary full" disabled={authBusy}>{authBusy?"Giriş yapılıyor...":"Giriş yap"}</button></form>{error&&<p className="error">{error}</p>}<small>Hesap bilgilerinizi yöneticinizden alın.</small></section></main>;
  return <div className="app"><aside className="sidebar"><div className="brand"><img className="brand-mark small" src="/app-icon.png?v=2" alt="DEĞER GAYRİMENKUL" /><div><b>DEĞER GAYRİMENKUL</b><small>YÖNETİM SİSTEMİ</small></div></div><nav><button className={tab==="dashboard"?"active":""} onClick={()=>setTab("dashboard")}><Home/> Genel Bakış</button><button className={tab==="properties"?"active":""} onClick={()=>{setTab("properties");setSearch("");}}><Building2/> Tüm Portföyler</button>{["Satılık","Kiralık"].map(operation=><div className="nav-group" key={operation}><div className="nav-group-title">{operation}</div>{categoryTypes[operation].map(type=><button key={type} className={tab===`category:${operation}:${type}`?"active":""} onClick={()=>{setTab(`category:${operation}:${type}`);setSearch("");}}><Building2/> <span>{type}</span><span className="nav-count">{properties.filter(p=>p.listing_type===operation&&p.property_type===type).length}</span></button>)}</div>)}<button className={tab==="customers"?"active":""} onClick={()=>setTab("customers")}><Users/> Müşteriler</button>{isAdmin&&<button className={tab==="users"?"active":""} onClick={()=>setTab("users")}><Users/> Kullanıcılar</button>}</nav><div className="side-bottom"><span>{profile?.full_name||session.user.email}</span><small>{profile?.role||"personel"}</small><button onClick={signOut}><LogOut/> Çıkış yap</button></div></aside>
  <main className="content"><header><div><p className="eyebrow">DEĞER GAYRİMENKUL</p><h1>{tab==="dashboard"?"Genel Bakış":tab==="properties"?"Portföy Yönetimi":category?categoryTitle:tab==="users"?"Kullanıcı Yönetimi":"Müşteri Yönetimi"}</h1></div><button className="icon-btn mobile-menu" onClick={signOut}><LogOut/></button></header>
  {error&&<div className="alert">{error}</div>}{notice&&<div className="success" onClick={()=>setNotice("")}>{notice} ×</div>}
  {tab==="dashboard"&&<><div className="stats"><Stat label="Toplam portföy" value={properties.length}/><Stat label="Satılık" value={properties.filter(x=>x.listing_type==="Satılık"&&x.status==="Aktif").length}/><Stat label="Kiralık" value={properties.filter(x=>x.listing_type==="Kiralık"&&x.status==="Aktif").length}/><Stat label="Müşteriler" value={customers.length}/></div><section className="panel"><div className="panel-head"><div><h2>Son eklenen portföyler</h2><p>Portföy kayıtlarının özeti</p></div>{canEdit&&<button className="primary" onClick={()=>openNew("property")}><Plus/> Portföy ekle</button>}</div><PropertyTable canEdit={canEdit} rows={properties.slice(0,6)} money={money} onEdit={x=>openEdit("property",x)} onDelete={x=>remove("properties",x.id)} onShare={shareProperty} canEditItem={canEditItem} canDelete={canManageRecords}/></section></>}
  {(tab==="properties"||category)&&<section className="panel"><div className="panel-head"><div><h2>{category?categoryTitle:"Tüm portföyler"}</h2><p>{category?`${categoryTitle} ilanları — ${filtered.length} kayıt`:"Satılık ve kiralık gayrimenkuller"}</p></div>{canEdit&&<button className="primary" onClick={()=>openNew("property")}><Plus/> Portföy ekle</button>}</div><div className="toolbar"><div className="search"><Search/><input placeholder="Portföy, konum veya tür ara..." value={search} onChange={e=>setSearch(e.target.value)}/></div><button className="secondary" onClick={loadAll}><RefreshCw/> Yenile</button></div><PropertyTable canEdit={canEdit} rows={filtered} money={money} onEdit={x=>openEdit("property",x)} onDelete={x=>remove("properties",x.id)} onShare={shareProperty} canEditItem={canEditItem} canDelete={canManageRecords}/></section>}
  {tab==="customers"&&<section className="panel"><div className="panel-head"><div><h2>Müşteri listesi</h2><p>Alıcı ve kiracı kayıtları</p></div>{canEdit&&<button className="primary" onClick={()=>openNew("customer")}><Plus/> Müşteri ekle</button>}</div><div className="table-wrap"><table><thead><tr><th>Ad Soyad</th><th>Telefon</th><th>Tür</th><th>Bütçe</th>{canEdit&&<th>İşlem</th>}</tr></thead><tbody>{customers.map(c=><tr key={c.id}><td><b>{c.full_name}</b><small>{c.email||""}</small></td><td>{c.phone||"—"}</td><td>{c.customer_type||"—"}</td><td>{money(c.budget)}</td>{canEdit&&<td>{canEditItem(c)&&<button className="row-action" onClick={()=>openEdit("customer",c)}><Pencil/></button>}{canManageRecords&&<button className="row-action danger" onClick={()=>remove("customers",c.id)}><Trash2/></button>}</td>}</tr>)}</tbody></table>{!customers.length&&<div className="empty">Henüz müşteri kaydı yok.</div>}</div></section>}
  {tab==="users"&&isAdmin&&<UserManagement currentUserId={session.user.id}/>}
  </main>
  {shareInfo&&<div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setShareInfo(null)}}><section className="modal" style={{maxWidth:480}}>
    <div className="modal-head"><h2>Müşteriyle paylaş</h2><button className="row-action" onClick={()=>setShareInfo(null)}><X/></button></div>
    <p>{shareInfo.title}</p><p>Bu bağlantı 30 gün geçerlidir. Müşteri yalnızca bu ilanı görebilir.</p>
    <input readOnly value={shareInfo.url} onFocus={e=>e.target.select()} style={{width:"100%",padding:12,marginBottom:16}}/>
    <div className="modal-actions" style={{flexWrap:"wrap"}}>
      <button className="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(shareInfo.url);setNotice("Bağlantı kopyalandı.");}catch{setNotice("Bağlantıyı seçip kopyalayın.");}}}><Copy/> Bağlantıyı kopyala</button>
      <a className="primary" href={"https://wa.me/?text="+encodeURIComponent("DEĞER GAYRİMENKUL - "+shareInfo.title+"\n"+shareInfo.url)} target="_blank" rel="noopener noreferrer" style={{textDecoration:"none",display:"inline-flex",alignItems:"center",padding:"10px 16px",borderRadius:8}}>WhatsApp'ta paylaş</a>
    </div>
  </section></div>}
  {modal&&<div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null)}}><form className="modal" onSubmit={modal==="property"?saveProperty:saveCustomer}><div className="modal-head"><h2>{editing?"Kaydı düzenle":modal==="property"?"Yeni portföy":"Yeni müşteri"}</h2><button type="button" className="row-action" onClick={()=>setModal(null)}><X/></button></div>
  {modal==="property"?<><div className="form-grid"><Field label="İlan başlığı"><input required value={form.title||""} onChange={e=>setForm({...form,title:e.target.value})}/></Field><Field label="Gayrimenkul türü"><select value={form.property_type||"Daire"} onChange={e=>setForm({...form,property_type:e.target.value})}>{formTypes.map(t=><option key={t}>{t}</option>)}</select></Field><Field label="İşlem türü"><select value={form.listing_type||"Satılık"} onChange={e=>{const listing=e.target.value;setForm({...form,listing_type:listing,property_type:categoryTypes[listing].includes(form.property_type)?form.property_type:categoryTypes[listing][0]});}}><option>Satılık</option><option>Kiralık</option></select></Field><Field label="Durum"><select value={form.status||"Aktif"} onChange={e=>setForm({...form,status:e.target.value})}>{["Aktif","Pasif","Satıldı","Kiralandı"].map(t=><option key={t}>{t}</option>)}</select></Field><Field label="Fiyat (₺)"><input type="number" value={form.price??""} onChange={e=>setForm({...form,price:e.target.value})}/></Field><Field label="Metrekare"><input type="number" value={form.area_m2??""} onChange={e=>setForm({...form,area_m2:e.target.value})}/></Field><Field label="İl"><input value={form.city||""} onChange={e=>setForm({...form,city:e.target.value})}/></Field><Field label="İlçe"><input value={form.district||""} onChange={e=>setForm({...form,district:e.target.value})}/></Field><Field label="Mahalle"><input value={form.neighborhood||""} onChange={e=>setForm({...form,neighborhood:e.target.value})}/></Field><Field label="Oda sayısı"><input value={form.rooms||""} onChange={e=>setForm({...form,rooms:e.target.value})}/></Field></div><Field label="Açıklama"><textarea rows="3" value={form.description||""} onChange={e=>setForm({...form,description:e.target.value})}/></Field>
  <div className="photo-section">
    <h3>Portföy fotoğrafları</h3>
    <p>Telefondan veya bilgisayardan en fazla 30 fotoğraf seçebilirsiniz (fotoğraf başına 10 MB).</p>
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
    <small>{(form.photos?.length||0)+queuedPhotos.length} / 30 fotoğraf</small>
  </div>
  <div className="photo-section">
    <h3>Portföy videosu (en fazla 1)</h3>
    <p>MP4, MOV veya WebM · En fazla 40 MB</p>
    <label className="photo-picker"><Plus/> Video seç
      <input type="file" accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm" onChange={chooseVideo} disabled={busy}/>
    </label>
    {videoMessage&&<p role="alert" style={{color:videoMessage.includes("MB")||videoMessage.includes("desteklenmiyor")?"#b91c1c":"inherit"}}>{videoMessage}</p>}
    {queuedVideo?<div><p>{queuedVideo.name} ({(queuedVideo.size/1024/1024).toFixed(1)} MB)</p><LocalVideo file={queuedVideo}/><button className="secondary" type="button" onClick={()=>setQueuedVideo(null)}>Seçimi kaldır</button></div>:
      form.video_path?<div><PrivateVideo path={form.video_path}/><button className="secondary" type="button" onClick={()=>setForm({...form,video_path:null})}>Videoyu kaldır</button></div>:
      <p>Video eklenmedi.</p>}
  </div></>:<><div className="form-grid"><Field label="Ad soyad"><input required value={form.full_name||""} onChange={e=>setForm({...form,full_name:e.target.value})}/></Field><Field label="Telefon"><input value={form.phone||""} onChange={e=>setForm({...form,phone:e.target.value})}/></Field><Field label="E-posta"><input type="email" value={form.email||""} onChange={e=>setForm({...form,email:e.target.value})}/></Field><Field label="Müşteri türü"><select value={form.customer_type||"Alıcı"} onChange={e=>setForm({...form,customer_type:e.target.value})}><option>Alıcı</option><option>Kiracı</option><option>Satıcı</option><option>Ev sahibi</option></select></Field><Field label="Bütçe (₺)"><input type="number" value={form.budget??""} onChange={e=>setForm({...form,budget:e.target.value})}/></Field></div><Field label="Notlar"><textarea rows="3" value={form.notes||""} onChange={e=>setForm({...form,notes:e.target.value})}/></Field></>}
  {error&&<p role="alert" className="error">{error}</p>}
  <div className="modal-actions"><button type="button" className="secondary" onClick={()=>setModal(null)}>Vazgeç</button><button className="primary" disabled={busy}>{busy?"Kaydediliyor...":"Kaydet"}</button></div></form></div>}
  </div>;
}
function Stat({label,value}){return <div className="stat"><span>{label}</span><strong>{value}</strong></div>}
function Field({label,children}){return <label className="field">{label}{children}</label>}
function PropertyTable({rows,money,onEdit,onDelete,onShare,canEdit,canEditItem,canDelete}){return <div className="table-wrap"><table><thead><tr><th>Portföy</th><th>Tür / İşlem</th><th>Konum</th><th>Fiyat</th><th>Durum</th>{canEdit&&<th>İşlem</th>}</tr></thead><tbody>{rows.map(x=><tr key={x.id}><td><div className="property-cell">{x.photos?.length>0&&<PhotoImage path={x.photos[0]}/>}<div><b>{x.title||"Başlıksız portföy"}</b><small>{x.area_m2?`${x.area_m2} m²`:""} {x.rooms||""}</small>{x.photos?.length>0&&<small>{x.photos.length} fotoğraf</small>}</div></div></td><td>{x.property_type||"—"}<small>{x.listing_type||"—"}</small></td><td>{[x.district,x.neighborhood].filter(Boolean).join(" / ")||"—"}</td><td>{money(x.price)}</td><td><span className="status">{x.status||"Aktif"}</span></td>{canEdit&&<td><button className="row-action" title="Müşteriyle paylaş" onClick={()=>onShare(x)}><Share2/></button>{canEditItem(x)&&<button className="row-action" onClick={()=>onEdit(x)}><Pencil/></button>}{canDelete&&<button className="row-action danger" onClick={()=>onDelete(x)}><Trash2/></button>}</td>}</tr>)}</tbody></table>{!rows.length&&<div className="empty">Henüz portföy kaydı yok.</div>}</div>}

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

function PrivateVideo({path}){
  const [src,setSrc]=useState("");
  useEffect(()=>{
    let active=true;setSrc("");
    if(path)supabase.storage.from("property-videos").createSignedUrl(path,3600).then(({data,error})=>{
      if(active&&!error&&data?.signedUrl)setSrc(data.signedUrl);
    });
    return()=>{active=false};
  },[path]);
  return src?<video src={src} controls preload="metadata" playsInline style={{width:"100%",maxWidth:480,borderRadius:8}}/>:<p>Video yükleniyor...</p>;
}
function LocalVideo({file}){
  const [src,setSrc]=useState("");
  useEffect(()=>{if(!file)return;const url=URL.createObjectURL(file);setSrc(url);return()=>URL.revokeObjectURL(url)},[file]);
  return src?<video src={src} controls preload="metadata" playsInline style={{width:"100%",maxWidth:480,borderRadius:8}}/>:null;
}

function PublicSharePage({token}){
  const [data,setData]=useState(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    fetch(shareEndpoint+"?token="+encodeURIComponent(token),{headers:{"apikey":import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}})
      .then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||"İlan açılamadı");return d;})
      .then(d=>{if(active)setData(d);}).catch(e=>{if(active)setError(e.message)});
    return()=>{active=false};
  },[token]);
  const p=data?.property;
  const money=n=>n==null?"Fiyat belirtilmemiş":new Intl.NumberFormat("tr-TR",{style:"currency",currency:"TRY",maximumFractionDigits:0}).format(n);
  return <main style={{minHeight:"100vh",background:"#f6f7fa",padding:"24px 14px",color:"#222"}}>
    <article style={{maxWidth:820,margin:"0 auto",background:"#fff",padding:24,borderRadius:16,boxShadow:"0 3px 22px #0001"}}>
      <header style={{display:"flex",alignItems:"center",gap:12,marginBottom:22,borderBottom:"1px solid #ddd",paddingBottom:16}}>
        <img src="/app-icon.png?v=2" alt="DEĞER GAYRİMENKUL" style={{width:56,height:56,objectFit:"contain"}}/>
        <div><strong>DEĞER GAYRİMENKUL</strong><div style={{fontSize:13,color:"#666"}}>Gayrimenkul portföyü</div></div>
      </header>
      {error?<p role="alert">{error}</p>:!p?<p>İlan yükleniyor...</p>:<>
        <h1 style={{fontSize:26,lineHeight:1.3,marginBottom:8}}>{p.title}</h1>
        <p style={{color:"#666"}}>{[p.listing_type,p.property_type].filter(Boolean).join(" ")} · {[p.city,p.district,p.neighborhood].filter(Boolean).join(" / ")}</p>
        <h2 style={{fontSize:26,margin:"18px 0"}}>{money(p.price)}</h2>
        <div style={{display:"flex",flexWrap:"wrap",gap:10,marginBottom:20}}>
          {p.area_m2&&<span style={{padding:"8px 12px",background:"#f2f2f2",borderRadius:8}}>{p.area_m2} m²</span>}
          {p.rooms&&<span style={{padding:"8px 12px",background:"#f2f2f2",borderRadius:8}}>{p.rooms} oda</span>}
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:10,marginBottom:24}}>
          {(p.photos||[]).map((src,i)=><img key={i} src={src} alt={`Portföy fotoğrafı ${i+1}`} style={{width:"100%",aspectRatio:"4/3",objectFit:"cover",borderRadius:9}}/>)}
        </div>
        {p.video_url&&<section style={{marginBottom:24}}><h3>Portföy videosu</h3><video src={p.video_url} controls preload="metadata" playsInline style={{width:"100%",borderRadius:9}}/></section>}
        {p.description&&<section><h3>Açıklama</h3><p style={{whiteSpace:"pre-wrap",lineHeight:1.7}}>{p.description}</p></section>}
        <footer style={{fontSize:13,color:"#777",borderTop:"1px solid #ddd",paddingTop:16,marginTop:28}}>DEĞER GAYRİMENKUL · Bu sayfa yalnızca paylaşılan ilanı gösterir.</footer>
      </>}
    </article>
  </main>;
}
