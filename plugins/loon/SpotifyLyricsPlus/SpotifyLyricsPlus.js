/**
 * Spotify Lyrics Plus · Loon HTTP Response Script
 * @author denovochen
 * A single local script. Only text and timing metadata are processed.
 */
'use strict';

const LyricsPlus = (() => {
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8', {fatal: true});
  const bytes = value => typeof value === 'string' ? enc.encode(value) : value;
  const text = value => typeof value === 'string' ? value : dec.decode(value);
  const MAX_BODY = 192 * 1024, MAX_ROWS = 480, MAX_TEXT = 24000;
  const TRACK = /^https:\/\/(?:[a-z0-9-]+-spclient|spclient\.wg)\.spotify\.com(?::443)?\/color-lyrics\/v2\/track\/([a-zA-Z0-9]{22})(?:\/image\/[^?]*)?\/?(?:\?.*)?$/;
  const defaults = {Display:'双语', Target:'zh-Hans', Source:'自动', PreferSpotify:true,
    FillMissing:true, Google:true, SkipChinese:true, Strict:true, Cache:true, Debug:false};
  function options(raw) {
    if (typeof raw === 'string' && raw.trim().startsWith('{')) raw = JSON.parse(raw);
    const opt = {...defaults};
    for (const k of Object.keys(opt)) {
      const v = raw?.[k];
      if (v != null) opt[k] = typeof opt[k] === 'boolean' ? v === true || v === 1 || v === 'true' || v === '1' : v;
    }
    if (!['zh-Hans','zh-Hant','en','ja','ko'].includes(opt.Target) ||
        !['双语','仅译文','原生翻译','原文'].includes(opt.Display) ||
        !['自动','网易云','LRCLIB','QQ音乐','仅Spotify'].includes(opt.Source)) throw Error('options');
    return opt;
  }
  const fold = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const hasWords = s => typeof s === 'string' && /[\p{L}\p{N}]/u.test(s);
  const hasPair = s => /\n[^\n]*\p{Script=Han}/u.test(s) && /[a-zA-Z\u3040-\u30ff\uac00-\ud7af]/.test(s);
  function join(parts) {
    const size = parts.reduce((sum, p) => sum + p.length, 0);
    if (size > MAX_BODY * 2) throw Error('oversize');
    const result = new Uint8Array(size);
    let i = 0;
    for (const p of parts) { result.set(p, i); i += p.length; }
    return result;
  }

  // Keep the original slices, including unknown fields. Never re-encode a full schema.
  function integer(n) {
    if (!Number.isSafeInteger(n) || n < 0) throw Error('number');
    const out = [];
    while (n > 127) { out.push((n % 128) + 128); n = Math.floor(n / 128); }
    out.push(n);
    return Uint8Array.from(out);
  }
  function field(no, value) {
    if (typeof value === 'number') return join([integer(no * 8), integer(value)]);
    const data = bytes(value);
    return join([integer(no * 8 + 2), integer(data.length), data]);
  }
  function scan(b) {
    let pos = 0;
    function read() {
      let v = 0;
      for (let i = 0; i < 10 && pos < b.length; i++) {
        const n = b[pos++];
        if (i === 9 && n > 1) break;
        v += (n & 127) * Math.pow(128, i);
        if (n < 128) return v;
      }
      throw Error('varint');
    }
    const out = [];
    while (pos < b.length) {
      const at = pos, tag = read(), wire = tag % 8, no = Math.floor(tag / 8);
      if (!no || no > 536870911 || out.length >= 4096) throw Error('field');
      let value;
      if (wire === 0) value = read();
      else {
        const size = wire === 2 ? read() : wire === 1 ? 8 : wire === 5 ? 4 : -1;
        if (size < 0 || size > b.length - pos) throw Error('length');
        value = b.subarray(pos, pos + size);
        pos += size;
      }
      out.push({no, wire, value, raw:b.subarray(at, pos)});
    }
    return out;
  }
  const of = (fields, no, wire=2) => fields.filter(f => f.no === no && f.wire === wire);
  const first = (fields, no, wire=2) => of(fields, no, wire)[0]?.value;
  const str = (fields, no) => text(first(fields, no) ?? '');
  const mapFields = (fields, fn) => join(fields.map(f => fn(f) ?? f.raw));
  function parseRow(buf) {
    const fs = scan(buf);
    return {ms:first(fs, 1, 0) ?? 0, words:str(fs, 2), fs};
  }
  function parseProto(data) {
    const root = scan(data);
    if (of(root, 1).length !== 1) throw Error('missing-lyrics');
    const lyric = scan(first(root, 1));
    if (first(lyric, 13, 0)) throw Error('unavailable');
    const lines = of(lyric, 2).map(f => parseRow(f.value));
    const alternatives = of(lyric, 9).map(f => {
      const alt = scan(f.value);
      return {language:str(alt,1), lines:of(alt,2).map(v => text(v.value))};
    });
    return {root, lyric, lines, alternatives, language:str(lyric,10), sync:first(lyric,1,0) ?? 0};
  }
  function parseJson(data) {
    const json = JSON.parse(text(data)), l = json?.lyrics;
    if (!l || !Array.isArray(l.lines) || l.showUpsell || json.showUpsell) throw Error('missing-lyrics');
    const lines = l.lines.map(line => ({ms:Number(line.startTimeMs ?? 0),words:line.words ?? ''}));
    return {json, lines, alternatives:Array.isArray(l.alternatives) ? l.alternatives : [],
      language:l.language || '', sync:l.syncType === 'UNSYNCED' ? 0 : l.syncType === 'SYLLABLE_SYNCED' ? 2 : 1};
  }
  function validRows(lines) {
    return Array.isArray(lines) && lines.length <= MAX_ROWS && lines.every(l =>
      Number.isSafeInteger(l.ms) && l.ms >= 0 && typeof l.words === 'string' && l.words.length <= 2048
    ) && lines.reduce((n,l) => n + l.words.length, 0) <= MAX_TEXT;
  }
  function previewIndex(lines, row) {
    return lines.findIndex(l => l.ms === row.ms && l.words === row.words && hasWords(l.words));
  }
  const isTarget = (a,lang) => langId(a?.language) === lang;
  function patchRow(line, word) {
    return mapFields(line.fs, f => f.no === 2 && f.wire === 2 ? field(2, word) : undefined);
  }
  function protoBody(doc, words, alt, external) {
    const lines = external?.lines || doc.lines;
    const parts = [];
    if (external) {
      parts.push(field(1,external.sync));
      lines.forEach((l,i) => parts.push(field(2, join([field(1,l.ms),field(2,words[i])]))));
      parts.push(field(3,external.provider),field(4,String(external.id)),field(5,external.provider));
      if (external.language) parts.push(field(10,external.language));
      // Only replace fields that describe the old provider, original lines or translations.
      for (const f of doc.lyric || []) if (f.no > 11 && f.no !== 17 && f.no !== 19) parts.push(f.raw);
    } else {
      let i = 0;
      for (const f of doc.lyric) {
        if (f.no === 2 && f.wire === 2) {
          const row = lines[i], word = words[i++];
          if (word !== row.words) { parts.push(field(2,patchRow(row,word))); continue; }
        } else if (f.no === 9 && f.wire === 2 && alt) {
          const a = scan(f.value);
          if (langId(str(a,1)) === alt.language) {
            // Rebuild just this language below; preserve its extra per-language metadata.
            alt.extra = a.filter(v => v.no !== 1 && v.no !== 2).map(v => v.raw);
            continue;
          }
        } else if (f.no === 17 && f.wire === 2 && !alt) {
          // Only touch a preview that exactly identifies its original row.
          try {
            const row = parseRow(f.value), idx = previewIndex(lines,row);
            if (idx >= 0 && words[idx] !== row.words) { parts.push(field(17,patchRow(row,words[idx]))); continue; }
          } catch { /* Future non-line preview format. */ }
        }
        parts.push(f.raw);
      }
    }
    if (alt) {
      const lang = alt.language;
      parts.push(field(9,join([field(1,lang),...alt.lines.map(s => field(2,s)),...(alt.extra || [])])));
      const langs = external ? [] : of(doc.lyric,19);
      if (langs.every(f => /^[a-zA-Z-]{2,15}$/.test(text(f.value))) &&
          !langs.some(f => text(f.value).toLowerCase() === lang.toLowerCase())) parts.push(field(19,lang));
    }
    const data = field(1,join(parts));
    return doc.root ? mapFields(doc.root,f => f.no === 1 && f.wire === 2 ? data : undefined) : data;
  }
  function jsonBody(doc, words, alt, external) {
    const obj = doc.json || {};
    if (external) {
      obj.lyrics = {...obj.lyrics,syncType:external.sync ? 'LINE_SYNCED' : 'UNSYNCED',provider:external.provider,
        providerLyricsId:String(external.id),providerDisplayName:external.provider,language:external.language || '',
        lines:external.lines.map((l,i) => ({startTimeMs:String(l.ms),words:words[i],syllables:[],endTimeMs:'0'})), alternatives:[]};
      for (const key of ['preview','previewLines','availableTranslations','syncLyricsUri','syncLyricsAndroidIntent']) delete obj.lyrics[key];
    } else {
      obj.lyrics.lines.forEach((line,i) => { if (words[i] !== doc.lines[i].words) line.words = words[i]; });
      for (const list of [obj.lyrics.previewLines, obj.lyrics.preview]) {
        if (!Array.isArray(list)) continue;
        for (const l of list) {
          const i = previewIndex(doc.lines,{ms:Number(l?.startTimeMs),words:l?.words});
          if (i >= 0) l.words = words[i];
        }
      }
    }
    if (alt) {
      const previous = obj.lyrics.alternatives || [];
      obj.lyrics.alternatives = [...previous.filter(a => !isTarget(a,alt.language)),
        {...previous.find(a => isTarget(a,alt.language)),...alt}];
      const langs = obj.lyrics.availableTranslations;
      if (Array.isArray(langs) && langs.every(l => typeof l === 'string') && !langs.includes(alt.language)) langs.push(alt.language);
    }
    return bytes(JSON.stringify(obj));
  }

  // Interpret LRC without inventing time stamps for plain text.
  function lrc(input) {
    if (typeof input !== 'string' || !input || input.length > 96000) return {lines:[],sync:0};
    const offset = Number(input.match(/\[offset:\s*([+-]?\d{1,6})\s*\]/i)?.[1]) || 0;
    const timed = [], plain = [];
    for (let row of input.split(/\r\n?|\n/)) {
      row = row.trim();
      if (!row || /^\[(?:ar|al|ti|by|offset|length|re|ve|au|tool|id):/i.test(row)) continue;
      const times = [];
      let m;
      while ((m = row.match(/^\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]\s*/))) {
        times.push(Math.max(0, 60000 * Number(m[1]) + 1000 * Number(m[2]) + Number((m[3] || '').padEnd(3,'0')) - offset));
        row = row.slice(m[0].length);
        if (times.length > MAX_ROWS) throw Error('timestamps');
      }
      const words = row.replace(/<\d+:\d{1,2}(?:\.\d+)?>/g,'').trim();
      if (times.length) for (const ms of times) timed.push({ms,words});
      else if (words) plain.push({ms:0,words});
      if (timed.length > MAX_ROWS || plain.length > MAX_ROWS) throw Error('too-many-lines');
    }
    if (!timed.length) return {sync:0,lines:plain};
    timed.sort((a,b) => a.ms - b.ms);
    return {sync:1,lines:timed};
  }
  function withTranslation(raw, tr, provider, id, duration) {
    const parsed = lrc(raw);
    const lines = parsed.lines;
    if (!validRows(lines) || !lines.some(l => hasWords(l.words)) || lines.at(-1).ms > duration + 5000 ||
        lines.some(l => /^(?:纯音乐，请欣赏|纯音乐，请您欣赏|此歌曲为没有填词的纯音乐|暂无歌词|暂时没有歌词|暂无翻译)$/u.test(l.words))) return null;
    const translated = lines.map(() => '');
    if (parsed.sync && tr) {
      const translations = lrc(tr);
      if (translations.sync) for (const t of translations.lines) {
        if (!hasWords(t.words)) continue;
        let best = -1, gap = 1500;
        for (let i = 0; i < lines.length; i++) {
          const d = Math.abs(t.ms - lines[i].ms);
          if (d < gap && hasWords(lines[i].words)) { best = i; gap = d; }
        }
        if (best >= 0 && !translated[best] && fold(t.words) !== fold(lines[best].words)) translated[best] = t.words;
      }
    }
    return {...parsed, provider, id, translated, language:detectLanguage(lines)};
  }
  function detectLanguage(lines) {
    const s = lines.map(l => l.words).join('').replace(/[^\p{L}]/gu,'');
    if (!s) return '';
    if (/[\u3040-\u30ff]/.test(s)) return 'ja';
    if (/[\uac00-\ud7af]/.test(s)) return 'ko';
    if ((s.match(/\p{Script=Han}/gu) || []).length >= s.length * 0.35) return 'zh';
    return '';
  }
  function langId(s) {
    const l = String(s || '').replace(/_/g,'-').toLowerCase();
    if (/^(z1|zh-(tw|hk|mo|hant))\b/.test(l)) return 'zh-Hant';
    if (/^zh\b/.test(l)) return 'zh-Hans';
    return l.split('-')[0];
  }
  function aligned(doc, candidate) {
    const out = doc.lines.map(() => '');
    let total = 0, same = 0, last = -1;
    const keys = candidate.lines.map(l => fold(l.words));
    for (let i = 0; i < doc.lines.length; i++) {
      const line = doc.lines[i], key = fold(line.words);
      if (!key) continue;
      total++;
      let best = -1, gap = 5000;
      for (let j = last + 1; j < keys.length; j++) {
        if (key !== keys[j]) continue;
        const d = doc.sync && candidate.sync ? Math.abs(line.ms - candidate.lines[j].ms) : 0;
        if (d < gap) { gap = d; best = j; }
        if (d === 0) break;
      }
      if (best >= 0) { same++; last = best; out[i] = candidate.translated[best] || ''; }
    }
    return total > 0 && same * 2 >= total ? out : null;
  }
  function version(title) {
    const tags = [/\blive\b|现场|現場|演唱会/i,/\b(?:remix|mix)\b|混音/i,/\b(?:acoustic|unplugged)\b|不插电/i,
      /\b(?:instrumental|karaoke)\b|伴奏|纯音乐/i,/\b(?:extended|long version)\b|加长版/i,/\b(?:cover|demo)\b|翻唱/i,
      /\b(?:sped up|slowed|radio edit)\b/i];
    return tags.map(re => re.test(title) ? '1' : '0').join('');
  }
  function titleKey(s) {
    return fold(s.replace(/\s*(?:[-–—]\s*|[（(\[])(?:(?:\d{4}\s+)?remaster(?:ed)?\b|feat\.?\s+|ft\.?\s+).*$/i,''));
  }
  function pick(track, rows, strict) {
    const artist = fold(track.artist), title = titleKey(track.title);
    if (!title || !artist || !(track.duration > 0)) return null;
    let best = null, score = Infinity;
    for (const r of rows) {
      if (!r.id || !r.title || !(r.duration > 0) || r.instrumental || version(r.title) !== version(track.title)) continue;
      const delta = Math.abs(r.duration - track.duration);
      if (delta > (strict ? 2000 : 5000) || titleKey(r.title) !== title) continue;
      if (!r.artists.some(n => fold(n) === artist || n.split(/\s*(?:,|、|，|;|\s&\s|\sfeat\.?\s)\s*/i).some(a => fold(a) === artist))) continue;
      const rank = delta + (fold(r.title) === fold(track.title) ? 0 : 500) + (r.synced === false ? 6000 : 0);
      if (rank < score) { best = r; score = rank; }
    }
    return best;
  }

  // All requests start with fresh headers. No Spotify headers, cookies or account data.
  const q = encodeURIComponent;
  const searchTerm = t => q(`${t.title} ${t.artist}`);
  function network(opt, transport, log) {
    const deadline = Date.now() + 7500;
    let before = deadline;
    function send(url, ref, body, max = 2100) {
      const timeout = Math.min(max, before - Date.now());
      if (timeout < 120) return Promise.reject(Error('budget'));
      const headers = {'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15'};
      if (ref) headers.Referer = ref;
      if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      return new Promise((resolve,reject) => {
        const req = {url,headers,timeout,'auto-redirect':false,'auto-cookie':false,insecure:false};
        if (body) req.body = body;
        const timer = setTimeout(() => reject(Error('timeout')),timeout + 40);
        try {
          transport[body ? 'post' : 'get'](req,(error,resp,data) => {
            clearTimeout(timer);
            if (error || Number(resp?.status) !== 200 || !data || data.length > 512 * 1024) {
              const failure = Error('network');
              failure.status = Number(resp?.status) || 0;
              reject(failure); return;
            }
            try { resolve(text(data)); } catch { reject(Error('encoding')); }
          });
        } catch { clearTimeout(timer); reject(Error('network')); }
      });
    }
    const get = async (url,ref) => JSON.parse(await send(url,ref));
    async function metadata(id) {
      const record = (title,artist,duration) => typeof title === 'string' && typeof artist === 'string' &&
        title.trim() && artist.trim() && title.length <= 300 && artist.length <= 200 && duration > 0 && duration <= 21600000
        ? {title,artist,duration} : null;
      try {
        const html = await send('https://open.spotify.com/embed/track/' + id, null, null, 1700);
        const data = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
        const e = data && JSON.parse(data[1])?.props?.pageProps?.state?.data?.entity;
        if (e && (e.id || e.uri?.split(':').pop()) !== id) return null;
        const match = e && record(e.name || e.title,e.artists?.[0]?.name,Number(e.duration));
        if (match) return match;
      } catch { /* The embed page may time out or change format. */ }
      // Public track page uses rounded seconds. Confirm the canonical ID before searching.
      const url = 'https://open.spotify.com/track/' + id;
      const page = await send(url,null,null,1450);
      const tags = page.match(/<meta\b[^>]{1,2048}>/gi) || [];
      const value = key => {
        const tag = tags.find(t => t.includes(`property="${key}"`) || t.includes(`name="${key}"`));
        return entities(tag?.match(/\bcontent="([^"]*)"/i)?.[1]);
      };
      if (value('og:url').split('?')[0] !== url) return null;
      return record(value('og:title'),value('music:musician_description'),1000*Number(value('music:duration')));
    }
    async function netease(t) {
      const ref = 'https://music.163.com/';
      const res = await get(ref + 'api/cloudsearch/pc?type=1&limit=10&s=' + searchTerm(t),ref);
      if (res.code !== 200 || !Array.isArray(res.result?.songs)) return null;
      const found = pick(t,res.result.songs.map(s => ({id:s.id,title:s.name,
        artists:(s.ar || s.artists || []).map(a => a.name),duration:s.dt ?? s.duration})),opt.Strict);
      if (!found || !/^\d+$/.test(found.id)) return null;
      const v = await get(ref + 'api/song/lyric?lv=1&tv=-1&id=' + found.id,ref);
      if (v.code !== 200 || v.pureMusic || v.nolyric) return null;
      return withTranslation(v.lrc?.lyric, v.tlyric?.lyric, '网易云', found.id, t.duration);
    }
    function lrMatch(t,x) {
      return {id:x.id,title:x.trackName,artists:[x.artistName || ''],duration:Math.round(1000 * x.duration),
        instrumental:x.instrumental, synced:x.hasSyncedLyrics ?? !!x.syncedLyrics};
    }
    async function lrclib(t) {
      const base = 'https://lrclib.net/api/';
      const query = 'search?track_name=' + q(t.title) + '&artist_name=' + q(t.artist);
      let list;
      try { list = await get(base+'v2/'+query); } catch { list = await get(base+query); }
      if (!Array.isArray(list)) return null;
      const hit = pick(t,list.slice(0,40).map(s => lrMatch(t,s)),opt.Strict);
      if (!hit || !/^\d+$/.test(hit.id)) return null;
      let row = list.find(x => x.id === hit.id);
      if (!row.syncedLyrics && !row.plainLyrics) row = await get(base+'get/'+hit.id);
      if (row.id !== hit.id || !pick(t,[lrMatch(t,row)],opt.Strict)) return null;
      return withTranslation(row.syncedLyrics || row.plainLyrics, null, 'LRCLIB', hit.id,t.duration);
    }
    function entities(s) {
      const named = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
      return (s || '').replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/gi,(m,k) =>
        k[0] === '#' ? String.fromCodePoint(Number(k.slice(1).replace(/^x/i,'0x'))) : named[k.toLowerCase()]);
    }
    async function qq(t) {
      const base = 'https://c.y.qq.com/';
      const v = await get(base+'soso/fcgi-bin/client_search_cp?format=json&n=12&p=1&w='+searchTerm(t),'https://y.qq.com/');
      if (v.code !== 0 || !Array.isArray(v.data?.song?.list)) return null;
      const hit = pick(t,v.data.song.list.map(s => ({id:s.songmid || s.mid,title:entities(s.songname || s.name),
        artists:(s.singer || []).map(a => entities(a.name)),duration:1000*s.interval})),opt.Strict);
      if (!hit || !/^[a-zA-Z0-9]{8,24}$/.test(hit.id)) return null;
      const row = await get(base+'lyric/fcgi-bin/fcg_query_lyric_new.fcg?format=json&nobase64=1&songmid='+hit.id,'https://lyric.music.qq.com/');
      if (row.code !== 0) return null;
      return withTranslation(entities(row.lyric), entities(row.trans),'QQ音乐',hit.id,t.duration);
    }
    async function external(id, doc, onlyTranslations) {
      const providers = {'网易云':netease, LRCLIB:lrclib, 'QQ音乐':qq};
      const names = opt.Source === '自动' ? Object.keys(providers) : [opt.Source];
      if (!transport || opt.Source === '仅Spotify' || (onlyTranslations && (opt.Target !== 'zh-Hans' || opt.Source === 'LRCLIB'))) return null;
      const start = Date.now();
      before = Math.min(deadline,start + (onlyTranslations ? 2850 : 6000));
      let pending;
      try {
        const t = await metadata(id);
        if (!t) return null;
        for (const name of names) {
          if (onlyTranslations && name === 'LRCLIB') continue;
          try {
            const result = await providers[name](t);
            if (!result) { log('miss',name); continue; }
            const matches = doc.lines.length ? aligned(doc,result) : [];
            if (matches === null) { log('mismatch',name); continue; }
            if (onlyTranslations && !matches.some(hasWords)) continue;
            const choice = {result, matches};
            if (result.sync || onlyTranslations) return choice;
            pending ||= choice;
          } catch { log('unavailable',name); }
        }
      } catch { log('metadata-unavailable'); }
      finally { before = deadline; }
      return pending || null;
    }
    async function translate(strings) {
      if (!transport) return new Map();
      const target = ({'zh-Hans':'zh-CN','zh-Hant':'zh-TW'})[opt.Target] || opt.Target;
      const url = 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl='+target;
      const map = new Map();
      const distinct = [...new Set(strings.filter(hasWords))];
      const batchSize = distinct.length > 80 ? 64 : 40;
      const groups = [];
      let group = [], size = 0;
      for (const s of distinct) {
        const p = 'q=' + q(s);
        if (p.length > 8000) continue;
        if (group.length >= batchSize || size + p.length > 10000) { groups.push(group); group = []; size = 0; }
        group.push([s,p]); size += p.length + 1;
      }
      if (group.length) groups.push(group);
      // Exhaust the bounded queue instead of dropping a long song or stopping on one bad batch.
      const firstPass = groups.length;
      let next = 0, stop = false;
      async function worker() {
        while (!stop && next < groups.length && next < 8 && before - Date.now() >= 120) {
          const index = next++, batch = groups[index];
          try {
            const v = JSON.parse(await send(url,null,batch.map(x => x[1]).join('&'),3600));
            if (!Array.isArray(v) || v.length !== batch.length) { log('translation-shape'); continue; }
            v.forEach((item,i) => {
              const translated = Array.isArray(item) ? item[0] : item;
              if (typeof translated === 'string' && translated.length <= 2048 && hasWords(translated)) {
                map.set(batch[i][0],translated.trim());
              }
            });
          } catch (e) {
            const status = e.status || 0;
            log('translation-unavailable',status);
            if (status >= 400 && status < 500) { stop = true; return; }
            if (index < firstPass && groups.length < 8 && before - Date.now() > 500 &&
                (status >= 500 || (!status && ['network','timeout'].includes(e.message)))) groups.push(batch);
          }
        }
      }
      await Promise.all([worker(),worker()]);
      return map;
    }
    return {external,translate,metadata,netease,lrclib,qq};
  }

  function hash(s) {
    let h = 2166136261;
    for (let i=0; i<s.length; i++) h = Math.imul(h ^ s.charCodeAt(i),16777619);
    return h >>> 0;
  }
  // Direct-mapped slots keep reads constant-size and put a hard cap on storage.
  function cacheFor(store, id, doc, opt) {
    const slot = 'SpotifyLyricsPlus.v1.' + (hash(id) % 48);
    const stamp = hash(JSON.stringify([doc.language,doc.sync,doc.lines.map(l => [l.ms,l.words]),doc.alternatives]));
    const key = JSON.stringify([id,stamp,opt.Display,opt.Target,opt.Source,opt.PreferSpotify,opt.FillMissing,opt.Google,opt.SkipChinese,opt.Strict]);
    return {
      read() {
        if (!opt.Cache || !store) return null;
        try {
          const hit = JSON.parse(store.read(slot) || 'null');
          if (hit?.key !== key || !(hit.until > Date.now()) || (hit.external && !validRows(hit.external.lines))) return null;
          const lines = hit.external?.lines || doc.lines;
          if (hit.trans.length !== lines.length || !hit.trans.every(s => typeof s === 'string')) return null;
          return hit;
        } catch { return null; }
      },
      save(external,trans,partial) {
        if (!opt.Cache || !store) return;
        try {
          const until = Date.now() + (partial ? 120000 : 7 * 86400000);
          const retryAfter = partial ? Date.now()+15000 : 0;
          const s = JSON.stringify({key,until,retryAfter,external:external && {...external,translated:undefined},trans});
          if (bytes(s).length <= 24576) store.write(s,slot);
        } catch { /* A failed cache write must not drop an otherwise valid response. */ }
      }
    };
  }
  function officialTranslation(doc,target) {
    const a = doc.alternatives.find(a => isTarget(a,target) && Array.isArray(a.lines) &&
      a.lines.length === doc.lines.length && a.lines.every(s => typeof s === 'string') && a.lines.some(hasWords));
    return a?.lines || [];
  }
  function needsTranslation(doc,opt) {
    if (opt.Display === '原文') return false;
    const lang = langId(doc.language || detectLanguage(doc.lines));
    if (lang.startsWith('zh') && opt.SkipChinese) return false;
    return lang !== opt.Target;
  }
  function shouldFill(word, target, language) {
    if (!hasWords(word) || hasPair(word) || /^[\[【(（]?(?:instrumental|music|interlude|间奏|纯音乐)[】\])）]?$/i.test(word.trim())) return false;
    if (target.startsWith('zh') && !/^(ja|zh|ko|z1)/i.test(language) &&
        /\p{Script=Han}/u.test(word) && !/[a-zA-Z\u3040-\u30ff\uac00-\ud7af]/.test(word)) return false;
    return true;
  }
  async function resolve(doc, id, opt, api, store, log) {
    const missing = doc.lines.length === 0;
    const original = officialTranslation(doc,opt.Target);
    if (missing && (!opt.FillMissing || opt.Source === '仅Spotify')) return null;
    if (!missing && opt.PreferSpotify && !needsTranslation(doc,opt)) return null;
    const cache = cacheFor(store,id,doc,opt);
    const cached = cache.read();
    if (cached && (!cached.retryAfter || Date.now() < cached.retryAfter)) { log('cache-hit'); return cached; }
    const replace = missing || !opt.PreferSpotify;
    let external = cached?.external || null;
    let trans = cached?.trans || doc.lines.map((_,i) => original[i]?.trim() || '');
    if (!cached && (replace || doc.lines.some((l,i) => !trans[i] && shouldFill(l.words,opt.Target,doc.language)))) {
      const choice = await api.external(id,doc,!replace);
      if (choice) {
        const {result,matches} = choice;
        if (replace && (missing || !doc.sync || result.sync)) {
          external = result;
          trans = opt.Target === 'zh-Hans' ? [...result.translated] : result.lines.map(() => '');
        } else if (opt.Target === 'zh-Hans') {
          trans = trans.map((s,i) => s || matches[i] || '');
        }
        log('source',result.provider);
      }
    }
    if (missing && !external) return null;
    const source = external || doc;
    const translate = needsTranslation(source,opt);
    if (!translate) trans = source.lines.map(() => '');
    let partial = false;
    if (translate && opt.Google) {
      const pending = source.lines.map((l,i) => !trans[i] && shouldFill(l.words,opt.Target,source.language) ? l.words.trim() : '');
      if (pending.some(Boolean)) {
        const map = await api.translate(pending);
        log('google',map.size);
        for (let i=0; i<pending.length; i++) if (pending[i]) {
          trans[i] = map.get(pending[i]) || '';
          if (!trans[i]) partial = true;
        }
      }
    }
    if (!external && !trans.some(hasWords)) return null;
    cache.save(external,trans,partial);
    return {external,trans};
  }
  function render(doc, selection, opt, json) {
    const {external,trans} = selection;
    const lines = external?.lines || doc.lines;
    const words = lines.map((l,i) => {
      const t = trans[i]?.trim();
      if (!hasWords(l.words) || hasPair(l.words) || !hasWords(t) || fold(l.words) === fold(t) || l.words.split(/\r?\n/).includes(t)) return l.words;
      if (opt.Display === '仅译文') return t;
      if (opt.Display === '双语') return l.words + '\n' + t;
      return l.words;
    });
    const alt = opt.Display === '原生翻译' && trans.some(hasWords) ? {language:opt.Target,lines:trans} : null;
    if (alt && !external) {
      const langs = json ? doc.json.lyrics.availableTranslations : of(doc.lyric,19).map(f => text(f.value));
      const same = doc.alternatives.some(a => a?.language === opt.Target && Array.isArray(a.lines) &&
        a.lines.length === trans.length && a.lines.every((s,i) => s === trans[i]));
      if (same && (!Array.isArray(langs) || langs.includes(opt.Target))) return null;
    }
    if (!external && !alt && !words.some((w,i) => w !== doc.lines[i].words)) return null;
    return (json ? jsonBody : protoBody)(doc,words,alt,external);
  }
  const header = (headers,name) => Object.entries(headers || {}).find(([k]) => k.toLowerCase() === name)?.[1] || '';
  async function handle(request,response,arg,transport,store,logger=()=>{}) {
    const t0 = Date.now();
    let log = () => {};
    try {
      const id = request?.url?.match(TRACK)?.[1];
      const status = Number(response?.status ?? response?.statusCode);
      if (!id || (request.method && request.method !== 'GET') || ![200,404].includes(status)) return {};
      const opt = options(arg);
      if (opt.Debug) log = (...args) => logger('[SpotifyLyricsPlus] '+args.join(' ')+' '+(Date.now()-t0)+'ms');
      const type = String(header(response.headers,'content-type')).toLowerCase();
      const accept = String(header(request.headers,'accept')).toLowerCase();
      const json = /[?&]format=json(?:&|$)/i.test(request.url) ||
        (status === 200 ? /json/.test(type) : /json/.test(accept) && !/proto/.test(accept));
      const data = bytes(response.body ?? '');
      if (data.length > MAX_BODY || /text\/html/.test(type)) return {};
      let doc;
      if (status === 404) {
        doc = {lines:[],alternatives:[],language:'',sync:0};
      } else {
        if (!data.length || (data[0] === 31 && data[1] === 139)) return {};
        doc = json ? parseJson(data) : parseProto(data);
        if (!validRows(doc.lines) || (doc.lines.length && !doc.lines.some(l => hasWords(l.words)))) return {};
        if (doc.lines.length && doc.lines.every(l => !hasWords(l.words) || hasPair(l.words))) return {};
      }
      const selected = await resolve(doc,id,opt,network(opt,transport,log),store,log);
      if (!selected) { log('pass'); return {}; }
      const body = render(doc,selected,opt,json);
      if (!body || body.length > MAX_BODY) return {};
      const headers = {};
      for (const [k,v] of Object.entries(response.headers || {})) {
        if (!/^(content-(?:length|encoding|type|md5)|transfer-encoding|etag|digest|last-modified|cache-control|expires)$/i.test(k)) headers[k] = v;
      }
      headers['Content-Type'] = json ? 'application/json; charset=utf-8' : (/proto/.test(type) && status === 200 ? type : 'application/vnd.google.protobuf');
      headers['Cache-Control'] = 'private, no-store';
      log('ok',json ? 'json' : 'protobuf',selected.external?.provider || 'Spotify',selected.trans.filter(hasWords).length,body.length);
      return {status:200,headers,body};
    } catch { log('invalid-or-unsupported'); return {}; }
  }
  return {handle,options,network,parseProto,parseJson,protoBody,jsonBody,scan,field,join,lrc,aligned,pick,withTranslation,detectLanguage,cacheFor};
})();

if (typeof $done === 'function' && typeof $request !== 'undefined' && typeof $response !== 'undefined') {
  let settled = false;
  function finish(result) {
    if (settled) return;
    settled = true;
    clearTimeout(watchdog);
    $done(result);
  }
  const watchdog = setTimeout(() => finish({}), 8700);
  LyricsPlus.handle($request,$response,typeof $argument === 'undefined' ? null : $argument,
    typeof $httpClient === 'undefined' ? null : $httpClient,
    typeof $persistentStore === 'undefined' ? null : $persistentStore,
    msg => console.log(msg)).then(finish,() => finish({}));
} else if (typeof module === 'object' && module.exports) {
  module.exports = LyricsPlus;
}
