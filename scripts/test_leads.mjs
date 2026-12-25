// Node 24+. All storage is in-memory, fetch is replaced before any submission.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { onRequestPost } from '../functions/api/lead.ts';
import { recover } from './retry_lead.mjs';
const file = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const sql = file('lead_delivery.sql');
const base = 'https://shop.invalid';
const db = new DatabaseSync(':memory:');
const all = (s, params = []) => db.prepare(s).all(...params);
const query = async (s, params) => all(s, params);
const DB = {
  prepare(s) {
    const stmt = db.prepare(s);
    return { bind(...v) { return {
      async run() { return { meta: stmt.run(...v) }; },
      async first() { return stmt.get(...v) || null; }
    }; } };
  }
};
const env = { DB, TURNSTILE_SECRET: 'test', N8N_WEBHOOK_URL: base + '/hook' };
const tasks = [], calls = [], logs = [];
let responseCode=200;
console.error=(name, meta) => logs.push([name,meta]);
globalThis.fetch = async (url, options) => {
  if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    return Response.json({success: options.body.get('response') === 'test'});
  }
  assert.equal(url, env.N8N_WEBHOOK_URL);
  calls.push({id:options.headers['Idempotency-Key'],payload:JSON.parse(options.body)});
  if (responseCode === 'offline') throw Error('offline');
  if (responseCode === 'timeout') {
    return new Promise((resolve,reject) => options.signal.addEventListener('abort',()=>reject(Error('timeout'))));
  }
  return new Response('',{status:responseCode});
};
const lead = { name:'Test user', country:'Country', phone:'000', email:'test@example.invalid', product:'1210',
  message:'Hello', qty:'350', application:'warehouse', product_ref:'1210 ref', language:'en',
  page_url:'/contact/?private=value', content_asset:'/resources/insights/story/?q=1', 'cf-turnstile-response':'test' };
