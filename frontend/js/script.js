
// ==========================================
// IBRAHIM TRANSPORT SERVICES
// MAIN JAVASCRIPT
// Client Login + Booking System
// ==========================================

"use strict";

// ==========================================
// CONFIGURATION
// ==========================================

const API = {
  vehicles: "/api/vehicles",
  availability: "/api/availability",
  bookings: "/api/bookings",
  client: "/api/client/me"
};

const MAX_FILE_SIZE = 5 * 1024 * 1024;


// ==========================================
// FORMAT PHILIPPINE PESO
// ==========================================

const money = value =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 0
  }).format(Number(value) || 0);


// ==========================================
// COPYRIGHT YEAR
// ==========================================

document.querySelectorAll(".year").forEach(el => {
  el.textContent = new Date().getFullYear();
});


// ==========================================
// HTML SECURITY
// ==========================================

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}


// ==========================================
// API RESPONSE HANDLER
// ==========================================

async function readResponse(response) {
  const contentType = response.headers.get("content-type") || "";

  let result;

  if (contentType.includes("application/json")) {
    result = await response.json();
  } else {
    result = { message: await response.text() };
  }

  if (!response.ok) {
    throw new Error(
      result.error ||
      result.message ||
      `Request failed (${response.status}).`
    );
  }

  return result;
}


// ==========================================
// BOOLEAN RESPONSE HELPER
// ==========================================

function isTrue(value) {
  return (
    value === true ||
    value === 1 ||
    value === "1" ||
    String(value).toLowerCase() === "true"
  );
}


// ==========================================
// CLIENT ACCOUNT VERIFICATION
// ==========================================

let currentClient = null;
let clientVerified = Promise.resolve(true);

async function verifyClientAccount() {
  try {
    const response = await fetch(API.client, {
      credentials: "same-origin"
    });

    if (response.status === 401) {
      window.location.href =
        "/client/login?next=" +
        encodeURIComponent("/booking.html");

      return false;
    }

    if (!response.ok) {
      throw new Error("Unable to verify your account.");
    }

    const result = await response.json();

    currentClient = result.client || result;

    if (!currentClient.full_name || !currentClient.email) {
      throw new Error("Your account information is incomplete.");
    }

    const nameField =
      document.getElementById("customer-name");

    const emailField =
      document.getElementById("customer-email");

    if (nameField) {
      nameField.value = currentClient.full_name;
    }

   if (emailField) {
  emailField.value = currentClient.email;
}

// Enable booking button after successful verification
const submitButton = document.querySelector(
  "#booking-form button[type='submit']"
);

if (submitButton) {
  submitButton.disabled = false;
  submitButton.textContent = "Submit Booking Request →";
}

return true;

  } catch (error) {
    console.error("Client verification error:", error);

    currentClient = null;

    const message =
      document.getElementById("booking-message");

    if (message) {
      message.textContent =
        error.message ||
        "Unable to verify your account. Please log in again.";

      message.className = "form-message error";
    }

    return false;
  }
}


// ==========================================
// VEHICLE AVAILABILITY
// ==========================================

function isAvailable(vehicle) {
  return isTrue(vehicle.available);
}


// ==========================================
// VEHICLE IMAGE
// ==========================================

function vehicleImage(vehicle) {
  const name = escapeHtml(vehicle.name || "Vehicle");
  const category = escapeHtml(vehicle.category || "Vehicle");

  if (!vehicle.image) {
    return `
      <div class="vehicle-placeholder">
        <span aria-hidden="true">🚘</span>
        <small>${category}</small>
      </div>
    `;
  }

  return `
    <img
      src="${escapeHtml(vehicle.image)}"
      alt="${name}"
      loading="lazy"
      onerror="
        this.style.display='none';
        this.nextElementSibling.style.display='flex';
      "
    >

    <div class="vehicle-placeholder" style="display:none">
      <span aria-hidden="true">🚘</span>
      <small>${category}</small>
    </div>
  `;
}


// ==========================================
// VEHICLE CARD
// ==========================================

function vehicleCard(vehicle) {
  const available = isAvailable(vehicle);

  const name = escapeHtml(vehicle.name || "Vehicle");
  const category = escapeHtml(vehicle.category || "Transport");
  const seats = escapeHtml(vehicle.seats ?? "N/A");
  const transmission = escapeHtml(vehicle.transmission || "N/A");

  const description = escapeHtml(
    vehicle.description ||
    "Contact us for more information about this vehicle."
  );

  const rate = money(vehicle.rate);
  const rateUnit = escapeHtml(vehicle.rate_unit || "day");
  const vehicleId = encodeURIComponent(vehicle.id ?? "");

  return `
    <article class="vehicle-card">

      <div class="vehicle-image">

        ${vehicleImage(vehicle)}

        <span class="vehicle-badge ${
          available ? "available" : "unavailable"
        }">
          ${available ? "Available for inquiry" : "Unavailable"}
        </span>

      </div>

      <div class="vehicle-info">

        <span class="vehicle-category">${category}</span>

        <h3>${name}</h3>

        <div class="vehicle-specs">
          <span>👥 ${seats} Seats</span>
          <span>⚙ ${transmission}</span>
        </div>

        <p class="vehicle-description">
          ${description}
        </p>

        <div class="vehicle-price">
          <small>Rental Rate</small>
          <strong>${rate}</strong>
          <span>/ ${rateUnit}</span>
        </div>

        <div class="card-actions">

          ${
            available
              ? `
                <a
                  class="btn vehicle-book-btn"
                  href="/booking.html?vehicle=${vehicleId}"
                >
                  Request Booking →
                </a>
              `
              : `
                <span
                  class="vehicle-book-btn"
                  aria-disabled="true"
                  style="background:#8996a5;cursor:not-allowed"
                >
                  Currently Unavailable
                </span>
              `
          }

        </div>

      </div>

    </article>
  `;
}


