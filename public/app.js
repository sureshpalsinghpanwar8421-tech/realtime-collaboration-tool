const socket = io();

const colors = ["#246bfe", "#1d7f75", "#e8584f", "#8b5cf6", "#d97706", "#be123c", "#0891b2"];
const docId = new URLSearchParams(location.search).get("doc") || "demo";

const identityModal = document.querySelector("#identityModal");
const identityForm = document.querySelector("#identityForm");
const shareModal = document.querySelector("#shareModal");
const shareForm = document.querySelector("#shareForm");
const nameInput = document.querySelector("#nameInput");
const emailInput = document.querySelector("#emailInput");
const passwordInput = document.querySelector("#passwordInput");
const roleInput = document.querySelector("#roleInput");
const authSubmit = document.querySelector("#authSubmit");
const authMessage = document.querySelector("#authMessage");
const editor = document.querySelector("#editor");
const titleInput = document.querySelector("#docTitle");
const saveState = document.querySelector("#saveState");
const socketState = document.querySelector("#socketState");
const accessLevel = document.querySelector("#accessLevel");
const avatars = document.querySelector("#avatars");
const presenceList = document.querySelector("#presenceList");
const presenceText = document.querySelector("#presenceText");
const wordCount = document.querySelector("#wordCount");
const readTime = document.querySelector("#readTime");
const commentCount = document.querySelector("#commentCount");
const comments = document.querySelector("#comments");
const commentInput = document.querySelector("#commentInput");
const progressBar = document.querySelector("#progressBar");
const qualityHint = document.querySelector("#qualityHint");
const toast = document.querySelector("#toast");
const docList = document.querySelector("#docList");
const templateGrid = document.querySelector("#templateGrid");
const activityList = document.querySelector("#activityList");
const versionList = document.querySelector("#versionList");
const typingBanner = document.querySelector("#typingBanner");
const accountAvatar = document.querySelector("#accountAvatar");
const accountName = document.querySelector("#accountName");
const accountEmail = document.querySelector("#accountEmail");
const documentSearch = document.querySelector("#documentSearch");
const documentTotal = document.querySelector("#documentTotal");

let user = null;
let token = localStorage.getItem("collabToken") || "";
let authMode = "login";
let access = "none";
let applyingRemoteChange = false;
let saveTimer;
let typingTimer;
let activeActivities = [];
let activeVersions = [];
let allDocuments = [];

