(function () {
  "use strict";
  var namespace = window.StayDeskBookingWizard;
  if (!namespace || !namespace.creationControls || !namespace.creationSteps) {
    return;
  }
  var h = namespace.h;
  var button = namespace.button;
  var controls = namespace.creationControls;

  function renderDates(state, setup, query, actions) {
    function typeButton(value, title, help) {
      return button(
        [h("strong", { text: title }), h("small", { text: help })],
        "wz-seg" + (state.type === value ? " active" : ""),
        function () {
          actions.setType(value);
        },
        { "aria-pressed": String(state.type === value) },
      );
    }
    var nights = query.nights();
    return [
      h(
        "div",
        { class: "wz-grid", role: "group", "aria-label": "Booking type" },
        typeButton("advance", "Advance booking", "Guest will arrive later"),
        typeButton("walkin", "Walk-in guest", "Guest is here now. Check in straight away."),
      ),
      h(
        "div",
        { class: "wz-grid" },
        controls.field(
          "Check-in date",
          h("input", {
            type: "date",
            value: state.checkIn,
            min: setup.businessDate,
            disabled: state.type === "walkin",
            "data-key": "checkIn",
            onchange: function (event) {
              actions.changeCheckIn(event.target.value);
            },
          }),
          state.type === "walkin" ? "Walk-in guests check in today." : "",
        ),
        controls.field(
          "Check-out date",
          h("input", {
            type: "date",
            value: state.checkOut,
            min: namespace.addDays(
              namespace.validDate(state.checkIn) ? state.checkIn : setup.businessDate,
              1,
            ),
            "data-key": "checkOut",
            onchange: function (event) {
              actions.changeCheckOut(event.target.value);
            },
          }),
        ),
      ),
      h(
        "div",
        { class: "wz-chips" },
        h("span", { text: "Stay:" }),
        [1, 2, 3, 4, 7].map(function (count) {
          return controls.chip(namespace.plural(count, "night"), nights === count, function () {
            actions.setNights(count);
          });
        }),
      ),
      h(
        "div",
        { class: "wz-grid" },
        controls.counter(state, actions, "Adults", "adults", 1),
        controls.counter(state, actions, "Kids", "kids", 0),
      ),
      nights > 0 && state.checkIn >= setup.businessDate
        ? h("p", {
            class: "wz-callout",
            text:
              namespace.plural(nights, "night") +
              " \u00b7 " +
              namespace.showDate(state.checkIn) +
              " to " +
              namespace.showDate(state.checkOut),
          })
        : null,
    ];
  }

  namespace.creationSteps.renderDates = renderDates;
})();
