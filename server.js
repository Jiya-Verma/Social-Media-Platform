const express = require('express');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const SECRET = process.env.JWT_SECRET || 'change-me-in-production';
const db = new Database(path.join(__dirname, 'social.db'));
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password TEXT NOT NULL, bio TEXT DEFAULT '', created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS likes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, post_id));
CREATE TABLE IF NOT EXISTS followers (
  follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (follower_id, following_id), CHECK (follower_id != following_id));
`);

try { db.exec('ALTER TABLE posts ADD COLUMN image_url TEXT'); } catch {}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const sign = (u) => jwt.sign({ id: u.id, username: u.username }, SECRET, { expiresIn: '7d' });
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  try { req.user = jwt.verify(h.replace('Bearer ', ''), SECRET); next(); }
  catch { res.status(401).json({ error: 'Please log in.' }); }
}

// ---- Auth ----
app.post('/api/register', (req, res) => {
  const { username = '', password = '' } = req.body;
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: 'Username must be 3-20 letters, numbers or underscores.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'That username is taken.' });
  const info = db.prepare('INSERT INTO users (username, password) VALUES (?, ?)').run(username, bcrypt.hashSync(password, 10));
  res.json({ token: sign({ id: info.lastInsertRowid, username }), username });
});
app.post('/api/login', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(req.body.username || '');
  if (!u || !bcrypt.compareSync(req.body.password || '', u.password)) return res.status(401).json({ error: 'Wrong username or password.' });
  res.json({ token: sign(u), username: u.username });
});

// ---- Posts ----
const POST_SQL = `
SELECT p.id, p.content, p.image_url, p.created_at, u.username,
  (SELECT COUNT(*) FROM likes WHERE post_id = p.id) AS likes,
  (SELECT COUNT(*) FROM comments WHERE post_id = p.id) AS comments,
  EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = @me) AS liked
FROM posts p JOIN users u ON u.id = p.user_id`;

app.get('/api/feed', auth, (req, res) => {
  const { scope, tag } = req.query;
  const params = { me: req.user.id };
  let where = '', order = 'p.id DESC';
  if (tag) { where = 'WHERE p.content LIKE @tag'; params.tag = `%#${String(tag).replace(/\W/g, '')}%`; }
  else if (scope === 'following') where = 'WHERE p.user_id IN (SELECT following_id FROM followers WHERE follower_id = @me) OR p.user_id = @me';
  if (scope === 'popular') order = 'likes DESC, p.id DESC';
  res.json(db.prepare(`${POST_SQL} ${where} ORDER BY ${order} LIMIT 100`).all(params));
});
app.post('/api/posts', auth, (req, res) => {
  const content = (req.body.content || '').trim();
  const img = (req.body.image_url || '').trim();
  if (!content || content.length > 280) return res.status(400).json({ error: 'Posts need 1-280 characters.' });
  if (img && !/^https?:\/\/\S{1,480}$/.test(img)) return res.status(400).json({ error: 'Image must be a link starting with http(s)://' });
  db.prepare('INSERT INTO posts (user_id, content, image_url) VALUES (?, ?, ?)').run(req.user.id, content, img || null);
  res.json({ ok: true });
});
app.get('/api/trending', auth, (req, res) => {
  const counts = {};
  for (const { content } of db.prepare('SELECT content FROM posts ORDER BY id DESC LIMIT 300').all())
    for (const t of new Set((content.match(/(?<=^|\s)#\w+/g) || []).map(x => x.toLowerCase()))) counts[t] = (counts[t] || 0) + 1;
  res.json(Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([tag, n]) => ({ tag: tag.slice(1), n })));
});
app.get('/api/search', auth, (req, res) => {
  res.json(db.prepare('SELECT username, bio FROM users WHERE username LIKE ? LIMIT 8').all(`%${req.query.q || ''}%`));
});
app.delete('/api/posts/:id', auth, (req, res) => {
  const r = db.prepare('DELETE FROM posts WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  r.changes ? res.json({ ok: true }) : res.status(403).json({ error: 'You can only delete your own posts.' });
});
app.post('/api/posts/:id/like', auth, (req, res) => {
  if (!db.prepare('SELECT 1 FROM posts WHERE id = ?').get(req.params.id)) return res.status(404).json({ error: 'Post not found.' });
  const del = db.prepare('DELETE FROM likes WHERE user_id = ? AND post_id = ?').run(req.user.id, req.params.id);
  if (!del.changes) db.prepare('INSERT INTO likes VALUES (?, ?)').run(req.user.id, req.params.id);
  const likes = db.prepare('SELECT COUNT(*) c FROM likes WHERE post_id = ?').get(req.params.id).c;
  res.json({ liked: !del.changes, likes });
});

// ---- Comments ----
app.get('/api/posts/:id/comments', auth, (req, res) => {
  res.json(db.prepare(`SELECT c.id, c.content, c.created_at, u.username FROM comments c
    JOIN users u ON u.id = c.user_id WHERE c.post_id = ? ORDER BY c.id`).all(req.params.id));
});
app.post('/api/posts/:id/comments', auth, (req, res) => {
  const content = (req.body.content || '').trim();
  if (!content || content.length > 200) return res.status(400).json({ error: 'Comments need 1-200 characters.' });
  if (!db.prepare('SELECT 1 FROM posts WHERE id = ?').get(req.params.id)) return res.status(404).json({ error: 'Post not found.' });
  db.prepare('INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)').run(req.params.id, req.user.id, content);
  res.json({ ok: true });
});

// ---- Profiles & follows ----
app.get('/api/users/:username', auth, (req, res) => {
  const u = db.prepare('SELECT id, username, bio, created_at FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.status(404).json({ error: 'User not found.' });
  const count = (col, other) => db.prepare(`SELECT COUNT(*) c FROM followers WHERE ${col} = ?`).get(u.id).c;
  res.json({
    ...u, followers: count('following_id'), following: count('follower_id'),
    isFollowing: !!db.prepare('SELECT 1 FROM followers WHERE follower_id = ? AND following_id = ?').get(req.user.id, u.id),
    isMe: u.id === req.user.id,
    posts: db.prepare(`${POST_SQL} WHERE p.user_id = @uid ORDER BY p.id DESC`).all({ me: req.user.id, uid: u.id }),
  });
});
app.put('/api/me', auth, (req, res) => {
  db.prepare('UPDATE users SET bio = ? WHERE id = ?').run((req.body.bio || '').slice(0, 160), req.user.id);
  res.json({ ok: true });
});
app.post('/api/users/:username/follow', auth, (req, res) => {
  const t = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!t) return res.status(404).json({ error: 'User not found.' });
  if (t.id === req.user.id) return res.status(400).json({ error: "You can't follow yourself." });
  const del = db.prepare('DELETE FROM followers WHERE follower_id = ? AND following_id = ?').run(req.user.id, t.id);
  if (!del.changes) db.prepare('INSERT INTO followers VALUES (?, ?)').run(req.user.id, t.id);
  res.json({ following: !del.changes });
});
app.get('/api/suggestions', auth, (req, res) => {
  const q = `%${req.query.q || ''}%`;
  res.json(db.prepare(`SELECT username FROM users WHERE id != ? AND username LIKE ?
    AND id NOT IN (SELECT following_id FROM followers WHERE follower_id = ?) ORDER BY RANDOM() LIMIT 6`)
    .all(req.user.id, q, req.user.id));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`MiniSocial running at http://localhost:${PORT}`));
