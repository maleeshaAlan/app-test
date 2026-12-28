const app = require("./index");
const port = Number(process.env.PORT || 3000);
app.listen(port, "0.0.0.0", () => console.log("StudentHub API http://localhost:" + port));
