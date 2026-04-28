const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const { randomUUID, randomBytes, pbkdf2Sync } = require("crypto");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "documents.json");
const USERS_FILE = path.join(DATA_DIR, "users.json");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: "3mb" }));
app.use(express.static(path.join(__dirname, "public")));

const templates = {
  project: {
    name: "Project report",
    title: "Realtime Collaboration Tool - Project Report",
    content: `
      <h1>Realtime Collaboration Tool (Google Docs)</h1>
      <p><strong>Project objective:</strong> Build a professional multi-user document editor where multiple collaborators can write, review, comment, and track changes in real time.</p>
      <h2>Core Features</h2>
      <ul>
        <li>Realtime document syncing using Socket.io rooms.</li>
        <li>Account login, permissions, sharing, and collaborator presence.</li>
        <li>Autosave, comments, activity timeline, templates, export, and version history.</li>
      </ul>
      <h2>Technology Stack</h2>
      <p>Frontend: HTML, CSS, JavaScript. Backend: Node.js, Express.js, Socket.io. Storage: JSON file database for local project demonstration.</p>
      <h2>How It Works</h2>
      <p>When one user edits the document, the browser sends a WebSocket event to the backend. The backend checks permissions, saves the document, and broadcasts the update to other users in the same document room.</p>
    `
  },
  meeting: {
    name: "Meeting notes",
    title: "Team Sync Notes",
    content: `
      <h1>Team Sync Notes</h1>
      <h2>Agenda</h2>
      <ol><li>Project progress</li><li>Open blockers</li><li>Next milestones</li></ol>
      <h2>Decisions</h2>
      <p>Add decisions here during the meeting.</p>
      <h2>Action Items</h2>
      <ul><li><strong>Owner:</strong> Task description</li></ul>
    `
  },
  blank: {
    name: "Blank document",
    title: "New collaboration doc",
    content: "<h1>New collaboration doc</h1><p>Write something brilliant together.</p>"
  }
};

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    const now = new Date().toISOString();
    fs.writeFileSync(DATA_FILE, JSON.stringify({
      demo: {
        id: "demo",
        title: templates.project.title,
        content: templates.project.content,
        comments: [],
        activities: [{ id: randomUUID(), type: "created", text: "Project demo document created", at: now, by: "System" }],
        versions: [],
        permissions: {},
        ownerId: null,
        updatedAt: now,
        createdAt: now
      }
    }, null, 2));
  }
  if (!fs.existsSync(USERS_FILE)) {
    fs.writeFileSync(USERS_FILE, JSON.stringify({ users: [], sessions: {} }, null, 2));
  }
}

function readStore() {
  ensureStore();
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

function writeStore(store) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2));
}

function readUsers() {
  ensureStore();
  return JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
}

function writeUsers(store) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(store, null, 2));
}

function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  const hash = pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("hex");
  return { salt, hash };
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role || "Editor",
    color: user.color || "#246bfe"
  };
}

function userFromToken(token) {
  if (!token) return null;
  const userStore = readUsers();
  const userId = userStore.sessions[token];
  return userStore.users.find((user) => user.id === userId) || null;
}

function authFromReq(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : req.body?.token;
  return { token, user: userFromToken(token) };
}

function requireAuth(req, res, next) {
  const { token, user } = authFromReq(req);
  if (!user) return res.status(401).json({ message: "Login required" });
  req.token = token;
  req.user = user;
  next();
}

function normalizeDocument(document) {
  const now = new Date().toISOString();
  return {
    comments: [],
    activities: [],
    versions: [],
    permissions: {},
    ownerId: null,
    createdAt: document.createdAt || document.updatedAt || now,
    updatedAt: document.updatedAt || now,
    ...document
  };
}

function getDocument(id) {
  const store = readStore();
  if (!store[id]) {
    const now = new Date().toISOString();
    store[id] = {
      id,
      title: templates.project.title,
      content: templates.project.content,
      comments: [],
      activities: [{ id: randomUUID(), type: "created", text: "Document created from project template", at: now, by: "System" }],
      versions: [],
      permissions: {},
      ownerId: null,
      createdAt: now,
      updatedAt: now
    };
    writeStore(store);
  }
  const normalized = normalizeDocument(store[id]);
  if (JSON.stringify(normalized) !== JSON.stringify(store[id])) {
    store[id] = normalized;
    writeStore(store);
  }
  return normalized;
}

function accessFor(document, user) {
  if (!user) return "none";
  if (!document.ownerId) return "owner";
  if (document.ownerId === user.id) return "owner";
  const permission = document.permissions?.[user.email.toLowerCase()] || document.permissions?.[user.id];
  return permission || "none";
}

function canView(access) {
  return ["owner", "editor", "commenter", "viewer"].includes(access);
}

