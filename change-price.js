
const db = require("./backend/database/db");

// CHANGE THESE VALUES
const vehicleName = "Mitsubishi Strada Triton";
const newPrice = 2600;
const newRateUnit = "day";

const result = db.prepare(`
  UPDATE vehicles
  SET rate = ?, rate_unit = ?
  WHERE name = ?
`).run(newPrice, newRateUnit, vehicleName);

console.log("Updated records:", result.changes);

if (result.changes > 0) {
  console.log(`${vehicleName} price updated to ₱${newPrice}/${newRateUnit}`);
} else {
  console.log("Vehicle not found. Check the exact vehicle name.");
}

db.close();
