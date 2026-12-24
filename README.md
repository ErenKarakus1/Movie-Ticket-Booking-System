# Movie Ticket Booking System

![Go](https://img.shields.io/badge/Go-1.26-00ADD8?style=for-the-badge&logo=go&logoColor=white)
![Gin](https://img.shields.io/badge/Gin-008ECF?style=for-the-badge&logo=gin&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-316192?style=for-the-badge&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?style=for-the-badge&logo=redis&logoColor=white)
![JWT](https://img.shields.io/badge/JWT-000000?style=for-the-badge&logo=jsonwebtokens&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)

A movie ticket booking system with a React and TypeScript frontend and independent Go microservices behind a single API gateway. Users can browse movies and showtimes, temporarily hold seats, and confirm bookings. Administrators can manage movies, auditoriums, showtimes, and auditorium seats, then check tickets in at the theater.

## Table of Contents

- [Architecture](#architecture)
- [Booking Flow](#booking-flow)
- [Frontend](#frontend)
- [Project Structure](#project-structure)
- [Service Ports](#service-ports)
- [Services](#services)
- [Tech Stack](#tech-stack)
- [Authentication](#authentication-1)
- [Getting Started](#getting-started)
- [API Endpoints](#api-endpoints)
- [Seat Hold Lifecycle](#seat-hold-lifecycle)
- [Build](#build)
- [Tests](#tests)
- [Security Notes](#security-notes)
- [Future Improvements](#future-improvements)
- [Current Scope](#current-scope)
- [License](#license)

## Architecture

```mermaid
flowchart LR
    Client[Client]
    Gateway[API Gateway]
    Auth[Auth Service]
    Movie[Movie Service]
    Ticket[Ticket Service]
    AuthDB[(Auth PostgreSQL database)]
    MovieDB[(Movie PostgreSQL database)]
    TicketDB[(Ticket PostgreSQL database)]
    Redis[(Redis<br/>Seat holds, rate limits, and Pub/Sub)]

    Client -->|REST + JWT| Gateway
    Client <-->|WebSocket| Gateway
    Gateway --> Auth
    Gateway --> Movie
    Gateway --> Ticket
    Gateway -->|Rate limiting| Redis
    Auth --> AuthDB
    Movie --> MovieDB
    Ticket --> TicketDB
    Ticket -->|Showtime and seat lookups| Movie
    Ticket <-->|Holds and seat notifications| Redis
```

The gateway validates JWTs on protected routes and forwards the authenticated user ID and role to downstream services. The ticket service calls the movie service to verify showtimes, seats, and prices, and combines booking and hold data to report seat availability. Redis Pub/Sub sends live seat-change notifications to connected WebSocket clients. The frontend reconnects after a disconnect and refreshes seats through REST while disconnected; Pub/Sub messages sent during a disconnect are not replayed.

Docker Compose runs one PostgreSQL server with a separate database for each service: `auth_service`, `movie_service`, and `ticket_service`. Each service owns and migrates its own data. They can later be moved to separate PostgreSQL servers without changing the service code, by changing their individual `DATABASE_URL` values.

## Booking Flow

```mermaid
sequenceDiagram
    actor User
    actor Admin
    participant Gateway
    participant Ticket as Ticket Service
    participant Movie as Movie Service
    participant Redis
    participant DB as Ticket PostgreSQL

    User->>Gateway: POST /showtimes/:id/holds
    Gateway->>Gateway: Validate JWT and set trusted identity headers
    Gateway->>Ticket: Forward hold request
    Ticket->>Movie: Verify showtime and auditorium seats
    Ticket->>Redis: Atomically hold requested seats with a TTL
    Redis-->>Ticket: Hold ID and expiry
    Ticket-->>User: Hold details

    Note over User,Gateway: The browser shows demo checkout. Fake card details stay in the browser.
    alt Finish demo checkout
        User->>Gateway: POST /holds/:id/confirm
        Gateway->>Ticket: Forward authenticated confirmation
        Ticket->>Redis: Verify hold owner and held seats
        Ticket->>Movie: Read showtime price
        Ticket->>DB: Insert booking and booking_seat rows in a transaction
        Ticket->>Redis: Release hold keys
        Ticket-->>User: Confirmed booking
    else Cancel checkout or click outside
        User->>Gateway: DELETE /holds/:id
        Gateway->>Ticket: Forward authenticated release
        Ticket->>Redis: Release hold keys
        Ticket-->>User: Hold released
    end

    Admin->>Gateway: POST /bookings/:id/redeem
    Gateway->>Ticket: Forward authenticated admin request
    Ticket->>DB: Change status from not_checked to checked
    Ticket-->>Admin: Redemption result
```

Seat holds expire after up to five minutes, capped at the showtime start. Closing the browser does not release a hold early; Redis expires it automatically at its TTL. Redis Lua scripts reserve and release a batch atomically. PostgreSQL stores confirmed bookings and enforces uniqueness for `(showtime_id, seat_id)` pairs. A booking starts with `not_checked`; successful admin redemption changes it to `checked`, and a second redemption is rejected.

## Frontend

The React and TypeScript application is served by Nginx in Docker Compose. Open `http://localhost:3000` for the customer experience or `http://localhost:3000/admin` for the staff dashboard. The customer interface supports account registration and login, movie and showtime browsing, live seat selection, seat holds, booking confirmation, booking history, and a QR code containing the booking ID. After seats are held, a frontend-only demo checkout shows the remaining hold time and asks for fake card details. Finishing confirms the booking; cancelling or clicking outside releases the hold. Closing the browser does not immediately release a hold; it remains active until its Redis TTL expires. Card details stay in the browser and are not sent to the backend or stored, and no payment is processed. Staff can sign in with an admin account, manage movies, auditoriums, seats, and showtimes, and scan or enter a booking ID to check in a ticket.

The frontend sends REST requests to `/api` and opens the seats WebSocket through the same Nginx path. If live updates disconnect, it retries the WebSocket with backoff. It also refreshes the seat snapshot through REST every 15 seconds, including while the socket is connected. Hold expiration does not trigger a WebSocket update, so other clients see newly available seats on the next refresh. Redis Pub/Sub does not replay notifications published while a client was disconnected.

## Project Structure

Each service has its own Go module, configuration, handlers, and database access code.

```text
movie-ticket-booking-system/
|-- api-gateway/
|   |-- Dockerfile
|   |-- cmd/server/
|   |-- internal/
|   `-- .env.example
|-- auth-service/
|   |-- Dockerfile
|   |-- cmd/server/
|   |-- internal/
|   |-- migrations/
|   `-- .env.example
|-- movie-service/
|   |-- Dockerfile
|   |-- cmd/server/
|   |-- internal/
|   |-- migrations/
|   `-- .env.example
|-- ticket-service/
|   |-- Dockerfile
|   |-- cmd/server/
|   |-- internal/
|   |-- migrations/
|   `-- .env.example
|-- tests/
|   `-- e2e/
|       |-- booking_test.go
|       `-- go.mod
|-- frontend/
|   |-- Dockerfile
|   `-- nginx.conf
|-- compose.yaml
|-- LICENSE
`-- README.md
```

## Service Ports

| Service | Port | Responsibility |
| --- | ---: | --- |
| `api-gateway` | `8080` (host and container) | Client entry point, JWT validation, routing, and rate limiting |
| `auth-service` | `8081` (container) | Registration, login, password hashing, and JWT creation |
| `movie-service` | `8082` (container) | Movies, auditoriums, showtimes, and seats |
| `ticket-service` | `8083` (container) | Seat availability, WebSocket updates, holds, booking confirmation, lookup, and ticket redemption |
| `frontend` | `3000` (host) | React web application |
| PostgreSQL | `5433` (host) | Three service-owned databases on one server; container listens on `5432` |
| Redis | `6380` (host) | Seat holds, rate limiting, and Pub/Sub; container listens on `6379` |

## Services

### Auth Service

Responsible for:

* User registration and login
* Password hashing with bcrypt
* JWT generation with user ID, email, and role claims
* Default `user` role for new accounts

### Movie Service

Responsible for:

* Movie creation, browsing, and updates
* Auditorium creation and listing
* Showtime scheduling with auditorium overlap checks
* Auditorium seat creation and showtime seat lookup
* Admin-only movie, auditorium, showtime creation, and seat management

### Ticket Service

Responsible for:

* Temporary multi-seat holds in Redis (up to five minutes, limited by showtime start)
* Hold ownership and expiry checks
* Seat availability status (`available`, `held`, or `booked`)
* Booking confirmation in a PostgreSQL transaction
* User-owned booking and booked-seat lookup
* Admin-only ticket check-in, with booking status changing from `not_checked` to `checked`
* Per-seat price snapshots at confirmation time

### API Gateway

Responsible for:

* Single entry point for client traffic
* Routing requests to auth, movie, and ticket services
* JWT verification and identity propagation
* Redis-backed rate limiting for protected routes (100 requests per user per minute)

## Tech Stack

### Backend

* Go 1.26+
* Gin
* `pgx` PostgreSQL driver and connection pool

### Data and concurrency

* PostgreSQL for users, movies, auditoriums, showtimes, and bookings
* Redis for short-lived seat holds and gateway rate limiting
* Redis Lua scripts for atomic batch hold and release operations

### Authentication

* JWT signed with HS256
* bcrypt password hashing
* Role-based checks for user and admin routes

### Architecture

* REST APIs
* API gateway and independent service modules
* Synchronous HTTP calls from ticket service to movie service
* Redis Pub/Sub notifications for seat changes over WebSockets

## Authentication

Register and log in through the gateway:

```http
POST /auth/register
POST /auth/login
```

Protected endpoints require:

```http
Authorization: Bearer <jwt_token>
```

The gateway validates the token and overwrites incoming identity headers with the verified claims before forwarding:

```http
X-User-ID: <user UUID>
X-User-Role: user | admin
```

Newly registered accounts have the `user` role. There is no public admin-registration endpoint; for local development, an administrator must be provisioned directly in the auth database.

## Getting Started

### 1. Prerequisites

* Docker Desktop or Docker Engine with the Compose plugin

### 2. Start the full application with Docker Compose

From the repository root, build and start the frontend, gateway, services, PostgreSQL, and Redis:

```bash
docker compose up --build
```

On the first start, Compose waits for PostgreSQL, creates the three service databases, applies each service's migrations to its own database, and then starts the backend services. Open the frontend at `http://localhost:3000`; its Nginx server forwards `/api/...` requests and WebSocket connections to the gateway over Docker's internal network. The gateway is also available at `http://localhost:8080`. PostgreSQL and Redis are mapped to host ports `5433` and `6380`; their containers use ports `5432` and `6379` internally.

The default database credentials and JWT secret in `compose.yaml` are for local development only. Override `POSTGRES_USER`, `POSTGRES_PASSWORD`, `AUTH_DB_NAME`, `MOVIE_DB_NAME`, `TICKET_DB_NAME`, `AUTH_DB_PASSWORD`, `MOVIE_DB_PASSWORD`, `TICKET_DB_PASSWORD`, and `JWT_SECRET` in the shell or a root `.env` file before using a non-disposable environment. Keep the JWT secret identical for auth service and gateway. Each service uses its own PostgreSQL role and owns its service database; the other application databases revoke public connections. The `POSTGRES_USER` account is used by the migration job. Compose stores all three databases in a named PostgreSQL volume; `docker compose down` keeps it, while `docker compose down -v` removes it.

If you previously ran the stack with one shared database, Compose does not copy its existing rows into the new service databases. Back up or migrate any data you need before switching. For disposable local data only, `docker compose down -v` removes the old volume so the next start initializes a clean set of service databases.

To provision an administrator in the default local Compose database, register a user, then update their role and log in again to receive an admin token:

```bash
docker compose exec postgres psql -U postgres -d auth_service \
  -c "UPDATE users SET role = 'admin' WHERE email = 'admin@example.com';"
```

PowerShell:

```powershell
docker compose exec postgres psql -U postgres -d auth_service -c "UPDATE users SET role = 'admin' WHERE email = 'admin@example.com';"
```

### 3. Run services manually (optional)

For local development without containers, install Go 1.26 or later, PostgreSQL, and Redis, then follow these steps.

#### Create three service databases and apply migrations

Create one database per service (for example, `auth_service`, `movie_service`, and `ticket_service`) and set each service's `DATABASE_URL` to its own database. Apply each service's migrations to its database:

```bash
psql "$AUTH_DATABASE_URL" -f auth-service/migrations/001_init.sql

psql "$MOVIE_DATABASE_URL" -f movie-service/migrations/001_init.sql
psql "$MOVIE_DATABASE_URL" -f movie-service/migrations/002_create_showtimes_and_auditoriums.sql
psql "$MOVIE_DATABASE_URL" -f movie-service/migrations/003_seats.sql

psql "$TICKET_DATABASE_URL" -f ticket-service/migrations/001_init.sql
```

Each service's `.env.example` provides a `DATABASE_URL` variable; configure it with the appropriate service database URL. For quick experiments, all three services can still point to one shared database, but the default Compose setup keeps their databases separate.

#### Configure environment variables

Copy each `.env.example` to `.env` in the corresponding service directory, then replace the placeholders. Each service loads `.env` from its current working directory.

**`auth-service/.env`**

```dotenv
DATABASE_URL=postgres://user:password@127.0.0.1:5432/auth_service?sslmode=disable
JWT_SECRET=<long-random-secret>
```

**`movie-service/.env`**

```dotenv
DATABASE_URL=postgres://user:password@127.0.0.1:5432/movie_service?sslmode=disable
```

**`ticket-service/.env`**

```dotenv
DATABASE_URL=postgres://user:password@127.0.0.1:5432/ticket_service?sslmode=disable
REDIS_URL=redis://127.0.0.1:6379/0
MOVIE_SERVICE_URL=http://127.0.0.1:8082
```

**`api-gateway/.env`**

```dotenv
JWT_SECRET=<same-long-random-secret-as-auth-service>
```

The `JWT_SECRET` value must match in auth service and API gateway. `.env` files are ignored by Git; do not commit real credentials.

#### Start the backend services

Run each command from the repository root in a separate terminal. PostgreSQL and Redis should already be running.

```bash
cd auth-service && go run ./cmd/server
```

```bash
cd movie-service && go run ./cmd/server
```

```bash
cd ticket-service && go run ./cmd/server
```

```bash
cd api-gateway && go run ./cmd/server
```

The API gateway listens at `http://localhost:8080`. Upstream service URLs and Redis URL can be configured with `AUTH_SERVICE_URL`, `MOVIE_SERVICE_URL`, `TICKET_SERVICE_URL`, and `REDIS_URL`; they default to localhost for manual development.

To run the frontend manually, install Node.js 22 or later, then run:

```bash
cd frontend
npm ci
npm run dev
```

Vite serves the frontend on its development port and proxies `/api` requests to `http://localhost:8080`. Visit `/` for the customer interface or `/admin` for the staff dashboard.

#### Provision an administrator for local development

Register a user through `/auth/register`, then update that account's role in the auth database and log in again to receive a token with the admin role:

```sql
UPDATE users SET role = 'admin' WHERE email = 'admin@example.com';
```

Do not expose direct role updates as a public API.

## API Endpoints

In Docker Compose, use the frontend origin `http://localhost:3000`; it proxies API calls under `/api` to the gateway, which is also available directly at `http://localhost:8080`. The gateway routes below are shown without the frontend proxy prefix. When running services manually, call the gateway at `http://localhost:8080`.

### Public endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/auth/register` | Create a user account |
| `POST` | `/auth/login` | Authenticate and receive a JWT |
| `GET` | `/movies` | List movies |
| `GET` | `/movies/:id` | Get a movie |
| `GET` | `/movies/:id/showtimes` | List a movie's showtimes |
| `GET` | `/showtimes/:id` | Get showtime details |
| `GET` | `/showtimes/:id/seats` | List showtime seats with availability status |
| `GET` (WebSocket upgrade) | `/showtimes/:id/seats/ws` | Receive seat-change notifications |
| `GET` | `/auditoriums` | List auditoriums |

### Protected admin endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/movies` | Create a movie |
| `PUT` | `/movies/:id` | Update a movie |
| `POST` | `/auditoriums` | Create an auditorium |
| `POST` | `/movies/:id/showtimes` | Schedule a showtime |
| `POST` | `/auditoriums/:id/seats` | Add auditorium seats in a batch |
| `POST` | `/bookings/:id/redeem` | Check in a ticket; changes status from `not_checked` to `checked` |

### Protected user endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/showtimes/:id/holds` | Temporarily hold one or more seats |
| `DELETE` | `/holds/:id` | Release a hold |
| `POST` | `/holds/:id/confirm` | Confirm a hold and create a booking |
| `GET` | `/bookings/:id` | Get one of the authenticated user's bookings |
| `GET` | `/users/me/bookings` | List the authenticated user's bookings |

Movie creation and update requests use `release_date` in `YYYY-MM-DD` format. Showtime creation uses an RFC 3339 `starts_at` timestamp and an integer `price_cents`; timestamps are interpreted in UTC. The showtime's UTC calendar date must be on or after the movie's release date. The service calculates `ends_at` from the movie duration and rejects auditorium schedule conflicts. For example:

```json
{
  "auditorium_id": "<auditorium-uuid>",
  "starts_at": "2026-12-20T18:30:00Z",
  "price_cents": 25000
}
```

The ticket price above represents 250.00 TRY. Seat creation accepts a JSON array of `{ "row_label": "A", "seat_number": 1 }` objects. New seats are created as a batch; duplicate seat positions cause the request to fail.

Create a hold by sending seat IDs in the request body:

```json
{
  "seat_ids": ["<seat-uuid>"]
}
```

The hold response contains `hold_id`, `showtime_id`, `seat_ids`, and `expires_at`. A hold lasts up to five minutes, but expires at the showtime start if sooner. The whole requested batch is held atomically: if any seat is unavailable, the batch fails with a conflict. Pass `hold_id` to the confirm or release endpoint. A successful confirmation returns the booking, including its booking ID and initial `not_checked` status. After confirmation, an administrator can check in the booking once through `POST /bookings/:id/redeem`; success returns `204 No Content`, while a repeat check-in returns `409 Conflict`.

The booking lookup response includes its booking ID, showtime ID, check-in status, creation time, and seats with their stored per-seat prices. The booking ID is also the value encoded in the customer's ticket QR code.

The showtime seats REST and WebSocket endpoints are public. Each seat in the REST snapshot includes a `status`: `available`, `held` (temporarily reserved in Redis), or `booked` (confirmed in PostgreSQL). The WebSocket sends an initial `seats_changed` event after connecting and another event when seat updates arrive. The event includes the showtime ID, for example:

```json
{
  "type": "seats_changed",
  "showtime_id": "<showtime-uuid>"
}
```

The event is a notification, not the full seat map; clients should fetch the REST snapshot to get the current state. If a client disconnects, the frontend reconnects with backoff and continues polling the REST endpoint every 15 seconds. Redis Pub/Sub is transient and missed events are not replayed.

## Seat Hold Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Available
    Available --> Held: User creates hold
    Held --> Booked: Hold confirmed
    Held --> Available: User releases hold
    Held --> Available: Hold expires
    Booked --> [*]
```

## Build

Each backend service is a separate Go module. From the repository root, build each service with:

```bash
go -C auth-service build ./...
go -C movie-service build ./...
go -C ticket-service build ./...
go -C api-gateway build ./...
```

Build the frontend separately:

```bash
cd frontend
npm ci
npm run build
```

## Tests

Run the unit tests from the repository root:

```bash
go -C auth-service test ./...
go -C movie-service test ./...
go -C ticket-service test ./...
go -C api-gateway test ./...
```

The Go tests cover registration and login validation, password hashing, JWT generation and validation, movie and ticket validation, movie service object generation, repository handling of the generated PostgreSQL seat constraint, user/admin middleware, and gateway JWT rejection and trusted identity-header behavior. Ticket-service tests also include Redis integration coverage for hold expiry, owner-only release, and two users racing to hold the same seat.

The frontend unit tests cover the shared error-message formatter, API request wrapper, and JWT user-claim parsing, including response and error handling. Run them from the frontend directory:

```bash
cd frontend
npm test
```

The Redis hold tests use `REDIS_TEST_URL` when set; otherwise they connect to `redis://127.0.0.1:6380/15`. They skip if Redis is unavailable. To run them, start the Compose Redis service and run the ticket service tests:

```bash
docker compose up -d redis
go -C ticket-service test -count=1 ./internal/services
```

Use a dedicated test Redis instance. The tests use unique keys and do not flush the selected database. Set `REDIS_TEST_URL` to override the default connection URL.

The opt-in end-to-end test creates temporary admin and user accounts, then creates a movie, auditorium, seat, and showtime through the gateway. It checks rejected registration and login requests, unauthenticated admin access, an invalid movie ID, and an overlapping showtime. It races two users to hold the same seat and verifies that exactly one succeeds, then checks the hold and booking confirmation. A second confirmation for that already-booked seat must return `409 Conflict`. The test also checks seat status and booking lookup, then verifies that users cannot redeem tickets, admins can redeem a booking once, repeated redemption is rejected, and the booking status changes from `not_checked` to `checked`.

Run the E2E test against dedicated local databases, not a database containing data you want to keep. Set the database names before starting the Compose stack; the migration job creates them, assigns service-owned roles, and applies the schemas:

```bash
export AUTH_DB_NAME=auth_service_test
export MOVIE_DB_NAME=movie_service_test
export TICKET_DB_NAME=ticket_service_test
docker compose up --build -d
```

Then run the test. It creates data through the gateway and cleans each service's records using a direct connection to its database. It also uses the Compose Redis instance for seat holds.

```bash
cd tests/e2e
E2E_GATEWAY_URL=http://localhost:8080 \
E2E_AUTH_DATABASE_URL='postgres://auth_service:auth_dev_password@127.0.0.1:5433/auth_service_test?sslmode=disable' \
E2E_MOVIE_DATABASE_URL='postgres://movie_service:movie_dev_password@127.0.0.1:5433/movie_service_test?sslmode=disable' \
E2E_TICKET_DATABASE_URL='postgres://ticket_service:ticket_dev_password@127.0.0.1:5433/ticket_service_test?sslmode=disable' \
go test -v
```

After the test, clear the database-name overrides and recreate the stack to use the regular development databases:

```bash
unset AUTH_DB_NAME MOVIE_DB_NAME TICKET_DB_NAME
docker compose up --build -d
```

The E2E test skips when the gateway URL or database URLs are missing. It creates temporary user accounts (promoting one directly in the auth database), runs the booking flow, and removes created records during cleanup. Keep the test database names selected above while the stack is running. To stop the stack after the test while preserving its volumes, run `docker compose down`. For an older shared-database setup, `E2E_DATABASE_URL` can still be used as a fallback for all three connections.

The commands above use Bash syntax. In PowerShell, choose the test database names and start Compose from the repository root, then set the E2E connection URLs:

```powershell
$env:AUTH_DB_NAME = "auth_service_test"
$env:MOVIE_DB_NAME = "movie_service_test"
$env:TICKET_DB_NAME = "ticket_service_test"
docker compose up --build -d

$env:E2E_GATEWAY_URL = "http://localhost:8080"
$env:E2E_AUTH_DATABASE_URL = "postgres://auth_service:auth_dev_password@127.0.0.1:5433/auth_service_test?sslmode=disable"
$env:E2E_MOVIE_DATABASE_URL = "postgres://movie_service:movie_dev_password@127.0.0.1:5433/movie_service_test?sslmode=disable"
$env:E2E_TICKET_DATABASE_URL = "postgres://ticket_service:ticket_dev_password@127.0.0.1:5433/ticket_service_test?sslmode=disable"
cd tests/e2e
go test -v
```

After the test, clear the database-name overrides and recreate the stack to use the regular development databases:

```powershell
Remove-Item Env:AUTH_DB_NAME, Env:MOVIE_DB_NAME, Env:TICKET_DB_NAME
docker compose up --build -d
```

## Security Notes

* Only the API gateway should be reachable by external clients.
* Downstream services trust the `X-User-ID` and `X-User-Role` headers set by the gateway; they do not independently validate JWTs. Keep service ports private or restrict them to the internal network.
* The frontend stores the login token in browser local storage. Use HTTPS in deployed environments and protect user devices and sessions accordingly.
* Use a strong, private JWT secret and keep the auth service and gateway values synchronized.
* Configure strong secrets and restrict database, Redis, and downstream service ports in deployed environments.
* This project is under active development and has not had an independent security review.

## Future Improvements

* Add payment processing with payment status tracking and refund handling.
* Define a booking cancellation policy and implement cancellation for confirmed bookings.
* Add pagination and filtering for movie, showtime, and booking lists.
* Add health checks, metrics, and structured logs for service monitoring.
* Expand automated coverage with repository tests and Redis concurrency tests.

## Current Scope

The repository contains a React frontend, backend services, an API gateway, and a Docker Compose setup for local development. The frontend has a simulated checkout that collects fake card details and confirms bookings, but no real payment is processed. Temporary seat holds can be released; cancelling confirmed bookings is not implemented. Seat holds, booking confirmation, and ticket check-in are implemented.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).