function canEdit(access) {
  return ["owner", "editor"].includes(access);
}

function canComment(access) {
  return ["owner", "editor", "commenter"].includes(access);
}

function addActivity(document, text, by, type = "activity") {
  return [
    { id: randomUUID(), type, text, by: by || "System", at: new Date().toISOString() },
    ...(document.activities || [])
  ].slice(0, 40);
}

function saveDocument(id, patch, activity) {
  const store = readStore();
  const existing = normalizeDocument(store[id] || getDocument(id));
  const next = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString()
  };
  if (activity) next.activities = addActivity(next, activity.text, activity.by, activity.type);
  store[id] = next;
  writeStore(store);
  return next;
}

function summarize(document, user) {
  const normalized = normalizeDocument(document);
  const access = accessFor(normalized, user);
  const text = normalized.content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return {
    id: normalized.id,
    title: normalized.title,
    preview: text.slice(0, 120) || "Empty document",
    comments: normalized.comments.length,
    access,
    updatedAt: normalized.updatedAt,
    createdAt: normalized.createdAt
  };
}

function emitDocumentList(user) {
  const store = readStore();
  const documents = Object.values(store)
    .map((doc) => summarize(doc, user))
    .filter((doc) => canView(doc.access));
  io.emit("documents-update", documents);
}

const roomUsers = new Map();

function usersFor(room) {
  if (!roomUsers.has(room)) roomUsers.set(room, new Map());
  return roomUsers.get(room);
}

app.post("/api/auth/register", (req, res) => {
  const name = String(req.body?.name || "").trim();
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  if (!name || !email || password.length < 4) {
    return res.status(400).json({ message: "Name, email, and 4+ character password are required" });
  }

  const userStore = readUsers();
  if (userStore.users.some((user) => user.email === email)) {
    return res.status(409).json({ message: "Account already exists. Use login." });
  }

  const passwordHash = hashPassword(password);
  const user = {
    id: randomUUID(),
    name,
    email,
    role: req.body?.role || "Editor",
    color: req.body?.color || "#246bfe",
    passwordHash,
    createdAt: new Date().toISOString()
  };
  const token = randomUUID();
  userStore.users.push(user);
  userStore.sessions[token] = user.id;
  writeUsers(userStore);
  res.status(201).json({ token, user: publicUser(user) });
});

