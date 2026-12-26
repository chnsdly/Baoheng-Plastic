// node scripts/test_catalog_selection.cjs <Hugo production output>. Local files only. No POSTs.
const fs=require("fs"),path=require("path"), assert=require("assert/strict"), { chromium }=require("playwright");
const base=path.resolve(process.argv[2]||'public'), host="https://www.baohengplastic.com";
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL,args:["--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND"]});
 try {
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:360,height:844}, reducedMotion:'reduce'}), p=await c.newPage(), errs=[];
 p.setDefaultTimeout(15000);
 p.on('pageerror',e=>errs.push(e.message));
 await c.route("**/*",async route=>{
  const req=route.request(), url=new URL(req.url());
  if (url.origin!==host||req.method()!=='GET'||url.pathname.startsWith('/api/')) return route.abort();
  const file=path.join(base,decodeURIComponent(url.pathname),url.pathname.endsWith('/')?'index.html':'');
  if(!file.startsWith(base+path.sep)||!fs.existsSync(file))return route.abort();
  return route.fulfill({path:file});
 });
 for(const lang of ['','/zh','/fr','/es','/ru','/ko']){
  const visit=async route=>p.goto(host+lang+'/products/'+route+'/');
  await visit('crates-boxes-totes');
  assert.equal(await p.locator('tr[data-model-code][data-preview-src]').count(),35);
  for(const url of await p.locator('tr[data-preview-src]').evaluateAll(rows=>rows.map(row=>row.dataset.previewSrc))) {
   assert.ok(fs.existsSync(path.join(base,decodeURIComponent(new URL(url,host).pathname))),url);
  }
  const q=p.locator('[name=catalogQuery]'), card=p.locator('#cards [data-key="drying-trays"]'), tag=card.locator('.tag'), img=card.locator('img');
  const before=await card.evaluate(el=>[el.href,el.innerText,el.querySelector('img').src,el.querySelector('img').srcset]);
  await q.fill('900-BDT');
  assert.match(await tag.innerText(),/900-BDT.*900 × 600 × 90 mm/);
  assert.match(await img.getAttribute('src'),/drying-trays-900/);
  assert.equal(await img.getAttribute('srcset'),null);
  assert.match(await card.getAttribute('href'),/model=900-BDT/);
  await q.fill('BDT');assert.match(await tag.innerText(),/10/);
  await q.fill('');
  assert.deepEqual(await card.evaluate(el=>[el.href,el.innerText,el.querySelector('img').src,el.querySelector('img').srcset]),before);
  const help=p.locator('.catalog-empty [data-help]'), notes=p.locator('#inquiry [name=message]'), close=p.locator('#inquiry [data-close]');
  await q.fill('900-BDT-XL');await help.click(); assert.match(await notes.inputValue(), /900-BDT-XL/);
  await notes.fill('custom note');await close.click();
  await q.fill('XYZ-42');await help.click();assert.match(await notes.inputValue(),/XYZ-42/);await close.click();
  await q.fill('900-BDT-XL');await help.click();assert.equal(await notes.inputValue(),'custom note');await close.click();
  await visit('pallets');
  if (!await p.locator('[name=footprint]').isVisible()) await p.locator('[data-refine]').click();
  await p.locator('[name=footprint]').selectOption({label:'1200 × 1000'});
  await p.locator('[name=q]').fill('200000 kg dynamic');await help.click();assert.match(await notes.inputValue(),/200000 kg dynamic.*1200 × 1000/);
  console.log(lang||'/en','OK');
 }
 assert.deepEqual(errs,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
