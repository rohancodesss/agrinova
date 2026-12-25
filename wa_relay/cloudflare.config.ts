import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

// AgriNova WhatsApp relay.
// Bidirectional bridge between Meta's WhatsApp Cloud API and the farm's Mac:
//  - Meta POSTs inbound messages to /webhook  -> stored in D1 (the inbox queue)
//  - the Mac polls /inbox (authenticated)     -> drains the queue
//  - the Mac POSTs /send (authenticated)      -> relay forwards to graph.facebook.com
// The Mac therefore only ever talks to THIS Worker, never to facebook.com — so a
// venue WiFi that allows WhatsApp but blocks Facebook domains cannot break it.
export default defineConfig({
	worker: {
		name: "wa-relay",
		compatibilityDate: "2026-12-17",
		entrypoint,
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			// Inbox queue (strongly consistent; APAC, near the Mac).
			DB: bindings.d1({
				id: "111041d1-7e1f-4ac1-a2a2-ec394f057dea",
				name: "agrinova_wa",
			}),
			// WhatsApp sender phone-number id (not secret).
			WA_PHONE_ID: bindings.text("1483152158222263"),
			// Values supplied at deploy via --secrets-file (never committed).
			WA_TOKEN: bindings.secret(),      // WhatsApp Cloud API access token
			VERIFY_TOKEN: bindings.secret(),  // Meta webhook verification token
			AGRI_KEY: bindings.secret(),      // shared key the Mac authenticates with
		},
	},
});
