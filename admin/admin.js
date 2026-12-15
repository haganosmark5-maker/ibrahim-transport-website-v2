
const adminMoney = n => new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  maximumFractionDigits: 0
}).format(Number(n) || 0);

const safe = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}[c]));

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : {
        "Content-Type": "application/json"
      }),
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (response.status === 401) {
    location.href = "/admin/login.html";
    throw new Error("Please log in.");
  }

  if (!response.ok) {
    throw new Error(data.error || "Request failed.");
  }

  return data;
}

// SHARED DATA
let allBookings = [];
let allManualBookings = [];

// SORT BOOKINGS BY PICK-UP DATE AND TIME
function comparePickupSchedule(a, b) {
  const dateA = String(a.pickup_date || "");
  const dateB = String(b.pickup_date || "");

  const dateCompare = dateA.localeCompare(dateB);

  if (dateCompare !== 0) return dateCompare;

  const timeA = String(a.pickup_time || "99:99");
  const timeB = String(b.pickup_time || "99:99");

  return timeA.localeCompare(timeB);
}

function renderBookingSummary() {
  // ONLINE BOOKINGS
  const onlineBookings = allBookings.filter(
    booking =>
      String(booking.status || "").toLowerCase() !== "cancelled"
  );

  // MANUAL BOOKINGS (exclude cancelled reservations)
  const manualBookings = allManualBookings.filter(
    booking =>
      String(booking.status || "").toLowerCase() !== "cancelled"
  );

  const onlineCount = status =>
    onlineBookings.filter(
      booking =>
        String(booking.status || "").toLowerCase() === status.toLowerCase()
    ).length;

  const manualCount = status =>
    manualBookings.filter(
      booking =>
        String(booking.status || "").toLowerCase() === status.toLowerCase()
    ).length;

  const summary = {
    "total-bookings": onlineBookings.length + manualBookings.length,

    "pending-bookings": onlineCount("Pending"),

    "approved-bookings":
      onlineCount("Approved") + manualCount("Confirmed"),

    "rejected-bookings": onlineCount("Rejected"),

    "completed-bookings":
      onlineCount("Completed") + manualCount("Completed")
  };

  Object.entries(summary).forEach(([id, value]) => {
    const element = document.getElementById(id);

    if (element) {
      element.textContent = value;
    }
  });
}
let allVehicles = [];


// ADMIN LOGIN
const loginForm = document.getElementById("login-form");

if (loginForm) {
  loginForm.addEventListener("submit", async e => {
    e.preventDefault();

    const message = document.getElementById("login-message");
    const button = loginForm.querySelector("button[type='submit']");

    if (button) {
      button.disabled = true;
      button.textContent = "Authenticating...";
    }

    if (message) {
      message.textContent = "";
      message.style.color = "#64748b";
    }

    try {
      await api("/api/admin/login", {
        method: "POST",
        body: JSON.stringify(
          Object.fromEntries(new FormData(loginForm))
        )
      });

      if (message) {
        message.textContent = "Login successful. Redirecting...";
        message.style.color = "#15803d";
      }

      location.href = "/admin/dashboard.html";

    } catch (err) {
      if (message) {
        message.textContent = err.message;
        message.style.color = "#dc2626";
      }

      if (button) {
        button.disabled = false;
        button.textContent = "Secure Admin Login";
      }
    }
  });
}


// ADMIN LOGOUT
const logout = document.getElementById("logout-button");

if (logout) {
  logout.addEventListener("click", async () => {
    try {
      await api("/api/admin/logout", { method: "POST" });
      location.href = "/admin/login.html";
    } catch (e) {
      alert(e.message);
    }
  });
}

// DASHBOARD SUMMARY
async function loadSummary() {
  const target = document.getElementById("stats");
  if (!target) return;

  try {
    const s = await api("/api/admin/summary");

    target.innerHTML = [
      ["Total vehicles", s.vehicles],
      ["Pending bookings", s.pending],
      ["Approved rentals", s.active],
      ["Completed rental rates", adminMoney(s.revenue)],
      ["Reservation fees collected", adminMoney(s.reservation_fees_collected)],
      ["Paid reservations", s.paid_count],
      ["Unpaid reservations", s.unpaid_count]
    ].map(([label, value]) => `
      <div class="stat">
        <strong>${safe(value ?? 0)}</strong>
        <span>${label}</span>
      </div>
    `).join("");

  } catch (e) {
    target.textContent = e.message;
  }
}

// BOOKING MESSAGE
function showBookingMessage(message, type = "") {
  const target = document.getElementById("booking-admin-message");
  if (!target) return;

  target.textContent = message;
  target.className = "message";

  if (type === "success") {
    target.style.color = "#15803d";
  } else if (type === "error") {
    target.style.color = "#dc2626";
  } else {
    target.style.color = "";
  }
}


// BOOKING DETAILS PANEL
function showBookingDetails(b) {
  let modal = document.getElementById("booking-details-modal");

  if (!modal) {
    modal = document.createElement("div");
    modal.id = "booking-details-modal";

    modal.style.cssText = `
      position: fixed;
      inset: 0;
      z-index: 9999;
      background: rgba(0,0,0,.65);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      overflow-y: auto;
    `;

    document.body.appendChild(modal);
  }

  const field = (label, value) => `
    <div style="
      padding:10px 0;
      border-bottom:1px solid #e5e7eb;
      overflow-wrap:anywhere;
    ">
      <strong>${safe(label)}:</strong>
      <div style="margin-top:4px">${safe(value || "Not provided")}</div>
    </div>
  `;

  const documents = [
    ["Driver's License", "drivers_license", b.drivers_license_file],
    ["Company ID", "company_id", b.company_id_file],
    ["Government ID 1", "government_id_1", b.government_id_1_file],
    ["Government ID 2", "government_id_2", b.government_id_2_file],
    ["Selfie with ID", "selfie_with_id", b.selfie_with_id_file]
  ];

  const documentLinks = documents
    .filter(doc => doc[2])
    .map(doc => `
      <p style="margin:10px 0">
        <a
          href="/api/admin/bookings/${encodeURIComponent(b.id)}/documents/${doc[1]}"
          target="_blank"
          rel="noopener noreferrer"
        >
          View ${safe(doc[0])}
        </a>
      </p>
    `).join("");

  modal.innerHTML = `
    <div style="
      background:white;
      width:100%;
      max-width:720px;
      max-height:90vh;
      overflow-y:auto;
      border-radius:14px;
      padding:24px;
      color:#1f2937;
      box-sizing:border-box;
    ">
      <div style="
        display:flex;
        justify-content:space-between;
        align-items:center;
        gap:12px;
        margin-bottom:16px;
      ">
        <h2 style="margin:0">
          Booking #${safe(b.id)} Details
        </h2>

        <button
          type="button"
          id="close-booking-details"
          style="padding:9px 14px;cursor:pointer"
        >
          Close
        </button>
      </div>

      <h3>Customer Information</h3>
      ${field("Full Name", b.customer_name)}
      ${field("Phone", b.phone)}
      ${field("Email", b.email)}
      ${field("Address", b.address)}
      ${field("Facebook Account", b.facebook_account)}
      ${field("Employer / Business", b.employer_business)}
      ${field("Employment Status", b.employment_status)}

      <h3 style="margin-top:22px">Rental Information</h3>
      ${field("Vehicle", b.vehicle_name)}
      ${field("Vehicle Category", b.vehicle_category)}
      ${field("Pickup Date", b.pickup_date)}
      ${field("Pickup Time", b.pickup_time)}
      ${field("Return Date", b.return_date)}
      ${field("Rental Days", b.rental_days)}
      ${field("Pickup Location", b.pickup_location)}
      ${field("Rental Type", b.rental_type)}
      ${field("Purpose", b.purpose)}
      ${field("Destinations", b.destinations)}
      ${field("Additional Message", b.message)}

      <h3 style="margin-top:22px">Rental Fees</h3>

      <div style="
        background:#f8fafc;
        padding:16px;
        border-radius:10px;
        margin:12px 0;
      ">
        <div style="
          display:flex;
          justify-content:space-between;
          padding:8px 0;
          border-bottom:1px solid #e5e7eb;
        ">
          <strong>Carwash Fee:</strong>
          <strong>${adminMoney(b.carwash_fee ?? 0)}</strong>
        </div>

        <form id="delivery-fee-form">
          <label for="delivery-fee">
            Delivery Fee (₱)
          </label>

          <input
            id="delivery-fee"
            type="number"
            name="delivery_fee"
            min="0"
            max="1000000"
            step="1"
            value="${safe(b.delivery_fee ?? 0)}"
            required
            style="
              display:block;
              width:100%;
              padding:10px;
              margin:6px 0 14px;
              box-sizing:border-box;
            "
          >

          <button type="submit" class="btn">
            Save Delivery Fee
          </button>

          <p id="delivery-fee-message" style="margin-top:10px"></p>
        </form>

        <p style="font-size:13px;color:#64748b;line-height:1.6">
          Ormoc City proper: Free delivery.
          For locations outside Ormoc City proper,
          enter the agreed delivery fee based on distance.
        </p>
      </div>

      

      ${field("Reservation Fee Agreement", b.reservation_fee_agreement)}
      ${field("Agreement Date", b.reservation_fee_agreement_at)}

      <h3 style="margin-top:22px">Privacy Consent</h3>
      ${field("Privacy Consent", b.privacy_consent)}
      ${field("Consent Date", b.privacy_consent_at)}

      <h3 style="margin-top:22px">Uploaded Documents</h3>
      ${documentLinks || "<p>No uploaded documents found for this booking.</p>"}

      <div style="margin-top:20px">
        <strong>Booking Status:</strong>
        <span class="status-label ${safe(b.status).toLowerCase()}">
          ${safe(b.status)}
        </span>
      </div>
    </div>
  `;

  modal.style.display = "flex";

  // SAVE DELIVERY FEE
  const deliveryForm = document.getElementById("delivery-fee-form");

  if (deliveryForm) {
    deliveryForm.addEventListener("submit", async event => {
      event.preventDefault();

      const message = document.getElementById("delivery-fee-message");
      const saveButton = deliveryForm.querySelector("button[type='submit']");
      const deliveryFee = Number(
        deliveryForm.elements.delivery_fee.value
      );

      if (
        !Number.isInteger(deliveryFee) ||
        deliveryFee < 0 ||
        deliveryFee > 1000000
      ) {
        message.textContent = "Enter a whole-number delivery fee from ₱0 to ₱1,000,000.";
        message.style.color = "#dc2626";
        return;
      }

      saveButton.disabled = true;
      message.textContent = "Saving delivery fee...";
      message.style.color = "#475569";

      try {
        await api(`/api/admin/bookings/${encodeURIComponent(b.id)}/fees`, {
          method: "PATCH",
          body: JSON.stringify({
            delivery_fee: deliveryFee
          })
        });

        await loadBookings();

        const updatedBooking = allBookings.find(
          booking => String(booking.id) === String(b.id)
        );

        if (updatedBooking) {
          showBookingDetails(updatedBooking);

          const updatedMessage = document.getElementById("delivery-fee-message");

          if (updatedMessage) {
            updatedMessage.textContent = "Delivery fee saved successfully!";
            updatedMessage.style.color = "#15803d";
          }
        }

      } catch (error) {
        message.textContent = error.message;
        message.style.color = "#dc2626";
        saveButton.disabled = false;
      }
    });
  }



  document.getElementById("close-booking-details").onclick = () => {
    modal.style.display = "none";
  };

  modal.onclick = event => {
    if (event.target === modal) {
      modal.style.display = "none";
    }
  };
}


