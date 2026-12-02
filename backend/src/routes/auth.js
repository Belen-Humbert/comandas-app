const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db/database');
const { JWT_SECRET, requireAuth, requireRole } = require('../middleware/auth');

// Login: cualquiera con usuario y contraseña válidos recibe un token
router.post('/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Usuario y contraseña requeridos' });
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(String(username));
  if (!user) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });

  const valid = bcrypt.compareSync(password, user.password_hash);
  if (!valid) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });

  const token = jwt.sign(
    { id: user.id, username: user.username, role: user.role, full_name: user.full_name },
    JWT_SECRET,
    { expiresIn: '12h' }
  );

  res.json({
    token,
    user: { id: user.id, username: user.username, role: user.role, full_name: user.full_name, must_change_password: !!user.must_change_password }
  });
});

// Devuelve los datos del usuario logueado (útil para el frontend al cargar la página)
router.get('/me', requireAuth, (req, res) => {
  res.json(req.user);
});

// Cambiar la contraseña propia: pide la actual (por si alguien deja la sesión abierta).
// Se responde 400 y no 401 si la actual está mal, porque un 401 cierra la sesión en el frontend.
router.post('/password', requireAuth, (req, res) => {
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password) {
    return res.status(400).json({ error: 'Completá la contraseña actual y la nueva' });
  }
  if (typeof new_password !== 'string' || new_password.length < 6) {
    return res.status(400).json({ error: 'La contraseña nueva debe tener al menos 6 caracteres' });
  }
  if (new_password.length > 72) {
    return res.status(400).json({ error: 'La contraseña nueva es demasiado larga (máximo 72 caracteres)' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(req.user.id);
  if (!user) return res.status(401).json({ error: 'Usuario no encontrado' });
  if (!bcrypt.compareSync(String(current_password), user.password_hash)) {
    return res.status(400).json({ error: 'La contraseña actual no es correcta' });
  }
  if (new_password === 'admin123') {
    return res.status(400).json({ error: 'Esa contraseña es la inicial y la conoce todo el mundo, elegí otra' });
  }
  if (current_password === new_password) {
    return res.status(400).json({ error: 'La contraseña nueva tiene que ser distinta de la actual' });
  }
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(bcrypt.hashSync(new_password, 10), user.id);
  res.json({ ok: true });
});

// Listar usuarios (solo admin, para una futura pantalla de "Gestión de personal")
const ROLES = ['salon', 'admin'];
const MIN_PASSWORD = 6;

router.get('/users', requireAuth, requireRole('admin'), (req, res) => {
  const users = db.prepare('SELECT id, username, role, full_name, active, must_change_password FROM users ORDER BY username').all();
  res.json(users);
});

router.post('/users', requireAuth, requireRole('admin'), (req, res) => {
  const username = String(req.body.username || '').trim();
  const { password, role } = req.body;
  const full_name = String(req.body.full_name || '').trim().slice(0, 80);
  if (!username || !password || !role) {
    return res.status(400).json({ error: 'Usuario, contraseña y rol son requeridos' });
  }
  if (!ROLES.includes(role)) {
    return res.status(400).json({ error: 'Rol inválido' });
  }
  if (String(password).length < MIN_PASSWORD) {
    return res.status(400).json({ error: `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres` });
  }

  const password_hash = bcrypt.hashSync(String(password), 10);
  try {
    const result = db.prepare(
      'INSERT INTO users (username, password_hash, role, full_name) VALUES (?, ?, ?, ?)'
    ).run(username, password_hash, role, full_name || null);
    res.json({ id: result.lastInsertRowid });
  } catch (e) {
    res.status(400).json({ error: 'El nombre de usuario ya existe' });
  }
});

// Editar un usuario: solo se cambian los campos que llegan (full_name, role, active)
router.put('/users/:id', requireAuth, requireRole('admin'), (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado' });

  const { full_name, role, active } = req.body;
  const next = {
    full_name: target.full_name,
    role: target.role,
    active: target.active,
  };
  if (full_name !== undefined) next.full_name = String(full_name || '').trim().slice(0, 80) || null;
  if (role !== undefined) {
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'Rol inválido' });
    next.role = role;
  }
  if (active !== undefined) next.active = active ? 1 : 0;

  const isSelf = target.id === req.user.id;
  if (isSelf && next.active === 0) return res.status(400).json({ error: 'No podés desactivar tu propio usuario' });
  if (isSelf && next.role !== 'admin' && target.role === 'admin') return res.status(400).json({ error: 'No podés sacarte a vos mismo el rol de administrador' });

  // Siempre tiene que quedar al menos un administrador activo
  const losesAdmin = target.role === 'admin' && target.active === 1 && (next.role !== 'admin' || next.active === 0);
  if (losesAdmin) {
    const others = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id != ?").get(target.id).n;
    if (others === 0) return res.status(400).json({ error: 'No podés dejar el sistema sin un administrador activo' });
  }

  db.prepare('UPDATE users SET full_name=?, role=?, active=? WHERE id=?')
    .run(next.full_name, next.role, next.active, target.id);
  res.json({ ok: true });
});

// El admin le pone una contraseña temporal a otro usuario (por ejemplo si se la olvidó).
// El usuario va a tener que elegir una propia al entrar.
router.post('/users/:id/password', requireAuth, requireRole('admin'), (req, res) => {
  const target = db.prepare('SELECT id, username FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'Tu propia contraseña se cambia desde "Cambiar contraseña"' });

  const temp = String(req.body.new_password || '');
  if (temp.length < MIN_PASSWORD) return res.status(400).json({ error: `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres` });
  if (temp === 'admin123') return res.status(400).json({ error: 'Esa contraseña es la inicial y la conoce todo el mundo, elegí otra' });

  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(bcrypt.hashSync(temp, 10), target.id);
  res.json({ ok: true });
});

module.exports = router;