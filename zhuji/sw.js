'use strict';
const PREFIX='zhuji-'+self.registration.scope;
const CACHE=PREFIX+'v1.0.0';
const ASSETS=['./','./index.html','./style.css','./core.js','./app.js','./icon.svg','./manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')self.skipWaiting();});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
 const known=ASSETS.map(p=>new URL(p,self.registration.scope).href);
 if(event.request.mode!=='navigate'&&!known.includes(url.href))return;
 event.respondWith(caches.open(CACHE).then(async cache=>{
  const cached=await cache.match(event.request,{ignoreSearch:true});
  if(cached)return cached;
  if(event.request.mode==='navigate')return (await cache.match(new URL('./index.html',self.registration.scope).href))||fetch(event.request);
  return fetch(event.request);
 }));
});
