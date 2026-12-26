// expiry.cjs: with 60 s Convex tokens, (1) keep a dashboard tab open 150 s and check it stays signed in and refreshes its token;
// (2) load a dashboard page whose streamed token has already expired.
const {chromium}=require(process.env.PWC);const base=process.env.BASE;
(async()=>{const b=await chromium.launch({args:["--ignore-certificate-errors","--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets"]});
 const ctx=await b.newContext({ignoreHTTPSErrors:true,storageState:"state.json"});const errs=[];
 const p=await ctx.newPage();p.on("console",m=>{if(m.type()==="error")errs.push(m.text().slice(0,160))});
 const tok=[];const t0=Date.now();p.on("request",r=>{if(/\/api\/auth\//.test(r.url()))tok.push(`${((Date.now()-t0)/1000).toFixed(0)}s ${r.url().replace(base,"").replace("/api/auth/","")}`)});
 const res=await p.goto(base+"/dashboard/events");const html=await res.text();const old=(html.match(/"(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)"/)||[])[1];
 await p.waitForSelector("h1");console.log("streamed",!!old);
 await p.waitForTimeout(150000);
 await p.locator('a[href="/dashboard/settings"]').first().click();
 await p.waitForURL(/\/dashboard\/settings/,{timeout:30000}).catch(()=>{});await p.waitForTimeout(3000);
 console.log("after 150 s, client-side nav to settings: url",p.url(),"h1",await p.locator("h1").first().textContent().catch(()=>null));
 console.log("auth requests:",tok.join(" | "));
 const q=await ctx.newPage();const reqs=[];q.on("request",r=>{if(/\/api\/auth\//.test(r.url()))reqs.push(r.url().replace(base,"").replace("/api/auth/",""))});q.on("console",m=>{if(m.type()==="error")errs.push("Q:"+m.text().slice(0,160))});
 await q.route(base+"/dashboard/events",async route=>{const r=await route.fetch();let body=await r.text();const n=(body.match(/"(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)"/)||[])[1];if(n&&old)body=body.replace(n,old);console.log("replaced fresh token with expired one:",!!(n&&old)&&n!==old);await route.fulfill({response:r,body});});
 const t1=Date.now();await q.goto(base+"/dashboard/events");await q.waitForSelector("h1",{timeout:30000}).then(()=>console.log("expired-token page shows content after",Date.now()-t1,"ms at",q.url())).catch(()=>console.log("expired-token page: no content at",q.url()));
 await q.waitForTimeout(3000);console.log("expired-token page auth requests:",reqs.join(","));
 console.log("console errors:",errs.length?errs:"none");await b.close();})().catch(e=>{console.error(e);process.exit(1)});
