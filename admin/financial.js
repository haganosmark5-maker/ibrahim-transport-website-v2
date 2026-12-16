
// ==========================================
// IBRAHIM TRANSPORT - FINANCIAL MANAGEMENT
// ==========================================

const financialAPI = "/api/admin/financial";

const peso = value =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2
  }).format(Number(value) || 0);

const today = () => {
  const now = new Date();
  const local = new Date(
    now.getTime() - now.getTimezoneOffset() * 60000
  );
  return local.toISOString().slice(0, 10);
};

const escapeHTML = value =>
  String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));

const get = id => document.getElementById(id);

let currentRecords = [];
let currentType = "income";

// ==========================================
// API REQUEST
// ==========================================

async function financialRequest(url, options = {}) {
  try {
    const response = await fetch(url, {
      credentials: "same-origin",
      ...options,
      headers: {
        ...(options.headers || {})
      }
    });

    const responseText = await response.text();

    let data = {};

    try {
      data = responseText ? JSON.parse(responseText) : {};
    } catch {
      throw new Error(
        `Invalid server response (HTTP ${response.status}).`
      );
    }

    if (!response.ok) {
      throw new Error(
        data.error ||
        data.message ||
        `Request failed. HTTP ${response.status}.`
      );
    }

    return data;

  } catch (error) {
    console.error("Financial API error:", error);
    throw error;
  }
}

// ==========================================
// FORM MESSAGES
// ==========================================

function showFormMessage(message, isError = false) {
  const element = get("form-message");
  if (!element) return;

  element.textContent = message;
  element.style.color = isError ? "#dc2626" : "#15803d";
}

function showTableMessage(message, isError = false) {
  const element = get("table-message");
  if (!element) return;

  element.textContent = message;
  element.style.color = isError ? "#dc2626" : "#64748b";
}

// ==========================================
// VEHICLE DROPDOWN
// ==========================================

async function loadFinancialVehicles() {
  const transactionDropdown = get("transaction-vehicle");
  const performanceDropdown = get("performance-vehicle");

  try {
    const response = await fetch("/api/vehicles", {
      credentials: "same-origin"
    });

    if (!response.ok) {
      throw new Error("Unable to load vehicles.");
    }

    const vehicles = await response.json();

    if (transactionDropdown) {
      transactionDropdown.innerHTML = `
        <option value="">No vehicle / General expense</option>
        ${vehicles.map(vehicle => `
          <option value="${escapeHTML(vehicle.id)}">
            ${escapeHTML(vehicle.name)}
          </option>
        `).join("")}
      `;
    }

    if (performanceDropdown) {
      performanceDropdown.innerHTML = `
        <option value="">All Vehicles</option>
        ${vehicles.map(vehicle => `
          <option value="${escapeHTML(vehicle.id)}">
            ${escapeHTML(vehicle.name)}
          </option>
        `).join("")}
      `;
    }

  } catch (error) {
    console.error("Vehicle loading error:", error);

    if (transactionDropdown) {
      transactionDropdown.innerHTML = `
        <option value="">Unable to load vehicles</option>
      `;
    }

    if (performanceDropdown) {
      performanceDropdown.innerHTML = `
        <option value="">Unable to load vehicles</option>
      `;
    }
  }
}

// ==========================================
// OPEN INCOME OR EXPENSE FORM
// ==========================================

function setTransactionType(type) {
  currentType = type;

  resetFinancialForm(false);

  const form = get("transaction-form");

  if (get("transaction-type")) {
    get("transaction-type").value = type;
  }

  if (get("form-heading")) {
    get("form-heading").textContent =
      type === "income" ? "Add Income" : "Add Expense";
  }

  if (form) {
    form.style.display = "block";

    form.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  }
}

get("show-income")?.addEventListener("click", () => {
  setTransactionType("income");
});

get("show-expense")?.addEventListener("click", () => {
  setTransactionType("expenses");
});

// ==========================================
// RESET FORM
// ==========================================

function resetFinancialForm(clearMessage = true) {
  const form = get("transaction-form");
  if (!form) return;

  form.reset();

  if (get("transaction-date")) {
    get("transaction-date").value = today();
  }

  if (get("transaction-id")) {
    get("transaction-id").value = "";
  }

  if (get("transaction-type")) {
    get("transaction-type").value = currentType;
  }

  if (get("form-heading")) {
    get("form-heading").textContent =
      currentType === "income" ? "Add Income" : "Add Expense";
  }

  if (get("save-transaction")) {
    get("save-transaction").textContent = "Save Transaction";
  }

  if (clearMessage) {
    showFormMessage("");
  }
}

// ==========================================
// CANCEL TRANSACTION
// ==========================================

get("cancel-transaction")?.addEventListener("click", () => {
  resetFinancialForm();
  const form = get("transaction-form");
  if (form) form.style.display = "none";
});

