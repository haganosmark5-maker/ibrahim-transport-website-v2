
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");


const dataDir = process.env.DATA_DIR || __dirname;

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(
  path.join(dataDir, "ibrahim-transport.db")
);


db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// ==========================================
// CREATE ORIGINAL TABLES IF THEY DO NOT EXIST
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Car',
    seats INTEGER NOT NULL DEFAULT 5,
    transmission TEXT NOT NULL DEFAULT 'Automatic',
    rate REAL NOT NULL DEFAULT 0,
    rate_unit TEXT NOT NULL DEFAULT 'day',
    image TEXT DEFAULT '',
    description TEXT DEFAULT '',
    available INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT DEFAULT '',
    vehicle_id INTEGER NOT NULL,
    pickup_date TEXT NOT NULL,
    return_date TEXT NOT NULL,
    pickup_location TEXT DEFAULT '',
    rental_type TEXT NOT NULL DEFAULT 'Self-drive',
    message TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Pending',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(vehicle_id) REFERENCES vehicles(id)
  );
`);

// ==========================================
// SAFE DATABASE MIGRATION FUNCTION
// ==========================================

function addColumnIfMissing(table, column, definition) {
  const columns = db.prepare(
    `PRAGMA table_info(${table})`
  ).all();

  const exists = columns.some(
    item => item.name === column
  );

  if (!exists) {
    db.exec(
      `ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`
    );

    console.log(`Database updated: ${table}.${column}`);
  }
}

// ==========================================
// ADDITIONAL BOOKING COLUMNS
// ==========================================

const newBookingColumns = [
  ["address", "TEXT DEFAULT ''"],
  ["employer_business", "TEXT DEFAULT ''"],
  ["employment_status", "TEXT DEFAULT ''"],
  ["purpose", "TEXT DEFAULT ''"],
  ["destinations", "TEXT DEFAULT ''"],
  ["pickup_time", "TEXT DEFAULT ''"],
  ["rental_days", "INTEGER NOT NULL DEFAULT 1"],

  // PRIVATE UPLOADED DOCUMENT FILENAMES
  ["drivers_license_file", "TEXT DEFAULT ''"],
  ["company_id_file", "TEXT DEFAULT ''"],
  ["government_id_1_file", "TEXT DEFAULT ''"],
  ["government_id_2_file", "TEXT DEFAULT ''"],
  ["selfie_with_id_file", "TEXT DEFAULT ''"],

  ["facebook_account", "TEXT DEFAULT ''"],

  // RESERVATION FEE AND PAYMENT TRACKING
  ["reservation_fee", "INTEGER NOT NULL DEFAULT 500"],
  ["payment_status", "TEXT NOT NULL DEFAULT 'Unpaid'"],
  ["payment_date", "TEXT DEFAULT ''"],
  ["payment_reference", "TEXT DEFAULT ''"],
  ["payment_method", "TEXT DEFAULT ''"],

  // RESERVATION FEE AGREEMENT
  ["reservation_fee_agreement", "INTEGER NOT NULL DEFAULT 0"],
  ["reservation_fee_agreement_at", "TEXT DEFAULT ''"],

  // PRIVACY CONSENT
  ["privacy_consent", "INTEGER NOT NULL DEFAULT 0"],
  ["privacy_consent_at", "TEXT DEFAULT ''"],

  // CARWASH AND DELIVERY FEES
  ["carwash_fee", "INTEGER NOT NULL DEFAULT 0"],
  ["delivery_fee", "INTEGER NOT NULL DEFAULT 0"]
];

// RUN BOOKING MIGRATIONS
for (const [column, definition] of newBookingColumns) {
  addColumnIfMissing("bookings", column, definition);
}

// ==========================================
// CLIENT ACCOUNTS
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

// LINK NEW BOOKINGS TO CLIENT ACCOUNTS
// Existing bookings remain unchanged with NULL client_id.

addColumnIfMissing(
  "bookings",
  "client_id",
  "INTEGER DEFAULT NULL"
);

// INDEX FOR CLIENT BOOKING LOOKUPS
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_bookings_client_id
  ON bookings(client_id);
`);

// ==========================================
// RENTAL EXTENSION REQUESTS
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS booking_extension_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER NOT NULL,
    client_id INTEGER NOT NULL,
    current_return_date TEXT NOT NULL,
    requested_return_date TEXT NOT NULL,
    additional_charge REAL NOT NULL DEFAULT 0
      CHECK (additional_charge >= 0),
    status TEXT NOT NULL DEFAULT 'Pending'
      CHECK (status IN ('Pending', 'Approved', 'Rejected')),
    admin_note TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    reviewed_at TEXT,
    FOREIGN KEY(booking_id) REFERENCES bookings(id),
    FOREIGN KEY(client_id) REFERENCES clients(id)
  );

  CREATE INDEX IF NOT EXISTS idx_extension_booking
  ON booking_extension_requests(booking_id);

  CREATE INDEX IF NOT EXISTS idx_extension_client
  ON booking_extension_requests(client_id);

  CREATE INDEX IF NOT EXISTS idx_extension_status
  ON booking_extension_requests(status);
