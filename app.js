const STORAGE_KEY = 'medication-record-v1';

const defaultData = {
  medications: [
    { id: crypto.randomUUID(), name: 'Medication A', strength: '500 mg', quantity: '1 tablet' },
    { id: crypto.randomUUID(), name: 'Medication B', strength: '20 mg', quantity: '1 tablet' },
    { id: crypto.randomUUID(), name: 'Medication C', strength: '', quantity: '1 tablet' }
  ],
  doses: []
};

let data = loadData();
let selectedDate = new Date();

const elements = {
  medicationList: document.querySelector('#medication-list'),
  historyList: document.querySelector('#history-list'),
  dayName: document.querySelector('#day-name'),
  selectedDate: document.querySelector('#selected-date'),
  medicationDialog: document.querySelector('#medication-dialog'),
  medicationForm: document.querySelector('#medication-form'),
  medicationId: document.querySelector('#medication-id'),
  medicationName: document.querySelector('#medication-name'),
  medicationStrength: document.querySelector('#medication-strength'),
  medicationQuantity: document.querySelector('#medication-quantity'),
  medicationDialogTitle: document.querySelector('#medication-dialog-title'),
  deleteMedication: document.querySelector('#delete-medication'),
  doseDialog: document.querySelector('#dose-dialog'),
  doseForm: document.querySelector('#dose-form'),
  doseId: document.querySelector('#dose-id'),
  doseMedicationName: document.querySelector('#dose-medication-name'),
  doseDate: document.querySelector('#dose-date'),
  doseTime: document.querySelector('#dose-time'),
  menu: document.querySelector('#menu'),
  menuButton: document.querySelector('#menu-button'),
  todayButton: document.querySelector('#today-button'),
  restoreFile: document.querySelector('#restore-file')
};

function loadData() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed.medications) && Array.isArray(parsed.doses)) return parsed;
    }
  } catch (error) {
    console.warn('Could not load saved medication data.', error);
  }
  return defaultData;
}

function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateTime(dateKey, time) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  return new Date(year, month - 1, day, hour, minute);
}

function escapeHtml(value) {
  const element = document.createElement('span');
  element.textContent = value ?? '';
  return element.innerHTML;
}

