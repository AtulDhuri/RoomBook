/*
 * Asks, in the app's own dialog, before typed details are lost by following a
 * link or sending another form. Closing the tab, reloading and the browser's
 * Back button cannot show an app dialog.
 */
(function () {
  "use strict";

  var dialog;
  var proceed = null;
  var leaving = false;

  // Only forms that save something; search and filter forms use GET.
  function saves(form) {
    return !!form && (form.getAttribute("method") || "").toLowerCase() === "post";
  }

  function unsaved(except) {
    return Array.prototype.some.call(document.forms, function (form) {
      return form !== except && form.hasAttribute("data-changed");
    });
  }

  function mark(event) {
    var form = event.target.form;
    if (saves(form)) {
      form.setAttribute("data-changed", "");
    }
  }

  function element(tag, className, text) {
    var node = document.createElement(tag);
    node.className = className;
    if (text) {
      node.textContent = text;
    }
    return node;
  }

  function build() {
    dialog = element("dialog", "leave-dialog");
    dialog.setAttribute("aria-labelledby", "leave-title");
    var title = element("h2", "leave-title", "Leave without saving?");
    title.id = "leave-title";
    var actions = element("div", "form-actions");
    var stay = element("button", "button button-primary", "Stay on this page");
    var leave = element("button", "button button-secondary", "Leave page");
    stay.type = "button";
    leave.type = "button";
    stay.autofocus = true;
    stay.addEventListener("click", function () {
      dialog.close();
    });
    leave.addEventListener("click", function () {
      var next = proceed;
      dialog.close();
      leaving = true;
      next();
      leaving = false;
    });
    actions.append(stay, leave);
    dialog.append(title, element("p", "leave-text", "The details you entered will be lost."), actions);
    // Escape closes only this dialog, not the screen behind it.
    dialog.addEventListener("keydown", function (event) {
      event.stopPropagation();
    });
    document.body.appendChild(dialog);
  }

  function ask(event, next) {
    event.preventDefault();
    event.stopPropagation();
    if (!dialog) {
      build();
    }
    proceed = next;
    dialog.showModal();
  }

  document.addEventListener("input", mark, true);
  document.addEventListener("change", mark, true);

  document.addEventListener(
    "click",
    function (event) {
      var link = event.target.closest("a[href]");
      // New tabs, downloads and jumps within the page keep what was typed.
      if (
        !link ||
        leaving ||
        !window.HTMLDialogElement ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        link.target === "_blank" ||
        link.hasAttribute("download") ||
        link.getAttribute("href").charAt(0) === "#" ||
        !unsaved(null)
      ) {
        return;
      }
      ask(event, function () {
        window.location.assign(link.href);
      });
    },
    true,
  );

  // Sending a different form, such as Sign out, also leaves the typed details.
  document.addEventListener(
    "submit",
    function (event) {
      var form = event.target;
      var button = event.submitter;
      if (leaving || !window.HTMLDialogElement || !unsaved(form)) {
        return;
      }
      ask(event, function () {
        form.requestSubmit(button);
      });
    },
    true,
  );
})();
