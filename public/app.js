const $app = document.getElementById('app');
let token = localStorage.getItem('token'), me = localStorage.getItem('me'), scope = 'all';

const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ago = d => {
  const s = (Date.now() - new Date(d.replace(' ', 'T') + 'Z')) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
};
async function api(url, method = 'GET', body) {
  const r = await fetch('/api' + url, {
    method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body && JSON.stringify(body)
  });
  const data = await r.json();
  if (r.status === 401 && token) logout();
  if (!r.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
function logout() { localStorage.clear(); token = me = null; render(); }

// ---------- Auth screen ----------
function authView() {
  let mode = 'login';
  const draw = () => {
    $app.innerHTML = `<div class="auth"><h1>Hearth</h1><p>A small place to share what's on your mind.</p>
      <form id="f"><input name="username" placeholder="Username" autocomplete="username" required>
      <input name="password" type="password" placeholder="Password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required>
      <div class="err" id="err"></div>
      <button class="btn">${mode === 'login' ? 'Log in' : 'Create account'}</button>
      <p style="margin-top:1rem">${mode === 'login' ? 'New here?' : 'Have an account?'}
      <button type="button" class="link" id="sw">${mode === 'login' ? 'Create an account' : 'Log in'}</button></p></form></div>`;
    document.getElementById('sw').onclick = () => { mode = mode === 'login' ? 'register' : 'login'; draw(); };
    document.getElementById('f').onsubmit = async e => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target));
      try {
        const r = await api('/' + mode, 'POST', fd);
        token = r.token; me = r.username;
        localStorage.setItem('token', token); localStorage.setItem('me', me);
        location.hash = '#/'; render();
      } catch (err) { document.getElementById('err').textContent = err.message; }
    };
  };
  draw();
}

// ---------- Shell ----------
function shell(inner) {
  $app.innerHTML = `<header><div><a class="logo" href="#/">Hearth</a>
    <a href="#/" class="${location.hash.startsWith('#/u/') ? '' : 'on'}">Home</a>
    <a href="#/u/${esc(me)}" class="${location.hash === '#/u/' + me ? 'on' : ''}">Profile</a>
    <button class="link" id="out">Log out</button></div></header><main>${inner}</main>`;
  document.getElementById('out').onclick = logout;
}

function postHTML(p) {
  return `<article class="post" data-id="${p.id}">
    <div><a class="who" href="#/u/${esc(p.username)}">@${esc(p.username)}</a><span class="when">${ago(p.created_at)}</span></div>
    <p>${esc(p.content)}</p>
    <div class="acts">
      <button class="like ${p.liked ? 'liked' : ''}" aria-pressed="${!!p.liked}">${p.liked ? '♥' : '♡'} <span>${p.likes}</span></button>
      <button class="cm">Comments (<span>${p.comments}</span>)</button>
      ${p.username === me ? '<button class="del">Delete</button>' : ''}
    </div><div class="comments" hidden></div></article>`;
}

// Likes, comments and delete are wired once per page via event delegation
function wirePosts(root, reload) {
  root.addEventListener('click', async e => {
    const post = e.target.closest('.post'); if (!post) return;
    const id = post.dataset.id;
    try {
      if (e.target.closest('.like')) {
        const r = await api(`/posts/${id}/like`, 'POST');
        const b = post.querySelector('.like');
        b.classList.toggle('liked', r.liked);
        b.setAttribute('aria-pressed', r.liked);
        b.innerHTML = `${r.liked ? '♥' : '♡'} <span>${r.likes}</span>`;
      } else if (e.target.closest('.cm')) {
        const box = post.querySelector('.comments');
        box.hidden = !box.hidden;
        if (!box.hidden) loadComments(id, box, post);
      } else if (e.target.closest('.del')) {
        if (confirm('Delete this post?')) { await api('/posts/' + id, 'DELETE'); reload(); }
      }
    } catch (err) { alert(err.message); }
  });
}
async function loadComments(id, box, post) {
  const list = await api(`/posts/${id}/comments`);
  box.innerHTML = list.map(c => `<div class="c"><a class="who" href="#/u/${esc(c.username)}">@${esc(c.username)}</a> ${esc(c.content)}</div>`).join('') +
    `<form><input placeholder="Write a comment" maxlength="200" required><button class="btn sm">Reply</button></form>`;
  post.querySelector('.cm span').textContent = list.length;
  box.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    try { await api(`/posts/${id}/comments`, 'POST', { content: e.target[0].value }); loadComments(id, box, post); }
    catch (err) { alert(err.message); }
  };
}

