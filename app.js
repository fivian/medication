const STORAGE_KEY = 'medication-record-v1';
const SUPABASE_URL = 'https://vneljdtfhdkiweczghhx.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_2CqhAakign0_M8bcPpV8tA_ASmr1C_1';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});
const REMEMBER_EMAIL_KEY = 'medication-record-email';
let currentUser = null;
let realtimeChannel = null;

function normalizeMedicationText(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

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
  medicationSchedule: document.querySelector('#medication-schedule'),
  medicationInterval: document.querySelector('#medication-interval'),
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
  restoreFile: document.querySelector('#restore-file'),
  accountDialog: document.querySelector('#account-dialog'),
  accountForm: document.querySelector('#account-form'),
  accountEmail: document.querySelector('#account-email'),
  accountUsername: document.querySelector('#account-username'),
  accountUsernameField: document.querySelector('#account-username-field'),
  accountPassword: document.querySelector('#account-password'),
  accountStatus: document.querySelector('#account-status'),
  accountTitle: document.querySelector('#account-title'),
  signOut: document.querySelector('#sign-out'),
  signInSubmit: document.querySelector('#sign-in-submit'),
  createAccount: document.querySelector('#create-account'),
  saveUsername: document.querySelector('#save-username'),
  rememberEmail: document.querySelector('#remember-email')
};

const rememberedEmail = localStorage.getItem(REMEMBER_EMAIL_KEY);
if (rememberedEmail) {
  elements.accountEmail.value = rememberedEmail;
  elements.rememberEmail.checked = true;
}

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
  syncCloudData();
}

async function syncCloudData() {
  if (!currentUser) return;

  const medications = data.medications.map(medication => ({
    id: medication.id,
    user_id: currentUser.id,
    name: normalizeMedicationText(medication.name),
    strength: normalizeMedicationText(medication.strength),
    quantity: normalizeMedicationText(medication.quantity),
    schedule: medication.schedule || 'as-needed',
    interval_hours: Number(medication.intervalHours) || null,
    updated_at: new Date().toISOString()
  }));
  const doses = data.doses.map(dose => ({
    id: dose.id,
    user_id: currentUser.id,
    medication_id: dose.medicationId,
    dose_date: dose.date,
    dose_time: dose.time,
    updated_at: new Date().toISOString()
  }));

  const { data: cloudMedications } = await supabaseClient
    .from('medications')
    .select('id')
    .eq('user_id', currentUser.id);
  const { data: cloudDoses } = await supabaseClient
    .from('doses')
    .select('id')
    .eq('user_id', currentUser.id);

  if (medications.length) {
    const { error } = await supabaseClient.from('medications').upsert(medications);
    if (error) console.warn('Could not sync medications.', error);
  }
  if (doses.length) {
    const { error } = await supabaseClient.from('doses').upsert(doses);
    if (error) console.warn('Could not sync doses.', error);
  }

  const medicationIds = new Set(medications.map(medication => medication.id));
  const doseIds = new Set(doses.map(dose => dose.id));
  const staleMedicationIds = (cloudMedications || []).map(row => row.id).filter(id => !medicationIds.has(id));
  const staleDoseIds = (cloudDoses || []).map(row => row.id).filter(id => !doseIds.has(id));

  if (staleDoseIds.length) await supabaseClient.from('doses').delete().in('id', staleDoseIds);
  if (staleMedicationIds.length) await supabaseClient.from('medications').delete().in('id', staleMedicationIds);
}

async function syncNow() {
  if (!currentUser) {
    elements.accountDialog.showModal();
    elements.accountStatus.textContent = 'Sign in before syncing.';
    return;
  }
  await syncCloudData();
  await loadCloudData();
}

