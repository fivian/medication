const USER_STORAGE_PREFIX = 'medication-record-user-v1:';
const USERNAME_STORAGE_PREFIX = 'medication-record-username-v1:';
const SYNC_STATE_PREFIX = 'medication-record-sync-v1:';
// How many hours before it is due a regular medication can be taken (orange Administer button).
const EARLY_WINDOW_HOURS = 2;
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
// Empty while signed out: nothing is loaded or saved until someone signs in.
let activeStorageKey = '';
// False until the saved sign-in session has been checked, so the sign-in screen doesn't
// flash up for someone who is already signed in.
let authReady = false;

// A view-only link looks like https://.../#view=<token>. The token stays in the URL hash so it
// is never sent to the web server. Viewers are never signed in as the owner: they read the
// owner's records through the get_shared_medications database function and cannot change them.
const viewToken = new URLSearchParams(window.location.hash.slice(1)).get('view') || '';
const isViewer = viewToken.length >= 32;
let viewerOwnerName = '';
let viewerLoadFailed = false;
let viewerLoading = isViewer;

function normalizeMedicationText(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

function normalizeUsername(value) {
  return String(value ?? '').replace(/[^A-Za-z0-9_-]/g, '').toLowerCase();
}

const starterMedications = [
  { name: 'Medication A', strength: '500 mg', quantity: '1 tablet' },
  { name: 'Medication B', strength: '20 mg', quantity: '1 tablet' },
  { name: 'Medication C', strength: '', quantity: '1 tablet' }
];

function isStarterMedication(medication) {
  return starterMedications.some(starter =>
    medication.name === starter.name &&
    normalizeMedicationText(medication.strength) === starter.strength &&
    normalizeMedicationText(medication.quantity) === starter.quantity &&
    (!medication.schedule || medication.schedule === 'as-needed') &&
    !medication.intervalHours
  );
}

const defaultData = {
  medications: [],
  doses: []
};

let data = { medications: [], doses: [] };
let selectedDate = new Date();
let historyDate = new Date();
let medicationFilter = 'regular';

const elements = {
  appTitle: document.querySelector('#app-title'),
  medicationList: document.querySelector('#medication-list'),
  medicationFilterButtons: document.querySelectorAll('[data-medication-filter]'),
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
  medicationIntervalLabel: document.querySelector('#medication-interval-label'),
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
  medicationToday: document.querySelector('#medication-today'),
  pages: document.querySelectorAll('.page[data-page]'),
  navButtons: document.querySelectorAll('.nav-button[data-page]'),
  historyPeriod: document.querySelector('#history-period'),
  dateHeader: document.querySelector('.date-header'),
  historyNextDay: document.querySelector('#history-next-day'),
  addMedication: document.querySelector('#add-medication'),
  viewerNotice: document.querySelector('#viewer-notice'),
  syncNotice: document.querySelector('#sync-notice'),
  accountMenu: document.querySelector('#account-menu'),
  viewLinkMenu: document.querySelector('#view-link-menu'),
  leaveViewer: document.querySelector('#leave-viewer'),
  syncNow: document.querySelector('#sync-now'),
  resetData: document.querySelector('#reset-data'),
  restore: document.querySelector('#restore'),
  viewLinkDialog: document.querySelector('#view-link-dialog'),
  viewLinkActive: document.querySelector('#view-link-active'),
  viewLinkInactive: document.querySelector('#view-link-inactive'),
  viewLinkUrl: document.querySelector('#view-link-url'),
  viewLinkStatus: document.querySelector('#view-link-status'),
  restoreFile: document.querySelector('#restore-file'),
  accountDialog: document.querySelector('#account-dialog'),
  accountForm: document.querySelector('#account-form'),
  accountEmail: document.querySelector('#account-email'),
  accountPassword: document.querySelector('#account-password'),
  accountStatus: document.querySelector('#account-status'),
  accountTitle: document.querySelector('#account-title'),
  accountIntro: document.querySelector('#account-intro'),
  closeAccount: document.querySelector('#close-account'),
  signOut: document.querySelector('#sign-out'),
  changePassword: document.querySelector('#change-password'),
  passwordDialog: document.querySelector('#password-dialog'),
  passwordForm: document.querySelector('#password-form'),
  newPassword: document.querySelector('#new-password'),
  confirmPassword: document.querySelector('#confirm-password'),
  passwordStatus: document.querySelector('#password-status'),
  savePassword: document.querySelector('#save-password'),
  signInSubmit: document.querySelector('#sign-in-submit'),
  createAccount: document.querySelector('#create-account'),
  rememberEmail: document.querySelector('#remember-email')
};

const rememberedEmail = localStorage.getItem(REMEMBER_EMAIL_KEY);
if (rememberedEmail) {
  elements.accountEmail.value = rememberedEmail;
  elements.rememberEmail.checked = true;
}

function loadData(storageKey) {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed.medications) && Array.isArray(parsed.doses)) {
        const starterIds = new Set(parsed.medications
          .filter(medication => isStarterMedication(medication) &&
            !parsed.doses.some(dose => dose.medicationId === medication.id))
          .map(medication => medication.id));
        if (starterIds.size) {
          parsed.medications = parsed.medications.filter(medication => !starterIds.has(medication.id));
          localStorage.setItem(storageKey, JSON.stringify(parsed));
        }
        return parsed;
      }
    }
  } catch (error) {
    console.warn('Could not load saved medication data.', error);
  }
  return defaultData;
}

function saveData() {
  if (isViewer) return;
  saveDataLocally();
  syncCloudData();
}

function activateUser(user) {
  const nextStorageKey = user ? `${USER_STORAGE_PREFIX}${user.id}` : '';
  if (nextStorageKey !== activeStorageKey) {
    saveDataLocally();
    activeStorageKey = nextStorageKey;
    data = user ? loadData(activeStorageKey) : { medications: [], doses: [] };
  }
  currentUser = user;
  authReady = true;
  document.querySelector('#account-menu').textContent = currentUser ? 'Account' : 'Sign in';
  render();
}

// Per-account sync bookkeeping, kept on this device:
// - synced*Ids: records this device knows are saved in the cloud. If one of these later
//   disappears from the cloud, it was deleted on another device, so it is dropped here too
//   instead of being uploaded again.
// - pending*Deletes: records deleted on this device that still need deleting in the cloud
//   (kept until the cloud delete succeeds, e.g. after being offline).
// Each medication and dose keeps updatedAt: when it was last created or changed (not when it
// was last uploaded). When this device and the cloud disagree, the more recent change wins.
function changedTime(isoTime) {
  const time = Date.parse(isoTime || '');
  return Number.isFinite(time) ? time : 0;
}

