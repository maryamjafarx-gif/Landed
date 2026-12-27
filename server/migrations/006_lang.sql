-- Each user's language for the app and their emails ('en' or 'fr').
ALTER TABLE users ADD COLUMN lang text NOT NULL DEFAULT 'en';