// VEHICLE FILTER OPTIONS
function populateBookingVehicleFilter() {
  const filter = document.getElementById("booking-vehicle-filter");
  if (!filter) return;

  const previousValue = filter.value || "all";

  filter.innerHTML = `
    <option value="all">All vehicles</option>
    ${allVehicles.map(v => `
      <option value="${safe(v.id)}">${safe(v.name)}</option>
    `).join("")}
  `;

  if ([...filter.options].some(o => o.value === previousValue)) {
    filter.value = previousValue;
  }
}


// RENDER AND FILTER ACTIVE BOOKINGS
function renderBookings() {
  const target = document.getElementById("booking-rows");
  if (!target) return;

  const search = (
    document.getElementById("booking-search")?.value || ""
  ).trim().toLowerCase();

  const statusFilter =
    document.getElementById("booking-status-filter")?.value || "all";

  const vehicleFilter =
    document.getElementById("booking-vehicle-filter")?.value || "all";

  const dateFrom =
    document.getElementById("booking-date-from")?.value || "";

  const dateTo =
    document.getElementById("booking-date-to")?.value || "";

  // Completed bookings are displayed in Booking History.
  const activeBookings = allBookings.filter(b =>
    b.status !== "Completed" && !b.deleted_at
  );

  const filtered = activeBookings.filter(b => {
    const matchesSearch = [
      b.id,
      b.customer_name,
      b.phone,
      b.email,
      b.vehicle_name
    ].some(value =>
      String(value ?? "").toLowerCase().includes(search)
    );

    const matchesStatus =
      statusFilter === "all" || b.status === statusFilter;

    const matchesVehicle =
      vehicleFilter === "all" ||
      String(b.vehicle_id) === vehicleFilter;

    const matchesFrom =
      !dateFrom || b.return_date > dateFrom;

    const matchesTo =
      !dateTo || b.pickup_date <= dateTo;

    return (
      matchesSearch &&
      matchesStatus &&
      matchesVehicle &&
      matchesFrom &&
      matchesTo
    );
  });

  filtered.sort(comparePickupSchedule);

  const count = document.getElementById("booking-count");

  if (count) {
    count.textContent =
      `Showing ${filtered.length} of ${activeBookings.length} active booking(s)`;
  }

  target.innerHTML = filtered.length
    ? filtered.map(b => `
        <tr>
          <td><strong>#${safe(b.id)}</strong></td>

          <td>
            <strong>${safe(b.customer_name)}</strong>
            <small>${safe(b.email || "No email provided")}</small>
          </td>

          <td>
            <strong>${safe(b.vehicle_name)}</strong>
          </td>

          <td>
            <strong>${safe(b.pickup_date)}</strong>
            <small>Return: ${safe(b.return_date)}</small>
            <small>${safe(b.rental_type)}</small>
          </td>

          <td>
            ${safe(b.phone)}
            <small>${safe(b.pickup_location || "No location provided")}</small>
          </td>

          <td>
            ${safe(b.message || "No additional message")}
          </td>

          <td>
            <span class="status-label ${safe(b.status).toLowerCase()}">
              ${safe(b.status)}
            </span>
          </td>

          <td>
            <select data-booking="${safe(b.id)}"
              aria-label="Update booking ${safe(b.id)}">

              <option value="Pending" ${b.status === "Pending" ? "selected" : ""}>Pending</option>
              <option value="Approved" ${b.status === "Approved" ? "selected" : ""}>Approved</option>
              <option value="Rejected" ${b.status === "Rejected" ? "selected" : ""}>Rejected</option>
              <option value="Completed" ${b.status === "Completed" ? "selected" : ""}>Completed</option>
            </select>
          </td>

          <td>
            <button
              type="button"
              class="btn secondary"
              data-view-booking="${safe(b.id)}"
            >
              View Details
            </button>

            <button
              type="button"
              class="btn secondary"
              data-trash-booking="${safe(b.id)}"
              style="background:#dc2626;color:white;margin-top:5px"
            >
              Move to Trash
            </button>
          </td>
        </tr>
      `).join("")
    : `<tr><td colspan="9">No active bookings match your search.</td></tr>`;

  // VIEW BOOKING DETAILS
  target.querySelectorAll("button[data-view-booking]").forEach(button => {
    button.addEventListener("click", () => {
      const booking = allBookings.find(
        b => String(b.id) === String(button.dataset.viewBooking)
      );

      if (booking) showBookingDetails(booking);
    });
  });

  // MOVE BOOKING TO TRASH
  target.querySelectorAll("button[data-trash-booking]").forEach(button => {
    button.addEventListener("click", async () => {
      const bookingId = button.dataset.trashBooking;

      const booking = allBookings.find(
        b => String(b.id) === String(bookingId)
      );

      if (!booking) return;

      const confirmed = confirm(
        `Move booking #${bookingId} for ${booking.customer_name} to Trash?\n\n` +
        "You can restore it later from the Trash page."
      );

      if (!confirmed) return;

      button.disabled = true;
      button.textContent = "Moving...";

      showBookingMessage("Moving reservation to Trash...");

      try {
        const result = await api(
          `/api/admin/bookings/${encodeURIComponent(bookingId)}/trash`,
          { method: "PATCH" }
        );

        showBookingMessage(result.message, "success");

        await Promise.all([
          loadBookings(),
          loadBookingCalendar(),
          loadSummary()
        ]);

      } catch (error) {
        showBookingMessage(error.message, "error");
        button.disabled = false;
        button.textContent = "Move to Trash";
      }
    });
  });

  // STATUS UPDATE
  target.querySelectorAll("select[data-booking]").forEach(select => {
    select.addEventListener("change", async () => {
      const bookingId = select.dataset.booking;
      const newStatus = select.value;

      const originalBooking = allBookings.find(
        b => String(b.id) === String(bookingId)
      );

      if (!originalBooking) return;

      const previousStatus = originalBooking.status;

      if (newStatus === "Approved") {
        const confirmed = confirm(
          `Approve booking #${bookingId} for ${originalBooking.customer_name}?\n\n` +
          "The system will check for overlapping approved bookings."
        );

        if (!confirmed) {
          select.value = previousStatus;
          return;
        }
      }

      if (newStatus === "Rejected") {
        if (!confirm(`Reject booking #${bookingId}?`)) {
          select.value = previousStatus;
          return;
        }
      }

      if (newStatus === "Completed") {
        if (!confirm(
          `Mark booking #${bookingId} as Completed?\n\n` +
          "This will move it from Active Bookings to Booking History."
        )) {
          select.value = previousStatus;
          return;
        }
      }

      select.disabled = true;
      showBookingMessage("Updating booking status...");

      try {
        await api(`/api/admin/bookings/${bookingId}`, {
          method: "PATCH",
          body: JSON.stringify({ status: newStatus })
        });

        showBookingMessage(
          `Booking #${bookingId} updated to ${newStatus}.`,
          "success"
        );

        await Promise.all([
  loadBookings(),
  loadManualBookings(),
  loadBookingCalendar(),
  loadSummary()
]);

loadBookingHistory();

      } catch (e) {
        showBookingMessage(e.message, "error");
        select.value = previousStatus;
        select.disabled = false;
      }
    });
  });
}


// ==========================================
// BOOKING HISTORY - COMPLETED RESERVATIONS
// ==========================================

