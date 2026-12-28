(function () {
  "use strict";

  document.documentElement.classList.add("js");

  // Progressive enhancement only: the navigation is an open <details>
  // element without JavaScript. At narrow widths this closes it so the
  // visible "Menu" summary controls the disclosure.
  var navigation = document.querySelector("[data-navigation]");
  if (navigation && typeof window.matchMedia === "function") {
    var wideViewport = window.matchMedia("(min-width: 48rem)");
    var syncNavigation = function () {
      navigation.open = wideViewport.matches;
    };

    syncNavigation();

    if (typeof wideViewport.addEventListener === "function") {
      wideViewport.addEventListener("change", syncNavigation);
    } else if (typeof wideViewport.addListener === "function") {
      wideViewport.addListener(syncNavigation);
    }
  }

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