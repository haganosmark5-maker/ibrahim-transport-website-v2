
require("dotenv").config();

const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const helmet = require("helmet");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const db = require("./database/db");

const app = express();
const PORT = process.env.PORT || 3000;

if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

if (process.env.NODE_ENV === "production" && !process.env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET must be set in production.");
}

if (!process.env.SESSION_SECRET) {
  console.warn("WARNING: Set SESSION_SECRET in your .env file before deployment.");
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));


app.use(session({
  store: new SQLiteStore({
    db: "sessions.db",
    dir: process.env.DATA_DIR || path.join(__dirname, "database")
  }),
  secret: process.env.SESSION_SECRET || "development-only-change-me",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 8
  }
}));


const frontendPath = path.join(__dirname, "..", "frontend");
const adminPath = path.join(__dirname, "..", "admin");

const uploadDir = process.env.DATA_DIR
  ? path.join(process.env.DATA_DIR, "private-uploads")
  : path.join(__dirname, "private-uploads");

// PUBLIC VEHICLE PHOTO FOLDER
const vehicleImageDir = path.join(
  __dirname,
  "..",
  "frontend",
  "uploads",
  "vehicles"
);

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

if (!fs.existsSync(vehicleImageDir)) {
  fs.mkdirSync(vehicleImageDir, { recursive: true });
}


// ==========================================
// PRIVATE FILE UPLOADS
// ==========================================

const storage = multer.diskStorage({
  destination: (req, file, callback) => {
    callback(null, uploadDir);
  },

  filename: (req, file, callback) => {
    const extension = {
      "image/jpeg": ".jpg",
      "image/png": ".png",
      "image/webp": ".webp"
    }[file.mimetype];

    if (!extension) {
      return callback(new Error("Only JPG, PNG and WEBP files are allowed."));
    }

    callback(null, `${Date.now()}-${crypto.randomUUID()}${extension}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 5
  },
  fileFilter: (req, file, callback) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];

    if (!allowed.includes(file.mimetype)) {
      return callback(new Error("Only JPG, PNG and WEBP files are allowed."));
    }

    callback(null, true);
  }
});

const bookingUploads = upload.fields([
  { name: "drivers_license", maxCount: 1 },
  { name: "company_id", maxCount: 1 },
  { name: "government_id_1", maxCount: 1 },
  { name: "government_id_2", maxCount: 1 },
  { name: "selfie_with_id", maxCount: 1 }
]);


// ==========================================
// MANUAL RESERVATION ATTACHMENT UPLOADS
// ==========================================

const manualBookingStorage = multer.diskStorage({
  destination: (req, file, callback) => {
    callback(null, uploadDir);
  },

  filename: (req, file, callback) => {
    const extensions = {
      "image/jpeg": ".jpg",
      "image/png": ".png",
      "image/webp": ".webp",
      "application/pdf": ".pdf"
    };

    const extension = extensions[file.mimetype];

    if (!extension) {
      return callback(
        new Error("Only JPG, PNG, WEBP and PDF files are allowed.")
      );
    }

    callback(
      null,
      `${Date.now()}-${crypto.randomUUID()}${extension}`
    );
  }
});

const manualBookingUpload = multer({
  storage: manualBookingStorage,

  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 25
  },

  fileFilter: (req, file, callback) => {
    const allowedImages = [
      "image/jpeg",
      "image/png",
      "image/webp"
    ];

    const allowedDocuments = [
      ...allowedImages,
      "application/pdf"
    ];

    const imageOnlyFields = [
      "vehicle_photos"
    ];

    const allowedFields = [
      "customer_documents",
      "payment_receipts",
      "vehicle_photos",
      "agreements",
      "other_files"
    ];

    if (!allowedFields.includes(file.fieldname)) {
      return callback(
        new Error("Invalid attachment category.")
      );
    }

    if (
      imageOnlyFields.includes(file.fieldname) &&
      !allowedImages.includes(file.mimetype)
    ) {
      return callback(
        new Error("Vehicle pictures must be JPG, PNG or WEBP.")
      );
    }

    if (!allowedDocuments.includes(file.mimetype)) {
      return callback(
        new Error("Only JPG, PNG, WEBP and PDF files are allowed.")
      );
    }

    callback(null, true);
  }
}).fields([
  { name: "customer_documents", maxCount: 5 },
  { name: "payment_receipts", maxCount: 5 },
  { name: "vehicle_photos", maxCount: 5 },
  { name: "agreements", maxCount: 5 },
  { name: "other_files", maxCount: 5 }
]);


function deletePrivateFile(filename) {
  if (!filename) return;

  const safeName = path.basename(filename);
  const filePath = path.join(uploadDir, safeName);

  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

// ==========================================
// SAVE MANUAL RESERVATION ATTACHMENTS
// ==========================================

function saveManualBookingAttachments(reservationId, files) {
  const insertAttachment = db.prepare(`
    INSERT INTO manual_booking_attachments (
      manual_booking_id,
      category,
      original_name,
      stored_name,
      mime_type,
      file_size,
      file_path
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const saveAttachments = db.transaction(() => {
    for (const [category, categoryFiles] of Object.entries(files || {})) {
      for (const file of categoryFiles) {
        insertAttachment.run(
          reservationId,
          category,
          path.basename(file.originalname),
          file.filename,
          file.mimetype,
          file.size,
          file.filename
        );
      }
    }
  });

  saveAttachments();
}

// ==========================================
// CLEAN UP UPLOADED FILES IF SAVE FAILS
// ==========================================

function deleteManualBookingUploads(files) {
  for (const categoryFiles of Object.values(files || {})) {
    for (const file of categoryFiles) {
      deletePrivateFile(file.filename);
    }
  }
}


function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) return next();

  if (req.path.startsWith("/api/")) {
    return res.status(401).json({
      error: "Please log in as admin."
    });
  }

  return res.redirect("/admin/login.html");
}

function requireClient(req, res, next) {
  if (req.session && req.session.clientId) {
    return next();
  }

  return res.status(401).json({
    error: "Please log in to your client account."
  });
}

// ==========================================
// PUBLIC VEHICLE PHOTO UPLOADS
// ==========================================

const vehicleImageStorage = multer.diskStorage({
  destination: (req, file, callback) => {
    callback(null, vehicleImageDir);
  },

  filename: (req, file, callback) => {
    const extension = {
      "image/jpeg": ".jpg",
      "image/png": ".png",
      "image/webp": ".webp"
    }[file.mimetype];

    if (!extension) {
      return callback(
        new Error("Only JPG, PNG and WEBP files are allowed.")
      );
    }

    callback(
      null,
      `${Date.now()}-${crypto.randomUUID()}${extension}`
    );
  }
});

const vehicleImageUpload = multer({
  storage: vehicleImageStorage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter: (req, file, callback) => {
    const allowed = [
      "image/jpeg",
      "image/png",
      "image/webp"
    ];

    if (!allowed.includes(file.mimetype)) {
      return callback(
        new Error("Only JPG, PNG and WEBP files are allowed.")
      );
    }

    callback(null, true);
  }
});

// ==========================================
// PRESERVE ADMIN AND CLIENT LOGIN SESSIONS
// ==========================================

function regenerateSessionPreservingAuth(
  req,
  authKey,
  authValue,
  callback
) {
  const otherKey = authKey === "isAdmin"
    ? "clientId"
    : "isAdmin";

  const otherValue = req.session[otherKey];

  req.session.regenerate(err => {
    if (err) return callback(err);

    if (otherValue !== undefined) {
      req.session[otherKey] = otherValue;
    }

    req.session[authKey] = authValue;

    req.session.save(callback);
  });
}

function isValidDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(value + "T00:00:00Z");

  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}



function hasApprovedConflict(
  vehicleId,
  pickupDate,
  returnDate,
  excludeId = 0,
  excludeManualId = 0,
  pickupTime = null,
  returnTime = null
) {
  // Check approved website bookings.
  // Keep existing online booking rules unchanged.
  const websiteConflict = db.prepare(`
    SELECT id
    FROM bookings
    WHERE vehicle_id = ?
      AND status = 'Approved'
      AND deleted_at IS NULL
      AND id != ?
      AND pickup_date < ?
      AND return_date > ?
    LIMIT 1
  `).get(
    vehicleId,
    excludeId,
    returnDate,
    pickupDate
  );

  if (websiteConflict) {
    return websiteConflict;
  }

  // Check confirmed manual reservations using exact date and time.
  let manualConflict;

  if (pickupTime && returnTime) {
    manualConflict = db.prepare(`
      SELECT id
      FROM manual_bookings
      WHERE vehicle_id = ?
        AND status = 'Confirmed'
        AND id != ?
        AND datetime(
          pickup_date || ' ' ||
          COALESCE(NULLIF(pickup_time, ''), '00:00')
        ) < datetime(?)
        AND datetime(
          return_date || ' ' ||
          COALESCE(NULLIF(return_time, ''), '00:00')
        ) > datetime(?)
      LIMIT 1
    `).get(
      vehicleId,
      excludeManualId,
      `${returnDate} ${returnTime}`,
      `${pickupDate} ${pickupTime}`
    );
  } else {
    // Keep date-based behavior for existing callers.
    manualConflict = db.prepare(`
      SELECT id
      FROM manual_bookings
      WHERE vehicle_id = ?
        AND status = 'Confirmed'
        AND id != ?
        AND pickup_date < ?
        AND return_date > ?
      LIMIT 1
    `).get(
      vehicleId,
      excludeManualId,
      returnDate,
      pickupDate
    );
  }

  return manualConflict || null;
}



// ==========================================
// CLIENT REGISTRATION
// ==========================================

app.post("/api/client/register", async (req, res) => {
  try {
    const fullName = String(req.body.full_name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!fullName || !email || !password) {
      return res.status(400).json({
        error: "Please complete all registration fields."
      });
    }

    if (fullName.length > 100) {
      return res.status(400).json({
        error: "Name must be 100 characters or fewer."
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150) {
      return res.status(400).json({
        error: "Please enter a valid email address."
      });
    }

    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        error: "Password must be at least 8 characters and no more than 72 bytes."
      });
    }

    const existing = db.prepare(
      "SELECT id FROM clients WHERE email = ?"
    ).get(email);

    if (existing) {
      return res.status(409).json({
        error: "This email is already registered."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const result = db.prepare(`
      INSERT INTO clients (full_name, email, password_hash)
      VALUES (?, ?, ?)
    `).run(fullName, email, passwordHash);

    regenerateSessionPreservingAuth(
  req,
  "clientId",
  Number(result.lastInsertRowid),
  saveError => {
    if (saveError) {
      return res.status(500).json({
        error: "Account created. Please log in."
      });
    }

    res.status(201).json({
      message: "Account created successfully.",
      client: {
        id: Number(result.lastInsertRowid),
        full_name: fullName,
        email
      }
    });
  }
);

  } catch (error) {
    console.error("Client registration error:", error);

    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({
        error: "This email is already registered."
      });
    }

    res.status(500).json({
      error: "Unable to create your account right now."
    });
  }
});

// ==========================================
// CLIENT LOGIN
// ==========================================

app.post("/api/client/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    const client = db.prepare(`
      SELECT id, full_name, email, password_hash
      FROM clients
      WHERE email = ?
    `).get(email);

    if (!client) {
      return res.status(401).json({
        error: "Incorrect email or password."
      });
    }

    const validPassword = await bcrypt.compare(
      password,
      client.password_hash
    );

    if (!validPassword) {
      return res.status(401).json({
        error: "Incorrect email or password."
      });
    }

    regenerateSessionPreservingAuth(
      req,
      "clientId",
      client.id,
      saveError => {
        if (saveError) {
          return res.status(500).json({
            error: "Could not save your login session."
          });
        }

        res.json({
          message: "Login successful.",
          client: {
            id: client.id,
            full_name: client.full_name,
            email: client.email
          }
        });
      }
    );

  } catch (error) {
    console.error("Client login error:", error);

    res.status(500).json({
      error: "Unable to log in right now."
    });
  }
});

// ==========================================
// GET LOGGED-IN CLIENT
// ==========================================

app.get("/api/client/me", requireClient, (req, res) => {
  const client = db.prepare(`
    SELECT id, full_name, email, created_at
    FROM clients
    WHERE id = ?
  `).get(req.session.clientId);

  if (!client) {
    return res.status(401).json({
      error: "Client account not found."
    });
  }

  res.json(client);
});

// ==========================================
// CLIENT LOGOUT
// ==========================================

app.post("/api/client/logout", requireClient, (req, res) => {
  delete req.session.clientId;

  req.session.save(err => {
    if (err) {
      return res.status(500).json({
        error: "Could not log out."
      });
    }

    res.json({
      message: "Logged out successfully."
    });
  });
});


// ==========================================
// CLIENT VIEW OWN BOOKINGS
// ==========================================

app.get("/api/client/bookings", requireClient, (req, res) => {
  const bookings = db.prepare(`
    SELECT
      b.id,
      b.vehicle_id,
      v.name AS vehicle_name,
      v.category AS vehicle_category,
            v.seats AS vehicle_seats,
      v.transmission,
      v.rate AS vehicle_rate,
      v.rate_unit AS vehicle_rate_unit,
      b.pickup_date,
      b.pickup_time,
      b.return_date,
      b.rental_days,
      b.pickup_location,
      b.rental_type,
      b.status,

      b.reservation_fee,
      b.carwash_fee,
      b.delivery_fee,

      b.payment_status,
      b.payment_date,
      b.payment_method,
      b.payment_reference,
      b.created_at

    FROM bookings b
    JOIN vehicles v ON v.id = b.vehicle_id
    WHERE b.client_id = ?
    ORDER BY b.created_at DESC
  `).all(req.session.clientId);

  res.json(bookings);
});


 // ==========================================
 // CLIENT RENTAL EXTENSION REQUESTS
 // ==========================================

app.get("/api/client/extension-requests", requireClient, (req, res) => {
  const requests = db.prepare(`
    SELECT
      er.*,
      b.return_date AS booking_return_date,
      v.name AS vehicle_name
    FROM booking_extension_requests er
    JOIN bookings b ON b.id = er.booking_id
    JOIN vehicles v ON v.id = b.vehicle_id
    WHERE er.client_id = ?
    ORDER BY er.created_at DESC
  `).all(req.session.clientId);

  res.json(requests);
});

app.post("/api/client/bookings/:id/extension-requests", requireClient, (req, res) => {
  const bookingId = Number(req.params.id);
  const requestedDate = req.body?.requested_return_date;

  if (!Number.isInteger(bookingId) || bookingId <= 0) {
    return res.status(400).json({
      error: "Invalid booking ID."
    });
  }

  if (!isValidDate(requestedDate)) {
    return res.status(400).json({
      error: "Please select a valid return date."
    });
  }

  const booking = db.prepare(`
    SELECT id, return_date, status
    FROM bookings
    WHERE id = ? AND client_id = ?
  `).get(bookingId, req.session.clientId);

  if (!booking) {
    return res.status(404).json({
      error: "Booking not found in your account."
    });
  }

  if (booking.status !== "Approved") {
    return res.status(400).json({
      error: "Only approved bookings can request an extension."
    });
  }

  if (requestedDate <= booking.return_date) {
    return res.status(400).json({
      error: "The new return date must be later than your current return date."
    });
  }

  const pendingRequest = db.prepare(`
    SELECT id
    FROM booking_extension_requests
    WHERE booking_id = ? AND status = 'Pending'
  `).get(bookingId);

  if (pendingRequest) {
    return res.status(409).json({
      error: "You already have a pending extension request for this booking."
    });
  }

  const result = db.prepare(`
    INSERT INTO booking_extension_requests (
      booking_id,
      client_id,
      current_return_date,
      requested_return_date
    )
    VALUES (?, ?, ?, ?)
  `).run(
    bookingId,
    req.session.clientId,
    booking.return_date,
    requestedDate
  );

  res.status(201).json({
    message: "Your extension request has been submitted for admin approval.",
    requestId: result.lastInsertRowid
  });
});
// ==========================================
// CLIENT RENTAL EXTENSION PAYMENT SUBMISSIONS
// SEPARATE FROM RESERVATION FEE PAYMENTS
// ==========================================

// CLIENT: VIEW OWN EXTENSION PAYMENTS
app.get(
  "/api/client/extension-payment-submissions",
  requireClient,
  (req, res) => {
    const submissions = db.prepare(`
      SELECT
        eps.id,
        eps.extension_request_id,
        eps.booking_id,
        eps.amount,
        eps.payment_method,
        eps.payment_date,
        eps.reference_number,
        eps.status,
        eps.admin_note,
        eps.reviewed_at,
        eps.created_at,

        er.requested_return_date,
        er.additional_charge,
        er.status AS extension_status,

        v.name AS vehicle_name

      FROM extension_payment_submissions eps
      JOIN booking_extension_requests er
        ON er.id = eps.extension_request_id
      JOIN bookings b
        ON b.id = eps.booking_id
      JOIN vehicles v
        ON v.id = b.vehicle_id

      WHERE eps.client_id = ?

      ORDER BY eps.created_at DESC
    `).all(req.session.clientId);

    res.json(submissions);
  }
);

// CLIENT: CHECK EXTENSION OWNERSHIP AND APPROVAL
function checkClientExtensionPayment(req, res, next) {
  const extensionRequestId = Number(req.params.extensionRequestId);

  if (
    !Number.isInteger(extensionRequestId) ||
    extensionRequestId <= 0
  ) {
    return res.status(400).json({
      error: "Invalid extension request ID."
    });
  }

  const extensionRequest = db.prepare(`
    SELECT
      er.id,
      er.booking_id,
      er.client_id,
      er.additional_charge,
      er.status,
      b.status AS booking_status

    FROM booking_extension_requests er
    JOIN bookings b ON b.id = er.booking_id

    WHERE er.id = ?
      AND er.client_id = ?
      AND b.client_id = ?
  `).get(
    extensionRequestId,
    req.session.clientId,
    req.session.clientId
  );

  if (!extensionRequest) {
    return res.status(404).json({
      error: "Extension request not found in your account."
    });
  }

  if (extensionRequest.status !== "Approved") {
    return res.status(400).json({
      error: "Only approved extension requests can receive payment."
    });
  }

  if (Number(extensionRequest.additional_charge) <= 0) {
    return res.status(400).json({
      error: "There is no additional charge to pay for this extension."
    });
  }

  if (extensionRequest.booking_status !== "Approved") {
    return res.status(400).json({
      error: "The related booking is not currently approved."
    });
  }

  const existingPayment = db.prepare(`
    SELECT id
    FROM extension_payment_submissions
    WHERE extension_request_id = ?
      AND client_id = ?
      AND status IN ('Pending Verification', 'Confirmed')
    LIMIT 1
  `).get(extensionRequestId, req.session.clientId);

  if (existingPayment) {
    return res.status(409).json({
      error: "A payment for this extension is already pending verification or confirmed."
    });
  }

  req.extensionPaymentRequest = extensionRequest;
  next();
}

// CLIENT: SUBMIT EXTENSION PAYMENT AND RECEIPT
app.post(
  "/api/client/extension-requests/:extensionRequestId/payment-submissions",
  requireClient,
  checkClientExtensionPayment,
  (req, res, next) => {
    upload.single("receipt")(req, res, error => {
      if (error) {
        return res.status(400).json({
          error: error.message || "Receipt upload failed."
        });
      }

      next();
    });
  },
  (req, res) => {
    const receipt = req.file;
    const extensionRequest = req.extensionPaymentRequest;

    const cleanup = () => {
      if (receipt) {
        deletePrivateFile(receipt.filename);
      }
    };

    try {
      if (!receipt) {
        return res.status(400).json({
          error: "Please upload your extension payment receipt."
        });
      }

      const amount = Number(req.body.amount);
      const paymentMethod = String(req.body.payment_method || "");
      const paymentDate = String(req.body.payment_date || "");
      const referenceNumber = String(
        req.body.reference_number || ""
      ).trim();

      const allowedMethods = [
        "GCash",
        "Bank Transfer",
        "Cash"
      ];

      if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        amount !== Number(extensionRequest.additional_charge)
      ) {
        cleanup();

        return res.status(400).json({
          error: `Please enter the exact approved extension charge of ₱${extensionRequest.additional_charge}.`
        });
      }

      if (!allowedMethods.includes(paymentMethod)) {
        cleanup();

        return res.status(400).json({
          error: "Please select a valid payment method."
        });
      }

      if (!isValidDate(paymentDate)) {
        cleanup();

        return res.status(400).json({
          error: "Please enter a valid payment date."
        });
      }

      if (referenceNumber.length > 100) {
        cleanup();

        return res.status(400).json({
          error: "Reference number must be 100 characters or fewer."
        });
      }

      // Recheck payment status before saving.
      const existingPayment = db.prepare(`
        SELECT id
        FROM extension_payment_submissions
        WHERE extension_request_id = ?
          AND client_id = ?
          AND status IN ('Pending Verification', 'Confirmed')
        LIMIT 1
      `).get(
        extensionRequest.id,
        req.session.clientId
      );

      if (existingPayment) {
        cleanup();

        return res.status(409).json({
          error: "A payment for this extension is already pending verification or confirmed."
        });
      }

      const result = db.prepare(`
        INSERT INTO extension_payment_submissions (
          extension_request_id,
          booking_id,
          client_id,
          amount,
          payment_method,
          payment_date,
          reference_number,
          receipt_filename
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        extensionRequest.id,
        extensionRequest.booking_id,
        req.session.clientId,
        amount,
        paymentMethod,
        paymentDate,
        referenceNumber,
        receipt.filename
      );

      res.status(201).json({
        message: "Extension payment receipt submitted. Please wait for admin verification.",
        submission_id: Number(result.lastInsertRowid),
        status: "Pending Verification"
      });

    } catch (error) {
      console.error("Extension payment submission error:", error);
      cleanup();

      res.status(500).json({
        error: "Unable to submit extension payment right now."
      });
    }
  }
);
// ==========================================
// CLIENT PAYMENT SUBMISSION
// RESERVATION FEE ONLY
// ==========================================

