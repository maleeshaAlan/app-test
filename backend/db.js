const { MongoClient, ObjectId } = require("mongodb");

let connection;
async function getCollection() {
  if (!connection) {
    connection = (async () => {
      const uri = process.env.MONGODB_URI;
      if (!uri || uri.includes("YOUR_CLUSTER")) throw new Error("MONGODB_URI not configured");
      const client = new MongoClient(uri, {
        maxPoolSize: 5,
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000
      });
      try {
        await client.connect();
        const db = client.db(process.env.MONGODB_DB || "student_management");
        const students = db.collection("students");
        await students.createIndex({ studentId: 1 }, { unique: true });
        return { db, students };
      } catch (error) {
        await client.close().catch(() => {});
        throw error;
      }
    })().catch(error => { connection = undefined; throw error; });
  }
  return connection;
}
function serialize(doc) {
  return { ...doc, _id: doc._id.toString() };
}
const store = {
  async ping() {
    const { db } = await getCollection();
    await db.command({ ping: 1 });
  },
  async list() {
    const { students } = await getCollection();
    return (await students.find({}).sort({ studentId: 1 }).limit(1000).toArray()).map(serialize);
  },
  async create(data) {
    const { students } = await getCollection();
    const doc = { ...data, createdAt: new Date(), updatedAt: new Date() };
    const { insertedId } = await students.insertOne(doc);
    return serialize({ ...doc, _id: insertedId });
  },
  async update(id, data) {
    const { students } = await getCollection();
    const result = await students.findOneAndUpdate({ _id: new ObjectId(id) },
      { $set: { ...data, updatedAt: new Date() } }, { returnDocument: "after" });
    return result ? serialize(result) : null;
  },
  async remove(id) {
    const { students } = await getCollection();
    const result = await students.deleteOne({ _id: new ObjectId(id) });
    return result.deletedCount === 1;
  }
};
module.exports = store;
