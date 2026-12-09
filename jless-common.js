/* JLess 共用基礎模組 v3：全域搜尋、快速新增、回收桶、本機提醒、離線快取、返回鍵
 * 完全本機；file:// 下自動降級（不註冊 SW、不顯示通知）。
 * API:
 *   JLess.search.open()
 *   JLess.quick.open(type)                 // type: todo | note | expense | income
 *   JLess.undo(msg, fn)                    // 10 秒復原（手機誤觸較多）
 *   JLess.trash.snapshot(key,label)
 *   JLess.trash.open()
 *   JLess.notify.enable() / schedule(id,ts,title,body) / check()
 *   JLess.badge.set(n)
 *   JLess.draft(key, fields)               // 輸入草稿自動保存（sessionStorage）
 *   JLess.swipe.attach(el, opts)           // 左／右滑手勢（滑動閾值 64px）
 *   JLess.rev.bump()                       // 跨標籤資料版本戳
 *   JLess.addAsync(kind, data)             // 含 IndexedDB 的非同步新增（voucher）
 */
(function(){
'use strict';
var J=window.JLess=window.JLess||{};

var WRITE_WARN_AT=0,WRITE_FAIL_COUNT=0;
function lsGet(k){try{return localStorage.getItem(k);}catch(e){return null;}}
function lsSet(k,v){
  try{localStorage.setItem(k,v);return true;}
  catch(e){
    WRITE_FAIL_COUNT++;
    /* 配額滿／私密模式：明確提示，並標記隔離，避免靜默丟資料 */
    var now=Date.now();
    if(now-WRITE_WARN_AT>15000){
      WRITE_WARN_AT=now;
      try{toast('⚠️ 儲存失敗：本機空間已滿或瀏覽器限制，請先匯出備份');}catch(_){}
    }
    return false;
  }
}
/* 讀取時驗證 JSON；損壞時自動隔離原件到 jless_corrupt_* 並回退預設值，
   避免新資料直接覆蓋掉尚可搶救的內容。 */
function readSafe(k,fallback){
  var raw=lsGet(k);
  if(raw==null)return fallback;
  try{return JSON.parse(raw);}
  catch(e){
    try{localStorage.setItem('jless_corrupt_'+k+'_'+Date.now(),raw);}catch(_){}
    try{toast('⚠️ 「'+k+'」資料損壞，已隔離備份，顯示為空');}catch(_){}
    return fallback;
  }
}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function dateStr(ts){var d=new Date(ts||Date.now());function p(n){return(n<10?'0':'')+n;}return d.getFullYear()+'/'+p(d.getMonth()+1)+'/'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());}
function pad(n){return (n<10?'0':'')+n;}
function todayISO(){var d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());}
function uid(p){return (p||'q')+Date.now().toString(36)+Math.random().toString(36).slice(2,7);}
function fileOf(){return (location.pathname||'').split('/').pop()||'index.html';}

/* ---------- Service worker（離線外殼） ---------- */
function regSW(){
  if(!('serviceWorker' in navigator))return;
  if(!/^https?:$/.test(location.protocol))return;
  var path=(location.pathname||'/').split('/').slice(0,-1).join('/')||'';
  navigator.serviceWorker.register(path+'/sw.js').catch(function(){});
}
if(document.readyState==='complete')regSW();else window.addEventListener('load',regSW);

/* ---------- 通用小工具 ---------- */
var toastTimer=null;
function toast(msg,action,fn){
  var old=document.getElementById('jToast');
  if(old&&old.parentNode)old.parentNode.removeChild(old);
  var t=document.createElement('div');t.id='jToast';
  t.style.cssText='position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 92px);transform:translateX(-50%) translateY(10px);'+
    'background:rgba(50,32,42,.95);color:#fff;padding:11px 16px;border-radius:13px;font-size:13px;z-index:560;'+
    'display:flex;align-items:center;gap:12px;max-width:calc(100% - 32px);box-shadow:0 8px 24px rgba(0,0,0,.25);opacity:0;transition:.2s';
  t.innerHTML='<span>'+esc(msg)+'</span>';
  if(action){
    var b=document.createElement('button');b.textContent=action;
    b.style.cssText='border:none;background:rgba(255,255,255,.18);color:#fff;font-weight:700;border-radius:8px;padding:6px 11px;font-size:12px;cursor:pointer;flex:0 0 auto';
    b.onclick=function(){
      if(t.parentNode)t.parentNode.removeChild(t);
      if(toastTimer)clearTimeout(toastTimer);
      try{if(fn)fn();}catch(e){}
    };
    t.appendChild(b);
  }
  document.body.appendChild(t);
  requestAnimationFrame(function(){t.style.opacity='1';t.style.transform='translateX(-50%) translateY(0)';});
  if(toastTimer)clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){
    t.style.opacity='0';t.style.transform='translateX(-50%) translateY(8px)';
    setTimeout(function(){if(t.parentNode)t.parentNode.removeChild(t);},220);
  },action?10000:2600);
}

/* ---------- 輸入草稿：手機瀏覽器回收分頁後可還原未送出的輸入 ----------
 * 用法：var d=JLess.draft('quick',['jqText','jqAmt']); 成功儲存後 d.clear()。
 * 草稿只放 sessionStorage，關掉分頁即消失，不會進備份、不會上傳。 */
function draft(key,fields){
  var ids=(Array.isArray(fields)?fields:[]).filter(function(x){return typeof x==='string';});
  var sk='jless_draft_'+key,timer=null;
  function read(){
    var o=null;try{o=JSON.parse(sessionStorage.getItem(sk)||'null');}catch(e){}
    if(!o||typeof o!=='object')return;
    ids.forEach(function(id){
      var el=document.getElementById(id);if(!el||o[id]==null)return;
      try{el.type==='checkbox'?el.checked=!!o[id]:el.value=String(o[id]);}catch(e){}
    });
  }
  function save(){
    var o={};
    ids.forEach(function(id){
      var el=document.getElementById(id);if(!el)return;
      o[id]=el.type==='checkbox'?el.checked:el.value;
    });
    try{sessionStorage.setItem(sk,JSON.stringify(o));}catch(e){}
  }
  function queue(){if(timer)clearTimeout(timer);timer=setTimeout(save,350);}
  ids.forEach(function(id){
    var el=document.getElementById(id);if(!el)return;
    el.addEventListener('input',queue);el.addEventListener('change',queue);
  });
  read();
  return {save:save,clear:function(){try{sessionStorage.removeItem(sk);}catch(e){}}};
}

/* ---------- 滑動手勢：左滑／右滑，不影響垂直捲動與拖拽排序 ----------
 * 用法：JLess.swipe.attach(el,{left:fn,right:fn,threshold:64}); */
function swipe(el,opts){
  if(!el)return;
  opts=opts||{};var th=opts.threshold||64;
  var sx=0,sy=0,st=0,active=false,locked=false;
  el.addEventListener('touchstart',function(e){
    if(e.touches.length!==1)return;
    if(typeof opts.enabled==='function'&&!opts.enabled())return;
    /* 從拖拽把手開始的手勢交給排序邏輯，不當作滑動 */
    if(e.target&&e.target.closest&&e.target.closest('.lv-grip,.grip'))return;
    sx=e.touches[0].clientX;sy=e.touches[0].clientY;st=Date.now();active=true;locked=false;
  },{passive:true});
  el.addEventListener('touchmove',function(e){
    if(!active||!e.touches.length)return;
    var dx=e.touches[0].clientX-sx,dy=e.touches[0].clientY-sy;
    if(Math.abs(dx)>Math.abs(dy)*1.4&&Math.abs(dx)>14){
      locked=true;el.style.transition='none';
      el.style.transform='translateX('+Math.max(-112,Math.min(112,dx))+'px)';
      el.style.opacity=String(Math.max(.5,1-Math.abs(dx)/240));
    }else if(Math.abs(dy)>16){active=false;el.style.transform='';el.style.opacity='';}
  },{passive:true});
  function end(e){
    if(!active)return;active=false;
    var dx=(e.changedTouches&&e.changedTouches[0]?e.changedTouches[0].clientX:sx)-sx;
    el.style.transition='transform .18s,opacity .18s';el.style.transform='';el.style.opacity='';
    if(!locked||Math.abs(dx)<th||Date.now()-st>1500)return;
    var fn=dx<0?opts.left:opts.right;
    if(typeof fn!=='function')return;
    /* 防止滑動同時觸發底下的 click（例如打開詳情） */
    el.setAttribute('data-swipe-lock','1');
    setTimeout(function(){el.removeAttribute('data-swipe-lock');},400);
    try{fn();}catch(e){}
  }
  el.addEventListener('touchend',end,{passive:true});
  el.addEventListener('touchcancel',end,{passive:true});
  el.addEventListener('click',function(e){
    if(el.getAttribute('data-swipe-lock')==='1'){
      e.preventDefault();e.stopPropagation();el.removeAttribute('data-swipe-lock');
    }
  },true);
}

/* ---------- 跨分頁版本戳：其他分頁改了資料就提示重新載入 ---------- */
var RKEY='jless_rev_v1',lastRevNotice=0;
function bump(){try{lsSet(RKEY,JSON.stringify({id:uid('tab'),ts:Date.now()}));}catch(e){}}
window.addEventListener('storage',function(e){
  if(!e||!e.key||e.key===RKEY)return;
  if(!/^(jless_|habit_checkin|bookmark_mgr|coupon_book|tgq_)/.test(e.key))return;
  if(document.visibilityState!=='visible')return;
  var now=Date.now();if(now-lastRevNotice<9000)return;
  lastRevNotice=now;
  try{lsSet(RKEY,JSON.stringify({id:uid('tab'),ts:now}));}catch(err){}
  toast('另一個分頁已修改資料','重新載入',function(){location.reload();});
});