// ==========================================
// LOAD VEHICLES + SEARCH AND FILTERS
// ==========================================

let allVehiclesData = [];
let activeVehicleCategory = "all";

const vehicleSearchInput =
  document.getElementById("vehicle-search");

const vehicleCategoryFilters =
  document.getElementById("vehicle-category-filters");

const vehicleCount =
  document.getElementById("vehicle-count");


// ==========================================
// SEARCH EVENTS
// ==========================================

if (vehicleSearchInput) {
  vehicleSearchInput.addEventListener("input", () => {
    renderAllVehicles();
  });
}


// ==========================================
// CATEGORY FILTER EVENTS
// ==========================================

if (vehicleCategoryFilters) {
  vehicleCategoryFilters.addEventListener("click", event => {
    const button = event.target.closest("[data-category]");

    if (!button) return;

    activeVehicleCategory = button.dataset.category;

    vehicleCategoryFilters
      .querySelectorAll(".fleet-filter-btn")
      .forEach(filterButton => {
        filterButton.classList.toggle(
          "active",
          filterButton === button
        );
      });

    renderAllVehicles();
  });
}


// ==========================================
// GENERATE CATEGORY FILTER BUTTONS
// ==========================================

function renderVehicleFilters(vehicles) {
  if (!vehicleCategoryFilters) return;

  const categories = [
    ...new Map(
      vehicles
        .map(vehicle => {
          const category = String(
            vehicle.category || ""
          ).trim();

          return category
            ? [category.toLowerCase(), category]
            : null;
        })
        .filter(Boolean)
    ).values()
  ];

  const categoryButtons = categories.map(category => `
    <button
      type="button"
      class="fleet-filter-btn"
      data-category="${escapeHtml(category.toLowerCase())}"
    >
      ${escapeHtml(category)}
    </button>
  `).join("");

  vehicleCategoryFilters.innerHTML = `
    <button
      type="button"
      class="fleet-filter-btn active"
      data-category="all"
    >
      All Vehicles
    </button>

    ${categoryButtons}
  `;

  activeVehicleCategory = "all";
}


// ==========================================
// DISPLAY FILTERED VEHICLES
// ==========================================

function renderAllVehicles() {
  const target = document.getElementById("all-vehicles");

  if (!target) return;

  const searchTerm = (
    vehicleSearchInput?.value || ""
  ).trim().toLowerCase();

  const filteredVehicles = allVehiclesData.filter(vehicle => {

    const name = String(vehicle.name || "").toLowerCase();

    const category = String(
      vehicle.category || ""
    ).toLowerCase();

    const description = String(
      vehicle.description || ""
    ).toLowerCase();

    const transmission = String(
      vehicle.transmission || ""
    ).toLowerCase();

    const matchesSearch =
      name.includes(searchTerm) ||
      category.includes(searchTerm) ||
      description.includes(searchTerm) ||
      transmission.includes(searchTerm);

    const matchesCategory =
      activeVehicleCategory === "all" ||
      category.trim() === activeVehicleCategory;

    return matchesSearch && matchesCategory;
  });

  if (vehicleCount) {
    vehicleCount.textContent =
      `${filteredVehicles.length} vehicle(s) found`;
  }

  if (!filteredVehicles.length) {

    target.innerHTML = `
      <div class="fleet-empty-state">

        <span>🚘</span>

        <h3>No Vehicles Found</h3>

        <p>
          We couldn't find a vehicle matching your search.
          Try another vehicle name or category.
        </p>

        <button
          type="button"
          class="btn"
          id="clear-vehicle-search"
        >
          Show All Vehicles
        </button>

      </div>
    `;

    document
      .getElementById("clear-vehicle-search")
      ?.addEventListener("click", () => {

        if (vehicleSearchInput) {
          vehicleSearchInput.value = "";
        }

        activeVehicleCategory = "all";

        vehicleCategoryFilters
          ?.querySelectorAll(".fleet-filter-btn")
          .forEach(button => {
            button.classList.toggle(
              "active",
              button.dataset.category === "all"
            );
          });

        renderAllVehicles();
      });

    return;
  }

  target.innerHTML = filteredVehicles
    .map(vehicleCard)
    .join("");
}


