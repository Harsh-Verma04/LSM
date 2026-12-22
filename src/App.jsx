import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const URL = import.meta.env.VITE_SUPABASE_URL || '';
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
const configured = URL.startsWith('https://') && KEY && !URL.includes('YOUR-PROJECT-REF') && !KEY.includes('YOUR_SUPABASE');
const supabase = configured ? createClient(URL, KEY) : null;
const STORAGE_KEY = 'lensStockManager.v1';
const TYPES = ['Single Vision','Bifocal','Progressive','Blue Cut','Photochromic','Anti-Glare','Other'];
const powerList = (min,max,step,includeZero=true) => {
  const values=[];
  for(let n=min;n<=max+0.0001;n+=step) {
    if(!includeZero && Math.abs(n)<0.001) continue;
    const v=(Math.abs(n)<0.001?0:n).toFixed(2);
    values.push((n>0?'+':'')+v);
  }
  return values;
};
const SPH = powerList(-20,20,.25);
const CYL = ['0.00',...powerList(-10,10,.25,false)];
const ADD = powerList(.75,4,.25,false);
const blank = {sph:'0.00',cyl:'0.00',addPower:'',type:'',cutType:'Full',qty:1,threshold:2,notes:''};
const toDb = x => ({id:x.id,sph:x.sph,cyl:x.cyl||'',add_power:x.addPower||'',type:x.type,cut_type:x.cutType||'Full',qty:x.qty,threshold:x.threshold,notes:x.notes||''});
const fromDb = x => ({id:x.id,sph:x.sph,cyl:x.cyl||'0.00',addPower:x.add_power||'',type:x.type,cutType:x.cut_type||'Full',qty:x.qty,threshold:x.threshold??2,notes:x.notes||''});
const getStatus = x => x.qty===0?['Out of stock','out']:x.qty<=x.threshold?['Low stock','low']:['In stock','in'];
const powerText = x => `${x.sph} / ${x.cyl||'—'} / ${x.addPower||'—'}`;