/* ---------- 回收桶：以整個 app key 快照支援還原 ---------- */
var TKEY='jless_trash_v1', TMAX=40;
function tlist(){
  var a=readSafe(TKEY,[]);return Array.isArray(a)?a:[];
}
/* 快照攜帶大小；回收桶依總量自動淘汰舊快照，避免吃爆 localStorage 配額 */
var TSNAP_LIMIT=90*1024; /* 回收桶快照總量上限（位元組） */
function tsize(){var n=0;tlist().forEach(function(x){n+=(x.value||'').length+(x.label||'').length+40;});return n;}
function tput(a){
  var list=a.slice(0,TMAX),total=0;
  for(var i=0;i<list.length;i++){
    var sz=(list[i].value||'').length+(list[i].label||'').length+40;
    if(total+sz>TSNAP_LIMIT){list=list.slice(0,i);break;}
    total+=sz;
  }
  return lsSet(TKEY,JSON.stringify(list));
}
function tsave(a){return tput(a);}
function snapshot(key,label){
  if(!key)return;
  var v=lsGet(key);if(v===null)return;
  var a=tlist();
  a.unshift({id:'t'+Date.now()+Math.random().toString(36).slice(2,6),key:key,label:label||key,value:v,ts:Date.now()});
  if(!tput(a)){
    /* 快照也放不下時，至少保留最近幾筆，並提示 */
    tput(a.slice(0,5));
    try{toast('回收桶空間不足，已自動清理舊快照');}catch(e){}
  }
}
/* 合併還原：只把快照中有、目前沒有的項目加回，保留現有資料 */
function keyOf(x){
  if(!x||typeof x!=='object')return null;
  var k=x.id!=null?x.id:(x.k!=null?x.k:(x.key!=null?x.key:null));
  return k==null?null:String(k);
}
function unionArr(cur,inc){
  var out=Array.isArray(cur)?cur.slice():[],seen={};
  out.forEach(function(x){var k=keyOf(x)||JSON.stringify(x);seen[k]=1;});
  (Array.isArray(inc)?inc:[]).forEach(function(x){
    var k=keyOf(x)||JSON.stringify(x);
    if(!seen[k]){out.push(x);seen[k]=1;}
  });
  return out;
}
function unionObj(cur,inc){
  var out={},k;
  for(k in cur)if(Object.prototype.hasOwnProperty.call(cur,k))out[k]=cur[k];
  for(k in inc)if(Object.prototype.hasOwnProperty.call(inc,k)&&!(k in out))out[k]=inc[k];
  return out;
}
function mergeRestore(snapVal,curVal){
  var s;try{s=JSON.parse(snapVal);}catch(e){return null;}
  var c;try{c=JSON.parse(curVal);}catch(e){return null;}
  if(!s||!c)return null;
  if(Array.isArray(s)&&Array.isArray(c))return JSON.stringify(unionArr(c,s));
  if(!Array.isArray(s)&&!Array.isArray(c)&&typeof s==='object'&&typeof c==='object'){
    var added=0;
    Object.keys(s).forEach(function(k){
      if(Array.isArray(s[k])&&Array.isArray(c[k])){
        var before=c[k].length;c[k]=unionArr(c[k],s[k]);if(c[k].length>before)added++;
      }else if(s[k]&&typeof s[k]==='object'&&c[k]&&typeof c[k]==='object'&&!Array.isArray(s[k])&&!Array.isArray(c[k])){
        /* 打卡／完成紀錄多為 {id:timestamp} 或 {date:true}：以並集補回本地缺的鍵 */
        var n=Object.keys(c[k]).length;
        c[k]=unionObj(c[k],s[k]);
        if(Object.keys(c[k]).length>n)added++;
      }else if(c[k]==null&&s[k]!=null){c[k]=s[k];added++;}
    });
    return added?JSON.stringify(c):null;
  }
  return null;
}
function openTrash(){
  var old=document.getElementById('jTrash');
  if(old)old.parentNode.removeChild(old);
  var mask=document.createElement('div');mask.id='jTrash';
  mask.style.cssText='position:fixed;inset:0;z-index:500;background:rgba(40,20,30,.45);display:flex;align-items:flex-end;justify-content:center';
  var box=document.createElement('div');
  box.style.cssText='width:100%;max-width:560px;max-height:82vh;overflow:auto;background:var(--bg,#fffaf3);border-radius:20px 20px 0 0;padding:16px 18px calc(env(safe-area-inset-bottom) + 20px);box-shadow:0 -8px 30px rgba(0,0,0,.18)';
  var a=tlist();
  var h='<div style="display:flex;align-items:center;margin-bottom:12px"><b style="font-size:15px;color:var(--ink,#3b2530)">回收桶</b>'+
    '<button data-x style="margin-left:auto;width:32px;height:32px;border-radius:9px;border:1px solid var(--line,#f0e2d8);background:var(--panel,#fff);cursor:pointer">✕</button></div>'+
    '<p style="font-size:12px;color:var(--muted,#967f89);margin:0 0 12px;line-height:1.7">只保留最近 '+TMAX+' 筆（並依容量自動淘汰）。<br>'+
    '「合併還原」以並集補回目前沒有的項目，<b style="color:var(--ink2,#5b4750)">打卡與完成紀錄也會補回缺少的鍵，但不會覆寫現有狀態</b>；'+
    '「取代」才會完整覆蓋該應用目前資料，請謹慎使用。</p>';
  if(!a.length)h+='<p style="font-size:13px;color:var(--muted,#967f89);text-align:center;padding:24px 0">回收桶是空的</p>';
  a.forEach(function(x){
    h+='<div style="background:var(--panel,#fff);border:1px solid var(--line,#f0e2d8);border-radius:12px;padding:10px 12px;margin-bottom:8px">'+
      '<div style="font-size:13px;font-weight:600;color:var(--ink,#3b2530)">'+esc(x.label)+'</div>'+
      '<div style="font-size:11px;color:var(--muted,#967f89);margin:3px 0 8px">'+dateStr(x.ts)+' · '+esc(x.key)+'</div>'+
      '<button data-m="'+esc(x.id)+'" style="border:1px solid var(--accent,#c23b6a);background:var(--accent-soft,#fdeaf2);color:var(--accent,#c23b6a);border-radius:9px;padding:8px 12px;min-height:38px;font-size:12px;font-weight:700;cursor:pointer">合併還原</button> '+
      '<button data-r="'+esc(x.id)+'" style="border:1px solid var(--line,#f0e2d8);background:var(--panel,#fff);color:var(--ink2,#5b4750);border-radius:9px;padding:8px 12px;min-height:38px;font-size:12px;cursor:pointer">取代</button> '+
      '<button data-d="'+esc(x.id)+'" style="border:1px solid var(--line,#f0e2d8);background:var(--bg,#fffaf3);color:var(--muted,#967f89);border-radius:9px;padding:8px 12px;min-height:38px;font-size:12px;cursor:pointer">永久刪除</button></div>';
  });
  box.innerHTML=h;mask.appendChild(box);document.body.appendChild(mask);
  function close(){if(mask.parentNode)mask.parentNode.removeChild(mask);}
  mask.addEventListener('click',function(e){if(e.target===mask||e.target.hasAttribute('data-x'))close();});
  box.addEventListener('click',function(e){
    var r=e.target.getAttribute&&e.target.getAttribute('data-r');
    var d=e.target.getAttribute&&e.target.getAttribute('data-d');
    var m=e.target.getAttribute&&e.target.getAttribute('data-m');
    if(m){
      var item=tlist().filter(function(x){return x.id===m;})[0];
      if(!item)return;
      var merged=mergeRestore(item.value,lsGet(item.key));
      if(!merged){toast('這筆快照不支援合併，請改用「取代」');return;}
      if(!confirm('合併還原「'+item.label+'」？只會加回目前沒有的項目。'))return;
      lsSet(item.key,merged);
      tsave(tlist().filter(function(x){return x.id!==m;}));
      close();location.reload();
    }else if(r){
      var item=tlist().filter(function(x){return x.id===r;})[0];
      if(item&&confirm('還原「'+item.label+'」？該應用目前資料會被快照取代。')){
        lsSet(item.key,item.value);
        tsave(tlist().filter(function(x){return x.id!==r;}));
        close();location.reload();
      }
    }else if(d){
      if(confirm('永久刪除這筆回收桶紀錄？')){tsave(tlist().filter(function(x){return x.id!==d;}));close();openTrash();}
    }
  });
}

/* ---------- 全域搜尋 ---------- */
var MAP={
  'jless_todo_v1':['待辦','todo.html'],'jless_note_v1':['筆記','note.html'],
  'jless_quickbook_v1':['記帳','quickbook.html'],'habit_checkin_v1':['小習慣','habit.html'],
  'jless_metric_v1':['指標','metric.html'],'jless_leave_v1':['年假','leave.html'],
  'jless_absence_v1':['缺勤','absence.html'],'jless_wealth_v1':['財富','wealth.html'],
  'bookmark_mgr_v1':['書籤','bookmark.html'],'flashcard_list_v1':['記憶卡','remember.html'],
  'coupon_book_v1':['消費券','consume.html'],'jless_album_v1':['相簿','album.html'],
  'jless_member_v1':['會員','member.html']
};
var DEEP={'note.html':1,'album.html':1,'bookmark.html':1,'todo.html':1,'quickbook.html':1,
  'member.html':1,'voucher.html':1,'consume.html':1,'leave.html':1,'absence.html':1,
  'metric.html':1,'remember.html':1,'calc.html':1,'excel.html':1,'ocr.html':1,'timer.html':1,'wealth.html':1};