function formatDateHeading(date) {
  elements.dayName.textContent = date.toLocaleDateString(undefined, { weekday: 'long' });
  elements.selectedDate.textContent = date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

function dosesForDate(dateKey) {
  return data.doses
    .filter(dose => dose.date === dateKey)
    .sort((a, b) => a.time.localeCompare(b.time));
}

function medicationName(id) {
  return data.medications.find(medication => medication.id === id)?.name || 'Unknown medication';
}

function lastTakenText(medicationId) {
  const doses = data.doses
    .filter(dose => dose.medicationId === medicationId)
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

  if (!doses.length) return 'Not recorded';
  const latest = doses[0];
  const todayKey = localDateKey(new Date());
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  if (latest.date === todayKey) return latest.time;
  if (latest.date === localDateKey(yesterday)) return 'Yesterday';
  return new Date(`${latest.date}T${latest.time}`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function render() {
  const dateKey = localDateKey(selectedDate);
  formatDateHeading(selectedDate);
  const todayKey = localDateKey(new Date());
  elements.todayButton.hidden = dateKey === todayKey;

  elements.medicationList.innerHTML = data.medications.length
    ? data.medications.map(medication => {
        const recorded = dosesForDate(dateKey).some(dose => dose.medicationId === medication.id);
        const details = [medication.strength, medication.quantity].filter(Boolean).join(' · ');
        const lastTaken = dateKey === todayKey
          ? lastTakenText(medication.id)
          : dosesForDate(dateKey).filter(dose => dose.medicationId === medication.id).at(-1)?.time || lastTakenText(medication.id);

        return `<article class="medication-row">
          <div>
            <h3><button class="text-button" type="button" data-edit-medication="${medication.id}">${escapeHtml(medication.name)}</button></h3>
            ${details ? `<p class="medication-details">${escapeHtml(details)}</p>` : ''}
            <p class="last-taken">Last taken: <strong>${escapeHtml(lastTaken)}</strong></p>
          </div>
          <button class="record-button${recorded ? ' recorded' : ''}" type="button" data-record="${medication.id}" aria-label="Record ${escapeHtml(medication.name)}">
            ${recorded ? 'Recorded' : 'Taken'}
          </button>
        </article>`;
      }).join('')
    : '<p class="empty-state">No medications added yet.</p>';

  const doses = dosesForDate(dateKey);
  elements.historyList.innerHTML = doses.length
    ? doses.map(dose => {
        const medication = data.medications.find(item => item.id === dose.medicationId);
        const details = medication ? [medication.strength, medication.quantity].filter(Boolean).join(' · ') : '';
        return `<article class="history-row">
          <time>${escapeHtml(dose.time)}</time>
          <p>${escapeHtml(medicationName(dose.medicationId))}${details ? `<small>${escapeHtml(details)}</small>` : ''}</p>
          <button type="button" data-edit-dose="${dose.id}" aria-label="Edit or delete entry">•••</button>
        </article>`;
      }).join('')
    : '<p class="empty-state">No medication recorded for this day.</p>';
}

function openMedicationDialog(medicationId = '') {
  const medication = data.medications.find(item => item.id === medicationId);
  elements.medicationId.value = medication?.id || '';
  elements.medicationName.value = medication?.name || '';
  elements.medicationStrength.value = medication?.strength || '';
  elements.medicationQuantity.value = medication?.quantity || '';
  elements.medicationDialogTitle.textContent = medication ? 'Edit medication' : 'Add medication';
  elements.deleteMedication.hidden = !medication;
  elements.medicationDialog.showModal();
  elements.medicationName.focus();
}

function openDoseDialog(medicationId, doseId = '') {
  const dose = data.doses.find(item => item.id === doseId);
  const now = new Date();
  elements.doseId.value = dose?.id || '';
  elements.doseMedicationName.textContent = medicationName(dose?.medicationId || medicationId);
  elements.doseDate.value = dose?.date || localDateKey(selectedDate);
  elements.doseTime.value = dose?.time || `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  elements.doseForm.dataset.medicationId = dose?.medicationId || medicationId;
  document.querySelector('#delete-dose').hidden = !dose;
  elements.doseDialog.showModal();
}

document.querySelector('#add-medication').addEventListener('click', () => openMedicationDialog());

elements.medicationForm.addEventListener('submit', event => {
  event.preventEvent?.();
  event.preventDefault();
  const id = elements.medicationId.value;
  const medication = {
    id: id || crypto.randomUUID(),
    name: elements.medicationName.value.trim(),
    strength: elements.medicationStrength.value.trim(),
    quantity: elements.medicationQuantity.value.trim()
  };
  if (!medication.name) return;

  if (id) {
    const index = data.medications.findIndex(item => item.id === id);
    data.medications[index] = medication;
  } else {
    data.medications.push(medication);
  }
  saveData();
  elements.medicationDialog.close();
  render();
});

elements.deleteMedication.addEventListener('click', () => {
  const id = elements.medicationId.value;
  const name = medicationName(id);
  if (!confirm(`Delete ${name}? Its recorded history will also be deleted.`)) return;
  data.medications = data.medications.filter(item => item.id !== id);
  data.doses = data.doses.filter(dose => dose.medicationId !== id);
  saveData();
  elements.medicationDialog.close();
  render();
});

elements.medicationList.addEventListener('click', event => {
  const editButton = event.target.closest('[data-edit-medication]');
  if (editButton) openMedicationDialog(editButton.dataset.editMedication);

  const recordButton = event.target.closest('[data-record]');
  if (recordButton) {
    const medicationId = recordButton.dataset.record;
    const dateKey = localDateKey(selectedDate);
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    data.doses.push({ id: crypto.randomUUID(), medicationId, date: dateKey, time });
    saveData();
    render();
  }
});

elements.historyList.addEventListener('click', event => {
  const button = event.target.closest('[data-edit-dose]');
  if (!button) return;
  const dose = data.doses.find(item => item.id === button.dataset.editDose);
  if (dose) openDoseDialog(dose.medicationId, dose.id);
});

elements.doseForm.addEventListener('submit', event => {
  event.preventDefault();
  const id = elements.doseId.value;
  const dose = {
    id: id || crypto.randomUUID(),
    medicationId: elements.doseForm.dataset.medicationId,
    date: elements.doseDate.value,
    time: elements.doseTime.value
  };

  if (id) {
    const index = data.doses.findIndex(item => item.id === id);
    data.doses[index] = dose;
  } else {
    data.doses.push(dose);
  }
  saveData();
  elements.doseDialog.close();
  render();
});

document.querySelector('#delete-dose').addEventListener('click', () => {
  if (!confirm('Delete this recorded entry?')) return;
  data.doses = data.doses.filter(dose => dose.id !== elements.doseId.value);
  saveData();
  elements.doseDialog.close();
  render();
});

document.querySelector('#previous-day').addEventListener('click', () => {
  selectedDate.setDate(selectedDate.getDate() - 1);
  render();
});
document.querySelector('#next-day').addEventListener('click', () => {
  const next = new Date(selectedDate);
  next.setDate(next.getDate() + 1);
  if (localDateKey(next) <= localDateKey(new Date())) {
    selectedDate = next;
    render();
  }
});
elements.todayButton.addEventListener('click', () => { selectedDate = new Date(); render(); });

document.querySelector('#history-nav').addEventListener('click', () => {
  document.querySelector('.history-section').scrollIntoView({ behavior: 'smooth' });
});
document.querySelector('#medications-nav').addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

elements.menuButton.addEventListener('click', () => {
  const isOpen = elements.menuButton.getAttribute('aria-expanded') === 'true';
  elements.menuButton.setAttribute('aria-expanded', String(!isOpen));
  elements.menu.hidden = isOpen;
});

document.querySelector('#export-csv').addEventListener('click', () => {
  elements.menu.hidden = true;
  elements.menuButton.setAttribute('aria-expanded', 'false');
  const rows = [['Date', 'Time', 'Medication', 'Strength', 'Quantity']];
  [...data.doses].sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)).forEach(dose => {
    const medication = data.medications.find(item => item.id === dose.medicationId);
    rows.push([dose.date, dose.time, medication?.name || 'Unknown', medication?.strength || '', medication?.quantity || '']);
  });
  const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
  downloadFile(csv, `medication-record-${localDateKey(new Date())}.csv`, 'text/csv;charset=utf-8');
});

document.querySelector('#backup').addEventListener('click', () => {
  elements.menu.hidden = true;
  downloadFile(JSON.stringify(data, null, 2), `medication-backup-${localDateKey(new Date())}.json`, 'application/json');
});

document.querySelector('#restore').addEventListener('click', () => {
  elements.menu.hidden = true;
  elements.restoreFile.click();
});

elements.restoreFile.addEventListener('change', async () => {
  const file = elements.restoreFile.files[0];
  if (!file) return;
  try {
    const restored = JSON.parse(await file.text());
    if (!Array.isArray(restored.medications) || !Array.isArray(restored.doses)) throw new Error('Invalid backup');
    if (!confirm('Restore this backup? It will replace the current medication data.')) return;
    data = restored;
    saveData();
    render();
  } catch (error) {
    alert('This is not a valid medication backup file.');
  } finally {
    elements.restoreFile.value = '';
  }
});

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

document.addEventListener('click', event => {
  if (!elements.menu.contains(event.target) && event.target !== elements.menuButton) {
    elements.menu.hidden = true;
    elements.menuButton.setAttribute('aria-expanded', 'false');
  }
});

render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(console.warn));
}
