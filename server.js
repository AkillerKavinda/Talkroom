const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

app.use(express.static(path.join(__dirname, "public")));

const rooms = {};

function getPublicRooms() {
  return Object.values(rooms).map((room) => ({
    id: room.id,
    name: room.name,
    level: room.level,
    topic: room.topic,
    users: room.users.length,
    maxUsers: room.maxUsers
  }));
}

function broadcastRoomList() {
  io.emit("room-list", getPublicRooms());
}

io.on("connection", (socket) => {
  socket.on("get-rooms", () => {
    socket.emit("room-list", getPublicRooms());
  });

  socket.on("create-room", ({ name, level, topic, username }) => {
    const roomId = Math.random().toString(36).slice(2, 9);

    rooms[roomId] = {
      id: roomId,
      name: cleanText(name) || "English Practice Room",
      level: cleanText(level) || "Beginner",
      topic: cleanText(topic) || "Casual Chat",
      maxUsers: 8,
      users: []
    };

    joinRoom(socket, roomId, username);
    broadcastRoomList();
  });

  socket.on("join-room", ({ roomId, username }) => {
    joinRoom(socket, roomId, username);
    broadcastRoomList();
  });

  socket.on("leave-room", () => {
    leaveRoom(socket);
    broadcastRoomList();
  });

  socket.on("offer", (data) => {
    socket.to(data.to).emit("offer", {
      from: socket.id,
      offer: data.offer
    });
  });

  socket.on("answer", (data) => {
    socket.to(data.to).emit("answer", {
      from: socket.id,
      answer: data.answer
    });
  });

  socket.on("ice-candidate", (data) => {
    socket.to(data.to).emit("ice-candidate", {
      from: socket.id,
      candidate: data.candidate
    });
  });

  socket.on("disconnect", () => {
    leaveRoom(socket);
    broadcastRoomList();
  });
});

function cleanText(value) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, 60);
}

function joinRoom(socket, roomId, username) {
  const room = rooms[roomId];
  if (!room) return;

  if (socket.roomId) {
    leaveRoom(socket);
  }

  if (room.users.length >= room.maxUsers) {
    socket.emit("room-full");
    return;
  }

  socket.join(roomId);
  socket.roomId = roomId;
  socket.username = cleanText(username) || "Guest";

  const user = {
    id: socket.id,
    name: socket.username
  };

  room.users.push(user);

  socket.emit("joined-room", {
    room,
    selfId: socket.id,
    existingUsers: room.users.filter((u) => u.id !== socket.id)
  });

  socket.to(roomId).emit("user-joined", user);
}

function leaveRoom(socket) {
  const roomId = socket.roomId;
  if (!roomId || !rooms[roomId]) return;

  rooms[roomId].users = rooms[roomId].users.filter((u) => u.id !== socket.id);
  socket.to(roomId).emit("user-left", socket.id);
  socket.leave(roomId);

  if (rooms[roomId].users.length === 0) {
    delete rooms[roomId];
  }

  socket.roomId = null;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`TalkRoom running on port ${PORT}`);
});