`);

// ==========================================
// CLIENT-ADMIN MESSAGING
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    sender_role TEXT NOT NULL
      CHECK (sender_role IN ('client', 'admin')),
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(client_id) REFERENCES clients(id)
      ON DELETE CASCADE
  );
`);

// INDEX FOR MESSAGING LOOKUPS
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_messages_client_id
  ON messages(client_id);
`);

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_messages_created_at
  ON messages(created_at);
`);

// ==========================================
// CLIENT PAYMENT SUBMISSIONS
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS payment_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    booking_id INTEGER NOT NULL,
    client_id INTEGER NOT NULL,

    amount REAL NOT NULL,
    payment_method TEXT NOT NULL,
    payment_date TEXT NOT NULL,
    reference_number TEXT DEFAULT '',

    receipt_filename TEXT NOT NULL,

    status TEXT NOT NULL DEFAULT 'Pending Verification'
      CHECK (
        status IN (
          'Pending Verification',
          'Confirmed',
          'Rejected'
        )
      ),

    admin_note TEXT DEFAULT '',
    reviewed_at TEXT DEFAULT '',

    created_at TEXT DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(booking_id) REFERENCES bookings(id),
    FOREIGN KEY(client_id) REFERENCES clients(id)
  );

  CREATE INDEX IF NOT EXISTS idx_payment_submissions_booking
  ON payment_submissions(booking_id);

  CREATE INDEX IF NOT EXISTS idx_payment_submissions_client
  ON payment_submissions(client_id);

  CREATE INDEX IF NOT EXISTS idx_payment_submissions_status
  ON payment_submissions(status);
`);

// ==========================================
// RENTAL EXTENSION PAYMENT SUBMISSIONS
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS extension_payment_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    extension_request_id INTEGER NOT NULL,
    booking_id INTEGER NOT NULL,
    client_id INTEGER NOT NULL,

    amount REAL NOT NULL CHECK (amount > 0),
    payment_method TEXT NOT NULL,
    payment_date TEXT NOT NULL,
    reference_number TEXT DEFAULT '',

    receipt_filename TEXT NOT NULL,

    status TEXT NOT NULL DEFAULT 'Pending Verification'
      CHECK (
        status IN (
          'Pending Verification',
          'Confirmed',
          'Rejected'
        )
      ),

    admin_note TEXT DEFAULT '',
    reviewed_at TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(extension_request_id)
      REFERENCES booking_extension_requests(id),

    FOREIGN KEY(booking_id)
      REFERENCES bookings(id),

    FOREIGN KEY(client_id)
      REFERENCES clients(id)
  );

  CREATE INDEX IF NOT EXISTS idx_extension_payments_request
  ON extension_payment_submissions(extension_request_id);

  CREATE INDEX IF NOT EXISTS idx_extension_payments_booking
  ON extension_payment_submissions(booking_id);

  CREATE INDEX IF NOT EXISTS idx_extension_payments_client
  ON extension_payment_submissions(client_id);

  CREATE INDEX IF NOT EXISTS idx_extension_payments_status
  ON extension_payment_submissions(status);
`);

// ==========================================
// ADD SAMPLE VEHICLES ONLY IF TABLE IS EMPTY
// ==========================================

const count = db.prepare(
  "SELECT COUNT(*) AS total FROM vehicles"
).get().total;

