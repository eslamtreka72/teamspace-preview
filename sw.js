const CACHE_NAME='teamspace-shell-v51';
const APP_SHELL=['./','./index.html','./ct-wordmark.svg','./cloud.js','./manifest.webmanifest','./ct-icon-192.png','./ct-icon-512.png','./avatar-eslam.jpg','./instinct-logo.png','./muse-logo.png'];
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
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
  event.respondWith(
    fetch(request).then(response=>{
      if(response&&response.ok){const copy=response.clone();caches.open(CACHE_NAME).then(cache=>cache.put(request,copy)).catch(()=>{});}
      return response;
    }).catch(()=>caches.match(request).then(hit=>hit||caches.match(request,{ignoreSearch:true})).then(hit=>hit||new Response('',{status:504,statusText:'offline'})))
  );
});
