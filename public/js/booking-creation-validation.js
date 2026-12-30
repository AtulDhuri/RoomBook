(function () {
  "use strict";
  var namespace = window.StayDeskBookingWizard;
  if (!namespace || !namespace.creationState) {
    return;
  }
  var selectors = namespace.creationState;

  function problems(state, setup, step) {
    var found = [];
    var nights = selectors.nights(state);
    if (step === 1) {
      if (!namespace.validDate(state.checkIn)) {
        found.push("Choose a check-in date.");
      } else if (state.checkIn < setup.businessDate) {
        found.push("Check-in date cannot be in the past.");
      }
      if (!namespace.validDate(state.checkOut)) {
        found.push("Choose a check-out date.");
      } else if (nights < 1) {
        found.push("Check-out must be at least one day after check-in.");
      } else if (nights > 366) {
        found.push("A booking can be up to 366 nights.");
      }
    }
    if (step === 2) {
      if (!state.selected.length) {
        found.push("Choose at least one room to continue.");
      } else if (state.selected.length > state.adults) {
        found.push("Each room needs at least one adult. Add adults or choose fewer rooms.");
      } else if (selectors.capacity(state) < state.adults + state.kids) {
        found.push(
          "The selected rooms fit only " +
            namespace.plural(selectors.capacity(state), "person", "people") +
            ". Add another room.",
        );
      }
    }
    if (step === 3 && !state.guestId) {
      if (state.guestMode === "search") {
        found.push("Select a guest from the list, or choose \u201c+ New guest\u201d.");
      } else {
        if (state.name.trim().length < 2) {
          found.push("Enter the guest's full name.");
        }
        var digits = state.phone.replace(/\D/g, "");
        if (digits.length < 10 || digits.length > 12) {
          found.push("Enter a mobile number with 10 to 12 digits.");
        }
      }
    }
    if (step === 4) {
      var badTotal = state.custom && !/^[1-9]\d{0,8}$/.test(state.agreed);
      if (badTotal) {
        found.push("Enter the agreed total in whole rupees.");
      }
      if (state.advance !== "" && !/^\d+(\.\d{1,2})?$/.test(state.advance)) {
        found.push("Enter the money received, like 500.");
      } else if (!badTotal && Number(state.advance) > selectors.total(state)) {
        found.push("Payment cannot be more than the total of " + namespace.inr(selectors.total(state)) + ".");
      }
      if (!state.policyId) {
        found.push("Add a cancellation policy before booking.");
      }
    }
    return found;
  }

  function all(state, setup) {
    return [1, 2, 3, 4].reduce(function (found, step) {
      return found.concat(problems(state, setup, step));
    }, []);
  }

  namespace.creationValidation = { problems: problems, all: all };
})();