// ==========================================
// LOAD VEHICLES FROM BACKEND
// ==========================================

async function loadVehicles() {

  const targets = [
    document.getElementById("featured-vehicles"),
    document.getElementById("all-vehicles")
  ].filter(Boolean);

  const select =
    document.getElementById("vehicle-select");

  if (!targets.length && !select) return;

  targets.forEach(target => {
    target.innerHTML = "<p>Loading vehicles...</p>";
  });

  try {

    const response = await fetch(API.vehicles);

    const vehicles = await readResponse(response);

    if (!Array.isArray(vehicles)) {
      throw new Error(
        "Invalid vehicle information received."
      );
    }

    allVehiclesData = vehicles;


    // HOMEPAGE FEATURED VEHICLES

    const featuredTarget =
      document.getElementById("featured-vehicles");

    if (featuredTarget) {

      const featuredVehicles = vehicles.slice(0, 6);

      featuredTarget.innerHTML = featuredVehicles.length
        ? featuredVehicles.map(vehicleCard).join("")
        : "<p>No vehicles available at the moment.</p>";
    }


    // ALL VEHICLES PAGE

    const allVehiclesTarget =
      document.getElementById("all-vehicles");

    if (allVehiclesTarget) {

      renderVehicleFilters(vehicles);

      renderAllVehicles();
    }


    // BOOKING PAGE VEHICLE SELECT

    if (select) {

      const availableVehicles =
        vehicles.filter(isAvailable);

      select.innerHTML = `
        <option value="">Select a vehicle</option>

        ${availableVehicles.map(vehicle => `
          <option
  value="${escapeHtml(vehicle.id)}"
  data-category="${escapeHtml(vehicle.category || "")}"
  data-rate="${Number(vehicle.rate) || 0}"
  data-rate-unit="${escapeHtml(vehicle.rate_unit || "day")}"
>
            ${escapeHtml(vehicle.name)}
            — ${money(vehicle.rate)}/${escapeHtml(vehicle.rate_unit || "day")}
          </option>
        `).join("")}
      `;

      const selectedVehicle =
        new URLSearchParams(location.search).get("vehicle");

      if (selectedVehicle) {

        select.value = selectedVehicle;

        select.dispatchEvent(
          new Event("change")
        );
      }
    }

  } catch (error) {

    console.error("Vehicle loading error:", error);

    targets.forEach(target => {

      target.innerHTML = `
        <p class="form-message error">
          Unable to load vehicles. Please try again later.
        </p>
      `;
    });

    if (vehicleCount) {
      vehicleCount.textContent = "Unable to load vehicles";
    }

    if (select) {
      select.innerHTML =
        '<option value="">Vehicles unavailable</option>';
    }
  }
}

loadVehicles();



// ==========================================
// CARWASH FEES AND VEHICLE RENTAL RATE
// ==========================================

const vehicleSelect =
  document.getElementById("vehicle-select");

const carwashDisplay =
  document.getElementById("client-carwash-fee");

const rentalRateDisplay =
  document.getElementById("client-rental-rate");

const carwashFees = {
  sedan: 150,
  hatchback: 150,
  mpv: 200,
  van: 300,
  pickup: 250
};

if (vehicleSelect) {

  vehicleSelect.addEventListener("change", function () {

    const selectedOption =
      this.options[this.selectedIndex];

    if (!this.value) {

      if (carwashDisplay) {
        carwashDisplay.textContent = "Select a vehicle";
      }

      if (rentalRateDisplay) {
        rentalRateDisplay.textContent = "Select a vehicle";
      }

      return;
    }

    // DISPLAY VEHICLE RENTAL RATE
    const rate = Number(selectedOption.dataset.rate);
    const rateUnit =
      selectedOption.dataset.rateUnit || "day";

    if (rentalRateDisplay) {
      rentalRateDisplay.textContent =
        Number.isFinite(rate) && rate >= 0
          ? `${money(rate)} / ${rateUnit}`
          : "To be confirmed";
    }

    // DISPLAY CARWASH FEE
    const category = (
      selectedOption.dataset.category || ""
    ).trim().toLowerCase();

    const fee = carwashFees[category];

    if (carwashDisplay) {
      carwashDisplay.textContent =
        fee === undefined
          ? "To be confirmed"
          : money(fee);
    }

  });
}



// ==========================================
// BOOKING FORM
// ==========================================

const bookingForm =
  document.getElementById("booking-form");