// Check booking ownership before accepting a receipt upload.
function checkClientPaymentBooking(req, res, next) {
  const bookingId = Number(req.params.id);

  if (!Number.isInteger(bookingId) || bookingId <= 0) {
    return res.status(400).json({
      error: "Invalid booking ID."
    });
  }

  const booking = db.prepare(`
    SELECT id, client_id, reservation_fee, payment_status, status
    FROM bookings
    WHERE id = ? AND client_id = ?
  `).get(bookingId, req.session.clientId);

  if (!booking) {
    return res.status(404).json({
      error: "Booking not found in your account."
    });
  }

  if (booking.payment_status === "Paid") {
    return res.status(400).json({
      error: "This booking is already marked as paid."
    });
  }

  if (booking.status === "Rejected") {
    return res.status(400).json({
      error: "Payment cannot be submitted for a rejected booking."
    });
  }

  const pending = db.prepare(`
    SELECT id
    FROM payment_submissions
    WHERE booking_id = ?
      AND client_id = ?
      AND status = 'Pending Verification'
    LIMIT 1
  `).get(booking.id, req.session.clientId);

  if (pending) {
    return res.status(409).json({
      error: "You already have a payment waiting for admin verification."
    });
  }

  req.paymentBooking = booking;
  next();
}

app.post(
  "/api/client/bookings/:id/payment-submissions",
  requireClient,
  checkClientPaymentBooking,
  (req, res, next) => {
    upload.single("receipt")(req, res, error => {
      if (error) {
        return res.status(400).json({
          error: error.message || "Receipt upload failed."
        });
      }

      next();
    });
  },
  (req, res) => {
    const receipt = req.file;
    const booking = req.paymentBooking;

    const cleanup = () => {
      if (receipt) deletePrivateFile(receipt.filename);
    };

    try {
      if (!receipt) {
        return res.status(400).json({
          error: "Please upload your payment receipt."
        });
      }

      const amount = Number(req.body.amount);
      const paymentMethod = String(req.body.payment_method || "");
      const paymentDate = String(req.body.payment_date || "");
      const referenceNumber = String(
        req.body.reference_number || ""
      ).trim();

      const allowedMethods = [
        "GCash",
        "Bank Transfer",
        "Cash"
      ];

      if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        amount !== Number(booking.reservation_fee)
      ) {
        cleanup();

        return res.status(400).json({
          error: `Please enter the exact reservation fee of ₱${booking.reservation_fee}.`
        });
      }

      if (!allowedMethods.includes(paymentMethod)) {
        cleanup();

        return res.status(400).json({
          error: "Please select a valid payment method."
        });
      }

      if (!isValidDate(paymentDate)) {
        cleanup();

        return res.status(400).json({
          error: "Please enter a valid payment date."
        });
      }

      if (referenceNumber.length > 100) {
        cleanup();

        return res.status(400).json({
          error: "Reference number must be 100 characters or fewer."
        });
      }

      // Recheck pending submissions before inserting.
      const pending = db.prepare(`
        SELECT id
        FROM payment_submissions
        WHERE booking_id = ?
          AND client_id = ?
          AND status = 'Pending Verification'
        LIMIT 1
      `).get(booking.id, req.session.clientId);

      if (pending) {
        cleanup();

        return res.status(409).json({
          error: "You already have a payment waiting for admin verification."
        });
      }

      const result = db.prepare(`
        INSERT INTO payment_submissions (
          booking_id,
          client_id,
          amount,
          payment_method,
          payment_date,
          reference_number,
          receipt_filename
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        booking.id,
        req.session.clientId,
        amount,
        paymentMethod,
        paymentDate,
        referenceNumber,
        receipt.filename
      );

      res.status(201).json({
        message: "Payment proof submitted. Please wait for admin verification.",
        submission_id: Number(result.lastInsertRowid),
        status: "Pending Verification"
      });

    } catch (error) {
      console.error("Client payment submission error:", error);
      cleanup();

      res.status(500).json({
        error: "Unable to submit payment proof right now."
      });
    }
  }
);

// ==========================================
// CLIENT VIEW OWN PAYMENT SUBMISSIONS
// ==========================================

app.get("/api/client/payment-submissions", requireClient, (req, res) => {
  const submissions = db.prepare(`
    SELECT
      ps.id,
      ps.booking_id,
      ps.amount,
      ps.payment_method,
      ps.payment_date,
      ps.reference_number,
      ps.status,
      ps.admin_note,
      ps.reviewed_at,
      ps.created_at,
      b.payment_status AS booking_payment_status,
      b.pickup_date,
      b.return_date,
      v.name AS vehicle_name
    FROM payment_submissions ps
    JOIN bookings b ON b.id = ps.booking_id
    JOIN vehicles v ON v.id = b.vehicle_id
    WHERE ps.client_id = ?
    ORDER BY ps.created_at DESC
  `).all(req.session.clientId);

  res.json(submissions);
});

// ==========================================
// CLIENT-ADMIN MESSAGING API
// ==========================================

// CLIENT: VIEW OWN MESSAGES
app.get("/api/client/messages", requireClient, (req, res) => {
  const clientId = req.session.clientId;

  db.prepare(`
    UPDATE messages
    SET is_read = 1
    WHERE client_id = ?
      AND sender_role = 'admin'
      AND is_read = 0
  `).run(clientId);

  const messages = db.prepare(`
    SELECT id, sender_role, message, is_read, created_at
    FROM messages
    WHERE client_id = ?
    ORDER BY id ASC
    LIMIT 200
  `).all(clientId);

  res.json(messages);
});

// CLIENT: SEND MESSAGE
app.post("/api/client/messages", requireClient, (req, res) => {
  const message = String(req.body.message || "").trim();

  if (!message) {
    return res.status(400).json({ error: "Please enter a message." });
  }

  if (message.length > 2000) {
    return res.status(400).json({
      error: "Message must be 2,000 characters or fewer."
    });
  }

  const result = db.prepare(`
    INSERT INTO messages (client_id, sender_role, message)
    VALUES (?, 'client', ?)
  `).run(req.session.clientId, message);

  res.status(201).json({
    message: "Message sent successfully.",
    id: Number(result.lastInsertRowid)
  });
});


// ADMIN: VIEW ALL CLIENT CONVERSATIONS
app.get("/api/admin/messages", requireAdmin, (req, res) => {
  try {
    const conversations = db.prepare(`
      SELECT
        c.id AS client_id,
        c.full_name,
        c.email,

        (
          SELECT b.phone
          FROM bookings b
          WHERE b.client_id = c.id
            AND b.phone IS NOT NULL
            AND TRIM(b.phone) != ''
          ORDER BY b.id DESC
          LIMIT 1
        ) AS phone,

        (
          SELECT m.message
          FROM messages m
          WHERE m.client_id = c.id
          ORDER BY m.id DESC
          LIMIT 1
        ) AS last_message,

        (
          SELECT m.sender_role
          FROM messages m
          WHERE m.client_id = c.id
          ORDER BY m.id DESC
          LIMIT 1
        ) AS last_sender,

        (
          SELECT m.created_at
          FROM messages m
          WHERE m.client_id = c.id
          ORDER BY m.id DESC
          LIMIT 1
        ) AS last_message_at,

        (
          SELECT COUNT(*)
          FROM messages m
          WHERE m.client_id = c.id
            AND m.sender_role = 'client'
            AND m.is_read = 0
        ) AS unread_count

      FROM clients c

      ORDER BY
        CASE WHEN last_message_at IS NULL THEN 1 ELSE 0 END,
        last_message_at DESC,
        c.full_name ASC
    `).all();

    res.json(conversations);

  } catch (error) {
    console.error("Admin messages loading error:", error);

    res.status(500).json({
      error: "Unable to load client conversations."
    });
  }
});


// ADMIN: VIEW ONE CLIENT CONVERSATION
app.get("/api/admin/messages/:clientId", requireAdmin, (req, res) => {
  const clientId = Number(req.params.clientId);

  if (!Number.isInteger(clientId) || clientId <= 0) {
    return res.status(400).json({ error: "Invalid client ID." });
  }

  const client = db.prepare(`
    SELECT id, full_name, email
    FROM clients
    WHERE id = ?
  `).get(clientId);

  if (!client) {
    return res.status(404).json({ error: "Client account not found." });
  }

  db.prepare(`
    UPDATE messages
    SET is_read = 1
    WHERE client_id = ?
      AND sender_role = 'client'
      AND is_read = 0
  `).run(clientId);

  const messages = db.prepare(`
    SELECT id, sender_role, message, is_read, created_at
    FROM messages
    WHERE client_id = ?
    ORDER BY id ASC
    LIMIT 200
  `).all(clientId);

  res.json({ client, messages });
});

// ADMIN: REPLY TO CLIENT
app.post("/api/admin/messages/:clientId", requireAdmin, (req, res) => {
  const clientId = Number(req.params.clientId);
  const message = String(req.body.message || "").trim();

  if (!Number.isInteger(clientId) || clientId <= 0) {
    return res.status(400).json({ error: "Invalid client ID." });
  }

  if (!message) {
    return res.status(400).json({ error: "Please enter a message." });
  }

  if (message.length > 2000) {
    return res.status(400).json({
      error: "Message must be 2,000 characters or fewer."
    });
  }

  const client = db.prepare(
    "SELECT id FROM clients WHERE id = ?"
  ).get(clientId);

  if (!client) {
    return res.status(404).json({ error: "Client account not found." });
  }

  const result = db.prepare(`
    INSERT INTO messages (client_id, sender_role, message)
    VALUES (?, 'admin', ?)
  `).run(clientId, message);

  res.status(201).json({
    message: "Reply sent successfully.",
    id: Number(result.lastInsertRowid)
  });
});

// ==========================================
// PUBLIC VEHICLES
// ==========================================

app.get("/api/vehicles", (req, res) => {
  const vehicles = db.prepare(`
    SELECT *
    FROM vehicles
    ORDER BY id DESC
  `).all();

  res.json(vehicles);
});

// ==========================================
// CHECK VEHICLE AVAILABILITY
// ==========================================

app.get("/api/availability", (req, res) => {
  const vehicleId = Number(req.query.vehicle_id);
  const pickupDate = req.query.pickup_date;
  const returnDate = req.query.return_date;

  if (
    !Number.isInteger(vehicleId) ||
    vehicleId <= 0 ||
    !isValidDate(pickupDate) ||
    !isValidDate(returnDate) ||
    returnDate <= pickupDate
  ) {
    return res.status(400).json({
      error: "Please select a valid vehicle and booking dates."
    });
  }

  const vehicle = db.prepare(`
    SELECT id, name, category, seats, rate, rate_unit, available
    FROM vehicles
    WHERE id = ?
  `).get(vehicleId);

  if (!vehicle || !vehicle.available) {
    return res.json({
      available: false,
      message: "This vehicle is currently unavailable."
    });
  }

  const conflict = hasApprovedConflict(
    vehicleId,
    pickupDate,
    returnDate
  );

  const start = new Date(pickupDate + "T00:00:00Z");
  const end = new Date(returnDate + "T00:00:00Z");
  const rentalDays = Math.round((end - start) / 86400000);

  res.json({
    available: !conflict,
    message: conflict
      ? "This vehicle is already reserved for some of those dates."
      : "This vehicle is available for your selected dates.",
    vehicle,
    rental_days: rentalDays,
    estimated_total: vehicle.rate_unit === "day"
      ? rentalDays * vehicle.rate
      : null
  });
});


// ==========================================
// CUSTOMER BOOKING WITH DOCUMENT UPLOADS
// ==========================================

app.post(
  "/api/bookings",
  requireClient,
  (req, res, next) => {
    bookingUploads(req, res, error => {
      if (error) {
        return res.status(400).json({
          error: error.message || "File upload failed."
        });
      }

      next();
    });
  },
  (req, res) => {
    const files = req.files || {};

    const uploadedNames = Object.values(files)
      .flat()
      .map(file => file.filename);

    const cleanupUploads = () => {
      for (const filename of uploadedNames) {
        deletePrivateFile(filename);
      }
    };

    try {
      const {
        phone,
        address,
        employer_business,
        employment_status,
        purpose,
        destinations,
        vehicle_id,
        pickup_date,
        pickup_time,
        return_date,
        pickup_location,
        rental_type,
        facebook_account,
        reservation_fee_agreement,
        privacy_consent,
        message
      } = req.body;

      const client = db.prepare(`
        SELECT id, full_name, email
        FROM clients
        WHERE id = ?
      `).get(req.session.clientId);

      if (!client) {
        cleanupUploads();

        return res.status(401).json({
          error: "Please log in to your client account again."
        });
      }

      const name = client.full_name;
      const email = client.email;
      const contact = String(phone || "").trim();
      const vehicleId = Number(vehicle_id);

      if (
        !contact ||
        !address ||
        !purpose ||
        !destinations ||
        !pickup_location ||
        !pickup_time ||
        !pickup_date ||
        !return_date ||
        !rental_type
      ) {
        cleanupUploads();

        return res.status(400).json({
          error: "Please complete all required booking details."
        });
      }

      const requiredFiles = [
        "drivers_license",
        "government_id_1",
        "government_id_2",
        "selfie_with_id"
      ];

      for (const field of requiredFiles) {
        if (!files[field] || !files[field][0]) {
          cleanupUploads();

          return res.status(400).json({
            error: "Please upload all required customer documents."
          });
        }
      }

      if (
        reservation_fee_agreement !== "yes" ||
        privacy_consent !== "yes"
      ) {
        cleanupUploads();

        return res.status(400).json({
          error: "Please accept the required agreements."
        });
      }

      if (
        name.length > 100 ||
        contact.length > 30 ||
        email.length > 150
      ) {
        cleanupUploads();

        return res.status(400).json({
          error: "Please check your name, phone number, or email."
        });
      }

      if (
        !Number.isInteger(vehicleId) ||
        vehicleId <= 0 ||
        !isValidDate(pickup_date) ||
        !isValidDate(return_date) ||
        return_date <= pickup_date ||
        !/^\d{2}:\d{2}$/.test(pickup_time)
      ) {
        cleanupUploads();

        return res.status(400).json({
          error: "Please enter valid vehicle, date, and pickup time details."
        });
      }

      if (!["Self-drive", "With driver"].includes(rental_type)) {
        cleanupUploads();

        return res.status(400).json({
          error: "Please select a valid rental type."
        });
      }

      
      // GET VEHICLE CATEGORY FOR CARWASH FEE
      const vehicle = db.prepare(`
        SELECT id, category, available
        FROM vehicles
        WHERE id = ?
      `).get(vehicleId);

      if (!vehicle || !vehicle.available) {
        cleanupUploads();

        return res.status(400).json({
          error: "This vehicle is currently unavailable."
        });
      }

      // GET ADMIN-MANAGED BOOKING FEE SETTINGS
      const feeSettings = db.prepare(`
        SELECT *
        FROM booking_fee_settings
        WHERE id = 1
      `).get();

      if (!feeSettings) {
        cleanupUploads();

        return res.status(500).json({
          error: "Booking fee settings are unavailable."
        });
      }

      // GET CARWASH FEE BY VEHICLE CATEGORY
      const vehicleCategory = String(vehicle.category || "")
        .trim()
        .toLowerCase();

      const carwashFeeMap = {
        sedan: feeSettings.sedan_carwash,
        hatchback: feeSettings.hatchback_carwash,
        mpv: feeSettings.mpv_carwash,
        van: feeSettings.van_carwash,
        pickup: feeSettings.pickup_carwash
      };

      const carwashFee = carwashFeeMap[vehicleCategory] ?? 0;

      // GET ADMIN-DEFINED DELIVERY AND RESERVATION FEES
      const deliveryFee = feeSettings.delivery_fee;
      const reservationFee = feeSettings.reservation_fee;

      // CALCULATE RENTAL DAYS
      const start = new Date(pickup_date + "T00:00:00Z");
      const end = new Date(return_date + "T00:00:00Z");

      const calculatedDays = Math.round(
        (end - start) / 86400000
      );

      if (calculatedDays <= 0) {
        cleanupUploads();

        return res.status(400).json({
          error: "Return date must be after pickup date."
        });
      }

      // CHECK VEHICLE BOOKING CONFLICT
      if (hasApprovedConflict(vehicleId, pickup_date, return_date)) {
        cleanupUploads();

        return res.status(409).json({
          error: "Sorry, this vehicle is already reserved for those dates. Please choose another date or vehicle."
        });
      }

      const now = new Date().toISOString();

      const result = db.prepare(`
        INSERT INTO bookings (
          client_id,
          customer_name,
          phone,
          email,
          vehicle_id,
          pickup_date,
          return_date,
          pickup_location,
          rental_type,
          message,
          address,
          employer_business,
          employment_status,
          purpose,
          destinations,
          pickup_time,
          rental_days,
          drivers_license_file,
          company_id_file,
          government_id_1_file,
          government_id_2_file,
          selfie_with_id_file,
          facebook_account,
          reservation_fee,
          payment_status,
          reservation_fee_agreement,
          reservation_fee_agreement_at,
          privacy_consent,
          privacy_consent_at,
          carwash_fee,
          delivery_fee
        )
        VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?
        )
      `).run(
        client.id,
        name,
        contact,
        email,
        vehicleId,
        pickup_date,
        return_date,
        String(pickup_location).trim(),
        rental_type,
        String(message || "").trim(),
        String(address).trim(),
        String(employer_business || "").trim(),
        String(employment_status || "").trim(),
        String(purpose).trim(),
        String(destinations).trim(),
        pickup_time,
        calculatedDays,
        files.drivers_license[0].filename,
        files.company_id?.[0]?.filename || null,
        files.government_id_1[0].filename,
        files.government_id_2[0].filename,
        files.selfie_with_id[0].filename,
        String(facebook_account || "").trim(),
        reservationFee,
        "Unpaid",
        1,
        now,
        1,
        now,
        carwashFee,
        deliveryFee
      );

      console.log(
        `New booking received: #${result.lastInsertRowid} - ${name}`
      );

      console.log(
        `Booking fees: Carwash ₱${carwashFee}, Delivery ₱${deliveryFee}`
      );

      res.status(201).json({
        message: "Your booking request has been received. Our team will contact you to confirm it.",
        booking_id: result.lastInsertRowid,
        carwash_fee: carwashFee,
        delivery_fee: deliveryFee
      });

    } catch (error) {
      console.error("Booking submission error:", error);
      cleanupUploads();

      res.status(500).json({
        error: "Unable to submit your booking right now. Please try again."
      });
    }
  }
);

