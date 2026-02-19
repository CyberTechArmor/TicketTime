const express = require('express');
const cors = require('cors');
const path = require('path');
const pool = require('./db');

const ticketsRouter = require('./routes/tickets');
const commentsRouter = require('./routes/comments');
const notesRouter = require('./routes/notes');
const attachmentsRouter = require('./routes/attachments');
const usersRouter = require('./routes/users');
const workgroupsRouter = require('./routes/workgroups');
const locationsRouter = require('./routes/locations');
const formsRouter = require('./routes/forms');
const statsRouter = require('./routes/stats');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health check
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({
      status: 'ok',
      db: 'connected',
      uptime: process.uptime(),
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      db: 'disconnected',
      uptime: process.uptime(),
    });
  }
});

// Routes
app.use('/api/tickets', ticketsRouter);
app.use('/api/tickets/:id/comments', commentsRouter);
app.use('/api/tickets/:id/notes', notesRouter);
app.use('/api/tickets/:id/attachments', attachmentsRouter);
app.use('/api/attachments', attachmentsRouter);
app.use('/api/users', usersRouter);
app.use('/api/workgroups', workgroupsRouter);
app.use('/api/locations', locationsRouter);
app.use('/api/forms', formsRouter);
app.use('/api/stats', statsRouter);

// Admin forms UI
app.get('/api/admin/forms-ui', async (req, res) => {
  res.send(getFormsAdminHTML());
});

// Serve uploaded files
const uploadDir = process.env.UPLOAD_DIR || '/uploads';
app.use('/uploads', express.static(uploadDir));

