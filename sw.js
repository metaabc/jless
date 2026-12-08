/* JLess 離線外殼：只快取程式碼，不快取任何個人資料或相片 */
var CACHE='jless-shell-v19';
var SHARE_INBOX='jless-share-inbox-v1';
var SHELL=[
  './','./index.html','./theme.css','./theme.js','./share.js','./backup.js','./ga.js','./help.js','./jless-common.js','./jless-secure.js','./icons.js',
  './favicon.svg','./manifest.json','./album-manifest.json','./jless-logo.svg','./jless-og.png',
  './todo.html','./quickbook.html','./note.html','./habit.html','./metric.html','./leave.html','./absence.html',
  './wealth.html','./bookmark.html','./remember.html','./voucher.html','./consume.html','./album.html',
  './ocr.html','./excel.html','./calc.html','./timer.html','./member.html','./share.html','./sync.html','./pt.html',
  './guide-consumer-voucher.html','./guide-rental-yield.html','./guide-spaced-repetition.html'
];
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){return c.addAll(SHELL).catch(function(){});}).then(function(){return self.skipWaiting();}));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.map(function(k){if(k!==CACHE)return caches.delete(k);}));
  }).then(function(){return self.clients.claim();}));
});
/* 定時通知：點通知直接回到對應應用（關掉頁面也能響） */
self.addEventListener('notificationclick',function(e){
  e.notification.close();
  var path=(e.notification.data&&e.notification.data.url)||'./index.html';
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(list){
    for(var i=0;i<list.length;i++){
      if(list[i].url.indexOf(path)>=0){list[i].focus();return;}
    }
    return self.clients.openWindow(path);
  }));
});
/* 分享目標（POST）：把相片暫存到 Cache，然後轉到相簿匯入 */
function handleShare(req){
  return req.formData().then(function(form){
    var files=[];
    try{ files=(form.getAll('photos')||[]).filter(function(f){return f&&typeof f!=='string'&&f.size;}); }catch(e){}
    var chain=Promise.resolve();
    if(files.length){
      chain=caches.open(SHARE_INBOX).then(function(c){
        var now=Date.now();
        return c.keys().then(function(reqs){
          /* 清掉超過 24 小時仍未匯入的暫存 */
          return Promise.all(reqs.map(function(r){
            var ts=+((r.headers.get&&r.headers.get('x-ts'))||0);
            if(ts&&now-ts>864e5)return c.delete(r);
          }));
        }).then(function(){
          var seq=0;
          return Promise.all(files.map(function(f){
            var key=new URL('./__shared/'+now+'-'+(seq++),self.location.href).href;
            var h=new Headers();
            h.set('content-type',f.type||'image/jpeg');
            h.set('x-name',encodeURIComponent(f.name||'相片'));
            h.set('x-ts',String(now));
            return c.put(new Request(key),new Response(f,{headers:h}));
          }));
        });
      });
    }
    return chain.then(function(){
      if(files.length)return Response.redirect(new URL('./album.html?shared=1',self.location.href).href,303);
      var qs=[];
      ['title','text','url'].forEach(function(k){
        var v=form.get(k);
        if(typeof v==='string'&&v)qs.push(k+'='+encodeURIComponent(v));
      });
      return Response.redirect(new URL('./share.html'+(qs.length?('?'+qs.join('&')):''),self.location.href).href,303);
    });
  }).catch(function(){
    return Response.redirect(new URL('./share.html?shared=0',self.location.href).href,303);
  });
}
self.addEventListener('fetch',function(e){
  var req=e.request;
  var u0=null;try{u0=new URL(req.url);}catch(err){}
  if(req.method==='POST'&&u0&&u0.origin===self.location.origin&&/\/share\.html$/.test(u0.pathname)){
    e.respondWith(handleShare(req));
    return;
  }
  if(req.method!=='GET')return;
  var url=new URL(req.url);
  if(url.origin!==self.location.origin)return;
  /* 頁面導航：先取網絡（更新較即時），離線才用快取 */
  if(req.mode==='navigate'){
    e.respondWith(fetch(req).then(function(res){
      if(res&&res.status===200){var copy=res.clone();caches.open(CACHE).then(function(c){c.put(req,copy);});}
      return res;
    }).catch(function(){
      return caches.match(req).then(function(hit){return hit||caches.match('./index.html');});
    }));
    return;
  }
  e.respondWith(caches.match(req).then(function(hit){
    return hit||fetch(req).then(function(res){
      if(res&&res.status===200&&res.type==='basic'){
        var copy=res.clone();
        caches.open(CACHE).then(function(c){c.put(req,copy);});
      }
      return res;
    }).catch(function(){return caches.match('./index.html');});
  }));
});
