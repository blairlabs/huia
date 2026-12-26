// regtest.cjs MODE: click | register | waitlist | drop
// env BASE PWC BROWSER PROFILE RUNS WAIT HINT(none|modulepreload|preloadlow|prefetch) HINTFILE(list of /assets urls)
const pw=require(process.env.PWC);const fs=require("fs");
const base=process.env.BASE;const profiles={
  slow4g_cpu4:{net:{latency:150,downloadThroughput:1.6e6/8,uploadThroughput:750e3/8},cpu:4},
  slow3g_cpu6:{net:{latency:400,downloadThroughput:400e3/8,uploadThroughput:400e3/8},cpu:6}};
const mode=process.argv[2];const pname=process.env.PROFILE||"slow3g_cpu6";const prof=profiles[pname];const runs=+(process.env.RUNS||1);
const hint=process.env.HINT||"none";const hintUrls=process.env.HINTFILE?fs.readFileSync(process.env.HINTFILE,"utf8").trim().split("\n"):[];
const tag={modulepreload:u=>`<link rel="modulepreload" href="${u}">`,preloadlow:u=>`<link rel="preload" as="script" crossorigin href="${u}" fetchpriority="low">`,prefetch:u=>`<link rel="prefetch" href="${u}">`}[hint];
const ready=sel=>`(()=>{const e=document.querySelector(${JSON.stringify(sel)});return !!e&&Object.keys(e).some(k=>k.startsWith("__reactProps"))&&e.offsetParent!==null})()`;
(async()=>{const b=await pw.chromium.launch({args:["--ignore-certificate-errors"]});
for(let r=0;r<runs;r++){const ctx=await b.newContext({ignoreHTTPSErrors:true});const p=await ctx.newPage();const cdp=await ctx.newCDPSession(p);
 await cdp.send("Network.enable");await cdp.send("Network.setCacheDisabled",{cacheDisabled:true});
 const net=offline=>cdp.send("Network.emulateNetworkConditions",{offline,...prof.net});await net(false);await cdp.send("Emulation.setCPUThrottlingRate",{rate:prof.cpu});
 await p.route(/\/api\/storage\//,x=>x.abort());
 const bytes={};cdp.on("Network.loadingFinished",e=>{bytes.total=(bytes.total||0)+e.encodedDataLength;});
 if(tag)await p.route(u=>u.pathname.startsWith("/events/"),async route=>{const resp=await route.fetch();let body=await resp.text();body=body.replace("<head>","<head>"+hintUrls.map(tag).join(""));await route.fulfill({response:resp,body,headers:{...resp.headers(),"content-encoding":"identity"}});});
 const res={};
 if(mode==="register"||mode==="waitlist"){
   await p.goto(base+(mode==="register"?"/events/kids-coding-club/register":"/events/midwinter-dinner"),{waitUntil:"commit"});
   await p.waitForFunction(ready("h1"),null,{timeout:120000,polling:20});res.hydrated=await p.evaluate(()=>performance.now());
   await p.waitForFunction(ready('input[type="email"]'),null,{timeout:120000,polling:20});res.formReady=await p.evaluate(()=>performance.now());
 } else {
   await p.goto(base+"/events/kids-coding-club",{waitUntil:"commit"});
   await p.waitForFunction(ready('main button.w-full'),null,{timeout:120000,polling:20});res.hydrated=await p.evaluate(()=>performance.now());
   if(mode==="drop")await net(true);else if(+process.env.WAIT)await p.waitForTimeout(+process.env.WAIT);
   const t0=await p.evaluate(()=>performance.now());await p.locator('main button.w-full').click();
   if(mode==="drop"){await p.getByText("Could not load the form").waitFor({timeout:60000});res.errorAfter=await p.evaluate(()=>performance.now())-t0;await net(false);
     const t1=await p.evaluate(()=>performance.now());await p.getByRole("button",{name:/Try again|Reload/}).click();
     await p.waitForFunction(ready('input[type="email"]'),null,{timeout:120000,polling:20});res.formAfterRetry=await p.evaluate(()=>performance.now())-t1;}
   else{await p.waitForFunction(ready('input[type="email"]'),null,{timeout:120000,polling:20});res.clickToForm=await p.evaluate(()=>performance.now())-t0;res.focus=await p.evaluate(()=>document.activeElement.tagName);}
 }
 res.KB=Math.round((bytes.total||0)/1024);
 console.log(process.env.LABEL||"",mode,pname,"hint="+hint,"WAIT="+(process.env.WAIT||0),JSON.stringify(Object.fromEntries(Object.entries(res).map(([k,v])=>[k,typeof v==="number"?Math.round(v):v]))));
 await ctx.close();}
await b.close();})().catch(e=>{console.error("FAIL",e.message);process.exit(1)});
