// Modulo solo dati (nessuna scheda): dalla v30 gli integratori si gestiscono nella scheda Dieta.
// Resta qui perché possiede l'archivio `supplements.items` e la chiave `supplements` del backup:
// archivio, versione del database e formato del backup non cambiano, i backup precedenti si importano uguali.
import { stores, exportData, importData } from './repo.js';
export default { id: 'supplements', title: 'Integratori', hidden: true, stores, exportData, importData };
