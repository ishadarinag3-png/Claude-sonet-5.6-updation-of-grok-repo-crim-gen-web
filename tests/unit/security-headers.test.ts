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
test('enforced CSP covers clickjacking/base/object/form without breaking Firebase',async()=>{
 const rules=await config.headers!();
 const global=rules.find(r=>r.source==='/:path*'); assert.ok(global);
 const map=new Map(global.headers.map(h=>[h.key,h.value]));
 const csp=map.get('Content-Security-Policy'); assert.ok(csp,'enforced CSP present');
 for(const d of ["frame-ancestors 'none'","base-uri 'self'","object-src 'none'","form-action 'self'","manifest-src 'self'"]) assert.ok(csp.includes(d),d);
 assert.equal(map.get('X-Frame-Options'),'DENY');
 assert.equal(map.get('X-DNS-Prefetch-Control'),'off');
 const pp=map.get('Permissions-Policy')||'';
 for(const d of ['accelerometer=()','gyroscope=()','magnetometer=()','autoplay=()','fullscreen=(self)']) assert.ok(pp.includes(d),d);
});
test('report-only CSP gathers full policy violations before enforcement',async()=>{
 const rules=await config.headers!();
 const map=new Map(rules.find(r=>r.source==='/:path*')!.headers.map(h=>[h.key,h.value]));
 const ro=map.get('Content-Security-Policy-Report-Only')||'';
 for(const d of ["default-src 'self'","script-src 'self'","connect-src 'self'","img-src 'self'","font-src 'self'","frame-src","worker-src 'self'"]) assert.ok(ro.includes(d),d);
});
test('HSTS only when HTTPS production explicitly enabled',async()=>{
 const prev=process.env.CLPA_HTTPS_PRODUCTION;
 try{
  delete process.env.CLPA_HTTPS_PRODUCTION;
  let map=new Map((await config.headers!()).find(r=>r.source==='/:path*')!.headers.map(h=>[h.key,h.value]));
  assert.equal(map.has('Strict-Transport-Security'),false);
  process.env.CLPA_HTTPS_PRODUCTION='true';
  map=new Map((await config.headers!()).find(r=>r.source==='/:path*')!.headers.map(h=>[h.key,h.value]));
  assert.match(map.get('Strict-Transport-Security')||'',/max-age=\d+/);
  assert.ok((map.get('Content-Security-Policy')||'').includes('upgrade-insecure-requests'));
 } finally { if(prev===undefined) delete process.env.CLPA_HTTPS_PRODUCTION; else process.env.CLPA_HTTPS_PRODUCTION=prev; }
});
