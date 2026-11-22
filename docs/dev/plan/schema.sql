-- spendid : schéma de référence, PostgreSQL 18.
-- La migration 0001 en dérive (version portable PostgreSQL + SQLite : voir donnees-api.md, « PostgreSQL et SQLite »).
-- Conventions : identifiants UUIDv7 générés par le client pour tout ce qui est créé dans un groupe ;
-- horodatages en timestamptz ; montants en bigint (unités mineures, dans la devise du groupe) ;
-- pas d'ENUM Postgres (colonnes text avec CHECK) ; noms de colonnes en snake_case (l'API est en camelCase).
-- Le serveur est la source de vérité : il calcule expense_shares.amount, rev et change_log.seq.

CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 60),
  locale text NOT NULL DEFAULT 'en',
  avatar_key text,                      -- photo de profil réencodée, NULL = initiales
  deletion_requested_at timestamptz,    -- suppression différée (30 jours par défaut), annulée par une reconnexion
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));
-- Cette table est celle de better-auth (modelName « users », identifiants UUID, champs ajoutés par additionalFields).
-- Ses autres tables (account, session, verification) sont générées par sa CLI, dans la même migration.

CREATE TABLE devices (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  label text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('web','android','ios')),
  push_provider text CHECK (push_provider IN ('webpush','unifiedpush','fcm')),
  push_endpoint text,
  push_keys jsonb,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE groups (
  id uuid PRIMARY KEY,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  currency char(3) NOT NULL,                 -- devise unique du groupe, verrouillée dès la première dépense
  icon text,
  description text CHECK (char_length(description) <= 1024),
  join_token text NOT NULL UNIQUE,
  change_seq bigint NOT NULL DEFAULT 0,      -- compteur du journal, incrémenté sous verrou de ligne
  min_valid_seq bigint NOT NULL DEFAULT 0,   -- en dessous : resetRequired (purge des tombstones)
  rev integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz                     -- suppression logique : les anciens membres reçoivent 410, purge après 90 jours
);

CREATE TABLE participants (
  id uuid NOT NULL,
  group_id uuid NOT NULL REFERENCES groups ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  archived boolean NOT NULL DEFAULT false,
  rev integer NOT NULL DEFAULT 1,
  PRIMARY KEY (id, group_id)
);
CREATE UNIQUE INDEX participants_name_key ON participants (group_id, lower(name)) WHERE NOT archived;

CREATE TABLE memberships (            -- lien compte <-> participant, un seul par groupe et par compte
  group_id uuid NOT NULL,
  participant_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  archived boolean NOT NULL DEFAULT false,   -- archivage personnel du groupe
  PRIMARY KEY (group_id, user_id),
  UNIQUE (group_id, participant_id),
  FOREIGN KEY (participant_id, group_id) REFERENCES participants (id, group_id)
);
-- Pas de suppression en cascade depuis participants : un participant lié à un compte membre ne se supprime pas.

CREATE TABLE categories (
  id uuid NOT NULL,
  group_id uuid NOT NULL REFERENCES groups ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  icon text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  rev integer NOT NULL DEFAULT 1,
  PRIMARY KEY (id, group_id)
);
CREATE UNIQUE INDEX categories_name_key ON categories (group_id, lower(name));

