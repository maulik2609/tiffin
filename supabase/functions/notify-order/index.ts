import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const env = (key: string) => Deno.env.get(key) || "";
const digits = (value: string) => value.replace(/\D/g, "");
const indiaNumber = (value: string) => {
  const n = digits(value);
  if (n.length === 10) return `91${n}`;
  if (n.length === 12 && n.startsWith("91")) return n;
  return "";
};
const mealLabel = (meal: string) => meal === "lunch" ? "Lunch" : "Dinner";
const portionLabel = (portion: string, quantity: number) => `${portion === "half" ? "Half" : "Full"} tiffin x ${quantity}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);

  const supabaseUrl = env("SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return respond({ error: "Notification function is not configured" }, 500);
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const body = await req.json();
    const event = body?.event;
    let order: any;

    if (event === "new_order") {
      const token = String(body?.tracking_token || "");
      if (!/^(?:[a-f0-9]{32}|[a-f0-9]{48})$/.test(token)) return respond({ error: "Invalid tracking code" }, 400);
      const { data, error } = await admin.from("orders").select("*").eq("tracking_token", token).maybeSingle();
      if (error || !data) return respond({ error: "Order not found" }, 404);
      order = data;
    } else if (event === "status_update") {
      const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!jwt) return respond({ error: "Owner sign-in required" }, 401);
      const { data: authData, error: authError } = await admin.auth.getUser(jwt);
      if (authError || authData.user?.app_metadata?.role !== "owner") return respond({ error: "Owner access required" }, 403);
      const id = String(body?.order_id || "");
      const { data, error } = await admin.from("orders").select("*").eq("id", id).maybeSingle();
      if (error || !data) return respond({ error: "Order not found" }, 404);
      order = data;
    } else {
      return respond({ error: "Unknown notification event" }, 400);
    }

    const ownerTo = indiaNumber(env("MAITRI_OWNER_WHATSAPP"));
    const customerTo = indiaNumber(order.phone || "");
    const sendOwner = event === "new_order";
    const sendCustomer = event === "new_order" ? !!order.customer_whatsapp_opt_in : !!order.customer_whatsapp_opt_in;
    if ((sendOwner && !ownerTo) || (sendCustomer && !customerTo)) {
      return respond({ error: "Owner/customer WhatsApp number must be a valid Indian mobile number" }, 500);
    }

    const statusKey = String(order.status || "pending");
    const eventKey = event === "new_order" ? `new:${order.id}` : `status:${order.id}:${statusKey}`;
    const { error: claimError } = await admin.from("notification_events").insert({ event_key: eventKey, order_id: order.id, outcome: "sending" });
    if (claimError?.code === "23505") {
      const { data: previous, error: previousError } = await admin.from("notification_events").select("outcome").eq("event_key", eventKey).maybeSingle();
      if (previousError) return respond({ error: "Could not check the previous notification attempt" }, 500);
      if (previous?.outcome !== "failed") return respond({ ok: true, duplicate: true });
      const { data: retry, error: retryError } = await admin.from("notification_events").update({ outcome: "sending", error_message: null }).eq("event_key", eventKey).eq("outcome", "failed").select("event_key").maybeSingle();
      if (retryError) return respond({ error: "Could not retry the failed notification" }, 500);
      if (!retry) return respond({ ok: true, duplicate: true });
    } else if (claimError) {
      return respond({ error: "Could not record notification attempt" }, 500);
    }

    const accessToken = env("WHATSAPP_ACCESS_TOKEN");
    const phoneNumberId = env("WHATSAPP_PHONE_NUMBER_ID");
    const template = env("WHATSAPP_TEMPLATE_NAME");
    const language = env("WHATSAPP_TEMPLATE_LANGUAGE") || "en_US";
    const version = env("WHATSAPP_GRAPH_VERSION");
    if (!accessToken || !phoneNumberId || !template || !version) {
      await admin.from("notification_events").update({ outcome: "failed", error_message: "Missing WhatsApp Cloud API secrets" }).eq("event_key", eventKey);
      return respond({ error: "WhatsApp Cloud API secrets are not configured" }, 500);
    }

    const params = (showCustomerCode: boolean) => [
      String(order.customer_name), showCustomerCode ? String(order.tracking_token).slice(0, 12).toUpperCase() : "New order",
      statusKey.replaceAll("_", " "), mealLabel(order.meal),
      portionLabel(order.portion, Number(order.quantity)), String(order.total_price),
      order.meal === "lunch" ? "12:00 PM" : "8:00 PM", showCustomerCode ? String(order.tracking_token).slice(0, 12).toUpperCase() : "—",
    ].map((text) => ({ type: "text", text }));
    const send = async (to: string, showCustomerCode: boolean) => {
      const response = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp", recipient_type: "individual", to,
          type: "template", template: { name: template, language: { code: language }, components: [{ type: "body", parameters: params(showCustomerCode) }] },
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(JSON.stringify(result).slice(0, 500));
      return result;
    };

    const targets = [
      ...(sendOwner ? [{ kind: "owner", number: ownerTo }] : []),
      ...(sendCustomer ? [{ kind: "customer", number: customerTo }] : []),
    ];
    const results = await Promise.allSettled(targets.map((target) => send(target.number, target.kind === "customer")));
    const failures = results.map((result, i) => result.status === "rejected" ? `${targets[i].kind}: ${String(result.reason).slice(0, 300)}` : "").filter(Boolean);
    const outcome = failures.length ? "failed" : "sent";
    await admin.from("notification_events").update({ outcome, error_message: failures.length ? failures.join("; ") : null }).eq("event_key", eventKey);
    if (failures.length) return respond({ error: "Order was saved, but one or more WhatsApp notifications failed", details: failures }, 502);
    return respond({ ok: true, sent_to: targets.map((target) => target.kind) });
  } catch (error) {
    console.error("notify-order failed", error);
    return respond({ error: "Notification request failed" }, 500);
  }
});
