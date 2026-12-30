require("dotenv").config({ quiet: true });
const express = require("express");
const { createApp } = require("./appFactory");
const store = require("./db");

const app = express();
app.disable("x-powered-by");
app.use(createApp(store));
module.exports = app;
