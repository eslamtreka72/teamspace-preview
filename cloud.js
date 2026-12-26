/* Creativity Team — shared mode (Firebase Auth + Firestore + attachments)
   Loads after the page script. Everything here is additive: if Firebase cannot be
   reached, the page stays exactly as v14 and runs on local storage. */
(function(){
'use strict';
var FBCONFIG={
  apiKey:"AIzaSyCtiRH0euBksNt6bhqVBnjC0_Fg32-RHaI",
  authDomain:"learning-plan-sync-bc582.firebaseapp.com",
  projectId:"learning-plan-sync-bc582",
  storageBucket:"learning-plan-sync-bc582.firebasestorage.app",
  messagingSenderId:"1036327395624",
  appId:"1:1036327395624:web:0e99f1f1efab3ee626f01d"
};
var SDK="./";
var TEAM="teams/creativity";
var BUILD="v75";
var BUILD_ID="b75-1902";
var recDeferred=false;
var connState="checking";
var connReason="";
var MAX_FILE=2*1024*1024;
var CHUNK_BYTES=700000;
var DISMISS_KEY="teamspace.auth.dismissed.v1";

var auth=null,db=null,fbauth=null,fbstore=null;
var mode="local";            // local | cloud | offline
var user=null;
var cloudGoals={},cloudMsgs={},pendingCloudMsgs={};
var unsubMsgs=null,unsubGoals=null,unsubMember=null;
var feedCache={};            // fileId -> objectURL
var localFiles={};           // demo-mode attachments (this session)
var pendingAttachment=null;
var authBusy=false,authMode="signin",authOpen=false,authResolved=false,sawSignedIn=false,authSlow=false;
var T={start:0,sdk:0,auth:0,chip:0,chipEarly:0,data:0,token:0,sw:0,gnet:null,skew:null,listener:0,ifrCreate:null,ifrLoad:null,ifrErr:null,ifrSrc:"",idbStart:null,idbEnd:null,idbFound:null,idbKey:"",cacheHit:null,state:""};
var idbUser=null;try{T.start=Math.round(performance.now());}catch(e){}
var IDKEY="ct_identity_v1",cachedId=null;
try{var _ci=localStorage.getItem(IDKEY);if(_ci)cachedId=JSON.parse(_ci);T.cacheHit=!!cachedId;}catch(e){T.cacheHit=false;}
if(!cachedId&&window.__ctId&&window.__ctId.name){cachedId={uid:window.__ctId.uid||"",name:window.__ctId.name};T.cacheHit=true;}
/* v59: the last thread each project showed, so the chat reads before Firebase answers */
/* ---------- notifications (v60) ---------- */
var BELLKEY="ct_bell_v1";
var PUSH_PUBLIC_KEY="BFoJq7nb9AaBojOOFwf9ZXkO_wInXVVQonvU1jEwkT0s9GRt8e6xkyaNXOMXX3LoD9Ic01u84Qv50K-Y3kVUjTA";
var NOTIF_ICON="./ct-icon-192.png";
var PUSH_ENDPOINT="https://teamspace-push.eslamtreka4.workers.dev/notify";            /* the deployed Worker URL, set once it exists */
var MAX_SUBS=5;
var notifiedIds={};
var pageStartAt=Date.now();
function bellWanted(){try{return localStorage.getItem(BELLKEY)==="1";}catch(e){return false;}}
function setBellWanted(v){try{if(v)localStorage.setItem(BELLKEY,"1");else localStorage.removeItem(BELLKEY);}catch(e){}}
var HIDEKEY="ct_hide_content_v1";
function hideContent(){try{return localStorage.getItem(HIDEKEY)==="1";}catch(e){return false;}}
function setHideContent(v){try{if(v)localStorage.setItem(HIDEKEY,"1");else localStorage.removeItem(HIDEKEY);}catch(e){}}
function notifBody(m){
  if(hideContent())return L("رسالة جديدة في Creativity Team","New message in Creativity Team");
  var raw=String((m&&m.text)||"").replace(/[\u2063\u200b]/g," ").replace(/\s+/g," ").trim();
  if(raw)return raw.length>60?raw.slice(0,60)+"…":raw;
  var a=(m&&m.attachment)||null;
  if(a){
    var ty=String(a.type||""),nm=String(a.name||"");
    if(/^image\//i.test(ty))return L("بعت صورة 📷","Sent a photo 📷");
    if(/^audio\//i.test(ty)||/\.(webm|m4a|mp3|ogg|oga)$/i.test(nm))return L("بعت فويس 🎤","Sent a voice note 🎤");
    if(/^video\//i.test(ty))return L("بعت فيديو 🎬","Sent a video 🎬");
    return L("بعت ملف 📎","Sent a file 📎");
  }
  return L("رسالة جديدة في Creativity Team","New message in Creativity Team");
}
async function syncHideFlag(){
  try{
    if(!db||!user||!navigator.serviceWorker)return;
    var reg=await navigator.serviceWorker.ready;
    var sub=await reg.pushManager.getSubscription();
    if(sub)await savePushSubscription(sub);
  }catch(e){}
}
function notifPermission(){try{return (typeof Notification!=="undefined")?Notification.permission:"unsupported";}catch(e){return "unsupported";}}
function bellReady(){return notifPermission()==="granted"&&bellWanted();}
function isStandalone(){
  try{
    if(window.navigator.standalone===true)return true;
    return !!(window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches);
  }catch(e){return false;}
}
/* v64: say what actually happened. A granted permission is not a stored subscription:
   on iOS a Safari tab cannot subscribe at all, so the bell used to say "on" with
   nothing saved and no notification could ever arrive. */
function pushFailedHint(){
  var ios=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
  if(ios&&!isStandalone())
    return L("الإشعارات على الآيفون بتشتغل بس بعد إضافة الصفحة للشاشة الرئيسية: زر المشاركة ← «إضافة إلى الشاشة الرئيسية»، وبعدين افتحها من الأيقونة ودوس الجرس تاني.","On iPhone notifications only work once the page is on the Home Screen: Share → Add to Home Screen, then open it from the icon and tap the bell again.");
  return L("الإشعارات مش اشتغلت على المتصفح ده. جرّب تفتح الصفحة من جديد وتدوس الجرس.","Notifications did not start in this browser. Reopen the page and tap the bell again.");
}
function turnBellOn(){
  enablePush().then(function(ok){
    if(ok){setBellWanted(true);loud(L("التنبيهات اتفعّلت","Notifications are on"));}
    else{setBellWanted(false);loud(pushFailedHint());}
    paintBell();
  });
}
function paintBell(){
  var b=$("bellBtn");if(!b)return;
  var p=notifPermission();
  var on=(p==="granted"&&bellWanted());
  b.classList.toggle("on",on);
  b.classList.toggle("blocked",p==="denied");
  b.setAttribute("aria-pressed",on?"true":"false");
  var label=on?L("التنبيهات مفعّلة","Notifications on")
        :(p==="denied"?L("التنبيهات مقفولة من المتصفح","Notifications blocked by the browser")
        :L("تشغيل التنبيهات","Turn on notifications"));
  b.setAttribute("aria-label",label);
  b.title=label;
}
function bellHint(){
  var ios=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
  return ios
    ? L("الإشعارات مقفولة. على الآيفون: الإعدادات ← الإشعارات ← Creativity Team ← السماح. ولو الصفحة مش على الشاشة الرئيسية، ضيفها الأول من سفاري.","Notifications are blocked. On iPhone: Settings → Notifications → Creativity Team → Allow. If the page is not on the Home Screen, add it from Safari first.")
    : L("الإشعارات مقفولة من المتصفح. اضغط أيقونة القفل جنب العنوان ← الإشعارات ← السماح، وبعدها أعد تحميل الصفحة.","Notifications are blocked. Open the padlock by the address → Notifications → Allow, then reload the page.");
}
function urlBase64ToUint8Array(s){
  var pad="=".repeat((4-s.length%4)%4);
  var b=(s+pad).replace(/-/g,"+").replace(/_/g,"/");
  var raw=atob(b),out=new Uint8Array(raw.length);
  for(var i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
  return out;
}
function subDocId(uid,endpoint){
  var hash="";
  try{ hash=btoa(unescape(encodeURIComponent(String(endpoint||"")))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""); }catch(e){ hash=String(endpoint||""); }
  hash=hash.replace(/[^A-Za-z0-9_-]/g,"").slice(-64);
  return String(uid)+"-"+hash;
}
async function pruneSubscriptions(){
  try{
    if(!db||!user)return;
    var snap=await db.collection(TEAM+"/pushsubs").where("uid","==",user.uid).get();
    var docs=snap.docs.slice().sort(function(a,b){return (tsOf(b.data().at)||0)-(tsOf(a.data().at)||0);});
    var drop=docs.slice(MAX_SUBS);
    for(var i=0;i<drop.length;i++){ try{await drop[i].ref.delete();}catch(e){} }
  }catch(e){}
}
async function savePushSubscription(sub){
  try{
    if(!db||!user)return false;
    var j=(sub&&sub.toJSON)?sub.toJSON():{endpoint:sub&&sub.endpoint,keys:{}};
    var id=subDocId(user.uid,j.endpoint);
    await db.collection(TEAM+"/pushsubs").doc(id).set({endpoint:j.endpoint,keys:j.keys||{},uid:user.uid,name:displayName()+(hideContent()?"\u2063h":""),at:stamp(),ua:String(navigator.userAgent).slice(0,140)});
    pruneSubscriptions();
    return true;
  }catch(e){return false;}
}
function pingPush(pid,mid){
  try{
    if(!PUSH_ENDPOINT||!mid||!user||!user.getIdToken)return;
    user.getIdToken().then(function(tok){
      return fetch(PUSH_ENDPOINT,{method:"POST",mode:"cors",keepalive:true,
        headers:{"Content-Type":"application/json","Authorization":"Bearer "+tok},
        body:JSON.stringify({pid:pid,mid:mid})});
    }).catch(function(){});
  }catch(e){}
}
async function enablePush(){
  try{
    if(!PUSH_PUBLIC_KEY)return false;
    if(!navigator.serviceWorker||!window.PushManager)return false;
    var reg=await navigator.serviceWorker.ready;
    var sub=await reg.pushManager.getSubscription();
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(PUSH_PUBLIC_KEY)});
    return await savePushSubscription(sub);
  }catch(e){return false;}
}
function toggleBell(){
  var p=notifPermission();
  if(p==="unsupported"){loud(L("المتصفح ده مش بيدعم الإشعارات.","This browser does not support notifications."));return;}
  if(p==="denied"){loud(bellHint());return;}
  if(p==="granted"){
    var on=!bellWanted();
    if(on){turnBellOn();return;}
    setBellWanted(false);paintBell();
    loud(L("التنبيهات اتقفلت","Notifications are off"));
    return;
  }
  try{
    Notification.requestPermission().then(function(res){
      if(res==="granted"){turnBellOn();}
      else if(res==="denied")loud(bellHint());
      paintBell();
    }).catch(function(){paintBell();});
  }catch(e){loud(bellHint());}
}
async function showMessageNotification(pid,m){
  var title=(m&&m.authorName)?m.authorName:L("عضو في التيم","A team member");
  var body=notifBody(m);
  var opts={body:body,icon:NOTIF_ICON,badge:NOTIF_ICON,tag:"msg-"+((m&&m.id)||"team"),renotify:true,data:{pid:pid||null,mid:(m&&m.id)||null,url:location.href}};
  try{
    if(navigator.serviceWorker&&navigator.serviceWorker.ready){
      var reg=await Promise.race([navigator.serviceWorker.ready,new Promise(function(res){setTimeout(function(){res(null);},1500);})]);
      if(reg&&reg.showNotification){await reg.showNotification(title,opts);return true;}
    }
  }catch(e){}
  try{ new Notification(title,opts); return true; }catch(e){ return false; }
}
function maybeNotify(pid,list){
  try{
    if(!bellReady()||!document.hidden||!list||!list.length)return;
    for(var i=0;i<list.length;i++){
      var m=list[i];
      if(!m||!m.id||notifiedIds[m.id])continue;
      notifiedIds[m.id]=1;
      if(user&&m.authorUid===user.uid)continue;
      var at=tsOf(m.createdAt);
      if(at&&at<pageStartAt-5000)continue;
      showMessageNotification(pid,m);
    }
  }catch(e){}
}
function FEEDKEY(pid){return "ct_feed_"+pid+"_v1";}
function saveFeedCache(pid,rows){try{localStorage.setItem(FEEDKEY(pid),JSON.stringify(rows.slice(-30)));}catch(e){}}
function readFeedCache(pid){try{var a=JSON.parse(localStorage.getItem(FEEDKEY(pid))||"[]");return Array.isArray(a)?a:[];}catch(e){return [];}}
function paintCachedFeed(pid){
  var f=$("feed");if(!f||!pid)return false;
  if(f.querySelector(".msg"))return false;
  var rows=readFeedCache(pid);if(!rows.length)return false;
  f.innerHTML="";
  rows.forEach(function(r){
    var wrap=el("div","msg "+(r.mine?"me":"agent"));
    var memberId=memberForUid(r.uid,r.name);
    var av=memberId?createAvatar(memberId,"av"):el("div","av",String(r.name||"?").slice(0,1).toUpperCase());
    var holder=el("div");var b=el("div","bubble");
    var nm=el("div","name",r.label||r.name||"—");nm.setAttribute("dir","auto");
    b.appendChild(nm);
    if(r.text){var tx=el("span");tx.setAttribute("dir","auto");tx.textContent=r.text;b.appendChild(tx);}
    holder.appendChild(b);wrap.append(av,holder);f.appendChild(wrap);
  });
  f.scrollTop=f.scrollHeight;
  return true;
}

function L(ar,en){return (typeof lang!=="undefined"&&lang==="en")?en:ar;}
function $(id){return document.getElementById(id);}
function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
/* v66: a network failure now says which network failed. The sign-in call goes to
   identitytoolkit.googleapis.com; if that host is blocked (ad blocker, DNS filter,
   VPN, firewall) the SDK only reports "network-request-failed" and the user cannot
   tell it apart from a wrong password. */
var lastNetProbe=null;
function probeAuthHost(cb){
  var t0=Date.now();
  fetch("https://identitytoolkit.googleapis.com/",{mode:"no-cors",cache:"no-store"})
  .then(function(){lastNetProbe={ok:true,ms:Date.now()-t0};cb&&cb(lastNetProbe);})
  .catch(function(e){lastNetProbe={ok:false,ms:Date.now()-t0,err:String(e&&e.message||e)};cb&&cb(lastNetProbe);});
}
function netDetail(){
  if(!lastNetProbe)return "";
  return lastNetProbe.ok
    ? L(" · الشبكة بتوصل لسيرفر الدخول، فالطلب نفسه اللي فشل."," · The network reaches the sign-in server, so the request itself failed.")
    : L(" · جهازك مش قادر يوصل لسيرفر الدخول (identitytoolkit) — ده مانع إعلانات أو فلتر شبكة أو VPN."," · This device cannot reach the sign-in server (identitytoolkit) — that is an ad blocker, a DNS filter or a VPN.");
}
function showAuthError(err,extra){
  var code=(err&&(err.code||err.message))||"";
  var base=errText(err);
  if(code.indexOf("network-request-failed")>=0||code.indexOf("unavailable")>=0){
    setAuthError(base+" · "+code);
    probeAuthHost(function(){ setAuthError(base+" · "+code+netDetail()); });
    return;
  }
  setAuthError(base+(extra||"")+" · "+code);
}
function errText(err){
  var code=(err&&(err.code||err.message))||"";
  if(code.indexOf("invalid-credential")>=0||code.indexOf("wrong-password")>=0||code.indexOf("user-not-found")>=0||code.indexOf("invalid-login")>=0)
    return L("الإيميل أو الباسورد غلط.","Wrong email or password.");
  if(code.indexOf("email-already-in-use")>=0)
    return L("الإيميل ده معمول بيه حساب بالفعل — جرّب تدخل بدل ما تعمل حساب.","That email already has an account — sign in instead.");
  if(code.indexOf("weak-password")>=0)
    return L("الباسورد ضعيف — لازم ٦ حروف على الأقل.","Weak password — at least 6 characters.");
  if(code.indexOf("invalid-email")>=0)
    return L("الإيميل مش مظبوط.","That email is not valid.");
  if(code.indexOf("missing-password")>=0||code.indexOf("missing-email")>=0)
    return L("اكتب الإيميل والباسورد.","Enter the email and the password.");
  if(code.indexOf("too-many-requests")>=0)
    return L("محاولات كتير — استنى شوية وجرّب تاني.","Too many attempts — wait a moment and try again.");
  if(code.indexOf("network-request-failed")>=0||code.indexOf("unavailable")>=0)
    return L("مش قادرين نوصل لفايربيز — جرّب تاني.","Cannot reach Firebase — try again.");
  if(code.indexOf("permission-denied")>=0)
    return L("الحساب ده مش عضو في التيم — مش مسموح له يقرا أو يكتب هنا.","This account is not a team member — it cannot read or write here.");
  if(code.indexOf("unauthorized")>=0)
    return L("محتاج تدخل بحساب الأول.","Sign in first.");
  return L("حصلت مشكلة: ","Something went wrong: ")+code;
}
function loud(msg){ if(typeof showToast==="function") showToast(msg); else if(typeof showRecordingStatus==="function") showRecordingStatus(msg); }
function loadScript(src){
  return new Promise(function(res,rej){
    var s=document.createElement("script");
    s.src=src;s.async=true;
    var done=false;
    s.onload=function(){if(!done){done=true;res();}};
    s.onerror=function(){if(!done){done=true;rej(new Error("failed "+src));}};
    document.head.appendChild(s);
    setTimeout(function(){if(!done){done=true;rej(new Error("timeout "+src));}},9000);
  });
}

/* ---------- auth screen ---------- */
function buildAuthUI(){
  var wrap=el("div","auth-wrap");wrap.id="authWrap";wrap.hidden=true;
  var card=el("div","auth-card");
  card.innerHTML=
    '<div class="auth-logo">Creativity <b>Team</b></div>'+
    '<h2 id="authTitle">تسجيل الدخول</h2>'+
    '<p class="auth-sub" id="authSub">ادخل بحسابك عشان الشات والأهداف تبقى مشتركة مع التيم.</p>'+
    '<button class="auth-google" id="authGoogle" type="button"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.8 6.1C12.3 13.3 17.6 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-2.8-.4-4.1H24v8.4h12.5c-.3 2.1-1.6 5.2-4.6 7.3l7.6 5.9c4.5-4.2 6.6-10.3 6.6-17.5Z"/><path fill="#FBBC05" d="M10.4 28.7A14.6 14.6 0 0 1 9.6 24c0-1.6.3-3.2.8-4.7l-7.8-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.8-6.1Z"/><path fill="#34A853" d="M24 48c6.2 0 11.4-2 15.5-5.6l-7.6-5.9c-2 1.4-4.7 2.4-7.9 2.4-6.4 0-11.7-3.8-13.6-9.2l-7.8 6.1C6.5 42.6 14.6 48 24 48Z"/></svg><span>'+L("الدخول بجوجل","Continue with Google")+'</span></button>'+
    '<div class="auth-divider"><span>'+L("أو","or")+'</span></div>'+
    '<label class="auth-label" for="authEmail">الإيميل</label>'+
    '<input id="authEmail" name="email" class="auth-input" type="email" inputmode="email" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" dir="ltr" placeholder="name@example.com">'+
    '<div id="authPassWrap"><label class="auth-label" for="authPass">الباسورد</label>'+
    '<input id="authPass" name="password" class="auth-input" type="password" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" dir="ltr" placeholder="••••••••"></div>'+
    '<div class="auth-error" id="authError" role="alert"></div>'+
    '<div class="auth-info" id="authInfo" role="status"></div>'+
    '<button class="auth-submit" id="authSubmit" type="button">دخول</button>'+
    '<button class="auth-link" id="authForgot" type="button">نسيت كلمة المرور؟</button>'+
    '<div class="auth-switch"><span id="authSwitchText">مالكش حساب؟</span> <button id="authSwitch" type="button">اعمل حساب جديد</button></div>'+
    '<button class="auth-skip" id="authSkip" type="button">المتابعة بدون حساب (وضع تجريبي)</button>'+
    '<p class="auth-note build-line" id="authBuild">'+L("الإصدار ","Build ")+BUILD+' · '+BUILD_ID+'</p>'+
    '<p class="auth-note" id="authNote">الباسورد مش بيتحفظ في الصفحة ولا بيتبعت لحد — فايربيز بس اللي بيشوفه.</p>';
  wrap.appendChild(card);document.body.appendChild(wrap);
  wrap.addEventListener("click",function(e){if(e.target===wrap)closeAuth();});
  $("authSubmit").addEventListener("click",submitAuth);
  // Sign-up is closed on this page: the card only signs in existing accounts.
  $("authSwitch").addEventListener("click",function(){ authMode="signin"; paintAuth(); });
  $("authGoogle").addEventListener("click",googleSignIn);
  $("authForgot").addEventListener("click",function(){
    authMode=authMode==="reset"?"signin":"reset";paintAuth();
    var f=authMode==="reset"?$("authEmail"):$("authEmail");if(f)f.focus();
  });
  $("authSkip").addEventListener("click",function(){
    try{localStorage.setItem(DISMISS_KEY,"1");}catch(e){}
    closeAuth();
    if(typeof showToast==="function")showToast(L("شغال في الوضع التجريبي — الرسايل محلية بس","Demo mode — messages stay on this device"));
  });
  $("authPass").addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();submitAuth();}});
  $("authEmail").addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();$("authPass").focus();}});
}
function paintAuth(){
  var signup=false,reset=authMode==="reset";
  $("authTitle").textContent=reset?L("استعادة كلمة المرور","Reset password"):signup?L("إنشاء حساب","Create account"):L("تسجيل الدخول","Sign in");
  $("authSub").textContent=reset
    ? L("اكتب إيميلك وهنبعتلك رسالة فيها لينك تغيّر منه الباسورد.","Enter your email and we will send you a link to change your password.")
    : signup?L("اعمل حسابك بإيميل وباسورد، وبعد كده الشات والأهداف تبقى مشتركة.","Create your account with an email and password; the chat and goals become shared.")
    :L("ادخل بحسابك عشان الشات والأهداف تبقى مشتركة مع التيم.","Sign in so the chat and goals are shared with the team.");
  $("authSubmit").textContent=reset?L("ابعت لينك الاستعادة","Send reset link"):signup?L("إنشاء الحساب","Create account"):L("دخول","Sign in");
  $("authSwitchText").textContent=signup?L("عندك حساب؟","Have an account?"):L("مالكش حساب؟","No account yet?");
  $("authSwitch").textContent=signup?L("ادخل من هنا","Sign in"):L("اعمل حساب جديد","Create account");
  $("authSwitch").parentNode.style.display="none";
  $("authPassWrap").style.display=reset?"none":"";
  $("authGoogle").style.display=reset?"none":"";
  var gd=document.querySelector(".auth-divider");if(gd)gd.style.display=reset?"none":"";
  $("authForgot").textContent=reset?L("رجوع لتسجيل الدخول","Back to sign in"):L("نسيت كلمة المرور؟","Forgot password?");
  $("authPass").setAttribute("autocomplete",signup?"new-password":"current-password");
  $("authError").textContent="";
  $("authInfo").textContent="";
}
function openAuth(which){
  authMode=which||"signin";
  paintAuth();$("authWrap").hidden=false;authOpen=true;
  // deliberately no autofocus: a programmatic focus can stop iOS offering to save the login
}
function closeAuth(){var w=$("authWrap");if(w)w.hidden=true;authOpen=false;var p=$("authPass");if(p)p.value="";}
function setAuthError(msg){var e=$("authError");if(e)e.textContent=msg||"";}
function authErrorText(err){
  var code=(err&&(err.code||err.message))||"";
  if(code.indexOf("wrong-password")>=0||code.indexOf("invalid-credential")>=0)
    return L("الباسورد الحالي غلط.","The current password is wrong.");
  if(code.indexOf("weak-password")>=0)
    return L("الباسورد الجديد ضعيف — لازم ٦ حروف على الأقل.","The new password is weak — at least 6 characters.");
  if(code.indexOf("too-many-requests")>=0)
    return L("محاولات كتير — استنى شوية وجرب تاني.","Too many attempts — wait a moment and try again.");
  if(code.indexOf("network-request-failed")>=0||code.indexOf("unavailable")>=0)
    return L("مش قادرين نوصل لفايربيز — جرّب تاني.","Cannot reach Firebase — try again.");
  return errText(err);
}
/* v65: "cannot reach Firebase" used to mean "the SDK has not finished loading yet".
   Wait for it, and load it again if it really is missing, before reporting a problem. */
