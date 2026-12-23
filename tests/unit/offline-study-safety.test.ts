import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const root = 'https://academy.invalid';
test('offline worker only responds to its exact public static allowlist, never API, query or cross-origin traffic', () => {
  const code = readFileSync('public/offline-study/sw.js','utf8');
  const handlers = new Map<string, Function>();
  vm.runInNewContext(code, {
    self:{location:{origin:root}, addEventListener:(name:string, cb:Function)=>handlers.set(name,cb)},
    URL, Request, Response, caches:{open:async()=>({match:async()=>new Response('cached')})}, fetch: async()=>new Response('network')
  });
  const handle=handlers.get('fetch')!;
  for (const [url,method,expected] of [
    [root+'/offline-study/index.html','GET',true],
    [root+'/offline-study/style.css','GET',true],
    [root+'/offline-study/index.html?token=secret','GET',false],
    [root+'/api/ai/tutor','POST',false],
    [root+'/judgments/private','GET',false],
    ['https://untrusted.invalid/offline-study/index.html','GET',false],
    [root+'/offline-study/index.html','POST',false],
  ] as const) {
    let intercepted=false;
    handle({request:{url,method},respondWith:()=>{intercepted=true}});
    assert.equal(intercepted,expected,url+' '+method);
  }
});
test('offline installation is explicit and page identifies training-only limited scope', () => {
  const html=readFileSync('public/offline-study/index.html','utf8');
  const js=readFileSync('public/offline-study/app.js','utf8');
  assert.match(html,/fictional/i);
  assert.match(html,/does not cache/i);
  assert.match(js,/addEventListener\('click'/);
  assert.match(js,/scope:\s*'\/offline-study\/'/);
  assert.match(js,/unregister\(/);
});
