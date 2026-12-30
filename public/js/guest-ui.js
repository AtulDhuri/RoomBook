/* Opens Add/Edit guest forms in an accessible modal; links remain fallbacks. */
(function () {
  "use strict";
  if (!window.fetch || !window.HTMLDialogElement) return;

  document.addEventListener("click", function (event) {
    var link = event.target.closest("a[data-guest-modal]");
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    fetch(link.href, { credentials: "same-origin", headers: { Accept: "text/html" } })
      .then(function (response) {
        if (!response.ok) throw new Error();
        return response.text();
      })
      .then(function (html) {
        var page = new DOMParser().parseFromString(html, "text/html");
        var form = page.querySelector("main .guests-page form.form-region");
        var heading = page.querySelector("main .guests-page h1");
        if (!form || !heading) {
          window.location.assign(link.href);
          return;
        }
        var dialog = document.createElement("dialog");
        dialog.className = "guest-dialog";
        var head = document.createElement("div");
        head.className = "guest-dialog-head";
        var title = document.createElement("h2");
        title.textContent = heading.textContent;
        var close = document.createElement("button");
        close.type = "button";
        close.className = "wz-close";
        close.setAttribute("aria-label", "Close");
        close.textContent = "×";
        close.addEventListener("click", function () {
          dialog.close();
        });
        head.append(title, close);
        var body = document.createElement("div");
        body.className = "guest-dialog-body";
        body.appendChild(document.importNode(form, true));
        dialog.append(head, body);
        dialog.addEventListener("close", function () {
          dialog.remove();
          link.focus();
        });
        document.body.appendChild(dialog);
        dialog.showModal();
        var first = dialog.querySelector('input:not([type="hidden"]), textarea, select');
        if (first) first.focus();
      })
      .catch(function () {
        window.location.assign(link.href);
      });
  });
})();
