-- Bind each dashboard user to their CTOPIA (QCC) extension.
-- Only a SUPER_ADMIN can set users.ctopia_extension (enforced by the Worker).
-- The QCC bridge reports the extension that is signed in on its page, and
-- automatic pairing only connects a user to a device with the same extension.
ALTER TABLE users ADD COLUMN ctopia_extension TEXT;
CREATE UNIQUE INDEX idx_users_ctopia_extension ON users(ctopia_extension) WHERE ctopia_extension IS NOT NULL;

ALTER TABLE ctopia_devices ADD COLUMN extension TEXT;
CREATE INDEX idx_ctopia_devices_extension_status ON ctopia_devices(extension, status);