function walk(o,out,depth){
  if(depth>5||out.length>4000)return;
  if(typeof o==='string'){
    if(o.length>1&&o.length<300&&o.indexOf('data:')!==0)out.push(o);
  }else if(Array.isArray(o)){
    o.forEach(function(x){walk(x,out,depth+1);});
  }else if(o&&typeof o==='object'){
    Object.keys(o).forEach(function(k){if(k!=='data'&&k!=='img'&&k!=='thumb'&&k!=='receipt')walk(o[k],out,depth+1);});
  }
}
var ADV_FILES={'wealth.html':true};
function entries(){
  var out=[];
  var advUnlocked=false;
  try{advUnlocked=lsGet('jless_adv_v1')==='1';}catch(e){}
  Object.keys(MAP).forEach(function(k){
    if(ADV_FILES[MAP[k][1]]&&!advUnlocked)return;
    var raw=lsGet(k);if(!raw)return;
    var obj=null;try{obj=JSON.parse(raw);}catch(e){obj=null;}
    var words=[];walk(obj,words,0);
    var uniq=[];words.forEach(function(w){if(uniq.indexOf(w)<0)uniq.push(w);});
    uniq.slice(0,300).forEach(function(w){
      out.push({app:MAP[k][0],file:MAP[k][1],text:w});
    });
  });
  return out;
}
/* 團購券內容在 IndexedDB，開啟搜尋時才讀 */
function idbEntries(){
  if(!window.indexedDB)return Promise.resolve([]);
  return new Promise(function(res){
    try{
      var req=indexedDB.open('tgq_db',1);
      req.onupgradeneeded=function(){};
      req.onerror=function(){res([]);};
      req.onsuccess=function(){
        var db=req.result;
        if(!db.objectStoreNames.contains('vouchers')){res([]);return;}
        try{
          var r=db.transaction('vouchers','readonly').objectStore('vouchers').getAll();
          r.onsuccess=function(){
            var out=[];
            (r.result||[]).forEach(function(v){
              /* 券的實際欄位：name/expiry/decoded(OCR)/ocrText/note/code/shop 都索引 */
              [v.name,v.note,v.code,v.shop,v.merchant,v.amount&&('面額 $'+v.amount),
               v.expiry&&('到期 '+v.expiry),v.usedAt&&'已使用',v.status==='used'&&'已使用'].forEach(function(x){
                if(typeof x==='string'&&x.trim())out.push({app:'團購券',file:'voucher.html',text:x.trim()});
              });
              /* OCR 內文可能很長，只取前 240 字，避免搜尋索引爆量 */
              [v.decoded,v.ocrText].forEach(function(x){
                if(typeof x!=='string')return;
                var s=x.replace(/\s+/g,' ').trim().slice(0,240);
                if(s)out.push({app:'團購券',file:'voucher.html',text:s});
              });
            });
            res(out.slice(0,600));
          };
          r.onerror=function(){res([]);};
        }catch(e){res([]);}
      };
    }catch(e){res([]);}
  });
}
function mark(html,term){
  if(!term)return html;
  var i=html.toLowerCase().indexOf(term.toLowerCase());
  if(i<0)return html;
  return html.slice(0,i)+'<mark style="background:var(--accent-soft);color:var(--accent);border-radius:4px;padding:0 2px">'+
    html.slice(i,i+term.length)+'</mark>'+html.slice(i+term.length);
}
/* 比對評分：完全相等 > 詞首 > 包含 > 模糊(子序列)。回傳 0 代表不匹配。
   模糊比對容許少數錯字／漏字，讓「買牛乳」也找得到「買牛奶」。 */
function matchScore(text,term){
  var s=String(text||''),t=String(term||'').trim().toLowerCase();
  if(!t)return 0;
  var ls=s.toLowerCase(),i=ls.indexOf(t);
  if(i<0){
    /* 子序列模糊 */
    var j=0;
    for(var k=0;k<ls.length&&j<t.length;k++)if(ls[k]===t[j])j++;
    if(j===t.length)return 0.35;
    /* 容許一個字不同（錯字）：逐字視窗比對 */
    if(t.length>=2&&t.length<=8){
      var best=0;
      for(var w=0;w+t.length<=ls.length;w++){
        var diff=0;
        for(var z=0;z<t.length;z++)if(ls[w+z]!==t[z]){diff++;if(diff>1)break;}
        if(diff<=1)best=Math.max(best,0.3);
      }
      if(best)return best;
    }
    return 0;
  }
  if(ls===t)return 4;
  if(i===0)return 3;
  if(/[\s,，、：:／/]/.test(ls[i-1]))return 2.5;
  return 2;
}
function searchList(term){
  term=String(term||'').trim();
  if(!term)return [];
  var out=[];
  allEntriesCache.forEach(function(x){
    var sc=matchScore(x.text,term);
    if(sc>0)out.push({x:x,sc:sc});
  });
  out.sort(function(a,b){return b.sc-a.sc||String(a.x.text).length-String(b.x.text).length;});
  return out.map(function(o){return o.x;});
}
var allEntriesCache=[];
var RKEY='jless_search_recent_v1';
function recent(){try{var a=JSON.parse(lsGet(RKEY)||'[]');return Array.isArray(a)?a.slice(0,6):[];}catch(e){return [];}}
function pushRecent(q){
  q=String(q||'').trim();if(!q)return;
  var a=recent().filter(function(x){return x!==q;});a.unshift(q);
  lsSet(RKEY,JSON.stringify(a.slice(0,6)));
}
function openSearch(){
  if(document.getElementById('jSearch'))return;
  var mask=document.createElement('div');mask.id='jSearch';
  mask.style.cssText='position:fixed;inset:0;z-index:520;background:rgba(40,20,30,.45);display:flex;align-items:flex-start;justify-content:center;padding:calc(env(safe-area-inset-top) + 34px) 12px 12px';
  var box=document.createElement('div');
  box.style.cssText='width:100%;max-width:560px;background:var(--bg,#fffaf3);border-radius:16px;padding:14px;box-shadow:0 12px 40px rgba(0,0,0,.24);max-height:82vh;overflow:auto';
  box.innerHTML='<div style="display:flex;gap:8px;align-items:center;margin-bottom:10px">'+
    '<input id="jSearchQ" placeholder="搜尋記錄，或直接記：25 咖啡 / 待 明天交作業" style="flex:1;border:1px solid var(--line,#f0e2d8);border-radius:11px;padding:11px;background:var(--panel,#fff);color:var(--ink,#3b2530);outline:none;font-size:14px">'+
    '<button data-x style="width:34px;height:34px;border-radius:10px;border:1px solid var(--line,#f0e2d8);background:var(--panel,#fff);cursor:pointer">✕</button></div><div id="jSearchC"></div><div id="jSearchR"></div>';
  mask.appendChild(box);document.body.appendChild(mask);
  var q=box.querySelector('#jSearchQ'),r=box.querySelector('#jSearchR'),c=box.querySelector('#jSearchC');
  allEntriesCache=entries();
  function itemHTML(x,term){
    var href=x.file+(DEEP[x.file]?'?q='+encodeURIComponent(term||x.text.slice(0,20)):'');
    return '<a href="'+href+'" data-s style="display:flex;gap:8px;text-decoration:none;color:inherit;background:var(--panel,#fff);border:1px solid var(--line,#f0e2d8);border-radius:10px;padding:9px 11px;margin-bottom:6px">'+
      '<span style="font-size:13px;flex:1;min-width:0">'+mark(esc(x.text),term)+'</span><span style="color:var(--muted);flex:0 0 auto">›</span></a>';
  }
  /* 一句話指令：25 咖啡／記 25 咖啡／收 5000 薪資／待 明天交作業／筆 靈感 */
  function cmdParse(term){
    var t=String(term||'').trim();if(!t)return null;var m;
    if((m=t.match(/^(?:記|支|支出|花)\s*[$＄]?\s*(\d+(?:\.\d{1,2})?)\s*(.*)$/)))return {kind:'expense',amount:+m[1],note:m[2].trim()};
    if((m=t.match(/^(?:收|收入|入)\s*[$＄]?\s*(\d+(?:\.\d{1,2})?)\s*(.*)$/)))return {kind:'income',amount:+m[1],note:m[2].trim()};
    if((m=t.match(/^[$＄]?(\d+(?:\.\d{1,2})?)\s+(\S.*)$/)))return {kind:'expense',amount:+m[1],note:m[2].trim()};
    if((m=t.match(/^(?:待|待辦|todo)\s+(.+)$/i)))return {kind:'todo',text:m[1].trim()};
    if((m=t.match(/^(?:筆|筆記|note)\s+(.+)$/i)))return {kind:'note',text:m[1].trim()};
    return null;
  }
  function cmdCat(kind,note){
    var d=qbState();var arr=(d&&d[kind==='income'?'income':'expense'])||[];
    if(!arr.length)return {id:'',name:''};
    var last={};try{last=JSON.parse(lsGet(kind==='income'?'jless_quick_last_inc_v1':'jless_quick_last_v1')||'{}')||{};}catch(e){}
    var hit=null;
    if(note)arr.forEach(function(x){if(!hit&&x.name&&x.name.length>1&&note.indexOf(x.name)>=0)hit=x;});
    if(!hit&&last.cat)arr.forEach(function(x){if(x.id===last.cat)hit=x;});
    hit=hit||arr[0];
    return {id:hit.id,name:hit.name||''};
  }
  var cmdNow=null;
  function renderCmd(term){
    cmdNow=cmdParse(term);
    if(!cmdNow){c.innerHTML='';return;}
    var label='',catName='';
    if(cmdNow.kind==='expense'||cmdNow.kind==='income'){
      var ct=cmdCat(cmdNow.kind,cmdNow.note);catName=ct.name;cmdNow.catId=ct.id;cmdNow.needCat=!ct.id;
      label=(cmdNow.needCat?'先建立記帳分類':(cmdNow.kind==='income'?'收一筆 ':'記一筆 ')+'$'+cmdNow.amount)+
        (!cmdNow.needCat&&catName?' · '+catName:'')+(cmdNow.note?' · '+cmdNow.note:'');
    }else if(cmdNow.kind==='todo'){label='新增待辦：'+cmdNow.text;}
    else{label='新增筆記：'+cmdNow.text;}
    c.innerHTML='<button type="button" id="jCmdGo" style="width:100%;display:flex;align-items:center;gap:9px;text-align:left;border:none;border-radius:12px;padding:11px 12px;margin-bottom:10px;background:var(--accent,#c23b6a);color:#fff;font-size:13.5px;font-weight:700;cursor:pointer">'+
      '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+esc(label)+'</span>'+
      '<span style="flex:0 0 auto;font-size:11px;opacity:.85;border:1px solid rgba(255,255,255,.5);border-radius:6px;padding:2px 6px">Enter</span></button>';
  }
  function runCmd(){
    if(!cmdNow)return false;
    if(cmdNow.needCat){location.href='quickbook.html';return true;}
    var res;
    if(cmdNow.kind==='todo')res=J.add('todo',{title:cmdNow.text});
    else if(cmdNow.kind==='note')res=J.add('note',{body:cmdNow.text});
    else res=J.add(cmdNow.kind,{amount:cmdNow.amount,catId:cmdNow.catId,note:cmdNow.note});
    toast(res.msg||(res.ok?'已新增':'新增失敗'));
    if(res.ok)close();
    return true;
  }
  function show(term){
    term=String(term||'').trim();
    renderCmd(term);
    var list=term?searchList(term):[];
    if(!term){
      var rs=recent();
      var quick=[['待辦','todo.html','✅'],['記帳','quickbook.html','🧾'],['筆記','note.html','📝'],['會員','member.html','💳']];
      r.innerHTML='<div style="font-size:11.5px;color:var(--muted);margin:2px 2px 8px">常用</div>'+
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px">'+quick.map(function(x){
          return '<a href="'+x[1]+'" style="display:flex;align-items:center;gap:8px;text-decoration:none;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:11px;padding:10px 12px;font-size:13px;font-weight:600">'+x[2]+' '+x[0]+'</a>';
        }).join('')+'</div>'+
        (rs.length?'<div style="font-size:11.5px;color:var(--muted);margin:2px 2px 8px">最近搜尋</div>'+rs.map(function(s){
          return '<button data-q="'+esc(s)+'" style="border:1px solid var(--line);background:var(--panel);color:var(--ink2);border-radius:999px;padding:6px 11px;font-size:12px;margin:0 6px 6px 0;cursor:pointer">'+esc(s)+'</button>';
        }).join(''):'<div style="font-size:12px;color:var(--muted);text-align:center;padding:16px 0">輸入關鍵字，搜尋所有應用</div>');
      return;
    }
    if(!list.length){
      r.innerHTML='<p style="font-size:13px;color:var(--muted);text-align:center;padding:18px 0">'+
        (cmdNow?'沒有相符記錄，按 Enter 直接新增':'找不到相關記錄')+'</p>';
      return;
    }
    var groups={},order=[];
    list.slice(0,60).forEach(function(x){
      if(!groups[x.app]){groups[x.app]=[];order.push(x.app);}
      if(groups[x.app].length<6)groups[x.app].push(x);
    });
    r.innerHTML=order.map(function(app){
      return '<div style="font-size:11.5px;color:var(--muted);margin:8px 2px 6px">'+esc(app)+' · '+groups[app].length+'</div>'+
        groups[app].map(function(x){return itemHTML(x,term);}).join('');
    }).join('');
  }
  show('');
  q.addEventListener('input',function(){show(q.value);});
  q.addEventListener('keydown',function(e){
    if(e.key==='Enter'&&q.value.trim()){
      if(runCmd())return;
      pushRecent(q.value.trim());
      var list=searchList(q.value.trim());
      if(list.length){location.href=list[0].file+(DEEP[list[0].file]?'?q='+encodeURIComponent(q.value.trim()):'');}
    }
  });
  c.addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('#jCmdGo');
    if(b){runCmd();}
  });
  r.addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('[data-q]');
    if(b){q.value=b.getAttribute('data-q');show(q.value);q.focus();return;}
    var a=e.target.closest&&e.target.closest('a[data-s]');
    if(a&&q.value.trim())pushRecent(q.value.trim());
  });
  function close(){if(mask.parentNode)mask.parentNode.removeChild(mask);}
  mask.addEventListener('click',function(e){if(e.target===mask||e.target.hasAttribute('data-x'))close();});
  setTimeout(function(){q.focus();},40);
  /* 背景補上團購券索引 */
  idbEntries().then(function(rows){
    if(!rows.length)return;
    allEntriesCache=allEntriesCache.concat(rows);
    if(q.value.trim())show(q.value);
  });
}
document.addEventListener('keydown',function(e){
  if((e.metaKey||e.ctrlKey)&&String(e.key).toLowerCase()==='k'){e.preventDefault();openSearch();}
  if(e.key==='Escape'){
    var s=document.getElementById('jSearch'),t=document.getElementById('jTrash');
    if(s&&s.parentNode)s.parentNode.removeChild(s);
    if(t&&t.parentNode)t.parentNode.removeChild(t);
  }
});

