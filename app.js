// Begge verdiene er offentlige. Tilgangsreglene i databasen beskytter dataene.
const db = supabase.createClient(
  'https://njppcxreqcmzrsnxrelj.supabase.co',
  'sb_publishable_2-QfrAaCKJtRP14Cs68dJg_kp1tupxJ'
);

const $ = (selector) => document.querySelector(selector);
const addForm = $('#addForm');
const editForm = $('#editForm');

let projects = [];
let tasks = [];
let view = 'today';   // 'today', 'planned', 'all' eller id-en til et prosjekt
let addProject = null;  // prosjekt valgt i hurtiglinjen
let editProject = null; // prosjekt valgt i redigeringsvinduet
let editingId = null;

// Dato som tekst (ÅÅÅÅ-MM-DD) i din lokale tidssone
function asText(date) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
const today = () => asText(new Date());

function ok(result) {
  $('#message').textContent = result.error ? 'Something went wrong: ' + result.error.message : '';
  return !result.error;
}

async function load() {
  const p = await db.from('projects').select('*').order('name');
  const t = await db.from('tasks').select('*').order('due_date').order('created_at');
  if (!ok(p) || !ok(t)) return;
  projects = p.data;
  tasks = t.data;
  render();
}

// Lager et element med tekst (textContent hindrer at tekst tolkes som kode)
function el(tag, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

// Prosjektknappene. Trykk én gang for å velge, én gang til for å fjerne.
function chips(container, selected, pick) {
  container.replaceChildren(...projects.map((p) => {
    const button = el('button', p.name, p.id === selected ? 'selected' : '');
    button.type = 'button';
    button.setAttribute('aria-pressed', p.id === selected);
    button.onclick = () => {
      const next = p.id === selected ? null : p.id;
      pick(next);
      chips(container, next, pick);
    };
    return button;
  }));
}
const showAddChips = () => chips($('#addProjects'), addProject, (id) => { addProject = id; });

function setView(next) {
  view = next;
  addProject = projects.some((p) => p.id === next) ? next : null;
  render();
}

function taskRow(task) {
  const row = el('div', '', task.status === 'done' ? 'row done' : 'row');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = task.status === 'done';
  box.setAttribute('aria-label', 'Done: ' + task.title);
  box.onchange = () => toggle(task, box.checked);

  const title = el('button', task.title);
  const project = projects.find((p) => p.id === task.project_id); // relasjonen
  const info = [project?.name, task.due_date, task.repeat, task.status === 'in_progress' ? 'in progress' : null];
  title.append(el('small', info.filter(Boolean).join(' · ')));
  title.onclick = () => edit(task);

  row.append(box, title);
  return row;
}

// Hvilke oppgaver hører til i valgt visning?
function inView(task) {
  if (view === 'all') return true;
  if (view === 'planned') return Boolean(task.due_date);
  if (view === 'today') {
    if (task.status === 'done') return task.due_date === today();
    return task.status === 'in_progress' || Boolean(task.due_date && task.due_date <= today());
  }
  return task.project_id === view;
}

function render() {
  const lists = [{ id: 'today', name: 'My Day' }, { id: 'planned', name: 'Planned' }, { id: 'all', name: 'All' }, ...projects];
  $('#lists').replaceChildren(...lists.map((item) => {
    const button = el('button', item.name, item.id === view ? 'active' : '');
    button.onclick = () => setView(item.id);
    return button;
  }));
  $('#heading').textContent = lists.find((item) => item.id === view)?.name ?? 'Tasks';

  const shown = tasks.filter(inView);
  const open = shown.filter((t) => t.status !== 'done');
  const done = shown.filter((t) => t.status === 'done');
  $('#list').replaceChildren(...open.map(taskRow));
  if (done.length) {
    const section = el('details');
    section.append(el('summary', `Completed (${done.length})`), ...done.map(taskRow));
    $('#list').append(section);
  }
  showAddChips();
}

// Tømmer hurtiglinjen og setter dagens dato som standard
function resetAdd() {
  addForm.reset();
  addForm.elements.due_date.value = today();
}

function nextDate(from, repeat) {
  const [y, m, d] = from.split('-').map(Number);
  if (repeat === 'daily') return asText(new Date(y, m - 1, d + 1));
  if (repeat === 'weekly') return asText(new Date(y, m - 1, d + 7));
  const lastDay = new Date(y, m + 1, 0).getDate(); // 31. januar blir siste dag i februar
  return asText(new Date(y, m, Math.min(d, lastDay)));
}

async function toggle(task, checked) {
  if (task.repeat && checked) {
    // 1) lagre i historikken, 2) flytt fristen frem til etter i dag
    const saved = await db.from('task_completions')
      .upsert({ task_id: task.id, done_on: today() }, { onConflict: 'task_id,done_on', ignoreDuplicates: true });
    if (ok(saved)) {
      let next = task.due_date || today();
      do { next = nextDate(next, task.repeat); } while (next <= today());
      ok(await db.from('tasks').update({ due_date: next, status: 'todo' }).eq('id', task.id));
    }
  } else {
    ok(await db.from('tasks').update({ status: checked ? 'done' : 'todo' }).eq('id', task.id));
  }
  load();
}

// Leser et skjema. Tomme felt lagres som "ingenting" (null)
function read(form, projectId) {
  const task = Object.fromEntries(new FormData(form));
  for (const key in task) if (task[key] === '') task[key] = null;
  if (task.repeat && !task.due_date) task.due_date = today();
  task.project_id = projectId;
  return task;
}

addForm.onsubmit = async (event) => {
  event.preventDefault();
  if (!ok(await db.from('tasks').insert(read(addForm, addProject)))) return;
  resetAdd();
  addForm.elements.title.focus(); // klar for neste oppgave
  load();
};

function edit(task) {
  editingId = task.id;
  editProject = task.project_id;
  for (const name of ['title', 'due_date', 'repeat', 'status', 'description']) {
    editForm.elements[name].value = task[name] ?? '';
  }
  chips($('#editProjects'), editProject, (id) => { editProject = id; });
  $('#remove').textContent = 'Delete task';
  $('#editor').showModal();
}

editForm.onsubmit = async (event) => {
  event.preventDefault();
  const result = await db.from('tasks').update(read(editForm, editProject)).eq('id', editingId);
  if (ok(result)) { $('#editor').close(); load(); }
  else alert(result.error.message);
};
$('#close').onclick = () => $('#editor').close();
$('#remove').onclick = async () => {
  // To trykk for å slette, så det ikke skjer ved et uhell
  if ($('#remove').textContent !== 'Confirm delete') { $('#remove').textContent = 'Confirm delete'; return; }
  if (ok(await db.from('tasks').delete().eq('id', editingId))) { $('#editor').close(); load(); }
};

$('#projectForm').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target;
  if (ok(await db.from('projects').insert({ name: form.elements.name.value }))) { form.reset(); load(); }
};

$('#login').onsubmit = async (event) => {
  event.preventDefault();
  ok(await db.auth.signInWithPassword(Object.fromEntries(new FormData(event.target))));
};
$('#logout').onclick = () => db.auth.signOut();

db.auth.onAuthStateChange((event, session) => {
  $('#login').hidden = Boolean(session);
  $('#app').hidden = !session;
  if (session) setTimeout(load, 0);
  else { projects = []; tasks = []; $('#list').replaceChildren(); $('#login').reset(); }
});

// Hent ferske data når du går tilbake til appen
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden && (await db.auth.getSession()).data.session) load();
});

resetAdd();
