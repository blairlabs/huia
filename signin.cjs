const {chromium}=require(process.env.PWC);
(async()=>{const b=await chromium.launch();const ctx=await b.newContext();const p=await ctx.newPage();
await p.goto("http://localhost:3000/login");await p.getByRole("button",{name:/^Continue with /}).click();
await p.getByRole("button",{name:process.argv[2]}).click();await p.waitForURL("http://localhost:3000/dashboard**",{timeout:60000});
await ctx.storageState({path:process.argv[3]});await b.close();})();