function loadBookingHistory() {
  const target = document.getElementById("booking-history-rows");
  if (!target) return;

  const search = (
    document.getElementById("booking-history-search")?.value || ""
  ).trim().toLowerCase();

  const onlineHistory = (allBookings || [])
    .filter(b => b.status === "Completed" && !b.deleted_at)
    .map(b => ({
      id: b.id,
      customer_name: b.customer_name,
      vehicle_name: b.vehicle_name,
      pickup_date: b.pickup_date,
      return_date: b.return_date,
      phone: b.phone,
      booking_type: "Online Booking",
      rental_amount: null,
      history_id: `online-${b.id}`
    }));

  const manualHistory = (allManualBookings || [])
    .filter(b => b.status === "Completed")
    .map(b => ({
      id: b.id,
      customer_name: b.customer_name,
      vehicle_name: b.vehicle_name,
      pickup_date: b.pickup_date,
      return_date: b.return_date,
      phone: b.phone,
      booking_type: "Manual Reservation",
      rental_amount: b.rental_amount,
      history_id: `manual-${b.id}`
    }));

  const history = [...onlineHistory, ...manualHistory]
    .filter(b => [
      b.id,
      b.customer_name,
      b.vehicle_name,
      b.phone,
      b.booking_type
    ].some(value =>
      String(value ?? "").toLowerCase().includes(search)
    ))
    .sort((a, b) =>
      String(b.return_date || "").localeCompare(
        String(a.return_date || "")
      )
    );

  const count = document.getElementById("booking-history-count");

  if (count) {
    count.textContent = `${history.length} completed record(s)`;
  }

  target.innerHTML = history.length
    ? history.map(b => `
        <tr>
          <td>
            <strong>#${safe(b.id)}</strong>
          </td>

          <td>
            <strong>${safe(b.customer_name)}</strong>
          </td>

          <td>
            ${safe(b.vehicle_name)}
          </td>

          <td>
            <strong>${safe(b.pickup_date)}</strong>
            <small>Return: ${safe(b.return_date)}</small>
          </td>

          <td>
            ${safe(b.phone || "No phone number")}
          </td>

          <td>
            ${safe(b.booking_type)}
          </td>

          <td>
            ${b.rental_amount !== null && b.rental_amount !== undefined
              ? adminMoney(b.rental_amount)
              : "—"}
          </td>

          <td>
            <span class="status-label completed">Completed</span>
          </td>
        </tr>
      `).join("")
    : `<tr><td colspan="8">No completed reservations found.</td></tr>`;
}

// BOOKING HISTORY SEARCH
const historySearch = document.getElementById("booking-history-search");

if (historySearch) {
  historySearch.addEventListener("input", loadBookingHistory);
}

// REFRESH BOOKING HISTORY
const refreshHistoryButton =
  document.getElementById("refresh-booking-history");

if (refreshHistoryButton) {
  refreshHistoryButton.addEventListener("click", async () => {
    await Promise.all([
      loadBookings(),
      loadManualBookings()
    ]);

    loadBookingHistory();
  });
}

// LOAD BOOKINGS
async function loadBookings() {
  const target = document.getElementById("booking-rows");
  if (!target) return;

  target.innerHTML =
    "<tr><td colspan='9'>Loading bookings...</td></tr>";

  try {
    allBookings = await api("/api/admin/bookings");
renderBookingSummary();
renderBookings();
loadBookingHistory();

  } catch (e) {
    target.innerHTML = `
      <tr><td colspan="9">${safe(e.message)}</td></tr>
    `;
  }
}

// SEARCH AND FILTER EVENTS
[
  "booking-search",
  "booking-status-filter",
  "booking-vehicle-filter",
  "booking-date-from",
  "booking-date-to"
].forEach(id => {
  const element = document.getElementById(id);

  if (element) {
    element.addEventListener("input", renderBookings);
    element.addEventListener("change", renderBookings);
  }
});

// REFRESH BUTTON
const refreshButton = document.getElementById("refresh-bookings");

if (refreshButton) {
  refreshButton.addEventListener("click", async () => {
    await Promise.all([
      loadBookings(),
      loadBookingCalendar()
    ]);

    showBookingMessage("Booking list refreshed.", "success");
  });
}


// ==========================================
// VEHICLE MANAGEMENT
// ==========================================

async function loadAdminVehicles() {
  const target = document.getElementById("vehicle-rows");

  try {
    allVehicles = await api("/api/vehicles");

    populateBookingVehicleFilter();
    populateManualVehicleSelect();

    if (!target) return;

    
const seatFilter =
  document.getElementById("vehicle-seat-filter")?.value || "all";

const filteredVehicles = allVehicles.filter(v =>
  seatFilter === "all" ||
  Number(v.seats) === Number(seatFilter)
);

target.innerHTML = filteredVehicles.length
  ? filteredVehicles.map(v => `
      <tr>
        <td>
          <strong>${safe(v.name)}</strong>
          <br>${safe(v.seats)} seats · ${safe(v.transmission)}
        </td>

        <td>${safe(v.category)}</td>

        <td>
          ${adminMoney(v.rate)}/${safe(v.rate_unit)}
        </td>

        <td>
          ${v.available ? "Available" : "Unavailable"}
        </td>

        <td>
          <button
            type="button"
            class="btn"
            data-edit-vehicle="${safe(v.id)}">
            Edit
          </button>

          <button
            type="button"
            class="btn secondary"
            data-vehicle="${safe(v.id)}"
            data-next="${v.available ? 0 : 1}">
            ${v.available ? "Mark unavailable" : "Mark available"}
          </button>
        </td>
      </tr>
    `).join("")
  : "<tr><td colspan='5'>No vehicles found.</td></tr>";

    // EDIT VEHICLE BUTTONS
    target.querySelectorAll("button[data-edit-vehicle]").forEach(button => {
      button.addEventListener("click", () => {
        const vehicle = allVehicles.find(
          v => String(v.id) === button.dataset.editVehicle
        );

        if (vehicle) {
          openEditVehicleForm(vehicle);
        }
      });
    });

    // AVAILABILITY BUTTONS
    target.querySelectorAll("button[data-vehicle]").forEach(button => {
      button.addEventListener("click", async () => {
        button.disabled = true;

        try {
          await api(`/api/admin/vehicles/${button.dataset.vehicle}`, {
            method: "PATCH",
            body: JSON.stringify({
              available: Number(button.dataset.next)
            })
          });

          await loadAdminVehicles();

        } catch (e) {
          alert(e.message);
          button.disabled = false;
        }
      });
    });

  } catch (e) {
    if (target) {
      target.innerHTML = `
        <tr><td colspan="5">${safe(e.message)}</td></tr>
      `;
    }
  }
}


// ==========================================
// MANUAL RESERVATION MANAGEMENT
// ==========================================


// POPULATE MANUAL VEHICLE DROPDOWN BY SEATING CAPACITY
function populateManualVehicleSelect() {
  const select = document.getElementById("manual-vehicle");
  if (!select) return;

  const previousValue = select.value;

  // Get vehicle seating capacity
  function getVehicleSeats(vehicle) {
    const capacity =
      vehicle.seats ??
      vehicle.seat_count ??
      vehicle.seating_capacity ??
      vehicle.passenger_capacity ??
      vehicle.capacity;

    if (capacity !== undefined && capacity !== null && capacity !== "") {
      const number = parseInt(
        String(capacity).match(/\d+/)?.[0],
        10
      );

      if ([5, 7, 15].includes(number)) return number;
    }

    // Fallback using vehicle name
    const name = String(vehicle.name || "").toLowerCase();

    if (/commuter|urvan|nv350|hiace/.test(name)) return 15;

    if (/avanza|xpander|innova|livina/.test(name)) return 7;

    if (/wigo|vios|mirage|strada|ranger|triton|travis/.test(name)) {
      return 5;
    }

    return 0;
  }

  // Group vehicles in the requested order
  const groups = [5, 7, 15].map(seats => ({
    seats,
    vehicles: allVehicles
      .filter(vehicle => getVehicleSeats(vehicle) === seats)
      .sort((a, b) =>
        String(a.name).localeCompare(String(b.name))
      )
  }));

  const otherVehicles = allVehicles.filter(
    vehicle => ![5, 7, 15].includes(getVehicleSeats(vehicle))
  );

  select.innerHTML = `
    <option value="">Select vehicle</option>

    ${groups.map(group => group.vehicles.length ? `
      <optgroup label="${group.seats} SEATERS">
        ${group.vehicles.map(vehicle => `
          <option value="${safe(vehicle.id)}">
            ${safe(vehicle.name)}
          </option>
        `).join("")}
      </optgroup>
    ` : "").join("")}

    ${otherVehicles.length ? `
      <optgroup label="OTHER VEHICLES">
        ${otherVehicles.map(vehicle => `
          <option value="${safe(vehicle.id)}">
            ${safe(vehicle.name)}
          </option>
        `).join("")}
      </optgroup>
    ` : ""}
  `;

  // Preserve selected vehicle when editing
  if ([...select.options].some(option => option.value === previousValue)) {
    select.value = previousValue;
  }
}


// ==========================================
// MANUAL RESERVATION DURATION CALCULATOR
// ==========================================