export default function App(){
  const [user,setUser]=useState(null), [authLoading,setAuthLoading]=useState(true);
  const [email,setEmail]=useState(''), [password,setPassword]=useState('');
  const [lenses,setLenses]=useState([]), [form,setForm]=useState(blank), [editingId,setEditingId]=useState(null);
  const [filters,setFilters]=useState({sph:'0.00',cyl:'0.00',addPower:'',type:'',cutType:'',stock:'all'});
  const [toast,setToast]=useState(''), [busy,setBusy]=useState(false);
  const notify=msg=>{setToast(msg);window.setTimeout(()=>setToast(''),2600)};
  const setField=(key,value)=>setForm(p=>({...p,[key]:value}));
  const setFilter=(key,value)=>setFilters(p=>({...p,[key]:value}));

  async function loadRemote(offerImport=false){
    const {data,error}=await supabase.from('lens_inventory').select('*').order('sph',{ascending:true});
    if(error) throw error;
    let items=(data||[]).map(fromDb);
    if(offerImport && items.length===0){
      try{
        const cached=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]');
        if(Array.isArray(cached)&&cached.length&&window.confirm(`This device has ${cached.length} locally saved lens entries. Import them into the shared inventory?`)){
          const {error:impErr}=await supabase.rpc('replace_lens_inventory',{items:cached.map(toDb)});
          if(impErr) throw impErr; items=cached; notify('Local inventory imported');
        }
      }catch(e){console.error(e);notify('Could not import this device inventory');}
    }
    setLenses(items); localStorage.setItem(STORAGE_KEY,JSON.stringify(items));
  }
  useEffect(()=>{
    let alive=true;
    async function init(){
      if(!supabase){setAuthLoading(false);return;}
      const {data,error}=await supabase.auth.getSession();
      if(error) notify(error.message);
      if(alive){setUser(data?.session?.user||null);setAuthLoading(false);}
      const {data:listener}=supabase.auth.onAuthStateChange((_event,session)=>{
        if(!alive)return;
        setUser(session?.user||null);
      });
      return ()=>listener.subscription.unsubscribe();
    }
    let cleanup;
    init().then(fn=>{cleanup=fn});
    return ()=>{alive=false;cleanup?.()};
  },[]);
  useEffect(()=>{
    if(!user||!supabase)return;
    let active=true;
    (async()=>{try{await loadRemote(true)}catch(e){if(active)notify(`Inventory could not load: ${e.message}`)}})();
    return ()=>{active=false};
  },[user?.id]);

  const filtered=useMemo(()=>lenses.filter(x=>{
    const [,_cls]=getStatus(x);
    return (!filters.sph||x.sph===filters.sph)&&(!filters.cyl||x.cyl===filters.cyl)&&(!filters.addPower||x.addPower===filters.addPower)&&(!filters.type||x.type===filters.type)&&(!filters.cutType||x.cutType===filters.cutType)&&(filters.stock==='all'||filters.stock===_cls);
  }).sort((a,b)=>a.sph.localeCompare(b.sph,undefined,{numeric:true})),[lenses,filters]);
  const totalQty=lenses.reduce((n,x)=>n+x.qty,0), outCount=lenses.filter(x=>x.qty===0).length;

  async function signIn(e){e.preventDefault();if(!supabase)return;setBusy(true);const {error}=await supabase.auth.signInWithPassword({email:email.trim(),password});setBusy(false);if(error)notify(`Sign in failed: ${error.message}`);}
  async function signUp(){if(!supabase)return;setBusy(true);const {data,error}=await supabase.auth.signUp({email:email.trim(),password});setBusy(false);if(error)notify(`Sign up failed: ${error.message}`);else if(!data.session)notify('Account created. Check your email to confirm, then sign in.');}
  async function signOut(){const {error}=await supabase.auth.signOut();if(error)notify(error.message);}
  function resetForm(){setForm(blank);setEditingId(null);}
  async function saveLens(e){
    e.preventDefault();
    const qty=Number(form.qty),threshold=Number(form.threshold);
    if(!form.sph||!form.type||!Number.isInteger(qty)||qty<0||!Number.isInteger(threshold)||threshold<0){notify('Please select a power, lens type and valid quantity.');return;}
    const item={...form,id:editingId||crypto.randomUUID(),qty,threshold,notes:form.notes.trim()};
    setBusy(true);
    try{
      const result=editingId?await supabase.from('lens_inventory').update(toDb(item)).eq('id',editingId):await supabase.from('lens_inventory').insert(toDb(item));
      if(result.error)throw result.error;
      const next=editingId?lenses.map(x=>x.id===editingId?item:x):[...lenses,item];
      setLenses(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));notify(editingId?'Lens updated':'Lens added');resetForm();
    }catch(err){notify(`Could not save lens: ${err.message||'Supabase error'}`)}
    finally{setBusy(false)}
  }
  function editLens(id){const x=lenses.find(v=>v.id===id);if(!x)return;setForm({...x});setEditingId(id);window.scrollTo({top:0,behavior:'smooth'});}
  async function deleteLens(id){
    const x=lenses.find(v=>v.id===id);if(!x||!window.confirm(`Delete ${powerText(x)} — ${x.type}?`))return;
    try{const {error}=await supabase.from('lens_inventory').delete().eq('id',id);if(error)throw error;const next=lenses.filter(v=>v.id!==id);setLenses(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));if(editingId===id)resetForm();notify('Lens deleted');}
    catch(err){notify(`Could not delete lens: ${err.message}`)}
  }
  function exportCsv(){
    const rows=[['SPH','CYL','Bifocal ADD','Lens type','Full/Cutted','Quantity','Low-stock threshold','Notes'],...lenses.map(x=>[x.sph,x.cyl,x.addPower,x.type,x.cutType,x.qty,x.threshold,x.notes])];
    const csv=rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\\n');
    download(new Blob([csv],{type:'text/csv'}),'lens-inventory.csv');
  }
  function backup(){download(new Blob([JSON.stringify(lenses,null,2)],{type:'application/json'}),'lens-stock-backup.json');}
  async function restore(e){
    const file=e.target.files?.[0];if(!file)return;
    try{
      const data=JSON.parse(await file.text());
      if(!Array.isArray(data)||!data.every(x=>x&&typeof x.sph==='string'&&Number.isInteger(x.qty)&&x.qty>=0&&Number.isInteger(x.threshold??2)&&(x.threshold??2)>=0))throw Error('invalid');
      if(window.confirm('Replace the shared inventory with this backup?')){
        const {error}=await supabase.rpc('replace_lens_inventory',{items:data.map(x=>toDb({...x,threshold:x.threshold??2}))});if(error)throw error;
        const next=data.map(x=>({...x,threshold:x.threshold??2}));setLenses(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));resetForm();notify('Backup restored to shared inventory');
      }
    }catch(err){window.alert(err.message==='invalid'?'This backup file is not valid.':'Could not restore this backup. Check that the database setup is complete.');}
    e.target.value='';
  }
  function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);}
  const Select=({label,value,onChange,options,placeholder})=><label>{label}<select value={value} onChange={e=>onChange(e.target.value)}>{placeholder&&<option value="">{placeholder}</option>}{options.map(v=><option key={v} value={v}>{v}</option>)}</select></label>;

  return <><header><div className="wrap"><h1>Lens Stock Manager</h1><p>Track lens powers, lens types and available quantities.</p></div></header><main className="wrap">
    <section className="panel auth-panel"><h2>{user?'Signed in':'Connect to your shared inventory'}</h2>
      <p className="auth-status">{user?`Connected as ${user.email||'authenticated user'}. Inventory syncs through Supabase.`:'Sign in with your team account to access stock across devices.'}</p>
      {!configured?<p className="config-warning">Supabase is not configured. Add your project URL and publishable key to the .env file, then restart the app.</p>:authLoading?<p>Checking session…</p>:user?<button className="secondary" onClick={signOut}>Sign out</button>:<form onSubmit={signIn}><div className="auth-grid"><label>Email<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>Password<input type="password" autoComplete="current-password" minLength="6" value={password} onChange={e=>setPassword(e.target.value)} required/></label></div><div className="actions"><button className="primary" disabled={busy}>Sign in</button><button type="button" className="secondary" onClick={signUp} disabled={busy}>Create account</button></div></form>}
    </section>
    {user&&<><section className="stats"><div className="stat"><span>Different lens entries</span><strong>{lenses.length}</strong></div><div className="stat"><span>Total pieces in stock</span><strong>{totalQty}</strong></div><div className={`stat ${outCount?'alert':''}`}><span>Out-of-stock entries</span><strong>{outCount}</strong></div></section>
    <section className="panel"><h2>{editingId?'Edit lens details':'Add lens to stock'}</h2><form onSubmit={saveLens}><div className="formgrid">
      <Select label="SPH power" value={form.sph} onChange={v=>setField('sph',v)} options={SPH}/>
      <Select label="CYL power" value={form.cyl} onChange={v=>setField('cyl',v)} options={CYL}/>
      <Select label="Bifocal power (ADD)" value={form.addPower} onChange={v=>setField('addPower',v)} options={ADD} placeholder="No bifocal power"/>
      <Select label="Lens type" value={form.type} onChange={v=>setField('type',v)} options={TYPES} placeholder="Select type"/>
      <Select label="Lens condition" value={form.cutType} onChange={v=>setField('cutType',v)} options={['Full','Cutted']}/>
      <label>Quantity in stock<input type="number" min="0" step="1" value={form.qty} onChange={e=>setField('qty',e.target.value)} required/></label>
      <label>Low-stock alert at<input type="number" min="0" step="1" value={form.threshold} onChange={e=>setField('threshold',e.target.value)}/></label>
      <label>Notes (optional)<input value={form.notes} onChange={e=>setField('notes',e.target.value)} placeholder="Brand, coating, etc."/></label>
    </div><div className="actions"><button className="primary" disabled={busy}>{editingId?'Save changes':'Add lens'}</button>{editingId&&<button type="button" className="secondary" onClick={resetForm}>Cancel edit</button>}</div><p className="hint">Tip: Add each unique power and lens combination as a separate entry. Use quantity 0 when it is not in stock.</p></form></section>
    <section className="panel"><div className="toolbar"><h2>Lens inventory</h2><select className="filter" value={filters.stock} onChange={e=>setFilter('stock',e.target.value)}><option value="all">All stock</option><option value="in">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option></select></div>
      <div className="searchgrid"><Select label="Search SPH" value={filters.sph} onChange={v=>setFilter('sph',v)} options={SPH} placeholder="All SPH powers"/><Select label="Search CYL" value={filters.cyl} onChange={v=>setFilter('cyl',v)} options={CYL} placeholder="All CYL powers"/><Select label="Search bifocal power (ADD)" value={filters.addPower} onChange={v=>setFilter('addPower',v)} options={ADD} placeholder="All bifocal powers"/><Select label="Lens type" value={filters.type} onChange={v=>setFilter('type',v)} options={TYPES} placeholder="All lens types"/><Select label="Lens condition" value={filters.cutType} onChange={v=>setFilter('cutType',v)} options={['Full','Cutted']} placeholder="Full or Cutted"/><div className="clear-wrap"><button type="button" className="secondary full" onClick={()=>setFilters({sph:'',cyl:'',addPower:'',type:'',cutType:'',stock:'all'})}>Clear search filters</button></div></div>
      <div className="tablewrap"><table><thead><tr><th>Power (SPH / CYL / ADD)</th><th>Lens type</th><th>Full / Cutted</th><th>Quantity</th><th>Status</th><th>Notes</th><th>Action</th></tr></thead><tbody>{filtered.map(x=>{const [label,cls]=getStatus(x);return <tr key={x.id} className={x.qty===0?'out-of-stock-row':''}><td className="power">{powerText(x)}</td><td>{x.type}</td><td>{x.cutType}</td><td>{x.qty===0?<span className="zero-qty">0</span>:x.qty}</td><td><span className={`pill ${cls}`}>{label}</span></td><td>{x.notes||'—'}</td><td className="row-actions"><button className="secondary" onClick={()=>editLens(x.id)}>Edit</button><button className="danger" onClick={()=>deleteLens(x.id)}>Delete</button></td></tr>})}</tbody></table>{!filtered.length&&<div className="empty">No matching lenses found.</div>}</div>
    </section><div className="actions bottom-actions"><button className="secondary" onClick={exportCsv}>Export CSV</button><button className="secondary" onClick={backup}>Download backup</button><label className="restore secondary">Restore backup<input type="file" accept=".json,application/json" hidden onChange={restore}/></label></div><p className="hint">Inventory is shared through Supabase. Download backups regularly as an additional safeguard.</p></>}
  </main>{toast&&<div className="toast">{toast}</div>}</>;
}
