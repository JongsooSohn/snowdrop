import { emailAddress, hashPassword } from './auth.mjs';
import { addMember } from './community.mjs';

export async function bootstrapAdmin(db, email, password) {
  if (!email || !password || db.one("SELECT id FROM people WHERE role='admin'")) return;
  const signature = await hashPassword(password);
  db.transaction(() => {
    if (db.one("SELECT id FROM people WHERE role='admin'")) return;
    const admin = db.run("INSERT INTO people(email,name,password,status,role) VALUES(?,'운영진',?,'active','admin')",
      emailAddress(email), signature);
    const main = db.one("SELECT id FROM channels WHERE kind='main'");
    addMember(db, Number(admin.lastInsertRowid), main.id, 'manager');
  });
}