function calculateManualRentalDuration() {
  const pickupDate = document.getElementById("manual-pickup-date")?.value;
  const pickupTime = document.getElementById("manual-pickup-time")?.value;
  const returnDate = document.getElementById("manual-return-date")?.value;
  const returnTime = document.getElementById("manual-return-time")?.value;

  const durationField = document.getElementById("manual-rental-duration");

  if (!durationField) return;

  if (!pickupDate || !pickupTime || !returnDate || !returnTime) {
    durationField.value = "Enter dates and times";
    return;
  }

  const pickup = new Date(`${pickupDate}T${pickupTime}:00`);
  const pullout = new Date(`${returnDate}T${returnTime}:00`);

  const difference = pullout.getTime() - pickup.getTime();

  if (difference <= 0) {
    durationField.value = "Invalid rental period";
    return;
  }

  const totalMinutes = Math.floor(difference / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  durationField.value = minutes
    ? `${hours} hours ${minutes} minutes`
    : `${hours} hours`;
}

// Update duration whenever dates or times change
[
  "manual-pickup-date",
  "manual-pickup-time",
  "manual-return-date",
  "manual-return-time"
].forEach(id => {
  const field = document.getElementById(id);

  if (field) {
    field.addEventListener("change", calculateManualRentalDuration);
  }
});

// ==========================================
// MANUAL RESERVATION DURATION CALCULATOR
// ==========================================

function calculateManualRentalDuration() {
  const pickupDate = document.getElementById("manual-pickup-date")?.value;
  const pickupTime = document.getElementById("manual-pickup-time")?.value;
  const returnDate = document.getElementById("manual-return-date")?.value;
  const returnTime = document.getElementById("manual-return-time")?.value;

  const durationField = document.getElementById("manual-rental-duration");

  if (!durationField) return;

  if (!pickupDate || !pickupTime || !returnDate || !returnTime) {
    durationField.value = "Enter dates and times";
    return;
  }

  const pickup = new Date(`${pickupDate}T${pickupTime}:00`);
  const pullout = new Date(`${returnDate}T${returnTime}:00`);

  const difference = pullout.getTime() - pickup.getTime();

  if (difference <= 0) {
    durationField.value = "Invalid rental period";
    return;
  }

  const totalMinutes = Math.floor(difference / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  durationField.value = minutes
    ? `${hours} hours ${minutes} minutes`
    : `${hours} hours`;
}

// Recalculate whenever dates or times change
[
  "manual-pickup-date",
  "manual-pickup-time",
  "manual-return-date",
  "manual-return-time"
].forEach(id => {
  const field = document.getElementById(id);

  if (field) {
    field.addEventListener("change", calculateManualRentalDuration);
  }
});



// ==========================================
// LOAD MANUAL RESERVATIONS
// WITH ATTACHMENT VIEWER
// ==========================================

async function loadManualBookings() {
  const target = document.getElementById("manual-booking-rows");
  if (!target) return;

  target.innerHTML = `
    <tr><td colspan="8">Loading manual reservations...</td></tr>
  `;

  try {
    allManualBookings = await api("/api/admin/manual-bookings");

    renderBookingSummary();
    loadBookingHistory();

    const activeManualBookings = allManualBookings.filter(
      booking => booking.status !== "Completed"
    );

    target.innerHTML = activeManualBookings.length
      ? activeManualBookings.slice().sort(comparePickupSchedule).map(booking => `
          <tr>
            <td><strong>#${safe(booking.id)}</strong></td>

            <td>
              <strong>${safe(booking.customer_name)}</strong>
              <small>${safe(booking.phone || "No phone number")}</small>
            </td>

            <td>
              <strong>${safe(booking.vehicle_name)}</strong>
              <small style="display:block;color:#15803d;font-weight:600;">
                Rental: ₱${Number(booking.rental_amount || 0).toLocaleString("en-PH", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2
                })}
              </small>
            </td>

            <td>
              <strong>${safe(booking.pickup_date)}</strong>
              <small>Pick-up: ${safe(formatTime12Hour(booking.pickup_time))}</small>

              <strong style="display:block;margin-top:6px">
                ${safe(booking.return_date)}
              </strong>
              <small>Pull-out: ${safe(formatTime12Hour(booking.return_time))}</small>
            </td>

            <td>${safe(booking.booking_source)}</td>

            <td>
              <span class="status-label ${safe(booking.status).toLowerCase()}">
                ${safe(booking.status)}
              </span>
            </td>

            <!-- ATTACHMENTS BUTTON -->
            <td>
              <button
                type="button"
                class="btn secondary"
                data-view-manual-attachments="${safe(booking.id)}"
              >
                View Attachments
              </button>
            </td>

            <!-- EDIT BUTTON -->
            <td>
              <button
                type="button"
                class="btn secondary"
                data-edit-manual="${safe(booking.id)}"
              >
                Edit
              </button>
            </td>
          </tr>
        `).join("")
      : `<tr><td colspan="8">No manual reservations recorded yet.</td></tr>`;

    // EDIT RESERVATION
    target.querySelectorAll("[data-edit-manual]").forEach(button => {
      button.addEventListener("click", () => {
        const booking = allManualBookings.find(
          item => String(item.id) === String(button.dataset.editManual)
        );

        if (booking) editManualBooking(booking);
      });
    });

    // VIEW RESERVATION ATTACHMENTS
    target.querySelectorAll("[data-view-manual-attachments]").forEach(button => {
      button.addEventListener("click", async () => {
        const reservationId = button.dataset.viewManualAttachments;

        const viewer = document.getElementById("manual-attachments-viewer");
        const title = document.getElementById("manual-attachments-title");
        const message = document.getElementById("manual-attachments-message");
        const content = document.getElementById("manual-attachments-content");

        if (!viewer || !title || !message || !content) return;

        const booking = allManualBookings.find(
          item => String(item.id) === String(reservationId)
        );

        title.textContent = `Attachments - Reservation #${reservationId}`;
        message.textContent = "Loading uploaded files...";
        content.innerHTML = "";
        viewer.style.display = "block";

        viewer.scrollIntoView({
          behavior: "smooth",
          block: "start"
        });

        try {
          const attachments = await api(
            `/api/admin/manual-bookings/${encodeURIComponent(reservationId)}/attachments`
          );

          const categories = {
            customer_documents: "Customer Documents",
            payment_receipts: "Payment Proof",
            vehicle_photos: "Vehicle Pictures",
            agreements: "Rental Agreements / Booking Forms",
            other_files: "Other Attachments"
          };

          message.textContent = booking
            ? `Customer: ${booking.customer_name}`
            : "Uploaded reservation files.";

          if (!attachments || attachments.length === 0) {
            content.innerHTML = `
              <p style="color:#64748b;">
                No attachments uploaded for this reservation.
              </p>
            `;
            return;
          }

          content.innerHTML = Object.entries(categories).map(([category, label]) => {
            const files = attachments.filter(file => file.category === category);

            if (!files.length) return "";

            return `
              <div style="
                background:#fff;
                border:1px solid #e2e8f0;
                border-radius:10px;
                padding:15px;
                margin-bottom:14px;
              ">
                <h4 style="margin:0 0 12px;">
                  ${label} (${files.length})
                </h4>

                ${files.map(file => `
                  <div style="
                    display:flex;
                    justify-content:space-between;
                    align-items:center;
                    gap:12px;
                    flex-wrap:wrap;
                    padding:10px 0;
                    border-top:1px solid #f1f5f9;
                  ">
                    <div>
                      <strong>${safe(file.original_name)}</strong>
                      <small style="display:block;color:#64748b;">
                        ${(Number(file.file_size || 0) / 1024).toFixed(1)} KB
                        · ${safe(file.mime_type)}
                      </small>
                    </div>

                    <a
                      href="${safe(file.url)}"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="btn secondary"
                    >
                      Open File
                    </a>
                  </div>
                `).join("")}
              </div>
            `;
          }).join("");

        } catch (error) {
          message.textContent = "Unable to load reservation attachments.";

          content.innerHTML = `
            <p style="color:#dc2626;">
              ${safe(error.message)}
            </p>
          `;
        }
      });
    });

  } catch (error) {
    target.innerHTML = `
      <tr><td colspan="8">${safe(error.message)}</td></tr>
    `;
  }
}


// CLOSE MANUAL RESERVATION ATTACHMENT VIEWER
document.getElementById("close-manual-attachments")
  ?.addEventListener("click", () => {
    const viewer = document.getElementById("manual-attachments-viewer");

    if (viewer) {
      viewer.style.display = "none";
    }
  });



// EDIT MANUAL RESERVATION
function editManualBooking(booking) {
  const form = document.getElementById("manual-booking-form");
  if (!form) return;

  document.getElementById("manual-booking-id").value = booking.id;
  document.getElementById("manual-customer-name").value =
    booking.customer_name || "";
  document.getElementById("manual-phone").value = booking.phone || "";
  document.getElementById("manual-vehicle").value =
    String(booking.vehicle_id);
  document.getElementById("manual-source").value =
    booking.booking_source;
  document.getElementById("manual-pickup-date").value =
    booking.pickup_date;
document.getElementById("manual-pickup-time").value =
  booking.pickup_time || "08:00";
  document.getElementById("manual-return-date").value =
    booking.return_date;
    document.getElementById("manual-return-time").value =
  booking.return_time || "08:00";
  document.getElementById("manual-rental-amount").value =
  booking.rental_amount ?? "";

calculateManualRentalDuration();
  document.getElementById("manual-status").value =
    booking.status;
  document.getElementById("manual-notes").value =
    booking.notes || "";

  document.getElementById("manual-form-title").textContent =
    `Edit Manual Reservation #${booking.id}`;

  document.getElementById("manual-save-button").textContent =
    "Update Reservation";

  document.getElementById("manual-cancel-edit").style.display =
    "inline-block";

  const message = document.getElementById("manual-booking-message");

  message.textContent = `Editing reservation #${booking.id}.`;
  message.style.color = "#475569";

  form.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}


// RESET MANUAL RESERVATION FORM
function resetManualBookingForm() {
  const form = document.getElementById("manual-booking-form");
  if (!form) return;

  form.reset();

    document.getElementById("manual-rental-duration").value = "0 hours";
  document.getElementById("manual-rental-amount").value = "";

  document.getElementById("manual-booking-id").value = "";

  document.getElementById("manual-form-title").textContent =
    "Add Manual Reservation";

  document.getElementById("manual-save-button").textContent =
    "Save Reservation";

  document.getElementById("manual-cancel-edit").style.display =
    "none";
}



// ==========================================
// SAVE OR UPDATE MANUAL RESERVATION
// WITH FILE ATTACHMENTS
// ==========================================

const manualBookingForm =
  document.getElementById("manual-booking-form");

if (manualBookingForm) {
  manualBookingForm.addEventListener("submit", async event => {
    event.preventDefault();

    const message = document.getElementById("manual-booking-message");
    const saveButton = document.getElementById("manual-save-button");

    const formData = new FormData(manualBookingForm);

    const reservationId = formData.get("id");
    formData.delete("id");

    const fileFields = [
      "customer_documents",
      "payment_receipts",
      "vehicle_photos",
      "agreements",
      "other_files"
    ];

    // Remove empty file input entries.
    fileFields.forEach(field => {
      formData.delete(field);

      const input = document.querySelector(
        `input[name="${field}"]`
      );

      if (input) {
        Array.from(input.files).forEach(file => {
          if (file && file.size > 0) {
            formData.append(field, file);
          }
        });
      }
    });

    const pickupDate = formData.get("pickup_date");
    const pickupTime = formData.get("pickup_time");
    const returnDate = formData.get("return_date");
    const returnTime = formData.get("return_time");

    const pickupDateTime = new Date(
      `${pickupDate}T${pickupTime}:00`
    );

    const returnDateTime = new Date(
      `${returnDate}T${returnTime}:00`
    );

    if (
      !pickupDate ||
      !pickupTime ||
      !returnDate ||
      !returnTime ||
      Number.isNaN(pickupDateTime.getTime()) ||
      Number.isNaN(returnDateTime.getTime()) ||
      returnDateTime <= pickupDateTime
    ) {
      message.textContent =
        "Return date and time must be later than pick-up date and time.";

      message.style.color = "#dc2626";
      return;
    }

    saveButton.disabled = true;
    message.textContent = "Saving reservation and attachments...";
    message.style.color = "#475569";

    try {
      await api(
        reservationId
          ? `/api/admin/manual-bookings/${encodeURIComponent(reservationId)}`
          : "/api/admin/manual-bookings",
        {
          method: reservationId ? "PATCH" : "POST",
          body: formData
        }
      );

      resetManualBookingForm();

      message.textContent = reservationId
        ? "Manual reservation and attachments updated successfully!"
        : "Manual reservation and attachments created successfully!";

      message.style.color = "#15803d";

      await Promise.all([
        loadManualBookings(),
        loadBookingCalendar()
      ]);

    } catch (error) {
      message.textContent = error.message;
      message.style.color = "#dc2626";

    } finally {
      saveButton.disabled = false;
    }
  });
}



// CANCEL EDIT
const cancelManualEdit =
  document.getElementById("manual-cancel-edit");

if (cancelManualEdit) {
  cancelManualEdit.addEventListener("click", () => {
    resetManualBookingForm();

    const message =
      document.getElementById("manual-booking-message");

    message.textContent = "Edit cancelled.";
    message.style.color = "#475569";
  });
}


// REFRESH MANUAL RESERVATIONS
const refreshManualButton =
  document.getElementById("refresh-manual-bookings");

if (refreshManualButton) {
  refreshManualButton.addEventListener("click", async () => {
    await loadManualBookings();
  });
}

// ==========================================
// VEHICLE PHOTO UPLOAD + PREVIEW
// ==========================================

async function uploadVehiclePhoto(file) {
  if (!file) return "";

  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

  if (!allowedTypes.includes(file.type)) {
    throw new Error("Only JPG, PNG and WEBP photos are allowed.");
  }

  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Vehicle photo must not exceed 5 MB.");
  }

  const formData = new FormData();
  formData.append("image", file);

  const result = await api("/api/admin/vehicle-image", {
    method: "POST",
    body: formData
  });

  return result.image;
}


// ADD PHOTO PREVIEW
function setupVehiclePhotoPreview(inputId, previewId) {
  const input = document.getElementById(inputId);
  const preview = document.getElementById(previewId);

  if (!input || !preview) return;

  input.addEventListener("change", () => {
    const file = input.files[0];

    if (!file) {
      preview.style.display = "none";
      preview.removeAttribute("src");
      return;
    }

    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      alert("Choose a JPG, PNG or WEBP photo up to 5 MB.");
      input.value = "";
      preview.style.display = "none";
      preview.removeAttribute("src");
      return;
    }

    preview.src = URL.createObjectURL(file);
    preview.style.display = "block";
  });
}