function authHeaders() {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`
  };
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2600);
}

function formatTime(value) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "short"
  }).format(new Date(value));
}

function canEdit() {
  return ["owner", "editor"].includes(access);
}

function canComment() {
  return ["owner", "editor", "commenter"].includes(access);
}

function updateAccessUI() {
  accessLevel.textContent = access === "none" ? "No access" : `${access} access`;
  accessLevel.classList.toggle("online", access !== "none");
  editor.setAttribute("contenteditable", canEdit() ? "true" : "false");
  titleInput.disabled = !canEdit();
  document.querySelectorAll(".toolbar button, .color-tool input").forEach((control) => {
    control.disabled = !canEdit();
  });
  commentInput.disabled = !canComment();
  document.querySelector("#addCommentBtn").disabled = !canComment();
  document.querySelector("#shareBtn").disabled = access !== "owner";
}

function setSaved(payload) {
  const updatedAt = typeof payload === "string" ? payload : payload?.updatedAt;
  if (payload?.activities) renderActivities(payload.activities);
  if (payload?.versions) renderVersions(payload.versions);
  if (updatedAt) saveState.textContent = `Saved ${formatTime(updatedAt)}`;
}

function plainText() {
  return editor.innerText.replace(/\s+/g, " ").trim();
}

function updateStats() {
  const text = plainText();
  const words = text ? text.split(/\s+/).length : 0;
  const minutes = Math.max(1, Math.ceil(words / 180));
  const score = Math.min(100, Math.max(8, words * 1.7 + comments.children.length * 7));

  wordCount.textContent = words;
  readTime.textContent = `${minutes}m`;
  progressBar.style.width = `${score}%`;
  qualityHint.textContent =
    words > 180 ? "Excellent project draft. Ready for presentation review." :
    words > 80 ? "Strong progress. Add workflow and testing details next." :
    words > 25 ? "Good start. Add architecture and feature explanation." :
    "Start writing to build your document score.";
  document.title = `${titleInput.value || "Document"} - CollabFlow`;
}

function debounceSaveContent() {
  if (applyingRemoteChange || !user || !canEdit()) return;
  saveState.textContent = "Saving...";
  socket.emit("typing", { docId, typing: true });
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => socket.emit("typing", { docId, typing: false }), 1000);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    socket.emit("content-change", {
      docId,
      content: editor.innerHTML,
      plainText: plainText()
    });
  }, 320);
}

function joinDocument() {
  if (!user || !socket.connected) return;
  socket.emit("join-document", { docId, token });
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...authHeaders(),
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Request failed");
  return data;
}

async function authenticate() {
  if (!token) {
    identityModal.classList.add("show");
    return;
  }
  try {
    const data = await api("/api/auth/me", { method: "GET" });
    user = data.user;
    renderAccount();
    identityModal.classList.remove("show");
    await bootWorkspace();
  } catch (_error) {
    localStorage.removeItem("collabToken");
    token = "";
    identityModal.classList.add("show");
  }
}

async function bootWorkspace() {
  await Promise.all([loadDocuments(), loadTemplates()]);
  joinDocument();
}

function renderAccount() {
  accountAvatar.textContent = user.name.slice(0, 1).toUpperCase();
  accountAvatar.style.background = user.color || colors[0];
  accountName.textContent = user.name;
  accountEmail.textContent = user.email;
}

async function loadDocuments() {
  allDocuments = await api("/api/documents", { method: "GET" });
  renderDocuments(allDocuments);
}

async function loadTemplates() {
  const templates = await api("/api/templates", { method: "GET" });
  templateGrid.innerHTML = "";
  templates.forEach((template) => {
    const button = document.createElement("button");
    button.type = "button";
    button.innerHTML = `<strong>${template.name}</strong><span>${template.title}</span>`;
    button.addEventListener("click", () => createDocument(template.id));
    templateGrid.appendChild(button);
  });
}

async function createDocument(template = "project") {
  const document = await api("/api/documents", {
    method: "POST",
    body: JSON.stringify({ template })
  });
  location.href = `/?doc=${document.id}`;
}

function renderDocuments(documents) {
  const query = documentSearch.value.trim().toLowerCase();
  const filtered = documents
    .filter((document) => `${document.title} ${document.preview}`.toLowerCase().includes(query))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

  documentTotal.textContent = filtered.length;
  docList.innerHTML = "";
  if (!filtered.length) {
    docList.innerHTML = '<p class="hint">No documents found.</p>';
    return;
  }

  filtered.forEach((document) => {
    const item = window.document.createElement("a");
    item.href = `/?doc=${document.id}`;
    item.className = document.id === docId ? "doc-card active" : "doc-card";
    item.innerHTML = `
      <strong>${document.title}</strong>
      <span>${document.preview}</span>
      <small>${document.access} · ${document.comments} comments · ${formatTime(document.updatedAt)}</small>
    `;
    docList.appendChild(item);
  });
}

function renderPresence(users) {
  avatars.innerHTML = "";
  presenceList.innerHTML = "";
  const typingUsers = users.filter((activeUser) => activeUser.typing && activeUser.id !== user?.id);

  users.forEach((activeUser) => {
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.style.background = activeUser.color;
    avatar.title = `${activeUser.name} (${activeUser.access})`;
    avatar.textContent = activeUser.name.slice(0, 1).toUpperCase();
    avatars.appendChild(avatar);

    const row = document.createElement("div");
    row.className = "presence-row";
    row.innerHTML = `<span style="background:${activeUser.color}"></span><strong>${activeUser.name}</strong><em>${activeUser.access}${activeUser.typing ? " typing" : ""}</em>`;
    presenceList.appendChild(row);
  });

  typingBanner.textContent = typingUsers.length ? `${typingUsers.map((activeUser) => activeUser.name).join(", ")} is typing...` : "";
  presenceText.textContent = `${users.length} collaborator${users.length === 1 ? "" : "s"} online`;
}

function renderComments(items) {
  commentCount.textContent = items.length;
  comments.innerHTML = "";
  if (!items.length) {
    comments.innerHTML = '<p class="hint">No comments yet. Add the first review note.</p>';
    return;
  }
  items.forEach((item) => {
    const node = document.createElement("article");
    node.className = `comment ${item.status === "resolved" ? "resolved" : ""}`;
    node.style.borderLeftColor = item.color || "#246bfe";
    node.innerHTML = `
      <strong>${item.author} <span>${item.role || "Editor"} · ${formatTime(item.createdAt)}</span></strong>
      <p></p>
      <button type="button" ${item.status === "resolved" || !canComment() ? "disabled" : ""}>${item.status === "resolved" ? "Resolved" : "Resolve"}</button>
    `;
    node.querySelector("p").textContent = item.text;
    node.querySelector("button").addEventListener("click", () => {
      socket.emit("comment-resolve", { docId, commentId: item.id });
    });
    comments.appendChild(node);
  });
}

function renderActivities(items = activeActivities) {
  activeActivities = items || [];
  activityList.innerHTML = "";
  if (!activeActivities.length) {
    activityList.innerHTML = '<p class="hint">Activity will appear after edits and comments.</p>';
    return;
  }
  activeActivities.forEach((item) => {
    const row = document.createElement("div");
    row.className = "timeline-item";
    row.innerHTML = `<strong>${item.text}</strong><span>${item.by || "System"} · ${formatTime(item.at)}</span>`;
    activityList.appendChild(row);
  });
}

function renderVersions(items = activeVersions) {
  activeVersions = items || [];
  versionList.innerHTML = "";
  if (!activeVersions.length) {
    versionList.innerHTML = '<p class="hint">Earlier versions appear after you make edits.</p>';
    return;
  }
  activeVersions.forEach((item) => {
    const row = document.createElement("button");
    row.className = "version-item";
    row.type = "button";
    row.disabled = !canEdit();
    row.innerHTML = `<strong>${item.title}</strong><span>${item.by} · ${formatTime(item.at)}</span>`;
    row.addEventListener("click", () => {
      editor.innerHTML = item.content;
      updateStats();
      debounceSaveContent();
      showToast("Version restored into editor");
    });
    versionList.appendChild(row);
  });
}

function applyCommand(command, value = null) {
  if (!canEdit()) return showToast("You need editor access for formatting");
  document.execCommand(command, false, value);
  editor.focus();
  updateStats();
  debounceSaveContent();
}

document.querySelectorAll("[data-auth-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    authMode = button.dataset.authMode;
    document.querySelectorAll("[data-auth-mode]").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    authSubmit.textContent = authMode === "login" ? "Login" : "Create account";
    nameInput.closest("label").style.display = authMode === "login" ? "none" : "grid";
  });
});
nameInput.closest("label").style.display = "none";

identityForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  authMessage.textContent = "";
  const payload = {
    name: nameInput.value.trim(),
    email: emailInput.value.trim(),
    password: passwordInput.value,
    role: roleInput.value,
    color: colors[Math.floor(Math.random() * colors.length)]
  };
  try {
    const path = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
    const data = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "Authentication failed");
      return body;
    });
    token = data.token;
    user = data.user;
    localStorage.setItem("collabToken", token);
    renderAccount();
    identityModal.classList.remove("show");
    await bootWorkspace();
  } catch (error) {
    authMessage.textContent = error.message;
  }
});

document.querySelector("#logoutBtn").addEventListener("click", () => {
  localStorage.removeItem("collabToken");
  location.reload();
});

document.querySelectorAll("[data-cmd]").forEach((button) => {
  button.addEventListener("click", () => applyCommand(button.dataset.cmd, button.dataset.value || null));
});

document.querySelector("#textColor").addEventListener("input", (event) => applyCommand("foreColor", event.target.value));
document.querySelector("#highlightColor").addEventListener("input", (event) => applyCommand("hiliteColor", event.target.value));

editor.addEventListener("input", () => {
  updateStats();
  debounceSaveContent();
});

editor.addEventListener("keyup", () => {
  socket.emit("cursor-ping", { docId, selection: window.getSelection()?.toString()?.slice(0, 80) || "" });
});

titleInput.addEventListener("input", () => {
  if (!user || !canEdit()) return;
  saveState.textContent = "Saving title...";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    socket.emit("title-change", { docId, title: titleInput.value.trim() || "Untitled collaboration doc" });
  }, 320);
});

document.querySelector("#addCommentBtn").addEventListener("click", () => {
  if (!canComment()) return showToast("You need commenter or editor access");
  const text = commentInput.value.trim();
  if (!text) return;
  socket.emit("comment-add", { docId, text });
  commentInput.value = "";
});

document.querySelector("#shareBtn").addEventListener("click", () => {
  if (access !== "owner") return showToast("Only the owner can share this document");
  shareModal.classList.add("show");
});

document.querySelector("#closeShareBtn").addEventListener("click", () => {
  shareModal.classList.remove("show");
});

shareForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api(`/api/documents/${docId}/share`, {
      method: "POST",
      body: JSON.stringify({
        email: document.querySelector("#shareEmail").value.trim(),
        permission: document.querySelector("#sharePermission").value
      })
    });
    shareModal.classList.remove("show");
    showToast("Document permission shared");
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelector("#themeBtn").addEventListener("click", () => {
  document.body.classList.toggle("dark");
});

document.querySelector("#exportBtn").addEventListener("click", () => {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${titleInput.value}</title></head><body>${editor.innerHTML}</body></html>`;
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${titleInput.value.replace(/[^\w-]+/g, "-").toLowerCase() || "document"}.html`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("Document exported as HTML");
});

document.querySelector("#newDocBtn").addEventListener("click", () => createDocument("project"));
documentSearch.addEventListener("input", () => renderDocuments(allDocuments));

document.querySelectorAll(".tabs button").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".tabs button").forEach((tab) => tab.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((panel) => panel.classList.remove("active"));
    button.classList.add("active");
    document.querySelector(`#${button.dataset.panel}`).classList.add("active");
  });
});

