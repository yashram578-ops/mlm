-- Almighty MLM Portal: PostgreSQL schema
-- Money: whole paise (bigint). Percentages: basis points (1000 = 10%).
-- Times: timestamptz. Weeks and months follow Indian time.
-- Text shown to members: jsonb with keys en, hi, gu. English is required.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;  -- fast search inside names

-- ===== 1. Settings =====

CREATE TABLE plan_versions (
  id                          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  effective_from              date NOT NULL,
  status                      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active')),
  green_joining_paise         bigint NOT NULL CHECK (green_joining_paise > 0),
  orange_min_paise            bigint CHECK (orange_min_paise > 0),
  sponsor_income_paise        bigint NOT NULL CHECK (sponsor_income_paise >= 0),
  pair_income_paise           bigint NOT NULL CHECK (pair_income_paise >= 0),
  weekly_pair_limit_paise     bigint NOT NULL CHECK (weekly_pair_limit_paise >= 0),
  week_closes_on              smallint CHECK (week_closes_on BETWEEN 1 AND 7),  -- 1 = Monday
  red_valid_days              int CHECK (red_valid_days > 0),
  orange_upgrade_days         int CHECK (orange_upgrade_days > 0),
  orange_monthly_min_paise    bigint NOT NULL CHECK (orange_monthly_min_paise >= 0),
  nano_greens_each_side       int NOT NULL CHECK (nano_greens_each_side > 0),
  nano_card_fee_paise         bigint NOT NULL CHECK (nano_card_fee_paise >= 0),
  nano_bonus_each_side        int NOT NULL CHECK (nano_bonus_each_side > 0),
  nano_bonus_paise            bigint NOT NULL CHECK (nano_bonus_paise >= 0),
  max_accounts_per_pan        int NOT NULL CHECK (max_accounts_per_pan > 0),
  max_accounts_per_mobile     int NOT NULL CHECK (max_accounts_per_mobile > 0),
  tds_bp                      int CHECK (tds_bp BETWEEN 0 AND 10000),
  team_rating_rules           jsonb,
  performance_bonus_rules     jsonb,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  admin_charge_bp             int NOT NULL DEFAULT 0 CHECK (admin_charge_bp BETWEEN 0 AND 10000),   -- the company keeps this part of the income
  CONSTRAINT plan_versions_deductions CHECK (coalesce(tds_bp, 0) + admin_charge_bp <= 10000),
  CHECK (status = 'draft' OR num_nulls(orange_min_paise, week_closes_on, red_valid_days,
                                       orange_upgrade_days, tds_bp) = 0),
  CHECK (orange_min_paise < green_joining_paise)
);
CREATE UNIQUE INDEX plan_versions_active_from ON plan_versions (effective_from) WHERE status = 'active';

CREATE TABLE plan_levels (
  plan_version_id     bigint NOT NULL REFERENCES plan_versions ON DELETE CASCADE,
  level_no            smallint NOT NULL,
  name                text NOT NULL,
  min_pairs           int NOT NULL CHECK (min_pairs >= 0),
  commission_bp       int CHECK (commission_bp BETWEEN 0 AND 10000),
  monthly_min_paise   bigint CHECK (monthly_min_paise >= 0),
  level_bonus_paise   bigint CHECK (level_bonus_paise >= 0),
  PRIMARY KEY (plan_version_id, level_no),
  UNIQUE (plan_version_id, min_pairs)
);

CREATE TABLE company_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ===== 2. Login and access =====

CREATE TABLE logins (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind                  text NOT NULL CHECK (kind IN ('member','customer','admin')),
  login_name            text NOT NULL CHECK (login_name = lower(login_name)),  -- member ID, mobile or email
  password_hash         text NOT NULL,
  must_change_password  boolean NOT NULL DEFAULT false,
  one_time_expires_at   timestamptz,        -- a one-time password stops working after this
  failed_attempts       int NOT NULL DEFAULT 0,
  locked_until          timestamptz,
  last_login_at         timestamptz,
  announcements_seen    bigint NOT NULL DEFAULT 0,  -- the last message to all members that this person has read
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, login_name),
  UNIQUE (id, kind)
);

CREATE TABLE admins (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login_id    bigint NOT NULL UNIQUE,
  login_kind  text NOT NULL DEFAULT 'admin' CHECK (login_kind = 'admin'),
  full_name   text NOT NULL,
  email       text NOT NULL UNIQUE,
  mobile      text NOT NULL UNIQUE,
  is_super    boolean NOT NULL DEFAULT false,
  is_active   boolean NOT NULL DEFAULT true,
  created_by  bigint REFERENCES admins,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (login_id, login_kind) REFERENCES logins (id, kind)
);

CREATE TABLE sessions (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login_id         bigint NOT NULL REFERENCES logins,
  token_hash       bytea NOT NULL UNIQUE,
  switch_admin_id  bigint REFERENCES admins,  -- set when an admin used switch login
  device           text,
  ip               inet,
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_seen_at     timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL,
  ended_at         timestamptz
);
CREATE INDEX sessions_login ON sessions (login_id) WHERE ended_at IS NULL;

CREATE TABLE modules (
  code  text PRIMARY KEY,
  name  text NOT NULL
);

CREATE TABLE roles (  -- ready-made sets that are copied to an admin
  id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name  text NOT NULL UNIQUE
);

CREATE TABLE role_permissions (
  role_id      bigint NOT NULL REFERENCES roles ON DELETE CASCADE,
  module_code  text NOT NULL REFERENCES modules,
  action       text NOT NULL CHECK (action IN ('view','create','edit','delete','check','approve','export',
                                                 'switch_login','reset_password','correct_profile','confirm_payment')),
  PRIMARY KEY (role_id, module_code, action)
);

CREATE TABLE admin_permissions (
  admin_id     bigint NOT NULL REFERENCES admins,
  module_code  text NOT NULL REFERENCES modules,
  action       text NOT NULL CHECK (action IN ('view','create','edit','delete','check','approve','export',
                                                 'switch_login','reset_password','correct_profile','confirm_payment')),
  granted_by   bigint NOT NULL REFERENCES admins,
  granted_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (admin_id, module_code, action)
);

CREATE TABLE files (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  storage_key  text NOT NULL UNIQUE,
  purpose      text NOT NULL CHECK (purpose IN ('product','content','proof','kyc','document')),
  is_private   boolean NOT NULL,
  mime_type    text NOT NULL,
  size_bytes   bigint NOT NULL CHECK (size_bytes > 0),
  uploaded_by  bigint REFERENCES logins,           -- empty = made by the system
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  happened_at  timestamptz NOT NULL DEFAULT now(),
  admin_id     bigint REFERENCES admins,
  login_id     bigint REFERENCES logins,
  action       text NOT NULL,
  entity       text NOT NULL,
  entity_id    text,
  old_values   jsonb,
  new_values   jsonb,
  reason       text,
  proof_file_id bigint REFERENCES files,            -- required by the app for profile corrections
  ip           inet
);
CREATE INDEX audit_log_entity ON audit_log (entity, entity_id, happened_at DESC);
CREATE INDEX audit_log_admin ON audit_log (admin_id, happened_at DESC);

-- Slows down people who try too often. Safe to lose, so it is kept out of the safety log.
CREATE UNLOGGED TABLE request_counts (
  key        text NOT NULL,
  starts_at  timestamptz NOT NULL,
  used       int NOT NULL,
  PRIMARY KEY (key, starts_at)
);

-- ===== 3. Master lists =====

CREATE TABLE states (
  code  char(2) PRIMARY KEY CHECK (code ~ '^[0-9]{2}$'),   -- GST state code, e.g. 24 = Gujarat
  name  text NOT NULL UNIQUE
);

CREATE TABLE pincodes (  -- fills city and state, and gives the short list of areas
  pincode     text NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  area        text NOT NULL,
  city        text NOT NULL,
  state_code  char(2) NOT NULL REFERENCES states,
  PRIMARY KEY (pincode, area)
);