function syncStateKey() {
  return currentUser ? `${SYNC_STATE_PREFIX}${currentUser.id}` : '';
}

function loadSyncState() {
  const empty = { syncedMedicationIds: [], syncedDoseIds: [], pendingMedicationDeletes: [], pendingDoseDeletes: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(syncStateKey()) || 'null');
    return saved ? { ...empty, ...saved } : empty;
  } catch {
    return empty;
  }
}

function saveSyncState(state) {
  if (syncStateKey()) localStorage.setItem(syncStateKey(), JSON.stringify(state));
}

function queueCloudDelete({ medicationIds = [], doseIds = [] }) {
  if (!currentUser || isViewer) return;
  const state = loadSyncState();
  state.pendingMedicationDeletes = Array.from(new Set([...state.pendingMedicationDeletes, ...medicationIds]));
  state.pendingDoseDeletes = Array.from(new Set([...state.pendingDoseDeletes, ...doseIds]));
  saveSyncState(state);
}

// Syncs run one at a time, so an upload that started before a delete can't put the
// deleted record back in the cloud.
let syncQueue = Promise.resolve();
function syncCloudData() {
  syncQueue = syncQueue.then(performCloudSync).catch(error => console.warn('Sync failed.', error));
  return syncQueue;
}

// Sync errors are shown in a notice at the top of the app, not only logged, so a change that
// isn't reaching the cloud is never silent.
let syncProblem = '';
function setSyncProblem(message) {
  if (message === syncProblem) return;
  syncProblem = message;
  render();
}

async function performCloudSync() {
  if (!currentUser || isViewer) return;
  const userId = currentUser.id;
  const state = loadSyncState();
  const problems = [];
  const reportProblem = (text, error) => {
    console.warn(text, error);
    problems.push(`${text} ${error?.message || ''}`.trim());
  };

  // 1. Send deletes made on this device. Doses go first because they belong to medications.
  if (state.pendingDoseDeletes.length) {
    const { error } = await supabaseClient.from('doses').delete().eq('user_id', userId).in('id', state.pendingDoseDeletes);
    if (error) reportProblem('Could not delete doses from the cloud.', error);
    else state.pendingDoseDeletes = [];
  }
  if (state.pendingMedicationDeletes.length) {
    const { error } = await supabaseClient.from('medications').delete().eq('user_id', userId).in('id', state.pendingMedicationDeletes);
    if (error) reportProblem('Could not delete medications from the cloud.', error);
    else state.pendingMedicationDeletes = [];
  }
  saveSyncState(state);

  // 2. Find out what is in the cloud now. If that fails (e.g. offline), try again next time.
  const [
    { data: cloudMedications, error: medicationError },
    { data: cloudDoses, error: doseError },
    { data: deletedRecords, error: deletedError }
  ] = await Promise.all([
    supabaseClient.from('medications').select('id, updated_at').eq('user_id', userId),
    supabaseClient.from('doses').select('id, updated_at').eq('user_id', userId),
    supabaseClient.from('deleted_records').select('table_name, record_id').eq('user_id', userId)
  ]);
  if (currentUser?.id !== userId) return;
  if (medicationError || doseError) {
    console.warn('Could not check cloud medication data.', medicationError || doseError);
    // Offline is normal: changes stay on this device and are sent next time.
    if (navigator.onLine) setSyncProblem(`Could not reach the cloud. ${(medicationError || doseError).message || ''}`.trim());
    return;
  }
  // deleted_records only exists once supabase/deleted-records.sql has been run.
  if (deletedError) console.warn('Could not check deleted records.', deletedError);
  const cloudMedicationIds = new Set(cloudMedications.map(row => row.id));
  const cloudDoseIds = new Set(cloudDoses.map(row => row.id));
  const cloudMedicationChanged = new Map(cloudMedications.map(row => [row.id, changedTime(row.updated_at)]));
  const cloudDoseChanged = new Map(cloudDoses.map(row => [row.id, changedTime(row.updated_at)]));
  const deletedMedicationIds = new Set((deletedRecords || [])
    .filter(row => row.table_name === 'medications').map(row => row.record_id));
  const deletedDoseIds = new Set((deletedRecords || [])
    .filter(row => row.table_name === 'doses').map(row => row.record_id));

  // 3. Drop records that were deleted on another device: ones recorded as deleted in the
  //    cloud, and ones this device had synced before that are no longer in the cloud.
  const syncedMedicationIds = new Set(state.syncedMedicationIds);
  const syncedDoseIds = new Set(state.syncedDoseIds);
  const keptMedications = data.medications.filter(medication =>
    !deletedMedicationIds.has(String(medication.id)) &&
    (cloudMedicationIds.has(medication.id) || !syncedMedicationIds.has(medication.id)));
  const keptMedicationIds = new Set(keptMedications.map(medication => medication.id));
  const droppedMedicationIds = new Set(data.medications
    .filter(medication => !keptMedicationIds.has(medication.id)).map(medication => medication.id));
  const keptDoses = data.doses.filter(dose =>
    !deletedDoseIds.has(String(dose.id)) &&
    !droppedMedicationIds.has(dose.medicationId) &&
    (cloudDoseIds.has(dose.id) || !syncedDoseIds.has(dose.id)));
  if (keptMedications.length !== data.medications.length || keptDoses.length !== data.doses.length) {
    data = { medications: keptMedications, doses: keptDoses };
    saveDataLocally();
    render();
  }

  // 4. Upload records that are new, or that were changed on this device more recently than
  //    the cloud copy. Uploading everything would let a device with an out-of-date copy
  //    overwrite changes made elsewhere. Upserting never deletes anything in the cloud.
  const needsUpload = (record, cloudChanged) =>
    !cloudChanged.has(record.id) || changedTime(record.updatedAt) > cloudChanged.get(record.id);
  const medications = data.medications
    .filter(medication => needsUpload(medication, cloudMedicationChanged))
    .map(medication => ({
      id: medication.id,
      user_id: currentUser.id,
      name: normalizeMedicationText(medication.name),
      strength: normalizeMedicationText(medication.strength),
      quantity: normalizeMedicationText(medication.quantity),
      schedule: medication.schedule || 'as-needed',
      interval_hours: Number(medication.intervalHours) || null,
      updated_at: medication.updatedAt || new Date().toISOString()
    }));
  const doses = data.doses
    .filter(dose => needsUpload(dose, cloudDoseChanged))
    .map(dose => ({
      id: dose.id,
      user_id: currentUser.id,
      medication_id: dose.medicationId,
      dose_date: dose.date,
      dose_time: dose.time,
      updated_at: dose.updatedAt || new Date().toISOString()
    }));

  if (medications.length) {
    const { error } = await supabaseClient.from('medications').upsert(medications);
    if (error) reportProblem('Could not save medications to the cloud.', error);
    else medications.forEach(row => cloudMedicationIds.add(row.id));
  }
  if (doses.length) {
    const { error } = await supabaseClient.from('doses').upsert(doses);
    if (error) reportProblem('Could not save doses to the cloud.', error);
    else doses.forEach(row => cloudDoseIds.add(row.id));
  }

  if (currentUser?.id !== userId) return;
  setSyncProblem(problems.join(' '));
  const latestState = loadSyncState();
  latestState.syncedMedicationIds = Array.from(cloudMedicationIds);
  latestState.syncedDoseIds = Array.from(cloudDoseIds);
  saveSyncState(latestState);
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
  if (!currentUser || isViewer) return;
  const userId = currentUser.id;

  const [{ data: medications, error: medicationError }, { data: doses, error: doseError }] = await Promise.all([
    supabaseClient.from('medications').select('*').eq('user_id', userId).order('name'),
    supabaseClient.from('doses').select('*').eq('user_id', userId)
  ]);

  if (currentUser?.id !== userId) return;
  if (medicationError || doseError) {
    console.warn('Could not load cloud medication data.', medicationError || doseError);
    return;
  }

  const starterCloudIds = new Set((medications || [])
    .filter(medication => isStarterMedication({
      ...medication,
      intervalHours: medication.interval_hours
    }) && !(doses || []).some(dose => dose.medication_id === medication.id))
    .map(medication => medication.id));
  const cloudMedications = (medications || []).filter(medication => !starterCloudIds.has(medication.id));

  if (starterCloudIds.size) {
    const { error } = await supabaseClient.from('medications')
      .delete()
      .eq('user_id', currentUser.id)
      .in('id', Array.from(starterCloudIds));
    if (error) console.warn('Could not remove starter medications from cloud data.', error);
  }

  // Skip records deleted on this device whose cloud delete hasn't gone through yet.
  const { pendingMedicationDeletes, pendingDoseDeletes } = loadSyncState();
  const pendingMedicationIds = new Set(pendingMedicationDeletes);
  const pendingDoseIds = new Set(pendingDoseDeletes);

  if (cloudMedications.length || (doses || []).length) {
    const mergedMedications = new Map(data.medications.map(medication => [medication.id, medication]));
    // Keep this device's copy if it was changed more recently than the cloud copy
    // (e.g. edited here and not uploaded yet).
    const localIsNewer = (local, cloudRow) =>
      local && changedTime(local.updatedAt) > changedTime(cloudRow.updated_at);
    for (const medication of cloudMedications) {
      if (pendingMedicationIds.has(medication.id)) continue;
      if (localIsNewer(mergedMedications.get(medication.id), medication)) continue;
      mergedMedications.set(medication.id, {
        id: medication.id,
        name: normalizeMedicationText(medication.name),
        strength: normalizeMedicationText(medication.strength),
        quantity: normalizeMedicationText(medication.quantity),
        schedule: medication.schedule || 'as-needed',
        intervalHours: medication.interval_hours || null,
        updatedAt: medication.updated_at || null
      });
    }

    const mergedDoses = new Map(data.doses.map(dose => [dose.id, dose]));
    for (const dose of doses || []) {
      if (pendingDoseIds.has(dose.id)) continue;
      if (localIsNewer(mergedDoses.get(dose.id), dose)) continue;
      mergedDoses.set(dose.id, {
        id: dose.id,
        medicationId: dose.medication_id,
        date: dose.dose_date,
        time: dose.dose_time,
        updatedAt: dose.updated_at || null
      });
    }

    data = {
      medications: Array.from(mergedMedications.values()),
      doses: Array.from(mergedDoses.values())
    };
    await syncCloudData();
  } else {
    await syncCloudData();
  }
  saveDataLocally();
  render();
}

