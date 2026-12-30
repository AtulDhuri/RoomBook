/* Date-driven room cards for the advance and walk-in booking forms. */
(function () {
  "use strict";

  var picker = document.querySelector("[data-room-picker]");
  if (!picker || !window.fetch) {
    return;
  }
  var form = picker.closest("form");
  var arrival = form.querySelector("[name=arrivalDate]"); // absent for walk-ins
  var departure = form.querySelector("[name=departureDate]");
  var status = picker.querySelector("[data-room-status]");
  var grid = picker.querySelector("[data-room-grid]");
  var summary = picker.querySelector("[data-room-summary]");
  var rooms = [];
  var latest = 0;

  // Paise arithmetic avoids rounding errors.
  function paise(value) {
    return Math.round(Number(value) * 100);
  }

  function money(value) {
    return "INR " + (value / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function people(count) {
    return count + (count === 1 ? " person" : " people");
  }

  function element(tag, className, text) {
    var node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function selected() {
    return Array.prototype.map.call(grid.querySelectorAll("input:checked"), function (input) {
      return rooms.filter(function (room) {
        return room.id === input.value;
      })[0];
    });
  }

  function updateSummary() {
    var chosen = selected();
    summary.hidden = chosen.length === 0;
    if (!chosen.length) {
      summary.textContent = "";
      return;
    }
    var total = 0;
    var beds = 0;
    chosen.forEach(function (room) {
      total += paise(room.stayTotal);
      beds += room.capacity;
    });
    summary.textContent =
      chosen.length +
      (chosen.length === 1 ? " room" : " rooms") +
      " selected \u00b7 up to " +
      people(beds) +
      " \u00b7 estimated total " +
      money(total);
  }

  function card(room, nights, keep, tax) {
    var label = element("label", "pick-card" + (room.available ? "" : " is-unavailable"));
    var input = document.createElement("input");
    input.type = "checkbox";
    input.name = "roomId";
    input.value = room.id;
    input.disabled = !room.available;
    input.checked = room.available && keep.indexOf(room.id) !== -1;
    label.appendChild(input);
    label.appendChild(element("strong", "pick-number", "Room " + room.roomNumber));
    label.appendChild(
      element("span", "pick-type", (room.roomType || "Room") + " \u00b7 up to " + people(room.capacity)),
    );
    var low = paise(room.lowestNightlyRate);
    var high = paise(room.highestNightlyRate);
    label.appendChild(
      element(
        "span",
        "pick-rate",
        (low === high ? money(low) : money(low) + " to " + money(high)) +
          " per night" +
          (tax.added ? " + " + tax.name : ""),
      ),
    );
    label.appendChild(
      element(
        "span",
        "pick-total",
        money(paise(room.stayTotal)) +
          " for " +
          nights +
          (nights === 1 ? " night" : " nights") +
          (tax.name ? " with " + tax.name : ""),
      ),
    );
    label.appendChild(
      element(
        "span",
        "status-badge " + (room.available ? "status-available" : "status-occupied"),
        room.available ? "Available" : "Not available",
      ),
    );
    return label;
  }

  function clear(message) {
    rooms = [];
    grid.textContent = "";
    status.textContent = message;
    status.hidden = false;
    updateSummary();
  }

  // keep: ids to stay selected after a failed save; empty when dates change.
  function load(keep) {
    var request = ++latest;
    var from = arrival ? arrival.value : "";
    var to = departure.value;
    if ((arrival && !from) || !to) {
      clear("Choose the dates to see free rooms.");
      return;
    }
    if (arrival && to <= from) {
      clear("Check-out must be after check-in.");
      return;
    }
    clear("Looking for free rooms\u2026");
    var query = new URLSearchParams({ departureDate: to });
    if (arrival) {
      query.set("arrivalDate", from);
    }
    fetch("/bookings/rooms?" + query.toString(), {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    })
      .then(function (response) {
        return response
          .json()
          .catch(function () {
            return null;
          })
          .then(function (body) {
            return { ok: response.ok, code: response.status, body: body };
          });
      })
      .then(function (result) {
        if (request !== latest) {
          return; // the dates changed again
        }
        if (result.code === 401) {
          clear("Your session has expired. Please sign in again.");
          var again = element("a", "", "Sign in again");
          again.href = window.location.href;
          status.appendChild(document.createTextNode(" "));
          status.appendChild(again);
          return;
        }
        if (!result.ok || !result.body) {
          clear(
            result.code === 400 || result.code === 409 || result.code === 422
              ? "Check the dates. Check-in cannot be before today, and check-out must be later."
              : "Could not load rooms. Choose the date again to retry.",
          );
          return;
        }
        rooms = result.body.rooms;
        var free = rooms.filter(function (room) {
          return room.available;
        }).length;
        status.textContent = free
          ? free + (free === 1 ? " room is free." : " rooms are free.") + " Tap to choose one or more."
          : "No rooms are free for these dates.";
        rooms
          .slice()
          .sort(function (a, b) {
            return Number(b.available) - Number(a.available);
          })
          .forEach(function (room) {
            grid.appendChild(
              card(room, result.body.nights, keep, { name: result.body.taxName, added: result.body.taxAdded }),
            );
          });
        updateSummary();
      })
      .catch(function () {
        if (request === latest) {
          clear("Could not load rooms. Check the network and choose the date again.");
        }
      });
  }

  grid.addEventListener("change", updateSummary);
  [arrival, departure].forEach(function (input) {
    if (input) {
      input.addEventListener("change", function () {
        load([]);
      });
    }
  });
  // Another person may have taken a room: refresh after a failed save.
  form.addEventListener("form:failed", function (event) {
    if (event.detail === 409) {
      load(
        selected().map(function (room) {
          return room.id;
        }),
      );
    }
  });
  load([]);
})();
