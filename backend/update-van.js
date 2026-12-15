
const db = require("./backend/database/db");

const result = db.prepare(`
  UPDATE vehicles
  SET image = ?
  WHERE name = ?
`).run(
  "/images/strada-triton.jpg",
  "Mitsubishi Strada Triton"
);

console.log("Updated records:", result.changes);
db.close();