package services

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/ErenKarakus1/Movie-Ticket-Booking-System/ticket-service/internal/models"
	"github.com/ErenKarakus1/Movie-Ticket-Booking-System/ticket-service/internal/movieclient"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

func TestCreateHoldExpiresAndMakesSeatAvailableAgain(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	showtimeID, seatID := uuid.New(), uuid.New()
	movies := testMovieClient(t, showtimeID, []uuid.UUID{seatID})
	userID := uuid.New()

	hold, err := CreateHold(ctx, client, movies, showtimeID, []uuid.UUID{seatID}, userID)
	if err != nil {
		t.Fatalf("CreateHold() error = %v", err)
	}
	defer cleanupTestHold(t, client, showtimeID, hold)

	seatKey := "hold:" + showtimeID.String() + ":" + seatID.String()
	holdKey := "hold:" + hold.HoldID.String()
	for _, key := range []string{seatKey, holdKey} {
		ttl, err := client.PTTL(ctx, key).Result()
		if err != nil {
			t.Fatalf("PTTL(%q) error = %v", key, err)
		}
		if ttl <= 4*time.Minute || ttl > 5*time.Minute {
			t.Fatalf("PTTL(%q) = %v, want a TTL close to five minutes", key, ttl)
		}
	}

	// Shorten both keys so the test exercises Redis expiry without waiting five minutes.
	if err := client.PExpire(ctx, seatKey, 100*time.Millisecond).Err(); err != nil {
		t.Fatalf("shorten seat TTL: %v", err)
	}
	if err := client.PExpire(ctx, holdKey, 100*time.Millisecond).Err(); err != nil {
		t.Fatalf("shorten hold TTL: %v", err)
	}

	deadline := time.Now().Add(3 * time.Second)
	for {
		count, err := client.Exists(ctx, seatKey, holdKey).Result()
		if err != nil {
			t.Fatalf("check expired hold keys: %v", err)
		}
		if count == 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("seat and hold keys did not expire")
		}
		time.Sleep(20 * time.Millisecond)
	}

	secondHold, err := CreateHold(ctx, client, movies, showtimeID, []uuid.UUID{seatID}, uuid.New())
	if err != nil {
		t.Fatalf("CreateHold() after expiration error = %v", err)
	}
	defer cleanupTestHold(t, client, showtimeID, secondHold)
}

func TestDeleteHoldReleasesSeatsAndChecksOwner(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	showtimeID, seatID := uuid.New(), uuid.New()
	movies := testMovieClient(t, showtimeID, []uuid.UUID{seatID})
	userID := uuid.New()

	hold, err := CreateHold(ctx, client, movies, showtimeID, []uuid.UUID{seatID}, userID)
	if err != nil {
		t.Fatalf("CreateHold() error = %v", err)
	}
	defer cleanupTestHold(t, client, showtimeID, hold)

	if err := DeleteHold(ctx, client, hold.HoldID, uuid.New()); !errors.Is(err, ErrHoldDoesntBelongToUser) {
		t.Fatalf("DeleteHold() with a different user error = %v, want %v", err, ErrHoldDoesntBelongToUser)
	}
	seatKey := "hold:" + showtimeID.String() + ":" + seatID.String()
	if exists, err := client.Exists(ctx, seatKey).Result(); err != nil || exists != 1 {
		t.Fatalf("seat key after rejected release: exists = %d, error = %v; want it to remain", exists, err)
	}

	if err := DeleteHold(ctx, client, hold.HoldID, userID); err != nil {
		t.Fatalf("DeleteHold() by owner error = %v", err)
	}
	if exists, err := client.Exists(ctx, seatKey, "hold:"+hold.HoldID.String()).Result(); err != nil || exists != 0 {
		t.Fatalf("keys after release: exists = %d, error = %v; want both deleted", exists, err)
	}
	if err := DeleteHold(ctx, client, hold.HoldID, userID); !errors.Is(err, ErrHoldExpiredOrMissing) {
		t.Fatalf("second DeleteHold() error = %v, want %v", err, ErrHoldExpiredOrMissing)
	}
}

func TestConcurrentCreateHoldAllowsOnlyOneUser(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	showtimeID, seatID := uuid.New(), uuid.New()
	movies := testMovieClient(t, showtimeID, []uuid.UUID{seatID})

	start := make(chan struct{})
	results := make(chan holdAttempt, 2)
	var workers sync.WaitGroup
	for range 2 {
		workers.Add(1)
		go func(userID uuid.UUID) {
			defer workers.Done()
			<-start
			hold, err := CreateHold(ctx, client, movies, showtimeID, []uuid.UUID{seatID}, userID)
			results <- holdAttempt{hold: hold, err: err}
		}(uuid.New())
	}
	close(start)
	workers.Wait()
	close(results)

	twins, conflicts := 0, 0
	for result := range results {
		switch {
		case result.err == nil:
			twins++
			defer cleanupTestHold(t, client, showtimeID, result.hold)
		case errors.Is(result.err, ErrSeatAlreadyHeld):
			conflicts++
		default:
			t.Fatalf("concurrent CreateHold() error = %v, want nil or %v", result.err, ErrSeatAlreadyHeld)
		}
	}
	if twins != 1 || conflicts != 1 {
		t.Fatalf("concurrent results: successful holds = %d, conflicts = %d; want 1 each", twins, conflicts)
	}
}

type holdAttempt struct {
	hold models.HoldDetails
	err  error
}

func testRedisClient(t *testing.T) *redis.Client {
	t.Helper()

	redisURL := os.Getenv("REDIS_TEST_URL")
	if redisURL == "" {
		redisURL = "redis://127.0.0.1:6380/15"
	}
	options, err := redis.ParseURL(redisURL)
	if err != nil {
		t.Fatalf("parse REDIS_TEST_URL: %v", err)
	}
	client := redis.NewClient(options)
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if err := client.Ping(ctx).Err(); err != nil {
		_ = client.Close()
		t.Skipf("Redis hold integration test skipped; set REDIS_TEST_URL to a test Redis instance: %v", err)
	}
	t.Cleanup(func() { _ = client.Close() })
	return client
}

func testMovieClient(t *testing.T, showtimeID uuid.UUID, seatIDs []uuid.UUID) *movieclient.Client {
	t.Helper()

	seats := make([]movieclient.Seat, len(seatIDs))
	for i, seatID := range seatIDs {
		seats[i] = movieclient.Seat{ID: seatID, AuditoriumID: uuid.New(), RowLabel: "A", SeatNumber: i + 1}
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/showtimes/" + showtimeID.String():
			_ = json.NewEncoder(w).Encode(movieclient.Showtime{ID: showtimeID, StartsAt: time.Now().Add(time.Hour), PriceCents: 1200})
		case "/showtimes/" + showtimeID.String() + "/seats":
			_ = json.NewEncoder(w).Encode(seats)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)

	client, err := movieclient.New(server.URL)
	if err != nil {
		t.Fatalf("movieclient.New() error = %v", err)
	}
	return client
}

func cleanupTestHold(t *testing.T, client *redis.Client, showtimeID uuid.UUID, hold models.HoldDetails) {
	t.Helper()

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	keys := []string{"hold:" + hold.HoldID.String()}
	for _, seatID := range hold.SeatIDs {
		keys = append(keys, "hold:"+showtimeID.String()+":"+seatID.String())
	}
	if err := client.Del(ctx, keys...).Err(); err != nil {
		t.Errorf("cleanup Redis hold keys: %v", err)
	}
}
