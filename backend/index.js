// Vercel detects this exported Express application.
require("dotenv").config({ quiet: true });
const { createApp } = require("./app");
const store = require("./db");
const app = createApp(store);
module.exports = app;
