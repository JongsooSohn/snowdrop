
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','suspended','withdrawn','rejected')),
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','admin')),
  application TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(application)),
  settings TEXT NOT NULL DEFAULT '{"theme":"light","font":"normal"}' CHECK(json_valid(settings)),
  revision INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS owner_bootstrap (
  id INTEGER PRIMARY KEY CHECK(id=1)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, person INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  until INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(until);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
INSERT OR IGNORE INTO settings VALUES ('about','스노우드롭은 수원에서 함께 합주하고 무대에 오르는 직장인 밴드 동호회입니다.');
INSERT OR IGNORE INTO settings VALUES ('location','경기도 수원시 인계동');
INSERT OR IGNORE INTO settings VALUES ('publicMembers','약 80명');
INSERT OR IGNORE INTO settings VALUES ('publicTeams','16개');

CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK(kind IN ('main','team','other'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_main_channel ON channels(kind) WHERE kind = 'main';
INSERT OR IGNORE INTO channels (name,kind) VALUES ('스노우드롭','main');

CREATE TABLE IF NOT EXISTS memberships (
  person INTEGER NOT NULL REFERENCES people(id), channel INTEGER NOT NULL REFERENCES channels(id),
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','manager')),
  after_post INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (person,channel)
);

CREATE TABLE IF NOT EXISTS feeds (
  id INTEGER PRIMARY KEY, channel INTEGER NOT NULL REFERENCES channels(id), name TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
  UNIQUE(channel,name)
);
INSERT OR IGNORE INTO feeds(channel,name) SELECT id,'기본 피드' FROM channels WHERE kind='main';

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, feed INTEGER NOT NULL REFERENCES feeds(id),
  author INTEGER NOT NULL REFERENCES people(id), body TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS posts_feed_cursor ON posts(feed,id DESC);
CREATE INDEX IF NOT EXISTS posts_pin ON posts(feed,id DESC) WHERE pinned=1;

CREATE TABLE IF NOT EXISTS replies (
  id INTEGER PRIMARY KEY, post INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author INTEGER NOT NULL REFERENCES people(id), body TEXT NOT NULL,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS replies_post ON replies(post,id);
CREATE TABLE IF NOT EXISTS reactions (
  post INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, person INTEGER NOT NULL REFERENCES people(id),
  kind TEXT NOT NULL CHECK(kind IN ('like','cheer')), PRIMARY KEY(post,person,kind)
);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post INTEGER NOT NULL REFERENCES posts(id),
  mime TEXT NOT NULL, name TEXT NOT NULL, digest TEXT NOT NULL, bytes BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS media_post ON media(post,id);
CREATE TABLE IF NOT EXISTS media_chunks (
  media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, bytes BLOB NOT NULL,
  PRIMARY KEY(media,position)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, channel INTEGER NOT NULL REFERENCES channels(id),
  day TEXT NOT NULL, start INTEGER NOT NULL CHECK(start BETWEEN 0 AND 1439),
  finish INTEGER NOT NULL CHECK(finish BETWEEN start+1 AND 1440),
  room TEXT CHECK(room IN ('H','R','2F')), title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('rehearsal','event')), generated INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS events_day ON events(day,start,room);
CREATE INDEX IF NOT EXISTS events_channel ON events(channel,day,start);
CREATE TABLE IF NOT EXISTS templates (
  channel INTEGER NOT NULL REFERENCES channels(id),
  weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6), start INTEGER NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0, fixed_room TEXT CHECK(fixed_room IN ('H','R','2F')),
  PRIMARY KEY(channel,weekday,start)
);

CREATE TABLE IF NOT EXISTS polls (
  id INTEGER PRIMARY KEY, channel INTEGER NOT NULL REFERENCES channels(id), author INTEGER NOT NULL REFERENCES people(id),
  question TEXT NOT NULL, options TEXT NOT NULL CHECK(json_valid(options)), closes TEXT
);
CREATE INDEX IF NOT EXISTS polls_channel ON polls(channel,id DESC);
CREATE TABLE IF NOT EXISTS votes (
  poll INTEGER NOT NULL REFERENCES polls(id), person INTEGER NOT NULL REFERENCES people(id),
  choice INTEGER NOT NULL, PRIMARY KEY(poll,person)
);
CREATE TABLE IF NOT EXISTS recruitment (
  id INTEGER PRIMARY KEY, channel INTEGER NOT NULL REFERENCES channels(id),
  parts TEXT NOT NULL CHECK(json_valid(parts)), description TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS songs (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, artist TEXT NOT NULL, genre TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '',
  metadata TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata)),
  UNIQUE(title,artist)
);
CREATE INDEX IF NOT EXISTS songs_catalog_id ON songs(json_extract(metadata,'$.catalogId'));
CREATE TABLE IF NOT EXISTS catalog_sync (
  id INTEGER PRIMARY KEY CHECK(id=1),
  scheduled INTEGER NOT NULL,
  page INTEGER NOT NULL DEFAULT 1,
  total INTEGER,
  changed INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  restarts INTEGER NOT NULL DEFAULT 0,
  completed INTEGER
);
CREATE TABLE IF NOT EXISTS song_posts (
  post INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE, song INTEGER NOT NULL REFERENCES songs(id)
);
CREATE TABLE IF NOT EXISTS song_reviews (
  song INTEGER NOT NULL REFERENCES songs(id), person INTEGER NOT NULL REFERENCES people(id),
  body TEXT NOT NULL, PRIMARY KEY(song,person)
);
CREATE TABLE IF NOT EXISTS song_stars (
  song INTEGER NOT NULL REFERENCES songs(id), person INTEGER NOT NULL REFERENCES people(id),
  PRIMARY KEY(song,person)
);
CREATE TABLE IF NOT EXISTS dues (
  person INTEGER NOT NULL REFERENCES people(id), month TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>=0), paid INTEGER NOT NULL CHECK(paid IN (0,1)),
  PRIMARY KEY(person,month)
);
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY, day TEXT NOT NULL, description TEXT NOT NULL,
  amount INTEGER NOT NULL, actor INTEGER NOT NULL REFERENCES people(id)
);
CREATE TABLE IF NOT EXISTS archives (
  id INTEGER PRIMARY KEY, person INTEGER NOT NULL REFERENCES people(id), channel INTEGER NOT NULL REFERENCES channels(id),
  frozen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  name TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload))
);
CREATE INDEX IF NOT EXISTS archives_owner ON archives(person,id DESC);
CREATE TABLE IF NOT EXISTS archive_chunks (
  archive INTEGER NOT NULL REFERENCES archives(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, bytes BLOB NOT NULL,
  PRIMARY KEY(archive,position)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS archive_media (
  archive INTEGER NOT NULL REFERENCES archives(id) ON DELETE CASCADE,
  media INTEGER NOT NULL REFERENCES media(id), PRIMARY KEY(archive,media)
);

CREATE TRIGGER IF NOT EXISTS refresh_on_post AFTER INSERT ON posts BEGIN
  UPDATE feeds SET revision=revision+1 WHERE id=NEW.feed;
END;
CREATE TRIGGER IF NOT EXISTS refresh_on_pin AFTER UPDATE OF pinned ON posts BEGIN
  UPDATE feeds SET revision=revision+1 WHERE id=NEW.feed;
END;
CREATE TRIGGER IF NOT EXISTS refresh_on_reply AFTER INSERT ON replies BEGIN
  UPDATE feeds SET revision=revision+1 WHERE id=(SELECT feed FROM posts WHERE id=NEW.post);
END;
CREATE TRIGGER IF NOT EXISTS refresh_on_react AFTER INSERT ON reactions BEGIN
  UPDATE feeds SET revision=revision+1 WHERE id=(SELECT feed FROM posts WHERE id=NEW.post);
END;
CREATE TRIGGER IF NOT EXISTS refresh_on_unreact AFTER DELETE ON reactions BEGIN
  UPDATE feeds SET revision=revision+1 WHERE id=(SELECT feed FROM posts WHERE id=OLD.post);
END;

CREATE TABLE IF NOT EXISTS recovery_codes (
  person INTEGER PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  digest TEXT NOT NULL,
  expires INTEGER
);

CREATE TABLE IF NOT EXISTS chat_posts (
  post INTEGER PRIMARY KEY REFERENCES posts(id), shared INTEGER NOT NULL CHECK(shared IN (0,1))
);
CREATE TABLE IF NOT EXISTS poll_posts (
  post INTEGER PRIMARY KEY REFERENCES posts(id), poll INTEGER NOT NULL UNIQUE REFERENCES polls(id)
);
CREATE INDEX IF NOT EXISTS posts_chronological ON posts(created DESC,id DESC);

CREATE TABLE IF NOT EXISTS albums (
  id TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES people(id), feed INTEGER NOT NULL REFERENCES feeds(id),
  caption TEXT NOT NULL, shared INTEGER NOT NULL, manifest TEXT NOT NULL, post INTEGER REFERENCES posts(id),
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS album_files (
  album TEXT NOT NULL REFERENCES albums(id), slot INTEGER NOT NULL, plan TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0,
  media INTEGER UNIQUE REFERENCES media(id), size INTEGER NOT NULL, preview INTEGER NOT NULL,
  PRIMARY KEY(album,slot)
);
CREATE TABLE IF NOT EXISTS album_parts (
  album TEXT NOT NULL, slot INTEGER NOT NULL, part INTEGER NOT NULL, PRIMARY KEY(album,slot,part),
  FOREIGN KEY(album,slot) REFERENCES album_files(album,slot)
);

CREATE TABLE IF NOT EXISTS album_chunks(key TEXT NOT NULL, offset INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(key,offset));

CREATE TABLE IF NOT EXISTS rehearsal_polls (
  poll INTEGER PRIMARY KEY REFERENCES polls(id), proposals TEXT NOT NULL CHECK(json_valid(proposals)),
  chosen INTEGER, decided_by INTEGER REFERENCES people(id)
);
CREATE TABLE IF NOT EXISTS rehearsal_tracks (
  poll INTEGER PRIMARY KEY REFERENCES rehearsal_polls(poll), event INTEGER REFERENCES events(id) ON DELETE SET NULL,
  song INTEGER NOT NULL REFERENCES songs(id), music_key TEXT NOT NULL, bpm INTEGER, notes TEXT NOT NULL, reference TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS dues_entries (
  person INTEGER NOT NULL REFERENCES people(id), month TEXT NOT NULL,
  entry INTEGER PRIMARY KEY REFERENCES ledger(id)
);
CREATE INDEX IF NOT EXISTS dues_link ON dues_entries(person,month);