// ==========================================
// ADMIN LOGIN
// ==========================================

app.post("/api/admin/login", async (req, res) => {
  try {
    const username = process.env.ADMIN_USERNAME;
    const password = process.env.ADMIN_PASSWORD;

    if (!username || !password) {
      console.error("Admin credentials are missing from .env");

      return res.status(500).json({
        error: "Admin login is not configured."
      });
    }

    const submittedUser = String(req.body.username || "");
    const submittedPassword = String(req.body.password || "");

    const validUser = submittedUser === username;
    const validPassword = await bcrypt.compare(
      submittedPassword,
      await bcrypt.hash(password, 10)
    );

    if (!validUser || !validPassword) {
      return res.status(401).json({
        error: "Incorrect username or password."
      });
    }

    regenerateSessionPreservingAuth(
      req,
      "isAdmin",
      true,
      saveError => {
        if (saveError) {
          return res.status(500).json({
            error: "Could not save admin session."
          });
        }

        res.json({
          message: "Login successful."
        });
      }
    );

  } catch (error) {
    console.error("Admin login error:", error);

    res.status(500).json({
      error: "Unable to log in right now."
    });
  }
});

// ==========================================
// ADMIN LOGOUT
// ==========================================

app.post("/api/admin/logout", requireAdmin, (req, res) => {
  delete req.session.isAdmin;

  req.session.save(err => {
    if (err) {
      return res.status(500).json({
        error: "Could not log out."
      });
    }

    res.json({
      message: "Logged out."
    });
  });
});

