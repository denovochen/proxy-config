// @author denovochen
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const api = require('../SpotifyLyricsPlus.js');
const script = fs.readFileSync(require.resolve('../SpotifyLyricsPlus.js'),'utf8');
const manifest = fs.readFileSync(require.resolve('../SpotifyLyricsPlus.sgmodule'),'utf8');
const id = '0000000000000000000001';
const base = `https://spclient.wg.spotify.com/color-lyrics/v2/track/${id}`;
const query = '?format=json&vocalRemoval=false&market=from_token';
const req = {method:'GET',url:base+'/image/fixture'+query,headers:{'App-platform':'OSX_ARM64',Authorization:'fixture-only',Cookie:'fixture-only'}};
const args = 'Display=双语&Target=zh-Hans&Source=仅Spotify&Google=false&Cache=false';
const input = ['Test box 🧪','Résumé 01',''];
const translations = ['测试框 🧪','摘要 01',''];
const make = (words=input,alts=translations) => ({lyrics:{language:'en',syncType:'LINE_SYNCED',
  lines:words.map((words,i)=>({startTimeMs:String(2222*i),words,custom:i})),
  alternatives:alts?[{language:'zh-CN',lines:alts}]:[]},colors:{background:-7}});
const bytes = str => new Uint8Array(Buffer.from(str));
const resp = (d=make()) => ({status:200,headers:{'Content-Type':'application/json','Content-Encoding':'gzip','Content-Length':'111',ETag:'old','Access-Control-Allow-Origin':'*'},body:bytes(JSON.stringify(d))});
const store = () => {const data=new Map();return {data,read:key=>data.get(key),write:(value,key)=>data.set(key,value)};};
const json = r=> JSON.parse(Buffer.from(r.body).toString());
const invoke = (request=req,response=resp(),arg=args,client=null,cache=store()) => api.onSurgeResponse(request,response,arg,client,cache,()=>{});
const tick = () => new Promise(resolve=>setImmediate(resolve));

// Use the same missing browser APIs as Surge Mac's JavaScriptCore engine.
async function runJSC(vars={}) {
  const calls=[],timers=[];
  const context={Uint8Array,console,$argument:args,$request:req,$response:resp(),$done:r=>calls.push(r),
    setTimeout:(fn,ms)=>timers.push({fn,ms}),...vars};
  vm.runInNewContext(script,context,{timeout:500});
  await tick(); return {calls,timers};
}

