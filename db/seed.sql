-- Starting data. The plan stays a draft until the client gives the missing values.
BEGIN;

INSERT INTO plan_versions (effective_from, green_joining_paise, sponsor_income_paise, pair_income_paise,
  weekly_pair_limit_paise, nano_greens_each_side, nano_card_fee_paise, nano_bonus_each_side, nano_bonus_paise,
  max_accounts_per_pan, max_accounts_per_mobile, orange_monthly_min_paise, orange_upgrade_days)
VALUES ('2027-01-01', 899000, 50000, 100000, 13000000, 10, 50000, 10, 1000000, 7, 7, 100000, 30);

INSERT INTO plan_levels (plan_version_id, level_no, name, min_pairs, commission_bp)
SELECT v.id, l.* FROM plan_versions v, (VALUES
  (1, 'Ruby Distributor', 0, 1000), (2, 'Rising Star', 100, 1000), (3, 'Silver Executive', 250, 950),
  (4, 'Pearl Executive', 500, 850), (5, 'Emerald Executive', 1000, 800), (6, 'Gold Executive', 2500, 700),
  (7, 'Platinum Executive', 5000, 650), (8, 'Diamond Executive', 10000, 500),
  (9, 'Blue Diamond Executive', 20000, 400), (10, 'Royal Diamond Executive', 40000, 300),
  (11, 'Crown Diamond Executive', 50000, NULL)) AS l(level_no, name, min_pairs, commission_bp);

INSERT INTO modules (code, name) VALUES
  ('dashboard','Dashboard'), ('admins','Admins and Roles'), ('retail_customers','Retail Customers'),
  ('retail_orders','Retail Orders'), ('members','MLM Members'), ('member_orders','Member Orders'),
  ('kyc','KYC Approval'), ('products','Products and Stock'), ('payouts','Payouts'),
  ('returns','Returns and Refunds'), ('invoices','Invoices, GST and TDS'), ('reports','Reports'),
  ('settings','Master Settings'), ('payment_settings','Payment and Delivery Settings'),
  ('cms','Website CMS'), ('support','Support'), ('audit','Audit Log');

INSERT INTO ledger_accounts (code) VALUES ('bank'), ('commission_expense'), ('tds_payable'), ('nano_card_fees'), ('admin_charges');

INSERT INTO states (code, name) VALUES
  ('01','Jammu and Kashmir'), ('02','Himachal Pradesh'), ('03','Punjab'), ('04','Chandigarh'),
  ('05','Uttarakhand'), ('06','Haryana'), ('07','Delhi'), ('08','Rajasthan'), ('09','Uttar Pradesh'),
  ('10','Bihar'), ('11','Sikkim'), ('12','Arunachal Pradesh'), ('13','Nagaland'), ('14','Manipur'),
  ('15','Mizoram'), ('16','Tripura'), ('17','Meghalaya'), ('18','Assam'), ('19','West Bengal'),
  ('20','Jharkhand'), ('21','Odisha'), ('22','Chhattisgarh'), ('23','Madhya Pradesh'), ('24','Gujarat'),
  ('26','Dadra and Nagar Haveli and Daman and Diu'), ('27','Maharashtra'), ('29','Karnataka'), ('30','Goa'),
  ('31','Lakshadweep'), ('32','Kerala'), ('33','Tamil Nadu'), ('34','Puducherry'),
  ('35','Andaman and Nicobar Islands'), ('36','Telangana'), ('37','Andhra Pradesh'), ('38','Ladakh');

-- The accountant must confirm these rates before launch.
INSERT INTO gst_rates (gst_bp) VALUES (0), (500), (1800), (4000);

-- Suggested ready-made roles. The super admin can change them.
INSERT INTO roles (name) VALUES ('Order staff'), ('Accounts'), ('Product manager'), ('Support');
INSERT INTO role_permissions (role_id, module_code, action)
SELECT r.id, x.module_code, a FROM (VALUES
  ('Order staff','retail_orders',ARRAY['view','edit']), ('Order staff','member_orders',ARRAY['view','edit']),
  ('Order staff','returns',ARRAY['view','create']),
  ('Accounts','payouts',ARRAY['view','check','export']), ('Accounts','invoices',ARRAY['view','export']),
  ('Accounts','reports',ARRAY['view','export']),
  ('Product manager','products',ARRAY['view','create','edit']),
  ('Support','support',ARRAY['view','edit']), ('Support','members',ARRAY['view']),
  ('Support','retail_customers',ARRAY['view'])) AS x(role_name, module_code, actions)