// ==========================================
// ADMIN DASHBOARD SUMMARY
// ==========================================

app.get("/api/admin/summary", requireAdmin, (req, res) => {
  const vehicles = db.prepare(
    "SELECT COUNT(*) AS total FROM vehicles"
  ).get().total;

  const pending = db.prepare(`
    SELECT COUNT(*) AS total
    FROM bookings
    WHERE status = 'Pending'
  `).get().total;

  const active = db.prepare(`
    SELECT COUNT(*) AS total
    FROM bookings
    WHERE status = 'Approved'
  `).get().total;

  const revenue = db.prepare(`
    SELECT COALESCE(SUM(v.rate), 0) AS total
    FROM bookings b
    JOIN vehicles v ON v.id = b.vehicle_id
    WHERE b.status = 'Completed'
  `).get().total;

  const paymentSummary = db.prepare(`
    SELECT
      COALESCE(SUM(
        CASE WHEN payment_status = 'Paid'
        THEN reservation_fee ELSE 0 END
      ), 0) AS reservation_fees_collected,

      COALESCE(SUM(
        CASE WHEN payment_status = 'Paid' THEN 1 ELSE 0 END
      ), 0) AS paid_count,

      COALESCE(SUM(
        CASE WHEN payment_status = 'Unpaid' THEN 1 ELSE 0 END
      ), 0) AS unpaid_count

    FROM bookings
  `).get();

  const pendingPayments = db.prepare(`
    SELECT COUNT(*) AS total
    FROM payment_submissions
    WHERE status = 'Pending Verification'
  `).get().total;

  res.json({
    vehicles,
    pending,
    active,
    revenue,
    reservation_fees_collected: paymentSummary.reservation_fees_collected,
    paid_count: paymentSummary.paid_count,
    unpaid_count: paymentSummary.unpaid_count,
    pending_payment_submissions: pendingPayments
  });
});


 // ==========================================
 // ADMIN BOOKING FEE SETTINGS
 // ==========================================

// GET CURRENT FEE SETTINGS
app.get("/api/admin/booking-fees", requireAdmin, (req, res) => {
  const settings = db.prepare(`
    SELECT *
    FROM booking_fee_settings
    WHERE id = 1
  `).get();

  res.json(settings);
});

// UPDATE FEE SETTINGS
app.patch("/api/admin/booking-fees", requireAdmin, (req, res) => {
  const fields = [
    "reservation_fee",
    "sedan_carwash",
    "hatchback_carwash",
    "mpv_carwash",
    "van_carwash",
    "pickup_carwash",
    "delivery_fee"
  ];

  const values = {};

  for (const field of fields) {
    const value = Number(req.body[field]);

    if (
      !Number.isInteger(value) ||
      value < 0 ||
      value > 1000000
    ) {
      return res.status(400).json({
        error: `Invalid amount for ${field}.`
      });
    }

    values[field] = value;
  }

  db.prepare(`
    UPDATE booking_fee_settings
    SET
      reservation_fee = @reservation_fee,
      sedan_carwash = @sedan_carwash,
      hatchback_carwash = @hatchback_carwash,
      mpv_carwash = @mpv_carwash,
      van_carwash = @van_carwash,
      pickup_carwash = @pickup_carwash,
      delivery_fee = @delivery_fee,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = 1
  `).run(values);

  res.json({
    message: "Booking fee settings updated successfully."
  });
});

 
 // ==========================================
 // ADMIN VIEW ALL BOOKINGS
 // ==========================================

app.get("/api/admin/bookings", requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT
      b.*,
      v.name AS vehicle_name,
      v.category AS vehicle_category,
      v.seats AS vehicle_seats,
      v.rate,
      v.rate_unit
    FROM bookings b
    JOIN vehicles v ON v.id = b.vehicle_id
    WHERE b.deleted_at IS NULL
    ORDER BY b.created_at DESC
  `).all();

  res.json(rows);
});

// ==========================================
// ADMIN UPDATE BOOKING STATUS
// APPROVE / REJECT / COMPLETE
// ==========================================

app.patch("/api/admin/bookings/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body.status || "");

  const allowedStatuses = [
    "Pending",
    "Approved",
    "Rejected",
    "Completed"
  ];

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      error: "Invalid booking ID."
    });
  }

  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({
      error: "Invalid booking status."
    });
  }

  try {
    const updateBooking = db.transaction(() => {

      const booking = db.prepare(`
        SELECT
          id,
          vehicle_id,
          pickup_date,
          return_date,
          status
        FROM bookings
        WHERE id = ?
      `).get(id);

      if (!booking) {
        throw new Error("Booking not found.");
      }

      // Prevent overlapping approved bookings.
      if (status === "Approved") {

        if (
          !isValidDate(booking.pickup_date) ||
          !isValidDate(booking.return_date) ||
          booking.return_date <= booking.pickup_date
        ) {
          throw new Error("Invalid booking dates.");
        }

        const conflict = hasApprovedConflict(
          booking.vehicle_id,
          booking.pickup_date,
          booking.return_date,
          booking.id
        );

        if (conflict) {
          throw new Error(
            "This vehicle already has an approved booking during the selected dates."
          );
        }
      }

      const result = db.prepare(`
        UPDATE bookings
        SET status = ?
        WHERE id = ?
      `).run(status, id);

      if (result.changes !== 1) {
        throw new Error("Booking status could not be updated.");
      }

      return {
        id: booking.id,
        previous_status: booking.status,
        status: status
      };
    });

    const updated = updateBooking();

    return res.json({
      success: true,
      message: `Booking #${id} updated to ${status} successfully.`,
      booking: updated
    });

  } catch (error) {
    console.error("Booking status update error:", error);

    const conflictOrValidation =
      error.message.includes("already has an approved booking") ||
      error.message === "Invalid booking dates." ||
      error.message === "Booking not found.";

    return res.status(
      error.message === "Booking not found." ? 404 :
      conflictOrValidation ? 409 : 500
    ).json({
      success: false,
      error: error.message || "Unable to update booking status."
    });
  }
});
// ==========================================
// MOVE BOOKING TO TRASH
// ==========================================

app.patch("/api/admin/bookings/:id/trash", requireAdmin, (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      success: false,
      error: "Invalid booking ID."
    });
  }

  try {
    const moveToTrash = db.transaction(() => {
      const booking = db.prepare(`
        SELECT id, deleted_at
        FROM bookings
        WHERE id = ?
      `).get(id);

      if (!booking) {
        throw new Error("Booking not found.");
      }

      if (booking.deleted_at) {
        throw new Error("This booking is already in Trash.");
      }

      db.prepare(`
        UPDATE bookings
        SET deleted_at = CURRENT_TIMESTAMP,
            deleted_by = 'Admin'
        WHERE id = ?
      `).run(id);

      db.prepare(`
        INSERT INTO booking_trash_history (
          booking_id,
          action,
          admin_name
        )
        VALUES (?, 'Trashed', 'Admin')
      `).run(id);
    });

    moveToTrash();

    return res.json({
      success: true,
      message: `Booking #${id} moved to Trash successfully.`
    });

  } catch (error) {
    console.error("Move booking to Trash error:", error);

    return res.status(
      error.message === "Booking not found." ? 404 : 400
    ).json({
      success: false,
      error: error.message || "Unable to move booking to Trash."
    });
  }
});

