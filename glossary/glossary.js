/* Glossary: search/filter and A-Z jump. Plain JS, no dependencies. Without JS everything still shows and the letter links jump to the first entry. */
(function () {
  var input = document.getElementById("gl-search-input");
  if (!input) return;
  var clear = document.querySelector(".gl-clear");
  var count = document.getElementById("gl-count");
  var empty = document.getElementById("gl-empty");
  var terms = Array.prototype.slice.call(document.querySelectorAll(".gl-term"));
  var groups = Array.prototype.slice.call(document.querySelectorAll(".gl-group"));
  var sections = Array.prototype.slice.call(document.querySelectorAll(".gl-section"));
  var letters = Array.prototype.slice.call(document.querySelectorAll(".gl-az a"));
  var hay = terms.map(function (t) { return (t.getAttribute("data-alt") + " " + t.textContent).toLowerCase().replace(/\s+/g, " "); });
  var total = terms.length;

  function apply() {
    var q = input.value.toLowerCase().replace(/\s+/g, " ").trim();
    var words = q ? q.split(" ") : [];
    var shown = 0;
    terms.forEach(function (t, i) {
      var ok = words.every(function (w) { return hay[i].indexOf(w) !== -1; });
      t.hidden = !ok;
      if (ok) shown++;
    });
    var live = {};
    groups.forEach(function (g) {
      var any = g.querySelector(".gl-term:not([hidden])");
      g.hidden = !any;
      if (any) live[g.getAttribute("data-letter")] = true;
    });
    sections.forEach(function (s) { s.hidden = !s.querySelector(".gl-group:not([hidden])"); });
    letters.forEach(function (a) {
      if (live[a.getAttribute("data-letter")]) a.removeAttribute("aria-disabled");
      else a.setAttribute("aria-disabled", "true");
    });
    clear.hidden = !q;
    empty.hidden = shown !== 0;
    count.textContent = q ? shown + " of " + total + " terms" : total + " terms";
  }

  input.addEventListener("input", apply);
  clear.addEventListener("click", function () { input.value = ""; apply(); input.focus(); });
  input.addEventListener("keydown", function (e) { if (e.key === "Escape") { input.value = ""; apply(); } });

  letters.forEach(function (a) {
    a.addEventListener("click", function (e) {
      var g = document.querySelector('.gl-group[data-letter="' + a.getAttribute("data-letter") + '"]:not([hidden])');
      if (!g) { e.preventDefault(); return; }
      var h = g.querySelector(".gl-letter");
      e.preventDefault();
      h.scrollIntoView();
      if (history.replaceState) history.replaceState(null, "", "#" + h.id);
    });
  });
  apply();
})();
