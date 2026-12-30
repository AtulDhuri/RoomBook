/*
 * Progressive enhancement bootstrap for booking workflows.
 * Without JavaScript the booking links still open the ordinary forms.
 */
(function () {
  "use strict";

  if (!window.fetch || !window.HTMLDialogElement) {
    return;
  }

  var namespace = window.StayDeskBookingWizard;
  if (!namespace) {
    return;
  }

  var opening = false;

  function openWizard(type, fallback, preselectedRoom, preselectedGuest) {
    if (opening || document.querySelector("dialog.wz")) {
      return;
    }
    opening = true;
    namespace
      .getJson("/bookings/wizard")
      .then(function (setup) {
        opening = false;
        namespace.creation.open(setup, type, preselectedRoom, preselectedGuest);
      })
      .catch(function () {
        opening = false;
        window.location.assign(fallback);
      });
  }

  document.addEventListener("click", function (event) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    var adjust = event.target.closest("[data-adjust-price]");
    if (adjust && namespace.priceAdjustment) {
      event.preventDefault();
      namespace.priceAdjustment.open(adjust.getAttribute("data-adjust-price"));
      return;
    }
    var link = event.target.closest('a[href="/bookings/new"], a[href="/bookings/walk-in"]');
    if (link && !link.closest("dialog") && namespace.creation) {
      event.preventDefault();
      openWizard(
        link.getAttribute("href") === "/bookings/walk-in" ? "walkin" : "advance",
        link.href,
        link.getAttribute("data-preselect-room") || "",
        link.getAttribute("data-preselect-guest") || "",
      );
    }
  });
})();