function saveDataLocally() {
  if (isViewer || !activeStorageKey) return;
  localStorage.setItem(activeStorageKey, JSON.stringify(data));
}

async function loadViewerData() {
  const { data: shared, error } = await supabaseClient.rpc('get_shared_medications', { p_token: viewToken });
  viewerLoading = false;
  if (error || !shared) {
    if (error) console.warn('Could not load shared medication data.', error);
    viewerLoadFailed = true;
    data = { medications: [], doses: [] };
    render();
    return;
  }

  viewerLoadFailed = false;
  viewerOwnerName = String(shared.owner || '');
  data = {
    medications: (shared.medications || []).map(medication => ({
      id: medication.id,
      name: normalizeMedicationText(medication.name),
      strength: normalizeMedicationText(medication.strength),
      quantity: normalizeMedicationText(medication.quantity),
      schedule: medication.schedule || 'as-needed',
      intervalHours: medication.interval_hours || null
    })),
    doses: (shared.doses || []).map(dose => ({
      id: dose.id,
      medicationId: dose.medication_id,
      date: dose.dose_date,
      time: dose.dose_time
    }))
  };
  render();
}

function viewLinkUrl(token) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = `view=${token}`;
  return url.toString();
}

function showViewLink(token, status = '') {
  elements.viewLinkActive.hidden = !token;
  elements.viewLinkInactive.hidden = Boolean(token);
  elements.viewLinkUrl.value = token ? viewLinkUrl(token) : '';
  elements.viewLinkStatus.textContent = status;
}

function viewLinkErrorText(error) {
  return `Sharing isn't available yet. Check that supabase/view-links.sql has been run in Supabase. (${error.message})`;
}

async function loadViewLink() {
  if (!currentUser) return;
  elements.viewLinkActive.hidden = true;
  elements.viewLinkInactive.hidden = true;
  elements.viewLinkStatus.textContent = 'Loading...';
  const { data: row, error } = await supabaseClient
    .from('view_links')
    .select('token')
    .eq('owner_user_id', currentUser.id)
    .maybeSingle();
  if (error) {
    elements.viewLinkStatus.textContent = viewLinkErrorText(error);
    return;
  }
  showViewLink(row?.token || '');
}

