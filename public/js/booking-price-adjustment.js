/* Saved-booking price adjustment workflow. */
(function () {
  "use strict";
  var namespace = window.StayDeskBookingWizard;
  if (!namespace) {
    return;
  }
  var h = namespace.h;
  var button = namespace.button;
  var inr = namespace.inr;
  var plural = namespace.plural;
  var getJson = namespace.getJson;
  var post = namespace.post;
  var openDialog = namespace.openDialog;
  var priceChoice = namespace.priceChoice;
  function adjustPrice(id) {
    var url = "/bookings/" + encodeURIComponent(id) + "/price";
    getJson(url)
      .then(function (current) {
        var dialog = openDialog("Adjust price", function () {
          dialog.close();
        });
        var preview = h("div", { class: "money" });
        var alert = h("p", { class: "form-alert", role: "alert", hidden: true });
        var timer = null;
        var run = 0;
        var custom = current.agreed;
        var save = button("Save price", "button button-primary", submit, { disabled: true });
        var price = h("input", {
          type: "number",
          min: "1",
          step: "1",
          inputmode: "numeric",
          value: String(Math.round(Number(current.currentTotal))),
          oninput: change,
        });
        var priceField = h(
          "label",
          { class: "wz-field" },
          h("span", { text: "Agreed total for the whole stay" }),
          price,
          h("small", { text: "This room, " + plural(current.nights, "night") + ". Tax is included." }),
        );
        var choices = priceChoice("adjust-price", custom, inr(current.standardTotal), true, function (value) {
          custom = value;
          change();
        });
        function show(quote) {
          var overpaid = Number(quote.overpaid) > 0;
          preview.replaceChildren(
            h("div", null, h("span", { text: "Total was" }), h("strong", { text: inr(quote.currentTotal) })),
            h(
              "div",
              null,
              h("span", { text: "New total" + (quote.taxName ? " (with " + quote.taxName + ")" : "") }),
              h("strong", { text: inr(quote.newTotal) }),
            ),
            h("div", null, h("span", { text: "Paid" }), h("strong", { text: inr(quote.paid) })),
            h(
              "div",
              { class: overpaid ? "is-refund" : Number(quote.balance) > 0 ? "is-due" : "is-clear" },
              h("span", { text: overpaid ? "Refund due" : "New balance" }),
              h("strong", { text: inr(overpaid ? quote.overpaid : quote.balance) }),
            ),
          );
        }
        function fail(message) {
          alert.textContent = message;
          alert.hidden = false;
        }
        function selected() {
          return custom ? price.value : "standard";
        }
        function change() {
          var value = selected();
          var mine = ++run;
          clearTimeout(timer);
          save.disabled = true;
          alert.hidden = true;
          priceField.hidden = !custom;
          if (value !== "standard" && !/^[1-9]\d{0,8}$/.test(value)) {
            return;
          }
          timer = setTimeout(function () {
            getJson(url + "?agreedTotal=" + value)
              .then(function (quote) {
                if (mine === run) {
                  show(quote);
                  // Nothing to save when a standard booking stays standard.
                  save.disabled = !custom && !current.agreed;
                }
              })
              .catch(function (error) {
                fail(error.message);
              });
          }, 300);
        }
        function submit() {
          var token = document.querySelector('input[name="_csrf"]');
          save.disabled = true;
          post(url, new URLSearchParams({ _csrf: token ? token.value : "", agreedTotal: selected() }))
            .then(function (errors) {
              if (errors) {
                fail(errors[0]);
                save.disabled = false;
              }
            })
            .catch(function () {
              fail("No reply from the server. Reload the page to check if the price was saved.");
            });
        }
        priceField.hidden = !custom;
        show(current);
        dialog.body.replaceChildren(alert, choices, priceField, preview);
        dialog.foot.replaceChildren(button("Cancel", "button button-secondary wz-back", dialog.close), save);
      })
      .catch(function (error) {
        var dialog = openDialog("Adjust price", function () {
          dialog.close();
        });
        dialog.body.replaceChildren(h("p", { class: "form-alert", role: "alert", text: error.message }));
      });
  }
  namespace.priceAdjustment = { open: adjustPrice };
})();
