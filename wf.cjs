const pw=require(process.env.PWC);
(async()=>{const b=await pw.chromium.launch({args:["--ignore-certificate-errors"]});const ctx=await b.newContext({ignoreHTTPSErrors:true});const p=await ctx.newPage();const cdp=await ctx.newCDPSession(p);
await cdp.send("Network.enable");await cdp.send("Network.setCacheDisabled",{cacheDisabled:true});await cdp.send("Network.emulateNetworkConditions",{offline:false,latency:400,downloadThroughput:50e3,uploadThroughput:50e3});await cdp.send("Emulation.setCPUThrottlingRate",{rate:6});
await p.route(/\/api\/storage\//,x=>x.abort());const q=new Map();
cdp.on("Network.requestWillBeSent",e=>q.set(e.requestId,{u:e.request.url,s:e.timestamp,init:e.initiator.type}));cdp.on("Network.loadingFinished",e=>{const x=q.get(e.requestId);if(x){x.e=e.timestamp;x.b=e.encodedDataLength}});
await p.goto(process.env.BASE+process.argv[2],{waitUntil:"load"});await p.waitForTimeout(8000);const all=[...q.values()];const t0=Math.min(...all.map(x=>x.s));
for(const x of all.sort((a,b)=>a.s-b.s))if(/\.js/.test(x.u))console.log(((x.s-t0)*1000).toFixed(0).padStart(6),((x.e-t0)*1000).toFixed(0).padStart(6),String(Math.round((x.b||0)/1024)).padStart(4)+"KB",x.init.padEnd(7),x.u.replace(/.*assets\//,""));await b.close();})();