if (bookingForm) {

  // CLIENT VERIFICATION

  clientVerified = verifyClientAccount();


  const pickup =
  bookingForm.elements.pickup_date;

const returning =
  bookingForm.elements.return_date;

const pickupTime =
  bookingForm.elements.pickup_time;

const pulloutTime =
  bookingForm.elements.pullout_time;

  const bookingVehicleSelect =
    bookingForm.elements.vehicle_id;

  const daysInput =
    bookingForm.elements.rental_days;

  const message =
    document.getElementById("booking-message");

  const submitButton =
    bookingForm.querySelector('button[type="submit"]');

  const reservationAgreement =
    bookingForm.elements.reservation_fee_agreement;

  const privacyAgreement =
    bookingForm.elements.privacy_consent;


  if (
    !pickup ||
    !returning ||
    !bookingVehicleSelect ||
    !daysInput ||
    !message ||
    !submitButton
  ) {

    console.error("Booking form is missing required fields.", {
  pickup: !!pickup,
  returning: !!returning,
  vehicle: !!bookingVehicleSelect,
  rentalDays: !!daysInput,
  message: !!message,
  submitButton: !!submitButton
});

  } else {

// ========================================
// 12-HOUR TIME FORMAT (AM / PM)
// ========================================

function formatTime12Hour(time) {
  if (!time) return "Not selected";

  const parts = time.split(":");

  if (parts.length < 2) return time;

  let hours = Number(parts[0]);
  const minutes = parts[1];

  if (
    !Number.isInteger(hours) ||
    hours < 0 ||
    hours > 23
  ) {
    return time;
  }

  const period = hours >= 12 ? "PM" : "AM";

  hours = hours % 12 || 12;

  return `${hours}:${minutes} ${period}`;
}
    // ========================================
    // DATE HELPERS
    // ========================================

    function getToday() {
      const now = new Date();

      const year = now.getFullYear();

      const month = String(
        now.getMonth() + 1
      ).padStart(2, "0");

      const day = String(
        now.getDate()
      ).padStart(2, "0");

      return `${year}-${month}-${day}`;
    }

    const today = getToday();

    pickup.min = today;
    returning.min = today;


    function calculateDays(start, end) {

      if (!start || !end) return 0;

      const first = new Date(start + "T00:00:00");

      const last = new Date(end + "T00:00:00");

      return Math.round(
        (last - first) / 86400000
      );
    }


    function updateRentalDays() {

      const days = calculateDays(
        pickup.value,
        returning.value
      );

      daysInput.value = days > 0 ? days : "";

      return days;
    }


    function updateReturnMinimum() {

      returning.min = pickup.value || today;

      if (
        returning.value &&
        returning.value <= pickup.value
      ) {
        returning.value = "";
      }

      updateRentalDays();
    }


    // ========================================
    // BOOKING SUMMARY
    // ========================================

    let summary =
      document.getElementById("booking-summary");

    if (!summary) {

      summary = document.createElement("div");

      summary.id = "booking-summary";

      summary.className =
        "form-card booking-summary";

      summary.innerHTML = `

        <h3>Booking Summary</h3>

        <p id="summary-vehicle">
          Selected vehicle: Not selected
        </p>

        <p id="summary-dates">
          Rental dates: Not selected
        </p>
<p id="summary-times">
  Pick-up: Not selected | Pull-out: Not selected
</p>
        <p id="summary-days">
          Rental duration: Not calculated
        </p>

        <p id="summary-rate">
          Rate: Not available
        </p>

        <hr>

        <p id="summary-rental-fee">
          Rental Fee: To be calculated
        </p>

        <p id="summary-carwash">
          Carwash Fee: Select a vehicle
        </p>

        <p id="summary-delivery">
          Delivery Fee: Subject to confirmation
        </p>

        <h3 id="summary-total">
          Estimated Total: To be calculated
        </h3>

        <p id="summary-note">
          Delivery within Ormoc City proper is FREE.
          Outside locations are subject to confirmation.
        </p>

        <p id="summary-availability" aria-live="polite">
          Choose your vehicle and dates.
        </p>

      `;

      let submitArea = submitButton;

      while (
        submitArea.parentElement &&
        submitArea.parentElement !== bookingForm
      ) {
        submitArea = submitArea.parentElement;
      }

      if (submitArea.parentElement === bookingForm) {
        bookingForm.insertBefore(summary, submitArea);
      } else {
        bookingForm.appendChild(summary);
      }
    }


   
function summaryText(id, text) {
  const element = document.getElementById(id);

  if (element) {
    element.textContent = text;
  }
}

// ========================================
// PICK-UP AND PULL-OUT TIME SUMMARY
// ========================================

function updateBookingTimeSummary() {
  const pickupDisplay = formatTime12Hour(pickupTime?.value);
  const pulloutDisplay = formatTime12Hour(pulloutTime?.value);

  summaryText(
    "summary-times",
    `Pick-up: ${pickupDisplay} | Pull-out: ${pulloutDisplay}`
  );
}

if (pickupTime) {
  pickupTime.addEventListener("change", updateBookingTimeSummary);
}

if (pulloutTime) {
  pulloutTime.addEventListener("change", updateBookingTimeSummary);
}

updateBookingTimeSummary();



    // ========================================
    // SELECTED CARWASH FEE
    // ========================================

    function getSelectedCarwashFee() {

      const option =
        bookingVehicleSelect.selectedOptions[0];

      if (!bookingVehicleSelect.value || !option) {
        return null;
      }

      const category = (
        option.dataset.category || ""
      ).trim().toLowerCase();

      return Object.prototype.hasOwnProperty.call(
        carwashFees,
        category
      )
        ? carwashFees[category]
        : null;
    }


    // ========================================
    // AVAILABILITY MESSAGE
    // ========================================

    function updateSummaryMessage(text, error = false) {

      const element =
        document.getElementById("summary-availability");

      if (!element) return;

      element.textContent = text;

      element.style.color = error
        ? "#dc2626"
        : "#16803c";
    }


    // ========================================
    // FIELD VALIDATION
    // ========================================

    const touchedFields = new WeakSet();

    const validationFields = [
      ...bookingForm.querySelectorAll(
        "input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='reset']), select, textarea"
      )
    ];


    validationFields.forEach(field => {

      const label = field.closest("label");

      if (!label) return;

      label.classList.add("form-field");

      if (field.type === "checkbox") {
        label.classList.add("checkbox-field");
      }

      if (
        field.parentElement.classList.contains(
          "field-control-wrap"
        )
      ) {
        return;
      }

      const wrapper =
        document.createElement("span");

      wrapper.className = "field-control-wrap";

      field.parentNode.insertBefore(
        wrapper,
        field
      );

      wrapper.appendChild(field);

      const icon =
        document.createElement("span");

      icon.className = "validation-icon";

      icon.setAttribute("aria-hidden", "true");

      wrapper.appendChild(icon);

      const error =
        document.createElement("small");

      error.className = "field-error";

      error.setAttribute("aria-live", "polite");

      label.appendChild(error);
    });


    function getFieldError(field) {

      const value =
        typeof field.value === "string"
          ? field.value.trim()
          : field.value;


      if (
        field.type === "checkbox" &&
        field.required &&
        !field.checked
      ) {
        return "Please check this box to continue.";
      }


      if (
        field.required &&
        field.type !== "checkbox" &&
        !value
      ) {
        return "This field is required.";
      }


      if (!value && !field.required) {
        return "";
      }


      if (field.validity.typeMismatch) {

        return field.type === "email"
          ? "Please enter a valid email address."
          : "Please enter a valid value.";
      }


      if (field.validity.patternMismatch) {
        return "Please follow the required format.";
      }


      if (field.validity.badInput) {
        return "Please enter a valid value.";
      }


      if (field.name === "phone") {

        if (!/^[0-9+\-()\s]{7,20}$/.test(value)) {
          return "Please enter a valid contact number.";
        }
      }


      if (
        field.type === "file" &&
        field.files?.length
      ) {

        if (field.files[0].size > MAX_FILE_SIZE) {
          return "File must not exceed 5 MB.";
        }
      }


      if (
        field.name === "return_date" &&
        pickup.value &&
        returning.value &&
        returning.value <= pickup.value
      ) {
        return "Return date must be after pick-up date.";
      }


      return "";
    }


    function updateFieldValidation(field) {

      const label = field.closest("label");

      if (!label) return;

      const icon =
        label.querySelector(".validation-icon");

      const error =
        label.querySelector(".field-error");

      if (!icon || !error) return;

      field.setCustomValidity("");

      const errorText = getFieldError(field);

      if (errorText) {
        field.setCustomValidity(errorText);
      }

      label.classList.remove("valid", "invalid");

      if (!touchedFields.has(field)) {

        icon.textContent = "";

        error.textContent = "";

        return;
      }

      if (errorText) {

        label.classList.add("invalid");

        icon.textContent = "✕";

        error.textContent = errorText;

      } else {

        label.classList.add("valid");

        icon.textContent = "✓";

        error.textContent = "";
      }
    }


    validationFields.forEach(field => {

      ["input", "change", "blur"].forEach(eventName => {

        field.addEventListener(eventName, () => {

          touchedFields.add(field);

          updateFieldValidation(field);

        });
      });
    });


   
function validateAllFields() {
  let valid = true;

  validationFields.forEach(field => {
    touchedFields.add(field);
    updateFieldValidation(field);

    if (!field.checkValidity()) {
      valid = false;
    }
  });

  return valid;
}


// ==========================================
// MULTI-STEP BOOKING NAVIGATION
// ==========================================

const bookingSteps = [
  ...bookingForm.querySelectorAll(".booking-step")
];

let currentBookingStep = 0;

const stepTitles = [
  "Personal Information",
  "Vehicle & Rental Schedule",
  "Trip Information",
  "Required Documents",
  "Review & Submit"
];

const stepLabel = document.getElementById("booking-step-label");
const stepTitle = document.getElementById("booking-step-title");
const progressBar = document.getElementById("booking-progress-bar");

function showBookingStep(index) {
  if (index < 0 || index >= bookingSteps.length) return;

  currentBookingStep = index;

  bookingSteps.forEach((step, i) => {
    step.hidden = i !== index;
  });

  if (stepLabel) {
    stepLabel.textContent =
      `Step ${index + 1} of ${bookingSteps.length}`;
  }

  if (stepTitle) {
    stepTitle.textContent = stepTitles[index];
  }

  if (progressBar) {
    progressBar.style.width =
      `${((index + 1) / bookingSteps.length) * 100}%`;
  }

  message.textContent = "";
  message.className = "form-message";

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}


function validateCurrentBookingStep() {
  const currentStep = bookingSteps[currentBookingStep];

  if (!currentStep) return false;

  const fields = [
    ...currentStep.querySelectorAll("input, select, textarea")
  ].filter(field =>
    !field.disabled &&
    field.type !== "hidden"
  );

  let valid = true;

  for (const field of fields) {
    touchedFields.add(field);
    updateFieldValidation(field);

    if (!field.checkValidity()) {
      valid = false;
    }
  }

  if (!valid) {
    const firstInvalid = fields.find(field =>
      !field.checkValidity()
    );

    firstInvalid?.reportValidity();
    firstInvalid?.focus();

    return false;
  }

  return true;
}


// NEXT BUTTONS

bookingForm.querySelectorAll(".next-step").forEach(button => {
  button.addEventListener("click", async () => {

    if (!validateCurrentBookingStep()) return;

    // Check vehicle availability on Step 2
    if (currentBookingStep === 1) {

      button.disabled = true;
      button.textContent = "Checking Availability...";

      try {
        const available = await checkAvailability();

        if (!available) {
          message.textContent =
            "Please choose an available vehicle and rental schedule before continuing.";

          message.className = "form-message error";
          return;
        }

      } catch (error) {
        console.error("Availability check error:", error);

        message.textContent =
          "Unable to check availability. Please try again.";

        message.className = "form-message error";
        return;

      } finally {
        button.disabled = false;
        button.textContent = "Next Step →";
      }
    }

    showBookingStep(currentBookingStep + 1);
  });
});


// BACK BUTTONS

bookingForm.querySelectorAll(".back-step").forEach(button => {
  button.addEventListener("click", () => {
    showBookingStep(currentBookingStep - 1);
  });
});


// START AT FIRST STEP

if (bookingSteps.length === 5) {
  showBookingStep(0);
} else {
  console.error(
    "Booking form must contain exactly five booking steps. Found:",
    bookingSteps.length
  );
}



    // ========================================
    // OPTIONAL COMPANY ID FIELD
    // ========================================

    const employmentStatus =
      document.getElementById("employment-status");

    const companyIdField =
      document.getElementById("company-id-field");


    function updateCompanyIdVisibility() {

      if (!employmentStatus || !companyIdField) {
        return;
      }

      companyIdField.style.display =
        employmentStatus.value === "Employed"
          ? "block"
          : "none";
    }


    employmentStatus?.addEventListener(
      "change",
      updateCompanyIdVisibility
    );

    updateCompanyIdVisibility();


    // ========================================
    // VEHICLE AVAILABILITY CHECK
    // ========================================

    let availabilityRequest = 0;

    async function checkAvailability() {

      const requestId = ++availabilityRequest;

      const vehicleId =
        bookingVehicleSelect.value;

      const pickupDate =
        pickup.value;

      const returnDate =
        returning.value;

      const vehicleName =
        bookingVehicleSelect.selectedOptions[0]
          ?.textContent.trim() ||
        "Not selected";

      const carwashFee =
        getSelectedCarwashFee();


      // UPDATE VEHICLE SUMMARY

      summaryText(
        "summary-vehicle",
        "Selected vehicle: " + vehicleName
      );


      // UPDATE CARWASH SUMMARY

      summaryText(
        "summary-carwash",

        carwashFee === null
          ? (
              vehicleId
                ? "Carwash Fee: To be confirmed"
                : "Carwash Fee: Select a vehicle"
            )
          : `Carwash Fee: ${money(carwashFee)}`
      );


      summaryText(
        "summary-delivery",
        "Delivery Fee: Subject to confirmation"
      );


      // REQUIRED INFORMATION CHECK

      if (!vehicleId || !pickupDate || !returnDate) {

        summaryText(
          "summary-dates",
          "Rental dates: Not selected"
        );

        summaryText(
          "summary-days",
          "Rental duration: Not calculated"
        );

        summaryText(
          "summary-rate",
          "Rate: Not available"
        );

        summaryText(
          "summary-rental-fee",
          "Rental Fee: To be calculated"
        );

        summaryText(
          "summary-total",
          "Estimated Total: To be calculated"
        );

        updateSummaryMessage(
          "Choose a vehicle and dates to check availability."
        );

        return false;
      }


      // DATE VALIDATION

      if (returnDate <= pickupDate) {

        summaryText(
          "summary-total",
          "Estimated Total: To be calculated"
        );

        updateSummaryMessage(
          "Return date must be after pick-up date.",
          true
        );

        return false;
      }


      const days = calculateDays(
        pickupDate,
        returnDate
      );

      if (days <= 0) {
        updateSummaryMessage(
          "Please select a valid rental period.",
          true
        );

        return false;
      }


      // UPDATE DATE SUMMARY

      summaryText(
        "summary-dates",
        `Rental dates: ${pickupDate} to ${returnDate}`
      );

      summaryText(
        "summary-days",
        `Rental duration: ${days} day(s)`
      );

      summaryText(
        "summary-rate",
        "Checking rental rate..."
      );

      summaryText(
        "summary-rental-fee",
        "Rental Fee: Calculating..."
      );

      summaryText(
        "summary-total",
        "Estimated Total: Calculating..."
      );

      updateSummaryMessage(
        "Checking vehicle availability..."
      );


      // REQUEST AVAILABILITY FROM BACKEND

      try {

        const params = new URLSearchParams({
          vehicle_id: vehicleId,
          pickup_date: pickupDate,
          return_date: returnDate
        });

        const response = await fetch(
          API.availability + "?" + params,
          {
            credentials: "same-origin"
          }
        );

        const result = await readResponse(response);


        // IGNORE OLD REQUESTS

        if (requestId !== availabilityRequest) {
          return false;
        }


        // UPDATE RATE

        if (result.vehicle) {

          summaryText(
            "summary-rate",

            `Rate: ${money(result.vehicle.rate)} / ${
              result.vehicle.rate_unit || "day"
            }`
          );
        }


        // UPDATE RENTAL FEE

        if (
          result.estimated_total !== null &&
          result.estimated_total !== undefined
        ) {

          const rentalFee =
            Number(result.estimated_total);

          if (
            !Number.isFinite(rentalFee) ||
            rentalFee < 0
          ) {

            summaryText(
              "summary-rental-fee",
              "Rental Fee: To be confirmed"
            );

            summaryText(
              "summary-total",
              "Estimated Total: To be confirmed"
            );

          } else {

            summaryText(
              "summary-rental-fee",
              `Rental Fee: ${money(rentalFee)}`
            );

            if (carwashFee !== null) {

              const estimatedTotal =
                rentalFee + carwashFee;

              summaryText(
                "summary-total",
                `Estimated Total: ${money(estimatedTotal)}`
              );

            } else {

              summaryText(
                "summary-total",
                "Estimated Total: To be confirmed"
              );
            }
          }

        } else {

          summaryText(
            "summary-rental-fee",
            "Rental Fee: Contact us for pricing"
          );

          summaryText(
            "summary-total",
            "Estimated Total: Contact us for pricing"
          );
        }


        // AVAILABILITY RESULT

        const available =
          isTrue(result.available);

        updateSummaryMessage(
          result.message ||
          (
            available
              ? "Vehicle is available for your selected dates."
              : "Vehicle is not available for these dates."
          ),
          !available
        );

        return available;

      } catch (error) {

        if (requestId !== availabilityRequest) {
          return false;
        }

        console.error(
          "Availability error:",
          error
        );

        updateSummaryMessage(
          error.message ||
          "Unable to check availability.",
          true
        );

        return false;
      }
    }


    // ========================================
    // DATE AND VEHICLE EVENTS
    // ========================================

    pickup.addEventListener("change", () => {

      updateReturnMinimum();

      touchedFields.add(pickup);

      touchedFields.add(returning);

      updateFieldValidation(pickup);

      updateFieldValidation(returning);

      checkAvailability();
    });


    returning.addEventListener("change", () => {

      updateRentalDays();

      touchedFields.add(returning);

      updateFieldValidation(returning);

      checkAvailability();
    });


    bookingVehicleSelect.addEventListener(
      "change",
      checkAvailability
    );


    checkAvailability();


    // ========================================
    // BOOKING FORM SUBMISSION
    // ========================================

    bookingForm.addEventListener(
      "submit",
      async event => {

        event.preventDefault();

        if (submitButton.disabled) {
          return;
        }

        message.textContent = "";

        message.className = "form-message";


        // VERIFY CLIENT

        const isClientVerified =
          await clientVerified;

        if (!isClientVerified || !currentClient) {

          message.textContent =
            "Please log in to your client account before booking.";

          message.className =
            "form-message error";

          return;
        }


        // VALIDATE FIELDS

        if (!validateAllFields()) {

          message.textContent =
            "Please correct the highlighted fields.";

          message.className =
            "form-message error";

          bookingForm.querySelector(
            ".form-field.invalid input, .form-field.invalid select, .form-field.invalid textarea"
          )?.focus();

          return;
        }


        if (!bookingForm.reportValidity()) {
          return;
        }


        // RESERVATION AGREEMENT

        if (
          !reservationAgreement ||
          !reservationAgreement.checked
        ) {

          message.textContent =
            "Please agree to the reservation fee policy before submitting.";

          message.className =
            "form-message error";

          reservationAgreement?.focus();

          return;
        }


        // PRIVACY AGREEMENT

        if (
          !privacyAgreement ||
          !privacyAgreement.checked
        ) {

          message.textContent =
            "Please agree to the privacy notice before submitting.";

          message.className =
            "form-message error";

          privacyAgreement?.focus();

          return;
        }


        // DATE VALIDATION

        if (pickup.value < today) {

          message.textContent =
            "Pick-up date cannot be in the past.";

          message.className =
            "form-message error";

          pickup.focus();

          return;
        }


        if (returning.value <= pickup.value) {

          message.textContent =
            "Return date must be after pick-up date.";

          message.className =
            "form-message error";

          returning.focus();

          return;
        }


        // VEHICLE VALIDATION

        if (!bookingVehicleSelect.value) {

          message.textContent =
            "Please select a vehicle.";

          message.className =
            "form-message error";

          bookingVehicleSelect.focus();

          return;
        }


        // FILE SIZE VALIDATION

        for (
          const input of bookingForm.querySelectorAll(
            'input[type="file"]'
          )
        ) {

          const file = input.files?.[0];

          if (file && file.size > MAX_FILE_SIZE) {

            message.textContent =
              `${input.name} exceeds the 5 MB file limit.`;

            message.className =
              "form-message error";

            input.focus();

            return;
          }
        }


        // PREVENT DOUBLE SUBMISSION

        submitButton.disabled = true;

        submitButton.textContent =
          "Checking Availability...";

        message.textContent =
          "Checking if your selected vehicle is still available...";


        // FINAL AVAILABILITY CHECK

        const availableNow =
          await checkAvailability();


        if (!availableNow) {

          message.textContent =
            "Availability could not be confirmed, or this vehicle is no longer available. Please check another schedule.";

          message.className =
            "form-message error";

          submitButton.disabled = false;

          submitButton.textContent =
            "Submit Booking Request →";

          return;
        }


        // PREPARE REQUEST

        daysInput.value = calculateDays(
          pickup.value,
          returning.value
        );

        const formData =
          new FormData(bookingForm);


        // SUBMIT BOOKING

        submitButton.textContent =
          "Submitting...";

        message.textContent =
          "Submitting your booking request. Please wait...";


        try {

          const response = await fetch(
            API.bookings,
            {
              method: "POST",
              body: formData,
              credentials: "same-origin"
            }
          );

          const result =
            await readResponse(response);


          // SUCCESS MESSAGE

          message.className =
            "form-message success";

          message.textContent =
            (
              result.message ||
              "Booking request submitted successfully."
            ) +
            (
              result.booking_id
                ? ` Reference: #${result.booking_id}`
                : ""
            );


          // RESET FORM

          bookingForm.reset();


          // RESTORE CLIENT ACCOUNT DETAILS

          const nameField =
            document.getElementById("customer-name");

          const emailField =
            document.getElementById("customer-email");

          if (nameField && currentClient) {
            nameField.value =
              currentClient.full_name || "";
          }

          if (emailField && currentClient) {
            emailField.value =
              currentClient.email || "";
          }


          // RESET VALIDATION

          validationFields.forEach(field => {

            field.setCustomValidity("");

            touchedFields.delete(field);

            const label =
              field.closest("label");

            if (!label) return;

            label.classList.remove(
              "valid",
              "invalid"
            );

            const icon =
              label.querySelector(".validation-icon");

            const error =
              label.querySelector(".field-error");

            if (icon) {
              icon.textContent = "";
            }

            if (error) {
              error.textContent = "";
            }
          });


          // RESET COMPANY ID VISIBILITY

          updateCompanyIdVisibility();


          // RESET DATES

          pickup.min = today;

          returning.min = today;

          updateRentalDays();


          // REFRESH SUMMARY

          availabilityRequest++;

          checkAvailability();


        } catch (error) {

          console.error(
            "Booking submission error:",
            error
          );

          message.className =
            "form-message error";

          message.textContent =
            error.message ||
            "Unable to submit your booking.";

        } finally {

          submitButton.disabled = false;

          submitButton.textContent =
            "Submit Booking Request →";
        }
      }
    );
  }
}


