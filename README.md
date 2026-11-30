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

The `place_tiffin_order` database function validates the Gotri service area, meal window, availability and remaining capacity before inserting an order. Customer names, phone numbers and addresses have no public read policy; signed-in users only get owner access if their trusted `app_metadata.role` is `owner`. Capacity counts individual tiffins (quantity), excluding cancelled orders. Times use Asia/Kolkata.

The default windows are examples: lunch 7:00–10:30 AM and dinner 2:00–6:30 PM. The owner can adjust them in the dashboard. Delivery targets are 12:00 PM and 8:00 PM.

## Food image note

The image-generation tool was unavailable while this site was being built. The page currently uses Unsplash-hosted food photos; replace those URLs with Maitri's own food photography when available for the best match to the daily menu.
