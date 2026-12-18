const renderState = {
  filtro: null,
  allBrani: [],
  summaryBrani: [],
  visibleBrani: [],
  log: [],
  query: '',
  showOnlySelectedDj: false,
  refreshTimer: null,
  refreshInProgress: false,
  eventSource: null,
  isUpdating: false
};

function getDJLocal() {
  try {
    const dj = localStorage.getItem('EVENTI_DJ') || localStorage.getItem('EVENTI_SELECTED_DJ') || '';
    if (dj) {
      localStorage.setItem('EVENTI_DJ', dj);
      localStorage.setItem('EVENTI_SELECTED_DJ', dj);
    }
    return dj || null;
  } catch (e) {
    return null;
  }
}

async function salvaStato(id, stato, addTimestamp = false, dj = undefined) {
  const actorDj = getDJLocal();
  const ownerDj = typeof dj === 'string' && dj.trim() ? dj.trim() : null;
  const djToSave = stato === 'disponibile' ? null : (ownerDj || actorDj || null);
  if (!actorDj) {
    throw new Error('Seleziona il DJ nella pagina Eventi prima di aggiornare il brano');
  }
  const payload = {
    id,
    stato,
    dj: djToSave,
    actorDj,
    timestamp: addTimestamp && stato === 'eseguito' ? new Date().toISOString() : null
  };

  const response = await eventiFetch('/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Salvataggio stato fallito (${response.status})`);
  }
}

function renderSummaryCards(summary) {
  const container = document.getElementById('summary-cards');
  if (!container) return;
  container.innerHTML = `
    <div class="summary-card is-primary"><div class="summary-label">Totale</div><div class="summary-value">${summary.totale}</div></div>
    <div class="summary-card"><div class="summary-label">Disponibili</div><div class="summary-value">${summary.disponibile}</div></div>
    <div class="summary-card is-accent"><div class="summary-label">Prenotati</div><div class="summary-value">${summary.prenotato}</div></div>
    <div class="summary-card is-success"><div class="summary-label">Eseguiti</div><div class="summary-value">${summary.eseguito}</div></div>
  `;
}

function updateStatusInfo() {
  const badge = document.getElementById('last-update');
  if (badge) {
    badge.textContent = `Ultimo aggiornamento: ${EventiState.getLastUpdateLabel(renderState.log)}`;
  }
  const summaryScope = renderState.filtro === 'richiesti'
    ? EventiState.filterBrani(renderState.summaryBrani, 'richiesti')
    : renderState.summaryBrani;
  renderSummaryCards(EventiState.summarizeBrani(summaryScope));
}