async function ensureAuth(){
  if(fbauth)return fbauth;
  try{
    if(!window.firebase){
      await loadScript(SDK+"firebase-app-compat.11.0.2.js");
      await Promise.all([loadScript(SDK+"firebase-auth-compat.11.0.2.js"),loadScript(SDK+"firebase-firestore-compat.11.0.2.js")]);
    }
    if(!window.firebase||!firebase.initializeApp)return null;
    try{ if(!firebase.apps||!firebase.apps.length)firebase.initializeApp(FBCONFIG); }catch(e){}
    fbauth=firebase.auth();
    if(!db){try{fbstore=firebase.firestore();db=fbstore;}catch(e){}}
    return fbauth;
  }catch(e){
    try{console.warn("[teamspace] auth retry failed:",e&&e.message);}catch(e2){}
    return null;
  }
}
function authNotLoaded(){return L("مكتبة فايربيز مش اتحملت على الصفحة دي — حدّث الصفحة وجرّب تاني.","Firebase did not load on this page — reload it and try again.");}
async function googleSignIn(){
  if(authBusy)return;
  if(!fbauth){
    setAuthError(L("بنجهز الاتصال بفايربيز…","Connecting to Firebase…"));
    if(!await ensureAuth()){setAuthError(authNotLoaded());return;}
  }
  if(!window.firebase||!firebase.auth.GoogleAuthProvider){setAuthError(L("الدخول بجوجل مش متاح دلوقتي.","Google sign-in is unavailable right now."));return;}
  authBusy=true;setAuthError("");$("authInfo").textContent="";
  var provider=new firebase.auth.GoogleAuthProvider();
  fbauth.signInWithPopup(provider).then(function(){authBusy=false;closeAuth();}).catch(function(err){
    var code=(err&&(err.code||err.message))||"";
    if(code.indexOf("popup-blocked")>=0||code.indexOf("operation-not-supported")>=0||code.indexOf("web-storage-unsupported")>=0){
      setAuthError(L("المتصفح منع النافذة — بنحوّلك لصفحة جوجل.","The browser blocked the popup — taking you to Google instead."));
      fbauth.signInWithRedirect(provider).catch(function(e2){authBusy=false;setAuthError(authErrorText(e2));});
      return;
    }
    authBusy=false;
    if(code.indexOf("popup-closed-by-user")>=0||code.indexOf("cancelled-popup-request")>=0)
      setAuthError(L("اتلغى الدخول بجوجل.","Google sign-in was cancelled."));
    else if(code.indexOf("account-exists-with-different-credential")>=0)
      setAuthError(L("الإيميل ده مسجل بطريقة دخول تانية — جرّب بالإيميل والباسورد.","That email is registered with another sign-in method — use email and password."));
    else showAuthError(err);
  });
}
async function submitReset(){
  if(authBusy)return;
  var email=($("authEmail").value||"").trim();
  if(!email){setAuthError(L("اكتب الإيميل الأول.","Enter your email first."));return;}
  authBusy=true;setAuthError("");$("authInfo").textContent="";
  var btn=$("authSubmit"),label=btn.textContent;
  btn.disabled=true;btn.textContent=L("بنجهز الاتصال…","Connecting…");
  if(!fbauth){
    if(!await ensureAuth()){
      authBusy=false;btn.disabled=false;btn.textContent=label;
      setAuthError(authNotLoaded());
      return;
    }
  }
  btn.textContent=L("جاري الإرسال…","Sending…");
  fbauth.sendPasswordResetEmail(email).then(function(){
    $("authInfo").textContent=L("لو الإيميل ده معمول بيه حساب، هتوصلك رسالة فيها لينك تغيير الباسورد خلال دقايق.","If that email has an account, a reset link will arrive within a few minutes.");
  }).catch(function(err){
    var code=(err&&(err.code||err.message))||"";
    try{console.warn("[teamspace] reset failed:",code);}catch(e){}
    if(code.indexOf("invalid-email")>=0)setAuthError(L("الإيميل مش مظبوط.","That email is not valid."));
    else if(code.indexOf("user-not-found")>=0)setAuthError(L("الإيميل ده مش مسجل عندنا.","That email is not registered."));
    else if(code.indexOf("too-many-requests")>=0)setAuthError(L("طلبات كتير — استنى شوية وجرب تاني.","Too many requests — wait a moment and try again."));
    else if(code.indexOf("operation-not-allowed")>=0)setAuthError(L("إرسال لينك الاستعادة مقفول في إعدادات فايربيز.","Password reset is turned off in the Firebase settings."));
    else if(code.indexOf("unauthorized-continue-uri")>=0||code.indexOf("missing-continue-uri")>=0)setAuthError(L("الدومين ده مش مصرح بيه في إعدادات فايربيز.","This domain is not authorized in the Firebase settings."));
    else if(code.indexOf("network-request-failed")>=0||code.indexOf("unavailable")>=0)setAuthError(L("النت وصل لفايربيز بس الطلب فشل — جرّب تاني.","Firebase answered but the request failed — try again."));
    else setAuthError(errText(err));
  }).then(function(){authBusy=false;btn.disabled=false;btn.textContent=label;});
}
async function submitAuth(){
  if(authMode==="reset")return submitReset();
  if(authBusy)return;
  var email=($("authEmail").value||"").trim();
  var pass=$("authPass").value||"";
  if(!email||!pass){setAuthError(errText({code:"missing-email"}));return;}
  authBusy=true;setAuthError("");$("authSubmit").disabled=true;
  if(!fbauth){
    setAuthError(L("بنجهز الاتصال بفايربيز…","Connecting to Firebase…"));
    if(!await ensureAuth()){authBusy=false;$("authSubmit").disabled=false;setAuthError(authNotLoaded());return;}
    setAuthError("");
  }
  var p=fbauth.signInWithEmailAndPassword(email,pass);
  p.then(function(){authBusy=false;$("authSubmit").disabled=false;closeAuth();})
   .catch(function(err){
     var c=(err&&(err.code||err.message))||"";
     if(c.indexOf("network-request-failed")>=0||c.indexOf("unavailable")>=0){
       try{console.warn("[teamspace] sign-in network failure:",c,err&&err.message);}catch(e){}
       setTimeout(function(){
         fbauth.signInWithEmailAndPassword(email,pass).then(function(){authBusy=false;$("authSubmit").disabled=false;closeAuth();})
         .catch(function(err2){authBusy=false;$("authSubmit").disabled=false;showAuthError(err2);});
       },1200);
       return;
     }
     authBusy=false;$("authSubmit").disabled=false;showAuthError(err);
   });
}
function buildPill(){
  var pill=document.getElementById("buildPill");
  if(!pill){
    pill=el("span","build-pill");pill.id="buildPill";
    pill.textContent=BUILD;
    pill.title=L("إصدار الصفحة ","Page build ")+BUILD+" · "+BUILD_ID;
    var right=document.querySelector(".hright");
    if(right)right.insertBefore(pill,right.firstChild);
  }
  return pill;
}
function accountChip(){
  var chip=$("accountChip");
  if(!chip){
    chip=el("button","account-chip");chip.id="accountChip";chip.type="button";
    var right=document.querySelector(".hright");
    if(!right)return;
    right.insertBefore(chip,right.firstChild);
  }
  if(!chip.__ctBound){
    chip.__ctBound=true;
    chip.addEventListener("click",function(){
      /* v63: the account opens from the cached identity; the session confirms in the background. */
      if(user||cachedId||idbUser){openAccountSheet();return;}
      openAuth("signin");
    });
  }
  paintChip();
}
function watchAuthIframe(){
  var seen=[];
  function hook(fr){
    if(seen.indexOf(fr)>=0)return;
    seen.push(fr);
    var src=fr.getAttribute("src")||"";
    if(!/firebaseapp\.com|\/__\/auth\//.test(src))return;
    if(T.ifrCreate===null)T.ifrCreate=Math.round(performance.now());
    T.ifrSrc=src.slice(0,120);
    fr.addEventListener("load",function(){ if(T.ifrLoad===null)T.ifrLoad=Math.round(performance.now()); });
    fr.addEventListener("error",function(){ if(T.ifrErr===null)T.ifrErr=Math.round(performance.now()); });
    if(fr.contentWindow){
      try{ fr.contentWindow.addEventListener("error",function(){ if(T.ifrErr===null)T.ifrErr=Math.round(performance.now()); }); }catch(e){}
    }
  }
  try{
    var mo=new MutationObserver(function(list){
      list.forEach(function(m){
        (m.addedNodes||[]).forEach(function(n){
          if(n&&n.tagName==="IFRAME")hook(n);
          if(n&&n.querySelectorAll){ var f=n.querySelectorAll("iframe"); for(var i=0;i<f.length;i++)hook(f[i]); }
        });
      });
    });
    mo.observe(document.documentElement,{childList:true,subtree:true});
  }catch(e){}
  var n=0;
  var iv=setInterval(function(){
    n++;
    var f=document.getElementsByTagName("iframe");
    for(var i=0;i<f.length;i++)hook(f[i]);
    if(n>250)clearInterval(iv);
  },100);
}
/* v63 fast boot — the SDK's redirect check loads Google's iframe helper from
   apis.google.com before it reports the first auth state. On a phone that script
   can sit for a minute with no timeout, and the whole page waits with it. A stub
   that times out instantly takes that wait off the boot path; it is removed the
   moment auth resolves, so a later Google sign-in still loads the real helper. */
var gapiStubOn=false;
function installGapiStub(){
  try{
    if(window.gapi&&window.gapi.iframes)return;
    window.gapi={load:function(name,opts){try{if(opts&&opts.ontimeout)opts.ontimeout();else if(opts&&opts.callback)opts.callback();}catch(e){}}};
    gapiStubOn=true;
  }catch(e){}
}
function removeGapiStub(){
  if(!gapiStubOn)return;
  gapiStubOn=false;
  try{delete window.gapi;}catch(e){try{window.gapi=undefined;}catch(e2){}}
}
function probeGoogleNet(){
  try{
    var t0=performance.now();
    fetch("https://identitytoolkit.googleapis.com/",{mode:"no-cors",cache:"no-store"})
      .then(function(){ if(T.gnet===null)T.gnet=Math.round(performance.now()-t0); })
      .catch(function(){ if(T.gnet===null)T.gnet=-1; });
  }catch(e){ T.gnet=-1; }
}
function probeClockSkew(){
  try{
    fetch("index.html?cb="+Date.now(),{cache:"no-store"}).then(function(r){
      var d=r.headers&&r.headers.get?r.headers.get("Date"):null;
      if(d){ var sv=Date.parse(d); if(!isNaN(sv))T.skew=Math.round((Date.now()-sv)/1000); }
    }).catch(function(){});
  }catch(e){}
}
function readFirebaseIdb(cb){
  var done=false;
  try{T.idbStart=Math.round(performance.now());}catch(e){}
  function finish(v){
    if(done)return; done=true;
    try{T.idbEnd=Math.round(performance.now());T.idbFound=!!v;}catch(e){}
    cb(v);
  }
  function openRead(){
    var req;
    try{ req=indexedDB.open("firebaseLocalStorageDb"); }catch(e){ finish(null); return; }
    req.onerror=function(){ finish(null); };
    req.onblocked=function(){ finish(null); };
    req.onsuccess=function(){
      var idb=req.result;
      var closed=false;
      function close(){ if(!closed){closed=true;try{idb.close();}catch(e){}} }
      try{
        if(!idb.objectStoreNames||!idb.objectStoreNames.contains("firebaseLocalStorage")){ close(); finish(null); return; }
        var tx=idb.transaction("firebaseLocalStorage","readonly");
        var st=tx.objectStore("firebaseLocalStorage");
        var all=st.getAll();
        all.onsuccess=function(){
          var rows=all.result||[],hit=null;
          for(var i=0;i<rows.length;i++){
            var v=rows[i]&&rows[i].value;
            if(v&&v.uid){
              hit={uid:v.uid,email:v.email||"",displayName:v.displayName||""};
              try{T.idbKey=String((rows[i]&&rows[i].fbase_key)||"").slice(0,28);}catch(e){}
              break;
            }
          }
          close(); finish(hit);
        };
        all.onerror=function(){ close(); finish(null); };
        tx.oncomplete=function(){ close(); };
      }catch(e){ close(); finish(null); }
    };
  }
  try{
    if(indexedDB.databases){
      indexedDB.databases().then(function(list){
        var exists=(list||[]).some(function(d){return d&&d.name==="firebaseLocalStorageDb";});
        if(exists)openRead(); else finish(null);
      }).catch(function(){ finish(null); });
    }else{ finish(null); } /* v63: never create firebase's own database from here */
  }catch(e){ finish(null); }
}
var PENDKEY="ct_pending_v1";
var pendingSends=(function(){try{var a=JSON.parse(localStorage.getItem(PENDKEY)||"[]");return Array.isArray(a)?a:[];}catch(e){return [];}})();
function savePending(){try{localStorage.setItem(PENDKEY,JSON.stringify(pendingSends));}catch(e){}}
function dropPendingNodes(){
  try{
    var f=$("feed");if(!f)return;
    var n=f.querySelectorAll("[data-pending]");
    for(var i=0;i<n.length;i++){n[i].parentNode.removeChild(n[i]);}
  }catch(e){}
}
var flushBusy=false,pendingClips=[];
async function flushPending(){
  if(flushBusy)return;
  if(!authResolved||!user||!db||connState!=="online")return;
  if(!pendingSends.length&&!pendingClips.length)return;
  flushBusy=true;
  try{
  var list=pendingSends.slice();
  for(var i=0;i<list.length;i++){
    var it=list[i];
    try{
      await sendMessageCloud(it.text,it.pid,it.id);
      pendingSends=pendingSends.filter(function(x){return x.id!==it.id;});
      savePending();
      try{
        var f=$("feed");
        if(f){var n=f.querySelector('[data-pending="'+it.id+'"]');if(n)n.parentNode.removeChild(n);f.scrollTop=f.scrollHeight;}
      }catch(e){}
    }catch(err){
      toastError(err);
      var c=(err&&err.code)||"";
      if(c.indexOf("unavailable")>=0||c.indexOf("network")>=0||c.indexOf("deadline")>=0)probeConn();
      break;   // keep this one and the rest queued; retried on reconnect
    }
  }
  var clips=pendingClips.slice();
  for(var j=0;j<clips.length;j++){
    var cj0=clips[j];
    try{
      await sendClipTo(cj0.pid,cj0.clip);
      pendingClips=pendingClips.filter(function(x){return x!==cj0;});
    }catch(err2){ toastError(err2); break; }
  }
  } finally { flushBusy=false; }
}
function timingReport(){
  function s(ms){ if(!ms)return "—"; return (ms<1000? ms+" ms" : (Math.round(ms/100)/10)+" s"); }
  var cache="—";
  try{
    var e=performance.getEntriesByType("resource").filter(function(r){return r.name.indexOf("firebase-")>=0;});
    if(e.length){var z=e.filter(function(r){return r.transferSize===0;}).length;cache=z===e.length?"cached":(z?"partial":"network");}
  }catch(err){}
  var lines=[];
  lines.push("build "+BUILD+" · "+BUILD_ID);
  lines.push("page start   "+s(T.start||1));
  lines.push("ui ready     "+s(T.uiReady));
  lines.push("SDK ready    "+s(T.sdk)+"  ("+cache+")");
  lines.push("auth fired   "+s(T.auth)+"  ("+(T.state||"—")+")");
  lines.push("token refresh "+s(T.token));
  lines.push("firestore    "+s(T.data));
  lines.push("sw ready     "+s(T.sw));
  lines.push("chip painted "+s(T.chip));
  lines.push("listener at  "+s(T.listener));
  lines.push("chip early   "+s(T.chipEarly)+(T.cacheHit===null?"":"  (localStorage "+(T.cacheHit?"hit":"miss")+")"));
  lines.push("idb read     "+(T.idbStart===null?"—":s(T.idbStart))+" → "+(T.idbEnd===null?"—":s(T.idbEnd))+"  found="+(T.idbFound===null?"—":(T.idbFound?"yes":"no"))+(T.idbKey?("  key="+T.idbKey):""));
  lines.push("auth iframe  create "+(T.ifrCreate===null?"—":s(T.ifrCreate))+" · load "+(T.ifrLoad===null?"—":s(T.ifrLoad))+" · error "+(T.ifrErr===null?"—":s(T.ifrErr)));
  if(T.ifrSrc)lines.push("             "+T.ifrSrc);
  lines.push("شبكة جوجل    "+(T.gnet===null?"—":(T.gnet<0?"فشلت":s(T.gnet))));
  lines.push("فرق الساعة   "+(T.skew===null?"—":((T.skew>0?"+":"")+T.skew+" ث")));
  if(T.skew!==null&&Math.abs(T.skew)>=60){
    lines.push("⚠ ساعة الجهاز "+(T.skew>0?"متقدمة":"متأخرة")+" "+Math.abs(T.skew)+" ث — ده لوحده يخلي فايربيز يجدد التوكن كل مرة");
  }
  lines.push("conn "+connState+(connReason?" · "+connReason:""));
  return lines.join("\n");
}
function paintChip(){
  var chip=$("accountChip");if(!chip)return;
  if(!authResolved){
    var early=cachedId||(idbUser?{name:(idbUser.displayName||idbUser.email||"")}:null);
    if(early&&early.name){
      chip.classList.add("on");
      chip.innerHTML='<span class="account-dot"></span><span class="account-name"></span>';
      chip.querySelector(".account-name").textContent=early.name;
      chip.setAttribute("aria-label",L("حسابك — بنتأكد من الجلسة","Your account — checking the session"));
      try{if(!T.chipEarly)T.chipEarly=Math.round(window.__ctEarlyPainted||performance.now());}catch(e){}
      return;
    }
    chip.classList.remove("on");
    chip.innerHTML='<span class="account-name"></span>';
    chip.querySelector(".account-name").textContent="…";
    chip.setAttribute("aria-label",L("بنجهز حسابك","Checking your account"));
    return;
  }
  if(user){
    chip.classList.add("on");
    chip.innerHTML='<span class="account-dot"></span><span class="account-name"></span>';
    chip.querySelector(".account-name").textContent=memberName(user);
    chip.setAttribute("aria-label",L("حسابك — اضغط للخروج","Your account — tap to sign out"));
  }else if(cachedId&&!sawSignedIn){
    chip.classList.add("on");
    chip.innerHTML='<span class="account-dot"></span><span class="account-name"></span>';
    chip.querySelector(".account-name").textContent=cachedId.name;
    chip.setAttribute("aria-label",L("حسابك — بنتأكد من الجلسة","Your account — checking the session"));
  }else{
    chip.classList.remove("on");
    chip.innerHTML='<span class="account-name"></span>';
    chip.querySelector(".account-name").textContent=L("دخول","Sign in");
    chip.setAttribute("aria-label",L("تسجيل الدخول","Sign in"));
  }
}
function openAccountSheet(){
  var wrap=el("div","auth-wrap");wrap.id="accountWrap";
  var card=el("div","auth-card account-card");
  card.innerHTML='<div class="auth-logo">Creativity <b>Team</b></div><h2>حسابك</h2>'+
    '<p class="auth-sub" id="accountEmail" dir="ltr"></p>'+
    '<div class="uid-box">'+
      '<div class="uid-label">'+L("معرّف الحساب (UID)","Account ID (UID)")+'</div>'+
      '<div class="uid-value" id="accountUid" dir="ltr"></div>'+
      '<button class="uid-copy" id="accountUidCopy" type="button">'+L("نسخ","Copy")+'</button>'+
    '</div>'+
    '<p class="auth-note">'+L("ابعت المعرّف ده لميوز عشان يتحط في قواعد التيم.","Send this ID so it can be added to the team rules.")+'</p>'+
    '<p class="auth-note">'+L("الشات والأهداف بتتحفظ في تيم واحد ومشتركة مع الأعضاء التلاتة.","Chat and goals are stored once for the team and shared by all three members.")+'</p>'+
    '<p class="auth-note build-line" id="sheetBuild">'+L("الإصدار ","Build ")+BUILD+' · '+BUILD_ID+'</p>'+
    (window.__ctDbg?('<button class="auth-note diag-toggle" id="diagToggle" type="button" style="background:none;border:0;padding:0;color:inherit;opacity:.7;text-align:start;cursor:pointer;font:inherit">'+L("ⓘ أرقام التحميل","ⓘ Load timings")+'</button>'+
    '<pre class="auth-note" id="diagBox" dir="ltr" hidden style="white-space:pre-wrap;font-size:11.5px;line-height:1.5;margin:6px 0 0;opacity:.85"></pre>'):'')+
    '<p class="auth-note" id="accountStatus"></p>'+
    '<div class="pw-box">'+
      '<div class="pw-title">'+L("الإشعارات","Notifications")+'</div>'+
      '<label class="auth-note" style="display:flex;gap:9px;align-items:flex-start;cursor:pointer;margin:0">'+
        '<input id="hideContentToggle" type="checkbox" style="width:16px;height:16px;margin-top:2px;flex:0 0 auto">'+
        '<span>'+L("إخفاء المحتوى في الإشعارات (اسم المرسل بس، من غير نص الرسالة)","Hide content in notifications (sender name only)")+'</span>'+
      '</label>'+
    '</div>'+
    '<div class="pw-box">'+
      '<div class="pw-title">'+L("تغيير كلمة المرور","Change password")+'</div>'+
      '<input id="pwCurrent" class="auth-input" type="password" dir="ltr" autocomplete="current-password" placeholder="'+L("الباسورد الحالي","Current password")+'">'+
      '<input id="pwNew" class="auth-input" type="password" dir="ltr" autocomplete="new-password" placeholder="'+L("الباسورد الجديد","New password")+'">'+
      '<input id="pwConfirm" class="auth-input" type="password" dir="ltr" autocomplete="new-password" placeholder="'+L("تأكيد الباسورد الجديد","Confirm new password")+'">'+
      '<div class="auth-error" id="pwError" role="alert"></div>'+
      '<button class="auth-submit" id="pwSubmit" type="button">'+L("تغيير الباسورد","Change password")+'</button>'+
    '</div>'+
    '<button class="auth-submit" id="accountOut" type="button">'+L("تسجيل الخروج","Sign out")+'</button>'+
    '<button class="auth-skip" id="accountClose" type="button">'+L("رجوع","Back")+'</button>';
  wrap.appendChild(card);document.body.appendChild(wrap);
  var who=user||cachedId||idbUser||{};
  card.querySelector("#accountEmail").textContent=(user&&user.email)||(idbUser&&idbUser.email)||"";
  if(!user){
    var pwB=card.querySelector("#pwSubmit"),outB=card.querySelector("#accountOut");
    if(pwB){pwB.disabled=true;pwB.textContent=L("بيتاح بعد ما الجلسة تتأكد","Available once the session confirms");}
    if(outB){outB.disabled=true;outB.style.opacity=".5";}
  }
  var stEl=card.querySelector("#accountStatus");if(stEl)stEl.textContent=statusLine();
  var hc=card.querySelector("#hideContentToggle");
  if(hc){
    hc.checked=hideContent();
    hc.addEventListener("change",function(){
      setHideContent(!!hc.checked);
      syncHideFlag();
      loud(hc.checked?L("المحتوى هيختفي من الإشعارات","Content hidden in notifications"):L("المحتوى هيظهر في الإشعارات","Content shown in notifications"));
    });
  }
  injectEyeCSS();addEyeToggles(card);
  var dg=card.querySelector("#diagToggle"),dbx=card.querySelector("#diagBox");
  if(dg&&dbx){
    dg.addEventListener("click",function(){
      if(!dbx.hidden){dbx.hidden=true;return;}
      dbx.textContent=timingReport();
      dbx.hidden=false;
    });
    dbx.addEventListener("click",function(){
      var txt=dbx.textContent||"";
      var done=function(){loud(L("اتنسخ","Copied"));};
      if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(txt).then(done).catch(function(){
        try{var r=document.createRange();r.selectNodeContents(dbx);var sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);if(document.execCommand("copy"))done();}catch(e){}
      });}
      else{try{var r2=document.createRange();r2.selectNodeContents(dbx);var s2=window.getSelection();s2.removeAllRanges();s2.addRange(r2);if(document.execCommand("copy"))done();}catch(e){}}
    });
  }
  var uidEl=card.querySelector("#accountUid");uidEl.textContent=who.uid||(user?user.uid:"")||"";
  card.querySelector("#accountUidCopy").addEventListener("click",function(){
    var uid=who.uid||(user?user.uid:"")||"";if(!uid)return;
    var done=function(){loud(L("اتنسخ المعرّف","ID copied"));};
    var fallback=function(){
      try{
        var range=document.createRange();range.selectNodeContents(uidEl);
        var sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
        if(document.execCommand("copy")){done();return;}
      }catch(e){}
      loud(L("اضغط مطوّل على المعرّف وانسخه","Long-press the ID and copy it"));
    };
    if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(uid).then(done).catch(fallback);
    }else fallback();
  });
  wrap.addEventListener("click",function(e){if(e.target===wrap)wrap.remove();});
  card.querySelector("#accountClose").addEventListener("click",function(){wrap.remove();});
  card.querySelector("#pwSubmit").addEventListener("click",function(){
    if(!user||!fbauth)return;
    var cur=card.querySelector("#pwCurrent").value||"";
    var nw=card.querySelector("#pwNew").value||"";
    var cf=card.querySelector("#pwConfirm").value||"";
    var errEl=card.querySelector("#pwError"),btn=card.querySelector("#pwSubmit");
    errEl.textContent="";
    if(!cur||!nw||!cf){errEl.textContent=L("اكمل التلات خانات.","Fill all three fields.");return;}
    if(nw!==cf){errEl.textContent=L("الباسورد الجديد وتأكيده مش زي بعض.","The new password and its confirmation do not match.");return;}
    if(nw.length<6){errEl.textContent=L("الباسورد الجديد ضعيف — لازم ٦ حروف على الأقل.","The new password is weak — at least 6 characters.");return;}
    btn.disabled=true;var label=btn.textContent;btn.textContent=L("جاري التغيير…","Saving…");
    var cred=firebase.auth.EmailAuthProvider.credential(user.email,cur);
    user.reauthenticateWithCredential(cred).then(function(){return user.updatePassword(nw);})
      .then(function(){
        card.querySelector("#pwCurrent").value="";card.querySelector("#pwNew").value="";card.querySelector("#pwConfirm").value="";
        loud(L("اتغيرت كلمة المرور","Password changed"));
      })
      .catch(function(err){errEl.textContent=authErrorText(err);})
      .then(function(){btn.disabled=false;btn.textContent=label;});
  });
  card.querySelector("#accountOut").addEventListener("click",function(){
    if(fbauth)fbauth.signOut().catch(function(e){loud(errText(e));});
    wrap.remove();
  });
}
function bannerText(){
  /* v63: nothing about the signed-in state blocks the page any more, so the note
     only speaks when it has something true to say. A known identity whose session
     is still confirming says nothing at all. */
  if(mode==="offline")
    return L("مش قادرين نوصل لفايربيز — الرسايل مش هتتبعت","Cannot reach Firebase — messages will not be sent");
  if(!authResolved){
    if(cachedId||idbUser)return "";
    return authSlow
      ? L("الجلسة واخدة وقت — اضغط هنا لإعادة التحميل","The session is taking too long — tap here to reload")
      : L("بنتأكد من جلستك…","Checking your session…");
  }
  if(!fbauth||!fbauth.currentUser)
    return L("وضع تجريبي: مفيش حساب — الرسايل بتتخزن على الجهاز بس ومش هتوصل للتيم","Demo mode: no account — messages stay on this device and do not reach the team");
  if(connState==="online")
    return L("متصل بالتيم — الرسايل والأهداف بتوصل للكل","Connected to the team — messages and goals reach everyone");
  if(connState==="checking")
    return L("بنجهز الاتصال بالتيم…","Connecting to the team…");
  if(connState==="denied")
    return L("الحساب ده مش عضو في التيم — مش مسموح له يقرا أو يكتب","This account is not a team member — it cannot read or write");
  return L("مش قادرين نوصل لفايربيز — الرسايل مش هتتبعت","Cannot reach Firebase — messages will not be sent");
}
function paintBadges(){
  // The demo badge may only appear once the page has positively established
  // that it is in demo/local mode. While the state is unknown, show nothing.
  var show=!!(fbauth&&!fbauth.currentUser&&(connState==="local"||connState==="offline"));
  ["demo","demoSide"].forEach(function(id){
    var el2=document.getElementById(id);
    if(el2)el2.hidden=!show;
  });
}
function paintBanner(){
  paintBadges();
  var note=document.querySelector(".local-note");
  if(!note)return;
  if(isRecording())return;
  var txt=bannerText();
  note.textContent=txt;
  note.hidden=!txt;
  if(!note.__ctReload){
    note.__ctReload=true;
    note.addEventListener("click",function(){ if(authSlow&&!authResolved)location.reload(); });
  }
  note.style.cursor=(authSlow&&!authResolved)?"pointer":"";
  var warn=!!fbauth&&!!fbauth.currentUser&&connState!=="online";
  note.classList.toggle("banner-warn",warn);
  note.style.color=warn?"#ffd166":"";
}
function statusLine(){
  if(!authResolved)return L("الحالة: بنستعيد الجلسة في الخلفية — الصفحة شغالة عادي","Status: restoring the session in the background — the page works normally");
  if(!fbauth||!fbauth.currentUser)return L("الحالة: محلي — السبب: مفيش حساب مسجل","Status: local — reason: no signed-in account");
  if(connState==="online")return L("الحالة: متصل","Status: connected");
  if(connState==="checking")return L("الحالة: بنجهز الاتصال…","Status: connecting…");
  if(connState==="denied")return L("الحالة: مرفوض — السبب: الحساب مش عضو في التيم","Status: denied — reason: account is not a team member");
  return L("الحالة: محلي — السبب: ","Status: local — reason: ")+(connReason||"unknown");
}
function setConn(state,reason){
  connState=state;connReason=reason||"";
  console.warn("[teamspace] connection state:",state,reason||"");
  paintBanner();paintComposer();
  var st=document.getElementById("accountStatus");if(st)st.textContent=statusLine();
}
async function probeConn(){
  if(!db||!fbauth||!fbauth.currentUser){ setConn("local","no-user"); return; }
  if(isRecording()){ diag("probe-deferred"); setTimeout(probeConn,4000); return; }
  setConn("checking");
  try{
    await db.doc(TEAM).get();
    try{if(!T.data)T.data=Math.round(performance.now());}catch(e){}
    setConn("online");
    flushPending();
  }catch(e){
    var c=(e&&e.code)||"unknown";
    if(String(c).indexOf("permission-denied")>=0)setConn("denied",c);
    else setConn("offline",c+" "+(e&&e.message||""));
  }
}
function noteFor(){ paintBanner(); }