app.post("/api/auth/login", (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const userStore = readUsers();
  const user = userStore.users.find((item) => item.email === email);
  if (!user) return res.status(401).json({ message: "Invalid email or password" });

  const attempt = hashPassword(password, user.passwordHash.salt);
  if (attempt.hash !== user.passwordHash.hash) {
    return res.status(401).json({ message: "Invalid email or password" });
  }

  const token = randomUUID();
  userStore.sessions[token] = user.id;
  writeUsers(userStore);
  res.json({ token, user: publicUser(user) });
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.get("/api/documents", requireAuth, (req, res) => {
  const store = readStore();
  res.json(Object.values(store)
    .map((doc) => summarize(doc, req.user))
    .filter((doc) => canView(doc.access)));
});

app.get("/api/templates", (_req, res) => {
  res.json(Object.entries(templates).map(([id, template]) => ({ id, name: template.name, title: template.title })));
});

app.get("/api/documents/:id", requireAuth, (req, res) => {
  const document = getDocument(req.params.id);
  const access = accessFor(document, req.user);
  if (!canView(access)) return res.status(403).json({ message: "You do not have access to this document" });
  res.json({ ...document, access });
});

app.post("/api/documents", requireAuth, (req, res) => {
  const template = templates[req.body?.template || "project"] || templates.project;
  const id = randomUUID().slice(0, 8);
  const now = new Date().toISOString();
  const document = saveDocument(id, {
    id,
    title: template.title,
    content: template.content,
    comments: [],
    activities: [{ id: randomUUID(), type: "created", text: `Created from ${template.name} template`, at: now, by: req.user.name }],
    versions: [],
    permissions: {},
    ownerId: req.user.id,
    createdAt: now
  });
  emitDocumentList(req.user);
  res.status(201).json({ ...document, access: "owner" });
});

app.post("/api/documents/:id/share", requireAuth, (req, res) => {
  const document = getDocument(req.params.id);
  const access = accessFor(document, req.user);
  if (access !== "owner") return res.status(403).json({ message: "Only the owner can share this document" });

  const email = String(req.body?.email || "").trim().toLowerCase();
  const permission = String(req.body?.permission || "viewer").toLowerCase();
  if (!email || !["viewer", "commenter", "editor"].includes(permission)) {
    return res.status(400).json({ message: "Valid email and permission are required" });
  }

  const updated = saveDocument(req.params.id, {
    permissions: { ...(document.permissions || {}), [email]: permission }
  }, {
    type: "share",
    by: req.user.name,
    text: `Shared with ${email} as ${permission}`
  });
  io.to(req.params.id).emit("activities-update", updated.activities);
  res.json({ document: updated, access: "owner" });
});

io.on("connection", (socket) => {
  socket.on("join-document", ({ docId, token }) => {
    const authUser = userFromToken(token);
    if (!authUser) return socket.emit("auth-error", "Login required");
    const document = getDocument(docId);
    const access = accessFor(document, authUser);
    if (!canView(access)) return socket.emit("permission-error", "You do not have access to this document");

    const user = publicUser(authUser);
    socket.join(docId);
    socket.data.docId = docId;
    socket.data.user = user;
    socket.data.access = access;

    usersFor(docId).set(socket.id, { ...user, access, socketId: socket.id, typing: false });
    socket.emit("document-load", { ...document, access });
    io.to(docId).emit("presence-update", Array.from(usersFor(docId).values()));
  });

  socket.on("content-change", ({ docId, content, plainText }) => {
    if (!canEdit(socket.data.access)) return socket.emit("permission-error", "You have view/comment access only");
    const existing = getDocument(docId);
    const versions = [
      { id: randomUUID(), title: existing.title, content: existing.content, at: existing.updatedAt, by: socket.data.user?.name || "User" },
      ...(existing.versions || [])
    ].slice(0, 10);
    const document = saveDocument(docId, { content, versions }, {
      type: "edit",
      by: socket.data.user?.name,
      text: `Edited document content${plainText ? ` (${plainText.split(/\s+/).filter(Boolean).length} words)` : ""}`
    });
    socket.to(docId).emit("content-update", {
      content: document.content,
      updatedAt: document.updatedAt,
      activities: document.activities,
      versions: document.versions,
      by: socket.data.user
    });
    socket.emit("saved", { updatedAt: document.updatedAt, activities: document.activities, versions: document.versions });
    emitDocumentList({ id: socket.data.user.id, email: socket.data.user.email });
  });

  socket.on("title-change", ({ docId, title }) => {
    if (!canEdit(socket.data.access)) return socket.emit("permission-error", "You cannot rename this document");
    const document = saveDocument(docId, { title }, {
      type: "title",
      by: socket.data.user?.name,
      text: `Renamed document to "${title}"`
    });
    socket.to(docId).emit("title-update", {
      title: document.title,
      updatedAt: document.updatedAt,
      activities: document.activities
    });
    socket.emit("saved", { updatedAt: document.updatedAt, activities: document.activities, versions: document.versions });
  });

  socket.on("comment-add", ({ docId, text }) => {
    if (!canComment(socket.data.access)) return socket.emit("permission-error", "You cannot comment on this document");
    const document = getDocument(docId);
    const comment = {
      id: randomUUID(),
      author: socket.data.user?.name || "User",
      role: socket.data.access,
      color: socket.data.user?.color || "#246bfe",
      text,
      status: "open",
      createdAt: new Date().toISOString()
    };
    const updated = saveDocument(docId, {
      comments: [comment, ...document.comments]
    }, {
      type: "comment",
      by: comment.author,
      text: "Added a comment"
    });
    io.to(docId).emit("comments-update", updated.comments);
    io.to(docId).emit("activities-update", updated.activities);
  });

  socket.on("comment-resolve", ({ docId, commentId }) => {
    if (!canComment(socket.data.access)) return socket.emit("permission-error", "You cannot resolve comments");
    const document = getDocument(docId);
    const comments = document.comments.map((comment) => (
      comment.id === commentId ? { ...comment, status: "resolved" } : comment
    ));
    const updated = saveDocument(docId, { comments }, {
      type: "comment",
      by: socket.data.user?.name,
      text: "Resolved a comment"
    });
    io.to(docId).emit("comments-update", updated.comments);
    io.to(docId).emit("activities-update", updated.activities);
  });

  socket.on("typing", ({ docId, typing }) => {
    const users = usersFor(docId);
    if (users.has(socket.id)) {
      users.set(socket.id, { ...users.get(socket.id), typing });
      socket.to(docId).emit("presence-update", Array.from(users.values()));
    }
  });

  socket.on("cursor-ping", ({ docId, selection }) => {
    socket.to(docId).emit("cursor-update", { user: socket.data.user, selection });
  });

  socket.on("disconnect", () => {
    const docId = socket.data.docId;
    if (!docId) return;
    usersFor(docId).delete(socket.id);
    io.to(docId).emit("presence-update", Array.from(usersFor(docId).values()));
  });
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Your website is probably already running at http://localhost:${PORT}`);
    process.exit(1);
  }
  throw error;
});

server.listen(PORT, () => {
  console.log(`Realtime Collaboration Tool running at http://localhost:${PORT}`);
});
