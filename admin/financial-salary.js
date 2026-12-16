
/* ==========================================
   IBRAHIM TRANSPORT SERVICES
   VEHICLE SALARY CONTRIBUTION SYSTEM
========================================== */

(() => {
  "use strict";

  const salaryMonthInput = document.getElementById("salary-month");
  const salarySettingsList = document.getElementById("salary-settings-list");
  const salarySettingsMessage = document.getElementById("salary-settings-message");
  const salaryReportList = document.getElementById("salary-report-list");
  const salaryReportMessage = document.getElementById("salary-report-message");

  if (
    !salaryMonthInput ||
    !salarySettingsList ||
    !salarySettingsMessage ||
    !salaryReportList ||
    !salaryReportMessage
  ) return;

  const salaryMoney = amount =>
    new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP",
      minimumFractionDigits: 2
    }).format(Number(amount) || 0);

  const salaryEscape = value =>
    String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[character]);

  function getSalaryMonth() {
    return salaryMonthInput.value || "";
  }

  async function salaryRequest(url, options = {}) {
    const response = await fetch(url, options);

    let data;

    try {
      data = await response.json();
    } catch {
      throw new Error("Invalid server response. Please check your backend.");
    }

    if (!response.ok) {
      throw new Error(
        data.error || data.message || `Server error (${response.status}).`
      );
    }

    return data;
  }

  // ==========================================
  // CALCULATE TOTAL ALLOCATED PERCENTAGE
  // ==========================================

  function updateSalaryPercentageTotal() {
    const totalElement = document.getElementById(
      "salary-percentage-total"
    );

    if (!totalElement) return;

    const inputs = [
      ...document.querySelectorAll(".salary-percentage-input")
    ];

    const total = inputs.reduce((sum, input) => {
      const value = Number(input.value);
      return sum + (Number.isFinite(value) ? value : 0);
    }, 0);

    totalElement.textContent = `${total.toFixed(2)}%`;
  }

  // ==========================================
  // LOAD VEHICLE SALARY PERCENTAGES
  // ==========================================

  async function loadSalarySettings() {
    const month = getSalaryMonth();

    if (!month) {
      salarySettingsMessage.textContent = "Please select a month.";
      return;
    }

    salarySettingsList.innerHTML = `
      <tr>
        <td colspan="2">Loading vehicle percentages...</td>
      </tr>
    `;

    salarySettingsMessage.textContent = "";

    try {
      const data = await salaryRequest(
        `/api/admin/financial/salary-settings?month=${encodeURIComponent(month)}`
      );

      if (!Array.isArray(data.vehicles)) {
        throw new Error("Vehicle data is missing from the server response.");
      }

      salarySettingsList.innerHTML = data.vehicles.length
        ? data.vehicles.map(vehicle => `
            <tr>
              <td>${salaryEscape(vehicle.vehicle_name)}</td>
              <td>
                <input
                  type="number"
                  class="salary-percentage-input"
                  data-vehicle-id="${Number(vehicle.vehicle_id)}"
                  min="0"
                  max="100"
                  step="0.01"
                  value="${Number(vehicle.percentage) || 0}"
                >
              </td>
            </tr>
          `).join("")
        : `
            <tr>
              <td colspan="2">No vehicles found.</td>
            </tr>
          `;

      updateSalaryPercentageTotal();

      salarySettingsMessage.textContent =
        `Percentages loaded successfully for ${month}.`;

    } catch (error) {
      salarySettingsList.innerHTML = `
        <tr>
          <td colspan="2">${salaryEscape(error.message)}</td>
        </tr>
      `;

      salarySettingsMessage.textContent = error.message;
      console.error("Salary settings error:", error);
    }
  }

  // Update total whenever a percentage changes.
  salarySettingsList.addEventListener("input", event => {
    if (event.target.classList.contains("salary-percentage-input")) {
      updateSalaryPercentageTotal();
    }
  });

  // ==========================================
  // SAVE VEHICLE SALARY PERCENTAGES
  // ==========================================

  async function saveSalarySettings() {
    const month = getSalaryMonth();

    if (!month) {
      salarySettingsMessage.textContent = "Please select a month.";
      return;
    }

    const inputs = [
      ...document.querySelectorAll(".salary-percentage-input")
    ];

    const allocations = inputs.map(input => ({
      vehicle_id: Number(input.dataset.vehicleId),
      percentage: input.value.trim() === ""
        ? NaN
        : Number(input.value)
    }));

    if (!allocations.length) {
      salarySettingsMessage.textContent =
        "No vehicle percentages available to save.";
      return;
    }

    if (allocations.some(item =>
      !Number.isInteger(item.vehicle_id) ||
      item.vehicle_id <= 0 ||
      !Number.isFinite(item.percentage) ||
      item.percentage < 0 ||
      item.percentage > 100
    )) {
      salarySettingsMessage.textContent =
        "Please enter valid percentages between 0 and 100.";
      return;
    }

    const saveButton = document.getElementById("save-salary-settings");

    if (!saveButton) {
      salarySettingsMessage.textContent = "Save button not found.";
      return;
    }

    saveButton.disabled = true;
    saveButton.textContent = "Saving...";

    try {
      await salaryRequest(
        "/api/admin/financial/salary-settings",
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            month,
            allocations
          })
        }
      );

      salarySettingsMessage.textContent =
        "Monthly vehicle percentages saved successfully!";

      await loadSalaryReport();

    } catch (error) {
      salarySettingsMessage.textContent = error.message;
      console.error("Save salary settings error:", error);

    } finally {
      saveButton.disabled = false;
      saveButton.textContent = "Save Monthly Percentages";
    }
  }

  // ==========================================
  // LOAD MONTHLY SALARY CONTRIBUTION REPORT
  // ==========================================

  async function loadSalaryReport() {
    const month = getSalaryMonth();

    if (!month) {
      salaryReportMessage.textContent = "Please select a month.";
      return;
    }

    salaryReportList.innerHTML = `
      <tr>
        <td colspan="8">Loading salary report...</td>
      </tr>
    `;

    salaryReportMessage.textContent = "";

    try {
      const data = await salaryRequest(
        `/api/admin/financial/salary-report?month=${encodeURIComponent(month)}`
      );

      if (!Array.isArray(data.vehicles) || !data.totals) {
        throw new Error("Invalid salary report data from server.");
      }

      salaryReportList.innerHTML = data.vehicles.length
        ? data.vehicles.map(vehicle => `
            <tr>
              <td>${salaryEscape(vehicle.vehicle_name)}</td>
              <td>${salaryMoney(vehicle.income)}</td>
              <td>${salaryMoney(vehicle.vehicle_expenses)}</td>
              <td>${salaryMoney(vehicle.daily_expenses)}</td>
              <td>${salaryMoney(vehicle.net_before_salary)}</td>
              <td>${(Number(vehicle.percentage) || 0).toFixed(2)}%</td>
              <td>${salaryMoney(vehicle.salary_contribution)}</td>
              <td>${salaryMoney(vehicle.net_after_salary)}</td>
            </tr>
          `).join("")
        : `
            <tr>
              <td colspan="8">No vehicle records found.</td>
            </tr>
          `;

      // ==========================================
      // EXPENSE SUMMARY
      // ==========================================

      const vehicleExpenses = document.getElementById(
        "salary-vehicle-expenses"
      );

      const generalExpenses = document.getElementById(
        "salary-general-expenses"
      );

      const totalExpenses = document.getElementById(
        "salary-total-expenses"
      );

      if (vehicleExpenses) {
        vehicleExpenses.textContent =
          salaryMoney(data.totals.vehicle_expenses);
      }

      if (generalExpenses) {
        generalExpenses.textContent =
          salaryMoney(data.totals.general_expenses);
      }

      if (totalExpenses) {
        totalExpenses.textContent =
          salaryMoney(data.totals.expenses);
      }

      // ==========================================
      // FLEET SALARY SUMMARY
      // ==========================================

      const fleetBefore = document.getElementById(
        "salary-fleet-before"
      );

      const fundTotal = document.getElementById(
        "salary-fund-total"
      );

      const fleetAfter = document.getElementById(
        "salary-fleet-after"
      );

      if (fleetBefore) {
        fleetBefore.textContent =
          salaryMoney(data.totals.fleet_net_before_salary);
      }

      if (fundTotal) {
        fundTotal.textContent =
          salaryMoney(data.totals.total_salary_fund);
      }

      if (fleetAfter) {
        fleetAfter.textContent =
          salaryMoney(data.totals.fleet_net_after_salary);
      }

      salaryReportMessage.textContent =
        `Salary report for ${month}. Vehicle Expenses shows expenses assigned directly to each vehicle. Expenses includes vehicle expenses plus that vehicle's allocated share of general daily expenses.`;

    } catch (error) {
      salaryReportMessage.textContent = error.message;

      salaryReportList.innerHTML = `
        <tr>
          <td colspan="8">${salaryEscape(error.message)}</td>
        </tr>
      `;

      console.error("Salary report error:", error);
    }
  }

  // ==========================================
  // INITIALIZE SALARY SYSTEM
  // ==========================================

  const now = new Date();

  salaryMonthInput.value =
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  salaryMonthInput.addEventListener("change", async () => {
    await loadSalarySettings();
    await loadSalaryReport();
  });

  document.getElementById("save-salary-settings")
    ?.addEventListener("click", saveSalarySettings);

  document.getElementById("load-salary-report")
    ?.addEventListener("click", loadSalaryReport);

  loadSalarySettings();
  loadSalaryReport();

})();
