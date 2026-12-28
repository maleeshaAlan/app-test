const express = require("express");
const crypto = require("node:crypto");

function studentInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw bad("Send a JSON student object.");
  const { studentId, name, email, course, age } = input;
  const text = (value, field, max) => {
    if (typeof value !== "string" || !value.trim() || value.trim().length > max)
      throw bad(field + " must be 1-" + max + " characters.");
    return value.trim();
  };
  const record = { studentId: text(studentId, "Student ID", 30).toUpperCase(),
    name: text(name, "Name", 100), email: text(email, "Email", 150).toLowerCase(),
    course: text(course, "Course", 100), age };
  if (!/^[A-Z0-9_-]+$/.test(record.studentId)) throw bad("Student ID must use letters, digits, hyphens or underscores.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) throw bad("Enter a valid email.");
  if (!Number.isInteger(age) || age < 1 || age > 120) throw bad("Age must be an integer from 1 to 120.");
  return record;
}
function bad(message) { return Object.assign(new Error(message), { status: 400 }); }
function validId(id) {
  if (!/^[0-9a-fA-F]{24}$/.test(id)) throw bad("Invalid MongoDB document ID.");
  return id;
}
function same(a,b) {
  const aa = Buffer.from(a || ""), bb = Buffer.from(b || "");
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function createApp(store, getKey = () => process.env.DEMO_API_KEY) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req,res,next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    next();
  });
  app.get("/", (req,res) => res.json({ app: "StudentHub API", version: "1.0", health: "/api/health", students: "/api/students" }));
  app.use("/api", (req,res,next) => {
    const key = getKey();
    if (!key || key.length < 24 || key === "REPLACE_WITH_A_LONG_RANDOM_KEY")
      return res.status(503).json({ error: "Configure DEMO_API_KEY on the backend." });
    if (!same(req.get("X-Demo-Key"), key)) return res.status(401).json({ error: "Invalid demo API key." });
    next();
  });
  app.use(express.json({ limit: "16kb" }));
  app.get("/api/health", async (req,res) => {
    await store.ping();
    res.json({ status: "ok", database: "connected" });
  });
  app.get("/api/students", async (req,res) => res.json(await store.list()));
  app.post("/api/students", async (req,res) => res.status(201).json(await store.create(studentInput(req.body))));
  app.put("/api/students/:id", async (req,res) => {
    const result = await store.update(validId(req.params.id), studentInput(req.body));
    if (!result) return res.status(404).json({ error: "Student not found." });
    res.json(result);
  });
  app.delete("/api/students/:id", async (req,res) => {
    if (!await store.remove(validId(req.params.id))) return res.status(404).json({ error: "Student not found." });
    res.json({ deleted: true });
  });
  app.use((req,res) => res.status(404).json({ error: "Endpoint not found." }));
  app.use((err,req,res,next) => {
    if (err.code === 11000) return res.status(409).json({ error: "Student ID already exists." });
    if (err.status === 400 || err.status === 413)
      return res.status(err.status).json({ error: err.type === "entity.parse.failed" ? "Invalid JSON." : err.message });
    // Avoid logging connection strings, password or user data.
    console.error("API failure:", err.name || "Error", err.code || "");
    return res.status(503).json({ error: "Database unavailable. Check MongoDB URI, credentials and Network Access." });
  });
  return app;
}
module.exports = { createApp, studentInput };