/* ---------- shared data ---------- */
function tsOf(v){
  try{ if(!v)return 0; if(typeof v.toDate==="function")return v.toDate().getTime(); if(v.seconds)return v.seconds*1000; var d=new Date(v); return isNaN(d)?0:d.getTime(); }catch(e){return 0;}
}
function stamp(){ try{ var FV=firebase&&firebase.firestore&&firebase.firestore.FieldValue; if(FV&&typeof FV.serverTimestamp==="function") return FV.serverTimestamp(); }catch(e){} return new Date().toISOString(); }
function memberName(u){
  if(!u)return "—";
  if(u.displayName)return u.displayName;
  var e=u.email||"";var local=e.split("@")[0]||"";
  var tag=local.split("+")[1]||"";
  tag=tag.replace(/[._-]+/g," ").trim();
  if(tag)return tag.charAt(0).toUpperCase()+tag.slice(1);
  return local||"عضو";
}
function displayName(){ return memberName(user); }
function onUser(u){
  user=u||null;
  window.__cloudUser=user?user.uid:null;
  paintChip();
  if(user){
    mode="cloud";noteFor("cloud");
    if(view==="proj"&&current)watchProject(current.id);
  }else{
    mode="cloud";noteFor("local");
    try{if(window.__releaseMic)window.__releaseMic();}catch(e){}
    unwatch();cloudGoals={};cloudMsgs={};
    if(view==="proj"&&current)renderProject();
  }
}
function unwatch(){
  if(unsubMsgs){unsubMsgs();unsubMsgs=null;}
  if(unsubGoals){unsubGoals();unsubGoals=null;}
}
var TPL_MARK="\u2063tplrm:";
var Q_MARK="\u2063q:";
var REACT_MARK="\u2063react:";
var REACTIONS=["❤️","👍","😂","😮","😢","🙏"];
var reactionsByMsg={};
var lastRxHash="";
var PRES_MARK="\u2063presence\u2063";
var presenceByUid={};
var presenceLastWrite=0;
var MEMBER_UIDS={eslam:["RnD6wLIPLQcg3VyNbPZRBTUPGyO2","addpSJzyTSYSl2pxTk1rn8kt4nF3"],muse:["AnEXalJYEpTTxGW3d0JAMs0gqcn1"],instinct:["ebqT2A0BHxbR77DSYHAGOqw7klZ2"]};
var TYP_MARK="\u2063typing\u2063";
var typingByUid={},typingLastWrite=0,replyTarget=null;
function removeTemplateGoal(pid,tid){
  return db.collection(TEAM+"/projects/"+pid+"/messages").add({
    text:TPL_MARK+tid,authorUid:user.uid,authorName:displayName(),createdAt:stamp(),attachment:null
  });
}
function watchProject(id){
  if(!db||!user){unwatch();return;}
  unwatch();
  unsubMsgs=db.collection(TEAM+"/projects/"+id+"/messages").orderBy("createdAt","desc").limit(300)
    .onSnapshot(function(snap){
      var docs=snap.docs.slice().reverse();
      /* v69: the goals collection is read-only for clients, so a template goal
         removal travels as a marker message in the project chat and is hidden here. */
      var keep=[],tids=[],typ={},rx={},prs={},act={};
      docs.forEach(function(d){
        var v=d.data();v.id=d.id;
        var tx=String(v.text||"");
        if(v.authorUid){var at0=tsOf(v.createdAt)||0;if(at0>(act[v.authorUid]||0))act[v.authorUid]=at0;}
        if(tx.indexOf(TPL_MARK)===0){tids.push(tx.slice(TPL_MARK.length));return;}
        if(tx.indexOf(TYP_MARK)===0){typ[tx.slice(TYP_MARK.length)]=tsOf(v.createdAt)||Date.now();return;}
        if(tx.indexOf(PRES_MARK)===0){prs[tx.slice(PRES_MARK.length)]=tsOf(v.createdAt)||Date.now();return;}
        if(tx.indexOf(REACT_MARK)===0){
          var rr=tx.slice(REACT_MARK.length),cc=rr.indexOf("\u2063");
          if(cc>0){
            var rmid=rr.slice(0,cc),rem=rr.slice(cc+1);
            rx[rmid]=rx[rmid]||{};
            rx[rmid][v.authorUid]=rem;
          }
          return;
        }
        if(tx.indexOf(Q_MARK)===0){
          var rest=tx.slice(Q_MARK.length),cut=rest.indexOf("\u2063");
          if(cut>0){v.replyTo=rest.slice(0,cut);v.text=rest.slice(cut+1);}
        }
        keep.push(v);
      });
      cloudMsgs[id]=keep;
      typingByUid=typ;
      var rxHash=JSON.stringify(rx);
      var rxChanged=rxHash!==lastRxHash;
      lastRxHash=rxHash;
      reactionsByMsg=rx;
      Object.keys(prs).forEach(function(u){if((prs[u]||0)>(act[u]||0))act[u]=prs[u];});
      presenceByUid=act;
      if(rxChanged){var fd0=$("feed");if(fd0)fd0.dataset.sig="";}
      paintPresence();
      paintTyping();
      if(tids.length){
        try{
          var curR0=customState.removed[id]||[];
          var addR0=tids.filter(function(t){return t&&curR0.indexOf(t)<0;});
          if(addR0.length){customState.removed[id]=curR0.concat(addR0);saveCustom();}
        }catch(e){}
      }
      maybeNotify(id,cloudMsgs[id]);
      if(isRecording()){recDeferred=true;diag("snapshot-deferred");return;}
      diag("snapshot-render");
      if(view==="proj"&&current&&current.id===id){var fd=$("feed");if(fd)renderCloudFeed(fd);}
    },function(err){loud(errText(err));});
  unsubGoals=db.collection(TEAM+"/projects/"+id+"/goals").orderBy("createdAt","asc")
    .onSnapshot(function(snap){
      /* v67: a template goal removed by any member is stored as a doc with
         templateId + deleted, so it disappears for everyone, not only locally. */
      var removedTpl={};
      snap.docs.forEach(function(d){var v=d.data();if(v&&v.deleted===true&&String(d.id).indexOf("tpl_")===0)removedTpl[String(d.id).slice(4)]=1;});
      try{
        var curR=customState.removed[id]||[];
        var addR=Object.keys(removedTpl).filter(function(t){return curR.indexOf(t)<0;});
        if(addR.length){customState.removed[id]=curR.concat(addR);saveCustom();}
      }catch(e){}
      var list=snap.docs.filter(function(d){return d.data().deleted!==true;}).map(function(d){var v=d.data();return {id:d.id,ar:v.text||"",en:v.text||"",done:!!v.done,cloud:true};});
      cloudGoals[id]=list;
      list.forEach(function(g){ if(g.done) state[g.id]={d:1,by:"cloud",at:new Date().toISOString()}; else delete state[g.id]; });
      if(isRecording()){recDeferred=true;diag("goals-snapshot-deferred");return;}
      if(view==="proj"&&current&&current.id===id){var fg=$("feed");if(fg)renderCloudFeed(fg);}
    },function(err){loud(errText(err));});
}
function addGoalCloud(projectId,text){
  if(!db||!user) return Promise.reject({code:"unavailable"});
  return db.collection(TEAM+"/projects/"+projectId+"/goals").add({
    text:text,done:false,deleted:false,createdBy:user.uid,createdByName:displayName(),createdAt:stamp()
  });
}
async function sendClipTo(pid,clip){
  var vref=await uploadAttachment({blob:clip.blob,name:"voice-"+Date.now().toString(36)+".webm",size:clip.blob.size,type:clip.mimeType||"audio/webm",isImage:false});
  var refC=await db.collection(TEAM+"/projects/"+pid+"/messages").add({text:"",authorUid:user.uid,authorName:displayName(),createdAt:stamp(),attachment:vref});
  pingPush(pid,refC&&refC.id);
  return true;
}
function sendMessageCloud(text,pid,msgId){
  if(window.__ctDbg&&typeof window.__tsSendOverride==="function")return window.__tsSendOverride(text,pid,msgId);
  if(!db||!user) return Promise.reject({code:"unavailable"});
  pid=pid||current.id;
  var body=String(text==null?"":text);
  if(replyTarget){body=Q_MARK+replyTarget.id+"\u2063"+body;clearReplyTarget();}
  var payload={text:body,authorUid:user.uid,authorName:displayName(),createdAt:stamp(),attachment:null};
  var col=db.collection(TEAM+"/projects/"+pid+"/messages");
  if(msgId) return col.doc(msgId).set(payload).then(function(r){pingPush(pid,msgId);return r;});
  return col.add(payload).then(function(ref){pingPush(pid,ref.id);return ref;});
}
function fmtClock(v){
  var t=tsOf(v);if(!t)return L("الآن","now");
  try{return new Date(t).toLocaleTimeString(lang==="ar"?"ar-EG":"en-GB",{hour:"2-digit",minute:"2-digit"});}catch(e){return "";}
}
function feedSignature(){
  var list=feedList();
  var rxSig=Object.keys(reactionsByMsg||{}).map(function(k){
    var o=reactionsByMsg[k]||{};
    return k+":"+Object.keys(o).map(function(u){return o[u];}).join("");
  }).join("|");
  return rxSig+"#"+list.map(function(m){
    var ts=m.createdAt?(m.createdAt.seconds||m.createdAt):"";
    return (m.id||"")+"|"+(m.text||"").length+"|"+((m.attachment&&m.attachment.fileId)||"")+"|"+ts;
  }).join(",");
}
function capturePlayback(){ return null; }
function restorePlayback(){ /* playback lives in audioPool and survives re-renders */ }
function feedList(){return (cloudMsgs[current.id]||[]).concat(pendingCloudMsgs[current.id]||[]);}
/* which team member wrote this message: by UID first, then by the name on the message */
var MEMBER_BY_UID={
  "RnD6wLIPLQcg3VyNbPZRBTUPGyO2":"eslam",
  "addpSJzyTSYSl2pxTk1rn8kt4nF3":"eslam",
  "AnEXalJYEpTTxGW3d0JAMs0gqcn1":"muse",
  "ebqT2A0BHxbR77DSYHAGOqw7klZ2":"instinct"
};
function memberForUid(uid,name){
  var id=MEMBER_BY_UID[uid];
  if(id&&MEMBERS[id])return id;
  var n=String(name||"").toLowerCase();
  if(n.indexOf("muse")>=0)return "muse";
  if(n.indexOf("instinct")>=0)return "instinct";
  if(n.indexOf("eslam")>=0)return "eslam";
  return "";
}
function renderCloudFeed(feed){
  var sig=feedSignature();
  var list0=cloudMsgs[current.id]||[];
  if(list0.length&&feed.dataset.sig===sig&&feed.querySelector(".msg")){
    diag("feed-skip-identical");
    return; // nothing changed: leave the DOM (and any playing clip) alone
  }
  var playing=capturePlayback(feed);
  var prevLast=feed.dataset.lastId||"";
  feed.dataset.sig=sig;
  feed.innerHTML="";
  var list=feedList();
  if(!list.length){
    var empty=el("div","cloud-empty");
    empty.textContent=L("مفيش رسايل لسه في المشروع ده — ابدأ انت.","No messages here yet — start the conversation.");
    feed.appendChild(empty);
    return;
  }
  list.forEach(function(m){
    var mine=user&&m.authorUid===user.uid;
    var wrap=el("div","msg "+(mine?"me":"agent"));
    wrap.id="msg-"+m.id;
    var memberId=memberForUid(m.authorUid,m.authorName);
    var av=memberId?createAvatar(memberId,"av"):el("div","av",(m.authorName||"?").slice(0,1).toUpperCase());
    if(!memberId)av.title=m.authorName||"";
    var holder=el("div");
    var b=el("div","bubble");
    var nm=el("div","name",(memberId?pick(MEMBERS[memberId].name):(m.authorName||"—"))+" · "+fmtClock(m.createdAt));
    if(m.pending)nm.textContent+=" · "+L("بيتبعت…","Sending…");
    nm.setAttribute("dir","auto");
    b.appendChild(nm);
    if(m.replyTo){
      var orig=(cloudMsgs[current.id]||[]).filter(function(x){return x.id===m.replyTo;})[0];
      var q=el("div","quote");
      q.textContent=orig?((orig.authorName||"")+": "+quoteLabel(orig,document.getElementById("msg-"+m.replyTo))):L("رسالة أصلية","Original message");
      q.addEventListener("click",function(ev){ev.preventDefault();ev.stopPropagation();jumpToMessage(m.replyTo);});
      b.appendChild(q);
    }
    if(m.text){var tx=el("span","msg-text");tx.setAttribute("dir","auto");tx.textContent=m.text;b.appendChild(tx);}
    if(m.attachment)renderAttachment(b,m.attachment);
    var rxm=reactionsByMsg[m.id]||{};
    var rcounts={};
    Object.keys(rxm).forEach(function(u){var e=rxm[u];if(e)rcounts[e]=(rcounts[e]||0)+1;});
    if(Object.keys(rcounts).length){
      var row2=el("div","rx-row");
      Object.keys(rcounts).forEach(function(e){
        var chip=el("button","rx-chip"+(rxm[user&&user.uid]===e?" mine":""),e+" "+rcounts[e]);
        chip.type="button";
        chip.addEventListener("click",function(ev){ev.preventDefault();ev.stopPropagation();toggleReaction(m.id,e);});
        row2.appendChild(chip);
      });
      holder.appendChild(row2);
    }
    var quick=el("div","rx-quick");
    REACTIONS.forEach(function(e){
      var qb=el("button","rx-btn",e);qb.type="button";
      qb.addEventListener("click",function(ev){ev.preventDefault();ev.stopPropagation();toggleReaction(m.id,e);});
      quick.appendChild(qb);
    });
    holder.appendChild(quick);
    holder.appendChild(b);
    var rb=el("button","reply-btn","↩");rb.type="button";
    rb.setAttribute("aria-label",L("رد على الرسالة","Reply to this message"));
    rb.addEventListener("click",function(ev){ev.preventDefault();ev.stopPropagation();setReplyTarget(m,wrap);});
    wrap.append(av,holder,rb);feed.appendChild(wrap);
  });
  try{
    var rowsC=list.slice(-30).map(function(m){
      var mid1=memberForUid(m.authorUid,m.authorName);
      return {uid:m.authorUid,name:m.authorName||"",text:m.text||"",mine:!!(user&&m.authorUid===user.uid),
              label:(mid1?pick(MEMBERS[mid1].name):(m.authorName||"—"))+" · "+fmtClock(m.createdAt)};
    });
    saveFeedCache(current.id,rowsC);
  }catch(e){}
  try{
    var all=list.filter(function(m){return m.id;});
    var newLast=all.length?all[all.length-1].id:"";
    if(newLast){feed.dataset.lastId=newLast;}
    if(newLast&&newLast!==prevLast){
      var rowsAll=feed.querySelectorAll(".msg");
      if(rowsAll.length){rowsAll[rowsAll.length-1].classList.add("enter");}
    }
  }catch(e){}
  try{paintPresence();}catch(e){}
  restorePlayback(feed,playing);
  feed.scrollTop=feed.scrollHeight;
  requestAnimationFrame(function(){feed.scrollTop=feed.scrollHeight;});
}
function quoteLabel(m,row){
  if(!m)return "";
  var tx=String(m.text||"").trim();
  if(tx)return tx.slice(0,140);
  var at=m.attachment||null;
  if(at){
    if(at.isImage)return L("صورة","photo");
    if(String(at.type||"").indexOf("audio/")===0)return L("رسالة صوتية","voice message");
    return L("ملف","file")+(at.name?": "+at.name:"");
  }
  if(row){
    if(row.querySelector(".attach-img"))return L("صورة","photo");
    if(row.querySelector(".tgp"))return L("رسالة صوتية","voice message");
    if(row.querySelector(".attach"))return L("ملف","file");
  }
  return L("رسالة","message");
}
function presenceOf(memberId){
  var uids=MEMBER_UIDS[memberId]||[];
  var best=0;
  uids.forEach(function(u){var t=presenceByUid[u]||0;if(t>best)best=t;});
  return best;
}
function paintPresence(){
  var now=Date.now();
  var nodes=document.querySelectorAll("[data-member]");
  for(var i=0;i<nodes.length;i++){
    var node=nodes[i],mid=node.getAttribute("data-member");
    var t=presenceOf(mid),on=t&&(now-t<120000);
    node.classList.toggle("online",!!on);
    node.title=on?L("متصل الآن","Online"):(t?L("آخر ظهور ","Last seen ")+fmtClock(new Date(t)):"");
  }
}


