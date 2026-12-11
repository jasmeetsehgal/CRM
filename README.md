# Sydney Property CRM

A CRM for real estate agents in Sydney. It covers:

- **Properties:** agents add and edit sale and lease listings with address, suburb, postcode, price, rooms, land and floor area, features and coordinates.
- **Website intake:** a public listing page and enquiry form. Enquiries become leads and go to the listing agent.
- **Sharing:** the listing agent can share a property with other agents. Shared agents can read it and see its leads. The listing agent can also appoint a managing agent, who can edit it.
- **Commissions:** when a sale or lease is recorded, the agency commission is split between the listing, selling and managing agents. Missing roles are redistributed. Each agent can see their own commission summary.
- **Buyers and matching:** agents record buyer or renter requirements (budget, suburbs, bedrooms, property type, finance status). A 0-100 match score ranks properties for a buyer and buyers for a property. See the matching rules below.
- **Open for inspection:** schedule inspections per listing. Print the QR code from `/api/properties/:id/qr`. Visitors check in on `public/checkin.html`, and each one becomes or updates a buyer for the listing agent in the attendee register. Sending the brochure by email or WhatsApp is not built yet.
- **Lead scoring and assignment:** every website enquiry gets a 0-100 score and a band (hot 70+, warm 40+, cold below). The default rules cover phone number, listing enquiry, intent, wording in the message and listing price. Assignment rules run in priority order: fixed, round robin, or least loaded (fewest open leads). With no rule, the listing agent gets the lead. Admins manage rules under `/api/automation` with `X-Admin-Token`.
- **Sign-in, roles and audit:** agents can sign in with a password and get a 7-day session token. API keys still work. Three roles: `principal` (can read the audit log), `agent` (default, full access to their own listings), and `viewer` (read only). Writes by agents are recorded in an audit log.
- **Match alerts and portal feed:** `POST /api/properties/:id/match-alerts` queues an email for each buyer who suits a listing (one per buyer and listing). Alerts stay `queued`. Sending needs SMTP or WhatsApp credentials, which are not configured. `GET /api/feeds/reaxml?token=FEED_TOKEN` gives a REAXML-style XML feed of live listings. The layout is a draft and has not been checked against the portal spec or a portal validator. The inbound portal enquiry parser is not built, because it needs portal mailbox access.
- **Portal publishing (realestate.com.au):** `POST /api/properties/:id/publish` sends a live listing as REAXML to a partner endpoint set in config. It is off by default. Turn it on with `PORTAL_PUBLISH_ENABLED=true`, `PORTAL_PUBLISH_URL` (use `{id}` for the listing id), and `PORTAL_PUBLISH_TOKEN`. The endpoint, method and token must come from the partner integration, because realestate.com.au does not offer a public self-serve publishing API. The adapter is tested against a local mock only.
- **Calendar:** agents record appointments (with a lead, property and location) and follow-ups (a due time, with a 30 minute block). `GET /api/calendar/alerts` lists upcoming appointments, follow-ups due in the next 48 hours, and overdue follow-ups. The home page shows these once an agent's key is entered in that browser. Each agent gets a personal ICS feed that iCloud Calendar can subscribe to (`webcal://`), and can import `.ics` files. Google Calendar and Outlook (Microsoft Graph) sync is one way, CRM to provider, and is off until its credentials are set (see Calendar sync below).
- **Seed data:** 100 illustrative Sydney properties across 30 suburbs, 8 sample buyers, and four sample agents.

Stack: Node.js 22, Express 4, MongoDB 7 with Mongoose 8, Docker Compose, and the built-in `node:test` runner.

## Walkthrough video

[media/crm-full-walkthrough.mp4](media/crm-full-walkthrough.mp4) (about 2 minutes, with a caption on each step) runs the app through every feature: the public listings, the customer website, staff screens, properties, leads, buyers, sharing, inspections and QR check-in, commissions, calendar sync, match alerts, the REAXML feed, and roles. Parts marked DEMO use local sandboxes and are never sent to the real services.

## Run it with Docker

Requirements: Docker Desktop (or Docker Engine with the Compose plugin).

```bash
cp .env.example .env            # optional, the defaults work for local use
docker compose up --build -d    # starts MongoDB on :27017 and the app on :3000
docker compose exec app npm run seed   # loads 100 properties and 4 agents, prints their API keys
```

