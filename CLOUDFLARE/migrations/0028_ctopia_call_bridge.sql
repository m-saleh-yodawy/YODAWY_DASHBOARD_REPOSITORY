CREATE TABLE ctopia_devices (
  device_id TEXT PRIMARY KEY,
  pairing_code_hash TEXT UNIQUE,
  device_token_hash TEXT NOT NULL UNIQUE,
  owner_user_id TEXT REFERENCES users(user_id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PAIRING' CHECK (status IN ('PAIRING', 'PAIRED', 'REVOKED')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_ctopia_devices_owner_status ON ctopia_devices(owner_user_id, status);
CREATE INDEX idx_ctopia_devices_pairing_expiry ON ctopia_devices(status, expires_at);

CREATE TABLE ctopia_call_requests (
  request_id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES ctopia_devices(device_id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'SENT', 'ERROR', 'EXPIRED')),
  result_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_ctopia_call_requests_device_status ON ctopia_call_requests(device_id, status, created_at);
CREATE INDEX idx_ctopia_call_requests_owner_created ON ctopia_call_requests(owner_user_id, created_at DESC);
