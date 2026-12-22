// Tâches personnelles de la carte « À faire ». Chacun écrit les siennes (korpo_store, propriétaire = son compte).
// Une tâche cochée reste visible jusqu'à la fin de la journée, puis disparaît.
const TODO_KEY = 'korpo_todo_tasks_v1';

function getTasks() {
  const aujourdhui = localYmd(new Date());
  return Object.entries(lsGetJson(TODO_KEY, '{}'))
    .filter(([, t]) => t && typeof t.texte === 'string' && (!t.fait || t.fait >= aujourdhui))
    .sort((a, b) => Number(Boolean(a[1].fait)) - Number(Boolean(b[1].fait)) || String(a[1].cree).localeCompare(String(b[1].cree)));
}

function saveTasks(modifier) {
  const store = lsGetJson(TODO_KEY, '{}');
  modifier(store);
  const limite = localYmd(new Date());
  Object.keys(store).forEach(id => { if (store[id]?.fait && store[id].fait < limite) delete store[id]; });
  lsSet(TODO_KEY, JSON.stringify(store));
  renderTasks();
}

// Le grand chiffre de la carte compte les dépôts à confirmer et les tâches à faire
function updateTodoCount() {
  const el = document.getElementById('kx-todo-count');
  if (el) el.textContent = String(Number(el.dataset.depots || 0) + getTasks().filter(([, t]) => !t.fait).length);
}

function renderTasks() {
  const box = document.getElementById('kx-tasks');
  if (!box) return;
  // Même présentation que les autres lignes de la carte : pastille, texte, sous-titre et rond à cocher
  box.innerHTML = getTasks().map(([id, t]) => `
    <div class="kx-tache ${t.fait ? 'faite' : ''}">
      <label class="kx-task">
        <span class="ico">📝</span><span class="txt">${esc(t.texte)}<small>${t.fait ? 'Faite aujourd’hui' : 'Ma tâche'}</small></span>
        <input type="checkbox" class="dot" data-task-check="${esc(id)}" ${t.fait ? 'checked' : ''} aria-label="Tâche faite">
      </label>
      <button type="button" data-task-del="${esc(id)}" aria-label="Supprimer la tâche">×</button>
    </div>`).join('');
  updateTodoCount();
}

document.getElementById('kx-task-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const champ = document.getElementById('kx-task-input');
  const texte = champ.value.trim().slice(0, 140);
  if (!texte) return;
  champ.value = '';
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  saveTasks(store => { store[id] = { texte, fait: '', cree: new Date().toISOString(), repId: String(currentProfile?.id || '') }; });
});

document.getElementById('kx-tasks')?.addEventListener('change', (e) => {
  const id = e.target.dataset.taskCheck;
  if (id) saveTasks(store => { if (store[id]) store[id].fait = e.target.checked ? localYmd(new Date()) : ''; });
});

document.getElementById('kx-tasks')?.addEventListener('click', (e) => {
  const id = e.target.closest('[data-task-del]')?.dataset.taskDel;
  if (id) saveTasks(store => { delete store[id]; });
});