// ==========================================
// GET TRASHED BOOKINGS
// ==========================================

app.get("/api/admin/bookings/trash", requireAdmin, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT
        b.*,
        v.name AS vehicle_name,
        v.category AS vehicle_category,
        v.seats AS vehicle_seats,
        v.rate,
        v.rate_unit
      FROM bookings b
      JOIN vehicles v ON v.id = b.vehicle_id
      WHERE b.deleted_at IS NOT NULL
      ORDER BY b.deleted_at DESC
    `).all();

    res.json(rows);

  } catch (error) {
    console.error("Load Trash error:", error);

    res.status(500).json({
      success: false,
      error: "Unable to load trashed bookings."
    });
  }
});

// ==========================================
// RESTORE BOOKING FROM TRASH
// ==========================================

app.patch("/api/admin/bookings/:id/restore", requireAdmin, (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      success: false,
      error: "Invalid booking ID."
    });
  }

  try {
    const restoreBooking = db.transaction(() => {
      const booking = db.prepare(`
        SELECT id, deleted_at
        FROM bookings
        WHERE id = ?
      `).get(id);

      if (!booking) {
        throw new Error("Booking not found.");
      }

      if (!booking.deleted_at) {
        throw new Error("This booking is not in Trash.");
      }

      db.prepare(`
        UPDATE bookings
        SET deleted_at = NULL,
            deleted_by = ''
        WHERE id = ?
      `).run(id);

      db.prepare(`
        INSERT INTO booking_trash_history (
          booking_id,
          action,
          admin_name
        )
        VALUES (?, 'Restored', 'Admin')
      `).run(id);
    });

    restoreBooking();

    return res.json({
      success: true,
      message: `Booking #${id} restored successfully.`
    });

  } catch (error) {
    console.error("Restore booking error:", error);

    return res.status(
      error.message === "Booking not found." ? 404 : 400
    ).json({
      success: false,
      error: error.message || "Unable to restore booking."
    });
  }
});

// ==========================================
// BOOKING TRASH HISTORY
// ==========================================

app.get("/api/admin/booking-trash-history", requireAdmin, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT
        h.id,
        h.booking_id,
        h.action,
        h.admin_name,
        h.created_at,
        b.customer_name,
        b.phone,
        v.name AS vehicle_name
      FROM booking_trash_history h
      LEFT JOIN bookings b ON b.id = h.booking_id
      LEFT JOIN vehicles v ON v.id = b.vehicle_id
      ORDER BY h.created_at DESC, h.id DESC
    `).all();

    res.json(rows);

  } catch (error) {
    console.error("Booking Trash History error:", error);

    res.status(500).json({
      success: false,
      error: "Unable to load booking Trash history."
    });
  }
});

// ==========================================
// ADMIN VIEW RENTAL EXTENSION REQUESTS
// ==========================================

app.get("/api/admin/extension-requests", requireAdmin, (req, res) => {
  const requests = db.prepare(`
    SELECT
      er.id,
      er.booking_id,
      er.client_id,
      er.current_return_date,
      er.requested_return_date,
      er.additional_charge,
      er.status,
      er.admin_note,
      er.created_at,
      er.reviewed_at,

      c.full_name AS client_name,
      c.email AS client_email,

      b.phone AS client_phone,
      b.pickup_date,
      b.return_date AS booking_return_date,
      b.status AS booking_status,

      v.name AS vehicle_name

    FROM booking_extension_requests er
    JOIN clients c ON c.id = er.client_id
    JOIN bookings b ON b.id = er.booking_id
    JOIN vehicles v ON v.id = b.vehicle_id

    ORDER BY
      CASE WHEN er.status = 'Pending' THEN 0 ELSE 1 END,
      er.created_at DESC
  `).all();

  res.json(requests);
});

// ==========================================
// ADMIN APPROVE OR REJECT RENTAL EXTENSION
// ==========================================

app.patch(
  "/api/admin/extension-requests/:id",
  requireAdmin,
  (req, res) => {
    const id = Number(req.params.id);
    const action = String(req.body.action || "");
    const adminNote = String(req.body.admin_note || "").trim();

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        error: "Invalid extension request ID."
      });
    }

    if (!["approve", "reject"].includes(action)) {
      return res.status(400).json({
        error: "Select approve or reject."
      });
    }

    if (adminNote.length > 500) {
      return res.status(400).json({
        error: "Admin note must be 500 characters or fewer."
      });
    }

    let additionalCharge = 0;

    if (action === "approve") {
      if (
        req.body.additional_charge === undefined ||
        req.body.additional_charge === null ||
        String(req.body.additional_charge).trim() === ""
      ) {
        return res.status(400).json({
          error: "Please enter the additional rental charge."
        });
      }

      additionalCharge = Number(req.body.additional_charge);

      if (
        !Number.isFinite(additionalCharge) ||
        additionalCharge < 0 ||
        additionalCharge > 1000000
      ) {
        return res.status(400).json({
          error: "Please enter a valid additional charge."
        });
      }
    }

    try {
      const reviewExtension = db.transaction(() => {
        const request = db.prepare(`
          SELECT *
          FROM booking_extension_requests
          WHERE id = ?
        `).get(id);

        if (!request) {
          return {
            error: "Extension request not found.",
            code: 404
          };
        }

        if (request.status !== "Pending") {
          return {
            error: "This extension request has already been reviewed.",
            code: 409
          };
        }

        if (action === "approve") {
          const booking = db.prepare(`
            SELECT
              id,
              vehicle_id,
              pickup_date,
              return_date,
              status
            FROM bookings
            WHERE id = ?
          `).get(request.booking_id);

          if (!booking) {
            return {
              error: "Related booking not found.",
              code: 404
            };
          }

          if (
            booking.status !== "Approved" ||
            booking.return_date !== request.current_return_date
          ) {
            return {
              error: "The booking has changed. Please review the request again.",
              code: 409
            };
          }

          if (
            !isValidDate(request.requested_return_date) ||
            request.requested_return_date <= booking.return_date
          ) {
            return {
              error: "The requested return date is invalid.",
              code: 400
            };
          }

          const conflict = hasApprovedConflict(
            booking.vehicle_id,
            booking.pickup_date,
            request.requested_return_date,
            booking.id
          );

          if (conflict) {
            return {
              error: "The vehicle is already booked during the requested extension dates.",
              code: 409
            };
          }

          const start = new Date(
            booking.pickup_date + "T00:00:00Z"
          );

          const end = new Date(
            request.requested_return_date + "T00:00:00Z"
          );

          const rentalDays = Math.round(
            (end - start) / 86400000
          );

          if (!Number.isInteger(rentalDays) || rentalDays <= 0) {
            return {
              error: "Unable to calculate the updated rental days.",
              code: 400
            };
          }

          db.prepare(`
            UPDATE bookings
            SET
              return_date = ?,
              rental_days = ?
            WHERE id = ?
          `).run(
            request.requested_return_date,
            rentalDays,
            booking.id
          );
        }

        const newStatus = action === "approve"
          ? "Approved"
          : "Rejected";

        const updateRequest = db.prepare(`
          UPDATE booking_extension_requests
          SET
            status = ?,
            additional_charge = ?,
            admin_note = ?,
            reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ?
            AND status = 'Pending'
        `).run(
          newStatus,
          additionalCharge,
          adminNote,
          id
        );

        if (updateRequest.changes !== 1) {
          throw new Error("Extension request could not be updated.");
        }

        return {
          success: true,
          status: newStatus
        };
      });

      const result = reviewExtension();

      if (result.error) {
        return res.status(result.code).json({
          error: result.error
        });
      }

      res.json({
        message: action === "approve"
          ? "Extension approved. The booking return date has been updated."
          : "Extension request rejected. The original booking remains unchanged.",
        status: result.status,
        additional_charge: additionalCharge
      });

    } catch (error) {
      console.error("Extension review error:", error);

      res.status(500).json({
        error: "Unable to review the extension request right now."
      });
    }
  }
);


// ==========================================
// ADMIN VIEW RENTAL EXTENSION REQUESTS
// ==========================================

app.get("/api/admin/extension-requests", requireAdmin, (req, res) => {
  const requests = db.prepare(`
    SELECT
      er.id,
      er.booking_id,
      er.client_id,
      er.current_return_date,
      er.requested_return_date,
      er.additional_charge,
      er.status,
      er.admin_note,
      er.created_at,
      er.reviewed_at,

      c.full_name AS client_name,
      c.email AS client_email,

      b.phone AS client_phone,
      b.pickup_date,
      b.return_date AS booking_return_date,
      b.status AS booking_status,

      v.name AS vehicle_name

    FROM booking_extension_requests er
    JOIN clients c ON c.id = er.client_id
    JOIN bookings b ON b.id = er.booking_id
    JOIN vehicles v ON v.id = b.vehicle_id

    ORDER BY
      CASE WHEN er.status = 'Pending' THEN 0 ELSE 1 END,
      er.created_at DESC
  `).all();

  res.json(requests);
});

// ==========================================
// ADMIN APPROVE OR REJECT RENTAL EXTENSION
// ==========================================

app.patch(
  "/api/admin/extension-requests/:id",
  requireAdmin,
  (req, res) => {
    const id = Number(req.params.id);
    const action = String(req.body.action || "");
    const adminNote = String(req.body.admin_note || "").trim();

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        error: "Invalid extension request ID."
      });
    }

    if (!["approve", "reject"].includes(action)) {
      return res.status(400).json({
        error: "Select approve or reject."
      });
    }

    if (adminNote.length > 500) {
      return res.status(400).json({
        error: "Admin note must be 500 characters or fewer."
      });
    }

    let additionalCharge = 0;

    if (action === "approve") {
      if (
        req.body.additional_charge === undefined ||
        req.body.additional_charge === null ||
        String(req.body.additional_charge).trim() === ""
      ) {
        return res.status(400).json({
          error: "Please enter the additional rental charge."
        });
      }

      additionalCharge = Number(req.body.additional_charge);

      if (
        !Number.isFinite(additionalCharge) ||
        additionalCharge < 0 ||
        additionalCharge > 1000000
      ) {
        return res.status(400).json({
          error: "Please enter a valid additional charge."
        });
      }
    }

    try {
      const reviewExtension = db.transaction(() => {
        const request = db.prepare(`
          SELECT *
          FROM booking_extension_requests
          WHERE id = ?
        `).get(id);

        if (!request) {
          return {
            error: "Extension request not found.",
            code: 404
          };
        }

        if (request.status !== "Pending") {
          return {
            error: "This extension request has already been reviewed.",
            code: 409
          };
        }

        if (action === "approve") {
          const booking = db.prepare(`
            SELECT
              id,
              vehicle_id,
              pickup_date,
              return_date,
              status
            FROM bookings
            WHERE id = ?
          `).get(request.booking_id);

          if (!booking) {
            return {
              error: "Related booking not found.",
              code: 404
            };
          }

          if (
            booking.status !== "Approved" ||
            booking.return_date !== request.current_return_date
          ) {
            return {
              error: "The booking has changed. Please review the request again.",
              code: 409
            };
          }

          if (
            !isValidDate(request.requested_return_date) ||
            request.requested_return_date <= booking.return_date
          ) {
            return {
              error: "The requested return date is invalid.",
              code: 400
            };
          }

          const conflict = hasApprovedConflict(
            booking.vehicle_id,
            booking.pickup_date,
            request.requested_return_date,
            booking.id
          );

          if (conflict) {
            return {
              error: "The vehicle is already booked during the requested extension dates.",
              code: 409
            };
          }

          const start = new Date(
            booking.pickup_date + "T00:00:00Z"
          );

          const end = new Date(
            request.requested_return_date + "T00:00:00Z"
          );

          const rentalDays = Math.round(
            (end - start) / 86400000
          );

          if (!Number.isInteger(rentalDays) || rentalDays <= 0) {
            return {
              error: "Unable to calculate the updated rental days.",
              code: 400
            };
          }

          db.prepare(`
            UPDATE bookings
            SET
              return_date = ?,
              rental_days = ?
            WHERE id = ?
          `).run(
            request.requested_return_date,
            rentalDays,
            booking.id
          );
        }

        const newStatus = action === "approve"
          ? "Approved"
          : "Rejected";

        const updateRequest = db.prepare(`
          UPDATE booking_extension_requests
          SET
            status = ?,
            additional_charge = ?,
            admin_note = ?,
            reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ?
            AND status = 'Pending'
        `).run(
          newStatus,
          additionalCharge,
          adminNote,
          id
        );

        if (updateRequest.changes !== 1) {
          throw new Error("Extension request could not be updated.");
        }

        return {
          success: true,
          status: newStatus
        };
      });

      const result = reviewExtension();

      if (result.error) {
        return res.status(result.code).json({
          error: result.error
        });
      }

      res.json({
        message: action === "approve"
          ? "Extension approved. The booking return date has been updated."
          : "Extension request rejected. The original booking remains unchanged.",
        status: result.status,
        additional_charge: additionalCharge
      });

    } catch (error) {
      console.error("Extension review error:", error);

      res.status(500).json({
        error: "Unable to review the extension request right now."
      });
    }
  }
);



// ==========================================
// ADMIN VIEW RENTAL EXTENSION REQUESTS
// ==========================================

app.get("/api/admin/extension-requests", requireAdmin, (req, res) => {
  const requests = db.prepare(`
    SELECT
      er.id,
      er.booking_id,
      er.client_id,
      er.current_return_date,
      er.requested_return_date,
      er.additional_charge,
      er.status,
      er.admin_note,
      er.created_at,
      er.reviewed_at,

      c.full_name AS client_name,
      c.email AS client_email,

      b.phone AS client_phone,
      b.pickup_date,
      b.return_date AS booking_return_date,
      b.status AS booking_status,

      v.name AS vehicle_name

    FROM booking_extension_requests er
    JOIN clients c ON c.id = er.client_id
    JOIN bookings b ON b.id = er.booking_id
    JOIN vehicles v ON v.id = b.vehicle_id

    ORDER BY
      CASE WHEN er.status = 'Pending' THEN 0 ELSE 1 END,
      er.created_at DESC
  `).all();

  res.json(requests);
});



// ==========================================
// ADMIN VIEW PAYMENT SUBMISSIONS
// ==========================================

app.get("/api/admin/payment-submissions", requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT
      ps.id,
      ps.booking_id,
      ps.client_id,
      ps.amount,
      ps.payment_method,
      ps.payment_date,
      ps.reference_number,
      ps.receipt_filename,
      ps.status,
      ps.admin_note,
      ps.reviewed_at,
      ps.created_at,

      c.full_name AS client_name,
      c.email AS client_email,

      b.phone AS client_phone,
      b.pickup_date,
      b.return_date,
      b.payment_status AS booking_payment_status,

      v.name AS vehicle_name

    FROM payment_submissions ps
    JOIN clients c ON c.id = ps.client_id
    JOIN bookings b ON b.id = ps.booking_id
    JOIN vehicles v ON v.id = b.vehicle_id

    ORDER BY
      CASE
        WHEN ps.status = 'Pending Verification' THEN 0
        ELSE 1
      END,
      ps.created_at DESC
  `).all();

  res.json(rows);
});

