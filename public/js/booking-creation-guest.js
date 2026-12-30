(function () {
  "use strict";
  var namespace = window.StayDeskBookingWizard;
  if (!namespace || !namespace.creationControls || !namespace.creationSteps) {
    return;
  }
  var h = namespace.h;
  var button = namespace.button;
  var controls = namespace.creationControls;

  function renderGuest(state, setup, query, actions) {
    var picked = query.guest();
    if (picked) {
      return [
        h(
          "div",
          { class: "wz-guest selected" },
          h(
            "div",
            null,
            h("strong", { text: picked.name }),
            h("small", { text: [picked.phone, picked.city].filter(Boolean).join(" \u00b7 ") }),
          ),
          button("Change guest", "button button-secondary", actions.changeGuest),
        ),
      ];
    }
    function tab(mode, label) {
      return controls.chip(label, state.guestMode === mode, function () {
        actions.setGuestMode(mode);
      });
    }
    var parts = [
      h("div", { class: "wz-chips" }, tab("search", "Existing guest"), tab("new", "+ New guest")),
    ];
    if (state.guestMode === "new") {
      parts.push(
        h(
          "div",
          { class: "wz-grid" },
          controls.field(
            "Full name",
            controls.input(state, actions, "text", "name", {
              maxlength: "120",
              autocomplete: "off",
            }),
          ),
          controls.field(
            "Mobile number",
            controls.input(state, actions, "tel", "phone", {
              maxlength: "16",
              inputmode: "numeric",
              autocomplete: "off",
            }),
          ),
        ),
        controls.field(
          "City (optional)",
          controls.input(state, actions, "text", "city", { maxlength: "40" }),
        ),
      );
      return parts;
    }
    var results = h("div", { class: "wz-results" });
    function list() {
      var search = state.search.trim().toLowerCase();
      var digits = search.replace(/\D/g, "");
      var found = setup.guests
        .filter(function (guest) {
          return (
            !search ||
            guest.name.toLowerCase().indexOf(search) !== -1 ||
            (digits.length >= 3 && guest.phone.replace(/\D/g, "").indexOf(digits) !== -1)
          );
        })
        .slice(0, 6);
      results.replaceChildren.apply(
        results,
        found.length
          ? found.map(function (guest) {
              return button(
                [
                  h("strong", { text: guest.name }),
                  h("small", {
                    text: [guest.phone, guest.city].filter(Boolean).join(" \u00b7 "),
                  }),
                ],
                "wz-guest",
                function () {
                  actions.chooseGuest(guest.id);
                },
              );
            })
          : [h("p", { class: "wz-muted", text: "No guest found. Choose \u201c+ New guest\u201d." })],
      );
    }
    list();
    parts.push(
      controls.field(
        "Search by name or mobile",
        controls.input(state, actions, "search", "search", { autocomplete: "off" }, list),
      ),
      results,
    );
    return parts;
  }

  namespace.creationSteps.renderGuest = renderGuest;
})();