CREATE TABLE gst_rates (
  gst_bp     int PRIMARY KEY CHECK (gst_bp BETWEEN 0 AND 10000),  -- 1800 = 18%
  is_active  boolean NOT NULL DEFAULT true
);

CREATE TABLE delivery_rates (  -- the row with the highest matching order value is used
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  state_code        char(2) REFERENCES states,              -- empty = all India
  order_from_paise  bigint NOT NULL CHECK (order_from_paise >= 0),
  charge_paise      bigint NOT NULL CHECK (charge_paise >= 0),
  UNIQUE NULLS NOT DISTINCT (state_code, order_from_paise)
);

CREATE TABLE couriers (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL UNIQUE,
  tracking_url  text,
  is_active     boolean NOT NULL DEFAULT true
);

CREATE TABLE company_bank_accounts (  -- the company's own accounts. They are turned off, never deleted
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bank_name        text NOT NULL,
  holder           text NOT NULL,
  account_no       text NOT NULL CHECK (account_no ~ '^[0-9]{6,18}$'),
  ifsc             text NOT NULL CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  account_type     text NOT NULL CHECK (account_type IN ('current','savings','other')),
  phone            text,
  opening_paise    bigint NOT NULL DEFAULT 0,
  note             text,
  show_to_buyers   boolean NOT NULL DEFAULT false,  -- buyers who pay by bank transfer see this account
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ifsc, account_no)
);

CREATE TABLE number_series (  -- next invoice number for each financial year, without gaps
  kind            text NOT NULL CHECK (kind IN ('invoice')),
  financial_year  text NOT NULL CHECK (financial_year ~ '^[0-9]{4}-[0-9]{2}$'),
  last_no         bigint NOT NULL DEFAULT 0 CHECK (last_no >= 0),
  PRIMARY KEY (kind, financial_year)
);

CREATE TABLE message_templates (
  id            bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  code          text NOT NULL,
  channel       text NOT NULL CHECK (channel IN ('app','sms','email')),
  subject       jsonb,
  body          jsonb NOT NULL CHECK (body ? 'en'),
  sms_approval_id  text,                                    -- approved SMS template number
  is_active     boolean NOT NULL DEFAULT false,
  PRIMARY KEY (code, channel),
  CHECK (NOT (is_active AND channel = 'sms') OR sms_approval_id IS NOT NULL)
);

-- ===== 4. Customers, members and the tree =====

CREATE TABLE customers (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login_id    bigint NOT NULL UNIQUE,
  login_kind  text NOT NULL DEFAULT 'customer' CHECK (login_kind = 'customer'),
  full_name   text NOT NULL,
  mobile      text NOT NULL UNIQUE CHECK (mobile ~ '^[6-9][0-9]{9}$'),
  email       text,
  is_blocked  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (login_id, login_kind) REFERENCES logins (id, kind)
);
CREATE INDEX customers_name_search ON customers USING gin (full_name gin_trgm_ops);

-- A place in the tree. It stays when a Red member expires, so it can be used again.
CREATE TABLE tree_places (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_id   bigint REFERENCES tree_places,
  side        char(1) CHECK (side IN ('L','R')),
  depth       int NOT NULL,                        -- steps below the top; filled automatically
  open_depth  int,                                 -- depth of the nearest empty place here or below; empty = none
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (parent_id, side),                        -- one place on each side
  CHECK ((parent_id IS NULL) = (side IS NULL)),
  CHECK (parent_id < id)                           -- team counting depends on this order
);
CREATE UNIQUE INDEX tree_places_one_top ON tree_places ((true)) WHERE parent_id IS NULL;

CREATE TABLE members (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  member_code          text NOT NULL UNIQUE CHECK (member_code ~ '^ALM[0-9]{7}$'),
  login_id             bigint NOT NULL UNIQUE,
  login_kind           text NOT NULL DEFAULT 'member' CHECK (login_kind = 'member'),
  customer_id          bigint REFERENCES customers,
  sponsor_id           bigint REFERENCES members,
  place_id             bigint UNIQUE REFERENCES tree_places,
  full_name            text NOT NULL,
  date_of_birth        date NOT NULL,
  mobile               text NOT NULL CHECK (mobile ~ '^[6-9][0-9]{9}$'),
  email                text,
  pan_hash             bytea NOT NULL,     -- keyed hash, used only to count accounts
  pan_encrypted        bytea NOT NULL,
  pan_last4            char(4) NOT NULL,
  language             text NOT NULL DEFAULT 'en' CHECK (language IN ('en','hi','gu')),
  type                 text NOT NULL DEFAULT 'red' CHECK (type IN ('red','orange','green')),
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','blocked')),
  blocked_reason       text CHECK (blocked_reason IN ('red_expired','by_admin')),
  joined_at            timestamptz NOT NULL DEFAULT now(),
  red_expires_on       date NOT NULL,
  orange_at            timestamptz,
  green_at             timestamptz,
  upgrade_deadline     date,               -- Orange must be Green by this day to keep earlier pairs
  mrp_total_paise      bigint NOT NULL DEFAULT 0 CHECK (mrp_total_paise >= 0),
  level_no             smallint NOT NULL DEFAULT 1,
  total_pairs          bigint NOT NULL DEFAULT 0 CHECK (total_pairs >= 0),
  tail_completed_at    timestamptz,
  nano_achieved_at     timestamptz,
  nano_fee_taken_at    timestamptz,
  nano_card_sent_at    timestamptz,
  nano_bonus_at        timestamptz,        -- paid once per account
  request_id           uuid UNIQUE,        -- a double tap on "Add" makes only one member
  agreed_at            timestamptz,        -- when "I have read the member rules and I agree" was ticked
  agreed_by            text CHECK (agreed_by IN ('self','sponsor')),   -- who ticked it. Empty only for the first member
  CONSTRAINT members_agreed_check CHECK ((agreed_at IS NULL) = (agreed_by IS NULL)),
  FOREIGN KEY (login_id, login_kind) REFERENCES logins (id, kind),
  CHECK (sponsor_id <> id),
  CHECK ((type = 'green') = (green_at IS NOT NULL)),
  CHECK (type <> 'red' OR orange_at IS NULL),
  CHECK (type <> 'orange' OR (orange_at IS NOT NULL AND upgrade_deadline IS NOT NULL)),
  CHECK ((status = 'blocked') = (blocked_reason IS NOT NULL)),
  CHECK (blocked_reason IS DISTINCT FROM 'red_expired' OR (type = 'red' AND place_id IS NULL)),
  CHECK (place_id IS NOT NULL OR blocked_reason = 'red_expired')
);
CREATE INDEX members_sponsor ON members (sponsor_id);
CREATE INDEX members_customer ON members (customer_id);
CREATE INDEX members_pan ON members (pan_hash);
CREATE INDEX members_mobile ON members (mobile);
CREATE INDEX members_name_search ON members USING gin (full_name gin_trgm_ops);
CREATE INDEX members_joined ON members (joined_at, id);   -- reports
CREATE INDEX members_list ON members (type, status, id);
CREATE INDEX members_nano_card ON members (id) WHERE nano_fee_taken_at IS NOT NULL AND nano_card_sent_at IS NULL;   -- cards to send
CREATE INDEX members_red_expiry ON members (red_expires_on) WHERE type = 'red' AND status <> 'blocked';

CREATE TABLE addresses (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id  bigint REFERENCES customers,
  member_id    bigint REFERENCES members,
  house        text NOT NULL,
  area         text NOT NULL,
  city         text NOT NULL,
  state_code   char(2) NOT NULL REFERENCES states,
  pincode      text NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  is_default   boolean NOT NULL DEFAULT false,
  CHECK (num_nonnulls(customer_id, member_id) = 1)
);
CREATE INDEX addresses_customer ON addresses (customer_id);
CREATE INDEX addresses_member ON addresses (member_id);
CREATE UNIQUE INDEX addresses_one_default_customer ON addresses (customer_id) WHERE is_default;
CREATE UNIQUE INDEX addresses_one_default_member ON addresses (member_id) WHERE is_default;