async function submit(extra={}, ajax=false) {
  const request = new Request(base+'/api/lead', { method:'POST', body: new URLSearchParams({...lead,...extra}),
    headers: { Accept: ajax?'application/json':'text/html' } });
  return onRequestPost({request,env,waitUntil:task=>tasks.push(task)});
}
async function flush(){ await Promise.all(tasks.splice(0)); }
db.exec('CREATE TABLE tickets (id, slug, created_at, expires_at); CREATE TABLE leads (created_at, name, email, phone, company, country, message, form_type, page_url, utm_source, utm_medium, utm_campaign, utm_term, utm_content, ip, user_agent, consent);');
assert.equal((await submit({'cf-turnstile-response':'fail'})).status,400);
assert.equal((await submit({message:'x'.repeat(5001)})).status,422);
assert.equal((await submit({website:'filled'})).status,200);
assert.equal(all('SELECT * FROM leads').length,0);
responseCode=500;
await Promise.all([submit(),submit()]);
await flush();
assert.equal(all('SELECT * FROM leads').length,1);
assert.equal(calls.length,1);
assert.equal(logs[0][1].detail,'HTTP_500');
assert.equal(calls[0].payload.pageUrl,base+'/contact/');
assert.match(calls[0].payload.message,/Quantity: 350/);
await submit({qty:'351'});
await flush();
assert.equal(calls.length,2);
// No permanent suppression of a later identical request on the original schema.
db.exec("UPDATE leads SET created_at='2020-01-01T00:00:00.000Z'");
await submit();
await flush();
assert.equal(calls.length,3);
// Legacy schema: same contact and page, without a product reference. Each distinct
// enquiry must survive, even if it only changes an intent or the application sector.
const legacyBase = { product_ref:'', message:'Please quote', product:'1210', intent:'quote', industry:'food' };
for (const variant of [{},{product:'1208'},{intent:'selection-support'},{industry:'logistics'},{language:'fr'}]) {
  const form = {...legacyBase,...variant};
  const n = calls.length;
  const replies = await Promise.all([submit(form,true),submit({...form,submission_id:crypto.randomUUID()},true)]);
  const results = await Promise.all(replies.map(reply=>reply.json()));
  await flush();
  assert.deepEqual(results.map(r=>r.created).sort(),[false,true]);
  assert.equal(calls.length,n+1);
  const stored = all('SELECT message FROM leads ORDER BY rowid DESC LIMIT 1')[0].message;
  const [notes, context] = stored.split('\nEnquiry context: ');
  assert.equal(notes, calls.at(-1).payload.message);
  const metadata = JSON.parse(context);
  for (const key of ['product','intent','industry']) assert.equal(metadata[key],form[key]);
  assert.equal(metadata.language,form.language || lead.language);
}
assert.equal(all("SELECT * FROM leads WHERE message LIKE 'Please quote%'").length,5);
const longNote='x'.repeat(5000);
assert.equal((await submit({...legacyBase, qty:'',application:'',message:longNote})).status,303);
await flush();
assert(all('SELECT message FROM leads ORDER BY rowid DESC LIMIT 1')[0].message.startsWith(longNote+'\nEnquiry context: '));
assert.equal(calls.at(-1).payload.message,longNote);
for (const key of ['intent','industry','product','language','referrer_url','landing_page_url','content_asset']) {
  db.exec('ALTER TABLE leads ADD COLUMN '+key+' TEXT');
}
env.LEAD_DELIVERY_TRACKING='1';
responseCode=200;
for(const lang of ['en','zh','es','fr','ko','ru']){
  const locale= lang==='en'?'':'/'+lang;
  const asset=locale+'/resources/buying-guides/story/';
  const response=await submit({language:lang,content_asset:asset+'?q=1'});
  await flush();
  assert.equal(response.status,303);
  assert.equal(response.headers.get('Location'),base+locale+'/thanks/');
  assert.equal(calls.at(-1).payload.contentAsset,asset);
  assert.equal(all('SELECT content_asset FROM leads WHERE language = ?',[lang])[0].content_asset,asset);
}
assert(logs.some(([code])=>code==='lead_tracking_schema_missing'));
delete env.LEAD_DELIVERY_TRACKING;
// The same person may still contact us about different models within 90 seconds.
const beforeModels = calls.length;
await submit({product:'1208'}); await submit({product:'1208'}); await submit({product:'1111'});
await flush();
assert.equal(calls.length,beforeModels+2);
await submit({message:'external',content_asset:'https://external.invalid/fr/resources/test/'});
await flush();
assert.equal(calls.at(-1).payload.contentAsset,'');
db.exec(sql);
env.LEAD_DELIVERY_TRACKING='1';
responseCode=500;
const submission_id=crypto.randomUUID();
const attempts=await Promise.all([submit({submission_id},true),submit({submission_id},true)]);
const receipts=await Promise.all(attempts.map(v=>v.json()));
assert.deepEqual(receipts.map(r=>r.created).sort(),[false,true]);
assert(receipts.every(r=>r.saved&&r.redirect===base+'/thanks/'));
await flush();
assert.equal(calls.filter(c=>c.id===submission_id).length,1);
assert.equal((await submit({submission_id,message:'different'},true)).status,409);
const state=id=>all('SELECT * FROM leads WHERE submission_id = ?',[id])[0];
assert.equal(state(submission_id).notify_status,'http_error');
const sentBefore = calls.at(-1);
let sends=0;
const post = async (payload,id) => {
  sends++;
  assert.deepEqual({id,payload},sentBefore);
  return {ok:true};
};
assert.equal((await recover(submission_id,false,query,post)).notify_attempts,1);
assert.equal(sends,0);
const retry=await Promise.allSettled([recover(submission_id,true,query,post),recover(submission_id,true,query,post)]);
assert.equal(retry.filter(r=>r.status==='fulfilled').length,1);
assert.equal(state(submission_id).notify_status,'accepted');
assert.equal(state(submission_id).notify_attempts,2);
assert.equal(sends,1);
await assert.rejects(()=>recover(submission_id,true,query,post));
for(const [code,expected] of [[200,'accepted'],[302,'http_error'],['offline','uncertain'],['timeout','uncertain'],['missing','not_configured']]){
  const id=crypto.randomUUID();
  if (code==='missing') delete env.N8N_WEBHOOK_URL;
  responseCode=code;
  const timer=globalThis.setTimeout;
  if(code==='timeout')globalThis.setTimeout=(cb,ms)=>timer(cb,ms===8000?5:ms);
  const receipt=await submit({submission_id:id,form_type:'download',download_slug:'demo'});
  assert.equal(receipt.status,303);
  assert.match(receipt.headers.get('Set-Cookie'),/dl_ticket=/);
  await flush();
  globalThis.setTimeout=timer;
  assert.equal(state(id).notify_status,expected);
  if(code==='timeout')assert.equal(state(id).notify_error,'timeout');
}
assert(!JSON.stringify(logs).includes(lead.email));
assert(!JSON.stringify(logs).includes(lead.name));
assert(!JSON.stringify(logs).includes(base+'/hook'));
// Never acknowledge a lead when D1 itself fails.
const savedDB = env.DB;
env.DB = { prepare(){ throw new Error("write unavailable"); } };
const beforeFailure=calls.length;
await assert.rejects(()=>submit({submission_id:crypto.randomUUID()},true),/write unavailable/);
assert.equal(calls.length,beforeFailure);
env.DB=savedDB;
console.log('PASS SQLite original, extended, tracking; six languages; parallel dedupe; receipt; timeout; manual recovery; download.');
function snippet(fileName){
  const html=file('../layouts/partials/'+fileName+'.html');
  return html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));
}
let raw='',storage={getItem:()=>raw,setItem:(_,s)=>{raw=s;}};
function visit(path,referrer='',dnt=false){
  const win={};
  runInNewContext(snippet('lead-attribution').replace(/\{\{ \$contentAsset .*?}}/,'""').replace(/\{\{ \.Language.*?}}/,'"en"'),
    {window:win,document:{referrer},location:new URL(base+path),URL,URLSearchParams,localStorage:storage,navigator:{doNotTrack:dnt?'1':'0'}});
  return win.baohengLeadAttribution;
}
visit('/?utm_source=facebook&utm_term=x');
visit('/?utm_source=google&utm_campaign=jan','https://external.invalid/?name=hidden');
const context=visit('/contact/',base+'/');
assert.equal(context.utm_source,'google');
assert.equal(context.utm_term,'');
assert.equal(context.utm_campaign,'jan');
assert.equal(context.first_touch.utm_source,'facebook');
assert.equal(context.referrer_url,'https://external.invalid');
assert.equal(visit('/?utm_source=current','',true).utm_source,'current');
assert.equal(visit('/contact/',base+'/fr/resources/insights/story/',true).content_asset,'/fr/resources/insights/story/');
const mem=new Map(),ss={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)};
const button={textContent:'send'},alert={focus(){}};
let listener, received, assigned;
const form={action:base+'/api/lead',dataset:{},querySelector:s=>s.startsWith('button')?button:alert,
  addEventListener:(name,handler)=>listener=handler};