/* ---------- 快速新增 ---------- */
var APP_FILES={'index.html':1,'todo.html':1,'note.html':1,'quickbook.html':1,'habit.html':1,'member.html':1,'consume.html':1,'voucher.html':1,'album.html':1,'bookmark.html':1,'metric.html':1,'timer.html':1,'calc.html':1,'excel.html':1,'ocr.html':1,'leave.html':1,'absence.html':1,'wealth.html':1,'remember.html':1};
/* 最近使用：任何入口開啟 app 都記錄，首頁以「🕘 最近」動態置頂 */
var RECENT_KEY='jless_recent_apps_v1',RECENT_MAX=6;
function markAppVisit(){
  var f=fileOf();
  if(f==='index.html'||!APP_FILES[f])return;
  var a=[];try{a=JSON.parse(lsGet(RECENT_KEY)||'[]');}catch(e){}
  if(!Array.isArray(a))a=[];
  a=a.filter(function(x){return x!==f;});a.unshift(f);
  lsSet(RECENT_KEY,JSON.stringify(a.slice(0,RECENT_MAX)));
}
markAppVisit();
function parseTodo(s){
  var title=String(s||'').trim(),due='',time='',tags=[];
  var tm=title.match(/(\d{1,2})[:：點](\d{1,2})?/);
  if(tm){
    var hh=Math.min(23,+tm[1]),mm=tm[2]?Math.min(59,+tm[2]):0;
    time=pad(hh)+':'+pad(mm);
    title=title.replace(tm[0],' ');
  }
  var d=new Date();
  if(/後天/.test(title)){d.setDate(d.getDate()+2);due=d.toISOString().slice(0,10);title=title.replace(/後天/g,' ');}
  else if(/明天|聽日/.test(title)){d.setDate(d.getDate()+1);due=d.toISOString().slice(0,10);title=title.replace(/明天|聽日/g,' ');}
  else if(/今天|今日/.test(title)){due=todayISO();title=title.replace(/今天|今日/g,' ');}
  title=title.replace(/#([^\s#]+)/g,function(_,t){if(tags.length<10)tags.push(t.slice(0,12));return ' ';});
  title=title.replace(/\s+/g,' ').trim();
  return {title:title||String(s||'').trim()||'新任務',due:due,time:time,tags:tags};
}
function addTodo(text,content){
  var p=parseTodo(text);
  var d=readSafe('jless_todo_v1',null);
  if(!d||!Array.isArray(d.lists)||!d.lists.length)d={v:1,lists:[{id:uid('l'),name:'我的清單',tasks:[],completed:[]}]};
  var l=d.lists[0];if(!Array.isArray(l.tasks))l.tasks=[];
  l.tasks.unshift({id:uid('t'),title:p.title,content:String(content||''),due:p.due,time:p.time,tags:p.tags,repeat:'none',done:false,completedAt:0,pin:false,attach:[]});
  lsSet('jless_todo_v1',JSON.stringify(d));
}
function addNote(text,title){
  var d=readSafe('jless_note_v1',null);
  if(!d||!Array.isArray(d.lists)||!d.lists.length)d={v:1,lists:[{id:uid('l'),name:'我的筆記',notes:[]}]};
  var l=d.lists[0];if(!Array.isArray(l.notes))l.notes=[];
  var lines=String(text||'').split('\n');
  var body;
  if(title){body=String(text||'').trim();}
  else{title=(lines.shift()||'').trim().slice(0,80);body=lines.join('\n').trim();}
  l.notes.unshift({id:uid('n'),title:String(title||'').slice(0,80)||body.slice(0,30)||'快速筆記',body:body,color:'#ffffff',img:'',items:null,pin:false,ts:Date.now()});
  lsSet('jless_note_v1',JSON.stringify(d));
}
function qbState(){
  var d=null;try{d=JSON.parse(lsGet('jless_quickbook_v1'));}catch(e){}
  return (d&&typeof d==='object')?d:null;
}
function addExpense(amount,catId,note,type){
  type=type==='income'?'income':'expense';
  var d=qbState();
  var arr=type==='income'?d&&d.income:d&&d.expense;
  if(!d||!Array.isArray(arr)||!arr.length)return false;
  if(!Array.isArray(d.txns))d.txns=[];
  var c=arr.filter(function(x){return x.id===catId;})[0]||arr[0];
  var date=todayISO();
  d.txns.push({id:uid('x'),type:type,catId:c.id,accId:d.defAcc||'a_none',amount:Math.round(amount*100)/100,
    note:String(note||'').slice(0,60),ts:new Date(date+'T12:00:00').getTime(),date:date,receipt:'',tplId:'',period:''});
  return lsSet('jless_quickbook_v1',JSON.stringify(d));
}
function openQuickAdd(type){
  if(document.getElementById('jQuick'))return;
  var dq=null;
  var curFile=fileOf();
  var tab=type==='note'?'note':(type==='expense'?'expense':(type==='income'?'income':'todo'));
  var mask=document.createElement('div');mask.id='jQuick';
  mask.style.cssText='position:fixed;inset:0;z-index:530;background:rgba(30,16,24,.48);display:flex;align-items:flex-end;justify-content:center';
  var box=document.createElement('div');
  box.style.cssText='width:100%;max-width:560px;background:var(--bg,#fffaf3);border-radius:22px 22px 0 0;padding:16px 16px calc(env(safe-area-inset-bottom) + 18px);box-shadow:0 -10px 34px rgba(0,0,0,.2)';
  var qb=qbState();
  var expCats=(qb&&Array.isArray(qb.expense))?qb.expense:[];
  var incCats=(qb&&Array.isArray(qb.income))?qb.income:[];
  var last={};try{last=JSON.parse(lsGet('jless_quick_last_v1')||'{}')||{};}catch(e){}
  var lastInc={};try{lastInc=JSON.parse(lsGet('jless_quick_last_inc_v1')||'{}')||{};}catch(e){}
  box.innerHTML=
    '<div style="display:flex;align-items:center;margin-bottom:12px"><b style="font-size:16px;color:var(--ink)">快速新增</b>'+
    '<button data-x style="margin-left:auto;width:32px;height:32px;border-radius:9px;border:1px solid var(--line);background:var(--panel);color:var(--ink2);cursor:pointer">✕</button></div>'+
    '<div id="jqTabs" style="display:flex;gap:6px;margin-bottom:12px">'+
      ['todo:待辦','note:筆記','expense:支出','income:收入'].map(function(x){
        var k=x.split(':')[0];
        return '<button data-t="'+k+'" class="'+((k===tab)?'on':'')+'" style="flex:1;min-height:44px;border-radius:11px;border:1px solid var(--line);background:'+((k===tab)?'var(--accent)':'var(--panel)')+';color:'+((k===tab)?'#fff':'var(--ink2)')+';font-weight:700;font-size:13px;cursor:pointer">'+x.split(':')[1]+'</button>';
      }).join('')+'</div>'+
    '<textarea id="jqText" rows="2" placeholder="一句話…例如：明天 3點 交作業 #工作" style="width:100%;min-height:52px;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:12px;padding:11px;font-size:14px;outline:none;resize:none"></textarea>'+
    '<button id="jqMic" type="button" title="語音輸入" aria-label="語音輸入" style="margin-top:6px;min-height:34px;border:1px solid var(--line);background:var(--panel);color:var(--ink2);border-radius:10px;padding:6px 12px;font-size:12px;cursor:pointer">🎤 語音輸入</button>'+
    '<div id="jqExp" style="display:none;margin-top:10px">'+
      '<div style="display:flex;gap:8px"><input id="jqAmt" type="number" inputmode="decimal" step="any" min="0" placeholder="金額" value="'+(last.amount||'')+'" style="flex:1;min-height:44px;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:12px;padding:11px;font-size:14px;outline:none">'+
      '<input id="jqNote" placeholder="備註（可選）" list="jqNotes" style="flex:1.4;min-height:44px;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:12px;padding:11px;font-size:13px;outline:none">'+
      '<datalist id="jqNotes">'+(Array.isArray(last.notes)?last.notes.slice(0,8).map(function(x){return '<option value="'+esc(x)+'">';}).join(''):'')+'</datalist></div>'+
      '<div id="jqCats" style="display:flex;gap:6px;overflow-x:auto;margin-top:9px;padding-bottom:2px"></div>'+
    '</div>'+
    '<button id="jqSave" style="width:100%;margin-top:12px;min-height:46px;border:none;border-radius:13px;background:var(--accent);color:#fff;font-size:15px;font-weight:800;cursor:pointer">儲存</button>'+
    '<div style="font-size:10.5px;color:var(--muted);text-align:center;margin-top:7px">Enter 儲存 · Esc 關閉</div>';
  mask.appendChild(box);document.body.appendChild(mask);
  var ta=box.querySelector('#jqText'),exp=box.querySelector('#jqExp'),amt=box.querySelector('#jqAmt'),note=box.querySelector('#jqNote');
  var catBox=box.querySelector('#jqCats');
  /* 語音輸入：僅用瀏覽器原生 SpeechRecognition（多數在本機處理），不支援時隱藏 */
  var mic=box.querySelector('#jqMic'),SR=window.SpeechRecognition||window.webkitSpeechRecognition,rec=null,recOn=false;
  if(!SR){mic.style.display='none';}
  else{
    mic.onclick=function(){
      if(recOn){if(rec)rec.stop();return;}
      try{
        rec=new SR();rec.lang=(navigator.language&&navigator.language.indexOf('zh')===0)?navigator.language:'zh-Hant';
        rec.continuous=false;rec.interimResults=true;
        var base=ta.value.trim();
        rec.onresult=function(e){
          var txt='';for(var i=0;i<e.results.length;i++)txt+=e.results[i][0].transcript;
          ta.value=(base?base+' ':'')+txt.trim();ta.focus();
        };
        rec.onerror=function(){recOn=false;mic.textContent='🎤 語音輸入';toast('語音輸入失敗，請檢查麥克風權限');};
        rec.onend=function(){recOn=false;mic.textContent='🎤 語音輸入';};
        rec.start();recOn=true;mic.textContent='⏹ 停止錄音';
      }catch(e){toast('此瀏覽器不支援語音輸入');}
    };
  }
  var selCat='', selInc='';
  function catsOf(k){return k==='income'?incCats:expCats;}
  function renderCats(k){
    var arr=catsOf(k), remembered=(k==='income'?lastInc.cat:last.cat);
    if(k==='income')selInc=(remembered&&arr.some(function(c){return c.id===remembered;}))?remembered:(arr.length?arr[0].id:'');
    else selCat=(remembered&&arr.some(function(c){return c.id===remembered;}))?remembered:(arr.length?arr[0].id:'');
    catBox.innerHTML=arr.map(function(c){
      var on=c.id===(k==='income'?selInc:selCat);
      return '<button data-c="'+esc(c.id)+'" aria-label="'+esc(c.name)+'" style="flex:0 0 auto;min-height:38px;border:1px solid var(--line);background:'+(on?'var(--accent-soft)':'var(--panel)')+';color:'+(on?'var(--accent)':'var(--ink2)')+';border-radius:999px;padding:7px 11px;font-size:12px;cursor:pointer;white-space:nowrap">'+esc(c.icon||'')+' '+esc(c.name)+'</button>';
    }).join('');
  }
  function setTab(k){
    tab=k;
    box.querySelectorAll('#jqTabs button').forEach(function(b){
      var on=b.getAttribute('data-t')===k;
      b.style.background=on?'var(--accent)':'var(--panel)';
      b.style.color=on?'#fff':'var(--ink2)';
    });
    var money=(k==='expense'||k==='income');
    exp.style.display=money?'block':'none';
    ta.style.display=money?'none':'block';
    ta.placeholder=k==='todo'?'一句話…例如：明天 3點 交作業 #工作':'隨手記下想法…';
    if(money){
      amt.value=(k==='income'?lastInc.amount:last.amount)||'';
      renderCats(k);
    }
    if(money)setTimeout(function(){amt.focus();},50);else setTimeout(function(){ta.focus();},50);
  }
  box.querySelector('#jqTabs').addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('[data-t]');if(b)setTab(b.getAttribute('data-t'));
  });
  box.querySelector('#jqCats').addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('[data-c]');if(!b)return;
    var cid=b.getAttribute('data-c');
    if(tab==='income')selInc=cid;else selCat=cid;
    box.querySelectorAll('#jqCats button').forEach(function(x){
      var on=x===b;x.style.background=on?'var(--accent-soft)':'var(--panel)';x.style.color=on?'var(--accent)':'var(--ink2)';
    });
  });
  function remember(isInc){
    var key=isInc?'jless_quick_last_inc_v1':'jless_quick_last_v1';
    var l={};try{l=JSON.parse(lsGet(key)||'{}')||{};}catch(e){}
    if(isFinite(parseFloat(amt.value)))l.amount=parseFloat(amt.value);
    l.cat=isInc?selInc:selCat;
    var nt=note.value.trim(),ns=Array.isArray(l.notes)?l.notes.slice():[];
    if(nt&&ns.indexOf(nt)<0){ns.unshift(nt);l.notes=ns.slice(0,8);}
    lsSet(key,JSON.stringify(l));
  }
  function close(clearDraft){
    try{if(recOn&&rec)rec.stop();}catch(e){}
    if(clearDraft&&dq)dq.clear();
    if(mask.parentNode)mask.parentNode.removeChild(mask);
  }
  mask.addEventListener('click',function(e){if(e.target===mask||e.target.hasAttribute('data-x'))close();});
  box.querySelector('#jqSave').onclick=function(){
    var text=ta.value.trim(),v=parseFloat(amt.value);
    if(tab==='expense'||tab==='income'){
      var isInc=tab==='income';
      if(!isFinite(v)||v<=0){toast('請輸入金額');amt.focus();return;}
      if(curFile==='quickbook.html'&&typeof window.openSheet==='function'){
        close(true);
        /* quickbook 的 openSheet(catId) 只收分類 id，收入型別用 setType 切換（若頁面有提供） */
        try{if(isInc&&typeof window.switchType==='function')window.switchType('income');}catch(e){}
        window.openSheet();
        try{window.expr=String(v);if(window.renderSDisp)window.renderSDisp();}catch(e){}
        return;
      }
      if(!catsOf(tab).length){toast('請先在記帳建立'+(isInc?'收入':'支出')+'分類');close();location.href='quickbook.html';return;}
      if(!addExpense(v,isInc?selInc:selCat,note.value.trim(),tab)){toast('儲存失敗');return;}
      remember(isInc);toast('已記'+(isInc?'收入':'支出')+' $'+v);
    }else if(tab==='todo'){
      if(!text){toast('請輸入內容');ta.focus();return;}
      /* 在待辦頁就用原生編輯器，避免與頁面記憶體狀態衝突 */
      if(curFile==='todo.html'&&typeof window.openEditor==='function'){
        close(true);window.openEditor();
        setTimeout(function(){
          var el=document.getElementById('eTitle');
          if(el){el.value=text;el.dispatchEvent(new Event('input',{bubbles:true}));el.focus();}
        },120);
        return;
      }
      addTodo(text);toast('已加入待辦');
    }else{
      if(!text){toast('請輸入內容');ta.focus();return;}
      if(curFile==='note.html'&&typeof window.openEditor==='function'){
        close(true);window.openEditor();
        setTimeout(function(){
          var el=document.getElementById('eBody');
          if(el){el.value=text;el.dispatchEvent(new Event('input',{bubbles:true}));el.focus();}
        },120);
        return;
      }
      addNote(text);toast('已加入筆記');
    }
    try{window.dispatchEvent(new CustomEvent('jless:data',{detail:{type:tab}}));}catch(e){}
    close(true);
  };
  /* Enter / Ctrl+Enter 儲存、Esc 關閉 */
  function keySave(e){
    if(e.key==='Escape'){e.preventDefault();close();return;}
    if(e.key!=='Enter')return;
    if(e.shiftKey)return;
    if(e.target===ta&&tab!=='expense'){e.preventDefault();box.querySelector('#jqSave').click();return;}
    if(e.target===note||e.target===amt){e.preventDefault();box.querySelector('#jqSave').click();}
  }
  box.addEventListener('keydown',keySave);
  mask.addEventListener('keydown',function(e){if(e.key==='Escape'){e.preventDefault();close();}});
  setTab(tab);
  /* 在 setTab 之後讀回草稿，避免「上次金額」預設值覆蓋未送出的輸入 */
  dq=draft('quick',['jqText','jqAmt','jqNote']);
}
/* v4.5：子頁不再掛浮動「＋」——它會遮住列表內容與點擊。
   新增入口改由各應用自己的按鈕，以及首頁底部導覽中央的「＋」提供。 */
