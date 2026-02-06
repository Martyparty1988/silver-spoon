// ============================================
// APP.JS - Hlavní aplikační logika
// Solar Tracker PWA
// ============================================

// ---- GLOBÁLNÍ STAV ----
let currentProject = null;
let currentWorkType = 'hourly';
let editingEntryId = null;

// ---- INICIALIZACE ----
document.addEventListener('DOMContentLoaded', async () => {
  // Registrace Service Workeru
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('/service-worker.js');
      console.log('Service Worker registrován');
    } catch (e) {
      console.warn('SW registrace selhala:', e);
    }
  }

  // Inicializace databáze
  try {
    await initDB();
    console.log('IndexedDB připravena');
  } catch (e) {
    console.error('DB chyba:', e);
    showToast('Chyba databáze!', true);
    return;
  }

  // Načtení projektů
  await loadProjects();

  // Poslední vybraný projekt
  const lastProject = localStorage.getItem('lastProject');
  if (lastProject) {
    const sel = document.getElementById('projectSelect');
    if (sel.querySelector(`option[value="${lastProject}"]`)) {
      sel.value = lastProject;
      onProjectChange();
    }
  }

  // Nastavit dnešní datum
  document.getElementById('entryDate').value = todayStr();

  // Nastavit aktuální měsíc pro statistiky
  document.getElementById('statsMonth').value = currentMonthStr();

  // Enter key pro inputy
  document.getElementById('newProjectName').addEventListener('keydown', e => {
    if (e.key === 'Enter') addNewProject();
  });
  document.getElementById('newEmployeeName').addEventListener('keydown', e => {
    if (e.key === 'Enter') addNewEmployee();
  });
});

// ---- POMOCNÉ FUNKCE ----

function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function currentMonthStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

function formatDate(dateStr) {
  const [y, m, d] = dateStr.split('-');
  return `${d}.${m}.${y}`;
}

function getWeekday(dateStr) {
  const days = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];
  return days[new Date(dateStr).getDay()];
}

function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = 'toast show' + (isError ? ' error' : '');
  setTimeout(() => toast.className = 'toast', 2500);
}

function showConfirm(title, message, onConfirm) {
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMessage').textContent = message;
  document.getElementById('confirmBtn').onclick = () => {
    closeConfirm();
    onConfirm();
  };
  document.getElementById('confirmOverlay').classList.add('show');
}

function closeConfirm() {
  document.getElementById('confirmOverlay').classList.remove('show');
}

function getInitials(name) {
  return name.split(' ').map(w => w[0]).join('').toUpperCase().substring(0, 2);
}

// ---- NAVIGACE ----

function openPage(pageId) {
  // Skrýt všechny stránky
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));

  // Zobrazit cílovou stránku
  const target = document.getElementById(pageId);
  if (target) target.classList.add('active');

  // Aktualizovat navigaci
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.page === pageId);
  });

  // FAB jen na dashboard
  const fab = document.getElementById('fabAdd');
  fab.style.display = (pageId === 'pageDashboard' && currentProject) ? 'flex' : 'none';

  // Akce pro konkrétní stránky
  if (pageId === 'pageStats' && currentProject) loadStats();
  if (pageId === 'pageEmployees' && currentProject) loadEmployees();
  if (pageId === 'pageSettings') loadProjectList();

  // Speciální handling pro "settings" alias
  if (pageId === 'settings') {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.getElementById('pageSettings').classList.add('active');
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.page === 'pageSettings');
    });
    loadProjectList();
    const fab2 = document.getElementById('fabAdd');
    fab2.style.display = 'none';
  }
}

// ---- PROJEKTY ----

async function loadProjects() {
  const projects = await getProjects();
  const sel = document.getElementById('projectSelect');

  // Zachovat aktuální výběr
  const current = sel.value;
  sel.innerHTML = '<option value="">Vyber projekt...</option>';

  projects.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    sel.appendChild(opt);
  });

  if (current) sel.value = current;

  // Zobrazit header-project
  document.getElementById('headerProject').style.display = projects.length > 0 ? 'flex' : 'none';
}