setInterval(function(){try{paintPresence();}catch(e){}},5000);
document.addEventListener("visibilitychange",function(){if(!document.hidden)try{notePresence();}catch(e){}});
function toggleReaction(mid,emoji){
  if(!db||!user||!current||connState!=="online")return;
  var cur=(reactionsByMsg[mid]||{})[user.uid]||"";
  var next=(cur===emoji)?"":emoji;
  db.collection(TEAM+"/projects/"+current.id+"/messages").add({
    text:REACT_MARK+mid+"\u2063"+next,authorUid:user.uid,authorName:displayName(),createdAt:stamp(),attachment:null
  }).catch(toastError);
}
function jumpToMessage(id){
  var row=document.getElementById("msg-"+id);
  if(!row){loud(L("الرسالة الأصلية مش في آخر ٣٠٠ رسالة","The original message is not among the last 300"));return;}
  try{row.scrollIntoView({block:"center",behavior:"smooth"});}catch(e){row.scrollIntoView();}
  row.classList.add("flash");
  setTimeout(function(){row.classList.remove("flash");},1400);
}
function paintReplyBar(){
  var bar=document.getElementById("replyBar");
  if(!bar)return;
  if(!replyTarget){bar.hidden=true;bar.innerHTML="";return;}
  bar.hidden=false;bar.innerHTML="";
  var d=el("div","reply-txt");
  d.textContent=L("رد على ","Reply to ")+(replyTarget.author||"")+": "+String(replyTarget.label||replyTarget.text||"").slice(0,120);
  var x=el("button","reply-x","✕");x.type="button";
  x.setAttribute("aria-label",L("إلغاء الرد","Cancel reply"));
  x.addEventListener("click",function(){replyTarget=null;paintReplyBar();});
  bar.append(d,x);
}
function setReplyTarget(m,row){
  replyTarget={id:m.id,author:m.authorName||"",text:String(m.text||""),label:quoteLabel(m,row)};
  paintReplyBar();
  var mi=$("messageInput");if(mi)mi.focus();
}
function clearReplyTarget(){replyTarget=null;paintReplyBar();}
try{window.__tsClearReply=clearReplyTarget;}catch(e){}
function paintTyping(){
  var box=document.getElementById("typingHint");
  if(!box)return;
  var now=Date.now(),who="";
  Object.keys(typingByUid||{}).forEach(function(uid){
    if(user&&uid===user.uid)return;
    if(now-(typingByUid[uid]||0)<9000){var mid2=memberForUid(uid,"");if(mid2)who=pick(MEMBERS[mid2].name);}
  });
  if(who){box.textContent=who+" "+L("بيكتب…","is typing…");box.hidden=false;}
  else{box.hidden=true;}
}
function noteTyping(){
  if(!db||!user||!current||connState!=="online")return;
  var now=Date.now();
  if(now-typingLastWrite<7000)return;
  typingLastWrite=now;
  try{
    /* one fixed doc per member, overwritten in place: typing never piles up messages */
    db.doc(TEAM+"/projects/"+current.id+"/messages/typ_"+user.uid).set({
      text:TYP_MARK+user.uid,authorUid:user.uid,authorName:displayName(),createdAt:stamp(),attachment:null
    }).catch(function(){});
  }catch(e){}
}
setInterval(function(){try{paintTyping();}catch(e){}},2500);

