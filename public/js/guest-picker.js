/* Picking a saved guest fills the name and mobile number into their own fields. */
(function () {
  "use strict";

  var SEPARATOR = " \u00b7 ";
  var name = document.getElementById("guestName");
  var phone = document.getElementById("guestPhone");
  if (!name || !phone || !name.list) {
    return;
  }
  // The number filled by the last pick; null when nothing was filled.
  var filled = null;

  name.addEventListener("input", function () {
    var picked = Array.prototype.some.call(name.list.options, function (option) {
      return option.value === name.value;
    });
    // A filled number belongs to that guest: drop it when the name changes.
    if (filled !== null && phone.value === filled) {
      phone.value = "";
    }
    filled = null;
    var at = name.value.indexOf(SEPARATOR);
    if (picked && at !== -1) {
      filled = name.value.slice(at + SEPARATOR.length);
      phone.value = filled;
      name.value = name.value.slice(0, at);
    }
  });
})();