async function loadProjectList() {
  const projects = await getProjects();
  const container = document.getElementById('projectList');

  if (projects.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <p>Žádné projekty. Přidejte svůj první projekt výše.</p>
      </div>`;
    return;
  }

  container.innerHTML = projects.map(p => `
    <div class="project-item">
      <div>
        <div class="project-name">${escHtml(p.name)}</div>
        <div class="project-date">Vytvořen: ${formatDate(p.created.substring(0, 10))}</div>
      </div>
      <button class="btn btn-sm btn-danger" onclick="deleteProjectConfirm('${p.id}', '${escHtml(p.name)}')">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
      </button>
    </div>
  `).join('');
}

async function addNewProject() {
  const input = document.getElementById('newProjectName');
  const name = input.value.trim();
  if (!name) return;

  try {
    const project = await addProject(name);
    input.value = '';
    await loadProjects();
    await loadProjectList();

    // Auto-select nového projektu
    document.getElementById('projectSelect').value = project.id;
    onProjectChange();
    showToast(`Projekt "${name}" vytvořen`);
  } catch (e) {
    showToast('Chyba při vytváření projektu', true);
  }
}

function deleteProjectConfirm(id, name) {
  showConfirm('Smazat projekt?', `Opravdu chcete smazat projekt "${name}"?`, async () => {
    await deleteProject(id);
    if (currentProject === id) {
      currentProject = null;
      document.getElementById('projectSelect').value = '';
      localStorage.removeItem('lastProject');
    }
    await loadProjects();
    await loadProjectList();
    loadDashboard();
    showToast('Projekt smazán');
  });
}

async function onProjectChange() {
  const sel = document.getElementById('projectSelect');
  currentProject = sel.value || null;

  if (currentProject) {
    localStorage.setItem('lastProject', currentProject);
  } else {
    localStorage.removeItem('lastProject');
  }

  // FAB
  document.getElementById('fabAdd').style.display = currentProject ? 'flex' : 'none';

  loadDashboard();
}

// ---- ZAMĚSTNANCI ----

async function loadEmployees() {
  if (!currentProject) return;

  const employees = await getEmployees(currentProject);
  const container = document.getElementById('employeeList');

  if (employees.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
        <h3>Žádní zaměstnanci</h3>
        <p>Přidejte zaměstnance pro tento projekt</p>
      </div>`;
    return;
  }

  container.innerHTML = employees.map(e => `
    <div class="employee-item">
      <div class="employee-name">
        <div class="employee-avatar">${getInitials(e.name)}</div>
        ${escHtml(e.name)}
      </div>
      <button class="btn btn-sm btn-danger btn-icon" onclick="deleteEmployeeConfirm('${e.id}', '${escHtml(e.name)}')">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
  `).join('');
}

async function addNewEmployee() {
  if (!currentProject) {
    showToast('Nejdřív vyber projekt!', true);
    return;
  }

  const input = document.getElementById('newEmployeeName');
  const name = input.value.trim();
  if (!name) return;

  try {
    await addEmployee(name, currentProject);
    input.value = '';
    await loadEmployees();
    showToast(`${name} přidán/a`);
  } catch (e) {
    showToast('Chyba při přidávání', true);
  }
}

function deleteEmployeeConfirm(id, name) {
  showConfirm('Smazat zaměstnance?', `Opravdu chcete odebrat "${name}"?`, async () => {
    await deleteEmployee(id);
    await loadEmployees();
    showToast('Zaměstnanec odebrán');
  });
}

// ---- DASHBOARD (ZÁZNAMY) ----