JOIN roles r ON r.name = x.role_name CROSS JOIN unnest(x.actions) AS a;

-- Messages to members and customers. Staff can change the words. The Hindi and Gujarati must be read once by someone who speaks them.
INSERT INTO message_templates (code, channel, subject, body, is_active) VALUES
  ('order_confirmed', 'app', '{"en": "Order confirmed", "hi": "ऑर्डर पक्का हो गया", "gu": "ઓર્ડર પાકો થયો"}', '{"en": "Your order {order} is confirmed. We will tell you when it is sent.", "hi": "आपका ऑर्डर {order} पक्का हो गया है। भेजने पर हम आपको बताएँगे।", "gu": "તમારો ઓર્ડર {order} પાકો થયો છે. મોકલીશું ત્યારે તમને જણાવીશું."}', true),
  ('order_processing', 'app', '{"en": "We are packing your order", "hi": "आपका ऑर्डर पैक हो रहा है", "gu": "તમારો ઓર્ડર પેક થાય છે"}', '{"en": "Your order {order} is being packed.", "hi": "आपका ऑर्डर {order} पैक हो रहा है।", "gu": "તમારો ઓર્ડર {order} પેક થઈ રહ્યો છે."}', true),
  ('order_shipped', 'app', '{"en": "Order sent", "hi": "ऑर्डर भेज दिया गया", "gu": "ઓર્ડર મોકલ્યો"}', '{"en": "Your order {order} is sent with {courier}. Tracking number: {tracking}.", "hi": "आपका ऑर्डर {order} {courier} से भेज दिया गया है। ट्रैकिंग नंबर: {tracking}।", "gu": "તમારો ઓર્ડર {order} {courier} દ્વારા મોકલ્યો છે. ટ્રેકિંગ નંબર: {tracking}."}', true),
  ('order_out_for_delivery', 'app', '{"en": "Your order comes today", "hi": "आपका ऑर्डर आज आ रहा है", "gu": "તમારો ઓર્ડર આજે આવે છે"}', '{"en": "Your order {order} is out for delivery.", "hi": "आपका ऑर्डर {order} डिलीवरी के लिए निकल चुका है।", "gu": "તમારો ઓર્ડર {order} ડિલિવરી માટે નીકળ્યો છે."}', true),
  ('order_delivered', 'app', '{"en": "Order delivered", "hi": "ऑर्डर पहुँच गया", "gu": "ઓર્ડર પહોંચી ગયો"}', '{"en": "Your order {order} is delivered. Thank you.", "hi": "आपका ऑर्डर {order} पहुँच गया है। धन्यवाद।", "gu": "તમારો ઓર્ડર {order} પહોંચી ગયો છે. આભાર."}', true),
  ('order_cancelled', 'app', '{"en": "Order cancelled", "hi": "ऑर्डर रद्द हुआ", "gu": "ઓર્ડર રદ થયો"}', '{"en": "Your order {order} is cancelled. The money you paid will be sent back.", "hi": "आपका ऑर्डर {order} रद्द हो गया है। आपका पैसा वापस भेजा जाएगा।", "gu": "તમારો ઓર્ડર {order} રદ થયો છે. તમારા પૈસા પાછા મોકલવામાં આવશે."}', true),
  ('return_approved', 'app', '{"en": "Return approved", "hi": "वापसी स्वीकृत", "gu": "રિટર્ન મંજૂર"}', '{"en": "Your return for order {order} is approved. We will send {amount} back to you.", "hi": "ऑर्डर {order} की वापसी स्वीकृत हो गई है। हम आपको {amount} वापस भेजेंगे।", "gu": "ઓર્ડર {order} નું રિટર્ન મંજૂર થયું છે. અમે તમને {amount} પાછા મોકલીશું."}', true),
  ('return_rejected', 'app', '{"en": "Return not accepted", "hi": "वापसी स्वीकार नहीं हुई", "gu": "રિટર્ન સ્વીકારાયું નથી"}', '{"en": "We cannot accept the return for order {order}. Reason: {reason}", "hi": "ऑर्डर {order} की वापसी स्वीकार नहीं हो सकती। कारण: {reason}", "gu": "ઓર્ડર {order} નું રિટર્ન સ્વીકારી શકાતું નથી. કારણ: {reason}"}', true),
  ('became_orange', 'app', '{"en": "You are Orange now", "hi": "अब आप ऑरेंज हैं", "gu": "હવે તમે ઓરેન્જ છો"}', '{"en": "You are an Orange member now. Become Green by {date} to keep your earlier pairs.", "hi": "अब आप ऑरेंज सदस्य हैं। पहले की जोड़ियाँ बचाने के लिए {date} तक ग्रीन बनें।", "gu": "હવે તમે ઓરેન્જ સભ્ય છો. પહેલાંની જોડી સાચવવા માટે {date} સુધીમાં ગ્રીન બનો."}', true),
  ('became_green', 'app', '{"en": "You are Green now", "hi": "अब आप ग्रीन हैं", "gu": "હવે તમે ગ્રીન છો"}', '{"en": "Congratulations {name}. You are a Green member now.", "hi": "बधाई हो {name}। अब आप ग्रीन सदस्य हैं।", "gu": "અભિનંદન {name}. હવે તમે ગ્રીન સભ્ય છો."}', true),
  ('kyc_approved', 'app', '{"en": "KYC approved", "hi": "KYC स्वीकृत", "gu": "KYC મંજૂર"}', '{"en": "Your papers are approved. Your earnings can now be sent to your bank.", "hi": "आपके काग़ज़ स्वीकृत हो गए हैं। अब आपकी कमाई बैंक में भेजी जा सकती है।", "gu": "તમારા કાગળ મંજૂર થયા છે. હવે તમારી કમાણી બેંકમાં મોકલી શકાય છે."}', true),
  ('kyc_rejected', 'app', '{"en": "Please correct your KYC", "hi": "कृपया अपना KYC सुधारें", "gu": "કૃપા કરીને તમારું KYC સુધારો"}', '{"en": "Your papers need a correction: {reason}", "hi": "आपके काग़ज़ों में सुधार चाहिए: {reason}", "gu": "તમારા કાગળમાં સુધારો જોઈએ છે: {reason}"}', true),
  ('payout_approved', 'app', '{"en": "Payout approved", "hi": "भुगतान स्वीकृत", "gu": "ચુકવણી મંજૂર"}', '{"en": "Your payout of {amount} is approved. It will be sent to your bank.", "hi": "आपका {amount} का भुगतान स्वीकृत हो गया है। यह आपके बैंक में भेजा जाएगा।", "gu": "તમારી {amount}ની ચુકવણી મંજૂર થઈ છે. તે તમારી બેંકમાં મોકલવામાં આવશે."}', true),
  ('payout_held', 'app', '{"en": "Your money is safe with us", "hi": "आपका पैसा हमारे पास सुरक्षित है", "gu": "તમારા પૈસા અમારી પાસે સલામત છે"}', '{"en": "You earned {amount}. Send your KYC papers to get it in your bank.", "hi": "आपने {amount} कमाए। बैंक में पाने के लिए अपने KYC काग़ज़ भेजें।", "gu": "તમે {amount} કમાયા. બેંકમાં મેળવવા માટે તમારા KYC કાગળ મોકલો."}', true),
  ('payout_paid', 'app', '{"en": "Money sent to your bank", "hi": "पैसा बैंक में भेज दिया", "gu": "પૈસા બેંકમાં મોકલ્યા"}', '{"en": "{amount} is paid to your bank account.", "hi": "{amount} आपके बैंक खाते में भेज दिए गए हैं।", "gu": "{amount} તમારા બેંક ખાતામાં ચૂકવ્યા છે."}', true),
  ('payout_failed', 'app', '{"en": "The bank could not pay", "hi": "बैंक भुगतान नहीं कर सका", "gu": "બેંક ચૂકવી શકી નહીં"}', '{"en": "The bank could not pay {amount}: {reason}. Please contact support.", "hi": "बैंक {amount} का भुगतान नहीं कर सका: {reason}। कृपया सहायता से संपर्क करें।", "gu": "બેંક {amount} ચૂકવી શકી નહીં: {reason}. કૃપા કરીને સહાયનો સંપર્ક કરો."}', true),
  ('red_reminder', 'app', '{"en": "Buy products to keep your place", "hi": "अपनी जगह बचाने के लिए ख़रीदारी करें", "gu": "તમારી જગ્યા સાચવવા ખરીદી કરો"}', '{"en": "Your place is kept until {date}. Buy products before that day.", "hi": "आपकी जगह {date} तक रखी है। उससे पहले ख़रीदारी करें।", "gu": "તમારી જગ્યા {date} સુધી રાખેલી છે. તે પહેલાં ખરીદી કરો."}', true),
  ('orange_reminder', 'app', '{"en": "Become Green in time", "hi": "समय पर ग्रीन बनें", "gu": "સમયસર ગ્રીન બનો"}', '{"en": "Become Green by {date} to keep your earlier pairs.", "hi": "पहले की जोड़ियाँ बचाने के लिए {date} तक ग्रीन बनें।", "gu": "પહેલાંની જોડી સાચવવા માટે {date} સુધીમાં ગ્રીન બનો."}', true),
  ('purchase_reminder', 'app', '{"en": "This month''s purchase", "hi": "इस महीने की ख़रीदारी", "gu": "આ મહિનાની ખરીદી"}', '{"en": "Buy products for {amount} more by {date} to get the commission of this month.", "hi": "इस महीने का कमीशन पाने के लिए {date} तक {amount} की और ख़रीदारी करें।", "gu": "આ મહિનાનું કમિશન મેળવવા {date} સુધીમાં {amount}ની વધુ ખરીદી કરો."}', true),
  ('purchase_missed', 'app', '{"en": "Commission not paid", "hi": "कमीशन नहीं मिला", "gu": "કમિશન મળ્યું નથી"}', '{"en": "{amount} was not paid, because the {month} purchase was not made.", "hi": "{amount} नहीं मिले, क्योंकि {month} की ख़रीदारी नहीं हुई।", "gu": "{amount} મળ્યા નથી, કારણ કે {month}ની ખરીદી થઈ નથી."}', true),
  ('ticket_answered', 'app', '{"en": "Support has answered", "hi": "सहायता से जवाब आया", "gu": "સહાય તરફથી જવાબ"}', '{"en": "We answered your question {ticket}.", "hi": "हमने आपके सवाल {ticket} का जवाब दिया है।", "gu": "અમે તમારા સવાલ {ticket}નો જવાબ આપ્યો છે."}', true);
