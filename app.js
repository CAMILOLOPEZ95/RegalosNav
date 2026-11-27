import { firebaseConfig, workspaceId } from './firebase-config.js';

const STORAGE_KEY = 'navidad-en-lista-v1';
const ACTIVE_LIST_KEY = 'navidad-lista-activa-v1';
const INITIAL_OWNER_EMAIL = 'jccamilolp@gmail.com';
const DEFAULT_COLLABORATOR_EMAIL = 'paulaandreacaviedesmedina@gmail.com';
const LEGACY_LIST_ID = 'regalos-navidad-2026';
const $ = (id) => document.getElementById(id);
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const configured = Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId);
let gifts = [], lists = [], activeListId = null, currentUser = null;
let db, auth, firestoreApi, unsubscribeGifts, unsubscribeMembers, unsubscribeLists, toastTimer, authGeneration = 0;

function loadGifts() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch { return []; } }
function saveLocal() { localStorage.setItem(STORAGE_KEY, JSON.stringify(gifts)); }
function setSync(message, mode = '') { $('syncState').innerHTML = `<i></i> ${escapeHtml(message)}`; $('syncState').className = `sync-state ${mode}`; }
function showToast(message) {
  const toast = $('toast'); toast.textContent = message; toast.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
}
function initials(name) { return name.trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join(''); }
function render() {
  const totalBudget = gifts.reduce((sum, gift) => sum + Number(gift.budget || 0), 0);
  const totalSpent = gifts.reduce((sum, gift) => sum + Number(gift.price || 0), 0);
  $('totalBudget').textContent = money.format(totalBudget);
  $('totalSpent').textContent = money.format(totalSpent);
  $('totalRemaining').textContent = money.format(totalBudget - totalSpent);
  const withPrice = gifts.filter(gift => Number(gift.price || 0) > 0).length;
  $('spentCaption').textContent = `${withPrice} ${withPrice === 1 ? 'regalo con precio' : 'regalos con precio'}`;
  $('overallProgress').style.width = `${totalBudget ? Math.min(100, totalSpent / totalBudget * 100) : 0}%`;
  $('giftCount').textContent = gifts.length;
  const query = $('searchInput').value.trim().toLocaleLowerCase('es');
  const status = $('statusFilter').value;
  let shown = gifts.filter(gift => `${gift.name} ${gift.gift}`.toLocaleLowerCase('es').includes(query) && (status === 'all' || (status === 'bought') === gift.bought));
  const sort = $('sortFilter').value;
  shown.sort((a, b) => sort === 'budget-high' ? b.budget - a.budget : sort === 'budget-low' ? a.budget - b.budget : sort === 'spent-high' ? b.price - a.price : a.name.localeCompare(b.name, 'es'));
  $('giftRows').innerHTML = shown.map(gift => {
    const remaining = Number(gift.budget || 0) - Number(gift.price || 0);
    return `<tr>
      <td><div class="person-cell"><span class="avatar">${escapeHtml(initials(gift.name))}</span><span class="person-name">${escapeHtml(gift.name)}</span></div></td>
      <td><span class="gift-title">${gift.gift ? escapeHtml(gift.gift) : '<span class="subtle">Sin definir todavía</span>'}</span></td>
      <td><span class="money">${money.format(gift.budget || 0)}</span></td>
      <td><span class="money">${gift.price ? money.format(gift.price) : '—'}</span><span class="remaining ${remaining < 0 ? 'over' : ''}">${gift.price ? (remaining < 0 ? `Excedido ${money.format(Math.abs(remaining))}` : `Quedan ${money.format(remaining)}`) : 'Aún sin comprar'}</span></td>
      <td><span class="badge ${gift.bought ? 'bought' : 'pending'}">${gift.bought ? 'Comprado' : 'Pendiente'}</span></td>
      <td><div class="actions"><button class="icon-button" data-action="edit" data-id="${escapeHtml(gift.id)}" aria-label="Editar ${escapeHtml(gift.name)}" title="Editar">✎</button><button class="icon-button delete" data-action="delete" data-id="${escapeHtml(gift.id)}" aria-label="Eliminar ${escapeHtml(gift.name)}" title="Eliminar">⌫</button></div></td>
    </tr>`;
  }).join('');
  $('emptyState').classList.toggle('hidden', gifts.length !== 0);
  $('noResults').classList.toggle('hidden', gifts.length === 0 || shown.length !== 0);
  $('listCaption').textContent = `${shown.length} ${shown.length === 1 ? 'persona' : 'personas'}${shown.length !== gifts.length ? ` de ${gifts.length}` : ''}`;
}
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])); }
function openDialog(gift) {
  $('giftForm').reset(); $('recordId').value = gift?.id || '';
  $('dialogTitle').textContent = gift ? 'Editar persona' : 'Agregar persona';
  if (gift) { $('personName').value = gift.name; $('giftName').value = gift.gift || ''; $('budget').value = gift.budget || ''; $('price').value = gift.price || ''; $('isBought').checked = gift.bought; }
  $('giftDialog').showModal(); $('personName').focus();
}
function closeDialog() { $('giftDialog').close(); }
function selectedList() { return lists.find(item => item.id === activeListId) || null; }
function listCollection(path) { return firestoreApi.collection(db, 'listas', activeListId, path); }
function renderListOptions() {
  const selector = $('listSelect');
  selector.innerHTML = lists.map(list => `<option value="${escapeHtml(list.id)}">${escapeHtml(list.name || 'Lista sin nombre')}${list.role === 'owner' ? ' · Propia' : ' · Compartida'}</option>`).join('');
  const hasLists = lists.length > 0;
  selector.classList.toggle('hidden', !hasLists);
  $('createListButton').classList.toggle('hidden', !currentUser);
  $('shareButton').classList.toggle('hidden', !hasLists);
  $('openAdd').disabled = !hasLists;
  if (hasLists) {
    selector.value = activeListId;
    const current = selectedList();
    $('listHeading').innerHTML = `${escapeHtml(current?.name || 'Lista de regalos')} <span id="giftCount" class="count">${gifts.length}</span>`;
  } else {
    $('listHeading').innerHTML = `Lista de regalos <span id="giftCount" class="count">${gifts.length}</span>`;
  }
}
function stopListListeners() {
  if (unsubscribeGifts) { unsubscribeGifts(); unsubscribeGifts = null; }
  if (unsubscribeMembers) { unsubscribeMembers(); unsubscribeMembers = null; }
}
function renderCollaborators(members) {
  $('collaboratorList').innerHTML = members.map(member => {
    const isOwner = member.role === 'owner';
    const isSelf = member.email.toLowerCase() === currentUser?.email?.toLowerCase();
    return `<li><span>${escapeHtml(member.email)}</span>${isOwner ? '<small>Propietario</small>' : isSelf ? '<small>Tú</small>' : `<button type="button" class="remove-collaborator" data-email="${escapeHtml(member.email)}">Quitar</button>`}</li>`;
  }).join('');
}
function activateList(listId) {
  if (!lists.some(item => item.id === listId)) return;
  stopListListeners();
  activeListId = listId;
  localStorage.setItem(`${ACTIVE_LIST_KEY}:${currentUser.email.toLowerCase()}`, listId);
  gifts = []; render(); renderListOptions();
  const current = selectedList();
  setSync(`Abriendo ${current?.name || 'lista'}…`);
  unsubscribeGifts = firestoreApi.onSnapshot(listCollection('regalos'), snapshot => {
    gifts = snapshot.docs.map(item => ({ id: item.id, ...item.data() })); render(); renderListOptions();
    setSync(`Sincronizada · ${current?.name || 'Lista'}`, 'online');
  }, error => { console.error(error); setSync('No se pudo cargar esta lista', 'offline'); showToast('Revisa tu conexión o pide acceso al propietario.'); });
  unsubscribeMembers = firestoreApi.onSnapshot(listCollection('members'), snapshot => renderCollaborators(snapshot.docs.map(item => item.data()).sort((a, b) => a.email.localeCompare(b.email))));
}
async function writeGift(gift) {
  if (!configured) { const index = gifts.findIndex(item => item.id === gift.id); if (index === -1) gifts.push(gift); else gifts[index] = gift; saveLocal(); render(); return; }
  if (!activeListId) throw new Error('No hay una lista seleccionada.');
  await firestoreApi.setDoc(firestoreApi.doc(db, 'listas', activeListId, 'regalos', gift.id), gift);
}
async function deleteGift(id) {
  if (!configured) { gifts = gifts.filter(item => item.id !== id); saveLocal(); render(); return; }
  await firestoreApi.deleteDoc(firestoreApi.doc(db, 'listas', activeListId, 'regalos', id));
}
async function commitInChunks(operations) {
  for (let start = 0; start < operations.length; start += 400) {
    const batch = firestoreApi.writeBatch(db);
    operations.slice(start, start + 400).forEach(operation => operation(batch));
    await batch.commit();
  }
}
function listIndexRef(email, listId) { return firestoreApi.doc(db, 'usuarios', email, 'listas', listId); }
async function createListForUser(name) {
  const id = crypto.randomUUID();
  const email = currentUser.email.toLowerCase();
  const list = { name: name.trim(), ownerUid: currentUser.uid, ownerEmail: email, createdAt: firestoreApi.serverTimestamp() };
  await firestoreApi.setDoc(firestoreApi.doc(db, 'listas', id), list);
  const batch = firestoreApi.writeBatch(db);
  batch.set(firestoreApi.doc(db, 'listas', id, 'members', email), { email, role: 'owner', addedBy: email, addedAt: firestoreApi.serverTimestamp() });
  batch.set(listIndexRef(email, id), { listId: id, name: list.name, email, ownerEmail: email, role: 'owner', createdAt: firestoreApi.serverTimestamp() });
  await batch.commit();
  const localList = { id, ...list, role: 'owner' };
  lists = [localList, ...lists.filter(item => item.id !== id)];
  activateList(id);
  showToast('Lista creada. Ya puedes agregar regalos.');
}
async function migrateLegacyList(user) {
  const ownerEmail = user.email.toLowerCase();
  if (ownerEmail !== INITIAL_OWNER_EMAIL) return;
  const legacyRoot = firestoreApi.doc(db, 'workspaces', workspaceId);
  const legacy = await firestoreApi.getDoc(legacyRoot);
  if (!legacy.exists()) return;

  const listRef = firestoreApi.doc(db, 'listas', LEGACY_LIST_ID);
  let listSnapshot = await firestoreApi.getDoc(listRef);
  const listName = 'Lista de Navidad';
  if (!listSnapshot.exists()) {
    await firestoreApi.setDoc(listRef, { name: listName, ownerUid: user.uid, ownerEmail, createdAt: firestoreApi.serverTimestamp(), migratedFrom: workspaceId });
    listSnapshot = await firestoreApi.getDoc(listRef);
  }
  if (listSnapshot.data().ownerUid !== user.uid) throw new Error('La lista antigua ya está asociada a otra cuenta.');

  const [legacyMembers, legacyGifts, newMembers, newGifts] = await Promise.all([
    firestoreApi.getDocs(firestoreApi.collection(db, 'workspaces', workspaceId, 'members')),
    firestoreApi.getDocs(firestoreApi.collection(db, 'workspaces', workspaceId, 'regalos')),
    firestoreApi.getDocs(firestoreApi.collection(db, 'listas', LEGACY_LIST_ID, 'members')),
    firestoreApi.getDocs(firestoreApi.collection(db, 'listas', LEGACY_LIST_ID, 'regalos'))
  ]);
  const emails = new Set([ownerEmail]);
  legacyMembers.docs.forEach(doc => { const email = doc.data().email?.toLowerCase(); if (email) emails.add(email); });
  const existingMemberEmails = new Set(newMembers.docs.map(doc => doc.id.toLowerCase()));
  const memberOperations = [];
  emails.forEach(email => {
    if (!existingMemberEmails.has(email)) {
      memberOperations.push(batch => batch.set(firestoreApi.doc(db, 'listas', LEGACY_LIST_ID, 'members', email), {
        email, role: email === ownerEmail ? 'owner' : 'editor', addedBy: ownerEmail, addedAt: firestoreApi.serverTimestamp()
      }));
    }
    memberOperations.push(batch => batch.set(listIndexRef(email, LEGACY_LIST_ID), {
      listId: LEGACY_LIST_ID, name: listName, email, ownerEmail, role: email === ownerEmail ? 'owner' : 'editor', createdAt: firestoreApi.serverTimestamp()
    }));
  });
  await commitInChunks(memberOperations);

  const existingGiftIds = new Set(newGifts.docs.map(doc => doc.id));
  const giftOperations = legacyGifts.docs.filter(doc => !existingGiftIds.has(doc.id)).map(doc => {
    const data = doc.data();
    return batch => batch.set(firestoreApi.doc(db, 'listas', LEGACY_LIST_ID, 'regalos', doc.id), { ...data, id: doc.id });
  });
  await commitInChunks(giftOperations);
}
async function initializeUserLists(user, generation) {
  const email = user.email.toLowerCase();
  await migrateLegacyList(user);
  if (generation !== authGeneration) return;
  const indexRef = firestoreApi.collection(db, 'usuarios', email, 'listas');
  const firstSnapshot = await firestoreApi.getDocs(indexRef);
  if (!firstSnapshot.size) await createListForUser('Mi lista de Navidad');
  if (generation !== authGeneration) return;
  if (unsubscribeLists) { unsubscribeLists(); unsubscribeLists = null; }
  unsubscribeLists = firestoreApi.onSnapshot(indexRef, snapshot => {
    lists = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'));
    if (!lists.length) { gifts = []; render(); renderListOptions(); setSync('Crea una lista para empezar', 'offline'); return; }
    const saved = localStorage.getItem(`${ACTIVE_LIST_KEY}:${email}`);
    const nextId = lists.some(list => list.id === activeListId) ? activeListId : lists.some(list => list.id === saved) ? saved : lists[0].id;
    if (nextId !== activeListId) activateList(nextId);
    else renderListOptions();
  }, error => { console.error(error); setSync('No se pudieron cargar tus listas', 'offline'); showToast('No se pudieron cargar las listas de esta cuenta.'); });
}
function closeShareDialog() { $('shareDialog').close(); }
function closeNewListDialog() { $('newListDialog').close(); }