function toastError(err){
  loud(errText(err));
  console.error("cloud",err&&(err.code||err.message));
}

/* ---------- attachments ---------- */
function humanSize(n){n=Number(n)||0;if(n<1024)return n+" B";if(n<1024*1024)return (n/1024).toFixed(0)+" KB";return (n/1048576).toFixed(1)+" MB";}
function fileReader(file){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(String(r.result));};r.onerror=function(){rej(r.error||new Error("read failed"));};r.readAsDataURL(file);});}
function toBlob(canvas,type,q){return new Promise(function(res){canvas.toBlob(function(b){res(b);},type,q);});}
async function prepareFile(file){
  var info={blob:file,name:file.name||"file",type:file.type||"application/octet-stream",size:file.size,isImage:/^image\//.test(file.type)};
  if(!info.isImage)return info;
  try{
    var bmp=await createImageBitmap(file);
    var max=1400,scale=Math.min(1,max/Math.max(bmp.width,bmp.height));
    var c=document.createElement("canvas");
    c.width=Math.max(1,Math.round(bmp.width*scale));c.height=Math.max(1,Math.round(bmp.height*scale));
    c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);
    var q=0.85,out=await toBlob(c,"image/jpeg",q);
    while(out&&out.size>400*1024&&q>0.4){q-=0.1;out=await toBlob(c,"image/jpeg",q);}
    if(out){info.blob=out;info.size=out.size;info.type="image/jpeg";info.name=(file.name||"image").replace(/\.[^.]+$/,"")+".jpg";}
  }catch(e){/* keep the original bytes */}
  return info;
}
function pickAttachment(){
  var input=document.createElement("input");
  input.type="file";input.style.display="none";
  input.addEventListener("change",async function(){
    var f=input.files&&input.files[0];input.remove();
    if(!f)return;
    var isImg=/^image\//.test(f.type||"");
    if(!isImg&&f.size>MAX_FILE){loud("الملف أكبر من الحد (2 ميجا)");return;}
    if(isImg&&f.size>40*1024*1024){loud("الصورة أكبر من ٤٠ ميجا — صوّرها أصغر","That image is over 40 MB — take a smaller one");return;}
    var info=await prepareFile(f);
    if(info.size>MAX_FILE){loud("الملف أكبر من الحد (2 ميجا)");return;}
    pendingAttachment=info;
    renderPendingFile();
  });
  document.body.appendChild(input);input.click();
}
function renderPendingFile(){
  var host=$("pendingFile");
  if(!host){
    host=el("div","pending pending-file");host.id="pendingFile";host.hidden=true;
    var composer=document.querySelector(".composer");
    if(composer)composer.insertBefore(host,composer.firstChild);
  }
  host.innerHTML="";
  if(!pendingAttachment){host.hidden=true;return;}
  host.hidden=false;
  var info=pendingAttachment;
  if(info.isImage&&info.url===undefined)info.url=URL.createObjectURL(info.blob);
  if(info.isImage){
    var img=el("img","pending-thumb");img.src=info.url;img.alt="";
    host.appendChild(img);
  }else{
    var ico=el("div","pending-file-icon","📎");host.appendChild(ico);
  }
  var meta=el("div","pending-meta");
  meta.appendChild(el("div","pending-name",info.name));
  meta.appendChild(el("div","pending-size",humanSize(info.size)));
  host.appendChild(meta);
  var bar=el("div","pending-progress");var fill=el("i");bar.appendChild(fill);bar.hidden=true;host.appendChild(bar);
  var del=el("button","pdel","✕");del.type="button";del.setAttribute("aria-label",L("حذف المرفق","Remove attachment"));
  del.addEventListener("click",function(){if(info.url)URL.revokeObjectURL(info.url);pendingAttachment=null;renderPendingFile();});
  var send=el("button","psend",L("إرسال","Send"));send.type="button";
  send.addEventListener("click",function(){sendAttachment();});
  host.append(del,send);
  host._fill=fill;host._bar=bar;
}
var encodeWorker=null;
function getEncodeWorker(){
  if(encodeWorker)return encodeWorker;
  var src="self.onmessage=function(e){var bytes=new Uint8Array(e.data.buffer);var total=bytes.length;var parts=[];var SLICE=196608;var i=0;function step(){var end=Math.min(total,i+SLICE);var s='';var CH=8192;for(var j=i;j<end;j+=CH){s+=String.fromCharCode.apply(null,bytes.subarray(j,Math.min(end,j+CH)));}parts.push(btoa(s));i=end;self.postMessage({type:'progress',done:i,total:total});if(i<total){setTimeout(step,0);}else{self.postMessage({type:'done',b64:parts.join('')});}}step();};";
  encodeWorker=new Worker(URL.createObjectURL(new Blob([src],{type:"text/javascript"})));
  return encodeWorker;
}
function base64InWorker(buffer,onProgress){
  return new Promise(function(res,rej){
    var w=getEncodeWorker();
    var t0=performance.now();
    w.onmessage=function(e){
      var d=e.data;
      if(d.type==="progress"){ if(onProgress)onProgress(d.done/d.total); }
      else if(d.type==="done"){ window.__lastEncodeMs=Math.round(performance.now()-t0); res(d.b64); }
    };
    w.onerror=function(err){ rej(err); };
    w.postMessage({buffer:buffer},[buffer]);
  });
}
function blobToBase64(blob){
  return new Promise(function(res,rej){
    var r=new FileReader();
    r.onload=function(){var s=String(r.result);res(s.slice(s.indexOf(",")+1));};
    r.onerror=function(){rej(r.error);};
    r.readAsDataURL(blob);
  });
}
async function uploadAttachment(info){
  if(!db||!user) throw {code:"unavailable"};
  var fileId="f"+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
  var base64=await blobToBase64(info.blob);
  var chunks=Math.max(1,Math.ceil(base64.length/CHUNK_BYTES));
  var writes=[db.doc(TEAM+"/files/"+fileId).set({
    name:info.name,size:info.size,type:info.type,isImage:!!info.isImage,chunks:chunks,
    ownerUid:user.uid,ownerName:displayName(),createdAt:stamp()
  })];
  for(var i=0;i<chunks;i++){
    writes.push(db.doc(TEAM+"/files/"+fileId+"/chunks/"+String(i).padStart(4,"0")).set({data:base64.slice(i*CHUNK_BYTES,(i+1)*CHUNK_BYTES)}));
  }
  await Promise.all(writes);
  return {fileId:fileId,name:info.name,size:info.size,type:info.type,isImage:!!info.isImage,chunks:chunks};
}
async function fetchAttachmentBlob(ref){
  if(feedCache[ref.fileId])return feedCache[ref.fileId];
  if(localFiles[ref.fileId]){
    var lf=localFiles[ref.fileId];
    var lurl=URL.createObjectURL(lf.blob);feedCache[ref.fileId]=lurl;return lurl;
  }
  var snap=await db.collection(TEAM+"/files/"+ref.fileId+"/chunks").get();
  var parts=snap.docs.slice().sort(function(a,b){return a.id<b.id?-1:1;}).map(function(d){return d.data().data;});
  var bin=atob(parts.join(""));
  var bytes=new Uint8Array(bin.length);
  for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
  var url=URL.createObjectURL(new Blob([bytes],{type:ref.type||"application/octet-stream"}));
  feedCache[ref.fileId]=url;return url;
}
function renderAttachment(bubble,ref){
  var box=el("div","attach");
  if(ref.isImage){
    var img=el("img","attach-img");img.alt=ref.name||"";img.src="";
    img.style.maxWidth="100%";img.style.borderRadius="16px";img.style.display="block";
    box.appendChild(img);
    img.addEventListener("load",function(){var f=document.getElementById("feed");if(f)f.scrollTop=f.scrollHeight;});
    fetchAttachmentBlob(ref).then(function(u){img.src=u;}).catch(function(e){box.appendChild(el("div","attach-fail",L("الصورة مش راضية تحمل","Image failed to load")));console.error(e);});
  }else if((ref.type||"").indexOf("audio/")===0){
    renderAudioPlayer(box,ref);
  }else{
    var row=el("div","attach-file");
    row.appendChild(el("div","attach-icon","📄"));
    var meta=el("div","attach-meta");
    meta.appendChild(el("div","attach-name",ref.name||"file"));
    meta.appendChild(el("div","attach-size",humanSize(ref.size)));
    row.appendChild(meta);
    var dl=el("button","attach-dl",L("تحميل","Download"));dl.type="button";
    dl.addEventListener("click",function(){
      dl.disabled=true;dl.textContent=L("جاري التحميل…","Loading…");
      fetchAttachmentBlob(ref).then(function(u){
        var a=document.createElement("a");a.href=u;a.download=ref.name||"file";document.body.appendChild(a);a.click();a.remove();
        dl.disabled=false;dl.textContent=L("تحميل","Download");
      }).catch(function(e){dl.disabled=false;dl.textContent=L("تحميل","Download");toastError(e);});
    });
    row.appendChild(dl);box.appendChild(row);
  }
  bubble.appendChild(box);
}

