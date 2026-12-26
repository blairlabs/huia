const pw=require(process.env.PWC);const http=require("http");
const srv=http.createServer((q,r)=>{if(q.url==="/")return r.end(`<html><script type=module>window.go=async(u)=>{try{const m=await import(u);return "ok "+m.x}catch(e){return "err "+e.message}}</script></html>`);if(q.url.startsWith("/m.js")){r.setHeader("content-type","text/javascript");return r.end("import './dep.js';export const x=1")}if(q.url.startsWith("/dep.js")){r.setHeader("content-type","text/javascript");return r.end("")}r.statusCode=404;r.end()}).listen(4878,async()=>{
const b=await pw.webkit.launch();const ctx=await b.newContext();const p=await ctx.newPage();await p.goto("http://localhost:4878/");
await p.route("**/dep.js",r=>r.abort("failed"));console.log("first",await p.evaluate(`go("./m.js")`));await p.unrouteAll();
console.log("same url",await p.evaluate(`go("./m.js")`));console.log("busted entry",await p.evaluate(`go("./m.js?r=1")`));console.log("dep direct",await p.evaluate(`go("./dep.js")`));console.log("entry after dep ok",await p.evaluate(`go("./m.js?r=2")`));
await p.reload();console.log("after reload",await p.evaluate(`go("./m.js")`));await b.close();srv.close();});
