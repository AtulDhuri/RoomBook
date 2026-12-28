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
    guestPhone: "Enter the mobile number.",
    guestId: "Choose the guest.",
    fullName: "Enter the full name.",
    phone: "Enter a correct mobile number.",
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
    password: "Enter a password with at least 6 characters.",
    currentPassword: "Enter your current password.",
    newPassword: "Enter a password with at least 6 characters.",
    confirmPassword: "Type the same new password again.",
    displayName: "Enter the name.",
    name: "Enter the name.",
    role: "Choose a role.",
    noteText: "Write the note."
  };

  function message(name, text) {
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

  // errors: [{ name, message }]. An error without a field goes above the buttons.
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
        // Room cards show one message under the whole group.
        var group = input.closest("[data-room-grid]");
        (group || input).insertAdjacentElement("afterend", note(message(error.name, error.message)));
        first = first || input;
        return;
      }
      if (error.name === "roomId" && form.querySelector("[data-room-grid]")) {
        form.querySelector("[data-room-grid]").insertAdjacentElement("afterend", note(message(error.name, error.message)));
        return;
      }
      var actions = form.querySelector(".form-actions");
      var alert = note(error.message || "Please check the form.", true);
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
        if (response.ok && (response.redirected || method === "GET")) {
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
            done();
            showErrors(form, failure(response.status, body));
            form.dispatchEvent(new CustomEvent("form:failed", { detail: response.status }));
          });
      })
      .catch(function () {
        done();
        showErrors(form, [{ message: "No connection. Check the network, then check if it was saved." }]);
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
    true
  );

  // Coming back with the Back button must not leave a button stuck.
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) {
      window.location.reload();
    }
  });
})();
