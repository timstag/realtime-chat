const socket = io({ transports: ['websocket', 'polling'] });

const joinForm = document.getElementById('joinForm');
const msgForm = document.getElementById('msgForm');
const chat = document.getElementById('chat');
const roomName = document.getElementById('roomName');
const typingEl = document.getElementById('typing');
const messages = document.getElementById('messages');
const nameEl = document.getElementById('name');
const roomEl = document.getElementById('room');
const msgEl = document.getElementById('msg');

let typingTimeout;
let joined = false;

joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  socket.emit('join', { name: nameEl.value, room: roomEl.value });
});

msgForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = msgEl.value.trim();
  if (!text) return;
  socket.emit('message', { text });
  msgEl.value = '';
  socket.emit('typing', false);
});

msgEl.addEventListener('input', () => {
  socket.emit('typing', true);
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => socket.emit('typing', false), 800);
});

socket.on('joined', ({ you, room }) => {
  joined = true;
  roomName.textContent = `Room: ${room} — You: ${you}`;
  joinForm.classList.add('hidden');
  chat.classList.remove('hidden');
});

socket.on('message', (msg) => pushMsg(msg));
socket.on('system', (text) => pushSystem(text));
socket.on('typing', ({ name, isTyping }) => {
  typingEl.textContent = isTyping ? `${name} is typing…` : '';
});

socket.on('errorMsg', (text) => pushError(text));

function pushMsg({ name, text, ts }) {
  const li = document.createElement('li');
  li.className = 'msg';
  const date = new Date(ts || Date.now()).toLocaleTimeString();
  li.innerHTML = `<div class="meta">${name} — ${date}</div><div>${escape(text)}</div>`;
  messages.appendChild(li);
  messages.scrollTop = messages.scrollHeight;
}
function pushSystem(text) {
  const li = document.createElement('li');
  li.className = 'msg system';
  li.textContent = text;
  messages.appendChild(li);
  messages.scrollTop = messages.scrollHeight;
}
function pushError(text) {
  const li = document.createElement('li');
  li.className = 'msg error';
  li.textContent = text;
  messages.appendChild(li);
  messages.scrollTop = messages.scrollHeight;
}
function escape(s) {
  return s.replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