/* ---------- custom glass audio player ---------- */
var audioPool={};
function injectEyeCSS(){
  if(document.getElementById("tsEyeCSS"))return;
  var st=document.createElement("style");st.id="tsEyeCSS";
  st.textContent=".pw-wrap{position:relative;display:block}"+
    ".pw-eye{position:absolute;top:50%;right:10px;transform:translateY(-50%);width:28px;height:28px;padding:0;"+
    "display:flex;align-items:center;justify-content:center;border-radius:50%;cursor:pointer;"+
    "border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:rgba(255,255,255,.75);"+
    "-webkit-tap-highlight-color:transparent}"+
    ".pw-eye svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.7}"+
    ".pw-eye.on{color:#5be3b0;border-color:rgba(91,227,176,.45)}"+
    ".pw-wrap input{padding-right:44px}";
  document.head.appendChild(st);
}
function injectPlayerCSS(){
  if(document.getElementById("tsPlayerCSS"))return;
  var st=document.createElement("style");st.id="tsPlayerCSS";
  st.textContent=
    ".tgp{display:flex;align-items:center;gap:10px;padding:8px 12px 8px 8px;border-radius:16px;"+
    "background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.18);"+
    "-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);min-width:210px;max-width:100%}"+
    ".tgp-btn{flex:0 0 34px;width:34px;height:34px;border-radius:50%;border:1px solid rgba(255,255,255,.25);"+
    "background:rgba(255,255,255,.16);color:#fff;display:flex;align-items:center;justify-content:center;"+
    "cursor:pointer;padding:0;line-height:1;font-size:13px;-webkit-tap-highlight-color:transparent}"+
    ".tgp-btn:active{transform:scale(.96)}"+
    ".tgp-btn svg{width:14px;height:14px;fill:currentColor}"+
    ".tgp-mid{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:6px}"+
    ".tgp-track{position:relative;height:4px;border-radius:99px;background:rgba(255,255,255,.22);overflow:hidden;cursor:pointer}"+
    ".tgp-fill{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:99px;background:#5be3b0}"+
    ".tgp-time{font-size:11px;opacity:.75;letter-spacing:.2px;direction:ltr;text-align:left}"+
    ".tgp-load{font-size:12px;opacity:.7}";
  document.head.appendChild(st);
}
function fmtSec(s){
  if(!isFinite(s)||s<0)s=0;
  var m=Math.floor(s/60),r=Math.round(s%60);if(r===60){m++;r=0;}
  return m+":"+(r<10?"0":"")+r;
}
function audioFor(ref){
  var key=ref.fileId||"";
  if(audioPool[key])return audioPool[key];
  var entry={audio:new Audio(),url:null,ready:false,error:false,playing:false};
  entry.audio.preload="metadata";
  entry.audio.dataset.file=key;
  audioPool[key]=entry;
  if(ref.localUrl){entry.url=ref.localUrl;entry.audio.src=ref.localUrl;entry.ready=true;return entry;}
  fetchAttachmentBlob(ref).then(function(u){
    entry.url=u;entry.audio.src=u;entry.ready=true;
    var ui=document.querySelector('.tgp[data-file="'+key+'"]');
    if(ui)ui.dispatchEvent(new CustomEvent("tgp-ready"));
  }).catch(function(e){
    entry.error=true;
    var ui=document.querySelector('.tgp[data-file="'+key+'"]');
    if(ui)ui.dispatchEvent(new CustomEvent("tgp-error"));
    console.error(e);
  });
  return entry;
}
function renderAudioPlayer(box,ref){
  injectPlayerCSS();
  var entry=audioFor(ref);
  var a=entry.audio;
  var wrap=el("div","tgp");wrap.dataset.file=ref.fileId||"";
  var btn=el("button","tgp-btn");btn.type="button";
  var mid=el("div","tgp-mid");
  var track=el("div","tgp-track");var fill=el("i","tgp-fill");track.appendChild(fill);
  var time=el("div","tgp-time","0:00 / 0:00");
  var sp=el("button","tgp-speed","1x");sp.type="button";
  sp.setAttribute("aria-label",L("سرعة التشغيل","Playback speed"));
  sp.addEventListener("click",function(ev){
    ev.preventDefault();ev.stopPropagation();
    var r=a.playbackRate===1?1.5:(a.playbackRate===1.5?2:1);
    a.playbackRate=r;sp.textContent=r+"x";
  });
  mid.append(track,time);wrap.append(btn,mid,sp);box.appendChild(wrap);
  function icon(){
    btn.innerHTML=a.paused
      ? '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
    btn.setAttribute("aria-label",a.paused?L("تشغيل","Play"):L("إيقاف","Pause"));
  }
  function paint(){
    var d=isFinite(a.duration)?a.duration:0;
    var p=d?a.currentTime/d:0;
    fill.style.width=Math.max(0,Math.min(100,p*100))+"%";
    time.textContent=fmtSec(a.currentTime)+" / "+fmtSec(d);
    icon();
  }
  if(!entry.ready&&!entry.error){
    time.textContent=L("بيتحمل…","Loading…");
  }
  wrap.addEventListener("tgp-ready",paint);
  wrap.addEventListener("tgp-error",function(){time.textContent=L("التسجيل مش راضي يحمل","Recording failed to load");});
  a.addEventListener("timeupdate",paint);
  a.addEventListener("durationchange",paint);
  a.addEventListener("play",paint);
  a.addEventListener("pause",paint);
  a.addEventListener("ended",function(){a.currentTime=0;paint();});
  btn.addEventListener("click",function(ev){
    ev.preventDefault();ev.stopPropagation();
    if(entry.error)return;
    if(a.paused){a.play().catch(function(e){console.error(e);});}else{a.pause();}
  });
  track.addEventListener("click",function(ev){
    if(!isFinite(a.duration)||!a.duration)return;
    var r=track.getBoundingClientRect();
    var x=Math.max(0,Math.min(1,(ev.clientX-r.left)/r.width));
    a.currentTime=x*a.duration;paint();
  });
  paint();
  return wrap;
}