socket.on("connect", () => {
  socketState.textContent = "Live";
  socketState.classList.add("online");
  joinDocument();
});

socket.on("disconnect", () => {
  socketState.textContent = "Offline";
  socketState.classList.remove("online");
});

socket.on("document-load", (document) => {
  applyingRemoteChange = true;
  access = document.access || "none";
  updateAccessUI();
  titleInput.value = document.title;
  editor.innerHTML = document.content;
  renderComments(document.comments || []);
  renderActivities(document.activities || []);
  renderVersions(document.versions || []);
  updateStats();
  setSaved(document.updatedAt);
  applyingRemoteChange = false;
});

socket.on("content-update", ({ content, updatedAt, activities, versions, by }) => {
  applyingRemoteChange = true;
  editor.innerHTML = content;
  renderActivities(activities);
  renderVersions(versions);
  updateStats();
  setSaved(updatedAt);
  applyingRemoteChange = false;
  if (by?.name) showToast(`${by.name} updated the document`);
});

socket.on("title-update", ({ title, updatedAt, activities }) => {
  titleInput.value = title;
  renderActivities(activities);
  setSaved(updatedAt);
});

socket.on("comments-update", (items) => {
  renderComments(items);
  updateStats();
});
socket.on("activities-update", renderActivities);
socket.on("documents-update", renderDocuments);
socket.on("presence-update", renderPresence);
socket.on("cursor-update", ({ user: activeUser, selection }) => {
  if (activeUser?.name) saveState.textContent = `${activeUser.name} is editing${selection ? `: "${selection}"` : ""}`;
});
socket.on("saved", setSaved);
socket.on("permission-error", showToast);
socket.on("auth-error", showToast);

authenticate();
