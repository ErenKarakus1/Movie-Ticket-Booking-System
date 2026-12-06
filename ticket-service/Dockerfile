FROM golang:1.26.5-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/ticket-service ./cmd/server

FROM alpine:3.22
RUN apk add --no-cache ca-certificates && addgroup -S app && adduser -S app -G app
WORKDIR /app
COPY --from=build --chown=app:app /out/ticket-service ./ticket-service
COPY --chown=app:app .env.example ./.env
USER app
EXPOSE 8083
ENTRYPOINT ["./ticket-service"]