// ==========================================
// SAVE OR UPDATE TRANSACTION
// ==========================================

get("transaction-form")?.addEventListener("submit", async event => {
  event.preventDefault();

  const id = get("transaction-id")?.value;
  const type = get("transaction-type")?.value || currentType;

  const record = {
    transaction_date: get("transaction-date")?.value,
    description: get("transaction-description")?.value.trim(),
    category: get("transaction-category")?.value.trim(),
    amount: Number(get("transaction-amount")?.value),
    payment_method: get("transaction-payment")?.value,
    vehicle_id: get("transaction-vehicle")?.value || null,
    notes: get("transaction-notes")?.value.trim() || ""
  };

  if (
    !record.transaction_date ||
    !record.description ||
    !record.category ||
    !Number.isFinite(record.amount) ||
    record.amount <= 0 ||
    !["Cash", "GCash"].includes(record.payment_method)
  ) {
    showFormMessage(
      "Please complete all required fields correctly.",
      true
    );
    return;
  }

  const saveButton = get("save-transaction");

  if (saveButton) {
    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
  }

  try {
    const url = id
      ? `${financialAPI}/${type}/${id}`
      : `${financialAPI}/${type}`;

    const result = await financialRequest(url, {
      method: id ? "PATCH" : "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(record)
    });

    showFormMessage(
      result.message || "Transaction saved successfully."
    );

    resetFinancialForm(false);

    const form = get("transaction-form");
    if (form) form.style.display = "none";

    await loadFinancialRecords();
    await loadFinancialSummary();

  } catch (error) {
    showFormMessage(error.message, true);

  } finally {
    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = "Save Transaction";
    }
  }
});

// ==========================================
// LOAD FINANCIAL RECORDS
// ==========================================

async function loadFinancialRecords() {
  showTableMessage("Loading transactions...");

  const params = new URLSearchParams();

  const from = get("filter-from")?.value;
  const to = get("filter-to")?.value;
  const type = get("filter-type")?.value;
  const payment = get("filter-payment")?.value;

  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (type) params.set("type", type);
  if (payment) params.set("payment_method", payment);

  try {
    const records = await financialRequest(
      `${financialAPI}/records?${params.toString()}`
    );

    currentRecords = records;
    renderFinancialRecords(records);

  } catch (error) {
    showTableMessage(error.message, true);
  }
}

// ==========================================
// DISPLAY TRANSACTION HISTORY
// ==========================================

