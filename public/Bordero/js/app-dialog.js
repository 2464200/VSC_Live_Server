/* Popup dell'applicazione nello stile dei dialoghi SIAE. Le copie in public/ ed Eventi/public sono identiche. */
(function () {
  if (window.AppDialog) return;

  const boxes = ':is(.app-dialog, .location-picker-content, .filter-picker-content, .deselection-confirm-content, '
    + '.music-match-content, .close-display-code-box, .close-app-modal-box, .value-picker-content, '
    + '.export-format-dialog, #archive-confirm-dialog, #preset-modal .modal-box, #edit-modal .modal-content, '
    + '#eventi-password-modal > div, #admin-password-modal > div)';
  const backdrops = ':is(.location-picker-modal, .filter-picker-modal, .deselection-confirm-modal, .music-match-modal, '
    + '.close-display-code-overlay, .close-app-modal-overlay, .value-picker-modal, #preset-modal, #edit-modal, '
    + '#eventi-password-modal, #admin-password-modal)';
  const actions = `${boxes} :is(.app-dialog-actions, .deselection-confirm-actions, .music-match-actions, `
    + '.close-display-code-actions, .close-app-modal-actions, .export-format-dialog-actions, .modal-actions, '
    + '.archive-confirm-form > div, div:last-child:has(> [id$="-password-cancel"])) > button';
  const cancel = `${boxes} :is(.app-dialog-cancel, .is-cancel, #close-display-code-cancel, #close-app-modal-cancel, `
    + '#archive-confirm-cancel, #btn-cancel-edit, #eventi-password-cancel, #admin-password-cancel, button[value="cancel"])';

  const style = document.createElement('style');
  style.textContent = `
    ${boxes} {
      box-sizing: border-box !important;
      border: 1px solid #555 !important;
      border-radius: 10px !important;
      background: #1e1e1e !important;
      color: #fff !important;
      box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5) !important;
      font-family: Arial, sans-serif !important;
    }
    ${backdrops} { background-color: rgba(0, 0, 0, 0.72) !important; }
    dialog:is(.app-dialog, .export-format-dialog, #archive-confirm-dialog)::backdrop { background: rgba(0, 0, 0, 0.72); }
    ${boxes} :is(h2, h3, p, label, strong, span, [id$="-password-title"]) { color: #fff !important; }
    ${boxes} :is([role="alert"], .close-app-modal-error, [id$="-password-error"]) { color: #ff6b6b !important; }
    ${boxes} :is(input, select, textarea) {
      border: 1px solid #555 !important;
      border-radius: 5px !important;
      background: #101010 !important;
      color: #fff !important;
    }
    ${actions} {
      padding: 10px 15px !important;
      border: 1px solid #555 !important;
      border-radius: 5px !important;
      background: #3a3a3a !important;
      color: #f5f5f5 !important;
      font-weight: 700 !important;
      cursor: pointer;
    }
    ${actions}:disabled { opacity: 0.5; cursor: default; }
    ${cancel} {
      border-color: #c62828 !important;
      background: linear-gradient(135deg, #c62828, #ef5350) !important;
      color: #fff !important;
    }
    .app-dialog { width: min(520px, calc(100vw - 32px)); max-height: calc(100vh - 32px); padding: 1em; }
    .app-dialog form { display: grid; gap: 10px; margin: 0; }
    .app-dialog p { margin: 0 0 6px; line-height: 1.4; white-space: pre-line; overflow-wrap: anywhere; }
    .app-dialog-actions { display: grid; gap: 10px; }
  `;
  (document.head || document.documentElement).appendChild(style);

  let queue = Promise.resolve();

  function show(message, isConfirm) {
    if (!window.HTMLDialogElement?.prototype.showModal) {
      return Promise.resolve(isConfirm ? window.confirm(message) : window.alert(message));
    }
    const dialog = document.createElement('dialog');
    dialog.className = 'app-dialog';
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-label', isConfirm ? 'Conferma' : 'Avviso');
    const form = document.createElement('form');
    form.method = 'dialog';
    const text = document.createElement('p');
    text.textContent = String(message ?? '');
    const row = document.createElement('div');
    row.className = 'app-dialog-actions';
    const addButton = (label, value, className) => {
      const button = document.createElement('button');
      button.type = 'submit';
      button.value = value;
      button.textContent = label;
      if (className) button.className = className;
      row.appendChild(button);
      return button;
    };
    addButton(isConfirm ? 'Conferma' : 'OK', 'ok').autofocus = true;
    if (isConfirm) addButton('Annulla', 'cancel', 'app-dialog-cancel');
    form.append(text, row);
    dialog.appendChild(form);
    // Le scorciatoie della pagina non devono reagire ai tasti premuti nel popup.
    dialog.addEventListener('keydown', event => event.stopPropagation());
    document.body.appendChild(dialog);

    return new Promise(resolve => {
      dialog.addEventListener('close', () => {
        dialog.remove();
        resolve(isConfirm ? dialog.returnValue === 'ok' : undefined);
      }, { once: true });
      dialog.showModal();
    });
  }

  function open(message, isConfirm) {
    const result = queue.then(() => show(message, isConfirm));
    queue = result.catch(() => {});
    return result;
  }

  window.AppDialog = {
    alert: message => open(message, false),
    confirm: message => open(message, true)
  };
})();
