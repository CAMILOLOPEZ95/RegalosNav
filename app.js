import { firebaseConfig, workspaceId } from './firebase-config.js';

const STORAGE_KEY = 'navidad-en-lista-v1';
const INITIAL_OWNER_EMAIL = 'jccamilolp@gmail.com';
const DEFAULT_COLLABORATOR_EMAIL = 'paulaandreacaviedesmedina@gmail.com';
const $ = (id) => document.getElementById(id);
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const configured = Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId);
let gifts = [];
let db, auth, firestoreApi, unsubscribeGifts, unsubscribeMembers, toastTimer;
let currentUser = null;

function loadGifts() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch { return []; }
}
function saveLocal() { localStorage.setItem(STORAGE_KEY, JSON.stringify(gifts)); }
function setSync(message, mode = '') { $('syncState').innerHTML = `<i></i> ${escapeHtml(message)}`; $('syncState').className = `sync-state ${mode}`; }
function showToast(message) {
  const toast = $('toast'); toast.textContent = message; toast.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2300);
}
function initials(name) { return name.trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join(''); }
function render() {
  const totalBudget = gifts.reduce((sum, gift) => sum + gift.budget, 0);
  const totalSpent = gifts.reduce((sum, gift) => sum + gift.price, 0);
  $('totalBudget').textContent = money.format(totalBudget);
  $('totalSpent').textContent = money.format(totalSpent);
  $('totalRemaining').textContent = money.format(totalBudget - totalSpent);
  const withPrice = gifts.filter(gift => gift.price > 0).length;
  $('spentCaption').textContent = `${withPrice} ${withPrice === 1 ? 'regalo con precio' : 'regalos con precio'}`;
  $('overallProgress').style.width = `${totalBudget ? Math.min(100, totalSpent / totalBudget * 100) : 0}%`;
  $('giftCount').textContent = gifts.length;
  const query = $('searchInput').value.trim().toLocaleLowerCase('es');
  const status = $('statusFilter').value;
  let shown = gifts.filter(gift => `${gift.name} ${gift.gift}`.toLocaleLowerCase('es').includes(query) && (status === 'all' || (status === 'bought') === gift.bought));
  const sort = $('sortFilter').value;
  shown.sort((a, b) => sort === 'budget-high' ? b.budget - a.budget : sort === 'budget-low' ? a.budget - b.budget : sort === 'spent-high' ? b.price - a.price : a.name.localeCompare(b.name, 'es'));
  $('giftRows').innerHTML = shown.map(gift => {
    const remaining = gift.budget - gift.price;
    return `<tr>
      <td><div class="person-cell"><span class="avatar">${escapeHtml(initials(gift.name))}</span><span class="person-name">${escapeHtml(gift.name)}</span></div></td>
      <td><span class="gift-title">${gift.gift ? escapeHtml(gift.gift) : '<span class="subtle">Sin definir todavía</span>'}</span></td>
      <td><span class="money">${money.format(gift.budget)}</span></td>
      <td><span class="money">${gift.price ? money.format(gift.price) : '—'}</span><span class="remaining ${remaining < 0 ? 'over' : ''}">${gift.price ? (remaining < 0 ? `Excedido ${money.format(Math.abs(remaining))}` : `Quedan ${money.format(remaining)}`) : 'Aún sin comprar'}</span></td>
      <td><span class="badge ${gift.bought ? 'bought' : 'pending'}">${gift.bought ? 'Comprado' : 'Pendiente'}</span></td>
      <td><div class="actions"><button class="icon-button" data-action="edit" data-id="${gift.id}" aria-label="Editar ${escapeHtml(gift.name)}" title="Editar">✎</button><button class="icon-button delete" data-action="delete" data-id="${gift.id}" aria-label="Eliminar ${escapeHtml(gift.name)}" title="Eliminar">⌫</button></div></td>
    </tr>`;
  }).join('');
  $('emptyState').classList.toggle('hidden', gifts.length !== 0);
  $('noResults').classList.toggle('hidden', gifts.length === 0 || shown.length !== 0);
  $('listCaption').textContent = `${shown.length} ${shown.length === 1 ? 'persona' : 'personas'}${shown.length !== gifts.length ? ` de ${gifts.length}` : ''}`;
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])); }
function openDialog(gift) {
  $('giftForm').reset(); $('recordId').value = gift?.id || '';
  $('dialogTitle').textContent = gift ? 'Editar persona' : 'Agregar persona';
  if (gift) { $('personName').value = gift.name; $('giftName').value = gift.gift; $('budget').value = gift.budget || ''; $('price').value = gift.price || ''; $('isBought').checked = gift.bought; }
  $('giftDialog').showModal(); $('personName').focus();
}
function closeDialog() { $('giftDialog').close(); }
async function writeGift(gift) {
  if (!configured) { const index = gifts.findIndex(item => item.id === gift.id); if (index === -1) gifts.push(gift); else gifts[index] = gift; saveLocal(); render(); return; }
  const { doc, setDoc } = firestoreApi;
  await setDoc(doc(db, 'workspaces', workspaceId, 'regalos', gift.id), gift);
}
async function deleteGift(id) {
  if (!configured) { gifts = gifts.filter(item => item.id !== id); saveLocal(); render(); return; }
  await firestoreApi.deleteDoc(firestoreApi.doc(db, 'workspaces', workspaceId, 'regalos', id));
}

