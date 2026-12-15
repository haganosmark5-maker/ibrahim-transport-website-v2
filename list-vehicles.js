
const db = require("./backend/database/db");

const vehicles = db.prepare(`
  SELECT id, name, rate, rate_unit, image
  FROM vehicles
`).all();

console.table(vehicles);

db.close();