function renderRows(container, brani, opts = {}) {
  container.innerHTML = '';

  const djColors = new Map();
  if (opts.filtro === 'prenotati') {
    const djNames = [...new Set((renderState.allBrani || []).map(item => String(item.dj || '').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
    djNames.forEach((dj, index) => djColors.set(dj, `hsl(${(index * 137.508) % 360} 62% 94%)`));
  }

  if (!brani || brani.length === 0) {
    const message = renderState.query
      ? 'Nessun risultato per la ricerca corrente.'
      : renderState.showOnlySelectedDj
        ? 'Nessuna coreografia prenotata da questo DJ.'
        : 'Nessuna coreografia da visualizzare in questa vista.';
    showListaMessage(container, message);
    return;
  }

  brani.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = `riga-brano ${item.stato}`.trim();
    row.dataset.branoId = item.id;
    const djColor = djColors.get(String(item.dj || '').trim());
    if (djColor) {
      row.classList.add('dj-colored-row');
      row.style.setProperty('--dj-row-background', djColor);
    }

    let checkboxHtml = '';
    if (item.stato === 'prenotato') {
      checkboxHtml = `
        <label class="action-inline"><input type="checkbox" class="checkbox-eseguito" /> Eseguito</label>
        <label class="action-inline"><input type="checkbox" class="checkbox-annulla" /> Annulla</label>
      `;
    } else if (item.stato === 'eseguito') {
      checkboxHtml = `<label class="action-inline"><input type="checkbox" class="checkbox-annulla" /> Annulla</label>`;
    } else if (item.stato === 'disponibile') {
      checkboxHtml = `<label class="action-inline"><input type="checkbox" class="checkbox-prenota" /> Prenota</label>`;
    }

    const djLabel = item.dj ? ` - DJ ${item.dj}` : '';

    const richiesteBadge = opts.filtro === 'richiesti'
      ? `<span class="requested-pill">📌 RICHIESTE: ${item.richieste}</span>`
      : '';
    row.innerHTML = `
      <span class="stato-stack"><span class="stato-pill ${item.stato}">${item.stato}</span>${richiesteBadge}</span>
      <span class="titolo">
        <strong><span class="red-number">(${index + 1})</span> ${item.titolo}</strong>
        <span class="muted">ID ${item.id}${item.brano ? ` - brano: ${item.brano}` : ''}${djLabel}</span>
      </span>
      <span class="timestamp">${item.timestamp ? new Date(item.timestamp).toLocaleString('it-IT') : '--'}</span>
      ${checkboxHtml}
    `;

    const cbEseguito = row.querySelector('.checkbox-eseguito');
    if (cbEseguito) {
      cbEseguito.addEventListener('change', async () => {
        cbEseguito.disabled = true;
        renderState.isUpdating = true;
        try {
          await salvaStato(item.id, 'eseguito', true, item.dj);
          await refreshData();
        } catch (error) {
          cbEseguito.disabled = false;
          cbEseguito.checked = false;
          showListaMessage(container, `Errore aggiornamento stato: ${error.message}`, true);
        } finally {
          renderState.isUpdating = false;
        }
      });
    }

    const cbAnnulla = row.querySelector('.checkbox-annulla');
    if (cbAnnulla) {
      cbAnnulla.addEventListener('change', async () => {
        cbAnnulla.disabled = true;
        renderState.isUpdating = true;
        try {
          await salvaStato(item.id, 'disponibile', false, null);
          await refreshData();
        } catch (error) {
          cbAnnulla.disabled = false;
          cbAnnulla.checked = false;
          showListaMessage(container, `Errore aggiornamento stato: ${error.message}`, true);
        } finally {
          renderState.isUpdating = false;
        }
      });
    }

    const cbPrenota = row.querySelector('.checkbox-prenota');
    if (cbPrenota) {
      cbPrenota.addEventListener('change', async () => {
        cbPrenota.disabled = true;
        renderState.isUpdating = true;
        try {
          await salvaStato(item.id, 'prenotato', false, getDJLocal());
          await refreshData();
        } catch (error) {
          cbPrenota.disabled = false;
          cbPrenota.checked = false;
          showListaMessage(container, `Errore prenotazione: ${error.message}`, true);
        } finally {
          renderState.isUpdating = false;
        }
      });
    }

    container.appendChild(row);
  });
}

function applySearchAndRender() {
  const container = document.getElementById('lista-render');
  if (!container) return;
  renderState.visibleBrani = EventiState.searchBrani(renderState.allBrani, renderState.query);
  renderRows(container, renderState.visibleBrani, {
    filtro: renderState.filtro
  });
}

async function refreshData() {
  const [brani, log] = await Promise.all([
    fetchJSON(`/brani?ts=${Date.now()}`),
    fetchJSON(`/log?ts=${Date.now()}`)
  ]);

  if (!Array.isArray(brani) || !Array.isArray(log)) {
    throw new Error('Dati API non validi');
  }

  renderState.log = log;
  const decorated = EventiState.decorateBrani(brani, EventiState.buildLastStateMap(log));
  renderState.summaryBrani = decorated;
  renderState.allBrani = EventiState.filterBrani(decorated, renderState.filtro);
  updateStatusInfo();
  applySearchAndRender();
}

function bindSearch() {
  const input = document.getElementById('search-input');
  if (!input) return;

  EventiSearch.bindSearchInput(input, value => {
    renderState.query = value;
    applySearchAndRender();
  });
}

function updateSelectedDjFilterButton() {
  const button = document.getElementById('btn-filter-selected-dj');
  if (!button) return;

  const selectedDj = String(getDJLocal() || '').trim();
  button.textContent = `Mostra solo per ${selectedDj || 'DJ selezionato'}`;
  button.disabled = !selectedDj;
  button.setAttribute('aria-pressed', String(renderState.showOnlySelectedDj));
  button.classList.toggle('is-active', renderState.showOnlySelectedDj);
}

function bindSelectedDjFilter() {
  const button = document.getElementById('btn-filter-selected-dj');
  if (!button || button.dataset.bound === '1') return;

  button.dataset.bound = '1';
  updateSelectedDjFilterButton();
  button.addEventListener('click', () => {
    if (!getDJLocal()) return;

    renderState.showOnlySelectedDj = !renderState.showOnlySelectedDj;
    updateSelectedDjFilterButton();
    applySearchAndRender();
  });
}

function startPolling() {
  if (renderState.refreshTimer) return;
  renderState.refreshTimer = setInterval(async () => {
    if (renderState.isUpdating || renderState.refreshInProgress || !EventiState.shouldRefresh()) return;
    try {
      renderState.refreshInProgress = true;
      await refreshData();
    } catch (error) {
      console.error('Errore autorefresh:', error);
    } finally {
      renderState.refreshInProgress = false;
    }
  }, 15000);
}

function stopPolling() {
  if (renderState.refreshTimer) clearInterval(renderState.refreshTimer);
  renderState.refreshTimer = null;
}

async function startLiveUpdates() {
  if (typeof EventSource === 'undefined') {
    startPolling();
    return;
  }

  try {
    const url = await apiUrl(`/stream?ts=${Date.now()}`);
    const source = new EventSource(url);
    renderState.eventSource = source;
    source.addEventListener('refresh', async () => {
      if (renderState.isUpdating || renderState.refreshInProgress || !EventiState.shouldRefresh()) return;
      renderState.refreshInProgress = true;
      try { await refreshData(); }
      catch (error) { console.error('Errore refresh SSE:', error); }
      finally { renderState.refreshInProgress = false; }
    });
    source.onopen = stopPolling;
    source.onerror = startPolling;
    window.addEventListener('pagehide', () => {
      stopPolling();
      source.close();
      if (renderState.eventSource === source) renderState.eventSource = null;
    }, { once: true });
  } catch (error) {
    console.warn('SSE Eventi non disponibile; attivo il polling di recupero:', error);
    startPolling();
  }
}

async function renderLista(filtro) {
  renderState.filtro = filtro;
  bindSelectedDjFilter();
  const serverOnline = await checkServerOnline();
  if (!serverOnline) {
    const container = document.getElementById('lista-render');
    if (container) {
      showListaMessage(container, 'Server Eventi non raggiungibile. Verifica che l’applicazione sia servita dall’indirizzo corretto e apri la diagnostica Eventi in rete.', true);
    }
    return;
  }

  try {
    bindSearch();
    await refreshData();
    await startLiveUpdates();
  } catch (error) {
    console.error('Errore renderLista:', error);
    const container = document.getElementById('lista-render');
    if (container) {
      showListaMessage(container, `Errore caricamento dati: ${error.message}`, true);
    }
  }
}

// --- FILTRO ALFABETICO/NUMERICO ---
function renderAlfabetoFilter() {
  const container = document.getElementById('alfabeto-filter');
  if (!container) return;
  const lettere = [
    { label: '0-9', value: 'NUM' },
    ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(l => ({ label: l, value: l })),
    { label: 'TUTTE', value: 'ALL' }
  ];
  container.innerHTML = '';
  lettere.forEach(({ label, value }) => {
    const btn = document.createElement('button');
    btn.textContent = label;
    btn.className = 'alfabeto-btn';
    btn.setAttribute('data-value', value);
    btn.onclick = () => {
      setAlfabetoFilter(value);
      evidenziaBtn(value);
    };
    container.appendChild(btn);
  });
}

function setAlfabetoFilter(val) {
  renderState.alfabetoFilter = val;
  applySearchAndRender();
}

function evidenziaBtn(val) {
  document.querySelectorAll('.alfabeto-btn').forEach(btn => {
    btn.classList.toggle('selected', btn.getAttribute('data-value') === val);
  });
}

// Event listener globale per fallback statico
document.addEventListener('DOMContentLoaded', function() {
  const alfafilter = document.getElementById('alfabeto-filter');
  if (alfafilter) {
    alfafilter.addEventListener('click', function(e) {
      if (e.target.classList.contains('alfabeto-btn')) {
        setAlfabetoFilter(e.target.getAttribute('data-value'));
        evidenziaBtn(e.target.getAttribute('data-value'));
      }
    });
  }
});

// Override rendering per filtro
const _oldApplySearchAndRender = applySearchAndRender;
applySearchAndRender = function() {
  const selectedDj = renderState.showOnlySelectedDj ? String(getDJLocal() || '').trim() : '';
  const sourceBrani = renderState.showOnlySelectedDj
    ? renderState.allBrani.filter(item => String(item.dj || '').trim().localeCompare(selectedDj, 'it', { sensitivity: 'base' }) === 0)
    : renderState.allBrani;
  let brani = EventiState.searchBrani(sourceBrani, renderState.query);
  if (renderState.alfabetoFilter && renderState.alfabetoFilter !== 'ALL') {
    if (renderState.alfabetoFilter === 'NUM') {
      brani = brani.filter(b => /^[0-9]/.test(b.titolo));
    } else {
      const letter = renderState.alfabetoFilter;
      brani = brani.filter(b => (b.titolo || '').toUpperCase().startsWith(letter));
    }
  }
  renderState.visibleBrani = brani;
  renderRows(document.getElementById('lista-render'), brani, {
    filtro: renderState.filtro,
    interactive: renderState.filtro === 'prenotati' || renderState.filtro === 'spuntati'
  });
};

// Inizializza barra filtro all'avvio
const _oldRenderLista = renderLista;
renderLista = async function(filtro) {
  renderAlfabetoFilter();
  await _oldRenderLista.apply(this, arguments);
  evidenziaBtn('ALL');
};

window.renderLista = renderLista;