if (count === 0) {
  const insert = db.prepare(`
    INSERT INTO vehicles (
      name,
      category,
      seats,
      transmission,
      rate,
      rate_unit,
      image,
      description
    )
    VALUES (
      @name,
      @category,
      @seats,
      @transmission,
      @rate,
      @rate_unit,
      @image,
      @description
    )
  `);

  const seedVehicles = [
    {
      name: "Toyota Wigo G Silver",
      category: "Hatchback",
      seats: 5,
      transmission: "Automatic",
      rate: 1300,
      rate_unit: "day",
      image: "",
      description: "Compact and economical for city trips."
    },
    {
      name: "Toyota Vios XLE",
      category: "Sedan",
      seats: 5,
      transmission: "Automatic",
      rate: 1400,
      rate_unit: "day",
      image: "",
      description: "Comfortable sedan for business and family travel."
    },
    {
      name: "Mitsubishi Mirage G4",
      category: "Sedan",
      seats: 5,
      transmission: "Automatic",
      rate: 1400,
      rate_unit: "day",
      image: "",
      description: "Practical and fuel-efficient sedan."
    },
    {
      name: "Toyota Avanza",
      category: "MPV",
      seats: 7,
      transmission: "Automatic",
      rate: 1800,
      rate_unit: "day",
      image: "",
      description: "Room for family and friends."
    },
    {
      name: "Mitsubishi Xpander GLS",
      category: "MPV",
      seats: 7,
      transmission: "Automatic",
      rate: 1000,
      rate_unit: "12 hours",
      image: "",
      description: "Spacious option for group trips."
    },
    {
      name: "Toyota Commuter Deluxe",
      category: "Van",
      seats: 15,
      transmission: "Manual",
      rate: 3000,
      rate_unit: "day",
      image: "",
      description: "Ideal for larger groups and business transport."
    },
    {
      name: "Nissan NV350 Urvan",
      category: "Van",
      seats: 15,
      transmission: "Manual",
      rate: 1300,
      rate_unit: "day",
      image: "/images/nissan-van.jpg",
      description: "Comfortable passenger van."
    },
    {
      name: "Mitsubishi Strada Triton",
      category: "Pickup",
      seats: 5,
      transmission: "Automatic",
      rate: 2500,
      rate_unit: "day",
      image: "/images/strada-triton.jpg",
      description: "Versatile pickup for work and travel."
    }
  ];

  const insertVehicles = db.transaction(items => {
    for (const item of items) {
      insert.run(item);
    }
  });

  insertVehicles(seedVehicles);

  console.log("Sample vehicles added.");
}
// ==========================================
// BOOKING TRASH AND DELETED HISTORY
// ==========================================

// Add Trash columns to existing bookings
addColumnIfMissing(
  "bookings",
  "deleted_at",
  "TEXT DEFAULT NULL"
);

addColumnIfMissing(
  "bookings",
  "deleted_by",
  "TEXT DEFAULT ''"
);

// Record every Trash and Restore action
db.exec(`
  CREATE TABLE IF NOT EXISTS booking_trash_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER NOT NULL,
    action TEXT NOT NULL
      CHECK (action IN ('Trashed', 'Restored')),
    admin_name TEXT DEFAULT 'Admin',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (booking_id) REFERENCES bookings(id)
  );

  CREATE INDEX IF NOT EXISTS idx_booking_trash_history_booking
  ON booking_trash_history(booking_id);

  CREATE INDEX IF NOT EXISTS idx_bookings_deleted_at
  ON bookings(deleted_at);
`);

console.log("Booking Trash and History system ready.");



// ==========================================
// ADMIN-MANAGED MANUAL BOOKINGS
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS manual_bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    customer_name TEXT NOT NULL,
    phone TEXT DEFAULT '',

    vehicle_id INTEGER NOT NULL,

    pickup_date TEXT NOT NULL,
    pickup_time TEXT DEFAULT NULL,

    return_date TEXT NOT NULL,
    return_time TEXT DEFAULT NULL,

    booking_source TEXT NOT NULL DEFAULT 'Walk-in'
      CHECK (
        booking_source IN (
          'Walk-in',
          'Phone',
          'Facebook',
          'Company'
        )
      ),

    status TEXT NOT NULL DEFAULT 'Confirmed'
      CHECK (
        status IN (
          'Confirmed',
          'Completed',
          'Cancelled'
        )
      ),

    notes TEXT DEFAULT '',

    created_at TEXT DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(vehicle_id) REFERENCES vehicles(id)
  );

  CREATE INDEX IF NOT EXISTS idx_manual_bookings_vehicle
  ON manual_bookings(vehicle_id);

  CREATE INDEX IF NOT EXISTS idx_manual_bookings_dates
  ON manual_bookings(pickup_date, return_date);

  CREATE INDEX IF NOT EXISTS idx_manual_bookings_status
  ON manual_bookings(status);

`);

// ==========================================
// MANUAL RESERVATION ATTACHMENTS
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS manual_booking_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    manual_booking_id INTEGER NOT NULL,

    category TEXT NOT NULL CHECK (
      category IN (
        'customer_documents',
        'payment_receipts',
        'vehicle_photos',
        'agreements',
        'other_files'
      )
    ),

    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    file_path TEXT NOT NULL,

    uploaded_at TEXT DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(manual_booking_id)
      REFERENCES manual_bookings(id)
      ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_manual_attachments_booking
  ON manual_booking_attachments(manual_booking_id);

  CREATE INDEX IF NOT EXISTS idx_manual_attachments_category
  ON manual_booking_attachments(category);
`);

console.log("Manual reservation attachments system ready.");

// ==========================================
// SAFE DATABASE MIGRATION
// ADD TIME COLUMNS TO EXISTING TABLES
// ==========================================

