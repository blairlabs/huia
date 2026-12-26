// delay.cjs <listen> <targetPort> <ms>: HTTP proxy adding a fixed delay before forwarding each request (Worker->Convex latency stand-in)
const http=require("http");const [,,listen,target,ms]=process.argv;
http.createServer((req,res)=>{const chunks=[];req.on("data",c=>chunks.push(c));req.on("end",()=>setTimeout(()=>{
 const p=http.request({host:"127.0.0.1",port:+target,path:req.url,method:req.method,headers:req.headers},up=>{res.writeHead(up.statusCode,up.headers);up.pipe(res);});
 p.on("error",e=>{res.writeHead(502);res.end(String(e));});p.end(Buffer.concat(chunks));},+ms));}).listen(+listen,()=>console.log("delay",listen,"->",target,ms+"ms"));