// ==========================================
// ADMIN SECURE PAYMENT RECEIPT VIEWER
// ==========================================

app.get(
  "/api/admin/payment-submissions/:id/receipt",
  requireAdmin,
  (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        error: "Invalid payment submission ID."
      });
    }

    const submission = db.prepare(`
      SELECT receipt_filename
      FROM payment_submissions
      WHERE id = ?
    `).get(id);

    if (!submission || !submission.receipt_filename) {
      return res.status(404).json({
        error: "Payment receipt not found."
      });
    }

    const filename = path.basename(submission.receipt_filename);
    const filePath = path.join(uploadDir, filename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        error: "Uploaded receipt is missing."
      });
    }

    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    res.sendFile(filePath);
  }
);


// ==========================================
// ADMIN CONFIRM OR REJECT PAYMENT
// ==========================================

app.patch(
  "/api/admin/payment-submissions/:id/review",
  requireAdmin,
  (req, res) => {
    const id = Number(req.params.id);
    const status = req.body.status;
    const adminNote = req.body.admin_note ?? "";

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        error: "Invalid payment submission ID."
      });
    }

    if (!["Confirmed", "Rejected"].includes(status)) {
      return res.status(400).json({
        error: "Select Confirmed or Rejected."
      });
    }

    if (
      typeof adminNote !== "string" ||
      adminNote.length > 500
    ) {
      return res.status(400).json({
        error: "Admin note must be 500 characters or fewer."
      });
    }

    try {
      const reviewPayment = db.transaction(() => {
        const submission = db.prepare(`
          SELECT *
          FROM payment_submissions
          WHERE id = ?
        `).get(id);

        if (!submission) {
          return {
            error: "Payment submission not found.",
            code: 404
          };
        }

        if (submission.status !== "Pending Verification") {
          return {
            error: "This payment has already been reviewed.",
            code: 409
          };
        }

        const booking = db.prepare(`
          SELECT
            id,
            client_id,
            reservation_fee,
            payment_status
          FROM bookings
          WHERE id = ?
        `).get(submission.booking_id);

        if (!booking) {
          return {
            error: "Related booking not found.",
            code: 404
          };
        }

        // Ensure the payment belongs to the booking's actual client.
        if (Number(booking.client_id) !== Number(submission.client_id)) {
          return {
            error: "Payment and booking ownership do not match.",
            code: 400
          };
        }

        if (status === "Confirmed") {
          if (booking.payment_status === "Paid") {
            return {
              error: "This booking is already marked as paid.",
              code: 409
            };
          }

          // Prevent another confirmed submission for this booking.
          const alreadyConfirmed = db.prepare(`
            SELECT id
            FROM payment_submissions
            WHERE booking_id = ?
              AND status = 'Confirmed'
              AND id != ?
            LIMIT 1
          `).get(booking.id, id);

          if (alreadyConfirmed) {
            return {
              error: "Another payment for this booking has already been confirmed.",
              code: 409
            };
          }

          if (
            Number(submission.amount) !==
            Number(booking.reservation_fee)
          ) {
            return {
              error: "Submitted amount does not match the booking reservation fee.",
              code: 400
            };
          }
        }

        const updateSubmission = db.prepare(`
          UPDATE payment_submissions
          SET
            status = ?,
            admin_note = ?,
            reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ?
            AND status = 'Pending Verification'
        `).run(status, adminNote.trim(), id);

        if (updateSubmission.changes !== 1) {
          return {
            error: "Payment could not be updated. Please refresh and try again.",
            code: 409
          };
        }

        if (status === "Confirmed") {
          db.prepare(`
            UPDATE bookings
            SET
              payment_status = 'Paid',
              payment_method = ?,
              payment_date = ?,
              payment_reference = ?
            WHERE id = ?
              AND client_id = ?
          `).run(
            submission.payment_method,
            submission.payment_date,
            submission.reference_number,
            booking.id,
            submission.client_id
          );
        }

        return {
          success: true,
          status
        };
      });

      const result = reviewPayment();

      if (result.error) {
        return res.status(result.code).json({
          error: result.error
        });
      }

      return res.json({
        message: status === "Confirmed"
          ? "Payment confirmed. The booking is now marked as Paid."
          : "Payment rejected. The booking payment status remains unchanged.",
        status: result.status
      });

    } catch (error) {
      console.error("Payment review error:", error);

      return res.status(500).json({
        error: "Unable to review payment right now."
      });
    }
  }
);


// ==========================================
// ADMIN EXTENSION PAYMENT SUBMISSIONS
// ==========================================

// GET ALL EXTENSION PAYMENT SUBMISSIONS
app.get("/api/admin/extension-payment-submissions", requireAdmin, (req, res) => {
  try {
    const submissions = db.prepare(`
      SELECT
        eps.id,
        eps.extension_request_id,
        eps.booking_id,
        eps.client_id,
        eps.amount,
        eps.payment_method,
        eps.payment_date,
        eps.reference_number,
        eps.status,
        eps.admin_note,
        eps.reviewed_at,
        eps.created_at,

        c.full_name AS client_name,
        c.email AS client_email,

        b.phone AS client_phone,
        b.pickup_date,
        b.return_date,

        er.requested_return_date,
        er.additional_charge,

        v.name AS vehicle_name

      FROM extension_payment_submissions eps

      LEFT JOIN clients c
        ON c.id = eps.client_id

      LEFT JOIN bookings b
        ON b.id = eps.booking_id

      LEFT JOIN booking_extension_requests er
        ON er.id = eps.extension_request_id

      LEFT JOIN vehicles v
        ON v.id = b.vehicle_id

      ORDER BY
        CASE
          WHEN eps.status = 'Pending Verification' THEN 0
          ELSE 1
        END,
        eps.created_at DESC
    `).all();

    res.json({
      success: true,
      submissions
    });

  } catch (error) {
    console.error("Load extension payments error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to load extension payment submissions."
    });
  }
});


// SECURE ADMIN RECEIPT VIEWER
app.get(
  "/api/admin/extension-payment-submissions/:id/receipt",
  requireAdmin,
  (req, res) => {
    try {
      const id = Number(req.params.id);

      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment submission ID."
        });
      }

      const submission = db.prepare(`
        SELECT receipt_filename
        FROM extension_payment_submissions
        WHERE id = ?
      `).get(id);

      if (!submission || !submission.receipt_filename) {
        return res.status(404).json({
          success: false,
          message: "Receipt not found."
        });
      }

      const safeFilename = path.basename(submission.receipt_filename);
      const filePath = path.join(uploadDir, safeFilename);

      if (!fs.existsSync(filePath)) {
        return res.status(404).json({
          success: false,
          message: "Receipt file is missing."
        });
      }

      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");

      res.sendFile(filePath);

    } catch (error) {
      console.error("View extension receipt error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to open receipt."
      });
    }
  }
);


