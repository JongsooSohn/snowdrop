import schema from '../server/schema.sql';

export function openCloudDatabase(storage) {
  const sql = storage.sql;
  // Transactions, journaling and foreign keys are managed by the runtime.
  storage.transactionSync(() => sql.exec(schema.replace(/^PRAGMA[^\n]*\n/gm,'')));
  const query = (statement,args) => sql.exec(statement,...args.map(value => (
    ArrayBuffer.isView(value) ? value.buffer.slice(value.byteOffset,value.byteOffset+value.byteLength) : value
  )));
  return {
    one: (statement,...args) => query(statement,args).toArray()[0],
    all: (statement,...args) => query(statement,args).toArray(),
    run(statement,...args) {
      query(statement,args).toArray();
      return sql.exec('SELECT last_insert_rowid() AS lastInsertRowid, changes() AS changes').one();
    },
    transaction: callback => storage.transactionSync(callback),
  };
}
