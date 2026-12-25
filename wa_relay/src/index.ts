// AgriNova WhatsApp relay Worker. See cloudflare.config.ts for the architecture.
// Everything the Mac does is OUTBOUND to this Worker, so a venue firewall that
// permits WhatsApp but blocks facebook.com cannot break the two-way bot.

interface Env {
	DB: D1Database;
	WA_TOKEN: string;
	WA_PHONE_ID: string;
	VERIFY_TOKEN: string;
	AGRI_KEY: string;
}

const GRAPH = "https://graph.facebook.com/v21.0";

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: { "content-type": "application/json" },
	});
}

export default {
	async fetch(req: Request, env: Env): Promise<Response> {
		const url = new URL(req.url);
		const path = url.pathname;

		if (path === "/" || path === "") {
			return new Response("AgriNova WhatsApp relay OK");
		}

		// ── Meta webhook: verification (GET) and delivery (POST) ──
		if (path === "/webhook") {
			if (req.method === "GET") {
				const mode = url.searchParams.get("hub.mode");
				const token = url.searchParams.get("hub.verify_token");
				const challenge = url.searchParams.get("hub.challenge");
				if (mode === "subscribe" && token === env.VERIFY_TOKEN) {
					return new Response(challenge ?? "", { status: 200 });
				}
				return new Response("forbidden", { status: 403 });
			}
			if (req.method === "POST") {
				let body: any;
				try {
					body = await req.json();
				} catch {
					return json({ ok: true });
				}
				try {
					for (const entry of body?.entry ?? []) {
						for (const change of entry?.changes ?? []) {
							const value = change?.value ?? {};
							for (const msg of value?.messages ?? []) {
								const wamid: string = msg.id;
								const sender: string = msg.from;
								let text = "";
								if (msg.type === "text") text = msg.text?.body ?? "";
								else if (msg.type === "button") text = msg.button?.text ?? "";
								else if (msg.type === "interactive") {
									// Prefer the reply id — we set it to the command (callback_data)
									// so a tapped menu item runs that command on the bridge.
									const ir = msg.interactive ?? {};
									text =
										ir.button_reply?.id ??
										ir.list_reply?.id ??
										ir.button_reply?.title ??
										ir.list_reply?.title ??
										"";
								} else text = `[${msg.type}]`;
								const ts = parseInt(msg.timestamp ?? "0", 10) || Math.floor(Date.now() / 1000);
								await env.DB.prepare(
									"INSERT OR IGNORE INTO inbox (wamid, sender, body, ts, created) VALUES (?, ?, ?, ?, ?)",
								)
									.bind(wamid, sender, text, ts, Math.floor(Date.now() / 1000))
									.run();
							}
						}
					}
				} catch {
					// Always 200 so Meta does not retry-storm; a dropped message is
					// better than a webhook Meta disables for repeated failures.
				}
				return json({ ok: true });
			}
			return new Response("method not allowed", { status: 405 });
		}

		// ── Authenticated endpoints for the Mac bridge ──
		if (req.headers.get("x-agri-key") !== env.AGRI_KEY) {
			return new Response("unauthorized", { status: 401 });
		}

		// Mac polls for new inbound messages; drains them FIFO (returns + deletes).
		if (path === "/inbox" && req.method === "GET") {
			const { results } = await env.DB.prepare(
				"DELETE FROM inbox WHERE wamid IN " +
					"(SELECT wamid FROM inbox ORDER BY ts ASC LIMIT 20) " +
					"RETURNING sender, body, ts",
			).all();
			return json({ messages: results ?? [] });
		}

		// Mac sends an outbound WhatsApp message THROUGH the relay. The body is a
		// ready WhatsApp Cloud API message payload ({messaging_product, to, ...}).
		if (path === "/send" && req.method === "POST") {
			let payload: any;
			try {
				payload = await req.json();
			} catch {
				return json({ error: "bad json" }, 400);
			}
			if (!payload.messaging_product) payload.messaging_product = "whatsapp";
			const resp = await fetch(`${GRAPH}/${env.WA_PHONE_ID}/messages`, {
				method: "POST",
				headers: {
					authorization: `Bearer ${env.WA_TOKEN}`,
					"content-type": "application/json",
				},
				body: JSON.stringify(payload),
			});
			const data = await resp.json().catch(() => ({}));
			return json(data, resp.status);
		}

		// Upload media THROUGH the relay, then return the media id to reuse in /send.
		// The Mac POSTs raw bytes with ?mime=image/jpeg (or video/mp4).
		if (path === "/media" && req.method === "POST") {
			const mime = url.searchParams.get("mime") || "image/jpeg";
			const bytes = await req.arrayBuffer();
			const form = new FormData();
			form.set("messaging_product", "whatsapp");
			form.set("type", mime);
			form.set("file", new Blob([bytes], { type: mime }), "upload");
			const resp = await fetch(`${GRAPH}/${env.WA_PHONE_ID}/media`, {
				method: "POST",
				headers: { authorization: `Bearer ${env.WA_TOKEN}` },
				body: form,
			});
			const data = await resp.json().catch(() => ({}));
			return json(data, resp.status);
		}

		return new Response("not found", { status: 404 });
	},
} satisfies ExportedHandler<Env>;