setupVehiclePhotoPreview(
  "vehicle-photo",
  "vehicle-photo-preview"
);

setupVehiclePhotoPreview(
  "edit-vehicle-photo",
  "edit-vehicle-photo-preview"
);


// ==========================================
// ADD VEHICLE FORM WITH PHOTO UPLOAD
// ==========================================

const vehicleForm = document.getElementById("vehicle-form");

if (vehicleForm) {
  vehicleForm.addEventListener("submit", async e => {
    e.preventDefault();

    const msg = document.getElementById("vehicle-message");
    const button = vehicleForm.querySelector(
      'button[type="submit"]'
    );

    try {
      button.disabled = true;
      msg.textContent = "Preparing vehicle information...";

      const formData = new FormData(vehicleForm);

      const photo = formData.get("vehicle_photo");

      let imagePath = "";

      if (photo && photo.size > 0) {
        msg.textContent = "Uploading vehicle photo...";
        imagePath = await uploadVehiclePhoto(photo);
      }

      const vehicleData = {
        name: formData.get("name"),
        category: formData.get("category"),
        seats: formData.get("seats"),
        transmission: formData.get("transmission"),
        rate: formData.get("rate"),
        rate_unit: formData.get("rate_unit"),
        image: imagePath,
        description: formData.get("description")
      };

      msg.textContent = "Saving vehicle...";

      await api("/api/admin/vehicles", {
        method: "POST",
        body: JSON.stringify(vehicleData)
      });

      msg.textContent = "Vehicle added successfully!";
      msg.style.color = "#15803d";

      vehicleForm.reset();

      document.getElementById(
        "vehicle-photo-preview"
      ).style.display = "none";

      await loadAdminVehicles();

    } catch (error) {
      msg.textContent = error.message;
      msg.style.color = "#dc2626";

    } finally {
      button.disabled = false;
    }
  });
}





// ==========================================
// CLICKABLE BOOKING CALENDAR
// PICK-UP / RENTED / PULL-OUT
// ONLINE + MANUAL RESERVATIONS
// FILTER BY 5 / 7 / 15 SEATERS
// ==========================================


function formatTime12Hour(time) {
  if (!time) return "Time not specified";

  const [hours, minutes] = String(time).split(":");

  const date = new Date();
  date.setHours(Number(hours), Number(minutes), 0, 0);

  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
}

