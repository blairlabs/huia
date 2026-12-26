// measure-auth.cjs: BASES=before=https://..,after=https://.. URLS=/dashboard RUNS=n PROFILES=.. STORAGE=state.json SEL=h1
// Alternates variants on every run. Reports TTFB, hydrated, content (first SEL with text), FCP, LCP and the auth request timeline.
const {chromium}=require(process.env.PWC);
const profiles={fast:{net:null,cpu:1},slow4g_cpu4:{net:{latency:150,downloadThroughput:1.6e6/8,uploadThroughput:750e3/8},cpu:4},slow3g_cpu6:{net:{latency:400,downloadThroughput:400e3/8,uploadThroughput:400e3/8},cpu:6}};
const bases=Object.fromEntries(process.env.BASES.split(",").map(s=>s.split("=")));
const urls=process.env.URLS.split(",");const runs=+(process.env.RUNS||3);const sel=process.env.SEL||"h1";
(async()=>{const browser=await chromium.launch({headless:true,args:["--ignore-certificate-errors"]});
 const out={};
 for(const pname of (process.env.PROFILES||"slow4g_cpu4,slow3g_cpu6").split(",")){const prof=profiles[pname];
  for(const u of urls){for(let r=0;r<runs;r++){for(const [v,base] of Object.entries(bases)){
   const ctx=await browser.newContext({ignoreHTTPSErrors:true,...(process.env.STORAGE?{storageState:process.env.STORAGE}:{})});const page=await ctx.newPage();
   const cdp=await ctx.newCDPSession(page);await cdp.send("Network.enable");await cdp.send("Network.setCacheDisabled",{cacheDisabled:true});
   if(prof.net)await cdp.send("Network.emulateNetworkConditions",{offline:false,...prof.net});if(prof.cpu>1)await cdp.send("Emulation.setCPUThrottlingRate",{rate:prof.cpu});
   const reqs=new Map();let t00=null;
   cdp.on("Network.requestWillBeSent",e=>{if(t00==null)t00=e.timestamp;reqs.set(e.requestId,{url:e.request.url,start:e.timestamp});});
   cdp.on("Network.responseReceived",e=>{const q=reqs.get(e.requestId);if(q){q.status=e.response.status;if(e.response.url===base+u)q.cc=e.response.headers["cache-control"]||"-";}});
   cdp.on("Network.loadingFinished",e=>{const q=reqs.get(e.requestId);if(q)q.end=e.timestamp;});
   await page.route(/\/api\/storage\//,r=>r.abort());
   await page.addInitScript((sel)=>{window.__hyd=0;window.__content=0;const iv=setInterval(()=>{const el=document.querySelector("h1")||document.body&&document.body.firstElementChild;if(!window.__hyd&&el&&Object.keys(el).some(k=>k.startsWith("__reactFiber")))window.__hyd=performance.now();const c=document.querySelector(sel);if(!window.__content&&c&&c.textContent.trim())window.__content=performance.now();if(window.__hyd&&window.__content)clearInterval(iv);},10);window.__lcp=0;new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lcp=e.startTime}).observe({type:"largest-contentful-paint",buffered:true});},sel);
   await page.goto(base+u,{waitUntil:"load",timeout:180000});
   await page.waitForFunction(()=>window.__content>0,null,{timeout:60000}).catch(()=>{});
   await page.waitForTimeout(prof.cpu>=6?3000:1500);
   const m=await page.evaluate(()=>{const n=performance.getEntriesByType("navigation")[0];const fcp=performance.getEntriesByName("first-contentful-paint")[0];return{ttfb:n.responseStart,htmlEnd:n.responseEnd,hyd:window.__hyd,content:window.__content,fcp:fcp?fcp.startTime:0,lcp:window.__lcp,url:location.pathname};});
   const auth=[...reqs.values()].filter(q=>/\/api\/auth\//.test(q.url)).sort((a,b)=>a.start-b.start).map(q=>`${q.url.replace(base,"").replace("/api/auth/","")}[${((q.start-t00)*1000).toFixed(0)}-${(((q.end||q.start)-t00)*1000).toFixed(0)}]`);
   const doc=[...reqs.values()].find(q=>q.cc!==undefined);
   console.log(`${pname} ${v} ${u} run${r} ttfb=${m.ttfb.toFixed(0)} htmlEnd=${m.htmlEnd.toFixed(0)} hyd=${m.hyd.toFixed(0)} content=${m.content.toFixed(0)} fcp=${m.fcp.toFixed(0)} lcp=${m.lcp.toFixed(0)} final=${m.url} cc=${doc?doc.cc:"?"} auth=${auth.join(" ")}`);
   const k=`${pname} ${u} ${v}`;(out[k]=out[k]||[]).push(m);
   await ctx.close();}}}}
 const med=(a,f)=>{const v=a.map(f).sort((x,y)=>x-y);return v[Math.floor(v.length/2)].toFixed(0)};
 console.log("\nMEDIANS");for(const[k,a]of Object.entries(out))console.log(`${k.padEnd(45)} n=${a.length} ttfb=${med(a,x=>x.ttfb)} hyd=${med(a,x=>x.hyd)} content=${med(a,x=>x.content)} fcp=${med(a,x=>x.fcp)} lcp=${med(a,x=>x.lcp)} hyd->content=${med(a,x=>x.content-x.hyd)}`);
 await browser.close();})().catch(e=>{console.error(e);process.exit(1)});
