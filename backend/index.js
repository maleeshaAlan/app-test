require("dotenv").config({ quiet: true });

const { createApp } = require("./appFactory");
const store = require("./db");

const app = createApp(store);

module.exports = app;