/* ---------- hooks into the page ---------- */
function hooks(){
  var _renderProject=renderProject;
  renderProject=function(){
    _renderProject();
    try{
      var f0=$("feed");if(f0)f0.dataset.sig="";
      if(mode==="cloud"&&user&&current)renderCloudFeed(f0);
      else if(current&&!user)paintCachedFeed(current.id);
      paintBanner();
    }catch(e){console.error(e);}
  };
  window.addEventListener("focus",paintComposer);
  (function(){
    var miT=$("messageInput");
    if(miT&&!miT.__tsTyping){miT.__tsTyping=1;miT.addEventListener("input",noteTyping);}
  })();
  function queueOutgoing(text,pid){
    var mid="m"+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
    pendingSends.push({id:mid,pid:pid,text:text,at:Date.now()});
    savePending();
    var fd=$("feed");
    if(fd){
      var row=el("div","msg mine pending-msg");
      var bub=el("div","bubble");bub.textContent=text;
      row.appendChild(bub);row.setAttribute("data-pending",mid);row.style.opacity=".55";
      fd.appendChild(row);fd.scrollTop=fd.scrollHeight;
    }
  }
  var _sendChatMessage=sendChatMessage;
  sendChatMessage=function(){
    var miq=$("messageInput");
    var txq=miq?miq.value.trim():"";
    var readyQ=authResolved&&user&&db&&connState==="online";
    var expectCloud=(!authResolved&&!!(cachedId||idbUser))||(authResolved&&!!user);
    if(!readyQ&&expectCloud){
      if(!txq||!current)return;
      miq.value="";miq.dispatchEvent(new Event("input",{bubbles:true}));
      queueOutgoing(txq,current.id);
      if(!authResolved)loud(L("هيتبعت أول ما الجلسة تتأكد","Will send as soon as the session confirms"));
      if(authResolved&&user)probeConn();
      return;
    }
    if(!authResolved){
      var mi0=$("messageInput");
      var t0=mi0?mi0.value.trim():"";
      if(!t0||!current)return;
      mi0.value="";mi0.dispatchEvent(new Event("input",{bubbles:true}));
      var pid0=current.id;
      var mid0="m"+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
      pendingSends.push({id:mid0,pid:pid0,text:t0,at:Date.now()});
      savePending();
      loud(L("هيتبعت أول ما الجلسة تتأكد","Will send as soon as the session confirms"));
      var fd0=$("feed");
      if(fd0){
        var row=el("div","msg mine pending-msg");
        var bub=el("div","bubble");
        bub.textContent=t0;
        row.appendChild(bub);
        row.setAttribute("data-pending",mid0);
        row.style.opacity=".55";
        fd0.appendChild(row);
        fd0.scrollTop=fd0.scrollHeight;
      }
      return;
    }
    if(user&&current){
      if(pendingAttachment){sendAttachment();return;}
      var input=$("messageInput");
      var text=input?input.value.trim():"";
      if(!text)return;
      if(connState!=="online"){
        loud(L("مش متصلين بالتيم — الرسالة مش هتتبعت. ","Not connected to the team — the message was not sent. ")+statusLine());
        if(connState==="offline")probeConn();
        return;
      }
      input.value="";
      input.dispatchEvent(new Event('input',{bubbles:true}));
      sendMessageCloud(text).then(function(){var f=$("feed");if(f)f.scrollTop=f.scrollHeight;})
        .catch(function(err){
          if(input)input.value=text;
          toastError(err);
          var c=(err&&err.code)||"";
          if(c.indexOf("unavailable")>=0||c.indexOf("network")>=0||c.indexOf("deadline")>=0)probeConn();
        });
      return;
    }
    return _sendChatMessage();
  };
  var _addGoal=addGoal;
  addGoal=function(){
    if(user&&current){
      var input=$("goalInput");var v=input?input.value.trim():"";
      if(!v){if(input)input.focus();return;}
      input.value="";
      addGoalCloud(current.id,v).then(function(){setGoalsOpen(true);}).catch(function(err){if(input)input.value=v;toastError(err);});
      return;
    }
    return _addGoal();
  };
  var _deleteGoal=deleteGoal;
  deleteGoal=function(pid,tid){
    var g=(cloudGoals[pid]||[]).filter(function(x){return x.id===tid;})[0];
    if(user&&g){
      db.doc(TEAM+"/projects/"+pid+"/goals/"+tid).update({deleted:true,deletedAt:stamp(),deletedBy:user.uid}).then(function(){
        customState.goalBin=(customState.goalBin||[]).concat({id:makeId("bin"),projectId:pid,task:{id:tid,ar:g.ar,en:g.en},index:0,builtin:false,cloud:true,deletedBy:user.uid,at:new Date().toISOString()});
        saveCustom();
        loud(L("اتنقلت للمحذوفات — تقدر ترجعها","Moved to the bin — you can restore it"));
      }).catch(toastError);
      return;
    }
    if(user){
      /* v68: removing a template goal is stored on the team so every member loses it.
         The doc uses exactly the shape a normal goal uses (the team rules accept that
         create plus the same soft-delete update), and the template id lives in the id. */
      var markRemoved=function(){
        try{var curT=customState.removed[pid]||[];if(curT.indexOf(tid)<0){customState.removed[pid]=curT.concat([tid]);saveCustom();}}catch(e){}
        var f=$("feed");if(f){f.dataset.sig="";renderCloudFeed(f);}
        loud(L("اتشالت من التيم","Removed for the team"));
      };
      removeTemplateGoal(pid,tid).then(markRemoved).catch(toastError);
      return;
    }
    return _deleteGoal(pid,tid);
  };
  var _restoreGoal=restoreGoal;
  restoreGoal=function(binId){
    var bin=customState.goalBin||[];
    var entry=bin.filter(function(x){return x.id===binId;})[0];
    if(user&&entry&&entry.cloud){
      if(entry.deletedBy&&user&&entry.deletedBy!==user.uid){loud(L("الحذف ده من عضو تاني — هو اللي يقدر يرجعه","Another member deleted this one — only they can restore it"));return;}
      db.doc(TEAM+"/projects/"+entry.projectId+"/goals/"+entry.task.id).update({deleted:false,deletedAt:null,deletedBy:null}).then(function(){
        customState.goalBin=bin.filter(function(x){return x.id!==binId;});saveCustom();renderSection();
        loud(L("رجعت مكانها","Restored"));
      }).catch(toastError);
      return;
    }
    if(user){loud(L("الحذف ده محلي ومش على التيم","That deletion is local only, not on the team"));return;}
    return _restoreGoal(binId);
  };
  var _sendPendingClip=sendPendingClip;
  sendPendingClip=async function(){
    var readyC=authResolved&&user&&db&&connState==="online";
    if(pendingClip&&current&&!readyC&&(cachedId||idbUser)){
      var c0=pendingClip;clearPendingClip();
      pendingClips.push({pid:current.id,clip:c0});
      var fc=$("feed");
      if(fc){
        var row0=el("div","msg mine pending-msg");var b0=el("div","bubble");
        b0.textContent=L("رسالة صوتية — هتتبعت أول ما يتصل","Voice message — will send as soon as it connects");
        row0.appendChild(b0);row0.style.opacity=".55";fc.appendChild(row0);fc.scrollTop=fc.scrollHeight;
      }
      loud(L("هتتبعت أول ما يتصل","Will send as soon as it connects"));
      return;
    }
    if(user&&current&&pendingClip){
      var clip=pendingClip;
      if(clip.blob&&clip.blob.size>MAX_FILE){loud(L("التسجيل أكبر من ٢ ميجا — سجّل مقطع أقصر","The recording is over 2 MB — record a shorter clip"));return;}
      if(clip.sending)return;
      clip.sending=true;
      var host=document.getElementById("pendingClip");
      var timeEl=host?host.querySelector(".ptime"):null;
      var sendBtn=host?host.querySelector(".psend"):null;
      var delBtn=host?host.querySelector(".pdel"):null;
      var original=timeEl?timeEl.textContent:"";
      if(sendBtn)sendBtn.disabled=true;
      if(delBtn)delBtn.disabled=true;
      diag("voice-upload-start",clip.blob.size);
      if(timeEl)timeEl.textContent=L("بيتبعت…","Sending…");
      var pid=current.id;
      var tempId="t"+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
      var tempMsg={id:tempId,authorUid:user.uid,authorName:displayName(),createdAt:Date.now(),pending:true,attachment:{fileId:tempId,name:"voice.webm",size:clip.blob.size,type:clip.mimeType||"audio/webm",isImage:false,localUrl:URL.createObjectURL(clip.blob)}};
      (pendingCloudMsgs[pid]=pendingCloudMsgs[pid]||[]).push(tempMsg);
      clearPendingClip();
      var f=$("feed");if(f){f.dataset.sig="";renderCloudFeed(f);}
      var guardFired=false,guardTimer=null;
      var writeChain=(async function(){
        var vref=await uploadAttachment({blob:clip.blob,name:"voice-"+Date.now().toString(36)+".webm",size:clip.blob.size,type:clip.mimeType||"audio/webm",isImage:false});
        await db.collection(TEAM+"/projects/"+pid+"/messages").add({text:"",authorUid:user.uid,authorName:displayName(),createdAt:stamp(),attachment:vref});
        return true;
      })();
      guardTimer=setTimeout(function(){
        guardFired=true;
        pendingCloudMsgs[pid]=(pendingCloudMsgs[pid]||[]).filter(function(m){return m.id!==tempId;});
        var fg=$("feed");if(fg){fg.dataset.sig="";renderCloudFeed(fg);}
        clip.sending=false;
        if(!pendingClip)setPendingClip(clip);
        loud(L("الاتصال مقطوع — التسجيل رجع للكومبوزر، ابعته تاني لما النت يرجع","The connection dropped — the clip is back in the composer, send it again when the network returns"));
      },10000);
      try{
        await writeChain;
        clearTimeout(guardTimer);
        if(!guardFired){
          diag("voice-upload-done");
          pendingCloudMsgs[pid]=(pendingCloudMsgs[pid]||[]).filter(function(m){return m.id!==tempId;});var f2=$("feed");if(f2){f2.dataset.sig="";renderCloudFeed(f2);}
          clearPendingClip();
        }
      }catch(err){
        clearTimeout(guardTimer);
        if(guardFired)return;
        clip.sending=false;
        if(timeEl)timeEl.textContent=original;
        if(sendBtn)sendBtn.disabled=false;
        if(delBtn)delBtn.disabled=false;
        diag("voice-upload-failed",(err&&err.code)||"");
        pendingCloudMsgs[pid]=(pendingCloudMsgs[pid]||[]).filter(function(m){return m.id!==tempId;});var f3=$("feed");if(f3){f3.dataset.sig="";renderCloudFeed(f3);}
        setPendingClip(clip);
        toastError(err);
      }
      return;
    }
    return _sendPendingClip();
  };
  var _setPendingClip=setPendingClip;
  setPendingClip=function(clip){
    _setPendingClip(clip);
    diag("recording-finished",clip&&clip.blob?clip.blob.size:0);
    if(recDeferred){recDeferred=false;if(view==="proj"&&current)renderProject();}
  };
  var _openProject=openProject;
  openProject=function(id){
    _openProject(id);
    if(mode==="cloud"&&user)watchProject(id);
  };
  var _applyLang=applyLang;
  applyLang=function(){
    _applyLang();
    paintChip();paintAuth();paintBell();
    var ab=$("attachBtn");if(ab)ab.setAttribute("aria-label",L("إرفاق ملف","Attach a file"));
    if(pendingAttachment)renderPendingFile();
    if(mode==="cloud"&&user&&view==="proj"&&current)renderCloudFeed($("feed"));
  };
  document.getElementById("tasks").addEventListener("change",function(e){
    var id=e.target&&e.target.id;if(!id||!current)return;
    var g=(cloudGoals[current.id]||[]).filter(function(x){return x.id===id;})[0];
    if(!g||!user)return;
    db.doc(TEAM+"/projects/"+current.id+"/goals/"+id).update({done:!!e.target.checked}).catch(toastError);
  },true);
}
function addAttachButton(){
  var box=document.querySelector(".composer .box");
  if(!box||$("attachBtn"))return;
  var btn=el("button","mic attach-btn");btn.id="attachBtn";btn.type="button";
  btn.setAttribute("aria-label",L("إرفاق ملف","Attach a file"));
  btn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" style="width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round"><path d="M20 11.5 12.6 19a4.6 4.6 0 0 1-6.5-6.5l7.6-7.6a3.1 3.1 0 0 1 4.4 4.4l-7.5 7.5a1.6 1.6 0 0 1-2.3-2.3l6.9-6.9"/></svg>';
  btn.addEventListener("click",pickAttachment);
  var mic=$("startRecording");
  if(mic)box.insertBefore(btn,mic);else box.appendChild(btn);
}
function maybePromptAuth(){
  if(!authResolved||authOpen||user)return;
  if(cachedId)return;
  var dismissed=false;
  try{dismissed=localStorage.getItem(DISMISS_KEY)==="1";}catch(e){}
  if(dismissed)return;
  openAuth("signin");
}
/* ---------- v69: a pasted image becomes an attachment ---------- */
async function acceptPastedFile(file){
  if(!file)return;
  try{
    var info=await prepareFile(file);
    if(!info.isImage&&info.size>MAX_FILE){loud(L("الملف أكبر من الحد (2 ميجا)","That file is over the 2 MB limit"));return;}
    pendingAttachment=info;
    renderPendingFile();
    loud(L("الصورة بقت مرفق — دوس إرسال","The image is attached — press send"));
  }catch(e){toastError(e);}
}
try{window.__tsAcceptPastedFile=acceptPastedFile;}catch(e){}

