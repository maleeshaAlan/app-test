const crypto=require("node:crypto");
const {promisify}=require("node:util");
const jwt=require("jsonwebtoken");
const scrypt=promisify(crypto.scrypt);
const ACCESS_SECONDS=15*60, SESSION_MS=30*86400000;
const hash=v=>crypto.createHash("sha256").update(v).digest("hex");
const error=(status,message)=>Object.assign(Error(message),{status});
const oid=v=>typeof v==="string" && /^[a-f0-9]{24}$/i.test(v);
const safeUser=user=>({id:user._id,name:user.name,email:user.email});
function secret(){
  const s=process.env.JWT_SECRET;
  if(!s || s.length<32 || s.startsWith("REPLACE_"))throw error(503,"Configure JWT_SECRET in the server environment.");
  return s;
}
function emailValue(v){
  if(typeof v!=="string"||v.length>150||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()))throw error(400,"Enter a valid email address.");
  return v.trim().toLowerCase();
}
function passwordValue(v,register){
  if(typeof v!=="string"||v.length>128||v.length<(register?10:1))throw error(400,register?"Use a password of 10–128 characters.":"Enter your password.");
  return v;
}
async function passwordHash(password,salt=crypto.randomBytes(16).toString("hex")){
  const digest=await scrypt(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024});
  return salt+":"+digest.toString("hex");
}
const dummy="00000000000000000000000000000000:"+("0".repeat(128));
async function verifyPassword(password,stored){
  const value=stored||dummy;
  const calculated=await passwordHash(password,value.split(":")[0]);
  const a=Buffer.from(value),b=Buffer.from(calculated);
  return a.length===b.length&&crypto.timingSafeEqual(a,b)&&!!stored;
}
function accessToken(userId,sid){
  return jwt.sign({sid},secret(),{algorithm:"HS256",subject:userId,issuer:"studenthub-v2",audience:"studenthub",expiresIn:ACCESS_SECONDS});
}
function cookie(req){
  const item=(req.headers.cookie||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("sh_refresh="));
  return item?item.slice("sh_refresh=".length):"";
}
const cookieOptions=()=>({httpOnly:true,secure:!!process.env.VERCEL||process.env.NODE_ENV==="production",sameSite:"strict",path:"/api/auth"});
function tokenInput(req){return cookie(req)||req.body?.refreshToken||"";}
const validRefresh=t=>typeof t==="string"&&/^[a-f0-9]{64}$/.test(t);
function response(res,user,session,token,web){
  const result={user:safeUser(user),accessToken:accessToken(user._id,session._id),expiresIn:ACCESS_SECONDS};
  if(web){if(token)res.cookie("sh_refresh",token,{...cookieOptions(),maxAge:SESSION_MS});}
  else if(token)result.refreshToken=token;
  return result;
}
async function startSession(store,user,req,res,web=req.body?.client==="web"){
  const token=crypto.randomBytes(32).toString("hex");
  const session=await store.addSession({userId:user._id,tokenHash:hash(token),expiresAt:new Date(Date.now()+SESSION_MS),createdAt:new Date()});
  return response(res,user,session,token,web);
}
async function limit(store,req,kind,email){
  const slot=Math.floor(Date.now()/600000);
  const expiresAt=new Date((slot+2)*600000);
  const ip=(process.env.VERCEL?req.headers["x-vercel-forwarded-for"]:"")||req.socket.remoteAddress||"unknown";
  const n=await store.countAttempt(hash(kind+":"+String(ip)+":"+slot),expiresAt);
  if(n>30)throw error(429,"Too many attempts. Try again in 10 minutes.");
  const m=await store.countAttempt(hash(kind+":"+email+":"+slot),expiresAt);
  if(m>10)throw error(429,"Too many attempts for this account. Try again later.");
}
function installAuth(app,store){
  app.use("/api/auth",(req,res,next)=>{
    if(req.method==="POST"&&!req.is("application/json"))return res.status(415).json({error:"Send application/json."});
    if(req.get("Sec-Fetch-Site")==="cross-site" && !(req.method==="GET" && ["/google/start","/google/callback"].includes(req.path)))return res.status(403).json({error:"Cross-site request blocked."});
    next();
  });
  app.post("/api/auth/register",async(req,res)=>{
    secret();
    const email=emailValue(req.body?.email),password=passwordValue(req.body?.password,true),name=req.body?.name;
    if(typeof name!=="string"||!name.trim()||name.trim().length>100)throw error(400,"Enter your name (1–100 characters).");
    await limit(store,req,"register",email);
    let user;
    try{user=await store.addUser({email,name:name.trim(),passwordHash:await passwordHash(password)});}
    catch(e){if(e.code===11000)throw error(409,"An account with that email already exists.");throw e;}
    res.status(201).json(await startSession(store,user,req,res));
  });
  app.post("/api/auth/login",async(req,res)=>{
    secret();
    const email=emailValue(req.body?.email),password=passwordValue(req.body?.password,false);
    await limit(store,req,"login",email);
    const user=await store.findUser(email);
    if(!await verifyPassword(password,user?.passwordHash))throw error(401,"Email or password is incorrect.");
    res.json(await startSession(store,user,req,res));
  });
  app.post("/api/auth/refresh",async(req,res)=>{
    secret();
    const t=tokenInput(req);
    if(!validRefresh(t))throw error(401,"Sign in again.");
    const session=await store.findSession(hash(t));
    const user=session&&await store.getUser(session.userId);
    if(!user)throw error(401,"Session expired. Sign in again.");
    res.json(response(res,user,session,null,!!cookie(req)));
  });
  app.post("/api/auth/logout",async(req,res)=>{
    const t=tokenInput(req);
    if(validRefresh(t))await store.endSession(hash(t));
    res.clearCookie("sh_refresh",cookieOptions());
    res.json({signedOut:true});
  });
}
function authenticate(store){
  return async(req,res,next)=>{
    const authorization=req.get("Authorization")||"";
    const token=authorization.startsWith("Bearer ")?authorization.slice(7):"";
    if(!token)return res.status(401).json({error:"Sign in first."});
    const s=secret();let claims;
    try{claims=jwt.verify(token,s,{algorithms:["HS256"],issuer:"studenthub-v2",audience:"studenthub"});}
    catch(e){return res.status(401).json({error:"Session expired or invalid."});}
    if(!oid(claims.sub)||!oid(claims.sid)||!await store.activeSession(claims.sid,claims.sub))return res.status(401).json({error:"Session expired. Sign in again."});
    req.userId=claims.sub;next();
  };
}
module.exports={installAuth,authenticate,secret,error,safeUser,startSession,verifyPassword,emailValue,passwordValue,limit};
