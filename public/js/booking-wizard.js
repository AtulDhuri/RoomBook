/*
 * "Book a Room" popup with four steps, and "Adjust price" on a booking.
 * Without JavaScript the booking links still open the ordinary forms.
 * Text is always set as text, never as HTML.
 */
(function () {
  "use strict";

  if (!window.fetch || !window.HTMLDialogElement) {
    return;
  }

  var STEPS = ["Dates", "Room", "Guest", "Confirm"];
  var METHODS = [["cash", "Cash"], ["upi", "UPI"], ["card_recorded", "Card"], ["bank_transfer", "Bank transfer"], ["other", "Other"]];
  var MAX_PEOPLE = 20;
  var MAX_ROOMS = 10;
  var DAY = 86400000;

  /* ---------- helpers ---------- */
  function h(tag, attrs) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) {
        return;
      }
      if (key.indexOf("on") === 0) {
        node.addEventListener(key.slice(2), value);
      } else if (key === "text") {
        node.textContent = value;
      } else if (key === "value") {
        node.value = value;
      } else {
        node.setAttribute(key, value === true ? "" : value);
      }
    });
    Array.prototype.slice.call(arguments, 2).forEach(function add(child) {
      if (Array.isArray(child)) {
        child.forEach(add);
      } else if (child !== null && child !== undefined && child !== false) {
        node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
      }
    });
    return node;
  }
  function button(label, cls, onclick, attrs) {
    return h("button", Object.assign({ type: "button", class: cls, onclick: onclick }, attrs || {}), label);
  }
  function inr(value) {
    var amount = Number(value) || 0;
    return "\u20b9" + amount.toLocaleString("en-IN", { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  function plural(count, one, many) {
    return count + " " + (count === 1 ? one : many || one + "s");
  }
  function toTime(date) {
    return Date.parse(date + "T00:00:00Z");
  }
  function validDate(date) {
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(toTime(date));
  }
  function addDays(date, days) {
    return new Date(toTime(date) + days * DAY).toISOString().slice(0, 10);
  }
  function showDate(date) {
    return new Date(toTime(date)).toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
  }
  function getJson(url) {
    return fetch(url, { headers: { Accept: "application/json" }, credentials: "same-origin" }).then(function (response) {
      if (response.status === 401) {
        throw new Error("Your session has ended. Reload the page and sign in again.");
      }
      return response.json().then(function (body) {
        if (!response.ok) {
          throw new Error(messages(body)[0]);
        }
        return body;
      });
    });
  }
  function messages(body) {
    var list = (body && (body.formErrors || body.fieldErrors)) || [];
    var found = list.map(function (error) { return error.message; }).filter(Boolean);
    return found.length ? found : [(body && body.message) || "Something went wrong. Check if it was saved before trying again."];
  }
  // A redirect means the server saved it; show the page it points to.
  function post(url, data) {
    return fetch(url, { method: "POST", headers: { Accept: "application/json" }, credentials: "same-origin", body: data }).then(function (response) {
      if (response.redirected) {
        window.location.assign(response.url);
        return null;
      }
      return response.json().catch(function () { return null; }).then(function (body) {
        if (response.status === 401) {
          return ["Your session has ended. Reload the page and sign in again."];
        }
        if (response.status === 403 && body && body.code === "PAGE_EXPIRED") {
          return ["This page is old. Reload the page and try again."];
        }
        return messages(body);
      });
    });
  }

  function openDialog(title, onDismiss) {
    var opener = document.activeElement;
    var heading = h("h2", { class: "wz-title", id: "wz-title", text: title });
    var body = h("div", { class: "wz-body" });
    var foot = h("div", { class: "wz-foot" });
    var dialog = h("dialog", { class: "wz", "aria-labelledby": "wz-title" },
      h("div", { class: "wz-head" }, heading, button("\u00d7", "wz-close", function () { onDismiss(); }, { "aria-label": "Close" })),
      body, foot);
    dialog.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
      }
    });
    dialog.addEventListener("cancel", function (event) {
      event.preventDefault();
      onDismiss();
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    return {
      el: dialog,
      heading: heading,
      body: body,
      foot: foot,
      close: function () {
        dialog.close();
        dialog.remove();
        if (opener && document.contains(opener)) {
          opener.focus({ preventScroll: true });
        }
      }
    };
  }

  // Most guests pay the standard price; a bargained total is the other choice.
  function priceChoice(name, custom, standard, allowed, onchoose) {
    function option(value, label) {
      return h("label", { class: "wz-chip wz-radio" }, h("input", {
        type: "radio", name: name, checked: custom === value, disabled: value && !allowed,
        "data-key": name + "-" + value,
        onchange: function () { onchoose(value); }
      }), label);
    }
    return h("fieldset", { class: "wz-field" }, h("legend", { text: "Price" }),
      h("div", { class: "wz-chips" }, option(false, "Standard price " + standard), option(true, "Agreed total")),
      allowed ? null : h("small", { text: "Only an administrator can give an agreed total." }));
  }

  /* ---------- booking popup ---------- */
  var opening = false;

  function openWizard(type, fallback, preselectedRoom, preselectedGuest) {
    if (opening || document.querySelector("dialog.wz")) {
      return;
    }
    opening = true;
    getJson("/bookings/wizard").then(function (setup) {
      opening = false;
      wizard(setup, type, preselectedRoom, preselectedGuest);
    }).catch(function () {
      opening = false;
      window.location.assign(fallback);
    });
  }

  function wizard(setup, type, preselectedRoom, preselectedGuest) {
    var today = setup.businessDate;
    var selectedGuest = setup.guests.filter(function (guest) { return guest.id === preselectedGuest; })[0];
    var chosenPolicy = setup.policies.filter(function (p) { return p.isDefault; })[0] || setup.policies[0];
    var w = {
      step: 1, type: type, checkIn: today, checkOut: addDays(today, 1), adults: 1, kids: 0,
      selected: [], custom: false, agreed: "", rooms: [], loading: false, loadError: "", taxName: "",
      guestId: selectedGuest ? selectedGuest.id : "", guestMode: "search", search: "", name: "", phone: "", city: "",
      advance: "", method: "cash", policyId: chosenPolicy ? chosenPolicy.id : "",
      errors: [], dirty: false, saving: false
    };
    var dialog = openDialog("", dismiss);
    var moneyBox = null;
    var saveButton = null;

    function dismiss() {
      if (w.saving) {
        return;
      }
      if (!w.dirty) {
        dialog.close();
        return;
      }
      dialog.body.replaceChildren(h("div", { class: "wz-confirm" },
        h("h3", { text: "Discard this booking?" }),
        h("p", { text: "The details you entered have not been saved." })));
      dialog.foot.replaceChildren(
        button("Keep editing", "button button-secondary wz-back", render),
        button("Discard booking", "button button-primary", dialog.close));
    }

    function nights() {
      if (!validDate(w.checkIn) || !validDate(w.checkOut)) {
        return 0;
      }
      return Math.round((toTime(w.checkOut) - toTime(w.checkIn)) / DAY);
    }
    function guest() {
      return setup.guests.filter(function (g) { return g.id === w.guestId; })[0];
    }
    function room(id) {
      return w.rooms.filter(function (r) { return r.id === id; })[0];
    }
    function capacity() {
      return w.selected.reduce(function (sum, id) { return sum + (room(id) ? room(id).capacity : 0); }, 0);
    }
    function standardRate(r) {
      return r.lowestNightlyRate === r.highestNightlyRate ? String(Number(r.lowestNightlyRate)) : "";
    }
    function standardTotal() {
      return w.selected.reduce(function (sum, id) { return sum + Number(room(id).stayTotal); }, 0);
    }
    function total() {
      return w.custom ? Number(w.agreed) || 0 : standardTotal();
    }
    function stayQuery() {
      return "/bookings/rooms?" + new URLSearchParams({ arrivalDate: w.checkIn, departureDate: w.checkOut }).toString();
    }

    function loadRooms() {
      w.loading = true;
      w.loadError = "";
      render();
      getJson(stayQuery()).then(function (result) {
        w.loading = false;
        w.rooms = result.rooms;
        w.taxName = result.taxName;
        w.selected = w.selected.filter(function (id) { return room(id) && room(id).available; });
        if (preselectedRoom && !w.selected.length) {
          var wanted = room(preselectedRoom);
          if (wanted && wanted.available) {
            w.selected = [preselectedRoom];
          }
          preselectedRoom = null;
        }
        render();
      }).catch(function (error) {
        w.loading = false;
        w.loadError = error.message;
        render();
      });
    }

    function money() {
      if (!moneyBox) {
        return;
      }
      var paying = Number(w.advance) || 0;
      var sum = total();
      moneyBox.replaceChildren(
        h("div", null, h("span", { text: "Total (" + plural(nights(), "night") + (w.taxName ? ", with " + w.taxName : "") + ")" }), h("strong", { text: inr(sum) })),
        h("div", null, h("span", { text: "Paying now" }), h("strong", { text: inr(paying) })),
        h("div", { class: sum - paying > 0 ? "is-due" : "is-clear" }, h("span", { text: w.type === "walkin" ? "Balance" : "Balance later" }), h("strong", { text: inr(Math.max(0, sum - paying)) })));
      saveButton.disabled = w.saving;
    }

    function problems(step) {
      var found = [];
      var n = nights();
      if (step === 1) {
        if (!validDate(w.checkIn)) {
          found.push("Choose a check-in date.");
        } else if (w.checkIn < today) {
          found.push("Check-in date cannot be in the past.");
        }
        if (!validDate(w.checkOut)) {
          found.push("Choose a check-out date.");
        } else if (n < 1) {
          found.push("Check-out must be at least one day after check-in.");
        } else if (n > 366) {
          found.push("A booking can be up to 366 nights.");
        }
      }
      if (step === 2) {
        if (!w.selected.length) {
          found.push("Choose at least one room to continue.");
        } else if (w.selected.length > w.adults) {
          found.push("Each room needs at least one adult. Add adults or choose fewer rooms.");
        } else if (capacity() < w.adults + w.kids) {
          found.push("The selected rooms fit only " + plural(capacity(), "person", "people") + ". Add another room.");
        }
      }
      if (step === 3 && !w.guestId) {
        if (w.guestMode === "search") {
          found.push("Select a guest from the list, or choose \u201c+ New guest\u201d.");
        } else {
          if (w.name.trim().length < 2) {
            found.push("Enter the guest's full name.");
          }
          var digits = w.phone.replace(/\D/g, "");
          if (digits.length < 10 || digits.length > 12) {
            found.push("Enter a mobile number with 10 to 12 digits.");
          }
        }
      }
      if (step === 4) {
        var badTotal = w.custom && !/^[1-9]\d{0,8}$/.test(w.agreed);
        if (badTotal) {
          found.push("Enter the agreed total in whole rupees.");
        }
        if (w.advance !== "" && !/^\d+(\.\d{1,2})?$/.test(w.advance)) {
          found.push("Enter the money received, like 500.");
        } else if (!badTotal && Number(w.advance) > total()) {
          found.push("Payment cannot be more than the total of " + inr(total()) + ".");
        }
        if (!w.policyId) {
          found.push("Add a cancellation policy before booking.");
        }
      }
      return found;
    }

    function go(step) {
      var loadStep = step === 2 && w.step === 1;
      if (step === 1) {
        w.custom = false;
      }
      w.errors = [];
      w.step = step;
      if (loadStep) {
        loadRooms();
      } else {
        render();
      }
    }
    function next() {
      w.errors = problems(w.step);
      if (w.errors.length || (w.step === 2 && w.loading)) {
        render();
        return;
      }
      go(w.step + 1);
    }

    function save() {
      var found = [1, 2, 3, 4].reduce(function (all, step) { return all.concat(problems(step)); }, []);
      if (found.length) {
        w.errors = found;
        render();
        return;
      }
      var data = new URLSearchParams({
        _csrf: setup.csrfToken, action: "create", departureDate: w.checkOut,
        adultCount: String(w.adults), childCount: String(w.kids), cancellationPolicyId: w.policyId
      });
      if (w.type !== "walkin") {
        data.append("arrivalDate", w.checkIn);
      }
      w.selected.forEach(function (id) { data.append("roomId", id); });
      if (w.custom) {
        data.append("agreedTotal", w.agreed);
      }
      if (Number(w.advance) > 0) {
        data.append("advanceAmount", w.advance);
        data.append("advanceMethod", w.method);
      }
      if (w.guestId) {
        data.append("guestId", w.guestId);
      } else {
        data.append("guestName", w.name.trim());
        data.append("guestPhone", w.phone.trim());
        data.append("guestCity", w.city.trim());
      }
      w.saving = true;
      w.errors = [];
      saveButton.disabled = true;
      post(w.type === "walkin" ? "/bookings/walk-in" : "/bookings", data).then(function (errors) {
        if (errors) {
          w.saving = false;
          w.errors = errors;
          render();
        }
      }).catch(function () {
        w.saving = false;
        w.errors = ["No reply from the server. The booking may already be saved. Check Bookings before trying again."];
        render();
      });
    }

    /* ----- steps ----- */
    function field(label, input, hint) {
      return h("label", { class: "wz-field" }, h("span", { text: label }), input, hint ? h("small", { text: hint }) : null);
    }
    function input(type, key, attrs, after) {
      return h("input", Object.assign({
        type: type, value: w[key], "data-key": key,
        oninput: function (event) {
          w[key] = event.target.value;
          w.dirty = true;
          if (after) {
            after();
          }
        }
      }, attrs || {}));
    }
    function chip(label, active, onclick) {
      return button(label, "wz-chip" + (active ? " active" : ""), onclick, { "aria-pressed": String(active) });
    }
    function counter(label, key, minimum) {
      function change(step) {
        if (w[key] + step < minimum || (step > 0 && w.adults + w.kids >= MAX_PEOPLE)) {
          return;
        }
        w[key] += step;
        w.dirty = true;
        render();
      }
      return h("div", { class: "wz-field", role: "group", "aria-label": label }, h("span", { text: label }),
        h("div", { class: "wz-counter" },
          button("\u2212", "", function () { change(-1); }, { "aria-label": "Fewer " + key }),
          h("output", { "aria-live": "polite", text: String(w[key]) }),
          button("+", "", function () { change(1); }, { "aria-label": "More " + key })));
    }
    function setType(value) {
      var stay = Math.max(1, nights());
      w.type = value;
      w.dirty = true;
      if (value === "walkin") {
        w.checkIn = today;
        w.checkOut = addDays(today, stay);
      }
      w.errors = [];
      render();
    }

    function stepDates() {
      function typeButton(value, title, help) {
        return button([h("strong", { text: title }), h("small", { text: help })], "wz-seg" + (w.type === value ? " active" : ""), function () { setType(value); }, { "aria-pressed": String(w.type === value) });
      }
      var n = nights();
      return [
        h("div", { class: "wz-grid", role: "group", "aria-label": "Booking type" },
          typeButton("advance", "Advance booking", "Guest will arrive later"),
          typeButton("walkin", "Walk-in guest", "Guest is here now. Check in straight away.")),
        h("div", { class: "wz-grid" },
          field("Check-in date", h("input", {
            type: "date", value: w.checkIn, min: today, disabled: w.type === "walkin", "data-key": "checkIn",
            onchange: function (event) {
              var stay = Math.max(1, nights());
              w.checkIn = event.target.value;
              w.dirty = true;
              if (validDate(w.checkIn) && (!validDate(w.checkOut) || w.checkOut <= w.checkIn)) {
                w.checkOut = addDays(w.checkIn, stay);
              }
              render();
            }
          }), w.type === "walkin" ? "Walk-in guests check in today." : ""),
          field("Check-out date", h("input", {
            type: "date", value: w.checkOut, min: addDays(validDate(w.checkIn) ? w.checkIn : today, 1), "data-key": "checkOut",
            onchange: function (event) {
              w.checkOut = event.target.value;
              w.dirty = true;
              render();
            }
          }))),
        h("div", { class: "wz-chips" }, h("span", { text: "Stay:" }), [1, 2, 3, 4, 7].map(function (count) {
          return chip(plural(count, "night"), n === count, function () {
            w.checkOut = addDays(validDate(w.checkIn) ? w.checkIn : today, count);
            w.dirty = true;
            render();
          });
        })),
        h("div", { class: "wz-grid" }, counter("Adults", "adults", 1), counter("Kids", "kids", 0)),
        n > 0 && w.checkIn >= today ? h("p", { class: "wz-callout", text: plural(n, "night") + " \u00b7 " + showDate(w.checkIn) + " to " + showDate(w.checkOut) }) : null
      ];
    }

    function stepRooms() {
      if (w.loading) {
        return [h("p", { role: "status", text: "Loading rooms\u2026" })];
      }
      if (w.loadError) {
        return [h("p", { class: "form-alert", role: "alert", text: w.loadError }), button("Try again", "button button-secondary", loadRooms)];
      }
      var free = w.rooms.filter(function (r) { return r.available; });
      var taken = w.rooms.filter(function (r) { return !r.available; });
      var short = w.selected.length && capacity() < w.adults + w.kids;
      return [
        h("p", { class: "wz-muted", text: showDate(w.checkIn) + " \u2192 " + showDate(w.checkOut) + " \u00b7 " + plural(nights(), "night") }),
        w.selected.length
          ? h("p", { class: "wz-callout" + (short ? " warn" : ""), text: "Selected: " + w.selected.map(function (id) { return "Room " + room(id).roomNumber; }).join(", ") + " \u00b7 fits " + plural(capacity(), "person", "people") + (short ? ". Tap another room to add it." : "") })
          : h("p", { class: "wz-muted", text: "Tap one or more rooms." }),
        free.length
          ? h("div", { class: "wz-rooms" }, free.map(function (r) {
            var on = w.selected.indexOf(r.id) !== -1;
            return button([
              h("span", { class: "wz-room-top" }, h("strong", { text: r.roomNumber }), h("span", { class: "status-badge " + (on ? "status-reserved" : "status-available"), text: on ? "Selected" : "Available" })),
              h("span", { text: r.roomType || "Room" }),
              h("small", { text: "Up to " + plural(r.capacity, "guest") }),
              h("span", { class: "wz-price", text: (standardRate(r) ? inr(r.lowestNightlyRate) : inr(r.lowestNightlyRate) + "\u2013" + inr(r.highestNightlyRate)) + " / night \u00b7 " + inr(r.stayTotal) + " total" })
            ], "wz-room" + (on ? " selected" : ""), function () {
              if (on) {
                w.selected = w.selected.filter(function (id) { return id !== r.id; });
                w.custom = false;
              } else if (w.selected.length < MAX_ROOMS) {
                w.selected.push(r.id);
                w.custom = false;
              }
              w.dirty = true;
              w.errors = [];
              render();
            }, { "aria-pressed": String(on) });
          }))
          : h("p", { class: "wz-callout warn", text: "No rooms free for these dates. Go back and change the dates." }),
        taken.length ? h("details", { class: "wz-taken" }, h("summary", { text: plural(taken.length, "room") + " not available for these dates" }),
          h("p", { text: taken.map(function (r) { return "Room " + r.roomNumber; }).join(", ") })) : null
      ];
    }

    function stepGuest() {
      var picked = guest();
      if (picked) {
        return [h("div", { class: "wz-guest selected" },
          h("div", null, h("strong", { text: picked.name }), h("small", { text: [picked.phone, picked.city].filter(Boolean).join(" \u00b7 ") })),
          button("Change guest", "button button-secondary", function () { w.guestId = ""; render(); }))];
      }
      function tab(mode, label) {
        return chip(label, w.guestMode === mode, function () { w.guestMode = mode; w.errors = []; render(); });
      }
      var parts = [h("div", { class: "wz-chips" }, tab("search", "Existing guest"), tab("new", "+ New guest"))];
      if (w.guestMode === "new") {
        parts.push(h("div", { class: "wz-grid" },
          field("Full name", input("text", "name", { maxlength: "120", autocomplete: "off" })),
          field("Mobile number", input("tel", "phone", { maxlength: "16", inputmode: "numeric", autocomplete: "off" }))),
        field("City (optional)", input("text", "city", { maxlength: "40" })));
        return parts;
      }
      var results = h("div", { class: "wz-results" });
      function list() {
        var query = w.search.trim().toLowerCase();
        var digits = query.replace(/\D/g, "");
        var found = setup.guests.filter(function (g) {
          return !query || g.name.toLowerCase().indexOf(query) !== -1 || (digits.length >= 3 && g.phone.replace(/\D/g, "").indexOf(digits) !== -1);
        }).slice(0, 6);
        results.replaceChildren.apply(results, found.length ? found.map(function (g) {
          return button([h("strong", { text: g.name }), h("small", { text: [g.phone, g.city].filter(Boolean).join(" \u00b7 ") })], "wz-guest", function () {
            w.guestId = g.id;
            w.dirty = true;
            w.errors = [];
            render();
          });
        }) : [h("p", { class: "wz-muted", text: "No guest found. Choose \u201c+ New guest\u201d." })]);
      }
      list();
      parts.push(field("Search by name or mobile", input("search", "search", { autocomplete: "off" }, list)), results);
      return parts;
    }

    function stepConfirm() {
      var person = guest() || { name: w.name.trim(), phone: w.phone.trim() };
      function row(label, value) {
        return h("div", null, h("span", { text: label }), h("strong", { text: value }));
      }
      var advance = input("number", "advance", { min: "0", step: "1", inputmode: "numeric", placeholder: "0" }, money);
      function quick(label, value) {
        return button(label, "wz-chip", function () {
          w.advance = value();
          advance.value = w.advance;
          w.dirty = true;
          money();
        });
      }
      var standard = standardTotal();
      function choose(custom) {
        w.custom = custom;
        if (custom) {
          w.agreed = String(Math.round(standard));
        }
        w.dirty = true;
        w.errors = [];
        render();
      }
      var price = [priceChoice("wz-price", w.custom, inr(standard), setup.canEditPrice, choose)];
      if (w.custom) {
        price.push(field("Agreed total for the whole stay", h("input", {
          type: "number", min: "1", step: "1", inputmode: "numeric", value: w.agreed, "data-key": "agreed",
          oninput: function (event) {
            w.agreed = event.target.value;
            money();
          }
        }), "What the guest pays for all nights, tax included."));
      }
      moneyBox = h("div", { class: "money" });
      return [
        h("div", { class: "wz-summary" },
          row("Guest", person.name + " \u00b7 " + person.phone),
          row(w.selected.length > 1 ? "Rooms" : "Room", w.selected.map(function (id) { return room(id).roomNumber; }).join(", ")),
          row("Check-in", showDate(w.checkIn) + (w.type === "walkin" ? " (now)" : "")),
          row("Check-out", showDate(w.checkOut)),
          row("Guests", plural(w.adults, "adult") + (w.kids ? ", " + plural(w.kids, "kid") : ""))),
        h("div", { class: "wz-grid" },
          h("div", null, price),
          h("div", null,
            field(w.type === "walkin" ? "Payment received now" : "Advance payment", advance),
            h("div", { class: "wz-chips" },
              quick("None", function () { return ""; }),
              quick("1 night", function () { return String(Math.round(total() / nights())); }),
              quick("Full amount", function () { return String(total()); })))),
        h("fieldset", { class: "wz-field" }, h("legend", { text: "Payment method" }),
          h("div", { class: "wz-chips" }, METHODS.map(function (method) {
            return h("label", { class: "wz-chip wz-radio" }, h("input", {
              type: "radio", name: "wz-method", value: method[0], checked: w.method === method[0],
              onchange: function () { w.method = method[0]; }
            }), method[1]);
          }))),
        field("Cancellation policy", h("select", { onchange: function (event) { w.policyId = event.target.value; } },
          setup.policies.map(function (policy) {
            return h("option", { value: policy.id, selected: policy.id === w.policyId, text: policy.name });
          }))),
        moneyBox
      ];
    }

    function render() {
      var active = document.activeElement && dialog.body.contains(document.activeElement)
        ? document.activeElement.getAttribute("data-key") : null;
      var scroll = dialog.body.scrollTop;
      moneyBox = null;
      saveButton = null;
      dialog.heading.textContent = w.type === "walkin" ? "Walk-in Guest" : "Book a Room";
      var steps = h("ol", { class: "wz-steps" }, STEPS.map(function (label, index) {
        var number = index + 1;
        var text = [h("b", { text: number + "." }), " " + label];
        if (number < w.step) {
          return h("li", { class: "done" }, button(text, "", function () { go(number); }));
        }
        return h("li", { class: number === w.step ? "current" : "", "aria-current": number === w.step ? "step" : null }, h("span", null, text));
      }));
      var content = [stepDates, stepRooms, stepGuest, stepConfirm][w.step - 1]();
      var alerts = w.errors.map(function (message) { return h("p", { class: "form-alert", role: "alert", text: message }); });
      dialog.body.replaceChildren.apply(dialog.body, [steps].concat(alerts, content.filter(Boolean)));

      var back = w.step > 1
        ? button("Back", "button button-secondary wz-back", function () { go(w.step - 1); })
        : button("Cancel", "button button-secondary wz-back", dismiss);
      var forward;
      if (w.step < 4) {
        forward = button("Next: " + ["Choose rooms", "Guest details", "Review & pay"][w.step - 1], "button button-primary", next, { disabled: w.step === 2 && w.loading });
      } else {
        forward = saveButton = button(w.type === "walkin" ? "Book & check in" : "Confirm booking", "button button-primary", save);
      }
      dialog.foot.replaceChildren(back, forward);
      money();

      dialog.body.scrollTop = w.errors.length ? 0 : scroll;
      var again = active && dialog.body.querySelector('[data-key="' + active + '"]');
      if (again) {
        again.focus({ preventScroll: true });
      }
    }

    render();
  }

  /* ---------- adjust price on a saved booking ---------- */
  function adjustPrice(id) {
    var url = "/bookings/" + encodeURIComponent(id) + "/price";
    getJson(url).then(function (current) {
      var dialog = openDialog("Adjust price", function () { dialog.close(); });
      var preview = h("div", { class: "money" });
      var alert = h("p", { class: "form-alert", role: "alert", hidden: true });
      var timer = null;
      var run = 0;
      var custom = current.agreed;
      var save = button("Save price", "button button-primary", submit, { disabled: true });
      var price = h("input", { type: "number", min: "1", step: "1", inputmode: "numeric", value: String(Math.round(Number(current.currentTotal))), oninput: change });
      var priceField = h("label", { class: "wz-field" }, h("span", { text: "Agreed total for the whole stay" }), price,
        h("small", { text: "This room, " + plural(current.nights, "night") + ". Tax is included." }));
      var choices = priceChoice("adjust-price", custom, inr(current.standardTotal), true, function (value) {
        custom = value;
        change();
      });

      function show(quote) {
        var overpaid = Number(quote.overpaid) > 0;
        preview.replaceChildren(
          h("div", null, h("span", { text: "Total was" }), h("strong", { text: inr(quote.currentTotal) })),
          h("div", null, h("span", { text: "New total" + (quote.taxName ? " (with " + quote.taxName + ")" : "") }), h("strong", { text: inr(quote.newTotal) })),
          h("div", null, h("span", { text: "Paid" }), h("strong", { text: inr(quote.paid) })),
          h("div", { class: overpaid ? "is-refund" : Number(quote.balance) > 0 ? "is-due" : "is-clear" }, h("span", { text: overpaid ? "Refund due" : "New balance" }), h("strong", { text: inr(overpaid ? quote.overpaid : quote.balance) })));
      }
      function fail(message) {
        alert.textContent = message;
        alert.hidden = false;
      }
      function selected() {
        return custom ? price.value : "standard";
      }
      function change() {
        var value = selected();
        var mine = ++run;
        clearTimeout(timer);
        save.disabled = true;
        alert.hidden = true;
        priceField.hidden = !custom;
        if (value !== "standard" && !/^[1-9]\d{0,8}$/.test(value)) {
          return;
        }
        timer = setTimeout(function () {
          getJson(url + "?agreedTotal=" + value).then(function (quote) {
            if (mine === run) {
              show(quote);
              // Nothing to save when a standard booking stays standard.
              save.disabled = !custom && !current.agreed;
            }
          }).catch(function (error) { fail(error.message); });
        }, 300);
      }
      function submit() {
        var token = document.querySelector('input[name="_csrf"]');
        save.disabled = true;
        post(url, new URLSearchParams({ _csrf: token ? token.value : "", agreedTotal: selected() })).then(function (errors) {
          if (errors) {
            fail(errors[0]);
            save.disabled = false;
          }
        }).catch(function () {
          fail("No reply from the server. Reload the page to check if the price was saved.");
        });
      }

      priceField.hidden = !custom;
      show(current);
      dialog.body.replaceChildren(alert, choices, priceField, preview);
      dialog.foot.replaceChildren(button("Cancel", "button button-secondary wz-back", dialog.close), save);
    }).catch(function (error) {
      var dialog = openDialog("Adjust price", function () { dialog.close(); });
      dialog.body.replaceChildren(h("p", { class: "form-alert", role: "alert", text: error.message }));
    });
  }

  /* ---------- entry points ---------- */
  document.addEventListener("click", function (event) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    var adjust = event.target.closest("[data-adjust-price]");
    if (adjust) {
      event.preventDefault();
      adjustPrice(adjust.getAttribute("data-adjust-price"));
      return;
    }
    var link = event.target.closest('a[href="/bookings/new"], a[href="/bookings/walk-in"]');
    if (link && !link.closest("dialog")) {
      event.preventDefault();
      openWizard(
        link.getAttribute("href") === "/bookings/walk-in" ? "walkin" : "advance",
        link.href,
        link.getAttribute("data-preselect-room") || "",
        link.getAttribute("data-preselect-guest") || ""
      );
    }
  });
})();