CREATE TABLE kyc_requests (
  id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  member_id               bigint NOT NULL REFERENCES members,
  status                  text NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending','approved','rejected','replaced')),
  aadhaar_encrypted       bytea NOT NULL,
  aadhaar_last4           char(4) NOT NULL,
  bank_holder             text NOT NULL,
  bank_name               text NOT NULL,
  bank_account_encrypted  bytea NOT NULL,
  bank_account_last4      char(4) NOT NULL,
  bank_account_hash       bytea NOT NULL,          -- finds other members who use the same bank account
  ifsc                    text NOT NULL CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  pan_file_id             bigint NOT NULL REFERENCES files,
  aadhaar_front_file_id   bigint NOT NULL REFERENCES files,
  aadhaar_back_file_id    bigint NOT NULL REFERENCES files,
  passbook_file_id        bigint NOT NULL REFERENCES files,
  nominee_name            text NOT NULL,
  nominee_relation        text NOT NULL,
  reject_reason           text,
  reject_parts            text[] NOT NULL DEFAULT '{}' CHECK (reject_parts <@ ARRAY['pan','aadhaar','bank','nominee']),  -- what must be corrected
  reviewed_by             bigint REFERENCES admins,
  reviewed_at             timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'rejected' OR reject_reason IS NOT NULL),
  CHECK (status = 'pending' OR reviewed_by IS NOT NULL)
);
CREATE UNIQUE INDEX kyc_one_pending ON kyc_requests (member_id) WHERE status = 'pending';
CREATE UNIQUE INDEX kyc_one_approved ON kyc_requests (member_id) WHERE status = 'approved';
CREATE INDEX kyc_member ON kyc_requests (member_id);
CREATE INDEX kyc_queue ON kyc_requests (status, id);
CREATE INDEX kyc_bank_account ON kyc_requests (bank_account_hash);

-- ===== 5. Products and stock =====

CREATE TABLE categories (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_id   bigint REFERENCES categories,
  slug        text NOT NULL UNIQUE,
  name        jsonb NOT NULL CHECK (name ? 'en'),
  image_file_id bigint REFERENCES files,
  is_active   boolean NOT NULL DEFAULT true,
  sort_order  int NOT NULL DEFAULT 0
);

CREATE TABLE brands (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL UNIQUE,
  logo_file_id  bigint REFERENCES files,
  is_active     boolean NOT NULL DEFAULT true
);

-- One product in several flavours or sizes. Each of them is an own row in "products", with its own code, prices,
-- stock and photos. So carts, orders, stock, GST and reports work the same for every product.
CREATE TABLE product_groups (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name     jsonb NOT NULL CHECK (name ? 'en'),          -- the common name: Protein Powder
  options  jsonb NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 1 AND 3)   -- what differs: Flavour, Size
);

CREATE TABLE products (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code            text NOT NULL UNIQUE,
  slug            text NOT NULL UNIQUE,
  category_id     bigint NOT NULL REFERENCES categories,
  brand_id        bigint REFERENCES brands,
  name            jsonb NOT NULL CHECK (name ? 'en'),
  description     jsonb,
  mrp_paise       bigint CHECK (mrp_paise > 0),
  dp_paise        bigint CHECK (dp_paise > 0),
  gst_bp          int REFERENCES gst_rates,
  hsn_code        text CHECK (hsn_code ~ '^[0-9]{4,8}$'),   -- printed on the GST invoice
  stock           int NOT NULL DEFAULT 0 CHECK (stock >= 0),
  reserved        int NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  low_stock_at    int NOT NULL DEFAULT 0 CHECK (low_stock_at >= 0),
  tags            text[] NOT NULL DEFAULT '{}',
  attributes      jsonb NOT NULL DEFAULT '{}',
  group_id        bigint REFERENCES product_groups,
  choices         jsonb,                           -- the value for each option: Mango, 1 kg
  choice_key      text,                            -- the same in small letters, so nothing is there twice
  search_text     text NOT NULL DEFAULT '',        -- names in every language, code and tags, in small letters
  is_published    boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (reserved <= stock),                       -- cannot sell more than we have
  UNIQUE (group_id, choice_key),
  CHECK (num_nonnulls(group_id, choices, choice_key) IN (0, 3)),
  CHECK (dp_paise <= mrp_paise),
  CHECK (NOT is_published OR num_nulls(mrp_paise, dp_paise, gst_bp, hsn_code) = 0)
);
CREATE INDEX products_category ON products (category_id) WHERE is_published;
CREATE INDEX products_brand ON products (brand_id);
CREATE INDEX products_search ON products USING gin (search_text gin_trgm_ops);
CREATE INDEX products_price ON products (mrp_paise, id) WHERE is_published;
CREATE INDEX products_new ON products (id) WHERE is_published;

CREATE TABLE product_images (
  product_id  bigint NOT NULL REFERENCES products,
  file_id     bigint NOT NULL REFERENCES files,
  sort_order  int NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, file_id)
);

CREATE TABLE cart_items (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id  bigint REFERENCES customers,
  member_id    bigint REFERENCES members,
  product_id   bigint NOT NULL REFERENCES products,
  quantity     int NOT NULL CHECK (quantity > 0),
  CHECK (num_nonnulls(customer_id, member_id) = 1),
  UNIQUE (customer_id, product_id),
  UNIQUE (member_id, product_id)
);

CREATE TABLE wishlist_items (
  customer_id  bigint NOT NULL REFERENCES customers,
  product_id   bigint NOT NULL REFERENCES products,
  PRIMARY KEY (customer_id, product_id)
);

-- ===== 6. Orders and payments =====

CREATE TABLE orders (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_no         text NOT NULL UNIQUE,
  kind             text NOT NULL CHECK (kind IN ('retail','member')),
  customer_id      bigint REFERENCES customers,
  member_id        bigint REFERENCES members,
  placed_by        bigint REFERENCES members,      -- the sponsor, when they buy for a new Red person
  request_id       uuid UNIQUE,                    -- a double tap makes only one order
  purpose          text NOT NULL CHECK (purpose IN ('retail','joining','repurchase')),
  price_type       text NOT NULL CHECK (price_type IN ('MRP','DP')),
  status           text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','confirmed','processing','shipped','out_for_delivery','delivered','cancelled')),
  items_paise      bigint NOT NULL CHECK (items_paise > 0),
  delivery_paise   bigint NOT NULL DEFAULT 0 CHECK (delivery_paise >= 0),
  total_paise      bigint GENERATED ALWAYS AS (items_paise + delivery_paise) STORED,
  dp_value_paise   bigint NOT NULL CHECK (dp_value_paise >= 0),  -- used for repurchase income
  ship_to          jsonb NOT NULL,
  courier_id       bigint REFERENCES couriers,
  tracking_no      text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  paid_at          timestamptz,
  pay_until        timestamptz,                    -- only when the buyer pays by bank transfer: the last moment to pay
  UNIQUE (id, kind),
  CHECK ((kind = 'retail') = (purpose = 'retail')),
  CHECK (kind <> 'retail' OR (customer_id IS NOT NULL AND member_id IS NULL AND price_type = 'MRP')),
  CHECK (kind <> 'member' OR (member_id IS NOT NULL AND customer_id IS NULL)),
  CHECK (placed_by IS NULL OR kind = 'member'),
  CHECK (purpose <> 'joining' OR price_type = 'MRP'),
  CHECK (status IN ('pending','cancelled') OR paid_at IS NOT NULL),
  CHECK (NOT (kind = 'member' AND status = 'cancelled' AND paid_at IS NOT NULL)),
  CHECK (status NOT IN ('shipped','out_for_delivery','delivered') OR num_nulls(courier_id, tracking_no) = 0)
);
CREATE INDEX orders_staff_list ON orders (kind, status, id DESC);
CREATE INDEX orders_customer ON orders (customer_id, id DESC) WHERE customer_id IS NOT NULL;
CREATE INDEX orders_member ON orders (member_id, id DESC) WHERE member_id IS NOT NULL;
CREATE INDEX orders_newest ON orders (kind, id DESC);
CREATE INDEX orders_created ON orders (created_at);
CREATE INDEX orders_unpaid_list ON orders (kind, id DESC) WHERE paid_at IS NULL;
CREATE INDEX orders_joining ON orders (id DESC) WHERE purpose = 'joining';
CREATE INDEX orders_unpaid ON orders (created_at) WHERE status = 'pending';
CREATE INDEX orders_paid_date ON orders (paid_at) INCLUDE (kind, purpose, member_id, items_paise, total_paise) WHERE paid_at IS NOT NULL;