function renderFinancialRecords(records) {
  const tbody = get("transaction-list");
  if (!tbody) return;

  if (!records.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align:center;padding:25px;">
          No transactions found.
        </td>
      </tr>
    `;

    showTableMessage("No records available.");
    return;
  }

  tbody.innerHTML = records.map(record => `
    <tr>
      <td>${escapeHTML(record.transaction_date)}</td>

      <td>
        <span class="transaction-${record.record_type}">
          ${record.record_type === "income" ? "Income" : "Expense"}
        </span>
      </td>

      <td>
        <strong>${escapeHTML(record.description)}</strong>
        ${record.notes
          ? `<br><small>${escapeHTML(record.notes)}</small>`
          : ""}
      </td>

      <td>${escapeHTML(record.category)}</td>
      <td>${escapeHTML(record.payment_method)}</td>
      <td><strong>${peso(record.amount)}</strong></td>

      <td>
        ${record.vehicle_name
          ? escapeHTML(record.vehicle_name)
          : "General"}
      </td>

      <td>
        <button
          class="btn secondary"
          type="button"
          data-edit="${record.id}"
          data-type="${record.record_type}"
        >Edit</button>

        <button
          class="btn"
          type="button"
          data-delete="${record.id}"
          data-type="${record.record_type}"
          style="background:#dc2626;color:white;"
        >Delete</button>
      </td>
    </tr>
  `).join("");

  showTableMessage(`${records.length} transaction(s) found.`);
}

// ==========================================
// EDIT OR DELETE TRANSACTION
// ==========================================

get("transaction-list")?.addEventListener("click", async event => {
  const editButton = event.target.closest("[data-edit]");
  const deleteButton = event.target.closest("[data-delete]");

  if (editButton) {
    const id = Number(editButton.dataset.edit);
    const type = editButton.dataset.type;

    const record = currentRecords.find(item =>
      Number(item.id) === id &&
      item.record_type === type
    );

    if (!record) return;

    currentType = type;

    get("transaction-type").value = type;
    get("transaction-id").value = record.id;
    get("transaction-date").value = record.transaction_date;
    get("transaction-description").value = record.description;
    get("transaction-category").value = record.category;
    get("transaction-amount").value = record.amount;
    get("transaction-payment").value = record.payment_method;
    get("transaction-vehicle").value = record.vehicle_id || "";
    get("transaction-notes").value = record.notes || "";

    get("form-heading").textContent =
      type === "income" ? "Edit Income" : "Edit Expense";

    get("save-transaction").textContent = "Update Transaction";

    showFormMessage("Editing selected transaction.");

    get("transaction-form").style.display = "block";

    get("transaction-form").scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  }

  if (deleteButton) {
    const id = Number(deleteButton.dataset.delete);
    const type = deleteButton.dataset.type;

    if (!confirm("Are you sure you want to delete this transaction?")) {
      return;
    }

    try {
      const result = await financialRequest(
        `${financialAPI}/${type}/${id}`,
        { method: "DELETE" }
      );

      showTableMessage(
        result.message || "Transaction deleted successfully."
      );

      await loadFinancialRecords();
      await loadFinancialSummary();

    } catch (error) {
      showTableMessage(error.message, true);
    }
  }
});

// ==========================================
// FILTER TRANSACTIONS
// ==========================================

get("apply-filter")?.addEventListener("click", () => {
  loadFinancialRecords();
});

// ==========================================
// DAILY / WEEKLY / MONTHLY SUMMARY
// ==========================================

async function loadFinancialSummary() {
  const period = get("report-period")?.value || "monthly";
  const date = get("report-date")?.value || today();

  try {
    const summary = await financialRequest(
      `${financialAPI}/summary?period=${encodeURIComponent(period)}&date=${encodeURIComponent(date)}`
    );

    if (get("total-income")) {
      get("total-income").textContent = peso(summary.income.total);
    }

    if (get("total-expenses")) {
      get("total-expenses").textContent = peso(summary.expenses.total);
    }

    if (get("net-profit")) {
      get("net-profit").textContent = peso(summary.net_profit);
    }

    if (get("cash-balance")) {
      get("cash-balance").textContent = peso(summary.cash_balance);
    }

    if (get("gcash-balance")) {
      get("gcash-balance").textContent = peso(summary.gcash_balance);
    }

    const message = get("report-message");

    if (message) {
      message.textContent =
        `${summary.start_date} to ${summary.end_date}`;

      message.style.color = "#64748b";
    }

  } catch (error) {
    const message = get("report-message");

    if (message) {
      message.textContent = error.message;
      message.style.color = "#dc2626";
    }

    console.error("Financial summary error:", error);
  }
}

// ==========================================
// VEHICLE PERFORMANCE
// ==========================================

async function loadVehiclePerformance() {
  const vehicleId = get("performance-vehicle")?.value || "";
  const date = get("performance-date")?.value || today();

  const message = get("performance-message");
  const button = get("load-performance");

  if (!date) {
    if (message) message.textContent = "Please select a report date.";
    return;
  }

  if (button) {
    button.disabled = true;
    button.textContent = "Loading...";
  }

  try {
    const periods = ["daily", "weekly", "monthly"];

    const summaries = await Promise.all(
      periods.map(period => {
        const params = new URLSearchParams({ period, date });

        if (vehicleId) {
          params.set("vehicle_id", vehicleId);
        }

        return financialRequest(
          `${financialAPI}/summary?${params.toString()}`
        );
      })
    );

    const [daily, weekly, monthly] = summaries;

    const displayPerformance = (prefix, summary) => {
      const income = get(`performance-${prefix}-income`);
      const expenses = get(`performance-${prefix}-expenses`);
      const net = get(`performance-${prefix}-net`);

      if (income) income.textContent = peso(summary.income.total);
      if (expenses) expenses.textContent = peso(summary.expenses.total);
      if (net) net.textContent = peso(summary.net_profit);
    };

    displayPerformance("daily", daily);
    displayPerformance("weekly", weekly);
    displayPerformance("monthly", monthly);

    const dropdown = get("performance-vehicle");
    const vehicleName =
      dropdown?.selectedOptions?.[0]?.textContent.trim() || "All Vehicles";

    if (message) {
      message.textContent =
        `${vehicleName} | Daily: ${daily.start_date} | ` +
        `Weekly: ${weekly.start_date} to ${weekly.end_date} | ` +
        `Monthly: ${monthly.start_date} to ${monthly.end_date}`;

      message.style.color = "#64748b";
    }

  } catch (error) {
    console.error("Vehicle performance error:", error);

    if (message) {
      message.textContent = error.message;
      message.style.color = "#dc2626";
    }

  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = "View Performance";
    }
  }
}

get("load-performance")?.addEventListener("click", loadVehiclePerformance);

get("performance-vehicle")?.addEventListener(
  "change",
  loadVehiclePerformance
);

get("performance-date")?.addEventListener(
  "change",
  loadVehiclePerformance
);

get("apply-report")?.addEventListener("click", loadFinancialSummary);

get("report-period")?.addEventListener(
  "change",
  loadFinancialSummary
);

// ==========================================
// EXPORT TRANSACTIONS TO CSV
// ==========================================

get("export-csv")?.addEventListener("click", () => {
  if (!currentRecords.length) {
    alert("There are no transactions to export.");
    return;
  }

  const headers = [
    "Date",
    "Description",
    "Category",
    "Vehicle",
    "Type",
    "Payment Method",
    "Amount",
    "Notes"
  ];

  const rows = currentRecords.map(record => [
    record.transaction_date,
    record.description,
    record.category,
    record.vehicle_name || "General",
    record.record_type,
    record.payment_method,
    record.amount,
    record.notes || ""
  ]);

  const csvValue = value => {
    let text = String(value ?? "");

    if (/^[\s]*[=+\-@]/.test(text)) {
      text = "'" + text;
    }

    return `"${text.replace(/"/g, '""')}"`;
  };

  const csv = [
    headers.map(csvValue).join(","),
    ...rows.map(row => row.map(csvValue).join(","))
  ].join("\n");

  const blob = new Blob(
    ["\uFEFF" + csv],
    { type: "text/csv;charset=utf-8;" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download =
    `ibrahim-transport-financial-${today()}.csv`;

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// ==========================================
// OPENING CASH AND GCASH BALANCES
// ==========================================

async function loadOpeningBalances() {
  const message = get("opening-balance-message");

  try {
    const result = await financialRequest(
      `${financialAPI}/opening-balances`
    );

    const settings = result.settings || {};

    if (get("opening-date")) {
      get("opening-date").value =
        settings.opening_date || today();
    }

    if (get("opening-cash")) {
      get("opening-cash").value =
        Number(settings.cash_balance || 0).toFixed(2);
    }

    if (get("opening-gcash")) {
      get("opening-gcash").value =
        Number(settings.gcash_balance || 0).toFixed(2);
    }

    if (message) {
      message.textContent = settings.opening_date
        ? "Opening balances loaded."
        : "No opening balances saved yet.";

      message.style.color = "#64748b";
    }

  } catch (error) {
    console.error("Opening balance loading error:", error);

    if (message) {
      message.textContent = error.message;
      message.style.color = "#dc2626";
    }
  }
}

// ==========================================
// SAVE OPENING CASH AND GCASH BALANCES
// ==========================================

get("opening-balance-form")?.addEventListener(
  "submit",
  async event => {
    event.preventDefault();

    const openingDate = get("opening-date")?.value;
    const cash = get("opening-cash")?.value;
    const gcash = get("opening-gcash")?.value;

    const message = get("opening-balance-message");
    const button = get("save-opening-balances");

    if (!openingDate || cash === "" || gcash === "") {
      if (message) {
        message.textContent =
          "Please complete all opening balance fields.";
        message.style.color = "#dc2626";
      }
      return;
    }

    if (
      !Number.isFinite(Number(cash)) ||
      !Number.isFinite(Number(gcash)) ||
      Number(cash) < 0 ||
      Number(gcash) < 0
    ) {
      if (message) {
        message.textContent =
          "Please enter valid non-negative amounts.";
        message.style.color = "#dc2626";
      }
      return;
    }

    if (!confirm(
      "Save these opening balances? This will replace your previous opening balances."
    )) {
      return;
    }

    if (button) {
      button.disabled = true;
      button.textContent = "Saving...";
    }

    try {
      const result = await financialRequest(
        `${financialAPI}/opening-balances`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            opening_date: openingDate,
            cash_balance: Number(cash),
            gcash_balance: Number(gcash)
          })
        }
      );

      if (message) {
        message.textContent =
          result.message || "Opening balances saved successfully.";

        message.style.color = "#15803d";
      }

      await loadOpeningBalances();
      await loadFinancialSummary();

    } catch (error) {
      console.error("Opening balance save error:", error);

      if (message) {
        message.textContent = error.message;
        message.style.color = "#dc2626";
      }

    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = "Save Opening Balances";
      }
    }
  }
);

// ==========================================
// INITIALIZE FINANCIAL MANAGEMENT
// ==========================================

document.addEventListener("DOMContentLoaded", async () => {
  if (get("transaction-date")) {
    get("transaction-date").value = today();
  }

  if (get("report-date")) {
    get("report-date").value = today();
  }

  if (get("performance-date")) {
    get("performance-date").value = today();
  }

  if (get("transaction-type")) {
    get("transaction-type").value = currentType;
  }

  const form = get("transaction-form");

  if (form) {
    form.style.display = "none";
  }

  await loadFinancialVehicles();

  await Promise.all([
    loadFinancialRecords(),
    loadFinancialSummary(),
    loadVehiclePerformance(),
    loadOpeningBalances()
  ]);
});
