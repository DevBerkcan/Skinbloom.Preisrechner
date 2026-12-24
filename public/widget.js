/*
 * Gentle Calc Widget
 * Einbinden: <script src="https://<gentle-calc-domain>/widget.js" data-tenant="<slug>" async></script>
 * Funktioniert nur auf Domains, die der Betrieb in Gentle Calc freigegeben hat.
 */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var slug = script.getAttribute("data-tenant");
  if (!slug) return;
  var base = new URL(script.src).origin;
  var frame = document.createElement("iframe");
  frame.src = base + "/embed/" + encodeURIComponent(slug);
  frame.title = script.getAttribute("data-title") || "Preisrechner";
  frame.loading = "lazy";
  frame.style.width = "100%";
  frame.style.border = "0";
  frame.style.minHeight = "600px";
  frame.style.display = "block";
  frame.setAttribute("allow", "");
  script.parentNode.insertBefore(frame, script.nextSibling);
  window.addEventListener("message", function (event) {
    if (event.origin !== base || event.source !== frame.contentWindow) return;
    var data = event.data;
    if (data && data.type === "gentlecalc:height" && typeof data.height === "number") {
      frame.style.height = Math.min(Math.max(data.height, 300), 10000) + "px";
    }
  });
})();
