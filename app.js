// Begge verdiene er offentlige. Tilgangsreglene i databasen beskytter dataene.
const db = supabase.createClient(
  'https://njppcxreqcmzrsnxrelj.supabase.co',
  'sb_publishable_2-QfrAaCKJtRP14Cs68dJg_kp1tupxJ'
);

// $ er en snarvei for å finne et element i index.html
const $ = (selector) => document.querySelector(selector);
const taskForm = $('#taskForm');

let projects = [];
let tasks = [];
let view = 'today';
let editingId = null; // null betyr at vi lager en ny oppgave

// Dato som tekst (ÅÅÅÅ-MM-DD) i din lokale tidssone
function asText(date) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
const today = () => asText(new Date());

// Viser feilmeldinger. Returnerer true hvis alt gikk bra.
function ok(result) {
  $('#message').textContent = result.error ? 'Something went wrong: ' + result.error.message : '';
  return !result.error;
}

// Henter alt på nytt fra databasen
async function load() {
  const p = await db.from('projects').select('*').order('name');
  const t = await db.from('tasks').select('*').order('due_date');
  if (!ok(p) || !ok(t)) return;
  projects = p.data;
  tasks = t.data;
  render();
}

// Lager ett HTML-element med tekst (textContent hindrer at tekst tolkes som kode)
function el(tag, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

function taskRow(task) {
  const row = el('div', '', task.status === 'done' ? 'row done' : 'row');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = task.status === 'done';
  box.setAttribute('aria-label', 'Done: ' + task.title);
  box.onchange = () => toggle(task, box.checked);

  const title = el('button', task.title, 'title');
  const project = projects.find((p) => p.id === task.project_id); // relasjonen
  const info = [project?.name, task.due_date, task.repeat, task.status === 'in_progress' ? 'in progress' : null];
  title.append(el('small', info.filter(Boolean).join(', ')));
  title.onclick = () => edit(task);

  row.append(box, title);
  return row;
}

// Tegner listen ut fra hvilken visning som er valgt
function render() {
  const list = $('#list');
  list.replaceChildren();
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $('#projectForm').hidden = view !== 'projects';

  if (view === 'projects') {
    for (const project of [...projects, { id: null, name: 'No project' }]) {
      list.append(el('h2', project.name));
      tasks.filter((t) => t.project_id === project.id).forEach((t) => list.append(taskRow(t)));
    }
  } else {
    const shown = view === 'all' ? tasks : tasks.filter((t) =>
      t.status !== 'done' && (t.status === 'in_progress' || (t.due_date && t.due_date <= today())));
    shown.forEach((t) => list.append(taskRow(t)));
    if (!shown.length) list.append(el('p', 'Nothing here. Add a task below.'));
  }

  // Fyll prosjektvalget i skjemaet, uten å miste det som er valgt
  const select = taskForm.elements.project_id;
  const chosen = select.value;
  select.replaceChildren(new Option('No project', ''), ...projects.map((p) => new Option(p.name, p.id)));
  select.value = chosen;
}

// Neste dato for en gjentakende oppgave
function nextDate(from, repeat) {
  const [y, m, d] = from.split('-').map(Number);
  if (repeat === 'daily') return asText(new Date(y, m - 1, d + 1));
  if (repeat === 'weekly') return asText(new Date(y, m - 1, d + 7));
  // Månedlig: 31. januar blir siste dag i februar
  const lastDay = new Date(y, m + 1, 0).getDate();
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

// Åpner skjemaet med en eksisterende oppgave
function edit(task) {
  editingId = task.id;
  for (const name of ['title', 'project_id', 'due_date', 'repeat', 'status', 'description']) {
    taskForm.elements[name].value = task[name] ?? '';
  }
  $('#editorTitle').textContent = 'Edit task';
  $('#remove').hidden = false;
  $('#editor').open = true;
  $('#editor').scrollIntoView();
}

function resetEditor() {
  editingId = null;
  taskForm.reset();
  $('#editorTitle').textContent = 'New task';
  $('#remove').hidden = true;
  $('#editor').open = false;
}

taskForm.onsubmit = async (event) => {
  event.preventDefault(); // hindrer at siden lastes på nytt
  const task = Object.fromEntries(new FormData(taskForm));
  // Tomme felt lagres som "ingenting" (null)
  for (const key in task) if (task[key] === '') task[key] = null;
  if (task.repeat && !task.due_date) task.due_date = today();
  const result = editingId
    ? await db.from('tasks').update(task).eq('id', editingId)
    : await db.from('tasks').insert(task);
  if (ok(result)) { resetEditor(); load(); }
};

$('#remove').onclick = async () => {
  if ($('#remove').textContent !== 'Confirm delete') { $('#remove').textContent = 'Confirm delete'; return; }
  if (ok(await db.from('tasks').delete().eq('id', editingId))) { resetEditor(); load(); }
  $('#remove').textContent = 'Delete task';
};
// Lukkes skjemaet, starter vi blankt neste gang
$('#editor').ontoggle = () => {
  if (!$('#editor').open && editingId) resetEditor();
  $('#remove').textContent = 'Delete task';
};

$('#projectForm').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target;
  if (ok(await db.from('projects').insert({ name: form.elements.name.value }))) { form.reset(); load(); }
};

document.querySelectorAll('nav button').forEach((b) => {
  b.onclick = () => { view = b.dataset.view; render(); };
});

$('#login').onsubmit = async (event) => {
  event.preventDefault();
  ok(await db.auth.signInWithPassword(Object.fromEntries(new FormData(event.target))));
};
$('#logout').onclick = () => db.auth.signOut();

// Kjøres når siden åpnes, og hver gang du logger inn eller ut
db.auth.onAuthStateChange((event, session) => {
  $('#login').hidden = Boolean(session);
  $('#app').hidden = !session;
  if (session) setTimeout(load, 0);
  else { projects = []; tasks = []; $('#list').replaceChildren(); $('#login').reset(); }
});

// Hent ferske data når du går tilbake til appen (f.eks. etter endring på mobilen)
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden && (await db.auth.getSession()).data.session) load();
});
