import {clone,equal,merge3,read,store,downloadJSON,connectStatus,locked} from './offline-core.js';
const $=id=>document.getElementById(id), bridge=window.cloudBridge;
const status=(t,type)=>connectStatus($('cloudStatus'),t,type);
const uid='VtJgiBrD5ETd3zlakmPtb7Ay0vy1';
const PUBLIC='felix-predicas-offline-public', PRIVATE='felix-predicas-offline-private-'+uid, DRAFT='felix-predicas-offline-draft-'+uid;
let auth,db,ref,binRef,fm,am,stopBin,writing=false,timer,authSeq=0,conflict='',publicKnown=false,privateKnown=false,publicLive=false,privateLive=false;
let published=read(PUBLIC,null),bin=read(PRIVATE,null);
publicKnown=published!==null;privateKnown=bin!==null;
const shared=()=>{const s=bridge.get();return {config:s.config,years:s.years,roles:s.roles||{},periodTopics:s.periodTopics||{}}};
const local=()=>[clone(shared()),clone(bridge.get().trash||{})];
const base=()=>[published?.data??null,bin?.data??null];
const legacy=local();
const draft=()=>read(DRAFT,null);
function show(data,trash){if(data)bridge.apply(data,trash||{});}
function controls(){
 bridge.refresh();$('cloudLogin').hidden=!!auth?.currentUser;$('cloudLogin').disabled=!navigator.onLine||!auth;
 $('cloudLogout').hidden=!auth?.currentUser;$('cloudPublish').hidden=!window.cloudAdmin;
 backup.hidden=!window.cloudAdmin||!draft();
}
const backup=document.createElement('button');backup.textContent='Respaldo pendiente';backup.hidden=true;
backup.onclick=()=>{const d=draft();if(d)downloadJSON('cronograma-pendiente.json',{...d.local[0],trash:d.local[1]})};
$('cloudPublish').insertAdjacentElement('afterend',backup);
const discard=document.createElement('button');discard.textContent='Resolver conflicto';discard.hidden=true;
$('cloudPublish').insertAdjacentElement('afterend',discard);
discard.onclick=()=>{if(!window.cloudAdmin||!draft())return;downloadJSON('cronograma-conflicto.json',{...draft().local[0],trash:draft().local[1]});if(confirm('Se inició la descarga de una copia del borrador. Compruebe que se guardó. ¿Quitar el borrador de esta aplicación y cargar los datos publicados? La copia descargada podrá restaurarse manualmente.')){localStorage.removeItem(DRAFT);conflict='';discard.hidden=true;show(published?.data,bin?.data);controls();refreshStatus()}};
function refreshStatus(){
 const d=draft();
 if(window.cloudAdmin&&conflict){status('Conflicto: borrador conservado. '+conflict,'error');discard.hidden=false;return}
 discard.hidden=true;
 if(window.cloudAdmin&&d){status(navigator.onLine?'Guardado en este dispositivo · pendiente de sincronizar':'Sin conexión · cambios guardados, pendientes de sincronizar','pending');return}
 if(!navigator.onLine){status(publicKnown?'Sin conexión · copia local'+(window.cloudAdmin?' · administrador':' · consulta'):'Sin conexión · datos de base; abra con internet para descargar los publicados','pending');return}
 if(!publicLive||(window.cloudAdmin&&!privateLive)){status(window.cloudAdmin?'Administrador · copia local':'Visitante · consulta local');return}
 if(window.cloudAdmin)status(publicKnown&&published?.data?'Administrador · Datos sincronizados':'Administrador · Listo para primera publicación');
 else status(publicKnown&&published?.data?'Visitante · Datos publicados':'Visitante · Esperando datos publicados');
}
show(published?.data||bridge.initial(),{});
function acceptPublic(value){
 try{store(PUBLIC,{data:value});published={data:value};publicKnown=true}catch(e){published={data:value};publicKnown=true;status('No se pudo guardar la copia local.','error');}
}
function acceptBin(value){try{store(PRIVATE,{data:value});bin={data:value};privateKnown=true}catch(e){bin={data:value};privateKnown=true;status('No se pudo guardar la papelera local.','error');}}
function loadView(){
 if(window.cloudAdmin){const d=draft();if(d)show(d.local[0],d.local[1]);else if(published?.data)show(published.data,bin?.data);else show(legacy[0],legacy[1]);}
 else show(published?.data||bridge.initial(),{});
 controls();refreshStatus();
}
function saveDraft(force=false){
 if(!window.cloudAdmin||!publicKnown||!privateKnown||!auth?.currentUser)return false;
 const current=local(),old=draft();
 if(!force&&!old&&published?.data&&equal(current,[published.data,bin?.data||{}]))return false;
 try{store(DRAFT,{base:old?.base??base(),local:current});backup.hidden=false;return true}catch(e){status('No hay espacio para guardar cambios. Descargue un respaldo ahora.','error');downloadJSON('cronograma-respaldo.json',{...current[0],trash:current[1]});return false}
}
async function publish(){
 if(!window.cloudAdmin||writing||!navigator.onLine||!fm||!publicKnown||!privateKnown||conflict||!draft())return;
 writing=true;
 try{await locked('felix-cronograma-sync',async()=>{
  const sent=draft();if(!sent||auth.currentUser?.uid!==uid)return;
  if(sent.local.some(x=>new TextEncoder().encode(JSON.stringify(x)).length>850000))throw Error('El documento excede el tamaño permitido por Firebase.');
  const result=await fm.runTransaction(db,async tx=>{
   const [a,b]=await Promise.all([tx.get(ref),tx.get(binRef)]);
   const remote=[a.exists()?JSON.parse(a.data().data):null,b.exists()?JSON.parse(b.data().data):null];
   // El servidor puede no tener papelera aún; objetos vacíos son el valor lógico.
   const normalized=[sent.base[0],sent.base[1]??{}],server=[remote[0],remote[1]??{}];
   const merged=sent.local.map((v,i)=>merge3(normalized[i],v,server[i],i?'papelera':'cronograma'));
   if(merged.some(x=>new TextEncoder().encode(JSON.stringify(x)).length>850000))throw Error('El documento combinado excede el tamaño permitido por Firebase.');
   tx.set(ref,{data:JSON.stringify(merged[0]),updatedAt:fm.serverTimestamp()});
   tx.set(binRef,{data:JSON.stringify(merged[1])});return merged;
  });
  acceptPublic(result[0]);acceptBin(result[1]);publicLive=true;privateLive=true;
  const next=draft();
  if(next&&equal(next.local,sent.local))localStorage.removeItem(DRAFT);
  else if(next){store(DRAFT,{base:result,local:next.local.map((v,i)=>merge3(sent.local[i],v,result[i],i?'papelera':'cronograma'))});}
  if(window.cloudAdmin)loadView();
 });
 }catch(e){if(e.code==='felix-conflict'){conflict=e.message;refreshStatus()}else{status('Pendiente: '+(e.code||e.message)+' · borrador conservado','pending')}}
 finally{writing=false;}
}
window.cloudChanged=()=>{if(saveDraft()){refreshStatus();clearTimeout(timer);timer=setTimeout(publish,500)}};
$('cloudLogin').onclick=()=>{if(!navigator.onLine)return alert('Conéctese para iniciar una sesión nueva.');$('cloudError').textContent='';$('cloudDialog').showModal()};
$('cloudCancel').onclick=()=>$('cloudDialog').close();
$('cloudForm').onsubmit=async e=>{e.preventDefault();if(!auth||!navigator.onLine)return;try{const result=await am.signInWithEmailAndPassword(auth,$('cloudEmail').value,$('cloudPassword').value);if(result.user.uid!==uid){await am.signOut(auth);throw Error('Cuenta no autorizada')}$('cloudDialog').close()}catch(e){$('cloudError').textContent='No se pudo ingresar. Verifica tus datos.'}finally{$('cloudPassword').value=''}};
$('cloudLogout').onclick=async()=>{if(draft()&&!confirm('Los cambios pendientes permanecen en este dispositivo. Se sincronizarán al entrar nuevamente con esta cuenta. ¿Cerrar sesión?'))return;clearTimeout(timer);await am.signOut(auth)};
$('cloudPublish').onclick=()=>{if(conflict){alert('Resuelve el conflicto antes de publicar.');return}if(!confirm('¿Guardar y sincronizar los cronogramas actuales para todos los visitantes?'))return;saveDraft(true);refreshStatus();publish()};
window.addEventListener('offline',()=>{publicLive=false;privateLive=false;controls();refreshStatus()});window.addEventListener('online',()=>{controls();refreshStatus();publish()});
window.addEventListener('storage',e=>{if(e.key===DRAFT&&!writing&&window.cloudAdmin){loadView();publish()}});
setInterval(()=>{if(navigator.onLine&&!conflict)publish()},12000);
try{
 const root='https://www.gstatic.com/firebasejs/13.4.0/';
 const appmod=await import(root+'firebase-app.js');am=await import(root+'firebase-auth.js');fm=await import(root+'firebase-firestore.js');
 const app=appmod.initializeApp({apiKey:'AIzaSyBgNGkQgrmTgoASxNWDTy5Bh52RdCmh_iU',authDomain:'cronograma-de-predicas-9bb8f.firebaseapp.com',projectId:'cronograma-de-predicas-9bb8f',storageBucket:'cronograma-de-predicas-9bb8f.firebasestorage.app',messagingSenderId:'323391358551',appId:'1:323391358551:web:18bad7acc595f93cf84512'});
 auth=am.getAuth(app);db=fm.initializeFirestore(app,{localCache:fm.persistentLocalCache({tabManager:fm.persistentMultipleTabManager()})});
 ref=fm.doc(db,'cronogramas','publicado');binRef=fm.doc(db,'papelera','privada');
 function eligible(){window.cloudAdmin=auth.currentUser?.uid===uid&&publicKnown&&privateKnown;loadView();if(window.cloudAdmin)publish()}
 am.onAuthStateChanged(auth,user=>{
  ++authSeq;if(stopBin)stopBin();stopBin=null;window.cloudAdmin=false;conflict='';
  if(user?.uid===uid){const seq=authSeq;
   stopBin=fm.onSnapshot(binRef,{includeMetadataChanges:true},snap=>{if(seq!==authSeq)return;privateLive=!snap.metadata.fromCache;if(!snap.metadata.fromCache||snap.exists()){acceptBin(snap.exists()?JSON.parse(snap.data().data):null);eligible()}},e=>{window.cloudAdmin=false;status('No se pudo verificar acceso: '+e.code,'error');controls()});
   eligible();
  }else{loadView()}
 });
 fm.onSnapshot(ref,{includeMetadataChanges:true},snap=>{
  if(snap.metadata.hasPendingWrites)return;
  publicLive=!snap.metadata.fromCache;if(snap.metadata.fromCache&&!snap.exists()&&!publicKnown)return;
  try{acceptPublic(snap.exists()?JSON.parse(snap.data().data):null);eligible()}catch(e){status('Error al leer los datos publicados','error')}
 },e=>status('No se pudo consultar Firebase: '+e.code,'pending'));
}catch(e){status('Consulta local · no se pudo sincronizar. Vuelva a abrir con internet.','pending');controls();}