async function createViewLink(status) {
  elements.viewLinkStatus.textContent = 'Creating link...';
  const { data: token, error } = await supabaseClient.rpc('create_view_link');
  if (error || !token) {
    elements.viewLinkStatus.textContent = error ? viewLinkErrorText(error) : 'Could not create a link.';
    return;
  }
  showViewLink(token, status);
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
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const relativeDay = localDateKey(date) === localDateKey(new Date())
    ? 'Today'
    : localDateKey(date) === localDateKey(yesterday) ? 'Yesterday' : '';
  const weekday = date.toLocaleDateString(undefined, { weekday: 'long' });
  const fullDate = date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

  // Today and Yesterday: large "Today", with the weekday and date underneath.
  // Earlier days: weekday above, date as the main line.
  elements.dateHeader.classList.toggle('is-relative', Boolean(relativeDay));
  elements.dayName.textContent = relativeDay || weekday;
  elements.selectedDate.textContent = relativeDay ? `${weekday} ${fullDate}` : fullDate;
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

// "Up to N times in 24 hours" schedules are stored as e.g. 'up-to-3-daily', with
// intervalHours as the minimum gap between doses. Returns N, or 0 for other schedules.
function maxDosesPer24Hours(schedule) {
  const match = /^up-to-(\d+)-daily$/.exec(schedule || '');
  return match ? Number(match[1]) : 0;
}

function defaultIntervalHours(schedule) {
  if (schedule === 'once-daily') return 24;
  if (schedule === 'morning-evening') return 12;
  if (schedule === 'interval') return 4;
  if (maxDosesPer24Hours(schedule)) return 6;
  return 1;
}

function scheduleLabel(medication) {
  if (medication.schedule === 'once-daily') return 'Regular · once daily';
  if (medication.schedule === 'morning-evening') return 'Regular · morning and evening';
  if (medication.schedule === 'interval') return `Regular · every ${medication.intervalHours || 4} hours`;
  const maxDoses = maxDosesPer24Hours(medication.schedule);
  if (maxDoses) return `Regular · up to ${maxDoses} times in 24 hours`;
  return 'As needed · max. frequency applies';
}

// Up to N doses in any 24 hours, at least intervalHours apart. Both are safety limits, so
// there is no early window: the next dose is allowed once both are met.
function maxPerDayTimingStatus(medication, maxDoses) {
  const intervalHours = Number(medication.intervalHours) || defaultIntervalHours(medication.schedule);
  const now = Date.now();
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const doseTimes = data.doses
    .filter(dose => dose.medicationId === medication.id)
    .map(dose => parseDateTime(dose.date, dose.time).getTime())
    .sort((a, b) => a - b);
  const recentTimes = doseTimes.filter(time => time > dayAgo && time <= now);
  const latestTime = doseTimes.at(-1);

  // The next dose is allowed when the minimum gap has passed and, if N doses have been
  // taken in the last 24 hours, when the earliest of those N is more than 24 hours old.
  let availableAt = latestTime === undefined ? 0 : latestTime + intervalHours * 60 * 60 * 1000;
  if (recentTimes.length >= maxDoses) {
    availableAt = Math.max(availableAt, recentTimes[recentTimes.length - maxDoses] + 24 * 60 * 60 * 1000);
  }
  const remainingMinutes = Math.max(0, Math.ceil((availableAt - now) / 60000));
  const countText = `${recentTimes.length} of ${maxDoses} in the last 24 hours`;

  return {
    intervalHours,
    remainingMinutes,
    isDue: remainingMinutes === 0,
    isEarly: false,
    isTooSoon: remainingMinutes > 0,
    doseCountText: countText,
    label: remainingMinutes > 0 ? `Available from ${whenText(new Date(availableAt))}` : 'Due'
  };
}

function doseTimingStatus(medication) {
  const maxDoses = maxDosesPer24Hours(medication.schedule);
  if (maxDoses) return maxPerDayTimingStatus(medication, maxDoses);
  const isAsNeeded = medication.schedule === 'as-needed';
  const intervalHours = Number(medication.intervalHours) || defaultIntervalHours(medication.schedule);
  const latest = latestDose(medication.id);
  if (!latest) {
    return {
      intervalHours,
      remainingMinutes: 0,
      isDue: !isAsNeeded,
      isEarly: false,
      isTooSoon: false,
      label: isAsNeeded ? 'Available when needed' : 'Due'
    };
  }

  const latestDoseTime = parseDateTime(latest.date, latest.time);
  const dueAt = new Date(latestDoseTime.getTime() + intervalHours * 60 * 60 * 1000);
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - latestDoseTime.getTime()) / 60000));
  const remainingMinutes = Math.max(0, Math.ceil(intervalHours * 60 - elapsedMinutes));
  // Regular medications can be taken up to EARLY_WINDOW_HOURS before they are due, because
  // waking and bed times vary. As-needed intervals are a safety minimum, so they never can.
  const isEarly = !isAsNeeded && remainingMinutes > 0 && remainingMinutes <= EARLY_WINDOW_HOURS * 60;
  const isTooSoon = remainingMinutes > 0 && !isEarly;

  let label;
  if (remainingMinutes === 0) label = isAsNeeded ? 'Available when needed' : 'Due';
  else if (isAsNeeded) label = `Available from ${whenText(dueAt)}`;
  else if (isEarly) label = `Due ${whenText(dueAt)} · OK to take now`;
  else {
    const earlyAt = new Date(dueAt.getTime() - EARLY_WINDOW_HOURS * 60 * 60 * 1000);
    label = `Due ${whenText(dueAt)} · can take from ${whenText(earlyAt)}`;
  }

  return {
    intervalHours,
    remainingMinutes,
    isDue: !isAsNeeded && remainingMinutes === 0,
    isEarly,
    isTooSoon,
    label
  };
}

// "14:00", "tomorrow, 14:00" or "18 Dec, 14:00".
function whenText(availableAt) {
  const time = availableAt.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const availableDate = localDateKey(availableAt);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  if (availableDate === localDateKey(today)) return time;
  if (availableDate === localDateKey(tomorrow)) return `tomorrow, ${time}`;
  const date = availableAt.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `${date}, ${time}`;
}