Open http://localhost:3000 for the public listing page. Check http://localhost:3000/health to confirm the database is connected.

The seed prints each agent's API key once. Save them. Only a hash is stored.

To stop everything: `docker compose down`. To also delete the data: `docker compose down -v`.

## Run it without Docker

You need Node 20+ and a MongoDB you can reach.

```bash
npm ci
MONGODB_URI=mongodb://127.0.0.1:27017/crm ADMIN_TOKEN=dev-admin-token npm start
MONGODB_URI=mongodb://127.0.0.1:27017/crm npm run seed
```

## Run the tests

```bash
npm run test:unit                  # commission maths, access rules, validation, buyer matching, calendar and sync adapters (mocked HTTP). No database needed.
docker compose --profile test run --rm test   # everything, including API tests against a real MongoDB
```

For the full suite without Docker, point `TEST_MONGODB_URI` at a MongoDB and run `npm test`. The API tests use the `crm_test` database and drop it at the end. Do not point them at data you care about.

## API overview

All agent endpoints need `Authorization: Bearer <apiKey>`. Admin endpoints need `X-Admin-Token`.

| Method | Path | Who | What |
| --- | --- | --- | --- |
| POST | `/api/agents` | admin | Create an agent. Returns the API key once. |
| GET | `/api/agents/me` | agent | Current agent. |
| GET | `/api/agents` | agent | List agents, for sharing and assignment. |
| GET | `/api/agents/:id/commissions` | agent (self) | Commission total, totals by role, and deal list. Filter with `from` and `to`. |
| GET | `/api/properties` | agent | Properties you list, manage or have been shared. Filters: `suburb`, `postcode`, `listingType`, `propertyType`, `status`, `bedrooms`, `minPrice`, `maxPrice`, `q`, `page`, `limit`. |
| POST | `/api/properties` | agent | Add a property. |
| GET | `/api/properties/:id` | agent with access | Property detail. |
| PATCH | `/api/properties/:id` | listing or managing agent | Edit. Send `managingAgentId` (listing agent only) to appoint a manager. |
| POST | `/api/properties/:id/share` | listing agent | Body `{ "agentIds": [...] }`. |
| POST | `/api/deals` | agent with access | Record a sale or lease. Body: `propertyId`, `price`, optional `type`, `rate`, `sellingAgentId`, `closedAt`. |
| GET | `/api/deals` | agent | Deals on properties you can access. |
| GET | `/api/leads` | agent | Leads on your properties or assigned to you. |
| PATCH | `/api/leads/:id` | assigned or property agent | Body: `status`, `note`, `assignedAgentId`. |
| GET | `/api/public/properties` | anyone | Live, public listings. Same filters as above. |
| GET | `/api/public/properties/:id` | anyone | Public listing detail. |
| POST | `/api/public/enquiries` | anyone | Website intake. Body: `name`, `email`, `message`, optional `phone`, `intent`, `propertyId`. |
| GET | `/api/properties/:id/matches` | agent with access | Buyers you own or are assigned who suit this property, best first. Query: `minScore` (default 25). |
| GET | `/api/buyers` | agent | Buyers you own or are assigned. |
| POST | `/api/buyers` | agent | Record a buyer. Body: `name`, `email`, `intent` (`buy` or `rent`), optional `phone`, `minPrice`, `maxPrice`, `minBedrooms`, `suburbs`, `propertyTypes`, `financeStatus`, `notes`. |
| GET | `/api/buyers/:id` | owner or assigned agent | Buyer detail. |
| PATCH | `/api/buyers/:id` | owner | Edit. Send `assignedAgentId` to hand the buyer to another agent (`null` to clear). |
| GET | `/api/properties/:id/qr` | agent with access | SVG QR code and URL for the listing's check-in page. Uses `PUBLIC_BASE_URL`. |
| POST | `/api/inspections` | listing or managing agent | Schedule an open for inspection. Body: `propertyId`, `startsAt`, `endsAt`. |
| GET | `/api/inspections` | agent | Inspections on listings you can access. Filter with `propertyId`. |
| GET | `/api/inspections/:id` | agent with access | Inspection with its attendee register. |
| POST | `/api/public/properties/:id/checkin` | anyone (from QR code) | Check in at an open inspection. Creates or updates a buyer for the listing agent. Returns 409 when no inspection is open. |
| GET, POST | `/api/automation/scoring-rules` | admin | List or add scoring rules. Body: `field`, `op` (`not_empty`, `empty`, `equals`, `contains`, `gte`, `lte`, `in`), `value`, `weight`, `label`. |
| DELETE | `/api/automation/scoring-rules/:id` | admin | Remove a scoring rule. |
| GET, POST | `/api/automation/assignment-rules` | admin | List or add assignment rules. Body: `name`, `strategy` (`fixed`, `round_robin`, `least_loaded`), `pool` or `fixedAgentId`, `priority`, optional `minScore`. |
| DELETE | `/api/automation/assignment-rules/:id` | admin | Remove an assignment rule. |
| POST | `/api/automation/recalculate-scores` | admin | Re-score all leads with the current rules. |
| POST | `/api/auth/login` | anyone | Body `email`, `password`. Returns a session `token` for `Authorization: Bearer`. Failed attempts are logged. |
| POST | `/api/auth/logout` | agent | Ends the session behind the token. |
| PATCH | `/api/auth/users/:id` | admin | Set `role` (`principal`, `agent`, `viewer`) and/or `password` (8+ characters). |
| GET | `/api/audit-logs` | principal | Audit trail, newest first. Filter with `entityType`, `entityId`, `actor`, `action`. |
| POST | `/api/properties/:id/match-alerts` | listing or managing agent | Queue an alert for each matching buyer you own or manage. Body: optional `minScore`. Returns `queued` and `skipped`. |
| GET | `/api/feeds/reaxml` | token (`?token=FEED_TOKEN`) | REAXML-style XML of live public listings. Returns 503 when `FEED_TOKEN` is not set. |
| POST | `/api/properties/:id/publish` | listing or managing agent | Publish a live listing to the configured portal endpoint. Returns 503 when publishing is off, 409 for listings that are not live, and 502 when the portal rejects it. |
| GET | `/api/properties/:id/publish-status` | agent with access | Publish status: `unpublished`, `published` or `failed`, with `externalId`, `publishedAt` and `lastError`. |
| POST | `/api/calendar/events` | agent | Create an appointment (`kind: appointment`, `startsAt`, `endsAt`) or follow-up (`kind: follow_up`, `dueAt`). Optional `leadId`, `propertyId`, `location`, `notes`. |
| GET | `/api/calendar/events` | agent | Your events between `from` and `to` (ISO dates). Optional `kind`. Defaults to 7 days back and 60 days ahead. |
| GET, PATCH | `/api/calendar/events/:id` | owner | Read or edit an event. Set `status` to `done` to close it. |
| POST | `/api/calendar/events/:id/cancel` | owner | Cancel an event. It is removed from providers on the next sync. |
| GET | `/api/calendar/alerts` | agent | Dashboard alerts. Query: `hours` (default 48). |
| POST | `/api/calendar/feed-token` | agent | Create or rotate the personal ICS feed URL. Shown once. |
| GET | `/api/calendar/feed.ics?token=` | token | Personal ICS feed for iCloud, Google or Outlook subscription. |
| POST | `/api/calendar/import` | agent | Import an `.ics` file (`Content-Type: text/calendar`). Each UID is imported once. |
| GET | `/api/calendar/connections` | agent | Which providers are enabled and connected for you. |
| GET | `/api/calendar/connections/:provider/start` | agent | Returns the provider consent URL (`google` or `outlook`). |
| GET | `/api/calendar/connections/:provider/callback` | OAuth redirect | Stores the encrypted tokens. Checks the signed `state`. |
| DELETE | `/api/calendar/connections/:provider` | agent | Disconnect. Events already on the provider are not deleted there. |
| POST | `/api/calendar/sync` | agent | Push your events to each connected provider. Returns counts and per-event errors. |
| GET | `/api/buyers/:id/matches` | owner or assigned agent | Properties from listings you can access that suit this buyer, best first. Query: `minScore`. |

