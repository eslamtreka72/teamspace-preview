const CACHE_NAME='teamspace-shell-v53';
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
// The Firebase SDK is pinned to a version in its URL, so its files never change:
// serve them from cache first. That removes the three CDN round-trips that made
// sign-in resolve late on a slow phone connection.
const SDK_CACHE='teamspace-sdk-v1';
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method==='GET'&&request.url.indexOf('https://www.gstatic.com/firebasejs/')===0){
    event.respondWith(
      caches.open(SDK_CACHE).then(cache=>cache.match(request).then(hit=>hit||fetch(request).then(response=>{
        if(response&&(response.ok||response.type==='opaque')){cache.put(request,response.clone()).catch(()=>{});}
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
