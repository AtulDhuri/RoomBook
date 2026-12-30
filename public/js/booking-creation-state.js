(function () {
  "use strict";
  var namespace = window.StayDeskBookingWizard;
  if (!namespace) {
    return;
  }
  var DAY = 86400000;

  function create(setup, type, preselectedGuest) {
    var selectedGuest = setup.guests.filter(function (guest) {
      return guest.id === preselectedGuest;
    })[0];
    var chosenPolicy =
      setup.policies.filter(function (policy) {
        return policy.isDefault;
      })[0] || setup.policies[0];
    return {
      step: 1,
      type: type,
      checkIn: setup.businessDate,
      checkOut: namespace.addDays(setup.businessDate, 1),
      adults: 1,
      kids: 0,
      selected: [],
      custom: false,
      agreed: "",
      rooms: [],
      loading: false,
      loadError: "",
      taxName: "",
      guestId: selectedGuest ? selectedGuest.id : "",
      guestMode: "search",
      search: "",
      name: "",
      phone: "",
      city: "",
      advance: "",
      method: "cash",
      policyId: chosenPolicy ? chosenPolicy.id : "",
      errors: [],
      dirty: false,
      saving: false,
    };
  }

  function nights(state) {
    if (!namespace.validDate(state.checkIn) || !namespace.validDate(state.checkOut)) {
      return 0;
    }
    return Math.round((namespace.toTime(state.checkOut) - namespace.toTime(state.checkIn)) / DAY);
  }

  function guest(state, setup) {
    return setup.guests.filter(function (item) {
      return item.id === state.guestId;
    })[0];
  }

  function room(state, id) {
    return state.rooms.filter(function (item) {
      return item.id === id;
    })[0];
  }

  function capacity(state) {
    return state.selected.reduce(function (sum, id) {
      var selectedRoom = room(state, id);
      return sum + (selectedRoom ? selectedRoom.capacity : 0);
    }, 0);
  }

  function standardRate(selectedRoom) {
    return selectedRoom.lowestNightlyRate === selectedRoom.highestNightlyRate
      ? String(Number(selectedRoom.lowestNightlyRate))
      : "";
  }

  function standardTotal(state) {
    return state.selected.reduce(function (sum, id) {
      return sum + Number(room(state, id).stayTotal);
    }, 0);
  }

  function total(state) {
    return state.custom ? Number(state.agreed) || 0 : standardTotal(state);
  }

  namespace.creationState = {
    create: create,
    nights: nights,
    guest: guest,
    room: room,
    capacity: capacity,
    standardRate: standardRate,
    standardTotal: standardTotal,
    total: total,
  };
})();
