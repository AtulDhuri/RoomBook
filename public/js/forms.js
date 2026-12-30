/*
 * Keeps people on the form when something is wrong: the message appears under
 * the field and nothing they typed is lost. Without JavaScript the forms still
 * submit normally.
 */
(function () {
  "use strict";

  // Used when the server's wording is a technical rule.
  var SIMPLE = {
    guestName: "Enter the guest's name.",
    guestPhone: "Enter a mobile number with 10 to 12 digits.",
    guestId: "Choose the guest.",
    fullName: "Enter the full name.",
    phone: "Enter a phone number with 10 to 12 digits.",
    hotelPhone: "Use 10 to 12 digits per number. Separate numbers with a comma.",
    email: "Enter a correct email, like name@example.com.",
    address: "The address is too long.",
    identityReference: "Check the ID number.",
    roomId: "Choose a room.",
    roomNumber: "Enter the room number.",
    roomType: "Check the room type.",
    capacity: "Enter how many people can stay, like 2.",
    baseNightlyRate: "Enter the price for one night, like 1500.",
    nightlyRate: "Enter the price for one night, like 1500.",
    arrivalDate: "Choose the arrival date.",
    departureDate: "Choose the leaving date.",
    startDate: "Choose the start date.",
    endDate: "Choose the end date.",
    serviceDate: "Choose a date during the stay.",
    adultCount: "Enter the number of adults, like 2.",
    childCount: "Enter the number of children. Use 0 if none.",
    occupants: "Enter the number of people.",
    cancellationPolicyId: "Choose a cancellation rule.",
    cutoffDays: "Enter a number of days, like 2.",
    lateChargeType: "Choose the late charge type.",
    lateChargeValue: "Enter the late charge amount.",
    amount: "Enter the money received, like 500.",
    method: "Choose how the money was paid.",
    externalReference: "The receipt number is too long.",
    loginIdentifier: "Enter your login ID.",
    password: "Use at least 8 characters and avoid common passwords.",
    currentPassword: "Enter your current password.",
    newPassword: "Use at least 8 characters and avoid common passwords.",
    confirmPassword: "Type the same new password again.",
    displayName: "Enter the name.",
    name: "Enter the name.",
    role: "Choose a role.",
    noteText: "Write the note.",
  };

  // Date filters answer with a rule code rather than a sentence.
  var RULES = {
    range_order: "The To date must be the same as or after the From date.",
    calendar_date: "Enter a real date, like 25-12-2026.",
  };

  function message(name, text) {
    if (RULES[text]) {
      return RULES[text];
    }
    // Sentences from the server are already readable.
    if (typeof text === "string" && /^[A-Z].*[.!?]$/.test(text)) {
      return text;
    }
    return SIMPLE[name] || "Please check this.";
  }

  function clearErrors(form) {
    form.querySelectorAll("[data-inline-error]").forEach(function (node) {
      node.remove();
    });
    form.querySelectorAll("[aria-invalid]").forEach(function (node) {
      node.removeAttribute("aria-invalid");
    });
    var summary = document.querySelector("[data-error-summary]");
    if (summary) {
      summary.remove();
    }
  }

  function note(text, general) {
    var node = document.createElement("p");
    node.className = general ? "form-alert" : "field-error";
    node.setAttribute("data-inline-error", "");
    node.setAttribute("role", "alert");
    node.textContent = text;
    return node;
  }

  function control(form, name) {
    var found = name ? form.elements.namedItem(name) : null;
    if (found && !found.tagName) {
      found = found[0];
    }
    return found && found.type !== "hidden" ? found : null;
  }

  // A link shown after a message: { href, text, newTab }.
  function addLink(node, link) {
    var anchor = document.createElement("a");
    anchor.href = link.href;
    anchor.textContent = link.text;
    if (link.newTab) {
      anchor.target = "_blank";
      anchor.rel = "noopener";
    }
    node.appendChild(document.createTextNode(" "));
    node.appendChild(anchor);
  }

  // A lost or failed reply does not show whether a booking was saved.
  function bookingCheck(action, data) {
    if (action !== "/bookings" && action !== "/bookings/walk-in") {
      return null;
    }
    var arrival = data.get("arrivalDate");
    var query = arrival ? "?arrivalDate=" + encodeURIComponent(arrival) : "?status=checked_in";
    return { href: "/bookings" + query, text: "Check bookings (new tab)", newTab: true };
  }

  // errors: [{ name, message, link }]. One without a field goes above the buttons.
  function showErrors(form, errors) {
    var first = null;
    var seen = [];
    errors.forEach(function (error) {
      var input = control(form, error.name);
      if (input) {
        if (seen.indexOf(input) !== -1) {
          return;
        }
        seen.push(input);
        input.setAttribute("aria-invalid", "true");
        // Room cards and password boxes show the message under the whole group.
        var group = input.closest("[data-room-grid], [data-password-wrap]");
        (group || input).insertAdjacentElement("afterend", note(message(error.name, error.message)));
        first = first || input;
        return;
      }
      if (error.name === "roomId" && form.querySelector("[data-room-grid]")) {
        form
          .querySelector("[data-room-grid]")
          .insertAdjacentElement("afterend", note(message(error.name, error.message)));
        return;
      }
      var actions = form.querySelector(".form-actions");
      var alert = note(error.message || "Please check the form.", true);
      var reference = /BK-\d{8}-[A-Z]{6}/.exec(alert.textContent);
      if (error.link) {
        addLink(alert, error.link);
      } else if (reference && alert.textContent.indexOf("already exists") !== -1) {
        addLink(alert, { href: "/bookings?reference=" + reference[0], text: "View booking", newTab: true });
      }
      if (actions) {
        actions.insertAdjacentElement("beforebegin", alert);
      } else {
        form.appendChild(alert);
      }
    });
    var target = first || form.querySelector("[data-inline-error]");
    if (target) {
      target.scrollIntoView({ block: "center" });
      if (first) {
        first.focus({ preventScroll: true });
      }
    }
  }

  // The browser's own checks, shown in the same place and words.
  function browserErrors(form) {
    return Array.prototype.filter
      .call(form.elements, function (input) {
        return input.willValidate && !input.validity.valid;
      })
      .map(function (input) {
        var text = SIMPLE[input.name];
        if (input.validity.valueMissing && input.autocomplete === "current-password") {
          text = "Enter your password.";
        } else if (input.validity.valueMissing) {
          text = text || (input.tagName === "SELECT" ? "Please choose one." : "Please fill this.");
        }
        return { name: input.name, message: text || "Please check this." };
      });
  }

  function failure(status, body) {
    if (status === 401 && body && body.code === "SESSION_EXPIRED") {
      // Reopening this page leads to sign-in and then back here.
      return [{ message: body.message, link: { href: window.location.href, text: "Sign in again" } }];
    }
    if (status === 401) {
      return [{ name: "password", message: "Wrong login or password. Try again." }];
    }
    if (status === 403) {
      return [{ message: "This page is old. Reload the page and try again." }];
    }
    if (status === 429) {
      return [{ message: "Too many tries. Wait a few minutes, then try again." }];
    }
    if (body && body.formErrors && body.formErrors.length) {
      return body.formErrors;
    }
    return [{ message: "Something went wrong. Check if it was saved before trying again." }];
  }

  var REFRESHED = "refreshedForm";

  // Remembers which form was sent, so the fresh page can say what happened.
  function refresh(action) {
    try {
      window.sessionStorage.setItem(REFRESHED, action);
    } catch (error) {
      // Storage is blocked: refresh without the message.
    }
    window.location.reload();
  }

  function explainRefresh() {
    var action = null;
    try {
      action = window.sessionStorage.getItem(REFRESHED);
      window.sessionStorage.removeItem(REFRESHED);
    } catch (error) {
      return;
    }
    Array.prototype.some.call(document.forms, function (form) {
      if (action === null || form.getAttribute("action") !== action) {
        return false;
      }
      showErrors(form, [{ message: "The page was refreshed. Please try again." }]);
      return true;
    });
  }
  explainRefresh();

  // A successful POST can answer with a review page instead of a redirect.
  function swapPage(html) {
    var next = new DOMParser().parseFromString(html, "text/html");
    var current = document.querySelector(".app");
    var replacement = next.querySelector(".app");
    if (!current || !replacement) {
      window.location.reload();
      return;
    }
    var date = current.querySelector("[data-today]");
    var newDate = replacement.querySelector("[data-today]");
    if (date && newDate) {
      newDate.textContent = date.textContent;
    }
    document.title = next.title;
    current.replaceWith(replacement);
    document.dispatchEvent(new CustomEvent("page:swapped"));
    window.scrollTo(0, 0);
  }

  document.addEventListener("submit", function (event) {
    var form = event.target;
    // getAttribute: a field named "action" would hide form.action.
    var action = form.getAttribute("action") || window.location.pathname;
    var method = (form.getAttribute("method") || "get").toUpperCase();
    if (event.defaultPrevented || action === "/logout" || !window.fetch) {
      return;
    }
    event.preventDefault();
    if (form.dataset.sending) {
      return;
    }
    clearErrors(form);

    var invalid = browserErrors(form);
    if (invalid.length) {
      showErrors(form, invalid);
      return;
    }

    var data = new FormData(form);
    var button = event.submitter;
    if (button && button.name) {
      data.append(button.name, button.value);
    }
    var options = { method: method, headers: { Accept: "application/json" }, credentials: "same-origin" };
    var url = action;
    if (method === "GET") {
      url = action + "?" + new URLSearchParams(data).toString();
    } else {
      options.body = new URLSearchParams(data);
    }

    form.dataset.sending = "true";
    if (button) {
      button.disabled = true;
    }
    var done = function () {
      delete form.dataset.sending;
      if (button) {
        button.disabled = false;
      }
    };

    fetch(url, options)
      .then(function (response) {
        // A redirect means the server accepted the form; show where it led.
        if (response.redirected || (response.ok && method === "GET")) {
          window.location.assign(response.url);
          return undefined;
        }
        if (response.ok) {
          return response.text().then(swapPage);
        }
        return response
          .json()
          .catch(function () {
            return null;
          })
          .then(function (body) {
            // The page is out of date: load a fresh one without asking.
            if (response.status === 403 && body && body.code === "PAGE_EXPIRED") {
              refresh(action);
              return;
            }
            done();
            var errors = failure(response.status, body);
            var check = response.status >= 500 ? bookingCheck(action, data) : null;
            if (check) {
              errors[0] = { message: errors[0].message, link: check };
            }
            showErrors(form, errors);
            form.dispatchEvent(new CustomEvent("form:failed", { detail: response.status }));
          });
      })
      .catch(function () {
        done();
        var check = method === "POST" ? bookingCheck(action, data) : null;
        showErrors(form, [
          check
            ? {
                message: "No reply from the server. The booking may already be saved. Check before trying again.",
                link: check,
              }
            : { message: "No connection. Check the network, then check if it was saved." },
        ]);
      });
  });

  // Our messages replace the browser's pop-up bubbles.
  document.addEventListener(
    "click",
    function (event) {
      var button = event.target.closest("button, input[type=submit]");
      if (button && button.form) {
        button.form.noValidate = true;
      }
    },
    true,
  );

  // Coming back with the Back button must not leave a button stuck.
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) {
      window.location.reload();
    }
  });
})();
