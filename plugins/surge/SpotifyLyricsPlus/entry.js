// @author denovochen
// Surge for Mac uses JavaScriptCore here. It has timers but no DOM encoders or URLSearchParams.
function surgeEnvironment() {
  const enc = {encode(str) {
    return Uint8Array.from(unescape(encodeURIComponent(str)), c => c.charCodeAt(0));
  }};
  const dec = {decode(data) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    let s = '';
    for (let offset=0; offset<bytes.length; offset+=4096) {
      s += String.fromCharCode(...bytes.subarray(offset,offset+4096));
    }
    return decodeURIComponent(escape(s)); // Reject malformed UTF-8, letting the original response pass.
  }};
  return {enc,dec,clearTimeout:cancelSurgeTimer};
}
function cancelSurgeTimer(timer) {
  // JSC releases outstanding callbacks on $done. Resolving a settled Promise is harmless.
  if (typeof clearTimeout === 'function') clearTimeout(timer);
}

function surgeOptions(argument) {
  if (argument && typeof argument === 'object') return argument;
  if (!argument) return {};
  if (argument.trim().startsWith('{')) return JSON.parse(argument);
  const decode = s => decodeURIComponent(s.replace(/\+/g,' '));
  return Object.fromEntries(argument.split('&').map(pair => {
    const i = pair.indexOf('=');
    if (i < 1) throw Error('Invalid module argument');
    return [decode(pair.slice(0,i)),decode(pair.slice(i+1))];
  }));
}

function surgeTransport(client) {
  if (!client) return null;
  function send(method, request, done) {
    const timeout = Math.max(1,Math.ceil(request.timeout / 1000));
    client[method]({...request,timeout},done);
  }
  return {get:(r,cb) => send('get',r,cb),post:(r,cb) => send('post',r,cb)};
}

function translationLookupBudget(opt) {
  return opt.Google && opt.Source === '自动' ? 1850 : 2850;
}

function platformOf(request) {
  return Object.entries(request.headers || {}).find(([key])=>key.toLowerCase()==='app-platform')?.[1] || '';
}
function macClient(request) {
  return /^OSX(?:_|$)/i.test(platformOf(request));
}
// MySpotify renders its own translations. Its WebPlayer request does not include an image.
function separatePlayer(request) {
  return platformOf(request) === 'WebPlayer' && /[?&]vocalRemoval=false(?:&|$)/.test(request.url) &&
    /[?&]market=from_token(?:&|$)/.test(request.url) && !request.url.includes('/image/');
}

function translatedCue(row,previous) {
  return previous && previous.ms + 1 === row.ms && /\p{Script=Han}/u.test(row.words) &&
    /[a-zA-Z\u3040-\u30ff\uac00-\ud7af]/.test(previous.words);
}
function alreadyPaired(doc,opt) {
  if (!opt.Target.startsWith('zh') || opt.Display !== '双语' || !doc.sync) return false;
  const rows = doc.lines.filter(r=>/[\p{L}\p{N}]/u.test(r.words));
  return rows.length >= 2 && rows.length % 2 === 0 &&
    rows.every((r,i)=>i%2===0 || translatedCue(r,rows[i-1]));
}

// Keep each original cue intact and give its translation a distinct timestamp where possible.
// Never cross the next original cue or add timing to unsynced text.
function separateLyrics(lyrics,source,translations) {
  if (lyrics.lines.length !== source.length) return false;
  const pairs = lyrics.lines.map((line,i) => {
    const text = translations[i]?.trim();
    return text && line.words === source[i].words+'\n'+text ? text : '';
  });
  if (!pairs.some(Boolean)) return false;
  function split(line,i) {
    if (!pairs[i]) return [line];
    const t = Number(line.startTimeMs);
    const next = Number(lyrics.lines[i+1]?.startTimeMs);
    const splitTime = lyrics.syncType !== 'UNSYNCED' && Number.isSafeInteger(t) && t>=0 &&
      (!Number.isFinite(next) || t+1 < next) && !(Number(line.endTimeMs)>t && Number(line.endTimeMs)<=t+1);
    const startTimeMs = splitTime ? (typeof line.startTimeMs==='string' ? String(t+1) : t+1) : line.startTimeMs;
    const translation = {startTimeMs,words:pairs[i],syllables:[]};
    if (line.endTimeMs != null) translation.endTimeMs = line.endTimeMs;
    return [{...line,words:source[i].words},translation];
  }
  for (const key of ['preview','previewLines']) {
    if (!Array.isArray(lyrics[key])) continue;
    lyrics[key] = lyrics[key].flatMap(row => {
      const index = lyrics.lines.findIndex(l=>row?.words===l.words && row.startTimeMs===l.startTimeMs);
      return index<0 ? [row] : split(row,index);
    });
  }
  for (const alt of Array.isArray(lyrics.alternatives) ? lyrics.alternatives : []) {
    if (Array.isArray(alt?.lines) && alt.lines.length===pairs.length) {
      alt.lines = alt.lines.flatMap((v,i)=>pairs[i] ? [v,''] : [v]);
    }
  }
  lyrics.lines = lyrics.lines.flatMap(split);
  return true;
}

async function onSurgeResponse(request,response,argument,client,store,log) {
  if ((request.method && request.method !== 'GET') || separatePlayer(request)) return {};
  const cfg = surgeOptions(argument);
  const t0 = Date.now();
  const result = await LyricsPlus.handle(request,response,cfg,surgeTransport(client),store,log);
  // Opt-in health probe. No song ID, text, URLs, credentials or request headers in the record.
  try {
    const key = 'SpotifyLyricsPlus.mac.check';
    const until = Number(store?.read(key+'.until'));
    if (until > Date.now() && until <= Date.now()+3600000) {
      const item = {at:Date.now(),ms:Date.now()-t0,status:Number(response.status),changed:!!result.body};
      const body = result.body || response.body;
      try {
        const json = /[?&]format=json(?:&|$)/i.test(request.url) || /json/i.test(Object.entries(response.headers||{}).find(([h])=>h.toLowerCase()==='content-type')?.[1] || '');
        const doc = json ? LyricsPlus.parseJson(body) : LyricsPlus.parseProto(body);
        item.format = json ? 'json' : 'protobuf';
        item.rows = doc.lines.length;
        item.bilingual = doc.lines.filter((r,i) => /\n[^\n]*\p{Script=Han}/u.test(r.words) ||
          translatedCue(r,doc.lines[i-1])).length;
        item.timed = doc.lines.filter(r => r.ms > 0).length;
      } catch { item.format = 'other'; }
      const history = JSON.parse(store.read(key) || '[]');
      store.write(JSON.stringify([...history.slice(-7),item]),key);
    }
  } catch { /* Diagnostics must not affect the response. */ }
  return result;
}

if (typeof $done === 'function' && typeof $request !== 'undefined' && typeof $response !== 'undefined') {
  let finished = false;
  const finish = result => {
    if (finished) return;
    finished = true;
    cancelSurgeTimer(timer);
    $done(result);
  };
  const timer = setTimeout(() => finish({}),8700);
  onSurgeResponse($request,$response,typeof $argument === 'undefined' ? '' : $argument,
    typeof $httpClient === 'undefined' ? null : $httpClient,
    typeof $persistentStore === 'undefined' ? null : $persistentStore,
    message => console.log(message)).then(finish,() => finish({}));
} else if (typeof module === 'object' && module.exports) {
  module.exports = {...LyricsPlus,onSurgeResponse,surgeOptions,surgeTransport};
}