function updateUserIdentity() {
  if (isViewer) {
    elements.appTitle.textContent = viewerOwnerName ? `Medication - ${viewerOwnerName}` : 'Medication';
    return;
  }
  const savedUsername = currentUser
    ? localStorage.getItem(`${USERNAME_STORAGE_PREFIX}${currentUser.id}`)
    : '';
  if (!currentUser) {
    elements.appTitle.textContent = 'My Medication';
    return;
  }
  const username = normalizeUsername(savedUsername || currentUser.user_metadata?.username || currentUser.email?.split('@')[0]) || 'User';
  elements.appTitle.textContent = `My Medication - ${username}`;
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
  // Until sign-in is known, show nothing; signed out, show only the sign-in screen.
  document.body.classList.toggle('auth-checking', !authReady && !isViewer);
  document.body.classList.toggle('signed-out', isSignedOut());
  if (isSignedOut()) showSignInScreen();
  updateUserIdentity();
  elements.viewerNotice.hidden = !isViewer;
  const showSyncProblem = Boolean(syncProblem && currentUser && !isViewer);
  elements.syncNotice.hidden = !showSyncProblem;
  elements.syncNotice.textContent = showSyncProblem
    ? `Changes aren't reaching the cloud, so other devices won't see them. They're kept on this device and will be sent again. (${syncProblem})`
    : '';
  elements.addMedication.hidden = isViewer;
  elements.accountMenu.hidden = isViewer;
  elements.viewLinkMenu.hidden = isViewer;
  elements.leaveViewer.hidden = !isViewer;
  elements.syncNow.textContent = isViewer ? 'Refresh' : 'Sync now';
  elements.resetData.hidden = isViewer;
  elements.signOut.hidden = isViewer || !currentUser;
  elements.restore.hidden = isViewer;

  const dateKey = localDateKey(selectedDate);
  formatDateHeading(selectedDate);
  const todayKey = localDateKey(new Date());
  const now = Date.now();
  const historyDateKey = localDateKey(historyDate);
  const historyIsToday = historyDateKey === todayKey;
  const historyDoses = data.doses
    .map(dose => ({ dose, timestamp: parseDateTime(dose.date, dose.time).getTime() }))
    .filter(({ dose, timestamp }) => historyIsToday
      ? timestamp > now - 24 * 60 * 60 * 1000 && timestamp <= now
      : dose.date === historyDateKey)
    .sort((a, b) => b.timestamp - a.timestamp);
  const historyDateLabel = historyDate.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  elements.historyPeriod.textContent = historyIsToday ? 'Past 24 hours' : historyDateLabel;
  elements.historyNextDay.disabled = historyIsToday;
  elements.todayButton.hidden = historyIsToday;
  elements.medicationToday.hidden = dateKey === todayKey;
  elements.medicationFilterButtons.forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.medicationFilter === medicationFilter));
  });

  const visibleMedications = data.medications.filter(medication =>
    medicationFilter === 'as-needed'
      ? medication.schedule === 'as-needed'
      : medication.schedule !== 'as-needed'
  );
  const medications = visibleMedications.map((medication, originalIndex) => ({
    medication,
    timing: doseTimingStatus(medication),
    originalIndex
  }));
  if (dateKey === todayKey) {
    medications.sort((a, b) => {
      // Regular: due, then OK to take early, then too soon (soonest first), then the rest.
      const rank = timing => medicationFilter === 'as-needed'
        ? timing.isTooSoon ? 1 : 0
        : timing.isDue ? 0 : timing.isEarly ? 1 : timing.isTooSoon ? 2 : 3;
      const aRank = rank(a.timing);
      const bRank = rank(b.timing);
      return aRank - bRank ||
        (a.timing.remainingMinutes - b.timing.remainingMinutes) ||
        a.originalIndex - b.originalIndex;
    });
  }

  elements.medicationList.innerHTML = medications.length
    ? medications.map(({ medication, timing }) => {
        const medicationDoses = dosesForDate(dateKey).filter(dose => dose.medicationId === medication.id);
        const intervalWarning = dateKey === todayKey && timing.isTooSoon;
        const doseDue = dateKey === todayKey && timing.isDue;
        const doseEarly = dateKey === todayKey && timing.isEarly;
        // Only once daily / morning and evening / every few hours have a target interval;
        // as-needed and "up to N times in 24 hours" intervals are a minimum.
        const hasTargetInterval = medication.schedule !== 'as-needed' && !maxDosesPer24Hours(medication.schedule);
        const lastTaken = dateKey === todayKey
          ? elapsedSinceDose(medication.id)
          : medicationDoses.at(-1)?.time || lastTakenText(medication.id);

        return `<article class="medication-row${doseDue ? ' dose-due' : ''}${doseEarly ? ' dose-early' : ''}${intervalWarning ? ' interval-warning' : ''}">
          <div class="medication-heading">
            <h3>${isViewer
              ? escapeHtml(medication.name)
              : `<button class="text-button medication-edit-button" type="button" data-edit-medication="${medication.id}" title="Edit medication">${escapeHtml(medication.name)}</button>`}</h3>
          </div>
          <div class="medication-footer">
            <div class="medication-info">
            ${medication.strength ? `<p class="medication-details"><strong>Strength:</strong> ${escapeHtml(medication.strength)}</p>` : ''}
            ${medication.quantity ? `<p class="medication-details"><strong>Quantity:</strong> ${escapeHtml(medication.quantity)}</p>` : ''}
              <p class="schedule-label">${escapeHtml(scheduleLabel(medication))}</p>
              <p class="dose-status${doseDue ? ' due' : ''}${intervalWarning ? ' interval-warning' : ''}">${escapeHtml(timing.label)}</p>
              <p class="minimum-interval">${hasTargetInterval ? 'Time between doses' : 'Min. time between doses'}: <strong>${timing.intervalHours} hour${timing.intervalHours === 1 ? '' : 's'}</strong></p>
              ${timing.doseCountText ? `<p class="minimum-interval">Doses: <strong>${escapeHtml(timing.doseCountText)}</strong></p>` : ''}
              <p class="last-taken">Last administered: <strong>${escapeHtml(lastTaken)}</strong></p>
              ${dateKey === todayKey && medicationDoses.length ? `<p class="dose-count">${medicationDoses.length} administration${medicationDoses.length === 1 ? '' : 's'} today</p>` : ''}
            </div>
            ${isViewer ? `<div class="medication-action">
              <button class="record-button${dateKey === todayKey ? ' viewer-state' : ''}" type="button" disabled title="View only" aria-label="${escapeHtml(medication.name)}: ${intervalWarning ? 'not available yet' : 'OK to take'} (view only)">
                Administer
              </button>
            </div>` : `<div class="medication-action">
              <button class="record-button${intervalWarning ? ' interval-warning' : ''}" type="button" data-record="${medication.id}"${dateKey === todayKey ? '' : ' disabled title="Doses can only be administered today"'} aria-label="Record ${escapeHtml(medication.name)}${intervalWarning ? ', min. interval has not elapsed' : ''}${doseEarly ? ', due soon' : ''}">
                Administer
              </button>
            </div>`}
          </div>
        </article>`;
      }).join('')
      : viewerLoading
        ? '<p class="empty-state">Loading shared records...</p>'
      : viewerLoadFailed
        ? '<p class="empty-state">This view-only link isn\'t working. It may have been turned off or replaced with a new one. Ask the person who shared it for a new link.</p>'
      : data.medications.length
        ? `<p class="empty-state">No ${medicationFilter === 'as-needed' ? 'as-needed' : 'regular'} medications added yet.</p>`
        : '<p class="empty-state">No medications added yet.</p>';

  elements.historyList.innerHTML = historyDoses.length
    ? historyDoses.map(({ dose }) => {
        const medication = data.medications.find(item => item.id === dose.medicationId);
        const details = medication ? [medication.strength, medication.quantity].filter(Boolean).join(' · ') : '';
        const doseDateTime = parseDateTime(dose.date, dose.time);
        const displayDate = doseDateTime.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' });
        const displayTime = doseDateTime.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
        return `<article class="history-row${isViewer ? ' view-only' : ''}">
          <time datetime="${escapeHtml(`${dose.date}T${dose.time}`)}">${escapeHtml(`${displayDate} ${displayTime}`)}</time>
          <p>${escapeHtml(medicationName(dose.medicationId))}${details ? `<small>${escapeHtml(details)}</small>` : ''}</p>
          ${isViewer ? '' : `<button type="button" data-edit-dose="${dose.id}" aria-label="Edit or delete entry">•••</button>`}
        </article>`;
      }).join('')
    : `<p class="empty-state">${historyIsToday
        ? 'No medication recorded in the past 24 hours.'
        : `No medication recorded on ${escapeHtml(historyDateLabel)}.`}</p>`;
}