async function loadBookingCalendar() {
  const target = document.getElementById("booking-calendar");
  if (!target) return;

  try {
    const [bookings, vehicles, manualBookings] = await Promise.all([
      api("/api/admin/bookings"),
      api("/api/vehicles"),
      api("/api/admin/manual-bookings")
    ]);

    let month = new Date();
let selectedVehicle = "all";
let selectedDate = "";

// AVAILABILITY CHECKER TIMES
let availabilityPickupTime = "08:00";
let availabilityReturnTime = "20:00";

    // ==========================================
    // DETERMINE VEHICLE SEATING CAPACITY
    // ==========================================

    function getVehicleSeats(v) {
      const capacity =
        v.seats ??
        v.seat_count ??
        v.seating_capacity ??
        v.passenger_capacity ??
        v.capacity;

      if (capacity !== undefined && capacity !== null && capacity !== "") {
        const number = parseInt(String(capacity).match(/\d+/)?.[0], 10);

        if ([5, 7, 15].includes(number)) return number;
      }

      // FALLBACK: IDENTIFY VEHICLE USING ITS NAME
      const name = String(v.name || "").toLowerCase();

      if (/commuter|urvan|nv350|hiace/.test(name)) return 15;

      if (/avanza|xpander|innova|livina/.test(name)) return 7;

      if (/wigo|vios|mirage|strada|ranger|triton|travis/.test(name)) {
        return 5;
      }

      return 0;
    }

    // GROUP VEHICLES BY SEATING CAPACITY
    const vehicleGroups = [5, 7, 15].map(seats => ({
      seats,
      vehicles: vehicles
        .filter(v => getVehicleSeats(v) === seats)
        .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    }));

    const otherVehicles = vehicles.filter(
      v => ![5, 7, 15].includes(getVehicleSeats(v))
    );

    // ==========================================
    // ONLINE BOOKINGS
    // ==========================================

    const getFilteredBookings = () => bookings.filter(b =>
      (selectedVehicle === "all" ||
        String(b.vehicle_id) === selectedVehicle) &&
      ["Pending", "Approved"].includes(b.status)
    );

    // ==========================================
    // MANUAL RESERVATIONS
    // ==========================================

    const getFilteredManualBookings = () => manualBookings.filter(b =>
      (selectedVehicle === "all" ||
        String(b.vehicle_id) === selectedVehicle) &&
      b.status === "Confirmed"
    );

    // ==========================================
    // PICK-UP / RENTED / PULL-OUT
    // ==========================================

    function getBookingEvent(b, date) {
      if (b.pickup_date === date) return "pickup";
      if (b.return_date === date) return "pullout";

      if (b.pickup_date < date && b.return_date > date) {
        return "occupied";
      }

      return null;
    }
// ==========================================
// VEHICLE AVAILABILITY CHECKER
// ==========================================

function hasTimeOverlap(existing, requested) {
  const existingStart = new Date(
    `${existing.pickup_date}T${existing.pickup_time || "00:00"}:00`
  );

  const existingEnd = new Date(
    `${existing.return_date}T${existing.return_time || "23:59"}:00`
  );

  const requestedStart = new Date(
    `${requested.date}T${requested.pickupTime}:00`
  );

  const requestedEnd = new Date(
    `${requested.date}T${requested.returnTime}:00`
  );

  return (
    existingStart < requestedEnd &&
    existingEnd > requestedStart
  );
}

function getVehicleAvailability(vehicle, date, pickupTime, returnTime) {
  const requested = {
    date,
    pickupTime,
    returnTime
  };

  // APPROVED ONLINE BOOKINGS
  const onlineConflict = bookings.find(b =>
    String(b.vehicle_id) === String(vehicle.id) &&
    b.status === "Approved" &&
    hasTimeOverlap(b, requested)
  );

  if (onlineConflict) {
    return {
      status: "Reserved",
      reason: `Online booking #${onlineConflict.id}`
    };
  }

  // CONFIRMED MANUAL RESERVATIONS
  const manualConflict = manualBookings.find(b =>
    String(b.vehicle_id) === String(vehicle.id) &&
    b.status === "Confirmed" &&
    hasTimeOverlap(b, requested)
  );

  if (manualConflict) {
    return {
      status: "Reserved",
      reason: `Manual reservation #${manualConflict.id}`
    };
  }

  // PENDING ONLINE BOOKINGS
  const pendingConflict = bookings.find(b =>
    String(b.vehicle_id) === String(vehicle.id) &&
    b.status === "Pending" &&
    hasTimeOverlap(b, requested)
  );

  if (pendingConflict) {
    return {
      status: "Pending",
      reason: `Pending booking #${pendingConflict.id}`
    };
  }

  return {
    status: "Available",
    reason: "No overlapping reservation"
  };
}
    // ==========================================
    // RENDER CALENDAR
    // ==========================================

    function render() {
      const year = month.getFullYear();
      const monthIndex = month.getMonth();

      const firstDay = new Date(year, monthIndex, 1).getDay();
      const days = new Date(year, monthIndex + 1, 0).getDate();

      const filtered = getFilteredBookings();
      const filteredManual = getFilteredManualBookings();

      const cells = [];

      // EMPTY DAYS
      for (let i = 0; i < firstDay; i++) {
        cells.push("<div class='calendar-empty'></div>");
      }

      // CALENDAR DATES
      for (let day = 1; day <= days; day++) {
        const date =
          `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

        // ONLINE EVENTS
        const onlineEvents = filtered
          .map(b => ({
            booking: b,
            event: getBookingEvent(b, date),
            type: "online"
          }))
          .filter(item => item.event !== null);

        // MANUAL EVENTS
const manualEvents = filteredManual.flatMap(b => {
  // Same-day manual reservation: show BOTH events
  if (b.pickup_date === date && b.return_date === date) {
    return [
      {
        booking: b,
        event: "pickup",
        type: "manual"
      },
      {
        booking: b,
        event: "pullout",
        type: "manual"
      }
    ];
  }

  const event = getBookingEvent(b, date);

  return event
    ? [{
        booking: b,
        event,
        type: "manual"
      }]
    : [];
});

        // COMBINE EVENTS
        const dayEvents = [...onlineEvents, ...manualEvents].sort((a, b) => {
          const timeA = String(
            a.event === "pullout"
              ? a.booking.return_time || "99:99"
              : a.booking.pickup_time || "99:99"
          );

          const timeB = String(
            b.event === "pullout"
              ? b.booking.return_time || "99:99"
              : b.booking.pickup_time || "99:99"
          );

          return timeA.localeCompare(timeB);
        });

        cells.push(`
          <button type="button"
            class="calendar-day ${selectedDate === date ? "selected-date" : ""}"
            data-date="${date}">

            <strong>${day}</strong>

            ${dayEvents.length ? `
              <span class="calendar-count">
                ${dayEvents.length} event${dayEvents.length === 1 ? "" : "s"}
              </span>
            ` : ""}

          
${dayEvents.map(({ booking: b, event, type }) => {
  const eventLabels = {
    pickup: "PICK-UP UNIT",
    occupied: "EXTEND",
    pullout: "PULL-OUT UNIT"
  };

  const eventTime = event === "pullout"
    ? b.return_time
    : b.pickup_time;

  return `
    <div class="calendar-event ${event} ${safe(b.status).toLowerCase()}">
      <b>${safe(b.vehicle_name)}</b><br>
      <strong>${eventLabels[event]}</strong><br>
      <small>
        ${eventTime ? safe(formatTime12Hour(eventTime)) : "Time not specified"}
      </small><br>
      <small>
        ${type === "manual" ? "MANUAL • " : ""}
        ${safe(b.status)}
      </small>
    </div>
  `;
}).join("")}


          </button>
        `);
      }

      // ==========================================
      // SELECTED DATE BOOKINGS
      // ==========================================

      const selectedBookings = selectedDate
        ? filtered.filter(b =>
            b.pickup_date <= selectedDate &&
            b.return_date >= selectedDate
          )
        : [];

      const selectedManualBookings = selectedDate
        ? filteredManual.filter(b =>
            b.pickup_date <= selectedDate &&
            b.return_date >= selectedDate
          )
        : [];

      // COMBINE ONLINE AND MANUAL SCHEDULES
const combinedSchedules = [
  // ONLINE BOOKINGS
  ...selectedBookings.flatMap(b => {
    const event = getBookingEvent(b, selectedDate);

    return event
      ? [{
          booking: b,
          type: "online",
          event
        }]
      : [];
  }),

  // MANUAL RESERVATIONS
  ...selectedManualBookings.flatMap(b => {

    // SAME-DAY RENTAL: SHOW BOTH PICK-UP AND PULL-OUT
    if (
      b.pickup_date === selectedDate &&
      b.return_date === selectedDate
    ) {
      return [
        {
          booking: b,
          type: "manual",
          event: "pickup"
        },
        {
          booking: b,
          type: "manual",
          event: "pullout"
        }
      ];
    }

    const event = getBookingEvent(b, selectedDate);

    return event
      ? [{
          booking: b,
          type: "manual",
          event
        }]
      : [];
  })

].sort((a, b) => {
  const timeA = a.event === "pullout"
    ? a.booking.return_time || "99:99"
    : a.booking.pickup_time || "99:99";

  const timeB = b.event === "pullout"
    ? b.booking.return_time || "99:99"
    : b.booking.pickup_time || "99:99";

  return String(timeA).localeCompare(String(timeB));
});

      // ==========================================
      // VEHICLE FILTER OPTIONS
      // ==========================================

      const vehicleOptions = vehicleGroups.map(group => {
        if (!group.vehicles.length) return "";

        return `
          <optgroup label="${group.seats} SEATERS">
            ${group.vehicles.map(v => `
              <option value="${safe(v.id)}"
                ${String(v.id) === selectedVehicle ? "selected" : ""}>
                ${safe(v.name)}
              </option>
            `).join("")}
          </optgroup>
        `;
      }).join("");

      const otherVehicleOptions = otherVehicles.length ? `
        <optgroup label="OTHER VEHICLES">
          ${otherVehicles.map(v => `
            <option value="${safe(v.id)}"
              ${String(v.id) === selectedVehicle ? "selected" : ""}>
              ${safe(v.name)}
            </option>
          `).join("")}
        </optgroup>
      ` : "";

            // ==========================================
      // CALENDAR HTML
      // ==========================================
      const today = new Date();

      const defaultAvailabilityDate =
        `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

      target.innerHTML = `
        <div class="calendar-toolbar">

          <button type="button" class="btn secondary" id="calendar-prev">
            Previous
          </button>

          <h2>
            ${month.toLocaleDateString("en-PH", {
              month: "long",
              year: "numeric"
            })}
          </h2>

          <button type="button" class="btn secondary" id="calendar-next">
            Next
          </button>

        </div>

        <label class="calendar-filter">
          Filter vehicle:

          <select id="calendar-vehicle">
            <option value="all">All Vehicles</option>
            ${vehicleOptions}
            ${otherVehicleOptions}
          </select>
        </label>

        <p class="calendar-help">
          Click a date to see scheduled pick-ups, rented units and pull-outs.
        </p>

        <!-- VEHICLE AVAILABILITY CHECKER -->
        <div class="availability-panel" style="background:#fff;padding:20px;border:1px solid #e2e8f0;border-radius:14px;margin:20px 0;">

          <h2>Check Vehicle Availability</h2>

          <p style="color:#64748b;">
            Select a date and rental period to see which vehicles are available.
          </p>

          <div style="display:flex;flex-wrap:wrap;gap:15px;align-items:end;">

            <label>
              Rental Date
              <input
                type="date"
                id="availability-date"
                value="${selectedDate || defaultAvailabilityDate}"
                style="padding:12px;border:1px solid #cbd5e1;border-radius:8px;"
              >
            </label>

            <label>
              Pick-up Time
              <input
                type="time"
                id="availability-pickup-time"
                value="${availabilityPickupTime}"
                style="padding:12px;border:1px solid #cbd5e1;border-radius:8px;"
              >
            </label>

            <label>
              Return Time
              <input
                type="time"
                id="availability-return-time"
                value="${availabilityReturnTime}"
                style="padding:12px;border:1px solid #cbd5e1;border-radius:8px;"
              >
            </label>

            <button
              type="button"
              id="check-availability"
              style="padding:12px 20px;background:#0b2342;color:white;border:0;border-radius:8px;cursor:pointer;font-weight:600;"
            >
              Check Availability
            </button>

            <button
              type="button"
              id="reset-availability"
              style="padding:12px 20px;background:#e2e8f0;color:#334155;border:0;border-radius:8px;cursor:pointer;font-weight:600;"
            >
              Clear
            </button>

          </div>

          <div id="availability-results" style="margin-top:18px;"></div>

        </div>

        <!-- CALENDAR GRID -->
        <div class="calendar-grid">

          ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
            .map(d => `<div class="calendar-heading">${d}</div>`)
            .join("")}

          ${cells.join("")}

        </div>

        <!-- SELECTED DATE BOOKINGS -->
        <div class="selected-bookings">

          <h2>
            ${selectedDate
              ? `Vehicle Schedule for ${selectedDate}`
              : "Select a date"}
          </h2>

          ${selectedDate && !combinedSchedules.length
            ? "<p>No scheduled vehicle movements for this date.</p>"
            : ""}

          ${combinedSchedules.map(({ booking: b, type, event }) => {

            const eventLabel = {
              pickup: "PICK-UP UNIT",
              occupied: "EXTEND",
              pullout: "PULL-OUT UNIT"
            };

            return `
              <div class="booking-detail-card">

                <h3>
                  ${type === "manual" ? "Manual Reservation" : "Online Booking"}
                  #${safe(b.id)} — ${safe(b.customer_name)}
                </h3>

                <p>
                  <strong>Today's Schedule:</strong>
                  <span class="calendar-event ${event}">
                    ${eventLabel[event]}
                  </span>
                </p>

                <p><strong>Vehicle:</strong> ${safe(b.vehicle_name)}</p>
                <p><strong>Phone:</strong> ${safe(b.phone || "Not provided")}</p>

                <p><strong>Pick-up Date:</strong> ${safe(b.pickup_date)}</p>
                <p><strong>Pick-up Time:</strong> ${safe(b.pickup_time ? formatTime12Hour(b.pickup_time) : "Time not specified")}</p>

                <p><strong>Pull-out / Return Date:</strong> ${safe(b.return_date)}</p>
                <p><strong>Return Time:</strong> ${safe(b.return_time ? formatTime12Hour(b.return_time) : "Time not specified")}</p>

                ${type === "online" ? `
                  <p><strong>Email:</strong> ${safe(b.email || "Not provided")}</p>
                  <p><strong>Location:</strong> ${safe(b.pickup_location || "Not provided")}</p>
                  <p><strong>Rental Type:</strong> ${safe(b.rental_type || "Not provided")}</p>
                  <p><strong>Message:</strong> ${safe(b.message || "None")}</p>
                ` : `
                  <p><strong>Booking Source:</strong> ${safe(b.booking_source || "Not provided")}</p>
                  <p><strong>Notes:</strong> ${safe(b.notes || "None")}</p>
                `}

                <p>
                  <strong>Status:</strong>
                  <span class="status-label ${safe(b.status).toLowerCase()}">
                    ${safe(b.status)}
                  </span>
                </p>

                ${type === "online" ? `
                  <button
                    type="button"
                    class="btn secondary"
                    data-calendar-view="${safe(b.id)}"
                  >
                    View Full Details
                  </button>
                ` : `
                  <button
                    type="button"
                    class="btn secondary"
                    data-calendar-manual-edit="${safe(b.id)}"
                  >
                    Edit Manual Reservation
                  </button>
                `}

              </div>
            `;
          }).join("")}

          ${!selectedDate
            ? "<p>Choose a date on the calendar to view vehicle schedules.</p>"
            : ""}

        </div>

        <!-- CALENDAR LEGEND -->
        <div class="calendar-legend">
          <span><span class="pickup-dot"></span> Pick-up Unit</span>
          <span><span class="occupied-dot"></span> Extend</span>
          <span><span class="pullout-dot"></span> Pull-out Unit</span>
          <span><span class="pending-dot"></span> Pending Booking</span>
          <span><span class="approved-dot"></span> Approved Booking</span>
          <span>Manual Reservation</span>
        </div>
      `;

      // ==========================================
      // CALENDAR NAVIGATION
      // ==========================================

      document.getElementById("calendar-prev").onclick = () => {
        month = new Date(year, monthIndex - 1, 1);
        selectedDate = "";
        render();
      };

      document.getElementById("calendar-next").onclick = () => {
        month = new Date(year, monthIndex + 1, 1);
        selectedDate = "";
        render();
      };

      // ==========================================
      // VEHICLE FILTER
      // ==========================================

      document.getElementById("calendar-vehicle").onchange = e => {
        selectedVehicle = e.target.value;
        selectedDate = "";
        render();
      };

      // ==========================================
      // CLICK CALENDAR DATE
      // ==========================================

      target.querySelectorAll("[data-date]").forEach(button => {
        button.onclick = () => {
          selectedDate = button.dataset.date;
          render();
        };
      });

      // ==========================================
      // ONLINE BOOKING DETAILS
      // ==========================================

      target.querySelectorAll("[data-calendar-view]").forEach(button => {
        button.onclick = () => {
          const booking = bookings.find(
            b => String(b.id) === String(button.dataset.calendarView)
          );

          if (booking) showBookingDetails(booking);
        };
      });

 
      // ==========================================
      // EDIT MANUAL RESERVATION
      // ==========================================

      target.querySelectorAll("[data-calendar-manual-edit]").forEach(button => {
        button.onclick = () => {
          const booking = manualBookings.find(
            b => String(b.id) === String(button.dataset.calendarManualEdit)
          );

          if (booking) editManualBooking(booking);
        };
      });

      
      // ==========================================
      // VEHICLE AVAILABILITY CHECKER
      // ==========================================

      const availabilityDate = document.getElementById("availability-date");
      const availabilityPickup = document.getElementById("availability-pickup-time");
      const availabilityReturn = document.getElementById("availability-return-time");
      const checkAvailabilityButton = document.getElementById("check-availability");

      const resetAvailabilityButton =
        document.getElementById("reset-availability");

      function renderAvailability() {
        const results = document.getElementById("availability-results");

        if (!availabilityDate || !availabilityPickup || !availabilityReturn || !results) {
          return;
        }

        const date = availabilityDate.value;
        const pickupTime = availabilityPickup.value;
        const returnTime = availabilityReturn.value;

        if (!date || !pickupTime || !returnTime) {
          results.innerHTML = "<p>Please complete all fields.</p>";
          return;
        }

        if (returnTime <= pickupTime) {
          results.innerHTML = `
            <p style="color:#dc2626;font-weight:600;">
              Return time must be later than pick-up time.
            </p>
          `;
          return;
        }

        results.innerHTML = vehicles.map(vehicle => {
          const availability = getVehicleAvailability(
            vehicle,
            date,
            pickupTime,
            returnTime
          );

          const color = availability.status === "Available"
            ? "#15803d"
            : availability.status === "Reserved"
              ? "#dc2626"
              : "#d97706";

          return `
            <div style="padding:12px;margin-bottom:8px;border:1px solid #e2e8f0;border-radius:10px;">
              <strong>${safe(vehicle.name)}</strong>

              <span style="float:right;color:${color};font-weight:700;">
                ${availability.status.toUpperCase()}
              </span>

              <small style="display:block;color:#64748b;margin-top:5px;">
                ${safe(availability.reason)}
              </small>
            </div>
          `;
        }).join("");
      }

      // CHECK AVAILABILITY
      if (checkAvailabilityButton) {
        checkAvailabilityButton.onclick = renderAvailability;
      }

      // CLEAR AVAILABILITY CHECKER
      if (resetAvailabilityButton) {
        resetAvailabilityButton.onclick = () => {
          availabilityDate.value = "";
          availabilityPickup.value = "";
          availabilityReturn.value = "";

          const results = document.getElementById("availability-results");

          if (results) {
            results.innerHTML = "";
          }
        };
      }

      // AUTOMATIC REFRESH WHEN ALL FIELDS ARE FILLED
      [availabilityDate, availabilityPickup, availabilityReturn].forEach(field => {
        if (field) {
          field.addEventListener("change", () => {
            if (
              availabilityDate.value &&
              availabilityPickup.value &&
              availabilityReturn.value
            ) {
              renderAvailability();
            }
          });
        }
      });

    }

    render();

  } catch (error) {
    console.error("BOOKING CALENDAR ERROR:", error);

    target.innerHTML = `
      <div style="
        padding:20px;
        background:#fff1f2;
        border:1px solid #fecaca;
        border-radius:10px;
        color:#991b1b;
      ">
        <strong>Unable to load Vehicle Booking Calendar.</strong>
        <p>${safe(error.message)}</p>
        <button
          type="button"
          onclick="loadBookingCalendar()"
          class="btn"
        >
          Try Again
        </button>
      </div>
    `;
  }
}


// APPROVE OR REJECT EXTENSION REQUEST
const extensionRows = document.getElementById("extension-request-rows");

if (extensionRows) {
  extensionRows.addEventListener("click", async event => {
    const button = event.target.closest("[data-extension-action]");
    if (!button) return;

    const requestId = button.dataset.extensionId;
    const action = button.dataset.extensionAction;

    const chargeInput = extensionRows.querySelector(
      `[data-extension-charge="${requestId}"]`
    );

    const noteInput = extensionRows.querySelector(
      `[data-extension-note="${requestId}"]`
    );

    const additionalCharge = Number(chargeInput?.value);
    const adminNote = noteInput?.value.trim() || "";

    if (action === "approve") {
      if (
        !chargeInput ||
        chargeInput.value.trim() === "" ||
        !Number.isInteger(additionalCharge) ||
        additionalCharge < 0 ||
        additionalCharge > 1000000
      ) {
        alert("Please enter a valid additional rental charge.");
        return;
      }

      if (!confirm(
        `Approve extension request #${requestId}?\n\n` +
        `Additional charge: ${adminMoney(additionalCharge)}`
      )) {
        return;
      }
    }

    if (action === "reject") {
      if (!confirm(`Reject extension request #${requestId}?`)) {
        return;
      }
    }

    button.disabled = true;

    const message = document.getElementById("extension-admin-message");

    if (message) {
      message.textContent = "Processing extension request...";
      message.style.color = "#475569";
    }

    try {
      await api(`/api/admin/extension-requests/${requestId}`, {
        method: "PATCH",
        body: JSON.stringify({
          action,
          additional_charge: action === "approve"
            ? additionalCharge
            : 0,
          admin_note: adminNote
        })
      });

      if (message) {
        message.textContent = action === "approve"
          ? "Extension approved successfully!"
          : "Extension request rejected.";

        message.style.color = "#15803d";
      }

      await Promise.all([
        loadExtensionRequests(),
        loadBookings(),
        loadBookingCalendar()
      ]);

    } catch (error) {
      if (message) {
        message.textContent = error.message;
        message.style.color = "#dc2626";
      }

      button.disabled = false;
    }
  });
}

// REFRESH EXTENSION REQUESTS
const refreshExtensionsButton =
  document.getElementById("refresh-extensions");

if (refreshExtensionsButton) {
  refreshExtensionsButton.addEventListener("click", loadExtensionRequests);
}


// ==========================================
// RENTAL EXTENSION REQUEST MANAGEMENT
// ==========================================

async function loadExtensionRequests() {
  const target = document.getElementById("extension-request-rows");
  if (!target) return;

  target.innerHTML = `
    <tr>
      <td colspan="8">Loading extension requests...</td>
    </tr>
  `;

  try {
    const requests = await api("/api/admin/extension-requests");

    target.innerHTML = requests.length
      ? requests.map(request => {
          const pending = request.status === "Pending";

          return `
            <tr>
              <td>#${safe(request.id)}</td>

              <td>
                <strong>${safe(request.client_name)}</strong>
                <small>${safe(request.client_email || "No email")}</small>
                <small>Booking #${safe(request.booking_id)}</small>
              </td>

              <td>${safe(request.vehicle_name)}</td>

              <td>${safe(request.current_return_date)}</td>

              <td>
                <strong>${safe(request.requested_return_date)}</strong>
              </td>

              <td>
                ${pending ? `
                  <input
                    type="number"
                    min="0"
                    max="1000000"
                    step="1"
                    value="${safe(request.additional_charge ?? 0)}"
                    data-extension-charge="${safe(request.id)}"
                    style="width:110px;padding:8px"
                    aria-label="Additional charge"
                  >
                ` : adminMoney(request.additional_charge)}
              </td>

              <td>
                ${pending ? `
                  <input
                    type="text"
                    maxlength="500"
                    value="${safe(request.admin_note || "")}"
                    data-extension-note="${safe(request.id)}"
                    placeholder="Admin note"
                    style="width:150px;padding:8px"
                    aria-label="Admin note"
                  >
                ` : safe(request.admin_note || "No note")}

                <small>Status: ${safe(request.status)}</small>
              </td>

              <td>
                ${pending ? `
                  <button
                    type="button"
                    class="btn"
                    data-extension-action="approve"
                    data-extension-id="${safe(request.id)}"
                  >
                    Approve
                  </button>

                  <button
                    type="button"
                    class="btn secondary"
                    data-extension-action="reject"
                    data-extension-id="${safe(request.id)}"
                  >
                    Reject
                  </button>
                ` : `
                  <span class="status-label ${safe(request.status).toLowerCase()}">
                    ${safe(request.status)}
                  </span>
                `}
              </td>
            </tr>
          `;
        }).join("")
      : `<tr><td colspan="8">No extension requests found.</td></tr>`;

  } catch (error) {
    target.innerHTML = `
      <tr><td colspan="8">${safe(error.message)}</td></tr>
    `;
  }
}

// ==========================================
// EXTENSION PAYMENT SUBMISSIONS
// ==========================================

async function loadExtensionPayments() {
  const target = document.getElementById("extension-payment-rows");
  if (!target) return;

  target.innerHTML =
    "<tr><td colspan='11'>Loading extension payments...</td></tr>";

  try {
    const result = await api("/api/admin/extension-payment-submissions");
    const submissions = result.submissions || [];

    target.innerHTML = submissions.length
      ? submissions.map(payment => {
          const pending = payment.status === "Pending Verification";

          return `
            <tr>
              <td><strong>#${safe(payment.id)}</strong></td>

              <td>
                <strong>${safe(payment.client_name || "Unknown")}</strong>
                <small>${safe(payment.client_email || "")}</small>
              </td>

              <td>
                Booking #${safe(payment.booking_id)}
                <small>Extension #${safe(payment.extension_request_id)}</small>
              </td>

              <td><strong>${adminMoney(payment.amount)}</strong></td>

              <td>${safe(payment.payment_method)}</td>

              <td>${safe(payment.reference_number || "Not provided")}</td>

              <td>${safe(payment.payment_date || "Not provided")}</td>

              <td>
                <a
                  href="/api/admin/extension-payment-submissions/${encodeURIComponent(payment.id)}/receipt"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View Receipt
                </a>
              </td>

              <td>
                <span class="status-label ${pending ? "pending" : safe(payment.status).toLowerCase()}">
                  ${safe(payment.status)}
                </span>
              </td>

              <td>
                ${pending ? `
                  <input
                    type="text"
                    maxlength="500"
                    placeholder="Admin note"
                    data-payment-note="${safe(payment.id)}"
                    style="width:130px;padding:8px"
                  >
                ` : safe(payment.admin_note || "No note")}
              </td>

              <td>
                ${pending ? `
                  <button
                    type="button"
                    class="btn"
                    data-payment-action="Confirmed"
                    data-payment-id="${safe(payment.id)}"
                  >
                    Confirm
                  </button>

                  <button
                    type="button"
                    class="btn secondary"
                    data-payment-action="Rejected"
                    data-payment-id="${safe(payment.id)}"
                  >
                    Reject
                  </button>
                ` : "Reviewed"}
              </td>
            </tr>
          `;
        }).join("")
      : "<tr><td colspan='11'>No extension payment submissions found.</td></tr>";

  } catch (error) {
    target.innerHTML =
      `<tr><td colspan="11">${safe(error.message)}</td></tr>`;
  }
}

// CONFIRM OR REJECT EXTENSION PAYMENT
const extensionPaymentRows =
  document.getElementById("extension-payment-rows");

if (extensionPaymentRows) {
  extensionPaymentRows.addEventListener("click", async event => {
    const button = event.target.closest("[data-payment-action]");
    if (!button) return;

    const paymentId = button.dataset.paymentId;
    const status = button.dataset.paymentAction;

    const noteInput = extensionPaymentRows.querySelector(
      `[data-payment-note="${paymentId}"]`
    );

    const adminNote = noteInput?.value.trim() || "";

    const actionText = status === "Confirmed" ? "confirm" : "reject";

    if (!confirm(`Are you sure you want to ${actionText} payment #${paymentId}?`)) {
      return;
    }

    button.disabled = true;
    button.textContent = "Processing...";

    const message = document.getElementById(
      "extension-payment-admin-message"
    );

    if (message) {
      message.textContent = "Updating payment...";
      message.style.color = "#475569";
    }

    try {
      const result = await api(
        `/api/admin/extension-payment-submissions/${encodeURIComponent(paymentId)}/review`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status,
            admin_note: adminNote
          })
        }
      );

      if (message) {
        message.textContent = result.message || `Payment ${status.toLowerCase()} successfully.`;
        message.style.color = "#15803d";
      }

      await loadExtensionPayments();

    } catch (error) {
      if (message) {
        message.textContent = error.message;
        message.style.color = "#dc2626";
      }

      button.disabled = false;
      button.textContent = status === "Confirmed" ? "Confirm" : "Reject";
    }
  });
}

