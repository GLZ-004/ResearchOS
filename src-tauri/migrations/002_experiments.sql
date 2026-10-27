CREATE TABLE experiments (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    record_date TEXT NOT NULL CHECK (
        length(record_date) = 10 AND
        strftime('%Y-%m-%d',record_date,'+0 days') IS NOT NULL AND
        strftime('%Y-%m-%d',record_date,'+0 days') = record_date
    ),
    record_time TEXT NOT NULL CHECK (
        length(record_time) = 5 AND
        record_time GLOB '[0-9][0-9]:[0-9][0-9]' AND
        substr(record_time,1,2) BETWEEN '00' AND '23' AND
        substr(record_time,4,2) BETWEEN '00' AND '59'
    ),
    category TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_experiments_date ON experiments(record_date DESC, record_time, created_at, id);