function openMedicationDialog(medicationId = '') {
  const medication = data.medications.find(item => item.id === medicationId);
  elements.medicationId.value = medication?.id || '';
  elements.medicationName.value = medication?.name || '';
  elements.medicationStrength.value = medication?.strength || '';
  elements.medicationQuantity.value = medication?.quantity || '';
  elements.medicationSchedule.value = medication?.schedule || 'as-needed';
  elements.medicationInterval.value = medication?.intervalHours ?? defaultIntervalHours(elements.medicationSchedule.value);
  updateIntervalLabel();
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

elements.addMedication.addEventListener('click', () => {
  if (!isViewer) openMedicationDialog();
});

elements.medicationFilterButtons.forEach(button => {
  button.addEventListener('click', () => {
    medicationFilter = button.dataset.medicationFilter;
    render();
  });
});

function updateIntervalLabel() {
  const schedule = elements.medicationSchedule.value;
  elements.medicationIntervalLabel.textContent = schedule === 'as-needed'
    ? 'Min. time between doses (hours)'
    : maxDosesPer24Hours(schedule)
      ? `Min. time between doses (hours; never more than ${maxDosesPer24Hours(schedule)} in any 24 hours)`
      : `Time between doses (hours; can be taken up to ${EARLY_WINDOW_HOURS} hours early)`;
}

elements.medicationSchedule.addEventListener('change', () => {
  elements.medicationInterval.value = defaultIntervalHours(elements.medicationSchedule.value);
  updateIntervalLabel();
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
    intervalHours: elements.medicationInterval.value ? Number(elements.medicationInterval.value) : null,
    updatedAt: new Date().toISOString()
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
  queueCloudDelete({
    medicationIds: [id],
    doseIds: data.doses.filter(dose => dose.medicationId === id).map(dose => dose.id)
  });
  data.medications = data.medications.filter(item => item.id !== id);
  data.doses = data.doses.filter(dose => dose.medicationId !== id);
  saveData();
  elements.medicationDialog.close();
  render();
});

elements.medicationList.addEventListener('click', event => {
  if (isViewer) return;
  const editButton = event.target.closest('[data-edit-medication]');
  if (editButton) openMedicationDialog(editButton.dataset.editMedication);

  const recordButton = event.target.closest('[data-record]');
  if (recordButton && !recordButton.disabled) {
    const medicationId = recordButton.dataset.record;
    const now = new Date();
    const dateKey = localDateKey(now);
    if (localDateKey(selectedDate) !== dateKey) return;
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    data.doses.push({ id: crypto.randomUUID(), medicationId, date: dateKey, time, updatedAt: now.toISOString() });
    saveData();
    render();
  }
});

elements.historyList.addEventListener('click', event => {
  if (isViewer) return;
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
    time: elements.doseTime.value,
    updatedAt: new Date().toISOString()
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
  queueCloudDelete({ doseIds: [elements.doseId.value] });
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
elements.todayButton.addEventListener('click', () => {
  historyDate = new Date();
  render();
});
elements.medicationToday.addEventListener('click', () => {
  selectedDate = new Date();
  render();
});
document.querySelector('#history-previous-day').addEventListener('click', () => {
  historyDate.setDate(historyDate.getDate() - 1);
  render();
});
elements.historyNextDay.addEventListener('click', () => {
  const next = new Date(historyDate);
  next.setDate(next.getDate() + 1);
  if (localDateKey(next) <= localDateKey(new Date())) {
    historyDate = next;
    render();
  }
});

// Tabs: each .nav-button[data-page] shows the .page with the same data-page. To add a tab,
// add a nav button and a page with a new data-page name. The last tab is remembered on this
// device (a convenience only).
const PAGE_STORAGE_KEY = 'medication-page';

function showPage(name) {
  const exists = Array.from(elements.pages).some(page => page.dataset.page === name);
  const pageName = exists ? name : elements.pages[0].dataset.page;
  elements.pages.forEach(page => { page.hidden = page.dataset.page !== pageName; });
  elements.navButtons.forEach(button => {
    const active = button.dataset.page === pageName;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  try { localStorage.setItem(PAGE_STORAGE_KEY, pageName); } catch {}
}

elements.navButtons.forEach(button => {
  button.addEventListener('click', () => {
    showPage(button.dataset.page);
    window.scrollTo({ top: 0 });
  });
});

try { showPage(localStorage.getItem(PAGE_STORAGE_KEY) || 'medication'); } catch { showPage('medication'); }

elements.menuButton.addEventListener('click', () => {
  const isOpen = elements.menuButton.getAttribute('aria-expanded') === 'true';
  elements.menuButton.setAttribute('aria-expanded', String(!isOpen));
  elements.menu.hidden = isOpen;
});

document.querySelector('#export-csv').addEventListener('click', () => {
  elements.menu.hidden = true;
  if (!currentUser && !isViewer) return;
  elements.menuButton.setAttribute('aria-expanded', 'false');
  const rows = [['Date', 'Time', 'Medication', 'Strength', 'Quantity']];
  [...data.doses].sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)).forEach(dose => {
    const medication = data.medications.find(item => item.id === dose.medicationId);
    rows.push([dose.date, dose.time, medication?.name || 'Unknown', medication?.strength || '', medication?.quantity || '']);
  });
  const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
  downloadFile(csv, `medication-record-${localDateKey(new Date())}.csv`, 'text/csv;charset=utf-8');
});

elements.syncNow.addEventListener('click', async () => {
  elements.menu.hidden = true;
  elements.menuButton.setAttribute('aria-expanded', 'false');
  if (isViewer) await loadViewerData();
  else await syncNow();
});

elements.resetData.addEventListener('click', async () => {
  if (isViewer || !currentUser) return;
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
  if (!currentUser && !isViewer) return;
  downloadFile(JSON.stringify(data, null, 2), `medication-backup-${localDateKey(new Date())}.json`, 'application/json');
});

elements.restore.addEventListener('click', () => {
  elements.menu.hidden = true;
  if (!isViewer && currentUser) elements.restoreFile.click();
});

elements.restoreFile.addEventListener('change', async () => {
  const file = elements.restoreFile.files[0];
  if (!file || isViewer || !currentUser) return;
  try {
    const restored = JSON.parse(await file.text());
    if (!Array.isArray(restored.medications) || !Array.isArray(restored.doses)) throw new Error('Invalid backup');
    if (!confirm('Restore this backup? It will replace the current medication data.')) return;
    // Restored records count as changed now, so they replace the cloud copies.
    const restoredAt = new Date().toISOString();
    data = {
      medications: restored.medications.map(medication => ({
        id: medication.id,
        name: normalizeMedicationText(medication.name),
        strength: normalizeMedicationText(medication.strength),
        quantity: normalizeMedicationText(medication.quantity),
        schedule: medication.schedule || 'as-needed',
        intervalHours: medication.intervalHours || null,
        updatedAt: restoredAt
      })),
      doses: restored.doses.map(dose => ({ ...dose, updatedAt: restoredAt }))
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

function isSignedOut() {
  return authReady && !currentUser && !isViewer;
}

function setAccountDialogMode() {
  elements.accountStatus.textContent = currentUser ? currentUser.email : '';
  elements.accountTitle.textContent = currentUser ? 'Account' : 'Sign in';
  elements.accountIntro.hidden = Boolean(currentUser);
  elements.closeAccount.hidden = !currentUser;
  elements.changePassword.hidden = !currentUser;
  elements.signInSubmit.hidden = Boolean(currentUser);
  elements.createAccount.hidden = Boolean(currentUser);
}

// Signed out, the app shows only the sign-in / create account screen, which can't be closed.
function showSignInScreen() {
  if (elements.accountDialog.open && elements.accountTitle.textContent === 'Sign in') return;
  setAccountDialogMode();
  if (!elements.accountDialog.open) elements.accountDialog.showModal();
  window.setTimeout(() => elements.accountEmail.focus(), 0);
}

document.querySelector('#account-menu').addEventListener('click', () => {
  elements.menu.hidden = true;
  setAccountDialogMode();
  if (!currentUser) window.setTimeout(() => elements.accountEmail.focus(), 0);
});

elements.closeAccount.addEventListener('click', () => {
  if (!isSignedOut()) elements.accountDialog.close();
});
// Escape would close the dialog; don't allow that on the sign-in screen.
elements.accountDialog.addEventListener('cancel', event => {
  if (isSignedOut()) event.preventDefault();
});

elements.viewLinkMenu.addEventListener('click', async () => {
  elements.menu.hidden = true;
  elements.menuButton.setAttribute('aria-expanded', 'false');
  if (isViewer) return;
  if (!currentUser) {
    // Opens and resets the sign-in dialog, the same as choosing "Sign in" from the menu.
    document.querySelector('#account-menu').click();
    elements.accountStatus.textContent = 'Sign in first. A view-only link shares the records saved to your account.';
    return;
  }
  elements.viewLinkDialog.showModal();
  await loadViewLink();
});
document.querySelector('#close-view-link').addEventListener('click', () => elements.viewLinkDialog.close());
document.querySelector('#create-view-link').addEventListener('click', () =>
  createViewLink('Link created. Copy it and send it to the people who should be able to view your records.'));
document.querySelector('#new-view-link').addEventListener('click', async () => {
  if (!confirm('Make a new link? The current link will stop working, so anyone who should still have access will need the new one.')) return;
  await createViewLink('New link created. The old link no longer works.');
});
document.querySelector('#turn-off-view-link').addEventListener('click', async () => {
  if (!currentUser) return;
  if (!confirm('Turn off your view-only link? Nobody will be able to use it to see your records.')) return;
  const { error } = await supabaseClient.from('view_links').delete().eq('owner_user_id', currentUser.id);
  if (error) {
    elements.viewLinkStatus.textContent = viewLinkErrorText(error);
    return;
  }
  showViewLink('', 'Link turned off. Nobody can view your records with it now.');
});
document.querySelector('#copy-view-link').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(elements.viewLinkUrl.value);
    elements.viewLinkStatus.textContent = 'Link copied.';
  } catch {
    elements.viewLinkUrl.select();
    elements.viewLinkStatus.textContent = 'Select the link above and copy it.';
  }
});

elements.leaveViewer.addEventListener('click', () => {
  window.location.replace(window.location.pathname);
});

document.querySelector('#password-toggle').addEventListener('click', event => {
  const passwordInput = document.querySelector('#account-password');
  const showPassword = passwordInput.type === 'password';
  passwordInput.type = showPassword ? 'text' : 'password';
  event.currentTarget.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
  event.currentTarget.setAttribute('title', showPassword ? 'Hide password' : 'Show password');
  event.currentTarget.setAttribute('aria-pressed', String(showPassword));
});
document.querySelector('#medication-dialog [aria-label="Close"]').addEventListener('click', () => elements.medicationDialog.close());
document.querySelector('#dose-dialog [aria-label="Close"]').addEventListener('click', () => elements.doseDialog.close());

elements.createAccount.addEventListener('click', async () => {
  const email = elements.accountEmail.value.trim();
  if (!email.includes('@')) {
    elements.accountStatus.textContent = 'Enter your email address to create an account.';
    elements.accountEmail.focus();
    return;
  }

  const username = normalizeUsername(email.split('@')[0]);
  elements.accountStatus.textContent = 'Creating account...';
  const { data: authData, error } = await supabaseClient.auth.signUp({
    email,
    password: elements.accountPassword.value,
    options: { data: { username } }
  });
  if (error) {
    elements.accountStatus.textContent = error.message;
    return;
  }

  if (elements.rememberEmail.checked) localStorage.setItem(REMEMBER_EMAIL_KEY, email);
  else localStorage.removeItem(REMEMBER_EMAIL_KEY);

  if (authData.session) {
    await supabaseClient.rpc('set_profile_username', { p_username: username });
    elements.accountStatus.textContent = 'Account created. Your medication data will now sync.';
  } else {
    elements.accountStatus.textContent = 'Check your email to confirm your account.';
  }
});

elements.accountForm.addEventListener('submit', async event => {
  event.preventDefault();
  elements.accountStatus.textContent = 'Signing in...';
  const identifier = elements.accountEmail.value.trim();
  let email = identifier;

  if (!identifier.includes('@')) {
    const { data: resolvedEmail, error: resolutionError } = await supabaseClient.rpc('resolve_login_identifier', {
      p_identifier: identifier
    });
    if (resolutionError || !resolvedEmail) {
      elements.accountStatus.textContent = 'Username not found.';
      return;
    }
    email = resolvedEmail;
  }

  const { data: signInData, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password: elements.accountPassword.value
  });
  if (error) {
    elements.accountStatus.textContent = error.message;
  } else {
    if (!identifier.includes('@') && signInData.user) {
      const username = normalizeUsername(identifier);
      if (username) {
        localStorage.setItem(`${USERNAME_STORAGE_PREFIX}${signInData.user.id}`, username);
        if (currentUser?.id === signInData.user.id) updateUserIdentity();
      }
    }
    if (elements.rememberEmail.checked) localStorage.setItem(REMEMBER_EMAIL_KEY, email);
    else localStorage.removeItem(REMEMBER_EMAIL_KEY);
  }
});

elements.signOut.addEventListener('click', async () => {
  elements.menu.hidden = true;
  elements.menuButton.setAttribute('aria-expanded', 'false');
  await supabaseClient.auth.signOut();
});

elements.changePassword.addEventListener('click', () => {
  if (!currentUser || isViewer) return;
  elements.accountDialog.close();
  elements.passwordForm.reset();
  elements.passwordStatus.textContent = '';
  elements.savePassword.disabled = false;
  elements.passwordDialog.showModal();
  elements.newPassword.focus();
});

document.querySelector('#close-password').addEventListener('click', () => elements.passwordDialog.close());

// Changing the password doesn't end sessions that are already signed in elsewhere, so after
// changing it, sign out every other device too. This device stays signed in.
elements.passwordForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!currentUser || isViewer) return;
  const password = elements.newPassword.value;
  if (password !== elements.confirmPassword.value) {
    elements.passwordStatus.textContent = "The two passwords don't match.";
    return;
  }

  elements.savePassword.disabled = true;
  elements.passwordStatus.textContent = 'Changing password...';
  const { error } = await supabaseClient.auth.updateUser({ password });
  if (error) {
    elements.passwordStatus.textContent = `Password not changed: ${error.message}`;
    elements.savePassword.disabled = false;
    return;
  }

  const { error: signOutError } = await supabaseClient.auth.signOut({ scope: 'others' });
  elements.passwordForm.reset();
  elements.passwordStatus.textContent = signOutError
    ? `Password changed, but other devices could not be signed out: ${signOutError.message}`
    : 'Password changed. All other devices have been signed out.';
});

