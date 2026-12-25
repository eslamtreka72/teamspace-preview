const CACHE_NAME='teamspace-shell-v61';
const APP_SHELL=['./','./index.html','./ct-wordmark.svg','./cloud.js','./manifest.webmanifest','./ct-icon-192.png','./ct-icon-512.png','./avatar-eslam.jpg','./instinct-logo.png','./muse-logo.png','./firebase-app-compat.11.0.2.js','./firebase-auth-compat.11.0.2.js','./firebase-firestore-compat.11.0.2.js'];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(APP_SHELL)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('teamspace-shell-')&&key!==CACHE_NAME).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
// Network first for everything on this origin: an online visitor always gets the
// current build, and the cache is only the offline fallback. A version query on
// the script tag (cloud.js?v=NN) makes even an older installed worker miss its
// cache and pull the new file.
// The Firebase SDK is self-hosted next to the page with the version pinned in the file
// names, so those files never change: serve them from the precache first, which is
// what removes the network wait from a cold open.
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method==='GET'&&new URL(request.url).origin===self.location.origin&&new URL(request.url).pathname.indexOf('/firebase-')>=0){
    event.respondWith(
      caches.open(CACHE_NAME).then(cache=>cache.match(request).then(hit=>hit||fetch(request).then(response=>{
        if(response&&response.ok){cache.put(request,response.clone()).catch(()=>{});}
        return response;
      })))
    );
    return;
  }
  if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
  event.respondWith(
    fetch(request).then(response=>{
      if(response&&response.ok){const copy=response.clone();caches.open(CACHE_NAME).then(cache=>cache.put(request,copy)).catch(()=>{});}
      return response;
    }).catch(()=>caches.match(request).then(hit=>hit||caches.match(request,{ignoreSearch:true})).then(hit=>hit||new Response('',{status:504,statusText:'offline'})))
  );
});

// v60 — notifications. A push from the team service arrives here even when no tab
// is open; tapping it brings the app forward and asks it to open that project.
self.addEventListener('push',event=>{
  let data={};
  try{data=event.data?event.data.json():{};}catch(e){try{data={body:event.data.text()};}catch(e2){data={};}}
  const title=data.title||'رسالة جديدة';
  const opts={body:data.body||'',icon:'./ct-icon-192.png',badge:'./ct-icon-192.png',tag:data.tag||'ct-msg',renotify:true,data:data.data||{pid:data.pid||null,url:'./'}};
  event.waitUntil(self.registration.showNotification(title,opts));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const info=event.notification.data||{};
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    for(const c of list){
      if('focus' in c){ try{c.postMessage({type:'ct-open',pid:info.pid||null});}catch(e){} return c.focus(); }
    }
    if(self.clients.openWindow)return self.clients.openWindow(info.url||'./');
  }));
});