CREATE TABLE order_items (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id       bigint NOT NULL REFERENCES orders,
  product_id     bigint NOT NULL REFERENCES products,
  product_name   jsonb NOT NULL CHECK (product_name ? 'en'),  -- copied, so old orders never change
  quantity       int NOT NULL CHECK (quantity > 0),
  mrp_paise      bigint NOT NULL,
  dp_paise       bigint NOT NULL,
  price_paise    bigint NOT NULL CHECK (price_paise > 0),
  gst_bp         int NOT NULL,
  hsn_code       text NOT NULL,
  UNIQUE (order_id, product_id),
  UNIQUE (id, order_id)
);
CREATE INDEX order_items_product ON order_items (product_id);

CREATE TABLE order_status_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id    bigint NOT NULL REFERENCES orders,
  status      text NOT NULL,
  changed_by  bigint REFERENCES admins,
  note        text,
  changed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_status_history_order ON order_status_history (order_id);

CREATE TABLE payments (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id             bigint NOT NULL REFERENCES orders,
  provider_order_id    text NOT NULL,              -- order_... at Razorpay, qr_... for a UPI QR, or bank_... for a bank transfer
  qr_image_url         text,
  provider_payment_id  text UNIQUE,
  method               text,
  amount_paise         bigint NOT NULL CHECK (amount_paise > 0),
  status               text NOT NULL DEFAULT 'started' CHECK (status IN ('started','confirmed','failed','refund_due','refunded')),
  confirmed_at         timestamptz,
  checked_at           timestamptz,                -- when we last asked Razorpay about it
  refund_reference     text,
  refunded_by          bigint REFERENCES admins,
  refunded_at          timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  confirmed_by         bigint REFERENCES admins,   -- a bank transfer is confirmed by a person, and never a Razorpay payment
  CONSTRAINT payments_confirmed_by CHECK ((confirmed_by IS NOT NULL) = (starts_with(provider_order_id, 'bank_') AND confirmed_at IS NOT NULL)),
  CHECK (status NOT IN ('confirmed','refund_due','refunded') OR (provider_payment_id IS NOT NULL AND confirmed_at IS NOT NULL)),
  CHECK ((status = 'refunded') = (num_nulls(refund_reference, refunded_by, refunded_at) = 0))
);
CREATE INDEX payments_waiting ON payments ((coalesce(checked_at, created_at))) WHERE status = 'started';
CREATE INDEX payments_refund_due ON payments (id) WHERE status = 'refund_due';
CREATE UNIQUE INDEX payments_one_confirmed ON payments (order_id) WHERE status = 'confirmed';
CREATE INDEX payments_order ON payments (order_id);
CREATE INDEX payments_received ON payments (confirmed_at, id) INCLUDE (amount_paise) WHERE confirmed_at IS NOT NULL;   -- reports
CREATE INDEX payments_refunded ON payments (refunded_at, id) INCLUDE (amount_paise) WHERE refunded_at IS NOT NULL;
CREATE INDEX payments_provider_order ON payments (provider_order_id);

CREATE TABLE payment_messages (  -- every message from Razorpay, saved once
  event_id      text PRIMARY KEY,
  payload       jsonb NOT NULL,                    -- only what we need, no card or phone details
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz
);

CREATE TABLE invoices (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id    bigint NOT NULL UNIQUE REFERENCES orders,
  invoice_no  text NOT NULL UNIQUE,
  state_code     char(2) NOT NULL REFERENCES states,        -- where the goods are delivered
  taxable_paise  bigint NOT NULL CHECK (taxable_paise >= 0),
  cgst_paise     bigint NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
  sgst_paise     bigint NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
  igst_paise     bigint NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
  seller      jsonb NOT NULL,                      -- company name, address and GSTIN on that day
  issued_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (cgst_paise = sgst_paise),
  CHECK (igst_paise = 0 OR cgst_paise = 0)         -- same state or other state, never both
);
CREATE INDEX invoices_date ON invoices (issued_at, id);

CREATE TABLE returns (  -- retail orders only
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id      bigint NOT NULL,
  order_kind    text NOT NULL DEFAULT 'retail' CHECK (order_kind = 'retail'),
  reason        text NOT NULL,
  status        text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','approved','rejected','refunded')),
  refund_paise  bigint CHECK (refund_paise > 0),
  request_id    uuid UNIQUE,                       -- a double tap records only one return
  recorded_by   bigint NOT NULL REFERENCES admins,
  decided_by    bigint REFERENCES admins,
  decided_at    timestamptz,
  reject_reason     text,
  refund_reference  text,
  refunded_by       bigint REFERENCES admins,
  refunded_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'recorded' OR num_nulls(decided_by, decided_at) = 0),
  CHECK (status <> 'rejected' OR reject_reason IS NOT NULL),
  CHECK (status NOT IN ('approved','refunded') OR refund_paise IS NOT NULL),
  CHECK ((status = 'refunded') = (num_nulls(refund_reference, refunded_by, refunded_at) = 0)),
  UNIQUE (id, order_id),
  FOREIGN KEY (order_id, order_kind) REFERENCES orders (id, kind)
);
CREATE INDEX returns_order ON returns (order_id);
CREATE INDEX returns_status ON returns (status, id DESC);
CREATE INDEX returns_refunded ON returns (refunded_at, id) WHERE refunded_at IS NOT NULL;   -- reports

CREATE TABLE return_items (
  return_id      bigint NOT NULL,
  order_id       bigint NOT NULL,
  order_item_id  bigint NOT NULL,
  quantity       int NOT NULL CHECK (quantity > 0),
  back_to_stock  boolean NOT NULL DEFAULT false,
  PRIMARY KEY (return_id, order_item_id),
  FOREIGN KEY (return_id, order_id) REFERENCES returns (id, order_id),
  FOREIGN KEY (order_item_id, order_id) REFERENCES order_items (id, order_id)  -- only items of that order
);

CREATE TABLE stock_changes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id  bigint NOT NULL REFERENCES products,
  quantity    int NOT NULL CHECK (quantity <> 0),
  stock_after int NOT NULL CHECK (stock_after >= 0),
  reason      text NOT NULL CHECK (reason IN ('purchase','sale','return','correction')),
  note        text,
  request_id  uuid UNIQUE,                         -- a double tap changes the stock only once
  order_id    bigint REFERENCES orders,
  admin_id    bigint REFERENCES admins,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_changes_product ON stock_changes (product_id, created_at);
CREATE INDEX stock_changes_order ON stock_changes (order_id) WHERE order_id IS NOT NULL;

-- ===== 7. Team activity and counts =====

CREATE TABLE periods (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind       text NOT NULL CHECK (kind IN ('week','month')),
  starts_on  date NOT NULL,
  ends_on    date NOT NULL,
  closed_at  timestamptz,
  UNIQUE (kind, starts_on),
  UNIQUE (id, kind),
  CHECK (ends_on >= starts_on),
  CHECK (kind <> 'week' OR ends_on = starts_on + 6)
);

