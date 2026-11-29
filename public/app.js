const $app = document.getElementById('app');
let token = localStorage.getItem('token'), me = localStorage.getItem('me'), scope = 'all';

// ---------- helpers ----------
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ago = d => {
  const s = (Date.now() - new Date(d.replace(' ', 'T') + 'Z')) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  return Math.floor(s / 86400) + 'd';
};
const hue = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const avatar = (n, sz = 44) => `<span class="av" style="--h:${hue(n)};width:${sz}px;height:${sz}px;font-size:${sz * .42}px">${esc(n[0].toUpperCase())}</span>`;
const rich = t => esc(t)
  .replace(/(^|\s)#(\w+)/g, '$1<a class="tag" href="#/tag/$2">#$2</a>')
  .replace(/(^|\s)@(\w+)/g, '$1<a class="tag" href="#/u/$2">@$2</a>');
let tt;
function toast(m) {
  const t = document.getElementById('toast'); t.textContent = m; t.classList.add('show');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2400);
}
const setTheme = t => { document.documentElement.dataset.theme = t; localStorage.setItem('theme', t); };
setTheme(localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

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
const safe = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };
function logout() { localStorage.removeItem('token'); localStorage.removeItem('me'); token = me = null; render(); }

// ---------- auth ----------
function authView() {
  let mode = 'login';
  const draw = () => {
    $app.innerHTML = `<div class="auth"><div class="panel"><h1 class="gtext">Hearth</h1>
      <p>A small, warm place to share what's on your mind.</p>
      <form id="f"><input name="username" placeholder="Username" autocomplete="username" required>
      <input name="password" type="password" placeholder="Password (6+ characters)" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required>
      <div class="err" id="err"></div>
      <button class="btn wide">${mode === 'login' ? 'Log in' : 'Create account'}</button></form>
      <p style="margin:1rem 0 0">${mode === 'login' ? 'New here?' : 'Already a member?'}
      <button type="button" class="link" id="sw">${mode === 'login' ? 'Create an account' : 'Log in'}</button></p></div></div>`;
    document.getElementById('sw').onclick = () => { mode = mode === 'login' ? 'register' : 'login'; draw(); };
    document.getElementById('f').onsubmit = async e => {
      e.preventDefault();
      try {
        const r = await api('/' + mode, 'POST', Object.fromEntries(new FormData(e.target)));
        token = r.token; me = r.username;
        localStorage.setItem('token', token); localStorage.setItem('me', me);
        location.hash = '#/'; render();
      } catch (err) { document.getElementById('err').textContent = err.message; }
    };
  };
  draw();
}

