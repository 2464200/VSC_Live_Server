(function () {
  let active = false;

  function choose(title, options) {
    if (active) return Promise.reject(new Error('Una scelta SIAE è già aperta.'));
    if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) {
      return Promise.reject(new Error('Il browser non supporta la finestra di scelta SIAE.'));
    }

    active = true;
    const dialog = document.createElement('dialog');
    dialog.className = 'siae-choice-dialog';
    dialog.setAttribute('aria-labelledby', 'siae-choice-title');
    const form = document.createElement('form');
    form.method = 'dialog';
    const heading = document.createElement('h2');
    heading.id = 'siae-choice-title';
    heading.textContent = title;
    const actions = document.createElement('div');
    actions.className = 'siae-choice-actions';
    for (const option of options) {
      const button = document.createElement('button');
      button.type = 'submit';
      button.value = option.value;
      button.textContent = option.label;
      actions.appendChild(button);
    }
    const cancel = document.createElement('button');
    cancel.type = 'submit';
    cancel.value = 'cancel';
    cancel.className = 'siae-choice-cancel';
    cancel.textContent = 'Annulla';
    actions.appendChild(cancel);
    form.append(heading, actions);
    dialog.appendChild(form);
    document.body.appendChild(dialog);

    return new Promise((resolve, reject) => {
      dialog.addEventListener('close', () => {
        const value = dialog.returnValue;
        dialog.remove();
        active = false;
        resolve(options.some(option => option.value === value) ? value : null);
      }, { once: true });
      try {
        dialog.showModal();
      } catch (error) {
        dialog.remove();
        active = false;
        reject(error);
      }
    });
  }

  window.SiaeDialog = {
    chooseModel: () => choose('Seleziona la tipologia di file SIAE da generare', [
      { value: '107/SM', label: '107/SM - Senza durata dei brani' },
      { value: '107/C', label: '107/C - Con durata dei brani' }
    ]),
    chooseOrder: () => choose('Seleziona l’ordine dei brani', [
      { value: 'cronologico', label: 'Cronologico - Ordine di esecuzione' },
      { value: 'alfabetico', label: 'Alfabetico - Per titolo' }
    ])
  };
})();