// ADMIN CONFIRM OR REJECT EXTENSION PAYMENT
app.patch(
  "/api/admin/extension-payment-submissions/:id/review",
  requireAdmin,
  (req, res) => {
    try {
      const id = Number(req.params.id);
      const { status, admin_note = "" } = req.body;

      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment submission ID."
        });
      }

      if (!["Confirmed", "Rejected"].includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Status must be Confirmed or Rejected."
        });
      }

      if (typeof admin_note !== "string" || admin_note.length > 500) {
        return res.status(400).json({
          success: false,
          message: "Admin note must not exceed 500 characters."
        });
      }

      const reviewPayment = db.transaction(() => {
        const submission = db.prepare(`
          SELECT
            eps.*,
            er.status AS extension_status,
            er.additional_charge,
            b.status AS booking_status
          FROM extension_payment_submissions eps
          LEFT JOIN booking_extension_requests er
            ON er.id = eps.extension_request_id
          LEFT JOIN bookings b
            ON b.id = eps.booking_id
          WHERE eps.id = ?
        `).get(id);

        if (!submission) {
          throw new Error("Extension payment submission not found.");
        }

        if (submission.status !== "Pending Verification") {
          throw new Error("This payment has already been reviewed.");
        }

        if (status === "Confirmed") {
          if (submission.extension_status !== "Approved") {
            throw new Error("The extension request is no longer approved.");
          }

          if (
            Number(submission.amount) !==
            Number(submission.additional_charge)
          ) {
            throw new Error("Payment amount does not match the approved extension charge.");
          }

          if (submission.booking_status !== "Approved") {
            throw new Error("The booking is no longer approved.");
          }
        }

        db.prepare(`
          UPDATE extension_payment_submissions
          SET
            status = ?,
            admin_note = ?,
            reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(status, admin_note.trim(), id);

        return true;
      });

      reviewPayment();

      res.json({
        success: true,
        message: status === "Confirmed"
          ? "Extension payment confirmed successfully."
          : "Extension payment rejected successfully."
      });

    } catch (error) {
      console.error("Review extension payment error:", error);

      res.status(400).json({
        success: false,
        message: error.message || "Failed to review extension payment."
      });
    }
  }
);

// ==========================================
// ADMIN SECURE CUSTOMER DOCUMENT VIEWER
// ==========================================

app.get(
  "/api/admin/bookings/:id/documents/:field",
  requireAdmin,
  (req, res) => {
    const bookingId = Number(req.params.id);

    const documentFields = {
      drivers_license: "drivers_license_file",
      company_id: "company_id_file",
      government_id_1: "government_id_1_file",
      government_id_2: "government_id_2_file",
      selfie_with_id: "selfie_with_id_file"
    };

    const databaseField = documentFields[req.params.field];

    if (
      !Number.isInteger(bookingId) ||
      bookingId <= 0 ||
      !databaseField
    ) {
      return res.status(400).json({
        error: "Invalid document request."
      });
    }

    const booking = db.prepare(`
      SELECT ${databaseField} AS filename
      FROM bookings
      WHERE id = ?
    `).get(bookingId);

    if (!booking || !booking.filename) {
      return res.status(404).json({
        error: "Document not found."
      });
    }

    const filename = path.basename(booking.filename);
    const filePath = path.join(uploadDir, filename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        error: "Uploaded document is missing."
      });
    }

    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    res.sendFile(filePath);
  }
);

// ==========================================
// ADMIN UPDATE BOOKING PAYMENT MANUALLY
// ==========================================

app.patch("/api/admin/bookings/:id/payment", requireAdmin, (req, res) => {
  const id = Number(req.params.id);

  const allowedStatuses = ["Unpaid", "Paid", "Refunded"];
  const allowedMethods = ["Cash", "GCash", "Bank Transfer"];

  const paymentStatus = String(req.body.payment_status || "");
  const paymentMethod = String(req.body.payment_method || "");
  const paymentDate = String(req.body.payment_date || "");
  const paymentReference = String(
    req.body.payment_reference || ""
  ).trim();

  const reservationFee = Number(req.body.reservation_fee);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      error: "Invalid booking ID."
    });
  }

  if (!allowedStatuses.includes(paymentStatus)) {
    return res.status(400).json({
      error: "Invalid payment status."
    });
  }

  if (
    !Number.isInteger(reservationFee) ||
    reservationFee < 0 ||
    reservationFee > 1000000
  ) {
    return res.status(400).json({
      error: "Please enter a valid reservation fee."
    });
  }

  if (paymentStatus === "Paid") {
    if (
      !allowedMethods.includes(paymentMethod) ||
      !isValidDate(paymentDate)
    ) {
      return res.status(400).json({
        error: "For paid reservations, enter a valid payment method and date."
      });
    }
  }

  if (paymentReference.length > 100) {
    return res.status(400).json({
      error: "Payment reference must be 100 characters or fewer."
    });
  }

  const booking = db.prepare(
    "SELECT id FROM bookings WHERE id = ?"
  ).get(id);

  if (!booking) {
    return res.status(404).json({
      error: "Booking not found."
    });
  }

  db.prepare(`
    UPDATE bookings
    SET
      reservation_fee = ?,
      payment_status = ?,
      payment_method = ?,
      payment_date = ?,
      payment_reference = ?
    WHERE id = ?
  `).run(
    reservationFee,
    paymentStatus,
    paymentStatus === "Paid" ? paymentMethod : "",
    paymentStatus === "Paid" ? paymentDate : "",
    paymentReference,
    id
  );

  res.json({
    message: "Payment information updated successfully."
  });
});

// ==========================================
// ADMIN UPDATE BOOKING DELIVERY FEE
// ==========================================

app.patch("/api/admin/bookings/:id/fees", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const deliveryFee = Number(req.body.delivery_fee);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      error: "Invalid booking ID."
    });
  }

  if (
    !Number.isInteger(deliveryFee) ||
    deliveryFee < 0 ||
    deliveryFee > 1000000
  ) {
    return res.status(400).json({
      error: "Please enter a whole-number delivery fee between ₱0 and ₱1,000,000."
    });
  }

  const booking = db.prepare(
    "SELECT id FROM bookings WHERE id = ?"
  ).get(id);

  if (!booking) {
    return res.status(404).json({
      error: "Booking not found."
    });
  }

  db.prepare(`
    UPDATE bookings
    SET delivery_fee = ?
    WHERE id = ?
  `).run(deliveryFee, id);

  res.json({
    message: "Delivery fee updated successfully.",
    delivery_fee: deliveryFee
  });
});


// ==========================================
// ADMIN MANUAL RESERVATIONS
// WALK-IN / PHONE / FACEBOOK / COMPANY
// ==========================================

// GET ALL MANUAL RESERVATIONS
app.get(
  "/api/admin/manual-bookings",
  requireAdmin,
  (req, res) => {
    try {
      const rows = db.prepare(`
        SELECT
          mb.*,
          v.name AS vehicle_name,
          v.category AS vehicle_category,
          v.seats AS vehicle_seats,
          v.transmission
        FROM manual_bookings mb
        JOIN vehicles v ON v.id = mb.vehicle_id
        ORDER BY mb.pickup_date DESC, mb.id DESC
      `).all();

      res.json(rows);

    } catch (error) {
      console.error("Load manual reservations error:", error);

      res.status(500).json({
        error: "Unable to load manual reservations."
      });
    }
  }
);



// CREATE MANUAL RESERVATION
app.post(
  "/api/admin/manual-bookings",
  requireAdmin,

  // HANDLE MANUAL RESERVATION FILE UPLOADS
  (req, res, next) => {
    manualBookingUpload(req, res, error => {
      if (error) {
        deleteManualBookingUploads(req.files);

        return res.status(400).json({
          success: false,
          error: error.message
        });
      }

      next();
    });
  },

  (req, res) => {

    const customerName = String(
      req.body.customer_name || ""
    ).trim();

    const phone = String(
      req.body.phone || ""
    ).trim();

    const vehicleId = Number(req.body.vehicle_id);

    const pickupDate = req.body.pickup_date;
    const pickupTime = req.body.pickup_time;

    const returnDate = req.body.return_date;
    const returnTime = req.body.return_time;

    const bookingSource = String(
      req.body.booking_source || "Walk-in"
    );

    const status = String(
      req.body.status || "Confirmed"
    );

    const notes = String(
      req.body.notes || ""
    ).trim();

    const rentalAmount = Number(req.body.rental_amount);

    const allowedSources = [
      "Walk-in",
      "Phone",
      "Facebook",
      "Company"
    ];

    const allowedStatuses = [
      "Confirmed",
      "Completed",
      "Cancelled"
    ];

    const validTime = time =>
      typeof time === "string" &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

    if (!customerName || customerName.length > 100) {
      return res.status(400).json({
        error: "Please enter a customer name (maximum 100 characters)."
      });
    }

    if (phone.length > 30) {
      return res.status(400).json({
        error: "Phone number must be 30 characters or fewer."
      });
    }

    if (!Number.isInteger(vehicleId) || vehicleId <= 0) {
      return res.status(400).json({
        error: "Please select a valid vehicle."
      });
    }

    const pickupDateTime = new Date(
  `${pickupDate}T${pickupTime}:00`
);

const returnDateTime = new Date(
  `${returnDate}T${returnTime}:00`
);

if (
  !isValidDate(pickupDate) ||
  !isValidDate(returnDate) ||
  !validTime(pickupTime) ||
  !validTime(returnTime) ||
  Number.isNaN(pickupDateTime.getTime()) ||
  Number.isNaN(returnDateTime.getTime()) ||
  returnDateTime <= pickupDateTime
) {
  return res.status(400).json({
    error: "Return date and time must be later than pick-up date and time."
  });
}

if (
  !Number.isFinite(rentalAmount) ||
  rentalAmount < 0
) {
  return res.status(400).json({
    error: "Please enter a valid rental amount."
  });
}

    if (!allowedSources.includes(bookingSource)) {
      return res.status(400).json({
        error: "Please select a valid booking source."
      });
    }

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        error: "Please select a valid reservation status."
      });
    }

    if (notes.length > 2000) {
      return res.status(400).json({
        error: "Notes must be 2,000 characters or fewer."
      });
    }

    try {
      const createReservation = db.transaction(() => {
        const vehicle = db.prepare(`
          SELECT id
          FROM vehicles
          WHERE id = ?
        `).get(vehicleId);

        if (!vehicle) {
          throw new Error("Vehicle not found.");
        }

        if (status === "Confirmed") {
  const conflict = hasApprovedConflict(
    vehicleId,
    pickupDate,
    returnDate,
    0,
    0,
    pickupTime,
    returnTime
  );

  if (conflict) {
    throw new Error(
      "This vehicle already has a reservation during the selected dates and times."
    );
  }
}

        const result = db.prepare(`
  INSERT INTO manual_bookings (
    customer_name,
    phone,
    vehicle_id,
    pickup_date,
    pickup_time,
    return_date,
    return_time,
    booking_source,
    status,
    notes,
    rental_amount
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`).run(
  customerName,
  phone,
  vehicleId,
  pickupDate,
  pickupTime,
  returnDate,
  returnTime,
  bookingSource,
  status,
  notes,
  rentalAmount
);

        return Number(result.lastInsertRowid);
      });

      const reservationId = createReservation();

try {
  saveManualBookingAttachments(
    reservationId,
    req.files
  );
} catch (attachmentError) {
  deleteManualBookingUploads(req.files);

  db.prepare(`
    DELETE FROM manual_bookings
    WHERE id = ?
  `).run(reservationId);

  throw attachmentError;
}


      res.status(201).json({
        success: true,
        message: "Manual reservation created successfully.",
        id: reservationId
      });

    } catch (error) {
      console.error("Create manual reservation error:", error);

      const conflict = error.message.includes(
        "already has a reservation"
      );

      const notFound = error.message === "Vehicle not found.";

      res.status(
        conflict ? 409 :
        notFound ? 404 : 500
      ).json({
        success: false,
        error: error.message || "Unable to create manual reservation."
      });
    }
  }
);


// EDIT MANUAL RESERVATION / UPDATE STATUS

app.patch(
  "/api/admin/manual-bookings/:id",
  requireAdmin,

  // HANDLE NEW MANUAL RESERVATION ATTACHMENTS
  (req, res, next) => {
    manualBookingUpload(req, res, error => {
      if (error) {
        deleteManualBookingUploads(req.files);

        return res.status(400).json({
          success: false,
          error: error.message
        });
      }

      next();
    });
  },

  (req, res) => {

    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        error: "Invalid manual reservation ID."
      });
    }

    try {
      const updateReservation = db.transaction(() => {
        const existing = db.prepare(`
          SELECT *
          FROM manual_bookings
          WHERE id = ?
        `).get(id);

        if (!existing) {
          throw new Error("Manual reservation not found.");
        }

        const customerName = String(
          req.body.customer_name ?? existing.customer_name
        ).trim();

        const phone = String(
          req.body.phone ?? existing.phone
        ).trim();

        const vehicleId = Number(
          req.body.vehicle_id ?? existing.vehicle_id
        );

        const pickupDate =
          req.body.pickup_date ?? existing.pickup_date;

        const pickupTime =
          req.body.pickup_time ?? existing.pickup_time;

        const returnDate =
          req.body.return_date ?? existing.return_date;

        const returnTime =
          req.body.return_time ?? existing.return_time;

        const bookingSource = String(
          req.body.booking_source ?? existing.booking_source
        );

        const status = String(
          req.body.status ?? existing.status
        );

        const notes = String(
          req.body.notes ?? existing.notes ?? ""
        ).trim();
        const rentalAmount = Number(
  req.body.rental_amount ?? existing.rental_amount ?? 0
);
        const allowedSources = [
          "Walk-in",
          "Phone",
          "Facebook",
          "Company"
        ];

        const allowedStatuses = [
          "Confirmed",
          "Completed",
          "Cancelled"
        ];

        const validTime = time =>
          typeof time === "string" &&
          /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

        if (!customerName || customerName.length > 100) {
          throw new Error("Please enter a valid customer name.");
        }

        if (phone.length > 30) {
          throw new Error("Phone number must be 30 characters or fewer.");
        }

        if (!Number.isInteger(vehicleId) || vehicleId <= 0) {
          throw new Error("Please select a valid vehicle.");
        }

        const pickupDateTime = new Date(
  `${pickupDate}T${pickupTime}:00`
);

const returnDateTime = new Date(
  `${returnDate}T${returnTime}:00`
);

if (
  !isValidDate(pickupDate) ||
  !isValidDate(returnDate) ||
  !validTime(pickupTime) ||
  !validTime(returnTime) ||
  Number.isNaN(pickupDateTime.getTime()) ||
  Number.isNaN(returnDateTime.getTime()) ||
  returnDateTime <= pickupDateTime
) {
  throw new Error(
    "Return date and time must be later than pick-up date and time."
  );
}

if (
  !Number.isFinite(rentalAmount) ||
  rentalAmount < 0
) {
  throw new Error("Please enter a valid rental amount.");
}

        if (!allowedStatuses.includes(status)) {
          throw new Error("Invalid reservation status.");
        }

        if (notes.length > 2000) {
          throw new Error("Notes must be 2,000 characters or fewer.");
        }

        const vehicle = db.prepare(`
          SELECT id
          FROM vehicles
          WHERE id = ?
        `).get(vehicleId);

        if (!vehicle) {
          throw new Error("Vehicle not found.");
        }

        if (status === "Confirmed") {
  const conflict = hasApprovedConflict(
    vehicleId,
    pickupDate,
    returnDate,
    0,
    id,
    pickupTime,
    returnTime
  );

  if (conflict) {
    throw new Error(
      "This vehicle already has another reservation during the selected dates and times."
    );
  }
}

        db.prepare(`
  UPDATE manual_bookings
  SET
    customer_name = ?,
    phone = ?,
    vehicle_id = ?,
    pickup_date = ?,
    pickup_time = ?,
    return_date = ?,
    return_time = ?,
    booking_source = ?,
    status = ?,
    notes = ?,
    rental_amount = ?
  WHERE id = ?
`).run(
  customerName,
  phone,
  vehicleId,
  pickupDate,
  pickupTime,
  returnDate,
  returnTime,
  bookingSource,
  status,
  notes,
  rentalAmount,
  id
);

        return id;
      });

      updateReservation();

try {
  saveManualBookingAttachments(
    id,
    req.files
  );
} catch (attachmentError) {
  console.error(
    "Manual reservation attachment save error:",
    attachmentError
  );

  deleteManualBookingUploads(req.files);

  return res.status(500).json({
    success: false,
    error: "Reservation updated, but attachments could not be saved."
  });
}

      res.json({
        success: true,
        message: `Manual reservation #${id} updated successfully.`
      });

    } catch (error) {
      console.error("Update manual reservation error:", error);

      const conflict = error.message.includes(
        "already has another reservation"
      );

      const notFound =
        error.message === "Manual reservation not found." ||
        error.message === "Vehicle not found.";

      const validation = [
  "Please enter a valid customer name.",
  "Phone number must be 30 characters or fewer.",
  "Please select a valid vehicle.",
  "Please select valid rental dates.",
  "Please enter valid pick-up and return times.",
  "Return date and time must be later than pick-up date and time.",
  "Please enter a valid rental amount.",
  "Invalid booking source.",
  "Invalid reservation status.",
  "Notes must be 2,000 characters or fewer."
].includes(error.message);

      res.status(
        conflict ? 409 :
        notFound ? 404 :
        validation ? 400 : 500
      ).json({
        success: false,
        error: error.message || "Unable to update manual reservation."
      });
    }
  }
);