-- One small record for each new Green and each repeat purchase.
CREATE TABLE team_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_key    text NOT NULL UNIQUE,               -- the same event cannot be saved twice
  kind         text NOT NULL CHECK (kind IN ('green','repurchase')),
  place_id     bigint NOT NULL REFERENCES tree_places,
  member_id    bigint NOT NULL REFERENCES members,
  order_id     bigint REFERENCES orders,
  dp_paise     bigint NOT NULL DEFAULT 0 CHECK (dp_paise >= 0),
  period_id    bigint NOT NULL,
  period_kind  text NOT NULL,
  happened_at  timestamptz NOT NULL DEFAULT now(),
  counted_at   timestamptz,
  FOREIGN KEY (period_id, period_kind) REFERENCES periods (id, kind),
  CHECK ((kind = 'green' AND period_kind = 'week' AND dp_paise = 0)
      OR (kind = 'repurchase' AND period_kind = 'month' AND dp_paise > 0))
);
CREATE INDEX team_events_period ON team_events (period_id, place_id) INCLUDE (dp_paise);
CREATE INDEX team_events_waiting ON team_events (id) WHERE counted_at IS NULL;
CREATE INDEX team_events_member ON team_events (member_id);
CREATE INDEX team_events_order ON team_events (order_id) WHERE order_id IS NOT NULL;
CREATE UNIQUE INDEX team_events_green_once ON team_events (member_id) WHERE kind = 'green';

CREATE TABLE team_counts (  -- for screens; payouts always count again
  place_id           bigint PRIMARY KEY REFERENCES tree_places,
  left_members       int NOT NULL DEFAULT 0,
  right_members      int NOT NULL DEFAULT 0,
  left_greens        int NOT NULL DEFAULT 0,
  right_greens       int NOT NULL DEFAULT 0,
  left_month_paise   bigint NOT NULL DEFAULT 0,
  right_month_paise  bigint NOT NULL DEFAULT 0,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- ===== 8. Payout runs and income =====

-- Every place has a number in team order, so a whole team is one range: pos to last_pos.
-- The worker rebuilds it. Used only for team lists; permission always uses is_in_team().
CREATE TABLE team_order (
  place_id  bigint PRIMARY KEY REFERENCES tree_places,
  pos       int NOT NULL,
  last_pos  int NOT NULL,
  CHECK (last_pos >= pos)
);
CREATE INDEX team_order_pos ON team_order (pos);

CREATE TABLE payout_runs (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  period_id        bigint NOT NULL REFERENCES periods,
  plan_version_id  bigint NOT NULL REFERENCES plan_versions,
  status           text NOT NULL DEFAULT 'preparing'
                   CHECK (status IN ('preparing','prepared','checked','approved','completed','rejected')),
  checked_by       bigint REFERENCES admins,
  checked_at       timestamptz,
  approved_by      bigint REFERENCES admins,
  approved_at      timestamptz,
  reject_reason    text,
  rejected_by      bigint REFERENCES admins,
  rejected_at      timestamptz,
  summary          jsonb,                          -- totals, saved once when the run is prepared
  is_empty         boolean NOT NULL DEFAULT false, -- nobody gets money, so nobody has to approve it
  created_at       timestamptz NOT NULL DEFAULT now(),
  applied_at       timestamptz,                    -- after approval: levels and carry forward saved for each member
  CHECK (approved_by <> checked_by),               -- two different admins
  CHECK (applied_at IS NULL OR status IN ('approved','completed')),
  CHECK (NOT is_empty OR status IN ('preparing','completed')),
  CHECK (status NOT IN ('checked','approved','completed') OR checked_by IS NOT NULL OR is_empty),
  CHECK (status NOT IN ('approved','completed') OR approved_by IS NOT NULL OR is_empty),
  CHECK (status <> 'rejected' OR reject_reason IS NOT NULL)
);
CREATE UNIQUE INDEX payout_runs_one_per_period ON payout_runs (period_id) WHERE status <> 'rejected';

-- What waits for a partner. It changes only after a run is approved, so a rejected run leaves no trace.
CREATE TABLE member_carry (
  member_id     bigint PRIMARY KEY REFERENCES members,
  left_greens   bigint NOT NULL DEFAULT 0 CHECK (left_greens >= 0),
  right_greens  bigint NOT NULL DEFAULT 0 CHECK (right_greens >= 0),
  left_paise    bigint NOT NULL DEFAULT 0 CHECK (left_paise >= 0),
  right_paise   bigint NOT NULL DEFAULT 0 CHECK (right_paise >= 0),
  CHECK (least(left_paise, right_paise) = 0)
);

-- Only members whose team had something new. The last columns are the member's position after this week.
CREATE TABLE weekly_results (
  run_id           bigint NOT NULL REFERENCES payout_runs,
  member_id        bigint NOT NULL REFERENCES members,
  left_brought     bigint NOT NULL CHECK (left_brought >= 0),
  right_brought    bigint NOT NULL CHECK (right_brought >= 0),
  left_new         bigint NOT NULL CHECK (left_new >= 0),
  right_new        bigint NOT NULL CHECK (right_new >= 0),
  flushed_pairs    bigint NOT NULL DEFAULT 0 CHECK (flushed_pairs >= 0),   -- still Orange after the time limit: used up, not paid, not for the level
  pairs            bigint NOT NULL CHECK (pairs >= 0),
  left_carry       bigint NOT NULL CHECK (left_carry >= 0),
  right_carry      bigint NOT NULL CHECK (right_carry >= 0),
  earned_paise     bigint NOT NULL CHECK (earned_paise >= 0),
  limit_paise      bigint NOT NULL CHECK (limit_paise >= 0),
  paid_paise       bigint NOT NULL,
  lost_paise       bigint GENERATED ALWAYS AS (earned_paise - paid_paise) STORED,
  total_pairs      bigint NOT NULL,                -- all pairs until now, also those above the limit
  level_no         smallint NOT NULL,
  tail_completed   boolean NOT NULL,
  nano_achieved    boolean NOT NULL,
  PRIMARY KEY (run_id, member_id),
  CHECK (total_pairs >= pairs),
  CHECK (pairs = 0 OR tail_completed),
  CHECK (left_brought + left_new - flushed_pairs = pairs + left_carry),
  CHECK (right_brought + right_new - flushed_pairs = pairs + right_carry),
  CHECK (paid_paise = least(earned_paise, limit_paise))
);
CREATE INDEX weekly_results_member ON weekly_results (member_id, run_id DESC);

CREATE TABLE monthly_results (
  run_id               bigint NOT NULL REFERENCES payout_runs,
  member_id            bigint NOT NULL REFERENCES members,
  left_brought_paise   bigint NOT NULL CHECK (left_brought_paise >= 0),
  right_brought_paise  bigint NOT NULL CHECK (right_brought_paise >= 0),
  left_new_paise       bigint NOT NULL CHECK (left_new_paise >= 0),
  right_new_paise      bigint NOT NULL CHECK (right_new_paise >= 0),
  matched_paise        bigint NOT NULL CHECK (matched_paise >= 0),
  left_carry_paise     bigint NOT NULL CHECK (left_carry_paise >= 0),
  right_carry_paise    bigint NOT NULL CHECK (right_carry_paise >= 0),
  level_no             smallint NOT NULL,
  commission_bp        int NOT NULL CHECK (commission_bp BETWEEN 0 AND 10000),
  own_purchase_paise   bigint NOT NULL CHECK (own_purchase_paise >= 0),
  minimum_paise        bigint NOT NULL CHECK (minimum_paise >= 0),
  commission_paise     bigint NOT NULL,
  missed_paise         bigint NOT NULL,            -- shown to the member who missed the purchase
  PRIMARY KEY (run_id, member_id),
  CHECK (left_brought_paise + left_new_paise = matched_paise + left_carry_paise),
  CHECK (right_brought_paise + right_new_paise = matched_paise + right_carry_paise),
  CHECK (least(left_carry_paise, right_carry_paise) = 0),
  CHECK (commission_paise + missed_paise = matched_paise * commission_bp / 10000),
  CHECK (CASE WHEN own_purchase_paise >= minimum_paise THEN missed_paise = 0 ELSE commission_paise = 0 END)
);
CREATE INDEX monthly_results_member ON monthly_results (member_id, run_id DESC);

CREATE TABLE incomes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id        bigint NOT NULL REFERENCES payout_runs,
  member_id     bigint NOT NULL REFERENCES members,
  kind          text NOT NULL CHECK (kind IN ('sponsor','pair','repurchase','nano_bonus','level_bonus','performance_bonus')),
  income_key    text NOT NULL,      -- e.g. sponsor:<new member id>, pair:<member id>:<period id>
  amount_paise  bigint NOT NULL CHECK (amount_paise > 0),
  reason        jsonb NOT NULL,
  is_void       boolean NOT NULL DEFAULT false,    -- true when its run was rejected
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX incomes_never_twice ON incomes (income_key) WHERE NOT is_void;
CREATE INDEX incomes_member ON incomes (member_id, id DESC);
CREATE INDEX incomes_run ON incomes (run_id, id);

-- One file for the bank. A payout can be in only one file at a time, so nobody is paid twice.
CREATE TABLE bank_files (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id       bigint NOT NULL REFERENCES payout_runs,
  file_no      int NOT NULL,
  payouts      int NOT NULL CHECK (payouts > 0),
  total_paise  bigint NOT NULL CHECK (total_paise > 0),
  made_by      bigint NOT NULL REFERENCES admins,
  made_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, file_no)
);

