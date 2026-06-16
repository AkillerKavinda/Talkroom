const socket = io();

let localStream;
let isMuted = false;
let peers = {};
let currentUsers = [];

const screens = {
  home: document.getElementById("home"),
  create: document.getElementById("create"),
  rooms: document.getElementById("rooms"),
  call: document.getElementById("call")
};

const usernameInput = document.getElementById("username");
const roomList = document.getElementById("roomList");
const usersDiv = document.getElementById("users");
const audioContainer = document.getElementById("audioContainer");

function show(screen) {
  Object.values(screens).forEach((s) => s.classList.add("hidden"));
  screens[screen].classList.remove("hidden");
}

function getUsername() {
  return usernameInput.value.trim() || "Guest";
}

async function setupMic() {
  if (localStream) return;
  localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
}

document.getElementById("showRoomsBtn").onclick = () => {
  socket.emit("get-rooms");
  show("rooms");
};

document.getElementById("refreshBtn").onclick = () => socket.emit("get-rooms");
document.getElementById("showCreateBtn").onclick = () => show("create");
document.querySelectorAll(".backBtn").forEach((btn) => btn.onclick = () => show("home"));

document.getElementById("createRoomBtn").onclick = async () => {
  try {
    await setupMic();
    socket.emit("create-room", {
      name: document.getElementById("roomName").value,
      level: document.getElementById("level").value,
      topic: document.getElementById("topic").value,
      username: getUsername()
    });
  } catch {
    alert("Microphone permission is required to join voice rooms.");
  }
};

document.getElementById("muteBtn").onclick = () => {
  if (!localStream) return;
  isMuted = !isMuted;
  localStream.getAudioTracks().forEach((track) => track.enabled = !isMuted);
  document.getElementById("muteBtn").textContent = isMuted ? "Unmute" : "Mute";
};

document.getElementById("leaveBtn").onclick = () => {
  socket.emit("leave-room");
  cleanup();
  show("home");
};

function renderUsers() {
  usersDiv.innerHTML = "";
  currentUsers.forEach((user) => {
    const div = document.createElement("div");
    div.className = "user";
    div.textContent = user.name;
    usersDiv.appendChild(div);
  });
}

function createPeerConnection(userId, shouldCreateOffer) {
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
  });

  peers[userId] = pc;

  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));

  pc.ontrack = (event) => {
    let audio = document.getElementById("audio-" + userId);
    if (!audio) {
      audio = document.createElement("audio");
      audio.id = "audio-" + userId;
      audio.autoplay = true;
      audioContainer.appendChild(audio);
    }
    audio.srcObject = event.streams[0];
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit("ice-candidate", { to: userId, candidate: event.candidate });
    }
  };

  if (shouldCreateOffer) {
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .then(() => socket.emit("offer", { to: userId, offer: pc.localDescription }));
  }

  return pc;
}

socket.on("room-list", (rooms) => {
  roomList.innerHTML = "";

  if (rooms.length === 0) {
    roomList.innerHTML = "<p>No rooms yet. Create one.</p>";
    return;
  }

  rooms.forEach((room) => {
    const div = document.createElement("div");
    div.className = "room";
    div.innerHTML = `
      <strong>${escapeHtml(room.name)}</strong>
      <p>${escapeHtml(room.level)} · ${escapeHtml(room.topic)} · ${room.users}/${room.maxUsers} people</p>
    `;

    div.onclick = async () => {
      try {
        await setupMic();
        socket.emit("join-room", { roomId: room.id, username: getUsername() });
      } catch {
        alert("Microphone permission is required to join voice rooms.");
      }
    };

    roomList.appendChild(div);
  });
});

socket.on("joined-room", ({ room, existingUsers }) => {
  document.getElementById("currentRoomName").textContent = room.name;
  document.getElementById("currentRoomMeta").textContent = `${room.level} · ${room.topic}`;
  currentUsers = room.users;
  renderUsers();
  show("call");

  existingUsers.forEach((user) => createPeerConnection(user.id, true));
});

socket.on("user-joined", (user) => {
  currentUsers.push(user);
  renderUsers();
});

socket.on("user-left", (userId) => {
  currentUsers = currentUsers.filter((u) => u.id !== userId);
  renderUsers();
  if (peers[userId]) {
    peers[userId].close();
    delete peers[userId];
  }
  const audio = document.getElementById("audio-" + userId);
  if (audio) audio.remove();
});

socket.on("offer", async ({ from, offer }) => {
  await setupMic();
  const pc = createPeerConnection(from, false);
  await pc.setRemoteDescription(new RTCSessionDescription(offer));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  socket.emit("answer", { to: from, answer: pc.localDescription });
});

socket.on("answer", async ({ from, answer }) => {
  const pc = peers[from];
  if (!pc) return;
  await pc.setRemoteDescription(new RTCSessionDescription(answer));
});

socket.on("ice-candidate", async ({ from, candidate }) => {
  const pc = peers[from];
  if (!pc) return;
  await pc.addIceCandidate(new RTCIceCandidate(candidate));
});

socket.on("room-full", () => alert("Room is full."));

function cleanup() {
  Object.values(peers).forEach((pc) => pc.close());
  peers = {};
  currentUsers = [];
  usersDiv.innerHTML = "";
  audioContainer.innerHTML = "";
  isMuted = false;
  document.getElementById("muteBtn").textContent = "Mute";

  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