// Error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Wait for database then start
async function start() {
  let retries = 30;
  while (retries > 0) {
    try {
      await pool.query('SELECT 1');
      console.log('Database connected');
      break;
    } catch (err) {
      retries--;
      console.log(`Waiting for database... (${retries} retries left)`);
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  if (retries === 0) {
    console.error('Could not connect to database');
    process.exit(1);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Backend running on port ${PORT}`);
  });
}

start();

function getFormsAdminHTML() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Submission Forms Manager</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #1a1d27; color: #e2e8f0; padding: 20px; }
  h1 { margin-bottom: 20px; font-size: 1.4rem; }
  .form-card { background: #1e2130; border: 1px solid #2a2d3e; border-radius: 8px; padding: 16px; margin-bottom: 12px; }
  .form-card h3 { color: #667eea; margin-bottom: 8px; }
  .form-card .meta { color: #94a3b8; font-size: 0.85rem; margin-bottom: 8px; }
  .form-card pre { background: #0f1117; padding: 12px; border-radius: 6px; font-size: 0.85rem; white-space: pre-wrap; max-height: 200px; overflow-y: auto; margin-bottom: 12px; }
  .btn { padding: 8px 16px; border: none; border-radius: 6px; cursor: pointer; font-size: 0.85rem; margin-right: 8px; }
  .btn-primary { background: #667eea; color: white; }
  .btn-danger { background: #ef4444; color: white; }
  .btn-success { background: #27ae60; color: white; }
  .btn:hover { opacity: 0.85; }
  input, textarea, select { width: 100%; padding: 10px; margin-bottom: 10px; border: 1px solid #2a2d3e; border-radius: 6px; background: #0f1117; color: #e2e8f0; font-family: inherit; }
  textarea { min-height: 150px; font-family: monospace; }
  .editor { background: #1e2130; border: 1px solid #2a2d3e; border-radius: 8px; padding: 20px; margin-bottom: 20px; }
  label { display: block; margin-bottom: 4px; color: #94a3b8; font-size: 0.85rem; }
  .toggle { display: inline-flex; align-items: center; gap: 8px; margin-bottom: 10px; }
</style>
</head>
<body>
<h1>Submission Forms Manager</h1>
<div id="editor" class="editor" style="display:none;">
  <h3 id="editorTitle">New Form</h3>
  <label>Workgroup</label>
  <select id="formWorkgroup"></select>
  <label>Title</label>
  <input type="text" id="formTitle" placeholder="Form title">
  <label>Content (markdown form syntax)</label>
  <textarea id="formContent" placeholder="## Q1: Question [text] [required]"></textarea>
  <div class="toggle">
    <label><input type="checkbox" id="formActive" checked> Active</label>
  </div>
  <button class="btn btn-success" onclick="saveForm()">Save</button>
  <button class="btn" onclick="cancelEdit()" style="background:#2a2d3e;color:#e2e8f0;">Cancel</button>
</div>
<button class="btn btn-primary" onclick="showCreate()" id="createBtn">+ New Form</button>
<div id="formsList" style="margin-top:16px;"></div>
<script>
let forms = [];
let editingId = null;
const xUser = (new URLSearchParams(window.location.search)).get('user') || 'alice';

async function loadWorkgroups() {
  const r = await fetch('/api/workgroups');
  const d = await r.json();
  const sel = document.getElementById('formWorkgroup');
  sel.innerHTML = d.data.map(w => '<option value="'+w.id+'">'+w.name+'</option>').join('');
}

async function loadForms() {
  const r = await fetch('/api/forms');
  const d = await r.json();
  forms = d.data;
  renderForms();
}

function renderForms() {
  const c = document.getElementById('formsList');
  if (forms.length === 0) { c.innerHTML = '<p style="color:#94a3b8;">No forms yet.</p>'; return; }
  c.innerHTML = forms.map(f => \`
    <div class="form-card">
      <h3>\${esc(f.title)} \${f.is_active ? '' : '<span style="color:#ef4444;">(inactive)</span>'}</h3>
      <div class="meta">ID: \${f.id}</div>
      <pre>\${esc(f.content)}</pre>
      <button class="btn btn-primary" onclick="editForm('\${f.id}')">Edit</button>
      <button class="btn btn-danger" onclick="deleteForm('\${f.id}')">Delete</button>
    </div>
  \`).join('');
}

function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

function showCreate() {
  editingId = null;
  document.getElementById('editorTitle').textContent = 'New Form';
  document.getElementById('formTitle').value = '';
  document.getElementById('formContent').value = '';
  document.getElementById('formActive').checked = true;
  document.getElementById('editor').style.display = 'block';
  document.getElementById('createBtn').style.display = 'none';
}

function editForm(id) {
  const f = forms.find(x => x.id === id);
  if (!f) return;
  editingId = id;
  document.getElementById('editorTitle').textContent = 'Edit Form';
  document.getElementById('formTitle').value = f.title;
  document.getElementById('formContent').value = f.content;
  document.getElementById('formActive').checked = f.is_active;
  if (f.workgroup_id) document.getElementById('formWorkgroup').value = f.workgroup_id;
  document.getElementById('editor').style.display = 'block';
  document.getElementById('createBtn').style.display = 'none';
}

function cancelEdit() {
  document.getElementById('editor').style.display = 'none';
  document.getElementById('createBtn').style.display = '';
  editingId = null;
}

async function saveForm() {
  const body = {
    workgroup_id: document.getElementById('formWorkgroup').value,
    title: document.getElementById('formTitle').value,
    content: document.getElementById('formContent').value,
    is_active: document.getElementById('formActive').checked,
  };
  if (!body.title || !body.content) { alert('Title and content are required'); return; }
  const method = editingId ? 'PATCH' : 'POST';
  const url = editingId ? '/api/forms/' + editingId : '/api/forms';
  await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-User': xUser }, body: JSON.stringify(body) });
  cancelEdit();
  loadForms();
}

async function deleteForm(id) {
  if (!confirm('Delete this form?')) return;
  await fetch('/api/forms/' + id, { method: 'DELETE', headers: { 'X-User': xUser } });
  loadForms();
}

loadWorkgroups();
loadForms();
</script>
</body>
</html>`;
}
