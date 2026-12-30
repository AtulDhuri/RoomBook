/*
 * Shared helpers for the booking creation and price adjustment workflows.
 * Text is always set as text, never as HTML.
 */
(function () {
  "use strict";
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
    return (
      "\u20b9" + amount.toLocaleString("en-IN", { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 })
    );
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
    return new Date(toTime(date)).toLocaleDateString("en-IN", {
      timeZone: "UTC",
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }
  function getJson(url) {
    return fetch(url, { headers: { Accept: "application/json" }, credentials: "same-origin" }).then(
      function (response) {
        if (response.status === 401) {
          throw new Error("Your session has ended. Reload the page and sign in again.");
        }
        return response.json().then(function (body) {
          if (!response.ok) {
            throw new Error(messages(body)[0]);
          }
          return body;
        });
      },
    );
  }
  function messages(body) {
    var list = (body && (body.formErrors || body.fieldErrors)) || [];
    var found = list
      .map(function (error) {
        return error.message;
      })
      .filter(Boolean);
    return found.length
      ? found
      : [(body && body.message) || "Something went wrong. Check if it was saved before trying again."];
  }
  // A redirect means the server saved it; show the page it points to.
  function post(url, data) {
    return fetch(url, {
      method: "POST",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      body: data,
    }).then(function (response) {
      if (response.redirected) {
        window.location.assign(response.url);
        return null;
      }
      return response
        .json()
        .catch(function () {
          return null;
        })
        .then(function (body) {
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
    var dialog = h(
      "dialog",
      { class: "wz", "aria-labelledby": "wz-title" },
      h(
        "div",
        { class: "wz-head" },
        heading,
        button(
          "\u00d7",
          "wz-close",
          function () {
            onDismiss();
          },
          { "aria-label": "Close" },
        ),
      ),
      body,
      foot,
    );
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
      },
    };
  }
  // Most guests pay the standard price; a bargained total is the other choice.
  function priceChoice(name, custom, standard, allowed, onchoose) {
    function option(value, label) {
      return h(
        "label",
        { class: "wz-chip wz-radio" },
        h("input", {
          type: "radio",
          name: name,
          checked: custom === value,
          disabled: value && !allowed,
          "data-key": name + "-" + value,
          onchange: function () {
            onchoose(value);
          },
        }),
        label,
      );
    }
    return h(
      "fieldset",
      { class: "wz-field" },
      h("legend", { text: "Price" }),
      h("div", { class: "wz-chips" }, option(false, "Standard price " + standard), option(true, "Agreed total")),
      allowed ? null : h("small", { text: "Only an administrator can give an agreed total." }),
    );
  }
  window.StayDeskBookingWizard = {
    h: h,
    button: button,
    inr: inr,
    plural: plural,
    toTime: toTime,
    validDate: validDate,
    addDays: addDays,
    showDate: showDate,
    getJson: getJson,
    post: post,
    openDialog: openDialog,
    priceChoice: priceChoice,
  };
})();
