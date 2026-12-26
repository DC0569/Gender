/* =====================================================================
   Gait Cycle page: camera + Gender card.
   "Start live" sends camera frames one at a time (POST /api/live/frame); "Upload video" sends one
   clip (POST /api/predict). Both show the Male/Female estimate. Nothing is kept on disk.
   ===================================================================== */
const $ = id => document.getElementById(id);
const video = $('video');
let stream = null;
let busy = false;
let live = false;
let modelReady = false;
let session = 0; // changes when the popup closes, so old work is dropped

const LIVE_FPS = 12; // most frames sent per second
const CAPTURE_WIDTH = 480;

const sleep = ms => new Promise(r => setTimeout(r, ms));

function setResult(kind, text) {
  $('genderPills').hidden = kind !== 'male' && kind !== 'female';
  $('pillMale').className = kind === 'male' ? 'on-male' : '';
  $('pillFemale').className = kind === 'female' ? 'on-female' : '';
  $('conf').textContent = text;
  $('conf').classList.toggle('error', kind === 'error');
}

function updateButtons() {
  $('liveBtn').disabled = !stream || !modelReady || (busy && !live);
  $('liveBtn').textContent = live ? 'Stop live' : 'Start live';
}

function setBadge(state, text) {
  $('modelBadge').className = 'pills ' + state;
  $('modelText').textContent = text;
}

async function loadStatus() {
  try {
    const r = await fetch(API + '/api/status');
    if (!r.ok) throw new Error();
    const s = await r.json();
    modelReady = true;
    setBadge(s.model_loaded ? 'ready' : 'waiting', s.model_loaded ? 'Model ready' : 'No model yet');
  } catch (e) {
    modelReady = false;
    setBadge('offline', 'Server offline');
  }
  updateButtons();
}

async function start() {
  const run = ++session;
  $('popup').showModal();
  setResult('', modelReady ? '' : 'Cannot reach the server');
  $('status').textContent = 'Opening camera...';
  let media;
  try {
    media = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
  } catch (e) {
    if (run === session) $('status').textContent = 'Could not open camera: ' + e.message;
    return;
  }
  if (run !== session) { media.getTracks().forEach(t => t.stop()); return; }
  stream = media;
  video.srcObject = stream; video.hidden = false;
  await video.play().catch(() => {});
  if (run !== session) return;
  $('placeholder').style.display = 'none';
  $('liveBadge').classList.add('on');
  $('status').textContent = '';
  updateButtons();
}

// Runs whenever the popup closes (Stop, ✕ or Esc).
function stop() {
  session++;
  busy = false;
  live = false;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null;
  video.hidden = true; video.srcObject = null;
  if (video.src) { URL.revokeObjectURL(video.src); video.removeAttribute('src'); video.load(); }
  video.classList.remove('uploaded'); video.loop = false;
  $('liveBtn').hidden = false;
  $('placeholder').style.display = 'grid';
  $('liveBadge').classList.remove('on');
  $('resultPanel').hidden = true;
  $('status').textContent = '';
  setResult('', '');
  updateButtons();
}

// Result of /api/predict (uploaded video).
function showResult(data) {
  $('resultPanel').hidden = !(data.gender === 'male' || data.gender === 'female' || data.preview || data.gei);
  const pct = Math.round(data.confidence * 100);
  if (!data.gender) {
    setResult('', data.message || 'No result');
  } else if (data.gender === 'uncertain') {
    setResult('', 'Not sure. Leaning ' + data.leaning + ' (' + pct + '%)');
  } else {
    setResult(data.gender, 'Confidence ' + pct + '%');
  }
  if (data.preview) { $('silStrip').src = data.preview; $('silStrip').hidden = false; }
  if (data.gei) { $('geiImg').src = data.gei; $('geiImg').hidden = false; }
  $('status').textContent = '';
}

const MAX_UPLOAD_MB = 64; // same limit as app.py