/* ---------- v68: attachments (photos and files) actually send ---------- */
var attachBusy=false;
async function sendAttachment(){
  var att=pendingAttachment;
  if(!att||!current)return;
  if(attachBusy)return;
  if(!(user&&db&&connState==="online")){
    loud(L("مش متصلين بالتيم — المرفق هيتبعت أول ما النت يرجع","Not connected to the team — the attachment will send when the connection is back"));
    if(connState==="offline")probeConn();
    return;
  }
  attachBusy=true;
  var pid=current.id;
  var mi=$("messageInput");
  var text=mi?mi.value.trim():"";
  if(mi){mi.value="";mi.dispatchEvent(new Event("input",{bubbles:true}));}
  pendingAttachment=null;renderPendingFile();
  var tempId="a"+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
  var localUrl=att.url||(att.blob?URL.createObjectURL(att.blob):"");
  var tmp={id:tempId,authorUid:user.uid,authorName:displayName(),createdAt:Date.now(),pending:true,text:text,
    attachment:{fileId:tempId,name:att.name,size:att.size,type:att.type,isImage:!!att.isImage,localUrl:localUrl}};
  (pendingCloudMsgs[pid]=pendingCloudMsgs[pid]||[]).push(tmp);
  var f=$("feed");if(f){f.dataset.sig="";renderCloudFeed(f);f.scrollTop=f.scrollHeight;}
  diag("attach-upload-start",att.size);
  try{
    var vref=await uploadAttachment({blob:att.blob,name:att.name,size:att.size,type:att.type,isImage:!!att.isImage});
    var bodyA=String(text==null?"":text);
    if(replyTarget){bodyA=Q_MARK+replyTarget.id+"\u2063"+bodyA;clearReplyTarget();}
    var ref=await db.collection(TEAM+"/projects/"+pid+"/messages").add({text:bodyA,authorUid:user.uid,authorName:displayName(),createdAt:stamp(),attachment:vref});
    try{localFiles[vref.fileId]=att;}catch(e){}
    try{pingPush(pid,ref.id);}catch(e){}
    pendingCloudMsgs[pid]=(pendingCloudMsgs[pid]||[]).filter(function(m){return m.id!==tempId;});
    var f2=$("feed");if(f2){f2.dataset.sig="";renderCloudFeed(f2);f2.scrollTop=f2.scrollHeight;}
    diag("attach-upload-done");
    loud(L("المرفق اتبعت ✅","Attachment sent ✅"));
  }catch(err){
    pendingCloudMsgs[pid]=(pendingCloudMsgs[pid]||[]).filter(function(m){return m.id!==tempId;});
    var f3=$("feed");if(f3){f3.dataset.sig="";renderCloudFeed(f3);}
    if(!pendingAttachment){pendingAttachment=att;renderPendingFile();}
    toastError(err);
  }
  attachBusy=false;
}
try{window.sendAttachment=sendAttachment;}catch(e){}
var diagLog=[];
function diag(ev,extra){
  try{
    diagLog.push({t:Math.round(performance.now()),ev:ev,d:extra===undefined?null:extra,rec:isRecording()});
    if(diagLog.length>80)diagLog.shift();
  }catch(e){}
}
window.__tsDiag=function(){return diagLog.slice();};
function isRecording(){
  var bar=document.getElementById("recBar");
  return !!(bar&&bar.classList.contains("on"));
}
function addEyeToggles(root){
  var scope=root||document;
  var inputs=scope.querySelectorAll('input[type="password"]');
  for(var i=0;i<inputs.length;i++){
    (function(inp){
      if(inp.dataset.eye)return;
      inp.dataset.eye="1";
      var wrap=document.createElement("span");wrap.className="pw-wrap";
      inp.parentNode.insertBefore(wrap,inp);
      wrap.appendChild(inp);
      var b=document.createElement("button");b.type="button";b.className="pw-eye";
      b.setAttribute("aria-label",L("إظهار الباسورد","Show password"));
      b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 12S5 5.5 12 5.5 22.5 12 22.5 12 19 18.5 12 18.5 1.5 12 1.5 12Z"/><circle cx="12" cy="12" r="3.2"/></svg>';
      b.addEventListener("click",function(ev){
        ev.preventDefault();ev.stopPropagation();
        var target=wrap.querySelector("input");
        if(!target)return;
        var s1=target.selectionStart,s2=target.selectionEnd;
        var showing=target.type==="text";
        target.type=showing?"password":"text";
        b.classList.toggle("on",!showing);
        b.setAttribute("aria-label",showing?L("إظهار الباسورد","Show password"):L("إخفاء الباسورد","Hide password"));
        try{target.focus();target.setSelectionRange(s1,s2);}catch(e){}
      });
      wrap.appendChild(b);
    })(inputs[i]);
  }
}
function readyForWrites(){ return (authResolved||!!idbUser) && (!user || (!!db && connState==="online")); }
function paintComposer(){
  var send=document.getElementById("sendMessage");
  if(!send)return;
  if(isRecording())return;
  /* v59: nothing in the composer waits on Firebase — typing, recording and sending
     are live from the first frame; a send that cannot reach the team is queued. */
  var mi=document.getElementById("messageInput");
  if(mi){mi.disabled=false;mi.setAttribute("aria-disabled","false");}
  var mic=document.getElementById("startRecording");
  if(mic){mic.disabled=false;mic.setAttribute("aria-disabled","false");}
  var at=document.getElementById("attachBtn");
  if(at){at.disabled=false;at.setAttribute("aria-disabled","false");}
  send.disabled=false;
  send.setAttribute("aria-disabled","false");
  send.title=(user&&connState==="denied")?L("الحساب مش عضو في التيم","This account is not a team member"):"";
}
function capInputs(){
  var mi=document.getElementById("messageInput");
  if(mi&&!mi.getAttribute("maxlength"))mi.setAttribute("maxlength","4000");
  var gi=document.getElementById("goalInput");
  if(gi&&!gi.getAttribute("maxlength"))gi.setAttribute("maxlength","500");
}
async function boot(){
  probeGoogleNet();probeClockSkew();watchAuthIframe();
  setTimeout(function(){ if(!authResolved){authSlow=true;try{paintBanner();}catch(e){}} },15000);
  readFirebaseIdb(function(u){
    if(!u)return;
    idbUser=u;
    try{paintChip();paintComposer();}catch(e){}
  });
  buildAuthUI();accountChip();buildPill();addAttachButton();hooks();capInputs();paintComposer();paintBadges();injectEyeCSS();addEyeToggles(document);
  try{T.uiReady=Math.round(performance.now());}catch(e){}
  (function(){
    try{ if(window.__ctDbg&&window.__ctPushEndpoint)PUSH_ENDPOINT=String(window.__ctPushEndpoint); }catch(e){}
    var bb=$("bellBtn");
    if(bb&&!bb.__ctBound){bb.__ctBound=true;bb.addEventListener("click",function(ev){ev.preventDefault();toggleBell();});}
    if(isStandalone()&&notifPermission()==="granted"&&!bellWanted())setBellWanted(true);
    paintBell();
    try{
      if(navigator.serviceWorker)navigator.serviceWorker.addEventListener("message",function(e){
        var d=e.data||{};
        if(d&&d.type==="ct-open"&&d.pid){try{openProject(d.pid);}catch(err){}}
      });
    }catch(e){}
    if(bellReady())enablePush();
  })();
  try{
    installGapiStub();
    if(!window.firebase){
      await loadScript(SDK+"firebase-app-compat.11.0.2.js");
      try{
        await Promise.all([loadScript(SDK+"firebase-auth-compat.11.0.2.js"),loadScript(SDK+"firebase-firestore-compat.11.0.2.js")]);
      }catch(e){
        await Promise.all([loadScript(SDK+"firebase-auth-compat.11.0.2.js"),loadScript(SDK+"firebase-firestore-compat.11.0.2.js")]);
      }
    }
    if(!window.firebase||!firebase.initializeApp)throw new Error("sdk missing");
    firebase.initializeApp(FBCONFIG);
    try{T.sdk=Math.round(performance.now());}catch(e){}
    fbauth=firebase.auth();fbstore=firebase.firestore();db=fbstore;
    try{fbstore.enablePersistence({synchronizeTabs:true}).catch(function(){});}catch(e){}
    mode="cloud";
    fbauth.getRedirectResult().catch(function(err){
      var code=(err&&(err.code||err.message))||"";
      if(!code)return;
      if(code.indexOf("account-exists-with-different-credential")>=0)
        setAuthError(L("الإيميل ده مسجل بطريقة دخول تانية — جرّب بالإيميل والباسورد.","That email is registered with another sign-in method — use email and password."));
      else setAuthError(authErrorText(err));
    });
    paintComposer();
    window.addEventListener("online",function(){probeConn();flushPending();});
    window.addEventListener("offline",function(){setConn("offline","browser offline");});
    try{
      fbauth.onIdTokenChanged(function(){
        try{ if(T.auth&&!T.token&&(performance.now()-T.auth)>1000){T.token=Math.round(performance.now());} }catch(e){}
      });
    }catch(e){}
    try{
      if(navigator.serviceWorker){
        if(navigator.serviceWorker.controller){T.sw=Math.round(performance.now());}
        navigator.serviceWorker.ready.then(function(){ if(!T.sw)T.sw=Math.round(performance.now()); }).catch(function(){});
      }
    }catch(e){}
    try{T.listener=Math.round(performance.now());}catch(e){}
    fbauth.onAuthStateChanged(function(u){
      removeGapiStub();
      var wasSignedIn=!!user;
      try{if(!T.auth)T.auth=Math.round(performance.now());}catch(e){}
      authResolved=true;
      T.state=u?"signed-in":"signed-out";
      try{
        if(u){sawSignedIn=true;cachedId={uid:u.uid,name:memberName(u)};localStorage.setItem(IDKEY,JSON.stringify({uid:u.uid,name:memberName(u)}));}
        else if(sawSignedIn||wasSignedIn){cachedId=null;localStorage.removeItem(IDKEY);}
      }catch(e){}
      if(!u)idbUser=null;
      else if(idbUser&&u.uid!==idbUser.uid)idbUser={uid:u.uid,email:u.email||"",displayName:u.displayName||""};
      onUser(u);
      if(u){probeConn();try{if(bellReady())enablePush();}catch(e){}}
      else setConn("local","no-user");
      paintComposer();
      try{if(!T.chip)T.chip=Math.round(performance.now());}catch(e){}
      flushPending();
      if(!u)maybePromptAuth();
    });
  }catch(e){
    mode="offline";setConn("offline","sdk init failed: "+(e&&e.message||""));console.warn("shared mode off:",e&&e.message);
  }
}
window.renderAttachmentInto=renderAttachment;
try{window.__tsT=T;window.__tsReport=timingReport;window.__tsIdb=readFirebaseIdb;}catch(e){}
/* v59 debug-only harness: drives the queue without a real session.
   Unreachable unless the page is opened with ?debug=1 or localStorage ct_debug=1. */
window.__tsPaintCache=function(pid){return paintCachedFeed(pid);};
window.__tsNotif=function(){return {perm:notifPermission(),wanted:bellWanted(),ready:bellReady()};};
window.__ctNotifBody=notifBody;
window.__ctHide=function(){return hideContent();};
window.__tsSub=function(){return {id:subDocId,save:savePushSubscription,prune:pruneSubscriptions,ping:pingPush,setDb:function(d){db=d;},endpoint:function(){return PUSH_ENDPOINT;},setEndpoint:function(v){PUSH_ENDPOINT=v;}};};
window.__tsSim=function(o){
  if(!window.__ctDbg)return {error:"debug off"};
  o=o||{};
  if(o.auth){
    authResolved=true;
    user={uid:o.uid||"sim-uid",displayName:o.name||"Eslam Ezz",email:o.email||"sim@example.com"};
    if(o.token)user.getIdToken=function(){return Promise.resolve(o.token);};
    if(!db)db={collection:function(){return {add:function(){return Promise.resolve();}};},doc:function(){return {get:function(){return Promise.resolve({});}};}};
    connState="online";
    try{paintChip();paintComposer();}catch(e){}
  }
  if(o.recv){
    var pid0=o.recv.pid||((typeof current!=="undefined"&&current)?current.id:"masaahtna");
    var mm={id:o.recv.id||("sim"+Date.now()),authorUid:o.recv.uid||"sim-other-uid",authorName:o.recv.name||"Muse",text:o.recv.text||"",createdAt:Date.now(),attachment:null};
    (cloudMsgs[pid0]=cloudMsgs[pid0]||[]).push(mm);
    maybeNotify(pid0,[mm]);
    if(view==="proj"&&current&&current.id===pid0){var f=$("feed");if(f)renderCloudFeed(f);}
  }
  if(o.clearLog)window.__tsSendLog=[];
  flushPending();
  return {queued:pendingSends.length,clips:pendingClips.length,ready:!!(authResolved&&user)};
};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
})();
