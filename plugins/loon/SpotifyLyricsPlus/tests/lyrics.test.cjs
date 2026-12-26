// @author denovochen
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const lp = require('../SpotifyLyricsPlus.js');
const script = fs.readFileSync(require.resolve('../SpotifyLyricsPlus.js'),'utf8');
const manifest = fs.readFileSync(require.resolve('../SpotifyLyricsPlus.lpx'),'utf8');
const id = '0000000000000000000001';
const path = `https://gae2-spclient.spotify.com/color-lyrics/v2/track/${id}`;
const jsonURL = path + '/image/https%3A%2F%2Fexample.org%2Fcover?clientLanguage=zh-Hans&format=json';
const protoURL = path + '?clientLanguage=zh-Hans';
const original = ['First box','Next button','First box',''];
const translated = ['第一个方框','下一个按钮','第一个方框',''];
const metadata = {id,name:'Fixture',artists:[{name:'Tester'}],duration:162000};
const lrc = '[00:00.00]First box\n[00:02.50]Next button\n[00:05.00]First box';
const tlrc = '[00:00.01]第一个方框\n[00:02.46]下一个按钮\n[00:05.00]第一个方框';
const raw = (lines=original, attrs={}) => ({
  lyrics:{language:'en',syncType:'LINE_SYNCED',lines:lines.map((words,i)=>({startTimeMs:String(i*2500),words,syllables:[],custom:17})),
    alternatives:[], extra:{keep:true},...attrs}, colors:{background:-42}, newFeature:['test']
});
const json = body => ({status:200,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const notFound = {status:404,headers:{'content-type':'application/json'},body:'{}'};
const decode = response => JSON.parse(Buffer.from(response.body).toString());
function memory(){
  const data = new Map();
  return {data,read:key=>data.get(key),write:(value,key)=>{ data.set(key,value); return true; }};
}
function mock(route=()=>null) {
  const calls = [];
  function send(req,cb) {
    const u = new URL(req.url); calls.push(req);
    let response;
    if (u.hostname === 'open.spotify.com') {
      response = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({props:{pageProps:{state:{data:{entity:metadata}}}}})}</script>`;
    } else if (u.hostname === 'clients5.google.com') {
      response=new URLSearchParams(req.body).getAll('q').map(v=>[translated[original.indexOf(v)] || '模拟译文','en']);
    }
    const override = route(u,req);
    if (override != null) response = override;
    if (response == null || response instanceof Error) return cb('error',{status:503},'');
    cb(null,{status:200},typeof response==='string'?response:JSON.stringify(response));
  }
  return {calls,get:send,post:send};
}
function fakeNetEase(url) {
  if (url.pathname === '/api/cloudsearch/pc') return {code:200,result:{songs:[
    {id:5,name:'Fixture (Live)',dt:162000,ar:[{name:'Tester'}]},
    {id:7,name:'Fixture',dt:162200,ar:[{name:'Tester'}]}
  ]}};
  if (url.pathname === '/api/song/lyric' && url.searchParams.get('id')==='7') return {code:200,lrc:{lyric:lrc},tlyric:{lyric:tlrc}};
}
function invoke(response, opt={}, client=mock(), url=jsonURL, store=memory(), method='GET', log=()=>{}) {
  const req = {url,method,headers:{Authorization:'fixture-only', Cookie:'should-not-leave', 'X-Other':'private'}};
  return lp.handle(req,response,opt,client,store,log);
}
// Separate encoder so the expected wire data isn't built by the code under test.
function u(n) {
  n = BigInt(n); const v=[];
  while(n>=128n){v.push(Number(n%128n)+128);n/=128n;}
  return Buffer.from([...v,Number(n)]);
}
const cat = (...parts) => Buffer.concat(parts);
function f(no,value) {
  if (typeof value==='number' || typeof value==='bigint') return cat(u(8*no),u(value));
  const b=Buffer.from(value); return cat(u(8*no+2),u(b.length),b);
}
const bytes = xs => Buffer.from(xs);
const altWire = (words,lang='zh') => f(9,cat(f(1,lang),...words.map(w=>f(2,w))));
function wire(words=original,tail=Buffer.alloc(0)) {
  const row = i => cat(f(1,i*2500),words[i]?f(2,words[i]):bytes([]),f(3,f(1,50)),f(22,'future-row'));
  return cat(f(1,cat(f(1,1),...words.map((_,i)=>f(2,row(i))),f(10,'en'),f(17,row(1)),f(19,'de'),f(19,'ja'),
    f(77,18446744073709551615n),cat(u(78*8+1),bytes([1,2,3,4,5,6,7,8])),cat(u(79*8+5),bytes([4,3,2,1])),tail)),
    f(2,f(1,2000)),f(115,'retained root'));
}
const binary = body => ({status:200,body:new Uint8Array(body),headers:{'content-type':'application/vnd.google.protobuf',ETag:'old','Content-Encoding':'gzip','Content-Length':'111','x-valid':'retain'}});
const bilingual = original.map((s,i) => s ? s+'\n'+translated[i] : '');

test('The Loon expression handles both gateways, cover paths and optional query strings only',()=>{
  const re=new RegExp(manifest.match(/response if .*?~= \/(.*)\/ then script/)[1]);
  for (const url of [path,protoURL,jsonURL,path+'/',path.replace('gae2-spclient','spclient.wg').replace('.com/','.com:443/')]) assert.ok(re.test(url),url);
  for (const url of [path+'.js',path+'/other',path.replace('.com/','.com.example.org/'),path.replace('/color-lyrics/','/audio/'),path.replace('https:','http:')]) assert.ok(!re.test(url),url);
});
test('Binary original, timing, nested unknown bytes and matched preview survive adding translations',async()=>{
  const extra=altWire(translated);const client=mock();const result=await invoke(binary(wire(original,extra)),{},client,protoURL);
  assert.equal(result.status,200);assert.deepEqual(Buffer.from(result.body),wire(bilingual,extra));
  assert.equal(client.calls.length,0);
  assert.equal(result.headers['x-valid'],'retain');assert.equal(result.headers['Content-Encoding'],undefined);assert.equal(result.headers.ETag,undefined);
  assert.deepEqual(await invoke(result,{},client,protoURL),{});
});
test('Only translated words replace text and do not change time or blank entries',async()=>{
  const out=await invoke(binary(wire()),{Display:'仅译文',Source:'仅Spotify'},mock(),protoURL);
  assert.deepEqual(Buffer.from(out.body),wire(translated));
});
test('Native mode retains original and advertises target without duplicating alternatives',async()=>{
  const out=await invoke(binary(wire()),{Display:'原生翻译',Source:'仅Spotify'},mock(),protoURL);
  assert.deepEqual(Buffer.from(out.body),wire(original,cat(altWire(translated,'zh-Hans'),f(19,'zh-Hans'))));
  assert.deepEqual(await invoke(out,{Display:'原生翻译'},mock(),protoURL),{});
});
test('JSON retains future fields and only modifies matching previews',async()=>{
  const data=raw(original,{alternatives:[{language:'zh-CN',lines:translated}],previewLines:[{startTimeMs:'0',words:original[0]},{startTimeMs:'0',words:'other'}]});
  const out=decode(await invoke(json(data)));
  data.lyrics.lines.forEach((l,i)=>l.words=bilingual[i]);data.lyrics.previewLines[0].words=bilingual[0];
  assert.deepEqual(out,data);
});
test('No source call on Chinese, existing translation, original-only, unauthorized, or unrelated requests',async()=>{
  const client=mock();
  for(const input of [raw(['文本测试'],{language:'zh'}),raw(['文本测试'],{language:'z1'}),raw(['文本测试'],{language:''}),raw(['♪',''])]) assert.deepEqual(await invoke(json(input),{},client),{});
  for(const status of [204,401,403,429,500,502]) assert.deepEqual(await invoke({...json(raw()),status},{},client),{});
  for(const url of [jsonURL.replace('spotify.com','spotify.com.bad'),jsonURL.replace('color-lyrics','audio'),jsonURL.replace(id,'bad')]) assert.deepEqual(await invoke(json(raw()),{},client,url),{});
  assert.deepEqual(await invoke(json(raw()),{Display:'原文'},client),{});
  assert.deepEqual(await invoke(json(raw()),{},client,jsonURL,memory(),'POST'),{});
  assert.deepEqual(await invoke(notFound,{FillMissing:false},client),{});
  assert.deepEqual(await invoke(notFound,{Source:'仅Spotify'},client),{});
  assert.deepEqual(await invoke(json(raw([],{showUpsell:true})),{},client),{});
  assert.equal(client.calls.length,0);
});
test('Existing original only uses matched lines from the correct NetEase version',async()=>{
  const client=mock(fakeNetEase);
  const out=decode(await invoke(json(raw()),{},client));
  assert.deepEqual(out.lyrics.lines.map(l=>l.words),bilingual);
  assert.equal(client.calls.length,3);assert.ok(client.calls.at(-1).url.endsWith('id=7'));
});
test('Fallback handles 404 and empty JSON lines, keeps source times when present',async()=>{
  for(const response of [notFound,json(raw([]))]) {
    const out=await invoke(response,{},mock(fakeNetEase));
    const data=decode(out);assert.equal(out.status,200);assert.equal(data.lyrics.provider,'网易云');
    assert.deepEqual(data.lyrics.lines.map(l=>l.words),bilingual.slice(0,3));
    assert.deepEqual(data.lyrics.lines.map(l=>l.startTimeMs),['0','2500','5000']);
  }
});
test('404 native response uses real protobuf lines instead of JSON error type',async()=>{
  const out=await invoke(notFound,{},mock(fakeNetEase),protoURL);
  assert.equal(out.headers['Content-Type'],'application/vnd.google.protobuf');
  const data=lp.parseProto(out.body);assert.equal(data.sync,1);assert.deepEqual(data.lines.map(l=>l.words),bilingual.slice(0,3));
});
test('Skip spurious first hit, incorrect artist, live version and time mismatch',()=>{
  const t={title:'Fixture',artist:'Tester',duration:162000};
  const candidate={id:1,title:'Fixture',artists:['Tester'],duration:162000};
  for(const x of [{title:'Fixture (Live)'},{title:'Fixture - Remix'},{duration:164001},{artists:['Some Tester']},{instrumental:true},{title:'Different'}]) assert.equal(lp.pick(t,[{...candidate,...x}],true),null);
  assert.equal(lp.pick(t,[{...candidate,duration:166999}],false).id,1);
  assert.equal(lp.pick(t,[{...candidate,duration:161550},{...candidate,duration:162120,id:2}],true).id,2);
});
test('Reject same-title lyrics when less than half matches or repeated lines would reuse one timestamp',()=>{
  const doc={sync:1,lines:lp.lrc(lrc).lines};
  assert.equal(lp.aligned(doc,lp.withTranslation('[00:00]First box\n[00:01]Almost','[00:00]测试','X',1,20000)),null);
  assert.deepEqual(lp.aligned(doc,lp.withTranslation(lrc.replaceAll('First box','First, BOX!'),tlrc,'X',1,16000)),translated.slice(0,3));
});
test('LRC supports fractional time, multi-tags, credits, offsets and plain text',()=>{
  assert.deepEqual(lp.lrc('[ar:Fixture]\n[offset:+50]\n[00:03.2][00:01.23]same\n[01:02:001]long').lines.map(l=>l.ms),[1180,3150,61951]);
  assert.deepEqual(lp.lrc('One\nTwo'),{sync:0,lines:[{words:'One',ms:0},{words:'Two',ms:0}]});
  assert.equal(lp.withTranslation('[00:01]纯音乐，请欣赏','','网易云',1,15000),null);
});
test('Only sends query metadata and unique missing lines, no cookies, request tokens or diagnostics containing text',async()=>{
  const c=mock();const log=[];const opt={Debug:true,Source:'网易云'};
  const partial=raw(original,{alternatives:[{language:'zh-Hans',lines:['','下一个按钮','','']}]});
  const r=await invoke(json(partial),opt,c,jsonURL,memory(),'GET',x=>log.push(x));
  assert.deepEqual(decode(r).lyrics.lines.map(l=>l.words),bilingual);
  assert.ok(log.length>0);assert.doesNotMatch(log.join(' '),/First box|fixture-only|下一个按钮|Tester/);
  assert.deepEqual(new URLSearchParams(c.calls.at(-1).body).getAll('q'),['First box']);
  for(const req of c.calls) {
    assert.equal(req.insecure,false);assert.equal(req['auto-cookie'],false);assert.equal(req['auto-redirect'],false);
    assert.ok(req.url.startsWith('https://')); assert.doesNotMatch(JSON.stringify(req),/fixture-only|should-not-leave|X-Other/);
    if (!req.url.includes('clients5.google.com')) assert.doesNotMatch(JSON.stringify(req),/First|Next|下一个按钮/);
  }
});

test('LRCLIB only fetches selected synced record and revalidates its identity',async()=>{
  const track={id:9,trackName:'Fixture',artistName:'Tester',duration:161,hasSyncedLyrics:true};
  const client=mock(url=>{
    if(url.pathname==='/api/v2/search') return [{...track,id:6,hasSyncedLyrics:false,duration:162},track];
    if(url.pathname==='/api/get/9') return {...track,syncedLyrics:lrc};
  });
  const out=decode(await invoke(notFound,{Source:'LRCLIB',Google:false},client));
  assert.equal(out.lyrics.provider,'LRCLIB');assert.equal(out.lyrics.syncType,'LINE_SYNCED');
  assert.deepEqual(out.lyrics.lines.map(l=>l.words),original.slice(0,3));
  const wrong=mock(u=>u.pathname==='/api/v2/search'?[track]:u.pathname==='/api/get/9'?{...track,artistName:'Other',syncedLyrics:lrc}:null);
  assert.deepEqual(await invoke(notFound,{Source:'LRCLIB'},wrong),{});
});
test('Automatic fallback uses synced QQ including entity decoding before earlier plain text',async()=>{
  const c=mock(u=>{
    if(u.pathname==='/api/song/lyric') return {code:200,lrc:{lyric:'fallback text'}};
    if(u.pathname.includes('client_search_cp')) return {code:0,data:{song:{list:[{songmid:'Test9999999',songname:'Fixture',interval:162,singer:[{name:'Tester'}]}]}}};
    if(u.pathname.includes('fcg_query_lyric_new')) return {code:0,lyric:lrc.replace('First box','First &amp; &#x62;ox'),trans:tlrc};
    return fakeNetEase(u);
  });
  const data=decode(await invoke(notFound,{Google:false},c));
  assert.equal(data.lyrics.provider,'QQ音乐');assert.equal(data.lyrics.lines[0].words,'First & box\n第一个方框');
});
test('Plain text remains unsynced and generates no artificial timings',async()=>{
  const c=mock(u=>u.pathname==='/api/song/lyric'?{code:200,lrc:{lyric:'Alpha\nBeta'}}:fakeNetEase(u));
  const data=decode(await invoke(notFound,{Google:false},c));
  assert.equal(data.lyrics.syncType,'UNSYNCED');assert.equal(data.lyrics.provider,'网易云');
  assert.deepEqual(data.lyrics.lines.map(l=>l.startTimeMs),['0','0']);
});
test('Existing Spotify text always survives failed matching, translation outage or bad HTTP payloads',async()=>{
  const bad=[new Error('down'),'<!doctype html>','{}',[],[['only one entry','en']],{'error':'quota'}];
  for (const value of bad) {
    const c=mock(()=>value);
    assert.deepEqual(await invoke(json(raw()),{},c),{});
    assert.deepEqual(await invoke(notFound,{},c),{});
  }
  const c=mock(url=>url.pathname==='/api/song/lyric'?{code:200,lrc:{lyric:'[00:01]No match'},tlyric:{lyric:'[00:01]不匹配'}}:fakeNetEase(url));
  assert.deepEqual(await invoke(json(raw()),{Google:false,PreferSpotify:false},c),{});
});
test('Corrupt, encrypted-looking or oversized payloads fail open without network',async()=>{
  const client=mock();
  for(const buf of [[],[10,11,1],[10,1,128],[0,0],[15,1],[10,2,127,0],[31,139,0],new Array(196609).fill(1)]) {
    assert.deepEqual(await invoke(binary(buf),{},client,protoURL),{});
  }
  for(const input of [{},null,raw(['a'.repeat(2049)]),raw(Array(481).fill('hi')),raw([123]),raw([],{lines:null})]) assert.deepEqual(await invoke(json(input),{},client),{});
  assert.deepEqual(await invoke(binary(f(1,cat(f(13,1),f(2,f(2,'preview'))))),{},client,protoURL),{});
  assert.equal(client.calls.length,0);
});
test('Cache is scoped to content and settings, bounded and survives corrupt storage',async()=>{
  const store=memory(),client=mock(),opt={Source:'仅Spotify'};
  for(let i=0;i<5;i++) assert.equal((await invoke(json(raw()),opt,client,jsonURL,store)).status,200);
  assert.equal(client.calls.length,1);assert.equal(store.data.size,1);
  for(const data of [raw(['New input']),raw()]) await invoke(json(data),opt,client,jsonURL,store);
  assert.equal(client.calls.length,3);
  await invoke(json(raw()),{...opt,Target:'ja'},client,jsonURL,store);
  assert.equal(client.calls.length,4);
  assert.deepEqual(await invoke(json(raw()),{...opt,Google:false},client,jsonURL,store),{});
  const slot=[...store.data.keys()][0];store.data.set(slot,'no json');
  assert.equal((await invoke(json(raw()),opt,client,jsonURL,store)).status,200);
  const entry=JSON.parse(store.data.get(slot));entry.until=0;store.data.set(slot,JSON.stringify(entry));
  await invoke(json(raw()),opt,client,jsonURL,store);assert.equal(client.calls.length,6);
  for(let i=0;i<128;i++) await invoke(json(raw()),opt,client,jsonURL.replace(id,String(i).padStart(22,'0')),store);
  assert.ok(store.data.size<=48);assert.ok([...store.data.values()].every(s=>Buffer.byteLength(s)<=24576));
  const refusing={read(){throw Error('failed');},write(){throw Error('full');}};
  assert.deepEqual(decode(await invoke(json(raw()),opt,client,jsonURL,refusing)).lyrics.lines.map(l=>l.words),bilingual);
});
test('Disabling external sources and Google respects user privacy even with a warmed cache',async()=>{
  const c=mock(fakeNetEase),store=memory();
  const opt={Source:'网易云'};
  await invoke(json(raw()),opt,c,jsonURL,store);
  const before=c.calls.length;
  assert.deepEqual(await invoke(json(raw()),{Source:'仅Spotify',Google:false},c,jsonURL,store),{});
  assert.deepEqual(await invoke(json(raw()),{Display:'原文'},c,jsonURL,store),{});
  assert.equal(c.calls.length,before);
  assert.equal((await invoke(json(raw()),{...opt,Cache:false},c,jsonURL,store)).status,200);
  assert.equal(c.calls.length,before*2);
});
test('Matching Chinese, mixed languages and existing translation prevent unnecessary translation calls',async()=>{
  assert.equal(lp.detectLanguage([{words:'测试文字'}]),'zh');
  assert.equal(lp.detectLanguage([{words:'日本語のテスト'}]),'ja');
  assert.equal(lp.detectLanguage([{words:'한국어 테스트'}]),'ko');
  const c=mock();
  await invoke(json(raw(['原文内容','Next button','♪','Next button'])),{Source:'仅Spotify'},c);
  assert.deepEqual(new URLSearchParams(c.calls[0].body).getAll('q'),['Next button']);
  const data=raw(original,{alternatives:[{language:'zh',lines:translated}],availableTranslations:['zh']});
  const changed=decode(await invoke(json(data),{Display:'原生翻译'},c));
  assert.deepEqual(changed.lyrics.alternatives,[{language:'zh-Hans',lines:translated}]);
  assert.deepEqual(changed.lyrics.availableTranslations,['zh','zh-Hans']);
  assert.deepEqual(await invoke(json(changed),{Display:'原生翻译'},c),{});
  assert.equal(c.calls.length,1);
});
test('A batch response with missing entries cannot shift text to unrelated timestamps',async()=>{
  const lines=Array.from({length:53},(_,n)=>'Synthetic item '+n);
  const c=mock((u,req)=>{const input=new URLSearchParams(req.body).getAll('q');return input.length===40?[]:input.map(s=>['译文'+s.split(' ').at(-1),'en']);});
  const out=decode(await invoke(json(raw(lines)),{Source:'仅Spotify'},c));
  assert.equal(c.calls.length,2);assert.equal(out.lyrics.lines[39].words,lines[39]);
  assert.equal(out.lyrics.lines[40].words,lines[40]+'\n译文40');
});
test('Entry point runs offline in preview and returns exactly once in a live Loon-shaped context',async()=>{
  for(const live of [false,true]) {
    const results=[];
    const sandbox={TextEncoder,TextDecoder,Uint8Array,clearTimeout,setTimeout,console,
      $request:{url:protoURL},$response:binary(live?wire():wire(original,altWire(translated))),$done:r=>results.push(r)};
    if (live) Object.assign(sandbox,{$argument:{Source:'仅Spotify'},$httpClient:mock(),$persistentStore:memory()});
    vm.runInNewContext(script,sandbox,{timeout:500});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(results.length,1);assert.equal(results[0].status,200);
    assert.deepEqual(lp.parseProto(results[0].body).lines.map(l=>l.words),bilingual);
  }
});
test('A stalled HTTP callback still returns the original response before the Loon timeout',async()=>{
  const results=[],timers=new Map();let id=0;
  const ctx={TextEncoder,TextDecoder,Uint8Array,console,clearTimeout:n=>timers.delete(n),setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},
    $request:{url:protoURL},$response:binary(wire()),$argument:{Source:'仅Spotify'},$done:r=>results.push(r),$httpClient:{post(){}}};
  vm.runInNewContext(script,ctx,{timeout:500});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(timers.size,2);
  const sorted=[...timers.values()].sort((a,b)=>a.ms-b.ms);
  assert.ok(sorted[1].ms<10000);sorted[1].fn();sorted[0].fn();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(results.length,1);assert.equal(Object.keys(results[0]).length,0);
});

test('A local alternative can populate the new native locale list without network access',async()=>{
  const c=mock();
  const old=f(9,cat(f(1,'zh'),...translated.map(s=>f(2,s)),f(23,'preserve')));
  const result=await invoke(binary(wire(original,old)),{Display:'原生翻译'},c,protoURL);
  const expected=f(9,cat(f(1,'zh-Hans'),...translated.map(s=>f(2,s)),f(23,'preserve')));
  assert.deepEqual(Buffer.from(result.body),wire(original,cat(expected,f(19,'zh-Hans'))));
  assert.equal(c.calls.length,0);
});
test('When the embed page fails, only accept public metadata for the exact canonical track',async()=>{
  for(const ok of [true,false]) {
    const c=mock(u=>{
      if(u.pathname.startsWith('/embed/'))return Error('timeout');
      if(u.pathname.startsWith('/track/')) return `<meta property="og:title" content="Fixture"><meta property="og:url" content="https://open.spotify.com/track/${ok?id:'0000000000000000000002'}"><meta name="music:musician_description" content="Tester"><meta name="music:duration" content="162">`;
      return fakeNetEase(u);
    });
    const r=await invoke(notFound,{},c);
    if(ok) assert.equal(decode(r).lyrics.provider,'网易云');
    else {assert.deepEqual(r,{});assert.equal(c.calls.length,2);}
  }
});
test('Matched fallback retains unknown root and lyric fields even when the original is empty',async()=>{
  const c=mock(fakeNetEase);
  const data=decode(await invoke(json(raw([])),{},c));
  assert.deepEqual(data.newFeature,['test']);assert.deepEqual(data.lyrics.extra,{keep:true});
  const r=await invoke(binary(cat(f(1,cat(f(1,1),f(77,'expansion'))),f(39,4))),{},c,protoURL);
  const root=lp.scan(r.body);
  assert.equal(root[1].value,4);
  assert.equal(Buffer.from(lp.scan(root[0].value).find(v=>v.no===77).value).toString(),'expansion');
});
test('A Japanese line consisting only of ideographs still qualifies for translation',async()=>{
  const c=mock();
  const out=await invoke(json(raw(['試験'],{language:'ja'})),{Source:'仅Spotify'},c);
  assert.deepEqual(new URLSearchParams(c.calls[0].body).getAll('q'),['試験']);
  assert.equal(decode(out).lyrics.lines[0].words,'試験\n模拟译文');
});

test('One bilingual line must not suppress the rest of the track or be sent for translation again',async()=>{
  const c=mock(); const rows=[bilingual[0],original[1],'♪',''];
  const o=await invoke(json(raw(rows)),{Source:'仅Spotify'},c);
  assert.deepEqual(decode(o).lyrics.lines.map(l=>l.words),[bilingual[0],bilingual[1],'♪','']);
  assert.deepEqual(new URLSearchParams(c.calls[0].body).getAll('q'),[original[1]]);
  assert.deepEqual(await invoke(o,{},c),{});assert.equal(c.calls.length,1);
});
test('A long track still receives translations while the per-request quota stays bounded',async()=>{
  const rows=Array.from({length:332},(_,i)=>'Sample item '+i);
  const c=mock();const out=decode(await invoke(json(raw(rows)),{Source:'仅Spotify'},c));
  assert.ok(out.lyrics.lines.every((l,i)=>l.words===rows[i]+'\n模拟译文'));
  assert.ok(c.calls.length<=8);assert.ok(c.calls.every(r=>r.body.length<=10000));
});
test('A transient error in each initial batch leaves the queue running and retries each failed batch once',async()=>{
  const rows=Array.from({length:155},(_,i)=>'Test number '+i);
  let count=0;
  const client={post(req,cb){
    count++; const input=new URLSearchParams(req.body).getAll('q');
    const output=input.map(q=>['结果'+q.split(' ').at(-1),'en']);
    if(count<=2) return cb(null,{status:502},'unavailable');
    return cb(null,{status:200},JSON.stringify(output));
  }};
  const result=decode(await invoke(json(raw(rows)),{Source:'仅Spotify'},client));
  assert.equal(count,5);assert.ok(result.lyrics.lines.every((l,i)=>l.words===rows[i]+'\n结果'+i));
});
test('No further batches are scheduled when a service rate-limits or denies a request',async()=>{
  for(const status of [401,403,429]) {
    let hits=0;const client={post(o,cb){hits++;cb(null,{status},'unavailable');}};
    const rows=Array.from({length:240},(_,i)=>'Card '+i);
    assert.deepEqual(await invoke(json(raw(rows)),{Source:'仅Spotify'},client),{});
    assert.ok(hits>0 && hits<=2);
  }
});
test('A partial translation resumes only the missing words after a short cooldown',async()=>{
  const store=memory(), options={Source:'仅Spotify'};
  const c=mock(()=>[['第一个方框','en'],['','en']]);
  const first=await invoke(json(raw()),options,c,jsonURL,store);
  assert.equal(decode(first).lyrics.lines[1].words,original[1]);
  await invoke(json(raw()),options,c,jsonURL,store);assert.equal(c.calls.length,1);
  const [key,value]=Array.from(store.data)[0]; const entry=JSON.parse(value);
  assert.ok(entry.retryAfter>0);entry.retryAfter=1;store.write(JSON.stringify(entry),key);
  const d=mock();const completed=await invoke(json(raw()),options,d,jsonURL,store);
  assert.deepEqual(decode(completed).lyrics.lines.map(l=>l.words),bilingual);
  assert.deepEqual(new URLSearchParams(d.calls[0].body).getAll('q'),[original[1]]);
  assert.equal(JSON.parse(store.read(key)).retryAfter,0);
});