CREATE TABLE payouts (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id              bigint NOT NULL REFERENCES payout_runs,
  member_id           bigint NOT NULL REFERENCES members,
  earned_paise        bigint NOT NULL CHECK (earned_paise >= 0),
  held_before_paise   bigint NOT NULL DEFAULT 0 CHECK (held_before_paise >= 0),
  nano_fee_paise      bigint NOT NULL DEFAULT 0 CHECK (nano_fee_paise >= 0),
  tds_paise           bigint NOT NULL DEFAULT 0 CHECK (tds_paise >= 0),
  net_paise           bigint GENERATED ALWAYS AS (earned_paise + held_before_paise - nano_fee_paise - tds_paise - admin_charge_paise) STORED,
  status              text NOT NULL CHECK (status IN ('held','ready','sent','paid','failed','moved')),
  hold_reason         text CHECK (hold_reason IN ('kyc','blocked')),
  kyc_id              bigint REFERENCES kyc_requests,   -- bank details used
  bank_file_id        bigint REFERENCES bank_files,
  bank_reference      text,
  fail_reason         text,
  paid_at             timestamptz,
  lost_paise          bigint NOT NULL DEFAULT 0,   -- above the weekly limit, so it is not paid
  same_pan            int NOT NULL DEFAULT 1,      -- accounts with this PAN in the same run
  admin_charge_paise  bigint NOT NULL DEFAULT 0 CHECK (admin_charge_paise >= 0),
  UNIQUE (run_id, member_id),
  CONSTRAINT payouts_check CHECK (nano_fee_paise + tds_paise + admin_charge_paise <= earned_paise + held_before_paise),
  CHECK (status <> 'held' OR hold_reason IS NOT NULL),
  CHECK (status NOT IN ('ready','sent','paid') OR kyc_id IS NOT NULL),  -- no payment without KYC
  CHECK (status NOT IN ('sent','paid') OR bank_file_id IS NOT NULL),
  CHECK (status <> 'failed' OR fail_reason IS NOT NULL),
  CHECK (status <> 'paid' OR (paid_at IS NOT NULL AND bank_reference IS NOT NULL))
);
CREATE INDEX payouts_member ON payouts (member_id, id DESC);
CREATE INDEX payouts_held ON payouts (member_id) WHERE status = 'held';
CREATE INDEX payouts_run ON payouts (run_id, id);
CREATE INDEX payouts_run_status ON payouts (run_id, status, id) INCLUDE (net_paise);
-- Short lists that an admin looks at before approving.
CREATE INDEX payouts_blocked ON payouts (run_id, id) WHERE hold_reason = 'blocked';
CREATE INDEX payouts_over_limit ON payouts (run_id, id) WHERE lost_paise > 0;
CREATE INDEX payouts_same_pan ON payouts (run_id, id) WHERE same_pan > 1;
CREATE INDEX payouts_paid ON payouts (paid_at, id) INCLUDE (net_paise) WHERE paid_at IS NOT NULL;   -- reports
CREATE INDEX payouts_bank_file ON payouts (bank_file_id) WHERE bank_file_id IS NOT NULL;

-- ===== 9. Ledger =====

CREATE TABLE ledger_accounts (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code       text UNIQUE,                          -- company accounts, e.g. bank, tds_payable
  member_id  bigint UNIQUE REFERENCES members,
  CHECK (num_nonnulls(code, member_id) = 1)
);

CREATE TABLE ledger_journals (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  journal_key  text NOT NULL UNIQUE,               -- the same movement cannot be saved twice
  description  text NOT NULL,
  run_id       bigint REFERENCES payout_runs,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_journals_run ON ledger_journals (run_id);

CREATE TABLE ledger_entries (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  journal_id    bigint NOT NULL REFERENCES ledger_journals,
  account_id    bigint NOT NULL REFERENCES ledger_accounts,
  amount_paise  bigint NOT NULL CHECK (amount_paise <> 0)  -- plus = into the account
);
CREATE INDEX ledger_entries_journal ON ledger_entries (journal_id);
CREATE INDEX ledger_entries_account ON ledger_entries (account_id, id);

-- ===== 10. Website content, support, messages =====

CREATE TABLE pages (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug          text NOT NULL UNIQUE,
  title         jsonb NOT NULL CHECK (title ? 'en'),
  body          jsonb NOT NULL,
  is_published  boolean NOT NULL DEFAULT false,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE banners (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('banner','icon_box')),
  title       jsonb,
  file_id     bigint NOT NULL REFERENCES files,
  link        text,
  sort_order  int NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  subtitle    jsonb                        -- the second line, under the title
);

CREATE TABLE news (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title         jsonb NOT NULL CHECK (title ? 'en'),
  body          jsonb NOT NULL,
  published_at  timestamptz
);

-- Blog posts and newsletters. A newsletter can also be sent by email to everyone who asked for it.
CREATE TABLE articles (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind          text NOT NULL CHECK (kind IN ('blog','newsletter')),
  slug          text NOT NULL,
  title         jsonb NOT NULL CHECK (title ? 'en'),
  summary       jsonb,                             -- one or two lines, for the list and the email
  body          jsonb NOT NULL CHECK (body ? 'en'),
  file_id       bigint REFERENCES files,
  published_at  timestamptz,                       -- empty = not shown, later = shown from that moment
  send_email    boolean NOT NULL DEFAULT false,
  UNIQUE (kind, slug),
  CHECK (kind = 'newsletter' OR NOT send_email)
);
CREATE INDEX articles_shown ON articles (kind, published_at DESC, id DESC) WHERE published_at IS NOT NULL;

CREATE TABLE newsletter_subscribers (              -- deleted when the person stops the emails
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email       text NOT NULL UNIQUE CHECK (email = lower(email)),
  language    text NOT NULL DEFAULT 'en' CHECK (language IN ('en','hi','gu')),
  token       uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),   -- in the "stop these emails" link
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE gallery (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('photo','video')),
  album       jsonb,                               -- such as "Annual meeting 2027"
  title       jsonb,
  file_id     bigint REFERENCES files,             -- the photo, or an own cover for a video
  video_id    text CHECK (video_id ~ '^[A-Za-z0-9_-]{11}$'),    -- videos are on YouTube, so they never slow the website
  sort_order  int NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  CONSTRAINT gallery_has_file CHECK (CASE kind WHEN 'photo' THEN file_id IS NOT NULL AND video_id IS NULL ELSE video_id IS NOT NULL END)
);