function mountQuickAdd(){ /* 已停用 */ }

/* ---------- 返回首頁（同頁導航時顯示） ---------- */
function mountBack(){
  var cur=fileOf();
  if(cur==='index.html'||!APP_FILES[cur])return;
  var fromHome=false;
  try{fromHome=sessionStorage.getItem('jless_from_home')==='1';}catch(e){}
  if(!fromHome)return;
  var btn=document.createElement('button');
  btn.type='button';btn.setAttribute('aria-label','返回小助手');btn.innerHTML='←';
  btn.style.cssText='width:40px;height:40px;border-radius:50%;border:1px solid var(--line);background:var(--panel);color:var(--ink2);'+
    'font-size:19px;line-height:1;cursor:pointer;flex:0 0 auto;display:flex;align-items:center;justify-content:center;'+
    'padding:0 0 2px;margin-right:8px;-webkit-tap-highlight-color:transparent';
  btn.onclick=function(){
    try{sessionStorage.removeItem('jless_from_home');}catch(e){}
    if(history.length>1)history.back();else location.href='index.html';
  };
  /* 優先放進頁面自己的標題列，避免浮動鍵遮住標題 */
  var bar=document.querySelector('.topbar')||document.querySelector('header');
  if(bar){bar.insertBefore(btn,bar.firstChild);return;}
  btn.style.position='fixed';
  btn.style.left='10px';
  btn.style.top='calc(env(safe-area-inset-top) + 10px)';
  btn.style.zIndex='75';
  btn.style.boxShadow='0 3px 10px rgba(0,0,0,.12)';
  document.body.appendChild(btn);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mountBack);else mountBack();

