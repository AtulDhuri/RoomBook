(function () {
  "use strict";
  var namespace = window.StayDeskBookingWizard;
  if (!namespace) {
    return;
  }
  var h = namespace.h;
  var button = namespace.button;

  function field(label, control, hint) {
    return h(
      "label",
      { class: "wz-field" },
      h("span", { text: label }),
      control,
      hint ? h("small", { text: hint }) : null,
    );
  }

  function input(state, actions, type, key, attrs, after, dirty) {
    return h(
      "input",
      Object.assign(
        {
          type: type,
          value: state[key],
          "data-key": key,
          oninput: function (event) {
            actions.changeValue(key, event.target.value, dirty !== false);
            if (after) {
              after();
            }
          },
        },
        attrs || {},
      ),
    );
  }

  function chip(label, active, onclick) {
    return button(label, "wz-chip" + (active ? " active" : ""), onclick, {
      "aria-pressed": String(active),
    });
  }

  function counter(state, actions, label, key, minimum) {
    return h(
      "div",
      { class: "wz-field", role: "group", "aria-label": label },
      h("span", { text: label }),
      h(
        "div",
        { class: "wz-counter" },
        button(
          "\u2212",
          "",
          function () {
            actions.changeCount(key, -1, minimum);
          },
          { "aria-label": "Fewer " + key },
        ),
        h("output", { "aria-live": "polite", text: String(state[key]) }),
        button(
          "+",
          "",
          function () {
            actions.changeCount(key, 1, minimum);
          },
          { "aria-label": "More " + key },
        ),
      ),
    );
  }

  namespace.creationControls = {
    field: field,
    input: input,
    chip: chip,
    counter: counter,
  };
  namespace.creationSteps = namespace.creationSteps || {};
})();
