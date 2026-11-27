// Formato: { schemaVersion, exportedAt, modules: { <idModulo>: <dati> } }
export async function exportAll(modules) {
  const data = { schemaVersion: 1, exportedAt: new Date().toISOString(), modules: {} };
  for (const m of modules) if (m.exportData) data.modules[m.id] = await m.exportData();
  return data;
}
export async function shareOrDownload(data) {
  const name = `organizer-backup-${data.exportedAt.slice(0, 10)}.json`;
  const file = new File([JSON.stringify(data, null, 2)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}
export async function importAll(text, modules) {
  let d; try { d = JSON.parse(text); } catch { throw new Error('Il file non è un JSON valido.'); }
  if (d.schemaVersion !== 1 || !d.modules) throw new Error('Il file non è un backup di Organizer.');
  for (const m of modules) if (m.importData && d.modules[m.id]) await m.importData(d.modules[m.id]);
}