// ==========================================
// VIEW MANUAL RESERVATION ATTACHMENTS
// ADMIN ONLY
// ==========================================

// GET ATTACHMENTS FOR ONE MANUAL RESERVATION
app.get(
  "/api/admin/manual-bookings/:id/attachments",
  requireAdmin,
  (req, res) => {
    const reservationId = Number(req.params.id);

    if (!Number.isInteger(reservationId) || reservationId <= 0) {
      return res.status(400).json({
        error: "Invalid reservation ID."
      });
    }

    try {
      const reservation = db.prepare(`
        SELECT id
        FROM manual_bookings
        WHERE id = ?
      `).get(reservationId);

      if (!reservation) {
        return res.status(404).json({
          error: "Manual reservation not found."
        });
      }

      const attachments = db.prepare(`
        SELECT
          id,
          manual_booking_id,
          category,
          original_name,
          mime_type,
          file_size,
          uploaded_at
        FROM manual_booking_attachments
        WHERE manual_booking_id = ?
        ORDER BY uploaded_at DESC, id DESC
      `).all(reservationId);

      res.json(attachments.map(file => ({
        ...file,
        url: `/api/admin/manual-bookings/${reservationId}/attachments/${file.id}`
      })));

    } catch (error) {
      console.error("Load manual attachments error:", error);

      res.status(500).json({
        error: "Unable to load reservation attachments."
      });
    }
  }
);


// OPEN OR DOWNLOAD ONE ATTACHMENT
app.get(
  "/api/admin/manual-bookings/:id/attachments/:attachmentId",
  requireAdmin,
  (req, res) => {
    const reservationId = Number(req.params.id);
    const attachmentId = Number(req.params.attachmentId);

    if (
      !Number.isInteger(reservationId) ||
      reservationId <= 0 ||
      !Number.isInteger(attachmentId) ||
      attachmentId <= 0
    ) {
      return res.status(400).send("Invalid attachment request.");
    }

    try {
      const file = db.prepare(`
        SELECT *
        FROM manual_booking_attachments
        WHERE id = ?
          AND manual_booking_id = ?
      `).get(attachmentId, reservationId);

      if (!file) {
        return res.status(404).send("Attachment not found.");
      }

      const safeFilename = path.basename(file.stored_name);
      const filePath = path.join(uploadDir, safeFilename);

      if (!fs.existsSync(filePath)) {
        return res.status(404).send("Stored file not found.");
      }

      const allowedMimeTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "application/pdf"
      ];

      if (!allowedMimeTypes.includes(file.mime_type)) {
        return res.status(403).send("Unsupported file type.");
      }

      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Type", file.mime_type);
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${safeFilename}"`
      );

      res.sendFile(filePath);

    } catch (error) {
      console.error("Open manual attachment error:", error);

      res.status(500).send("Unable to open attachment.");
    }
  }
);

// ==========================================
// ADMIN ADD VEHICLE
// ==========================================

app.post("/api/admin/vehicles", requireAdmin, (req, res) => {
  const {
    name,
    category,
    seats,
    transmission,
    rate,
    rate_unit,
    image,
    description
  } = req.body;

  if (!name || !rate || Number(rate) <= 0) {
    return res.status(400).json({
      error: "Vehicle name and a valid rate are required."
    });
  }

  const result = db.prepare(`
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
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    String(name).trim(),
    category || "Car",
    Number(seats) || 5,
    transmission || "Automatic",
    Number(rate),
    rate_unit || "day",
    image || "",
    description || ""
  );

  res.status(201).json({
    id: result.lastInsertRowid,
    message: "Vehicle added."
  });
});

// ==========================================
// ADMIN UPDATE VEHICLE AVAILABILITY
// ==========================================

// ==========================================
// ADMIN EDIT VEHICLE DETAILS
// ==========================================

app.put("/api/admin/vehicles/:id", requireAdmin, (req, res) => {
  const {
    name,
    category,
    seats,
    transmission,
    rate,
    rate_unit,
    image,
    description
  } = req.body;

  const vehicleId = Number(req.params.id);

  if (!Number.isInteger(vehicleId) || vehicleId <= 0) {
    return res.status(400).json({
      error: "Invalid vehicle ID."
    });
  }

  if (!name || !String(name).trim() || !Number.isFinite(Number(rate)) || Number(rate) <= 0) {
    return res.status(400).json({
      error: "Vehicle name and a valid rate are required."
    });
  }

  const result = db.prepare(`
    UPDATE vehicles
    SET
      name = ?,
      category = ?,
      seats = ?,
      transmission = ?,
      rate = ?,
      rate_unit = ?,
      image = ?,
      description = ?
    WHERE id = ?
  `).run(
    String(name).trim(),
    category || "Car",
    Number(seats) || 5,
    transmission || "Automatic",
    Number(rate),
    rate_unit || "day",
    image || "",
    description || "",
    vehicleId
  );

  if (!result.changes) {
    return res.status(404).json({
      error: "Vehicle not found."
    });
  }

  res.json({
    message: "Vehicle details updated successfully."
  });
});

app.patch("/api/admin/vehicles/:id", requireAdmin, (req, res) => {
  const { available } = req.body;

  if (![0, 1, true, false].includes(available)) {
    return res.status(400).json({
      error: "Availability must be true or false."
    });
  }

  const result = db.prepare(`
    UPDATE vehicles
    SET available = ?
    WHERE id = ?
  `).run(
    available ? 1 : 0,
    Number(req.params.id)
  );

  if (!result.changes) {
    return res.status(404).json({
      error: "Vehicle not found."
    });
  }

  res.json({
    message: "Vehicle availability updated."
  });
});

// ==========================================
// STATIC FILES
// ==========================================

app.use("/css", express.static(path.join(frontendPath, "css")));
app.use("/js", express.static(path.join(frontendPath, "js")));
app.use("/images", express.static(path.join(frontendPath, "images")));
app.use("/admin-assets", express.static(adminPath));

app.use(
  "/uploads/vehicles",
  express.static(vehicleImageDir)
);

// ==========================================
// ADMIN UPLOAD VEHICLE PHOTO
// ==========================================

app.post(
  "/api/admin/vehicle-image",
  requireAdmin,
  (req, res, next) => {
    vehicleImageUpload.single("image")(req, res, error => {
      if (error) {
        return res.status(400).json({
          error: error.message
        });
      }

      next();
    });
  },
  (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        error: "Please select a vehicle photo."
      });
    }

    res.status(201).json({
      message: "Vehicle photo uploaded successfully.",
      image: `/uploads/vehicles/${req.file.filename}`
    });
  }
);

// ==========================================
// WEBSITE PAGES
// ==========================================


app.get("/client/dashboard", requireClient, (req, res) => {
  res.sendFile(path.join(frontendPath, "client-dashboard.html"));
});

app.get("/client/messages", (req, res) => {
  if (!req.session.clientId) {
    return res.redirect("/client/login");
  }

  res.sendFile(path.join(frontendPath, "client-messages.html"));
});


app.get("/", (req, res) => {
  res.sendFile(path.join(frontendPath, "index.html"));
});

app.get("/vehicles.html", (req, res) => {
  res.sendFile(path.join(frontendPath, "vehicles.html"));
});

app.get("/client/login", (req, res) => {
  res.sendFile(path.join(frontendPath, "client-login.html"));
});

app.get("/client/register", (req, res) => {
  res.sendFile(path.join(frontendPath, "client-register.html"));
});

app.get("/client/dashboard", requireClient, (req, res) => {
  res.sendFile(path.join(frontendPath, "client-dashboard.html"));
});

app.get("/booking.html", (req, res) => {
  if (!req.session.clientId) {
    return res.redirect("/client/login?next=/booking.html");
  }

  res.sendFile(path.join(frontendPath, "booking.html"));
});

app.get("/about.html", (req, res) => {
  res.sendFile(path.join(frontendPath, "about.html"));
});

app.get("/contact.html", (req, res) => {
  res.sendFile(path.join(frontendPath, "contact.html"));
});

// ==========================================
// ADMIN PAGES
// ==========================================

app.get("/admin", (req, res) => {
  res.redirect("/admin/dashboard.html");
});

app.get("/admin/:page", (req, res, next) => {
  const allowedPages = [
  "login.html",
  "dashboard.html",
  "bookings.html",
  "payments.html",
  "vehicles.html",
  "messages.html",
  "trash.html"
];

  if (!allowedPages.includes(req.params.page)) {
    return next();
  }

  if (
    req.params.page !== "login.html" &&
    !req.session.isAdmin
  ) {
    return res.redirect("/admin/login.html");
  }

  res.sendFile(path.join(adminPath, req.params.page));
});

// ==========================================
// 404 PAGE
// ==========================================

app.use((req, res) => {
  res.status(404).send("Page not found.");
});

// ==========================================
// ERROR HANDLER
// ==========================================

app.use((error, req, res, next) => {
  console.error("Server error:", error);

  if (res.headersSent) {
    return next(error);
  }

  res.status(500).json({
    error: "An unexpected server error occurred."
  });
});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, () => {
  console.log(
    `Ibrahim Transport website running at http://localhost:${PORT}`
  );
});
