CREATE TABLE tracking_credentials (id INTEGER PRIMARY KEY CHECK(id=1), token_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE trip_latest (id INTEGER PRIMARY KEY CHECK(id=1), latitude REAL NOT NULL, longitude REAL NOT NULL, eta_minutes REAL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
