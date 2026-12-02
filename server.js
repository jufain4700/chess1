"use strict";

const crypto = require("node:crypto");
const http = require("node:http");
const { WebSocket, WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const ROOM_TTL = 30 * 60 * 1000;
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean)
);
const rooms = new Map();

const server = http.createServer((request, response) => {
  if (request.url === "/" || request.url === "/health") {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ status: "ok", rooms: rooms.size }));
    return;
  }
  response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  response.end("Not found");
});

const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: 1024 });

server.on("upgrade", (request, socket, head) => {
  const origin = request.headers.origin;
  if (origin && allowedOrigins.size && !allowedOrigins.has(origin)) {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  webSocketServer.handleUpgrade(request, socket, head, webSocket => {
    webSocketServer.emit("connection", webSocket, request);
  });
});

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function sendError(socket, code, message) {
  send(socket, { type: "error", code, message });
}

function clearRoom(room, notification) {
  rooms.delete(room.code);
  for (const player of room.players) {
    player.roomCode = null;
    player.color = null;
    if (notification) send(player, notification);
  }
}

function leaveRoom(socket) {
  const room = rooms.get(socket.roomCode);
  if (!room) {
    socket.roomCode = null;
    socket.color = null;
    return;
  }
  clearRoom(room, { type: "opponent_left" });
}

function createRoomCode() {
  let code;
  do {
    code = Array.from({ length: 6 }, () => ROOM_ALPHABET[crypto.randomInt(ROOM_ALPHABET.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function parseMove(candidate) {
  if (!candidate || typeof candidate !== "object") return null;
  const validSquare = square => square &&
    Number.isInteger(square.row) && square.row >= 0 && square.row < 8 &&
    Number.isInteger(square.col) && square.col >= 0 && square.col < 8;
  if (!validSquare(candidate.from) || !validSquare(candidate.to)) return null;
  if (candidate.from.row === candidate.to.row && candidate.from.col === candidate.to.col) return null;
  if (candidate.promotion !== undefined && !["q", "r", "b", "n"].includes(candidate.promotion)) return null;
  return {
    from: { row: candidate.from.row, col: candidate.from.col },
    to: { row: candidate.to.row, col: candidate.to.col },
    ...(candidate.promotion ? { promotion: candidate.promotion } : {})
  };
}

function handleMessage(socket, message) {
  if (!message || typeof message !== "object" || typeof message.type !== "string") {
    sendError(socket, "invalid_message", "تعذر فهم الطلب.");
    return;
  }

  if (message.type === "create_room") {
    leaveRoom(socket);
    const code = createRoomCode();
    const room = {
      code,
      players: [socket],
      turn: "w",
      ready: { w: false, b: false },
      started: false,
      createdAt: Date.now()
    };
    rooms.set(code, room);
    socket.roomCode = code;
    socket.color = "w";
    send(socket, { type: "room_created", code, color: "w" });
    return;
  }

  if (message.type === "join_room") {
    const code = typeof message.code === "string" ? message.code.toUpperCase() : "";
    const room = rooms.get(code);
    if (!room) {
      sendError(socket, "room_not_found", "لم يتم العثور على الغرفة. تحقق من الرمز.");
      return;
    }
    if (room.players.length >= 2 || room.players.includes(socket)) {
      sendError(socket, "room_full", "الغرفة ممتلئة أو أنت متصل بها بالفعل.");
      return;
    }
    leaveRoom(socket);
    room.players.push(socket);
    socket.roomCode = code;
    socket.color = "b";
    send(socket, { type: "room_joined", code, color: "b" });
    send(room.players[0], { type: "opponent_joined" });
    return;
  }

  const room = rooms.get(socket.roomCode);
  if (!room || !room.players.includes(socket)) {
    sendError(socket, "not_in_room", "أنشئ غرفة أو انضم إلى غرفة أولًا.");
    return;
  }

  if (message.type === "set_ready") {
    if (room.players.length !== 2) {
      sendError(socket, "opponent_missing", "انتظر انضمام اللاعب الآخر قبل إعلان الجاهزية.");
      return;
    }
    if (room.started) {
      sendError(socket, "game_started", "بدأت المباراة بالفعل.");
      return;
    }
    if (typeof message.ready !== "boolean") {
      sendError(socket, "invalid_ready_status", "حالة الجاهزية غير صالحة.");
      return;
    }
    room.ready[socket.color] = message.ready;
    for (const player of room.players) {
      const opponentColor = player.color === "w" ? "b" : "w";
      send(player, {
        type: "ready_status",
        youReady: room.ready[player.color],
        opponentReady: room.ready[opponentColor]
      });
    }
    if (room.ready.w && room.ready.b) {
      room.started = true;
      for (const player of room.players) send(player, { type: "game_started" });
    }
    return;
  }

  if (message.type === "move") {
    if (!room.started) {
      sendError(socket, "game_not_started", "اضغطا «أنا جاهز» لبدء المباراة أولًا.");
      return;
    }
    if (socket.color !== room.turn) {
      sendError(socket, "out_of_turn", "ليس دورك لتحريك قطعة.");
      return;
    }
    const move = parseMove(message.move);
    if (!move) {
      sendError(socket, "invalid_move", "النقلة المرسلة غير صالحة.");
      return;
    }
    const opponent = room.players.find(player => player !== socket);
    if (!opponent) {
      sendError(socket, "opponent_missing", "الخصم غير متصل.");
      return;
    }
    room.turn = room.turn === "w" ? "b" : "w";
    send(opponent, { type: "move", move, color: socket.color });
    return;
  }

  if (message.type === "end_game") {
    clearRoom(room, { type: "game_ended", by: socket.color });
    return;
  }

  if (message.type === "leave_room") {
    leaveRoom(socket);
    return;
  }

  sendError(socket, "unknown_action", "هذا الإجراء غير معروف.");
}

webSocketServer.on("connection", socket => {
  socket.isAlive = true;
  socket.roomCode = null;
  socket.color = null;
  socket.on("pong", () => { socket.isAlive = true; });
  socket.on("message", (data, isBinary) => {
    if (isBinary) {
      socket.close(1003, "Text messages only");
      return;
    }
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      socket.close(1007, "Invalid JSON");
      return;
    }
    handleMessage(socket, message);
  });
  socket.on("close", () => leaveRoom(socket));
  socket.on("error", error => console.error("WebSocket connection error:", error.message));
});

const heartbeat = setInterval(() => {
  for (const socket of webSocketServer.clients) {
    if (socket.isAlive === false) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    socket.ping();
  }
  for (const room of rooms.values()) {
    if (Date.now() - room.createdAt > ROOM_TTL) {
      clearRoom(room, { type: "room_expired" });
    }
  }
}, 30_000);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Chess relay listening on port ${PORT}`);
});

function shutdown() {
  clearInterval(heartbeat);
  for (const room of rooms.values()) clearRoom(room, { type: "server_shutdown" });
  webSocketServer.close();
  for (const socket of webSocketServer.clients) socket.terminate();
  server.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
