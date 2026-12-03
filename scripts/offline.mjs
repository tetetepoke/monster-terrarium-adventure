import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const names=(await readdir('dist',{recursive:true,withFileTypes:true}))
  .filter(f=>f.isFile()&&f.name!=='sw.js')
  .map(f=>[f.parentPath.replace(/^dist\/?/,''),f.name].filter(Boolean).join('/')).sort();
const hash=createHash('sha256');
hash.update(await readFile(new URL(import.meta.url)));
for(const file of names)hash.update(await readFile('dist/'+file));
const cache='mtAdventure.shell.'+hash.digest('hex').slice(0,16);
await writeFile('dist/sw.js',`
const cache=${JSON.stringify(cache)};
const base=self.registration.scope;
const urls=${JSON.stringify(names)}.map(file=>new URL(file,base).href);
self.addEventListener('install',event=>event.waitUntil(caches.open(cache).then(store=>store.addAll(urls)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const prefix='mtAdventure.shell.';
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cache)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  if(event.request.mode==='navigate'&&event.request.url.startsWith(base)){
    event.respondWith((async()=>{
      try{
        const response=await fetch(event.request,{cache:'no-cache'});
        if(response.ok)return response;
      }catch{}
      return (await (await caches.open(cache)).match(new URL('index.html',base).href,{ignoreVary:true}))||Response.error();
    })());
  }else if(urls.includes(event.request.url)){
    event.respondWith((async()=> (await (await caches.open(cache)).match(event.request.url,{ignoreVary:true}))||fetch(event.request))());
  }
});
`);