const window={crypto,location:{assign:url=>assigned=url}};
const scope={window,document:{body:{hasAttribute:()=>false},querySelectorAll:s=>s==='form.lead-form'?[form]:[]},
  location:new URL(base+'/contact/'),URL,URLSearchParams,sessionStorage:ss};
scope.FormData=window.FormData=class extends URLSearchParams { constructor(){super(lead);} };
scope.fetch=window.fetch=async (_,opt)=>{received=opt.body.get('submission_id');return new Response('',{status:500});};
runInNewContext(snippet('lead-form'),scope);
await listener({preventDefault(){}});
assert.equal(mem.size,0);
assert.equal(button.disabled,false);
const key=received;
scope.fetch=window.fetch=async (_,opt)=>{received=opt.body.get('submission_id');return Response.json({saved:true,created:true,redirect:base+'/thanks/'});};
await listener({preventDefault(){}});
assert.equal(key,received);assert.equal(assigned,base+'/thanks/');
const success=()=>runInNewContext(snippet('lead-success-event'),{window,sessionStorage:ss,location:new URL(assigned)});
success();success();
assert.equal(window.dataLayer.length,1);
assert.equal(window.dataLayer[0].product,'1210');
assert(!JSON.stringify(window.dataLayer).includes(lead.email));
console.log('PASS attribution, form retry ID, no success on failure, one event on receipt.');
