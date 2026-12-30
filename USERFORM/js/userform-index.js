(function () {
  const forms = window.USERFORM_REGISTRY || [];
  const grid = document.getElementById("forms-grid");

  if (!grid) {
    return;
  }

  if (!forms.length) {
    grid.innerHTML = "<p class=\"muted\">Nessun form registrato.</p>";
    return;
  }

  grid.innerHTML = forms
    .map((form) => {
      const size = `${form.clientWidth} x ${form.clientHeight}`;
      const implemented = new Set([
        "QRCODE",
        "SERVIZIO",
        "COUNTDOWN",
        "REPORT",
        "PAGINA04",
        "WEBCAM",
        "COLLEGAMENTI",
        "PAGINA07",
        "SCRIPT-PDF",
        "PAGINA09",
        "PAGINA10",
        "PAGINA11",
        "SCALETTA",
        "REGISTRO-COREOGRAFIE"
      ]);
      const badge = implemented.has(form.id) ? "MVP pronto" : "Placeholder";
      const route = form.route || `pages/${form.id}.html`;
      return `
        <article class="form-card">
          <span class="badge">${badge}</span>
          <h3>${form.displayName || form.id}</h3>
          <p class="meta">Caption VBA: ${form.caption}</p>
          <p class="meta">Client size: ${size}</p>
          <a class="btn" href="${route}">Apri pagina</a>
        </article>
      `;
    })
    .join("");
})();