function renderCollaborators(members) {
  $('collaboratorList').innerHTML = members.map(member => `<li><span>${escapeHtml(member.email)}</span>${member.email.toLowerCase() === INITIAL_OWNER_EMAIL ? '<small>Creador</small>' : `<button type="button" class="remove-collaborator" data-email="${escapeHtml(member.email)}">Quitar</button>`}</li>`).join('');
}

function closeShareDialog() { $('shareDialog').close(); }

$('today').textContent = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short' }).format(new Date()).replace('.', '').toUpperCase();
$('openAdd').addEventListener('click', () => openDialog());
$('emptyAdd').addEventListener('click', () => openDialog());
$('closeDialog').addEventListener('click', closeDialog);
$('cancelDialog').addEventListener('click', closeDialog);
$('giftDialog').addEventListener('click', event => { if (event.target === $('giftDialog')) closeDialog(); });
$('giftForm').addEventListener('submit', async event => {
  event.preventDefault();
  const existingId = $('recordId').value;
  const isEditing = Boolean(existingId);
  const id = existingId || crypto.randomUUID();
  const gift = { id, name: $('personName').value.trim(), gift: $('giftName').value.trim(), budget: Math.max(0, Number($('budget').value) || 0), price: Math.max(0, Number($('price').value) || 0), bought: $('isBought').checked };
  try {
    await writeGift(gift);
    if (isEditing) {
      closeDialog();
      showToast('Cambios guardados');
    } else {
      $('giftForm').reset();
      $('recordId').value = '';
      $('dialogTitle').textContent = 'Agregar persona';
      $('personName').focus();
      showToast('Persona agregada a tu lista');
    }
  }
  catch (error) { console.error(error); showToast('No se pudo guardar. Revisa la conexión y permisos de Firebase.'); }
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
$('shareButton').addEventListener('click', () => $('shareDialog').showModal());
$('closeShareDialog').addEventListener('click', closeShareDialog);
$('cancelShareDialog').addEventListener('click', closeShareDialog);
$('shareDialog').addEventListener('click', event => { if (event.target === $('shareDialog')) closeShareDialog(); });
$('shareForm').addEventListener('submit', async event => {
  event.preventDefault();
  const email = $('collaboratorEmail').value.trim().toLowerCase();
  if (!email || email === currentUser?.email?.toLowerCase()) { showToast('Ingresa el correo de otra persona.'); return; }
  try {
    const ref = firestoreApi.doc(db, 'workspaces', workspaceId, 'members', email);
    const existing = await firestoreApi.getDoc(ref);
    if (existing.exists()) { showToast('Esa persona ya tiene acceso.'); return; }
    await firestoreApi.setDoc(ref, { email, addedBy: currentUser.email, addedAt: firestoreApi.serverTimestamp() });
    $('shareForm').reset(); showToast('Acceso compartido. La persona debe entrar con ese correo de Google.');
  } catch (error) { console.error(error); showToast('No se pudo compartir la lista. Revisa tu conexión.'); }
});
$('collaboratorList').addEventListener('click', async event => {
  const button = event.target.closest('button[data-email]'); if (!button) return;
  try {
    await firestoreApi.deleteDoc(firestoreApi.doc(db, 'workspaces', workspaceId, 'members', button.dataset.email));
    showToast('Se quitó el acceso a la lista.');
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
    if (unsubscribeGifts) { unsubscribeGifts(); unsubscribeGifts = null; }
    if (unsubscribeMembers) { unsubscribeMembers(); unsubscribeMembers = null; }
    currentUser = user;
    $('shareButton').classList.add('hidden');
    if (!user) {
      gifts = []; render(); $('authButton').textContent = 'Conectar con Google';
      setSync('Inicia sesión para ver la lista compartida', 'offline'); return;
    }
    $('authButton').textContent = 'Salir';
    setSync('Comprobando acceso a la lista…');
    try {
      const workspaceRef = fsApi.doc(db, 'workspaces', workspaceId);
      let workspaceSnapshot = await fsApi.getDoc(workspaceRef);
      if (!workspaceSnapshot.exists()) {
        if (user.email?.toLowerCase() !== INITIAL_OWNER_EMAIL) {
          gifts = []; render(); setSync('El creador debe iniciar sesión primero', 'offline'); return;
        }
        await fsApi.setDoc(workspaceRef, { ownerUid: user.uid, ownerEmail: user.email.toLowerCase() });
        await Promise.all([
          fsApi.setDoc(fsApi.doc(db, 'workspaces', workspaceId, 'members', user.email.toLowerCase()), { email: user.email.toLowerCase(), role: 'owner', addedBy: user.email.toLowerCase(), addedAt: fsApi.serverTimestamp() }),
          fsApi.setDoc(fsApi.doc(db, 'workspaces', workspaceId, 'members', DEFAULT_COLLABORATOR_EMAIL), { email: DEFAULT_COLLABORATOR_EMAIL, addedBy: user.email.toLowerCase(), addedAt: fsApi.serverTimestamp() })
        ]);
        workspaceSnapshot = await fsApi.getDoc(workspaceRef);
      }
      const workspace = workspaceSnapshot.data();
      const isOwner = workspace.ownerUid === user.uid;
      const memberRef = fsApi.doc(db, 'workspaces', workspaceId, 'members', user.email.toLowerCase());
      let membership = await fsApi.getDoc(memberRef);
      if (isOwner && !membership.exists()) {
        await fsApi.setDoc(memberRef, { email: user.email.toLowerCase(), role: 'owner', addedBy: user.email.toLowerCase(), addedAt: fsApi.serverTimestamp() });
        membership = await fsApi.getDoc(memberRef);
      }
      if (!membership.exists()) {
        gifts = []; render(); setSync('Esta cuenta aún no tiene acceso', 'offline');
        showToast('Pide al creador que comparta la lista con este correo.'); return;
      }
      if (isOwner) $('shareButton').classList.remove('hidden');
      setSync(`Compartida · ${user.email}`, 'online');
    const collectionRef = fsApi.collection(db, 'workspaces', workspaceId, 'regalos');
    unsubscribeGifts = fsApi.onSnapshot(collectionRef, snapshot => {
      gifts = snapshot.docs.map(item => ({ id: item.id, ...item.data() })); render(); setSync('Sincronizado en tiempo real', 'online');
    }, error => { console.error(error); setSync('Error de permisos o conexión', 'offline'); showToast('Firebase rechazó la lectura. Revisa firestore.rules.'); });
      if (isOwner) {
        const membersRef = fsApi.collection(db, 'workspaces', workspaceId, 'members');
        unsubscribeMembers = fsApi.onSnapshot(membersRef, snapshot => renderCollaborators(snapshot.docs.map(item => item.data()).sort((a, b) => a.email.localeCompare(b.email))));
      } else {
        renderCollaborators([]);
      }
    } catch (error) {
      console.error(error); gifts = []; render(); setSync('No se pudo comprobar el acceso', 'offline');
      if (error.code === 'permission-denied') {
        setSync('Esta cuenta aún no tiene acceso', 'offline');
        showToast('Pide al creador que comparta la lista con este correo.');
      } else {
        showToast('No se pudo abrir la lista. Revisa tu conexión.');
      }
    }
  });
}

if (configured) {
  gifts = [];
  setSync('Conectando a la lista compartida…');
  initFirebase().catch(error => { console.error(error); setSync('No se pudo conectar con Firebase', 'offline'); showToast('Abre esta página por HTTP/HTTPS y revisa la configuración de Firebase.'); });
} else {
  gifts = loadGifts();
  $('authButton').classList.add('hidden');
  setSync('Guardado en este navegador');
}
render();
