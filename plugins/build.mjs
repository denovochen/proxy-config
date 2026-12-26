// @author denovochen
// Build the standalone Mac script, then generate URL-installable variants of both local manifests.
import {readFileSync, writeFileSync} from 'node:fs';
import './surge/SpotifyLyricsPlus/build.mjs';

const raw = 'https://raw.githubusercontent.com/denovochen/proxy-config/main/plugins/';
const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
for (const [platform,ext,reference] of [
  ['loon','lpx','script("SpotifyLyricsPlus.js"'],
  ['surge','sgmodule','script-path=SpotifyLyricsPlus.js']
]) {
  const dir = `${platform}/SpotifyLyricsPlus`;
  const entry = `${dir}.${ext}`;
  const local = read(`${dir}/SpotifyLyricsPlus.${ext}`);
  const script = `${dir}/SpotifyLyricsPlus.js`;
  if (!read(script).trim() || local.split(reference).length !== 2) throw Error(`Check script reference in ${entry}`);
  const remote = local.replace(reference,reference.replace('SpotifyLyricsPlus.js',raw+script));
  if (process.argv.includes('--check')) {
    if (read(entry) !== remote) throw Error(`Run node plugins/build.mjs to refresh ${entry}`);
  } else {
    writeFileSync(new URL(entry,import.meta.url),remote);
  }
}
