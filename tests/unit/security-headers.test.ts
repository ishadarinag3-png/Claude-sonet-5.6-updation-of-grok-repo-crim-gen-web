import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../../next.config';
test('global headers protect content type and referrer without broadening CORS',async()=>{
 const rules=await config.headers!();
 const global=rules.find(r=>r.source==='/:path*');
 assert.ok(global);
 const map=new Map(global.headers.map(h=>[h.key,h.value]));
 assert.equal(map.get('X-Content-Type-Options'),'nosniff');
 assert.equal(map.get('Referrer-Policy'),'strict-origin-when-cross-origin');
 assert.ok(map.get('Permissions-Policy')?.includes('camera=()'));
 assert.equal(map.has('Access-Control-Allow-Origin'),false);
});
test('sensitive administration and API routes deny cross-site framing', async()=>{
 const rules=await config.headers!();
 for (const route of ['/admin/:path*','/api/:path*']) {
  assert.equal(rules.find(r=>r.source===route)?.headers.find(h=>h.key==='X-Frame-Options')?.value,'DENY');
 }
});
