// Does a failed dynamic import() retry in each engine? Fails m.js once (offline/abort), then serves it.
const pw=require(process.env.PWC);const http=require("http");
const srv=http.createServer((q,r)=>{if(q.url==="/")return r.end(`<html><script type=module>window.go=async()=>{try{const m=await import("./m.js");return "ok "+m.x}catch(e){return "err "+e.message}}</script></html>`);if(q.url.startsWith("/m.js")){r.setHeader("content-type","text/javascript");return r.end("import './dep.js';export const x=1")}if(q.url==="/dep.js"){r.setHeader("content-type","text/javascript");return r.end("")}r.statusCode=404;r.end()}).listen(4877,async()=>{
for(const name of ["chromium","firefox","webkit"]){const b=await pw[name].launch();for(const how of ["abort","offline","dep-abort"]){const ctx=await b.newContext();const p=await ctx.newPage();await p.goto("http://localhost:4877/");
 if(how==="abort")await p.route("**/m.js",r=>r.abort("failed"));if(how==="dep-abort")await p.route("**/dep.js",r=>r.abort("failed"));if(how==="offline")await ctx.setOffline(true);
 const a=await p.evaluate("go()");await p.unrouteAll();await ctx.setOffline(false);const c=await p.evaluate("go()");
 console.log(name,how,"| first:",a.slice(0,60),"| retry:",c.slice(0,60));await ctx.close();}await b.close();}srv.close();});