### Example

```bash
# Create an agent (admin)
curl -s -X POST localhost:3000/api/agents -H 'X-Admin-Token: dev-admin-token' \
  -H 'Content-Type: application/json' -d '{"name":"Jo Lee","email":"jo@example.com"}'

# Record a $1,000,000 sale with a selling agent. The total is 2.5% = $25,000.
curl -s -X POST localhost:3000/api/deals -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '{"propertyId":"<id>","price":1000000,"sellingAgentId":"<agentId>"}'
```

## Calendar sync

Off by default. Nothing is sent to Google or Microsoft until both the flag and the credentials are set.

| Variable | Needed for | Notes |
| --- | --- | --- |
| `CALENDAR_TOKEN_KEY` | Any provider sync, and the OAuth flow | Long random secret. Encrypts stored provider tokens and signs OAuth state. Without it, connecting is refused. |
| `GOOGLE_CALENDAR_ENABLED` | Google | `true` to turn Google on. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google | From a Google Cloud OAuth client (web application). You must create it. |
| `GOOGLE_REDIRECT_URI` | Google | `PUBLIC_BASE_URL` + `/api/calendar/connections/google/callback`. Add the same URL to the OAuth client. |
| `GOOGLE_CALENDAR_ID` | Google (optional) | Defaults to `primary`. |
| `MS_CALENDAR_ENABLED` | Outlook | `true` to turn Outlook on. |
| `MS_CLIENT_ID`, `MS_CLIENT_SECRET` | Outlook | From an Azure app registration with the delegated `Calendars.ReadWrite` and `offline_access` permissions. You must create it. |
| `MS_REDIRECT_URI` | Outlook | `PUBLIC_BASE_URL` + `/api/calendar/connections/outlook/callback`. |
| `MS_TENANT_ID` | Outlook (optional) | Defaults to `common`. |

