const express = require('express');
const db = require('../db/database');
const { manualBackup, listBackups, backupPath, KEEP_DAILY, KEEP_MANUAL } = require('../backup');

const router = express.Router();

// Lista de copias disponibles (más nuevas primero)
router.get('/', (req, res) => {
  res.json({ backups: listBackups(db.name), keep_daily: KEEP_DAILY, keep_manual: KEEP_MANUAL });
});

// Crear una copia ahora
router.post('/', (req, res) => {
  try {
    res.json({ name: manualBackup(db, db.name) });
  } catch (e) {
    console.error('[backup] Falló la copia manual:', e.message);
    res.status(500).json({ error: 'No se pudo crear la copia de seguridad' });
  }
});

// Descargar una copia (archivo .db: se restaura reemplazando comandas.db)
router.get('/:name/download', (req, res) => {
  const file = backupPath(db.name, req.params.name);
  if (!file) return res.status(404).json({ error: 'Copia no encontrada' });
  res.download(file, req.params.name);
});

module.exports = router;
