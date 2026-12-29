-- 1. The tick "I have read the member rules and I agree" is saved. Members from before this change stay empty.
ALTER TABLE members ADD COLUMN agreed_at timestamptz, ADD COLUMN agreed_by text CHECK (agreed_by IN ('self','sponsor')),
  ADD CONSTRAINT members_agreed_check CHECK ((agreed_at IS NULL) = (agreed_by IS NULL));

-- 2. A second line under the title of a banner.
ALTER TABLE banners ADD COLUMN subtitle jsonb;

-- 3. Two messages for the customer about a return. SMS and email start turned off.
INSERT INTO message_templates (code, channel, subject, body, is_active) VALUES
  ('return_approved', 'app', '{"en": "Return approved", "hi": "वापसी स्वीकृत", "gu": "રિટર્ન મંજૂર"}', '{"en": "Your return for order {order} is approved. We will send {amount} back to you.", "hi": "ऑर्डर {order} की वापसी स्वीकृत हो गई है। हम आपको {amount} वापस भेजेंगे।", "gu": "ઓર્ડર {order} નું રિટર્ન મંજૂર થયું છે. અમે તમને {amount} પાછા મોકલીશું."}', true),
  ('return_rejected', 'app', '{"en": "Return not accepted", "hi": "वापसी स्वीकार नहीं हुई", "gu": "રિટર્ન સ્વીકારાયું નથી"}', '{"en": "We cannot accept the return for order {order}. Reason: {reason}", "hi": "ऑर्डर {order} की वापसी स्वीकार नहीं हो सकती। कारण: {reason}", "gu": "ઓર્ડર {order} નું રિટર્ન સ્વીકારી શકાતું નથી. કારણ: {reason}"}', true);
INSERT INTO message_templates (code, channel, subject, body) SELECT code, c, subject, body FROM message_templates, unnest(ARRAY['sms','email']) c
  WHERE channel = 'app' AND code IN ('return_approved','return_rejected') ORDER BY code, c;
