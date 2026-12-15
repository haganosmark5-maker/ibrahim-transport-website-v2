

const db = require("./backend/database/db");

const result = db.prepare(`
  UPDATE vehicles
  SET name = ?,
      category = ?,
      seats = ?,
      transmission = ?,
      rate = ?,
      rate_unit = ?,
      image = ?,
      description = ?
  WHERE id = ? AND name = ?
`).run(
  "Toyota Avanza Green",
  "MPV",
  7,
  "Automatic",
  2500,
  "day",
  "/images/avanza%20green.png",
  "Spacious and comfortable 7-seater MPV.",
  5,
  "Mitsubishi Xpander GLS"
);

console.log("Updated records:", result.changes);

db.close();
