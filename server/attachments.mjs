const CHUNK_BYTES = 512 * 1024;

export function saveMedia(db, post, file, digest) {
  const {lastInsertRowid: media} = db.run(
    'INSERT INTO media(post,mime,name,digest,bytes) VALUES(?,?,?,?,?)',
    post, file.mime, file.name, digest, Buffer.alloc(0));
  for (let offset = 0; offset < file.bytes.length; offset += CHUNK_BYTES) {
    db.run('INSERT INTO media_chunks(media,position,bytes) VALUES(?,?,?)',
      Number(media), offset, file.bytes.subarray(offset, offset + CHUNK_BYTES));
  }
}

export function mediaBytes(db, id) {
  const chunks = db.all('SELECT bytes FROM media_chunks WHERE media=? ORDER BY position', id);
  if (!chunks.length) return Buffer.from(db.one('SELECT bytes FROM media WHERE id=?', id).bytes);
  return Buffer.concat(chunks.map(chunk => Buffer.from(chunk.bytes)));
}

export function saveArchive(db, person, channel, name, feeds) {
  const payload = JSON.stringify({feeds});
  const {lastInsertRowid} = db.run(
    "INSERT INTO archives(person,channel,name,payload) VALUES(?,?,?,'{}')", person, channel, name);
  const archive = Number(lastInsertRowid);
  // Slice UTF-8 bytes so chunk boundaries preserve Korean text and emoji.
  const bytes = Buffer.from(payload);
  for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
    db.run('INSERT INTO archive_chunks(archive,position,bytes) VALUES(?,?,?)',
      archive, offset, bytes.subarray(offset, offset + CHUNK_BYTES));
  }
  return archive;
}

export function archivePayload(db, archive) {
  const chunks = db.all('SELECT bytes FROM archive_chunks WHERE archive=? ORDER BY position', archive.id);
  const data = chunks.length
    ? Buffer.concat(chunks.map(chunk => Buffer.from(chunk.bytes))).toString('utf8')
    : archive.payload;
  return JSON.parse(data);
}