// ---------- shell + sidebar ----------
function shell(inner) {
  const h = location.hash, onHome = h === '' || h === '#/' || h.startsWith('#/tag/');
  $app.innerHTML = `<header><div><a class="logo gtext" href="#/">Hearth</a>
    <a class="nav ${onHome ? 'on' : ''}" href="#/">🏠 <span>Home</span></a>
    <a class="nav ${h === '#/u/' + me ? 'on' : ''}" href="#/u/${esc(me)}">👤 <span>Profile</span></a>
    <button class="icon" id="th" title="Toggle dark mode" aria-label="Toggle dark mode">🌓</button>
    <button class="icon" id="out" title="Log out" aria-label="Log out">⎋</button></div></header>
    <main><section id="mainc">${inner}</section><aside id="side"></aside></main>`;
  document.getElementById('out').onclick = logout;
  document.getElementById('th').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  sidebar();
}
async function sidebar() {
  const side = document.getElementById('side');
  side.innerHTML = `<div class="card"><input id="q" placeholder="🔍 Search people" aria-label="Search people" style="margin:0"><div id="sres"></div></div>
    <div id="sdef"></div>`;
  const q = document.getElementById('q'), res = document.getElementById('sres'), def = document.getElementById('sdef');
  let timer;
  q.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(safe(async () => {
      def.hidden = !!q.value.trim();
      if (!q.value.trim()) { res.innerHTML = ''; return; }
      const r = await api('/search?q=' + encodeURIComponent(q.value.trim()));
      res.innerHTML = '<div style="margin-top:.8rem">' + (r.map(u => `<a class="person" href="#/u/${esc(u.username)}">${avatar(u.username, 34)}<span class="who">@${esc(u.username)}</span></a>`).join('') || '<span class="count">No one found.</span>') + '</div>';
    }), 250);
  };
  const load = safe(async () => {
    const [tr, sg] = await Promise.all([api('/trending'), api('/suggestions')]);
    def.innerHTML = `<div class="card"><h3>Trending</h3>${tr.map(t => `<a class="trend" href="#/tag/${esc(t.tag)}"><b class="tag">#${esc(t.tag)}</b><small>${t.n} post${t.n > 1 ? 's' : ''}</small></a>`).join('') || '<span class="count">Use #hashtags in a post to start a trend.</span>'}</div>
      <div class="card"><h3>People to follow</h3>${sg.map(u => `<div class="person">${avatar(u.username, 34)}<a class="who" href="#/u/${esc(u.username)}">@${esc(u.username)}</a>
      <button class="btn ghost sm" data-u="${esc(u.username)}">Follow</button></div>`).join('') || '<span class="count">No one new to follow.</span>'}</div>`;
  });
  def.onclick = safe(async e => {
    const u = e.target.dataset.u; if (!u) return;
    await api(`/users/${u}/follow`, 'POST'); toast('Following @' + u); load();
    if (location.hash.startsWith('#/u/')) render();
  });
  load();
}

// ---------- posts ----------
function postHTML(p) {
  return `<article class="card post" data-id="${p.id}">${avatar(p.username)}<div class="body">
    <div><a class="who" href="#/u/${esc(p.username)}">@${esc(p.username)}</a><span class="when">· ${ago(p.created_at)}</span></div>
    <p>${rich(p.content)}</p>
    ${p.image_url ? `<img class="pimg" src="${esc(p.image_url)}" alt="" loading="lazy" onerror="this.remove()">` : ''}
    <div class="acts">
      <button class="like ${p.liked ? 'liked' : ''}" aria-pressed="${!!p.liked}">${p.liked ? '♥' : '♡'} <span>${p.likes}</span></button>
      <button class="cm">💬 <span>${p.comments}</span></button>
      ${p.username === me ? '<button class="del">Delete</button>' : ''}
    </div><div class="comments" hidden></div></div></article>`;
}
function wirePosts(root, reload) {
  root.addEventListener('click', safe(async e => {
    const post = e.target.closest('.post'); if (!post) return;
    const id = post.dataset.id;
    if (e.target.closest('.like')) {
      const r = await api(`/posts/${id}/like`, 'POST'), b = post.querySelector('.like');
      b.classList.toggle('liked', r.liked); b.setAttribute('aria-pressed', r.liked);
      b.innerHTML = `${r.liked ? '♥' : '♡'} <span>${r.likes}</span>`;
      b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    } else if (e.target.closest('.cm')) {
      const box = post.querySelector('.comments'); box.hidden = !box.hidden;
      if (!box.hidden) loadComments(id, box, post);
    } else if (e.target.closest('.del')) {
      if (confirm('Delete this post?')) { await api('/posts/' + id, 'DELETE'); toast('Post deleted'); reload(); }
    }
  }));
}
async function loadComments(id, box, post) {
  const list = await api(`/posts/${id}/comments`);
  box.innerHTML = list.map(c => `<div class="c">${avatar(c.username, 30)}<div><a class="who" href="#/u/${esc(c.username)}">@${esc(c.username)}</a><span class="when">· ${ago(c.created_at)}</span><br>${rich(c.content)}</div></div>`).join('') +
    `<form><input placeholder="Write a comment…" maxlength="200" required><button class="btn sm">Reply</button></form>`;
  post.querySelector('.cm span').textContent = list.length;
  box.querySelector('form').onsubmit = safe(async e => {
    e.preventDefault();
    await api(`/posts/${id}/comments`, 'POST', { content: e.target[0].value }); loadComments(id, box, post);
  });
}
const feedEmpty = m => `<div class="empty">${m}</div>`;

// ---------- home / tag ----------
function homeView(tag) {
  shell(`${tag ? `<h1 class="page-title"><span class="tag">#${esc(tag)}</span></h1>` : `
    <form class="card composer" id="np">
      <div class="row" style="align-items:flex-start">${avatar(me)}<textarea maxlength="280" placeholder="What's on your mind, @${esc(me)}? Try a #hashtag" required></textarea></div>
      <input id="img" type="url" placeholder="Paste an image link (https://…)" hidden>
      <div class="tools"><button type="button" class="link" id="ti">🖼 Add image</button><span class="count" id="cnt">280</span><button class="btn">Post</button></div></form>
    <div class="tabs"><button data-s="all">Latest</button><button data-s="following">Following</button><button data-s="popular">Popular</button></div>`}
    <div id="feed"></div>`);
  const feed = document.getElementById('feed');
  const load = safe(async () => {
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.s === scope));
    const posts = await api('/feed?' + (tag ? 'tag=' + encodeURIComponent(tag) : 'scope=' + scope));
    feed.innerHTML = posts.map(postHTML).join('') || feedEmpty(tag ? 'No posts with this tag yet.' : scope === 'following' ? 'Nothing here yet. Follow people to fill this feed.' : 'No posts yet. Write the first one!');
  });
  wirePosts(feed, load);
  if (!tag) {
    document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { scope = b.dataset.s; load(); });
    const ta = document.querySelector('#np textarea'), cnt = document.getElementById('cnt'), img = document.getElementById('img');
    ta.oninput = () => { const left = 280 - ta.value.length; cnt.textContent = left; cnt.classList.toggle('warn', left < 20); };
    document.getElementById('ti').onclick = () => { img.hidden = !img.hidden; if (!img.hidden) img.focus(); };
    document.getElementById('np').onsubmit = safe(async e => {
      e.preventDefault();
      await api('/posts', 'POST', { content: ta.value, image_url: img.value });
      ta.value = img.value = ''; img.hidden = true; ta.oninput(); toast('Posted!'); load(); sidebar();
    });
  }
  load();
}

// ---------- profile ----------
function profileView(name) {
  shell('<div id="pf" class="profile"></div>');
  const pf = document.getElementById('pf');
  const load = async () => {
    let u;
    try { u = await api('/users/' + encodeURIComponent(name)); }
    catch (err) { pf.innerHTML = feedEmpty(esc(err.message)); return; }
    const h = hue(u.username);
    pf.innerHTML = `<div class="card"><div class="banner" style="background:linear-gradient(120deg,hsl(${h} 80% 60%),hsl(${(h + 70) % 360} 85% 58%))"></div>
      <div class="pf-head">${avatar(u.username, 84)}${u.isMe ? '' : `<button class="btn ${u.isFollowing ? 'ghost' : ''}" id="fol">${u.isFollowing ? 'Following' : 'Follow'}</button>`}</div>
      <h2>@${esc(u.username)}</h2>
      <p style="margin:.3rem 0">${u.bio ? esc(u.bio) : '<span class="count">No bio yet.</span>'}</p>
      <div class="stats"><span><b>${u.posts.length}</b> posts</span><span><b>${u.followers}</b> followers</span><span><b>${u.following}</b> following</span></div>
      <div class="count">Joined ${new Date(u.created_at.replace(' ', 'T') + 'Z').toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div>
      ${u.isMe ? `<form id="bio" style="margin-top:.9rem"><input maxlength="160" placeholder="Write a short bio" value="${esc(u.bio)}"><button class="btn sm">Save</button></form>` : ''}</div>
      <div id="plist">${u.posts.map(postHTML).join('') || feedEmpty('No posts yet.')}</div>`;
    const f = document.getElementById('fol');
    if (f) f.onclick = safe(async () => { await api(`/users/${u.username}/follow`, 'POST'); load(); sidebar(); });
    const b = document.getElementById('bio');
    if (b) b.onsubmit = safe(async e => { e.preventDefault(); await api('/me', 'PUT', { bio: b[0].value }); toast('Bio saved'); load(); });
  };
  wirePosts(pf, load);
  load();
}

function render() {
  if (!token) return authView();
  const h = location.hash, u = h.match(/^#\/u\/(.+)$/), t = h.match(/^#\/tag\/(\w+)$/);
  u ? profileView(decodeURIComponent(u[1])) : homeView(t && t[1]);
}
window.addEventListener('hashchange', render);
render();