/* ---------- 應用圖示徽章 ---------- */
function setBadge(n){
  try{
    if(n>0&&navigator.setAppBadge)navigator.setAppBadge(n);
    else if(navigator.clearAppBadge)navigator.clearAppBadge();
  }catch(e){}
}
/* 今日概況：待辦（到期或逾期未完成）＋ 習慣（今日排程未打卡） */
function todayCounts(){
  var t=todayISO(),todo=0,hTotal=0,hDone=0;
  try{
    var d=JSON.parse(lsGet('jless_todo_v1')||'{}');
    (d.lists||[]).forEach(function(l){
      (l.tasks||[]).forEach(function(x){ if(x&&!x.done&&x.due&&x.due<=t)todo++; });
    });
  }catch(e){}
  try{
    var hb=JSON.parse(lsGet('habit_checkin_v1')||'{}');
    var logs=(hb.logs&&hb.logs[t])||[];
    var wd=new Date(t+'T00:00:00').getDay();
    (hb.habits||[]).forEach(function(x){
      if(!x)return;
      if(x.created&&x.created>t)return;
      if(x.days&&x.days.length&&x.days.indexOf(wd)<0)return;
      hTotal++;
      if(logs.some(function(e){return e&&e.id===x.id;}))hDone++;
    });
  }catch(e){}
  return {todo:todo,habit:hTotal-hDone,habitTotal:hTotal,habitDone:hDone,total:todo+(hTotal-hDone)};
}
J.today=todayCounts;

/* ---------- 繼續上次：記錄最近編輯的筆記，首頁給一條「繼續寫」 ---------- */
var RSUM_KEY='jless_resume_v1';
J.resume={
  set:function(type,data){
    try{
      var o={type:type,ts:Date.now()};
      if(data)for(var k in data)if(Object.prototype.hasOwnProperty.call(data,k))o[k]=data[k];
      lsSet(RSUM_KEY,JSON.stringify(o));
    }catch(e){}
  },
  get:function(){try{var o=JSON.parse(lsGet(RSUM_KEY)||'null');return (o&&o.type)?o:null;}catch(e){return null;}},
  clear:function(){try{localStorage.removeItem(RSUM_KEY);}catch(e){}}
};

/* ---------- 連續使用天數：任何頁面當天第一次開啟就記一天 ---------- */
var USE_KEY='jless_use_days_v1';
function useMark(){
  var t=todayISO(),o={};
  try{o=JSON.parse(lsGet(USE_KEY)||'{}')||{};}catch(e){o={};}
  if(o.last===t)return o;
  var y=new Date(t+'T00:00:00');y.setDate(y.getDate()-1);
  var ys=y.getFullYear()+'-'+pad(y.getMonth()+1)+'-'+pad(y.getDate());
  o.streak=(o.last===ys)?((+o.streak||0)+1):1;
  o.best=Math.max(+o.best||0,o.streak);
  o.total=(+o.total||0)+1;
  o.last=t;
  lsSet(USE_KEY,JSON.stringify(o));
  return o;
}
J.streak={mark:useMark,get:function(){try{return JSON.parse(lsGet(USE_KEY)||'{}')||{};}catch(e){return {};}}};
try{useMark();}catch(e){}

/* ---------- 本機提醒 ---------- */
var NKEY='jless_notify_v1';
function nlist(){try{var a=JSON.parse(lsGet(NKEY)||'[]');return Array.isArray(a)?a:[];}catch(e){return [];}}
function nsave(a){lsSet(NKEY,JSON.stringify(a));}
function canTrigger(){
  return !!(/^https?:$/.test(location.protocol)&&'serviceWorker' in navigator&&
    'Notification' in window&&typeof window.TimestampTrigger!=='undefined');
}
function enable(){
  if(!('Notification' in window))return Promise.resolve(false);
  var p=Notification.requestPermission();
  return p.then(function(r){
    if(r==='granted'&&!canTrigger())toast('本機檔案模式：通知僅在頁面開啟時生效');
    return r;
  });
}
function registerTrigger(id,ts,title,body){
  if(!canTrigger()||Notification.permission!=='granted')return;
  try{
    navigator.serviceWorker.ready.then(function(reg){
      return reg.showNotification(title,{body:body||'',tag:'jless-'+id,
        showTrigger:new TimestampTrigger(ts),data:{id:id,url:location.pathname||'index.html'}});
    }).catch(function(){});
  }catch(e){}
}
function schedule(id,ts,title,body){
  if(!ts||ts<=Date.now())return;
  var a=nlist().filter(function(x){return x.id!==id;});
  a.push({id:id,ts:ts,title:title,body:body||'',done:false});nsave(a);
  registerTrigger(id,ts,title,body);
}
function cancel(id){
  nsave(nlist().filter(function(x){return x.id!==id;}));
  if('serviceWorker' in navigator){
    try{navigator.serviceWorker.ready.then(function(reg){
      reg.getNotifications({tag:'jless-'+id}).then(function(ns){ns.forEach(function(n){n.close();});}).catch(function(){});
    }).catch(function(){});}catch(e){}
  }
}
function check(){
  var a=nlist(),now=Date.now(),fired=false;
  a.forEach(function(x){
    if(!x.done&&x.ts<=now){
      x.done=true;fired=true;
      /* 有定時通知時不再重複發；只有降級模式才靠頁面輪詢 */
      if(!canTrigger()&&'Notification' in window&&Notification.permission==='granted'){
        try{new Notification(x.title,{body:x.body,tag:'jless-'+x.id});}catch(e){}
      }
      try{console.info('[JLess 提醒] '+x.title+'：'+x.body);}catch(e){}
    }
  });
  if(fired)nsave(a);
}
check();setInterval(check,60000);