// ---------- Home ----------
async function homeView() {
  shell(`<section>
    <form class="box" id="np"><textarea maxlength="280" placeholder="What's on your mind?" required></textarea>
    <div class="row"><span class="count" id="cnt">0 / 280</span><button class="btn">Post</button></div></form>
    <div class="tabs"><button data-s="all">Everyone</button><button data-s="following">Following</button></div>
    <div id="feed"></div></section>
    <aside><div class="box"><h3>People to follow</h3><div id="sug"></div></div></aside>`);
  const feed = document.getElementById('feed');
  const loadFeed = async () => {
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.s === scope));
    const posts = await api('/feed?scope=' + scope);
    feed.innerHTML = posts.map(postHTML).join('') ||
      `<div class="empty">${scope === 'following' ? 'Nothing here yet. Follow someone to see their posts.' : 'No posts yet. Write the first one.'}</div>`;
  };
  const loadSug = async () => {
    const s = await api('/suggestions');
    document.getElementById('sug').innerHTML = s.map(u => `<div class="s"><a class="who" href="#/u/${esc(u.username)}">@${esc(u.username)}</a>
      <button class="btn ghost sm" data-u="${esc(u.username)}">Follow</button></div>`).join('') || '<span class="count">No one new to follow.</span>';
  };
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { scope = b.dataset.s; loadFeed(); });
  const ta = document.querySelector('#np textarea');
  ta.oninput = () => document.getElementById('cnt').textContent = ta.value.length + ' / 280';
  document.getElementById('np').onsubmit = async e => {
    e.preventDefault();
    try { await api('/posts', 'POST', { content: ta.value }); ta.value = ''; ta.oninput(); loadFeed(); }
    catch (err) { alert(err.message); }
  };
  document.getElementById('sug').onclick = async e => {
    const u = e.target.dataset.u; if (!u) return;
    await api(`/users/${u}/follow`, 'POST'); loadSug(); if (scope === 'following') loadFeed();
  };
  wirePosts(feed, loadFeed);
  loadFeed(); loadSug();
}

// ---------- Profile ----------
async function profileView(name) {
  shell('<section class="profile" id="pf"></section><aside></aside>');
  const pf = document.getElementById('pf');
  const load = async () => {
    let u;
    try { u = await api('/users/' + encodeURIComponent(name)); }
    catch (err) { pf.innerHTML = `<div class="empty">${esc(err.message)}</div>`; return; }
    pf.innerHTML = `<div class="box"><div class="row"><h2>@${esc(u.username)}</h2>
      ${u.isMe ? '' : `<button class="btn ${u.isFollowing ? 'ghost' : ''}" id="fol">${u.isFollowing ? 'Following' : 'Follow'}</button>`}</div>
      <p>${u.bio ? esc(u.bio) : '<span class="count">No bio yet.</span>'}</p>
      <div class="stats"><span><b>${u.posts.length}</b> posts</span><span><b>${u.followers}</b> followers</span><span><b>${u.following}</b> following</span></div>
      ${u.isMe ? `<form id="bio"><input maxlength="160" placeholder="Write a short bio" value="${esc(u.bio)}"><button class="btn sm">Save bio</button></form>` : ''}</div>
      <div id="plist">${u.posts.map(postHTML).join('') || '<div class="empty">No posts yet.</div>'}</div>`;
    const f = document.getElementById('fol');
    if (f) f.onclick = async () => { await api(`/users/${u.username}/follow`, 'POST'); load(); };
    const b = document.getElementById('bio');
    if (b) b.onsubmit = async e => { e.preventDefault(); await api('/me', 'PUT', { bio: b[0].value }); load(); };
  };
  wirePosts(pf, load);
  load();
}

function render() {
  if (!token) return authView();
  const m = location.hash.match(/^#\/u\/(.+)$/);
  m ? profileView(decodeURIComponent(m[1])) : homeView();
}
window.addEventListener('hashchange', render);
render();
