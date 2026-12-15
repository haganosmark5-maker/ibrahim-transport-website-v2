
// ==========================================
// IBRAHIM TRANSPORT - TRASH MANAGEMENT
// ==========================================

// LOAD DELETED RESERVATIONS
async function loadTrashBookings() {
  const target = document.getElementById("trash-rows");
  const count = document.getElementById("trash-count");

  if (!target) return;

  target.innerHTML = `
    <tr><td colspan="7">Loading deleted reservations...</td></tr>
  `;

  try {
    const bookings = await api("/api/admin/bookings/trash");

    if (count) {
      count.textContent =
        `${bookings.length} Deleted Reservation(s)`;
    }

    target.innerHTML = bookings.length
      ? bookings.map(b => `
          <tr>
            <td><strong>#${safe(b.id)}</strong></td>

            <td>
              <strong>${safe(b.customer_name)}</strong>
              <small>${safe(b.email || "No email")}</small>
            </td>

            <td>${safe(b.vehicle_name)}</td>

            <td>
              ${safe(b.pickup_date)}
              <small>Return: ${safe(b.return_date)}</small>
            </td>

            <td>${safe(b.phone)}</td>

            <td>
              ${safe(b.deleted_at || "Not available")}
              <small>By: ${safe(b.deleted_by || "Admin")}</small>
            </td>

            <td>
              <button
                type="button"
                class="restore-button"
                data-restore-booking="${safe(b.id)}"
              >
                Restore
              </button>
            </td>
          </tr>
        `).join("")
      : `
        <tr>
          <td colspan="7" class="trash-empty">
            Your Trash is empty. No deleted reservations found.
          </td>
        </tr>
      `;

  } catch (error) {
    target.innerHTML = `
      <tr>
        <td colspan="7" class="trash-empty">
          ${safe(error.message)}
        </td>
      </tr>
    `;
  }
}

// LOAD DELETED RESERVATION HISTORY
async function loadTrashHistory() {
  const target = document.getElementById("history-rows");

  if (!target) return;

  target.innerHTML = `
    <tr><td colspan="6">Loading history...</td></tr>
  `;

  try {
    const history = await api(
      "/api/admin/booking-trash-history"
    );

    target.innerHTML = history.length
      ? history.map(item => `
          <tr>
            <td>#${safe(item.booking_id)}</td>

            <td>${safe(item.customer_name || "Booking record")}</td>

            <td>${safe(item.vehicle_name || "Not available")}</td>

            <td>
              <strong>${safe(item.action)}</strong>
            </td>

            <td>${safe(item.admin_name || "Admin")}</td>

            <td>${safe(item.created_at)}</td>
          </tr>
        `).join("")
      : `
        <tr>
          <td colspan="6" class="trash-empty">
            No Trash history found.
          </td>
        </tr>
      `;

  } catch (error) {
    target.innerHTML = `
      <tr>
        <td colspan="6" class="trash-empty">
          ${safe(error.message)}
        </td>
      </tr>
    `;
  }
}

// RESTORE RESERVATION
const trashRows = document.getElementById("trash-rows");

if (trashRows) {
  trashRows.addEventListener("click", async event => {
    const button = event.target.closest(
      "[data-restore-booking]"
    );

    if (!button) return;

    const bookingId = button.dataset.restoreBooking;

    if (!confirm(
      `Restore booking #${bookingId}?\n\n` +
      "This reservation will return to Manage Reservations."
    )) {
      return;
    }

    button.disabled = true;
    button.textContent = "Restoring...";

    const message = document.getElementById("trash-message");

    if (message) {
      message.textContent = "Restoring reservation...";
      message.className = "trash-message";
    }

    try {
      const result = await api(
        `/api/admin/bookings/${encodeURIComponent(bookingId)}/restore`,
        { method: "PATCH" }
      );

      if (message) {
        message.textContent = result.message;
        message.className = "trash-message success";
      }

      await Promise.all([
        loadTrashBookings(),
        loadTrashHistory()
      ]);

    } catch (error) {
      if (message) {
        message.textContent = error.message;
        message.className = "trash-message error";
      }

      button.disabled = false;
      button.textContent = "Restore";
    }
  });
}

// INITIAL LOAD
if (document.getElementById("trash-rows")) {
  loadTrashBookings();
  loadTrashHistory();
}