async function loadCloudData() {
  if (!currentUser) return;

  const [{ data: medications, error: medicationError }, { data: doses, error: doseError }] = await Promise.all([
    supabaseClient.from('medications').select('*').eq('user_id', currentUser.id).order('name'),
    supabaseClient.from('doses').select('*').eq('user_id', currentUser.id)
  ]);

  if (medicationError || doseError) {
    console.warn('Could not load cloud medication data.', medicationError || doseError);
    return;
  }

  if ((medications || []).length || (doses || []).length) {
    data = {
      medications: medications.map(medication => ({
        id: medication.id,
        name: normalizeMedicationText(medication.name),
        strength: normalizeMedicationText(medication.strength),
        quantity: normalizeMedicationText(medication.quantity)
      })),
      doses: doses.map(dose => ({
        id: dose.id,
        medicationId: dose.medication_id,
        date: dose.dose_date,
        time: dose.dose_time
      }))
    };
  } else {
    await syncCloudData();
  }
  saveDataLocally();
  render();
}

function saveDataLocally() {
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

function latestDose(medicationId) {
  return data.doses
    .filter(dose => dose.medicationId === medicationId)
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))[0] || null;
}

function scheduleStatus(medication) {
  const latest = latestDose(medication.id);
  if (!latest) return 'Not recorded';
  if (medication.schedule === 'interval' && medication.intervalHours) {
    const elapsedMinutes = Math.max(0, Math.floor((Date.now() - parseDateTime(latest.date, latest.time).getTime()) / 60000));
    const intervalMinutes = Number(medication.intervalHours) * 60;
    const remainingMinutes = Math.max(0, intervalMinutes - elapsedMinutes);
    if (remainingMinutes === 0) return `Due now · ${elapsedSinceDose(medication.id)}`;
    if (remainingMinutes < 60) return `Due in ${remainingMinutes} min · ${elapsedSinceDose(medication.id)}`;
    const remainingHours = Math.floor(remainingMinutes / 60);
    const remainingRemainder = remainingMinutes % 60;
    return `Due in ${remainingHours} hr${remainingRemainder ? ` ${remainingRemainder} min` : ''} · ${elapsedSinceDose(medication.id)}`;
  }
  return elapsedSinceDose(medication.id);
}

function elapsedSinceDose(medicationId) {
  const latest = latestDose(medicationId);
  if (!latest) return 'Not recorded';
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - parseDateTime(latest.date, latest.time).getTime()) / 60000));
  if (elapsedMinutes < 1) return 'Just now';
  if (elapsedMinutes < 60) return `${elapsedMinutes} min ago`;
  const hours = Math.floor(elapsedMinutes / 60);
  const minutes = elapsedMinutes % 60;
  if (hours < 24) return minutes ? `${hours} hr ${minutes} min ago` : `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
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
        const medicationDoses = dosesForDate(dateKey).filter(dose => dose.medicationId === medication.id);
        const lastTaken = dateKey === todayKey
          ? scheduleStatus(medication)
          : medicationDoses.at(-1)?.time || lastTakenText(medication.id);

        return `<article class="medication-row">
          <div>
            <h3><button class="text-button medication-edit-button" type="button" data-edit-medication="${medication.id}" title="Edit medication">${escapeHtml(medication.name)}</button></h3>
            ${details ? `<p class="medication-details">${escapeHtml(details)}</p>` : ''}
            <p class="last-taken">Last administered: <strong>${escapeHtml(lastTaken)}</strong></p>
            ${medication.schedule && medication.schedule !== 'as-needed' ? `<p class="schedule-label">${medication.schedule === 'morning-evening' ? 'Morning and evening' : `Every ${medication.intervalHours || 4} hours`}</p>` : ''}
            ${dateKey === todayKey && medicationDoses.length ? `<p class="dose-count">${medicationDoses.length} administration${medicationDoses.length === 1 ? '' : 's'} today</p>` : ''}
          </div>
          <button class="record-button${recorded ? ' recorded' : ''}" type="button" data-record="${medication.id}" aria-label="Record ${escapeHtml(medication.name)}">
            ${recorded ? 'Administer again' : 'Administer'}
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
  elements.medicationSchedule.value = medication?.schedule || 'as-needed';
  elements.medicationInterval.value = medication?.intervalHours || 4;
  document.querySelector('#interval-field').hidden = elements.medicationSchedule.value !== 'interval';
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