async function upload(file) {
  const run = ++session;
  $('popup').showModal();
  $('liveBtn').hidden = true;
  $('resultPanel').hidden = true;
  $('silStrip').hidden = true;
  $('geiImg').hidden = true;
  setResult('', '');
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    setResult('error', 'Video is larger than ' + MAX_UPLOAD_MB + ' MB. Choose a shorter clip.');
    return;
  }
  // Preview only: some formats cannot play in the browser but the server can still read them.
  video.src = URL.createObjectURL(file);
  video.classList.add('uploaded');
  video.loop = true; video.hidden = false;
  video.play().catch(() => {});
  $('placeholder').style.display = 'none';
  $('status').textContent = 'Analysing...';
  try {
    const form = new FormData();
    form.append('video', file, file.name);
    const r = await fetch(API + '/api/predict', { method: 'POST', body: form });
    const data = await r.json().catch(() => ({}));
    if (run !== session) return;
    if (!r.ok) throw new Error(data.error || ('Server error ' + r.status));
    showResult(data);
  } catch (e) {
    if (run !== session) return;
    setResult('error', e.message);
    $('status').textContent = 'Analysis failed';
  }
}

// Live mode: send one frame, show the reply, send the next.
function showLive(d) {
  $('status').textContent = d.person ? 'Person found' : 'No full body in view';
  if (d.gender === 'male' || d.gender === 'female') {
    setResult(d.gender, 'Confidence ' + Math.round(d.confidence * 100) + '%');
  } else if (d.gender === 'uncertain') {
    setResult('', 'Not sure. Leaning ' + d.leaning + ' (' + Math.round(d.confidence * 100) + '%)');
  } else {
    setResult('', d.message || 'Collecting frames: ' + d.count + ' of ' + d.needed);
  }
}

async function toggleLive() {
  if (live) {
    live = false; busy = false; updateButtons();
    $('status').textContent = 'Live stopped';
    return;
  }
  const run = session;
  const id = String(Date.now()) + Math.random().toString(16).slice(2);
  const canvas = document.createElement('canvas');
  canvas.width = CAPTURE_WIDTH;
  canvas.height = Math.round(video.videoHeight * CAPTURE_WIDTH / video.videoWidth);
  const ctx = canvas.getContext('2d');
  live = true; busy = true; updateButtons();
  $('resultPanel').hidden = false;
  $('silStrip').hidden = true;
  $('geiImg').hidden = true;
  setResult('', 'Walk sideways across the picture');
  let mine = true; // false once this run is stopped, even if a new one starts
  const stopBtnClick = () => { mine = false; };
  $('liveBtn').addEventListener('click', stopBtnClick, { once: true });
  try {
    while (mine && run === session) {
      const t0 = performance.now();
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85));
      const form = new FormData();
      form.append('id', id);
      form.append('frame', blob, 'frame.jpg');
      const r = await fetch(API + '/api/live/frame', { method: 'POST', body: form });
      const data = await r.json().catch(() => ({}));
      if (!mine || run !== session) break;
      if (!r.ok) throw new Error(data.error || ('Server error ' + r.status));
      showLive(data);
      await sleep(Math.max(0, 1000 / LIVE_FPS - (performance.now() - t0)));
    }
  } catch (e) {
    if (mine && run === session) {
      live = false; busy = false; updateButtons();
      setResult('error', e.message);
      $('status').textContent = 'Live failed';
    }
  }
}

$('liveBtn').onclick = toggleLive;
$('startBtn').onclick = start;
$('uploadBtn').onclick = () => $('videoFile').click();
$('videoFile').onchange = e => {
  const file = e.target.files[0];
  e.target.value = ''; // so the same file can be chosen again
  if (file) upload(file);
};
$('stopBtn').onclick = $('closeBtn').onclick = () => $('popup').close();
$('popup').addEventListener('close', stop);

// Server address: empty means the same server that served this page.
let API = '';
try { API = localStorage.getItem('server') || ''; } catch (e) {}
$('serverUrl').value = API;
$('serverForm').onsubmit = e => {
  e.preventDefault();
  API = $('serverUrl').value.trim().replace(/\/+$/, '');
  try { localStorage.setItem('server', API); } catch (err) {}
  setBadge('waiting', 'Connecting…');
  loadStatus();
};
loadStatus();