CREATE TABLE faqs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category    jsonb NOT NULL CHECK (category ? 'en'),
  question    jsonb NOT NULL CHECK (question ? 'en'),
  answer      jsonb NOT NULL CHECK (answer ? 'en'),
  sort_order  int NOT NULL DEFAULT 0
);

CREATE TABLE product_reviews (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_item_id  bigint NOT NULL UNIQUE REFERENCES order_items,  -- only real buyers
  product_id     bigint NOT NULL REFERENCES products,
  rating         smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment        text,
  is_approved    boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_reviews_product ON product_reviews (product_id, id DESC) INCLUDE (rating) WHERE is_approved;
CREATE INDEX product_reviews_waiting ON product_reviews (id) WHERE NOT is_approved;

CREATE TABLE ticket_sections (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        jsonb NOT NULL CHECK (name ? 'en'),
  sort_order  int NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true        -- turned off, never deleted, because old tickets need it
);

CREATE TABLE tickets (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_no   text NOT NULL GENERATED ALWAYS AS ('T' || (100000 + id)) STORED UNIQUE,
  member_id   bigint NOT NULL REFERENCES members,
  section_id  bigint NOT NULL REFERENCES ticket_sections,
  subject     text NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','under_process','closed')),
  request_id  uuid UNIQUE,                         -- a double tap makes only one ticket
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()   -- the last message or change
);
CREATE INDEX tickets_member ON tickets (member_id, id DESC);
CREATE INDEX tickets_status ON tickets (status, id);

CREATE TABLE ticket_messages (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_id   bigint NOT NULL REFERENCES tickets,
  admin_id    bigint REFERENCES admins,            -- empty = written by the member
  message     text NOT NULL,
  request_id  uuid UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_messages_ticket ON ticket_messages (ticket_id, id);

-- A message from the super admin to all members. It is saved once and shown to everybody, not copied for each member.
CREATE TABLE announcements (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title       jsonb NOT NULL CHECK (title ? 'en'),
  body        jsonb NOT NULL CHECK (body ? 'en'),
  audience    text NOT NULL DEFAULT 'all' CHECK (audience IN ('all','green','orange','red')),
  request_id  uuid NOT NULL UNIQUE,                -- a double tap sends it only once
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login_id    bigint NOT NULL REFERENCES logins,
  template    text NOT NULL,
  data        jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz
);
CREATE INDEX notifications_login ON notifications (login_id, id DESC);
CREATE INDEX notifications_unread ON notifications (login_id) WHERE read_at IS NULL;

CREATE TABLE sent_messages (  -- every SMS and email, with its result
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login_id       bigint REFERENCES logins,
  to_email       text,                             -- a newsletter reader, who may have no login
  template_code  text NOT NULL,
  channel        text NOT NULL CHECK (channel IN ('sms','email')),
  status         text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','sent','failed')),
  subject        text,                             -- the words that were really sent
  body           text NOT NULL,
  is_bulk        boolean NOT NULL DEFAULT false,   -- one of a long list, so it waits behind order messages
  attempts       int NOT NULL DEFAULT 0,
  run_after      timestamptz NOT NULL DEFAULT now(),
  provider_id    text,
  fail_reason    text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  sent_at        timestamptz,
  CHECK (num_nonnulls(login_id, to_email) = 1),
  FOREIGN KEY (template_code, channel) REFERENCES message_templates (code, channel)
);
CREATE INDEX sent_messages_login ON sent_messages (login_id, id DESC);
CREATE INDEX sent_messages_waiting ON sent_messages (is_bulk, run_after, id) WHERE status = 'waiting';
CREATE INDEX sent_messages_failed ON sent_messages (id DESC) WHERE status = 'failed';

CREATE TABLE jobs (  -- saved in the same step as the data that caused it
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind        text NOT NULL,
  job_key     text UNIQUE,
  payload     jsonb NOT NULL DEFAULT '{}',
  run_after   timestamptz NOT NULL DEFAULT now(),
  attempts    int NOT NULL DEFAULT 0,
  last_error  text,
  done_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_waiting ON jobs (run_after, id) WHERE done_at IS NULL;

-- ===== 11. Rules that need a check across rows =====

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% records cannot be changed or deleted', TG_TABLE_NAME;
END $$;

CREATE TRIGGER audit_log_fixed BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER ledger_journals_fixed BEFORE UPDATE OR DELETE ON ledger_journals
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER ledger_entries_fixed BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER ledger_entries_no_truncate BEFORE TRUNCATE ON ledger_entries
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

-- A journal must have at least two entries that add up to zero. Checked when saving.
CREATE FUNCTION check_journal_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  j bigint := CASE TG_TABLE_NAME WHEN 'ledger_journals' THEN (to_jsonb(NEW)->>'id')::bigint
                                 ELSE (to_jsonb(NEW)->>'journal_id')::bigint END;
  n int; s numeric;
BEGIN
  SELECT count(*), coalesce(sum(amount_paise), 0) INTO n, s FROM ledger_entries WHERE journal_id = j;
  IF n < 2 OR s <> 0 THEN
    RAISE EXCEPTION 'journal % is not balanced (% entries, total %)', j, n, s;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ledger_journals_balanced AFTER INSERT ON ledger_journals
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_journal_balanced();
CREATE CONSTRAINT TRIGGER ledger_entries_balanced AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_journal_balanced();

-- The amounts of a payout never change, and money goes out only after two admins approved the run.
CREATE FUNCTION check_payout_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.run_id, NEW.member_id, NEW.earned_paise, NEW.held_before_paise, NEW.nano_fee_paise, NEW.tds_paise, NEW.admin_charge_paise)
     IS DISTINCT FROM (OLD.run_id, OLD.member_id, OLD.earned_paise, OLD.held_before_paise, OLD.nano_fee_paise, OLD.tds_paise, OLD.admin_charge_paise) THEN
    RAISE EXCEPTION 'the amounts of a payout cannot be changed';
  END IF;
  IF NEW.status IN ('sent','paid') AND NEW.status <> OLD.status
     AND NOT EXISTS (SELECT 1 FROM payout_runs WHERE id = NEW.run_id AND status IN ('approved','completed')) THEN
    RAISE EXCEPTION 'this payout is not approved';
  END IF;
  IF OLD.status = 'moved' AND NEW.status <> 'moved' THEN RAISE EXCEPTION 'this amount was already added to a later payout'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payouts_change BEFORE UPDATE ON payouts FOR EACH ROW EXECUTE FUNCTION check_payout_change();

-- Settings that have been active are kept as they were.
CREATE FUNCTION keep_active_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'plan_versions' THEN
    IF OLD.status = 'active' THEN RAISE EXCEPTION 'an active plan cannot be changed; create a new version'; END IF;
  ELSIF EXISTS (SELECT 1 FROM plan_versions WHERE status = 'active'
                AND id = CASE WHEN TG_OP = 'INSERT' THEN NEW.plan_version_id ELSE OLD.plan_version_id END) THEN
    RAISE EXCEPTION 'levels of an active plan cannot be changed; create a new version';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER plan_versions_keep BEFORE UPDATE OR DELETE ON plan_versions
  FOR EACH ROW EXECUTE FUNCTION keep_active_plan();
CREATE TRIGGER plan_levels_keep BEFORE INSERT OR UPDATE OR DELETE ON plan_levels
  FOR EACH ROW EXECUTE FUNCTION keep_active_plan();

-- Joining rules: limits per PAN and mobile, and nobody under or sponsored by a Red member.
CREATE FUNCTION check_member_joining() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  plan plan_versions; used int; parent bigint; above text;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.pan_hash <> OLD.pan_hash OR NEW.mobile <> OLD.mobile THEN
    SELECT * INTO plan FROM plan_versions
      WHERE status = 'active' AND effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date
      ORDER BY effective_from DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'no active plan settings'; END IF;

    -- Locks make two joinings with the same PAN or mobile wait for each other.
    PERFORM pg_advisory_xact_lock(hashtextextended('pan:' || encode(NEW.pan_hash, 'hex'), 0));
    PERFORM pg_advisory_xact_lock(hashtextextended('mobile:' || NEW.mobile, 0));

    SELECT count(*) INTO used FROM members
      WHERE pan_hash = NEW.pan_hash AND id <> NEW.id AND blocked_reason IS DISTINCT FROM 'red_expired';
    IF used >= plan.max_accounts_per_pan THEN
      RAISE EXCEPTION 'this PAN already has % accounts', used USING ERRCODE = 'check_violation';
    END IF;
    SELECT count(*) INTO used FROM members
      WHERE mobile = NEW.mobile AND id <> NEW.id AND blocked_reason IS DISTINCT FROM 'red_expired';
    IF used >= plan.max_accounts_per_mobile THEN
      RAISE EXCEPTION 'this mobile number already has % accounts', used USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.place_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.place_id IS DISTINCT FROM OLD.place_id) THEN
    SELECT parent_id INTO parent FROM tree_places WHERE id = NEW.place_id;
    IF parent IS NOT NULL THEN
      SELECT type INTO above FROM members WHERE place_id = parent;
      IF above IS NULL OR above = 'red' THEN
        RAISE EXCEPTION 'nobody can be placed below a Red member or an empty place' USING ERRCODE = 'check_violation';
      END IF;
      SELECT type INTO above FROM members WHERE id = NEW.sponsor_id;
      IF above IS NULL OR above = 'red' THEN
        RAISE EXCEPTION 'the sponsor must be Orange or Green' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER members_joining BEFORE INSERT OR UPDATE OF pan_hash, mobile, place_id, sponsor_id ON members
  FOR EACH ROW EXECUTE FUNCTION check_member_joining();

-- Member type only moves up, and the member ID and sponsor never change.
CREATE FUNCTION check_member_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF array_position(ARRAY['red','orange','green'], NEW.type) < array_position(ARRAY['red','orange','green'], OLD.type) THEN
    RAISE EXCEPTION 'member type cannot go from % to %', OLD.type, NEW.type;
  END IF;
  IF NEW.member_code <> OLD.member_code OR NEW.sponsor_id IS DISTINCT FROM OLD.sponsor_id THEN
    RAISE EXCEPTION 'member ID and sponsor cannot be changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER members_change BEFORE UPDATE ON members
  FOR EACH ROW EXECUTE FUNCTION check_member_change();

-- No new activity in a closed week or month.
CREATE FUNCTION check_period_open() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE closed timestamptz;
BEGIN
  SELECT closed_at INTO closed FROM periods WHERE id = NEW.period_id FOR SHARE;
  IF closed IS NOT NULL THEN RAISE EXCEPTION 'this period is closed' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER team_events_open_period BEFORE INSERT ON team_events
  FOR EACH ROW EXECUTE FUNCTION check_period_open();

-- At least one active super admin must always remain.
CREATE FUNCTION keep_one_super_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.is_super AND OLD.is_active AND (TG_OP = 'DELETE' OR NOT (NEW.is_super AND NEW.is_active)) THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('super_admin', 0));
    IF NOT EXISTS (SELECT 1 FROM admins WHERE is_super AND is_active AND id <> OLD.id) THEN
      RAISE EXCEPTION 'the last super admin cannot be turned off';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER admins_keep_super BEFORE UPDATE OR DELETE ON admins
  FOR EACH ROW EXECUTE FUNCTION keep_one_super_admin();