// REFRESH EXTENSION PAYMENTS
const refreshExtensionPaymentsButton =
  document.getElementById("refresh-extension-payments");

if (refreshExtensionPaymentsButton) {
  refreshExtensionPaymentsButton.addEventListener(
    "click",
    loadExtensionPayments
  );
}

// VEHICLE SEATING FILTER
const vehicleSeatFilter = document.getElementById("vehicle-seat-filter");

if (vehicleSeatFilter) {
  vehicleSeatFilter.addEventListener("change", () => {
    loadAdminVehicles();
  });
}

// LOAD ADMIN PAGES
loadSummary();
loadBookings();
loadAdminVehicles();
loadBookingCalendar();
loadManualBookings();
loadExtensionRequests();
loadExtensionPayments();




// ==========================================
// EDIT VEHICLE FORM WITH PHOTO UPLOAD
// ==========================================

function openEditVehicleForm(vehicle) {
  const panel = document.getElementById("edit-vehicle-panel");
  const form = document.getElementById("edit-vehicle-form");

  if (!panel || !form) return;

  form.elements.id.value = vehicle.id;
  form.elements.name.value = vehicle.name || "";
  form.elements.category.value = vehicle.category || "Car";
  form.elements.seats.value = vehicle.seats || 5;
  form.elements.transmission.value =
    vehicle.transmission || "Automatic";
  form.elements.rate.value = vehicle.rate || "";
  form.elements.rate_unit.value = vehicle.rate_unit || "day";
  form.elements.description.value = vehicle.description || "";

  // SHOW EXISTING VEHICLE PHOTO
  const preview = document.getElementById(
    "edit-vehicle-photo-preview"
  );

  const photoInput = document.getElementById(
    "edit-vehicle-photo"
  );

  photoInput.value = "";

  if (vehicle.image) {
    preview.src = vehicle.image;
    preview.style.display = "block";
  } else {
    preview.style.display = "none";
    preview.removeAttribute("src");
  }

  document.getElementById(
    "edit-vehicle-message"
  ).textContent = "";

  panel.hidden = false;

  panel.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}


