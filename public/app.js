(() => {
  const SESSION_KEY = 'realtime.session';

  const els = {
    authPanel: document.getElementById('authPanel'),
    appPanel: document.getElementById('appPanel'),
    tabLogin: document.getElementById('tabLogin'),
    tabRegister: document.getElementById('tabRegister'),
    username: document.getElementById('username'),
    password: document.getElementById('password'),
    authBtn: document.getElementById('authBtn'),
    status: document.getElementById('status'),
    ownedCount: document.getElementById('ownedCount'),
    newRoomId: document.getElementById('newRoomId'),
    createRoomBtn: document.getElementById('createRoomBtn'),
    roomSelect: document.getElementById('roomSelect'),
    roomUsersBox: document.getElementById('roomUsersBox'),
    roomUsersPreview: document.getElementById('roomUsersPreview'),
    joinRoomBtn: document.getElementById('joinRoomBtn'),
    deleteRoomBtn: document.getElementById('deleteRoomBtn'),
    currentRoomLabel: document.getElementById('currentRoomLabel'),
    leaveBtn: document.getElementById('leaveBtn'),
    kind: document.getElementById('kind'),
    message: document.getElementById('message'),
    sendBtn: document.getElementById('sendBtn'),
    events: document.getElementById('events'),
    users: document.getElementById('users'),
  };

  let mode = 'login';
  let token = null;
  let username = null;
  let role = null;
  let socket = null;
  let rooms = [];
  let selectedRoomId = null;
  let currentRoom = null;

  function setStatus(text, isError = false) {
    els.status.textContent = text;
    els.status.classList.toggle('error', isError);
  }

  function saveSession(extra = {}) {
    if (!token || !username) {
      return;
    }
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        accessToken: token,
        username,
        role,
        currentRoom,
        selectedRoomId,
        ...extra,
      }),
    );
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
  }

  function waitForConnect() {
    if (socket?.connected) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Socket connect timeout')), 10000);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      socket.once('connect_error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  async function applyJoinedRoom(ack) {
    currentRoom = ack.data.room;
    selectedRoomId = currentRoom;
    els.roomSelect.value = currentRoom;
    els.currentRoomLabel.textContent = currentRoom;
    els.leaveBtn.disabled = false;
    els.sendBtn.disabled = false;
    renderEvents(ack.data.events || []);
    renderUsers(ack.data.users || []);
    els.roomUsersBox.classList.remove('hidden');
    els.joinRoomBtn.disabled = false;
    const room = rooms.find((r) => r.id === currentRoom);
    const canDelete = room && (room.createdBy === username || role === 'admin');
    els.deleteRoomBtn.classList.toggle('hidden', !canDelete);
    renderPreviewUsers(ack.data.users || []);
    saveSession();
    setStatus(`В комнате ${currentRoom}`);
  }

  async function rejoinRoom(roomId) {
    if (!roomId || !socket) {
      return;
    }
    if (!rooms.some((r) => r.id === roomId)) {
      currentRoom = null;
      selectedRoomId = null;
      saveSession();
      return;
    }
    await selectRoom(roomId);
    const ack = await emitAck('room:join', { room: roomId });
    if (!ack?.ok) {
      currentRoom = null;
      saveSession();
      setStatus(ack?.error || 'Не удалось восстановить комнату', true);
      return;
    }
    await applyJoinedRoom(ack);
  }

  function showAuth() {
    els.authPanel.classList.remove('hidden');
    els.appPanel.classList.add('hidden');
  }

  function showApp() {
    els.authPanel.classList.add('hidden');
    els.appPanel.classList.remove('hidden');
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(path, { ...options, headers });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) {
        clearSession();
      }
      const message = Array.isArray(body.message)
        ? body.message.join('; ')
        : body.message || `HTTP ${res.status}`;
      const err = new Error(message);
      err.status = res.status;
      throw err;
    }
    return body;
  }

  function emitAck(event, payload) {
    return new Promise((resolve) => {
      socket.emit(event, payload, (ack) => resolve(ack));
    });
  }

  function updateOwnedCount() {
    const owned = rooms.filter((r) => r.createdBy === username).length;
    els.ownedCount.textContent = `${owned}/5`;
  }

  function renderRooms() {
    const previous = selectedRoomId;
    els.roomSelect.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = rooms.length ? '— выберите комнату —' : '— нет комнат —';
    els.roomSelect.appendChild(placeholder);

    for (const room of rooms) {
      const option = document.createElement('option');
      option.value = room.id;
      option.textContent = `${room.id} (владелец: ${room.createdBy}, онлайн: ${room.onlineCount})`;
      els.roomSelect.appendChild(option);
    }

    if (previous && rooms.some((r) => r.id === previous)) {
      els.roomSelect.value = previous;
    } else {
      selectedRoomId = null;
      els.roomUsersBox.classList.add('hidden');
      els.joinRoomBtn.disabled = true;
      els.deleteRoomBtn.classList.add('hidden');
    }
    updateOwnedCount();
  }

  function renderPreviewUsers(users) {
    els.roomUsersPreview.innerHTML = '';
    for (const user of users) {
      const li = document.createElement('li');
      li.textContent = user;
      els.roomUsersPreview.appendChild(li);
    }
  }

  function renderEvents(events) {
    els.events.innerHTML = '';
    for (const event of events) {
      prependEvent(event);
    }
  }

  function prependEvent(event) {
    const li = document.createElement('li');
    li.innerHTML = `
      <div><span class="kind">${escapeHtml(event.kind)}</span><strong>${escapeHtml(event.author)}</strong>: ${escapeHtml(event.message)}</div>
      <div class="meta">${escapeHtml(event.timestamp)}</div>
    `;
    els.events.prepend(li);
  }

  function renderUsers(users) {
    els.users.innerHTML = '';
    for (const user of users) {
      const li = document.createElement('li');
      li.textContent = user;
      els.users.appendChild(li);
    }
  }

  async function selectRoom(roomId) {
    selectedRoomId = roomId || null;
    if (!selectedRoomId) {
      els.roomUsersBox.classList.add('hidden');
      els.joinRoomBtn.disabled = true;
      els.deleteRoomBtn.classList.add('hidden');
      renderPreviewUsers([]);
      return;
    }

    els.roomUsersBox.classList.remove('hidden');
    const room = rooms.find((r) => r.id === selectedRoomId);
    const canDelete = room && (room.createdBy === username || role === 'admin');
    els.deleteRoomBtn.classList.toggle('hidden', !canDelete);
    els.joinRoomBtn.disabled = false;
    try {
      const data = await api(`/rooms/${encodeURIComponent(selectedRoomId)}/users`);
      renderPreviewUsers(data.users || []);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  }

  function connectSocket() {
    if (socket) {
      socket.disconnect();
    }
    socket = io({ auth: { token } });

    socket.on('connect', () => {
      setStatus(`Онлайн как ${username} (${role})`);
    });

    socket.on('connect_error', (err) => {
      setStatus(`WS ошибка: ${err.message}`, true);
      if (String(err.message).toLowerCase().includes('unauthorized')) {
        clearSession();
        token = null;
        showAuth();
      }
    });

    socket.on('room:created', (room) => {
      const idx = rooms.findIndex((r) => r.id === room.id);
      if (idx >= 0) {
        rooms[idx] = room;
      } else {
        rooms.push(room);
      }
      rooms.sort((a, b) => a.id.localeCompare(b.id));
      renderRooms();
    });

    socket.on('room:deleted', ({ id }) => {
      rooms = rooms.filter((r) => r.id !== id);
      if (selectedRoomId === id) {
        selectedRoomId = null;
        els.roomSelect.value = '';
        els.roomUsersBox.classList.add('hidden');
      }
      if (currentRoom === id) {
        currentRoom = null;
        els.currentRoomLabel.textContent = '—';
        els.leaveBtn.disabled = true;
        els.sendBtn.disabled = true;
        renderEvents([]);
        renderUsers([]);
        saveSession();
      }
      renderRooms();
    });

    socket.on('event:new', (event) => {
      if (event.room === currentRoom) {
        prependEvent(event);
      }
    });

    socket.on('user:list', (payload) => {
      if (payload.room === currentRoom) {
        renderUsers(payload.users || []);
      }
      const room = rooms.find((r) => r.id === payload.room);
      if (room) {
        room.onlineCount = (payload.users || []).length;
        renderRooms();
      }
    });
  }

  async function refreshRooms() {
    const data = await api('/rooms');
    rooms = data.rooms || [];
    renderRooms();
  }

  async function afterAuth(auth, { persist = true, resumeRoom = null } = {}) {
    token = auth.accessToken;
    username = auth.username;
    role = auth.role;
    if (persist) {
      saveSession();
    }
    showApp();
    connectSocket();
    await waitForConnect();
    await refreshRooms();
    const roomToResume = resumeRoom || currentRoom;
    if (roomToResume) {
      await rejoinRoom(roomToResume);
    } else {
      setStatus(`Вы вошли как ${username}`);
    }
  }

  async function restoreSession() {
    const saved = loadSession();
    if (!saved?.accessToken) {
      return;
    }
    token = saved.accessToken;
    username = saved.username;
    role = saved.role;
    currentRoom = saved.currentRoom || null;
    selectedRoomId = saved.selectedRoomId || saved.currentRoom || null;
    try {
      await api('/rooms');
      await afterAuth(saved, {
        persist: false,
        resumeRoom: saved.currentRoom || null,
      });
    } catch (err) {
      clearSession();
      token = null;
      username = null;
      role = null;
      currentRoom = null;
      selectedRoomId = null;
      showAuth();
      if (err?.status !== 401) {
        setStatus(err instanceof Error ? err.message : String(err), true);
      } else {
        setStatus('Сессия истекла — войдите снова');
      }
    }
  }

  async function submitAuth() {
    try {
      const payload = {
        username: els.username.value.trim(),
        password: els.password.value,
      };
      if (mode === 'register') {
        await api('/auth/register', { method: 'POST', body: JSON.stringify(payload) });
        const auth = await api('/auth/login', { method: 'POST', body: JSON.stringify(payload) });
        await afterAuth(auth);
      } else {
        const auth = await api('/auth/login', { method: 'POST', body: JSON.stringify(payload) });
        await afterAuth(auth);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function createRoom() {
    try {
      const id = els.newRoomId.value.trim();
      await api('/rooms', { method: 'POST', body: JSON.stringify({ id }) });
      els.newRoomId.value = '';
      await refreshRooms();
      els.roomSelect.value = id;
      await selectRoom(id);
      setStatus(`Комната ${id} создана`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function joinSelectedRoom() {
    if (!selectedRoomId || !socket) return;
    const ack = await emitAck('room:join', { room: selectedRoomId });
    if (!ack?.ok) {
      setStatus(ack?.error || 'Не удалось войти', true);
      return;
    }
    await applyJoinedRoom(ack);
  }

  async function leaveRoom() {
    if (!socket || !currentRoom) return;
    const ack = await emitAck('room:leave', { room: currentRoom });
    if (!ack?.ok) {
      setStatus(ack?.error || 'Ошибка выхода', true);
      return;
    }
    currentRoom = null;
    els.currentRoomLabel.textContent = '—';
    els.leaveBtn.disabled = true;
    els.sendBtn.disabled = true;
    renderEvents([]);
    renderUsers([]);
    saveSession();
    setStatus('Комната покинута');
  }

  async function deleteSelectedRoom() {
    if (!selectedRoomId) return;
    try {
      await api(`/rooms/${encodeURIComponent(selectedRoomId)}`, { method: 'DELETE' });
      setStatus(`Комната ${selectedRoomId} удалена`);
      selectedRoomId = null;
      els.roomUsersBox.classList.add('hidden');
      await refreshRooms();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function sendEvent() {
    if (!socket || !currentRoom) return;
    const ack = await emitAck('event:new', {
      room: currentRoom,
      kind: els.kind.value,
      message: els.message.value.trim(),
    });
    if (!ack?.ok) {
      setStatus(ack?.error || 'Не удалось отправить', true);
      return;
    }
    els.message.value = '';
    setStatus('Событие отправлено');
  }

  els.tabLogin.addEventListener('click', () => {
    mode = 'login';
    els.tabLogin.classList.add('active');
    els.tabRegister.classList.remove('active');
    els.authBtn.textContent = 'Войти';
  });

  els.tabRegister.addEventListener('click', () => {
    mode = 'register';
    els.tabRegister.classList.add('active');
    els.tabLogin.classList.remove('active');
    els.authBtn.textContent = 'Зарегистрироваться';
  });

  els.authBtn.addEventListener('click', submitAuth);
  els.createRoomBtn.addEventListener('click', createRoom);
  els.joinRoomBtn.addEventListener('click', joinSelectedRoom);
  els.leaveBtn.addEventListener('click', leaveRoom);
  els.deleteRoomBtn.addEventListener('click', deleteSelectedRoom);
  els.sendBtn.addEventListener('click', sendEvent);
  els.roomSelect.addEventListener('change', () => {
    selectRoom(els.roomSelect.value);
  });

  restoreSession();
})();
