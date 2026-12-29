(function () {
  "use strict";

  document.documentElement.classList.add("js");

  // On narrow screens the navigation is a "Menu" button that starts closed.
  var narrow = window.matchMedia("(max-width: 56.25rem)");
  function resetNavigation() {
    var menu = document.querySelector("[data-navigation]");
    if (menu) {
      menu.open = !narrow.matches;
    }
  }
  resetNavigation();
  if (narrow.addEventListener) {
    narrow.addEventListener("change", resetNavigation);
  }
  document.addEventListener("page:swapped", resetNavigation);
  document.addEventListener("keydown", function (event) {
    var menu = document.querySelector("[data-navigation]");
    if (event.key === "Escape" && narrow.matches && menu && menu.open) {
      event.preventDefault();
      menu.open = false;
      menu.querySelector("summary").focus();
    }
  });

  // An eye button inside each password box shows or hides what was typed.
  function setVisible(input, button, visible) {
    input.type = visible ? "text" : "password";
    button.setAttribute("aria-pressed", String(visible));
    button.title = visible ? "Hide password" : "Show password";
  }
  function addPasswordToggles() {
    document.querySelectorAll('input[type="password"]').forEach(function (input) {
      if (input.parentNode.hasAttribute("data-password-wrap")) {
        return;
      }
      var wrap = document.createElement("div");
      wrap.className = "password-wrap";
      wrap.setAttribute("data-password-wrap", "");
      var button = document.createElement("button");
      button.type = "button";
      button.className = "password-toggle";
      button.setAttribute("aria-label", "Show password");
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
      wrap.appendChild(button);
      setVisible(input, button, false);
      button.addEventListener("click", function () {
        setVisible(input, button, input.type === "password");
      });
      // Hide again on submit, so the browser still treats it as a password.
      if (input.form) {
        input.form.addEventListener("submit", function () {
          setVisible(input, button, false);
        });
      }
    });
  }
  addPasswordToggles();
  document.addEventListener("page:swapped", addPasswordToggles);

  // Today's date in the property's time zone, shown under the page title.
  var today = document.querySelector("[data-today]");
  if (today) {
    today.textContent = new Date().toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }

  // Delegated, so it also works when the page content was swapped in.
  document.addEventListener("click", function (event) {
    if (event.target.closest("[data-print]")) {
      window.print();
    }
  });

  // Move focus to the server-rendered error summary after a failed
  // submission. The summary remains a role="alert" region without JavaScript.
  var errorSummary = document.querySelector("[data-error-summary]");
  if (errorSummary && typeof errorSummary.focus === "function") {
    errorSummary.focus();
  }
  // Confirmation pages are ordinary server-rendered forms and work without
  // JavaScript. As a keyboard enhancement, Escape submits the labeled cancel
  // action. The server still performs the same non-mutating cancel request.
  // The screen is looked up on each key press, because review screens are
  // swapped into the page after it has loaded.
  document.addEventListener("keydown", function (event) {
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }
    var cancel = document.querySelector("[data-confirmation-page] [data-confirmation-cancel]");
    if (cancel) {
      event.preventDefault();
      cancel.click();
    }
  });
})();