const manualBookingColumns = db
  .prepare("PRAGMA table_info(manual_bookings)")
  .all()
  .map(column => column.name);

if (!manualBookingColumns.includes("pickup_time")) {
  db.exec(`
    ALTER TABLE manual_bookings
    ADD COLUMN pickup_time TEXT DEFAULT NULL
  `);
}

if (!manualBookingColumns.includes("rental_amount")) {
  db.exec(`
    ALTER TABLE manual_bookings
    ADD COLUMN rental_amount REAL NOT NULL DEFAULT 0
  `);

  console.log("Database updated: manual_bookings.rental_amount");
}

if (!manualBookingColumns.includes("return_time")) {
  db.exec(`
    ALTER TABLE manual_bookings
    ADD COLUMN return_time TEXT DEFAULT NULL
  `);
}

console.log("Manual booking system ready.");


// ==========================================
// BOOKING FEE SETTINGS
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS booking_fee_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    reservation_fee INTEGER NOT NULL DEFAULT 500,
    sedan_carwash INTEGER NOT NULL DEFAULT 150,
    hatchback_carwash INTEGER NOT NULL DEFAULT 150,
    mpv_carwash INTEGER NOT NULL DEFAULT 200,
    van_carwash INTEGER NOT NULL DEFAULT 300,
    pickup_carwash INTEGER NOT NULL DEFAULT 250,
    delivery_fee INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

db.prepare(`
  INSERT OR IGNORE INTO booking_fee_settings (id)
  VALUES (1)
`).run();

console.log("Booking fee settings ready.");

// ==========================================
// FINANCIAL MANAGEMENT SYSTEM
// ADMIN INCOME AND EXPENSE RECORDS
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS financial_income (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    transaction_date TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT DEFAULT '',
    amount REAL NOT NULL CHECK (amount > 0),

    payment_method TEXT NOT NULL
      CHECK (payment_method IN ('Cash', 'GCash')),

    vehicle_id INTEGER DEFAULT NULL,
    notes TEXT DEFAULT '',

    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(vehicle_id)
      REFERENCES vehicles(id)
      ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS financial_expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    transaction_date TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT DEFAULT '',
    amount REAL NOT NULL CHECK (amount > 0),

    payment_method TEXT NOT NULL
      CHECK (payment_method IN ('Cash', 'GCash')),

    vehicle_id INTEGER DEFAULT NULL,
    notes TEXT DEFAULT '',

    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(vehicle_id)
      REFERENCES vehicles(id)
      ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_financial_income_date
  ON financial_income(transaction_date);

  CREATE INDEX IF NOT EXISTS idx_financial_income_payment
  ON financial_income(payment_method);

  CREATE INDEX IF NOT EXISTS idx_financial_income_vehicle
  ON financial_income(vehicle_id);

  CREATE INDEX IF NOT EXISTS idx_financial_expenses_date
  ON financial_expenses(transaction_date);

  CREATE INDEX IF NOT EXISTS idx_financial_expenses_payment
  ON financial_expenses(payment_method);

  CREATE INDEX IF NOT EXISTS idx_financial_expenses_vehicle
  ON financial_expenses(vehicle_id);
`);

console.log("Financial Management database ready.");

 // ==========================================
 // FINANCIAL OPENING BALANCE SETTINGS
 // CASH AND GCASH
 // ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS financial_opening_balances (
    id INTEGER PRIMARY KEY CHECK (id = 1),

    opening_date TEXT NOT NULL,

    cash_balance REAL NOT NULL DEFAULT 0
      CHECK (cash_balance >= 0),

    gcash_balance REAL NOT NULL DEFAULT 0
      CHECK (gcash_balance >= 0),

    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

console.log("Financial Opening Balance settings ready.");

// ==========================================
// VEHICLE SALARY CONTRIBUTION SETTINGS
// MONTHLY PERCENTAGE PER VEHICLE
// ==========================================

db.exec(`
  CREATE TABLE IF NOT EXISTS financial_salary_percentages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    salary_month TEXT NOT NULL,
    vehicle_id INTEGER NOT NULL,

    percentage REAL NOT NULL DEFAULT 0
      CHECK (percentage >= 0 AND percentage <= 100),

    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,

    UNIQUE(salary_month, vehicle_id),

    FOREIGN KEY(vehicle_id)
      REFERENCES vehicles(id)
      ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_salary_percentages_month
  ON financial_salary_percentages(salary_month);

  CREATE INDEX IF NOT EXISTS idx_salary_percentages_vehicle
  ON financial_salary_percentages(vehicle_id);
`);

console.log("Vehicle Salary Contribution system ready.");

// ==========================================
// DATABASE READY
// ==========================================

console.log("Ibrahim Transport database ready.");

module.exports = db;