async function loadDashboard() {
  const container = document.getElementById('dashboardContent');

  if (!currentProject) {
    container.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        <h3>Vyber projekt</h3>
        <p>Zvol projekt v hlavičce nebo vytvoř nový v nastavení</p>
        <button class="btn btn-primary" onclick="openPage('settings')">Vytvořit projekt</button>
      </div>`;
    return;
  }

  const entries = await getAllEntries(currentProject);
  const employees = await getEmployees(currentProject);
  const empMap = {};
  employees.forEach(e => empMap[e.id] = e.name);

  if (entries.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        <h3>Žádné záznamy</h3>
        <p>Klikni na ➕ a přidej první záznam práce</p>
      </div>`;
    return;
  }

  // Seskupit po dnech
  const groups = {};
  entries.forEach(e => {
    if (!groups[e.date]) groups[e.date] = [];
    groups[e.date].push(e);
  });

  const dates = Object.keys(groups).sort().reverse();

  let html = '';
  dates.forEach(date => {
    const dayEntries = groups[date];
    const totalHours = dayEntries.reduce((s, e) => s + e.hours, 0);
    const totalStrings = dayEntries.reduce((s, e) => s + e.strings, 0);

    html += `
      <div class="day-group">
        <div class="day-header">
          <div class="day-date">
            ${formatDate(date)}
            <span class="weekday">${getWeekday(date)}</span>
          </div>
          <div class="day-summary">
            <span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              ${totalHours}h
            </span>
            ${totalStrings > 0 ? `<span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              ${totalStrings}s
            </span>` : ''}
          </div>
        </div>`;

    dayEntries.forEach(entry => {
      const isHourly = entry.workType === 'hourly';
      html += `
        <div class="card entry-card ${isHourly ? 'hourly' : 'task'}">
          <div class="entry-header">
            <span class="entry-name">${escHtml(empMap[entry.employeeId] || 'Neznámý')}</span>
            <span class="badge ${isHourly ? 'badge-hourly' : 'badge-task'}">
              ${isHourly ? '⏱ Hodinovka' : '✓ Úkol'}
            </span>
          </div>
          <div class="entry-meta">
            <div class="entry-meta-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              <strong>${entry.hours}h</strong>
            </div>
            ${entry.strings > 0 ? `
            <div class="entry-meta-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              <strong>${entry.strings} stringů</strong>
            </div>` : ''}
          </div>
          ${entry.tables ? `<div class="entry-tables">🔧 Stoly: ${escHtml(entry.tables)}</div>` : ''}
          <div class="entry-actions">
            <button class="btn btn-sm btn-blue" onclick="editEntry('${entry.id}')">Upravit</button>
            <button class="btn btn-sm btn-danger" onclick="deleteEntryConfirm('${entry.id}')">Smazat</button>
          </div>
        </div>`;
    });

    html += `</div>`;
  });

  container.innerHTML = html;
}

// ---- NOVÝ / EDIT ZÁZNAM ----

async function openNewEntry() {
  if (!currentProject) {
    showToast('Nejdřív vyber projekt!', true);
    return;
  }

  editingEntryId = null;
  document.getElementById('modalEntryTitle').textContent = 'Nový záznam';
  document.getElementById('btnSaveEntry').innerHTML = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
    Uložit záznam`;

  // Načíst zaměstnance
  const employees = await getEmployees(currentProject);
  const sel = document.getElementById('entryEmployee');
  sel.innerHTML = '<option value="">Vyber zaměstnance...</option>';
  employees.forEach(e => {
    const opt = document.createElement('option');
    opt.value = e.id;
    opt.textContent = e.name;
    sel.appendChild(opt);
  });

  if (employees.length === 0) {
    showToast('Nejdřív přidej zaměstnance v záložce Tým', true);
    return;
  }

  // Reset formuláře
  document.getElementById('entryDate').value = todayStr();
  document.getElementById('entryHours').value = '';
  document.getElementById('entryStrings').value = '';
  document.getElementById('entryTables').value = '';
  setWorkType('hourly');

  // Otevřít modal
  document.getElementById('modalEntry').classList.add('show');
}

async function editEntry(id) {
  // Načíst záznam přímo z DB
  const entries = await getAllEntries(currentProject);
  const entry = entries.find(e => e.id === id);
  if (!entry) return;

  editingEntryId = id;
  document.getElementById('modalEntryTitle').textContent = 'Upravit záznam';
  document.getElementById('btnSaveEntry').innerHTML = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
    Aktualizovat`;

  // Načíst zaměstnance
  const employees = await getEmployees(currentProject);
  const sel = document.getElementById('entryEmployee');
  sel.innerHTML = '<option value="">Vyber zaměstnance...</option>';
  employees.forEach(e => {
    const opt = document.createElement('option');
    opt.value = e.id;
    opt.textContent = e.name;
    sel.appendChild(opt);
  });

  // Naplnit formulář
  sel.value = entry.employeeId;
  document.getElementById('entryDate').value = entry.date;
  document.getElementById('entryHours').value = entry.hours;
  document.getElementById('entryStrings').value = entry.strings || '';
  document.getElementById('entryTables').value = entry.tables || '';
  setWorkType(entry.workType);

  document.getElementById('modalEntry').classList.add('show');
}

