(function () {
  "use strict";
  var namespace = window.StayDeskBookingWizard;
  if (!namespace || !namespace.creationControls || !namespace.creationSteps) {
    return;
  }
  var h = namespace.h;
  var button = namespace.button;

  function renderRooms(state, setup, query, actions) {
    if (state.loading) {
      return [h("p", { role: "status", text: "Loading rooms\u2026" })];
    }
    if (state.loadError) {
      return [
        h("p", { class: "form-alert", role: "alert", text: state.loadError }),
        button("Try again", "button button-secondary", actions.loadRooms),
      ];
    }
    var free = state.rooms.filter(function (room) {
      return room.available;
    });
    var taken = state.rooms.filter(function (room) {
      return !room.available;
    });
    var short = state.selected.length && query.capacity() < state.adults + state.kids;
    return [
      h("p", {
        class: "wz-muted",
        text:
          namespace.showDate(state.checkIn) +
          " \u2192 " +
          namespace.showDate(state.checkOut) +
          " \u00b7 " +
          namespace.plural(query.nights(), "night"),
      }),
      state.selected.length
        ? h("p", {
            class: "wz-callout" + (short ? " warn" : ""),
            text:
              "Selected: " +
              state.selected
                .map(function (id) {
                  return "Room " + query.room(id).roomNumber;
                })
                .join(", ") +
              " \u00b7 fits " +
              namespace.plural(query.capacity(), "person", "people") +
              (short ? ". Tap another room to add it." : ""),
          })
        : h("p", { class: "wz-muted", text: "Tap one or more rooms." }),
      free.length
        ? h(
            "div",
            { class: "wz-rooms" },
            free.map(function (room) {
              var selected = state.selected.indexOf(room.id) !== -1;
              var nightly = query.standardRate(room)
                ? namespace.inr(room.lowestNightlyRate)
                : namespace.inr(room.lowestNightlyRate) +
                  "\u2013" +
                  namespace.inr(room.highestNightlyRate);
              return button(
                [
                  h(
                    "span",
                    { class: "wz-room-top" },
                    h("strong", { text: room.roomNumber }),
                    h("span", {
                      class: "status-badge " + (selected ? "status-reserved" : "status-available"),
                      text: selected ? "Selected" : "Available",
                    }),
                  ),
                  h("span", { text: room.roomType || "Room" }),
                  h("small", { text: "Up to " + namespace.plural(room.capacity, "guest") }),
                  h("span", {
                    class: "wz-price",
                    text: nightly + " / night \u00b7 " + namespace.inr(room.stayTotal) + " total",
                  }),
                ],
                "wz-room" + (selected ? " selected" : ""),
                function () {
                  actions.chooseRoom(room.id, selected);
                },
                { "aria-pressed": String(selected) },
              );
            }),
          )
        : h("p", {
            class: "wz-callout warn",
            text: "No rooms free for these dates. Go back and change the dates.",
          }),
      taken.length
        ? h(
            "details",
            { class: "wz-taken" },
            h("summary", {
              text: namespace.plural(taken.length, "room") + " not available for these dates",
            }),
            h("p", {
              text: taken
                .map(function (room) {
                  return "Room " + room.roomNumber;
                })
                .join(", "),
            }),
          )
        : null,
    ];
  }

  namespace.creationSteps.renderRooms = renderRooms;
})();
