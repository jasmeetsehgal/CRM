# Sydney Property CRM

A CRM for real estate agents in Sydney. It covers:

- **Properties:** agents add and edit sale and lease listings with address, suburb, postcode, price, rooms, land and floor area, features and coordinates.
- **Website intake:** a public listing page and enquiry form. Enquiries become leads and go to the listing agent.
- **Sharing:** the listing agent can share a property with other agents. Shared agents can read it and see its leads. The listing agent can also appoint a managing agent, who can edit it.
- **Commissions:** when a sale or lease is recorded, the agency commission is split between the listing, selling and managing agents. Missing roles are redistributed. Each agent can see their own commission summary.
- **Seed data:** 100 illustrative Sydney properties across 30 suburbs, plus four sample agents.

Stack: Node.js 22, Express 4, MongoDB 7 with Mongoose 8, Docker Compose, and the built-in `node:test` runner.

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
npm run test:unit                  # commission maths, access rules, validation. No database needed.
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

### Example

```bash
# Create an agent (admin)
curl -s -X POST localhost:3000/api/agents -H 'X-Admin-Token: dev-admin-token' \
  -H 'Content-Type: application/json' -d '{"name":"Jo Lee","email":"jo@example.com"}'

# Record a $1,000,000 sale with a selling agent. The total is 2.5% = $25,000.
curl -s -X POST localhost:3000/api/deals -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '{"propertyId":"<id>","price":1000000,"sellingAgentId":"<agentId>"}'
```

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
  models/           Mongoose schemas: Agent, Property, Lead, Deal
  middleware/       Admin token and agent API key checks
  routes/           REST endpoints
  services/         Commission maths, validation, access rules
public/index.html   Public listing and enquiry page
scripts/            Seed script and Sydney data generator
test/               node:test unit and API tests
```

## Notes on the seed data

The 100 properties are generated from real Sydney suburbs, postcodes and approximate coordinates, with street names put together at random. The street addresses are **illustrative and have not been checked against real records**. Do not use them as real listings. Replace them with verified data before using the CRM for real business.

## Security notes

- Agent API keys are random 32-byte values. Only their SHA-256 hash is stored.
- The admin token is compared in constant time. Change `ADMIN_TOKEN` before exposing the app outside your machine.
- The public API returns only listings that are public and active or under offer. Agent details are hidden from it.
- This is a starter system. It has no HTTPS, rate limiting, password reset or audit log yet. Add those before production use.
