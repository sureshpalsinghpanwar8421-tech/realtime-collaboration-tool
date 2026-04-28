# Realtime Collaboration Tool (Google Docs) - Presentation Guide

## Project Topic

Realtime Collaboration Tool, inspired by Google Docs.

## Short Introduction

Good morning sir/ma'am. My project topic is Realtime Collaboration Tool, inspired by Google Docs.

This website allows multiple users to work on the same document at the same time. If one user types something, the change is instantly visible to another user. It also includes login, document sharing, permissions, comments, autosave, activity history, and version history.

## Technology Used

- Frontend: HTML, CSS, JavaScript
- Backend: Node.js, Express.js
- Realtime communication: Socket.io
- Local database: JSON files

## How To Run The Project

Open VS Code terminal and run:

```bash
cd /Users/sureshpalsinghpanwar/Documents/Codex/2026-04-28/files-mentioned-by-the-user-project
npm start
```

If port 3000 is already used, run:

```bash
env PORT=3002 npm start
```

Then open:

```text
http://localhost:3002
```

## Demo Steps

1. Open the website in a normal Chrome tab.
2. Login as the owner account.
3. Create a new project document.
4. Click Share.
5. Add the second user's email and give Editor permission.
6. Open the same document link in Incognito mode.
7. Login as the second user.
8. Type in one window and show that the text appears in the other window.
9. Add a comment from the second user.
10. Show Activity and History tabs.
11. Explain user permissions.

## Permission System

- Owner: Can edit, comment, and share the document.
- Editor: Can edit and comment.
- Commenter: Can only comment.
- Viewer: Can only view the document.

## Main Features

- User login and signup
- Multi-user document editing
- Realtime updates using Socket.io
- Owner, editor, commenter, and viewer permissions
- Share document by email
- Comments and resolve comments
- Autosave
- Activity timeline
- Version history
- Document templates
- Export document as HTML
- Responsive UI

## Explanation Of Realtime Working

When a user types in the editor, the browser sends the updated content to the Node.js backend using Socket.io.

The backend saves the new content and sends it to all other users who are connected to the same document room.

That is why the second user's screen updates instantly without refreshing the page.

## Final Closing

This project demonstrates how a Google Docs-like realtime collaboration system works. It includes both frontend and backend features, realtime communication, user permissions, and document management.