// SAVE EDITED VEHICLE
const editVehicleForm = document.getElementById("edit-vehicle-form");

if (editVehicleForm) {
  editVehicleForm.addEventListener("submit", async e => {
    e.preventDefault();

    const msg = document.getElementById("edit-vehicle-message");

    const button = editVehicleForm.querySelector(
      'button[type="submit"]'
    );

    const vehicleId = editVehicleForm.elements.id.value;

    try {
      button.disabled = true;
      msg.textContent = "Preparing vehicle changes...";

      const formData = new FormData(editVehicleForm);

      const photo = formData.get("vehicle_photo");

      const existingVehicle = allVehicles.find(
        v => String(v.id) === String(vehicleId)
      );

      // KEEP EXISTING PHOTO IF NO NEW PHOTO IS SELECTED
      let imagePath = existingVehicle?.image || "";

      // UPLOAD REPLACEMENT PHOTO IF SELECTED
      if (photo && photo.size > 0) {
        msg.textContent = "Uploading replacement photo...";
        imagePath = await uploadVehiclePhoto(photo);
      }

      const vehicleData = {
        name: formData.get("name"),
        category: formData.get("category"),
        seats: formData.get("seats"),
        transmission: formData.get("transmission"),
        rate: formData.get("rate"),
        rate_unit: formData.get("rate_unit"),
        image: imagePath,
        description: formData.get("description")
      };

      msg.textContent = "Saving vehicle changes...";

      await api(`/api/admin/vehicles/${vehicleId}`, {
        method: "PUT",
        body: JSON.stringify(vehicleData)
      });

      msg.textContent = "Vehicle updated successfully!";
      msg.style.color = "#15803d";

      await loadAdminVehicles();

      document.getElementById(
        "edit-vehicle-panel"
      ).hidden = true;

      editVehicleForm.reset();

    } catch (error) {
      msg.textContent = error.message;
      msg.style.color = "#dc2626";

    } finally {
      button.disabled = false;
    }
  });
}


// CANCEL EDITING
const cancelEditVehicle = document.getElementById(
  "cancel-edit-vehicle"
);

if (cancelEditVehicle) {
  cancelEditVehicle.addEventListener("click", () => {
    const panel = document.getElementById("edit-vehicle-panel");
    const form = document.getElementById("edit-vehicle-form");

    panel.hidden = true;
    form.reset();

    const preview = document.getElementById(
      "edit-vehicle-photo-preview"
    );

    preview.style.display = "none";
    preview.removeAttribute("src");

    document.getElementById(
      "edit-vehicle-message"
    ).textContent = "";
  });
}
