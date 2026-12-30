(function () {
  "use strict";
  var namespace = window.StayDeskBookingWizard;
  if (
    !namespace ||
    !namespace.creationState ||
    !namespace.creationValidation ||
    !namespace.creationRequest ||
    !namespace.creationSteps
  ) {
    return;
  }
  var h = namespace.h;
  var button = namespace.button;
  var selectors = namespace.creationState;
  var validation = namespace.creationValidation;
  var request = namespace.creationRequest;
  var steps = namespace.creationSteps;
  var STEP_LABELS = ["Dates", "Room", "Guest", "Confirm"];
  var MAX_PEOPLE = 20;
  var MAX_ROOMS = 10;

  function wizard(setup, type, preselectedRoom, preselectedGuest) {
    var state = selectors.create(setup, type, preselectedGuest);
    var dialog = namespace.openDialog("", dismiss);
    var moneyRenderer = null;
    var saveButton = null;

    function query() {
      return {
        nights: function () {
          return selectors.nights(state);
        },
        guest: function () {
          return selectors.guest(state, setup);
        },
        room: function (id) {
          return selectors.room(state, id);
        },
        capacity: function () {
          return selectors.capacity(state);
        },
        standardRate: selectors.standardRate,
        standardTotal: function () {
          return selectors.standardTotal(state);
        },
        total: function () {
          return selectors.total(state);
        },
      };
    }

    function dismiss() {
      if (state.saving) {
        return;
      }
      if (!state.dirty) {
        dialog.close();
        return;
      }
      dialog.body.replaceChildren(
        h(
          "div",
          { class: "wz-confirm" },
          h("h3", { text: "Discard this booking?" }),
          h("p", { text: "The details you entered have not been saved." }),
        ),
      );
      dialog.foot.replaceChildren(
        button("Keep editing", "button button-secondary wz-back", render),
        button("Discard booking", "button button-primary", dialog.close),
      );
    }

    function refreshMoney() {
      if (moneyRenderer) {
        moneyRenderer();
      }
      if (saveButton) {
        saveButton.disabled = state.saving;
      }
    }

    function loadRooms() {
      request.startRooms(state);
      render();
      namespace
        .getJson(request.roomUrl(state))
        .then(function (result) {
          preselectedRoom = request.finishRooms(state, result, preselectedRoom);
          render();
        })
        .catch(function (error) {
          request.failRooms(state, error);
          render();
        });
    }

    function go(step) {
      var shouldLoad = step === 2 && state.step === 1;
      if (step === 1) {
        state.custom = false;
      }
      state.errors = [];
      state.step = step;
      if (shouldLoad) {
        loadRooms();
      } else {
        render();
      }
    }

    function next() {
      state.errors = validation.problems(state, setup, state.step);
      if (state.errors.length || (state.step === 2 && state.loading)) {
        render();
        return;
      }
      go(state.step + 1);
    }

    function save() {
      var found = validation.all(state, setup);
      if (found.length) {
        state.errors = found;
        render();
        return;
      }
      state.saving = true;
      state.errors = [];
      saveButton.disabled = true;
      namespace
        .post(request.saveUrl(state), request.serialize(state, setup))
        .then(function (errors) {
          if (errors) {
            state.saving = false;
            state.errors = errors;
            render();
          }
        })
        .catch(function () {
          state.saving = false;
          state.errors = [
            "No reply from the server. The booking may already be saved. Check Bookings before trying again.",
          ];
          render();
        });
    }

    var actions = {
      render: render,
      loadRooms: loadRooms,
      refreshMoney: refreshMoney,
      setMoneyRenderer: function (renderer) {
        moneyRenderer = renderer;
      },
      changeValue: function (key, value, dirty) {
        state[key] = value;
        if (dirty) {
          state.dirty = true;
        }
      },
      setType: function (value) {
        var stay = Math.max(1, selectors.nights(state));
        state.type = value;
        state.dirty = true;
        if (value === "walkin") {
          state.checkIn = setup.businessDate;
          state.checkOut = namespace.addDays(setup.businessDate, stay);
        }
        state.errors = [];
        render();
      },
      changeCheckIn: function (value) {
        var stay = Math.max(1, selectors.nights(state));
        state.checkIn = value;
        state.dirty = true;
        if (
          namespace.validDate(state.checkIn) &&
          (!namespace.validDate(state.checkOut) || state.checkOut <= state.checkIn)
        ) {
          state.checkOut = namespace.addDays(state.checkIn, stay);
        }
        render();
      },
      changeCheckOut: function (value) {
        state.checkOut = value;
        state.dirty = true;
        render();
      },
      setNights: function (count) {
        var checkIn = namespace.validDate(state.checkIn) ? state.checkIn : setup.businessDate;
        state.checkOut = namespace.addDays(checkIn, count);
        state.dirty = true;
        render();
      },
      changeCount: function (key, amount, minimum) {
        if (state[key] + amount < minimum || (amount > 0 && state.adults + state.kids >= MAX_PEOPLE)) {
          return;
        }
        state[key] += amount;
        state.dirty = true;
        render();
      },
      chooseRoom: function (id, selected) {
        if (selected) {
          state.selected = state.selected.filter(function (selectedId) {
            return selectedId !== id;
          });
          state.custom = false;
        } else if (state.selected.length < MAX_ROOMS) {
          state.selected.push(id);
          state.custom = false;
        }
        state.dirty = true;
        state.errors = [];
        render();
      },
      changeGuest: function () {
        state.guestId = "";
        render();
      },
      setGuestMode: function (mode) {
        state.guestMode = mode;
        state.errors = [];
        render();
      },
      chooseGuest: function (id) {
        state.guestId = id;
        state.dirty = true;
        state.errors = [];
        render();
      },
      quickAdvance: function (value) {
        state.advance = value;
        state.dirty = true;
      },
      choosePrice: function (custom) {
        state.custom = custom;
        if (custom) {
          state.agreed = String(Math.round(selectors.standardTotal(state)));
        }
        state.dirty = true;
        state.errors = [];
        render();
      },
      setMethod: function (method) {
        state.method = method;
      },
      setPolicy: function (policyId) {
        state.policyId = policyId;
      },
    };

    function render() {
      var active =
        document.activeElement && dialog.body.contains(document.activeElement)
          ? document.activeElement.getAttribute("data-key")
          : null;
      var scroll = dialog.body.scrollTop;
      moneyRenderer = null;
      saveButton = null;
      dialog.heading.textContent = state.type === "walkin" ? "Walk-in Guest" : "Book a Room";
      var stepList = h(
        "ol",
        { class: "wz-steps" },
        STEP_LABELS.map(function (label, index) {
          var number = index + 1;
          var text = [h("b", { text: number + "." }), " " + label];
          if (number < state.step) {
            return h(
              "li",
              { class: "done" },
              button(text, "", function () {
                go(number);
              }),
            );
          }
          return h(
            "li",
            {
              class: number === state.step ? "current" : "",
              "aria-current": number === state.step ? "step" : null,
            },
            h("span", null, text),
          );
        }),
      );
      var renderer = [steps.renderDates, steps.renderRooms, steps.renderGuest, steps.renderConfirm][state.step - 1];
      var content = renderer(state, setup, query(), actions);
      var alerts = state.errors.map(function (message) {
        return h("p", { class: "form-alert", role: "alert", text: message });
      });
      dialog.body.replaceChildren.apply(dialog.body, [stepList].concat(alerts, content.filter(Boolean)));
      var back =
        state.step > 1
          ? button("Back", "button button-secondary wz-back", function () {
              go(state.step - 1);
            })
          : button("Cancel", "button button-secondary wz-back", dismiss);
      var forward;
      if (state.step < 4) {
        forward = button(
          "Next: " + ["Choose rooms", "Guest details", "Review & pay"][state.step - 1],
          "button button-primary",
          next,
          { disabled: state.step === 2 && state.loading },
        );
      } else {
        saveButton = button(
          state.type === "walkin" ? "Book & check in" : "Confirm booking",
          "button button-primary",
          save,
        );
        forward = saveButton;
      }
      dialog.foot.replaceChildren(back, forward);
      refreshMoney();
      dialog.body.scrollTop = state.errors.length ? 0 : scroll;
      var again = active && dialog.body.querySelector('[data-key="' + active + '"]');
      if (again) {
        again.focus({ preventScroll: true });
      }
    }

    render();
  }

  namespace.creation = { open: wizard };
})();
