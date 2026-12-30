(function () {
  "use strict";
  var namespace = window.StayDeskBookingWizard;
  if (!namespace || !namespace.creationState) {
    return;
  }
  var selectors = namespace.creationState;

  function roomUrl(state) {
    var query = new URLSearchParams({
      arrivalDate: state.checkIn,
      departureDate: state.checkOut,
    });
    return "/bookings/rooms?" + query.toString();
  }

  function startRooms(state) {
    state.loading = true;
    state.loadError = "";
  }

  function finishRooms(state, result, preselectedRoom) {
    state.loading = false;
    state.rooms = result.rooms;
    state.taxName = result.taxName;
    state.selected = state.selected.filter(function (id) {
      var selectedRoom = selectors.room(state, id);
      return selectedRoom && selectedRoom.available;
    });
    if (preselectedRoom && !state.selected.length) {
      var wanted = selectors.room(state, preselectedRoom);
      if (wanted && wanted.available) {
        state.selected = [preselectedRoom];
      }
      return "";
    }
    return preselectedRoom;
  }

  function failRooms(state, error) {
    state.loading = false;
    state.loadError = error.message;
  }

  function serialize(state, setup) {
    var data = new URLSearchParams({
      _csrf: setup.csrfToken,
      action: "create",
      departureDate: state.checkOut,
      adultCount: String(state.adults),
      childCount: String(state.kids),
      cancellationPolicyId: state.policyId,
    });
    if (state.type !== "walkin") {
      data.append("arrivalDate", state.checkIn);
    }
    state.selected.forEach(function (id) {
      data.append("roomId", id);
    });
    if (state.custom) {
      data.append("agreedTotal", state.agreed);
    }
    if (Number(state.advance) > 0) {
      data.append("advanceAmount", state.advance);
      data.append("advanceMethod", state.method);
    }
    if (state.guestId) {
      data.append("guestId", state.guestId);
    } else {
      data.append("guestName", state.name.trim());
      data.append("guestPhone", state.phone.trim());
      data.append("guestCity", state.city.trim());
    }
    return data;
  }

  function saveUrl(state) {
    return state.type === "walkin" ? "/bookings/walk-in" : "/bookings";
  }

  namespace.creationRequest = {
    roomUrl: roomUrl,
    startRooms: startRooms,
    finishRooms: finishRooms,
    failRooms: failRooms,
    serialize: serialize,
    saveUrl: saveUrl,
  };
})();