/* ---------- 全域鍵盤快捷鍵 ---------- */
function typing(el){
  if(!el)return false;
  var t=String(el.tagName||'').toLowerCase();
  return t==='input'||t==='textarea'||t==='select'||el.isContentEditable;
}
window.addEventListener('keydown',function(e){
  var mod=e.ctrlKey||e.metaKey;
  if(mod&&String(e.key||'').toLowerCase()==='k'){e.preventDefault();clearHits();openSearch();return;}
  if(e.key==='Escape'){
    if(document.getElementById('jSearch')||document.getElementById('jQuick')||document.getElementById('jTrash'))return;
    if(hitTerm){clearHits();return;}
    /* 關閉最上層 app 面板 */
    var sheets=document.querySelectorAll('.sheet.on,.modal.on,[class*="Mask"][style*="flex"]');
    if(sheets.length){
      for(var i=sheets.length-1;i>=0;i--){
        var s=sheets[i],x=s.querySelector('[data-close],.x');
        if(x){x.click();return;}
      }
    }
    return;
  }
  if(typing(e.target)||e.altKey||mod)return;
  if(e.key==='/'||e.key==='？'){e.preventDefault();openSearch();return;}
  if(String(e.key||'').toLowerCase()==='n'){e.preventDefault();openQuickAdd();}
});

