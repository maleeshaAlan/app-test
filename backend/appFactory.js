const express=require("express");
const path=require("node:path");
const {studentInput,validId}=require("./validation");
const {installAuth,authenticate,secret,error,safeUser}=require("./auth");

const {installGoogle}=require("./google");
function createApp(store,profileProvider){
  const app=express();
  app.disable("x-powered-by");
  app.use((req,res,next)=>{
    res.set("Cache-Control","no-store");
    res.set("X-Content-Type-Options","nosniff");
    res.set("Referrer-Policy","no-referrer");
    res.set("X-Frame-Options","DENY");
    res.set("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    next();
  });
  app.use(express.json({limit:"16kb"}));
  app.get("/api/health",async(req,res)=>{
    secret();await store.ping();
    res.json({status:"ok",database:"connected",version:"3.0"});
  });
  installAuth(app,store);
  installGoogle(app,store,profileProvider);
  app.get("/api/me",authenticate(store),async(req,res)=>{
    const user=await store.getUser(req.userId);
    if(!user)throw error(401,"Account no longer exists.");
    res.json(safeUser(user));
  });
  app.use("/api/students",authenticate(store));
  app.get("/api/students",async(req,res)=>res.json(await store.list(req.userId)));
  app.post("/api/students",async(req,res)=>res.status(201).json(await store.create(req.userId,studentInput(req.body))));
  app.put("/api/students/:id",async(req,res)=>{
    const item=await store.update(req.userId,validId(req.params.id),studentInput(req.body));
    if(!item)throw error(404,"Student not found.");
    res.json(item);
  });
  app.delete("/api/students/:id",async(req,res)=>{
    if(!await store.remove(req.userId,validId(req.params.id)))throw error(404,"Student not found.");
    res.json({deleted:true});
  });
  app.use("/api",(req,res)=>res.status(404).json({error:"Endpoint not found."}));
  app.use(express.static(path.join(__dirname,"public")));
  app.use((req,res)=>res.status(404).send("Page not found."));
  app.use((err,req,res,next)=>{
    if(err.code===11000)return res.status(409).json({error:"Student ID already exists in your account."});
    if([400,401,403,404,409,413,415,429,503].includes(err.status))return res.status(err.status).json({error:err.type==="entity.parse.failed"?"Invalid JSON.":err.message});
    console.error("API failure:",err.name||"Error",err.code||"");
    res.status(503).json({error:"Service unavailable. Check the backend configuration and database."});
  });
  return app;
}
module.exports={createApp};