Known gaps: sync is one way (CRM to provider). Events edited in Google or Outlook are not read back. Imported times are read as UTC when the file has no `Z` suffix or a time zone. Google and Outlook are tested against mocked HTTP only, with no live credentials.

## Commission rules

- Default rate: 2.5% of the sale price, or 8.33% of annual rent for leases (about one month's rent). Override per deal with `rate`.
- Default split: listing 50%, selling 30%, managing 20%.
- If a role has no agent, its share goes to the other roles in proportion. Example: with only listing and selling, the split is 62.5% and 37.5%.
- Amounts are rounded to cents, and the rounding difference goes to the last share, so the shares always add up to the total.
- Changing `src/config.js` changes future commissions only. Each deal stores its own snapshot.

## Project layout

```
src/
  app.js            Express app: routes, error handling
  server.js         Connects to MongoDB and starts the HTTP server
  config.js         Environment and commission defaults
  models/           Mongoose schemas: Agent, Property, Lead, Deal, Buyer
  middleware/       Admin token and agent API key checks
  routes/           REST endpoints
  services/         Commission maths, validation, access rules, buyer matching
public/index.html   Public listing and enquiry page
scripts/            Seed script and Sydney data generator
test/               node:test unit and API tests
```

## Buyer matching rules

Each buyer and listing gets a score out of 100 (`src/services/match.js`):

- **Budget (up to 40):** price inside the buyer's range scores 40. Within 15% outside the range scores 28, within 30% scores 12. No budget set scores 15.
- **Suburb (up to 30):** a suburb on the buyer's list scores 30. No suburb preference scores 15.
- **Bedrooms (up to 15):** enough bedrooms scores 15, one short scores 5.
- **Property type (up to 15):** a wanted type scores 15. No preference scores 15.
- **Readiness:** a pre-approved or cash buyer gets +5. The total is capped at 100.

Only listings of the right kind are scored. A `buy` buyer sees sales, and a `rent` buyer sees leases. Sold and leased listings are never matched. The default cut-off is 25.

## Notes on the seed data

The 100 properties are generated from real Sydney suburbs, postcodes and approximate coordinates, with street names put together at random. The street addresses are **illustrative and have not been checked against real records**. Do not use them as real listings. Replace them with verified data before using the CRM for real business.

## Security notes

- Agent API keys are random 32-byte values. Only their SHA-256 hash is stored.
- The admin token is compared in constant time. Change `ADMIN_TOKEN` before exposing the app outside your machine.
- The public API returns only listings that are public and active or under offer. Agent details are hidden from it.
- This is a starter system. It has no HTTPS, login rate limiting or password reset yet. Passwords are hashed with scrypt. Add those before production use.
