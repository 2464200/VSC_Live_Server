(function () {
  const statusNode = document.getElementById("report-status");
  const textD2 = document.getElementById("textbox-report-d2");
  const timerChip = document.getElementById("report-timer-chip");
  const btnTimer = document.getElementById("btn-toggle-report-timer");
  const btnClose = document.getElementById("btn-close-report");
  const baseUrl = window.location.origin && window.location.origin !== "null" ? window.location.origin : "http://127.0.0.1:5500";
  let timerId = null;

  const setStatus = (message) => {
    if (statusNode) statusNode.innerHTML = `<strong>Stato:</strong> ${message}`;
  };

  const d2Key = "userform_pagina03_d2";
  if (textD2) {
    textD2.value = localStorage.getItem(d2Key) || "";
    textD2.style.fontSize = "24px";
    textD2.style.color = "rgb(255, 0, 0)";
    textD2.addEventListener("input", () => {
      localStorage.setItem(d2Key, textD2.value);
      setStatus("TextBox1_Change: aggiornato Publisher-Show!D2 (simulazione locale).");
    });
  }

  const openPath = (path) => {
    const full = `${baseUrl}${path}`;
    openManagedPage(full);
    setStatus(`apertura richiesta: ${full}`);
  };

  document.getElementById("btn-report-default")?.addEventListener("click", () => openPath("/Prova/Report.html"));
  document.getElementById("btn-report-black")?.addEventListener("click", () => openPath("/Prova/Report_black.html"));
  document.getElementById("btn-report-white")?.addEventListener("click", () => openPath("/Prova/Report_white.html"));
  document.getElementById("btn-genera-report")?.addEventListener("click", () => setStatus("GeneraReportHTML eseguito (stub web)."));
  document.getElementById("btn-genera-siae")?.addEventListener("click", () => setStatus("GeneraFileSIAE eseguito (stub web)."));

  btnTimer?.addEventListener("click", () => {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
      timerChip.textContent = "Timer report: OFF";
      setStatus("Timer report disattivato.");
      return;
    }
    timerChip.textContent = "Timer report: ON (3 min)";
    timerId = setInterval(() => setStatus("Trigger automatico AggiornaReportHTML (simulazione)."), 180000);
    setStatus("Timer report attivato ogni 3 minuti.");
  });

  btnClose?.addEventListener("click", () => {
    if (document.referrer.includes("/USERFORM/")) history.back();
    else window.location.href = "../index.html";
  });
})();
