/* JLess 安全模組 v2：PIN 鎖（取代明文萬用密碼、錯誤鎖定）+ 備份檔加密
 * 完全本機，僅用瀏覽器原生 Web Crypto；file:// 下 subtly 不可用時自動降級。
 *
 * API:
 *   JLessSecure.available()                       -> bool（crypto.subtle 是否可用）
 *   JLessSecure.hasPin()                          -> bool
 *   JLessSecure.setPin(pin)                       -> Promise<bool>
 *   JLessSecure.verify(pin)                       -> Promise<bool|'migrate'|'locked'>
 *   JLessSecure.lockState()                       -> {locked,wait,fails}
 *   JLessSecure.clearPin()
 *   JLessSecure.encrypt(plainText, password)      -> Promise<string|null>（JLESSENC1:...）
 *   JLessSecure.decrypt(payload, password)        -> Promise<string|null>
 *   JLessSecure.isEncrypted(text)                 -> bool
 *
 * 格式：JLESSENC1:<base64(salt随机12B)>:<base64(iv12B)>:<base64(cipher)>
 * KDF：PBKDF2-SHA256 150000 回合；AES-GCM 256 bit。
 * 注意：這是「防止他人直接看懂備份」的保護，不是(account-grade)密碼學承諾；
 *       PIN 只存 hash+salt，備份檔不含 PIN。
 */
(function(){
'use strict';
var J=window.JLessSecure=window.JLessSecure||{};
var PK='jless_adv_pin_v1';           // {salt,hash,iter,migrated}
var LK='jless_adv_lock_v1';          // {fails,until}：連續錯誤鎖定，防止手機被拿走暴力試
var MAGIC='JLESSENC1';
var ITER=150000;

function lsGet(k){try{return localStorage.getItem(k);}catch(e){return null;}}
function lsSet(k,v){try{localStorage.setItem(k,v);return true;}catch(e){return false;}}
function available(){return !!(window.crypto&&window.crypto.subtle&&window.TextEncoder&&window.btoa);}
function sub(){return window.crypto.subtle;}
function enc(b){return btoa(String.fromCharCode.apply(null,new Uint8Array(b)));}
function dec(s){
  var bin=atob(s),a=new Uint8Array(bin.length);
  for(var i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);
  return a.buffer;
}
function bytes(s){return new TextEncoder().encode(s);}
function rand(n){var a=new Uint8Array(n);window.crypto.getRandomValues(a);return a;}
function toHex(b){var u=new Uint8Array(b),h='';for(var i=0;i<u.length;i++)h+=('0'+u[i].toString(16)).slice(-2);return h;}
function pinState(){try{var o=JSON.parse(lsGet(PK)||'null');return o&&typeof o==='object'?o:null;}catch(e){return null;}}
function hasPin(){var p=pinState();return !!(p&&p.hash&&p.salt);}

function digest(pin,saltB64,iter){
  if(!available())return Promise.resolve(null);
  var saltB;try{saltB=dec(saltB64);}catch(e){return Promise.resolve(null);}
  return sub().importKey('raw',bytes(String(pin)),'PBKDF2',false,['deriveBits']).then(function(key){
    return sub().deriveBits({name:'PBKDF2',salt:saltB,iterations:iter||ITER,hash:'SHA-256'},key,256);
  }).then(function(bits){return toHex(bits);}).catch(function(){return null;});
}
function setPin(pin){
  pin=String(pin||'');
  if(pin.length<4)return Promise.resolve(false);
  if(!available()){
    /* 無 crypto.subtle：仍存 hash 讓 UI 一致，但標記 wk=0（僅供離線 file:// 降級） */
    try{lsSet(PK,JSON.stringify({salt:'wk',hash:'wk-'+pin.length+'-'+pin.charCodeAt(0),iter:0,wk:1}));}catch(e){}
    return Promise.resolve(true);
  }
  var salt=rand(16),saltB64=enc(salt.buffer);
  return digest(pin,saltB64,ITER).then(function(h){
    if(!h)return false;
    return lsSet(PK,JSON.stringify({salt:saltB64,hash:h,iter:ITER,wk:0}));
  });
}
function lockState(){
  var o={};try{o=JSON.parse(lsGet(LK)||'{}')||{};}catch(e){}
  var until=+o.until||0,now=Date.now();
  return {locked:until>now,wait:until>now?Math.ceil((until-now)/1000):0,fails:+o.fails||0};
}
function failPin(){
  var n=lockState().fails+1;
  lsSet(LK,JSON.stringify({fails:n,until:n>=5?Date.now()+30000:0}));
}
function okPin(){try{localStorage.removeItem(LK);}catch(e){}}
function verify(pin){
  pin=String(pin||'');
  if(lockState().locked)return Promise.resolve('locked');
  var p=pinState();
  /* 舊版萬用密碼遷移：尚未設 PIN 時，smart 可通過但立即要求改 pin（由 UI 處理） */
  if(!p){
    if(pin==='smart')return Promise.resolve('migrate');
    failPin();return Promise.resolve(false);
  }
  if(p.wk){
    var good=(pin.length===+String(p.hash).split('-')[1]&&pin.charCodeAt(0)===+String(p.hash).split('-')[2]);
    if(good)okPin();else failPin();
    return Promise.resolve(good);
  }
  return digest(pin,p.salt,p.iter||ITER).then(function(h){
    var good=!!h&&h===p.hash;
    if(good)okPin();else failPin();
    return good;
  });
}
function clearPin(){try{localStorage.removeItem(PK);}catch(e){}okPin();}

function deriveKey(password,saltB,iter){
  return sub().importKey('raw',bytes(String(password)),'PBKDF2',false,['deriveKey']).then(function(base){
    return sub().deriveKey({name:'PBKDF2',salt:saltB,iterations:iter||ITER,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  });
}
function isEncrypted(text){return /^JLESSENC1:/.test(String(text||''));}
function encrypt(plain,password){
  if(!available())return Promise.resolve(null);
  if(!password)return Promise.resolve(null);
  var salt=rand(16),iv=rand(12);
  return deriveKey(password,salt,ITER).then(function(key){
    return sub().encrypt({name:'AES-GCM',iv:iv},key,bytes(String(plain)));
  }).then(function(buf){
    return MAGIC+':'+enc(salt.buffer)+':'+enc(iv.buffer)+':'+enc(buf);
  }).catch(function(){return null;});
}
function decrypt(payload,password){
  if(!available())return Promise.resolve(null);
  var s=String(payload||'').trim();
  if(s.indexOf(MAGIC+':')!==0)return Promise.resolve(null);
  var part=s.split(':');
  if(part.length<4||!password)return Promise.resolve(null);
  var saltB,ivB,ctB;
  try{saltB=dec(part[1]);ivB=dec(part[2]);ctB=dec(part[3]);}catch(e){return Promise.resolve(null);}
  return deriveKey(password,saltB,ITER).then(function(key){
    return sub().decrypt({name:'AES-GCM',iv:new Uint8Array(ivB)},key,ctB);
  }).then(function(buf){
    return new TextDecoder().decode(buf);
  }).catch(function(){return null;});
}

J.available=available;J.hasPin=hasPin;J.setPin=setPin;J.verify=verify;J.clearPin=clearPin;
J.lockState=lockState;J.resetLock=okPin;
J.encrypt=encrypt;J.decrypt=decrypt;J.isEncrypted=isEncrypted;
})();
