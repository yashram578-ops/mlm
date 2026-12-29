-- Six items of the old admin panel (29 December 2026).

-- 1. The admin charge: a part of the income that the company keeps. It is 0 until the super admin sets it.
ALTER TABLE plan_versions ADD COLUMN admin_charge_bp int NOT NULL DEFAULT 0 CHECK (admin_charge_bp BETWEEN 0 AND 10000),
  ADD CONSTRAINT plan_versions_deductions CHECK (coalesce(tds_bp, 0) + admin_charge_bp <= 10000);
ALTER TABLE payouts ADD COLUMN admin_charge_paise bigint NOT NULL DEFAULT 0 CHECK (admin_charge_paise >= 0), DROP CONSTRAINT payouts_check,
  ADD CONSTRAINT payouts_check CHECK (nano_fee_paise + tds_paise + admin_charge_paise <= earned_paise + held_before_paise);
ALTER TABLE payouts ALTER COLUMN net_paise SET EXPRESSION AS (earned_paise + held_before_paise - nano_fee_paise - tds_paise - admin_charge_paise);
CREATE OR REPLACE FUNCTION check_payout_change() RETURNS trigger LANGUAGE plpgsql AS $$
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
INSERT INTO ledger_accounts (code) VALUES ('admin_charges');

-- 2. The company's own bank accounts.
CREATE TABLE company_bank_accounts (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bank_name        text NOT NULL,
  holder           text NOT NULL,
  account_no       text NOT NULL CHECK (account_no ~ '^[0-9]{6,18}$'),
  ifsc             text NOT NULL CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  account_type     text NOT NULL CHECK (account_type IN ('current','savings','other')),
  phone            text,
  opening_paise    bigint NOT NULL DEFAULT 0,
  note             text,
  show_to_buyers   boolean NOT NULL DEFAULT false,
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ifsc, account_no)
);

-- 3. Payment by bank transfer, confirmed by a person with the permission for it.
ALTER TABLE orders ADD COLUMN pay_until timestamptz;
ALTER TABLE payments ADD COLUMN confirmed_by bigint REFERENCES admins,
  ADD CONSTRAINT payments_confirmed_by CHECK ((confirmed_by IS NOT NULL) = (starts_with(provider_order_id, 'bank_') AND confirmed_at IS NOT NULL));
ALTER TABLE role_permissions DROP CONSTRAINT role_permissions_action_check,
  ADD CONSTRAINT role_permissions_action_check CHECK (action IN ('view','create','edit','delete','check','approve','export','switch_login','reset_password','correct_profile','confirm_payment'));
ALTER TABLE admin_permissions DROP CONSTRAINT admin_permissions_action_check,
  ADD CONSTRAINT admin_permissions_action_check CHECK (action IN ('view','create','edit','delete','check','approve','export','switch_login','reset_password','correct_profile','confirm_payment'));

-- 4. The report "Income details" reads one list after the other, page by page.
DROP INDEX incomes_run;
CREATE INDEX incomes_run ON incomes (run_id, id);