elements.medicationSchedule.addEventListener('change', () => {
  document.querySelector('#interval-field').hidden = elements.medicationSchedule.value !== 'interval';
});

[elements.medicationName, elements.medicationStrength, elements.medicationQuantity].forEach(input => {
  input.addEventListener('blur', () => {
    input.value = normalizeMedicationText(input.value);
  });
});

elements.medicationForm.addEventListener('submit', event => {
  event.preventEvent?.();
  event.preventDefault();
  const id = elements.medicationId.value;
  const medication = {
    id: id || crypto.randomUUID(),
    name: normalizeMedicationText(elements.medicationName.value),
    strength: normalizeMedicationText(elements.medicationStrength.value),
    quantity: normalizeMedicationText(elements.medicationQuantity.value),
    schedule: elements.medicationSchedule.value,
    intervalHours: elements.medicationSchedule.value === 'interval' ? Number(elements.medicationInterval.value) : null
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

document.querySelector('#sync-now').addEventListener('click', async () => {
  elements.menu.hidden = true;
  elements.menuButton.setAttribute('aria-expanded', 'false');
  await syncNow();
});

document.querySelector('#reset-data').addEventListener('click', async () => {
  if (!confirm('Delete all medications and dose history from this device and the cloud? This cannot be undone.')) return;
  if (currentUser) {
    await supabaseClient.from('doses').delete().eq('user_id', currentUser.id);
    await supabaseClient.from('medications').delete().eq('user_id', currentUser.id);
  }
  data = { medications: [], doses: [] };
  saveDataLocally();
  elements.menu.hidden = true;
  elements.menuButton.setAttribute('aria-expanded', 'false');
  render();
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
    data = {
      medications: restored.medications.map(medication => ({
        id: medication.id,
        name: normalizeMedicationText(medication.name),
        strength: normalizeMedicationText(medication.strength),
        quantity: normalizeMedicationText(medication.quantity),
        schedule: medication.schedule || 'as-needed',
        intervalHours: medication.intervalHours || null
      })),
      doses: restored.doses
    };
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
  const clickedMenuButton = event.target.closest('#menu-button');
  if (!elements.menu.contains(event.target) && !clickedMenuButton) {
    elements.menu.hidden = true;
    elements.menuButton.setAttribute('aria-expanded', 'false');
  }
});

document.querySelector('#account-menu').addEventListener('click', () => {
  elements.menu.hidden = true;
  elements.accountStatus.textContent = currentUser ? currentUser.email : '';
  elements.accountTitle.textContent = currentUser ? 'Account' : 'Sign in';
  elements.signOut.hidden = !currentUser;
  elements.signInSubmit.hidden = Boolean(currentUser);
  elements.createAccount.hidden = Boolean(currentUser);
  elements.accountUsernameField.hidden = !currentUser;
  elements.saveUsername.hidden = !currentUser;
  if (!currentUser) window.setTimeout(() => elements.accountEmail.focus(), 0);
});

document.querySelector('#close-account').addEventListener('click', () => elements.accountDialog.close());
document.querySelector('#medication-dialog [aria-label="Close"]').addEventListener('click', () => elements.medicationDialog.close());
document.querySelector('#dose-dialog [aria-label="Close"]').addEventListener('click', () => elements.doseDialog.close());

elements.createAccount.addEventListener('click', async () => {
  elements.accountUsernameField.hidden = false;
  const email = elements.accountEmail.value.trim();
  const username = normalizeMedicationText(elements.accountUsername.value).replace(/[^A-Za-z0-9_-]/g, '').toLowerCase();
  if (!username || username.length < 3) {
    elements.accountStatus.textContent = 'Choose a username with at least 3 letters or numbers.';
    elements.accountUsername.focus();
    return;
  }
  if (!email.includes('@')) {
    elements.accountStatus.textContent = 'Enter your email address to create an account.';
    elements.accountEmail.focus();
    return;
  }
  elements.accountStatus.textContent = 'Creating account...';
  const { data: authData, error } = await supabaseClient.auth.signUp({
    email,
    password: elements.accountPassword.value,
    options: { data: { username: username.toLowerCase() } }
  });
  if (error) {
    elements.accountStatus.textContent = error.message;
    return;
  }
  if (elements.rememberEmail.checked) {
    localStorage.setItem(REMEMBER_EMAIL_KEY, email);
  } else {
    localStorage.removeItem(REMEMBER_EMAIL_KEY);
  }
  if (authData.session) {
    await supabaseClient.rpc('set_profile_username', { p_username: username });
    elements.accountStatus.textContent = 'Account created. Your medication data will now sync.';
  } else {
    elements.accountStatus.textContent = 'Check your email to confirm your account, then sign in and set your username.';
  }
});

elements.accountForm.addEventListener('submit', async event => {
  event.preventDefault();
  elements.accountStatus.textContent = 'Signing in...';
  const identifier = elements.accountEmail.value.trim();
  let email = identifier;
  if (!identifier.includes('@')) {
    const { data: resolvedEmail, error: resolutionError } = await supabaseClient.rpc('resolve_login_identifier', { p_identifier: identifier });
    if (resolutionError || !resolvedEmail) {
      elements.accountStatus.textContent = 'Username not found.';
      return;
    }
    email = resolvedEmail;
  }
  const { error } = await supabaseClient.auth.signInWithPassword({
    email,
    password: elements.accountPassword.value
  });
  if (error) {
    elements.accountStatus.textContent = error.message;
  } else if (elements.rememberEmail.checked) {
    localStorage.setItem(REMEMBER_EMAIL_KEY, email);
  } else {
    localStorage.removeItem(REMEMBER_EMAIL_KEY);
  }
});

elements.accountUsername.addEventListener('input', () => {
  const start = elements.accountUsername.selectionStart;
  elements.accountUsername.value = elements.accountUsername.value.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (start !== null) elements.accountUsername.setSelectionRange(start, start);
});

elements.signOut.addEventListener('click', async () => {
  await supabaseClient.auth.signOut();
  elements.accountDialog.close();
});

elements.saveUsername.addEventListener('click', async () => {
  const username = normalizeMedicationText(elements.accountUsername.value).replace(/[^A-Za-z0-9_-]/g, '').toLowerCase();
  if (username.length < 3) {
    elements.accountStatus.textContent = 'Username must contain at least 3 letters or numbers.';
    return;
  }
  const { data, error } = await supabaseClient.rpc('set_profile_username', { p_username: username });
  if (error) {
    elements.accountStatus.textContent = error.message;
  } else {
    elements.accountUsername.value = data;
    elements.accountStatus.textContent = 'Username saved.';
  }
});

supabaseClient.auth.onAuthStateChange(async (_event, session) => {
  currentUser = session?.user || null;
  document.querySelector('#account-menu').textContent = currentUser ? 'Account' : 'Sign in';
  if (currentUser) {
    const { data: profile } = await supabaseClient.from('profiles').select('username').eq('id', currentUser.id).maybeSingle();
    elements.accountUsername.value = profile?.username || '';
    await loadCloudData();
    elements.accountDialog.close();
    if (!realtimeChannel) {
      realtimeChannel = supabaseClient.channel('medication-sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'medications' }, () => loadCloudData())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'doses' }, () => loadCloudData())
        .subscribe();
    }
  } else if (realtimeChannel) {
    await supabaseClient.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
});

supabaseClient.auth.getSession().then(async ({ data }) => {
  currentUser = data.session?.user || null;
  document.querySelector('#account-menu').textContent = currentUser ? 'Account' : 'Sign in';
  if (currentUser) {
    const { data: profile } = await supabaseClient.from('profiles').select('username').eq('id', currentUser.id).maybeSingle();
    elements.accountUsername.value = profile?.username || '';
    loadCloudData();
  }
});

render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(console.warn));
}
