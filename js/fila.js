// Fila de registros guardados no celular quando não há conexão (IndexedDB)
const BANCO = 'vtr7gb', TABELA = 'fila';

function abrir() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(TABELA, { keyPath: 'id' }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function transacao(modo, acao) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TABELA, modo);
    const store = tx.objectStore(TABELA);
    let resultado;
    const req = acao(store);
    if (req) req.onsuccess = () => { resultado = req.result; };
    tx.oncomplete = () => { db.close(); resolve(resultado); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Falha ao gravar no celular.')); };
  });
}

export function guardar(item) { return transacao('readwrite', s => s.put(item)); }
export function remover(id) { return transacao('readwrite', s => s.delete(id)); }
export async function listar() {
  const itens = (await transacao('readonly', s => s.getAll())) || [];
  return itens.sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)));
}
