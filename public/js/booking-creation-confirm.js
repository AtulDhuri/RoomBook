(function () {
  "use strict";
  var namespace = window.StayDeskBookingWizard;
  if (!namespace || !namespace.creationControls || !namespace.creationSteps) {
    return;
  }
  var h = namespace.h;
  var button = namespace.button;
  var controls = namespace.creationControls;
  var METHODS = [
    ["cash", "Cash"],
    ["upi", "UPI"],
    ["card_recorded", "Card"],
    ["bank_transfer", "Bank transfer"],
    ["other", "Other"],
  ];

  function renderConfirm(state, setup, query, actions) {
    var person = query.guest() || { name: state.name.trim(), phone: state.phone.trim() };
    function row(label, value) {
      return h("div", null, h("span", { text: label }), h("strong", { text: value }));
    }
    var moneyBox;
    var advance = controls.input(
      state,
      actions,
      "number",
      "advance",
      { min: "0", step: "1", inputmode: "numeric", placeholder: "0" },
      actions.refreshMoney,
    );
    function quick(label, value) {
      return button(label, "wz-chip", function () {
        actions.quickAdvance(value());
        advance.value = state.advance;
        actions.refreshMoney();
      });
    }
    var standard = query.standardTotal();
    var price = [
      namespace.priceChoice(
        "wz-price",
        state.custom,
        namespace.inr(standard),
        setup.canEditPrice,
        actions.choosePrice,
      ),
    ];
    if (state.custom) {
      price.push(
        controls.field(
          "Agreed total for the whole stay",
          controls.input(
            state,
            actions,
            "number",
            "agreed",
            { min: "1", step: "1", inputmode: "numeric" },
            actions.refreshMoney,
            false,
          ),
          "What the guest pays for all nights, tax included.",
        ),
      );
    }
    moneyBox = h("div", { class: "money" });
    actions.setMoneyRenderer(function () {
      var paying = Number(state.advance) || 0;
      var sum = query.total();
      moneyBox.replaceChildren(
        h(
          "div",
          null,
          h("span", {
            text:
              "Total (" +
              namespace.plural(query.nights(), "night") +
              (state.taxName ? ", with " + state.taxName : "") +
              ")",
          }),
          h("strong", { text: namespace.inr(sum) }),
        ),
        h(
          "div",
          null,
          h("span", { text: "Paying now" }),
          h("strong", { text: namespace.inr(paying) }),
        ),
        h(
          "div",
          { class: sum - paying > 0 ? "is-due" : "is-clear" },
          h("span", { text: state.type === "walkin" ? "Balance" : "Balance later" }),
          h("strong", { text: namespace.inr(Math.max(0, sum - paying)) }),
        ),
      );
    });
    return [
      h(
        "div",
        { class: "wz-summary" },
        row("Guest", person.name + " \u00b7 " + person.phone),
        row(
          state.selected.length > 1 ? "Rooms" : "Room",
          state.selected
            .map(function (id) {
              return query.room(id).roomNumber;
            })
            .join(", "),
        ),
        row("Check-in", namespace.showDate(state.checkIn) + (state.type === "walkin" ? " (now)" : "")),
        row("Check-out", namespace.showDate(state.checkOut)),
        row(
          "Guests",
          namespace.plural(state.adults, "adult") +
            (state.kids ? ", " + namespace.plural(state.kids, "kid") : ""),
        ),
      ),
      h(
        "div",
        { class: "wz-grid" },
        h("div", null, price),
        h(
          "div",
          null,
          controls.field(state.type === "walkin" ? "Payment received now" : "Advance payment", advance),
          h(
            "div",
            { class: "wz-chips" },
            quick("None", function () {
              return "";
            }),
            quick("1 night", function () {
              return String(Math.round(query.total() / query.nights()));
            }),
            quick("Full amount", function () {
              return String(query.total());
            }),
          ),
        ),
      ),
      h(
        "fieldset",
        { class: "wz-field" },
        h("legend", { text: "Payment method" }),
        h(
          "div",
          { class: "wz-chips" },
          METHODS.map(function (method) {
            return h(
              "label",
              { class: "wz-chip wz-radio" },
              h("input", {
                type: "radio",
                name: "wz-method",
                value: method[0],
                checked: state.method === method[0],
                onchange: function () {
                  actions.setMethod(method[0]);
                },
              }),
              method[1],
            );
          }),
        ),
      ),
      controls.field(
        "Cancellation policy",
        h(
          "select",
          {
            onchange: function (event) {
              actions.setPolicy(event.target.value);
            },
          },
          setup.policies.map(function (policy) {
            return h("option", {
              value: policy.id,
              selected: policy.id === state.policyId,
              text: policy.name,
            });
          }),
        ),
      ),
      moneyBox,
    ];
  }

  namespace.creationSteps.renderConfirm = renderConfirm;
})();
