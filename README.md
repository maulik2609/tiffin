# Maitri Tiffin Service

A responsive, single-page customer website and owner dashboard for the Gotri / GMERS Hospital delivery area in Vadodara.

## Preview

Open `index.html` in a browser. Without Supabase credentials, the menu uses a sample meal and the order form directs customers to WhatsApp; no customer details are stored or sent. The owner sign-in explains which connection details are missing.

Food photos are loaded from Unsplash and Google Fonts are loaded from Google Fonts, so those visuals need an internet connection. Update `config.js` with a WhatsApp number in international digits (for example, India country code followed by the number) to make the WhatsApp button open the business chat.

## Connect Supabase

1. Create a Supabase project.
2. In SQL Editor, run `supabase-schema.sql`.
3. In Authentication, create the owner login. Set that user's **app metadata** to `{"role":"owner"}` using Supabase's trusted dashboard or server tooling. Do not set this in user-editable metadata.
4. In Project Settings → API, copy the Project URL and public `anon` key into `config.js`. Never use the `service_role` key in browser code.
5. Create a public Storage bucket called `menu-images` and add upload, update, and delete policies for authenticated owners. Then upload menu photos and paste their public URLs into the menu editor.
6. Set menu, prices, registration windows, capacity and availability in the owner dashboard.
7. For an existing project, run `order-review-setup.sql` in SQL Editor after the base schema and notification migration. It adds an owner-only reviewed-order flag.

## Order tracking and WhatsApp notifications

This feature needs one extra database migration and a WhatsApp Business Cloud API account. Run `notification-setup.sql` in SQL Editor **after** the base schema. It replaces the previous order RPC, adds a private random tracking token, customer status lookup RPCs, and an idempotency log. The success popup shows a short 12-character order code and a green confirmation mark. Customers track with that code plus the same phone number used for the order. The short code is shown in the customer confirmation and is omitted from the owner dashboard and owner WhatsApp message. Lookups return status and meal details only, never name, phone or address.

The order form asks customers to consent to WhatsApp updates and records the consent time. Phone numbers are normalized to India `+91`. On order placement the site calls the `notify-order` Edge Function, which sends a template message to the owner and opted-in customer. When the owner changes an order status in the dashboard, it sends a status update to the customer, including cancellation. These are provider messages, not browser notifications.

To turn sending on:

1. Create/configure a WhatsApp Business Platform Cloud API sender in Meta and an approved **utility** template with eight body placeholders in this order: customer name, short order reference, status, meal, portion and quantity, total amount, delivery time, short order code. Suggested body: `Hi {{1}}, order {{2}} status: {{3}}. {{4}} · {{5}} · ₹{{6}}. Delivery: {{7}}. Track code: {{8}}.` The default language in the function is `en_US`.
2. In Supabase **Edge Functions → Secrets**, set `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE` (for example `en_US`), `WHATSAPP_GRAPH_VERSION` (a currently supported Graph API version), and `MAITRI_OWNER_WHATSAPP` (owner mobile with country code, digits accepted with or without `+`). Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the function runtime. Never put these secrets in `config.js` or share them in chat.
3. Deploy `supabase/functions/notify-order/index.ts` as the `notify-order` Edge Function. From a terminal with Supabase CLI, link the project and deploy: `supabase link --project-ref YOUR_PROJECT_REF`, then `supabase functions deploy notify-order`. The included `supabase/config.toml` disables gateway JWT verification for this endpoint; the function itself checks the owner JWT for status updates and requires the unguessable tracking token for new-order notifications.
4. Put the owner’s WhatsApp number in `MAITRI_OWNER_WHATSAPP`; this is separate from the public WhatsApp contact button in `config.js`. Test with a real opted-in recipient and check Edge Function logs if a provider send fails.

WhatsApp messages are sent using the approved template because a web order does not by itself open a WhatsApp support conversation. Meta requires business-initiated messages to use templates, and businesses should message only people who have opted in. See [Meta's WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/) and [Supabase Edge Functions](https://supabase.com/docs/guides/functions).

The `place_tiffin_order` database function validates the Gotri service area, meal window, availability and remaining capacity before inserting an order. Customer names, phone numbers and addresses have no public read policy; signed-in users only get owner access if their trusted `app_metadata.role` is `owner`. Capacity counts individual tiffins (quantity), excluding cancelled orders. Times use Asia/Kolkata.

In the owner dashboard, each active order has a close button to hide it from the list after review. There is no closed-orders view or reopen button. Hiding an order never deletes it or changes its customer-facing status; it remains in Supabase for order tracking and records. Existing Supabase projects must run `order-review-setup.sql` before using this control.

The default windows are examples: lunch 7:00–10:30 AM and dinner 2:00–6:30 PM. The owner can adjust them in the dashboard. Delivery targets are 12:00 PM and 8:00 PM.

## Food image note

The image-generation tool was unavailable while this site was being built. The page currently uses Unsplash-hosted food photos; replace those URLs with Maitri's own food photography when available for the best match to the daily menu.
