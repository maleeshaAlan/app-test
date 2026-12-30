const { MongoClient, ObjectId } = require("mongodb");
let connection;
async function collections() {
  if (!connection) {
    connection = (async () => {
      const uri=process.env.MONGODB_URI;
      if (!uri || uri.includes("YOUR_CLUSTER")) throw Error("MONGODB_URI missing");
      const client=new MongoClient(uri,{maxPoolSize:5,serverSelectionTimeoutMS:8000,connectTimeoutMS:8000});
      try {
        await client.connect();
        const db=client.db(process.env.MONGODB_DB || "student_management");
        const flows=db.collection("google_flows_v3");
        const users=db.collection("users_v2"), students=db.collection("students_v2"),
          sessions=db.collection("sessions_v2"), limits=db.collection("auth_limits_v2");
        await Promise.all([
          users.createIndex({email:1},{unique:true}),
          users.createIndex({googleSub:1},{unique:true,partialFilterExpression:{googleSub:{$type:"string"}}}),
          flows.createIndex({expiresAt:1},{expireAfterSeconds:0}),
          students.createIndex({ownerId:1,studentId:1},{unique:true}),
          sessions.createIndex({tokenHash:1},{unique:true}),
          sessions.createIndex({expiresAt:1},{expireAfterSeconds:0}),
          limits.createIndex({expiresAt:1},{expireAfterSeconds:0})
        ]);
        return {db,users,students,sessions,limits,flows};
      } catch(e) {await client.close().catch(()=>{});throw e;}
    })().catch(e=>{connection=undefined;throw e;});
  }
  return connection;
}
const json=doc=>doc ? {...doc,_id:doc._id.toString()} : null;
const student=doc=>{if(!doc)return null;const {ownerId,...data}=json(doc);return data;};
module.exports={
  async ping(){const {db}=await collections();await db.command({ping:1});},
  async findUser(email){const {users}=await collections();return json(await users.findOne({email}));},
  async findGoogle(googleSub){const {users}=await collections();return json(await users.findOne({googleSub}));},
  async linkGoogle(id,email,googleSub,passwordHash){
    const {users}=await collections();
    return json(await users.findOneAndUpdate({_id:new ObjectId(id),email,passwordHash,googleSub:{$exists:false}},
      {$set:{googleSub}},{returnDocument:"after"}));
  },
  async addFlow(flow){const {flows}=await collections();await flows.insertOne(flow);},
  async peekFlow(_id){const {flows}=await collections();return flows.findOne({_id,expiresAt:{$gt:new Date()}});},
  async consumeFlow(_id){const {flows}=await collections();return flows.findOneAndDelete({_id,expiresAt:{$gt:new Date()}});},
  async addUser(data){const {users}=await collections();const doc={...data,createdAt:new Date()};const {insertedId}=await users.insertOne(doc);return json({...doc,_id:insertedId});},
  async getUser(id){const {users}=await collections();return json(await users.findOne({_id:new ObjectId(id)}));},
  async addSession(data){const {sessions}=await collections();const r=await sessions.insertOne(data);return json({...data,_id:r.insertedId});},
  async findSession(hash){const {sessions}=await collections();return json(await sessions.findOne({tokenHash:hash,expiresAt:{$gt:new Date()}}));},
  async activeSession(id,userId){const {sessions}=await collections();return !!(await sessions.findOne({_id:new ObjectId(id),userId,expiresAt:{$gt:new Date()}},{projection:{_id:1}}));},
  async endSession(hash){const {sessions}=await collections();await sessions.deleteOne({tokenHash:hash});},
  async countAttempt(id,expiresAt){
    const {limits}=await collections();
    const query={_id:id}, update={$inc:{count:1},$setOnInsert:{expiresAt}};
    try{return (await limits.findOneAndUpdate(query,update,{upsert:true,returnDocument:"after"})).count;}
    catch(e){if(e.code!==11000)throw e;return (await limits.findOneAndUpdate(query,{$inc:{count:1}},{returnDocument:"after"})).count;}
  },
  async list(ownerId){const {students}=await collections();return (await students.find({ownerId}).sort({studentId:1}).limit(1000).toArray()).map(student);},
  async create(ownerId,data){const {students}=await collections();const doc={...data,ownerId,createdAt:new Date(),updatedAt:new Date()};const r=await students.insertOne(doc);return student({...doc,_id:r.insertedId});},
  async update(ownerId,id,data){const {students}=await collections();return student(await students.findOneAndUpdate({_id:new ObjectId(id),ownerId},{$set:{...data,updatedAt:new Date()}},{returnDocument:"after"}));},
  async remove(ownerId,id){const {students}=await collections();return (await students.deleteOne({_id:new ObjectId(id),ownerId})).deletedCount===1;}
};
