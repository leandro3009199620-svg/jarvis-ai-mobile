// The adapter boundary allows replacing browser storage without changing the UI's data model.
export class Memory {
  constructor(storage, key, limit) {
    Object.assign(this, { storage, key, limit });
  }

  list() {
    const data = JSON.parse(this.storage.getItem(this.key) ?? '[]');
    if (!Array.isArray(data)) throw new Error('Armazenamento inválido.');
    return data;
  }

  save(record) {
    const records = this.list().filter(item => item.id !== record.id);
    this.storage.setItem(this.key, JSON.stringify([record, ...records].slice(0, this.limit)));
  }

  remove(id) {
    this.storage.setItem(this.key, JSON.stringify(this.list().filter(item => item.id !== id)));
  }

  clear() {
    this.storage.removeItem(this.key);
  }
}
