// signin.cjs <name> <state.json>: sign in on the dev server through the local OIDC picker and save cookies
const {chromium}=require(process.env.PWC);
(async()=>{const b=await chromium.launch();const ctx=await b.newContext();const p=await ctx.newPage();
await p.goto("http://localhost:3001/login");await p.getByRole("button",{name:/^Continue with /}).click();
await p.getByRole("button",{name:process.argv[2]}).click();await p.waitForURL("http://localhost:3001/dashboard**",{timeout:60000});
await ctx.storageState({path:process.argv[3]});console.log((await ctx.cookies()).map(c=>c.name).join(","));await b.close();})();
