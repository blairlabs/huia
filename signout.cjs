// signout.cjs: on the dev server (3001), sign in, open /dashboard in tabs A and B, sign out in A, watch B.
const {chromium}=require(process.env.PWC);const base="http://localhost:3001";
(async()=>{const b=await chromium.launch();const ctx=await b.newContext();const errs=[];
 const p=await ctx.newPage();await p.goto(base+"/login");await p.getByRole("button",{name:/^Continue with /}).click();
 await p.getByRole("button",{name:"Olivia"}).click();await p.waitForURL(base+"/dashboard**",{timeout:60000});
 const open=async()=>{const t=await ctx.newPage();t.on("console",m=>{if(m.type()==="error"||/hydrat/i.test(m.text()))errs.push(m.text().slice(0,200))});const reqs=[];t.on("request",r=>{if(/\/api\/auth\//.test(r.url()))reqs.push(r.url().replace(base,"").replace("/api/auth/",""))});
   const res=await t.goto(base+"/dashboard");const html=await res.text();await t.waitForSelector("h1",{timeout:30000});return {t,reqs,streamed:/"eyJ/.test(html),cc:res.headers()["cache-control"]};};
 const A=await open();const B=await open();
 console.log("A streamed",A.streamed,"cc",A.cc,"auth reqs",A.reqs.join(","));console.log("B streamed",B.streamed,"auth reqs",B.reqs.join(","));
 await A.t.getByRole("button",{name:/Olivia/}).click();await A.t.getByRole("menuitem",{name:"Sign out"}).click();
 await A.t.waitForURL(base+"/",{timeout:20000});const t0=Date.now();
 await B.t.waitForURL(/\/login/,{timeout:20000}).then(()=>console.log("B went to /login after",Date.now()-t0,"ms")).catch(()=>console.log("B still at",B.t.url(),"after 20s"));
 const C=await ctx.newPage();const r=await C.goto(base+"/dashboard");const h=await r.text();console.log("after sign-out: streamed",/"eyJ/.test(h),"cc",r.headers()["cache-control"]);
 await C.waitForURL(/\/login/,{timeout:20000}).then(()=>console.log("C at /login")).catch(()=>console.log("C at",C.url()));
 console.log("console errors:",errs.length?errs:"none");await b.close();})().catch(e=>{console.error(e);process.exit(1)});
