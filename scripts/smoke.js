import { io } from "socket.io-client";

const url = process.env.URL || "http://localhost:3000";
const room = "general";
const N = Number(process.env.CLIENTS || 5);

const sockets = [];
for (let i = 0; i < N; i++) {
  const s = io(url, { transports: ['websocket'] });
  s.on("connect", () => s.emit("join", { name: `bot${i}`, room }));
  s.on("joined", () => s.emit("message", { text: `hi from bot${i}` }));
  s.on("message", (m) => { if (i === 0) console.log("recv", m.text); });
  sockets.push(s);
}
setTimeout(() => sockets.forEach(s => s.close()), 5000);
