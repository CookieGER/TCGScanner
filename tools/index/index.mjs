import http from 'http';import fs from 'fs';import path from 'path';import {createRequire} from 'module';
const {chromium}=createRequire(import.meta.url)('playwright');
const T={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.html':'text/html','.webp':'image/webp'};
fs.mkdirSync('/tmp/emb',{recursive:true});
http.createServer((q,s)=>{const u=q.url;if(u.startsWith('/put/')){const a=[];q.on('data',d=>a.push(d)).on('end',()=>{fs.writeFileSync('/tmp/emb/'+(+u.slice(5)),Buffer.concat(a));s.end()});return}
 const f=u.startsWith('/app/')?new URL('../../docs/',import.meta.url).pathname+u.slice(5):u.startsWith('/models/')?'/tmp/models/'+u.slice(8):u.startsWith('/img/')?'/tmp/img/'+u.slice(5):new URL('embed.html',import.meta.url).pathname;
 fs.readFile(f,(e,b)=>{s.writeHead(e?404:200,{'content-type':T[path.extname(f)]||'application/octet-stream'});s.end(b)})}).listen(8123);
const n=JSON.parse(fs.readFileSync('/tmp/data/manifest.json')).length;
const b=await chromium.launch();const t0=Date.now();
await Promise.all([0,1,2,3].map(async k=>{const p=await b.newPage();p.on('console',m=>{if(!/INFO|XNNPACK|W0|I0/.test(m.text()))console.log(m.text().slice(0,200))});await p.goto('http://localhost:8123/?art='+(process.env.ART||'.06,.1,.88,.42'));await p.waitForFunction('window.ready',null,{timeout:60000});
 for(;;){const todo=[];for(let i=k;i<n;i+=4)if(!fs.existsSync('/tmp/emb/'+i)&&fs.existsSync(`/tmp/img/${i}.webp`)){todo.push(i);if(todo.length>=100)break}
  if(!todo.length){if(fs.readFileSync('/tmp/dl.log','utf8').includes('ok'))break;await new Promise(r=>setTimeout(r,3000));continue}
  const d=await p.evaluate(x=>window.run(x),todo);if(k==0)console.log(d,fs.readdirSync('/tmp/emb').length,(Date.now()-t0)/1000|0)
  if(todo.every(i=>!fs.existsSync('/tmp/emb/'+i)))break}}));
console.log('done');process.exit(0)
