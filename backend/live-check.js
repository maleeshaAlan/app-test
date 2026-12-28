// Read-only live test against your local backend or Vercel deployment.
require("dotenv").config({quiet:true});
const readline = require("node:readline/promises");
(async () => {
  const rl=readline.createInterface({input:process.stdin,output:process.stdout});
  let base;
  try { base=(await rl.question("API base URL [http://localhost:3000]: ")).trim()||"http://localhost:3000"; }
  finally {rl.close();}
  base=base.replace(/\/+$/,"");
  const url=new URL(base);
  if (url.username || url.password || url.pathname!=="/" || url.search || url.hash ||
      (url.protocol!=="https:" && !(url.protocol==="http:"&&["localhost","127.0.0.1"].includes(url.hostname))))
    throw new Error("Use the HTTPS Vercel base URL or http://localhost:3000.");
  const key=process.env.DEMO_API_KEY;
  if(!key||key.length<24)throw new Error("Set DEMO_API_KEY in backend/.env.");
  for(const route of ["/api/health","/api/students"]){
    const response=await fetch(base+route,{headers:{"X-Demo-Key":key},redirect:"error",signal:AbortSignal.timeout(30000)});
    const body=await response.json();
    console.log(route, response.status, route==="/api/students"&&Array.isArray(body)?`Students: ${body.length}`:body);
    if(!response.ok)throw new Error("The API returned an error.");
  }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