/* ---------- 搜尋落地：把命中字眼在頁面中高亮並捲到可見範圍 ---------- */
var hitTerm='',hitBar=null;
function clearHits(){
  if(hitBar&&hitBar.parentNode)hitBar.parentNode.removeChild(hitBar);hitBar=null;
  try{
    [].slice.call(document.querySelectorAll('mark.jl-hit')).forEach(function(m){
      var p=m.parentNode;if(!p)return;
      while(m.firstChild)p.insertBefore(m.firstChild,m);
      p.removeChild(m);p.normalize();
    });
  }catch(e){}
  hitTerm='';
}
/* 展開命中祖先：details / hidden 面板 / 折疊分類，避免「找到 N 處」但畫面看不到 */
function expandForSearch(node){
  var p=node.parentNode,steps=0;
  while(p&&p!==document.body&&steps++<12){
    if(p.nodeType===1){
      if(p.tagName==='DETAILS'&&!p.open){try{p.open=true;}catch(e){}}
      var cls=String(p.className||'');
      if(/\b(hidden|collapsed|fold|hide)\b/.test(cls)){
        p.classList.remove('hidden','collapsed','fold','hide');
        p.style.display='';
      }
      var st=String(p.style&&p.style.display||'');
      if(st==='none')p.style.display='block';
    }
    p=p.parentNode;
  }
}
function markHits(term){
  clearHits();
  term=String(term||'').trim();if(term.length<1)return 0;
  hitTerm=term;
  var low=term.toLowerCase(),n=0,first=null;
  var walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{
    acceptNode:function(node){
      var p=node.parentNode;if(!p)return NodeFilter.FILTER_REJECT;
      var tag=String(p.nodeName||'').toLowerCase();
      if(tag==='script'||tag==='style'||tag==='mark'||tag==='input'||tag==='textarea')return NodeFilter.FILTER_REJECT;
      if(!node.nodeValue||node.nodeValue.toLowerCase().indexOf(low)<0)return NodeFilter.FILTER_REJECT;
      /* 只展開「包含命中文字」的祖先，不打亂其他收合狀態 */
      expandForSearch(p);
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  var nodes=[],x;while((x=walker.nextNode()))nodes.push(x);
  nodes.forEach(function(node){
    var s=node.nodeValue,ls=s.toLowerCase(),frag=document.createDocumentFragment(),i=0,pos;
    while((pos=ls.indexOf(low,i))>=0){
      if(pos>i)frag.appendChild(document.createTextNode(s.slice(i,pos)));
      var m=document.createElement('mark');m.className='jl-hit';m.textContent=s.slice(pos,pos+term.length);
      frag.appendChild(m);n++;i=pos+term.length;
      if(!first)first=m;
    }
    if(i<s.length)frag.appendChild(document.createTextNode(s.slice(i)));
    node.parentNode.replaceChild(frag,node);
  });
  if(!n)return 0;
  var style=document.createElement('style');style.id='jlHitStyle';
  style.textContent='mark.jl-hit{background:#ffe08a!important;color:#3b2530!important;border-radius:4px;padding:0 2px;box-shadow:0 0 0 2px rgba(255,190,60,.35)}'+
    'html[data-mode="dark"] mark.jl-hit{background:#7a5a1e!important;color:#fff5d6!important}';
  if(!document.getElementById('jlHitStyle'))document.head.appendChild(style);
  hitBar=document.createElement('div');
  hitBar.style.cssText='position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 12px);transform:translateX(-50%);z-index:555;'+
    'background:rgba(50,32,42,.94);color:#fff;border-radius:12px;padding:8px 10px;font-size:11.5px;display:flex;align-items:center;gap:8px;box-shadow:0 6px 20px rgba(0,0,0,.25);white-space:nowrap;max-width:calc(100% - 20px)';
  hitBar.innerHTML='<span style="min-width:0;overflow:hidden;text-overflow:ellipsis">找到 '+n+' 處「'+esc(term)+'」</span><button type="button" style="flex:0 0 auto;white-space:nowrap;border:none;background:rgba(255,255,255,.18);color:#fff;border-radius:7px;padding:4px 9px;font-size:11.5px;cursor:pointer">關閉</button>';
  hitBar.querySelector('button').onclick=clearHits;
  document.body.appendChild(hitBar);
  try{first.scrollIntoView({block:'center',behavior:'smooth'});}catch(e){}
  return n;
}
function locate(term){return markHits(term);}
function autoLocate(){
  var q='';try{q=new URLSearchParams(location.search).get('q')||'';}catch(e){}
  if(!q)return;
  /* 有原生搜尋框的頁面先讓它自行篩選，再做文字高亮 */
  markHits(q);setTimeout(function(){markHits(q);},650);
}

/* ---------- 券核銷 → 自動記帳（共用，寫 src / voucherId 供還原時移除） ---------- */
function voucherBook(o){
  o=o||{};
  var amt=Math.abs(+o.amount||0);if(!(amt>0))return '';
  var d=null;try{d=JSON.parse(lsGet('jless_quickbook_v1'));}catch(e){}
  if(!d||!Array.isArray(d.expense)||!d.expense.length)return '';
  if(!Array.isArray(d.txns))d.txns=[];
  var cat=d.expense.filter(function(c){return /券|優惠|消費/.test(String(c.name||''));})[0]||d.expense[0];
  var qid='qb'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
  var dt=new Date(o.ts||Date.now());
  function p(n){return (n<10?'0':'')+n;}
  var date=dt.getFullYear()+'-'+p(dt.getMonth()+1)+'-'+p(dt.getDate());
  d.txns.push({id:qid,type:'expense',catId:cat.id,accId:d.defAcc||'a_none',amount:amt,
    note:String(o.note||'券核銷').slice(0,60),ts:dt.getTime(),date:date,receipt:'',tplId:'',period:'',
    src:o.src||'voucher',voucherId:o.id||'',voucherApp:o.app||''});
  if(!lsSet('jless_quickbook_v1',JSON.stringify(d)))return '';
  return qid;
}
function voucherUnbook(qid){
  if(!qid)return;
  var d=null;try{d=JSON.parse(lsGet('jless_quickbook_v1'));}catch(e){}
  if(!d||!Array.isArray(d.txns))return;
  d.txns=d.txns.filter(function(x){return x.id!==qid;});
  lsSet('jless_quickbook_v1',JSON.stringify(d));
}
function autoBookOn(){return lsGet('jless_voucher_autobook_v1')==='1';}
function setAutoBook(on){lsSet('jless_voucher_autobook_v1',on?'1':'0');}

/* ---------- PWA 安裝引導 + 離線提示 ---------- */
var deferredInstall=null;
function showInstallBar(){
  if(document.getElementById('jInstall'))return;
  var b=document.createElement('div');b.id='jInstall';
  b.style.cssText='position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 74px);transform:translateX(-50%);z-index:554;'+
    'display:flex;align-items:center;gap:8px;max-width:calc(100% - 24px);background:var(--panel,#fff);color:var(--ink,#3b2530);'+
    'border:1px solid var(--line,#f0e2d8);border-radius:14px;padding:8px 10px;box-shadow:0 8px 26px rgba(0,0,0,.18);font-size:11.5px;white-space:nowrap';
  b.innerHTML='<span style="overflow:hidden;text-overflow:ellipsis">📲 安裝到主畫面</span>'+
    '<button data-ok style="flex:0 0 auto;white-space:nowrap;border:none;background:var(--accent,#c23b6a);color:#fff;border-radius:8px;padding:6px 10px;font-size:11.5px;font-weight:700;cursor:pointer">安裝</button>'+
    '<button data-no style="flex:0 0 auto;border:none;background:none;color:var(--muted,#967f89);font-size:16px;cursor:pointer;padding:0 3px">✕</button>';
  document.body.appendChild(b);
  b.querySelector('[data-ok]').onclick=function(){
    if(deferredInstall){deferredInstall.prompt();deferredInstall.userChoice.then(function(){b.remove();deferredInstall=null;});}
    else{toast('用瀏覽器選單「新增至主畫面」');b.remove();}
    try{localStorage.setItem('jless_install_seen_v1','1');}catch(e){}
  };
  b.querySelector('[data-no]').onclick=function(){
    try{localStorage.setItem('jless_install_seen_v1','1');}catch(e){}
    b.remove();
  };
  setTimeout(function(){if(b.parentNode)b.remove();},12000);
}
function initInstall(){
  try{if(localStorage.getItem('jless_install_seen_v1')==='1')return;}catch(e){}
  if(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)return;
  window.addEventListener('beforeinstallprompt',function(e){
    e.preventDefault();deferredInstall=e;showInstallBar();
  });
  function offline(){toast('目前離線 · 資料仍可正常使用');}
  window.addEventListener('offline',offline);
}
initInstall();

J.search={open:openSearch,entries:entries,locate:locate,clear:clearHits};
J.quick={open:openQuickAdd};
/* 供行內 onclick 使用（首頁今日卡等動態產生的按鈕） */
window.openQuickAdd=openQuickAdd;
J.draft=draft;
J.swipe={attach:swipe};
J.rev={bump:bump};
/* 統一新增入口：分享頁、快速新增、PWA 捷徑都走這裡，日後加 app 只改一處。
 * kind: todo | note | expense | income | bookmark
 * 回傳 {ok,msg}（投入 jless:data 事件讓首頁即時更新） */
J.add=function(kind,data){
  data=data||{};var ok=false,msg='';
  try{
    if(kind==='todo'){addTodo(data.title||data.text||'',data.content||'');ok=true;msg='已加入待辦';}
    else if(kind==='note'){addNote(data.body||data.text||'',data.title||'');ok=true;msg='已加入筆記';}
    else if(kind==='expense'||kind==='income'){
      ok=addExpense(+data.amount||0,data.catId||'',data.note||'',kind);msg=ok?'已記一筆':'請先在記帳建立分類';
    }
    else if(kind==='bookmark'){
      var raw=lsGet('bookmark_mgr_v1'),db=null;try{db=JSON.parse(raw);}catch(e){}
      if(!db||!Array.isArray(db.bookmarks))db={bookmarks:[],cats:[],groups:[]};
      var u=String(data.url||'').trim();
      if(!/^https?:\/\//i.test(u))u='https://'+u;
      try{
        var x=new URL(u);u=/^https?:$/.test(x.protocol)?x.href:'';
      }catch(e){u='';}
      if(u&&!db.bookmarks.some(function(b){return b&&b.url===u;})){
        db.bookmarks.push({id:uid('b'),url:u,title:String(data.title||'').slice(0,80)||u,tags:[],cats:[],desc:'',img:'',pinned:false,seq:-Date.now(),added:Date.now()});
        ok=lsSet('bookmark_mgr_v1',JSON.stringify(db));msg=ok?'已加入書籤':'儲存失敗';
      }else msg=u?'網址已存在':'網址無效';
    }
    else msg='未知的類型';
  }catch(e){msg='新增失敗';}
  if(ok){try{window.dispatchEvent(new CustomEvent('jless:data',{detail:{type:kind||'add'}}));}catch(e){}}
  return {ok:ok,msg:msg};
};
/* 團購券在 IndexedDB，需非同步寫入；分享頁的「存為券」走這裡 */
function idbAddVoucher(data){
  if(!window.indexedDB)return Promise.resolve({ok:false,msg:'此瀏覽器不支援團購券'});
  return new Promise(function(res){
    try{
      var req=indexedDB.open('tgq_db',1);
      req.onupgradeneeded=function(){
        var db=req.result;
        if(!db.objectStoreNames.contains('vouchers'))db.createObjectStore('vouchers',{keyPath:'id'});
      };
      req.onerror=function(){res({ok:false,msg:'無法開啟團購券資料庫'});};
      req.onsuccess=function(){
        var db=req.result;
        try{
          var tx=db.transaction('vouchers','readwrite');
          var v={id:uid('v'),name:String(data.title||data.text||'分享的券').slice(0,120),
            expiry:String(data.expiry||''),expiryDefault:!data.expiry,img:'',
            decoded:String(data.note||data.body||''),status:'active',createdAt:Date.now(),usedAt:0};
          tx.objectStore('vouchers').put(v);
          tx.oncomplete=function(){res({ok:true,msg:'已加入團購券'});};
          tx.onerror=function(){res({ok:false,msg:'寫入團購券失敗'});};
        }catch(e){res({ok:false,msg:'寫入團購券失敗'});}
      };
    }catch(e){res({ok:false,msg:'寫入團購券失敗'});}
  });
}
J.addAsync=function(kind,data){
  if(kind==='voucher'){
    return idbAddVoucher(data||{}).then(function(r){
      if(r.ok)try{window.dispatchEvent(new CustomEvent('jless:data',{detail:{type:'voucher'}}));}catch(e){}
      return r;
    });
  }
  return Promise.resolve(J.add(kind,data));
};
J.undo=function(msg,fn){toast(msg,'復原',fn);};

/* ---------- 內容包：把一套牌組／清單放進連結，對方一點即匯入（無後台） ---------- */
var CANON_BASE='https://metaabc.github.io/jless/';
function b64u(bytes){
  var s='';for(var i=0;i<bytes.length;i++)s+=String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function b64uDec(str){
  var s=String(str||'').replace(/-/g,'+').replace(/_/g,'/');
  while(s.length%4)s+='=';
  var bin=atob(s),u=new Uint8Array(bin.length);
  for(var i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  return u;
}
J.deck={
  base:function(){
    try{
      if(/^https?:$/.test(location.protocol)&&!/^(localhost|127\.0\.0\.1)$/.test(location.hostname))
        return location.origin+location.pathname.replace(/[^/]*$/,'');
    }catch(e){}
    return CANON_BASE;
  },
  enc:function(obj){
    try{
      var json=JSON.stringify(obj);
      var bytes=new TextEncoder().encode(json);
      return b64u(bytes);
    }catch(e){return '';}
  },
  dec:function(str){
    try{
      var bytes=b64uDec(str);
      return JSON.parse(new TextDecoder().decode(bytes));
    }catch(e){return null;}
  },
  /* 回傳可直接貼上的連結；過長或無資料回空字串 */
  link:function(obj,limit){
    var x=J.deck.enc(obj);
    if(!x)return '';
    var url=J.deck.base()+'share.html?pkg='+x;
    if(url.length>(limit||7000))return '';
    return url;
  }
};
/* 通用刪除 Undo：keys 可為字串或字串陣列，先記住各 key 的整份快照，回復時一併還原
 * 用法：J.undoDelete(['jless_member_v1','jless_quickbook_v1'],'會員：X','已刪除',fn)
 * 注意：必須在實際刪除前呼叫（此刻 localStorage 仍是刪除前狀態）。 */
J.undoDelete=function(keys,label,msg,after){
  var list=Array.isArray(keys)?keys:[keys],snap=[];
  list.forEach(function(k){
    var v=null;try{v=lsGet(k);}catch(e){}
    if(v!==null){snap.push({k:k,v:v});try{if(J.trash&&J.trash.snapshot)J.trash.snapshot(k,label);}catch(e){}}
  });
  if(!snap.length){toast('無法建立復原點');return false;}
  toast(msg,'復原',function(){
    snap.forEach(function(s){try{lsSet(s.k,s.v);}catch(e){}});
    try{window.dispatchEvent(new CustomEvent('jless:data',{detail:{type:'restore'}}));}catch(e){}
    if(typeof after==='function')after();else location.reload();
  });
  return true;
};
J.trash={snapshot:snapshot,open:openTrash,list:tlist};
J.notify={enable:enable,schedule:schedule,cancel:cancel,check:check,list:nlist,canTrigger:canTrigger};

/* ---------- 晚間回顧：每天 20:30 一條摘要（可關，需通知權限） ---------- */
var RECAP_KEY='jless_recap_v1';
function recapBody(){
  var c={todo:0,habit:0,habitTotal:0,habitDone:0};try{c=todayCounts();}catch(e){}
  var n=0,sum=0,t=todayISO();
  try{
    var q=JSON.parse(lsGet('jless_quickbook_v1')||'{}');
    (q.txns||[]).forEach(function(x){if(x&&x.date===t&&x.type==='expense'){n++;sum+=+x.amount||0;}});
  }catch(e){}
  var parts=[];
  parts.push(n?('今天記帳 '+n+' 筆 $'+(Math.round(sum*100)/100)):'今天還沒記帳');
  if(c.todo)parts.push('待辦還有 '+c.todo+' 項');
  if(c.habitTotal)parts.push('習慣 '+c.habitDone+'/'+c.habitTotal);
  return parts.join(' · ');
}
function recapSync(){
  var on=false;try{on=lsGet(RECAP_KEY)==='1';}catch(e){}
  if(!on){cancel('recap');return;}
  var now=new Date(),at=new Date(now.getFullYear(),now.getMonth(),now.getDate(),20,30,0,0);
  if(at.getTime()<=Date.now()+60000)at.setDate(at.getDate()+1);
  schedule('recap',at.getTime(),'今天過得如何？',recapBody());
}
J.recap={
  on:function(){lsSet(RECAP_KEY,'1');return enable().then(function(r){recapSync();return r;});},
  off:function(){lsSet(RECAP_KEY,'0');cancel('recap');},
  sync:recapSync,
  isOn:function(){try{return lsGet(RECAP_KEY)==='1';}catch(e){return false;}}
};
try{recapSync();}catch(e){}
document.addEventListener('visibilitychange',function(){
  if(document.visibilityState==='hidden'){try{recapSync();}catch(e){}}
});

J.badge={set:setBadge,sync:function(){var c=todayCounts();setBadge(c.total);return c;}};
J.book={add:voucherBook,remove:voucherUnbook,autoOn:autoBookOn,setAuto:setAutoBook};
/* 輕震動：Android / 支援 Vibration API 的瀏覽器有效；iOS 靜默略過 */
function haptic(ms){
  try{ if(navigator.vibrate) navigator.vibrate(ms||8); }catch(e){}
}
J.haptic=haptic;
J.util={esc:esc,dateStr:dateStr,today:todayISO,uid:uid,toast:toast,readSafe:readSafe,lsSet:lsSet,lsGet:lsGet,haptic:haptic};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',autoLocate);
else autoLocate();
})();