function setWorkType(type) {
  currentWorkType = type;
  const btnH = document.getElementById('btnHourly');
  const btnT = document.getElementById('btnTask');

  btnH.className = 'work-type-btn' + (type === 'hourly' ? ' active-hourly' : '');
  btnT.className = 'work-type-btn' + (type === 'task' ? ' active-task' : '');

  // Zobrazit/skrýt stringy pole
  const stringsGroup = document.getElementById('stringsGroup');
  stringsGroup.style.opacity = type === 'task' ? '1' : '0.4';
}

async function saveEntry() {
  const employeeId = document.getElementById('entryEmployee').value;
  const date = document.getElementById('entryDate').value;
  const hours = document.getElementById('entryHours').value;
  const strings = document.getElementById('entryStrings').value;
  const tables = document.getElementById('entryTables').value;

  // Validace
  if (!employeeId) { showToast('Vyber zaměstnance!', true); return; }
  if (!date) { showToast('Zadej datum!', true); return; }
  if (!hours || parseFloat(hours) <= 0) { showToast('Zadej hodiny!', true); return; }

  const data = {
    projectId: currentProject,
    employeeId,
    date,
    hours: parseFloat(hours),
    strings: currentWorkType === 'task' ? (parseInt(strings) || 0) : 0,
    tables: tables.trim(),
    workType: currentWorkType
  };

  try {
    if (editingEntryId) {
      // Aktualizace existujícího
      const entries = await getAllEntries(currentProject);
      const existing = entries.find(e => e.id === editingEntryId);
      if (existing) {
        Object.assign(existing, data);
        await updateEntry(existing);
        showToast('Záznam aktualizován');
      }
    } else {
      await addEntry(data);
      showToast('Záznam uložen ✓');
    }

    closeModal();
    loadDashboard();
  } catch (e) {
    showToast('Chyba při ukládání!', true);
    console.error(e);
  }
}

function deleteEntryConfirm(id) {
  showConfirm('Smazat záznam?', 'Opravdu chcete smazat tento pracovní záznam?', async () => {
    await deleteEntry(id);
    loadDashboard();
    showToast('Záznam smazán');
  });
}

// ---- MODÁLY ----

function closeModal() {
  document.getElementById('modalEntry').classList.remove('show');
  editingEntryId = null;
}

function closeModalOnBg(event) {
  if (event.target === event.currentTarget) closeModal();
}

// ---- STATISTIKY ----

async function loadStats() {
  if (!currentProject) return;

  const month = document.getElementById('statsMonth').value || null;
  const stats = await getStats(currentProject, month);

  document.getElementById('statHours').textContent = stats.totalHours.toFixed(1);
  document.getElementById('statStrings').textContent = stats.totalStrings;
  document.getElementById('statDays').textContent = stats.workDaysCount;
  document.getElementById('statAvg').textContent = stats.avgHoursPerDay;

  await renderCharts(currentProject, month);
}

// ---- EXPORT ----

async function doExport() {
  if (!currentProject) {
    showToast('Nejdřív vyber projekt!', true);
    return;
  }

  const month = document.getElementById('exportMonth').value || null;

  try {
    const csv = await exportToCSV(currentProject, month);
    const projects = await getProjects();
    const proj = projects.find(p => p.id === currentProject);
    const name = proj ? proj.name : 'export';
    const suffix = month ? `_${month}` : '_komplet';
    downloadCSV(csv, `SolarTrack_${name}${suffix}.csv`);
    showToast('CSV exportováno ✓');
  } catch (e) {
    showToast('Chyba exportu!', true);
    console.error(e);
  }
}

// ---- BEZPEČNÝ HTML ----

function escHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