// ==========================================
// RESPONSIVE MOBILE NAVIGATION
// ==========================================

document.addEventListener(
  "DOMContentLoaded",
  function () {

    const menuToggle =
      document.getElementById("menu-toggle");

    const mainNav =
      document.getElementById("main-nav");

    if (!menuToggle || !mainNav) return;


    // OPEN / CLOSE MENU

    menuToggle.addEventListener("click", function () {

      const isOpen =
        mainNav.classList.toggle("is-open");

      menuToggle.setAttribute(
        "aria-expanded",
        String(isOpen)
      );

      menuToggle.setAttribute(
        "aria-label",
        isOpen
          ? "Close navigation menu"
          : "Open navigation menu"
      );
    });


    // CLOSE MENU AFTER CLICKING LINK

    mainNav.querySelectorAll("a").forEach(link => {

      link.addEventListener("click", function () {

        mainNav.classList.remove("is-open");

        menuToggle.setAttribute(
          "aria-expanded",
          "false"
        );

        menuToggle.setAttribute(
          "aria-label",
          "Open navigation menu"
        );
      });
    });


    // CLOSE MENU ON DESKTOP WIDTH

    window.addEventListener("resize", function () {

      if (window.innerWidth > 900) {

        mainNav.classList.remove("is-open");

        menuToggle.setAttribute(
          "aria-expanded",
          "false"
        );

        menuToggle.setAttribute(
          "aria-label",
          "Open navigation menu"
        );
      }
    });
  }
);