function startOwnerSession() {
  supabaseClient.auth.onAuthStateChange(async (_event, session) => {
    activateUser(session?.user || null);
    if (currentUser) {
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

  supabaseClient.auth.getSession().then(({ data }) => {
    activateUser(data.session?.user || null);
    if (currentUser) loadCloudData();
  });
}

if (isViewer) {
  // Viewers never use the signed-in session or local storage, so the owner's records
  // cannot be mixed into (or overwrite) anything on the viewer's device.
  loadViewerData();
  setInterval(loadViewerData, 5 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') loadViewerData();
  });
} else {
  startOwnerSession();
}

window.addEventListener('hashchange', () => {
  const nextToken = new URLSearchParams(window.location.hash.slice(1)).get('view') || '';
  if (nextToken && nextToken !== viewToken) window.location.reload();
});

render();

setInterval(() => {
  if (localDateKey(selectedDate) === localDateKey(new Date()) &&
      data.medications.some(medication => Number(medication.intervalHours) > 0)) {
    render();
  }
}, 60_000);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(console.warn));
}

// Auto-update: an app left open keeps running the version it started with. When the app
// comes back on screen (and every 30 minutes), check whether a newer version has been
// published and reload into it, unless a dialog is open (so an edit is never interrupted).
// Versions are the ?v=YYYYMMDD-N on app.js; only a newer one triggers a reload, so an
// offline copy of an older index.html can never cause a reload loop.
const RUNNING_VERSION = new URL(document.currentScript?.src || location.href).searchParams.get('v') || '';
let lastUpdateCheck = 0;

function versionNumber(version) {
  const match = /^(\d{8})-(\d+)$/.exec(version || '');
  return match ? Number(match[1]) * 10000 + Number(match[2]) : 0;
}

async function checkForAppUpdate() {
  if (!RUNNING_VERSION || !navigator.onLine || Date.now() - lastUpdateCheck < 60_000) return;
  lastUpdateCheck = Date.now();
  try {
    const response = await fetch(`./index.html?update-check=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return;
    const publishedVersion = /app\.js\?v=([\w-]+)/.exec(await response.text())?.[1];
    if (versionNumber(publishedVersion) <= versionNumber(RUNNING_VERSION)) return;
    if (document.querySelector('dialog[open]')) {
      lastUpdateCheck = 0; // Try again next time instead of waiting for the next interval.
      return;
    }
    window.location.reload();
  } catch {
    // Offline or the check failed: try again later.
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkForAppUpdate();
});
// A dialog's close event doesn't bubble, so listen in the capture phase.
document.addEventListener('close', () => {
  if (lastUpdateCheck === 0) checkForAppUpdate();
}, true);
setInterval(checkForAppUpdate, 30 * 60_000);
