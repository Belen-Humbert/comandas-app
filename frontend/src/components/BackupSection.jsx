import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { DatabaseBackup, Download, Plus } from 'lucide-react';
import { backups } from '../lib/api';

const fmtSize = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const fmtWhen = (iso) => new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });

// Copias de seguridad: lista, crear una ahora y descargar (solo admin)
export default function BackupSection() {
  const [data, setData] = useState({ backups: [], keep_daily: 0, keep_manual: 0 });
  const [busy, setBusy] = useState(false);

  const load = async () => setData(await backups.list());
  useEffect(() => { load().catch(e => toast.error(e.message)); }, []);

  const create = async () => {
    setBusy(true);
    try {
      await backups.create();
      toast.success('Copia creada');
      await load();
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  };

  const download = async (name) => {
    try { await backups.download(name); }
    catch (e) { toast.error('No se pudo descargar la copia'); }
  };

  return (
    <div className="card mt-8" data-testid="backup-section">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2"><DatabaseBackup className="w-5 h-5 text-amber-600" /> Copias de seguridad</h2>
          <p className="text-sm text-gray-500 mt-1">
            Cada día se guarda sola una copia de todo el sistema (se conservan las últimas {data.keep_daily || 20}).
            Descargá una de vez en cuando y guardala en otro lado (Drive, pendrive): si se rompe esta compu, esa copia salva el negocio.
          </p>
        </div>
        <button onClick={create} disabled={busy} data-testid="backup-create" className="btn-primary flex items-center gap-2 shrink-0 disabled:opacity-50">
          <Plus className="w-4 h-4" /> Crear copia ahora
        </button>
      </div>

      {data.backups.length === 0 ? (
        <p className="text-sm text-gray-400 py-4 text-center">Todavía no hay copias. Se crea la primera al reiniciar el sistema, o con el botón.</p>
      ) : (
        <div className="divide-y divide-gray-100 max-h-72 overflow-y-auto">
          {data.backups.map(b => (
            <div key={b.name} className="flex items-center justify-between py-2 text-sm" data-testid="backup-row">
              <div>
                <span className="font-medium">{fmtWhen(b.created_at)}</span>
                <span className={`badge ml-2 ${b.manual ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-500'}`}>{b.manual ? 'Manual' : 'Automática'}</span>
                <span className="text-gray-400 ml-2">{fmtSize(b.size)}</span>
              </div>
              <button onClick={() => download(b.name)} className="p-2 hover:bg-gray-100 rounded-lg text-gray-500 flex items-center gap-1" title="Descargar" data-testid="backup-download">
                <Download className="w-4 h-4" /> <span className="hidden sm:inline">Descargar</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
