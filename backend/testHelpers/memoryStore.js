const crypto=require("node:crypto");
const oid=()=>crypto.randomBytes(12).toString("hex");
function memory(){
  const users=[],sessions=[],students=[],limits=new Map(), flows=new Map();
  return {
    users, sessions, students,flows,
    async findGoogle(sub){return users.find(u=>u.googleSub===sub);},
    async linkGoogle(id,email,sub,passwordHash){
      const user=users.find(u=>u._id===id&&u.email===email&&!u.googleSub&&u.passwordHash===passwordHash);
      if(!user||users.some(u=>u.googleSub===sub))return null;
      user.googleSub=sub;return user;
    },
    async addFlow(data){flows.set(data._id,data);},
    async peekFlow(id){const item=flows.get(id);return item?.expiresAt>new Date()?item:null;},
    async consumeFlow(id){const item=flows.get(id);flows.delete(id);return item?.expiresAt>new Date()?item:null;},
    ping:async()=>{},
    async findUser(email){return users.find(u=>u.email===email);},
    async addUser(data){if(users.some(u=>u.email===data.email || (data.googleSub&&u.googleSub===data.googleSub)))throw Object.assign(Error(),{code:11000});const row={_id:oid(),...data};users.push(row);return row;},
    async getUser(id){return users.find(u=>u._id===id);},
    async addSession(data){const row={_id:oid(),...data};sessions.push(row);return row;},
    async findSession(hash){return sessions.find(s=>s.tokenHash===hash&&s.expiresAt>new Date());},
    async activeSession(id,userId){return sessions.some(s=>s._id===id&&s.userId===userId&&s.expiresAt>new Date());},
    async endSession(hash){const i=sessions.findIndex(s=>s.tokenHash===hash);if(i>=0)sessions.splice(i,1);},
    async countAttempt(id){const n=(limits.get(id)||0)+1;limits.set(id,n);return n;},
    async list(ownerId){return students.filter(s=>s.ownerId===ownerId);},
    async create(ownerId,data){const row={_id:oid(),ownerId,...data};students.push(row);return row;},
    async update(ownerId,id,data){const row=students.find(s=>s._id===id&&s.ownerId===ownerId);if(row)Object.assign(row,data);return row;},
    async remove(ownerId,id){const i=students.findIndex(s=>s._id===id&&s.ownerId===ownerId);if(i<0)return false;students.splice(i,1);return true;}
  };
}
module.exports=memory;
