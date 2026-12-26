// xbrowser.cjs: a failed form-chunk download, then recovery, in chromium/firefox/webkit. env PWC BASE BLOCK(entry|dep) ENTRY DEP
const pw=require(process.env.PWC);
(async()=>{for(const name of ["chromium","firefox","webkit"]){for(const block of ["entry","dep"]){
 const b=await pw[name].launch(name==="chromium"?{args:["--ignore-certificate-errors"]}:{});const ctx=await b.newContext({ignoreHTTPSErrors:true});const p=await ctx.newPage();
 const target=block==="entry"?process.env.ENTRY:process.env.DEP;await p.route(u=>u.pathname===target,r=>r.abort("failed"));
 const steps=[];try{
 await p.goto(process.env.BASE+"/events/kids-coding-club",{waitUntil:"networkidle"});
 await p.locator("main button.w-full").click();await p.getByText("Could not load the form").waitFor({timeout:15000});steps.push("error shown");
 await p.unrouteAll();
 await p.getByRole("button",{name:"Try again"}).click();
 const got=await Promise.race([p.locator('input[type="email"]').waitFor({timeout:10000}).then(()=>"form"),p.getByRole("button",{name:"Reload page"}).waitFor({timeout:10000}).then(()=>"reload offered")]);steps.push("try again -> "+got);
 if(got==="reload offered"){await p.getByRole("button",{name:"Reload page"}).click();await p.waitForLoadState("networkidle");await p.locator("main button.w-full").click();await p.locator('input[type="email"]').waitFor({timeout:10000});steps.push("after reload + Register -> form");}
 }catch(e){steps.push("FAIL "+e.message.split("\n")[0]);}
 console.log(name.padEnd(9),("block "+block).padEnd(12),steps.join(" | "));await b.close();}}})();
