const readline=require("node:readline/promises");
(async()=>{
  const rl=readline.createInterface({input:process.stdin,output:process.stdout});
  let base;try{base=(await rl.question("API base URL [http://localhost:3000]: ")).trim()||"http://localhost:3000";}finally{rl.close();}
  const u=new URL(base);
  if(u.pathname!=="/"||u.username||u.password||u.search||u.hash||!(u.protocol==="https:"||u.protocol==="http:"&&["localhost","127.0.0.1"].includes(u.hostname)))throw Error("Use your root HTTPS URL or localhost.");
  const r=await fetch(u.origin+"/api/health",{redirect:"error",signal:AbortSignal.timeout(30000)});
  console.log("HTTP",r.status,await r.text());
  if(!r.ok)process.exitCode=1;
})().catch(e=>{console.error(e.message);process.exitCode=1;});