-- SMS and email start turned off. An SMS also needs its approval number (DLT).
INSERT INTO message_templates (code, channel, subject, body) SELECT code, c, subject, body FROM message_templates, unnest(ARRAY['sms','email']) c WHERE channel = 'app' ORDER BY code, c;

-- The email about a new newsletter. It is sent only when staff choose that for the newsletter.
INSERT INTO message_templates (code, channel, subject, body, is_active) VALUES
  ('newsletter', 'email', '{"en": "{title}"}', '{"en": "{text}\n\nRead it here: {link}\n\nTo stop these emails: {leave}", "hi": "{text}\n\nयहाँ पढ़ें: {link}\n\nये ईमेल बंद करने के लिए: {leave}", "gu": "{text}\n\nઅહીં વાંચો: {link}\n\nઆ ઈમેલ બંધ કરવા માટે: {leave}"}', true);

INSERT INTO ticket_sections (name, sort_order) VALUES
  ('{"en":"Orders and delivery","hi":"ऑर्डर और डिलीवरी","gu":"ઓર્ડર અને ડિલિવરી"}', 1), ('{"en":"Earnings and payouts","hi":"कमाई और भुगतान","gu":"કમાણી અને ચુકવણી"}', 2),
  ('{"en":"KYC and bank details","hi":"KYC और बैंक विवरण","gu":"KYC અને બેંકની વિગતો"}', 3), ('{"en":"My team","hi":"मेरी टीम","gu":"મારી ટીમ"}', 4), ('{"en":"Something else","hi":"कुछ और","gu":"બીજું કંઈક"}', 5);

COMMIT;