-- Every place remembers how deep its nearest empty place is. So the next empty place is found
-- by walking down one path, even when a team has lakhs of people.
CREATE FUNCTION set_place_depth() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.depth := coalesce((SELECT depth + 1 FROM tree_places WHERE id = NEW.parent_id), 0);
  NEW.open_depth := NEW.depth;
  RETURN NEW;
END $$;
CREATE TRIGGER tree_places_depth BEFORE INSERT ON tree_places
  FOR EACH ROW EXECUTE FUNCTION set_place_depth();

-- Works upwards from a changed place and stops as soon as nothing changes.
CREATE FUNCTION refresh_open_places(start_place bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE here bigint := start_place; p tree_places; kind text; l int; r int; found_depth int;
BEGIN
  WHILE here IS NOT NULL LOOP
    SELECT * INTO p FROM tree_places WHERE id = here FOR NO KEY UPDATE;
    SELECT type INTO kind FROM members WHERE place_id = here;
    IF NOT FOUND THEN found_depth := p.depth;             -- this place itself is empty
    ELSIF kind = 'red' THEN found_depth := NULL;          -- nobody can be placed below Red
    ELSE
      SELECT open_depth INTO l FROM tree_places WHERE parent_id = here AND side = 'L';
      IF NOT FOUND THEN l := p.depth + 1; END IF;
      SELECT open_depth INTO r FROM tree_places WHERE parent_id = here AND side = 'R';
      IF NOT FOUND THEN r := p.depth + 1; END IF;
      found_depth := least(l, r);                         -- least() skips empty values
    END IF;
    EXIT WHEN found_depth IS NOT DISTINCT FROM p.open_depth;
    UPDATE tree_places SET open_depth = found_depth WHERE id = here;
    here := p.parent_id;
  END LOOP;
END $$;

CREATE FUNCTION member_changed_place() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.place_id IS DISTINCT FROM NEW.place_id AND OLD.place_id IS NOT NULL THEN
    PERFORM refresh_open_places(OLD.place_id);
  END IF;
  IF NEW.place_id IS NOT NULL THEN PERFORM refresh_open_places(NEW.place_id); END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER members_open_places AFTER INSERT OR UPDATE OF type, place_id ON members
  FOR EACH ROW EXECUTE FUNCTION member_changed_place();

-- The nearest empty place on one side of a person. Equal distance: left first. Empty answer = no place.
CREATE FUNCTION nearest_empty_place(top_place bigint, first_side text, OUT parent bigint, OUT on_side text)
LANGUAGE plpgsql STABLE AS $$
DECLARE here bigint := top_place; s text := first_side; c tree_places; l int; r int;
BEGIN
  LOOP
    SELECT * INTO c FROM tree_places WHERE parent_id = here AND side = s;
    IF NOT FOUND OR c.open_depth = c.depth THEN parent := here; on_side := s; RETURN; END IF;
    IF c.open_depth IS NULL THEN RETURN; END IF;
    SELECT open_depth INTO l FROM tree_places WHERE parent_id = c.id AND side = 'L';
    IF NOT FOUND THEN l := c.depth + 1; END IF;
    SELECT open_depth INTO r FROM tree_places WHERE parent_id = c.id AND side = 'R';
    IF NOT FOUND THEN r := c.depth + 1; END IF;
    here := c.id;
    s := CASE WHEN r IS NULL OR l <= r THEN 'L' ELSE 'R' END;
  END LOOP;
END $$;

-- True when a place is inside another place's team. Used before showing any member details.
CREATE FUNCTION is_in_team(top_place bigint, some_place bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE up(id, parent_id) AS (
    SELECT id, parent_id FROM tree_places WHERE id = some_place
    UNION ALL
    SELECT t.id, t.parent_id FROM tree_places t JOIN up ON t.id = up.parent_id WHERE up.id > top_place
  )
  SELECT EXISTS (SELECT 1 FROM up WHERE id = top_place)
$$;

COMMIT;
