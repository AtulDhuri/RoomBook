(function () {
  "use strict";

  document.documentElement.classList.add("js");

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
  var confirmation = document.querySelector("[data-confirmation-page]");
  var confirmationCancel = confirmation
    ? confirmation.querySelector("[data-confirmation-cancel]")
    : null;

  if (confirmationCancel) {
    document.addEventListener("keydown", function (event) {
      if (
        event.key === "Escape" &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        event.preventDefault();
        confirmationCancel.click();
      }
    });
  }
})();