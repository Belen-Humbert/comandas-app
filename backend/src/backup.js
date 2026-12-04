// Copias de seguridad de la base de datos (comandas.db).
//
// - Una copia por día, la primera vez que arranca el sistema ese día y antes de tocar la estructura de la base
//   (así, si una actualización sale mal, queda la copia de antes). Si el sistema sigue prendido, se repite cada 24 hs.
// - Se conservan las últimas KEEP_DAILY copias diarias; las más viejas se borran solas.
// - Copias manuales (botón "Crear copia ahora"): se conservan las últimas KEEP_MANUAL.
// - Cada copia es la base ENTERA (todo el historial hasta ese momento), no solo lo de un día.
// - Se hacen con VACUUM INTO: una foto consistente aunque el sistema esté en uso.
const fs = require('fs');
const path = require('path');

const KEEP_DAILY = 20;
const KEEP_MANUAL = 10;
const DAILY_RE = /^comandas-(\d{4}-\d{2}-\d{2})\.db$/;
const MANUAL_RE = /^comandas-(\d{4}-\d{2}-\d{2})_(\d{6})-manual\.db$/;
const ANY_RE = /^comandas-\d{4}-\d{2}-\d{2}(_\d{6}-manual)?\.db$/;

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d = new Date()) => `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

function backupDir(dbPath) {
  return path.join(path.dirname(dbPath), 'backups');
}

function snapshot(db, dest) {
  if (fs.existsSync(dest)) fs.unlinkSync(dest);
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
}

function prune(dir) {
  const files = fs.readdirSync(dir);
  const old = (re, keep) => files.filter(f => re.test(f)).sort().reverse().slice(keep);
  for (const f of [...old(DAILY_RE, KEEP_DAILY), ...old(MANUAL_RE, KEEP_MANUAL)]) {
    try { fs.unlinkSync(path.join(dir, f)); } catch (e) { /* no pasa nada si no se puede borrar ahora */ }
  }
}

// Copia del día: no hace nada si ya existe la de hoy. Nunca tira el sistema abajo si falla.
function dailyBackup(db, dbPath) {
  try {
    const dir = backupDir(dbPath);
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, `comandas-${localDate()}.db`);
    if (!fs.existsSync(dest)) {
      snapshot(db, dest);
      console.log(`[backup] Copia de seguridad creada: ${path.basename(dest)}`);
    }
    prune(dir);
  } catch (e) {
    console.error('[backup] No se pudo hacer la copia de seguridad:', e.message);
  }
}

function manualBackup(db, dbPath) {
  const dir = backupDir(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  const now = new Date();
  const name = `comandas-${localDate(now)}_${localTime(now)}-manual.db`;
  snapshot(db, path.join(dir, name));
  prune(dir);
  return name;
}

function listBackups(dbPath) {
  const dir = backupDir(dbPath);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => ANY_RE.test(f))
    .map(f => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, size: st.size, created_at: st.mtime.toISOString(), manual: MANUAL_RE.test(f) };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// Ruta completa de una copia, solo si el nombre es uno de los nuestros (evita ../ y cosas raras)
function backupPath(dbPath, name) {
  if (!ANY_RE.test(String(name))) return null;
  const full = path.join(backupDir(dbPath), name);
  return fs.existsSync(full) ? full : null;
}

// Hace la copia del día al arrancar y la repite cada 24 hs si el sistema queda prendido
function startBackups(db, dbPath) {
  const hadData = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='orders'").get();
  if (hadData) dailyBackup(db, dbPath); // base nueva y vacía: nada que copiar todavía
  const timer = setInterval(() => dailyBackup(db, dbPath), 6 * 60 * 60 * 1000); // revisa cada 6 hs si falta la de hoy
  timer.unref();
}

module.exports = { startBackups, dailyBackup, manualBackup, listBackups, backupPath, KEEP_DAILY, KEEP_MANUAL };