$('today').textContent = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short' }).format(new Date()).replace('.', '').toUpperCase();
$('openAdd').addEventListener('click', () => { if (activeListId) openDialog(); else showToast('Primero crea o selecciona una lista.'); });
$('emptyAdd').addEventListener('click', () => { if (activeListId) openDialog(); else showToast('Primero crea o selecciona una lista.'); });
$('closeDialog').addEventListener('click', closeDialog);
$('cancelDialog').addEventListener('click', closeDialog);
$('giftDialog').addEventListener('click', event => { if (event.target === $('giftDialog')) closeDialog(); });
$('giftForm').addEventListener('submit', async event => {
  event.preventDefault();
  const existingId = $('recordId').value, isEditing = Boolean(existingId), id = existingId || crypto.randomUUID();
  const gift = { id, name: $('personName').value.trim(), gift: $('giftName').value.trim(), budget: Math.max(0, Number($('budget').value) || 0), price: Math.max(0, Number($('price').value) || 0), bought: $('isBought').checked };
  try {
    await writeGift(gift);
    if (isEditing) { closeDialog(); showToast('Cambios guardados'); }
    else { $('giftForm').reset(); $('recordId').value = ''; $('dialogTitle').textContent = 'Agregar persona'; $('personName').focus(); showToast('Persona agregada a tu lista'); }
  } catch (error) { console.error(error); showToast('No se pudo guardar. Revisa la conexión y permisos de Firebase.'); }
});
$('giftRows').addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]'); if (!button) return;
  const gift = gifts.find(item => item.id === button.dataset.id); if (!gift) return;
  if (button.dataset.action === 'edit') openDialog(gift);
  if (button.dataset.action === 'delete') {
    try { await deleteGift(gift.id); showToast('Persona eliminada de tu lista'); }
    catch (error) { console.error(error); showToast('No se pudo eliminar. Revisa los permisos de Firebase.'); }
  }
});
['searchInput', 'statusFilter', 'sortFilter'].forEach(id => $(id).addEventListener(id === 'searchInput' ? 'input' : 'change', render));
$('listSelect').addEventListener('change', event => activateList(event.target.value));
$('createListButton').addEventListener('click', () => { $('newListForm').reset(); $('newListDialog').showModal(); $('newListName').focus(); });
$('closeNewListDialog').addEventListener('click', closeNewListDialog);
$('cancelNewListDialog').addEventListener('click', closeNewListDialog);
$('newListDialog').addEventListener('click', event => { if (event.target === $('newListDialog')) closeNewListDialog(); });
$('newListForm').addEventListener('submit', async event => {
  event.preventDefault();
  try { await createListForUser($('newListName').value.trim()); closeNewListDialog(); }
  catch (error) { console.error(error); showToast('No se pudo crear la lista. Revisa tu conexión.'); }
});
$('shareButton').addEventListener('click', () => $('shareDialog').showModal());
$('closeShareDialog').addEventListener('click', closeShareDialog);
$('cancelShareDialog').addEventListener('click', closeShareDialog);
$('shareDialog').addEventListener('click', event => { if (event.target === $('shareDialog')) closeShareDialog(); });
$('shareForm').addEventListener('submit', async event => {
  event.preventDefault();
  const email = $('collaboratorEmail').value.trim().toLowerCase(), list = selectedList();
  if (!list) { showToast('Selecciona una lista primero.'); return; }
  if (!email || email === currentUser?.email?.toLowerCase()) { showToast('Ingresa el correo de otra persona.'); return; }
  try {
    const memberRef = firestoreApi.doc(db, 'listas', activeListId, 'members', email);
    const existing = await firestoreApi.getDoc(memberRef);
    if (existing.exists()) { showToast('Esa persona ya tiene acceso.'); return; }
    const batch = firestoreApi.writeBatch(db);
    batch.set(memberRef, { email, role: 'editor', addedBy: currentUser.email.toLowerCase(), addedAt: firestoreApi.serverTimestamp() });
    batch.set(listIndexRef(email, activeListId), { listId: activeListId, name: list.name, email, ownerEmail: list.ownerEmail, role: 'editor', createdAt: firestoreApi.serverTimestamp() });
    await batch.commit(); $('shareForm').reset(); showToast('Lista compartida. La persona debe entrar con ese correo de Google.');
  } catch (error) { console.error(error); showToast('No se pudo compartir la lista. Revisa tu conexión y acceso.'); }
});
$('collaboratorList').addEventListener('click', async event => {
  const button = event.target.closest('button[data-email]'); if (!button) return;
  const email = button.dataset.email, list = selectedList();
  if (!list || email === list.ownerEmail || email === currentUser?.email?.toLowerCase()) return;
  try {
    const batch = firestoreApi.writeBatch(db);
    batch.delete(firestoreApi.doc(db, 'listas', activeListId, 'members', email));
    batch.delete(listIndexRef(email, activeListId));
    await batch.commit(); showToast('Se quitó el acceso a esta lista.');
  } catch (error) { console.error(error); showToast('No se pudo quitar el acceso.'); }
});

