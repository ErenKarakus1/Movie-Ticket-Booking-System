package movieclient

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/google/uuid"
)

func TestGetShowtimeReturnsNotFoundFor404(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.NotFound(w, nil)
	}))
	defer server.Close()

	client, err := New(server.URL)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	_, err = client.GetShowtime(context.Background(), uuid.New())
	if !errors.Is(err, ErrShowtimeNotFound) {
		t.Fatalf("GetShowtime() error = %v, want %v", err, ErrShowtimeNotFound)
	}
}

func TestGetShowtimeReturnsUnavailableForUpstreamError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "temporarily unavailable", http.StatusServiceUnavailable)
	}))
	defer server.Close()

	client, err := New(server.URL)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	_, err = client.GetShowtime(context.Background(), uuid.New())
	if !errors.Is(err, ErrUnavailable) {
		t.Fatalf("GetShowtime() error = %v, want %v", err, ErrUnavailable)
	}
}

func TestGetShowtimeSeatsDecodesSeatList(t *testing.T) {
	showtimeID := uuid.New()
	expected := []Seat{{
		ID:           uuid.New(),
		AuditoriumID: uuid.New(),
		RowLabel:     "C",
		SeatNumber:   7,
	}}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/showtimes/"+showtimeID.String()+"/seats" {
			t.Errorf("request path = %q", r.URL.Path)
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(expected); err != nil {
			t.Errorf("encode response: %v", err)
		}
	}))
	defer server.Close()

	client, err := New(server.URL)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	got, err := client.GetShowtimeSeats(context.Background(), showtimeID)
	if err != nil {
		t.Fatalf("GetShowtimeSeats() error = %v", err)
	}
	if !reflect.DeepEqual(got, expected) {
		t.Fatalf("GetShowtimeSeats() = %#v, want %#v", got, expected)
	}
}