CREATE TABLE expenses (
  id uuid NOT NULL,
  group_id uuid NOT NULL REFERENCES groups ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('expense','reimbursement')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 128),
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 1000000000000),   -- dans la devise du groupe
  spent_at date NOT NULL,
  category_id uuid,
  description text CHECK (char_length(description) <= 1024),
  split_method text NOT NULL CHECK (split_method IN ('even','shares','amounts','percentages')),
  created_by uuid,
  rev integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,               -- suppression logique, purgée avec les tombstones (90 jours)
  PRIMARY KEY (id, group_id),
  FOREIGN KEY (category_id, group_id) REFERENCES categories (id, group_id) ON DELETE SET NULL (category_id)
);
CREATE INDEX expenses_group_date ON expenses (group_id, spent_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE expense_payers (
  expense_id uuid NOT NULL,
  group_id uuid NOT NULL,
  participant_id uuid NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  PRIMARY KEY (expense_id, participant_id),
  FOREIGN KEY (expense_id, group_id) REFERENCES expenses (id, group_id) ON DELETE CASCADE,
  FOREIGN KEY (participant_id, group_id) REFERENCES participants (id, group_id)
);

CREATE TABLE expense_shares (          -- part due par participant, calculée par le serveur (plus grand reste)
  expense_id uuid NOT NULL,
  group_id uuid NOT NULL,
  participant_id uuid NOT NULL,
  weight bigint NOT NULL DEFAULT 1,    -- entrée du client : parts (1 à 1000), points de base (1 à 10000), montant saisi, ou 1 en mode even
  amount bigint NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (expense_id, participant_id),
  FOREIGN KEY (expense_id, group_id) REFERENCES expenses (id, group_id) ON DELETE CASCADE,
  FOREIGN KEY (participant_id, group_id) REFERENCES participants (id, group_id)
);
-- Invariants vérifiés par le code à la fin de chaque mutation (dans son savepoint), pas par trigger :
--   sum(expense_payers.amount) = expenses.amount  et  sum(expense_shares.amount) = expenses.amount.

CREATE TABLE media (
  id uuid PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES groups ON DELETE CASCADE,
  expense_id uuid,
  mime text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  size integer NOT NULL CHECK (size <= 5242880),
  sha256 bytea NOT NULL,
  storage_key text NOT NULL,
  thumb_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE change_log (
  group_id uuid NOT NULL REFERENCES groups ON DELETE CASCADE,
  seq bigint NOT NULL,
  entity text NOT NULL CHECK (entity IN ('group','participant','category','expense','membership','media')),
  entity_id uuid NOT NULL,
  op text NOT NULL CHECK (op IN ('upsert','delete')),
  actor_user_id uuid,
  summary jsonb NOT NULL DEFAULT '{}',  -- pour le fil d'activité : titre, montant, champs modifiés, anciennes valeurs utiles
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, seq)
);
-- Le journal ne stocke pas la donnée complète : /changes relit l'état courant des entités citées.
-- Purgé avec min_valid_seq (90 jours).

CREATE TABLE applied_mutations (
  group_id uuid NOT NULL REFERENCES groups ON DELETE CASCADE,
  mutation_id uuid NOT NULL,
  result jsonb NOT NULL,                -- réponse rejouée telle quelle (avec replayed = true) si le client réessaie
  applied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, mutation_id)
);
-- Purgée par la même tâche que les tombstones : au-delà de 90 jours, un client repart d'un snapshot.

CREATE TABLE payment_methods (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('iban','phone','paypal','link')),
  label text NOT NULL,
  value_encrypted bytea NOT NULL,       -- AES-256-GCM, nonce en préfixe, clé dérivée de SECRET_KEY
  key_version smallint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Jamais dans le journal de synchronisation, ni dans les exports, ni dans les journaux applicatifs (voir securite.md).

CREATE TABLE payment_method_reads (   -- journal d'accès, consultable par le propriétaire des moyens de paiement
  id uuid PRIMARY KEY,
  owner_user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  reader_user_id uuid REFERENCES users ON DELETE SET NULL,
  group_id uuid REFERENCES groups ON DELETE SET NULL,
  read_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE push_deliveries (
  device_id uuid NOT NULL REFERENCES devices ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES groups ON DELETE CASCADE,
  last_sent_seq bigint NOT NULL,
  PRIMARY KEY (device_id, group_id)
);

CREATE TABLE jobs (                    -- file de tâches (e-mails, push, purges, suppression de compte)
  id uuid PRIMARY KEY,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  run_at timestamptz NOT NULL DEFAULT now(),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','done','failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_due ON jobs (run_at) WHERE state = 'queued';
