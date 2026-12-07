import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  const statements = new Map();
  function prepared(sql) {
    let statement = statements.get(sql);
    if(!statement){
      if(statements.size>=200)statements.delete(statements.keys().next().value);
      statement=db.prepare(sql);
      statements.set(sql,statement);
    }
    return statement;
  }
  return {
    one: (sql, ...args) => prepared(sql).get(...args),
    all: (sql, ...args) => prepared(sql).all(...args),
    run: (sql, ...args) => prepared(sql).run(...args),
    close: () => db.close(),
    transaction(callback) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = callback();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