async function initFirebase() {
  const version = '13.4.0';
  const [appApi, authApi, fsApi] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${version}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${version}/firebase-auth.js`),
    import(`https://www.gstatic.com/firebasejs/${version}/firebase-firestore.js`)
  ]);
  firestoreApi = fsApi;
  const app = appApi.initializeApp(firebaseConfig);
  auth = authApi.getAuth(app); db = fsApi.getFirestore(app);
  $('authButton').classList.remove('hidden');
  $('authButton').addEventListener('click', async () => {
    try {
      if (auth.currentUser) await authApi.signOut(auth);
      else await authApi.signInWithPopup(auth, new authApi.GoogleAuthProvider());
    } catch (error) { console.error(error); showToast('No se pudo completar el acceso con Google.'); }
  });
  authApi.onAuthStateChanged(auth, async user => {
    const generation = ++authGeneration;
    stopListListeners(); if (unsubscribeLists) { unsubscribeLists(); unsubscribeLists = null; }
    currentUser = user; lists = []; activeListId = null; gifts = []; render(); renderListOptions();
    if (!user) {
      $('authButton').textContent = 'Conectar con Google';
      setSync('Inicia sesión para ver tus listas', 'offline'); return;
    }
    $('authButton').textContent = 'Salir';
    setSync('Buscando tus listas…');
    try { await initializeUserLists(user, generation); }
    catch (error) {
      console.error(error); setSync('No se pudieron preparar tus listas', 'offline');
      showToast(error.code === 'permission-denied' ? 'Vuelve a iniciar sesión con la cuenta autorizada.' : 'No se pudo abrir la lista. Intenta recargar la página.');
    }
  });
}

if (configured) {
  setSync('Conectando con Firebase…');
  initFirebase().catch(error => { console.error(error); setSync('No se pudo conectar con Firebase', 'offline'); showToast('Abre esta página por HTTP/HTTPS y revisa la configuración de Firebase.'); });
} else {
  gifts = loadGifts(); $('authButton').classList.add('hidden'); setSync('Guardado en este navegador');
}
render();
