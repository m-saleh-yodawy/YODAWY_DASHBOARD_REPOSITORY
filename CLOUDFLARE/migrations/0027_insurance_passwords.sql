CREATE TABLE insurance_password_defaults (
  provider TEXT PRIMARY KEY CHECK (provider IN ('NICE_DEER', 'I_CARE', 'PULSE')),
  username TEXT NOT NULL,
  encrypted_password TEXT NOT NULL,
  encryption_iv TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE insurance_password_overrides (
  owner_user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('NICE_DEER', 'I_CARE', 'PULSE')),
  username TEXT NOT NULL,
  encrypted_password TEXT NOT NULL,
  encryption_iv TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (owner_user_id, provider)
);

CREATE INDEX idx_insurance_password_overrides_user ON insurance_password_overrides(owner_user_id);
