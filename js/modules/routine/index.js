// Modulo SOLO DATI: le attività ora si gestiscono dal Planning (scheda Attività).
// Resta registrato perché tiene l'archivio "routine.tasks" e il blocco "routine" del backup JSON:
// così i backup vecchi e nuovi si importano senza perdite e nessun archivio viene rinominato.
import { stores, exportData, importData } from './repo.js';
export default { id: 'routine', title: 'Attività (dati)', hidden: true, stores, exportData, importData };