test('Mac module binds a local JSC response script and appends only Spotify API gateways',()=>{
  const rule = new RegExp(manifest.match(/pattern=(.*?), requires-body/)[1]);
  for (const url of [req.url,base,base.replace('spclient.wg','gew1-spclient')+query]) assert.ok(rule.test(url));
  for (const url of [base+'a',base.replace('spotify.com','spotify.com.invalid'),base+'/extra',base.replace('color-lyrics','audio'),base.replace('https:','http:')]) assert.ok(!rule.test(url));
  assert.equal(manifest.match(/^hostname = (.*)$/m)[1],'%APPEND% spclient.wg.spotify.com, *-spclient.spotify.com');
  assert.deepEqual(manifest.match(/^\[\w+\]$/gm),['[Script]','[MITM]']);
  assert.match(manifest,/binary-body-mode=true, max-size=196608, timeout=10, engine=jsc, script-path=SpotifyLyricsPlus\.js/);
  const defaults=Object.fromEntries(manifest.match(/^#!arguments=(.*)$/m)[1].split(',').map(v=>v.split(':')));
  const expanded=manifest.match(/argument="(.*)"/)[1].replace(/\{\{\{(\w+)\}\}\}/g,(_,k)=>defaults[k]);
  assert.deepEqual(api.options(api.surgeOptions(expanded)),api.options());
});

test('Parameters support raw Chinese, percent-encoding and explicit false switches',()=>{
  const o=api.options(api.surgeOptions('Display=%E5%8F%8C%E8%AF%AD&Google=false&Cache=0&Source=网易云'));
  assert.equal(o.Display,'双语');assert.equal(o.Source,'网易云');assert.equal(o.Cache,false);assert.equal(o.Google,false);
});

test('JSC without DOM APIs renders UTF-8, preserves timing, metadata and CORS, drops stale encodings',async()=>{
  const {calls,timers}=await runJSC();
  assert.equal(calls.length,1);const r=calls[0];assert.equal(r.status,200);
  const result=json(r),lines=result.lyrics.lines;
  assert.deepEqual(lines.map(l=>l.words),[input[0],translations[0],input[1],translations[1],'']);
  assert.deepEqual(lines.map(l=>l.startTimeMs),['0','1','2222','2223','4444']);
  assert.deepEqual(lines.filter((_,i)=>!(i%2)),make().lyrics.lines);
  assert.deepEqual(result.lyrics.alternatives[0].lines,[translations[0],'',translations[1],'','']);
  assert.equal(result.colors.background,-7);
  for (const h of ['ETag','Content-Length','Content-Encoding']) assert.equal(r.headers[h],undefined);
  assert.equal(r.headers['Access-Control-Allow-Origin'],'*');assert.equal(r.headers['Cache-Control'],'private, no-store');
  for(const {fn} of timers) fn();await tick();assert.equal(calls.length,1);
  assert.deepEqual(await invoke(req,r),{});
});

test('Split UTF-8 sequence at 4096 bytes is decoded once and invalid UTF-8 fails open',async()=>{
  const doc=make();const prefix='{"pad":"';const data=prefix+'x'.repeat(4095-prefix.length)+'😀",'+JSON.stringify(doc).slice(1);
  const r=await invoke(req,{...resp(),body:bytes(data)});assert.ok(json(r).pad.endsWith('😀'));
  const corrupt=resp();corrupt.body[8]=0xff;assert.deepEqual(await invoke(req,corrupt),{});
});

test('WebPlayer without image uses its own translations, while official macOS requests still work',async()=>{
  const web={...req,url:base+query,headers:{'APP-PLATFORM':'WebPlayer'}};
  assert.deepEqual(await invoke(web),{});assert.equal((await invoke({...req,url:web.url})).status,200);
  assert.equal((await invoke({...web,url:req.url})).status,200);
});

test('No side effects for preflight, auth errors, Chinese lyrics or paths outside the lyrics API',async()=>{
  let sent=0;const client={post(){sent++},get(){sent++}},cache=store();
  const zh=make(['示例内容'],null);zh.lyrics.language='zh';
  for (const [q,r] of [[{...req,method:'OPTIONS'},resp()],[req,{...resp(),status:401}],[req,resp(zh)],[{...req,url:base+'/audio'},resp()]]) {
    assert.deepEqual(await invoke(q,r,'',client,cache),{});
  }
  assert.equal(sent,0);assert.equal(cache.data.size,0);
});

test('Protobuf preserves bytes of unknown fields and patches only the matched rows',async()=>{
  const {join,field:f}=api;
  const wire=words=>join([f(1,join([f(1,1),...words.map((w,i)=>f(2,join([f(1,2222*i),f(2,w),f(90,33)]))),
    f(9,join([f(1,'zh'),...translations.map(t=>f(2,t))])),f(10,'en')])),f(93,5)]);
  const r=await invoke({...req,url:base},{status:200,headers:{'Content-Type':'application/vnd.google.protobuf'},body:wire(input)});
  assert.deepEqual(r.body,wire(['Test box 🧪\n测试框 🧪','Résumé 01\n摘要 01','']));
});

test('Only untranslated rows are sent, with timeout in seconds and no account headers',async()=>{
  const sends=[],cache=store(),argument='Source=仅Spotify&Google=true&Cache=true';
  const client={post(r,cb){sends.push(r);cb(null,{status:200},JSON.stringify([[translations[1],'en']]));}};
  for (let i=0;i<2;i++) {
    const r=await invoke(req,resp(make(input,[translations[0],'',''])),argument,client,cache);
    assert.deepEqual(json(r).lyrics.lines.slice(2,4).map(l=>l.words),['Résumé 01','摘要 01']);
  }
  assert.equal(sends.length,1);const s=sends[0];assert.ok(s.timeout>=1 && s.timeout<=4);
  assert.equal(s['auto-cookie'],false);assert.equal(s['auto-redirect'],false);assert.equal(s.insecure,false);
  assert.equal(new URL(s.url).hostname,'clients5.google.com');
  assert.deepEqual(new URLSearchParams(s.body).getAll('q'),[input[1]]);
  assert.ok(!JSON.stringify(s).includes('fixture-only'));
});

test('No response on a stalled HTTP call still releases the original exactly once before 10 seconds',async()=>{
  const {calls,timers}=await runJSC({$argument:'Source=仅Spotify&Google=true',$response:resp(make(input,null)),$httpClient:{post(){}}});
  assert.equal(calls.length,0);assert.ok(timers.every(t=>t.ms<10000));
  for(const {fn} of [...timers].sort((a,b)=>b.ms-a.ms)) fn();await tick();assert.equal(calls.length,1);assert.deepEqual(Object.keys(calls[0]),[]);
});

test('Bad arguments and malformed responses return the original without throwing out of JSC',async()=>{
  for (const bad of [{$argument:'Display=%GG'},{$argument:'Display=invalid'},{$response:{...resp(),body:bytes('{')}}]) {
    const {calls}=await runJSC(bad);assert.equal(calls.length,1);assert.deepEqual(Object.keys(calls[0]),[]);
  }
});

test('Optional counters are time-limited, contain only numbers and flags, and never record lyrics or IDs',async()=>{
  const k='SpotifyLyricsPlus.mac.check',c=store();await invoke(req,resp(),args,null,c);assert.equal(c.data.size,0);
  for(const delay of [-1,7200000]){c.write(String(Date.now()+delay),k+'.until');await invoke(req,resp(),args,null,c);assert.equal(c.read(k),undefined);}
  c.write(String(Date.now()+20000),k+'.until');
  for(let i=0;i<9;i++) await invoke(req,resp(),args,null,c);
  const v=JSON.parse(c.read(k));assert.equal(v.length,8);assert.equal(v[0].bilingual,2);assert.equal(v[0].timed,4);
  assert.deepEqual(Object.keys(v[0]).sort(),['at','bilingual','changed','format','ms','rows','status','timed']);
  for (const str of [id,'fixture-only',input[0],translations[0],'spotify.com'])assert.ok(!c.read(k).includes(str));
});

test('A desktop pair is two rows, including in matched previews. Unknown fields and mismatched previews survive',async()=>{
  const d=make();const l=d.lyrics.lines[1];l.endTimeMs='3300';l.syllables=[{numChars:1,startTimeMs:'2222'}];
  d.lyrics.previewLines=[{...l},{startTimeMs:'2222',words:'another row'}];d.lyrics.preview=[{...l}];
  const out=json(await invoke(req,resp(d))).lyrics;
  const translated={words:translations[1],startTimeMs:'2223',endTimeMs:'3300',syllables:[]};
  assert.deepEqual(out.lines.slice(2,4),[l,translated]);
  assert.deepEqual(out.preview,[l,translated]);assert.deepEqual(out.previewLines,[l,translated,d.lyrics.previewLines[1]]);
});

test('Partial translations do not duplicate untranslated lines, pauses or existing multiline text',async()=>{
  const d=make(['One','Two','','Third\n第三行'],['一','','','']);
  const out=json(await invoke(req,resp(d))).lyrics.lines;
  assert.deepEqual(out.map(l=>l.words),['One','一','Two','','Third\n第三行']);
  assert.deepEqual(out.map(l=>l.startTimeMs),['0','1','2222','4444','6666']);
});

test('Only macOS JSON in bilingual mode is split, including Intel Macs',async()=>{
  const other=await invoke({...req,headers:{'app-platform':'iOS'}});
  assert.equal(json(other).lyrics.lines[0].words,'Test box 🧪\n测试框 🧪');
  assert.equal(json(await invoke({...req,headers:{'app-platform':'OSX_X86_64'}})).lyrics.lines.length,5);
  const only=json(await invoke(req,resp(),args.replace('双语','仅译文')));
  assert.deepEqual(only.lyrics.lines.map(l=>l.words),translations);
  assert.deepEqual(await invoke(req,resp(),args.replace('双语','原文')),{});
});

test('Unsynced lyrics get separate translated rows without a fabricated timeline',async()=>{
  const d=make();d.lyrics.syncType='UNSYNCED';d.lyrics.lines.forEach(l=>l.startTimeMs='0');
  const result=json(await invoke(req,resp(d))).lyrics;
  assert.equal(result.syncType,'UNSYNCED');assert.equal(result.lines.length,5);
  assert.ok(result.lines.every(l=>l.startTimeMs==='0'));
});

test('A translated row never crosses a close original cue or its explicit end time',async()=>{
  const d=make();d.lyrics.lines[1].startTimeMs='1';d.lyrics.lines[1].endTimeMs='2';
  const result=json(await invoke(req,resp(d))).lyrics;
  assert.deepEqual(result.lines.map(l=>l.startTimeMs),['0','0','1','1','4444']);
  assert.equal(result.lines[3].endTimeMs,'2');
});

test('A cached desktop translation still renders as two rows and cannot recursively translate its own rows',async()=>{
  const c=store();const arg='Source=仅Spotify&Google=true&Cache=true';let calls=0;
  const client={post(o,cb){calls++;cb(null,{status:200},JSON.stringify(translations.slice(0,2)))}};
  const result=await invoke(req,resp(make(input,null)),arg,client,c);
  assert.equal(json(result).lyrics.lines.length,5);assert.equal(calls,1);
  assert.deepEqual(await invoke(req,result,arg,client,c),{});
  const cached=await invoke(req,resp(make(input,null)),arg,client,c);
  assert.deepEqual(json(result),json(cached));assert.equal(calls,1);
});
